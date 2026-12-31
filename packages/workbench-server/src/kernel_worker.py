#!/usr/bin/env python3
"""Bridge between the notebook's host and a real ipykernel (ADR-0044, amended by ADR-0064 decision 3).

One process for the notebook's lifetime. It starts the environment's ipykernel with
`jupyter_client`, or with `--kernel NAME` the kernel of that name in the environment (R's `ir`), and speaks a line protocol with the node side on its own pipes:

  requests (one JSON object per line on standard input)
    {"id", "code", "script"?}            run a cell; `script` ({"path", "whole", "args", "folder"}) says the code is a
                                         file's, or with "whole" that the file runs from disk instead of the code
    {"id", "op": "complete", "code", "pos"}
    {"id", "op": "help", "code", "pos"}  what the name at the cursor is (Shift+Tab)
    {"id", "op": "variables"}
    {"id", "op": "inspect", "name"}
    {"id", "op": "restart"}              restart_kernel: the namespace is lost
    {"op": "input_reply", "value"}       the answer to an `input_request` of the running cell
  lines written
    {"starting": true, "kernel_pid": N}  the kernel's process is there and does not answer yet
    {"ready": true, "kernel_pid": N}     once the kernel answers; or {"fatal": "..."} and exit
    {"id", "event": "output", "output"}  an nbformat output, the moment the kernel produced it
    {"id", "event": "clear", "wait"}     clear_output
    {"id", "event": "input_request", "prompt", "password"}
    {"id", "event": "status", "state"}   the kernel's busy / idle
    {"id", "done": true, ...}            the cell ended: error, counts, dropped bytes, usage
    {"id", ...}                          the answer to any other request

Nothing here is sandboxed: the kernel runs whatever the cell says, with the user's own rights. That is
why the kernel is opt-in. Streams and tracebacks are relayed byte for byte: ANSI escapes are kept.
The request {"op": "interrupt"} while a cell runs interrupts the kernel (the namespace is kept); between cells it is
ignored. It is a line and not a signal because Windows has none that a program can answer.
"""

import signal

# A signal belongs to nobody here: the host asks for an interrupt in a line.
signal.signal(signal.SIGINT, signal.SIG_IGN)

import faulthandler  # noqa: E402
import importlib.util  # noqa: E402
import json  # noqa: E402
import os  # noqa: E402
import queue  # noqa: E402
import re  # noqa: E402
import shutil  # noqa: E402
import sys  # noqa: E402
import tempfile  # noqa: E402
import threading  # noqa: E402
import time  # noqa: E402

CAP_BYTES = 1024 * 1024
STARTUP_SECONDS = 60
QUESTION_SECONDS = 4.0
POLL = 0.02
MAX_COMPLETIONS = 60
MAX_HELP_CHARS = 20000

PROTOCOL = None
REQUESTS = queue.Queue()
INTERRUPT = threading.Event()
INTERRUPT_LINE = json.dumps({"op": "interrupt"}, separators=(",", ":"))


def reply(payload):
    PROTOCOL.write(json.dumps(payload) + "\n")
    PROTOCOL.flush()


def isolate():
    """Give the protocol its own pipes so nothing the kernel or its children print can touch it.

    Replies go to a private duplicate of the original stdout, requests come from a duplicate of the
    original stdin. File descriptors 0, 1 and 2 are then free: 1 follows 2 (a diagnostic, not a reply)
    and 0 is the null device, so nothing the kernel starts can read the host's requests.
    """
    global PROTOCOL
    # A crash of the interpreter itself reports on the worker's real stderr: the host shows its tail.
    faults = os.fdopen(os.dup(2), "w")
    faulthandler.enable(file=faults)
    reply_fd = os.dup(1)
    request_fd = os.dup(0)
    os.dup2(2, 1)
    null = os.open(os.devnull, os.O_RDONLY)
    os.dup2(null, 0)
    os.close(null)
    PROTOCOL = open(reply_fd, "w", encoding="utf-8", closefd=True)
    return open(request_fd, "r", encoding="utf-8", closefd=True), faults


