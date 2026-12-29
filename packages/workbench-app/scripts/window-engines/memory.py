"""The memory (PSS, in MB) of a process and all that it started, by kind. Linux only."""

import os
import re
import sys


def family(root):
    children = {}
    for name in filter(str.isdigit, os.listdir("/proc")):
        try:
            stat = open(f"/proc/{name}/stat").read()
        except OSError:
            continue
        parent = int(stat[stat.rindex(")") + 2 :].split()[1])
        children.setdefault(parent, []).append(int(name))
    found = [root]
    for pid in found:
        found += children.get(pid, [])
    return found


def show(root):
    kinds = {}
    for pid in family(root):
        if pid == os.getpid() and pid != root:
            continue
        try:
            command = open(f"/proc/{pid}/cmdline").read().replace("\0", " ")
            pss = re.search(r"^Pss:\s+(\d+)", open(f"/proc/{pid}/smaps_rollup").read(), re.M)
        except OSError:
            continue
        kind = re.search(r"--type=([\w-]+)", command)
        name = kind[1] if kind else os.path.basename(command.split(" ")[0])
        kinds[name] = kinds.get(name, 0) + int(pss[1]) / 1024
    print("memory", round(sum(kinds.values())), {k: round(v) for k, v in kinds.items()})


if __name__ == "__main__":
    show(int(sys.argv[1]))
