"""Comparator evaluation for the M3 case, separate from the digitizer. Outcomes use the core
vocabulary (pass / fail / inconclusive). Uncertainty bounds are declared linear (conservative,
calibration errors treated as correlated); see odd/tasks/m3-review-corrections.md S4."""


def value_at(rows, level):
    """Series value at a frozen level. Outside the detected range, widened by the end point's
    u_x, there is no observation: never clamp or extrapolate."""
    rows = sorted(rows, key=lambda r: r["x"])
    if len(rows) < 2:
        return {"status": "not_observed", "level": level, "range": [r["x"] for r in rows]}
    lo, hi = rows[0], rows[-1]
    if level < lo["x"] - lo["u_x"] or level > hi["x"] + hi["u_x"]:
        return {"status": "not_observed", "level": level, "range": [lo["x"], hi["x"]]}
    if level <= lo["x"]:
        a, b, t = rows[0], rows[1], 0.0
    elif level >= hi["x"]:
        a, b, t = rows[-2], rows[-1], 1.0
    else:
        i = next(i for i in range(1, len(rows)) if rows[i]["x"] >= level)
        a, b = rows[i - 1], rows[i]
        t = (level - a["x"]) / (b["x"] - a["x"])
    slope = (b["y"] - a["y"]) / (b["x"] - a["x"])
    return {"status": "observed", "level": level, "value": (1 - t) * a["y"] + t * b["y"],
            "u": (1 - t) * a["u_y"] + t * b["u_y"] + abs(slope) * max(a["u_x"], b["u_x"])}


def deviation(beam, shell):
    """(beam - shell) / shell in %, with propagated linear uncertainty bound."""
    if beam["status"] != "observed" or shell["status"] != "observed":
        return {"status": "not_observed"}
    b, s = beam["value"], shell["value"]
    return {"status": "observed", "value": (b - s) / s * 100,
            "u": 100 * (beam["u"] / abs(s) + abs(b) * shell["u"] / s ** 2)}


def _within(cell, expected, tol):
    if cell["status"] != "observed":
        return "inconclusive"
    return "pass" if abs(cell["value"] - expected) <= tol(cell) else "fail"


def combine(outcomes):
    outcomes = list(outcomes)
    if "fail" in outcomes:
        return "fail"
    return "inconclusive" if "inconclusive" in outcomes else "pass"


def cross_check(beam, shell, table, rounding, dev_tol_pp):
    """Table 6 cell: values within their own uncertainty plus table rounding; deviation within
    dev_tol_pp percentage points (thresholds predeclared in m3-calibrated-figure.md S5)."""
    dev = deviation(beam, shell)
    out = {"beam_value": beam, "shell_value": shell, "deviation_value": dev, "table6": table,
           "beam": _within(beam, table["beam"], lambda c: c["u"] + rounding),
           "shell": _within(shell, table["shell"], lambda c: c["u"] + rounding),
           "deviation": _within(dev, table["deviation_pct"], lambda c: dev_tol_pp)}
    out["outcome"] = combine([out["beam"], out["shell"], out["deviation"]])
    return out


def frozen_levels(ref):
    """Design level as frozen; extreme = last vector-truth vertex (reference extreme_rule)."""
    return {"design": ref["cross_check_levels"]["design_pct"],
            "extreme": max(ref["vector_truth"]["beam"][-1][0], ref["vector_truth"]["shell"][-1][0])}
