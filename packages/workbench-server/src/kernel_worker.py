#!/usr/bin/env python3
"""Cell host for the notebook's local Python kernel (ADR-0044).

One process for the notebook's lifetime. Each request on standard input is
`{"id": "...", "code": "..."}`; each answer on standard output is one line with
the cell's captured streams, its figures as PNG, its error and its measured use.
Nothing here is sandboxed: this process runs whatever the cell says, with the
user's own rights. That is why the kernel is opt-in.

The namespace survives across cells. A cell that raises or is interrupted leaves
the worker alive and the namespace intact.
"""

import signal

# Until the host has been told this worker is ready, an interrupt belongs to nobody: it must
# neither kill the interpreter during its imports nor leave a stray result behind.
signal.signal(signal.SIGINT, signal.SIG_IGN)

import ast  # noqa: E402
import base64
import codecs
import faulthandler
import io
import json
import linecache
import os
import sys
import threading
import time
import traceback

CAP_BYTES = 1024 * 1024
CELL = "<cell>"

try:  # matplotlib is optional: a plain-Python session must still work.
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as pyplot

    pyplot.show = lambda *args, **kwargs: None  # Agg holds the figures until we capture them.
except Exception:  # noqa: BLE001 - any import failure means "no figures", never a crash.
    pyplot = None

try:
    import resource
except ImportError:  # Windows
    resource = None


class Capped(io.StringIO):
    """A text buffer that keeps at most `cap` bytes and counts what it dropped."""

    def __init__(self, cap):
        super().__init__()
        self.cap = cap
        self.taken = 0
        self.dropped = 0
        self.lock = threading.Lock()  # the cell's prints and the fd drains write here together

    def write(self, text):
        with self.lock:
            return self._write(str(text))

    def _write(self, text):
        size = len(text.encode("utf-8"))
        room = self.cap - self.taken
        if room <= 0:
            self.dropped += size
            return len(text)
        if size <= room:
            self.taken += size
            return super().write(text)
        kept = text.encode("utf-8")[:room].decode("utf-8", "ignore")
        kept_bytes = len(kept.encode("utf-8"))
        self.taken += kept_bytes
        self.dropped += size - kept_bytes
        super().write(kept)
        return len(text)


class FdCapture:
    """Send everything written to file descriptor `fd` (children, C code) into `sink` for a while.

    The pipe is drained by a thread as it fills, so a chatty child can never block on a full pipe;
    the sink applies the cap and counts what it drops. `close` puts the descriptor back.
    """

    def __init__(self, fd, sink):
        self.fd = fd
        self.sink = sink
        self.saved = os.dup(fd)
        self.reader, writer = os.pipe()
        os.dup2(writer, fd)
        os.close(writer)
        self.thread = threading.Thread(target=self.drain, daemon=True)
        self.thread.start()

    def drain(self):
        decoder = codecs.getincrementaldecoder("utf-8")("replace")
        while True:
            try:
                chunk = os.read(self.reader, 65536)
            except OSError:
                break
            if not chunk:
                break
            self.sink.write(decoder.decode(chunk))
        tail = decoder.decode(b"", final=True)
        if tail:
            self.sink.write(tail)

    def close(self):
        os.dup2(self.saved, self.fd)  # the last write end in this process goes away
        os.close(self.saved)
        # A child that outlived the cell may hold the pipe open: do not wait for it forever.
        self.thread.join(timeout=2.0)
        try:
            os.close(self.reader)
        except OSError:
            pass


def cpu_seconds():
    if resource is not None:
        own = resource.getrusage(resource.RUSAGE_SELF)
        return float(own.ru_utime + own.ru_stime)
    return time.process_time()


