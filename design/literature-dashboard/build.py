"""Refresh only the canonical dashboard script and its approved offline canvas.

Markup stays canonical in library-bibliometrics.html. Never rewrite sibling screens.
"""
from pathlib import Path
import re

base = Path('docs/design/mockups')
path = base / 'library-bibliometrics.html'
page = path.read_text()
page = re.sub(r'<script>\n/\* Synthetic design fixture.*?</script>',
              lambda _: '<script>\n' + Path('design/literature-dashboard/dashboard.js').read_text() + '\n</script>',
              page, flags=re.S)
path.write_text(page)
preview = re.sub(r'<!-- Mockup only: fonts load.*?-->\n', '', page)
preview = re.sub(r'<link[^>]+href="https://fonts.googleapis.com[^>]+>\n', '', preview)
preview = preview.replace('<script src="theme.js"></script>', '<script>\n' + (base / 'theme.js').read_text() + '\n</script>')
preview = preview.replace('<script src="notify.js" defer></script>', '')
for name in ['mockup.css', 'library.css', 'notifications.css']:
    css = (base / name).read_text().replace('@import url("../tokens.css");', Path('docs/design/tokens.css').read_text())
    preview = preview.replace('<link rel="stylesheet" href="' + name + '">', '<style>\n' + css + '\n</style>')
preview = preview.replace('</body>', '<script>\n' + (base / 'notify.js').read_text() + '\n</script>\n</body>')
preview = re.sub(r'href="([\w-]+\.html(?:#[^\"]*)?)"', r'href="../../docs/design/mockups/\1"', preview)
preview = preview.replace("href: '", "href: '../../docs/design/mockups/")
Path('design/literature-dashboard/01-dashboard.html').write_text(preview)
print('Canonical dashboard script + approved offline canvas refreshed; sibling screens untouched.')
