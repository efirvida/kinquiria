/* Settings: the side panel and the scope switch, ONE source for every Settings page. A page writes
     <aside class="sidepanel" aria-label="Settings sections" data-current="agent"></aside><script src="settings-nav.js"></script>
     <main class="main" aria-label="Settings"><div class="scope-bar" data-scope="both"></div><script src="settings-nav.js"></script> …
   data-current: agent | project | library | notebooks | writing | appearance | notifications | permissions | about.
   data-scope: both, computer when nothing on the page can differ between projects (the switch then stays on All projects), or
   project when there is nothing for all of them (it stays on This project).
   ?project=none is Settings opened from Welcome: there is no project to change. settings.js gives the switch its work. */
(() => {
  const host = document.currentScript.previousElementSibling;
  if (!host) return;
  const NONE = new URLSearchParams(location.search).get('project') === 'none';
  if (NONE) document.querySelectorAll('.project-switch').forEach((e) => { e.hidden = true; });

  if (host.classList.contains('scope-bar')) {
    const own = host.dataset.scope === 'project', fixed = NONE || own || host.dataset.scope === 'computer';
    const why = NONE ? 'No project is open, so these are the settings of all your projects.' : own ? 'Each project has its own.' : 'These settings are the same in all your projects.';
    const off = fixed ? ` disabled title="${why}"` : '';
    host.innerHTML = `
      <div class="seg" id="scope" role="group" aria-label="Which projects these settings are for">
        <button type="button" data-to="project" aria-pressed="${own || !fixed}"${own ? '' : off}>This project</button>
        <button type="button" data-to="all" aria-pressed="${fixed && !own}"${own ? off : ''}>All projects</button>
      </div>
      <p class="meta" id="scope-note" role="status">${fixed ? why : ''}</p>`;
    return;
  }

  /* id, page, name, icon, and what the search finds there: [words, place on the page]. */
  const ROWS = [
    ['agent', 'settings-models.html', 'Agent and models', 'bot', [['Model providers', 'providers'], ['Connect a provider', 'connect'], ['Model and thinking', 'model'], ['Usage and cost this month', 'usage'], ['Models for each kind of work', 'kinds'], ['Highest thinking level', 'ceiling'], ['Models of reviewers and judges', 'kind-reviewing'], ['Find more providers (plugins)', 'plugins'], ['Work from another program', 'outside'], ['Claude Code, Codex, OpenCode (MCP)', 'outside'], ['Other agents', 'agents'], ['What the agent remembers', 'memory']]],
    ['project', 'settings-project.html', 'About the project', 'folder', [['Title and description of the project', 'about'], ['Rules for the agent', 'rules'], ['How the texts are written', 'written'], ['What each library is for', 'libraries'], ['Languages of the project', 'details'], ['Citation style', 'details']]],
    ['library', 'settings-sources.html', 'Library and sources', 'library', [['Search services and their keys', 'services'], ['Contact email', 'contact'], ['Search index', 'index'], ['Search by meaning', 'index'], ['PDF readers', 'readers'], ['Terms and limits of each service', 'terms'], ['Publisher rules', 'publishers'], ['Connectors (MCP)', 'connectors'], ['Keyword variants suggested by the model', 'variants']]],
    ['notebooks', 'settings-notebooks.html', 'Notebooks and environments', 'notebook', [['Environments', 'environments'], ['pixi', 'environments'], ['Proofs with Lean', 'proofs'], ['Stop an idle kernel', 'limits'], ['Time limit for a cell', 'limits'], ['Mirror for the packages', 'mirror']]],
    ['writing', 'settings-latex.html', 'Writing', 'pencil', [['LaTeX', 'pdf'], ['Engine', 'pdf'], ['Build the PDF automatically', 'pdf'], ['Suggestions while you write', 'suggestions'], ['Grammar and spelling', 'grammar'], ['Dictionary', 'grammar'], ['Help with the language', 'language-help'], ['Your name', 'signing'], ['Editor: tabs, wrapping, minimap', 'editor'], ['Keyboard shortcuts', 'keys'], ['Vim and Emacs keys', 'keys']]],
    ['appearance', 'settings-appearance.html', 'Appearance', 'palette', [['Language of the interface', 'language'], ['Theme', 'theme'], ['Side bar', 'side-bar'], ['Interface size', 'size'], ['Editor font size', 'font'], ['Editor colour scheme', 'scheme'], ['Colours of PDF pages', 'pages'], ['More colour schemes', 'schemes-more']]],
    ['notifications', 'settings-notifications.html', 'Notifications', 'bell', [['What each kind does', 'kinds'], ['Quiet hours', 'quiet'], ['Sounds', 'channels'], ['Long tasks', 'long-tasks']]],
    ['permissions', 'settings.html', 'Permissions', 'shield-check', [['Isolation of the agent’s commands', 'isolation'], ['What always asks', 'asks'], ['Remembered answers', 'remembered'], ['Hosts the agent can reach', 'hosts'], ['Folders the agent can use', 'folders']]],
    ['about', 'settings-about.html', 'About', 'info', [['Version and updates', 'version'], ['Installed tools', 'tools'], ['Disk use', 'disk'], ['Licences', 'licences'], ['File viewers', 'viewers']]],
  ];
  // With no project open there is nothing of one to set.
  if (NONE) ROWS.splice(ROWS.findIndex(([id]) => id === 'project'), 1);
  const q = location.search;
  const icon = (n) => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const current = host.dataset.current;
  host.innerHTML = `
      <div class="panel-head"><h2 class="panel-title">Settings</h2></div>
      <div class="panel-tools"><div class="field">${icon('search')}
        <label class="sr-only" for="settings-search">Search settings</label>
        <input class="input" id="settings-search" type="search" placeholder="Search settings" autocomplete="off"></div></div>
      <div class="panel-body">
        <nav class="tree" aria-label="Settings sections">${ROWS.map(([id, page, name, i]) => `<a class="tree-row" href="${page}${q}"${id === current ? ' aria-current="page"' : ''}>${icon(i)}<span class="label">${name}</span></a>`).join('')}</nav>
        <nav class="tree set-found" aria-label="Settings found" hidden></nav>
        <p class="meta set-none" role="status" hidden></p>
      </div>
      <p class="meta set-lock">${icon('lock')}<span>Only you change these. The agent cannot.</span></p>`;
  const [all, found] = host.querySelectorAll('nav'), none = host.querySelector('.set-none');
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  host.querySelector('input').addEventListener('input', (e) => {
    const words = e.target.value.trim().toLowerCase();
    const hits = words ? ROWS.flatMap(([, page, name, i, items]) => items.filter(([t]) => (t + ' ' + name).toLowerCase().includes(words)).map(([t, at]) => [page, name, i, t, at])) : [];
    all.hidden = !!words; found.hidden = !hits.length; none.hidden = !words || !!hits.length;
    found.innerHTML = hits.map(([page, name, i, t, at]) => `<a class="tree-row set-hit" href="${page}${q}#${at}">${icon(i)}<span class="label">${esc(t)}<span class="meta">${name}</span></span></a>`).join('');
    none.textContent = none.hidden ? '' : `No setting matches “${e.target.value.trim()}”.`;
  });
})();
