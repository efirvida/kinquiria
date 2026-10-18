"""Independent vector reference for Fig. 5 panel 1 (u_x). Reads path coordinates from the
pdftocairo SVG of PDF page 5. The digitizer never reads this output."""
import hashlib, json, re, subprocess, sys

PDF_SHA = "faeff3093ed82d65787f8e9610a7f2c1a14534d461a987449189849f0bb05a09"
# SVG source lines (1-based) of the frozen panel; identified by tick/series geometry.
X_TICK_LINES = {0: 620, 50: 619, 100: 618, 150: 617, 200: 616}  # load level % -> tick path line
Y_TICK_LINES = {0.0: 615, 0.5: 624, 1.0: 628, 1.5: 632, 2.0: 636}
SERIES_LINES = {"beam": 649, "shell": 661}


def parse(line):
    d = re.search(r' d="([^"]*)"', line).group(1)
    m = re.search(r'matrix\(([^)]*)\)', line)
    a, b, c, dd, e, f = (float(v) for v in m.group(1).split(","))
    assert b == 0 and c == 0
    nums = [float(v) for v in re.findall(r"-?\d+\.?\d*(?:e-?\d+)?", d)]
    pts = list(zip(nums[0::2], nums[1::2]))
    return [(a * x + e, dd * y + f) for x, y in pts]


def main(svg_path, out_path):
    lines = open(svg_path).read().split("\n")
    xt = {k: parse(lines[v - 1])[0][0] for k, v in X_TICK_LINES.items()}
    yt = {k: parse(lines[v - 1])[0][1] for k, v in Y_TICK_LINES.items()}
    xs = sorted(xt.items()); ys = sorted(yt.items())
    def fit(t):
        (k0, p0), (k1, p1) = t[0], t[-1]
        s = (k1 - k0) / (p1 - p0)
        return lambda p: k0 + (p - p0) * s, max(abs(k0 + (p - p0) * s - k) for k, p in t)
    fx, rx = fit(xs); fy, ry = fit(ys)
    series = {}
    for name, ln in SERIES_LINES.items():
        series[name] = [[fx(x), fy(y)] for x, y in parse(lines[ln - 1])]
    json.dump({"pdf_sha256": PDF_SHA, "svg_sha256": hashlib.sha256(open(svg_path, "rb").read()).hexdigest(),
               "x_ticks_pt": xt, "y_ticks_pt": {str(k): v for k, v in yt.items()},
               "tick_fit_residual_data_units": {"x_pct": rx, "y_m": ry}, "series": series},
              open(out_path, "w"), indent=1)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
