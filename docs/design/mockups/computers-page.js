/* The computers page (ADR-0087): its jobs, its queues, adding one. Loaded before analysis-place.js. */
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const use = (n, c = 'i') => `<svg class="${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const tab = SharedUI.tabs($$('.subtabs [role="tab"]'));
  SharedUI.rovingTabs($('.subtabs'));
  const fold = (label, end, inner) => `<details class="ref-fold"><summary>${use('chevron-right', 'i i-sm twisty')}<span class="label">${label}</span><span class="meta">${end}</span></summary>${inner}</details>`;
  const files = (list) => `<ul class="dialog-list">${list.map(([name, size]) => `<li><span class="mono">${name}</span><span class="year">${size}</span></li>`).join('')}</ul>`;
  const went = fold('What was sent', '2 files, 48 KB', files([['analysis/sweep.py', '4 KB'], ['data/coupons.csv', '44 KB']]));
  const printed = (text) => fold('What it printed', '', `<pre class="out-text">${text}</pre>`);
  const about = (rows) => fold('Details', '', `<div class="run-details"><dl>${rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl></div>`);
  const stop = '<button class="btn btn-sm" type="button" data-act="stop">Stop the job…</button>';
  const forget = '<button class="btn btn-sm btn-ghost" type="button">Take out of the list</button>';
  const JOBS = {
    running: ['sweep', 'Fatigue sweep, B1 to B3', 'running', '', 'clock', 'Started today 12:08. It stops at 16:08 at the latest, in 2 h 48 min.', stop, printed('B1: 46 coupons\nB2: 44 coupons') + went + about([['Script', '<a class="cite" href="analysis.html">sweep.py</a>'], ['Queue', 'cpu'], ['Asked for', '8 cores, 16 GB, 4 h'], ['Number there', '11482907'], ['Node', 'n6085']])],
    waiting: ['boot', 'Bootstrap of the interval', 'waiting', '', 'clock', 'Sent today 12:55. Others with more priority go first.', stop, went + about([['Script', '<a class="cite" href="analysis.html">bootstrap.py</a>'], ['Queue', 'cpu'], ['Asked for', '4 cores, 8 GB, 2 h'], ['Number there', '11482951']])],
    finished: ['mesh', 'Mesh of the scarf joint', 'finished', ' is-ok', 'check', '2 h 14 min. It made 3 files, 2.4 MB, which are still there.', `<button class="btn btn-sm btn-primary" type="button" data-act="bring">Bring its files…</button>${forget}`, printed('level 1: 12 400 elements\nlevel 2: 48 900 elements') + went + about([['Script', '<a class="cite" href="analysis.html">scarf_mesh.py</a>'], ['Queue', 'cpu'], ['Asked for', '8 cores, 16 GB, 4 h'], ['Most memory', '3.1 GB'], ['Waited', '18 min'], ['Number there', '11479210'], ['Node', 'n6102'], ['Environment', 'Python 3.12.4, module load python/3.12; its versions are not pinned']])],
    failed: ['cohesive', 'Cohesive fit', 'failed', ' is-fail', 'alert', 'It ran out of memory after 41 s: it had 2 GB. Send it again with more.', `<button class="btn btn-sm" type="button" data-act="again">Send it again…</button>${forget}`, printed('Traceback (most recent call last):\nMemoryError') + went + about([['Script', '<a class="cite" href="analysis.html">cohesive.py</a>'], ['Queue', 'short'], ['Asked for', '1 core, 2 GB, 20 min'], ['Number there', '11481377']])],
  };
  const choose = (state) => {
    const [id, name, word, tone, icon, line, acts, more] = JOBS[state];
    $$('[data-job]').forEach((r) => r.setAttribute('aria-selected', String(r.dataset.job === id)));
    $('#cp-job').innerHTML = `<article class="cp-job" aria-label="${name}"><div class="job-head"><h2 class="job-name">${name}</h2><span class="job-state${tone}">${use(icon)}${word}</span></div><p class="meta tnum">${line}</p><div class="card-actions">${acts}</div>${more}</article>`;
  };
  $$('[data-job]').forEach((r) => r.addEventListener('click', () => choose(Object.keys(JOBS).find((k) => JOBS[k][0] === r.dataset.job))));
  const page = (id) => { $('#cp-page').hidden = id !== 'cp-page'; $('#cp-none').hidden = id !== 'cp-none'; };
  window.AnalysisMenus = { computer: ['Computer', () => [{ label: 'Change…', icon: 'pencil', act: 'edit' }, { label: 'Add a computer…', icon: 'plus', act: 'new' }, null, { label: 'Take it out…', icon: 'trash', act: 'remove' }]] };
  const field = (id, label, value, mono = true, hint = '') => `<div class="dialog-field"><label class="field-label" for="${id}">${label}</label><input class="input${mono ? ' mono' : ''}" id="${id}" value="${value}">${hint ? `<p class="meta">${hint}</p>` : ''}</div>`;
  const how = field('cp-host', 'What you write after ssh', 'campus-cluster', true, 'It connects as your terminal does, with your keys and your settings. They are not read or kept here.');
  const rest = field('cp-folder', 'Folder for the work there', '/scratch/blades/kinquiria', true, 'It is made if it is not there. The nodes have to see it, which many do not do with your home folder.') + '<div class="dialog-field"><label class="field-label" for="cp-before">Lines before each job</label><textarea class="textarea mono" id="cp-before" rows="2">module load python/3.12</textarea></div>';
  const say = (icon, tone, text) => `<p class="notice${tone}" role="status">${use(icon)}<span>${text}</span></p>`;
  const cancel = ['Cancel'];
  window.AnalysisDialogs = {
    new: { title: 'Add a computer', first: '.input', inner: how, actions: [cancel, ['Connect', true, 'new-found']] },
    'new-asking': { title: 'Add a computer', first: '.input', inner: how + say('clock', '', 'Asking campus-cluster what it has…'), actions: [cancel, ['Connect', true, '', true]] },
    'new-found': { title: 'Add a computer', first: '#cp-folder', inner: how + say('check', ' is-ok', 'It has Slurm 23.11, and your account can use 4 queues.') + rest, actions: [cancel, ['Add it', true, 'no-jobs']] },
    'new-refused': { title: 'Add a computer', first: '.input', inner: how + say('alert', ' is-error', 'ssh says: Permission denied (publickey). It needs a key: nobody can type a password here. Try ssh campus-cluster in a terminal until it does not ask you anything.'), actions: [cancel, ['Connect', true]] },
    edit: { title: 'Change campus-cluster', first: '#cp-folder', inner: rest, actions: [cancel, ['Save', true]] },
    stop: { title: 'Stop this job?', role: 'alertdialog', note: '“Fatigue sweep, B1 to B3” ends on campus-cluster now. What it had written stays there. Your other jobs are not touched.', actions: [cancel, ['Stop the job', true]] },
    bring: { title: 'Bring its files', note: 'They are copied into the project. The copies there stay until you delete them.', inner: `<ul class="dialog-list" aria-label="Files">${[['results/mesh_l1.vtu', '0.6 MB', ''], ['results/mesh_l2.vtu', '1.7 MB', ''], ['results/summary.csv', '9 KB', 'you changed the one here']].map(([n, s, w], i) => `<li><label class="ask-remember"><input type="checkbox"${w ? '' : ' checked'}><span class="mono">${n}</span></label><span class="year">${w ? w + ', ' : ''}${s}</span></li>`).join('')}</ul>`, actions: [cancel, ['Bring 2 files', true, 'brought']] },
    remove: { title: 'Take campus-cluster out?', role: 'alertdialog', note: 'It is forgotten here. Nothing changes there: the 2 jobs go on, and the files stay in /scratch/blades/kinquiria.', actions: [cancel, ['Take it out', true, 'none']] },
  };
  window.AnalysisActs = {
    running() { choose('running'); }, waiting() { choose('waiting'); }, finished() { choose('finished'); }, failed() { choose('failed'); },
    unknown() { choose('running'); $('#cp-silent').hidden = false; $('.cp-job .job-state').innerHTML = use('alert') + 'not known'; $('.cp-job .meta').textContent = 'Not known since 13:02. Then it was running, since 12:08.'; $('[data-job="sweep"] .job-state').innerHTML = use('alert') + 'not known'; $('[data-job="boot"] .job-state').innerHTML = use('alert') + 'not known'; $$('[data-job="sweep"] .tnum, [data-job="boot"] .tnum').forEach((c) => { c.textContent = 'since 13:02'; }); $$('[aria-labelledby="cp-other-t"] tbody tr').forEach((r) => { $('.job-state', r).innerHTML = use('alert') + 'not known'; $('.tnum', r).textContent = 'since 13:02'; }); $('.cp-job .card-actions').hidden = true; $('#cp-meta').textContent = 'Slurm 23.11, last answer at 13:02'; },
    'no-answer'() { window.AnalysisActs.unknown(); },
    brought() { choose('finished'); $('.cp-job .meta').textContent = '2 h 14 min. It made 3 files, 2.4 MB; 2 are in the project.'; $('.cp-job .card-actions').innerHTML = `<button class="btn btn-sm" type="button" aria-haspopup="menu" aria-expanded="false">${use('folder-open')}Open its files</button><button class="btn btn-sm" type="button" data-act="bring">Bring its files…</button>${forget}`; },
    queues() { tab($('#t-queues')); }, details() { tab($('#t-det')); },
    'no-jobs'() { page('cp-page'); $('#cp-sent').hidden = true; $('#cp-nothing').hidden = false; $('.env-desc').textContent = 'Slurm'; $('#cp-job').innerHTML = '<p class="meta">Choose a job to see what it printed and what it made.</p>'; },
    none() { page('cp-none'); $('#cp-list').hidden = true; $('.main').setAttribute('aria-label', 'Computers'); $('.dock').hidden = true; },
    again() { location.href = 'analysis.html#job-cluster'; },
  };
  choose(location.hash === '#bring' ? 'finished' : 'running');
})();
