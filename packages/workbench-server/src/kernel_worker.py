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

import base64
import io
import json
import linecache
import os
import sys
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

    def write(self, text):
        text = str(text)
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
        return int(peak if sys.platform == "darwin" else peak)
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


def run_cell(code, namespace):
    out, err = Capped(CAP_BYTES), Capped(CAP_BYTES)
    saved = sys.stdout, sys.stderr
    linecache.cache[CELL] = (len(code), None, code.splitlines(True), CELL)
    wall_start, cpu_start = time.perf_counter(), cpu_seconds()
    failure = None
    try:
        sys.stdout, sys.stderr = out, err
        exec(compile(code, CELL, "exec"), namespace)  # noqa: S102 - this is the product.
    except KeyboardInterrupt:
        failure = {
            "ename": "KeyboardInterrupt",
            "evalue": "interrupted",
            "traceback": [],
            "error_lineno": None,
            "error_call": None,
        }
    except BaseException as exc:  # noqa: BLE001 - SystemExit in a cell must not kill the host.
        failure = describe(exc)
    finally:
        sys.stdout, sys.stderr = saved
    wall = time.perf_counter() - wall_start
    cpu = cpu_seconds() - cpu_start
    return {
        "stdout": out.getvalue(),
        "stderr": err.getvalue(),
        "dropped": {"stdout": out.dropped, "stderr": err.dropped},
        "error": failure,
        "images": figures(),
        "usage": {"wall_s": round(wall, 6), "cpu_s": round(cpu, 6), "peak_rss_kb": peak_rss_kb()},
    }


def reply(payload):
    sys.stdout.write(json.dumps(payload) + "\n")
    sys.stdout.flush()


def main():
    namespace = {"__name__": "__main__", "__builtins__": __builtins__}
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            request = json.loads(line)
        except ValueError:
            reply({"id": None, "error": {"ename": "ProtocolError", "evalue": "not JSON", "traceback": [], "error_lineno": None, "error_call": None}})
            continue
        identifier = request.get("id")
        code = request.get("code")
        if not isinstance(code, str):
            reply({"id": identifier, "error": {"ename": "ProtocolError", "evalue": "code must be a string", "traceback": [], "error_lineno": None, "error_call": None}, "stdout": "", "stderr": "", "dropped": {"stdout": 0, "stderr": 0}, "images": [], "usage": {"wall_s": 0.0, "cpu_s": 0.0, "peak_rss_kb": peak_rss_kb()}})
            continue
        result = run_cell(code, namespace)
        result["id"] = identifier
        reply(result)


if __name__ == "__main__":
    sys.dont_write_bytecode = True
    main()