def read_requests(stream):
    # Its own thread: the main thread waits on the kernel and on this queue together.
    for line in stream:
        if line.strip() == INTERRUPT_LINE:
            INTERRUPT.set()
        else:
            REQUESTS.put(line)
    REQUESTS.put(None)


def missing_package(names):
    for name in names:
        try:
            found = importlib.util.find_spec(name)
        except (ImportError, ValueError):
            found = None
        if found is None:
            return name
    return None


# --- what the kernel is asked about names (ADR-0062), run inside the kernel -----------------------------------

HELPER_SOURCE = r'''
import sys
import types

MAX_VARIABLES = 500
SUMMARY_CHARS = 80
INSPECT_ROWS = 8
INSPECT_COLUMNS = 12
HIDDEN = ("In", "Out", "exit", "quit", "get_ipython")


class Payload:
    """What a user expression returns so the reply carries it as application/json, whole."""

    def __init__(self, value):
        self.value = value

    def _repr_json_(self):
        return self.value

    def __repr__(self):
        return "<kinquiria>"


def clip(text, limit=SUMMARY_CHARS):
    text = " ".join(str(text).split())
    return text if len(text) <= limit else text[: limit - 1] + "…"


def describe_value(value):
    """A short summary and a size that never run the value's own code beyond what is needed to name it."""
    kind = type(value).__name__
    shape = getattr(value, "shape", None)
    try:
        if type(value).__module__ == "numpy" and shape == () and hasattr(value, "item"):
            # One number of numpy writes itself as np.float64(0.71), and the number does not fit in the list.
            written = str(value) if getattr(getattr(value, "dtype", None), "kind", "f") in "biufcmM" else repr(value.item())
            return kind, clip(written), sys.getsizeof(value)
        if isinstance(value, (bool, int, float, complex, str, bytes, type(None))):
            return kind, clip(repr(value)), sys.getsizeof(value)
        if shape is not None and hasattr(value, "dtype"):
            nbytes = getattr(value, "nbytes", None)
            dims = " × ".join(str(n) for n in shape) if getattr(value, "ndim", 1) != 1 or not isinstance(shape, tuple) else f"({shape[0]},)"
            if hasattr(value, "columns"):
                return kind, " × ".join(str(n) for n in shape), int(value.memory_usage(deep=False).sum())
            return kind, f"{dims}  {value.dtype}", int(nbytes) if nbytes is not None else sys.getsizeof(value)
        if shape is not None:
            return kind, " × ".join(str(n) for n in shape), int(value.memory_usage(deep=False).sum()) if hasattr(value, "memory_usage") else sys.getsizeof(value)
        if isinstance(value, (list, tuple, set, frozenset, dict)):
            return kind, f"{len(value)} items", sys.getsizeof(value)
        return kind, clip(f"<{kind}>"), sys.getsizeof(value)
    except Exception:
        return kind, "", 0


def variables(namespace):
    """The names a person made: not modules, functions, classes, builtins or private names."""
    skipped = (types.ModuleType, types.FunctionType, types.BuiltinFunctionType, type)
    rows = []
    for name in sorted(namespace):
        if name.startswith("_") or name in HIDDEN:
            continue
        value = namespace[name]
        if isinstance(value, skipped):
            continue
        kind, summary, size = describe_value(value)
        rows.append({"name": name, "type": kind, "summary": summary, "size": size})
        if len(rows) >= MAX_VARIABLES:
            break
    return Payload({"variables": rows})


def inspect_value(name, namespace):
    """A look at one variable: a table for frames, series and arrays, else its (clipped) text."""
    if name not in namespace:
        return Payload({"error": "no variable named " + name})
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
    except Exception as exc:
        out["text"] = "could not be shown: " + type(exc).__name__
    return Payload(out)


# --- the files a run opens (ADR-0043) -----------------------------------------------------------------------
# Python's own `open` events (PEP 578) in this process. Files a subprocess or native code opens are not seen;
# the record says so (`via`). Only paths inside the project are kept, and never the interpreter's own folders.

import os
import site
import sysconfig
from datetime import datetime, timezone
from IPython import get_ipython

MAX_FILES = 100
WRITES = os.O_WRONLY | os.O_RDWR | os.O_APPEND | os.O_CREAT | os.O_TRUNC
ROOT = ""
SKIPPED = ()
RECORD = {"on": False, "busy": False, "seen": {}, "dropped": 0}


def inside(path, folder):
    return path == folder or path.startswith(folder.rstrip(os.sep) + os.sep)


def note(role, raw):
    """Keep `raw` if it is a project file; the same file is listed once per role."""
    if isinstance(raw, int):
        return
    try:
        path = os.path.realpath(os.fsdecode(raw))
    except (TypeError, ValueError):
        return
    if not inside(path, ROOT) or "__pycache__" in path.split(os.sep) or any(inside(path, folder) for folder in SKIPPED):
        return
    key = (role, os.path.relpath(path, ROOT).replace(os.sep, "/"))
    seen = RECORD["seen"]
    if key in seen:
        return
    if len(seen) >= MAX_FILES:
        RECORD["dropped"] += 1
        return
    seen[key] = None


def audit(event, args):
    if not RECORD["on"] or RECORD["busy"]:
        return
    RECORD["busy"] = True
    try:
        if event == "open":
            path, mode, flags = args[0], args[1], args[2]
            if isinstance(flags, int):
                written = bool(flags & WRITES)
            else:
                written = any(letter in (mode or "") for letter in "wax+")
            note("written" if written else "read", path)
        elif event == "os.rename":
            note("written", args[1])
    except Exception:
        pass
    finally:
        RECORD["busy"] = False


def files_setup(root):
    global ROOT, SKIPPED
    ROOT = os.path.realpath(root)
    folders = [sys.prefix, sys.base_prefix, sys.exec_prefix, sys.base_exec_prefix]
    folders += list(site.getsitepackages()) + [site.getusersitepackages()]
    folders += list(sysconfig.get_paths().values())
    SKIPPED = tuple({os.path.realpath(folder) for folder in folders if folder})
    sys.addaudithook(audit)


# --- a script's code (ADR-0073) -------------------------------------------------------------------------------
# A file, or some lines of it, runs in the person's own namespace, with what Python gives a program: its folder first
# on the search path, `sys.argv`, `__file__`, and the folder it runs in. The traceback names the file and its own line.

SCRIPT = {"folder": None}


def script_begin(path, args, folder):
    """Called before the code of a script: where it runs and what it sees of itself."""
    target = os.path.join(ROOT, path)
    os.chdir(os.path.join(ROOT, folder) if folder else ROOT)
    if SCRIPT["folder"] in sys.path:
        sys.path.remove(SCRIPT["folder"])
    SCRIPT["folder"] = os.path.dirname(target)
    sys.path.insert(0, SCRIPT["folder"])
    sys.argv = [target] + list(args)
    get_ipython().user_ns["__file__"] = target


def script_run(path):
    """The whole file, from disk. IPython shows its error as a cell's: the message, and the traceback from the file's own line."""
    get_ipython().safe_execfile(os.path.join(ROOT, path), get_ipython().user_ns)


def files_begin():
    """Called before each cell: what the last one touched is forgotten."""
    RECORD["seen"] = {}
    RECORD["dropped"] = 0
    RECORD["on"] = True


def files_take():
    """Called after the cell: the files it opened, with size and time as they stand now."""
    RECORD["on"] = False
    entries = []
    for role, path in RECORD["seen"]:
        entry = {"path": path, "role": role}
        try:
            info = os.stat(os.path.join(ROOT, path))
            entry["bytes"] = info.st_size
            entry["mtime"] = datetime.fromtimestamp(info.st_mtime, timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
        except OSError:
            pass
        entries.append(entry)
    out = {"via": "python-audit-hook", "entries": entries}
    if RECORD["dropped"]:
        out["dropped"] = RECORD["dropped"]
    return Payload(out)
'''

