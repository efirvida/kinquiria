"""Build every Kinquiria logo file from the owner's brush K and quill.

Run from the repository root: python design/kinquiria-brand/logo.py
Needs Python with Pillow, NumPy and OpenCV. All texture uses fixed seeds, so the output is reproducible.

Sources (design/kinquiria-brand/assets/logo/layers/):
  K.png        the owner's brush-drawn K (alpha only), in the frame of the original vertical artwork
  feather.png  the owner's gold quill (alpha only), in the same frame
The rest of the name, "inquiria", is set in Kaushan Script (SIL OFL, assets/fonts/) and given a dry-brush
texture, so the written name carries the same brush as the K. The K of the name is the logo's own K.

Outputs, same file names as before so no markup changes:
  design/kinquiria-brand/assets/logo/   lockups, icons, icon-sizes/, overview-*.png
  docs/design/mockups/assets/           the copies the mockups use
  packages/workbench-app/...            the in-app mark and the window icon
"""
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
LOGO = HERE / 'assets/logo'
LAYERS = LOGO / 'layers'
FONT = HERE / 'assets/fonts/KaushanScript-Regular.ttf'
MOCKUP_ASSETS = ROOT / 'docs/design/mockups/assets'
APP = ROOT / 'packages/workbench-app'

# Theme palettes of the illustration (not UI tokens). "light" is for light backgrounds, "dark" for dark ones.
THEMES = {
    'light': {'ink': (22, 26, 78), 'gold': (168, 138, 92), 'tile': (246, 242, 231), 'border': (214, 206, 184),
              'paper': (246, 245, 241), 'grain': True},
    'dark': {'ink': (233, 230, 242), 'gold': (205, 172, 112), 'tile': (15, 19, 48), 'border': (40, 46, 92),
             'paper': (20, 23, 25), 'grain': False},
}
AXIS_ORIGIN = (363, 261)  # where the axes cross in the layer frame (the junction of the K)
FRAME_W = 727


def rng(seed):
    return np.random.default_rng(seed)


def alpha_layer(name):
    return np.asarray(Image.open(LAYERS / name).convert('RGBA'))[..., 3].astype(np.float32) / 255


def crop(a, pad=0):
    ys, xs = np.where(a > 0.03)
    return a[ys.min():ys.max() + 1, xs.min():xs.max() + 1], (xs.min(), ys.min())


def resize(a, s):
    interp = cv2.INTER_AREA if s < 1 else cv2.INTER_LANCZOS4
    return cv2.resize(a, None, fx=s, fy=s, interpolation=interp).clip(0, 1)


# ---------- the brushed name ----------

def streaks(shape, angle, length, r):
    k = np.zeros((length, length), np.float32)
    c = length // 2
    dx, dy = np.cos(np.radians(angle)) * c, np.sin(np.radians(angle)) * c
    cv2.line(k, (int(c - dx), int(c + dy)), (int(c + dx), int(c - dy)), 1, 1)
    n = cv2.filter2D(r.standard_normal(shape).astype(np.float32), -1, k / k.sum())
    return (n - n.mean()) / n.std()


