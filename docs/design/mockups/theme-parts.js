/* Themes: the sample taxonomy and the parts that taxonomy.html and taxonomy-theme.html share (ADR-0040).
   Needs shared-ui.js, vocabulary-ui.js, keyword-picker.js, theme-editor.js, vocabulary-fixture.js, reference-modal.js.
   Styles: vocabulary.css. Mockup only: nothing is saved.
     ThemeParts.themes                      the nine themes of the library, in the order of the tree (mutable).
     ThemeParts.refs(theme)                 its references: [{ cite, title, state: 'proposed' | 'confirmed', how }].
     ThemeParts.log                         the history of the whole taxonomy, newest first.
     ThemeParts.references(host, theme, { state, limit, readOnly, onChange })
                                            a list of references with Confirm and Move… on each row (hover, focus or the first one).
     ThemeParts.edit / add / move / remove  the dialogs; each takes (theme or reference, from, done) and gives an Undo.
     ThemeParts.ask(from)                   the agent suggests themes; they wait in the review queue. */
(() => {
  const {icon, esc, plural, say, dialog} = VocabularyUI, fixture = VocabularyFixture;
  const T = (name, parent, confirmed, proposed, problems, project, cited = '', extra = {}) => ({ name, parent, confirmed, proposed, problems, project, cited, excludes: [], includes: [], log: [['2026-08-20', 'Theme created']], definition: '', ...extra,
    ...(({ definition, includes }) => ({ definition: extra.definition || definition, includes: extra.includes || includes }))(fixture.themes.find(t => t.name === name) || { definition: '', includes: [] }) });
  /* problems: open problems recorded in the theme; null when nobody has looked for them. */
  const themes = [
    T('Fatigue models', null, 4, 3, null, true),
    T('S–N and stress-life', 'Fatigue models', 12, 7, 2, true),
    T('Damage accumulation', 'Fatigue models', 9, 6, 3, false, 'note spectrum-loading-hypotheses'),
    T('Cohesive zone models', 'Fatigue models', 15, 9, 4, true),
    T('Loading and spectra', null, 3, 2, null, false),
    T('Variable-amplitude loading', 'Loading and spectra', 11, 8, 6, true, '', {
      definition: 'Fatigue under loads whose amplitude, mean or order changes during the test or in service: block, spectrum and random loading, and the effect of load order on damage.',
      excludes: ['constant amplitude', 'thermal cycling'],
      log: [['2026-10-20', 'Excludes thermal cycling'], ['2026-10-02', 'Definition shortened'], ['2026-09-18', 'Includes load sequence effects'], ['2026-09-11', 'Includes rainflow counting'], ['2026-09-04', 'Moved under Loading and spectra'], ['2026-08-20', 'Excludes constant amplitude'], ['2026-08-12', 'Theme created']] }),
    T('Environment and ageing', null, 7, 4, 1, false),
    T('Validation and test methods', null, 9, 5, 0, false),
    T('Fracture toughness', null, 0, 0, null, false, '', { definition: 'Measured resistance of bonded joints and laminates to crack initiation and growth.' }),
  ];
  const log = [
    ['2026-10-20', '<b>Cohesive zone models</b> added under Fatigue models'],
    ['2026-10-20', '<b>Variable-amplitude loading</b> excludes thermal cycling'],
    ['2026-09-18', '<b>Damage accumulation</b> includes stiffness degradation'],
    ['2026-08-12', '<b>Variable-amplitude loading</b> added under Loading and spectra'],
  ];
  const FIXED = ['None of the themes', 'Another subject', 'Unclear'];
  const today = '2026-12-23', vocabulary = () => fixture.entries().map(row => ({ form: row.name, count: row.count, term: row.kind === 'term' }));

  function refs(theme) {
    if (!theme.list) theme.list = Array.from({ length: theme.confirmed + theme.proposed }, (_, i) => ({ ...fixture.documentAt(i), state: i < theme.proposed ? 'proposed' : 'confirmed',
      how: i < theme.proposed ? 'has “' + (theme.includes[i % (theme.includes.length || 1)] || '') + '”' : 'confirmed by you' }));
    return theme.list;
  }
  const recount = theme => { theme.proposed = refs(theme).filter(r => r.state === 'proposed').length; theme.confirmed = theme.list.length - theme.proposed; };
  let modal;
  const openRef = button => (modal = modal || ReferenceModal.mount({})).open(button);

  function references(host, theme, { state, limit = 5, readOnly = false, onChange = () => {} } = {}) {
    let all = false;
    const list = () => refs(theme).filter(r => !state || r.state === state);
    function paint() {
      const items = list(), shown = all ? items : items.slice(0, limit);
      host.innerHTML = '<ul class="as-list">' + shown.map((r, i) => '<li class="as-row' + (i === 0 ? ' is-first' : '') + '" data-i="' + refs(theme).indexOf(r) + '"><div class="as-main"><button class="as-title" type="button" aria-haspopup="dialog">' + esc(r.title) + '</button><span class="meta">' + r.cite + ' · ' + esc(r.how) + '</span></div>'
        + (readOnly ? '</li>' : '<div class="as-actions">' + (r.state === 'proposed' ? '<button class="btn btn-sm" type="button" data-do="confirm" aria-label="Confirm ' + esc(r.title) + '">' + icon('check') + 'Confirm</button>' : '') + '<button class="btn btn-sm btn-ghost" type="button" data-do="move" aria-haspopup="dialog" aria-label="Move… ' + esc(r.title) + '">Move…</button></div></li>')).join('') + '</ul>'
        + (items.length ? '' : '<p class="ref-line">' + (state === 'proposed' ? 'None to confirm.' : 'None yet.') + '</p>')
        + (items.length > limit ? '<button class="btn btn-ghost btn-sm abstract-more" type="button" data-do="all" aria-expanded="' + all + '">' + (all ? 'Show fewer' : 'Show all ' + items.length) + icon('chevron-down', 'i i-sm') + '</button>' : '')
        + (state === 'proposed' && items.length > 1 && !readOnly ? '<button class="btn btn-ghost btn-sm" type="button" data-do="confirm-all">' + icon('check') + 'Confirm all ' + items.length + '</button>' : '');
    }
    const changed = () => { recount(theme); paint(); onChange(); };
    host.onclick = event => {
      const button = event.target.closest('button'), row = event.target.closest('.as-row'), r = row && refs(theme)[row.dataset.i];
      if (!button) return;
      if (button.dataset.do === 'all') { all = !all; paint(); host.querySelector('[data-do="all"]').focus(); return; }
      if (button.classList.contains('as-title')) return openRef(button);
      if (button.dataset.do === 'move') return move(r, theme, button, changed);
      if (button.dataset.do === 'confirm-all') { const some = list(), was = some.map(x => x.how); some.forEach(x => { x.state = 'confirmed'; x.how = 'confirmed by you'; }); changed(); say(some.length + ' references confirmed in ' + esc(theme.name), () => { some.forEach((x, i) => { x.state = 'proposed'; x.how = was[i]; }); changed(); }); return; }
      const how = r.how; r.state = 'confirmed'; r.how = 'confirmed by you'; changed();
      say('Confirmed in ' + esc(theme.name) + ': ' + esc(r.title), () => { r.state = 'proposed'; r.how = how; changed(); });
      const next = host.querySelector('[data-do="confirm"]'); if (next) next.focus();
    };
    paint();
    return { paint };
  }

  let mover, adder, remover, asker, picker;
  function move(r, theme, from, done) {
    mover = mover || dialog({ title: 'Move to another theme', ok: 'Move', note: ' ', body: '<div class="dialog-field"><label class="field-label" for="tp-to">Theme</label><select class="select" id="tp-to"></select></div>',
      onOpen: (root, data) => {
        root.data = data; root.querySelector('.dialog-note').textContent = data.r.title + ', ' + data.r.cite + '. It becomes confirmed there.';
        root.querySelector('select').innerHTML = '<optgroup label="Themes">' + themes.filter(t => t !== data.theme).map(t => '<option>' + t.name + '</option>').join('') + '</optgroup><optgroup label="Not in a theme">' + FIXED.map(n => '<option>' + n + '</option>').join('') + '</optgroup>';
      },
      onOk: root => {
        const { r: ref, theme: old, done: after } = root.data, to = themes.find(t => t.name === root.querySelector('select').value), name = root.querySelector('select').value, at = refs(old).indexOf(ref), was = { state: ref.state, how: ref.how };
        old.list.splice(at, 1); Object.assign(ref, { state: 'confirmed', how: 'moved by you' }); if (to) { refs(to).push(ref); recount(to); } after();
        say('Moved to ' + name + ': ' + esc(ref.title), () => { if (to) { to.list.pop(); recount(to); } Object.assign(ref, was); old.list.splice(at, 0, ref); after(); });
      } });
    mover(from, { r, theme, done });
  }
  function add(theme, from, done) {
    adder = adder || dialog({ title: 'Add references', ok: 'Add', note: ' ', body: '<div class="th-picker" id="tp-picker"></div>',
      onOpen: (root, data) => {
        root.data = data; root.querySelector('.dialog-note').textContent = 'To ' + data.theme.name + '. They become confirmed.';
        const ok = root.querySelector('[type="submit"]'), here = refs(data.theme).filter(r => r.state === 'confirmed').map(r => r.title); ok.disabled = true; ok.textContent = 'Add';
        picker = KeywordPicker.mount(root.querySelector('#tp-picker'), { label: 'References of the library', items: Array.from({ length: 30 }, (_, i) => ({ form: fixture.titleAt(i), count: fixture.documentAt(i).cite })), chosen: [], takenBy: form => here.includes(form) ? 'here' : undefined, takenText: () => 'Already here',
          filterLabel: 'Filter references', noMatch: 'No reference matches.', empty: 'Pick the references to add.', onChange: chosen => { ok.disabled = !chosen.length; ok.textContent = chosen.length ? 'Add ' + chosen.length : 'Add'; } });
      },
      onOk: root => {
        const { theme: t, done: after } = root.data, chosen = picker.value(), before = refs(t).slice(), old = t.log.slice();
        t.list = before.filter(r => !chosen.includes(r.title)).concat(chosen.map(title => ({ title, cite: fixture.documentAt(Array.from({ length: 30 }, (_, i) => fixture.titleAt(i)).indexOf(title)).cite, state: 'confirmed', how: 'added by you' })));
        t.log = [[today, 'Added ' + plural(chosen.length, 'reference') + ' by hand'], ...t.log]; recount(t); after();
        say(plural(chosen.length, 'reference') + ' added to ' + esc(t.name) + '.', () => { t.list = before; t.log = old; recount(t); after(); });
      } });
    adder(from, { theme, done });
  }
  function edit(theme, done) {
    const next = theme || { name: '', parent: null, definition: '', includes: [], excludes: [] };
    ThemeEditor.open({ title: theme ? 'Edit theme' : 'New theme', name: next.name, parent: next.parent, definition: next.definition, includes: next.includes, excludes: next.excludes, themes: themes.map(t => t.name), vocabulary: vocabulary(),
      onSave: value => {
        if (theme) { Object.assign(theme, value); theme.log = [[today, 'Edited'], ...theme.log]; log.unshift([today, '<b>' + esc(theme.name) + '</b> edited']); done(theme); return; }
        const made = { ...value, name: value.name || 'New theme', confirmed: 0, proposed: 0, problems: null, project: false, cited: '', list: [], log: [[today, 'Theme created']] };
        const parentAt = themes.findIndex(t => t.name === made.parent); themes.splice(parentAt < 0 ? themes.length : parentAt + 1, 0, made); log.unshift([today, '<b>' + esc(made.name) + '</b> added']); done(made);
      } });
  }
  function remove(theme, from, done) {
    remover = remover || dialog({ title: 'Delete this theme?', ok: 'Delete theme', danger: true, body: '<ul class="dialog-list"></ul>',
      onOpen: (root, data) => {
        root.data = data; const t = data.theme, below = themes.filter(x => x.parent === t.name).length;
        root.querySelector('.dialog-title').textContent = 'Delete ' + t.name + '?';
        root.querySelector('.dialog-list').innerHTML = (t.confirmed ? '<li>' + icon('user') + t.confirmed + ' confirmed references go to Not sorted yet</li>' : '') + (t.proposed ? '<li>' + icon('sparkle') + t.proposed + ' suggestions are withdrawn</li>' : '') + (below ? '<li>' + icon('list-tree') + plural(below, 'theme') + ' below it moves to the top level</li>' : '')
          + (t.problems ? '<li>' + icon('help-circle') + plural(t.problems, 'open problem') + ' stay in the library, without a theme</li>' : '') || '<li>' + icon('info') + 'It has no references; nothing else changes</li>';
      },
      onOk: root => {
        const { theme: t, done: after } = root.data, at = themes.indexOf(t), below = themes.filter(x => x.parent === t.name);
        themes.splice(at, 1); below.forEach(x => { x.parent = null; }); log.unshift([today, '<b>' + esc(t.name) + '</b> deleted']); after();
        say(esc(t.name) + ' deleted.', () => { themes.splice(at, 0, t); below.forEach(x => { x.parent = t.name; }); log.shift(); after(); });
      } });
    remover(from, { theme, done });
  }
  const ask = from => (asker = asker || dialog({ title: 'Suggest themes', ok: 'Start', note: 'The agent looks for groups of references that no theme covers. Its suggestions wait in the review queue until you accept them.',
    body: '<div class="choices" role="radiogroup" aria-label="Which references">' + VocabularyUI.choice('scope', 'left', '95 references without a theme', '63 not sorted yet and 32 not looked at.', true) + VocabularyUI.choice('scope', 'all', 'All 214 references', 'It can also suggest to split a large theme.') + '</div>',
    onOk: () => say('The agent is reading your keywords and a sample of references. Its themes will wait in the <a href="keyword-review.html">review queue</a>.') }))(from);

  window.ThemeParts = { themes, refs, log, references, edit, add, move, remove, ask, openRef };
})();
