/* files-text.html: a text file, and Markdown as a page, as source or both. Sample data; the states are listed at the top of the page. */
(() => {
  const { icon, esc, popup, context, contextAt, say, askAgent } = Files;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const NOTES = `batch-notes.txt\nBlade fatigue study: coupon batches\n\nB1  cast 2026-03-02, resin lot R-4417, cured 16 h at 23 C\nB2  cast 2026-03-09, resin lot R-4417, cured 16 h at 23 C\nB3  cast 2026-03-16, resin lot R-4502 (new lot), cured 16 h at 23 C\n\nSurface preparation\n  grit blast, acetone wipe, bond within 30 min\n  B2 coupons 07 and 11 were bonded after 50 min: aborted at load-up\n\nTest frame\n  servo-hydraulic, 25 kN cell, R = 0.1, 5 Hz\n  grips re-aligned before B2; alignment check sheet in figures/setup.png\n\nOpen questions\n  - is the resin lot change visible in the B3 scatter?\n  - re-test BJ-B2-07 and BJ-B2-11 or leave them out of the fit?\n  - humidity was not logged for B1`;
  const LOG = Array.from({ length: 60 }, (_, i) => `2026-03-18T09:41:${String(7 + Math.floor(i / 4)).padStart(2, '0')}Z  frame1  cycle=${String(i + 1).padStart(6, '0')}  load_kn=10.0${i * 7 % 5}  disp_mm=0.31${i * 3 % 5}`).join('\n');
  const MD = `# Test protocol\n\nFor bonded coupons under variable-amplitude loading.\n\n## Before the test\n\n1. Measure the thickness of each coupon.\n2. Bond within **30 min** of the wipe.\n3. Align the grips and keep the check sheet.\n\n## Loads\n\n| Block | Cycles | Peak, MPa |\n| ----- | ------ | --------- |\n| A     | 5 000  | 38        |\n| B     | 1 200  | 46        |\n\nStop when stiffness falls below *80 %* of the first cycle.`;
  const PAGE = `<h2>Test protocol</h2><p>For bonded coupons under variable-amplitude loading.</p><h3>Before the test</h3><ol><li>Measure the thickness of each coupon.</li><li>Bond within <b>30 min</b> of the wipe.</li><li>Align the grips and keep the check sheet.</li></ol><h3>Loads</h3><table><tbody><tr><th scope="col">Block</th><th scope="col">Cycles</th><th scope="col">Peak, MPa</th></tr><tr><td>A</td><td>5 000</td><td>38</td></tr><tr><td>B</td><td>1 200</td><td>46</td></tr></tbody></table><p>Stop when stiffness falls below <i>80 %</i> of the first cycle.</p>`;
  /* The page with a link and a formula: what the states #markdown-link and #markdown-formula show. */
  const MORE = `<p>The peak load comes from <a href="#markdown-link" id="md-link">the last campaign</a>.</p><div class="md-piece" role="button" aria-label="Formula" id="md-formula"><math display="block"><mi>S</mi><mo>=</mo><mi>A</mi><msup><mi>N</mi><mi>b</mi></msup></math></div>`;
  const tool = (ico, name, tip, cls = '') => `<button class="btn btn-sm btn-ghost" type="button" title="${tip}" aria-label="${name}"${cls}>${icon(ico)}</button>`;
  const on = ' aria-pressed="false"';
  /* It says what the paragraph of the caret is: the title, when the page has just been opened. */
  const bar = (style = 'Heading 1', linked = false) => `<div class="ms-bar" role="toolbar" aria-label="Format"><button class="btn btn-sm btn-ghost md-style" type="button" id="md-style" title="What this paragraph is"><span>${style}</span>${icon('chevron-down', 'i-sm')}</button><i class="sep"></i>${tool('bold', 'Bold', 'Bold (Ctrl+B)', on)}${tool('italic', 'Emphasis', 'Emphasis (Ctrl+I)', on)}${tool('code', 'Code', 'Code inside the words', on)}${tool('link', 'Link', 'Link (Ctrl+K)', ` aria-pressed="${linked}"`)}<i class="sep"></i>${tool('list', 'List', 'List (Ctrl+Shift+8)', on)}${tool('list-numbers', 'Numbered list', 'Numbered list (Ctrl+Shift+7)', on)}${tool('list-checks', 'Tasks', 'List of tasks (Ctrl+Shift+9)', on)}<i class="sep"></i>${tool('table', 'Table', 'Put a table here')}${tool('sigma', 'Formula', 'Put a formula here')}</div>`;
  const FILE = { notes: ['data', 'batch-notes.txt', NOTES, 13, 'Plain text', '19 lines, 0.9 kB'], log: ['data', 'raw-log.txt', LOG, 1, 'Plain text', '41,872 lines, 3.4 MB'], md: ['docs', 'protocol.md', MD, 8, 'Markdown', '18 lines, 0.5 kB'] };
  let now = 'notes';
  Files.side($('.sidepanel')); Files.tabs($('#tabs'));
  const editor = (f, lock) => `<div class="ed-scroll"><div class="code ed" role="textbox" aria-multiline="true"${lock ? ' aria-readonly="true"' : ''} aria-label="${f[1]}${lock ? ', read only' : ''}" tabindex="0" id="code">${f[2].split('\n').map((l, i) => `<div class="code-line${i + 1 === f[3] ? ' is-cur' : ''}"><span class="ln">${i + 1}</span><span class="lc">${esc(l)}${i + 1 === f[3] && !lock ? '<span class="caret" aria-hidden="true"></span>' : ''}</span></div>`).join('')}</div></div>`;
  function show(key, mode = 'page', more = '') {
    now = key; const f = FILE[key], lock = key === 'log', tab = $('#tab-open');
    $('#page-title').textContent = `${f[0]}/${f[1]}`; tab.dataset.name = f[1]; tab.title = `${f[0]}/${f[1]}`; $('.trunc', tab).textContent = f[1]; FileIcons.retab(tab, f[1]); $('.tab-close', tab).setAttribute('aria-label', `Close ${f[1]}`);
    dirty(key === 'notes'); $('#md-mode').hidden = key !== 'md'; $$('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    const doc = $('#doc'), page = `<div class="md-sheet">${bar(more ? 'Text' : undefined, more === 'link')}<div class="md-page"><div role="textbox" aria-multiline="true" aria-label="protocol.md as a page" tabindex="0">${PAGE}${more && MORE}</div></div></div>`;
    doc.className = `md-split${key === 'md' && mode === 'split' ? '' : ' is-one'}`; doc.innerHTML = key !== 'md' || mode === 'source' ? editor(f, lock) : mode === 'page' ? page : editor(f) + page;
    $('#sb-pos').textContent = lock ? 'Read only · Plain text' : key === 'md' && mode === 'page' ? f[4] : `Ln ${f[3]}, Col 38 · ${f[4]}`;
    if ($('#md-style')) popup($('#md-style'), styleRows, 'What this paragraph is');
    $('#details').innerHTML = `<p class="fx-title">${f[1]}</p><dl class="fx-facts"><dt>Place</dt><dd>${f[0]}/${f[1]}</dd><dt>Size</dt><dd>${f[5]}</dd><dt>Text</dt><dd>UTF-8, LF</dd><dt>Changed</dt><dd>today, 09:38</dd></dl>${Files.used()}${Files.original(f[1])}`; Files.originalWaits(key === 'notes');
    $('.fx-about .trunc').textContent = f[1];
    Files.reveal(`${f[0]}/${f[1]}`, 'file-text');
  }
  function dirty(on) { $('#save').hidden = !on; const d = $('#tab-open .mod-dot'); if (d) d.hidden = !on; Files.originalWaits(on); }
  $('#save').addEventListener('click', () => { dirty(false); say('Saved'); });
  document.addEventListener('keydown', (event) => { if (event.ctrlKey && !event.altKey && event.key.toLowerCase() === 's') { event.preventDefault(); if (!$('#save').hidden) $('#save').click(); } });
  $$('[data-mode]').forEach((b) => b.addEventListener('click', () => show('md', b.dataset.mode)));
  const notice = (html, cls = '') => { $('#notices').innerHTML = `<div class="notice is-slim ${cls}" role="status">${html}</div>`; $$('#notices [data-close]').forEach((b) => b.addEventListener('click', () => { $('#notices').innerHTML = ''; })); };

  const one = (list) => list.map((l, i) => ({ label: l, radio: true, checked: i === 0 }));
  const agent = askAgent(['Explain it', 'Make it clearer', 'Check it against its sources']);
  const textRows = () => [{ label: 'Cut', key: 'Ctrl+X' }, { label: 'Copy', key: 'Ctrl+C' }, { label: 'Paste', key: 'Ctrl+V' }, '-', { label: 'Find and replace', key: 'Ctrl+F' }, { label: 'Change every one like this', key: 'Ctrl+F2' }, now === 'md' ? { label: 'Format', sub: [{ label: 'Bold', key: 'Ctrl+B' }, { label: 'Emphasis', key: 'Ctrl+I' }, { label: 'Heading' }, { label: 'List' }, { label: 'Table' }, { label: 'Link…', key: 'Ctrl+K' }] } : null, '-', agent].filter(Boolean);
  const styleRows = () => [...one(['Text', 'Heading 1', 'Heading 2', 'Heading 3']).map((r, i) => ({ ...r, checked: i === 1, key: `Ctrl+Alt+${i}` })), '-', { label: 'Quote', radio: true, checked: false }, { label: 'Block of code', radio: true, checked: false }];
  /* On the page: what a word processor has. In a table its rows and columns come first. */
  const pageRows = (table) => [{ label: 'Cut', key: 'Ctrl+X' }, { label: 'Copy', key: 'Ctrl+C' }, { label: 'Paste', key: 'Ctrl+V' }, { label: 'Paste as plain text', key: 'Ctrl+Shift+V' }, '-', ...(table ? [{ label: 'Row', sub: [{ label: 'Add one above' }, { label: 'Add one below' }, { label: 'Remove it' }] }, { label: 'Column', sub: [{ label: 'Add one before' }, { label: 'Add one after' }, { label: 'Remove it' }] }, { label: 'Remove the table' }, '-'] : []), { label: 'Bold', key: 'Ctrl+B' }, { label: 'Emphasis', key: 'Ctrl+I' }, { label: 'Link…', key: 'Ctrl+K' }, '-', { label: 'Find', key: 'Ctrl+F' }, '-', agent];
  const onPage = () => now === 'md' && !$('#code');
  context($('#doc'), () => ({ label: 'Text', rows: onPage() ? pageRows(false) : textRows() }));
  popup($('#more'), () => [{ label: 'Find and replace', key: 'Ctrl+F' }, { label: 'Wrap long lines', key: 'Alt+Z', checked: false }, { label: 'Tab leaves the text', key: 'Ctrl+M', checked: false }, '-', Files.openIn(FILE[now][1].split('.').pop()), Files.openAs(FILE[now][1].split('.').pop()), '-', { label: 'Compare with', sub: [{ label: 'What is saved', run: theirs }, { label: 'The last snapshot' }, { label: 'Another file…' }] }, { label: 'Copy path', key: 'Ctrl+Alt+C' }, { label: 'All commands of the editor', key: 'Ctrl+Shift+P' }, agent], 'More for this file');
  popup($('#sb-pos'), () => [{ label: 'Go to line…', key: 'Ctrl+G' }, '-', { label: 'Language', sub: one(now === 'md' ? ['Markdown', 'Plain text', 'LaTeX'] : ['Plain text', 'Markdown', 'LaTeX']) }, { label: 'Indentation', sub: one(['2 spaces', '4 spaces', 'Tabs']) }, { label: 'Encoding', sub: one(['UTF-8', 'Latin 1']) }, { label: 'Line endings', sub: one(['LF', 'CRLF']) }], 'This file');
  Files.dock($('.dock'), 'details');

  const line = (n) => esc(NOTES.split('\n')[n - 1]), same = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => [' ', from + i, line(from + i)]);
  const theirs = () => Files.compare($('.main'), { other: 'the other version', places: [
    { line: 13, rows: [...same(10, 12), ['-', 13, line(13)], ['+', 13, `${line(13)}<ins class="tc by-1"> </ins>`], ...same(14, 16)] },
    { line: 20, rows: [...same(17, 19), ['-', 20, '<del class="tc by-1">  - checked outside</del>']] }] });

  const conflict = () => { $('#notices').innerHTML = `<section class="notice is-warn conflict" role="alert" aria-labelledby="conflict-title">${icon('alert')}<div class="conflict-body"><h2 class="conflict-title" id="conflict-title">The file changed outside the application</h2><p>Your text is still here and has not been saved.</p><div class="card-actions"><button class="btn btn-sm" type="button" data-close>Use the other version</button><button class="btn btn-sm" type="button" data-close>Keep mine</button><button class="btn btn-sm btn-ghost" type="button" data-compare>Compare</button></div></div></section>`; $$('#notices [data-close]').forEach((b) => b.addEventListener('click', () => { $('#notices').innerHTML = ''; })); $('[data-compare]').addEventListener('click', theirs); };

  const beside = (down) => { Files.split($('.main'), { name: 'protocol.md', path: 'docs/protocol.md', down, tools: `<div class="seg" role="group" aria-label="Show as"><button type="button" aria-pressed="true">Page</button><button type="button" aria-pressed="false">Source</button><button type="button" aria-pressed="false">Both</button></div>`, body: `<div class="md-split is-one"><div class="md-sheet">${bar()}<div class="md-page"><div role="textbox" aria-multiline="true" aria-label="protocol.md as a page" tabindex="0">${PAGE}</div></div></div></div>` });
    popup($('#md-style'), styleRows, 'What this paragraph is');
    $('#sb-pos').textContent = FILE.md[4]; $('#details').innerHTML = $('#details').innerHTML.replaceAll('data/batch-notes.txt', 'docs/protocol.md').replaceAll('batch-notes.txt', 'protocol.md').replace(FILE.notes[5], FILE.md[5]); $('#details .fx-original')?.remove(); Files.reveal('docs/protocol.md', 'file-text'); };

  const pop = (at, label, html) => { const r = at.getBoundingClientRect(); at.classList.add('is-open'); $('.md-page').insertAdjacentHTML('beforeend', `<form class="fx-ask menu md-pop" role="dialog" aria-label="${label}" style="left:${Math.round(r.left)}px;top:${Math.round(r.bottom + 6)}px">${html}</form>`); $('.md-pop :is(input, textarea)').focus(); $$('.md-pop button').forEach((b) => b.addEventListener('click', () => { $('.md-pop').remove(); at.classList.remove('is-open'); })); };
  const link = () => { show('md', 'page', 'link'); pop($('#md-link'), 'Link', `<div class="dialog-field"><label class="field-label" for="md-to">Address</label><input class="input" id="md-to" value="notes/campaign.md" spellcheck="false"><p class="meta">A page of the web, or a file of the project.</p></div><div class="card-actions"><button class="btn btn-sm btn-primary" type="button">Apply</button><button class="btn btn-sm" type="button">Open</button><button class="btn btn-sm btn-ghost" type="button">Remove link</button></div>`); };
  const formula = () => { show('md', 'page', 'formula'); pop($('#md-formula'), 'Formula', `<div class="dialog-field"><label class="field-label" for="md-as">Formula in LaTeX</label><textarea class="textarea" id="md-as" rows="2" spellcheck="false">S = A N^{b}</textarea></div><div class="card-actions"><button class="btn btn-sm btn-primary" type="button">Apply</button><button class="btn btn-sm btn-ghost" type="button">Remove</button></div>`); };

  /* Find in the page: the bar of the reader, and where the words are. */
  const find = () => { show('md'); $('#md-style span').textContent = 'Text';
    const b = (ico, name, tip) => `<button class="btn btn-ghost btn-icon btn-sm" type="button" aria-label="${name}" title="${tip}">${icon(ico)}</button>`;
    $('.ms-bar').insertAdjacentHTML('afterend', `<div class="rd-find" role="search" aria-label="Find in this document"><div class="field">${icon('search')}<input class="input" type="search" aria-label="Find in this document" placeholder="Find in this document" value="coupon"></div><span class="meta tnum" role="status">1 of 2</span>${b('chevron-left', 'Previous match', 'Previous (Shift+Enter)')}${b('chevron-right', 'Next match', 'Next (Enter)')}${b('x', 'Close find', 'Close (Esc)')}</div>`);
    let n = 0; $$('.md-page p, .md-page li').forEach((p) => { p.innerHTML = p.innerHTML.replace(/coupon/g, (w) => `<span class="is-found${n++ ? '' : ' is-here'}">${w}</span>`); }); $('.rd-find input').focus(); };

  /* The versions of any text, as those of a manuscript (manuscript-history.html). */
  const versions = (chosen) => {
    const V = [['Today', [['Now', 'You', false]]], ['Yesterday', [['First campaign', 'You, 18:40', true], ['16:05', 'The first one kept', false]]]];
    $('#tab-versions').hidden = false;
    $('#versions').innerHTML = `<div class="hs-head"><button class="btn btn-sm" type="button">${icon('plus')}Name this version…</button><span class="grow"></span><button class="btn btn-sm btn-ghost" type="button" aria-haspopup="menu" aria-expanded="false">Show all${icon('chevron-down', 'i-sm')}</button></div>`
      + V.map(([day, rows]) => `<h3 class="hs-day">${day}</h3><ul class="hs-list" aria-label="${day}">${rows.map(([name, what, named]) => `<li class="hs-row" aria-current="${name === chosen}"><button type="button"><span class="t">${named ? icon('bookmark', 'i-sm') : ''}${name}</span><span class="meta">${what}</span></button>${name === 'Now' ? '' : `<button class="btn btn-sm btn-ghost btn-icon" type="button" aria-label="More for ${name}" title="More">${icon('more')}</button>`}</li>`).join('')}</ul>`).join('')
      + '<p class="meta hs-foot">Every save is kept; those within ten minutes are one version. After a day, one for each hour; after a week, one for each day. Those with a name stay.</p>';
    FilesDock('versions');
  };

  Files.states({
    edit: () => {},
    conflict, compare: () => { conflict(); theirs(); },
    split: () => beside(false), 'split-down': () => beside(true),
    'too-large': () => { show('log'); notice(`${icon('lock')}<p><b>Read only.</b> Files over 2 MB open for reading. You can search and copy.</p>`); },
    rule: () => notice(`${icon('alert')}<p>.txt files should open in “Lab notebook”, which is not installed. This one opened as text.</p><button class="btn btn-sm" type="button" data-close>Change the rule…</button><button class="btn btn-sm btn-ghost" type="button" data-close>OK</button>`, 'is-warn'),
    markdown: () => show('md'), 'markdown-empty': () => { show('md'); $('.md-page > div').innerHTML = '<p class="meta">Write here. # makes a heading, - a list and $ a formula.</p>'; }, 'markdown-source': () => show('md', 'source'), 'markdown-split': () => show('md', 'split'),
    'markdown-style': () => { show('md'); $('#md-style').click(); }, 'markdown-table': () => { show('md'); $('#md-style span').textContent = 'Text'; contextAt($('.md-page td'), pageRows(true), 'Text'); }, 'markdown-link': link, 'markdown-formula': formula, 'markdown-find': find,
    'menu-text': () => contextAt($('.is-cur .lc'), textRows(), 'Text'), 'menu-status': () => $('#sb-pos').click(), 'menu-more': () => $('#more').click(),
    versions: () => versions('Now'), 'version-compared': () => { Files.compare($('.main'), { other: 'its version “16:05”', places: [{ line: 13, rows: [...same(10, 12), ['-', 13, line(13).replace('5 Hz', '<del class="tc by-1">4 Hz</del>')], ['+', 13, line(13).replace('5 Hz', '<ins class="tc by-1">5 Hz </ins>')], ...same(14, 16)] }] }); versions('16:05'); },
    details: () => FilesDock('details'), agent: () => FilesDock('agent'),
  }, () => { $$('.fx-ask').forEach((d) => d.remove()); Files.closeMenu(false); $('#notices').innerHTML = ''; $('#tab-versions').hidden = true; FilesDock('details'); show('notes'); });
})();
