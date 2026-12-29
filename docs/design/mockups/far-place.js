/* A notebook or a script in a folder of another computer (ADR-0108, decision 14): notebook.html#far… and analysis.html#far…. The
   panel and the tabs are the ones of analysis-folder.html; what needs the project (the agent, keep, notes, jobs) is not there.
   Loaded before the script of the page and before analysis-place.js. */
(() => {
  if (!location.hash.startsWith('#far')) return;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const use = (n, c = 'i') => `<svg class="${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  ['files.css', 'files-shell.css', 'computers.css'].forEach((href) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; $('link[href="analysis.css"]').before(l); });
  document.body.insertAdjacentHTML('afterbegin', '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><symbol id="i-terminal" viewBox="0 0 24 24"><rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M7 9.5l3 2.5-3 2.5M12.5 15H17"/></symbol></svg>');
  const script = document.body.dataset.kind === 'script', open = script ? 'fit_sn.py' : 'fatigue-sn-fit.ipynb';
  const TREE = [['case', 'closed'], ['data', 'closed'], ['logs', 'closed'], ['scripts', 'closed'], [open], ['README.md']];
  const panel = $('.sidepanel');
  panel.removeAttribute('data-part');
  panel.innerHTML = `<div class="panel-head"><h2 class="panel-title">Analysis</h2><button class="btn btn-ghost btn-icon btn-sm" type="button" data-menu="newfile" aria-label="New" title="New">${use('plus')}</button></div>
    <button class="an-place" type="button" data-menu="place" title="/home/blades/scarf-joint">${use('monitor')}<span class="label">scarf-joint</span><span class="meta">campus-cluster</span>${use('chevron-down', 'i i-sm')}</button>
    <button class="an-place an-mods" type="button" title="openmpi/4.1.4, python/3.12">${use('box')}<span class="label">Modules</span><span class="meta">2</span></button>
    <button class="an-place an-mods" type="button" title="Open a terminal in this folder (Ctrl+\`)">${use('terminal')}<span class="label">Terminal</span></button>
    <div class="panel-body"><ul class="tree" role="tree" aria-label="Files of scarf-joint">${TREE.map(([name, folder]) => `<li class="tree-row" role="treeitem" aria-level="1"${folder ? ' aria-expanded="false"' : ''} aria-selected="${name === open}" tabindex="${name === open ? 0 : -1}" style="--lvl:0">${folder ? use('chevron-right', 'i twisty') : '<span class="twisty-gap"></span>'}<span data-icon="${folder ? 'folder' : 'file'}" data-name="${name}"></span><span class="label">${name}</span></li>`).join('')}</ul></div>`;
  document.addEventListener('DOMContentLoaded', () => $$('[data-icon]', panel).forEach((s) => { s.outerHTML = FileIcons[s.dataset.icon](s.dataset.name); }));
  const tabs = $('.main .tabbar');
  tabs.className = 'tabbar fx-head'; tabs.removeAttribute('role'); tabs.removeAttribute('aria-label');
  tabs.innerHTML = `<div class="fx-tabs" role="tablist" aria-label="Open files"><button class="tab" role="tab" aria-selected="true" type="button" title="${open}">${use(script ? 'file-code' : 'notebook')}<span class="trunc">${open}</span> <span class="tab-close" role="img" aria-label="Close ${open}">${use('x', 'i i-sm')}</span></button></div>`;
  const select = (id, label, options, on) => `<div class="dialog-field"><label class="field-label" for="${id}">${label}</label><select class="select" id="${id}">${options.map((o) => `<option${o === on ? ' selected' : ''}>${o}</option>`).join('')}</select></div>`;
  const number = (id, label, value) => `<div class="dialog-field"><label class="field-label" for="${id}">${label}</label><input class="input" id="${id}" inputmode="numeric" value="${value}"></div>`;
  const asks = (title, note, go) => ({ title, first: '#fs-queue', note, inner: `<div class="cp-pair">${select('fs-queue', 'Queue', ['short', 'cpu', 'long', 'gpu'], 'cpu')}${select('fs-max', 'Stop it at the latest after', ['20 minutes', '2 hours', '8 hours', '1 day', '4 days'], '2 hours')}${number('fs-cores', 'Cores', 4)}${number('fs-mem', 'Memory, in GB', 8)}${number('fs-gpus', 'GPUs', 0)}</div><p class="meta">cpu: up to 4 days, 12 nodes free. You have 1 of 4 places running and 2 of 24 in all.</p>`, actions: [['Cancel'], [go, true]] });
  window.AnalysisDialogs = {
    'far-start': asks('Start Python on campus-cluster', 'It waits in the queue and runs in /home/blades/scarf-joint, until you stop it or after 30 minutes without use. This is kept for this folder.', 'Start and run'),
    'far-asks': asks('What Python asks for on campus-cluster', 'It is for this folder, from the next start.', 'Save'),
  };
  const PROJECT = /^(Keep|Make a note…|Use in a claim…|Run as a job…|Run this cell as a job…|Runs of this notebook…|Show in Files|Open in JupyterLab|Ask the agent)$/;
  window.AnalysisFar = {
    place: 'campus-cluster',
    // The rows of a menu that a folder of another computer has too, with no two lines together.
    rows: (all) => all.filter((r) => !r || r.note || !PROJECT.test(r.label)).filter((r, i, its) => r || (i > 0 && its[i - 1] && i < its.length - 1)),
    where: (item, sep) => [
      { note: 'Python 3.12 on <b>campus-cluster</b>, since 11:02. The code runs there with your own permissions, and stops by itself after 30 minutes without use.' }, sep,
      item('Restart…', { icon: 'refresh', act: 'restart', key: script ? '' : '0  0' }), ...(script ? [] : [item('Restart and clear outputs…', { act: 'restart-clear' })]), item('Stop and give its place back…', { act: 'shutdown' }), sep,
      item('What it asks for…', { icon: 'sliders', act: 'far-asks' }), item('Other computers…', { icon: 'monitor', href: 'computers.html' })],
  };
})();
