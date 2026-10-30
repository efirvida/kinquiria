"""Generate offline identity studies; apply only the provisional brand to mockups.

Run from the repository root: python design/kinquiria-brand/build.py
The pre-edit invariant capture in verify.py protects all non-brand markup.
"""
from pathlib import Path
import json
import re

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).parent
MOCKUPS = ROOT / 'docs/design/mockups'
TOKENS = (ROOT / 'docs/design/tokens.css').read_text()
HEADLINE = 'From first question to scientific work.'
TAGLINE = HEADLINE + ' Human-led. AI-assisted.'

QUILL = '''<rect width="24" height="24" rx="6" style="fill:var(--primary)"/>
      <path d="M6.8 16.8C5.2 12.2 9.5 4.2 19.1 4.5C19.4 13.5 12.7 18.7 6.8 16.8Z" style="fill:var(--on-primary)"/>
      <path d="M5 20L15.5 8.5M8.5 15.7L12.2 15.4M11.3 12.6L15 12.3" style="fill:none;stroke:var(--primary);stroke-width:1.35;stroke-linecap:round"/>
      <path d="M5 20L7.4 17.4" style="fill:none;stroke:var(--on-primary);stroke-width:1.5;stroke-linecap:round"/>'''
NIB = '''<rect width="24" height="24" rx="6" style="fill:var(--primary)"/>
      <path d="M5.5 18.5L8.2 8.2L17.7 4.5L19.5 6.3L15.8 15.8Z" style="fill:var(--on-primary)"/>
      <path d="M5.5 18.5L12.8 11.2" style="fill:none;stroke:var(--primary);stroke-width:1.4;stroke-linecap:round"/>
      <circle cx="13.1" cy="10.9" r="1.5" style="fill:var(--primary)"/>
      <path d="M5.5 20H17" style="fill:none;stroke:var(--on-primary);stroke-width:1.2;stroke-linecap:round"/>'''
KQUILL = '''<rect width="24" height="24" rx="6" style="fill:var(--primary)"/>
      <path d="M7 5V19M7 13L17.5 19" style="fill:none;stroke:var(--on-primary);stroke-width:2;stroke-linecap:round;stroke-linejoin:round"/>
      <path d="M8.3 12.4C8.7 7.3 12.7 4.5 18.5 5C18.4 10.3 14.7 13.5 8.3 12.4Z" style="fill:var(--on-primary)"/>
      <path d="M9.5 11.2L15.5 7.5" style="fill:none;stroke:var(--primary);stroke-width:1.3;stroke-linecap:round"/>'''
MARK = '''<symbol id="mark" viewBox="0 0 24 24" data-brand="kinquiria-k">
      <image href="assets/kinquiria-icon-light.png" width="24" height="24" style="display:var(--mark-light)"/>
      <image href="assets/kinquiria-icon-dark.png" width="24" height="24" style="display:var(--mark-dark)"/>
    </symbol>'''  # owner-supplied logo; the quill studies below stay as alternatives
DIRECTIONS = [
    ('01-open-quill.html', 'The open quill', 'Author-led research', QUILL,
     'A geometric feather becomes a deliberate stroke. Authorship and careful work, without a robot or a claim of certainty.',
     'Most direct connection to the feather brief; can suggest a writing-only product without the full-workflow headline.'),
    ('02-deliberate-nib.html', 'The deliberate nib', 'Precision in practice', NIB,
     'A compact pen nib and an unfinished line. An instrument in your hands, not an autonomous author.',
     'Strong at small sizes and in one color; more conventional and closer to writing-app imagery.'),
    ('03-quill-monogram.html', 'The quill monogram', 'A distinctive initial', KQUILL,
     'A feather forms the upper arm of a K. The initial anchors the mark to Kinquiria rather than to a generic writing tool.',
     'More name-specific; the small feather is less immediately recognizable at 16 px.'),
]

