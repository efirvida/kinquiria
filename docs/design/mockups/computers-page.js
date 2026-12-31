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
  // What was never sent has nothing to delete, and goes at once.
  const forgetNow = '<button class="btn btn-sm btn-ghost" type="button">Take out of the list</button>';
  const forget = '<button class="btn btn-sm btn-ghost" type="button" data-act="forget">Take out of the list…</button>', forgetColab = forget.replace('"forget"', '"forget-colab"');
  const JOBS = {
    running: ['sweep', 'Fatigue sweep, B1 to B3', 'running', '', 'clock', 'Started today 12:08. It stops at 16:08 at the latest, in 2 h 48 min.', stop, printed('B1: 46 coupons\nB2: 44 coupons') + went + about([['Script', '<a class="cite" href="analysis.html">sweep.py</a>'], ['Queue', 'cpu'], ['Asked for', '8 cores, 16 GB, 4 h'], ['Number there', '11482907'], ['Node', 'n6085'], ['Environment', 'fatigue-fe, with the versions it had when it was sent']])],
    packing: ['boot', 'Bootstrap of the interval', 'being sent', '', 'clock', 'The environment fatigue-fe is being packed on this computer. It is done once for campus-cluster.', '', went + about([['Script', '<a class="cite" href="analysis.html">bootstrap.py</a>'], ['Queue', 'cpu'], ['Asked for', '4 cores, 8 GB, 2 h'], ['Environment', 'fatigue-fe, with the versions it had when it was sent']])],
    going: ['boot', 'Bootstrap of the interval', 'being sent', '', 'clock', 'The environment fatigue-fe is on its way. It is sent once to campus-cluster. 43 MB of about 180 MB sent.', '', went + about([['Script', '<a class="cite" href="analysis.html">bootstrap.py</a>'], ['Queue', 'cpu'], ['Asked for', '4 cores, 8 GB, 2 h'], ['Environment', 'fatigue-fe, with the versions it had when it was sent']])],
    unpacked: ['boot', 'Bootstrap of the interval', 'not sent', ' is-fail', 'alert', 'The environment fatigue-fe did not get there: no wheel of mypackage', `<button class="btn btn-sm" type="button" data-act="again">Send it again…</button>${forgetNow}`, went + about([['Script', '<a class="cite" href="analysis.html">bootstrap.py</a>'], ['Queue', 'cpu'], ['Asked for', '4 cores, 8 GB, 2 h'], ['Environment', 'fatigue-fe, with the versions it had when it was sent']])],
    waiting: ['boot', 'Bootstrap of the interval', 'waiting', '', 'clock', 'Sent today 12:55. Others with more priority go first.', stop, went + about([['Script', '<a class="cite" href="analysis.html">bootstrap.py</a>'], ['Queue', 'cpu'], ['Asked for', '4 cores, 8 GB, 2 h'], ['Number there', '11482951']])],
    finished: ['mesh', 'Mesh of the scarf joint', 'finished', ' is-ok', 'check', '2 h 14 min. It made 3 files, 2.4 MB, which are still there.', `<button class="btn btn-sm btn-primary" type="button" data-act="bring">Bring its files…</button>${forget}`, printed('level 1: 12 400 elements\nlevel 2: 48 900 elements') + went + about([['Script', '<a class="cite" href="analysis.html">scarf_mesh.py</a>'], ['Queue', 'cpu'], ['Asked for', '8 cores, 16 GB, 4 h'], ['Most memory', '3.1 GB'], ['Waited', '18 min'], ['Number there', '11479210'], ['Node', 'n6102'], ['Environment', 'Python 3.12.4, module load python/3.12; its versions are not pinned']])],
    training: ['train', 'Training of the surrogate', 'running', '', 'clock', 'Started today 12:08. It stops at 16:08 at the latest, in 2 h 48 min.', '<button class="btn btn-sm" type="button" data-act="stop-colab">Stop the job…</button>', printed('epoch 1: 0.412\nepoch 2: 0.305') + went + about([['Script', '<a class="cite" href="analysis.html">train.py</a>'], ['Machine', 'T4'], ['Asked for', '2 cores, 12 GB, 1 GPU, 4 h']])],
    trained: ['first', 'First training', 'finished', ' is-ok', 'check', '2 h 14 min. It made 2 files, 1.7 MB. They are on this computer, and not in the project yet.', `<button class="btn btn-sm btn-primary" type="button" data-act="bring-colab">Bring its files…</button>${forgetColab}`, printed('epoch 9: 0.118') + went + about([['Script', '<a class="cite" href="analysis.html">train.py</a>'], ['Machine', 'T4'], ['Asked for', '2 cores, 12 GB, 1 GPU, 4 h'], ['Most memory', '3.1 GB'], ['Environment', 'Python 3.13.18; its versions are not pinned']])],
    refused: ['large', 'Training, all batches', 'not sent', ' is-fail', 'alert', 'Colab did not take it. It says: Backend rejected accelerator \'A100\'.', `<button class="btn btn-sm" type="button" data-act="again">Send it again…</button>${forgetNow}`, went + about([['Script', '<a class="cite" href="analysis.html">train.py</a>'], ['Machine', 'A100'], ['Asked for', '1 GPU, 4 h']])],
    fitting: ['fit', 'Fit of all batches', 'running', '', 'clock', 'Started today 12:08. It stops at 16:08 at the latest, in 2 h 48 min.', stop, printed('batch 1 of 6\nbatch 2 of 6') + went + about([['Script', '<a class="cite" href="analysis.html">sweep.py</a>'], ['Asked for', '16 cores, 4 h'], ['Process there', '48213']])],
    fitted: ['mesh', 'Mesh of the scarf joint', 'finished', ' is-ok', 'check', '2 h 14 min. It made 3 files, 2.4 MB, which are still there.', `<button class="btn btn-sm btn-primary" type="button" data-act="bring">Bring its files…</button>${forget}`, printed('level 1: 12 400 elements\nlevel 2: 48 900 elements') + went + about([['Script', '<a class="cite" href="analysis.html">scarf_mesh.py</a>'], ['Asked for', '8 cores, 4 h'], ['Most memory', '3.1 GB'], ['Process there', '40127'], ['Environment', 'Python 3.12.4; its versions are not pinned']])],
    restarted: ['cohesive', 'Cohesive fit', 'failed', ' is-fail', 'alert', 'The computer was restarted after 41 s. Send it again.', `<button class="btn btn-sm" type="button" data-act="again">Send it again…</button>${forget}`, printed('batch 1 of 6') + went + about([['Script', '<a class="cite" href="analysis.html">cohesive.py</a>'], ['Asked for', '1 core, 20 min'], ['Process there', '39004'], ['Environment', 'lab-tower; its versions are not pinned']])],
    failed: ['cohesive', 'Cohesive fit', 'failed', ' is-fail', 'alert', 'It ran out of memory after 41 s: it had 2 GB. Send it again with more.', `<button class="btn btn-sm" type="button" data-act="again">Send it again…</button>${forget}`, printed('Traceback (most recent call last):\nMemoryError') + went + about([['Script', '<a class="cite" href="analysis.html">cohesive.py</a>'], ['Queue', 'short'], ['Asked for', '1 core, 2 GB, 20 min'], ['Number there', '11481377']])],
  };
  // The others of the account: what the queue says of them, and what the person does with them.
  const act = (label, name) => `<button class="btn btn-sm" type="button"${name ? ` data-act="${name}"` : ''}>${label}</button>`;
  const from = '<code>/scratch/blades/wake</code>', sent = (n) => `<code>sbatch fine.slurm ${n}</code>`;
  const said = (text) => printed(text).replace('<details class="ref-fold"', '<details class="ref-fold" open');
  const asks = (n, node) => about([['Queue', 'long'], ['Asked for', '48 cores in 1 node, 384G, 10 d'], ['Number there', n], ...(node ? [['Node', node]] : []), ['Folder', from], ['Sent with', sent(n.slice(-1))]]);
  Object.assign(JOBS, {
    other: ['fine3', 'wake_fine_03', 'running', '', 'clock', 'Running for 3 d 4 h. It can take 10 d.', act('Stop the job…', 'stop-other'), said('Time = 118.2\nTime = 118.4') + asks('11400001', 'n6085')],
    'other-waiting': ['fine4', 'wake_fine_04', 'waiting', '', 'clock', 'Waiting for 2 d. Others with more priority go first.', act('Hold') + act('Change…', 'change-job') + act('Stop the job…', 'stop-other'), asks('11400002')],
    'other-held': ['fine4', 'wake_fine_04', 'held', '', 'lock', 'Waiting for 2 d. It is held: it does not start until it is let go.', act('Let it go') + act('Change…', 'change-job') + act('Stop the job…', 'stop-other'), asks('11400002')],
    past: ['coarse2', 'wake_coarse_02', 'finished', ' is-ok', 'check', 'It took 1 d 2 h.', act('Send it again…', 'again-job'), said('Time = 240\nEnd') + asks('11390002', 'n6102')],
    'past-failed': ['coarse1', 'wake_coarse_01', 'failed', ' is-fail', 'alert', 'It ended with code 1 after 41 s.', act('Send it again…', 'again-job'), said('cannot open file constant/mesh') + asks('11390001', 'n6102')],
  });
  JOBS.waiting[6] = act('Hold') + act('Change…', 'change-job') + stop;
  const choose = (state) => {
    const [id, name, word, tone, icon, line, acts, more] = JOBS[state];
    $$('[data-job]').forEach((r) => r.setAttribute('aria-selected', String(r.dataset.job === id)));
    $('#cp-job').innerHTML = `<article class="cp-job" aria-label="${name}"><div class="job-head"><h2 class="job-name">${name}</h2><span class="job-state${tone}">${use(icon)}${word}</span></div><p class="meta tnum">${line}</p>${acts ? `<div class="card-actions">${acts}</div>` : ''}${more}</article>`;
  };
  $$('[data-job]').forEach((r) => r.addEventListener('click', () => choose(Object.keys(JOBS).find((k) => JOBS[k][0] === r.dataset.job))));
  const page = (id) => { $('#cp-page').hidden = id !== 'cp-page'; $('#cp-none').hidden = id !== 'cp-none'; };
  window.AnalysisMenus = { computer: ['Computer', () => [{ label: 'Change…', icon: 'pencil', act: 'edit' }, { label: 'Add a computer…', icon: 'plus', act: 'new' }, null, { label: 'Take it out…', icon: 'trash', act: 'remove' }]] };
  const field = (id, label, value, mono = true, hint = '') => `<div class="dialog-field"><label class="field-label" for="${id}">${label}</label><input class="input${mono ? ' mono' : ''}" id="${id}" value="${value}">${hint ? `<p class="meta">${hint}</p>` : ''}</div>`;
  // What is added: the same window for both, with this choice first.
  const kind = (on) => `<div class="dialog-field"><label class="field-label" for="cp-kind">What it is</label><select class="select" id="cp-kind">${['A computer by SSH', 'Google Colab'].map((o) => `<option${o === on ? ' selected' : ''}>${o}</option>`).join('')}</select></div>`;
  const command = (line) => `<div class="command"><code class="mono">${line}</code><button class="btn btn-sm" type="button">${use('copy')}Copy</button></div>`;
  const google = kind('Google Colab') + '<p class="meta">Each job has a machine of Google, with your Google account. The files that the job needs go to Google. The machine ends with the job.</p>';
  const lines = '<div class="dialog-field"><label class="field-label" for="cp-before">Lines before each job</label><textarea class="textarea mono" id="cp-before" rows="2"></textarea></div>';
  const blank = (id, label, value, holder, more = '') => `<div class="dialog-field"><label class="field-label" for="${id}">${label}</label><input class="input mono" id="${id}" value="${value}" placeholder="${holder}"${more}></div>`;
  // How it is reached: what is left empty is as the ssh settings of the person say.
  const reach = (host, name) => `<div class="cp-pair">${blank('cp-host', 'Server', host, 'login.example.org')}${blank('cp-port', 'Port', '', '22', ' inputmode="numeric"')}${blank('cp-user', 'User', '', '')}${name ? `<div class="dialog-field"><label class="field-label" for="cp-called">${name}</label><input class="input" id="cp-called" placeholder="${host}"></div>` : ''}</div>`
    + `<div class="dialog-field"><label class="field-label" for="cp-keyfile">Key file</label><span class="cp-key"><input class="input mono" id="cp-keyfile" placeholder="~/.ssh/id_ed25519"><button class="btn" type="button">Choose…</button></span><p class="meta">What you leave empty is taken from the ssh settings of this computer. The key is not read or copied here.</p></div>`
    + `<details class="ref-fold"><summary>${use('chevron-right').replace('class="i"', 'class="i i-sm twisty"')}<span class="label">More</span><span class="meta">through another server</span></summary><div class="dialog-field"><label class="field-label" for="cp-through">Go through this server first</label><input class="input mono" id="cp-through" placeholder="user@gateway.example.org"><p class="meta">For a computer that is only reached from inside its network.</p></div></details>`;
  // What Colab needs of this computer, looked at as soon as it is chosen and again when the person comes back.
  const step = (done, title, body) => `<li${done ? ' class="is-done"' : ''}>${use(done ? 'check-circle' : 'circle-dashed')}<div><p class="cp-step">${title}</p>${body}</div></li>`;
  const p = (text) => `<p class="meta">${text}</p>`;
  const steps = (program, account) => `<ol class="cp-steps" aria-label="What it needs">${step(!program, 'The program of Google, colab', program || p(account ? 'It is here.' : 'It is here, 0.8.1.'))}${step(!account, 'Your Google account', account || p('You are signed in.'))}</ol>`;
  // The page of Google opens in the person's browser, and the code that it shows is pasted here.
  const signing = p('A page of Google opens in your browser. Sign in there, and it shows a code: paste it here. The password is only for Google: it is not asked or kept here.');
  const sign = (state) => `<form class="cp-sign">${state === 'open' ? '<div class="dialog-field"><label class="field-label" for="cp-code">The code of the page</label><span class="cp-key"><input class="input mono" id="cp-code" autocomplete="off"><button class="btn" type="submit" disabled>Sign in</button></span></div>' : ''}${state === 'wrong' ? `<p class="notice is-error" role="alert">${use('alert')}<span>Google did not take that code. Each code is good once: open the page again and copy the new one.</span></p>` : ''}<button class="btn" type="button" id="cp-open">${use('external')}${state === '' ? 'Continue in the browser' : 'Open the page again'}</button></form>`;
  const after = p('After the program. The password is only for Google: it is not asked or kept here.');
  const how = kind('A computer by SSH') + reach('campus-cluster', 'Name here');
  const rest = field('cp-folder', 'Folder for the work there', '/scratch/blades/kinquiria', true, 'It is made if it is not there. The nodes have to see it, which many do not do with your home folder.') + '<div class="dialog-field"><label class="field-label" for="cp-before">Lines before each job</label><textarea class="textarea mono" id="cp-before" rows="2">module load python/3.12</textarea></div>';
  // With no queue there are no nodes that have to see the folder.
  const plainRest = rest.replace(' The nodes have to see it, which many do not do with your home folder.', '').replace('/scratch/blades/kinquiria', '/home/blades/kinquiria').replace('>module load python/3.12<', '><');
  const say = (icon, tone, text) => `<p class="notice${tone}" role="status">${use(icon)}<span>${text}</span></p>`;
  const cancel = ['Cancel'];
  const options = (list, on) => list.map((o) => `<option${o === on ? ' selected' : ''}>${o}</option>`).join('');
  const change = (queue, most, time) => `<div class="dialog-field"><label class="field-label" for="cj-queue">Queue</label><select class="select" id="cj-queue">${options(['short', 'cpu', 'long', 'gpu'], queue)}</select></div><div class="dialog-field"><label class="field-label" for="cj-time">Longest time</label><span class="cp-key"><input class="input" id="cj-time" inputmode="decimal" value="${time}"><select class="select" aria-label="Unit of the time">${options(['minutes', 'hours', 'days'], 'days')}</select></span><p class="meta">${queue} gives ${most} at most.</p></div>`;
  window.AnalysisDialogs = {
    new: { title: 'Add a computer', first: '.input', inner: how, actions: [cancel, ['Connect', true, 'new-found']] },
    'new-asking': { title: 'Add a computer', first: '.input', inner: how + say('clock', '', 'Asking campus-cluster what it has…'), actions: [cancel, ['Connect', true, '', true]] },
    'new-found': { title: 'Add a computer', first: '#cp-folder', inner: how + say('check', ' is-ok', 'It has Slurm 23.11, and your account can use 4 queues.') + rest, actions: [cancel, ['Add it', true, 'no-jobs']] },
    'new-ssh-found': { title: 'Add a computer', first: '#cp-folder', inner: how.replaceAll('campus-cluster', 'lab-tower') + say('check', ' is-ok', 'It has no queue: a job starts at once. Ubuntu 24.04.1 LTS, 64 cores and 251 GB of memory.') + plainRest, actions: [cancel, ['Add it', true, 'ssh']] },
    'ssh-edit': { title: 'Change lab-tower', first: '#cp-host', inner: reach('lab-tower') + plainRest, actions: [cancel, ['Save', true]] },
    'new-refused': { title: 'Add a computer', first: '.input', inner: how + say('alert', ' is-error', 'ssh says: Permission denied (publickey). It needs a key: nobody can type a password here. Try this in a terminal until it does not ask you anything:') + command('ssh campus-cluster'), actions: [cancel, ['Connect', true]] },
    'new-colab': { title: 'Add a computer', first: '.select', inner: google + steps(p('Looking…'), after), actions: [cancel, ['Look again', true, 'new-colab-found', true]] },
    'new-colab-found': { title: 'Add a computer', first: '#cp-before', inner: google + steps('', '') + lines, actions: [cancel, ['Add it', true, 'colab']] },
    'new-colab-missing': { title: 'Add a computer', first: '.select', inner: google + steps(p('It is not on this computer. Run this in a terminal:') + command('uv tool install google-colab-cli'), after), actions: [cancel, ['Look again', true, 'new-colab-found']] },
    'new-colab-uv': { title: 'Add a computer', first: '.select', inner: google + steps(p('It is installed with uv, and neither is on this computer. Run these in a terminal, one after the other:') + command('curl -LsSf https://astral.sh/uv/install.sh | sh') + command('~/.local/bin/uv tool install google-colab-cli'), after), actions: [cancel, ['Look again', true, 'new-colab-found']] },
    'new-colab-out': { title: 'Add a computer', first: '.select', inner: google + steps('', signing + sign('')), actions: [cancel, ['Look again', true, 'new-colab-found']] },
    'new-colab-code': { title: 'Add a computer', first: '#cp-code', inner: google + steps('', signing + sign('open')), actions: [cancel, ['Look again', true, 'new-colab-found']] },
    'new-colab-wrong': { title: 'Add a computer', first: '#cp-open', inner: google + steps('', signing + sign('wrong')), actions: [cancel, ['Look again', true, 'new-colab-found']] },
    'stop-colab': { title: 'Stop this job?', role: 'alertdialog', note: '“Training of the surrogate” ends now, and its machine is given back. What it had written is lost. Your other machines are not touched.', actions: [cancel, ['Stop the job', true]] },
    'bring-colab': { title: 'Bring its files', note: 'They are copied into the project. The application keeps its own copy until you take the job out of the list.', inner: `<ul class="dialog-list" aria-label="Files">${[['results/loss.csv', '9 KB'], ['results/model.npz', '1.7 MB']].map(([n, s]) => `<li><label class="ask-remember"><input type="checkbox" checked><span class="mono">${n}</span></label><span class="year">${s}</span></li>`).join('')}</ul>`, actions: [cancel, ['Bring 2 files', true]] },
    edit: { title: 'Change campus-cluster', first: '#cp-host', inner: reach('campus-cluster') + rest, actions: [cancel, ['Save', true]] },
    stop: { title: 'Stop this job?', role: 'alertdialog', note: '“Fatigue sweep, B1 to B3” ends on campus-cluster now. What it had written stays there. Your other jobs are not touched.', actions: [cancel, ['Stop the job', true]] },
    bring: { title: 'Bring its files', note: 'They are copied into the project. The copies there stay until you delete them.', inner: `<ul class="dialog-list" aria-label="Files">${[['results/mesh_l1.vtu', '0.6 MB', ''], ['results/mesh_l2.vtu', '1.7 MB', ''], ['results/summary.csv', '9 KB', 'you changed the one here']].map(([n, s, w], i) => `<li><label class="ask-remember"><input type="checkbox"${w ? '' : ' checked'}><span class="mono">${n}</span></label><span class="year">${w ? w + ', ' : ''}${s}</span></li>`).join('')}</ul>`, actions: [cancel, ['Bring 2 files', true, 'brought']] },
    forget: { title: 'Take it out of the list?', role: 'alertdialog', note: '“Mesh of the scarf joint” is forgotten here. It made 3 files, and 2 of them are in the project; those stay.', inner: '<label class="ask-remember"><input type="checkbox"><span>Delete its folder on campus-cluster too</span></label>', actions: [cancel, ['Take it out', true]] },
    'forget-colab': { title: 'Take it out of the list?', role: 'alertdialog', note: '“First training” is forgotten, and the copies that the application keeps of its files are deleted. It made 2 files, and 0 of them are in the project; those stay.', actions: [cancel, ['Take it out', true]] },
    'change-job': { title: 'Change wake_fine_04', first: '.select', note: 'Only while it waits. Some queues do not let you ask for more time than it had.', inner: change('cpu', '4 days', 2), actions: [cancel, ['Change it', true]] },
    'change-long': { title: 'Change wake_fine_04', first: '.select', note: 'Only while it waits. Some queues do not let you ask for more time than it had.', inner: change('cpu', '4 days', 10), actions: [cancel, ['Change it', true, '', true]] },
    'again-job': { title: 'Send wake_coarse_02 again', first: '.input', note: 'It is a new job of campus-cluster, sent from /scratch/blades/wake.', inner: field('aj-line', 'The line that sends it', 'sbatch fine.slurm 2', true, 'The queue does not keep the values that were written before it: write them again, as in LEVEL=2 sbatch …'), actions: [cancel, ['Send it', true]] },
    'stop-other': { title: 'Stop this job?', role: 'alertdialog', note: '“wake_fine_03” ends on campus-cluster now. What it had written stays there. Your other jobs are not touched.', actions: [cancel, ['Stop the job', true]] },
    drop: { title: 'Delete the environments there?', role: 'alertdialog', note: 'It frees 900 MB on campus-cluster. The next job that needs one sends it again. Your files and jobs stay.', actions: [cancel, ['Delete them', true]] },
    remove: { title: 'Take campus-cluster out?', role: 'alertdialog', note: 'It is forgotten here. Nothing changes there: the 2 jobs go on, and the files stay in /scratch/blades/kinquiria.', actions: [cancel, ['Take it out', true, 'none']] },
  };
  const rows = (list, choose) => {
    $('#cp-sent tbody').innerHTML = list.map(([id, name, tone, icon, word, third, time]) => `<tr class="is-link" data-job="${id}" aria-selected="false"><td class="cell-title"><button class="cp-name" type="button">${name}</button></td><td><span class="job-state${tone}">${use(icon)}${word}</span></td><td>${third}</td><td class="tnum">${time}</td></tr>`).join('');
    $$('#cp-sent [data-job]').forEach((r) => r.addEventListener('click', () => choose(r.dataset.job)));
  };
  const facts = (list) => list.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
  // A computer with no queue (ADR-0087 decision 2): the same page, with what the computer has in the place of queues.
  const ssh = (state = 'fitting') => {
    $('.env-name').textContent = $('.env-title-row h1').textContent = 'lab-tower';
    $('.env-desc').textContent = 'No queue, 1 running';
    $('.main').setAttribute('aria-label', 'Computer lab-tower');
    $('#cp-meta').textContent = 'Ubuntu 24.04.1 LTS, asked at 13:20, 640 GB free';
    $('#t-queues').textContent = 'Computer';
    $$('#cp-jobs th:nth-child(3)').forEach((c) => { c.textContent = 'Cores'; });
    rows([['fit', 'Fit of all batches', '', 'clock', 'running', '16', '1 h 12 min of 4 h'], ['mesh', 'Mesh of the scarf joint', ' is-ok', 'check', 'finished', '8', '2 h 14 min'], ['cohesive', 'Cohesive fit', ' is-fail', 'alert', 'failed', '1', '41 s']], (id) => choose({ fit: 'fitting', mesh: 'fitted', cohesive: 'restarted' }[id]));
    $('[aria-labelledby="cp-other-t"]').remove(); $('[aria-labelledby="cp-past-t"]').remove();
    $('#cp-queues').innerHTML = `<p class="meta">It has no queue: a job starts at once, beside what others do there. Nothing shares out the cores, so ask for some of the free ones.</p><div class="run-details"><dl>${facts([['System', 'Ubuntu 24.04.1 LTS'], ['Cores', '64, 19 in use'], ['Memory', '251 GB, 180 GB free'], ['GPUs', '2']])}</dl></div>`;
    $('#cp-details dl').innerHTML = facts([['Connection', '<code>ssh lab-tower</code>, with your keys and your settings'], ['Folder there', '<code>/home/blades/kinquiria</code>, 61 MB'], ['Free there', '640 GB of 2 TB'], ['Before each job', 'nothing'], ['Asked', 'once a minute, while a job runs'], ['Runs with', 'your account there; it is not a sandbox']]);
    $('#cp-details [data-act="edit"]').dataset.act = 'ssh-edit';
    choose(state);
  };
  // Google Colab (ADR-0087 decision 2): the same page, with machines in the place of queues.
  const colab = () => {
    $('.env-name').textContent = $('.env-title-row h1').textContent = 'Google Colab';
    $('.env-desc').textContent = 'With your Google account, 1 running';
    $('.main').setAttribute('aria-label', 'Computer Google Colab');
    $('#cp-meta').textContent = 'colab 0.8.1, asked at 13:20';
    $('#t-queues').textContent = 'Machines';
    $$('#cp-jobs th:nth-child(3)').forEach((c) => { c.textContent = 'Machine'; });
    rows([['train', 'Training of the surrogate', '', 'clock', 'running', 'T4', '1 h 12 min of 4 h'], ['first', 'First training', ' is-ok', 'check', 'finished', 'T4', '2 h 14 min'], ['large', 'Training, all batches', ' is-fail', 'alert', 'not sent', 'A100', '']], (id) => choose({ train: 'training', first: 'trained', large: 'refused' }[id]));
    $('[aria-labelledby="cp-other-t"]').remove(); $('[aria-labelledby="cp-past-t"]').remove();
    $('#cp-queues').innerHTML = '<p class="meta">Each job has a machine of its own, which ends with it. Google gives CPU and T4 to any account when there are some free. The others need a plan that you pay.</p><div class="tbl"><table class="table" aria-label="Machines"><colgroup><col><col style="width:220px"><col style="width:190px"></colgroup><thead><tr><th scope="col">Machine</th><th scope="col">What it has</th><th scope="col">Longest time</th></tr></thead><tbody>' + [['CPU', '2 cores, 12 GB'], ['T4', '2 cores, 12 GB, 1 GPU'], ['L4', '1 GPU'], ['A100', '1 GPU']].map(([a, b]) => `<tr><td class="cell-title">${a}</td><td>${b}</td><td>12 hours</td></tr>`).join('') + '</tbody></table></div>';
    $('#cp-details dl').innerHTML = facts([['Connection', '<code>colab</code>, the program of Google, with your Google account'], ['Before each job', 'nothing'], ['Asked', 'once a minute, while a job runs'], ['When a job ends', 'what it made is copied to this computer, and its machine is given back'], ['If the application is closed then', 'Google ends a machine that does nothing after a while, and what the job made is lost']]);
    choose('training');
  };
  const bootRow = (tone, icon, word) => { const row = $('[data-job="boot"]'); $('.job-state', row).className = `job-state${tone}`; $('.job-state', row).innerHTML = use(icon) + word; $('td:last-child', row).textContent = ''; };
  window.AnalysisActs = {
    stays() { $('#cp-stays').hidden = false; $('#cp-work').setAttribute('aria-disabled', 'true'); $('#cp-work').title = 'The settings of this project keep it on this computer.'; },
    ssh() { ssh(); }, 'ssh-finished'() { ssh('fitted'); }, 'ssh-failed'() { ssh('restarted'); },
    'ssh-computer'() { ssh(); tab($('#t-queues')); }, 'ssh-details'() { ssh(); tab($('#t-det')); },
    colab, 'colab-finished'() { colab(); choose('trained'); }, 'colab-refused'() { colab(); choose('refused'); },
    // The person is not signed in any more: it is done from here.
    'colab-signed-out'() {
      colab(); $('#cp-silent').hidden = false;
      $('#cp-silent .conflict-title').textContent = 'Google Colab has not answered since 13:02';
      $('#cp-silent p').textContent = 'What its jobs do now is not known. They go on there without this computer. Colab says: nobody is signed in';
      $('#cp-silent .conflict-body').insertAdjacentHTML('beforeend', sign(''));
      $('.cp-job .job-state').innerHTML = $('[data-job="train"] .job-state').innerHTML = use('alert') + 'not known';
      $('.cp-job .meta').textContent = 'Not known since 13:02. Then it was running, since 12:08.';
      $('[data-job="train"] .tnum').textContent = 'since 13:02';
      $('.cp-job .card-actions').remove(); $('#cp-meta').textContent = 'colab 0.8.1, last answer at 13:02';
    },
    'colab-machines'() { colab(); tab($('#t-queues')); }, 'colab-details'() { colab(); tab($('#t-det')); },
    other() { choose('other'); }, 'other-waiting'() { choose('other-waiting'); }, past() { choose('past'); }, 'past-failed'() { choose('past-failed'); },
    'other-held'() { choose('other-held'); $('[data-job="fine4"] .job-state').innerHTML = use('lock') + 'held'; },
    running() { choose('running'); }, waiting() { choose('waiting'); },
    packing() { choose('packing'); bootRow('', 'clock', 'being sent'); }, going() { choose('going'); bootRow('', 'clock', 'being sent'); }, unpacked() { choose('unpacked'); bootRow(' is-fail', 'alert', 'not sent'); }, finished() { choose('finished'); }, failed() { choose('failed'); },
    unknown() { choose('running'); $('#cp-silent').hidden = false; $('.cp-job .job-state').innerHTML = use('alert') + 'not known'; $('.cp-job .meta').textContent = 'Not known since 13:02. Then it was running, since 12:08.'; $('[data-job="sweep"] .job-state').innerHTML = use('alert') + 'not known'; $('[data-job="boot"] .job-state').innerHTML = use('alert') + 'not known'; $$('[data-job="sweep"] .tnum, [data-job="boot"] .tnum').forEach((c) => { c.textContent = 'since 13:02'; }); $$('[aria-labelledby="cp-other-t"] tbody tr').forEach((r) => { $('.job-state', r).innerHTML = use('alert') + 'not known'; $('.tnum', r).textContent = 'since 13:02'; }); $('.cp-job .card-actions').hidden = true; $('#cp-meta').textContent = 'Slurm 23.11, last answer at 13:02'; },
    'no-answer'() { window.AnalysisActs.unknown(); },
    brought() { choose('finished'); $('.cp-job .meta').textContent = '2 h 14 min. It made 3 files, 2.4 MB; 2 are in the project.'; $('.cp-job .card-actions').innerHTML = `<button class="btn btn-sm" type="button" aria-haspopup="menu" aria-expanded="false">${use('folder-open')}Open its files</button><button class="btn btn-sm" type="button" data-act="bring">Bring its files…</button>${forget}`; },
    queues() { tab($('#t-queues')); }, details() { tab($('#t-det')); },
    'no-jobs'() { page('cp-page'); $('#cp-sent').hidden = true; $('#cp-nothing').hidden = false; $('.env-desc').textContent = 'Slurm'; $('#cp-job').innerHTML = '<p class="meta">Choose a job to see what it printed and what it made.</p>'; },
    none() { page('cp-none'); $('#cp-list').hidden = true; $('.main').setAttribute('aria-label', 'Computers'); $('.main').classList.add('is-alone'); $('.dock').hidden = true; },
    again() { location.href = 'analysis.html#job-cluster'; },
  };
  if (location.hash === '#drop') tab($('#t-det'));
  if (location.hash === '#ssh-edit') ssh(); else if (location.hash === '#forget') window.AnalysisActs.brought(); else if (/^#(stop|bring|forget)-colab$/.test(location.hash)) { colab(); if (location.hash !== '#stop-colab') choose('trained'); } else if (/^#(change|again|stop)-(job|long|other)$/.test(location.hash)) choose({ '#stop-other': 'other', '#again-job': 'past' }[location.hash] ?? 'other-waiting'); else choose(location.hash === '#bring' ? 'finished' : 'running');
})();