def peak_rss_kb():
    try:
        with open("/proc/self/status", encoding="ascii", errors="replace") as status:
            for line in status:
                if line.startswith("VmHWM:"):
                    return int(line.split()[1])
    except OSError:
        pass
    if resource is not None:
        peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        # ru_maxrss is KiB on Linux and bytes on macOS.
        return int(peak // 1024 if sys.platform == "darwin" else peak)
    return 0


def describe(exc):
    """The error as the notebook shows it: only the cell's own frames, no machine paths."""
    names = type(exc).__name__
    message = str(exc)
    lines = []
    lineno = None
    call = None
    tb = exc.__traceback__
    while tb is not None:
        if tb.tb_frame.f_code.co_filename == CELL:
            lineno = tb.tb_lineno
            call = tb.tb_frame.f_code.co_name
            source = linecache.getline(CELL, lineno).strip()
            lines.append(f'  File "{CELL}", line {lineno}, in {call}')
            if source:
                lines.append(f"    {source}")
        tb = tb.tb_next
    lines.append(f"{names}: {message}")
    return {
        "ename": names,
        "evalue": message,
        "traceback": lines,
        "error_lineno": lineno,
        "error_call": call,
    }


def figures():
    if pyplot is None:
        return []
    try:
        numbers = pyplot.get_fignums()
    except Exception:  # noqa: BLE001
        return []
    images = []
    for number in numbers:
        figure = pyplot.figure(number)
        try:
            buffer = io.BytesIO()
            figure.savefig(buffer, format="png", dpi=figure.dpi, bbox_inches="tight")
            images.append(base64.b64encode(buffer.getvalue()).decode("ascii"))
        except Exception:  # noqa: BLE001 - an unrenderable figure is not a cell failure.
            pass
        finally:
            pyplot.close(figure)
    return images


EXECUTIONS = 0
INTERRUPTED = {
    "ename": "KeyboardInterrupt",
    "evalue": "interrupted",
    "traceback": [],
    "error_lineno": None,
    "error_call": None,
}


def result_of(value):
    """The `execute_result` data for a cell's last expression: text/plain, plus text/html if offered."""
    plain = repr(value)
    raw = plain.encode("utf-8")
    if len(raw) > CAP_BYTES:
        plain = raw[:CAP_BYTES].decode("utf-8", "ignore")
        plain += f"\n[kernel: {len(raw) - len(plain.encode('utf-8'))} bytes of the value's repr dropped; the cap is {CAP_BYTES} bytes]"
    data = {"text/plain": plain}
    html = getattr(value, "_repr_html_", None)
    if callable(html):
        try:
            rendered = html()
        except Exception:  # noqa: BLE001 - a broken HTML repr must not hide the value.
            rendered = None
        if isinstance(rendered, str) and len(rendered.encode("utf-8")) <= CAP_BYTES:
            data["text/html"] = rendered
    return {"data": data, "execution_count": EXECUTIONS}


def run_cell(code, namespace):
    global EXECUTIONS
    EXECUTIONS += 1
    value = None
    has_value = False
    out, err = Capped(CAP_BYTES), Capped(CAP_BYTES)
    saved = sys.stdout, sys.stderr
    linecache.cache[CELL] = (len(code), None, code.splitlines(True), CELL)
    wall_start, cpu_start = time.perf_counter(), cpu_seconds()
    failure = None
    captures = []
    try:
        sys.stdout, sys.stderr = out, err
        captures.append(FdCapture(1, out))
        captures.append(FdCapture(2, err))
        tree = ast.parse(code, CELL, "exec")
        last = None
        if tree.body and isinstance(tree.body[-1], ast.Expr):
            last = ast.Expression(tree.body.pop().value)
        exec(compile(tree, CELL, "exec"), namespace)  # noqa: S102 - this is the product.
        if last is not None:
            value = eval(compile(last, CELL, "eval"), namespace)  # noqa: S307
            if value is not None:
                value = result_of(value)
                has_value = True
    except KeyboardInterrupt:
        failure = dict(INTERRUPTED)
    except BaseException as exc:  # noqa: BLE001 - SystemExit in a cell must not kill the host.
        failure = describe(exc)
    finally:
        sys.stdout, sys.stderr = saved
        for capture in reversed(captures):
            capture.close()
    wall = time.perf_counter() - wall_start
    cpu = cpu_seconds() - cpu_start
    return {
        "stdout": out.getvalue(),
        "stderr": err.getvalue(),
        "dropped": {"stdout": out.dropped, "stderr": err.dropped},
        "cap_bytes": CAP_BYTES,
        "execution_count": EXECUTIONS,
        "result": value if has_value else None,
        "error": failure,
        "images": figures(),
        "usage": {"wall_s": round(wall, 6), "cpu_s": round(cpu, 6), "peak_rss_kb": peak_rss_kb()},
    }


PROTOCOL = None
FAULTS = None


def protocol_error(identifier, message):
    return {
        "id": identifier,
        "error": {"ename": "ProtocolError", "evalue": message, "traceback": [], "error_lineno": None, "error_call": None},
        "stdout": "",
        "stderr": "",
        "dropped": {"stdout": 0, "stderr": 0},
        "images": [],
        "usage": {"wall_s": 0.0, "cpu_s": 0.0, "peak_rss_kb": peak_rss_kb()},
    }


def reply(payload):
    PROTOCOL.write(json.dumps(payload) + "\n")
    PROTOCOL.flush()


def isolate():
    """Give the protocol its own pipes so nothing a cell does can touch it.

    Replies go to a private duplicate of the original stdout, requests come from a
    duplicate of the original stdin. File descriptors 0, 1 and 2 are then free for
    the cell: 1 follows 2 (a subprocess's output is a diagnostic, not a reply) and
    0 is the null device, so `input()` ends in EOFError instead of blocking.
    """
    global PROTOCOL, FAULTS
    # A crash of the interpreter itself reports on the worker's real stderr, which a cell's
    # descriptor capture does not touch: the host shows its tail when the process dies.
    FAULTS = os.fdopen(os.dup(2), "w")
    faulthandler.enable(file=FAULTS)
    reply_fd = os.dup(1)
    request_fd = os.dup(0)
    os.dup2(2, 1)
    null = os.open(os.devnull, os.O_RDONLY)
    os.dup2(null, 0)
    os.close(null)
    PROTOCOL = open(reply_fd, "w", encoding="utf-8", closefd=True)
    return open(request_fd, "r", encoding="utf-8", closefd=True)


MAX_COMPLETIONS = 60
MAX_VARIABLES = 500
SUMMARY_CHARS = 80
INSPECT_ROWS = 8
INSPECT_COLUMNS = 12


def clip(text, limit=SUMMARY_CHARS):
    text = " ".join(str(text).split())
    return text if len(text) <= limit else text[: limit - 1] + "\u2026"


def cursor_of(code, pos):
    """The 1-based line and 0-based column of a character offset."""
    before = code[: max(0, min(pos, len(code)))]
    line = before.count("\n") + 1
    return line, len(before) - (before.rfind("\n") + 1)


def complete(code, pos, namespace):
    """What can follow the cursor: from the live namespace (jedi when the environment has it, else rlcompleter)."""
    pos = max(0, min(pos, len(code)))
    try:
        import jedi  # noqa: PLC0415 - optional; the environment brings it with ipykernel.

        line, column = cursor_of(code, pos)
        found = jedi.Interpreter(code, [namespace]).complete(line, column)
        items = []
        for item in found[:MAX_COMPLETIONS]:
            detail = ""
            try:
                signatures = item.get_signatures()
                if signatures:
                    detail = clip(signatures[0].to_string().split("(", 1)[-1].rsplit(")", 1)[0], 60)
                    detail = f"({detail})"
            except Exception:  # noqa: BLE001 - a signature that cannot be read is not a failure.
                detail = ""
            items.append({"name": item.name, "kind": item.type, "detail": detail or clip(item.description, 60)})
        prefix = found[0].get_completion_prefix_length() if found else 0
        return {"completions": items, "from": pos - prefix, "engine": "jedi"}
    except ImportError:
        pass
    import rlcompleter  # noqa: PLC0415

    start = pos
    while start > 0 and (code[start - 1].isalnum() or code[start - 1] in "._"):
        start -= 1
    text = code[start:pos]
    if text == "":
        return {"completions": [], "from": pos, "engine": "rlcompleter"}
    completer = rlcompleter.Completer(namespace)
    items = []
    for state in range(MAX_COMPLETIONS):
        match = completer.complete(text, state)
        if match is None:
            break
        name = match[len(text) - len(text.rsplit(".", 1)[-1]) :] if "." in text else match
        items.append({"name": name.rstrip("("), "kind": "function" if match.endswith("(") else "statement", "detail": ""})
    return {"completions": items, "from": pos - len(text.rsplit(".", 1)[-1]), "engine": "rlcompleter"}


def describe_value(value):
    """A short summary and a size that never run the value's own code beyond what is needed to name it."""
    kind = type(value).__name__
    shape = getattr(value, "shape", None)
    try:
        if isinstance(value, (bool, int, float, complex, str, bytes, type(None))):
            return kind, clip(repr(value)), sys.getsizeof(value)
        if shape is not None and hasattr(value, "dtype"):
            nbytes = getattr(value, "nbytes", None)
            dims = " \u00d7 ".join(str(n) for n in shape) if getattr(value, "ndim", 1) != 1 or not isinstance(shape, tuple) else f"({shape[0]},)"
            if hasattr(value, "columns"):
                return kind, " \u00d7 ".join(str(n) for n in shape), int(value.memory_usage(deep=False).sum())
            return kind, f"{dims}  {value.dtype}", int(nbytes) if nbytes is not None else sys.getsizeof(value)
        if shape is not None:
            return kind, " \u00d7 ".join(str(n) for n in shape), int(value.memory_usage(deep=False).sum()) if hasattr(value, "memory_usage") else sys.getsizeof(value)
        if isinstance(value, (list, tuple, set, frozenset, dict)):
            return kind, f"{len(value)} items", sys.getsizeof(value)
        return kind, clip(f"<{kind}>"), sys.getsizeof(value)
    except Exception:  # noqa: BLE001 - a value that cannot be summarised is still listed.
        return kind, "", 0


def variables(namespace):
    """The names a person made: not modules, functions, classes, builtins or private names."""
    import types  # noqa: PLC0415

    skipped = (types.ModuleType, types.FunctionType, types.BuiltinFunctionType, type)
    rows = []
    for name in sorted(namespace):
        if name.startswith("_") or name in ("In", "Out"):
            continue
        value = namespace[name]
        if isinstance(value, skipped):
            continue
        kind, summary, size = describe_value(value)
        rows.append({"name": name, "type": kind, "summary": summary, "size": size})
        if len(rows) >= MAX_VARIABLES:
            break
    return {"variables": rows}


def inspect_value(name, namespace):
    """A look at one variable: a table for frames, series and arrays, else its (clipped) text."""
    if name not in namespace:
        return {"error": f"no variable named {name}"}
    value = namespace[name]
    kind, summary, size = describe_value(value)
    out = {"name": name, "type": kind, "summary": summary, "size": size}
    try:
        if hasattr(value, "iloc") and hasattr(value, "columns"):
            head = value.head(INSPECT_ROWS)
            columns = [str(c) for c in list(head.columns)[:INSPECT_COLUMNS]]
            rows = [[str(index)] + [clip(v, 24) for v in list(row)[:INSPECT_COLUMNS]] for index, row in zip(head.index, head.itertuples(index=False))]
            out["table"] = {"columns": [""] + columns, "rows": rows, "shape": [int(n) for n in value.shape]}
        elif hasattr(value, "iloc"):
            head = value.head(INSPECT_ROWS)
            out["table"] = {"columns": ["", str(getattr(value, "name", "") or "value")], "rows": [[str(i), clip(v, 24)] for i, v in zip(head.index, list(head))], "shape": [int(n) for n in value.shape]}
        elif hasattr(value, "shape") and hasattr(value, "dtype") and getattr(value, "ndim", 0) in (1, 2):
            rows = value[:INSPECT_ROWS]
            if value.ndim == 1:
                out["table"] = {"columns": ["", "value"], "rows": [[str(i), clip(v, 24)] for i, v in enumerate(list(rows))], "shape": [int(n) for n in value.shape]}
            else:
                out["table"] = {"columns": [""] + [str(i) for i in range(min(value.shape[1], INSPECT_COLUMNS))], "rows": [[str(i)] + [clip(v, 24) for v in list(row)[:INSPECT_COLUMNS]] for i, row in enumerate(rows)], "shape": [int(n) for n in value.shape]}
        else:
            out["text"] = clip(repr(value), 600)
    except Exception as exc:  # noqa: BLE001 - what cannot be shown is said.
        out["text"] = f"could not be shown: {type(exc).__name__}"
    return out


def handle(line, namespace):
    try:
        request = json.loads(line)
    except ValueError:
        reply(protocol_error(None, "not JSON"))
        return
    if not isinstance(request, dict):
        reply(protocol_error(None, "request must be an object"))
        return
    identifier = request.get("id")
    operation = request.get("op")
    if operation == "complete":
        code, pos = request.get("code"), request.get("pos")
        if not isinstance(code, str) or not isinstance(pos, int):
            reply({"id": identifier, "error": "code and pos are required"})
            return
        try:
            reply({"id": identifier, **complete(code, pos, namespace)})
        except Exception as exc:  # noqa: BLE001 - completion is a courtesy and never breaks the kernel.
            reply({"id": identifier, "completions": [], "from": pos, "engine": f"failed: {type(exc).__name__}"})
        return
    if operation == "variables":
        reply({"id": identifier, **variables(namespace)})
        return
    if operation == "inspect":
        reply({"id": identifier, **inspect_value(str(request.get("name", "")), namespace)})
        return
    code = request.get("code")
    if not isinstance(code, str):
        reply(protocol_error(identifier, "code must be a string"))
        return
    try:
        result = run_cell(code, namespace)
    except KeyboardInterrupt:  # landed after the cell's own handler, while collecting figures
        result = protocol_error(identifier, "interrupted")
        result["error"] = dict(INTERRUPTED)
    result["id"] = identifier
    reply(result)


def main():
    requests = isolate()
    namespace = {"__name__": "__main__", "__builtins__": __builtins__}
    # Startup is over: interrupts mean "stop the cell" again, then the host may send requests.
    signal.signal(signal.SIGINT, signal.default_int_handler)
    reply({"ready": True})
    while True:
        try:
            line = requests.readline()
            if line == "":
                return
            line = line.strip()
            if line:
                handle(line, namespace)
        except KeyboardInterrupt:
            # An interrupt that lands between cells belongs to no cell: the host stays up.
            continue


if __name__ == "__main__":
    sys.dont_write_bytecode = True
    main()
