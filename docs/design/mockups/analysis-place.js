/* Analysis (ADR-0073): ONE source for what a script, a notebook and the environments page share.
   Loaded at the end of <body>, after shared-ui.js and menu.js. A page writes
     <body data-kind="script|notebook|environments" data-state="...">
     <aside class="sidepanel" data-part="files" data-open="fit_sn.py"></aside>
     <div data-part="variables"></div> <div data-part="jobs"></div> <div data-part="agent"></div>
     <div data-part="env-form" data-for="first|new"></div>
     <button data-menu="where">…</button>
   and this file fills the parts, opens the menus (from a button or with the right button of the mouse) and the dialogs.
   A state is opened by its control and by the address: notebook.html#restart. data-state is the state a page opens in. */
(() => {
  const body = document.body, kind = body.dataset.kind;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const isScript = kind === 'script';

  /* ---------- Icons this file draws and the page may not have ---------- */
  const ICONS = {
    'alert': '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17.2v.1"/>',
    'arrow-down': '<path d="M12 5v14M6 13l6 6 6-6"/>',
    'arrow-left': '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    'arrow-up': '<path d="M12 19V5M6 11l6-6 6 6"/>',
    'book-open': '<path d="M12 6.5C10.5 5 8 4.5 3.5 4.5v14c4.500 0 7 .5 8.500 2 1.500-1.500 4-2 8.500-2v-14c-4.500 0-7 .5-8.500 2z"/><path d="M12 6.500v14"/>',
    'box': '<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
    'check': '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    'chevron-down': '<path d="M6 9l6 6 6-6"/>',
    'chevron-right': '<path d="M9 6l6 6-6 6"/>',
    'clock': '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>',
    'comment': '<path d="M4 5h16v11H10l-4 4v-4H4z"/>',
    'copy': '<rect x="8.500" y="8.500" width="11.500" height="11.500" rx="2"/><path d="M15.500 8.500V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.500a2 2 0 0 0 2 2h2.500"/>',
    'corner-down': '<path d="M5 5v6a4 4 0 0 0 4 4h10M15 11l4 4-4 4"/>',
    'download': '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M4 17v1a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1"/>',
    'external': '<path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
    'eye-off': '<path d="M4 4l16 16M9.900 5.800A9.500 9.500 0 0 1 12 5.500c6 0 9.500 6.500 9.500 6.500a17 17 0 0 1-3 3.800M6.200 7.600A16.500 16.500 0 0 0 2.500 12S6 18.500 12 18.500a9.400 9.400 0 0 0 4-.9"/>',
    'file-code': '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M10 12l-2 2.500 2 2.500M14 12l2 2.500-2 2.500"/>',
    'file': '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
    'folder': '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.500h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    'folder-open': '<path d="M3 18V6a1.5 1.5 0 0 1 1.5-1.500H9l2 2.500h6.500A1.500 1.500 0 0 1 19 8.500V10"/><path d="M3.200 18.600l2.100-7.400a1.600 1.600 0 0 1 1.500-1.200H21a.8.8 0 0 1 .8 1l-2 7.200a1.600 1.600 0 0 1-1.500 1.200H4.200"/>',
    'help-circle': '<circle cx="12" cy="12" r="8.500"/><path d="M9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.7.300-1 .8-1 1.700M12 16.500v.1"/>',
    'history': '<path d="M4 12a8 8 0 1 0 2.500-5.800L4 8.500M4 4v4.500h4.500M12 8v4l3 2"/>',
    'info': '<circle cx="12" cy="12" r="8.500"/><path d="M12 11v5M12 8v.1"/>',
    'list-checks': '<path d="M10.5 6H21M10.5 12H21M10.5 18H21M3 6l1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/>',
    'monitor': '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M8.5 20h7M12 16.5V20"/>',
    'more': '<circle cx="6" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="18" cy="12" r="1"/>',
    'notebook': '<rect x="5" y="3.500" width="14" height="17" rx="2"/><path d="M8.500 3.500v17M11.500 8h4.500M11.500 11.500h4.500"/>',
    'pencil': '<path d="M4 20l1-4.500L16 4.500l3.500 3.500L8.500 19z"/>',
    'pin': '<path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7"/>',
    'play': '<path d="M7 4.500l12 7.500-12 7.500z"/>',
    'plus': '<path d="M12 5v14M5 12h14"/>',
    'refresh': '<path d="M20 11a8 8 0 0 0-14.500-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14.500 4l1.500-2M20 20v-5h-5"/>',
    'search': '<circle cx="11" cy="11" r="6.500"/><path d="M16 16l4.500 4.500"/>',
    'sliders': '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.2"/><circle cx="8" cy="17" r="2.2"/>',
    'sparkle': '<path d="M11 3l1.9 5.6L18.5 10.5l-5.6 1.9L11 18l-1.9-5.6L3.5 10.5l5.6-1.9z"/><path d="M19 15.5v4M17 17.5h4"/>',
    'square': '<rect x="7" y="7" width="10" height="10" rx="1"/>',
    'table': '<rect x="3.500" y="5" width="17" height="14" rx="2"/><path d="M3.500 10h17M9 10v9"/>',
    'trash': '<path d="M5 7h14M9.500 7V4.500h5V7M7 7l1 13h8l1-13M10.500 10.500v6M13.500 10.500v6"/>',
    'type': '<path d="M5 6.500V5h14v1.500M12 5v14M9.500 19h5"/>',
    'x': '<path d="M6 6l12 12M18 6L6 18"/>',
  };
  const missing = Object.keys(ICONS).filter((id) => !document.getElementById('i-' + id));
  body.insertAdjacentHTML('afterbegin', '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">' + missing.map((id) => `<symbol id="i-${id}" viewBox="0 0 24 24">${ICONS[id]}</symbol>`).join('') + '</svg>');
  const icon = (id, cls = '') => `<svg class="i ${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const fold = (label, meta, inner, open = false) => `<details class="ref-fold"${open ? ' open' : ''}><summary>${icon('chevron-right', 'i-sm twisty')}<span class="label">${label}</span><span class="meta">${meta}</span></summary>${inner}</details>`;

  document.querySelectorAll('[role=tablist][aria-label="Open files"]').forEach(FileIcons.tabs);

  /* ---------- Side panel: scripts and notebooks ---------- */
  const files = $('[data-part="files"]');
  if (files) {
    const row = (name, ico, href, extra = '') => `<li><a class="tree-row" href="${href}"${name === files.dataset.open ? ' aria-current="page"' : ''}>${FileIcons.file(ico === 'notebook' ? `${name}.ipynb` : name)}<span class="label">${name}</span>${extra}</a></li>`;
    const waits = `<span class="trail"><span class="ico-box" title="The agent wrote a cell that has not run">${icon('sparkle', 'i-sm ico-agent')}</span></span>`;
    files.innerHTML = `<div class="panel-head"><h2 class="panel-title">Analysis</h2><button class="btn btn-ghost btn-icon btn-sm" type="button" data-menu="new" aria-label="New" title="New">${icon('plus')}</button></div>
      <button class="an-place" type="button" data-menu="place">${icon('folder')}<span class="label">This project</span>${icon('chevron-down', 'i-sm')}</button>
      <div class="panel-body">
        <div class="panel-section"><div class="section-label">Scripts</div><ul class="tree" aria-label="Scripts">${row('fit_sn.py', 'file-code', 'analysis.html')}${row('clean_coupons.py', 'file-code', '#')}${row('bootstrap.py', 'file-code', '#')}</ul></div>
        <div class="panel-section"><div class="section-label">Notebooks</div><ul class="tree" aria-label="Notebooks">${files.dataset.open === 'Untitled' ? row('Untitled', 'notebook', '#') : ''}${row('fatigue-sn-fit', 'notebook', 'notebook.html', files.dataset.waits ? waits : '')}${row('coupon-cleaning', 'notebook', '#')}${row('fractography', 'notebook', '#')}${row('mesh-convergence', 'notebook', '#')}</ul></div>
        <div class="panel-section"><div class="section-label">Kept results</div><ul class="tree" aria-label="Kept results"><li><a class="tree-row" href="analysis-results.html"${files.dataset.open === 'results' ? ' aria-current="page"' : ''}>${icon('refresh')}<span class="label">Run again and compare</span></a></li><li><a class="tree-row" href="deposit.html"${files.dataset.open === 'deposit' ? ' aria-current="page"' : ''}>${icon('folder-open')}<span class="label">Package to deposit</span></a></li></ul></div>
      </div>`;
  }

  /* ---------- Dock: variables, jobs, agent ---------- */
  const VARS = [
    ['ax', 'Axes', '1 plot', 'matplotlib'],
    ['b', 'float64', '-0.0878', '8 B'], ['coupons', 'DataFrame', '48 × 7', '23.1 KiB'], ['logA', 'float64', '2.1002', '8 B'],
    ['logN', 'Series', '46', '0.4 KiB'], ['n', 'ndarray', '(50,)', '0.4 KiB'], ['r2', 'float64', '0.8832', '8 B'], ['valid', 'DataFrame', '46 × 7', '22.1 KiB'],
  ].filter((v) => !isScript || !['ax', 'logN'].includes(v[0]));
  const vars = $('[data-part="variables"]');
  if (vars) {
    vars.innerHTML = `<div class="an-h${vars.dataset.first ? '' : ' an-vars'}"><h2 class="section-label">Variables</h2><span class="grow"></span><button class="btn btn-ghost btn-icon btn-sm" type="button" id="var-find" aria-expanded="false" aria-controls="var-box" aria-label="Search variables" title="Search variables">${icon('search')}</button></div>
      <div class="field an-find" id="var-box" hidden>${icon('search')}<label class="sr-only" for="var-q">Search variables</label><input class="input" id="var-q" type="search" placeholder="Name or type"></div>
      <table class="table" aria-label="Variables"><colgroup><col><col style="width:96px"><col style="width:110px"></colgroup><thead><tr><th scope="col">Name</th><th scope="col">Type</th><th scope="col" class="r">Value</th></tr></thead><tbody>${VARS.map((v) => `<tr tabindex="0" aria-selected="false" data-var="${v[0]}"><td class="mono">${v[0]}</td><td>${v[1]}</td><td class="r mono trunc">${v[2]}</td></tr>`).join('')}</tbody></table>
      <p class="meta an-none" hidden></p><section class="var-detail" aria-label="The selected variable" hidden></section>`;
    const table = $('table', vars), none = $('.an-none', vars), detail = $('.var-detail', vars), q = $('#var-q'), box = $('#var-box'), find = $('#var-find');
    const show = (name) => {
      $$('[data-var]', vars).forEach((r) => r.setAttribute('aria-selected', String(r.dataset.var === name)));
      const v = VARS.find((x) => x[0] === name), frame = v[1] === 'DataFrame';
      detail.hidden = false;
      detail.innerHTML = `<div class="dock-sec-head"><h3 class="mono">${v[0]}</h3><span class="meta">${frame ? v[2].replace(' × ', ' rows, ') + ' columns, ' : ''}${v[3]}</span></div>` + (frame
        ? `<table class="out-table" aria-label="First rows of ${v[0]}"><thead><tr><th scope="col"><span class="sr-only">Row</span></th><th scope="col">coupon_id</th><th scope="col" class="r">cycles</th><th scope="col" class="r">stress</th></tr></thead><tbody><tr><th scope="row">0</th><td>BJ-B1-01</td><td class="r">523400</td><td class="r">38.0</td></tr><tr><th scope="row">1</th><td>BJ-B1-02</td><td class="r">154300</td><td class="r">44.0</td></tr><tr><th scope="row">2</th><td>BJ-B1-03</td><td class="r">4870</td><td class="r">60.0</td></tr></tbody></table><p class="meta">The first rows only.</p>`
        : `<pre class="out-text">${esc(v[2])}</pre>`);
    };
    table.addEventListener('click', (e) => { const r = e.target.closest('[data-var]'); if (r) show(r.dataset.var); });
    table.addEventListener('keydown', (e) => {
      const r = e.target.closest('[data-var]'); if (!r) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(r.dataset.var); }
      const to = e.key === 'ArrowDown' ? r.nextElementSibling : e.key === 'ArrowUp' ? r.previousElementSibling : null;
      if (to) { e.preventDefault(); to.focus(); }
    });
    find.addEventListener('click', () => { box.hidden = !box.hidden; find.setAttribute('aria-expanded', String(!box.hidden)); if (!box.hidden) q.focus(); else { q.value = ''; q.dispatchEvent(new Event('input')); } });
    q.addEventListener('input', () => {
      let n = 0;
      $$('[data-var]', vars).forEach((r) => { r.hidden = !r.textContent.toLowerCase().includes(q.value.trim().toLowerCase()); if (!r.hidden) n += 1; });
      table.hidden = n === 0; none.hidden = n > 0; none.textContent = `No variable matches “${q.value}”.`;
    });
    vars.empty = (text) => { table.hidden = true; find.hidden = true; detail.hidden = true; none.hidden = false; none.textContent = text; };
    vars.show = show;
  }

  const jobs = $('[data-part="jobs"]');
  const drawJobs = (far = false) => {
    if (!jobs) return;
    const printed = (used, text) => fold('What it printed', used, `<pre class="out-text">${text}</pre>`);
    const files = `<button class="btn btn-sm" type="button" aria-haspopup="menu" aria-expanded="false">${icon('folder-open')}Open its files</button>`;
    const forget = '<button class="btn btn-sm btn-ghost" type="button">Take out of the list</button>';
    const title = `Jobs of this ${isScript ? 'script' : 'notebook'}`;
    jobs.innerHTML = `<section aria-label="${title}"><div class="an-h an-vars"><h2 class="section-label">${title}</h2></div>${far ? `
      <article class="job"><div class="job-head"><span class="job-name">Fatigue sweep, all batches</span><span class="job-state">${icon('clock')}running</span></div><p class="meta tnum">On <a class="cite" href="computers.html">campus-cluster</a>. Started today 12:08. It stops at 16:08 at the latest, in 2 h 48 min.</p>
        <div class="card-actions"><button class="btn btn-sm" type="button">Stop the job…</button></div>${printed('', 'B1: 46 coupons')}</article>` : ''}
      <article class="job"><div class="job-head"><span class="job-name">Bootstrap of the interval</span><span class="job-state">${icon('clock')}running</span></div><p class="meta tnum">Started 13:12. It stops at 14:40 at the latest, in 38 min.</p>
        <div class="card-actions"><button class="btn btn-sm" type="button">Stop the job</button></div>${printed('', 'resample 412 of 1000')}</article>
      <article class="job"><div class="job-head"><span class="job-name">Fatigue sweep, B1 to B3</span><span class="job-state is-ok">${icon('check')}finished</span></div><p class="meta tnum">2 h 14 min, 3 files, 2.4 MB</p>
        <div class="card-actions">${files}${forget}</div>${printed('2 h 9 min of processor, 1.2 GB', 'B1: 46 coupons\nB2: 44 coupons\nB3: 45 coupons')}</article>
      <article class="job"><div class="job-head"><span class="job-name">Mesh of the scarf joint</span><span class="job-state is-fail">${icon('alert')}stopped</span></div><p class="meta tnum">It reached its limit of 2 h. What it had written is kept.</p>
        <div class="card-actions">${files}${forget}</div>${printed('1 h 58 min of processor, 3.1 GB', 'level 1: 12 400 elements\nlevel 2: 48 900 elements')}</article></section>`;
  };

  const agent = $('[data-part="agent"]');
  const about = isScript ? 'Lines 10 to 15 of fit_sn.py' : kind === 'environments' ? 'The environment fatigue-fe' : kind === 'computers' ? 'The computer campus-cluster' : kind === 'results' ? 'The last run of everything' : kind === 'deposit' ? 'The package to deposit' : 'Cell 2 of fatigue-sn-fit';
  const talk = isScript
    ? ['What does line 13 do?', '<p>It fits a straight line to log S against log N. The slope is <code>b</code> and the other number is the logarithm of <code>A</code>, so the curve is S = A · N^b.</p>']
    : kind === 'environments'
      ? ['Can this environment read .msh files?', '<p>Not yet. The package <code>meshio</code> reads them and works with Python 3.12. I put it in <b>Review</b> as a suggestion.</p>']
      : kind === 'results'
      ? ['Why is the interval of the slope different?', '<p>The interval comes from 1000 random resamples, and <a class="cite" href="analysis.html">bootstrap.py</a> does not set a seed, so each run draws others. With <code>default_rng(7)</code> it would come out the same every time.</p>']
      : kind === 'computers'
      ? ['Why does the bootstrap wait?', '<p>The queue <b>cpu</b> gives turn by priority, and other jobs go first. Your account has 1 of 4 places taken there, so it is not your limit. The queue <b>short</b> is free, but a job there may take 20 minutes at most.</p>']
      : kind === 'deposit'
      ? ['What does my package lack?', '<p>A description, a licence for the data, and the file <code>data/seeds.csv</code>: <a class="cite" href="analysis.html">bootstrap.py</a> reads it and it does not go in.</p>']
      : window.AnalysisFar
      ? ['What does cell 2 do?', '<p>It leaves out the two tests that were aborted, fits a straight line to log S against log N, and draws it over the coupons.</p>']
      : ['How sure is the slope b?', '<p>The fit gives b = −0.088 but no interval. I wrote <a class="cite" href="#cell-4">cell 4</a>, which resamples the 46 coupons 1000 times and gives one. It has not run.</p>'];
  const remember = (id, what) => `<div class="ask-row"><label class="ask-remember"><input type="checkbox" id="${id}-r"><span>Don’t ask again to ${what} cells</span></label><select class="select" id="${id}-w" aria-label="Where the answer is remembered" hidden><option>in this notebook</option><option>in this project</option><option>everywhere</option></select></div>`;
  const ASK = {
    ask: ['Run cell 4 of fatigue-sn-fit?', 'It runs in fatigue-fe, with your own permissions.', `<div class="diff" role="group" aria-label="The code that would run"><span class="c"># 1000 resamples of the 46 valid coupons</span>\nx, y = logN.to_numpy(), logS.to_numpy()\nidx = np.random.default_rng(7).integers(0, len(x), (1000, len(x)))\nslopes = [np.polyfit(x[i], y[i], 1)[0] for i in idx]\nnp.percentile(slopes, [2.5, 97.5]).round(3)</div>`, 'run', 'Allowed. Cell 4 is running.'],
    'ask-edit': ['Change cell 4 of fatigue-sn-fit?', 'Two lines change. The cell does not run.', `<div class="diff" role="group" aria-label="The change"><span class="gutter" aria-hidden="true">−</span># <del class="tc by-agent">1000</del> resamples of the 46 valid coupons\n<span class="gutter" aria-hidden="true">+</span># <ins class="tc by-agent">2000</ins> resamples of the 46 valid coupons\n<span class="gutter" aria-hidden="true">−</span>idx = np.random.default_rng(7).integers(0, len(x), (<del class="tc by-agent">1000</del>, len(x)))\n<span class="gutter" aria-hidden="true">+</span>idx = np.random.default_rng(7).integers(0, len(x), (<ins class="tc by-agent">2000</ins>, len(x)))</div>`, 'change', 'Allowed. Cell 4 has changed; undo it with Z.'],
  };
  if (isScript) {
    ASK.ask = ['Run fit_sn.py?', 'It runs in the console, in fatigue-fe, with your own permissions.', '<div class="diff" role="group" aria-label="What would run">fit_sn.py, 21 lines</div>', 'run', 'Allowed. fit_sn.py is running.'];
    ASK['ask-edit'] = ['Change line 13 of fit_sn.py?', 'One line changes. Nothing runs.', '<div class="diff" role="group" aria-label="The change"><span class="gutter" aria-hidden="true">−</span>b, logA = np.polyfit(logN, logS, 1)\n<span class="gutter" aria-hidden="true">+</span><ins class="tc by-agent">(b, logA), cov = np.polyfit(logN, logS, 1, cov=True)</ins></div>', 'change', 'Allowed. Line 13 has changed; undo it with Ctrl+Z.'];
    // The agent wrote a script to answer: it is not in the project, so its lines are shown, and one answer adds it and runs it.
    ASK['ask-new'] = ['Add interval.py and run it?', 'It runs in the console, in fatigue-fe, with your own permissions.', '<div class="diff" role="group" aria-label="The code that would run">import numpy as np\nimport pandas as pd\n\ncoupons = pd.read_csv("data/coupons.csv")\nprint(np.log10(coupons["cycles"]).describe())</div>', 'run', 'Allowed. interval.py is running.'];
    // The file was saved while the person was answering: the question comes again, about the file as it is now.
    ASK['ask-moved'] = [...ASK['ask-edit']];
    ASK['ask-moved'][2] = `<p class="gap">${icon('alert')}<span>The file changed since you were asked. This is how it is now.</span></p>${ASK['ask-edit'][2]}`;
  }
  // In a folder of another computer it is asked about each time: no answer is kept.
  if (window.AnalysisFar) ASK['far-ask'] = isScript
    ? ['Change line 13 of fit_sn.py on campus-cluster?', 'scripts/fit_sn.py, in /home/blades/scarf-joint. One line changes. Nothing runs.', ASK['ask-edit'][2], 'change', ASK['ask-edit'][4]]
    : ['Run cell 2 of fatigue-sn-fit on campus-cluster?', 'fatigue-sn-fit.ipynb, in /home/blades/scarf-joint. It runs with your account there, and nothing closes it off.', '<div class="diff" role="group" aria-label="The code that would run">valid = coupons[coupons["cycles"] &gt; 0]   <span class="c"># drops the 2 aborted tests</span>\nlogN = np.log10(valid["cycles"])\nlogS = np.log10(valid["stress_max_mpa"])\nb, logA = np.polyfit(logN, logS, 1)</div>', 'run', 'Allowed. Cell 2 is running.'];
  const drawAgent = (ask) => {
    if (!agent) return;
    const card = ask && ASK[ask];
    agent.innerHTML = `<div class="dock-scroll" tabindex="0" role="region" aria-label="Conversation with the agent">
        <div class="msg msg-user"><div class="msg-head">You</div><div class="msg-body"><p>${talk[0]}</p></div></div>
        <div class="msg msg-agent"><div class="msg-head">${icon('sparkle')}Agent</div><div class="msg-body">${talk[1]}</div></div>
        ${card ? `<section class="dialog is-inline ask-card" role="group" aria-labelledby="ask-title"><h3 class="dialog-title" id="ask-title">${card[0]}</h3><p class="dialog-note">${card[1]}</p>${card[2]}${window.AnalysisFar ? '' : remember('ask', card[3]).replace('cells', isScript ? 'scripts' : 'cells').replace('in this notebook', isScript ? 'in this script' : 'in this notebook')}<div class="dialog-actions"><button class="btn" type="button" data-answer="deny">Deny</button><button class="btn btn-primary" type="button" data-answer="allow">Allow</button></div></section>` : ''}
      </div>
      <form class="composer"><div class="composer-box"><label class="sr-only" for="ask-text">Ask the agent</label><textarea class="textarea" id="ask-text" rows="2" placeholder="Ask about this ${isScript ? 'script' : kind === 'environments' ? 'environment' : kind === 'results' ? 'run' : kind === 'deposit' ? 'package' : 'notebook'}"></textarea><div class="composer-bar"><span class="meta">${about}</span><button class="btn btn-sm btn-primary send" type="submit">Send</button></div></div></form>`;
    if (window.AnalysisAbout) $('.composer .meta', agent).textContent = window.AnalysisAbout;
    $('.composer', agent).addEventListener('submit', (e) => e.preventDefault());
    const r = $('#ask-r', agent);
    if (r) r.addEventListener('change', () => { $('#ask-w').hidden = !r.checked; });
    $$('[data-answer]', agent).forEach((b) => b.addEventListener('click', () => { const p = document.createElement('p'); p.className = 'saved-line'; p.setAttribute('role', 'status'); p.textContent = b.dataset.answer === 'allow' ? card[4] : 'Denied. Nothing was done, and the agent knows.'; b.closest('.ask-card').replaceWith(p); if (acts.answered) acts.answered(b.dataset.answer === 'allow', ask); }));
  };
  drawAgent();
  const showTab = $('.dock [role="tab"][aria-controls]') ? SharedUI.dockTabs() : () => {};
  SharedUI.rovingTabs($('.dock [role="tablist"]'));

  /* ---------- Menus ---------- */
  const sep = null;
  const item = (label, o = {}) => ({ label, ...o });
  const ASKING = item('Ask the agent', { icon: 'sparkle', agent: true, sub: [item('Explain this', { act: 'agent' }), item('Fix the error', { act: 'agent' }), item('Ask something else…', { act: 'agent' })] });
  const MENUS = {
    new: ['New', () => [item('New script', { icon: 'file-code', key: 'Ctrl+Alt+N', href: 'analysis.html' }), item('New notebook', { icon: 'notebook', href: 'notebook.html#blank' }), sep, item('Open from the project…', { icon: 'folder-open', href: 'files.html' })]],
    // Where the analysis is (ADR-0108, decision 14): the project, or a folder of another computer.
    place: ['Where the analysis is', () => [item('This project', { radio: true, on: kind !== 'folder' && !window.AnalysisFar, href: 'analysis.html' }), item('scarf-joint', { radio: true, on: kind === 'folder' || !!window.AnalysisFar, hint: 'campus-cluster', href: 'analysis-folder.html' }), sep, item('A folder of another computer…', { icon: 'monitor', act: 'choose', href: kind === 'folder' ? '' : 'analysis-folder.html#choose' }), ...(kind === 'folder' ? [item('Take scarf-joint out of the list…', { icon: 'trash', act: 'take-out' })] : [])]],
    run: ['Ways to run', () => isScript && window.AnalysisFar
      // As a program of there; and its blocks, in the session that stays.
      ? [item('Run', { icon: 'play', key: 'F5' }), item('Run with…', { icon: 'sliders' }), sep, item('Run this block', { icon: 'square', key: 'Ctrl+Enter' }), item('Run block and go on', { icon: 'arrow-down', key: 'Shift+Enter' }), item('Run selection or line', { icon: 'type', key: 'F9' })]
      : isScript
      ? [item('Run the file', { icon: 'play', key: 'F5' }), item('Run this block', { icon: 'square', key: 'Ctrl+Enter' }), item('Run block and go on', { icon: 'arrow-down', key: 'Shift+Enter' }), item('Run selection or line', { icon: 'type', key: 'F9' }), sep, item('Run the file from a clean start…', { icon: 'refresh', act: 'restart-run' }), item('Run as a job…', { icon: 'clock', act: 'job' }), sep, item('Arguments and folder…', { icon: 'sliders', act: 'arguments' })]
      : [item('Run this cell', { icon: 'play', key: 'Ctrl+Enter' }), item('Run cell and go on', { icon: 'arrow-down', key: 'Shift+Enter' }), item('Run cell and add one below', { icon: 'plus', key: 'Alt+Enter' }), sep, item('Run all above', {}), item('Run this cell and all below', {}), sep, item('Restart and run all…', { icon: 'refresh', act: 'restart-run' }), item('Run this cell as a job…', { icon: 'clock', act: 'job' })]],
    add: ['Add a cell', () => [item('Code below', { key: 'B' }), item('Code above', { key: 'A' }), item('Text below', { key: 'B  M' }), item('Heading below', { key: 'Shift+B' }), item('Plain text, never run', { key: 'B  R' })]],
    where: ['Where this runs', () => window.AnalysisFar ? window.AnalysisFar.where(item, sep) : [
      { note: isScript ? 'Python 3.12 in the environment <b>fatigue-fe</b>. The code runs with your own permissions.' : 'Python 3.12 in the environment <b>fatigue-fe</b>, since 11:02. The code runs with your own permissions, and stops by itself after 30 minutes without use.' }, sep,
      item('Restart…', { icon: 'refresh', act: 'restart', key: isScript ? '' : '0  0' }),
      ...(isScript ? [item('New console', { icon: 'plus' })] : [item('Restart and clear outputs…', { act: 'restart-clear' })]),
      item('Stop and free the memory…', { act: 'shutdown' }), sep,
      item('Use another environment', { icon: 'box', sub: [item('fatigue-fe', { radio: true, on: true, hint: 'Python 3.12' }), item('base', { radio: true, hint: 'Python 3.12' }), item('stats-r', { radio: true, hint: 'R 4.4' })] }),
      item('Manage environments…', { icon: 'sliders', href: 'environments.html' }), item('Other computers…', { icon: 'monitor', href: 'computers.html' })]],
    more: ['More', () => isScript
      ? [item('Copy as a notebook', { icon: 'notebook' }), item('Show in Files', { icon: 'folder', href: 'files.html' }), item('Runs of this file…', { icon: 'history', act: 'runs' })]
      : [item('Edit cells', { icon: 'pencil', sub: EDIT() }), item('Show and hide', { icon: 'eye-off', sub: VIEW() }), item('Clear all outputs', { icon: 'trash' }), sep, item('Runs of this notebook…', { icon: 'history', act: 'runs' }), item('Show in Files', { icon: 'folder', href: 'files.html' }), item('Open in JupyterLab', { icon: 'external' }), sep, item('All commands and keys…', { icon: 'list-checks', key: 'Ctrl+Shift+H', act: 'keys' })]],
    cell: ['Cell', () => [
      item('Run', { icon: 'play', key: 'Ctrl+Enter' }),
      item('More ways to run', { sub: [item('Run all above'), item('Run this cell and all below'), item('Run as a job…', { act: 'job' })] }), sep,
      item('Edit', { icon: 'pencil', sub: EDIT() }),
      item('Change to', { icon: 'type', sub: [item('Code', { radio: true, on: true, key: 'Y' }), item('Text', { radio: true, key: 'M' }), item('Plain text, never run', { radio: true, key: 'R' }), item('Heading, level 1 to 6', { key: '1 … 6' })] }),
      item('Merge and split', { sub: [item('Split at the cursor', { key: 'Ctrl+Shift+-' }), item('Merge the selected cells', { key: 'Shift+M' }), item('Merge with the one above', { key: 'Ctrl+Backspace' }), item('Merge with the one below', { key: 'Ctrl+Shift+M' })] }), sep,
      item('Output', { icon: 'table', sub: OUT() }), item('Make a note…', { icon: 'pencil', act: 'note' }), ASKING]],
    output: ['Output', () => [item('Keep', { icon: 'pin', act: 'keep' }), item('Make a note…', { icon: 'pencil', act: 'note' }), item('Use in a claim…', { icon: 'list-checks', href: 'ledger.html' }), sep, item('Copy as image', { icon: 'copy' }), item('Copy as data'), sep, item('Hide', { key: 'O', act: 'hide' }), item('Clear', { icon: 'trash', act: 'clear' }), ASKING]],
  };
  function EDIT() { return [item('Cut', { key: 'X' }), item('Copy', { key: 'C' }), item('Paste below', { key: 'V' }), item('Duplicate'), item('Move up', { key: 'Ctrl+Shift+↑', act: 'up' }), item('Move down', { key: 'Ctrl+Shift+↓', act: 'down' }), item('Undo', { key: 'Z' }), item('Delete', { icon: 'trash', key: 'D  D' })]; }
  function VIEW() { return [item('Line numbers', { check: true, key: 'Shift+L', act: 'lines' }), item('Output of this cell', { check: true, on: true, key: 'O', act: 'hide' }), item('Scroll long outputs', { check: true, on: true, key: 'Shift+O' }), item('Text beside its source', { check: true, key: 'Shift+R' }), item('Fold all headings', { key: 'Ctrl+Shift+←' }), item('Unfold all headings', { key: 'Ctrl+Shift+→' })]; }
  function OUT() { return [item('Keep', { icon: 'pin', act: 'keep' }), item('Use in a claim…', { href: 'ledger.html' }), item('Copy as image'), item('Copy as data'), item('Hide or show', { key: 'O', act: 'hide' }), item('Clear', { act: 'clear' }), item('Run details', { icon: 'info', act: 'details' })]; }
  Object.assign(MENUS, window.AnalysisMenus || {});

  const acts = {};
  let opener = null;
  const session = Menu.session({ onClose() { if (opener) { opener.setAttribute('aria-expanded', 'false'); opener = null; } } });
  function draw(rows, label) {
    const el = document.createElement('div');
    el.className = 'menu an-menu'; el.setAttribute('role', 'menu'); el.setAttribute('aria-label', label);
    (window.AnalysisFar ? window.AnalysisFar.rows(rows) : rows).forEach((r) => {
      if (r === null) { el.insertAdjacentHTML('beforeend', '<div class="menu-sep" role="separator"></div>'); return; }
      if (r.note) { el.insertAdjacentHTML('beforeend', `<div class="menu-note" role="presentation">${r.note}</div>`); return; }
      const b = document.createElement(r.href ? 'a' : 'button');
      b.className = 'menu-item'; if (r.href) b.href = r.href; else b.type = 'button';
      const role = r.radio ? 'menuitemradio' : r.check ? 'menuitemcheckbox' : 'menuitem';
      b.setAttribute('role', role); b.tabIndex = -1;
      if (role !== 'menuitem') b.setAttribute('aria-checked', String(!!r.on));
      b.innerHTML = (r.check ? `<span class="box">${icon('check')}</span>` : r.radio ? icon('check', r.on ? '' : 'an-off') : r.icon ? icon(r.icon, r.agent ? 'ico-agent' : '') : '<span class="an-gap"></span>') + `<span class="grow">${r.label}</span>` + (r.hint ? `<span class="hint">${r.hint}</span>` : '') + (r.key ? `<kbd>${esc(r.key)}</kbd>` : '') + (r.sub ? icon('chevron-right', 'i-sm') : '');
      if (r.sub) { b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false'); b.sub = r.sub; b.name = r.label; b.dataset.label = r.label; }
      b.addEventListener('click', () => { if (r.sub) { openSub(b, false); return; } const from = session.element && opener; session.close(true); if (r.act) go(r.act, from); });
      b.addEventListener('pointerenter', () => { const depth = b.closest('.an-menu').level || 0; closeSubs(depth + 1); if (r.sub) openSub(b, false); });
      el.append(b);
    });
    return el;
  }
  const subs = () => $$('.an-menu', session.element || document.createElement('div'));
  function closeSubs(from) { subs().filter((m) => m.level >= from).forEach((m) => { m.from.setAttribute('aria-expanded', 'false'); m.remove(); }); }
  function openSub(b, focus = true) {
    const level = (b.closest('.an-menu').level || 0) + 1;
    closeSubs(level);
    const m = draw(b.sub, b.dataset.label); m.level = level; m.from = b;
    session.element.append(m); b.setAttribute('aria-expanded', 'true');
    const r = b.getBoundingClientRect();
    Menu.place(m, r.right + 4, r.top - 5, { anchor: r });
    if (focus) $('.menu-item', m).focus();
  }
  function keys(e) {
    const m = e.target.closest('.an-menu'); if (!m) return;
    const depth = m.level || 0;
    if (Menu.key(e, { rows: $$(':scope > .menu-item', m), active: document.activeElement, depth, hasSub: (b) => !!b.sub, openSub, closeSub: () => { const f = m.from; closeSubs(depth); f.focus(); }, closeAll: (back) => session.close(back), escape: 'sub' })) e.stopPropagation();
  }
  function openMenu(name, x, y, button, focusBack) {
    const [label, rows] = MENUS[name];
    const m = draw(rows(), label);
    session.open(m, focusBack || button, { keys: { on: 'menu', handler: keys } });
    if (button) { opener = button; button.setAttribute('aria-expanded', 'true'); const r = button.getBoundingClientRect(); const right = r.left + m.offsetWidth > innerWidth - 6 || button.dataset.align === 'end'; Menu.place(m, right ? r.right - m.offsetWidth : r.left, r.bottom + 4, { flip: false }); }
    else Menu.place(m, x, y);
    $('.menu-item', m).focus({ preventScroll: true });
    return m;
  }
  document.addEventListener('pointerdown', (e) => { const b = e.target.closest('[data-menu]'); if (b && opener === b) { b.skip = true; } }, true);
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-menu]'); if (!b) return; if (b.skip) { b.skip = false; return; } openMenu(b.dataset.menu, 0, 0, b); });
  $$('[data-menu]').forEach((b) => { b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false'); });

  /* ---------- Dialogs ---------- */
  const open = {};
  const dlg = {};
  function dialog(id, { title, note = '', inner = '', actions = [], role = 'dialog', wide = false, first }) {
    dlg[id] = () => {
      if (!open[id]) {
        const scrim = document.createElement('div');
        scrim.className = 'scrim'; scrim.hidden = true;
        scrim.innerHTML = `<div class="dialog modal an-dialog${wide ? ' is-wide' : ''}" role="${role}" aria-modal="true" aria-labelledby="${id}-title"><button class="btn btn-ghost btn-icon btn-sm dialog-close" type="button" aria-label="Close" title="Close">${icon('x')}</button><h2 class="dialog-title" id="${id}-title">${title}</h2>${note ? `<p class="dialog-note">${note}</p>` : ''}${inner}${actions.length ? `<div class="dialog-actions">${actions.map((a) => `<button${a[3] ? ' disabled' : ''} class="btn${a[1] ? ' btn-primary' : ''}" type="button"${a[2] ? ` data-then="${a[2]}"` : ''}>${a[0]}</button>`).join('')}</div>` : ''}</div>`;
        $('.app').append(scrim);
        const m = SharedUI.modal({ root: scrim, initial: $(first || '.dialog-actions .btn-primary', scrim) });
        $$('.dialog-close, .dialog-actions .btn', scrim).forEach((b) => b.addEventListener('click', () => { m.close(); if (b.dataset.then) go(b.dataset.then); }));
        scrim.addEventListener('mousedown', (e) => { if (e.target === scrim) e.preventDefault(); });
        open[id] = m; m.scrim = scrim;
      }
      open[id].open();
      return open[id].scrim;
    };
  }
  const file = isScript ? 'fit_sn.py' : 'fatigue-sn-fit.ipynb';
  const lose = isScript ? 'The 6 variables of the console are lost.' : 'The 8 variables of this notebook are lost. The text and the outputs stay.';
  const again = '<label class="ask-remember"><input type="checkbox"><span>Do not ask me again</span></label>';
  dialog('restart', { title: 'Restart the kernel?', note: `${lose} Nothing is running.`, inner: again, role: 'alertdialog', actions: [['Cancel'], ['Restart', true, 'restarted']] });
  dialog('restart-run', { title: isScript ? 'Restart and run the file?' : 'Restart the kernel and run all cells?', note: `${lose} ${isScript ? 'Then the file runs' : 'Then all cells run'} from the first line.`, inner: again, role: 'alertdialog', actions: [['Cancel'], [isScript ? 'Restart and run' : 'Restart and run all', true, 'running']] });
  dialog('restart-clear', { title: 'Restart the kernel and clear all outputs?', note: 'The 8 variables and every output of this notebook are lost. The text and what you kept stay.', inner: again, role: 'alertdialog', actions: [['Cancel'], ['Restart and clear outputs', true, 'restarted']] });
  dialog('shutdown', { title: 'Stop the kernel?', note: `${lose} It starts again by itself with the next run.`, role: 'alertdialog', actions: [['Cancel'], ['Stop', true, 'stopped']] });
  const jobWindow = { title: isScript ? 'Run fit_sn.py as a job' : 'Run cell 2 as a job', first: '.input', note: `A job goes on in the background until you close the application, even if you close this ${isScript ? 'file. It starts clean: it does not see' : 'notebook. It starts clean and runs the cells above first: it does not see'} the variables you have now.`, inner: '<div class="dialog-field"><label class="field-label" for="job-name">Name</label><input class="input" id="job-name" value="Basquin fit"></div><div class="dialog-field"><label class="field-label" for="job-max">Stop it at the latest after</label><select class="select" id="job-max"><option>30 minutes</option><option selected>2 hours</option><option>8 hours</option><option>1 day</option><option>3 days</option></select></div>' + fold('More', 'time to finish', '<div class="dialog-field"><label class="field-label" for="job-grace">When the time is over, wait this long so that it can save</label><select class="select" id="job-grace"><option>10 seconds</option><option selected>60 seconds</option><option>5 minutes</option></select></div>'), actions: [['Cancel'], ['Start the job', true, 'jobs']] };
  dialog('job', jobWindow);
  // With another computer added (ADR-0087) the same window says where: #job-cluster.
  const pick = (id, label, options, on) => `<div class="dialog-field"><label class="field-label" for="${id}">${label}</label><select class="select" id="${id}">${options.map((o) => `<option${o === on ? ' selected' : ''}>${o}</option>`).join('')}</select></div>`;
  dialog('job-cluster', { title: isScript ? 'Run fit_sn.py as a job' : 'Run cell 2 as a job', first: '.input', note: 'It is sent to campus-cluster and goes on there, even with this computer off. It starts clean.', inner: '<div class="dialog-field"><label class="field-label" for="jc-name">Name</label><input class="input" id="jc-name" value="Basquin fit"></div>' + pick('jc-where', 'Where it runs', ['This computer', 'campus-cluster'], 'campus-cluster')
    + `<div class="cp-pair">${pick('jc-queue', 'Queue', ['short', 'cpu', 'long', 'gpu'], 'cpu')}${pick('jc-max', 'Stop it at the latest after', ['20 minutes', '2 hours', '8 hours', '1 day', '4 days'], '2 hours')}<div class="dialog-field"><label class="field-label" for="jc-cores">Cores</label><input class="input" id="jc-cores" inputmode="numeric" value="4"></div><div class="dialog-field"><label class="field-label" for="jc-mem">Memory, in GB</label><input class="input" id="jc-mem" inputmode="numeric" value="8"></div></div><p class="meta">cpu: up to 4 days, 12 nodes free. You have 1 of 4 places running and 2 of 24 in all.</p>` + pick('jc-packages', 'Packages', ['Those of campus-cluster', 'Those of this project (fatigue-fe)'], 'Those of this project (fatigue-fe)') + '<p class="meta">The environment goes there the first time, about 180 MB. The jobs after it use the same one.</p>'
    + fold('What is sent', '2 files, 48 KB', `<ul class="dialog-list" aria-label="Files that are sent"><li><span class="mono">${isScript ? 'analysis/fit_sn.py' : 'notebooks/fatigue-sn-fit.ipynb'}</span><span class="year">4 KB</span></li><li><label class="ask-remember"><input type="checkbox" checked><span class="mono">data/coupons.csv</span></label><span class="year">44 KB</span></li></ul><p class="meta">The files it read the last time it ran here.</p><button class="btn btn-sm" type="button">Add a file…</button>`)
    + fold('More', 'lines before the job', '<div class="dialog-field"><label class="field-label" for="jc-gpu">GPUs</label><input class="input" id="jc-gpu" inputmode="numeric" value="0"></div><div class="dialog-field"><label class="field-label" for="jc-before">Lines before the job</label><textarea class="textarea mono" id="jc-before" rows="2">module load python/3.12</textarea></div>'), actions: [['Cancel'], ['Send the job', true, 'jobs-cluster']] });
  // The settings of the project say that no job leaves this computer.
  dialog('job-stays', { ...jobWindow, inner: jobWindow.inner.replace('<div class="dialog-field"><label class="field-label" for="job-max">', '<div class="dialog-field"><label class="field-label" for="js-where">Where it runs</label><select class="select" id="js-where" disabled><option>This computer</option></select><p class="meta">The settings of this project say that no job is sent to another computer.</p></div><div class="dialog-field"><label class="field-label" for="job-max">') });
  // A computer with no queue: only how many cores, and for how long.
  dialog('job-ssh', { title: isScript ? 'Run fit_sn.py as a job' : 'Run cell 2 as a job', first: '.input', note: 'It is sent to lab-tower and goes on there, even with this computer off. It starts clean.', inner: '<div class="dialog-field"><label class="field-label" for="js-name">Name</label><input class="input" id="js-name" value="Basquin fit"></div>' + pick('js-far', 'Where it runs', ['This computer', 'lab-tower'], 'lab-tower')
    + `<div class="cp-pair"><div class="dialog-field"><label class="field-label" for="js-cores">Cores</label><input class="input" id="js-cores" inputmode="numeric" value="4"></div>${pick('js-max', 'Stop it at the latest after', ['20 minutes', '2 hours', '8 hours', '1 day', '4 days'], '2 hours')}</div><p class="meta">It starts at once. It has 64 cores, 19 in use now, and 180 GB of memory free.</p>` + pick('js-packages', 'Packages', ['Those of lab-tower', 'Those of this project (fatigue-fe)'], 'Those of lab-tower')
    + fold('What is sent', '2 files, 48 KB', `<ul class="dialog-list" aria-label="Files that are sent"><li><span class="mono">${isScript ? 'analysis/fit_sn.py' : 'notebooks/fatigue-sn-fit.ipynb'}</span><span class="year">4 KB</span></li><li><label class="ask-remember"><input type="checkbox" checked><span class="mono">data/coupons.csv</span></label><span class="year">44 KB</span></li></ul><p class="meta">The files it read the last time it ran here.</p><button class="btn btn-sm" type="button">Add a file…</button>`)
    + fold('More', 'lines before the job', '<div class="dialog-field"><label class="field-label" for="js-before">Lines before the job</label><textarea class="textarea mono" id="js-before" rows="2"></textarea></div>'), actions: [['Cancel'], ['Send the job', true, 'jobs']] });
  // Google Colab: a machine is chosen, and nothing of its cores.
  dialog('job-colab', { title: isScript ? 'Run fit_sn.py as a job' : 'Run cell 2 as a job', first: '.input', note: 'It is sent to Google with the files below, and runs on a machine of its own. It starts clean. When it ends, what it made is copied here: if the application is closed for long then, Google ends the machine and that is lost.', inner: '<div class="dialog-field"><label class="field-label" for="jg-name">Name</label><input class="input" id="jg-name" value="Basquin fit"></div>' + pick('jg-where', 'Where it runs', ['This computer', 'Google Colab'], 'Google Colab')
    + `<div class="cp-pair">${pick('jg-machine', 'Machine', ['CPU', 'T4', 'L4', 'A100'], 'CPU')}${pick('jg-max', 'Stop it at the latest after', ['20 minutes', '2 hours', '8 hours', '12 hours'], '2 hours')}</div><p class="meta">CPU: 2 cores, 12 GB, up to 12 hours.</p>`
    + fold('What is sent', '2 files, 48 KB', `<ul class="dialog-list" aria-label="Files that are sent"><li><span class="mono">${isScript ? 'analysis/fit_sn.py' : 'notebooks/fatigue-sn-fit.ipynb'}</span><span class="year">4 KB</span></li><li><label class="ask-remember"><input type="checkbox" checked><span class="mono">data/coupons.csv</span></label><span class="year">44 KB</span></li></ul><p class="meta">The files it read the last time it ran here.</p><button class="btn btn-sm" type="button">Add a file…</button>`)
    + fold('More', 'lines before the job', '<div class="dialog-field"><label class="field-label" for="jg-before">Lines before the job</label><textarea class="textarea mono" id="jg-before" rows="2"></textarea></div>'), actions: [['Cancel'], ['Send the job', true, 'jobs']] });
  Object.entries(window.AnalysisDialogs || {}).forEach(([id, options]) => dialog(id, options));
  dialog('leave', { title: 'Close with a job running?', note: '“Bootstrap of the interval” is stopped when the project closes. It has a few seconds to save what it has, and what it had written is kept.', role: 'alertdialog', actions: [['Cancel'], ['Stop it and close', true]] });
  dialog('arguments', { title: 'Arguments and folder', first: '.input', note: 'They are kept for this file.', inner: '<div class="dialog-field"><label class="field-label" for="arg-line">Arguments</label><input class="input mono" id="arg-line" placeholder="--batch B1 --plot"></div><div class="dialog-field"><label class="field-label" for="arg-dir">Folder it runs in</label><input class="input mono" id="arg-dir" value="the project folder"></div>', actions: [['Cancel'], ['Save', true]] });
  dialog('note', { title: 'New note', first: '.input', note: isScript ? 'About the plot of fit_sn.py, run at 11:42. The plot is kept with it.' : 'About the figure of cell 2, run at 11:31. The figure is kept with it.', inner: '<div class="dialog-field"><label class="field-label" for="note-title">Title</label><input class="input" id="note-title" value="S–N curve, B1 to B3"></div><div class="dialog-field"><label class="field-label" for="note-text">Note</label><textarea class="textarea" id="note-text" rows="4">Basquin fit of the 46 valid coupons: b = −0.088, A = 125.9 MPa, R² = 0.883.</textarea></div><div class="dialog-field"><label class="field-label" for="note-tags">Tags</label><input class="input" id="note-tags" value="fatigue" placeholder="Add a tag"></div>', actions: [['Cancel'], ['Create note', true, 'noted']] });
  const runRow = (r) => `<tr><td class="tnum">${r[0]}</td><td>${r[1]}</td><td class="tnum">${r[2]}</td><td class="tnum">${r[3]}</td><td>${r[4]}</td></tr>`;
  dialog('runs', { title: `Runs of ${file}`, wide: true, first: '.dialog-close', note: isScript ? 'A run from a clean start does not depend on what ran before it.' : 'Every run of a cell, with the last one first.', inner: `<div class="tbl an-runs"><table class="table" aria-label="Runs"><colgroup><col style="width:72px"><col><col style="width:120px"><col style="width:90px"><col style="width:150px"></colgroup><thead><tr><th scope="col">Run</th><th scope="col">What</th><th scope="col">When</th><th scope="col">Time</th><th scope="col">Result</th></tr></thead><tbody>${(isScript
    ? [['0416', 'The file', 'today 11:42', '1.2 s', 'Finished'], ['0409', 'The file, clean start', 'today 10:58', '2.9 s', 'Finished'], ['0407', 'Lines 10 to 15', 'today 10:51', '0.1 s', 'Finished']]
    : [['0412', 'Cell 3', 'today 11:33', '0.4 s', 'Failed'], ['0411', 'Cell 2', 'today 11:31', '1.2 s', 'Finished'], ['0410', 'Cell 1, clean start', 'today 11:02', '0.3 s', 'Finished'], ['0398', 'Cell 2', 'yesterday 17:20', '1.3 s', 'Finished']]).map(runRow).join('')}</tbody></table></div>` });

  /* Every command of a notebook and its key: JupyterLab's own (ADR-0064). */
  const KEYS = [
    ['Run', [['Run the cell', 'Ctrl+Enter'], ['Run it and go on', 'Shift+Enter'], ['Run it and add one below', 'Alt+Enter'], ['Interrupt', 'I  I'], ['Restart', '0  0']]],
    ['Move and select', [['Cell above, below', '↑ ↓  or  K J'], ['Select more cells', 'Shift+↑  Shift+↓'], ['Select to the top, the end', 'Shift+Home  Shift+End'], ['Select all cells', 'Ctrl+A'], ['Write in the cell', 'Enter'], ['Leave the cell', 'Esc  or  Ctrl+M']]],
    ['Add and change', [['Code above, below', 'A  B'], ['Heading above, below', 'Shift+A  Shift+B'], ['Make it code, text, plain', 'Y  M  R'], ['Make it a heading', '1 … 6'], ['Split at the cursor', 'Ctrl+Shift+-'], ['Merge the selected cells', 'Shift+M'], ['Merge with the one above', 'Ctrl+Backspace'], ['Merge with the one below', 'Ctrl+Shift+M']]],
    ['Edit cells', [['Cut, copy', 'X  C'], ['Paste below, above', 'V  Shift+V'], ['Delete', 'D  D'], ['Undo, redo', 'Z  Shift+Z'], ['Move up, down', 'Ctrl+Shift+↑  ↓']]],
    ['Show and hide', [['Output of the cell', 'O'], ['Scroll a long output', 'Shift+O'], ['Line numbers', 'Shift+L'], ['Text beside its source', 'Shift+R'], ['Fold, unfold a heading', '←  →'], ['Fold, unfold all headings', 'Ctrl+Shift+←  →']]],
    ['While writing', [['Complete, or indent', 'Tab'], ['Help on a function, or less indent', 'Shift+Tab'], ['Save the notebook', 'Ctrl+S']]],
  ];
  dialog('keys', { title: 'Commands and keys', wide: true, first: '.input', note: 'The keys of JupyterLab. Those of one letter work when you are not writing in a cell: press Esc first.', inner: `<div class="field dialog-field">${icon('search')}<label class="sr-only" for="keys-q">Find a command</label><input class="input" id="keys-q" type="search" placeholder="Find a command"></div><div class="an-keys" tabindex="0" role="region" aria-label="Commands"><div class="an-cols">${KEYS.map((g) => `<section><h3 class="section-label">${g[0]}</h3><dl>${g[1].map((k) => `<div><dt>${k[0]}</dt><dd>${k[1].split('  ').map((x) => x === 'or' ? 'or' : `<kbd>${esc(x)}</kbd>`).join(' ')}</dd></div>`).join('')}</dl></section>`).join('')}</div><p class="meta an-none" hidden>No command matches.</p></div>` });
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'keys-q') return;
    const q = e.target.value.trim().toLowerCase(), box = $('.an-keys');
    $$('section', box).forEach((s) => { const rows = $$('dl > div', s); rows.forEach((r) => { r.hidden = !r.textContent.toLowerCase().includes(q); }); s.hidden = rows.every((r) => r.hidden); });
    $('.an-none', box).hidden = $$('section', box).some((s) => !s.hidden);
  });

  /* ---------- The form that makes an environment: first use and the environments page ---------- */
  const form = $('[data-part="env-form"]');
  let carriedForm;
  if (form) {
    const first = form.dataset.for === 'first';
    const PACK = { Python: [['ipykernel', 'needed to run cells', 1, 1], ['python 3.12', '', 1], ['pandas', 'tables', 1], ['matplotlib', 'plots', 1], ['numpy', 'arrays', 0], ['scipy', 'science and statistics', 0]], R: [['r-irkernel', 'needed to run cells', 1, 1], ['r-base 4.4', '', 1], ['r-tidyverse', 'tables and plots', 1], ['r-lme4', 'mixed models', 0]], Julia: [['ijulia', 'needed to run cells', 1, 1], ['julia 1.11', '', 1], ['DataFrames', 'tables', 1], ['Plots', 'plots', 0]] };
    const list = (lang) => PACK[lang].map((p) => `<li><label><input type="checkbox"${p[2] ? ' checked' : ''}${p[3] ? ' disabled' : ''}><span class="grow">${p[0]}${p[1] ? ` <span class="muted">${p[1]}</span>` : ''}</span></label></li>`).join('');
    form.innerHTML = `<section class="dialog is-inline first-env" role="group" aria-labelledby="env-form-title">
      <h2 class="dialog-title" id="env-form-title">${first ? 'Create an environment to run code' : 'New environment'}</h2>
      <p class="dialog-note" data-env-intro>${first ? 'An environment is Python, R or Julia with the packages your analysis needs. This project has none yet.' : 'Notebooks and scripts stay in the default environment until you choose another.'} Nothing is downloaded until you press Create.</p>
      <div data-env-step="form">
        <div class="env-two"><div class="dialog-field"><label class="field-label" for="env-name">Name</label><input class="input" id="env-name" type="text" value="${first ? 'fatigue-fe' : 'fatigue-2'}"></div>
        <div class="dialog-field"><span class="field-label" id="env-lang">Language</span><div class="seg" role="group" aria-labelledby="env-lang">${Object.keys(PACK).map((l, i) => `<button type="button" aria-pressed="${i === 0}">${l}</button>`).join('')}</div></div></div>
        <ul class="dialog-list" aria-label="Packages to install">${list('Python')}</ul>
        <div class="field dialog-field">${icon('search')}<input class="input" type="search" placeholder="Add a package" aria-label="Add a package"></div>
        <label class="dialog-field env-default"><input type="checkbox"${first ? ' checked' : ''}> Use it by default in this project</label>
        ${fold('Details', 'where it is kept', '<p class="ref-line">It is made with pixi, from conda-forge, in the application’s own folder. No administrator rights are needed. The size is known once the versions are chosen, and is shown while it downloads.</p>')}
        <div class="notice is-warn" data-env-note="offline" role="alert" hidden>${icon('alert')}<div class="conflict-body"><h3 class="conflict-title">There is no network</h3><p>Packages have to be downloaded. Your choices stay here until the network is back.</p></div></div>
        <div class="notice is-error" data-env-note="failed" role="alert" hidden>${icon('alert')}<div class="conflict-body"><h3 class="conflict-title">The environment was not made</h3><p>No version of <code>matplotlib</code> works with <code>python 3.12</code> and the other packages. Nothing was left behind. Take one out and try again.</p></div></div>
        <div class="notice" data-env-note="no-pixi" role="status" hidden>${icon('download')}<div class="conflict-body"><h3 class="conflict-title">One more download, the first time</h3><p>Environments are made with <b>pixi</b>, which this computer does not have. The application downloads it, 28 MB from github.com/prefix-dev, and checks the file before using it.</p></div></div>
        <div class="dialog-actions">${first ? '<a class="btn" href="notebook.html#no-environment">Not now</a>' : '<a class="btn" href="environments.html#packages">Cancel</a>'}<button class="btn btn-primary" type="button" data-create>Create</button></div>
      </div>
      <div data-env-step="installing" hidden><div class="env-prog"><span class="meta tnum">112 of 181 MB</span><span class="progress" role="progressbar" aria-label="Creating the environment" aria-valuemin="0" aria-valuemax="100" aria-valuenow="62"><span style="width:62%"></span></span><span class="meta tnum">62%</span></div><p class="meta">Downloading matplotlib. You can go on working: this is also in the list of the bell.</p><div class="dialog-actions"><button class="btn" type="button" data-cancel>Cancel</button></div></div></section>`;
    /* The project brings its environment (ADR-0061): the same versions are made here, and the packages are not chosen. */
    carriedForm = (name) => {
      const near = name === 'carried-near', other = name === 'carried-other', bad = name === 'carried-bad';
      const note = bad ? 'It cannot be made on this computer.' : `${near ? '<b>fatigue-fe</b> was made for linux-64, and this computer is osx-arm64. The same packages are installed, with the nearest versions.' : '<b>fatigue-fe</b> was made on another computer. The same versions are installed on this one: 172 packages with everything they need.'} Nothing is downloaded until you press Create.`;
      const packages = ['ipykernel >=7.4.0,&lt;8', 'python 3.12.*', 'pandas >=3.1.2,&lt;4', 'matplotlib >=3.11.2,&lt;4'].map((p) => `<li><span class="grow">${p}</span></li>`).join('');
      $('.first-env', form).innerHTML = `<h2 class="dialog-title" id="env-form-title">This project brings its environment</h2>
        <p class="dialog-note">${note}</p>
        ${bad ? '' : `<ul class="dialog-list" aria-label="Packages to install">${packages}</ul>`}
        ${other ? `<div class="notice is-warn" role="status">${icon('alert')}<div class="conflict-body"><h3 class="conflict-title">This computer has another fatigue-fe</h3><p>Its versions are not those of the project, so a result may not come out the same. It is left as it is.</p><div class="card-actions"><button class="btn btn-sm" type="button">Use that one</button></div></div></div>` : ''}
        ${bad ? `<div class="notice is-warn" role="status">${icon('alert')}<div class="conflict-body"><h3 class="conflict-title">Not only from conda-forge</h3><p>What a project brings is not installed from other places. Choose the packages yourself.</p></div></div>` : ''}
        <div class="dialog-actions"><a class="btn" href="notebook.html#no-environment">Not now</a><a class="btn${bad ? ' btn-primary' : ''}" href="notebook-first-use.html">Choose the packages</a>${bad ? '' : '<button class="btn btn-primary" type="button">Create</button>'}</div>`;
    };
    const step = (name) => $$('[data-env-step]', form).forEach((s) => { s.hidden = s.dataset.envStep !== name; });
    form.state = (name) => { step(name === 'installing' ? 'installing' : 'form'); $('[data-env-intro]', form).hidden = name === 'installing'; $('#env-form-title').textContent = name === 'installing' ? 'Creating ' + $('#env-name').value : first ? 'Create an environment to run code' : 'New environment'; $$('[data-env-note]', form).forEach((n) => { n.hidden = n.dataset.envNote !== name; }); const c = $('[data-create]', form); c.disabled = name === 'offline'; c.textContent = name === 'no-pixi' ? 'Download pixi and create' : 'Create'; };
    $$('.seg button', form).forEach((b) => b.addEventListener('click', () => { $$('.seg button', form).forEach((o) => o.setAttribute('aria-pressed', String(o === b))); $('.dialog-list', form).innerHTML = list(b.textContent); }));
    $('[data-create]', form).addEventListener('click', () => form.state('installing'));
    $('[data-cancel]', form).addEventListener('click', () => form.state('form'));
  }

  /* ---------- States ---------- */
  const tab = (id) => () => showTab(id);
  Object.assign(acts, {
    agent: tab('panel-agent'), results: tab('panel-results'),
    ask() { drawAgent('ask'); showTab('panel-agent'); if (acts.show) acts.show(); }, 'ask-edit'() { drawAgent('ask-edit'); showTab('panel-agent'); if (acts.show) acts.show(); },
    ...(isScript ? { 'ask-moved'() { drawAgent('ask-moved'); showTab('panel-agent'); if (acts.show) acts.show(); }, 'ask-new'() { drawAgent('ask-new'); showTab('panel-agent'); if (acts.show) acts.show(); } } : {}),
    'far-agent': tab('panel-agent'), 'far-ask'() { drawAgent('far-ask'); showTab('panel-agent'); },
    variables() { showTab('panel-results'); vars.show('coupons'); },
    'jobs-cluster'() { drawJobs(true); showTab('panel-results'); jobs.scrollIntoView({ block: 'nearest' }); },
    jobs() { drawJobs(); showTab('panel-results'); jobs.scrollIntoView({ block: 'nearest' }); },
    ...(window.AnalysisActs || {}),
  });
  function go(name, from) {
    if (dlg[name]) return dlg[name](from);
    if (acts[name]) return acts[name](from);
    if (form && name.startsWith('carried')) return carriedForm(name);
    if (form && ['installing', 'offline', 'failed', 'no-pixi'].includes(name)) return form.state(name);
    const m = /^menu-(\w+)(?:-(\d+))?$/.exec(name);
    if (m && MENUS[m[1]]) { const b = $(`[data-menu="${m[1]}"]`); if (b) { openMenu(m[1], 0, 0, b); const r = m[2] && $$(':scope > .menu-item', session.element)[m[2] - 1]; if (r && r.sub) openSub(r); } }
    return undefined;
  }
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) { e.preventDefault(); go(b.dataset.act, b); } });
  window.AnalysisPlace = { go, icon, openMenu, dialogOpen: () => !!$('.scrim:not([hidden])') || session.isOpen(), vars, drawAgent };
  const start = () => go(location.hash.slice(1) || body.dataset.state || '');
  window.addEventListener('load', start);
  window.addEventListener('hashchange', start);
})();