# Installed once per kernel with a silent request. The helper lives in sys.modules under a private name and
# leaves nothing in the person's namespace. `root` is the project folder the files of a run are kept inside.
def install_code(root):
    return (
        "def __kinquiria_install():\n"
        "    import sys, types\n"
        "    if '_kinquiria_inspect' in sys.modules:\n"
        "        return\n"
        "    module = types.ModuleType('_kinquiria_inspect')\n"
        "    exec(compile(" + repr(HELPER_SOURCE) + ", '<kinquiria>', 'exec'), module.__dict__)\n"
        "    module.files_setup(" + repr(root) + ")\n"
        "    sys.modules['_kinquiria_inspect'] = module\n"
        "__kinquiria_install()\n"
        "del __kinquiria_install\n"
    )


# --- measuring the kernel process -----------------------------------------------------------------------------

try:
    TICKS = os.sysconf("SC_CLK_TCK")
except (ValueError, OSError, AttributeError):
    TICKS = 100


def cpu_seconds(pid):
    """User plus system time of the kernel process, from /proc (Linux); 0 where /proc does not exist."""
    if not pid:
        return 0.0
    try:
        with open(f"/proc/{pid}/stat", encoding="ascii", errors="replace") as stat:
            fields = stat.read().rsplit(")", 1)[1].split()
        return (int(fields[11]) + int(fields[12])) / TICKS
    except (OSError, IndexError, ValueError):
        return 0.0


