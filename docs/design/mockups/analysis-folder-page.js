/* Analysis in a folder of another computer (ADR-0108, decision 14): its files, a file open, and choosing the folder. Loaded before analysis-place.js. */
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const use = (n, c = 'i') => `<svg class="${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const TREE = [['case', 0, 'closed'], ['logs', 0, 'closed'], ['scripts', 0, 'open'], ['joint.sh', 1], ['mesh_levels.slurm', 1], ['read_forces.py', 1], ['README.md', 0]];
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
  const LINE = 'sbatch scripts/mesh_levels.slurm';
  window.AnalysisDialogs = {
    'run-with': { title: 'Run with…', first: '#af-line', note: 'It runs on campus-cluster, in /home/blades/scarf-joint, as if you wrote it in a terminal there.', inner: `<div class="dialog-field"><label class="field-label" for="af-line">The line to run</label><input class="input mono" id="af-line" value="LEVEL=3 sbatch --time=08:00:00 scripts/mesh_levels.slurm" spellcheck="false"><p class="meta">It is the one of this file from now on.</p></div>`, actions: [cancel, ['Run', true]] },
    'stop-run': { title: 'Stop mesh_levels.slurm?', role: 'alertdialog', note: 'Only this one is stopped, by its number on campus-cluster, 11482907. What it has written stays there.', actions: [cancel, ['Stop it', true]] },
    choose: choose('/home/blades', folders(['cohesive-fit', 'mesh-study', 'scarf-joint', 'tools'])),
    'choose-asking': choose('/home/blades', `<p class="notice" role="status">${use('clock')}<span>Asking campus-cluster…</span></p>`, true, true),
    'choose-silent': choose('/home/blades', `<p class="notice is-error" role="alert">${use('alert')}<span>campus-cluster does not answer.</span></p>`, true),
    'choose-missing': choose('/home/blades/scarf', `<p class="notice is-error" role="alert">${use('alert')}<span>There is no such folder on campus-cluster.</span></p>`, true),
    'choose-none': { title: 'Work in a folder of another computer', note: 'No computer is added yet. Add one first, by its server and your user.', actions: [cancel, ['Add a computer…', true]] },
    'delete-file': { title: 'Delete joint.sh?', role: 'alertdialog', note: 'It is deleted on campus-cluster, for good.', actions: [cancel, ['Delete', true]] },
    'take-out': { title: 'Take scarf-joint out of the list?', role: 'alertdialog', note: 'Nothing changes on campus-cluster: its files stay there.', actions: [cancel, ['Take it out', true]] },
  };
  window.AnalysisMenus = {
    file: ['scripts/joint.sh', () => [{ label: 'Open' }, null, { label: 'New file…' }, { label: 'New folder…' }, null, { label: 'Rename…', key: 'F2' }, { label: 'Delete…', key: 'Del', act: 'delete-file' }, null, { label: 'Copy path', key: 'Ctrl+Alt+C' }]],
    run: ['Ways to run', () => [{ label: 'Run', icon: 'play', key: 'F5' }, { label: 'Run with…', icon: 'sliders', act: 'run-with' }]],
    newfile: ['New', () => [{ label: 'New file…', icon: 'file' }, { label: 'New folder…', icon: 'folder' }]],
  };
  // The tree is the one of Files, without the marks of the snapshots.
  $('#af-tree').innerHTML = TREE.map(([name, level, folder]) => `<li class="tree-row" role="treeitem" aria-level="${level + 1}"${folder ? ` aria-expanded="${folder === 'open'}"` : ''} aria-selected="${name === 'mesh_levels.slurm'}" tabindex="${name === 'mesh_levels.slurm' ? 0 : -1}" data-name="${name}" style="--lvl:${level}">${folder ? use(folder === 'open' ? 'chevron-down' : 'chevron-right', 'i twisty') : '<span class="twisty-gap"></span>'}${folder ? FileIcons.folder(name, folder === 'open') : FileIcons.file(name)}<span class="label">${name}</span></li>`).join('');
  $('#doc').innerHTML = `<div class="ed-scroll"><div class="code ed" role="textbox" aria-multiline="true" aria-label="mesh_levels.slurm" tabindex="0">${TEXT.split('\n').map((l, i) => `<div class="code-line${i === 10 ? ' is-cur' : ''}"><span class="ln">${i + 1}</span><span class="lc">${esc(l)}${i === 10 ? '<span class="caret" aria-hidden="true"></span>' : ''}</span></div>`).join('')}</div></div>`;
  const dirty = (on) => { $('#save').hidden = !on; $('.mod-dot').hidden = !on; };
  dirty(false);
  $('#save').addEventListener('click', () => dirty(false));
  const notice = (html) => { $('#notices').innerHTML = html; };
  const card = (title, text, buttons) => `<section class="notice is-warn conflict" role="alert" aria-labelledby="conflict-title">${use('alert')}<div class="conflict-body"><h2 class="conflict-title" id="conflict-title">${title}</h2><p>${text}</p><div class="card-actions">${buttons}</div></div></section>`;
  const name = (label, help, value = '') => { $('#fx-name').hidden = false; $('#fx-name').innerHTML = `<label class="field-label" for="af-name">${label}</label><input class="input" id="af-name" value="${value}" spellcheck="false"><p class="field-help">${help}</p>`; $('#fx-name input').focus(); };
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
  const rest = ['finished', 'failed'];
  // The question is asked over the run that it is about.
  if (location.hash === '#stop-run') runs(['going'], 'going');
  window.AnalysisActs = {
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
    'no-text'() { $('#run-split').remove(); $('#doc').outerHTML = '<p class="fx-empty">This file is not a text, and it is not opened here.</p>'; },
    silent() { this['nothing-open'](); $('#af-silent').hidden = false; $('#af-tree').hidden = true; },
    'nothing-open'() { $('h1').textContent = 'scarf-joint'; $('.tabbar.fx-head').hidden = true; $('#doc').outerHTML = '<p class="fx-empty">Choose a file in the list to open it here.</p>'; $('[aria-selected="true"]', $('#af-tree')).setAttribute('aria-selected', 'false'); },
  };
})();
