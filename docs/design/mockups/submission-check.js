/* submission-check.html (ADR-0023). Sections with their counts, folded; what is chosen is explained in Details.
   No score and no pass or fail. "Not checked" is always said and never counted with what is there. */
(() => {
  const { icon, popup, ask, say } = Files;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const LOOK = ['alert', 'is-look'], THERE = ['check', 'is-there'], NOT = ['circle-dashed', ''], NA = ['minus-circle', ''], SPLIT = ['diff', ''];
  const q = (t, w) => `<blockquote class="quote">${t}</blockquote><p class="meta">${w}</p>`;
  const p = (...lines) => lines.map((line) => `<p>${line}</p>`).join('');
  const sum = (text) => `<div class="sum">${text}</div>`;
  /* What can be done with a finding, besides "Show in the text" and "Set aside…". */
  const button = (label, run, first) => ({ label, run, first });
  const POINT = button('Point at the passage…', () => point(), true), OTHER = button('Point at another passage…', () => point()), NOT_FOR = button('Does not apply…', () => reason('Why does this item not apply?', picked.title.replace(/: [^:]*$/, ''), 'It does not apply')), BACK = button('Take this answer back');
  const CLAIM = button('Open in Claims', () => Files.leave('Claims', 'ledger.html'), true), REVIEW = button('Open the review', () => Files.leave('Agent', 'reviewer-panel.html#done'), true);
  const NOTHING = 'No passage was found. The search can miss one: if it is in the text, point at it.';
  /* id, name, how it stands, [icon, title, place, details, actions, in the text], what it cannot see */
  const S = [
    ['rules', 'Rules of the journal', '2 to look at, 1 not checked', [
      [LOOK, 'The abstract has 184 words; the journal takes 150', '', p('34 words over.')],
      [THERE, 'Section “Methods”: there', ''],
      [LOOK, 'No statement was found on “Data availability”', '', p('The journal asks for one.')],
      [THERE, 'Figures: 7 of at most 12', ''],
      [THERE, 'Reference style: elsarticle-num', ''],
      [NOT, 'Formats of 3 figures: not checked', '', p('The text does not say the format of the file. The journal takes: pdf, eps, tiff.')]], 'Rules change. These were taken on 3 December 2026 from: Guide for authors.'],
    ['list', 'Checklist', '1 present, 1 partial, 1 missing, 1 to confirm, 1 does not apply, 1 not checked', [
      [THERE, 'Material and its supplier: present', 'item 1', q('E-glass fabric with an epoxy resin (lots R-4417 and R-4502).', 'sections/methods.tex, line 8') + p('Suggested by the agent, confirmed by Eduardo Firvida.'), [button('It answers only a part'), OTHER], true],
      [LOOK, 'How the sample size was decided: partial', 'item 2', q('48 coupons were tested, 16 in each batch.', 'sections/methods.tex, line 12') + p('The number is there, the reason is not.'), [button('It answers all of it'), OTHER], true],
      [LOOK, 'How coupons were given to each batch: missing', 'item 3', p(NOTHING), [POINT, NOT_FOR]],
      [LOOK, 'Load ratio and frequency: to confirm', 'item 4', q('Tests ran at R = 0.1 and 5 Hz.', 'sections/methods.tex, line 14') + p('Suggested by the agent. It counts as present when you confirm it.'), [button('It answers the item', null, true), button('It answers a part'), button('It does not answer it'), OTHER], true],
      [NA, 'Consent of participants: does not apply', 'item 5', p('Reason: the study has no participants.'), [BACK]],
      [NOT, 'Where the data are: not checked', 'item 6', p('Nobody has looked for it in the text yet.'), [POINT, button('Nothing answers it'), NOT_FOR]]], 'Test reporting list, version 2.1. It does not cover: simulations.'],
    ['numbers', 'Numbers', '4 to look at, 1 not checked', [
      [LOOK, 'The abstract says 48, Table 2 says 46', 'line 15', q('Across 48 coupons the mean life to failure rose…', 'main.tex, line 15') + q('n = 46', 'sections/results.tex, line 23') + sum('48 − 46 = 2'), [], true],
      [LOOK, 'The parts of Table 3 add up to 99.1 %', 'results.tex, line 31', q('61.0 27.4 10.7', 'sections/results.tex, line 31') + sum('61.0 + 27.4 + 10.7 = 99.1') + p('Rounding explains at most 0.15.'), [], true],
      [LOOK, 'Cycles to failure by batch has a newer one', 'line 28', q('\\kqfigure[width=.9\\linewidth]{R-3f9a1c72}', 'main.tex, line 28') + p('It was kept again since, and it is not the same.', 'The PDF shows the one the text names until you choose the newer one.'), [], true],
      [LOOK, 'Basquin fit by batch was made with data that changed', 'line 24', q('\\kqtable{R-6a2fd1b8}', 'main.tex, line 24') + p('Made with an earlier version of data/coupons.csv.', 'Run its analysis again and keep what comes out, to know whether it is still the same.'), [], true],
      [THERE, '12 values are the same as in their claims', '', p('Values written with the claims cannot differ.')],
      [THERE, '3 typed numbers are the same as values of the claims', ''],
      [NOT, 'Table 4 is an image: its numbers were not checked', 'results.tex, line 40', q('\\includegraphics{table-4.png}', 'sections/results.tex, line 40') + p('The check reads text only.'), [], true]], 'A finding is a question, not an error. How often this check is wrong has not been measured yet.'],
    ['references', 'References', '5 to look at, 1 not checked', [
      [LOOK, 'marin2017 was reported as retracted', 'methods.tex, line 31', q('Pores start most cracks~\\cite{marin2017}.', 'sections/methods.tex, line 31') + p('Porosity and crack initiation', 'Notice of retraction: Crossref, 12 May 2024. Last looked up on 20 December 2026.'), [], true],
      [LOOK, 'petrov2015 was corrected', 'methods.tex, line 9', q('The spectrum is that of~\\cite{petrov2015}.', 'sections/methods.tex, line 9') + p('A block spectrum for wind blades', 'Read the notice before you rest on it. 4 March 2025. https://doi.org/10.5555/notice.1'), [], true],
      [LOOK, 'lindqvist2011 was not found in any source', 'line 44', q('The first tests are older~\\cite{lindqvist2011}.', 'main.tex, line 44') + p('Block loading of lap joints', 'It may still exist: old reports and theses are often not listed.'), [], true],
      [THERE, 'No retraction was reported for 37 references', '', p('Looked up on 20 December 2026. What happened after that day is not known.')],
      [NOT, 'Retractions of 2 references: not checked', '', p('They have no DOI, so they could not be looked up.')],
      [LOOK, 'haverkamp2018: the year differs', 'line 20', q('Thick joints behave in another way~\\cite{haverkamp2018}.', 'main.tex, line 20') + sum('in the text: 2018\nin the library: 2019'), [], true],
      [THERE, '38 references agree with the library', '', p('Title, year and authors are the same.')],
      [LOOK, '15 words are the same as in a source', 'line 20', q('fatigue damage accumulates as a linear sum of the load blocks over the whole life', 'main.tex, line 20') + p('Block loading of lap joints', 'They are not between quotation marks.'), [], true]], ''],
    ['claims', 'Claims', '4 to look at, 1 not checked', [
      [LOOK, 'C-009 has no passage that supports it', 'results.tex, line 8', q('Life rises with resin toughness by \\kqvalue{C-009/gain}.', 'sections/results.tex, line 8') + p('Fatigue life rises with the toughness of the resin.'), [CLAIM], true],
      [LOOK, 'C-004 has a passage against it', 'line 15', q('Across 48 coupons the mean life to failure rose…', 'main.tex, line 15') + q('No difference was found below 40 MPa.', 'Nakamura 2020, page 9') + p('Mean fatigue life is above the baseline layup by at least 30 %.', '3 for it, 1 against.'), [CLAIM], true],
      [NOT, 'C-004 is in the abstract and no panel reviewed it', 'line 15', q('Across 48 coupons the mean life to failure rose…', 'main.tex, line 15') + p('Mean fatigue life is above the baseline layup by at least 30 %.', 'A panel is several AI reviewers who read the claim without seeing each other, and you answer them. Nothing starts until you say so.'), [CLAIM, button('Have it reviewed…', () => Files.leave('Agent', 'reviewer-panel.html#new'), true)]],
      [LOOK, 'The theorem of eq:miner states something else now', 'line 21', q('D = \\sum_{i=1}^{k} \\frac{n_i}{N_i} \\le 1,', 'main.tex, line 21') + p('sum_le_one, in proofs/miner.lean.'), [], true],
      [THERE, '1 equation is proved by its theorem', ''],
      [THERE, '11 claims have passages from two sources or more', '', p('What each one still lacks is in Claims.')],
      [LOOK, 'This sentence looks like a claim and is tied to none', 'line 16', q('These results shows that the layup is robust.', 'main.tex, line 16') + p('Found by the words it uses. It may not be a claim.'), [], true]], ''],
    ['review', 'Reviewer panel', '2 to look at, 1 disagreement', [
      [LOOK, 'The effect of the new resin lot is not separated', 'methods.tex, line 9', q('B3 was cast with resin lot R-4502.', 'sections/methods.tex, line 9') + p('2 of 4 reviewers.', 'A reader cannot tell batch from lot.', 'What would settle it: the lives of batch B3 by lot.'), [REVIEW], true],
      [LOOK, 'No confidence interval on the slope', 'results.tex, line 27', q('The slope is −0.071.', 'sections/results.tex, line 27') + p('1 of 4 reviewers.', 'The slope is given without its error.', 'What would settle it: an interval at 95 %.'), [REVIEW], true],
      [SPLIT, 'The title does not name the spectrum', 'line 7', q('Fatigue life of bonded composite joints under variable-amplitude loading', 'main.tex, line 7') + p('The reviewers disagree: 1 of 4 hold that it stands.', 'One finds “variable-amplitude” enough; one asks to name the spectrum.', 'What would settle it: the name of the spectrum in the title or in the abstract.'), [REVIEW], true],
      [THERE, '2 concerns were settled', '', '', [REVIEW]]], 'The reviewers read it without seeing each other. Those that are models can share the same mistakes. They do not say accept or reject.'],
  ];
  /* Set aside by the person: in the list only when asked for. */
  const ASIDE = [2, [NA, 'A mean of 3.27 is not possible with n = 14', 'set aside', q('The grip was rated 3.27 on a scale of 5 points (n = 14).', 'sections/methods.tex, line 40') + p('This holds only when each answer is a whole number.') + '<p class="meta">Set aside by Eduardo Firvida: half points were allowed</p>', [button('Bring it back')], true]];
  let done = false, picked = {}, stateName = 'check', asides = false, looking = false;
  const rowsOf = (s) => (asides && s === ASIDE[0] ? [...S[s][3], ASIDE[1]] : S[s][3]);
  Files.side($('.sidepanel')); Files.tabs($('#tabs')); Files.dock($('.dock'), 'details');
  const row = (s, r, i) => `<li><button class="sc-row" type="button" data-pick="${s},${i}">${icon(...r[0])}<span>${r[1]}</span><span class="meta">${r[2]}</span></button></li>`;
  const act = (label, id, i) => `<div class="sc-acts"><button class="btn btn-sm" type="button" id="${id}">${i ? icon(i) : ''}${label}</button></div>`;
  const TEXT = 'The authors used Kinquiria with the model claude-sonnet (anthropic) to search the literature, to write part of the analysis code and to suggest wording in the abstract and the section “Results”. The authors decided on each suggestion, and the accepted ones are recorded.';
  const LEAD = 'There is no score: what is ready to send is for you to decide.';
  /* What a section says when there is nothing in it. */
  const OFF = {
    rules: p('No rules of a journal were chosen. You write them, or somebody gives them to you.') + act('Choose the journal…', 'go-rules'),
    list: p('No checklist was chosen. Many journals ask for one.') + act('Choose a checklist…', 'go-list'),
    review: p('Specialists read the whole manuscript without seeing each other, and you answer their major concerns.') + act('Have it reviewed…', 'go-review'),
  };
  function draw(open) {
    const none = stateName === 'first', bare = stateName === 'not-run', running = stateName === 'running', earlier = stateName === 'earlier';
    $('#again').hidden = none; const box = $('#sc');
    if (none) { box.innerHTML = `<div class="fx-empty">${icon('list-checks')}<h2>Check main.tex before you send it</h2><p>You get a list of things to look at: rules of the journal, numbers, references and claims. It gives no score. What is ready is for you to decide.</p><div class="card-actions"><button class="btn btn-primary" type="button" id="start">Choose the journal…</button><button class="btn" type="button" id="start-none">Check without a journal</button></div></div>`; $('#start').addEventListener('click', choose); $('#start-none').addEventListener('click', () => { location.hash = 'not-run'; }); return; }
    box.innerHTML = `<h2>Check before submitting</h2><p class="sc-lead">Things to look at in main.tex, checked ${earlier ? '3 December 2026, 11:40' : 'today, 10:20'}. ${LEAD}</p>
      ${stateName === 'changed' ? `<div class="notice is-slim is-warn" role="status">${icon('alert')}<p>The text changed after this check. The lines may not be the same.</p></div>` : ''}
      ${earlier ? `<div class="notice is-slim" role="status">${icon('clock')}<p>This is an earlier check. It can only be read.</p><button class="btn btn-sm" type="button" id="last">Show the last one</button></div>` : ''}
      <div class="sc-set"><button class="btn btn-sm" type="button" id="set">${icon('book-open')}${bare ? 'No rules chosen' : 'Composite Structures'}${icon('chevron-down', 'i-sm')}</button>${bare ? '' : '<span class="meta">rules of 3 December 2026</span>'}</div>
      ${S.map(([id, name, count, , limit], s) => { const off = bare && OFF[id];
        return `<details data-id="${id}"${id === open ? ' open' : ''}><summary>${icon('chevron-right', 'i-sm twisty')}<b>${name}</b><span class="meta">${running ? 'checking…' : off ? 'not checked' : count}</span></summary><div class="sc-body">${running ? '<p>Not ready yet.</p>' : off || `<ul>${rowsOf(s).map((r, i) => row(s, r, i)).join('')}</ul>${id === 'list' && !earlier ? act(looking ? 'Looking…' : 'Ask the agent to look for the passages', 'look', 'sparkle') + '<p class="sc-limit">It reads the whole text and suggests a passage for each item. You confirm each one.</p>' : ''}${limit ? `<p class="sc-limit">${limit}</p>` : ''}`}</div></details>`; }).join('')}
      <details data-id="statement"${open === 'statement' ? ' open' : ''}><summary>${icon('chevron-right', 'i-sm twisty')}<b>Statement on the use of AI</b><span class="meta">${done ? 'confirmed by Eduardo Firvida' : 'draft, not confirmed'}</span></summary><div class="sc-body"><label for="ai" class="sr-only">Statement</label><textarea class="textarea" id="ai" rows="5">${TEXT}${done ? ' Eduardo Firvida reviewed the text and takes responsibility for it.' : ''}</textarea>
        <p class="sc-limit">Made from what was recorded here. Text pasted from another place is not known, so it is not in it.</p><label class="fx-remember"><input type="checkbox" id="mine"${done ? ' checked' : ''}> I reviewed the text and I take responsibility for it</label><div class="sc-acts"><button class="btn btn-sm" type="button" id="put">Put it in the manuscript</button><button class="btn btn-sm btn-ghost" type="button" id="copy">Copy</button></div></div></details>`;
    $$('details', box).forEach((d) => d.addEventListener('toggle', () => { if (d.open && d.isConnected) $$('details', box).forEach((o) => { if (o !== d) o.open = false; }); }));
    $$('[data-pick]', box).forEach((b) => b.addEventListener('click', () => pick(...b.dataset.pick.split(',').map(Number))));
    const on = (id, run) => { const b = $(id, box); if (b) b.addEventListener('click', run); };
    on('#go-rules', choose); on('#go-list', choose); on('#go-review', () => Files.leave('Agent', 'reviewer-panel.html#new'));
    on('#last', () => { stateName = 'check'; draw('rules'); empty(); });
    on('#look', () => { looking = true; draw('list'); $('#look').disabled = true; });
    $('#mine').addEventListener('change', (event) => { done = event.target.checked; draw('statement'); $('#mine').focus(); });
    on('#put', () => say('It is a suggestion in main.tex now')); on('#copy', () => say('Copied'));
    popup($('#set'), () => [...(bare ? [] : [{ label: 'Composite Structures', hint: '3 December 2026', radio: true, checked: true }, { label: 'International Journal of Fatigue', hint: '14 October 2026', radio: true, checked: false }, '-']), { label: 'Other rules…', run: choose }, ...(bare ? [] : [{ label: 'Change these rules…', run: () => write(true) }, { label: 'Save these rules as…' }])], 'Rules of the journal');
    $('#set').disabled = $('#again').disabled = running;
    mark();
  }
  const mark = () => $$('[data-pick]').forEach((b) => { if (picked.at === b.dataset.pick) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
  function pick(s, i) {
    const [mark_, title, , body = '', actions = [], inText] = rowsOf(s)[i]; picked = { at: `${s},${i}`, title }; FilesDock('details');
    const earlier = stateName === 'earlier', list = S[s][0] === 'list', own = earlier && list ? [] : actions;
    $('#details').innerHTML = `<p class="meta">${S[s][1]}</p><p class="fx-title">${title}</p>${body}<div class="det-actions">${inText ? '<button class="btn btn-sm" type="button" id="show">Show in the text</button>' : ''}${own.map((a, n) => `<button class="btn btn-sm${a.first ? '' : ' btn-ghost'}" type="button" data-act="${n}">${a.label}</button>`).join('')}${mark_ === LOOK && !list && !earlier ? '<button class="btn btn-sm btn-ghost" type="button" id="aside">Set aside…</button>' : ''}</div>`;
    $$('[data-act]').forEach((b) => b.addEventListener('click', () => { const a = own[b.dataset.act]; if (a.run) a.run(); else say(a.label); }));
    const show = $("#show"); if (show) show.addEventListener("click", () => { location.href = "files-manuscript.html"; });
    const b = $('#aside'); if (b) b.addEventListener('click', () => reason('Set this finding aside?', 'It stays in the list, folded, with your reason.', 'Set aside')); mark();
  }
  const empty = () => { picked = {}; $('#details').innerHTML = `<div class="fx-empty">${icon('list-checks')}<p>Open a check and select a finding to see its passages and its arithmetic.</p></div>`; mark(); };
  /* A field of a dialog. */
  let fields = 0;
  const field = (label, control, help = '') => { const id = `sc-f${++fields}`; return `<div class="dialog-field"><label class="field-label" for="${id}">${label}</label>${control.replace(/^<(\w+)/, `<$1 id="${id}"`)}${help && `<p class="meta">${help}</p>`}</div>`; };
  const text = (value = '', type = 'text', more = '') => `<input class="input" type="${type}" value="${value}"${more}>`;
  const lines = (rows, value = '') => `<textarea class="textarea" rows="${rows}">${value}</textarea>`;
  /* A button waits for what it needs. */
  const needs = (root, label, test) => { const b = $$('.dialog-actions .btn', root).find((one) => one.textContent === label); const set = () => { b.disabled = !test(); }; root.addEventListener('input', set); set(); };
  function reason(title, note, action) {
    const root = ask({ title, wide: true, note, body: field('Reason', text()), actions: [{ label: 'Cancel' }, { label: action, kind: 'btn-primary', run: () => say(action) }] });
    needs(root, action, () => $('.input', root).value.trim() !== ''); $('.input', root).focus();
  }
  function point() {
    const list = [['The specimens were bonded lap joints.', 'methods.tex, line 6'], ['E-glass fabric with an epoxy resin (lots R-4417 and R-4502).', 'methods.tex, line 8'], ['48 coupons were tested, 16 in each batch.', 'methods.tex, line 12'], ['Tests ran at R = 0.1 and 5 Hz.', 'methods.tex, line 14']];
    const root = ask({ title: 'Which passage answers it?', wide: true, body: `<div class="np-body"><div class="field">${icon('search')}<input class="input" type="search" aria-label="Search in the text" placeholder="Search in the text"></div><div class="np-choices np-pick" role="radiogroup" aria-label="Which passage answers it?">${list.map(([t, m], i) => `<label class="np-choice"><input type="radio" name="np-pick"${i ? '' : ' checked'}><span><b>${t}</b><span class="meta">${m}</span></span></label>`).join('')}</div></div>`, actions: [{ label: 'Cancel' }, { label: 'It answers the item', kind: 'btn-primary', run: () => say('Present') }] });
    $('.dialog', root).className = 'dialog np-dialog'; const find = $('input[type="search"]', root); find.focus();
    find.addEventListener('input', () => $$('.np-choice', root).forEach((one) => { one.hidden = !one.textContent.toLowerCase().includes(find.value.toLowerCase()); }));
  }
  function choose() {
    const root = ask({ title: 'Rules to check against', wide: true, note: 'Each set of rules shows where it came from and when.', body: `<div class="choices">${[['Composite Structures', 'Guide for authors, taken on 3 December 2026'], ['International Journal of Fatigue', 'Guide for authors, taken on 14 October 2026'], ['From a file…', 'A set of rules somebody gave you'], ['Write them yourself…', 'Words, figures, sections and statements'], ['None', 'Numbers, references and claims are checked all the same']].map(([t, m], i) => `<label class="choice"><input type="radio" name="set"${i === 0 ? ' checked' : ''}><span><b>${t}</b><span class="meta">${m}</span></span></label>`).join('')}</div>${field('Checklist', '<select class="select"><option>None</option><option selected>Test reporting list, version 2.1</option><option>From a file…</option><option>Write it yourself…</option></select>')}`,
      actions: [{ label: 'Cancel' }, { label: 'Check', kind: 'btn-primary', focus: true, run: (r) => { if ($$('[name="set"]', r)[3].checked) write(); else if ($('select', r).value.startsWith('Write')) writeList(); else { stateName = 'check'; draw('rules'); } } }] });
    const go = $$('.dialog-actions .btn', root)[1];
    root.addEventListener('change', () => { const i = $$('[name="set"]', root).findIndex((one) => one.checked); go.textContent = i === 2 || i === 3 || /…$/.test($('select', root).value) ? 'Continue' : 'Check'; });
  }
  function write(change) {
    const v = change ? ['Composite Structures', 'Guide for authors', '150', '', '12', '', 'Methods', 'Data availability', 'elsarticle-num', 'pdf, eps, tiff'] : Array(10).fill('');
    const root = ask({ title: change ? 'Change these rules' : 'Rules of a journal', wide: true, note: change ? 'The rules as they are now stay with the checks that used them.' : 'Write what its guide for authors asks for. What you leave empty is not checked.',
      body: `<div class="sc-form">${field('Journal', text(v[0]))}${field('Where the rules are from', text(v[1], 'text', ' placeholder="Guide for authors"'))}${field('Taken on', text('2026-12-24', 'date'))}<div class="sc-most">${field('Words in the abstract', text(v[2], 'number'))}${field('Words in the text', text(v[3], 'number'))}${field('Figures', text(v[4], 'number'))}${field('Tables', text(v[5], 'number'))}</div>${field('Sections it asks for', lines(3, v[6]), 'One on each line. “Discussion: 800” also limits its words.')}${field('Statements it asks for', lines(3, v[7]), 'One on each line, as “Data availability”.')}${field('Reference style', text(v[8]), 'Its name in LaTeX, as elsarticle-num.')}${field('Formats of the figures', text(v[9]), 'As pdf, eps, tiff.')}<div class="sc-most">${[['One column, mm', 90], ['One and a half, mm', 140], ['Two columns, mm', 190], ['Smallest resolution, dpi', 300], ['Smallest letter, pt', 7], ['Largest letter, pt', 12]].map(([name, size]) => field(name, text(change ? size : '', 'number', ' step="any"'))).join('')}</div></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Keep and check', kind: 'btn-primary', run: () => { stateName = 'check'; draw('rules'); } }] });
    const [name, from] = $$('.input', root); needs(root, 'Keep and check', () => name.value.trim() !== '' && from.value.trim() !== ''); name.focus();
  }
  function writeList() {
    const root = ask({ title: 'A checklist', wide: true, note: 'Write or paste its items. The agent can look for the passage that answers each one, and you confirm it.', body: `<div class="sc-form">${field('Name', text())}${field('Version', text())}${field('Where it is from', text())}${field('Taken on', text('2026-12-24', 'date'))}${field('Items', lines(8), 'One on each line.')}${field('What it does not cover', text())}</div>`,
      actions: [{ label: 'Cancel' }, { label: 'Keep and check', kind: 'btn-primary', run: () => { stateName = 'check'; draw('list'); } }] });
    const [name, , from] = $$('.input', root); needs(root, 'Keep and check', () => name.value.trim() !== '' && from.value.trim() !== '' && $('.textarea', root).value.trim() !== ''); name.focus();
  }
  function misses() {
    ask({ title: 'What each check can miss', wide: true, body: `<dl class="sc-misses">${[
      ['Rules of the journal', 'Only what the set of rules says is checked. Sections and statements are looked for by their headings, and what they say is not read.'],
      ['Checklist', 'The agent can miss a passage, or suggest one that does not answer the item. An item is present only when you say so.'],
      ['Numbers', 'Numbers are read from the text by their usual form. A test, a mean or a percentage written in another way is not seen, and images are not read.'],
      ['References', 'Retractions are known up to the day they were last looked up, and only for works with a DOI. Copied words are looked for in the full texts of your library: eight or more together, in the same order.'],
      ['Claims', 'A claim is known by the values of it that the text shows. Sentences that look like a claim are found by a few words, in English and in Spanish.'],
      ['Reviewer panel', 'The last review that ended is shown, and the text may have changed after it.'],
    ].map(([t, d]) => `<div><dt>${t}</dt><dd>${d}</dd></div>`).join('')}</dl>`, actions: [{ label: 'Close', focus: true }] });
  }
  $('#again').addEventListener('click', () => { stateName = 'running'; draw(); setTimeout(() => { stateName = 'check'; draw('rules'); }, 1500); });
  popup($('#more'), () => [{ label: 'Rules to check against…', run: choose }, { label: 'Findings set aside', hint: '1', checked: asides, run: () => { asides = !asides; draw('numbers'); } }, '-', { label: 'Save the list as…' }, { label: 'Earlier checks', sub: [{ label: '12 December 2026, 16:02' }, { label: '3 December 2026, 11:40', run: () => { stateName = 'earlier'; draw('rules'); empty(); } }] }, '-', { label: 'What each check can miss', run: misses }], 'More for this check');
  const at = (name, open) => () => { stateName = name; draw(open); };
  const own = { check: () => {} }; [...S.map((s) => s[0]), 'statement'].forEach((id) => { own[id] = () => draw(id); });
  const on = (id, s, i, then) => () => { draw(id); pick(s, i); if (then) then(); };
  Object.assign(own, {
    finding: on('numbers', 2, 0), reference: on('references', 3, 0), claim: on('claims', 4, 1), reviewer: on('review', 5, 2), item: on('list', 1, 3), missing: on('list', 1, 2),
    aside: on('numbers', 2, 0, () => $('#aside').click()), asides: () => { asides = true; draw('numbers'); pick(2, S[2][3].length); }, point: on('list', 1, 2, point), 'not-apply': on('list', 1, 2, () => NOT_FOR.run()),
    confirmed: () => { done = true; draw('statement'); }, first: at('first'), running: at('running', 'rules'), 'not-run': at('not-run', 'rules'), changed: at('changed', 'rules'), earlier: at('earlier', 'rules'),
    choose, write: () => write(), 'write-list': writeList, misses, 'menu-rules': () => $('#set').click(), 'menu-more': () => $('#more').click(), agent: () => FilesDock('agent') });
  Files.states(own, () => { $$('.fx-ask').forEach((d) => d.remove()); Files.closeMenu(false); stateName = 'check'; done = asides = looking = false; draw('rules'); empty(); FilesDock('details'); });
})();
