"""Run the frozen M3 case. usage: run_case.py <pdf> <out_dir> [--invalid]
Comparators are those predeclared in odd/tasks/m3-calibrated-figure.md S5 (not tuned)."""
import csv, hashlib, json, resource, subprocess, sys, time, os
import numpy as np
from PIL import Image
import digitize as dz

DPI = 600
CROP_PT = (70, 50, 165, 122)  # x, y, w, h on page 5 (panel u_x with axes and tick labels)
MARK = 18
XVALS = [0, 50, 100, 150, 200]
YVALS = [0.0, 0.5, 1.0, 1.5, 2.0]
HERE = os.path.dirname(os.path.abspath(__file__))


def sha(path):
    return hashlib.sha256(open(path, "rb").read()).hexdigest()


THR = 0.5  # fixed from the visible 0.42 mm marker stroke; see tracker L3
def in_plot(r):
    """Plot window in data units; legend swatches (x>75 %, y<0.3 m) are excluded, declared a priori."""
    return -5 <= r["x"] <= 206 and -0.02 <= r["y"] <= 2.4 and not (r["x"] > 75 and r["y"] < 0.3)


def interp_at(rows, level):
    xs = [r["x"] for r in rows]; ys = [r["y"] for r in rows]
    return float(np.interp(level, xs, ys))


def main(pdf, out, invalid):
    t0, c0 = time.time(), time.process_time()
    os.makedirs(out, exist_ok=True)
    ref = json.load(open(os.path.join(HERE, "reference.json")))
    assert sha(pdf) == ref["pdf_sha256"], "PDF hash differs from frozen reference"
    x, y, w, h = CROP_PT
    base = os.path.join(out, "crop")
    subprocess.run(["pdftoppm", "-r", str(DPI), "-gray", "-png", "-singlefile", "-f", "5", "-l", "5",
                    "-x", str(round(x * DPI / 72)), "-y", str(round(y * DPI / 72)),
                    "-W", str(round(w * DPI / 72)), "-H", str(round(h * DPI / 72)), pdf, base], check=True)
    g = np.asarray(Image.open(base + ".png").convert("L"), float) / 255.0
    ax = dz.find_axes(g); xt, yt = dz.find_ticks(g, ax)
    kw = dict(y_scale="log10", y_values_override=[0.1, 0.5, 1.0, 1.5, 2.0]) if invalid else {}
    cal = dz.calibrate(xt, XVALS, yt, YVALS, **kw)
    found = dz.detect_all(g, MARK, thr=THR)
    series = {n: [r for r in dz.to_table(found[k], cal) if in_plot(r)] for n, k in (("beam", "square"), ("shell", "circle"))}
    with open(os.path.join(out, "digitized.csv"), "w", newline="") as f:
        wr = csv.writer(f, lineterminator="\n"); wr.writerow(["series", "load_pct", "u_x_m", "u_load_pct", "u_u_x_m", "match_score"])
        for n, rows in series.items():
            for r in rows:
                wr.writerow([n, f"{r['x']:.4f}", f"{r['y']:.5f}", f"{r['u_x']:.4f}", f"{r['u_y']:.5f}", f"{r['match_score']:.3f}"])
    span = 2.0
    c = {}
    c["calibration_residual_le_0.5px"] = {"x_rms": cal["x"]["rms_px"], "y_rms": cal["y"]["rms_px"],
        "x_max": cal["x"]["max_px"], "y_max": cal["y"]["max_px"],
        "pass": max(cal["x"]["max_px"], cal["y"]["max_px"]) <= 0.5}
    vs = {}
    for n, rows in series.items():
        truth = np.array(ref["vector_truth"][n])
        errs = [abs(np.interp(r["x"], truth[:, 0], truth[:, 1]) - r["y"]) for r in rows]
        vs[n] = {"detected": len(rows), "truth_vertices": len(truth), "max_abs_err_m": max(errs) if errs else None,
                 "limit_m": 0.01 * span}
    c["vs_vector_truth_max_err_le_1pct_span"] = {**vs, "pass": all(v["max_abs_err_m"] is not None and v["max_abs_err_m"] <= v["limit_m"] and v["detected"] >= 8 for v in vs.values())}
    lv = ref["cross_check_levels"]; t6 = ref["table6"]; ru = t6["rounding_m"]
    cc = {}
    ok = True
    for lab, level in (("design", lv["design_pct"]), ("extreme", max(r["x"] for r in series["beam"]))):
        b = interp_at(series["beam"], level); s = interp_at(series["shell"], level)
        uy = series["beam"][0]["u_y"]
        dev = (b - s) / s * 100
        cc[lab] = {"level_pct": level, "beam": b, "shell": s, "deviation_pct": dev, "table6": t6[lab],
                   "beam_ok": abs(b - t6[lab]["beam"]) <= uy + ru, "shell_ok": abs(s - t6[lab]["shell"]) <= uy + ru,
                   "dev_ok": abs(dev - t6[lab]["deviation_pct"]) <= 1.0}
        ok &= cc[lab]["beam_ok"] and cc[lab]["shell_ok"] and cc[lab]["dev_ok"]
    c["table6_cross_check"] = {**cc, "pass": bool(ok)}
    verdict = all(v["pass"] for v in c.values())
    res = {"invalid_case": invalid, "crop_sha256": sha(base + ".png"), "digitized_csv_sha256": sha(os.path.join(out, "digitized.csv")),
           "code_sha256": {f: sha(os.path.join(HERE, f)) for f in ("digitize.py", "run_case.py")},
           "grants": {"read": ["pdf", "reference.json"], "write": [out], "network": False},
           "comparators": c, "verdict": "pass" if verdict else "fail",
           "cost": {"wall_s": time.time() - t0, "cpu_s": time.process_time() - c0,
                    "rss_kib": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss}}
    json.dump(res, open(os.path.join(out, "run.json"), "w"), indent=1, default=float)
    print(res["verdict"])


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], "--invalid" in sys.argv)
