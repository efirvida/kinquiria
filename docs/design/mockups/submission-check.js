/* submission-check.html (ADR-0023). Sections with their counts, folded; what is chosen is explained in Details.
   No score and no pass or fail. "Not checked" is always said and never counted with what is there. */
(() => {
  const { icon, esc, popup, ask, say } = Files;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const LOOK = ['alert', 'is-look'], THERE = ['check', 'is-there'], NOT = ['circle-dashed', ''], NA = ['minus-circle', ''];
  const q = (t, w) => `<blockquote class="quote">${t}</blockquote><p class="meta">${w}</p>`;
  const S = [
    ['rules', 'Rules of the journal', '2 to look at, 1 not checked', [
      [LOOK, 'The abstract has 184 words; the journal takes 150', 'abstract', `<p>34 words over.</p><p class="meta">Rule of Composite Structures, taken on 3 December 2026 from the guide for authors.</p>`],
      [LOOK, 'There is no statement on data availability', 'main.tex', '<p>The journal asks for one, before the references.</p>'],
      [THERE, 'Figures: 7 of at most 12', '', '<p>7 figures, each cited in the text.</p>'], [THERE, 'Reference style: Elsevier, numbered', '', '<p>The bibliography is made with the style the journal gives.</p>'],
      [NOT, 'Resolution of the figures: not checked', '3 figures', '<p>3 figures are vector files, and the rule is for images.</p>']], 'Rules change. These were taken on 3 December 2026.'],
    ['list', 'Checklist', '9 present, 3 partial, 2 missing, 1 does not apply', [
      [LOOK, 'How coupons were given to each batch: missing', 'item 6', '<p>No passage was found. The search can miss one: if it is in the text, point at it.</p><div class="sc-acts"><button class="btn btn-sm" type="button">Point at the passage…</button><button class="btn btn-sm btn-ghost" type="button">Does not apply…</button></div>'],
      [LOOK, 'Where the data are: missing', 'item 14', '<p>No passage was found.</p>'],
      [LOOK, 'How the sample size was decided: partial', 'item 4', q('48 coupons were tested, 16 in each batch.', 'sections/methods.tex, line 12') + '<p>The number is there, the reason is not.</p>'],
      [THERE, 'Material and its supplier: present', 'item 2', q('E-glass fabric with an epoxy resin (lots R-4417 and R-4502).', 'sections/methods.tex, line 8') + '<p class="meta">Suggested by the agent, confirmed by you.</p>'],
      [NA, 'Consent of participants: does not apply', 'item 9', '<p>Reason: the study has no participants.</p>']], 'Test reporting list, version 2.1. It does not cover simulations. 10 more items are in the whole list.'],
    ['numbers', 'Numbers', '2 to look at, 1 not checked', [
      [LOOK, 'The abstract says 48 coupons, Table 2 says 46', 'line 15', q('Across 48 coupons the mean life to failure rose…', 'main.tex, line 15') + q('n = 46', 'Table 2, sections/results.tex, line 23') + '<div class="sum">48 − 46 = 2\n2 coupons have 0 cycles in coupons.csv</div>'],
      [LOOK, 'The parts of Table 3 add up to 99.1 %', 'Table 3', '<div class="sum">61.0 + 27.4 + 10.7 = 99.1</div><p>Rounding explains at most 0.15.</p>'],
      [THERE, '12 values are the same as in their claims', '', '<p>Values written with the claims cannot differ. 3 typed numbers were compared with them too.</p>'],
      [NOT, 'Table 4 is an image: its numbers were not checked', 'Table 4', '<p>The check reads text only.</p>']], 'A finding is a question, not an error. How often this check is wrong has not been measured yet.'],
    ['references', 'References', '3 to look at, 1 not checked', [
      [LOOK, 'marin2017 was retracted', 'line 31', q('Porosity and crack initiation', 'Marin, 2017 · cited in sections/methods.tex, line 31') + '<p>Notice of retraction: Crossref, 12 May 2024. Last looked up today.</p>'],
      [LOOK, 'haverkamp2018: the year differs', 'line 20', '<div class="sum">in the text   2018\nin the library 2019</div>'],
      [LOOK, 'lindqvist2011 was not found in any source', 'line 44', '<p>It may still exist: old reports and theses are often not listed.</p>'],
      [THERE, '38 references agree with the library', '', '<p>Title, year and authors are the same.</p>'],
      [NOT, 'Retractions of 2 references: not checked', '', '<p>They have no DOI, so they could not be looked up.</p>']], ''],
    ['claims', 'Claims', '3 to look at', [
      [LOOK, 'C-009 has no passage that supports it', 'line 8', q('Life rises with resin toughness.', 'sections/results.tex, line 8') + '<div class="sc-acts"><a class="btn btn-sm" href="ledger.html">Open in Claims</a></div>'],
      [LOOK, 'C-004 has a passage against it', 'line 15', q('No difference was found below 40 MPa.', 'Nakamura 2020, page 9') + '<p>3 passages for it, 1 against. The method was not checked.</p>'],
      [LOOK, 'This sentence looks like a claim and is linked to none', 'line 16', q('These results shows that the layup is robust.', 'main.tex, line 16') + '<p class="meta">Suggested by the agent.</p>'],
      [THERE, '11 claims have passages from two sources or more', '', '<p>What each one still lacks is in Claims.</p>']], ''],
    ['review', 'Blind review', '5 findings from 4 reviewers, 1 disagreement', [
      [LOOK, 'The effect of the new resin lot is not separated', 'Methods', q('B3 was cast with resin lot R-4502.', 'sections/methods.tex, line 9') + '<p>2 of 4 reviewers. A reader cannot tell batch from lot.</p>'],
      [LOOK, 'No confidence interval on the slope', 'Statistics', q('The slope is −0.071.', 'sections/results.tex, line 27') + '<p>1 of 4 reviewers.</p>'],
      [['diff', ''], 'Reviewers disagree on the title', 'Clarity', '<p>One finds “variable-amplitude” enough; one asks to name the spectrum. Both readings are kept.</p>']], 'Four reviewers read it without seeing each other. They are models and can share the same mistakes. They do not say accept or reject. 2 more findings are in the whole review.'],
  ];
  let done = false, picked = null, stateName = 'check';
  Files.side($('.sidepanel')); Files.tabs($('#tabs')); Files.dock($('.dock'), 'details');
  const row = (s, r, i) => `<li><button class="sc-row" type="button" data-pick="${s},${i}">${icon(...r[0])}<span>${r[1]}</span><span class="meta">${r[2]}</span></button></li>`;
  const TEXT = 'The authors used Kinquiria with models of Anthropic to search the literature, to suggest wording in the abstract and in Section 3, and to write part of the analysis code. The suggestions that were accepted are recorded.';
  function draw(open) {
    const none = stateName === 'first';
    $('#again').hidden = none; const box = $('#sc');
    if (none) { box.innerHTML = `<div class="fx-empty">${icon('list-checks')}<h2>Check main.tex before you send it</h2><p>You get a list of things to look at: rules of the journal, numbers, references and claims. It gives no score. What is ready is for you to decide.</p><div class="card-actions"><button class="btn btn-primary" type="button" id="start">Choose the journal…</button></div></div>`; $('#start').addEventListener('click', choose); return; }
    box.innerHTML = `<h2>Check before submitting</h2><p class="sc-lead">Things to look at in main.tex, checked today at 10:20. There is no score: what is ready to send is for you to decide.</p>
      ${stateName === 'changed' ? `<div class="notice is-slim is-warn" role="status" style="margin-bottom:var(--s-3)">${icon('alert')}<p>The text changed after this check. The lines may not be the same.</p></div>` : ''}
      <div class="sc-set"><button class="btn btn-sm" type="button" id="set">${icon('book-open')}Composite Structures${icon('chevron-down', 'i-sm')}</button><span class="meta">rules of 3 December 2026</span></div>
      ${S.map(([id, name, count, rows, limit], s) => { const wait = stateName === 'running' && s > 2, off = stateName === 'not-run' && id === 'review';
        return `<details data-id="${id}"${id === open ? ' open' : ''}><summary>${icon('chevron-right', 'i-sm twisty')}<b>${name}</b><span class="meta">${wait ? (s === 3 ? 'checking…' : 'waiting') : off ? 'not checked' : count}</span></summary><div class="sc-body">${wait ? '<p>Not ready yet.</p>' : off ? '<p>Four models read the whole manuscript without seeing each other. It takes about 6 minutes and your model does the work.</p><div class="sc-acts"><button class="btn btn-sm" type="button">Ask for a blind review</button></div>' : `<ul>${rows.map((r, i) => row(s, r, i)).join('')}</ul>${limit ? `<p class="sc-limit">${limit}</p>` : ''}`}</div></details>`; }).join('')}
      <details data-id="statement"${open === 'statement' ? ' open' : ''}><summary>${icon('chevron-right', 'i-sm twisty')}<b>Statement on the use of AI</b><span class="meta">${done ? 'confirmed by you' : 'draft, not confirmed'}</span></summary><div class="sc-body"><label for="ai" class="sr-only">Statement</label><textarea class="textarea" id="ai" rows="5">${TEXT}${done ? ' Eduardo Firvida reviewed the text and takes responsibility for it.' : ''}</textarea>
        <p class="sc-limit">Made from what was recorded here. Text pasted from another place is not known, so it is not in it.</p><label class="fx-remember"><input type="checkbox" id="mine"${done ? ' checked' : ''}> I reviewed the text and I take responsibility for it</label><div class="sc-acts"><button class="btn btn-sm" type="button" id="put">Put it in the manuscript</button><button class="btn btn-sm btn-ghost" type="button" id="copy">Copy</button></div></div></details>`;
    $$('details', box).forEach((d) => d.addEventListener('toggle', () => { if (d.open && d.isConnected) $$('details', box).forEach((o) => { if (o !== d) o.open = false; }); }));
    $$('[data-pick]', box).forEach((b) => b.addEventListener('click', () => pick(...b.dataset.pick.split(',').map(Number))));
    $('#mine').addEventListener('change', (event) => { done = event.target.checked; draw('statement'); $('#mine').focus(); });
    $('#put').addEventListener('click', () => say('It is a suggestion in main.tex now')); $('#copy').addEventListener('click', () => say('Copied'));
    popup($('#set'), [{ label: 'Composite Structures', radio: true, checked: true }, { label: 'International Journal of Fatigue', radio: true, checked: false }, '-', { label: 'Other rules…', run: choose }, { label: 'Look for newer rules' }], 'Rules of the journal');
    mark();
  }
  const mark = () => $$('[data-pick]').forEach((b) => { if (picked === b.dataset.pick) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
  function pick(s, i) {
    picked = `${s},${i}`; const r = S[s][3][i]; FilesDock('details');
    $('#details').innerHTML = `<p class="meta">${S[s][1]}</p><p class="fx-title">${r[1]}</p>${r[3]}<div class="det-actions" style="display:flex;gap:var(--s-2);flex-wrap:wrap">${r[2] ? '<a class="btn btn-sm" href="files-manuscript.html">Show in the text</a>' : ''}${r[0] === LOOK ? '<button class="btn btn-sm btn-ghost" type="button" id="aside">Set aside…</button>' : ''}</div>`;
    const b = $('#aside'); if (b) b.addEventListener('click', () => ask({ title: 'Set this finding aside?', wide: true, note: 'It stays in the list, folded, with your reason.', body: '<label class="field-label" for="why" style="display:block;margin-top:var(--s-3)">Reason</label><input class="input" id="why" type="text" style="width:100%">', actions: [{ label: 'Cancel' }, { label: 'Set aside', kind: 'btn-primary', run: () => say('Set aside') }] })); mark();
  }
  const empty = () => { picked = null; $('#details').innerHTML = `<div class="fx-empty">${icon('list-checks')}<p>Open a check and select a finding to see its passages and its arithmetic.</p></div>`; mark(); };
  function choose() {
    ask({ title: 'Rules to check against', wide: true, note: 'Each set of rules shows where it came from and when.', body: `<div class="choices">${[['Composite Structures', 'Guide for authors, taken on 3 December 2026'], ['International Journal of Fatigue', 'Guide for authors, taken on 14 October 2026'], ['From a file…', 'A set of rules somebody gave you'], ['Write them yourself…', 'Words, figures, sections and statements']].map(([t, m], i) => `<label class="choice"><input type="radio" name="set"${i === 0 ? ' checked' : ''}><span><b>${t}</b><span class="meta">${m}</span></span></label>`).join('')}</div>
      <label class="field-label" for="g" style="display:block;margin-top:var(--s-3)">Checklist</label><select class="select" id="g" style="width:100%"><option>Test reporting list, version 2.1</option><option>PRISMA 2020</option><option>CONSORT 2010</option><option>STROBE</option><option>None</option></select>`, actions: [{ label: 'Cancel' }, { label: 'Check', kind: 'btn-primary', focus: true, run: () => { stateName = 'check'; draw('numbers'); } }] });
  }
  $('#again').addEventListener('click', () => { stateName = 'running'; draw('numbers'); setTimeout(() => { stateName = 'check'; draw('numbers'); say('Checked'); }, 1500); });
  popup($('#more'), [{ label: 'Rules to check against…', run: choose }, { label: 'Findings set aside', hint: '2' }, '-', { label: 'Save the list as…' }, { label: 'Earlier checks', sub: [{ label: '12 December, 16:02' }, { label: '3 December, 11:40' }] }, '-', { label: 'What each check can miss' }], 'More for this check');
  const own = { check: () => {} }; [...S.map((s) => s[0]), 'statement'].forEach((id) => { own[id] = () => draw(id); });
  Object.assign(own, { finding: () => { draw('numbers'); pick(2, 0); }, reference: () => { draw('references'); pick(3, 0); }, blind: () => { draw('review'); pick(5, 0); }, first: () => { stateName = 'first'; draw(); }, running: () => { stateName = 'running'; draw('numbers'); }, 'not-run': () => { stateName = 'not-run'; draw('review'); }, changed: () => { stateName = 'changed'; draw('numbers'); }, choose, 'menu-more': () => $('#more').click(), agent: () => FilesDock('agent') });
  Files.states(own, () => { $$('.fx-ask').forEach((d) => d.remove()); Files.closeMenu(false); stateName = 'check'; done = false; draw('numbers'); empty(); FilesDock('details'); });
})();