CSS = '''
* { box-sizing: border-box; }
html { color-scheme: light; }
html[data-theme="dark"] { color-scheme: dark; }
body { margin: 0; background: var(--paper); color: var(--ink); font-family: var(--font-sans); line-height: 1.5; }
button, a { font: inherit; }
:focus-visible { outline: 2px solid var(--primary); outline-offset: 4px; }
.board { max-width: 1320px; padding: 40px; margin: auto; }
.top { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border); padding-bottom: 20px; }
.eyebrow, .label { font: 500 11px var(--font-mono); text-transform: uppercase; letter-spacing: .1em; color: var(--ink-muted); }
.top p { margin: 0; }
button { padding: 8px 12px; border: 1px solid var(--border-strong); background: var(--surface); color: var(--ink); border-radius: var(--radius-control); cursor: pointer; }
.hero { display: grid; grid-template-columns: 1.4fr 1fr; align-items: center; gap: 48px; padding: 52px 0 44px; }
.lockup { display: flex; align-items: center; gap: 20px; }
.wordmark { font-size: clamp(32px, 4.4vw, 60px); font-weight: 600; letter-spacing: -.035em; margin: 0; line-height: 1.1; }
.hero-mark { width: 100px; height: 100px; flex: none; }
h2 { font-size: 16px; margin: 0 0 8px; }
.statement { font: 400 32px/1.2 var(--font-serif); margin: 28px 0 12px; max-width: 22ch; }
.support { color: var(--ink-muted); font-size: 16px; margin: 0; }
.thesis { border-left: 1px solid var(--border-strong); padding-left: 28px; }
.thesis p { color: var(--ink-muted); max-width: 37ch; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
.card { padding: 24px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-card); }
.card .label { display: block; margin-bottom: 20px; }
.sizes { display: flex; align-items: end; gap: 28px; min-height: 100px; }
.size { display: grid; justify-items: center; gap: 12px; color: var(--ink-muted); font: 11px var(--font-mono); }
.mono-samples { display: flex; gap: 16px; }
.mono-tile { display: grid; place-items: center; width: 100px; height: 100px; border-radius: var(--radius-card); }
.mono-tile svg { width: 64px; height: 64px; }
.mono-ink { --primary: var(--ink); --on-primary: var(--surface); background: var(--surface); border: 1px solid var(--border); }
.mono-reverse { --primary: var(--surface); --on-primary: var(--ink); background: var(--ink); }
.preview { grid-column: 1 / -1; padding: 0; overflow: hidden; }
.shell { display: flex; justify-content: space-between; align-items: center; padding: 10px 16px; border-bottom: 1px solid var(--border); background: var(--paper); }
.shell-brand { display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 600; }
.shell-brand svg { width: 20px; height: 20px; }
.project { color: var(--ink-muted); font: 12px var(--font-mono); }
.preview-body { display: flex; align-items: center; justify-content: space-between; padding: 28px; gap: 28px; }
.preview-body p { margin: 4px 0; }
.preview-title { font: 24px var(--font-serif); }
.preview-policy { color: var(--ink-muted); font-size: 13px; max-width: 34ch; }
.footer { display: flex; justify-content: space-between; gap: 28px; margin-top: 24px; color: var(--ink-muted); font-size: 12px; }
.footer p { margin: 0; max-width: 78ch; }
a { color: var(--primary); }
@media (max-width: 800px) { .board { padding: 24px; } .hero, .grid { grid-template-columns: 1fr; } .hero { gap: 24px; } .preview-body, .footer { flex-direction: column; align-items: start; } .wordmark { font-size: 36px; } .hero-mark { width: 64px; height: 64px; } }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
'''
SCRIPT = '''
const root = document.documentElement;
const theme = new URLSearchParams(location.search).get('theme');
root.dataset.theme = theme === 'dark' ? 'dark' : 'light';
const toggle = document.getElementById('theme-toggle');
function sync() { toggle.textContent = root.dataset.theme === 'dark' ? 'Switch to light' : 'Switch to dark'; }
toggle.addEventListener('click', () => { root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark'; sync(); });
sync();
'''


def board(direction):
    file, title, subtitle, drawing, rationale, tradeoff = direction
    sizes = ''.join(f'<div class="size"><svg width="{n}" height="{n}" aria-hidden="true"><use href="#brand"/></svg><span>{n} px</span></div>' for n in (16, 20, 24, 32, 64))
    return f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Kinquiria — {title}</title>
