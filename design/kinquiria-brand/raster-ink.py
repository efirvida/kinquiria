"""Build the fourth identity study as raster artwork, not SVG lettering.

Pinyon Script and Kaushan Script: SIL Open Font License, bundled beside
unmodified fonts from https://github.com/google/fonts/tree/main/ofl/.
Run from the repository root with Python and Pillow. All texture uses fixed seeds.
The navy/gold/ivory palette belongs to the proposed illustration, not UI tokens.
"""
from pathlib import Path
import base64
import hashlib
import math
import random
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
ASSETS = HERE / 'assets'
FONT = ASSETS / 'fonts/PinyonScript-Regular.ttf'
ICON_FONT = ASSETS / 'fonts/KaushanScript-Regular.ttf'
INK = (20, 25, 57)
GOLD = (167, 139, 87)
IVORY = (246, 242, 229)
RESAMPLE = Image.Resampling.LANCZOS


def noise(size, seed, cell=1):
    rng = random.Random(seed)
    small = (max(1, size[0] // cell), max(1, size[1] // cell))
    image = Image.frombytes('L', small, rng.randbytes(small[0] * small[1]))
    return image.resize(size, Image.Resampling.BICUBIC)


def paper(size):
    fine = noise(size, 44)
    cloud = noise(size, 89, 36).filter(ImageFilter.GaussianBlur(5))
    fiber = noise(size, 121, 3)
    grain = Image.blend(Image.blend(fine, cloud, .6), fiber, .25)
    channels = [grain.point(lambda p, c=c: max(0, min(255, int(c + (p - 128) * .075)))) for c in IVORY]
    return Image.merge('RGB', channels).convert('RGBA')


def lettering(text, target, size, seed, font_path=FONT):
    font = ImageFont.truetype(str(font_path), size)
    stroke = max(1, round(size * .006))
    box = font.getbbox(text, stroke_width=stroke)
    mask = Image.new('L', (box[2] - box[0] + 32, box[3] - box[1] + 32))
    ImageDraw.Draw(mask).text((16 - box[0], 16 - box[1]), text, font=font, fill=255,
                             stroke_width=stroke, stroke_fill=255)
    mask = mask.crop(mask.getbbox())
    scale = min(target[0] / mask.width, target[1] / mask.height)
    mask = mask.resize((round(mask.width * scale), round(mask.height * scale)), RESAMPLE)
    # Uneven pigment is clipped by the real typeface mask, never drawn as fake joins.
    pigment = noise(mask.size, seed, 48).point(lambda p: int(207 + p * .185))
    # Worn borders, not white speckles / a glitter texture across the whole letter.
    edge = ImageChops.subtract(mask, mask.filter(ImageFilter.MinFilter(5)))
    edge_wear = ImageChops.multiply(edge, noise(mask.size, seed + 1, 3))
    mask = ImageChops.subtract(mask, edge_wear.point(lambda p: int(p * .65)))
    mask = ImageChops.multiply(mask, pigment)
    return mask


def ink_layer(mask, seed):
    texture = noise(mask.size, seed, 22)
    channels = [texture.point(lambda p, c=c: int(c + p * .045)) for c in INK]
    result = Image.merge('RGB', channels).convert('RGBA')
    result.putalpha(mask)
    return result


def feather(canvas, base, tip, width, seed):
    """A raster feather with an asymmetric outline, barbs and a continuous shaft."""
    rng = random.Random(seed)
    sx, sy = base
    ex, ey = tip
    dx, dy = ex - sx, ey - sy
    length = math.hypot(dx, dy)
    nx, ny = -dy / length, dx / length

    def center(t):
        bow = math.sin(math.pi * t) * width * .18
        return sx + dx * t + nx * bow, sy + dy * t + ny * bow

    def spread(t, side):
        amount = math.sin(math.pi * t) ** .85 * width
        # A few missing barbs, not a repeated saw-tooth leaf silhouette.
        for at, depth, span in ((.23, .24, .025), (.43, .32, .02), (.68, .2, .02)):
            if side * (1 if at < .5 else -1) > 0 and abs(t - at) < span:
                amount *= 1 - depth * (1 - abs(t - at) / span)
        return amount * (1 if side > 0 else .68)

    points = []
    for side, steps in ((1, range(5, 101)), (-1, range(100, 4, -1))):
        for step in steps:
            t = step / 100
            x, y = center(t)
            w = spread(t, side) + rng.uniform(-.65, .65)
            points.append((x + nx * w * side, y + ny * w * side))
    mask = Image.new('L', canvas.size)
    d = ImageDraw.Draw(mask)
    d.polygon(points, fill=255)
    shaft = [center(t / 100) for t in range(0, 101)]
    d.line(shaft, fill=255, width=max(2, round(width * .055)))
    # Fine channels expose the paper / transparent background through the vane.
    for t in (.24, .37, .51, .64, .77):
        x, y = center(t)
        for side in (-1, 1):
            end_t = min(.96, t + .15)
            bx, by = center(end_t)
            w = spread(end_t, side) * .87
            d.line([(x + nx * side * 1.5, y + ny * side * 1.5),
                    (bx + nx * w * side, by + ny * w * side)], fill=0,
                   width=max(1, round(width * .022)))
    # A narrow exposed central quill separates two vanes; keep its tip continuous.
    d.line(shaft[10:96], fill=0, width=max(2, round(width * .035)))
    d.line(shaft[:12], fill=255, width=max(2, round(width * .055)))
    gold_texture = noise(canvas.size, seed + 1, 18)
    channels = [gold_texture.point(lambda p, c=c: max(0, min(255, int(c + (p - 128) * .08)))) for c in GOLD]
    layer = Image.merge('RGB', channels).convert('RGBA')
    layer.putalpha(mask)
    canvas.alpha_composite(layer)


def axes(canvas, cross, extent, alpha=185, line=2):
    x, y = cross
    left, top, right, bottom = extent
    layer = Image.new('RGBA', canvas.size)
    d = ImageDraw.Draw(layer)
    color = (*GOLD, alpha)
    d.line([(left, y), (right, y)], fill=color, width=line)
    d.line([(x, top), (x, bottom)], fill=color, width=line)
    arrow = max(8, line * 4)
    d.polygon([(x, top), (x - arrow / 2, top + arrow * 1.8), (x, top + arrow * 1.2),
               (x + arrow / 2, top + arrow * 1.8)], fill=color)
    d.polygon([(right, y), (right - arrow * 1.8, y - arrow / 2),
               (right - arrow * 1.2, y), (right - arrow * 1.8, y + arrow / 2)], fill=color)
    canvas.alpha_composite(layer)


def exit_point(mask, offset, lower=.62):
    """Attach the feather to a real ink pixel in the final letter's lower exit."""
    threshold = mask.point(lambda p: 255 if p > 125 else 0)
    candidates = []
    # A swash can return toward the center; do not assume its lower exit is
    # inside the rightmost 30 percent of the glyph's bounding box.
    start = round(mask.width * .40)
    for y in range(round(mask.height * lower), min(mask.height, round(mask.height * .94))):
        row = threshold.crop((start, y, mask.width, y + 1)).getbbox()
        if row:
            candidates.append((start + row[2] - 1, y))
    x, y = max(candidates, key=lambda p: (p[0], -p[1]))
    return offset[0] + x, offset[1] + y


def with_paper(mark, rounded=False):
    result = paper(mark.size)
    result.alpha_composite(mark)
    if rounded:
        mask = Image.new('L', mark.size)
        ImageDraw.Draw(mask).rounded_rectangle((8, 8, mark.width - 8, mark.height - 8),
                                               radius=round(mark.width * .19), fill=255)
        result.putalpha(mask)
    return result


ASSETS.mkdir(parents=True, exist_ok=True)
# The large brush initial and connected signature share pigment and feather treatment.
icon = Image.new('RGBA', (1024, 1024))
k = lettering('K', (650, 710), 1400, 220, ICON_FONT)
k_position = ((1024 - k.width) // 2 - 65, (1024 - k.height) // 2)
icon.alpha_composite(ink_layer(k, 225), k_position)
base = exit_point(k, k_position, .58)
feather(icon, base, (930, max(200, base[1] - 330)), 53, 330)
axes(icon, (430, 500), (100, 112, 947, 890), alpha=192, line=2)
icon.save(ASSETS / 'kinquiria-icon-transparent.png')
with_paper(icon, rounded=True).save(ASSETS / 'kinquiria-icon-paper.png')

logo = Image.new('RGBA', (2400, 950))
word = lettering('Kinquiria', (2010, 630), 1000, 440)
word_position = (90, 180)
logo.alpha_composite(ink_layer(word, 445), word_position)
base = exit_point(word, word_position, .42)
feather(logo, base, (2315, max(90, base[1] - 330)), 60, 550)
# Construction cross stays around the initial; it never becomes a graph of data.
axes(logo, (325, 450), (100, 95, 660, 820), alpha=180, line=2)
logo.save(ASSETS / 'kinquiria-logo-transparent.png')
with_paper(logo).save(ASSETS / 'kinquiria-logo-paper.png')


def data_image(name):
    return 'data:image/png;base64,' + base64.b64encode((ASSETS / name).read_bytes()).decode('ascii')


tokens = (ROOT / 'docs/design/tokens.css').read_text()
icon_uri = data_image('kinquiria-icon-paper.png')
logo_uri = data_image('kinquiria-logo-paper.png')
css = '''
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:14px/1.5 var(--font-sans);font-family: var(--font-sans)}
main{max-width:1320px;margin:auto;padding:32px 40px}header{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:16px}
.label{font:11px var(--font-mono);letter-spacing:.09em;text-transform:uppercase;color:var(--ink-muted)}
button{font:inherit;background:var(--surface);color:var(--ink);border:1px solid var(--border-strong);border-radius:var(--radius-control);padding:8px 12px;cursor:pointer}
:focus-visible{outline:2px solid var(--primary);outline-offset:4px}h1{font:400 32px/1.2 var(--font-serif);margin:28px 0 8px}.intro{color:var(--ink-muted);margin:0 0 28px;font-size:16px}
.artwork{display:grid;grid-template-columns:330px 1fr;gap:24px;align-items:center}.icon{display:block;width:100%;height:auto}.signature{display:block;width:100%;height:auto;border-radius:var(--radius-card)}
.icon-panel,.logo-panel{min-width:0}.caption{color:var(--ink-muted);font-size:12px;margin:12px 0 0}.caption strong{color:var(--ink)}
footer{display:grid;grid-template-columns:1fr 1fr;gap:40px;border-top:1px solid var(--border);margin-top:28px;padding-top:24px}.sizes{display:flex;align-items:flex-end;gap:24px;margin-top:20px}.size{display:grid;gap:8px;text-align:center;font:11px var(--font-mono);color:var(--ink-muted)}
.size img{image-rendering:auto}.note{color:var(--ink-muted);font-size:12px;max-width:62ch}h2{font-size:14px;margin:0 0 12px}a{color:var(--primary)}
@media(max-width:800px){main{padding:24px}.artwork,footer{grid-template-columns:1fr}.icon-panel{max-width:300px}.sizes{gap:18px}}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
'''
sizes = ''.join(f'<div class="size"><img src="{icon_uri}" width="{n}" height="{n}" alt="Kinquiria icon at {n} pixels"><span>{n} px</span></div>' for n in (16, 24, 32, 64))
html = f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kinquiria — Ink, worked by hand</title><style>{tokens}\n{css}</style></head><body>
<main><header><span class="label">Kinquiria / Identity study / 04 / Raster</span><button id="theme-toggle" type="button">Switch to dark</button></header>
<h1>Human-led science. AI-assisted.</h1><p class="intro">Good science, thoughtfully built.</p>
<section class="artwork" aria-label="Raster identity proposal"><div class="icon-panel"><img class="icon" src="{icon_uri}" width="1024" height="1024" alt="Kinquiria: a worn navy calligraphic K, gold writing feather and coordinate axes on ivory paper"><p class="caption"><strong>The icon.</strong> Ink with weight. A feather at the exit stroke. Coordinate lines that stay visible.</p></div>
<div class="logo-panel"><img class="signature" src="{logo_uri}" width="2400" height="950" alt="Kinquiria written in textured navy calligraphy with a gold feather at the end and gold construction axes at the initial"><p class="caption"><strong>The full signature.</strong> Real connected calligraphy, with pigment variation and paper tooth — no improvised letter joins.</p></div></section>
<footer><section aria-label="Actual icon sizes"><h2>Small-size reality check</h2><div class="sizes">{sizes}</div><p class="note">The full mark is shown without optical simplification. Paper grain and fine axes disappear first at 16–24 px; a final small icon needs its own reduction.</p></section>
<section aria-label="Artwork method and limitations"><h2>A new raster direction, not a final painting</h2><p class="note">Brush initial: Kaushan Script. Signature: Pinyon Script. Both SIL Open Font License. Composed and textured locally with Pillow. Not AI-generated painting, not a reproduction of the supplied reference. Navy, gold and ivory are proposed artwork colors; the surrounding UI retains the existing design tokens.</p><p class="note">PNG masters: 1024 × 1024 icon and 2400 × 950 signature, with paper-backed and transparent versions. Earlier directions remain unchanged.</p></section></footer></main>
<script>const root=document.documentElement;root.dataset.theme=new URLSearchParams(location.search).get('theme')==='dark'?'dark':'light';const button=document.getElementById('theme-toggle');function sync(){{button.textContent=root.dataset.theme==='dark'?'Switch to light':'Switch to dark';}}button.addEventListener('click',()=>{{root.dataset.theme=root.dataset.theme==='dark'?'light':'dark';sync();}});sync();</script></body></html>\n'''
(HERE / '04-worn-ink.html').write_text(html)
print('Created new raster proposal using Pinyon Script (OFL).')
for path in sorted(ASSETS.glob('kinquiria-*.png')):
    with Image.open(path) as image:
        print(path.relative_to(ROOT), image.size, image.mode, hashlib.sha256(path.read_bytes()).hexdigest()[:16])
print('Artboard is self-contained; previous artboards and canonical mockups were not touched.')