def peak_rss_kb(pid):
    if not pid:
        return 0
    try:
        with open(f"/proc/{pid}/status", encoding="ascii", errors="replace") as status:
            for line in status:
                if line.startswith("VmHWM:"):
                    return int(line.split()[1])
    except (OSError, ValueError):
        pass
    return 0


# --- the bridge -----------------------------------------------------------------------------------------------


def error_of(ename, evalue, traceback=None):
    return {"ename": ename, "evalue": evalue, "traceback": traceback or [], "error_lineno": None, "error_call": None}


class Bridge:
    def __init__(self, name=None):
        # The kernel of another language, by name. What this file asks of the kernel in Python (the variables, the files a
        # cell opens, a script's own code) it cannot be asked.
        self.name = name
        self.km = None
        self.kc = None
        self.helper = False
        self.sockets = None
        self.current = None

    # lifecycle

    def pid(self):
        provisioner = getattr(self.km, "provisioner", None)
        return getattr(provisioner, "pid", None) if provisioner is not None else None

    def exit_reason(self):
        try:
            code = self.km.provisioner.process.poll()
        except Exception:  # noqa: BLE001
            return ""
        if code is None:
            return ""
        if code < 0:
            try:
                return f" ({signal.Signals(-code).name})"
            except ValueError:
                return f" (signal {-code})"
        return f" (exit code {code})"

    def alive(self):
        try:
            return self.km is not None and self.km.is_alive()
        except Exception:  # noqa: BLE001
            return False

    def start(self):
        from jupyter_client.manager import KernelManager  # noqa: PLC0415

        if self.name is None and os.name == "posix":
            # Without an address the sockets are made in the working folder, which is the person's project.
            self.sockets = tempfile.mkdtemp(prefix="kinquiria-kernel-")
            km = KernelManager(kernel_name="python3", transport="ipc", ip=os.path.join(self.sockets, "k"))
        elif self.name is None:
            km = KernelManager(kernel_name="python3", transport="tcp")
        else:
            from jupyter_client.kernelspec import KernelSpecManager  # noqa: PLC0415

            # Only the environment's own kernels, never one of the same name in the person's home. The kernels of R and
            # Julia write their addresses as host:port, which is not how an ipc socket is named, so theirs is local tcp.
            specs = KernelSpecManager(ensure_native_kernel=False)
            specs.kernel_dirs = [os.path.join(sys.prefix, "share", "jupyter", "kernels")]
            km = KernelManager(kernel_name=self.name, kernel_spec_manager=specs, transport="tcp")
        km.start_kernel(cwd=os.getcwd())
        # The host ends this process with a signal it cannot catch: it has to know the kernel's before that, or a
        # stop while the kernel starts would leave it running with nobody.
        reply({"starting": True, "kernel_pid": km.provisioner.process.pid})
        kc = km.blocking_client()
        kc.start_channels()
        try:
            kc.wait_for_ready(timeout=STARTUP_SECONDS)
        except Exception:
            kc.stop_channels()
            km.shutdown_kernel(now=True)
            self.forget_sockets()
            raise
        self.km, self.kc, self.helper = km, kc, False

    def close(self):
        km, kc = self.km, self.kc
        self.km = self.kc = None
        try:
            if kc is not None:
                kc.stop_channels()
        except Exception:  # noqa: BLE001
            pass
        try:
            if km is not None:
                km.shutdown_kernel(now=True)
        except Exception:  # noqa: BLE001
            pass
        self.forget_sockets()

    def forget_sockets(self):
        folder, self.sockets = self.sockets, None
        if folder is not None:
            shutil.rmtree(folder, ignore_errors=True)

    def ensure(self):
        if not self.alive():
            self.close()
            self.start()

    def restart(self):
        if not self.alive():
            self.close()
            self.start()
            return
        self.km.restart_kernel(now=True)
        self.kc.wait_for_ready(timeout=STARTUP_SECONDS)
        self.helper = False

    # a question the kernel answers through the shell channel

    def drain_iopub(self):
        while True:
            try:
                self.kc.get_iopub_msg(timeout=0)
            except queue.Empty:
                return

    def request(self, send, timeout=QUESTION_SECONDS):
        """The shell reply for the request `send` makes, or None; iopub is drained so it never backs up."""
        msg_id = send()
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            self.drain_iopub()
            try:
                msg = self.kc.get_shell_msg(timeout=POLL)
            except queue.Empty:
                if not self.alive():
                    return None
                continue
            if msg["parent_header"].get("msg_id") == msg_id:
                self.drain_iopub()
                return msg["content"]
        return None

    def install_helper(self):
        if self.name is not None:
            return False
        if self.helper:
            return True
        content = self.request(lambda: self.kc.execute(install_code(os.getcwd()), silent=True, store_history=False))
        self.helper = bool(content and content.get("status") == "ok")
        return self.helper

    def expression(self, text):
        """The JSON a helper returns for `text`, evaluated in the person's namespace; None when it cannot."""
        self.ensure()
        if not self.install_helper():
            return None
        content = self.request(
            lambda: self.kc.execute("", silent=True, store_history=False, user_expressions={"v": text})
        )
        if not content:
            return None
        value = (content.get("user_expressions") or {}).get("v") or {}
        if value.get("status") != "ok":
            return None
        return (value.get("data") or {}).get("application/json")

    def begin_files(self):
        """Start watching the files the next cell opens; a kernel that cannot say so is simply not watched."""
        if self.install_helper():
            self.request(lambda: self.kc.execute("__import__('_kinquiria_inspect').files_begin()", silent=True, store_history=False))

    def take_files(self):
        """What the cell that just ended opened, or None when the kernel cannot say (it died, or the helper is not there)."""
        if not self.alive() or not self.helper:
            return None
        content = self.request(
            lambda: self.kc.execute("", silent=True, store_history=False, user_expressions={"v": "__import__('_kinquiria_inspect').files_take()"})
        )
        value = ((content or {}).get("user_expressions") or {}).get("v") or {}
        if value.get("status") != "ok":
            return None
        return (value.get("data") or {}).get("application/json")

    def complete(self, code, pos):
        self.ensure()
        content = self.request(lambda: self.kc.complete(code, pos))
        if not content or content.get("status") != "ok":
            return {"completions": [], "from": pos, "engine": "ipykernel"}
        matches = content.get("matches") or []
        typed = (content.get("metadata") or {}).get("_jupyter_types_experimental") or []
        items = []
        if typed:
            for entry in typed[:MAX_COMPLETIONS]:
                signature = entry.get("signature") or ""
                items.append({"name": entry.get("text", ""), "kind": entry.get("type") or "statement", "detail": signature})
        else:
            for match in matches[:MAX_COMPLETIONS]:
                items.append({"name": match, "kind": "statement", "detail": ""})
        start = content.get("cursor_start")
        return {"completions": items, "from": start if isinstance(start, int) else pos, "engine": "ipykernel"}

    def help(self, code, pos):
        """The kernel's own inspect_request, as plain text: signature and docstring, and nothing of the person's runs."""
        self.ensure()
        content = self.request(lambda: self.kc.inspect(code, pos, 0))
        if not content or content.get("status") != "ok" or not content.get("found"):
            return {"text": ""}
        text = str((content.get("data") or {}).get("text/plain") or "")
        return {"text": re.sub(r"\x1b\[[0-9;]*[A-Za-z]", "", text)[:MAX_HELP_CHARS]}

    # a cell

    def usage(self, wall, cpu_before):
        pid = self.pid()
        return {
            "wall_s": round(wall, 6),
            "cpu_s": round(max(0.0, cpu_seconds(pid) - cpu_before), 6),
            "peak_rss_kb": peak_rss_kb(pid),
        }

    def wait_for_input(self, identifier, message):
        """Ask the host for the answer to an input_request and give it to the kernel; an interrupt ends the wait."""
        self.drain_pending_output(identifier, 0.15)
        content = message["content"]
        reply({"id": identifier, "event": "input_request", "prompt": str(content.get("prompt", "")), "password": bool(content.get("password"))})
        while True:
            if INTERRUPT.is_set() or not self.alive():
                return
            try:
                line = REQUESTS.get(timeout=POLL)
            except queue.Empty:
                continue
            if line is None:
                REQUESTS.put(None)
                return
            try:
                request = json.loads(line)
            except ValueError:
                continue
            if isinstance(request, dict) and request.get("op") == "input_reply":
                self.kc.input(str(request.get("value", "")))
                return

    def drain_pending_output(self, identifier, seconds):
        """Relay what the kernel printed just before it asked: it travels on another socket and may lag."""
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            try:
                msg = self.kc.get_iopub_msg(timeout=POLL)
            except queue.Empty:
                return
            self.relay(identifier, msg, self.current)

    def relay(self, identifier, msg, cell):
        kind = msg["msg_type"]
        content = msg["content"]
        if msg["parent_header"].get("msg_id") != cell.msg_id:
            return
        if kind == "stream":
            cell.stream(identifier, content.get("name", "stdout"), str(content.get("text", "")))
        elif kind in ("display_data", "update_display_data"):
            output = {"output_type": "display_data", "data": content.get("data") or {}, "metadata": content.get("metadata") or {}}
            display_id = (content.get("transient") or {}).get("display_id")
            if display_id:
                output["display_id"] = display_id
            if kind == "update_display_data":
                output["update"] = True
            reply({"id": identifier, "event": "output", "output": output})
        elif kind == "execute_result":
            reply({
                "id": identifier,
                "event": "output",
                "output": {
                    "output_type": "execute_result",
                    "execution_count": content.get("execution_count"),
                    "data": cell.capped(content.get("data") or {}),
                    "metadata": content.get("metadata") or {},
                },
            })
        elif kind == "error":
            cell.error = error_of(content.get("ename", "Error"), content.get("evalue", ""), [str(t) for t in content.get("traceback") or []])
            reply({"id": identifier, "event": "output", "output": {"output_type": "error", "ename": cell.error["ename"], "evalue": cell.error["evalue"], "traceback": cell.error["traceback"]}})
        elif kind == "clear_output":
            reply({"id": identifier, "event": "clear", "wait": bool(content.get("wait"))})
        elif kind == "status":
            reply({"id": identifier, "event": "status", "state": content.get("execution_state", "")})
        elif kind == "execute_input":
            count = content.get("execution_count")
            if isinstance(count, int):
                cell.execution_count = count

    def begin_script(self, script):
        """Say to the kernel which file the code is of; the message when the folder it asks for cannot be entered."""
        if not self.install_helper():
            return "the kernel did not answer"
        call = f"__import__('_kinquiria_inspect').script_begin({script['path']!r}, {script['args']!r}, {script['folder']!r})"
        content = self.request(lambda: self.kc.execute(call, silent=True, store_history=False))
        if content and content.get("status") == "ok":
            return None
        return (content or {}).get("evalue") or "the kernel did not answer"

    def execute(self, identifier, code, script=None):
        try:
            self.ensure()
        except Exception as exc:  # noqa: BLE001
            return self.finish(identifier, Cell(None), error_of("KernelError", f"the kernel could not start: {type(exc).__name__}: {exc}"), 0.0, 0.0)
        INTERRUPT.clear()
        cell = Cell(None)
        self.current = cell
        if script is not None:
            problem = self.begin_script(script)
            if problem is not None:
                failure = error_of("KernelError", "the script could not start: " + problem)
                reply({"id": identifier, "event": "output", "output": {"output_type": "error", "ename": failure["ename"], "evalue": failure["evalue"], "traceback": []}})
                return self.finish(identifier, cell, failure, 0.0, cpu_seconds(self.pid()))
            if script["whole"]:
                code = f"__import__('_kinquiria_inspect').script_run({script['path']!r})"
        self.begin_files()
        pid = self.pid()
        cpu_before = cpu_seconds(pid)
        start = time.perf_counter()
        cell.msg_id = self.kc.execute(code, silent=False, store_history=True, allow_stdin=True, stop_on_error=True)
        replied = False
        idle = False
        interrupted = False
        died = None
        while not (replied and idle):
            if INTERRUPT.is_set() and not interrupted:
                interrupted = True
                try:
                    self.km.interrupt_kernel()
                except Exception:  # noqa: BLE001
                    pass
            progressed = False
            try:
                msg = self.kc.get_iopub_msg(timeout=POLL)
                progressed = True
                self.relay(identifier, msg, cell)
                if msg["msg_type"] == "status" and msg["parent_header"].get("msg_id") == cell.msg_id and msg["content"].get("execution_state") == "idle":
                    idle = True
            except queue.Empty:
                pass
            try:
                stdin = self.kc.get_stdin_msg(timeout=0)
                if stdin["msg_type"] == "input_request" and stdin["parent_header"].get("msg_id") == cell.msg_id:
                    self.wait_for_input(identifier, stdin)
            except queue.Empty:
                pass
            try:
                shell = self.kc.get_shell_msg(timeout=0)
                if shell["parent_header"].get("msg_id") == cell.msg_id:
                    replied = True
                    count = shell["content"].get("execution_count")
                    if isinstance(count, int):
                        cell.execution_count = count
            except queue.Empty:
                pass
            if not progressed and not self.alive():
                died = "the kernel process died while the cell ran" + self.exit_reason() + "; the next cell starts a new one and its names are lost"
                break
        wall = time.perf_counter() - start
        failure = cell.error
        if died is not None:
            failure = error_of("KernelError", died)
            reply({"id": identifier, "event": "output", "output": {"output_type": "error", "ename": failure["ename"], "evalue": failure["evalue"], "traceback": []}})
        return self.finish(identifier, cell, failure, wall, cpu_before)

    def finish(self, identifier, cell, failure, wall, cpu_before):
        return {
            "id": identifier,
            "done": True,
            "execution_count": cell.execution_count,
            "error": failure,
            "dropped": {"stdout": cell.dropped["stdout"], "stderr": cell.dropped["stderr"]},
            "cap_bytes": CAP_BYTES,
            "usage": self.usage(wall, cpu_before),
            "files": self.take_files(),
            "kernel_pid": self.pid(),
        }


