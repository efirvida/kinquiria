/* The Agent side panel: ONE source for agent.html, agent-review.html and reviewer-panel.html.
     <aside class="sidepanel" aria-label="Agent side panel" data-current="analysis"></aside><script src="agent-sidepanel.js"></script>
   data-current: the session shown. Needs shared-ui.js, menu.js and agent-ui.js. A row opens agent.html#<session>. */
(() => {
  const aside = document.currentScript.previousElementSibling;
  const icon = AgentUI.icon;
  const waits = (text) => `<span class="sess-run"><span class="adot" aria-hidden="true"></span>${text}</span>`;
  // Another program that works with the project (agent.html#outside) has a conversation of its own here.
  const OUTSIDE = location.hash === '#outside' ? [{ id: 'outside', title: 'Claude Code', when: 'now', sub: 'From its own window' }] : [];
  const GROUPS = [
    { label: 'Research', list: 'Research sessions', rows: [
      ...OUTSIDE,
      { id: 'research', title: 'Fatigue limit, GFRP laminate', when: 'now', sub: waits('Waiting for you') },
      { id: 'grounded', title: 'What do my sources say about the Basquin exponent?', when: 'Wed', sub: 'Only from your sources' },
      { id: 'analysis', title: 'Basquin S–N fit', when: '5 min', sub: 'analysis/sn_fit.py' },
    ] },
    { label: 'Literature searches', list: 'Literature searches', rows: [
      { id: 'literature', title: 'Which fatigue models are validated for bonded joints?', when: '10:31', sub: '64 found' },
    ] },
    { label: 'Reviews', list: 'Reviews', rows: [
      { id: 'panel', title: 'Does the stepped joint last 30 % longer?', when: '10:40', sub: waits('2 concerns to answer') },
      { id: 'review', title: 'Is C-011 well supported?', when: 'Tue', sub: waits('6 checks to record') },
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
          ${item('check-circle', 'Have something reviewed…', 'data-go="panel-new"')}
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

  const go = (view) => {
    if (view.startsWith('panel')) location.href = 'reviewer-panel.html' + (view === 'panel-new' ? '#new' : '#answer');
    else if (document.getElementById('session-analysis')) location.hash = '#' + view;
    else location.href = 'agent.html#' + view;
  };
  const select = (view) => aside.querySelectorAll('.sess').forEach((row) => row.setAttribute('aria-selected', String(row.dataset.view === view)));
  AgentUI.menu('newsess');
  document.getElementById('newsess-main').addEventListener('click', () => go('start'));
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
    empty(on) { aside.querySelectorAll('.sess-group').forEach((group) => { group.hidden = on; }); aside.querySelector('.panel-empty').hidden = !on; },
  };
})();
