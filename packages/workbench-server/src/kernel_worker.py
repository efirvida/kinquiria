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
