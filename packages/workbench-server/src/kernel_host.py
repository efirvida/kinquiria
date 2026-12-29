#!/usr/bin/env python3
"""Keeps the kernel of an environment that is on another computer, with nobody connected (ADR-0108 decision 4).

  kernel_host.py host DIR IDLE WORK OPENED -- ARG...   runs this Python with ARG... (the kernel's worker) in the folder
                                                       WORK, stays with it, and says in OPENED how to attach
  kernel_host.py attach DIR                            joins this process's pipes to it, until one side ends

What travels is lines, in both directions. Each side counts the whole lines that it got; whoever attaches says how
many it has, `{"have": N}`, and is told how many the other has, `{"have": M}`: what was lost with a connection is
sent again, and nothing is done twice. `{"have": N}` is also said now and then, so that what arrived can be forgotten.

It speaks through a socket in DIR, a folder of the person alone on the disk of that very computer: nothing listens on
the network. With nobody attached for IDLE seconds and nothing running, it ends, and the kernel with it. It ends with
3 when there is nothing to attach to. It has to run in the Python of old systems: nothing newer than 3.6 is used.
"""

import collections
import json
import os
import signal
import socket
import subprocess
import sys
import threading
import time

NOTHING_THERE = 3
READ = 65536
# What waits for somebody to attach is kept in memory. The worker limits what a cell prints; this is for many cells.
MOST_WAITING = 256 * 1024 * 1024


def said(line, key):
    """The number that a line of ours says, or None when the line is the kernel's."""
    if not line.startswith(b'{"' + key + b'":') or len(line) > 64:
        return None
    try:
        return int(json.loads(line.decode("utf-8"))[key.decode()])
    except (ValueError, KeyError, TypeError):
        return None


def tell(key, number):
    return json.dumps({key: number}).encode("utf-8") + b"\n"


class Lines:
    """Whole lines out of a stream of bytes."""

    def __init__(self):
        self.rest = []

    def take(self, chunk):
        parts = chunk.split(b"\n")
        if len(parts) == 1:
            self.rest.append(chunk)
            return []
        lines = [b"".join(self.rest) + parts[0]] + parts[1:-1]
        self.rest = [parts[-1]]
        return lines


