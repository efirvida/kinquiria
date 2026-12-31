/* Analysis in a folder of another computer (ADR-0108, decision 14): its files, a file open, and choosing the folder. Loaded before analysis-place.js. */
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const use = (n, c = 'i') => `<svg class="${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const TREE = [['case', 0, 'closed'], ['logs', 0, 'closed'], ['scripts', 0, 'open'], ['joint.sh', 1], ['mesh_levels.slurm', 1], ['read_forces.py', 1], ['README.md', 0]];
  const SEEN = { '#table': 'forces.csv', '#opening': 'forces.csv', '#large': 'forces.csv', '#opening-large': 'forces.csv', '#picture': 'wake.svg' }[location.hash];
  if (SEEN) TREE.splice(6, 0, [SEEN, 0]);
  const TEXT = `#!/bin/bash
#SBATCH --job-name=scarf-mesh
#SBATCH --partition=cpu
#SBATCH --time=04:00:00
#SBATCH --ntasks=48
#SBATCH --output=logs/%x-%j.out

module load openmpi/4.1
source scripts/joint.sh

LEVEL="\${LEVEL:-2}"
make_mesh "$LEVEL"
srun ./solve --case case --level "$LEVEL"
python3 scripts/read_forces.py "logs/$SLURM_JOB_ID"`;
  const cancel = ['Cancel'];
  const select = (id, label, options) => `<div class="dialog-field"><label class="field-label" for="${id}">${label}</label><select class="select" id="${id}">${options.map((o) => `<option>${o}</option>`).join('')}</select></div>`;
  const folders = (list) => `<ul class="an-folders" aria-label="Folders in /home/blades">${list.map((n) => `<li><button class="tree-row" type="button">${FileIcons.folder(n)}<span class="label">${n}</span></button></li>`).join('')}</ul>`;
  const where = (path, below, unseen) => select('af-computer', 'Computer', ['campus-cluster', 'lab-tower'])
    + `<div class="dialog-field"><label class="field-label" for="af-path">Folder</label><span class="cp-key"><button class="btn btn-icon" type="button" aria-label="Folder above" title="Folder above"${unseen ? ' disabled' : ''}>${use('arrow-up')}</button><input class="input mono" id="af-path" value="${path}" spellcheck="false"></span></div>${below}`;
  const note = 'Its files stay there. You open, change and save them there.';
  const choose = (path, below, unseen, off) => ({ title: 'Work in a folder of another computer', first: '#af-path', note, inner: where(path, below, unseen), actions: [cancel, ['Open this folder', true, '', off]] });
  // A machine of Google Colab: it is made for the folder, and its files end with it.
  const colab = (making) => ({ title: 'Work in a folder of another computer', first: '#af-machine', note: 'Google gives you a machine for this folder. It begins empty, and its files end with it: copy to the project what you want to keep.', inner: (select('af-computer', 'Computer', ['Google Colab', 'campus-cluster', 'lab-tower']) + select('af-machine', 'Machine', ['CPU, 2 cores, 12 GB', 'T4, 1 GPU', 'L4, 1 GPU', 'A100, 1 GPU']).replace('</select>', '</select><p class="meta">Which ones you can have depends on your plan with Google.</p>')).replaceAll('<select ', making ? '<select disabled ' : '<select ') + (making ? `<p class="notice" role="status">${use('clock')}<span>Asking Google for the machine…</span></p>` : ''), actions: [cancel, ['Get the machine', true, '', making]] });
  const ofColab = /^#(colab-place|colab-ended|give-back)$/.test(location.hash);
  if (ofColab) { const b = $('[data-menu="place"]'); b.title = '/content'; $('.label', b).textContent = 'content'; $('.meta', b).textContent = 'Google Colab'; const m = $('.an-mods'); m.removeAttribute('title'); $('.meta', m).remove(); $('#af-tree').setAttribute('aria-label', 'Files of content'); }
  // What the analysis needs goes there from the project.
  const send = (below = '', busy = false) => ({ title: 'Copy from the project', first: '#ft-what', note: 'The files of the project stay as they are.', inner: `<div class="dialog-field"><label class="field-label" for="ft-what">File or folder of the project</label><input class="input mono" id="ft-what" value="data/coupons" list="ft-files" spellcheck="false"${busy ? ' disabled' : ''}><datalist id="ft-files"><option value="data/coupons"></option><option value="data/coupons/b1.csv"></option></datalist></div><div class="dialog-field"><label class="field-label" for="ft-to">Folder of scarf-joint</label><input class="input mono" id="ft-to" value="data" spellcheck="false"${busy ? ' disabled' : ''}><p class="meta">It is made if it is not there.</p></div>${below}`, actions: [cancel, ['Copy', true, '', busy]] });
  // The modules that are loaded before what is run in the folder, in their order.
  const MODS = ['gcc/9.4.0', 'gcc/12.2.0', 'hdf5/1.14.0', 'openfoam/v2312', 'openmpi/4.1.4', 'openmpi/4.1.6', 'python/3.11', 'python/3.12'];
  const modules = ({ on = ['openmpi/4.1.4', 'python/3.12'], find = '', said = '', wait = false } = {}) => ({ title: 'Modules of scarf-joint', first: '#fm-find', note: 'They are loaded before each run in this folder, in this order. A batch script gets them too.', inner:
    `<div class="dialog-field"><span class="field-label">Loaded before each run</span>${on.length ? `<ul class="fm-chosen" aria-label="Loaded before each run">${on.map((m) => `<li class="chip"><span>${m}</span><button class="btn btn-ghost btn-icon btn-sm" type="button" aria-label="Take ${m} out" title="Take ${m} out">${use('x', 'i i-sm')}</button></li>`).join('')}</ul>` : '<p class="meta">None yet. Choose them in the list.</p>'}</div>`
    + `<div class="dialog-field"><label class="field-label" for="fm-find">Find a module</label><input class="input" id="fm-find" type="search" value="${find}" spellcheck="false"${wait ? ' disabled' : ''}></div>`
    + (wait ? `<p class="notice" role="status">${use('clock')}<span>Asking campus-cluster which it has. The first time it can take a while.</span></p>`
      : `<ul class="an-folders is-modules" aria-label="Modules of campus-cluster">${MODS.filter((m) => m.includes(find)).map((m) => `<li><button class="tree-row" type="button" aria-pressed="${on.includes(m)}"><span class="label">${m}</span>${on.includes(m) ? use('check') : ''}</button></li>`).join('')}</ul><div class="fm-known"><p class="meta">8 modules, asked today 13:20</p><button class="btn btn-sm btn-ghost" type="button">Ask again</button></div>`)
    + `<div class="dialog-field"><label class="field-label" for="fm-after">Lines after them</label><textarea class="textarea mono" id="fm-after" rows="2" spellcheck="false" placeholder="source tools/bashrc"></textarea></div><div class="fm-try"><button class="btn btn-sm" type="button"${on.length ? '' : ' disabled'}>Try them</button></div>${said}`, actions: [cancel, ['Save', true]] });
  // The panel has the ones that are saved for the folder.
  const saved = { '#modules-empty': [], '#modules-asking': [], '#modules-none': [], '#modules-good': ['openfoam/v2312'], '#modules-bad': ['hdf5/1.14.0'] }[location.hash];
  if (saved) { const b = $('.an-mods'); if (saved.length) { b.title = saved.join(', '); $('.meta', b).textContent = saved.length; } else { b.removeAttribute('title'); $('.meta', b).remove(); } }
  const LINE = 'sbatch scripts/mesh_levels.slurm';
  // A file or a folder of there, copied into the project with where it comes from.
  const copy = (what, about, { to = 'data/scarf-joint', below = '', off = false, busy = false } = {}) => ({ title: `Copy ${what} to the project`, first: '#fc-to', note: 'Where it comes from is written down with it: the computer, the folder and what was run.', inner: `<p class="meta tnum" id="fc-about">${about}</p><div class="dialog-field"><label class="field-label" for="fc-to">Folder of the project</label><input class="input mono" id="fc-to" value="${to}" spellcheck="false"${busy ? ' disabled' : ''}><p class="meta">It is made if it is not there.</p></div>${below}`, actions: [cancel, ['Copy', true, '', off]] });
  window.AnalysisDialogs = {
    copy: copy('joint.sh', '1.2 kB'),
    'copy-folder': copy('logs', '14 files, 48 MB'),
    'copy-asking': copy('logs', 'Counting its files…', { off: true }),
    'copy-going': copy('logs', '14 files, 48 MB', { off: true, busy: true, below: `<p class="notice" role="status">${use('clock')}<span>19 MB of 48 MB copied.</span></p>` }),
    'copy-other': copy('joint.sh', '1.2 kB', { below: `<p class="notice is-error" role="alert">${use('alert')}<span>data/scarf-joint/joint.sh is another file, or it was changed here. Choose another folder.</span></p>` }),
    modules: modules(),
    'modules-empty': modules({ on: [] }),
    'modules-find': modules({ find: 'open' }),
    'modules-asking': modules({ on: [], wait: true }),
    'modules-good': modules({ on: ['openfoam/v2312'], said: `<p class="notice is-ok" role="status">${use('check')}<span>That works. This is loaded too: openmpi/4.1.4.</span></p>` }),
    'modules-bad': modules({ on: ['hdf5/1.14.0'], said: `<div class="notice is-error" role="alert">${use('alert')}<div class="conflict-body"><p>That does not work. campus-cluster says:</p><pre class="out-text">The following module(s) are unknown: "zlib/1.2"</pre></div></div>` }),
    'modules-none': { title: 'Modules of scarf-joint', first: '#fm-after', note: 'campus-cluster has no modules. The lines that you write are run before each run in this folder.', inner: '<div class="dialog-field"><label class="field-label" for="fm-after">Lines before each run</label><textarea class="textarea mono" id="fm-after" rows="2" spellcheck="false" placeholder="source tools/bashrc"></textarea></div><div class="fm-try"><button class="btn btn-sm" type="button" disabled>Try them</button></div>', actions: [cancel, ['Save', true]] },
    'run-with': { title: 'Run with…', first: '#af-line', note: 'It runs on campus-cluster, in /home/blades/scarf-joint, as if you wrote it in a terminal there.', inner: `<div class="dialog-field"><label class="field-label" for="af-line">The line to run</label><input class="input mono" id="af-line" value="LEVEL=3 sbatch --time=08:00:00 scripts/mesh_levels.slurm" spellcheck="false"><p class="meta">It is the one of this file from now on.</p></div>`, actions: [cancel, ['Run', true]] },
    'stop-run': { title: 'Stop mesh_levels.slurm?', role: 'alertdialog', note: 'Only this one is stopped, by its number on campus-cluster, 11482907. What it has written stays there.', actions: [cancel, ['Stop it', true]] },
    'choose-colab': colab(false),
    'choose-colab-asking': colab(true),
    'give-back': { title: 'Give the machine back to Google?', role: 'alertdialog', note: 'Its files are deleted, and what runs there ends. What you copied to the project stays.', actions: [cancel, ['Give it back', true]] },
    'copy-there': send(),
    'copy-there-going': send(`<p class="notice" role="status">${use('clock')}<span>19 MB of 48 MB copied.</span></p>`, true),
    'copy-there-other': send(`<p class="notice is-error" role="alert">${use('alert')}<span>data/coupons/c01.csv is another file there. Choose another folder.</span></p>`),
    choose: choose('/home/blades', folders(['cohesive-fit', 'mesh-study', 'scarf-joint', 'tools'])),
    'choose-asking': choose('/home/blades', `<p class="notice" role="status">${use('clock')}<span>Asking campus-cluster…</span></p>`, true, true),
    'choose-silent': choose('/home/blades', `<p class="notice is-error" role="alert">${use('alert')}<span>campus-cluster does not answer.</span></p>`, true),
    'choose-missing': choose('/home/blades/scarf', `<p class="notice is-error" role="alert">${use('alert')}<span>There is no such folder on campus-cluster.</span><button class="btn btn-sm" type="button">Make this folder</button></p>`, true),
    'choose-none': { title: 'Work in a folder of another computer', note: 'No computer is added yet. Add one first, by its server and your user.', actions: [cancel, ['Add a computer…', true]] },
    'delete-file': { title: 'Delete joint.sh?', role: 'alertdialog', note: 'It is deleted on campus-cluster, for good.', actions: [cancel, ['Delete', true]] },
    'take-out': { title: 'Take scarf-joint out of the list?', role: 'alertdialog', note: 'Nothing changes on campus-cluster: its files stay there.', actions: [cancel, ['Take it out', true]] },
  };
  window.AnalysisMenus = {
    file: ['scripts/joint.sh', () => [{ label: 'Open' }, { label: 'Copy to the project…', act: 'copy' }, null, { label: 'New file…' }, { label: 'New folder…' }, null, { label: 'Rename…', key: 'F2' }, { label: 'Duplicate' }, { label: 'Delete…', key: 'Del', act: 'delete-file' }, null, { label: 'Copy path', key: 'Ctrl+Alt+C' }]],
    run: ['Ways to run', () => [{ label: 'Run', icon: 'play', key: 'F5' }, { label: 'Run with…', icon: 'sliders', act: 'run-with' }]],
    newfile: ['New', () => [{ label: 'New file…', icon: 'file' }, { label: 'New batch script…', icon: 'file-code' }, { label: 'New folder…', icon: 'folder' }, null, { label: 'Copy from the project…', icon: 'arrow-up', act: 'copy-there' }]],
    ...(ofColab ? { place: ['Where the analysis is', () => [{ label: 'This project', radio: true, on: false }, { label: 'content', radio: true, on: true, hint: 'Google Colab' }, { label: 'scarf-joint', radio: true, on: false, hint: 'campus-cluster' }, null, { label: 'A folder of another computer…', icon: 'monitor', act: 'choose' }, { label: 'Give the machine back…', icon: 'trash', act: 'give-back' }]] } : {}),
  };
  // The tree is the one of Files, without the marks of the snapshots.
  $('#af-tree').innerHTML = TREE.map(([name, level, folder]) => `<li class="tree-row" role="treeitem" aria-level="${level + 1}"${folder ? ` aria-expanded="${folder === 'open'}"` : ''} aria-selected="${name === (SEEN || 'mesh_levels.slurm')}" tabindex="${name === (SEEN || 'mesh_levels.slurm') ? 0 : -1}" data-name="${name}" style="--lvl:${level}">${folder ? use(folder === 'open' ? 'chevron-down' : 'chevron-right', 'i twisty') : '<span class="twisty-gap"></span>'}${folder ? FileIcons.folder(name, folder === 'open') : FileIcons.file(name)}<span class="label">${name}</span></li>`).join('');
  // A batch script while it is written: what its queue and this computer have, where the caret is.
  const QUEUES = [['short', 'up to 20 min · 48 cores in each node'], ['cpu', 'up to 4 d · 48 cores in each node'], ['gpu', 'up to 4 d · 48 cores in each node · with GPUs']];
  const OPTIONS = [['--account=', 'Whose hours it uses.'], ['--nodes=', 'How many nodes.'], ['--ntasks-per-node=', 'How many processes in each node.'], ['--cpus-per-task=', 'How many cores for each process.'], ['--mem=', 'The memory in each node, as 16G.'], ['--mem-per-cpu=', 'The memory for each core, as 4G.'], ['--gres=', 'Its graphics cards in each node.'], ['--error=', 'Where its errors go, if apart.'], ['--array=', 'Once for each number, as 1-10.'], ['--dependency=', 'The jobs that have to end before it.'], ['--exclusive', 'Nobody else has work in its nodes.'], ['--mail-type=', 'When it writes you an email.']];
  const HELPS = { '#script-options': [6, '#SBATCH --', 10, OPTIONS], '#script-queues': [2, '#SBATCH --partition=', 20, QUEUES], '#script-modules': [7, 'module load open', 12, [['openfoam/v2312', ''], ['openmpi/4.1.4', ''], ['openmpi/4.1.6', '']]], '#script-refused': [2, '#SBATCH --partition=short'] };
  const helps = HELPS[location.hash];
  const LINES = TEXT.split('\n');
  if (helps) LINES[helps[0]] = helps[1];
  const CUR = helps ? helps[0] : 10;
  const WAVE = '04:00:00';
  const drawn = (l) => (location.hash === '#script-refused' ? esc(l).replace(WAVE, `<span class="ln-err">${WAVE}</span>`) : esc(l));
  $('#doc').innerHTML = `<div class="ed-scroll"><div class="code ed" role="textbox" aria-multiline="true" aria-label="mesh_levels.slurm" tabindex="0">${LINES.map((l, i) => `<div class="code-line${i === CUR ? ' is-cur' : ''}"><span class="ln">${i + 1}</span><span class="lc">${drawn(l)}${i === CUR ? '<span class="caret" aria-hidden="true"></span>' : ''}</span></div>`).join('')}</div></div>`;
  const dirty = (on) => { $('#save').hidden = !on; $('.mod-dot').hidden = !on; };
  dirty(false);
  $('#save').addEventListener('click', () => dirty(false));
  const notice = (html) => { $('#notices').innerHTML = html; };
  const card = (title, text, buttons) => `<section class="notice is-warn conflict" role="alert" aria-labelledby="conflict-title">${use('alert')}<div class="conflict-body"><h2 class="conflict-title" id="conflict-title">${title}</h2><p>${text}</p><div class="card-actions">${buttons}</div></div></section>`;
  /** The name is typed where the file is, or in its folder after the folders that it has. */
  const name = (label, help, value = '') => {
    const rows = [...document.querySelectorAll('#af-tree [role=treeitem]')], old = rows.find((r) => r.dataset.name === (value || 'joint.sh')), level = Number(old.getAttribute('aria-level'));
    const li = document.createElement('li');
    li.className = 'tree-row fx-name'; li.setAttribute('role', 'treeitem'); li.setAttribute('aria-level', level); li.setAttribute('aria-label', label); li.style.setProperty('--lvl', level - 1);
    li.innerHTML = `<span class="twisty-gap"></span>${FileIcons.file(value || 'x', use('file'))}<input class="input" value="${value}" aria-label="${label}" aria-describedby="af-name-help" spellcheck="false"><p class="sr-only" id="af-name-help">${help}</p>`;
    if (value) old.replaceWith(li); else old.before(li);
    $('input', li).focus();
  };
  const menuAt = () => { const r = $('[data-name="joint.sh"]').getBoundingClientRect(); AnalysisPlace.openMenu('file', r.left + 24, r.bottom - 4); };
  $('#af-tree').addEventListener('contextmenu', (e) => { e.preventDefault(); menuAt(); });
  // What was run in the folder, the newest first: a line of the person, or a job that it gave to the queue.
  const RUNS = {
    going: ['mesh_levels.slurm', 'running', '', 'clock', 'today 12:08, 11482907', `LEVEL=2 ${LINE}`, 'Running for 1 h 12 min.', 'level 1: 12 400 elements\nlevel 2: 48 900 elements', 'stop'],
    waiting: ['mesh_levels.slurm', 'waiting', '', 'clock', 'today 12:08, 11482907', LINE, 'Others with more priority go first.', '', 'stop'],
    finished: ['read_forces.py', 'finished', ' is-ok', 'check', 'today 11:40', 'python3 scripts/read_forces.py logs/11479210', 'It took 41 s.', 'mean thrust: 2 184 kN\nwritten: forces.csv', ''],
    failed: ['joint.sh', 'failed', ' is-fail', 'alert', 'yesterday 18:20', 'bash scripts/joint.sh', 'It ended with code 3 after 2 s.', 'joint.sh: line 12: mesh.conf: No such file or directory', ''],
    refused: ['mesh_levels.slurm', 'failed', ' is-fail', 'alert', 'today 12:08', LINE, 'It ended with code 1 after 1 s.', 'sbatch: error: Batch job submission failed: Invalid account or account/partition combination specified', ''],
  };
  const runs = (list, on, silent) => {
    const [name, word, tone, icon, , line, says, printed, stop] = RUNS[on];
    $('#fr-runs').hidden = false;
    $('#fr-runs').innerHTML = `<div class="fr-list"><div class="an-h"><h2 class="section-label">Runs</h2><button class="btn btn-ghost btn-icon btn-sm" type="button" aria-label="Ask now" title="Ask now">${use('refresh')}</button></div>${silent ? `<p class="notice is-warn" role="status">${use('alert')}<span>campus-cluster does not answer.</span></p>` : ''}<ul>${list.map((k) => `<li><button class="fr-run" type="button" aria-pressed="${k === on}"><span class="label">${RUNS[k][0]}</span><span class="job-state${RUNS[k][2]}">${use(silent && k === 'going' ? 'alert' : RUNS[k][3])}${silent && k === 'going' ? 'not known' : RUNS[k][1]}</span><span class="meta tnum">${RUNS[k][4]}</span></button></li>`).join('')}</ul></div>`
      + `<article class="fr-said" aria-label="${name}"><div class="job-head"><code class="job-name mono">${line}</code>${stop ? '<button class="btn btn-sm" type="button" data-act="stop-run">Stop…</button>' : '<button class="btn btn-sm btn-ghost" type="button">Take out of the list</button>'}</div><p class="meta tnum">${says}</p>${printed ? `<pre class="out-text" role="log" tabindex="0" aria-label="What it printed">${printed}</pre>` : ''}</article>`;
  };
  const suggest = () => {
    const [, text, from, list] = helps, caret = $('.caret').getBoundingClientRect(), one = $('.is-cur .lc').getBoundingClientRect(), typed = text.slice(from);
    const ul = document.createElement('ul');
    ul.className = 'complete is-batch'; ul.setAttribute('role', 'listbox'); ul.setAttribute('aria-label', 'Completions');
    ul.innerHTML = list.map(([n, d], i) => `<li role="option" aria-selected="${i === 0}"><span class="c-name">${typed ? `<b>${typed}</b>${n.slice(typed.length)}` : n}</span><span class="c-detail">${d}</span></li>`).join('');
    document.body.append(ul);
    ul.style.left = `${caret.left - typed.length * 7.8}px`; ul.style.top = `${one.bottom + 2}px`;
  };
  const rest = ['finished', 'failed'];
  // The question is asked over the run that it is about.
  if (location.hash === '#stop-run') runs(['going'], 'going');
  // A terminal in the folder, in the place of what was run; with both, each has its tab.
  const tabs = (on) => `<div class="fr-tabs"><div class="tablist-flat" role="tablist" aria-label="Under the file"><button class="tab" type="button" role="tab" aria-selected="${on === 'runs'}">Runs</button><button class="tab" type="button" role="tab" aria-selected="${on === 'terminal'}">Terminal</button></div>${on === 'terminal' ? `<button class="btn btn-ghost btn-icon btn-sm" type="button" aria-label="End the terminal" title="End the terminal">${use('x')}</button>` : ''}</div>`;
  const SAID = `<span class="p">blades@login1:~/scarf-joint$</span> ls\ncase  logs  scripts  README.md\n<span class="p">blades@login1:~/scarf-joint$</span> tail -n 2 logs/scarf-mesh-11482907.out\nlevel 1: 12 400 elements\nlevel 2: 48 900 elements\n<span class="p">blades@login1:~/scarf-joint$</span> <span class="caret" aria-hidden="true"></span>`;
  const terminal = (said, below = '') => {
    $('#fr-runs').hidden = false; $('#fr-runs').className += ' has-tabs'; $('#fr-runs').setAttribute('aria-label', 'Runs and terminal');
    $('#fr-runs').innerHTML = `${tabs('terminal')}<div class="fr-panel" role="tabpanel" aria-label="Terminal"><div class="tm"><div class="tm-screen"${said ? ' role="textbox" aria-multiline="true" aria-label="Terminal in scarf-joint" tabindex="0"' : ''}>${said}</div>${below}</div></div>`;
  };
  const opening = (much, pct, below = '') => `<div class="fx-opening"><p role="status">Opening ${SEEN}…</p><span class="progress" role="progressbar" aria-label="Opening ${SEEN}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></span>${much}${below}</div>`;
  const seen = (modes, body) => {
    $('h1').textContent = SEEN; $('#run-split').remove(); $('.tabbar-end').insertAdjacentHTML('afterbegin', modes);
    const tab = $('.fx-tabs .tab'); tab.dataset.name = SEEN; tab.title = SEEN; $('.trunc', tab).textContent = SEEN; $('.tab-close', tab).setAttribute('aria-label', `Close ${SEEN}`); FileIcons.retab(tab, SEEN);
    $('#doc').outerHTML = body;
  };
  window.AnalysisActs = {
    terminal() { terminal(SAID); },
    'terminal-asking'() { terminal('', `<p class="notice" role="status">${use('clock')}<span>Connecting to campus-cluster…</span></p>`); },
    'terminal-ended'() { terminal(SAID.replace(/<span class="caret".*$/, 'exit'), `<p class="notice" role="status">${use('stop')}<span>The terminal ended.</span><button class="btn btn-sm" type="button">Open it again</button></p>`); },
    'terminal-runs'() { runs(['going', ...rest], 'going'); const all = $('#fr-runs'); all.className += ' has-tabs'; all.setAttribute('aria-label', 'Runs and terminal'); all.innerHTML = `${tabs('runs')}<div class="fr-panel" role="tabpanel" aria-label="Runs">${all.innerHTML}</div>`; },
    'script-options': suggest, 'script-queues': suggest, 'script-modules': suggest,
    'script-refused'() {
      const at = $('.ln-err').getBoundingClientRect(), tip = document.createElement('div');
      tip.className = 'cm-tooltip cm-tooltip-hover ln-tip'; tip.setAttribute('role', 'tooltip');
      tip.innerHTML = '<p>short gives 20 min at most. The job would never start.</p><p class="meta">Asked today 13:20</p>';
      document.body.append(tip); tip.style.left = `${at.left}px`; tip.style.top = `${at.top - tip.offsetHeight - 2}px`;
    },
    'new-batch'() { name('New batch script in scripts/', 'Enter to create, Esc to cancel'); },
    'run-going'() { runs(['going', ...rest], 'going'); },
    'run-waiting'() { runs(['waiting', ...rest], 'waiting'); },
    'run-finished'() { runs(['going', ...rest], 'finished'); },
    'run-failed'() { runs(['going', ...rest], 'failed'); },
    'run-refused'() { runs(['refused', ...rest], 'refused'); },
    'runs-silent'() { runs(['going', ...rest], 'going', true); },
    changed() { dirty(true); },
    'file-menu': menuAt,
    'new-file'() { name('New file in scripts/', 'Enter to create, Esc to cancel'); },
    rename() { name('Rename joint.sh', 'Enter to rename, Esc to cancel', 'joint.sh'); },
    conflict() { dirty(true); notice(card('The file changed outside the application', 'Your text is still here and has not been saved.', '<button class="btn btn-sm" type="button">Use the other version</button><button class="btn btn-sm" type="button">Keep mine</button><button class="btn btn-sm btn-ghost" type="button">Compare</button>')); },
    'not-saved'() { dirty(true); notice(`<p class="notice is-error" role="alert">${use('alert')}<span>campus-cluster does not answer.</span></p>`); },
    'too-long'() { notice(`<div class="notice is-slim" role="status">${use('lock')}<p><b>Read only.</b> Files over 2 MB open for reading. This is the end of the file.</p></div>`); $('.ed').setAttribute('aria-label', 'mesh_levels.slurm, read only'); $('.ed').setAttribute('aria-readonly', 'true'); },
    'no-text'() { $('#run-split').remove(); $('#doc').outerHTML = '<div class="fx-empty"><p>This kind of file is not opened here.</p><div class="card-actions"><button class="btn btn-sm" type="button">Copy to the project…</button></div></div>'; },
    // A file in its viewer: the same one as in Files.
    table() {
      const COLS = ['time_s', 'thrust_kn', 'torque_knm'], ROWS = [['0.0', '2184', '18420'], ['0.5', '2191', '18466'], ['1.0', '2203', '18531'], ['1.5', '2198', '18507'], ['2.0', '2187', '18442'], ['2.5', '2179', '18395']];
      seen(`<div class="seg" role="group" aria-label="Show as"><button type="button" aria-pressed="true">Table</button><button type="button" aria-pressed="false">Text</button><button type="button" aria-pressed="false">Chart</button></div>`,
        `<div class="grid-wrap"><table class="table data-table" role="grid" aria-label="forces.csv" aria-rowcount="7" aria-colcount="4" aria-multiselectable="true"><colgroup><col style="width:48px"><col style="width:108px"><col style="width:108px"><col style="width:108px"></colgroup><thead><tr aria-rowindex="1"><th scope="col" aria-label="Row number">#</th>${COLS.map((c) => `<th scope="col" tabindex="-1" class="r">${c}</th>`).join('')}</tr></thead><tbody>${ROWS.map((r, i) => `<tr aria-rowindex="${i + 2}"><th scope="row">${i + 1}</th>${r.map((v, c) => `<td role="gridcell" class="r num${i + c ? '' : ' is-selected'}" tabindex="${i + c ? -1 : 0}"${i + c ? '' : ' aria-selected="true"'}>${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div><div class="viewer-foot"><span>6 rows</span><span class="grow"></span></div>`);
    },
    picture() { seen('', `<div class="media-stage"><svg class="pic" viewBox="0 0 640 420" width="640" role="img" aria-label="wake.svg"><path d="M70 30v330h540" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M70 300C180 290 240 90 330 90S480 290 610 300" fill="none" stroke="currentColor" stroke-width="2"/></svg></div>`); },
    opening() { seen('', opening('<p class="meta tnum">19 MB of 48 MB</p>', 40)); },
    large() { seen('', '<div class="fx-empty"><p>forces.csv has 312 MB. It stays on campus-cluster until you ask for it.</p><div class="card-actions"><button class="btn btn-sm" type="button">Open it here</button><button class="btn btn-sm btn-ghost" type="button">Copy to the project…</button></div></div>'); },
    'opening-large'() { seen('', opening('<p class="meta tnum">112 MB of 312 MB</p>', 36, '<div class="card-actions"><button class="btn btn-sm" type="button">Stop</button></div>')); },
    copied() { notice(`<p class="notice is-ok" role="status">${use('check')}<span>Copied to data/scarf-joint/joint.sh.</span><a class="cite" href="files.html">Open it in the project</a></p>`); },
    silent() { this['nothing-open'](); $('#af-silent').hidden = false; $('#af-tree').hidden = true; },
    'colab-place'() { this['nothing-open'](); AnalysisPlace.openMenu('place', 0, 0, $('[data-menu="place"]')); },
    'colab-ended'() { this['nothing-open'](); const b = $('#af-silent'); b.hidden = false; $('p', b).textContent = 'The machine of Google Colab ended, and its files with it.'; $('button', b).textContent = 'Get another machine…'; $('#af-tree').hidden = true; },
    'nothing-open'() { $('h1').textContent = ofColab ? 'content' : 'scarf-joint'; $('.tabbar.fx-head').hidden = true; $('#doc').outerHTML = '<p class="fx-empty">Choose a file in the list to open it here.</p>'; $('[aria-selected="true"]', $('#af-tree')).setAttribute('aria-selected', 'false'); },
  };
})();
