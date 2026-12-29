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
  window.AnalysisDialogs = {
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
  window.AnalysisActs = {
    changed() { dirty(true); },
    'file-menu': menuAt,
    'new-file'() { name('New file in scripts/', 'Enter to create, Esc to cancel'); },
    rename() { name('Rename joint.sh', 'Enter to rename, Esc to cancel', 'joint.sh'); },
    conflict() { dirty(true); notice(card('The file changed outside the application', 'Your text is still here and has not been saved.', '<button class="btn btn-sm" type="button">Use the other version</button><button class="btn btn-sm" type="button">Keep mine</button><button class="btn btn-sm btn-ghost" type="button">Compare</button>')); },
    'not-saved'() { dirty(true); notice(`<p class="notice is-error" role="alert">${use('alert')}<span>campus-cluster does not answer.</span></p>`); },
    'too-long'() { notice(`<div class="notice is-slim" role="status">${use('lock')}<p><b>Read only.</b> Files over 2 MB open for reading. This is the end of the file.</p></div>`); $('.ed').setAttribute('aria-label', 'mesh_levels.slurm, read only'); $('.ed').setAttribute('aria-readonly', 'true'); },
    'no-text'() { $('#doc').outerHTML = '<p class="fx-empty">This file is not a text, and it is not opened here.</p>'; },
    silent() { this['nothing-open'](); $('#af-silent').hidden = false; $('#af-tree').hidden = true; },
    'nothing-open'() { $('h1').textContent = 'scarf-joint'; $('.tabbar.fx-head').hidden = true; $('#doc').outerHTML = '<p class="fx-empty">Choose a file in the list to open it here.</p>'; $('[aria-selected="true"]', $('#af-tree')).setAttribute('aria-selected', 'false'); },
  };
})();