class Cell:
    """What one cell has produced so far: the byte cap per stream and what it dropped."""

    def __init__(self, msg_id):
        self.msg_id = msg_id
        self.taken = {"stdout": 0, "stderr": 0}
        self.dropped = {"stdout": 0, "stderr": 0}
        self.error = None
        self.execution_count = None

    def stream(self, identifier, name, text):
        if name not in self.taken:
            name = "stderr" if name == "stderr" else "stdout"
        raw = text.encode("utf-8")
        room = CAP_BYTES - self.taken[name]
        if room <= 0:
            self.dropped[name] += len(raw)
            return
        if len(raw) > room:
            kept = raw[:room].decode("utf-8", "ignore")
            kept_bytes = len(kept.encode("utf-8"))
            self.dropped[name] += len(raw) - kept_bytes
            self.taken[name] += kept_bytes
            text = kept
        else:
            self.taken[name] += len(raw)
        if text != "":
            reply({"id": identifier, "event": "output", "output": {"output_type": "stream", "name": name, "text": text}})

    def capped(self, data):
        """A result's text/plain can be as large as the value's repr: it is held to the same cap."""
        plain = data.get("text/plain")
        if isinstance(plain, str):
            raw = plain.encode("utf-8")
            if len(raw) > CAP_BYTES:
                kept = raw[:CAP_BYTES].decode("utf-8", "ignore")
                lost = len(raw) - len(kept.encode("utf-8"))
                data = dict(data)
                data["text/plain"] = kept + f"\n[kernel: {lost} bytes of the value's repr dropped; the cap is {CAP_BYTES} bytes]"
        return data


