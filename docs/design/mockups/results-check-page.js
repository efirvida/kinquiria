/* Kept results (analysis-results.html): the analyses run from the beginning and what comes out beside what was kept. Loaded after analysis-place.js. */
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const page = $('#rc-page');
  const icon = (id, cls = '') => `<svg class="i ${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
  const WORD = { same: ['check', 'The same'], different: ['alert', 'Different'], absent: ['x', 'Did not come out'] };
  const word = (outcome, more = '') => `<span class="rc-word is-${outcome}">${icon(WORD[outcome][0], 'i-sm')}${WORD[outcome][1]}${more}</span>`;

  const dots = Array.from({ length: 23 }, (_, i) => `<circle cx="${52 + i * 11}" cy="${(30 + i * 4.4 + ((i * 37) % 13) - 6).toFixed(1)}" r="2.5"/>`).join('');
  const curve = (end) => `<svg viewBox="0 0 320 180" role="img" aria-label="Stress against cycles to failure, with the fitted line"><path d="M40 12V150H306" fill="none" stroke="#888"/><g fill="#0f6e66">${dots}</g><path d="M48 28L300 ${end}" stroke="#b4541a" stroke-width="2" fill="none"/></svg>`;
  const FIGURE = `<div class="rc-both"><figure><figcaption class="meta">Kept on 14 December 2026</figcaption>${curve(128)}</figure><figure><figcaption class="meta">Came out now</figcaption>${curve(141)}</figure></div>`;
  const cell = (was, now) => `<td class="r is-changed"><del>${was}</del> <ins>${now}</ins></td>`;
  const TABLE = `<section class="table-scroll rc-table" aria-label="Table, Interval of the slope" tabindex="0"><table class="table"><thead><tr><th scope="col">term</th><th scope="col" class="r">estimate</th><th scope="col" class="r">low</th><th scope="col" class="r">high</th></tr></thead><tbody><tr><td>b</td><td class="r">-0.088</td>${cell('-0.097', '-0.096')}<td class="r">-0.079</td></tr><tr><td>log A</td><td class="r">2.100</td><td class="r">2.056</td>${cell('2.146', '2.148')}</tr></tbody></table></section>`;

  // The analysis, how it went, its error, and its results: type, title, outcome, what is said of it, both side by side.
  const RUNS = [
    ['bootstrap.py', 'ran in 9 s', '', [['table', 'Interval of the slope', 'different', '2 of 6 values, by 1 % at most', TABLE]]],
    ['clean_coupons.py', 'ran in 2 s', '', []],
    ['fatigue-sn-fit.ipynb', 'stopped at cell 6', 'NameError: name \'valid_b2\' is not defined', [['figure', 'S-N curve of the 46 coupons', 'different', 'kept with other versions · data/coupons.csv changed since', FIGURE], ['figure', 'S-N curve of batch B2', 'absent', '', '']]],
    ['fit_sn.py', 'ran in 4 s', '', [['table', 'Coefficients of the fit', 'same', '', ''], ['figure', 'Residuals of the fit', 'same', '', '']]],
  ];
  const LEAD = 'Runs from the beginning the 4 analyses behind your 5 kept results, and compares what comes out with what you kept. They run in a copy of the project: your files, notebooks and consoles do not change.';
  const RAN = 'They ran today 11:52 in fatigue-fe, in 17 s.';
  const LEFT = '<p class="meta">2 results that a newer one replaced are not compared. 1 result that no analysis made is not compared.</p>';
  const START = (label, off = '') => `<button class="btn btn-sm btn-primary" type="button" data-go="running"${off}>${icon('play')}${label}</button>`;

  function resultRow([type, title, outcome, said, both]) {
    const how = `<span class="rc-how">${outcome ? word(outcome) : ''}${said ? `<span class="meta">${said}</span>` : ''}</span>`;
    const button = both ? `<button class="btn btn-sm" type="button" aria-expanded="false" data-both aria-label="See both: ${title}">See both</button>` : '';
    return `<li><div class="rc-row">${icon(type === 'table' ? 'table' : 'bar-chart')}<span class="trunc" title="${title}">${title}</span>${how}${button}</div>${both ? `<div data-shown hidden>${both}</div>` : ''}</li>`;
  }
  function analysis([path, how, error, results]) {
    const name = `<h2><a class="cite" href="${path.endsWith('.py') ? 'analysis.html' : 'notebook.html'}">${path}</a></h2>`;
    const failed = error ? `<p class="gap rc-error">${icon('alert')}<code>${error}</code></p>` : '';
    const rows = results.length ? `<ul class="rc-rows">${results.map(resultRow).join('')}</ul>` : '<p class="meta">Nothing of it is kept. It writes data that another one reads.</p>';
    return `<section aria-label="${path}"><div class="rc-head">${FileIcons.file(path)}${name}${how ? `<span class="meta">${how}</span>` : ''}</div>${failed}${rows}</section>`;
  }
  function draw({ meta, button, runs = RUNS, notice = '' }) {
    const outcomes = runs.flatMap((run) => run[3]).map((one) => one[2]);
    const count = (outcome) => outcomes.filter((one) => one === outcome).length;
    const sum = ['same', 'different', 'absent'].filter(count).map((outcome) => word(outcome, `: ${count(outcome)}`)).join('');
    page.innerHTML = `<header class="env-head"><div class="grow"><div class="env-title-row"><h1>Kept results</h1></div><p class="meta" role="status">${meta}</p></div>${button}</header>
      <div class="rc-list">${notice}${sum ? `<p class="rc-sum">${sum}</p>` : ''}${runs.map(analysis).join('')}${LEFT}</div>`;
  }

  /** The analyses with nothing known of what comes out; the first ones, as many as `done`, as they ended. */
  const blank = (how, done = 0) => RUNS.map((run, at) => (at < done ? run : [run[0], how, '', run[3].map(([type, title]) => [type, title, '', '', ''])]));
  const again = () => draw({ meta: RAN, button: START('Run again') });
  const both = (at) => () => { again(); $$('[data-both]', page)[at].click(); };
  const STATES = {
    done: again,
    first: () => draw({ meta: LEAD, button: START('Run'), runs: blank('') }),
    running() {
      const runs = blank('waiting', 1);
      runs[1] = [runs[1][0], 'running', '', runs[1][3]];
      draw({ meta: 'Running, 1 of 4 done. You can go on with your work.', button: '<button class="btn btn-sm" type="button" data-go="stopped">Stop</button>', runs });
    },
    same: () => draw({ meta: RAN, button: START('Run again'), runs: [RUNS[3]] }),
    stopped: () => draw({ meta: 'You stopped it today 11:52, with 1 of 4 done.', button: START('Run again'), runs: blank('not run', 1) }),
    closed: () => draw({ meta: 'The application was closed while they ran, today 11:52, with 1 of 4 done.', button: START('Run again'), runs: blank('not run', 1) }),
    failed: () => draw({ meta: 'It could not run today 11:52. The analyses run in a copy of the project, and it does not fit on this disk: it needs 3.4 GB free.', button: START('Run again'), runs: blank('waiting') }),
    empty() {
      draw({ meta: 'Nothing to run yet.', button: '', runs: [] });
      $('.rc-list', page).innerHTML = '<div class="empty-place"><h2>Keep a figure or a table</h2><p>Press Keep under what a script or a notebook makes. Here you run it again and see whether it comes out the same.</p><p class="empty-acts"><a class="btn" href="notebook.html">Open Analysis</a></p></div>';
    },
    'no-environment': () => draw({ meta: LEAD, button: START('Run', ' disabled aria-describedby="rc-why"'), runs: blank(''), notice: `<div class="notice" id="rc-why">${icon('alert')}<p>There is no environment they can run in. <a class="cite" href="environments.html">Manage environments</a></p></div>` }),
    table: both(0),
    picture: both(1),
  };
  page.addEventListener('click', (event) => {
    const go = event.target.closest('[data-go]'), toggle = event.target.closest('[data-both]');
    if (go) STATES[go.dataset.go]();
    if (!toggle) return;
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    $('[data-shown]', toggle.closest('li')).hidden = !open;
  });
  const show = () => (STATES[location.hash.slice(1)] || again)();
  window.addEventListener('hashchange', show);
  show();
})();
