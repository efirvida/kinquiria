"""Check mockup identity and preserve non-brand controls, scripts and layout."""
from pathlib import Path
import hashlib
import json
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
MOCKUPS = ROOT / 'docs/design/mockups'
BASELINE = ROOT / '.playwright-mcp/kinquiria-brand-before.json'
TAGLINE = 'From first question to scientific work. Human-led. AI-assisted.'


def invariant(text):
    text = re.sub(r'<symbol id="mark".*?</symbol>', '<symbol id="mark"/>', text, flags=re.S)
    text = re.sub(r'<!-- The mark:.*?-->', '', text)
    text = text.replace('<span class="a">gentle</span> <span class="b">science</span>', '<span class="b">Kinquiria</span>')
    text = text.replace('Gentle Science', 'Kinquiria')
    text = text.replace('A research workbench that keeps track of what you know and why.', TAGLINE)
    if '<title>Style guide' in text:
        text = re.sub(r'(<h2 id="h-mark">Mark and name</h2>\s*)<p class="lead">.*?</p>', r'\1<BRAND-DESCRIPTION/>', text, flags=re.S)
    if '<title>Mockups' in text:
        text = text.replace('Workbench mockups', 'Kinquiria mockups')
        text = re.sub(r'(<aside class="callout is-tight" aria-label="Name and mark">.*?<p>).*?(</p>)', r'\1<BRAND-NOTE/>\2', text, flags=re.S)
    return hashlib.sha256(text.encode()).hexdigest()


pages = sorted(p for p in MOCKUPS.glob('*.html') if p.name != 'mark-options.html')
if '--capture' in sys.argv:
    BASELINE.parent.mkdir(parents=True, exist_ok=True)
    BASELINE.write_text(json.dumps({p.name: invariant(p.read_text()) for p in pages}, indent=2) + '\n')
    print(f'Captured non-brand invariants for {len(pages)} existing mockups.')
    sys.exit(0)

for page in pages:
    source = page.read_text()
    assert 'Gentle Science' not in source, f'{page.name}: old product name'
    assert '<span class="a">gentle</span>' not in source, f'{page.name}: old lockup'
    assert '<span class="b">Kinquiria</span>' in source, f'{page.name}: missing wordmark'
    assert 'data-brand="kinquiria-k"' in source, f'{page.name}: missing quill'
    assert source.count('<symbol id="mark"') == 1, f'{page.name}: mark definition count'
    if page.name in ('welcome.html', 'startup.html'):
        assert TAGLINE in source, f'{page.name}: full-workflow headline'
    if BASELINE.exists():
        baseline = json.loads(BASELINE.read_text())
        assert invariant(source) == baseline[page.name], f'{page.name}: non-brand content changed'

marks = {re.search(r'<symbol id="mark".*?</symbol>', p.read_text(), re.S)[0] for p in pages}
assert len(marks) == 1, 'mockup mark drift'
board = MOCKUPS / 'mark-options.html'
assert 'Kinquiria' in board.read_text() and 'geometric lowercase' not in board.read_text()
manifest = json.loads((Path(__file__).parent / 'design.json').read_text())
for artboard in manifest['artboards']:
    source = (Path(__file__).parent / artboard['file']).read_text()
    assert not re.search(r'(?:src|href)=[\"\']https?://|@import|url\(', source), 'external asset'
    assert 'prefers-reduced-motion' in source
    assert 'font-family: var(--font-' in source
    # Literal color declarations must come from the exact source token sheet.
    token_sheet = (ROOT / 'docs/design/tokens.css').read_text()
    assert token_sheet in source, 'artboard token drift'
print(f'PASS: {len(pages)} mockups share one Kinquiria quill; welcome/startup copy; 3 offline artboards.')
print('PASS: non-brand controls, regions, states, links, styles and scripts unchanged.' if BASELINE.exists() else 'SKIP: pre-edit invariant snapshot unavailable.')