def protocol_error(identifier, message):
    return {"id": identifier, "error": error_of("ProtocolError", message)}


def handle(line, bridge):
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
    if operation == "input_reply":
        return  # nobody is waiting for it: a late answer is dropped
    if operation == "complete":
        code, pos = request.get("code"), request.get("pos")
        if not isinstance(code, str) or not isinstance(pos, int):
            reply({"id": identifier, "error": "code and pos are required"})
            return
        try:
            reply({"id": identifier, **bridge.complete(code, max(0, min(pos, len(code))))})
        except Exception as exc:  # noqa: BLE001 - completion is a courtesy and never breaks the kernel.
            reply({"id": identifier, "completions": [], "from": pos, "engine": f"failed: {type(exc).__name__}"})
        return
    if operation == "help":
        try:
            code = str(request.get("code", ""))
            pos = int(request.get("pos", len(code)))
            reply({"id": identifier, **bridge.help(code, max(0, min(pos, len(code))))})
        except Exception:  # noqa: BLE001 - help is a courtesy and never breaks the kernel.
            reply({"id": identifier, "text": ""})
        return
    if operation == "variables":
        found = None
        try:
            found = bridge.expression("__import__('_kinquiria_inspect').variables(get_ipython().user_ns)")
        except Exception:  # noqa: BLE001
            pass
        reply({"id": identifier, "variables": (found or {}).get("variables", [])})
        return
    if operation == "inspect":
        found = None
        try:
            name = str(request.get("name", ""))
            found = bridge.expression(f"__import__('_kinquiria_inspect').inspect_value({name!r}, get_ipython().user_ns)")
        except Exception:  # noqa: BLE001
            pass
        reply({"id": identifier, **(found or {"error": "no answer"})})
        return
    if operation == "restart":
        try:
            bridge.restart()
            reply({"id": identifier, "restarted": True, "kernel_pid": bridge.pid()})
        except Exception as exc:  # noqa: BLE001
            reply({"id": identifier, "restarted": False, "error": f"{type(exc).__name__}: {exc}"})
        return
    code = request.get("code")
    if not isinstance(code, str):
        reply(protocol_error(identifier, "code must be a string"))
        return
    script = request.get("script")
    if script is not None:
        script = {
            "path": str(script.get("path", "")),
            "whole": script.get("whole") is True,
            "args": [str(arg) for arg in script.get("args") or []],
            "folder": str(script.get("folder") or ""),
        }
    reply(bridge.execute(identifier, code, script))