class Host:
    def __init__(self, folder, idle, work, opened, program):
        self.folder = folder
        self.idle = idle
        self.lock = threading.Condition()
        self.waiting = collections.deque()  # what the other side has not said that it has
        self.size = 0
        self.first = 0  # the number of the first one that waits
        self.got = 0  # lines received from the application
        self.client = None
        self.turn = 0  # which client is the current one
        self.quiet = time.time()
        self.ended = None
        self.busy = set()
        self.told = False
        # Of nobody else: in a shared /tmp another person could have made it before.
        os.mkdir(folder, 0o700)
        os.makedirs(work, exist_ok=True)
        self.path = os.path.join(folder, "socket")
        self.server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.server.bind(self.path)
        self.server.listen(4)
        self.errors = open(os.path.join(folder, "errors"), "wb")
        self.worker = subprocess.Popen(
            [sys.executable] + program,
            cwd=work,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=self.errors,
        )
        # A Python that a module loaded may need its libraries to start again.
        with open(opened + ".new", "w") as file:
            file.write("%s\n%s\n%s\n" % (sys.executable, folder, os.environ.get("LD_LIBRARY_PATH", "")))
        os.rename(opened + ".new", opened)

    def run(self):
        # The queue, or the person, ends it: what it made for itself goes with it.
        signal.signal(signal.SIGTERM, self.end)
        for work in (self.read_worker, self.accept, self.watch):
            threading.Thread(target=work, daemon=True).start()
        self.worker.wait()
        with self.lock:
            # Whoever is attached gets what is left, and one that comes back soon too.
            end = time.time() + 30
            while not self.told and (self.waiting or self.ended is None) and time.time() < end:
                self.lock.wait(0.2)
        self.server.close()
        self.errors.close()
        for name in ("socket", "errors"):
            os.unlink(os.path.join(self.folder, name))
        os.rmdir(self.folder)
        return self.worker.returncode

    def end(self, _signal, _frame):
        self.told = True
        self.worker.terminate()

    def add(self, line):
        with self.lock:
            self.waiting.append(line)
            self.size += len(line)
            while self.size > MOST_WAITING and len(self.waiting) > 1:
                self.size -= len(self.waiting.popleft())
                self.first += 1
            self.lock.notify_all()

    def read_worker(self):
        for raw in iter(self.worker.stdout.readline, b""):
            self.note(raw)
            self.add(raw.rstrip(b"\n"))
        code = self.worker.wait()
        try:
            with open(os.path.join(self.folder, "errors"), "rb") as file:
                file.seek(max(0, os.path.getsize(file.name) - 8000))
                tail = file.read().decode("utf-8", "replace")
        except OSError:
            tail = ""
        self.add(json.dumps({"gone": code, "errors": tail}).encode("utf-8"))
        with self.lock:
            self.ended = code
            self.lock.notify_all()

    def note(self, raw):
        """Knows whether a cell runs, by its end."""
        self.quiet = time.time()
        if b'"done"' in raw:
            try:
                answer = json.loads(raw.decode("utf-8"))
            except ValueError:
                return
            if answer.get("done") is True:
                self.busy.discard(answer.get("id"))

    def receive(self, line):
        self.got += 1
        self.quiet = time.time()
        try:
            asked = json.loads(line.decode("utf-8"))
            if "code" in asked and "op" not in asked:
                self.busy.add(asked.get("id"))
        except (ValueError, TypeError):
            pass
        try:
            self.worker.stdin.write(line + b"\n")
            self.worker.stdin.flush()
        except (OSError, ValueError):
            pass

    def accept(self):
        while True:
            try:
                client, _ = self.server.accept()
            except OSError:
                return
            threading.Thread(target=self.serve, args=(client,), daemon=True).start()

    def forget(self, have):
        with self.lock:
            while self.waiting and self.first < have:
                self.size -= len(self.waiting.popleft())
                self.first += 1
            self.lock.notify_all()

    def serve(self, client):
        lines, mine = Lines(), None
        try:
            while True:
                chunk = client.recv(READ)
                if not chunk:
                    return
                for line in lines.take(chunk):
                    have = said(line, b"have")
                    if mine is None:
                        if have is None:
                            return
                        with self.lock:
                            self.turn += 1
                            mine = self.turn
                            before, self.client = self.client, client
                            got = self.got
                        if before is not None:
                            hang_up(before)
                        # An application that was opened again has nothing: it goes on from what waits.
                        at = max(have, self.first)
                        self.forget(at)
                        client.sendall(json.dumps({"have": got, "from": at}).encode() + b"\n")
                        threading.Thread(target=self.send, args=(client, mine, at), daemon=True).start()
                    elif have is not None:
                        self.forget(have)
                    else:
                        with self.lock:
                            if mine != self.turn:
                                return
                            self.receive(line)
        except OSError:
            return
        finally:
            with self.lock:
                if self.client is client:
                    self.client = None
                    self.quiet = time.time()
            hang_up(client)

    def send(self, client, mine, at):
        try:
            while True:
                with self.lock:
                    while mine == self.turn and at >= self.first + len(self.waiting):
                        self.lock.wait(1)
                    if mine != self.turn:
                        return
                    line = self.waiting[max(0, at - self.first)]
                client.sendall(line + b"\n")
                at += 1
        except (OSError, IndexError):
            return

    def watch(self):
        """A kernel that nobody uses gives back what it takes."""
        while self.idle > 0:
            time.sleep(min(5, self.idle))
            if self.client is None and not self.busy and time.time() - self.quiet > self.idle:
                self.worker.stdin.close()
                time.sleep(10)
                self.worker.kill()
                return


def hang_up(client):
    try:
        client.shutdown(socket.SHUT_RDWR)
    except OSError:
        pass
    client.close()


def attach(folder):
    client = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        client.connect(os.path.join(folder, "socket"))
    except OSError:
        return NOTHING_THERE

    def up():
        while True:
            chunk = os.read(0, READ)
            if not chunk:
                break
            client.sendall(chunk)
        os._exit(0)

    threading.Thread(target=up, daemon=True).start()
    while True:
        chunk = client.recv(READ)
        if not chunk:
            return 0
        while chunk:
            chunk = chunk[os.write(1, chunk):]


def main(args):
    if len(args) == 2 and args[0] == "attach":
        return attach(args[1])
    if len(args) > 6 and args[0] == "host" and args[5] == "--":
        # The window that started it can close.
        signal.signal(signal.SIGHUP, signal.SIG_IGN)
        return Host(args[1], float(args[2]), args[3], args[4], args[6:]).run()
    sys.stderr.write(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