<style>{TOKENS}\n{CSS} .sel-row {{ display: flex; align-items: end; gap: 48px; flex-wrap: wrap; margin: 20px 0; }} .selected {{ margin-bottom: 28px; }} .studies {{ margin: 8px 0 16px; color: var(--ink-muted); }}</style></head><body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><symbol id="brand" viewBox="0 0 24 24">{drawing}</symbol></defs></svg>
<main class="board">
<header class="top"><p class="eyebrow">Kinquiria / Identity study / {file[:2]}</p><button id="theme-toggle" type="button">Switch to dark</button></header>
<section class="hero" aria-label="Brand direction">
<div><div class="lockup"><svg class="hero-mark" role="img" aria-label="{title}"><use href="#brand"/></svg><h1 class="wordmark">Kinquiria</h1></div><p class="statement">{HEADLINE}</p><p class="support">Human-led. AI-assisted.</p></div>
<div class="thesis"><p class="eyebrow">{subtitle}</p><h2>{title}</h2><p>{rationale}</p><p>Questions, methods, experiments, analysis and scientific communication belong in one research workspace. You lead the work; AI contributes when you choose.</p></div>
</section>
<div class="grid">
<section class="card" aria-label="Small size legibility"><h2 class="label">One mark, every working size</h2><div class="sizes">{sizes}</div></section>
<section class="card" aria-label="Monochrome logo"><h2 class="label">Single-color / Reversed</h2><div class="mono-samples"><div class="mono-tile mono-ink"><svg aria-hidden="true"><use href="#brand"/></svg></div><div class="mono-tile mono-reverse"><svg aria-hidden="true"><use href="#brand"/></svg></div></div></section>
<section class="card preview" aria-label="Workbench identity sample"><div class="shell"><div class="shell-brand"><svg aria-hidden="true"><use href="#brand"/></svg>Kinquiria</div><span class="project">Blade fatigue study</span></div><div class="preview-body"><div><p class="label">Your research, your direction</p><p class="preview-title">From question to contribution.</p><p class="support">Plan, explore, test, interpret and communicate.</p></div><p class="preview-policy">Human judgment stays central. AI assistance is a choice, not a requirement.</p></div></section>
</div>
<footer class="footer"><p><strong>Tradeoff:</strong> {tradeoff}</p><p>Provisional brand / no domain required</p></footer>
</main><script>{SCRIPT}</script></body></html>\n'''

for direction in DIRECTIONS:
    (HERE / direction[0]).write_text(board(direction))
manifest = {'title': 'Kinquiria — human-led science', 'brief': 'Independent identity for the full scientific research lifecycle. A writing feather expresses authorship and deliberate work; AI collaborates without directing. Compare three marks using the existing light/dark system. The open quill is provisionally applied to the canonical mockups.', 'artboards': [
    {'file': d[0], 'title': d[1], 'tradeoff': d[5], 'width': 1440, 'height': 1000} for d in DIRECTIONS]}
(HERE / 'design.json').write_text(json.dumps(manifest, indent=2) + '\n')

for page in sorted(MOCKUPS.glob('*.html')):
    if page.name == 'mark-options.html':
        continue
    source = page.read_text()
    source = re.sub(r'<symbol id="mark".*?</symbol>', lambda _: MARK, source, flags=re.S)
    source = source.replace('<!-- The mark: a geometric lowercase g whose ear is a node (option C, provisional) -->', '<!-- The mark: Kinquiria open quill (provisional identity direction) -->')
    source = source.replace('<span class="a">gentle</span> <span class="b">science</span>', '<span class="b">Kinquiria</span>')
    source = source.replace('Gentle Science', 'Kinquiria')
    source = source.replace('A research workbench that keeps track of what you know and why.', TAGLINE)
    if page.name == 'index.html':
        source = source.replace('Workbench mockups', 'Kinquiria mockups')
        source = source.replace('<strong>The name and the mark are provisional.</strong> The owner has not decided either. These pages use “gentle science” and a placeholder mark, written in one place per page so that replacing them changes nothing else.', '<strong>Kinquiria is the working name.</strong> The open-quill mark is a provisional direction for human-led, AI-assisted science, from the first question to scientific work. Compare the three directions in <a href="mark-options.html">mark options</a>.')
    if page.name == 'styleguide.html':
        source = source.replace('A geometric lowercase <em>g</em> in the primary teal, whose ear is a node (provisional, option C of <a href="mark-options.html">mark options</a>). The name is set as <em>gentle</em> in regular weight and <em>science</em> in semibold.', 'A geometric writing feather in the primary teal, with an open stroke for authorship and deliberate work. The provisional direction is the open quill from <a href="mark-options.html">mark options</a>. Set <em>Kinquiria</em> as one word in semibold; never isolate or capitalize “IA”.')
    page.write_text(source)

# The existing comparison route remains usable without the canvas or external assets.
comparison_cards = []
for file, title, subtitle, drawing, rationale, tradeoff in DIRECTIONS:
    comparison_cards.append(f'<section class="card"><p class="eyebrow">{subtitle}</p><svg width="96" height="96" role="img" aria-label="{title}" viewBox="0 0 24 24">{drawing}</svg><h2>{title}</h2><p>{rationale}</p><p class="support">{tradeoff}</p><p><a href="../../../design/kinquiria-brand/{file}">Inspect sizes and workbench lockup</a></p></section>')
comparison = f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Mark options — Kinquiria</title><style>{TOKENS}\n{CSS}\n.grid {{ grid-template-columns: repeat(3, 1fr); }} .card h2 {{ margin-top: 20px; }} .card p {{ margin-bottom: 20px; }} @media(max-width:800px) {{ .grid {{ grid-template-columns:1fr; }} }}</style></head><body><main class="board"><header class="top"><p class="eyebrow">Kinquiria / Mark options</p><button id="theme-toggle" type="button">Switch to dark</button></header><section class="hero"><div><h1 class="wordmark">Kinquiria</h1><p class="statement">{HEADLINE}</p><p class="support">Human-led. AI-assisted.</p></div><div class="thesis"><h2>The mark is chosen.</h2><p>The owner-supplied logo is applied to the mockups. The three vector studies below are kept only as history.</p><a href="welcome.html">See the Welcome mockup</a></div></section><svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><symbol id="mark" viewBox="0 0 24 24" data-brand="kinquiria-k"><image href="assets/kinquiria-icon-light.png" width="24" height="24" style="display:var(--mark-light)"/><image href="assets/kinquiria-icon-dark.png" width="24" height="24" style="display:var(--mark-dark)"/></symbol></defs></svg><section class="selected card" aria-labelledby="h-selected"><p class="eyebrow">Selected</p><h2 id="h-selected">The owner-supplied logo</h2><p>A brush-drawn K crossed by coordinate axes, with a gold quill. Icon, vertical and horizontal lockups, in light and dark.</p><div class="sel-row"><div class="size"><span><img src="assets/kinquiria-icon-light.png" alt="Kinquiria icon" width="96" height="96" style="display:var(--mark-light)"><img src="assets/kinquiria-icon-dark.png" alt="Kinquiria icon" width="96" height="96" style="display:var(--mark-dark)"></span>Icon</div><div class="size"><span><img src="assets/kinquiria-vertical-light.png" alt="Kinquiria logo, vertical" height="200" style="display:var(--mark-light)"><img src="assets/kinquiria-vertical-dark.png" alt="Kinquiria logo, vertical" height="200" style="display:var(--mark-dark)"></span>Vertical</div><div class="size"><span><img src="assets/kinquiria-horizontal-light.png" alt="Kinquiria logo, horizontal" height="120" style="display:var(--mark-light)"><img src="assets/kinquiria-horizontal-dark.png" alt="Kinquiria logo, horizontal" height="120" style="display:var(--mark-dark)"></span>Horizontal</div></div><div class="sizes" aria-label="Icon sizes"><div class="size"><svg width="16" height="16" aria-hidden="true" viewBox="0 0 24 24"><use href="#mark"/></svg>16</div><div class="size"><svg width="24" height="24" aria-hidden="true" viewBox="0 0 24 24"><use href="#mark"/></svg>24</div><div class="size"><svg width="32" height="32" aria-hidden="true" viewBox="0 0 24 24"><use href="#mark"/></svg>32</div><div class="size"><svg width="48" height="48" aria-hidden="true" viewBox="0 0 24 24"><use href="#mark"/></svg>48</div></div></section><h2 class="studies">Earlier studies (superseded)</h2><div class="grid">{''.join(comparison_cards)}</div></main><script>{SCRIPT}</script></body></html>\n'''
(MOCKUPS / 'mark-options.html').write_text(comparison)
print('Built 3 offline identity artboards and comparison page; applied provisional quill/name across 33 mockups.')