def main():
    requests, _faults = isolate()
    name = sys.argv[2] if len(sys.argv) > 2 and sys.argv[1] == "--kernel" else None
    absent = missing_package(("ipykernel", "jupyter_client") if name is None else ("jupyter_client",))
    if absent is not None:
        where = sys.executable
        if name is not None:
            reply({"fatal": f"{absent} is not installed in this environment ({where}). The kernel {name} is spoken to through it; add it to the environment's packages."})
            return
        extra = "" if absent == "ipykernel" else " (it normally comes with ipykernel)"
        reply({"fatal": f"{absent} is not installed in this environment ({where}). Cells run in a real ipykernel, so the environment needs the package ipykernel{extra}; add it to the environment's packages.", "missing": absent})
        return
    bridge = Bridge(name)
    try:
        bridge.start()
    except Exception as exc:  # noqa: BLE001
        reply({"fatal": f"the kernel did not start: {type(exc).__name__}: {exc}"})
        bridge.close()
        return
    threading.Thread(target=read_requests, args=(requests,), daemon=True).start()
    reply({"ready": True, "kernel_pid": bridge.pid(), "python": ".".join(map(str, sys.version_info[:3]))})
    try:
        while True:
            line = REQUESTS.get()
            if line is None:
                return
            line = line.strip()
            if line:
                handle(line, bridge)
    finally:
        bridge.close()


if __name__ == "__main__":
    sys.dont_write_bytecode = True
    main()
