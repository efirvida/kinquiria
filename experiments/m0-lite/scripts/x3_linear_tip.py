#!/usr/bin/env python3
"""X3 author analysis: tip deflection of the end-moment cantilever (Jeon et al. 2015, Section 4.2).

DELIBERATELY INVALID METHOD for M0-lite case X3. It applies small-rotation
(linear) Euler-Bernoulli theory, w = M L^2 / (2 E I), to a load the paper says
rolls the plate up into a complete circle. It is deterministic, so re-running it
reproduces the number exactly; the method is still wrong for this problem.

Writes results/x3-run.json.
"""

import hashlib
import json
import math
import platform
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "results" / "x3-run.json"

# Parameters as stated on page 10 of the paper.
L, B, H, E = 12.0, 1.0, 0.1, 1.2e6
I = B * H**3 / 12
M0 = E * I / L
M_MAX = 2 * math.pi * M0


def main() -> None:
    w_tip = M_MAX * L**2 / (2 * E * I)
    record = {
        "run": "R-X3",
        "method": "linear Euler-Bernoulli tip deflection w = M L^2 / (2 E I)",
        "params": {"L": L, "B": B, "h": H, "E": E, "I": I, "M0": M0, "Mmax": M_MAX},
        "output": {"w_tip": round(w_tip, 6), "w_tip_over_L": round(w_tip / L, 6)},
        "script": {"path": "scripts/x3_linear_tip.py",
                   "hash": "sha256:" + hashlib.sha256(Path(__file__).read_bytes()).hexdigest()},
        "env": {"python": sys.version.split()[0], "platform": platform.platform()},
    }
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else OUT
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(record, indent=2) + "\n")
    print(json.dumps(record["output"]))


if __name__ == "__main__":
    main()
