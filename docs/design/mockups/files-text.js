/* files-text.html: a text file, and Markdown as a page, as source or both. Sample data; the states are listed at the top of the page. */
(() => {
  const { icon, esc, popup, context, contextAt, say, askAgent } = Files;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const NOTES = `batch-notes.txt\nBlade fatigue study: coupon batches\n\nB1  cast 2026-03-02, resin lot R-4417, cured 16 h at 23 C\nB2  cast 2026-03-09, resin lot R-4417, cured 16 h at 23 C\nB3  cast 2026-03-16, resin lot R-4502 (new lot), cured 16 h at 23 C\n\nSurface preparation\n  grit blast, acetone wipe, bond within 30 min\n  B2 coupons 07 and 11 were bonded after 50 min: aborted at load-up\n\nTest frame\n  servo-hydraulic, 25 kN cell, R = 0.1, 5 Hz\n  grips re-aligned before B2; alignment check sheet in figures/setup.png\n\nOpen questions\n  - is the resin lot change visible in the B3 scatter?\n  - re-test BJ-B2-07 and BJ-B2-11 or leave them out of the fit?\n  - humidity was not logged for B1`;
  const LOG = Array.from({ length: 60 }, (_, i) => `2026-03-18T09:41:${String(7 + Math.floor(i / 4)).padStart(2, '0')}Z  frame1  cycle=${String(i + 1).padStart(6, '0')}  load_kn=10.0${i * 7 % 5}  disp_mm=0.31${i * 3 % 5}`).join('\n');
  const MD = `# Test protocol\n\nFor bonded coupons under variable-amplitude loading.\n\n## Before the test\n\n1. Measure the thickness of each coupon.\n2. Bond within **30 min** of the wipe.\n3. Align the grips and keep the check sheet.\n\n## Loads\n\n| Block | Cycles | Peak, MPa |\n| ----- | ------ | --------- |\n| A     | 5 000  | 38        |\n| B     | 1 200  | 46        |\n\nStop when stiffness falls below *80 %* of the first cycle.`;
  const PAGE = `<h2>Test protocol</h2><p>For bonded coupons under variable-amplitude loading.</p><h3>Before the test</h3><ol><li>Measure the thickness of each coupon.</li><li>Bond within <b>30 min</b> of the wipe.</li><li>Align the grips and keep the check sheet.</li></ol><h3>Loads</h3><table><thead><tr><th>Block</th><th>Cycles</th><th>Peak, MPa</th></tr></thead><tbody><tr><td>A</td><td>5 000</td><td>38</td></tr><tr><td>B</td><td>1 200</td><td>46</td></tr></tbody></table><p>Stop when stiffness falls below <i>80 %</i> of the first cycle.</p>`;
  const FILE = { notes: ['data', 'batch-notes.txt', NOTES, 13, 'Plain text', '19 lines, 0.9 kB'], log: ['data', 'raw-log.txt', LOG, 1, 'Plain text', '41,872 lines, 3.4 MB'], md: ['docs', 'protocol.md', MD, 8, 'Markdown', '18 lines, 0.5 kB'] };
  let now = 'notes';
  Files.side($('.sidepanel')); Files.tabs($('#tabs'));
  const editor = (f, lock) => `<div class="ed-scroll"><div class="code ed" role="textbox" aria-multiline="true"${lock ? ' aria-readonly="true"' : ''} aria-label="${f[1]}${lock ? ', read only' : ''}" tabindex="0" id="code">${f[2].split('\n').map((l, i) => `<div class="code-line${i + 1 === f[3] ? ' is-cur' : ''}"><span class="ln">${i + 1}</span><span class="lc">${esc(l)}${i + 1 === f[3] && !lock ? '<span class="caret" aria-hidden="true"></span>' : ''}</span></div>`).join('')}</div></div>`;
  function show(key, mode = 'page') {
    now = key; const f = FILE[key], lock = key === 'log', tab = $('#tab-open');
    $('#page-title').textContent = `${f[0]}/${f[1]}`; tab.dataset.name = f[1]; tab.title = `${f[0]}/${f[1]}`; $('.trunc', tab).textContent = f[1]; FileIcons.retab(tab, f[1]); $('.tab-close', tab).setAttribute('aria-label', `Close ${f[1]}`);
    dirty(key === 'notes'); $('#md-mode').hidden = key !== 'md'; $$('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    const doc = $('#doc'), page = `<div class="md-page"><div role="textbox" aria-multiline="true" aria-label="protocol.md as a page" tabindex="0">${PAGE}</div></div>`;
    doc.className = `md-split${key === 'md' && mode === 'split' ? '' : ' is-one'}`; doc.innerHTML = key !== 'md' || mode === 'source' ? editor(f, lock) : mode === 'page' ? page : editor(f) + page;
    $('#sb-pos').textContent = lock ? 'Read only · Plain text' : `Ln ${f[3]}, Col 38 · ${f[4]}`;
    $('#details').innerHTML = `<p class="fx-title">${f[1]}</p><dl class="fx-facts"><dt>Place</dt><dd>${f[0]}/${f[1]}</dd><dt>Size</dt><dd>${f[5]}</dd><dt>Text</dt><dd>UTF-8, LF</dd><dt>Changed</dt><dd>today, 09:38</dd></dl>${Files.original(f[1])}`; Files.originalWaits(key === 'notes');
    $('.fx-about .trunc').textContent = f[1];
    Files.reveal(`${f[0]}/${f[1]}`, 'file-text');
  }
  function dirty(on) { $('#save').hidden = !on; const d = $('#tab-open .mod-dot'); if (d) d.hidden = !on; Files.originalWaits(on); }
  $('#save').addEventListener('click', () => { dirty(false); say('Saved'); });
  document.addEventListener('keydown', (event) => { if (event.ctrlKey && !event.altKey && event.key.toLowerCase() === 's') { event.preventDefault(); if (!$('#save').hidden) $('#save').click(); } });
  $$('[data-mode]').forEach((b) => b.addEventListener('click', () => show('md', b.dataset.mode)));
  const notice = (html, cls = '') => { $('#notices').innerHTML = `<div class="notice is-slim ${cls}" role="status">${html}</div>`; $$('#notices [data-close]').forEach((b) => b.addEventListener('click', () => { $('#notices').innerHTML = ''; })); };

  const agent = askAgent(['Explain it', 'Make it clearer', 'Check it against its sources']);
  const textRows = () => [{ label: 'Cut', key: 'Ctrl+X' }, { label: 'Copy', key: 'Ctrl+C' }, { label: 'Paste', key: 'Ctrl+V' }, '-', { label: 'Find and replace', key: 'Ctrl+F' }, { label: 'Change every one like this', key: 'Ctrl+F2' }, now === 'md' ? { label: 'Format', sub: [{ label: 'Bold', key: 'Ctrl+B' }, { label: 'Emphasis', key: 'Ctrl+I' }, { label: 'Heading' }, { label: 'List' }, { label: 'Table' }, { label: 'Link…', key: 'Ctrl+K' }] } : null, '-', { label: 'Comment…', key: 'Ctrl+Alt+M' }, agent].filter(Boolean);
  context($('#doc'), () => ({ label: 'Text', rows: textRows() }));
  popup($('#more'), () => [{ label: 'Find and replace', key: 'Ctrl+F' }, { label: 'Wrap long lines', key: 'Alt+Z', checked: false }, { label: 'Tab leaves the text', key: 'Ctrl+M', checked: false }, '-', Files.openIn(FILE[now][1].split('.').pop()), Files.openAs(FILE[now][1].split('.').pop()), '-', { label: 'Compare with', sub: [{ label: 'What is saved', run: theirs }, { label: 'The last snapshot' }, { label: 'Another file…' }] }, { label: 'Copy path', key: 'Ctrl+Alt+C' }, { label: 'All commands of the editor', key: 'Ctrl+Shift+P' }, agent], 'More for this file');
  const one = (list) => list.map((l, i) => ({ label: l, radio: true, checked: i === 0 }));
  popup($('#sb-pos'), () => [{ label: 'Go to line…', key: 'Ctrl+G' }, '-', { label: 'Language', sub: one(now === 'md' ? ['Markdown', 'Plain text', 'LaTeX'] : ['Plain text', 'Markdown', 'LaTeX']) }, { label: 'Indentation', sub: one(['2 spaces', '4 spaces', 'Tabs']) }, { label: 'Encoding', sub: one(['UTF-8', 'Latin 1']) }, { label: 'Line endings', sub: one(['LF', 'CRLF']) }], 'This file');
  Files.dock($('.dock'), 'details');

  const line = (n) => esc(NOTES.split('\n')[n - 1]), same = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => [' ', from + i, line(from + i)]);
  const theirs = () => Files.compare($('.main'), { other: 'the other version', places: [
    { line: 13, rows: [...same(10, 12), ['-', 13, line(13)], ['+', 13, `${line(13)}<ins class="tc by-1"> </ins>`], ...same(14, 16)] },
    { line: 20, rows: [...same(17, 19), ['-', 20, '<del class="tc by-1">  - checked outside</del>']] }] });

  const conflict = () => { $('#notices').innerHTML = `<section class="notice is-warn conflict" role="alert" aria-labelledby="conflict-title">${icon('alert')}<div class="conflict-body"><h2 class="conflict-title" id="conflict-title">The file changed outside the application</h2><p>Your text is still here and has not been saved.</p><div class="card-actions"><button class="btn btn-sm" type="button" data-close>Use the other version</button><button class="btn btn-sm" type="button" data-close>Keep mine</button><button class="btn btn-sm btn-ghost" type="button" data-compare>Compare</button></div></div></section>`; $$('#notices [data-close]').forEach((b) => b.addEventListener('click', () => { $('#notices').innerHTML = ''; })); $('[data-compare]').addEventListener('click', theirs); };

  const beside = (down) => { Files.split($('.main'), { name: 'protocol.md', path: 'docs/protocol.md', down, tools: `<div class="seg" role="group" aria-label="Show as"><button type="button" aria-pressed="true">Page</button><button type="button" aria-pressed="false">Source</button><button type="button" aria-pressed="false">Both</button></div>`, body: `<div class="md-split is-one"><div class="md-page"><div role="textbox" aria-multiline="true" aria-label="protocol.md as a page" tabindex="0">${PAGE}</div></div></div>` });
    $('#sb-pos').textContent = FILE.md[4]; $('#details').innerHTML = $('#details').innerHTML.replaceAll('data/batch-notes.txt', 'docs/protocol.md').replaceAll('batch-notes.txt', 'protocol.md').replace(FILE.notes[5], FILE.md[5]); $('#details .fx-original')?.remove(); Files.reveal('docs/protocol.md', 'file-text'); };

  Files.states({
    edit: () => {},
    conflict, compare: () => { conflict(); theirs(); },
    split: () => beside(false), 'split-down': () => beside(true),
    'too-large': () => { show('log'); notice(`${icon('lock')}<p><b>Read only.</b> Files over 2 MB open for reading. You can search and copy.</p>`); },
    rule: () => notice(`${icon('alert')}<p>.txt files should open in “Lab notebook”, which is not installed. This one opened as text.</p><button class="btn btn-sm" type="button" data-close>Change the rule…</button><button class="btn btn-sm btn-ghost" type="button" data-close>OK</button>`, 'is-warn'),
    markdown: () => show('md'), 'markdown-source': () => show('md', 'source'), 'markdown-split': () => show('md', 'split'),
    'menu-text': () => contextAt($('.is-cur .lc'), textRows(), 'Text'), 'menu-status': () => $('#sb-pos').click(), 'menu-more': () => $('#more').click(),
    details: () => FilesDock('details'), agent: () => FilesDock('agent'),
  }, () => { $$('.fx-ask').forEach((d) => d.remove()); Files.closeMenu(false); $('#notices').innerHTML = ''; FilesDock('details'); show('notes'); });
})();