def brushed_word(text='inquiria', size=560, seed=7, angle=72):
    """Kaushan Script lettering with dry-brush streaks along the stroke and soft, uneven edges."""
    r = rng(seed)
    font = ImageFont.truetype(str(FONT), size)
    l, t, rr, b = font.getbbox(text)
    pad = 60
    img = Image.new('L', (rr - l + 2 * pad, b - t + 2 * pad), 0)
    ImageDraw.Draw(img).text((pad - l, pad - t), text, font=font, fill=255)
    m = np.asarray(img).astype(np.float32) / 255
    h, w = m.shape
    dx = cv2.GaussianBlur(r.standard_normal((h, w)).astype(np.float32), (0, 0), 9) * 14.4
    dy = cv2.GaussianBlur(r.standard_normal((h, w)).astype(np.float32), (0, 0), 9) * 14.4
    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    m = cv2.remap(m, gx + dx, gy + dy, cv2.INTER_LINEAR)
    solid = (m > 0.5).astype(np.uint8)
    depth = cv2.distanceTransform(solid, cv2.DIST_L2, 5)
    st = streaks((h, w), angle, 141, r) * 0.75 + streaks((h, w), angle, 41, r) * 0.25
    gaps = st > 0.9 + np.clip(depth / 10.0, 0, 1) * 2.0  # gaps near the edge, rare in the core
    a = m * ~gaps
    rim = cv2.dilate(solid, np.ones((7, 7), np.uint8)) - solid
    hairs = (streaks((h, w), angle, 161, r) > 1.6) & (rim > 0)
    a = cv2.GaussianBlur(np.maximum(a, hairs * 0.85), (0, 0), 0.6).clip(0, 1)
    a, _ = crop(a)
    dens = (a > 0.5).sum(1).astype(float)
    n = len(dens)
    baseline = int(np.argmax(-np.diff(dens)[n // 3:]) + n // 3)
    return a, baseline


# ---------- drawing helpers ----------

def canvas(w, h, fill=None):
    c = np.zeros((h, w, 4), np.float32)
    if fill is not None:
        c[..., :3] = fill
        c[..., 3] = 1
    return c


def paint(c, a, x, y, color, opacity=1.0):
    h, w = a.shape
    x0, y0, x1, y1 = max(0, x), max(0, y), min(c.shape[1], x + w), min(c.shape[0], y + h)
    a = a[y0 - y:y1 - y, x0 - x:x1 - x, None] * opacity
    sub = c[y0:y1, x0:x1]
    sub[..., :3] = sub[..., :3] * (1 - a) + np.array(color, np.float32) * a
    sub[..., 3:] = sub[..., 3:] + (1 - sub[..., 3:]) * a


def to_image(c):
    rgb = c[..., :3].clip(0, 255)
    return Image.fromarray(np.dstack([rgb, c[..., 3:] * 255]).round().astype(np.uint8))


def from_image(img):
    c = np.asarray(img.convert('RGBA')).astype(np.float32)
    c[..., 3] /= 255
    return c


def draw_on(c, fn):
    """Draw with PIL into a transparent overlay, then composite it onto the float canvas."""
    over = Image.new('RGBA', (c.shape[1], c.shape[0]))
    fn(ImageDraw.Draw(over))
    o = np.asarray(over).astype(np.float32)
    a = o[..., 3:] / 255
    c[..., :3] = c[..., :3] * (1 - a) + o[..., :3] * a
    c[..., 3:] = c[..., 3:] + (1 - c[..., 3:]) * a


def axes(d, origin, x_range, y_range, color, width, tick, step, alpha=255, ticks=True):
    ox, oy = origin
    col = (*color, alpha)
    head = width * 4 + 6
    x0, x1 = x_range
    y0, y1 = y_range
    d.line([(x0, oy), (x1 - head // 2, oy)], fill=col, width=width)
    d.polygon([(x1, oy), (x1 - head * 1.6, oy - head / 2), (x1 - head * 1.1, oy),
               (x1 - head * 1.6, oy + head / 2)], fill=col)
    d.line([(ox, y1), (ox, y0 + head // 2)], fill=col, width=width)
    d.polygon([(ox, y0), (ox - head / 2, y0 + head * 1.6), (ox, y0 + head * 1.1),
               (ox + head / 2, y0 + head * 1.6)], fill=col)
    if not ticks:
        return
    for i in range(1, 60):
        long = tick * 1.6 if i % 4 == 0 else tick
        for x in (ox + i * step, ox - i * step):
            if x0 + step / 2 < x < x1 - head * 2:
                d.line([(x, oy - long), (x, oy + long)], fill=col, width=max(1, width - 1))
        for y in (oy + i * step, oy - i * step):
            if y0 + head * 2 < y < y1 - step / 3:
                d.line([(ox - long, y), (ox + long, y)], fill=col, width=max(1, width - 1))


def data_curve(d, p0, p1, sag, dots, color, width, radius):
    """A dashed growth curve that climbs to the quill, with a few data points on it."""
    mx, my = (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2
    dx, dy = p1[0] - p0[0], p1[1] - p0[1]
    length = (dx * dx + dy * dy) ** .5
    cx, cy = mx + dy / length * sag, my - dx / length * sag

    def at(t):
        return ((1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * cx + t * t * p1[0],
                (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * cy + t * t * p1[1])

    pts = [at(i / 400) for i in range(401)]
    dash, gap = max(10, width * 4), max(9, width * 3.6)
    run, on, seg = 0.0, True, [pts[0]]
    for a, b in zip(pts, pts[1:]):
        run += ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) ** .5
        if on:
            seg.append(b)
        if run >= (dash if on else gap):
            if on and len(seg) > 1:
                d.line(seg, fill=(*color, 150), width=width)
            on, run, seg = not on, 0.0, [b]
    for t in dots:
        x, y = at(t)
        d.ellipse([x - radius, y - radius, x + radius, y + radius], fill=(*color, 255))


# ---------- lockups ----------

K_FULL = alpha_layer('K.png')
F_FULL = alpha_layer('feather.png')
K_CROP, K_AT = crop(K_FULL)
F_CROP, F_AT = crop(F_FULL)
WORD, WORD_BASE = brushed_word()


def name(k_height):
    """The written name: the logo's K followed by the brushed 'inquiria' (alphas and metrics)."""
    k = resize(K_CROP, k_height / K_CROP.shape[0])
    s = k_height * 0.74 / WORD_BASE  # the lowercase ascender is 74% of the K
    w = resize(WORD, s)
    gap = int(k_height * 0.01)
    sink = int(k_height * 0.04)  # baseline sits a little above the K's lowest ink
    return k, w, int(WORD_BASE * s), gap, sink


def horizontal(theme, k_height=420):
    p = THEMES[theme]
    k, w, base, gap, sink = name(k_height)
    pad_l, pad_t, pad_r, pad_b = 110, 170, 250, 110
    width = pad_l + k.shape[1] + gap + w.shape[1] + pad_r
    height = pad_t + max(k.shape[0], k.shape[0] - sink - base + w.shape[0]) + 10 + pad_b
    c = canvas(width, height)
    base_y = pad_t + k.shape[0] - sink
    draw_on(c, lambda d: axes(d, (pad_l - 60, base_y + 8), (pad_l - 60, width - 82), (12, height - 30),
                              p['gold'], 4, 9, 66))
    paint(c, k, pad_l, pad_t, p['ink'])
    wx, wy = pad_l + k.shape[1] + gap, base_y - base
    paint(c, w, wx, wy, p['ink'])
    f = resize(F_CROP, k_height * 0.95 / F_CROP.shape[0])
    fx = wx + w.shape[1] - int(f.shape[1] * 0.22)
    fy = max(0, wy - int(f.shape[0] * 0.55) + int(k_height * 0.25))
    paint(c, f, fx, fy, p['gold'])
    return to_image(c)


def vertical(theme, scale=2.0, k_height=230):
    p = THEMES[theme]
    tw, th = int(FRAME_W * scale), int(K_FULL.shape[0] * scale)
    k, w, base, gap, sink = name(k_height)
    width = max(tw, k.shape[1] + gap + w.shape[1] + 200)
    height = th + 60 + max(k.shape[0], k.shape[0] - sink - base + w.shape[0]) + 90
    c = canvas(width, height)
    ox = (width - tw) // 2
    o = (ox + int(AXIS_ORIGIN[0] * scale), int(AXIS_ORIGIN[1] * scale))
    draw_on(c, lambda d: axes(d, o, (ox + int(35 * scale), ox + int(692 * scale)), (int(34 * scale), th),
                              p['gold'], 3, 8, int(38 * scale)))
    paint(c, resize(K_FULL, scale), ox, 0, p['ink'])
    paint(c, resize(F_FULL, scale), ox, 0, p['gold'])
    nx, ny = (width - (k.shape[1] + gap + w.shape[1])) // 2, th + 60
    paint(c, k, nx, ny, p['ink'])
    paint(c, w, nx + k.shape[1] + gap, ny + k.shape[0] - sink - base, p['ink'])
    return to_image(c)


def icon(theme, size=1024, curve=True, axes_on=True, tile=True):
    """The K, quill and axes on a rounded tile, with the data curve climbing to the quill."""
    p = THEMES[theme]
    big = 1024
    c = canvas(big, big)
    inset, radius = 61, 220
    if tile:
        mask = Image.new('L', (big, big))
        ImageDraw.Draw(mask).rounded_rectangle([inset, inset, big - inset, big - inset], radius, fill=255)
        m = np.asarray(mask).astype(np.float32) / 255
        fill = np.empty((big, big, 3), np.float32)
        fill[:] = p['tile']
        if p['grain']:
            g = cv2.GaussianBlur(rng(44).standard_normal((big, big)).astype(np.float32), (0, 0), 0.8)
            fill += (g * 3.2)[..., None]
        c[..., :3], c[..., 3] = fill, m
        draw_on(c, lambda d: d.rounded_rectangle([inset, inset, big - inset, big - inset], radius,
                                                 outline=p['border'], width=3))
    group = np.maximum(K_FULL, F_FULL)
    _, (gx0, gy0) = crop(group)
    g, _ = crop(group)
    s = big * 0.66 / max(g.shape)
    kx = (big - int(g.shape[1] * s)) // 2 + 6
    ky = (big - int(g.shape[0] * s)) // 2
    k = resize(K_FULL[gy0:gy0 + g.shape[0], gx0:gx0 + g.shape[1]], s)
    f = resize(F_FULL[gy0:gy0 + g.shape[0], gx0:gx0 + g.shape[1]], s)
    ox, oy = kx + int((AXIS_ORIGIN[0] - gx0) * s), ky + int((AXIS_ORIGIN[1] - gy0) * s)
    if axes_on:
        draw_on(c, lambda d: axes(d, (ox, oy), (int(big * 0.14), int(big * 0.86)), (int(big * 0.14),
                                  int(big * 0.86)), p['gold'], 5, 0, 1, alpha=150, ticks=False))
    if curve:
        fy, fx = np.where(f > 0.3)
        j = np.argmin(fy - fx * 0.3)  # the quill's tip
        tip = (kx + fx[j] - int(big * 0.07), ky + fy[j] + int(big * 0.01))
        draw_on(c, lambda d: data_curve(d, (ox + int(big * 0.05), oy - int(big * 0.03)), tip, -big * 0.07,
                                        (0.3, 0.62, 0.9), p['gold'], 4, big / 110))
    paint(c, k, kx, ky, p['ink'])
    paint(c, f, kx, ky, p['gold'])
    img = to_image(c)
    return img if size == big else img.resize((size, size), Image.Resampling.LANCZOS)


def fit(img, max_w, max_h):
    s = min(max_w / img.width, max_h / img.height, 1)
    return img if s == 1 else img.resize((round(img.width * s), round(img.height * s)), Image.Resampling.LANCZOS)


def overview(theme, icon_img, vert, horiz):
    p = THEMES[theme]
    h = 760
    parts = [fit(icon_img, 520, 520), fit(vert, 760, 640), fit(horiz, 1400, 560)]
    w = sum(i.width for i in parts) + 120 * (len(parts) + 1)
    sheet = Image.new('RGBA', (w, h), (*p['paper'], 255))
    x = 120
    for part in parts:
        sheet.alpha_composite(part, (x, (h - part.height) // 2))
        x += part.width + 120
    return sheet.convert('RGB')


def save(img, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, optimize=True)


def main():
    for theme in THEMES:
        h, v, i = horizontal(theme), vertical(theme), icon(theme)
        save(h, LOGO / f'kinquiria-horizontal-{theme}.png')
        save(v, LOGO / f'kinquiria-vertical-{theme}.png')
        save(i, LOGO / f'kinquiria-icon-{theme}.png')
        for px in (16, 32, 64, 128, 256, 512):
            # Below 128 px the curve and axes turn to noise; the K and quill alone stay legible.
            small = px < 128
            save(icon(theme, px, curve=not small, axes_on=not small),
                 LOGO / f'icon-sizes/kinquiria-icon-{theme}-{px}.png')
        save(overview(theme, i, v, h), LOGO / f'overview-{theme}.png')
        save(fit(h, 1400, 560), MOCKUP_ASSETS / f'kinquiria-horizontal-{theme}.png')
        save(fit(v, 900, 900), MOCKUP_ASSETS / f'kinquiria-vertical-{theme}.png')
        save(icon(theme, 256), MOCKUP_ASSETS / f'kinquiria-icon-{theme}.png')
        save(icon(theme, 256), APP / f'src/renderer/assets/kinquiria-icon-{theme}.png')
    save(icon('light', 512), APP / 'assets/icon.png')
    print('Logo files written.')


if __name__ == '__main__':
    main()
