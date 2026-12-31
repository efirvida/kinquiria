/* manuscript-history.html: a proposal for ADR-0086. Sample data. */
(() => {
  const { icon, popup, ask, say } = Files;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  Files.side($('.sidepanel')); Files.tabs($('.fx-tabs'));
  $('#panel-agent').innerHTML = `<p class="fx-empty">${icon('sparkle')}<br>Ask about the text you selected, or ask for a change. Changes come back as suggestions.</p>`;
  $('#details').innerHTML = '<p class="fx-empty">Select something in the text.</p>';
  Files.dock($('.dock'), 'versions');

  /* ---------- The text ---------- */
  const ins = (t, by = 'by-3') => `<ins class="tc ${by}">${t}</ins>`, del = (t, by = 'by-3') => `<del class="tc ${by}">${t}</del>`;
  const change = (n, html) => `<span class="hs-change" data-n="${n}">${html}</span>`;
  const page = (marks) => `<article class="hs-text selectable"><h2>Fatigue life of bonded composite joints under variable-amplitude loading</h2><p class="meta">M. Alvarez, J. Okafor, L. Brandt</p>
    <h3>Abstract</h3><p>Bonded glass-fibre joints see variable-amplitude loading in service, yet design rules rely on constant-amplitude tests. ${marks ? change(1, `${del('In our tests')}${ins('Across 48 coupons')}`) : 'Across 48 coupons'} the mean life to failure rose to ${marks ? change(2, `${del('229 000')} ${ins('231 400')}`) : '231 400'} cycles, ${marks ? change(3, `${del('much')} ${ins('markedly')}`) : 'markedly'} longer than the baseline layup.${marks ? change(4, ins(' Failure initiated at the adhesive interface in 41 of 48 coupons.')) : ' Failure initiated at the adhesive interface in 41 of 48 coupons.'}</p>
    <h3>1&ensp;Introduction</h3><p>Cumulative fatigue damage is commonly modelled as a linear sum over load blocks (Okonkwo et al., 2019).</p>
    ${marks ? '<button class="hs-same" type="button">6 paragraphs without changes</button>' : ''}
    <h3>3&ensp;Results</h3><p>${marks ? change(5, `${del('The layup is robust. ')}`) : ''}The scatter of the three batches overlaps (Figure 1), so the difference between batches is not discussed further.</p></article>`;
  let at = 1; const CHANGES = 5;
  function go(n) { at = (n - 1 + CHANGES) % CHANGES + 1; $$('.hs-change').forEach((c) => { c.classList.toggle('is-now', Number(c.dataset.n) === at); $('.hs-back', c)?.remove(); });
    const c = $(`.hs-change[data-n="${at}"]`); c.insertAdjacentHTML('beforeend', `<button class="btn btn-sm hs-back" type="button">Bring back</button>`); $('.hs-back', c).onclick = () => { c.outerHTML = $('del', c)?.textContent || ''; say('The words of before are back in the text'); };
    c.scrollIntoView({ block: 'center' }); $('#hs-at').textContent = `Change ${at} of ${CHANGES}`; }

  const bar = (html) => { const b = $('#hs-bar'); b.hidden = !html; b.innerHTML = html || ''; };
  function compare(name) {
    $('#page').innerHTML = page(true);
    bar(`<span class="grow trunc">What changed since <b>${name}</b></span><span class="meta" id="hs-at"></span>
      <button class="btn btn-sm btn-ghost btn-icon" type="button" id="hs-prev" aria-label="Previous change" title="Previous change">${icon('arrow-up')}</button><button class="btn btn-sm btn-ghost btn-icon" type="button" id="hs-next" aria-label="Next change" title="Next change">${icon('arrow-down')}</button>
      <button class="btn btn-sm" type="button" id="hs-restore">Go back to this version…</button><button class="btn btn-sm btn-primary" type="button" id="hs-done">Done</button>`);
    $('#hs-prev').onclick = () => go(at - 1); $('#hs-next').onclick = () => go(at + 1); $('#hs-restore').onclick = () => back(name); $('#hs-done').onclick = () => plain(); go(1);
  }
  function plain() { bar(''); $('#page').innerHTML = page(false); $$('.hs-row').forEach((r) => r.setAttribute('aria-current', String(r.dataset.id === 'now'))); }

  /* ---------- The versions ---------- */
  const V = [
    ['Today', [['now', 'Now', 'You', '', false], ['a', '11:42', 'You', '9 words added, 6 removed', false], ['b', '10:12', 'You, the agent', '11 words added', false], ['c', 'Before the changes of the agent', 'Kept by Kinquiria, 10:08', '', true]]],
    ['Yesterday', [['d', 'Sent to Priya', 'You, 18:40', '64 words added, 20 removed', true], ['e', '16:05', 'The first one kept', '', false]]],
    ['17 December', [['f', 'First full draft', 'You, 12:30', 'the whole text, its figures and its bibliography', true]]],
  ];
  /* A version in a tab of its own: its source, to read and to copy from. */
  const OLD = ['\\begin{abstract}', 'Bonded glass-fibre joints see variable-amplitude loading in service, yet design rules rely on constant-amplitude tests. In our tests the mean life to failure rose to 229 000 cycles, much longer than the baseline layup.', '\\end{abstract}', '', '\\section{Introduction}', 'Cumulative fatigue damage is commonly modelled as a linear sum over the load blocks~\\cite{okonkwo2019}.'];
  function opened() {
    bar('<span class="grow trunc">main.tex as it was: <b>Sent to Priya, yesterday, 18:40</b>. You can read it and copy from it.</span><button class="btn btn-sm" type="button" id="hs-now">Open the text of now</button>');
    $('#page').hidden = true; $('#old').hidden = false; $('#build-state').hidden = $('#pdf-toggle').hidden = $('#ms-share').hidden = $('#ms-more').hidden = true; $$('.sidepanel .fx-outline').forEach((o) => { o.hidden = true; });
    $('#old').innerHTML = OLD.map((l, i) => `<div class="code-line"><span class="ln">${i + 13}</span><span class="lc">${l}</span></div>`).join('');
    const tab = $('.fx-tabs .tab'); tab.setAttribute('aria-selected', 'false'); tab.tabIndex = -1; $('.tab-close', tab).hidden = true;
    tab.insertAdjacentHTML('afterend', `<button class="tab" id="old-tab" role="tab" aria-selected="true" type="button" data-name="main.tex" title="main.tex, Sent to Priya">${icon('file-code')}main.tex, Sent to Priya <span class="tab-close" role="img" aria-label="Close main.tex, Sent to Priya">${icon('x', 'i-sm')}</span></button>`); FileIcons.tabs($('.fx-tabs')); $('h1').textContent = 'main.tex, Sent to Priya';
    $('#tab-review').hidden = $('#tab-versions').hidden = true;
    $('#details').innerHTML = '<p class="fx-title">main.tex</p><dl class="fx-facts"><dt>Place</dt><dd>main.tex</dd><dt>As it was</dt><dd>Sent to Priya, yesterday, 18:40</dd></dl>'; FilesDock('details');
    $('#hs-now').onclick = () => { location.hash = 'versions'; };
  }
  /* Its file was deleted: the text that was kept can still be copied. */
  const orphan = () => { opened(); bar('<span class="grow trunc">main.tex as it was: <b>Sent to Priya, yesterday, 18:40</b>. The file is not in the project any more. You can copy from this.</span><button class="btn btn-sm" type="button">Bring the file back with this text</button>'); $('.fx-tabs .tab').remove(); };
  const closed = () => { $('h1').textContent = 'main.tex'; $$('.sidepanel .fx-outline').forEach((o) => { o.hidden = false; }); $('#old-tab')?.remove(); const tab = $('.fx-tabs .tab'); tab.setAttribute('aria-selected', 'true'); tab.tabIndex = 0; $('.tab-close', tab).hidden = false; $('#page').hidden = false; $('#old').hidden = true; $('#ms-more').hidden = false; $('#tab-review').hidden = false; $('#details').innerHTML = '<p class="fx-empty">Select something in the text.</p>'; };
  const menu = (id, named) => () => [{ label: 'What changed since then', run: () => pick(id) }, { label: 'Open it beside the text', run: () => { location.hash = 'opened'; } }, { label: 'Open it in another tab', run: () => { location.hash = 'opened'; } }, { label: named ? 'Change its name…' : 'Give it a name…', icon: 'pencil', run: name }, '-', { label: 'Go back to it…', run: () => back('this version') }, ...(named ? [{ label: 'Remove the name' }] : [])];
  let onlyNamed = false;
  function versions() {
    $('#versions').innerHTML = `<div class="hs-head"><button class="btn btn-sm" type="button" id="hs-name">${icon('plus')}Name this version…</button><span class="grow"></span><button class="btn btn-sm btn-ghost" type="button" id="hs-show">${onlyNamed ? 'With a name' : 'Show all'}${icon('chevron-down', 'i-sm')}</button></div>`
      + V.map(([day, rows]) => [day, rows.filter((r) => !onlyNamed || r[4])]).filter(([, rows]) => rows.length).map(([day, rows]) => `<h3 class="hs-day">${day}</h3><ul class="hs-list" aria-label="${day}">${rows.map(([id, t, who, what, named]) => `<li class="hs-row" data-id="${id}" aria-current="${id === 'now'}"><button type="button"><span class="t">${named ? icon('bookmark', 'i-sm') : ''}${t}</span><span class="meta">${[who, what].filter(Boolean).join(' · ')}</span></button>${id === 'now' ? '' : `<button class="btn btn-sm btn-ghost btn-icon" type="button" data-more="${id}" aria-label="More for ${t}" title="More">${icon('more')}</button>`}</li>`).join('')}</ul>`).join('')
      + '<p class="meta hs-foot">Every save is kept; those within ten minutes are one version. After a day, one for each hour; after a week, one for each day. Those with a name stay.</p>';
    $('#hs-name').onclick = name;
    popup($('#hs-show'), () => [{ label: 'Show all', radio: true, checked: !onlyNamed, run: () => { onlyNamed = false; versions(); } }, { label: 'With a name', radio: true, checked: onlyNamed, run: () => { onlyNamed = true; versions(); } }, '-', { label: 'Space they use…', run: space }], 'Which versions');
    $$('.hs-row').forEach((r) => { r.querySelector('button').onclick = () => pick(r.dataset.id); });
    $$('[data-more]').forEach((b) => popup(b, menu(b.dataset.more, V.flatMap(([, r]) => r).find((r) => r[0] === b.dataset.more)[4]), b.getAttribute('aria-label')));
  }
  function pick(id) { $$('.hs-row').forEach((r) => r.setAttribute('aria-current', String(r.dataset.id === id))); if (id === 'now') plain(); else { const r = V.flatMap(([, x]) => x).find((x) => x[0] === id); compare(r[4] ? r[1] : `today, ${r[1]}`); } }
  const name = () => ask({ title: 'Name this version', wide: true, note: 'It keeps the whole manuscript as it is now: 3 text files, the bibliography and 4 figures. It is never thinned out.', body: '<label class="field">Name<input class="input" value="Sent to the journal"></label>', actions: [{ label: 'Cancel' }, { label: 'Save the name', kind: 'btn-primary', focus: true, run: () => say('This version has a name now') }] });
  const back = (n) => ask({ title: `Go back to “${n}”?`, note: 'The text becomes what it was then. The text of now stays in the list as one more version, so you can return to it.', actions: [{ label: 'Cancel' }, { label: 'Go back', kind: 'btn-primary', focus: true, run: () => { plain(); say('The text is what it was then'); } }] });
  const space = () => ask({ title: 'Space the versions use', wide: true, note: '148 versions of 21 files take 3.2 MB in this project.', body: '<div class="choices"><label class="choice"><input type="checkbox"><span><b>Remove those without a name older than 30 days</b><span class="meta">96 versions, 1.9 MB. The 7 with a name stay.</span></span></label></div>', actions: [{ label: 'Close' }, { label: 'Remove', kind: 'btn-danger' }] });

  /* ---------- A copy goes out, and comes back ---------- */
  const li = (i, t) => `<li>${icon(i)}<span>${t}</span></li>`;
  const send = () => ask({ title: 'Send for review', wide: true, note: 'Makes one file. You send it as you like: Kinquiria sends nothing.', body: `<div class="choices" role="radiogroup" aria-label="Who gets it"><label class="choice"><input type="radio" name="s" checked><span><b>For somebody with Kinquiria</b><span class="meta">They comment and suggest on the text, and give you a file back</span></span></label><label class="choice"><input type="radio" name="s"><span><b>A PDF, for anybody</b><span class="meta">They write notes on it with their own reader. The notes come back as comments</span></span></label></div>
      <label class="field">What you ask of them<textarea class="textarea" rows="2">Please look at the results first.</textarea></label>
      <label class="field"><input type="checkbox" checked> With the 4 open comments</label>
      <ul class="hs-goes" aria-label="What goes in the file">${li('check', 'The text, 4 figures, the bibliography and the PDF')}${li('x', 'Never: the documents of your library, conversations, notes, data and settings')}</ul>`, actions: [{ label: 'Cancel' }, { label: 'Save the file…', kind: 'btn-primary', focus: true, run: () => { location.hash = 'sent'; } }] });
  /* A PDF carries no request and no comments: only what goes in the file is said. */
  document.addEventListener('change', (e) => { if (e.target.name !== 's') return; const d = e.target.closest('.fx-ask'); const pdf = d.querySelectorAll('[name="s"]')[1].checked; d.querySelectorAll('.field').forEach((f) => { f.hidden = pdf; }); d.querySelector('.hs-goes span').textContent = pdf ? 'The PDF' : 'The text, 4 figures, the bibliography and the PDF'; });
  const notice = (i, html, end = '<button class="btn btn-ghost btn-sm" type="button" data-close>OK</button>') => { $('#notices').innerHTML = `<div class="notice is-slim" role="status">${icon(i)}<p>${html}</p>${end}</div>`; const ok = $('#notices [data-close]'); if (ok) ok.onclick = () => { $('#notices').innerHTML = ''; }; };
  const person = (id, av, by, who, line, body, acts) => `<article class="proposal rv is-person ${by}" tabindex="0" data-id="${id}" aria-label="${who}, ${line}"><div class="proposal-head"><span class="avatar avatar-sm" aria-hidden="true">${av}</span><span class="label">${who}</span><span class="when">${line}</span></div>${body}<div class="card-actions">${acts.map((a, n) => `<button class="btn btn-sm${n === 0 ? ' btn-primary' : ''}" type="button">${a}</button>`).join('')}</div></article>`;
  const quote = (t) => `<blockquote class="quote">${t}</blockquote>`;
  /* In a copy that somebody sent, what is typed is always a suggestion: there is nothing to choose. */
  const reviewHead = () => `<div class="rv-head"><button class="btn btn-sm" type="button" title="Ctrl+Alt+M">${icon('comment')}Comment</button><span class="grow"></span>${copy ? '' : '<div class="seg" role="group" aria-label="What you type"><button type="button" aria-pressed="true">Editing</button><button type="button" aria-pressed="false" title="Your changes become suggestions.">Suggesting</button></div>'}</div>`;
  function review(cards, n) { $('#review').innerHTML = `${reviewHead()}<div class="stack">${cards}</div>`; const c = $('#rv-count'); c.hidden = !n; c.textContent = n; const all = $$('.rv', $('#review')); const pick = (r) => all.forEach((x) => x.classList.toggle('is-current', x === r)); all.forEach((r) => { r.onfocus = () => pick(r); r.onclick = () => pick(r); }); pick(all[0]); FilesDock('review'); }
  const PRIYA = person('p1', 'PN', 'by-2', 'Priya Nair suggests', 'Abstract', `<div class="diff">${del('markedly', 'by-2')} ${ins('1.4 times', 'by-2')} longer than the baseline layup</div>`, ['Accept', 'Reject'])
    + person('p2', 'PN', 'by-2', 'Priya Nair', 'Introduction', `${quote('a linear sum over load blocks')}<p>Can we cite the spectrum standard here? Reviewers will ask which one.</p>`, ['Reply', 'Resolve'])
    + `<details class="rv-fold"><summary>${icon('chevron-right', 'i-sm twisty')}<span class="grow">1 on words that are no longer in the text</span></summary><div class="stack">${person('p3', 'PN', 'by-2', 'Priya Nair', 'Results', `${quote('The layup is robust.')}<p>Compared with what?</p>`, ['Reply', 'Resolve'])}</div></details>`;
  /* The same, seen by who wrote it: nothing is decided in a copy. */
  let copy = false;
  const YOURS = person('p1', 'PN', 'by-3', 'You suggest', 'line 15', `<div class="diff">${del('markedly')} ${ins('1.4 times')} longer than the baseline layup</div>`, ['Take back']).replace(' btn-primary', '')
    + person('p2', 'PN', 'by-3', 'You', 'line 25', `${quote('a linear sum over load blocks')}<p>Can we cite the spectrum standard here? Reviewers will ask which one.</p>`, ['Reply']).replace(' btn-primary', '');
  const PDF = person('q1', 'IK', 'by-5', 'Ines Karlsson', 'Abstract, page 1', `${quote('48 coupons')}<p>Table 2 lists 46 valid specimens.</p>`, ['Reply', 'Resolve'])
    + `<details class="rv-fold" open><summary>${icon('chevron-right', 'i-sm twisty')}<span class="grow">2 notes without a place in the text</span></summary><div class="stack">${person('q2', 'IK', 'by-5', 'Ines Karlsson', 'page 6, on Figure 1', '<p>The axis has no units.</p>', ['Choose its place…', 'Resolve'])}${person('q3', 'IK', 'by-5', 'Ines Karlsson', 'page 7', `${quote('mean')}<p>Or the median?</p>`, ['Choose its place…', 'Resolve'])}</div></details>`;
  const received = () => { notice('info', '<b>A review copy of M. Alvarez</b>, 23 December. “Please look at the results first.” What you change becomes a suggestion.', '<button class="btn btn-sm btn-primary" type="button" id="hs-give">Give it back…</button>'); $('#hs-give').onclick = give; copy = true; $('#ms-share').hidden = true; plain(); $('#tab-versions').hidden = true; $('#build-state').hidden = true; $('#pdf-toggle').hidden = true; review(YOURS, 2); };
  const give = () => ask({ title: 'Give the review back', wide: true, note: 'Makes one file with your 1 suggestion and 2 comments. Send it to M. Alvarez as you like.', body: '<label class="field">Your name<input class="input" value="Priya Nair"></label>', actions: [{ label: 'Cancel' }, { label: 'Save the file…', kind: 'btn-primary', focus: true }] });
  const yourName = () => ask({ title: 'How do you sign?', wide: true, note: 'Your comments and suggestions carry this name. You can change it in Settings.', body: '<label class="field">Name<input class="input" value="M. Alvarez"></label>', actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'btn-primary', focus: true }] });

  popup($('#ms-share'), () => [{ label: 'Check before submitting…', icon: 'list-checks', href: 'submission-check.html' }, '-', { label: 'Send for review…', run: send }, { label: 'Open a review that came back…', run: () => { location.hash = 'returned'; } }], 'Submit and share');
  popup($('#ms-more'), () => copy ? [{ label: 'Give it back…', run: give }, '-', { label: 'Find', key: 'Ctrl+F' }, { label: 'Export', sub: [{ label: 'The PDF…' }] }] : [{ label: 'Save', key: 'Ctrl+S', say: 'Saved' }, { label: 'Find and replace', key: 'Ctrl+F' }, '-', { label: 'Versions', icon: 'history', run: () => { location.hash = 'versions'; } }, { label: 'Name this version…', run: name }], 'More for this manuscript');

  Files.states({
    versions: () => pick('d'), opened, 'opened-deleted': orphan, named: () => { onlyNamed = true; versions(); pick('d'); }, name, back: () => { pick('d'); back('Sent to Priya'); }, space,
    first: () => { $('#versions').innerHTML = '<p class="fx-empty">Each time you save, the text of that moment is kept here. You can compare it and go back to it.</p>'; plain(); },
    outside: () => { V[0][1].splice(1, 0, ['o', '11:50', 'Changed outside Kinquiria', '3 words added', false]); versions(); V[0][1].splice(1, 1); plain(); },
    send, 'send-pdf': () => { send(); $$('.fx-ask [name="s"]')[1].click(); }, sent: () => { onlyNamed = false; notice('check-circle', 'The review copy is in <b>main-review.kqreview</b>. This version is kept as “Sent for review”.'); plain(); },
    received, 'give-back': () => { received(); give(); },
    returned: () => { notice('check-circle', '<b>The review of Priya Nair is in.</b> 1 suggestion and 2 comments were added. Your text did not change.'); plain(); review(PRIYA, 3); },
    'returned-pdf': () => { notice('check-circle', '<b>The notes of a PDF are in.</b> 1 found its place, 2 did not. Your text did not change.'); plain(); review(PDF, 3); },
    'your-name': yourName,
  }, () => { closed(); $$('.fx-ask').forEach((d) => d.remove()); $('#notices').innerHTML = ''; $('#rv-count').hidden = true; $('#tab-versions').hidden = false; $('#build-state').hidden = false; $('#pdf-toggle').hidden = false; $('#ms-share').hidden = false; copy = false; $('#review').innerHTML = `${reviewHead()}<p class="fx-empty">Nothing to review yet. Put the cursor in a sentence, or select words, and press Comment. With Suggesting, your changes wait to be accepted.</p>`; onlyNamed = false; versions(); plain(); FilesDock('versions'); });
})();
