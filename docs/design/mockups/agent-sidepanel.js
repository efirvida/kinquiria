/* The Agent side panel: ONE source for agent.html and agent-review.html, with the form that starts a code session.
     <aside class="sidepanel" aria-label="Agent side panel" data-current="code"></aside><script src="agent-sidepanel.js"></script>
   data-current: the session shown. Needs shared-ui.js, menu.js and agent-ui.js. A row opens agent.html#<session>. */
(() => {
  const aside = document.currentScript.previousElementSibling;
  const icon = AgentUI.icon;
  const waits = (text) => `<span class="sess-run"><span class="adot" aria-hidden="true"></span>${text}</span>`;
  const GROUPS = [
    { label: 'Research', list: 'Research sessions', rows: [
      { id: 'research', title: 'Fatigue limit, GFRP laminate', when: 'now', sub: waits('Waiting for you') },
      { id: 'grounded', title: 'What do my sources say about the Basquin exponent?', when: 'Wed', sub: 'Only from your sources' },
      { id: 'review', title: 'Is C-011 well supported?', when: 'Tue', sub: waits('6 checks to record') },
    ] },
    { label: 'Literature searches', list: 'Literature searches', rows: [
      { id: 'literature', title: 'Which fatigue models are validated for bonded joints?', when: '10:31', sub: '64 found' },
    ] },
    { label: 'Code', list: 'Code sessions', rows: [
      { id: 'code', title: 'Basquin S–N fit', when: '5 min', sub: 'code/sn-fit' },
    ] },
  ];
  const item = (glyph, name, extra) => `<button class="menu-item" type="button" role="menuitem" ${extra}>${icon(glyph)}<span class="grow">${name}</span></button>`;
  aside.innerHTML = `
      <div class="panel-head"><h2 class="panel-title">Agent</h2></div>
      <div class="newsess-wrap">
        <div class="newsess">
          <button class="btn btn-primary newsess-main" type="button" id="newsess-main">${icon('plus')}New session</button>
          <button class="btn btn-primary newsess-caret" id="newsess" type="button" aria-haspopup="menu" aria-expanded="false" aria-controls="newsess-menu" aria-label="Choose the kind of session" title="Choose the kind of session">${icon('chevron-down')}</button>
        </div>
        <div class="menu" id="newsess-menu" role="menu" aria-label="New session" hidden>
          ${item('flask', 'Research session', 'data-go="start"')}
          ${item('book-open', 'Only from my sources', 'data-go="start"')}
          ${item('code', 'Code session…', 'id="new-code"')}
          <div class="menu-sep" role="separator"></div>
          ${item('external', 'Research session with Codex', 'data-go="start"')}
        </div>
      </div>
      <div class="panel-body">${GROUPS.map((group) => `
        <details class="panel-section is-folded sess-group" open>
          <summary>${icon('chevron-right').replace('class="i"', 'class="i i-sm twisty"')}<span class="label">${group.label}</span><span class="count">${group.rows.length}</span></summary>
          <div class="sess-list" role="listbox" aria-label="${group.list}">${group.rows.map((row) => `
            <button class="sess" type="button" role="option" aria-selected="false" title="${row.title}" data-view="${row.id}">
              <span class="sess-title">${row.title}</span><span class="sess-when">${row.when}</span><span class="sess-sub"><span>${row.sub}</span></span>
            </button>`).join('')}
          </div>
        </details>`).join('')}
        <p class="panel-empty" hidden>Your conversations with the agent are listed here.</p>
      </div>`;

  document.body.insertAdjacentHTML('beforeend', `
  <div class="scrim" id="code-new-scrim" hidden></div>
  <div class="dialog is-modal ag-modal" id="code-new" role="dialog" aria-modal="true" aria-labelledby="code-new-title" hidden>
    <button class="btn btn-ghost btn-icon btn-sm dialog-close" type="button" aria-label="Close" title="Close" data-close>${icon('x')}</button>
    <h2 class="dialog-title" id="code-new-title">New code session</h2>
    <p class="dialog-note">The agent writes and tests code in one repository. It can read your sources, notes and claims there, and cannot change them.</p>
    <div class="choices" role="radiogroup" aria-label="Repository">
      <label class="choice"><input type="radio" name="repo" checked data-initial><span><b>code/sn-fit</b><span class="meta">In this project, branch feat/basquin-fit</span></span></label>
      <label class="choice"><input type="radio" name="repo"><span><b>code/fe-post</b><span class="meta">In this project, branch main</span></span></label>
      <label class="choice"><input type="radio" name="repo"><span><b>Another folder…</b><span class="meta">Any git repository on this computer</span></span></label>
    </div>
    <div class="dialog-actions"><button class="btn" type="button" data-close>Cancel</button><button class="btn btn-primary" type="button" data-close id="code-new-go">Start</button></div>
  </div>`);

  const go = (view) => {
    if (document.getElementById('session-code')) location.hash = '#' + view;
    else location.href = 'agent.html#' + view;
  };
  const select = (view) => aside.querySelectorAll('.sess').forEach((row) => row.setAttribute('aria-selected', String(row.dataset.view === view)));
  AgentUI.menu('newsess');
  const dialog = AgentUI.modal('code-new');
  document.getElementById('newsess-main').addEventListener('click', () => go('start'));
  document.getElementById('new-code').addEventListener('click', () => dialog.open());
  document.getElementById('code-new-go').addEventListener('click', () => go('code'));
  aside.querySelectorAll('[data-go]').forEach((row) => row.addEventListener('click', () => go(row.dataset.go)));
  aside.querySelectorAll('.sess').forEach((row) => row.addEventListener('click', () => go(row.dataset.view)));
  aside.querySelectorAll('.sess-list').forEach((list) => list.addEventListener('keydown', (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    const rows = [...list.querySelectorAll('.sess')], next = step && rows[rows.indexOf(document.activeElement) + step];
    if (next) { event.preventDefault(); next.focus(); }
  }));
  select(aside.dataset.current);
  window.AgentPanel = {
    select,
    newCode: () => dialog.open(),
    empty(on) { aside.querySelectorAll('.sess-group').forEach((group) => { group.hidden = on; }); aside.querySelector('.panel-empty').hidden = !on; },
  };
})();
