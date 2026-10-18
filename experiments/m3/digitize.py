"""Raster-only digitizer: axes -> tick calibration -> template-matched markers -> table with
per-point uncertainty. Never reads the vector reference. Dependencies: numpy, scipy, PIL."""
import math
import numpy as np
from scipy.signal import fftconvolve
from scipy.ndimage import maximum_filter
from PIL import Image, ImageDraw

DARK = 0.5
LOC_PX = 1.0  # declared marker-localization allowance (not measured)


def _longest_run(mask):
    best = (0, 0)
    cur = 0
    for i, v in enumerate(np.append(mask, False)):
        if v:
            cur += 1
        else:
            if cur > best[0]:
                best = (cur, i - cur)
            cur = 0
    return best


def find_axes(g):
    """(left-axis column, bottom-axis row): centers of the longest dark vertical/horizontal run."""
    dark = g < DARK
    cols = [(_longest_run(dark[:, c])[0], c) for c in range(dark.shape[1])]
    rows = [(_longest_run(dark[r, :])[0], r) for r in range(dark.shape[0])]
    mc = max(c[0] for c in cols); mr = max(r[0] for r in rows)
    xc = [c for n, c in cols if n >= 0.9 * mc]; yr = [r for n, r in rows if n >= 0.9 * mr]
    return float(np.mean(xc)), float(np.mean(yr))


def _groups(idx):
    out, cur = [], []
    for i in idx:
        if cur and i != cur[-1] + 1:
            out.append(cur); cur = []
        cur.append(i)
    if cur:
        out.append(cur)
    return [float(np.mean(c)) for c in out]


def find_ticks(g, axes, off=4, length=10):
    """Tick centers (px): x ticks below the bottom axis, y ticks left of the left axis."""
    dark = g < DARK
    ac, ar = int(round(axes[0])), int(round(axes[1]))
    sub = dark[ar + off + 2: ar + off + 2 + length, ac:]
    xt = _groups(np.where(sub.any(axis=0))[0] + ac)
    sub = dark[:ar, ac - off - length: ac - off]
    yt = _groups(np.where(sub.any(axis=1))[0])
    return xt, yt


def calibrate(xt, xvals, yt, yvals, y_scale="linear", y_values_override=None):
    """Least-squares px->data per axis. Reports residual RMS/max in px at the tick points."""
    if y_values_override is not None:
        yvals = y_values_override
    out = {}
    for name, px, vals, scale in (("x", xt, xvals, "linear"), ("y", yt, yvals, y_scale)):
        px = np.asarray(sorted(px, reverse=(name == "y")), float)
        v = np.asarray(vals, float)
        if scale == "log10":
            v = np.log10(v)
        A = np.vstack([px, np.ones_like(px)]).T
        (a, b), *_ = np.linalg.lstsq(A, v, rcond=None)
        res = A @ np.array([a, b]) - v
        res_px = res / abs(a)
        f = (lambda p, a=a, b=b: a * p + b) if scale == "linear" else (lambda p, a=a, b=b: 10 ** (a * p + b))
        out[name] = {"to_data": f, "scale": scale, "slope": float(a), "intercept": float(b),
                     "rms_px": float(np.sqrt(np.mean(res_px ** 2))), "max_px": float(np.max(np.abs(res_px)))}
    return out


def _band(kind, n, lo, hi):
    """Mask of pixels whose marker-shape radius (Chebyshev for squares, Euclidean for circles) is in [lo, hi]."""
    c = n // 2
    yy, xx = np.mgrid[:n, :n]
    d = np.maximum(abs(xx - c), abs(yy - c)) if kind == "square" else np.hypot(xx - c, yy - c)
    return ((d >= lo) & (d <= hi)).astype(float)


def detect_markers(g, kind, size, thr=0.5, stroke=3):
    """Ring-contrast matching: mean ink on the marker outline minus mean ink on an outer halo.
    Tolerates a data line crossing the marker interior; non-max suppression within one marker size."""
    ink = 1.0 - g
    r = size / 2; n = size + 8 * stroke
    ring = _band(kind, n, r - stroke / 2 - 0.5, r + stroke / 2 + 0.5)
    halo = _band(kind, n, r + stroke / 2 + 0.5, r + stroke / 2 + 0.5 + 2 * stroke)
    sc = fftconvolve(ink, ring[::-1, ::-1], mode="same") / ring.sum() - fftconvolve(ink, halo[::-1, ::-1], mode="same") / halo.sum()
    peak = (sc == maximum_filter(sc, size=size)) & (sc > thr)
    ys, xs = np.where(peak)
    return [(float(x), float(y), float(sc[y, x])) for x, y in zip(xs, ys)]


def detect_all(g, size, thr=0.5, stroke=3):
    """Both kinds; a location claimed by both kinds goes to the higher score. Co-located real
    markers therefore lose one series' point (a known limitation, reported by the runner)."""
    cands = [(x, y, sc, k) for k in ("square", "circle") for x, y, sc in detect_markers(g, k, size, thr, stroke)]
    cands.sort(key=lambda c: -c[2])
    kept = []
    for c in cands:
        if all(math.hypot(c[0] - k[0], c[1] - k[1]) > size / 2 for k in kept):
            kept.append(c)
    return {k: [(x, y, sc) for x, y, sc, kk in kept if kk == k] for k in ("square", "circle")}


def to_table(markers, cal):
    rows = []
    for x, y, score in sorted(markers):
        ux = math.sqrt(0.5 ** 2 + cal["x"]["rms_px"] ** 2 + LOC_PX ** 2) * abs(cal["x"]["slope"])
        uy = math.sqrt(0.5 ** 2 + cal["y"]["rms_px"] ** 2 + LOC_PX ** 2) * abs(cal["y"]["slope"])
        rows.append({"px": x, "py": y, "x": cal["x"]["to_data"](x), "y": cal["y"]["to_data"](y),
                     "u_x": ux, "u_y": uy, "match_score": score})
    return rows
