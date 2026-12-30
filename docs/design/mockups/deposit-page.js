/* The package to deposit (deposit.html, ADR-0093). Loaded after analysis-place.js. What the person writes is kept as they write it. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const page = $('#dp-page');
  const icon = (id, cls = '') => `<svg class="i ${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
  const ROLES = ['Conceptualization', 'Data curation', 'Formal analysis', 'Funding acquisition', 'Investigation', 'Methodology', 'Project administration', 'Resources', 'Software', 'Supervision', 'Validation', 'Visualization', 'Writing – original draft', 'Writing – review & editing'];
  // The part, whether it goes, what it has, and its files: path, size, whether it goes, what to look at in it.
  const PARTS = [
    ['Data', true, '2 of 3 files, 41 KB', [['data/coupons.csv', '23 KB', true, ''], ['data/loads.csv', '18 KB', true, ''], ['data/operators.csv', '2 KB', false, 'has e-mail addresses']]],
    ['Code', true, '4 files, 96 KB', [['bootstrap.py', '2 KB', true, ''], ['clean_coupons.py', '3 KB', true, 'has a path that exists only on your computer'], ['fatigue-sn-fit.ipynb', '88 KB', true, ''], ['fit_sn.py', '3 KB', true, '']]],
    ['Kept results', true, '5 files, 210 KB', []],
    ['Environment', true, 'fatigue-fe, with the exact versions', null],
    ['Study plan', true, 'fixed on 3 November 2026', null],
    ['References', true, '14 references, 32 passages', [['Fatigue life of bonded composite joints under spectrum loading', '2 MB', false, 'belongs to who published it'], ['Load sequence effects in adhesive joints', '1 MB', false, 'anybody can read it: look at its licence'], ['Moisture and the fatigue of bonded joints', '1 MB', false, 'says that it has a Creative Commons licence: look at its terms']]],
    ['Manuscript', false, '6 files, 1 MB', []],
    ['Other files', false, '3 files, 5 MB', []],
  ];
  /* What is missing leads to its field, or to its file in the list. */
  const at = (id, words) => `<button class="cite" type="button" data-at="${id}">${words}</button>`;
  const inList = (part, path) => `<button class="cite" type="button" data-part="${part}" data-at="${path}" aria-label="See it: ${path}">See it</button>`;
  const LACKS = [
    ['It has no description.', at('dp-description', 'Write it')],
    ['It has no licence for the data, so nobody may use them again.', at('dp-data', 'Choose it')],
    ['bootstrap.py reads data/seeds.csv, and it does not go in.', inList('Data', 'data/seeds.csv')],
    ['clean_coupons.py has a path that exists only on your computer.', inList('Code', 'clean_coupons.py')],
    ['Interval of the slope was made with an earlier version of data/coupons.csv.', '<a class="cite" href="analysis-results.html" aria-label="See it: Interval of the slope">See it</a>'],
    ['2 of your 5 results did not come out the same the last time they ran.', '<a class="cite" href="analysis-results.html">See them</a>'],
  ];
  const PEOPLE = [['Eduardo Firvida', '0000-0002-1825-0097', ['Conceptualization', 'Formal analysis', 'Software', 'Writing – original draft']], ['Ana Marín', '', ['Investigation', 'Resources']]];
  const LICENCES = { data: ['Choose one', 'CC BY 4.0: others may use them if they cite you', 'CC0 1.0: others may use them with no conditions'], code: ['Choose one', 'MIT: others may use it and must keep your name', 'BSD 3-Clause: the same, and your name does not endorse theirs', 'Apache 2.0: the same as MIT, and it covers patents', 'GPL 3.0: what is made with it stays open'] };
  const base = { open: '', person: -1, way: 'open', put: '', making: false, made: '', lacks: LACKS, description: '', licence: 0, place: '', problem: '' };
  let state = base;

  const file = ([path, size, goes, says]) => `<li class="dp-row"><label><input type="checkbox" id="${path}"${goes ? ' checked' : ''}><span class="trunc" title="${path}">${path}</span></label>${says ? `<span class="dp-says">${icon('alert', 'i-sm')}${says}</span>` : ''}<span class="meta">${size}</span></li>`;
  const part = ([name, goes, meta, files]) => {
    const open = state.open === name;
    return `<li><div class="dp-row"><label><input type="checkbox"${goes ? ' checked' : ''}><span>${name}</span><span class="meta trunc">${meta}</span></label>${files ? `<button class="btn btn-sm btn-ghost" type="button" aria-expanded="${open}" data-open="${name}" aria-label="Files: ${name}">Files</button>` : ''}</div>${open ? `<ul class="dp-files" aria-label="${name}">${files.map(file).join('')}</ul>` : ''}</li>`;
  };
  const goesIn = () => `<section aria-label="What goes in"><h2>What goes in</h2><ul class="dp-rows">${PARTS.map(part).join('')}</ul><p class="field-help">An article of your library belongs to who published it: it stays out until you put it in.</p></section>`;
  const select = (id, label, options, chosen) => `<div><label class="field-label" for="${id}">${label}</label><select class="select" id="${id}">${options.map((one, at) => `<option${at === chosen ? ' selected' : ''}>${one}</option>`).join('')}</select></div>`;
  const about = () => `<section aria-label="What it is"><h2>What it is</h2><div class="dp-form">
      <div class="is-wide"><label class="field-label" for="dp-title">Title</label><input class="input" id="dp-title" value="Blade fatigue study"></div>
      <div class="is-wide"><label class="field-label" for="dp-description">Description</label><textarea class="textarea" id="dp-description" rows="3">${state.description}</textarea><p class="field-help">What somebody has to know to use it: what was measured, how, and what each file is.</p></div>
      ${select('dp-data', 'Licence of the data', LICENCES.data, state.licence)}${select('dp-code', 'Licence of the code', LICENCES.code, 1)}</div></section>`;
  const person = ([name, orcid, roles], at) => state.person === at
    ? `<li><div class="dp-form"><div><label class="field-label" for="dp-name">Name</label><input class="input" id="dp-name" value="${name}"></div><div><label class="field-label" for="dp-orcid">ORCID, if they have one</label><input class="input" id="dp-orcid" value="${orcid}" placeholder="0000-0000-0000-0000"></div>
        <fieldset class="dp-roles is-wide"><legend class="field-label">What they did</legend>${ROLES.map((role) => `<label><input type="checkbox"${roles.includes(role) ? ' checked' : ''}>${role}</label>`).join('')}</fieldset>
        <div class="dp-acts is-wide"><button class="btn btn-sm btn-ghost" type="button" data-person="-1">Remove</button><button class="btn btn-sm" type="button" data-person="-1">Done</button></div></div></li>`
    : `<li><div class="dp-row"><div class="grow"><p>${name}${orcid ? ` <span class="meta">${orcid}</span>` : ''}</p><p class="meta">${roles.join(', ')}</p></div><button class="btn btn-sm btn-ghost" type="button" data-person="${at}" aria-label="Change ${name}">Change</button></div></li>`;
  const people = () => `<section aria-label="Who did what"><h2>Who did what</h2><ul class="dp-rows">${PEOPLE.map(person).join('')}</ul>${state.person < 0 ? `<p class="dp-lacks"><button class="btn btn-sm" type="button">${icon('plus')}Add somebody</button></p>` : ''}</section>`;
  const WAYS = [['open', 'Anyone can get them'], ['request', 'They are given to who asks for them'], ['closed', 'They cannot be shared']];
  const text = (title, words, help) => `<div class="dp-text"><h3>${title}</h3>${words ? `<blockquote class="quote">${words}</blockquote>${state.put === title ? '<p class="meta" role="status">Suggested in main.tex, before the references. <a class="cite" href="files-manuscript.html">Open it</a></p>' : ''}<div class="card-actions"><button class="btn btn-sm" type="button" data-put="${title}" aria-label="Put in the manuscript: ${title}">Put in the manuscript</button><button class="btn btn-sm btn-ghost" type="button" aria-label="Copy: ${title}">Copy</button></div>` : `<p class="meta">${help}</p>`}</div>`;
  const says = () => {
    const open = state.way === 'open';
    const availability = open
      ? (state.place ? `The data, the code and the results of this study are openly available at ${state.place}. The data are under the licence Creative Commons Attribution 4.0 International. The code is under the licence MIT License.` : '')
      : state.reason ? `The data, the code and the results of this study are available from the authors on request. ${state.reason}` : '';
    return `<section aria-label="What the manuscript says"><h2>What the manuscript says</h2>
      <fieldset class="dp-ways"><legend class="field-label">The data and the code</legend>${WAYS.map(([id, label]) => `<label><input type="radio" name="way" value="${id}"${state.way === id ? ' checked' : ''}>${label}</label>`).join('')}</fieldset>
      ${open ? `<label class="field-label" for="dp-place">Where they are</label><input class="input" id="dp-place" value="${state.place}" placeholder="https://doi.org/…"><p class="field-help">The DOI that the repository gives you. Zenodo and others give one before you publish.</p>` : `<label class="field-label" for="dp-reason">Why</label><input class="input" id="dp-reason" value="${state.reason || ''}">`}
      ${text('Data availability', availability, open ? 'It is written when you say where they are.' : 'It is written when you say why.')}
      ${text('Author contributions', 'Eduardo Firvida: Conceptualization, Formal analysis, Software, Writing – original draft. Ana Marín: Investigation, Resources.')}</section>`;
  };
  function draw() {
    const made = state.made ? `<div class="notice dp-made">${icon('check')}<p>${state.made}</p><button class="btn btn-sm" type="button">${icon('folder-open')}Show the folder</button></div>` : '';
    const lacks = state.lacks.length ? `<section aria-label="Before you deposit it"><h2>Before you deposit it</h2><ul class="dp-lacks">${state.lacks.map(([words, link]) => `<li>${icon('alert')}<span>${words} ${link}</span></li>`).join('')}</ul></section>` : '';
    const button = state.making ? '<button class="btn btn-sm" type="button" data-go="">Stop</button>' : `<button class="btn btn-sm btn-primary" type="button" data-go="making">${state.made ? 'Make it again' : 'Make the package'}</button>`;
    page.innerHTML = `<header class="env-head"><div class="grow"><div class="env-title-row"><h1>Package to deposit</h1></div><p class="meta" role="status">${state.making ? 'Making it, 5 of 13 files. You can go on with your work.' : state.problem || 'One folder that a repository and other programs can read, and its .zip. You deposit it: nothing is sent from here.'}</p></div>${button}</header>
      <div class="dp-list">${made}${lacks}${goesIn()}${about()}${people()}${says()}</div>`;
  }
  const READY = { lacks: [], description: 'Fatigue tests of 48 bonded coupons in three batches, and the fit of their lives.', licence: 1, place: 'https://doi.org/10.5281/zenodo.1234567' };
  const STATES = {
    '': {}, files: { open: 'Data' }, articles: { open: 'References' }, person: { person: 0 }, put: { put: 'Author contributions' }, request: { way: 'request', reason: 'They have the names of the operators.' }, making: { making: true },
    made: { ...READY, made: 'Made today 11:52: 13 files, 352 KB.' }, changed: { ...READY, made: 'Made today 11:52: 13 files, 352 KB. Something of it has changed since.' },
    failed: { problem: 'It could not be made today 11:52. It does not fit on this disk: it needs 3.4 GB free.' },
  };
  function show(name) {
    if (name === 'empty') {
      page.innerHTML = '<header class="env-head"><div class="grow"><div class="env-title-row"><h1>Package to deposit</h1></div><p class="meta" role="status">Nothing to put in yet. When the project has data, a script or a notebook, you can make here the package that a repository keeps.</p></div></header>';
      return;
    }
    state = { ...base, ...(STATES[name] || {}) };
    draw();
    const at = { person: 'Who did what', put: 'What the manuscript says', request: 'What the manuscript says' }[name];
    if (at) $(`[aria-label="${at}"]`, page).scrollIntoView();
  }
  page.addEventListener('click', (event) => {
    const button = event.target.closest('[data-go],[data-open],[data-person],[data-put],[data-at]');
    if (!button) return;
    if ('at' in button.dataset) {
      const { at: id, part: name } = button.dataset;
      if (name) { state = { ...state, open: name }; draw(); }
      const field = document.getElementById(id); if (field) field.focus();
      return;
    }
    if ('go' in button.dataset) return show(button.dataset.go);
    if ('put' in button.dataset) state = { ...state, put: button.dataset.put };
    else if ('open' in button.dataset) state = { ...state, open: state.open === button.dataset.open ? '' : button.dataset.open };
    else state = { ...state, person: Number(button.dataset.person) };
    draw();
  });
  page.addEventListener('change', (event) => {
    if (event.target.name === 'way') { state = { ...state, way: event.target.value }; draw(); }
    if (event.target.id === 'dp-place') { state = { ...state, place: event.target.value }; draw(); }
    if (event.target.id === 'dp-reason') { state = { ...state, reason: event.target.value }; draw(); }
  });
  const fromHash = () => show(location.hash.slice(1));
  window.addEventListener('hashchange', fromHash);
  fromHash();
})();
