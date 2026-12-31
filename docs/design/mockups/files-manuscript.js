/* files-manuscript.html: the build state and its problems, the review, what is selected, the menus of the text, insert and export.
   Sample data. The states and their addresses are listed at the top of the page. */
(() => {
  const { icon, el, esc, popup, context, contextAt, ask, say, askAgent } = Files;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const code = $('#code'), panel = $('#panel');
  Files.side($('.sidepanel')); Files.tabs($('.fx-tabs'));

  /* ---------- Build: one state in the header, its menu, and the panel under the text ---------- */
  const auto = { on: true }, view = { pdf: true, original: false };
  const LOG = `(./sections/methods.tex [1] [2])\n(./sections/results.tex\n! Undefined control sequence.\nl.24 ...ults the mean life was \\meanlife\n                                         {} cycles.\nNo pages of output.\nLatexmk: Errors, so I did not complete making targets`;
  const BUILD = {
    built: { ico: 'check-circle', cls: 'is-ok', text: 'PDF up to date', said: 'Built 2 minutes ago with latexmk in 2.1 s. 9 pages.' },
    waiting: { ico: 'clock', cls: '', text: 'Builds when you pause', said: 'Your last changes are saved and built 3 s after you stop typing.', old: true, unsaved: true },
    building: { ico: 'refresh', cls: '', text: 'Building…', said: 'Your files were saved first. The PDF changes only if the build ends well.', old: 'A new PDF is being built. This is the last one.' },
    'building-first': { ico: 'refresh', cls: '', text: 'Building…', said: 'The first time, Tectonic downloads the LaTeX packages it needs. It can take a few minutes.', old: 'The first time, Tectonic downloads the LaTeX packages it needs. It can take a few minutes.' },
    failed: { ico: 'x-circle', cls: 'is-bad', text: 'Build failed, 3 problems', said: 'latexmk stopped after 4.7 s. No new PDF was made.', old: 'The last build failed. This PDF does not show your latest changes.',
      rows: [['x-circle', 'is-bad', 'main.tex:24', 'Unknown command <code>\\meanlife</code>'], ['x-circle', 'is-bad', 'sections/methods.tex:17', 'File <code>coupon-setup.pdf</code> not found'], ['x-circle', 'is-bad', 'sections/results.tex:8', 'A <code>$</code> is missing']], log: LOG },
    /* What the LaTeX of this computer lacks (ADR-0090): what it is, and the command of whoever keeps that LaTeX. */
    'lacks-package': { ico: 'x-circle', cls: 'is-bad', text: 'Build failed, 1 problem', said: 'pdflatex stopped after 0.4 s. No new PDF was made.', old: 'The last build failed. This PDF does not show your latest changes.',
      rows: [['x-circle', 'is-bad', 'main.tex', 'The LaTeX of this computer does not have <code>biblatex.sty</code>']], how: 'To install it, run this in a terminal and build again:', command: "sudo dnf install 'tex(biblatex.sty)'" },
    'lacks-biber': { ico: 'x-circle', cls: 'is-bad', text: 'Build failed, 1 problem', said: 'Tectonic stopped after 1.2 s. No new PDF was made.', old: 'The last build failed. This PDF does not show your latest changes.',
      rows: [['x-circle', 'is-bad', 'main.tex', 'This document makes its bibliography with Biber, which Tectonic does not bring']], how: 'Tectonic can build it if biblatex is loaded like this:', command: '\\usepackage[backend=bibtex]{biblatex}' },
    timeout: { ico: 'x-circle', cls: 'is-bad', text: 'Build stopped', said: 'It was stopped after 60 s and made no PDF. Look at the end of the log for a step that repeats.', none: ['No PDF yet', 'The build took too long and was stopped before it made a PDF.'], rows: [], log: `[8] [9] [10] [11] [12] [13] [14] [15] [16] [17] [18]\nRun number 3 of rule 'pdflatex'\nLatexmk: stopped before the build ended.` },
    unresolved: { ico: 'alert', cls: 'is-warn', text: 'Built, 4 not found', said: 'Built just now with Tectonic in 4.1 s. 9 pages.', old: '4 things were not found. Each one is marked ?? in this PDF.',
      rows: [['alert', 'is-warn', 'main.tex:20', 'Citation <code>haverkamp2019</code> is not in the library'], ['alert', 'is-warn', 'main.tex:28', 'Figure <code>R-8b04d6e1</code> changed since it was kept'], ['alert', 'is-warn', 'sections/results.tex:8', 'Value <code>C-009/mean</code>: there is no accepted claim C-009'], ['alert', 'is-warn', 'sections/results.tex:23', 'Table <code>R-c52e7a90</code>: its file is missing'], ['info', 'is-quiet', '', 'Tectonic builds with XeTeX only, so pdflatex was not used.']], log: 'Tectonic: 9 pages written to main.pdf' },
    notes: { ico: 'check-circle', cls: 'is-ok', text: 'PDF up to date', said: 'Built 2 minutes ago with latexmk in 2.1 s. 9 pages.', rows: [['info', 'is-quiet', 'refs.bib', 'This file was not made by the application, so it was left as it is and the bibliography was not written. Rename it, or point <code>\\bibliography</code> at another name.']], log: 'main.pdf: 9 pages' },
    off: { ico: 'clock', cls: '', text: 'PDF out of date', said: 'Automatic builds are off. The PDF shows the text of 10:12.', old: 'This PDF is older than the text.', unsaved: true, manual: true },
    conflict: { ico: 'alert', cls: 'is-warn', text: 'Build paused', said: 'main.tex changed outside the application. Choose a version first.', old: 'Nothing is built until you choose a version.', unsaved: true },
    unavailable: { ico: 'alert', cls: 'is-warn', text: 'No LaTeX', said: 'Building a PDF needs LaTeX, and none was found on this computer.', none: ['No PDF yet', 'A PDF needs LaTeX, and none is set up on this computer.', 'Set up LaTeX…'] },
  };
  let state = 'built', shown = '';
  const button = $('#build-state');
  function setBuild(name) {
    state = name; const b = BUILD[name]; auto.on = !b.manual;
    button.className = `btn btn-sm btn-ghost fx-state ${b.cls}`;
    button.innerHTML = `${icon(b.ico)}<span class="trunc">${b.text}</span>${icon('chevron-down', 'i-sm')}`; button.title = b.said;
    $('.ms-err', code).hidden = name !== 'failed';
    $('#unsaved').hidden = !b.unsaved; $('#save').hidden = !b.manual;
    const note = $('#pdf-note'); note.hidden = !(typeof b.old === 'string'); if (typeof b.old === 'string') note.innerHTML = `${icon(b.cls === '' ? 'clock' : b.ico)}<p>${b.old}</p>`;
    $('#pdf-pages').hidden = !!b.none; $('.ms-page').hidden = !!b.none; const none = $('#pdf-none'); none.hidden = !b.none;
    if (b.none) none.innerHTML = `${icon(b.ico)}<h2>${b.none[0]}</h2><p>${b.none[1]}</p>${b.none[2] ? `<a class="btn btn-primary" href="settings-latex.html#none">${b.none[2]}</a>` : ''}`;
    if (name === 'conflict') $('#notices').innerHTML = `<section class="notice is-warn conflict" role="alert" aria-labelledby="conflict-title">${icon('alert')}<div class="conflict-body"><h2 class="conflict-title" id="conflict-title">The file changed outside the application</h2><p>Your text is still here and has not been saved.</p><div class="card-actions"><button class="btn btn-sm" type="button" data-settle>Use the other version</button><button class="btn btn-sm" type="button" data-settle>Keep mine</button><button class="btn btn-sm btn-ghost" type="button" data-compare>Compare</button></div></div></section>`;
  }
  const words = (n) => esc($(`.code-line[data-ln="${n}"] .lc`).textContent), same = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => [' ', from + i, words(from + i)]);
  const theirs = () => Files.compare($('.main'), { other: 'the other version', places: [{ line: 15, rows: [...same(12, 14), ['-', 15, words(15)], ['+', 15, `${words(15)}<ins class="tc by-1"> </ins>`], ...same(16, 18)] }] });
  $('#notices').addEventListener('click', (event) => { if (event.target.closest('[data-compare]')) return theirs(); if (event.target.closest('[data-settle], [data-close]')) { $('#notices').innerHTML = ''; if (state === 'conflict') setBuild('built'); } });
  const buildNow = () => { setBuild('building'); say('Building main.pdf'); setTimeout(() => setBuild('built'), 1500); };
  popup(button, () => state === 'unavailable'
    ? [{ label: 'Set up LaTeX…', icon: 'hammer', href: 'settings-latex.html#none' }, { label: 'Show the PDF', key: 'Ctrl+Alt+V', checked: view.pdf, run: togglePdf }]
    : [{ label: 'Build now', icon: 'hammer', key: 'Ctrl+Alt+B', run: buildNow }, { label: 'Build automatically', checked: auto.on, run: () => setBuild(auto.on ? 'off' : 'built') }, { label: 'Problems and log', icon: 'list-checks', run: () => openPanel('build') }, '-',
      { label: 'Show the PDF', key: 'Ctrl+Alt+V', checked: view.pdf, run: togglePdf }, { label: 'Original page colours', checked: view.original, run: () => { view.original = !view.original; pages(); } }, { label: 'Save the PDF as…', icon: 'download' }, '-', { label: 'LaTeX settings…', icon: 'arrow-right', href: 'settings-latex.html' }], 'PDF');
  // The PDF is hidden and the text has all the width; it is remembered on this computer (ADR-0111).
  function togglePdf() { view.pdf = !view.pdf; $('#split').classList.toggle('is-single', !view.pdf); const b = $('#pdf-toggle'); b.setAttribute('aria-pressed', String(view.pdf)); b.title = `${view.pdf ? 'Hide' : 'Show'} the PDF (Ctrl+Alt+V)`; }
  $('#pdf-toggle').addEventListener('click', togglePdf);
  function pages() { $('#pdf-pages').toggleAttribute('data-theme-pages', !view.original); }
  pages();

  const WRITING = [['alert', 'is-warn', 'main.tex:16', '“results shows”: write <mark>results show</mark>'], ['alert', 'is-warn', 'sections/methods.tex:12', '“amplitud”: write <mark>amplitude</mark>'], ['alert', 'is-warn', 'sections/results.tex:31', 'The word “the” is written twice']];
  function openPanel(which) {
    shown = which; const b = BUILD[state], rows = b.rows || [];
    const tab = (id, label, n) => `<button class="tab" role="tab" type="button" data-p="${id}" aria-selected="${which === id}">${label}${n ? ` <span class="tab-count">${n}</span>` : ''}</button>`;
    const list = (all) => `<ul>${all.map(([i, c, w, t]) => `<li><button class="fx-row" type="button">${icon(i, c)}<span class="where">${w}</span><span>${t}</span></button></li>`).join('')}</ul>`;
    panel.innerHTML = `<div class="tabbar"><div class="tablist-flat" role="tablist" aria-label="Problems">${tab('build', 'Build', rows.filter((r) => r[0] !== 'info').length)}${tab('writing', 'Writing', 3)}${tab('log', 'Log')}</div><div class="tabbar-end">${which === 'writing' ? '' : `<button class="btn btn-sm btn-ghost" type="button" data-again>${icon('hammer')}Build again</button>`}<button class="btn btn-ghost btn-icon btn-sm" type="button" aria-label="Close the panel" title="Close" data-x>${icon('x')}</button></div></div>
      <div class="fx-panel-body" role="tabpanel" aria-label="${which === 'writing' ? 'Writing' : which === 'log' ? 'Log' : 'Build'}" tabindex="0">${which === 'log' ? `<p class="meta">The end of the log. <button class="btn btn-ghost btn-sm" type="button">Open the whole log</button></p><pre>${esc(b.log || 'main.pdf: 9 pages, 2.1 s')}</pre>` : which === 'writing' ? list(WRITING) : `<p class="meta">${b.said}</p>${rows.length ? list(rows) + (b.command ? `<p class="meta">${b.how}</p><div class="command"><code class="mono">${b.command}</code><button class="btn btn-sm" type="button">${icon('copy')}Copy</button></div>` : '') : `<p>${b.none ? 'No line of the text was named. The end of the log says where it stopped.' : 'No problems found.'}</p>`}`}</div>`;
    panel.hidden = false;
    $$('[data-p]', panel).forEach((t) => t.addEventListener('click', () => { openPanel(t.dataset.p); $(`[data-p="${t.dataset.p}"]`).focus(); }));
    SharedUI.rovingTabs($('[role=tablist]', panel));
    $('[data-x]', panel).addEventListener('click', () => { panel.hidden = true; button.focus(); });
    const again = $('[data-again]', panel); if (again) again.addEventListener('click', buildNow);
    $$('.fx-row', panel).forEach((r) => r.addEventListener('click', () => say(`The text goes to ${$('.where', r).textContent}`)));
  }
  panel.addEventListener('keydown', (event) => { if (event.key === 'Escape') { panel.hidden = true; button.focus(); } });
  document.addEventListener('keydown', (event) => { if (event.ctrlKey && event.altKey && event.key.toLowerCase() === 'b') { event.preventDefault(); buildNow(); } });

  /* ---------- Status bar: what is wrong, and where the caret is ---------- */
  const LANG = {
    found: `<button class="sb-item" type="button" id="sb-writing" title="Spelling and grammar">${icon('alert')}3 in spelling and grammar</button>`, clean: '', checking: `<span class="sb-item">${icon('refresh')}Checking the spelling…</span>`,
    missing: `<a class="sb-item" href="settings-latex.html#found&amp;g=none" title="The checker is not installed. Set it up in Settings, Writing.">${icon('alert')}No spelling check</a>`, stopped: `<button class="sb-item" type="button" title="The checker ended 4 times in a row. Press to start it again.">${icon('alert')}Spelling check stopped</button>`,
  };
  function lang(name) { $('#sb-left').innerHTML = LANG[name]; $$('.squiggle').forEach((s) => { s.style.textDecoration = name === 'found' ? '' : 'none'; }); const b = $('#sb-writing'); if (b) b.addEventListener('click', () => openPanel('writing')); }
  popup($('#sb-pos'), [{ label: 'Go to line…', key: 'Ctrl+G' }, '-', { label: 'Language', sub: ['LaTeX', 'Markdown', 'Plain text'].map((l, i) => ({ label: l, radio: true, checked: i === 0 })) }, { label: 'Indentation', sub: ['2 spaces', '4 spaces', 'Tabs'].map((l, i) => ({ label: l, radio: true, checked: i === 0 })) }, { label: 'Encoding', sub: ['UTF-8', 'Latin 1'].map((l, i) => ({ label: l, radio: true, checked: i === 0 })) }, { label: 'Line endings', sub: ['LF', 'CRLF'].map((l, i) => ({ label: l, radio: true, checked: i === 0 })) }], 'This file');

  /* ---------- Review: suggestions and comments, one list ---------- */
  const actions = (list) => `<div class="card-actions">${list.join('')}</div>`;
  const B = (label, act, kind = '') => `<button class="btn btn-sm ${kind}" type="button" data-act="${act}">${label}</button>`;
  const accept = [B('Accept', 'accept', 'btn-primary'), B('Reject', 'reject'), B('Discuss', 'discuss', 'btn-ghost')];
  const who = (n) => ({ TH: ['Tomás Herrera', 'by-1'], PN: ['Priya Nair', 'by-2'], IK: ['Ines Karlsson', 'by-5'], EF: ['You', 'by-3'] }[n]);
  const comment = (id, by, when, quote, items, extra = {}) => `<article class="comment rv ${who(by)[1]}${extra.lost ? ' is-orphaned' : ''}" tabindex="0" data-id="${id}" data-kind="comment"${extra.me ? ' data-me="yes"' : ''} aria-label="Comment by ${who(by)[0]}${extra.lost ? ', its place was lost' : ''}">
      <header class="comment-head"><span class="avatar avatar-sm" aria-hidden="true">${by}</span><span class="who">${who(by)[0]}</span>${extra.kind ? `<span class="tag">${extra.kind}</span>` : ''}${extra.lost ? `<span class="orphan-flag">${icon('link-off')}Lost its place</span>` : ''}${extra.me ? `<span class="chip">${icon('lock')}Only you</span>` : ''}<span class="when">${when}</span></header>
      ${quote ? `<blockquote class="quote">${quote}</blockquote>` : ''}<div class="thread">${items.map((t) => `<div class="thread-item"><p>${t}</p></div>`).join('')}</div>${extra.note ? `<p class="rv-check">${extra.note}</p>` : ''}
      ${actions(extra.me ? ['<a class="btn btn-sm btn-ghost" href="notes.html">Open in Notes</a>'] : extra.resolved ? [B('Open again', 'reopen')] : extra.lost ? [B('Choose its place…', 'place'), B('Resolve', 'resolve', 'btn-ghost')] : [B('Reply', 'reply'), B('Resolve', 'resolve', 'btn-ghost')])}</article>`;
  let stale = false;
  /* A paragraph as the person wrote it in their language, and as it is suggested in another (ADR-0022, layer 3). */
  const OWN = 'El daño acumulado por fatiga se modela como una suma lineal de los bloques de carga~\\cite{okonkwo2019}.', ENGLISH = 'Cumulative fatigue damage is commonly modelled as a linear sum over load blocks~\\cite{okonkwo2019}.';
  const CARDS = {
    translate: () => `<article class="proposal rv" tabindex="0" data-id="translate" data-kind="suggestion" aria-label="The agent suggests this paragraph in English">
      <div class="proposal-head">${icon('sparkle', 'ico-agent')}<span class="label">The agent suggests, in English</span><span class="when">line 20</span></div>
      <div class="ms-pair"><div><h4>Your text</h4><p>${OWN}</p></div><div><h4>English</h4><p>${ENGLISH}</p></div></div>
      <p class="rv-check">${icon('list-checks')}<span>“Bloque de carga” is “load block”, as in the rest of the text.</span></p>
      <p class="rv-check">${icon('check')}<span>Checked: citations, numbers and formulas did not change.</span></p>
      <p class="rv-check">${icon('info')}<span>Your own text is kept beside it.</span></p>${actions(accept)}</article>`,
    'agent-1': () => stale ? `<article class="proposal rv" tabindex="0" data-id="agent-1" data-kind="suggestion" aria-label="A suggestion of the agent for an older text">
      <div class="proposal-head">${icon('sparkle', 'ico-agent')}<span class="label">The agent suggests</span><span class="when">line 15</span></div>
      <div class="diff"><ins class="tc by-agent">Failure initiated at the adhesive interface in 41 of 48 coupons.</ins></div>
      <p class="rv-check is-warn">${icon('alert')}<span><b>Out of date:</b> line 15 changed after this suggestion, so it cannot be accepted as it is.</span></p>${actions([B('Suggest again', 'again'), B('Reject', 'reject')])}</article>` : `<article class="proposal rv" tabindex="0" data-id="agent-1" data-kind="suggestion" aria-label="The agent suggests a sentence">
      <div class="proposal-head">${icon('sparkle', 'ico-agent')}<span class="label">The agent suggests</span><span class="when">line 15</span></div>
      <div class="diff"><ins class="tc by-agent">Failure initiated at the adhesive interface in 41 of 48 coupons.</ins></div>
      <p class="rv-check">${icon('list-checks')}<span>Rests on claim C-007. 3 of 4 checks done, the method is not settled.</span></p>
      <p class="rv-check">${icon('check')}<span><b>You asked for this:</b> “say how many failed at the interface”. Checked: it adds the number 48, it adds the number 41, and nothing else of the citations, numbers and formulas.</span></p>${actions(accept)}</article>`,
    'tc-1': () => `<article class="proposal rv is-person by-1" tabindex="0" data-id="tc-1" data-kind="suggestion" aria-label="Tomás Herrera suggests a change">
      <div class="proposal-head"><span class="avatar avatar-sm" aria-hidden="true">TH</span><span class="label">Tomás Herrera suggests</span><span class="when">line 15</span></div>
      <div class="diff"><del class="tc by-1">markedly</del> <ins class="tc by-1">substantially</ins></div>${actions(accept)}</article>`,
    nair: () => comment('nair', 'PN', 'line 14', 'constant-amplitude tests', ['Can we cite the spectrum standard here? Reviewers will ask which one.', '<span class="who by-1" style="color:var(--author-1)">Tomás Herrera</span> Fair. I will add the reference to the library.']),
    karlsson: () => comment('karlsson', 'IK', 'line 15', '48 coupons', ['Table 2 lists 46 valid specimens. Is this count before or after exclusions?'], { kind: 'Question' }),
    /* What the person suggests is theirs to change: there is nobody to discuss it with. */
    own: () => `<article class="proposal rv is-person by-3" tabindex="0" data-id="own" data-kind="suggestion" aria-label="You suggest a change">
      <div class="proposal-head"><span class="avatar avatar-sm" aria-hidden="true">EF</span><span class="label">You suggest</span><span class="when">line 14</span></div>
      <div class="diff"><del class="tc by-3">yet</del> <ins class="tc by-3">but</ins></div>${actions(accept.slice(0, 2))}</article>`,
    settled: () => comment('settled', 'PN', 'line 20', 'Cumulative fatigue damage', ['Say whose rule this is.', '<span class="who by-3" style="color:var(--author-3)">You</span> Done, Miner is cited.'], { resolved: true }),
    style: () => `<article class="proposal rv" tabindex="0" data-id="style" data-kind="suggestion" aria-label="The agent suggests clearer wording">
      <div class="proposal-head">${icon('sparkle', 'ico-agent')}<span class="label">The agent suggests</span><span class="when">line 20</span></div>
      <div class="diff"><del class="tc by-agent">is commonly modelled as a linear sum over</del> <ins class="tc by-agent">is usually modelled as the linear sum of</ins> load blocks</div>
      <p class="rv-check">${icon('check')}<span>Checked: citations, numbers and formulas did not change.</span></p>${actions(accept)}</article>`,
    blocked: () => `<article class="proposal rv" tabindex="0" data-id="blocked" data-kind="suggestion" aria-label="A blocked suggestion of the agent">
      <div class="proposal-head">${icon('sparkle', 'ico-agent')}<span class="label">The agent suggests</span><span class="when">results.tex, line 8</span></div>
      <div class="diff">Life rose by <del class="tc by-agent">12 %</del> <ins class="tc by-agent">about a tenth</ins></div>
      <p class="rv-check is-warn">${icon('alert')}<span><b>Blocked:</b> it changes the number 12 %. Copy the words you want by hand.</span></p>${actions([B('Copy the text', 'copy'), B('Reject', 'reject')])}</article>`,
    lost: () => comment('lost', 'TH', '3 days ago', 'the baseline layup shows a wide scatter band', ['Show the scatter as a range, not just the mean.'], { lost: true, note: `${icon('info')}<span>The text was changed and these words are no longer in it.</span>` }),
  };
  const review = $('#review'); let filter = 'All', order = ['agent-1', 'tc-1', 'nair', 'karlsson', 'lost'];
  const mode = { suggest: false, bar: true };
  const reviewHead = () => `<div class="rv-head"><button class="btn btn-sm" type="button" title="Ctrl+Alt+M" data-review="comment">${icon('comment')}Comment</button><span class="grow"></span><div class="seg" role="group" aria-label="What you type"><button type="button" aria-pressed="${!mode.suggest}" data-review="edit">Editing</button><button type="button" aria-pressed="${mode.suggest}" title="Your changes become suggestions." data-review="suggest">Suggesting</button></div></div>`;
  function drawReview(current = 'agent-1') {
    review.innerHTML = `${reviewHead()}${order.map((id) => CARDS[id] ? CARDS[id]() : '').join('')}
      <details class="rv-fold" id="rv-blocked"><summary>${icon('chevron-right', 'i-sm twisty')}<span class="grow">1 blocked suggestion</span></summary><div class="stack">${CARDS.blocked()}</div></details>
      <div class="rv-head"><button class="btn btn-sm btn-ghost" type="button" id="rv-filter">${filter === 'All' ? 'Show all' : filter}${icon('chevron-down', 'i-sm')}</button><span class="meta">12 resolved</span></div>`;
    popup($('#rv-filter'), () => ['All', 'Suggestions', 'Comments', 'Only mine', 'Resolved'].map((l) => ({ label: l, radio: true, checked: filter === l, run: () => { filter = l; drawReview(null); } })).concat('-', { label: 'By person', sub: ['Priya Nair', 'Tomás Herrera', 'Ines Karlsson', 'The agent'].map((l) => ({ label: l, checked: true })) }), 'Show');
    $$('.rv', review).forEach((c) => { if ((filter === 'Suggestions' && c.dataset.kind !== 'suggestion') || (filter === 'Comments' && c.dataset.kind !== 'comment') || filter === 'Only mine' && !c.dataset.id.startsWith('mine') || filter === 'Resolved') c.hidden = true; });
    if (filter === 'Resolved') $('#rv-blocked').insertAdjacentHTML('beforebegin', CARDS.settled());
    if (['Only mine', 'Resolved'].includes(filter) && !$$('.rv:not([hidden])', review).some((c) => !c.closest('details'))) $('#rv-blocked').insertAdjacentHTML('beforebegin', '<p class="fx-empty">Nothing here.</p>');
    count(); select(current);
  }
  const count = () => { const n = order.length + 1; $('#rv-count').textContent = n; };
  function select(id) {
    $$('.rv', review).forEach((c) => { const on = c.dataset.id === id; c.classList.toggle('is-current', on); if (on) c.setAttribute('aria-current', 'true'); else c.removeAttribute('aria-current'); });
    $$('.is-anchor').forEach((a) => a.classList.remove('is-anchor'));
    const mark = id && $(`#code [data-card="${id}"]`); if (mark && !mark.classList.contains('ms-ghost')) mark.classList.add('is-anchor');
  }
  function decide(id, yes) {
    const card = $(`.rv[data-id="${id}"]`, review); order = order.filter((x) => x !== id);
    if (id === 'agent-1') { const g = $('#ghost'); if (yes) { const l = el('<div class="code-line" data-ln="16" id="added"><span class="ln">16</span><span class="lc">Failure initiated at the adhesive interface in 41 of 48 coupons.</span></div>'); g.after(l); number(); } g.hidden = true; }
    if (id === 'tc-1') { const s = $('#code [data-card="tc-1"]'); s.dataset.was = s.innerHTML; s.textContent = yes ? 'substantially' : 'markedly'; }
    if (id === 'translate') { $('#translated').remove(); translated = yes; if (yes) line20(false); }
    if (card) { const done = el(`<p class="rv-done" role="status">${icon(yes ? 'check' : 'x')}<span>${yes ? 'Accepted. It is in the text now.' : 'Rejected. The text did not change.'}</span><button class="btn btn-ghost btn-sm" type="button">Undo</button></p>`); card.replaceWith(done);
      $('button', done).addEventListener('click', () => { if (id === 'translate') { translate(); return; } order.unshift(id); if (id === 'agent-1') { $('#ghost').hidden = false; const a = $('#added'); if (a) a.remove(); number(); } if (id === 'tc-1') { const s = $('#code [data-card="tc-1"]'); s.innerHTML = s.dataset.was; } drawReview(id); }); }
    count();
  }
  function number() { let n = 6; $$('.code-line', code).forEach((l) => { if (l.hidden) return; if (l.dataset.only) { l.querySelector('.ln').lastChild.textContent = 5; return; } n += 1; l.dataset.ln = n; l.querySelector('.ln').lastChild.textContent = n; }); }
  review.addEventListener('click', (event) => {
    const top = event.target.closest('[data-review]'); if (top && top.dataset.review !== 'comment') suggest(top.dataset.review === 'suggest');
    const card = event.target.closest('.rv'), act = event.target.closest('[data-act]'); if (!card) return;
    if (!act) { select(card.dataset.id); return; }
    const id = card.dataset.id, a = act.dataset.act;
    if (a === 'accept' || a === 'reject') decide(id, a === 'accept');
    else if (a === 'resolve') { order = order.filter((x) => x !== id); card.remove(); count(); say('Resolved. It is still in Show, Resolved.'); }
    else if (a === 'reopen') { card.remove(); say('Open again'); }
    else if (a === 'reply' || a === 'discuss') { select(id); if (!$('.ms-reply', card)) { $('.card-actions', card).insertAdjacentHTML('beforeend', '<span class="meta">Ctrl+Enter</span>'); $('.card-actions', card).insertAdjacentHTML('beforebegin', `<textarea class="textarea ms-reply" rows="2" style="width:100%;margin-top:var(--s-2)" aria-label="Your answer" placeholder="${a === 'reply' ? 'Write an answer. @ mentions a person or the agent.' : 'Say what to change. The agent answers with a new suggestion.'}"></textarea>`); } $('.ms-reply', card).focus(); }
    else if (a === 'again') { stale = false; $('#ghost').hidden = false; drawReview('agent-1'); }
    else if (a === 'place') say('Select the words in the text, then press Enter'); else say(act.textContent);
  });
  review.addEventListener('keydown', (event) => { const card = event.target; if (!card.classList.contains('rv')) return; const all = $$('.rv', review).filter((c) => c.checkVisibility()); const i = all.indexOf(card);
    if (event.key === 'Enter') select(card.dataset.id); else if (event.key === 'ArrowDown' && all[i + 1]) all[i + 1].focus(); else if (event.key === 'ArrowUp' && i > 0) all[i - 1].focus(); else return; event.preventDefault(); });
  context(review, (t) => { const c = t.closest('.rv'); if (!c) return null; const sug = c.dataset.kind === 'suggestion';
    return { label: 'Review', rows: sug ? [{ label: 'Accept', run: () => decide(c.dataset.id, true) }, { label: 'Reject', run: () => decide(c.dataset.id, false) }, { label: 'Go to its place' }, { label: 'Copy the text' }] : c.dataset.me ? [{ label: 'Go to its place' }, { label: 'Copy the text' }, '-', { label: 'Delete note…', danger: true }] : [{ label: 'Reply', key: 'R' }, { label: 'Resolve', key: 'Ctrl+Enter' }, { label: 'Go to its place' }, { label: 'Copy the text' }, '-', { label: 'Delete your answer…', danger: true }, { label: 'Delete comment…', danger: true }] }; });

  /* ---------- A comment: for everyone, or only for me (a note) ---------- */
  function compose(me, empty) {
    FilesDock('review'); $('#sentence').classList.add('sel');
    const old = $('.ms-compose', review); if (old) old.remove();
    const card = el(`<article class="comment ms-compose by-3" aria-label="New comment on line 16"><header class="comment-head"><span class="avatar avatar-sm" aria-hidden="true">EF</span><span class="who">New comment</span><span class="when">line 16</span></header>
      <blockquote class="quote">These results shows that the layup is robust</blockquote>
      <textarea class="textarea" id="ms-text" rows="3" aria-label="Comment" placeholder="Write a comment. @ mentions a person or the agent."></textarea><div class="ms-mention" role="listbox" aria-label="Mention" hidden></div>
      <div class="ms-who"><div class="seg" role="group" aria-label="Who sees it"><button type="button" aria-pressed="true" data-me="no">${icon('users', 'i-sm')}Everyone</button><button type="button" aria-pressed="false" data-me="yes">${icon('lock', 'i-sm')}Only me</button></div>
      <label class="sr-only" for="ms-kind">Kind</label><select class="select" id="ms-kind"><option>Comment</option><option>Question</option><option>Suggestion</option><option>To do</option></select></div>
      <p class="note" id="ms-where"></p><div class="card-actions" style="display:flex"><button class="btn btn-sm btn-primary" type="button" id="ms-post"></button><button class="btn btn-sm" type="button" id="ms-cancel">Cancel</button><span class="meta">Ctrl+Enter</span></div></article>`);
    $('.rv-head', review).after(card); review.scrollTop = 0;
    const text = $('#ms-text'), list = $('.ms-mention', card);
    const audience = (only) => { $$('[data-me]', card).forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.me === 'yes') === only))); $('#ms-kind').hidden = only;
      $('#ms-where').textContent = only ? 'Kept with your notes. You can use it in a map, and the agent can read it.' : 'Kept with the project, not in the .tex. It does not go along if you send only the folder of the paper.'; $('#ms-post').textContent = only ? 'Keep note' : 'Comment'; card.dataset.me = only; };
    $$('[data-me]', card).forEach((b) => b.addEventListener('click', () => audience(b.dataset.me === 'yes')));
    const done = () => { card.remove(); $('#sentence').classList.remove('sel'); };
    const post = () => {
      if (!text.value.trim()) { text.setAttribute('aria-invalid', 'true'); if (!$('.field-error', card)) text.insertAdjacentHTML('afterend', `<p class="field-error" role="alert">${icon('alert', 'i-sm')}Write something first.</p>`); text.focus(); return; }
      const only = card.dataset.me === 'true', agent = /@agent/.test(text.value), body = esc(text.value); done();
      CARDS['mine-1'] = () => comment('mine-1', 'EF', 'line 16', 'These results shows that the layup is robust', [body], { me: only, note: agent ? `${icon('sparkle', 'ico-agent')}<span>The agent was asked. Its answer comes here as a suggestion.</span>` : '' });
      order = ['mine-1', ...order.filter((x) => x !== 'mine-1')]; drawReview('mine-1'); say(only ? 'Note kept' : 'Comment added');
    };
    $('#ms-post').addEventListener('click', post); $('#ms-cancel').addEventListener('click', done);
    text.addEventListener('input', () => { const m = /@(\w*)$/.exec(text.value); list.hidden = !m; if (m) { list.innerHTML = ['agent', 'Priya Nair', 'Tomás Herrera', 'Ines Karlsson'].filter((n) => n.toLowerCase().includes(m[1].toLowerCase())).map((n, i) => `<button class="menu-item" type="button" role="option" aria-selected="${i === 0}">${icon(n === 'agent' ? 'sparkle' : 'user', n === 'agent' ? 'ico-agent' : '')}${n}</button>`).join(''); $$('button', list).forEach((b) => b.addEventListener('click', () => { text.value = text.value.replace(/@\w*$/, `@${b.textContent.trim()} `); list.hidden = true; text.focus(); })); } });
    text.addEventListener('keydown', (event) => { if (event.key === 'Enter' && event.ctrlKey) { event.preventDefault(); post(); } if (event.key === 'Escape') { if (!list.hidden) list.hidden = true; else done(); } });
    audience(!!me); text.focus(); if (empty) post(); return { text, post };
  }

  /* ---------- Details: what is selected ---------- */
  const CHECKS = [['check-circle', 'is-supported', 'The passage is in its source', 'yes'], ['check-circle', 'is-supported', 'The passage supports it', 'yes'], ['circle-dashed', 'is-inconclusive', 'The result can be repeated', 'not settled'], ['minus-circle', '', 'The method was reviewed', 'not checked']];
  const FACTS = '<details class="ref-fold"><summary>' + icon('chevron-right', 'i-sm twisty') + '<span class="label">This file</span><span class="meta">14 kB</span></summary><dl class="fx-facts"><dt>Place</dt><dd>main.tex</dd><dt>Words</dt><dd>4,812 in the manuscript, 184 in the abstract</dd><dt>Text</dt><dd>UTF-8, LF</dd><dt>Changed</dt><dd>today, 10:14</dd></dl></details>';
  const ownValue = (since) => `<p class="meta">Value V-3f1a09c2/value</p><p class="fx-title tnum">−0.092</p><p>b · B2</p>${since ? `<p class="rv-check is-warn">${icon('alert')}<span>${since}</span></p>` : ''}<dl class="fx-facts"><dt>Result</dt><dd>Fit parameters by batch</dd><dt>From</dt><dd>fatigue-sn-fit.ipynb, cell 2</dd></dl><div class="det-actions"><button class="btn btn-sm" type="button">Open the result</button><button class="btn btn-sm btn-ghost" type="button" data-leave="Analysis|notebook.html">Open the notebook</button></div>`;
  /* An equation and the theorem that proves it. Lean says that the proof holds; only the person says that the two state the same. */
  const EQ = '\\begin{equation}\\label{eq:miner}\n  D = \\sum_{i=1}^{k} \\frac{n_i}{N_i} \\le 1,\n\\end{equation}';
  const THEOREMS = [
    { name: 'sum_le_one', at: 'proofs/miner.lean', states: '(hN : ∀ i ∈ s, 0 < N i) (hn : ∀ i ∈ s, n i ≤ w i * N i) (hw : ∑ i ∈ s, w i = 1) :\ndamage s n N ≤ 1', terms: 'def damage (s : Finset ℕ) (n N : ℕ → ℝ) : ℝ :=\n  ∑ i ∈ s, n i / N i' },
    { name: 'damage_eqStress', at: 'proofs/fatigue.lean', states: '(hC : 0 < C) (hm : 0 < m) (hN : 0 < ∑ i ∈ s, n i) :\n(∑ i ∈ s, n i) / life C m (eqStress s n σ m) = damage s n σ C m', terms: '' },
  ];
  /* A theorem or a lemma of the text is tied in the same way. */
  const LEMMA = '\\begin{lemma}\\label{lem:miner}\n  With no block over its share of the life, the damage of the joint is at most 1.\n\\end{lemma}';
  const pair = (t, lemma) => `<h3>The ${lemma ? 'statement' : 'equation'}</h3><pre class="pick-code">${esc(lemma ? LEMMA : EQ)}</pre><h3>The theorem</h3><pre class="pick-code">${esc(t.states)}</pre>${t.terms ? `<h3>The definitions it uses</h3><pre class="pick-code">${esc(t.terms)}</pre>` : ''}`;
  const equation = (warn, again, lemma) => `<p class="meta">${lemma ? 'Statement lem:miner' : 'Equation eq:miner'}</p><p class="fx-title">sum_le_one</p><p class="meta">proofs/miner.lean</p>
    ${warn ? `<p class="rv-check is-warn">${icon('alert')}<span>${warn}</span></p>` : `<p class="rv-check">${icon('check-circle')}<span>Proved, checked by Lean 4.37.1</span></p>`}
    <div class="ms-pair">${pair(THEOREMS[0], lemma)}</div><p class="meta">Eduardo Firvida said on 24 July that they state the same.</p>
    <div class="det-actions"><button class="btn btn-sm" type="button">Open the theorem</button>${again ? '<button class="btn btn-sm btn-ghost" type="button" data-tie>Compare them again…</button>' : ''}<button class="btn btn-sm btn-ghost" type="button">Untie them</button></div>`;
  const DET = {
    equation: equation(), statement: equation('', false, true), 'equation-changed': equation('The equation is not the one that was compared with the theorem', true),
    'equation-other': equation('It is proved, and it states something else than when it was added', true), 'equation-gap': equation('It has a gap: a line says “sorry”'), 'equation-lost': equation('The theorem is not in its file any more').replace('<button class="btn btn-sm" type="button">Open the theorem</button>', ''),
    own: `<p class="meta">Line 20, put in English</p><p class="fx-title">The text you wrote</p><blockquote class="quote">${OWN}</blockquote><div class="det-actions"><button class="btn btn-sm" type="button">Copy the text</button></div>${FACTS}`,
    '': `<div class="fx-empty">${icon('target')}<p>Select a claim, a value or a citation in the text to see it here.</p></div>${FACTS}`,
    claim: `<p class="meta">Claim C-004</p><p class="claim-statement">The substantially longer mean life of the bonded coupons holds under variable-amplitude loading.</p><p class="meta">3 passages for it, 1 against. 3 of 4 checks done.</p><ul class="fx-checks" aria-label="Checks">${CHECKS.map(([i, c, t, s]) => `<li>${icon(i, c)}${t}<span class="meta">${s}</span></li>`).join('')}</ul><div class="det-actions"><button class="btn btn-sm" type="button" data-leave="Claims|ledger.html">Open in Claims</button></div>
      <details class="ref-fold"><summary>${icon('chevron-right', 'i-sm twisty')}<span class="label">Used in</span><span class="meta">3 places</span></summary><ul class="fx-checks"><li>${icon('file-code')}main.tex, line 15</li><li>${icon('file-code')}results.tex, line 8</li><li>${icon('network')}Map: Fatigue models</li></ul></details>`,
    value: `<p class="meta">Value C-004/mean</p><p class="fx-title tnum">231&#8239;400 cycles</p><p class="meta">Mean life to failure, <i>n</i> = 48 coupons</p><dl class="fx-facts"><dt>Claim</dt><dd>C-004, 3 of 4 checks done</dd><dt>From</dt><dd>fatigue-sn-fit.ipynb, cell 5, run 0411</dd><dt>In the text</dt><dd>the same number as in the run</dd></dl><div class="det-actions"><button class="btn btn-sm" type="button" data-show="claim">Show the claim</button><button class="btn btn-sm btn-ghost" type="button" data-leave="Analysis|notebook.html">Open the notebook</button></div>`,
    /* A number of one's own: where it comes from, and what happened to its result since. */
    'value-own': ownValue(),
    'value-newer': ownValue('There is a newer one: −0.094. The text and the PDF keep −0.092 until you choose another.'),
    'value-old-data': ownValue('Its table was made with an earlier version of data/coupons.csv, so this number may be another now.'),
    'value-changed': ownValue('The file of this result is not the one the number was read from. The PDF still prints −0.092.'),
    'value-estimate': `<p class="meta">Value V-b81d6e05/value</p><p class="fx-title tnum">41.2 ± 0.3 MPa</p><p>Stress (MPa) · 100000</p><dl class="fx-facts"><dt>Result</dt><dd>Stress against cycles, reference joints</dd><dt>From</dt><dd>Figure 5, Wang and Li 2022</dd><dt>Kind</dt><dd>An estimate, read from a figure</dd></dl><div class="det-actions"><button class="btn btn-sm" type="button">Open the result</button></div>`,
    cite: `<p class="meta">Reference okonkwo2019</p><p class="fx-title">A stiffness-degradation model for glass-fibre adhesive joints under spectrum loading</p><p class="meta">Okonkwo et al., 2019 · Composite Structures</p><div class="det-actions"><button class="btn btn-sm" type="button" data-leave="Library|reader.html">Open the PDF</button><button class="btn btn-sm btn-ghost" type="button" data-leave="Library|library.html">Show in Library</button></div><dl class="fx-facts"><dt>Cited here</dt><dd>2 times: lines 20 and 24</dd><dt>Claims that rest on it</dt><dd><span class="fx-claims"><button class="cite" type="button" title="The mean life to failure of the 48 coupons is 231 400 cycles." data-leave="Claims|ledger.html">C-004</button><button class="cite" type="button" title="Linear damage sums overestimate the life under spectrum loading." data-leave="Claims|ledger.html">C-011</button></span></dd></dl>`,
  };
  function details(kind = '') { FilesDock('details'); const d = $('#details'); d.innerHTML = DET[kind].includes(FACTS) ? DET[kind] : DET[kind] + FACTS; $$('[data-leave]', d).forEach((b) => b.addEventListener('click', () => Files.leave(...b.dataset.leave.split('|')))); $('[data-tie]', d)?.addEventListener('click', () => tie()); $$('[data-show]', d).forEach((b) => b.addEventListener('click', () => details(b.dataset.show))); }

  /* Which theorem proves the equation: a list that is searched, and the two texts one over the other. */
  function tie(rows = THEOREMS, lemma = false) {
    const name = lemma ? 'lem:miner' : 'eq:miner';
    const root = ask({ title: `Which theorem proves ${name}?`, wide: 'look', note: 'Lean checks the proof. It cannot tell whether the theorem is about the same thing: read the hypotheses too.',
      body: `<div class="field">${icon('search')}<input class="input" type="search" aria-label="Search your theorems" placeholder="Search your theorems"></div>
        <div class="np-choices np-pick" role="radiogroup" aria-label="Which theorem proves ${name}?">${rows.map((t, i) => `<label class="np-choice"><input type="radio" name="tie" value="${i}"${i ? '' : ' checked'}><span><b>${t.name}</b><span class="meta">${t.at}</span></span></label>`).join('')}</div>
        ${rows.length ? `<section class="ms-tied ms-pair" tabindex="0" aria-label="The ${lemma ? 'statement' : 'equation'} and the theorem"></section>` : '<p class="dialog-note">No proofs yet. A theorem of a Lean file is here once Lean has checked it.</p>'}`,
      actions: [{ label: 'Cancel' }, { label: 'They state the same', kind: 'btn-primary', run: () => details(lemma ? 'statement' : 'equation') }] });
    const draw = () => { const at = $('[name="tie"]:checked', root); if (at) $('.ms-tied', root).innerHTML = pair(rows[Number(at.value)], lemma); };
    $$('[name="tie"]', root).forEach((r) => r.addEventListener('change', draw)); draw();
    $('.btn-primary', root).disabled = rows.length === 0; $('input[type="search"]', root).focus();
  }

  /* ---------- Insert: one window, one list per kind ---------- */
  const PICK = {
    citation: { title: 'Insert a citation', from: 'your library', ico: 'quote', rows: [['A stiffness-degradation model for glass-fibre adhesive joints', 'Okonkwo et al., 2019', '\\cite{okonkwo2019}'], ['Rainflow counting versus cycle-block approaches', 'Haverkamp et al., 2018', '\\cite{haverkamp2018}'], ['Mesh sensitivity of cohesive elements', 'Nakamura et al., 2020', '\\cite{nakamura2020}'], ['Group “spectrum loading”', '12 sources of the library, cited together', '\\cite{[[kw:spectrum loading]]}']] },
    passage: { title: 'Insert a passage from a source', from: 'the passages you noted', ico: 'text-quote', rows: [['“Stiffness loss is fitted per load block, not per cycle”', 'Okonkwo 2019, p. 3', '\\kqcite{P-51c0}'], ['“Glass/epoxy coupons only, R = 0.1 throughout”', 'Okonkwo 2019, p. 7', '\\kqcite{P-51d2}']] },
    label: { title: 'Insert a reference to a label', from: 'the labels of this manuscript', ico: 'hash', rows: [['eq:miner', 'Equation, line 21', '\\eqref{eq:miner}'], ['fig:life', 'Figure, line 29', '\\ref{fig:life}'], ['tab:batches', 'Table, results.tex line 23', '\\ref{tab:batches}']] },
    value: { title: 'Insert a value', from: 'your claims and tables', ico: 'list-checks', rows: [['Mean life to failure, 48 coupons', 'C-004/mean · cycles', '\\kqvalue{C-004/mean}', '231 400'], ['Coupons in the fit', 'C-004/n', '\\kqvalue{C-004/n}', '48'], ['Standard deviation of life', 'C-004/sd · cycles', '\\kqvalue{C-004/sd}', '58 900'], ['b · B1', 'Fit parameters by batch', '\\kqvalue{V-7c20e4d9/value}', '−0.081'], ['Fit parameters by batch', 'fatigue-sn-fit.ipynb, cell 2. 3 rows, 4 columns', 'cells:fit'], ['Stress against cycles, reference joints', 'Figure 5, Wang and Li 2022. 3 rows, 4 columns', 'cells:chart'], ['Strength by batch', 'fatigue-sn-fit.ipynb, cell 3. 3 rows, 4 columns', 'cells:strength'], ['Slope of the fit', 'fatigue-sn-fit.ipynb, cell 4. 2 rows, 4 columns', 'cells:slope'], ['Coupons that failed at the interface', 'C-007 was changed by hand and is no longer the accepted one', '', '', true]] },
    /* A number is kept in a library: with none, the window says so and offers no table. */
    'value-none': { title: 'Insert a value', from: 'your claims and tables', ico: 'list-checks', rows: [], empty: 'A number is kept in a library with the result it comes from, and this project has no library. Add or create one in Libraries.' },
    figure: { title: 'Insert a figure', from: 'the figures you kept', ico: 'image', rows: [['Cycles to failure by batch', 'fatigue-sn-fit.ipynb, cell 5', '\\begin{figure}[t]\n  \\centering\n  \\kqfigure[width=.9\\linewidth]{R-3f9a1c72}\n  \\caption{\\kqcaption{R-3f9a1c72}}\\label{fig:R-3f9a1c72}\n\\end{figure}'], ['S–N curve of 46 coupons', 'fatigue-sn-fit.ipynb, cell 2. An SVG file: the build makes an image of it at 300 ppi', '\\kqfigure{R-1d77f0a4}'], ['Residuals against fitted life', 'It changed since it was kept. Keep it again in the notebook', '', '', true], ['Coupon thickness before and after cleaning', 'Its file is missing', '', '', true]] },
    table: { title: 'Insert a table', from: 'the tables you kept', ico: 'table', rows: [['Fit parameters by batch', 'fatigue-sn-fit.ipynb, cell 2. 3 rows, 4 columns', '\\begin{table}[t]\n  \\centering\n  \\caption{\\kqcaption{R-6a2fd1b8}}\\label{tab:R-6a2fd1b8}\n  \\kqtable{R-6a2fd1b8}\n\\end{table}'], ['Failure modes by batch', 'fatigue-sn-fit.ipynb, cell 4. 3 rows, 3 columns', '\\kqtable{R-0e9c43d5}'], ['Life by batch', 'life-by-batch.csv. 3 rows, 3 columns', '\\kqtable{R-91be30c7}'], ['Residuals of the fit', '46 rows, and 40 is the most a page takes. It is not cut, so it cannot go in', '', '', true]] },
    note: { title: 'Insert a note', from: 'your notes', ico: 'sticky-note', rows: [['Crack initiation sites', 'Your note', '\\kqnote{R-0231c4d8}'], ['The answer about load blocks', 'An answer of the agent', '\\kqnote{R-0077aa19}']] },
  };
  /* What the chosen one is, so that a person puts in the right one without knowing its key. The same place for every kind; what is not known is left out. */
  const facts = (rows) => `<dl class="fx-facts">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
  const grid = (rows) => `<div class="pick-table"><table class="table"><thead><tr>${rows[0].map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.slice(1).map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const pdf = '<div class="det-actions"><button class="btn btn-sm" type="button" data-look="pdf">Open the PDF</button></div>';
  const LOOK = {
    '\\cite{okonkwo2019}': `<b>A stiffness-degradation model for glass-fibre adhesive joints under spectrum loading</b><p>C. Okonkwo, M. Selvag, H. Aalto</p><p class="meta">Composite Structures · 2019</p><p class="pick-text">Glass-fibre adhesive joints in wind-turbine blades see variable-amplitude loading that constant-amplitude S–N data do not capture. We propose a stiffness-degradation model in which the joint compliance grows with a damage variable driven by the load-block spectrum, and calibrate it on 54 coupons.</p><p class="meta">Cited 2 times in this manuscript</p>${pdf}`,
    '\\cite{haverkamp2018}': `<b>Rainflow counting versus cycle-block approaches for bonded joints</b><p>L. Haverkamp, S. Ito</p><p class="meta">Fatigue Fract. Eng. Mater. · 2018</p><p class="st st-sm is-off">${icon('alert')}Retraction reported</p><p class="pick-text">Two ways of counting cycles are compared on the same spectrum of loads, for joints with thin and thick bond lines.</p>${pdf}`,
    '\\cite{nakamura2020}': '<b>Mesh sensitivity of cohesive elements in explicit dynamics</b><p>R. Nakamura, P. Duarte</p><p class="meta">Finite Elem. Anal. Des. · 2020</p><p class="meta">No abstract and no PDF in your library.</p>',
    '\\cite{[[kw:spectrum loading]]}': '<b>12 sources with “spectrum loading”</b><p class="meta">Okonkwo 2019, Haverkamp 2018, Nakamura 2020 and 9 more. A source that gets this keyword later is cited too.</p>',
    '\\kqcite{P-51c0}': `<blockquote class="quote">Stiffness loss is fitted per load block, not per cycle.</blockquote><p>A stiffness-degradation model for glass-fibre adhesive joints under spectrum loading</p><p class="meta">Okonkwo et al., 2019, p. 3</p><p class="meta">Your note: the reason why our fit differs.</p>${pdf}`,
    '\\kqnote{R-0231c4d8}': '<b>Crack initiation sites</b><p>In 41 of 48 coupons the crack starts at the interface, within 2 mm of the edge of the overlap.</p><p class="meta">Your note</p>',
    '\\kqnote{R-0077aa19}': '<b>The answer about load blocks</b><p>The two models differ in what they count: one counts cycles, the other blocks.</p><p class="meta">An answer of the agent. The text says so, and that it is not evidence.</p>',
    '\\kqtable{R-91be30c7}': `${grid([['batch', 'coupons', 'life'], ['B1', '16', '231400'], ['B2', '16', '198200'], ['B3', '16', '244900']])}<b>Life by batch</b>${facts([['From', 'life-by-batch.csv'], ['Kept', 'today, 10:12'], ['Size', '3 rows, 3 columns']])}`,
    '\\eqref{eq:miner}': '<pre class="pick-code">\\begin{equation}\\label{eq:miner}\n  D = \\sum_{i=1}^{k} \\frac{n_i}{N_i} \\le 1,\n\\end{equation}</pre><p class="meta">main.tex, line 21</p>',
    '\\kqvalue{V-7c20e4d9/value}': `<p class="fx-title tnum">−0.081</p><p>b · B1, Fit parameters by batch</p>${facts([['From', 'fatigue-sn-fit.ipynb, cell 2']])}`,
    '\\kqvalue{C-004/mean}': `<p class="fx-title tnum">231&#8239;400 cycles</p><p>The mean life of the bonded coupons is longer under variable-amplitude loading.</p>${facts([['Claim', 'C-004, 3 of 4 checks done'], ['From', 'fatigue-sn-fit.ipynb, cell 5']])}`,
    figure: `<div class="pick-img">${'<svg class="fig" viewBox="0 0 200 70" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M18 4v56h176"/><rect x="40" y="26" width="28" height="24"/><rect x="92" y="14" width="28" height="30"/><rect x="144" y="32" width="28" height="18"/><path d="M54 14v12M54 50v6M106 6v8M106 44v10M158 24v8M158 50v6M40 38h28M92 28h28M144 42h28"/></svg>'}</div><b>Cycles to failure by batch</b>${facts([['From', 'fatigue-sn-fit.ipynb, cell 5'], ['Kept', 'yesterday, 16:20'], ['File', 'PNG, 1600 × 1000']])}<div class="det-actions"><button class="btn btn-sm" type="button" data-look="notebook">Open the notebook</button></div>`,
    table: `${grid([['batch', 'b', 'A', 'R²'], ['B1', '−0.081', '118.2', '0.87'], ['B2', '−0.092', '131.0', '0.90'], ['B3', '−0.090', '127.4', '0.88']])}<b>Fit parameters by batch</b>${facts([['From', 'fatigue-sn-fit.ipynb, cell 2'], ['Size', '3 rows, 4 columns']])}<div class="det-actions"><button class="btn btn-sm" type="button" data-look="notebook">Open the notebook</button></div>`,
  };
  /* A table of one's own: the numbers in it can be pressed, and the one pressed is what goes into the text. */
  const CELLS = {
    fit: { id: 'V-3f1a09c2', name: 'Fit parameters by batch', from: 'fatigue-sn-fit.ipynb, cell 2', open: 'notebook', rows: [['batch', 'b', 'A', 'R²'], ['B1', '−0.081', '118.2', '0.87'], ['B2', '−0.092', '131.0', '0.90'], ['B3', '−0.090', '127.4', '0.88']] },
    chart: { id: 'V-b81d6e05', name: 'Stress against cycles, reference joints', from: 'Figure 5, Wang and Li 2022', estimate: ' (read from Figure 5 of~\\cite{wang2022})', rows: [['Cycles', '±', 'Stress (MPa)', '±'], ['100000', '2.1 %', '41.2', '0.3'], ['1000000', '2.1 %', '33.5', '0.3'], ['10000000', '2.2 %', '27.9', '0.3']], beside: { 2: { unit: 'MPa' } } },
    /* What a table says beside a number, by the names of its columns: its unit, how sure it is, how many cases. */
    strength: { id: 'V-90be2d17', name: 'Strength by batch', from: 'fatigue-sn-fit.ipynb, cell 3', rows: [['batch', 'Strength (MPa)', 'SE', 'n'], ['B1', '40.1', '0.9', '16'], ['B2', '41.7', '0.8', '16'], ['B3', '39.8', '1.1', '14']], beside: { 1: { unit: 'MPa', sure: ['SE', 2], n: 3 } } },
    slope: { id: 'V-2f6a81c3', name: 'Slope of the fit', from: 'fatigue-sn-fit.ipynb, cell 4', rows: [['term', 'estimate', 'low', 'high'], ['slope', '−0.090', '−0.097', '−0.083'], ['intercept', '125.5', '118.9', '132.1']], beside: { 1: { interval: [2, 3] } } },
  };
  const NUMBER = /^[+−-]?\d+(\.\d+)?$/;
  function cells(t, at, digits, put = {}) {
    const [r, c] = at ?? [], cell = at && t.rows[r][c], held = cell ? (cell.split('.')[1] ?? '').length : 0, n = digits ?? held;
    const said = cell && (n === held ? cell : (cell[0] === '−' ? '−' : '') + Number(cell.replace('−', '')).toFixed(n)), unsure = t.estimate && cell && t.rows[r][c + 1], { unit: known = '', sure, interval, n: many } = (cell && t.beside?.[c]) || {}, unit = put.unit ?? known;
    const table = `<div class="pick-table is-cells"><table class="table"><thead><tr>${t.rows[0].map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${t.rows.slice(1).map((row, i) => `<tr>${row.map((v, j) => `<td>${NUMBER.test(v) && t.rows[0][j] !== '±' ? `<button class="pick-cell" type="button" data-cell="${i + 1},${j}" aria-pressed="${i + 1 === r && j === c}">${v}</button>` : v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    if (!cell) return { html: `${table}<p class="meta">Choose a number of the table.</p>`, out: '' };
    const places = held ? `<div class="pick-places"><label class="field-label" for="pick-places">Decimals</label><select class="select" id="pick-places">${Array.from({ length: held + 1 }, (_, k) => held - k).map((k) => `<option value="${k}"${k === n ? ' selected' : ''}>${k === held ? `${k}, as in the table` : k}</option>`).join('')}</select></div>` : '';
    const value = (field) => `\\kqvalue{${t.id}/${field}}`;
    /* Each thing the table says is one box: its words, and the same words in TeX. */
    const boxes = [
      ...(sure ? [['sure', `${sure[0]} ${t.rows[r][sure[1]]}`, `${sure[0]}~${value('uncertainty')}`]] : []),
      ...(interval ? [['interval', `interval ${t.rows[r][interval[0]]} to ${t.rows[r][interval[1]]}`, `interval ${value('low')} to ${value('high')}`]] : []),
      ...(many ? [['n', `n = ${t.rows[r][many]}`, `$n$~=~${value('n')}`]] : []),
    ];
    const inside = (of) => { const kept = boxes.filter(([id]) => put[id] !== false).map((box) => box[of]); return kept.length ? ` (${kept.join(', ')})` : ''; };
    const unitField = `<div class="pick-places"><label class="field-label" for="pick-unit">Unit</label><input class="input" id="pick-unit" type="text" value="${unit}"></div>`;
    const ticks = boxes.map(([id, words]) => `<label class="pick-quote"><input type="checkbox" data-put="${id}"${put[id] === false ? '' : ' checked'}>${words}</label>`).join('');
    const lacks = interval ? 'The table does not say of what level the interval is.' : !sure && !unsure ? 'The table does not say how sure this number is.' : '';
    return {
      html: `${table}<p class="fx-title tnum">${said}${unsure ? ` ± ${unsure}` : ''}${unit ? ` ${unit}` : ''}${inside(1)}</p><p>${t.rows[0][c]} · ${t.rows[r][0]}, ${t.name}</p>${places}${unitField}${ticks}${lacks ? `<p class="meta">${lacks}</p>` : ''}${facts([['From', t.from], ...(t.estimate ? [['Kind', 'An estimate, read from a figure']] : [])])}`,
      out: `\\kqvalue{${t.id}/value}${unsure ? `~$\\pm$~\\kqvalue{${t.id}/uncertainty}` : ''}${unit ? `~${unit}` : ''}${inside(2)}${t.estimate ?? ''}`,
    };
  }
  const look = (kind, row) => LOOK[row[2]] || (/R-3f9a1c72/.test(row[2]) && kind === 'figure' ? LOOK.figure : /R-6a2fd1b8/.test(row[2]) ? LOOK.table : `<b>${esc(row[0])}</b><p class="meta">${esc(row[1])}</p>`);
  /* Several of one kind go in together: one citation, a list in the words of the manuscript, or one after the other. */
  const listed = (all) => (all.length < 3 ? all.join(' and ') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);
  const together = (kind, all) => kind === 'citation' ? `\\cite{${all.map((out) => out.slice(6, -1)).join(',')}}` : kind === 'figure' || kind === 'table' ? all.join('\n\n') : kind === 'label' || kind === 'value' ? listed(all) : all.join(' ');
  const tick = (none) => (none ? '<span></span>' : `<span class="pick-tick" title="Put it in with the others (Shift+Enter)">${icon('check', 'i-sm')}</span>`);
  function insert(kind, first = 0, cell, words = false, ticked = []) {
    const p = PICK[kind]; let at = 0; const chosen = []; const many = kind !== 'claim';
    const root = ask({ title: p.title, wide: true, body: `<input class="input" type="search" style="width:100%;margin-top:var(--s-3)" role="combobox" aria-expanded="true" aria-controls="pick-list" aria-autocomplete="list" ${p.rows.length ? 'aria-activedescendant="pick-0" ' : ''}aria-label="Search in ${p.from}" placeholder="Search in ${p.from}">
      ${many ? '<ul class="pick-chosen" aria-label="They go in, in this order" hidden></ul>' : ''}
      <div class="pick-two"><div class="pick-list" id="pick-list" role="listbox" aria-label="${p.title}">${p.rows.map(([b, m, , v, off], i) => `<div class="pick" id="pick-${i}" role="option" aria-selected="${i === 0}"${off ? ' aria-disabled="true"' : ''}${many && !off && !/^cells:/.test(p.rows[i][2]) ? ' aria-checked="false"' : ''}>${many ? tick(off || /^cells:/.test(p.rows[i][2])) : ''}${icon(off ? 'alert' : /^cells:/.test(p.rows[i][2]) ? 'table' : p.ico)}<span><b>${esc(b)}</b><span class="meta">${esc(m)}</span></span>${v ? `<span class="val">${v}</span>` : ''}</div>`).join('')}${p.empty ? `<p class="empty">${p.empty}</p>` : ''}</div>
      <section class="pick-look" aria-label="Preview" tabindex="0">${p.rows.length ? '<div class="pick-what"></div><details class="pick-out"><summary>What goes into the text</summary><pre></pre></details>' : ''}</section></div>`, actions: [{ label: 'Cancel' }, { label: 'Insert', kind: 'btn-primary', run: () => say('Inserted at the cursor') }] });
    $('.close-ask', root).classList.add('is-look');
    const input = $('input', root), rows = $$('.pick', root);
    const button = $('.btn-primary', root); button.disabled = p.rows.length === 0;
    let now = '', name = '';
    /* What is chosen stands over the list, in the order it goes in, and the list can be searched again. */
    const drawChosen = () => {
      const list = $('.pick-chosen', root); if (!list) return;
      list.hidden = chosen.length === 0;
      list.innerHTML = chosen.map(({ name }, i) => `<li class="chip"><span>${esc(name)}</span><button class="btn btn-ghost btn-icon btn-sm" type="button" data-drop="${i}" aria-label="Leave out ${esc(name)}">${icon('x', 'i-sm')}</button></li>`).join('');
      $$('[data-drop]', list).forEach((b) => b.addEventListener('click', () => { chosen.splice(Number(b.dataset.drop), 1); drawChosen(); input.focus(); }));
      rows.forEach((r, i) => r.hasAttribute('aria-checked') && r.setAttribute('aria-checked', String(chosen.some((c) => c.row === i))));
      button.textContent = chosen.length > 1 ? `Insert ${chosen.length}` : 'Insert'; button.disabled = chosen.length === 0 && now === '';
      if (chosen.length) { $('.pick-out', root).hidden = false; $('.pick-out pre', root).textContent = together(kind, chosen.map(({ out }) => out)); } else $('.pick-out pre', root).textContent = now;
    };
    const toggle = () => { if (now === '' || !many) return; const own = /^cells:/.test(p.rows[at][2]), i = own ? chosen.findIndex((c) => c.out === now) : chosen.findIndex((c) => c.row === at); if (i >= 0) chosen.splice(i, 1); else chosen.push({ row: at, name, out: now }); drawChosen(); };
    const show = (html, out) => { now = out; $('.pick-what', root).innerHTML = html; $('.pick-out pre', root).textContent = out; $('.pick-out', root).hidden = out === ''; button.disabled = out === ''; if (chosen.length) drawChosen(); };
    const showCells = (t, chosen, digits, put = {}) => {
      const { html, out } = cells(t, chosen, digits, put); if (chosen) name = `${t.rows[chosen[0]][chosen[1]]}, ${t.name}`;
      show(chosen ? `${html}<div class="det-actions"><button class="btn btn-sm" type="button" data-add>Add it and choose another</button></div>` : html, out);
      $('[data-add]', root)?.addEventListener('click', () => { toggle(); input.focus(); });
      $$('.pick-cell', root).forEach((b, n) => { b.tabIndex = chosen ? (b.getAttribute('aria-pressed') === 'true' ? 0 : -1) : n === 0 ? 0 : -1; b.addEventListener('click', () => { const to = b.dataset.cell.split(',').map(Number); showCells(t, to); $(`[data-cell="${to}"]`, root).focus(); }); });
      $('#pick-places', root)?.addEventListener('change', (event) => { showCells(t, chosen, Number(event.target.value), put); $('#pick-places', root).focus(); });
      $('#pick-unit', root)?.addEventListener('change', (event) => showCells(t, chosen, digits, { ...put, unit: event.target.value }));
      $$('[data-put]', root).forEach((box) => box.addEventListener('change', () => { showCells(t, chosen, digits, { ...put, [box.dataset.put]: box.checked }); $(`[data-put="${box.dataset.put}"]`, root).focus(); }));
    };
    /* A passage goes in as a citation, or with its words before it. */
    const quote = ([said, , out]) => {
      const text = () => (words ? `\`\`${said.slice(1, -1)}''~${out}` : out);
      show(`${look(kind, [said, '', out])}<label class="pick-quote"><input type="checkbox"${words ? ' checked' : ''}>With its words, between quotation marks</label>`, text());
      $('.pick-quote input', root).addEventListener('change', (event) => { words = event.target.checked; now = text(); if (chosen.length === 0) $('.pick-out pre', root).textContent = now; });
    };
    const pick = (i, chosen) => { if (rows[i].hidden || p.rows[i][4]) return; at = i; name = kind === 'citation' ? p.rows[i][2].slice(6, -1) : p.rows[i][0]; rows.forEach((r, n) => r.setAttribute('aria-selected', String(n === i))); input.setAttribute('aria-activedescendant', `pick-${i}`); const own = /^cells:(.*)/.exec(p.rows[i][2]); if (own) showCells(CELLS[own[1]], chosen); else if (kind === 'passage') quote(p.rows[i]); else show(look(kind, p.rows[i]), p.rows[i][2]); rows[i].scrollIntoView({ block: 'nearest' }); };
    ticked.forEach((i) => { pick(i); toggle(); });
    if (rows.length) pick(first, cell); input.focus();
    rows.forEach((r, i) => r.addEventListener('click', (event) => { pick(i); if (event.target.closest('.pick-tick')) { toggle(); input.focus(); } }));
    input.addEventListener('input', () => rows.forEach((r) => { r.hidden = !r.textContent.toLowerCase().includes(input.value.toLowerCase()); }));
    input.addEventListener('keydown', (event) => { const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0; if (step) { event.preventDefault(); let i = at + step; while (rows[i] && (rows[i].hidden || p.rows[i][4])) i += step; if (rows[i]) pick(i); } if (event.key === 'Enter' && event.shiftKey) { event.preventDefault(); toggle(); } else if (event.key === 'Enter') $('.btn-primary', root).click(); });
  }

  /* ---------- Menus of the text: 8 rows at most ---------- */
  const cut = [{ label: 'Cut', key: 'Ctrl+X' }, { label: 'Copy', key: 'Ctrl+C' }, { label: 'Paste', key: 'Ctrl+V' }];
  const INSERT = { label: 'Insert', sub: [{ label: 'Citation…', key: 'Ctrl+Alt+C', run: () => insert('citation') }, { label: 'Passage from a source…', run: () => insert('passage') }, { label: 'Reference to a label…', run: () => insert('label') }, { label: 'Value…', run: () => insert('value') }, { label: 'Figure…', run: () => insert('figure') }, { label: 'Table…', run: () => insert('table') }, { label: 'Note…', run: () => insert('note') }] };
  const FORMAT = { label: 'Format', sub: [{ label: 'Bold', key: 'Ctrl+B' }, { label: 'Emphasis', key: 'Ctrl+I' }, { label: 'Monospace' }, { label: 'Formula in the line' }, { label: 'Formula on its own line' }, '-', { label: 'Comment out with %', key: 'Ctrl+/' }, { label: 'Paste without format', key: 'Ctrl+Shift+V' }] };
  const COMMENT = { label: 'Comment…', key: 'Ctrl+Alt+M', run: () => compose(false) };
  const PDF = { label: 'Show in the PDF', key: 'Ctrl+Alt+J', run: () => say('The PDF goes to this line') };
  /* Line 20 in the person's language or in English. The suggestion stands under it; the card has the two, one over the other. */
  const LINE20 = $('.code-line[data-ln="20"] .lc').firstElementChild, SAID20 = LINE20.textContent; let translated = false;
  const line20 = (own) => { LINE20.textContent = own ? OWN.split('~')[0] : SAID20; };
  const translate = () => {
    line20(true); translated = false;
    const g = el(`<div class="ms-ghost is-open" id="translated" role="group" aria-label="The agent suggests this paragraph in English" tabindex="0"><p class="ms-ghost-head">${icon('sparkle', 'ico-agent')}<span>The agent suggests, in English</span><span class="card-actions"><button class="btn btn-sm btn-primary" type="button" data-t="1">Accept</button><button class="btn btn-sm" type="button" data-t="0">Reject</button></span></p><p class="ms-ghost-text">${ENGLISH}</p></div>`);
    $('.code-line[data-ln="20"]').after(g); g.scrollIntoView({ block: 'center' });
    $$('[data-t]', g).forEach((b) => b.addEventListener('click', () => decide('translate', b.dataset.t === '1')));
    order = ['translate', ...order.filter((x) => x !== 'translate')]; FilesDock('review'); drawReview('translate');
  };
  const rewrite = () => { if (!order.includes('style')) order.unshift('style'); FilesDock('review'); drawReview('style'); };
  const ASK = { label: 'Ask the agent', icon: 'sparkle', agent: true, sub: [{ label: 'Make it clearer', run: rewrite }, { label: 'Put it in English', run: translate }, { label: 'Correct the language', run: rewrite }, { label: 'Check it against its sources', say: 'The agent reads the sources of this sentence' }, { label: 'Find evidence in the library', say: 'The agent searches your library' }, { label: 'Explain it' }, { label: 'Something else…', run: () => { FilesDock('agent'); $('#prompt').focus(); } }] };
  /* A label takes another name in every file of the manuscript: the name is typed in the field of the files. */
  const renameLabel = (bad) => Files.field({ label: 'Rename fig:life', value: 'fig:life', where: '', bad, why: bad && `${bad} is already a label, in main.tex, line 19`, help: 'Enter to rename, Esc to cancel', done: (v) => say(`fig:life is now ${v} in 2 places`) });
  const MENUS = {
    finding: () => ({ label: 'Grammar: “results shows”', rows: [{ html: '<b>results show</b>', label: 'results show', run: () => { const s = $('.squiggle'); s.textContent = 'results show'; s.classList.remove('squiggle'); } }, { label: 'Ignore it here' }, { label: 'Ignore this rule in the project' }, { label: 'Add to the dictionary', reason: 'The dictionary takes one word, and this is more than one.' }, '-', cut[1], COMMENT, ASK] }),
    value: () => ({ label: 'Value C-004/mean', rows: [{ label: 'Show claim C-004', run: () => details('claim') }, { label: 'Where this value comes from', run: () => details('value') }, { label: 'Choose another value…', run: () => insert('value') }, '-', cut[1], COMMENT, PDF, ASK] }),
    cite: () => ({ label: 'okonkwo2019', rows: [{ label: 'Show the reference', run: () => details('cite') }, { label: 'Open its PDF', run: () => Files.leave('Library', 'reader.html') }, { label: 'Add another citation…', run: () => insert('citation') }, '-', cut[1], COMMENT, ASK] }),
    ref: () => ({ label: 'fig:life', rows: [{ label: 'Go to where it is defined', key: 'F12' }, { label: 'Look at it here', key: 'Alt+F12', run: () => peek() }, { label: 'Find where it is used', key: 'Shift+F12' }, { label: 'Rename the label…', key: 'F2', run: () => renameLabel() }, '-', cut[1], COMMENT, PDF, ASK] }),
    text: () => ({ label: 'Text', rows: [...cut, '-', INSERT, FORMAT, '-', COMMENT, ...(translated ? [{ label: 'Show the text you wrote', run: () => details('own') }] : []), PDF, ASK] }),
  };
  let tied = true;
  MENUS.equation = () => { const { rows } = MENUS.ref(); return { label: 'eq:miner', rows: [...rows.slice(0, 4), tied ? { label: 'Show the theorem that proves it', run: () => details('equation') } : { label: 'Tie it to a theorem…', run: () => tie() }, ...rows.slice(4)] }; };
  MENUS.label = MENUS.ref; MENUS.figure = () => ({ label: 'Figure R-3f9a1c72', rows: [{ label: 'Look at the figure', run: () => hover() }, { label: 'Open the notebook that made it', run: () => Files.leave('Analysis', 'notebook.html') }, ...(newer ? [{ label: 'Use the newer one', run: () => { newer = false; hover(); } }] : []), { label: 'Choose another figure…', run: () => insert('figure') }, '-', cut[1], COMMENT, PDF, ASK] });
  MENUS.claim = () => ({ label: 'Claim C-004', rows: [{ label: 'Show claim C-004', run: () => details('claim') }, { label: 'Open in Claims', run: () => Files.leave('Claims', 'ledger.html') }, { label: 'Remove the link' }, '-', COMMENT, ASK] });
  const kindOf = (t) => { const o = t.closest('[data-obj]'); return o ? o.dataset.obj : 'text'; };
  context(code, (t) => MENUS[kindOf(t)]());
  /* What a label names, under the line that uses it. */
  const unpeek = () => $$('.ms-peek').forEach((box) => { box.outerHTML = ''; });
  const peek = () => { unpeek(); const line = $('.code-line[data-ln="24"]'), box = document.createElement('div');
    box.className = 'ms-peek'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'What fig:life names');
    box.innerHTML = `<p class="ms-peek-head"><span>fig:life</span><span class="card-actions"><button class="btn btn-sm" type="button" data-go>Go there</button><button class="btn btn-ghost btn-icon btn-sm" type="button" data-shut aria-label="Close" title="Close">${icon('x')}</button></span></p><pre class="pick-code">\\begin{figure}[t]\n  \\centering\n  \\kqfigure[width=.9\\linewidth]{R-3f9a1c72}\n  \\caption{Cycles to failure by batch.}\\label{fig:life}\n\\end{figure}</pre><p class="meta">main.tex, line 29</p>`;
    line.after(box); line.scrollIntoView({ block: 'center' }); $('[data-shut]', box).addEventListener('click', unpeek); $('[data-go]', box).addEventListener('click', () => { unpeek(); at(29); }); };
  const openMenu = (kind) => { const t = kind === 'text' ? $('#sentence') : $(`#code [data-obj="${kind}"]`); if (kind === 'text') t.classList.add('sel'); t.scrollIntoView({ block: 'center' }); const m = MENUS[kind](); contextAt(t, m.rows, m.label); };

  $$('[data-insert]').forEach((b) => b.addEventListener('click', () => insert(b.dataset.insert)));
  const bar = $('#ms-bar'), tools = $$('button', bar);
  const showBar = (on) => { mode.bar = on; bar.hidden = !on; };
  bar.addEventListener('keydown', (event) => { const i = tools.indexOf(event.target), n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tools.length - 1 }[event.key]; if (n === undefined) return; event.preventDefault(); const to = tools[(n + tools.length) % tools.length]; tools.forEach((t) => { t.tabIndex = t === to ? 0 : -1; }); to.focus(); });

  /* A press on a mark in the text shows it; a press on a comment's number selects its card. */
  code.addEventListener('click', (event) => {
    const act = event.target.closest('#ghost [data-act]'); if (act) { decide('agent-1', act.dataset.act === 'accept'); return; }
    const gm = event.target.closest('.gm'); if (gm) { FilesDock('review'); select(gm.dataset.to); $(`.rv[data-id="${gm.dataset.to}"]`).focus(); return; }
    const o = event.target.closest('[data-obj]'); if (o && DET[o.dataset.obj]) { details(o.dataset.obj); return; }
    const c = event.target.closest('[data-card]'); if (c) { FilesDock('review'); select(c.dataset.card); }
  });
  document.addEventListener('keydown', (event) => { if (!(event.ctrlKey && event.altKey)) return; const k = event.key.toLowerCase(); const run = { m: () => compose(false), n: () => compose(true), c: () => insert('citation'), j: () => say('The PDF goes to this line'), v: togglePdf }[k]; if (run) { event.preventDefault(); run(); } });

  const FIG = '<svg class="fig" viewBox="0 0 200 70" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M18 4v56h176"/><rect x="40" y="26" width="28" height="24"/><rect x="92" y="14" width="28" height="30"/><rect x="144" y="32" width="28" height="18"/><path d="M54 14v12M54 50v6M106 6v8M106 44v10M158 24v8M158 50v6M40 38h28M92 28h28M144 42h28"/></svg>';
  let newer = false, oldData = false;
  function hover(lost) { const h = $('#ms-hover'); h.hidden = false; h.innerHTML = lost ? '<b>Residuals against fitted life</b><span class="is-inconclusive">It changed since it was kept, so the PDF shows ?? in its place.</span> Keep it again in the notebook.' : `${FIG}<b>Cycles to failure by batch</b><span class="meta">fatigue-sn-fit.ipynb, cell 5. <i>n</i> = 48</span>${newer ? '<span class="is-inconclusive">There is a newer one. The PDF shows this one until you choose it.</span>' : oldData ? '<span class="is-inconclusive">Made with an earlier version of data/coupons.csv.</span>' : ''}`; h.closest('.code-line').scrollIntoView({ block: 'center' }); }
  const fig = $('#code [data-obj="figure"]'); fig.addEventListener('mouseenter', () => hover()); fig.addEventListener('mouseleave', () => { $('#ms-hover').hidden = true; });

  /* ---------- "…" ---------- */
  function suggest(on) { mode.suggest = on; $('#suggesting').hidden = !on; $$('[data-review=edit], [data-review=suggest]').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.review === 'suggest') === on))); say(on ? 'Your changes become suggestions' : 'Your changes go straight into the text'); }
  $('#suggesting').addEventListener('click', () => suggest(false));
  const exportTex = (old = false) => ask({ title: 'One .tex for the journal', wide: true, note: 'Makes a folder with one .tex, its bibliography and its figures. It builds without this application.', body: '<div class="choices"><label class="choice"><input type="checkbox" checked><span><b>Leave out the % comments</b><span class="meta">Reviewers could read them</span></span></label><label class="choice"><input type="checkbox" checked><span><b>Include the PDF</b></span></label></div>' + (old ? '<p class="dialog-note" role="note">The text changed after its PDF was made. Build it again first, so that both say the same.</p>' : '') + '<p class="dialog-note">2 suggestions and 4 comments are open. They do not go into the folder.</p>', actions: [{ label: 'Cancel' }, { label: 'Choose the folder…', kind: 'btn-primary', focus: true, run: () => exported() }] });
  const warn = (said, act) => { $('#notices').innerHTML = `<div class="notice is-slim is-warn" role="status">${icon('alert')}<p>${said}</p>${act}<button class="btn btn-ghost btn-sm" type="button" data-close>Not now</button></div>`; };
  const LACKED = [['siunitx', 3], ['tikz-cd', 4], ['minted', 4]];
  function lacks(list) { warn(`The LaTeX of this computer does not have <b>${list.map(([n]) => n).join(', ')}</b>, which this document loads. Without ${list.length === 1 ? 'it' : 'them'} the build stops.`, '<button class="btn btn-sm" type="button" data-how>How to install</button>'); $('[data-how]').onclick = how; }
  function how() { BUILD.lacking = { ...BUILD.built, rows: LACKED.map(([n, l]) => ['x-circle', 'is-bad', `main.tex:${l}`, `The LaTeX of this computer does not have <code>${n}.sty</code>`]), how: 'To install what is missing, run this in a terminal. It is looked for again when you come back. One that cannot be installed may have been withdrawn: its page on ctan.org names what took its place.', command: "sudo dnf install 'tex(siunitx.sty)' 'tex(tikz-cd.sty)' 'tex(minted.sty)'" }; setBuild('lacking'); openPanel('build'); }
  const exported = () => { $('#notices').innerHTML = `<div class="notice is-slim" role="status">${icon('check-circle')}<p>The folder is <b>main-journal</b>, with 5 files.</p><button class="btn btn-ghost btn-sm" type="button" data-close>OK</button></div>`; };
  /* `get`: Pandoc is not on this computer, and the row of setup-items.js offers it. The document cannot be made until it is. */
  const exportWord = (get = false) => { ask({ title: 'Export to Word', wide: true, note: 'For a coauthor who writes in Word. The manuscript stays in LaTeX: changes made in Word do not come back.', body: `${get ? '<ul class="rows card"><li data-setup="word" data-state="missing"><div class="grow"><p class="row-title">Word documents</p><p class="meta">Making a Word document needs Pandoc, a free program.</p></div><div class="acts"><button class="btn btn-sm" type="button" aria-label="Download Pandoc…">' + icon('download') + 'Download…</button></div></li></ul>' : ''}<div class="choices" role="radiogroup" aria-label="How it looks"><label class="choice"><input type="radio" name="w" checked><span><b>The styles of Word</b><span class="meta">Headings, captions and text have their style, so you change them there</span></span></label><label class="choice"><input type="radio" name="w"><span><b>A Word file as the model…</b><span class="meta">The template of a journal, for example</span></span></label></div><p class="dialog-note">2 suggestions and 4 comments are open. They do not go into the document.</p>`, actions: [{ label: 'Cancel' }, { label: 'Export…', kind: 'btn-primary', focus: true, run: () => exportedWord() }] });
    if (get) [...document.querySelectorAll('.dialog .btn-primary')].at(-1).disabled = true; };
  const exportedWord = () => { $('#notices').innerHTML = `<div class="notice is-slim" role="status">${icon('check-circle')}<p>The Word document is <b>main.docx</b>.</p><button class="btn btn-ghost btn-sm" type="button" data-close>OK</button></div>`; };
  /* Another .tex beside this one. The sentences are those with a number of the project; with none, how each paragraph begins. */
  const talk = (results = true) => ask({ title: 'Slides or a poster', wide: true, note: 'Begins another .tex beside this one, for you to shorten. Its numbers, figures and citations stay tied to the project.', body: `<div class="choices" role="radiogroup" aria-label="What it is"><label class="choice"><input type="radio" name="tk" checked><span><b>Slides</b><span class="meta">Each section, with every figure and table on a slide of its own</span></span></label><label class="choice"><input type="radio" name="tk"><span><b>Poster</b><span class="meta">The same in three columns, on one page</span></span></label></div><p class="dialog-note">${results ? 'It takes 2 sentences with a value and 1 figure.' : 'It takes 1 figure. No sentence gives a value of the project, so each section gives how its paragraphs begin.'}</p>`, actions: [{ label: 'Cancel' }, { label: 'Make it', kind: 'btn-primary', focus: true, run: () => say('main-slides.tex is open') }] });
  /* The methods as the records tell them. Each part is read here and goes in as one suggestion, where its words are changed. */
  const items = (list) => `<ul>${list.map((one) => `<li>${one}</li>`).join('')}</ul>`;
  const RECORDS = [
    ['Literature search', `<p>The literature was searched from 3 to 9 December 2026. For each search: its words, the sources that answered, how many of their matches were read, and the day.</p>${items(['“variable amplitude” AND “bonded joints”: OpenAlex (200 of 1214), Crossref (200 of 3871), 3 December 2026', 'spectrum loading adhesive fatigue: OpenAlex (86 of 86), 9 December 2026'])}<p>38 of the works found were added to the library.</p>`],
    ['Data and analysis', `<p>The results come from these analyses:</p>${items(['notebooks/fatigue-sn-fit.ipynb, which reads data/coupons.csv: “Cycles to failure by batch”, “Fit parameters by batch”', 'analysis/life_by_batch.py, which reads data/coupons.csv: “Life by batch”'])}<p>data/coupons.csv is kept as it came.</p><p>The analyses were run again from the beginning on 20 December 2026, and 3 of 3 results came out the same.</p>`],
    ['Programs', '<p>The analyses run with Python 3.12.11, numpy 2.3.5, pandas 2.3.3 and scipy 1.16.3. The exact version of every package is kept with the project.</p>'],
    ['Systematic review: Load order in bonded joints', `<p>The search was run in OpenAlex and Crossref, last on 2026-12-09, with these words:</p><blockquote>“variable amplitude” AND “bonded joints”</blockquote><p>Works were included when:</p>${items(['It tests bonded joints under loads of variable amplitude'])}<p>One person decided on each work.</p>`],
  ];
  const methods = (parts = RECORDS, there = true) => ask({ title: 'Methods from the records', wide: true, note: parts.length ? 'What the records of this project show was done. How the data were measured, and why each analysis was chosen, is yours to write.' : 'Nothing for a section of methods is recorded yet: no search, no kept result of an analysis, no systematic review.',
    body: parts.length ? `<div class="from-records" role="group" aria-label="Parts" tabindex="0">${parts.map(([title, text]) => `<section><label><input type="checkbox" checked><b>${title}</b></label><div class="pick-text">${text}</div></section>`).join('')}</div><p class="dialog-note">${there ? 'It goes at the end of the section “Methods”, as a suggestion.' : 'This manuscript has no section of methods. The suggestion makes one, before the references.'}</p>` : '',
    actions: parts.length ? [{ label: 'Cancel' }, { label: 'Suggest it in the text', kind: 'btn-primary', focus: true, run: () => { FilesDock('review'); say('The suggestion is in the text'); } }] : [{ label: 'Close', focus: true }] });
  /* The two texts that go with the manuscript. The agent writes each as a new file, which waits to be accepted like any other. */
  const field = (id, label, control) => `<div class="dialog-field"><label class="field-label" for="${id}">${label}</label>${control.replace(/^<(\w+)/, `<$1 id="${id}"`)}</div>`;
  const toAgent = (text) => [{ label: 'Cancel' }, { label: 'Ask the agent', kind: 'btn-primary', icon: 'sparkle', run: () => { FilesDock('agent'); say(text); } }];
  const letter = (journal = 'Composite Structures') => { ask({ title: 'Letter to the editor', wide: true, note: 'The agent writes a draft from your manuscript. You decide whether to keep it.',
    body: field('lt-journal', 'Journal', `<input class="input" value="${journal}">`) + field('lt-note', 'What should the editor know?', '<textarea class="textarea" rows="2" placeholder="Optional"></textarea>'), actions: toAgent('The agent writes the letter') }); $('#lt-journal').focus(); };
  const REVIEWS = `Reviewer 1\n1. The number of coupons differs between the abstract and the methods.\n2. Please say why the spectrum was chosen.\n\nReviewer 2\nThe discussion does not mention the scatter of batch B2.`;
  const VERSIONS = ['Sent to Priya, 22 December, 18:40', 'First full draft, 17 December, 12:30', 'None'];
  const answer = (text = REVIEWS, versions = VERSIONS) => { const root = ask({ title: 'Answer the reviewers', wide: true, note: 'The agent drafts an answer to each point. You decide whether to keep it.',
    body: field('lt-said', 'What the reviewers wrote', `<textarea class="textarea" rows="8" placeholder="Paste all their comments here">${text}</textarea><p class="lt-file"><button class="btn btn-sm" type="button">${icon('file-text')}Add from a file…</button><span class="meta">Text, Word or PDF. You can correct it here.</span></p>`) + field('lt-since', 'Version you sent', `<select class="select"${versions.length ? '' : ' disabled'}>${(versions.length ? versions : ['No version has a name yet']).map((v) => `<option>${v}</option>`).join('')}</select><p class="meta">${versions.length ? 'The agent looks at what changed since then, to say where each point was answered.' : 'Give one a name in Versions, and the agent can say what changed since then.'}</p>`), actions: toAgent('The agent answers the reviewers') });
    const [go, box] = [$('.btn-primary', root), $('textarea', root)]; const ready = () => { go.disabled = !box.value.trim(); }; box.addEventListener('input', ready); ready(); box.focus(); };
  const shareRows = () => [{ label: 'Check before submitting…', icon: 'list-checks', href: 'submission-check.html' }, { label: 'Write the letter to the editor…', icon: 'sparkle', agent: true, run: () => letter() }, { label: 'Answer the reviewers…', icon: 'sparkle', agent: true, run: () => answer() }, { label: 'Export', sub: [{ label: 'One .tex for the journal…', run: exportTex }, { label: 'Word document…', run: () => exportWord() }, { label: 'Slides or a poster…', run: () => talk() }, { label: 'The PDF…' }] }, { label: 'Package to deposit', icon: 'folder-open', href: 'deposit.html' }, '-', { label: 'Send for review…', href: 'manuscript-history.html#send' }, { label: 'Open a review that came back…', href: 'manuscript-history.html#returned' }];
  const moreRows = () => [{ label: 'Save', key: 'Ctrl+S', say: 'Saved' }, { label: 'Find and replace', key: 'Ctrl+F' }, '-', { label: 'Suggest instead of editing', checked: mode.suggest, run: () => suggest(!mode.suggest) }, { label: 'Insert bar', checked: mode.bar, run: () => showBar(!mode.bar) }, '-', { label: 'Versions', icon: 'history', run: () => FilesDock('versions') }, { label: 'Name this version…', href: 'manuscript-history.html#name' }, '-', { label: 'Methods from the records…', run: () => methods() }, { label: 'How the texts are written…', href: 'settings-project.html' }, Files.openAs('tex'), '-', { label: 'All commands of the editor', key: 'Ctrl+Shift+P' }];
  popup($('#ms-share'), shareRows, 'Submit and share');
  popup($('#ms-more'), moreRows, 'More for this manuscript');

  $('#panel-agent').innerHTML = `<p class="fx-empty">${icon('sparkle')}<br>Ask about the text you selected, or ask for a change. Changes come back as suggestions.</p>`;
  Files.dock($('.dock'), 'review'); 

  /* ---------- States by address ---------- */
  const at = (n) => { $$('.code-line', code).forEach((l) => l.classList.toggle('is-cur', l.dataset.ln === String(n))); $('#sb-pos').textContent = `Ln ${n}, Col 38 · LaTeX`; };
  const own = { review: () => FilesDock('review'), agent: () => FilesDock('agent'), details: () => details(), claim: () => details('claim'), value: () => details('value'), 'value-own': () => details('value-own'), 'value-newer': () => details('value-newer'), 'value-old-data': () => details('value-old-data'), 'value-changed': () => details('value-changed'), 'value-estimate': () => details('value-estimate'), citation: () => details('cite'),
    equation: () => details('equation'), statement: () => details('statement'), 'tie-statement': () => tie(undefined, true), 'equation-changed': () => details('equation-changed'), 'equation-other': () => details('equation-other'), 'equation-gap': () => details('equation-gap'), 'equation-lost': () => details('equation-lost'), 'menu-equation': () => { tied = true; openMenu('equation'); }, 'menu-equation-free': () => { tied = false; openMenu('equation'); }, tie: () => tie(), 'tie-none': () => tie([]) };
  Object.keys(BUILD).forEach((n) => { own[n] = () => { setBuild(n); if (['failed', 'lacks-package', 'lacks-biber', 'timeout', 'unresolved', 'notes'].includes(n)) openPanel('build'); }; });
  Object.keys(PICK).forEach((n) => { own[`insert-${n}`] = () => insert(n); });
  Object.assign(own, { 'insert-citations': () => insert('citation', 1, undefined, false, [0, 1]), 'insert-passage-words': () => insert('passage', 0, undefined, true), 'insert-table-file': () => insert('table', 2), 'insert-value-table': () => insert('value', 4), 'insert-value-cell': () => insert('value', 4, [2, 1]), 'insert-value-estimate': () => insert('value', 5, [1, 2]), 'insert-value-unit': () => insert('value', 6, [2, 1]), 'insert-value-interval': () => insert('value', 7, [1, 1]) });
  Object.assign(own, {
    compare: () => { setBuild('conflict'); theirs(); },
    log: () => { setBuild('failed'); openPanel('log'); }, writing: () => openPanel('writing'),
    'writing-clean': () => lang('clean'), 'writing-checking': () => lang('checking'), 'writing-missing': () => lang('missing'), 'writing-stopped': () => lang('stopped'),
    'no-bar': () => showBar(false),
    'complete-insert': () => { at(25); $('.code-line[data-ln="25"]').scrollIntoView({ block: 'center' }); },
    complete: () => { at(20); $('.code-line[data-ln="20"]').scrollIntoView({ block: 'center' }); }, hover: () => hover(), 'hover-lost': () => { Files.floats('It changed since it was kept. Keep it again in the notebook.'); hover(true); }, 'hover-newer': () => { Files.floats('There is a newer one. The PDF shows this one until you choose it.'); newer = true; hover(); }, 'hover-old-data': () => { Files.floats('Made with an earlier version of data/coupons.csv.', [], 'Made with an earlier version of data/coupons.csv.'); oldData = true; hover(); }, suggesting: () => suggest(true),
    /* The words the person suggests are in the text they see, and in the file only once they are accepted. */
    suggested: () => { suggest(true); const l = $('.code-line[data-ln="14"] .lc'); l.innerHTML = l.innerHTML.replace('service, yet', 'service, <span data-card="own"><del class="tc by-3">yet</del> <ins class="tc by-3">but</ins></span>'); order.unshift('own'); FilesDock('review'); drawReview('own'); },
    resolved: () => { filter = 'Resolved'; FilesDock('review'); drawReview(null); }, translate, 'agent-writes': rewrite,
    translated: () => details('own'), 'menu-translated': () => { translated = true; LINE20.scrollIntoView({ block: 'center' }); const m = MENUS.text(); contextAt(LINE20, m.rows, m.label); },
    'first-use': () => { $('[data-only]').hidden = false; $('#notices').innerHTML = `<div class="notice is-slim" role="status">${icon('info')}<p>Line 5 was added to the preamble. Figures, tables and values need it.</p><button class="btn btn-ghost btn-sm" type="button" data-close>OK</button></div>`; at(5); },
    /* Before any build (ADR-0114): what the document loads and this computer does not have, and what it uses and does not load. */
    lacks: () => lacks(LACKED), 'lacks-one': () => lacks(LACKED.slice(0, 1)), 'lacks-how': () => { lacks(LACKED); how(); },
    'not-loaded': () => warn('<code>\\toprule</code> is of the package <b>booktabs</b>, which this document does not load.', '<button class="btn btn-sm" type="button" data-close>Add the package</button>'),
    'line-missing': () => { $('#notices').innerHTML = `<div class="notice is-slim is-warn" role="status">${icon('alert')}<p>The line that defines figures, tables and values is missing. Without it the build stops.</p><button class="btn btn-sm" type="button" data-close>Add the line</button></div>`; },
    'menu-text': () => openMenu('text'), 'menu-value': () => openMenu('value'), 'menu-cite': () => openMenu('cite'), 'menu-ref': () => openMenu('ref'), peek, 'menu-grammar': () => openMenu('finding'), 'menu-more': () => $('#ms-more').click(), 'menu-share': () => $('#ms-share').click(), 'review-empty': () => { FilesDock('review'); review.innerHTML = `${reviewHead()}<p class="fx-empty">Nothing to review yet. Put the cursor in a sentence, or select words, and press Comment. With Suggesting, your changes wait to be accepted.</p>`; }, 'menu-build': () => button.click(), 'rename-label': () => renameLabel(), 'rename-label-refused': () => renameLabel('sec:intro'),
    comment: () => compose(false), 'comment-me': () => compose(true), noted: () => { const c = compose(true); c.text.value = 'Ask Tomás which load level the 60 % is of.'; c.post(); }, 'comment-empty': () => compose(false, true), commented: () => { const c = compose(false); c.text.value = 'Robust to what? Name the loading. @agent'; c.post(); },
    stale: () => { stale = true; $('#ghost').hidden = true; drawReview('agent-1'); }, accepted: () => decide('agent-1', true), rejected: () => decide('agent-1', false), blocked: () => { $('#rv-blocked').open = true; select('blocked'); $('#rv-blocked').scrollIntoView(); }, lost: () => { select('lost'); $('.rv[data-id="lost"]').scrollIntoView({ block: 'center' }); },
    'export-tex': () => exportTex(), 'export-tex-old': () => exportTex(true), exported, 'export-word': () => exportWord(), 'export-word-get': () => exportWord(true), 'exported-word': exportedWord, talk: () => talk(), 'talk-no-results': () => talk(false),
    methods: () => methods(), 'methods-no-section': () => methods(RECORDS, false), 'methods-none': () => methods([]),
    letter: () => letter(), 'letter-no-journal': () => letter(''), answer: () => answer(), 'answer-empty': () => answer(''), 'answer-no-version': () => answer(REVIEWS, []),
  });
  /* These have three more tables that are kept. */
  Object.keys(own).filter((name) => /^(insert-value(?!-none)|value-estimate)/.test(name)).forEach((name) => { const show = own[name]; own[name] = () => { Files.floats('', [['table', 'Slope of the fit'], ['table', 'Strength by batch'], ['table', 'Stress against cycles, reference joints']].slice(name === 'value-estimate' ? 2 : 0)); show(); }; });
  Files.states(own, () => {
    Files.floats();
    $$('.fx-ask').forEach((d) => d.remove()); Files.closeMenu(false); panel.hidden = true; $('#notices').innerHTML = ''; $('[data-only]').hidden = true; $('#ms-hover').hidden = true; unpeek(); $$('.sel').forEach((s) => s.classList.remove('sel'));
    stale = false; order = ['agent-1', 'tc-1', 'nair', 'karlsson', 'lost']; filter = 'All'; $('#ghost').hidden = false; const a = $('#added'); if (a) a.remove(); const t = $('#translated'); if (t) t.remove(); line20(false); translated = false; number(); mode.suggest = false; $('#suggesting').hidden = true; showBar(true); setBuild('built'); lang('found'); at(15); FilesDock('review'); drawReview(); details(); FilesDock('review'); $('#source-body').scrollTop = 0;
  });
})();
