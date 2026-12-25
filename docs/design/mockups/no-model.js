/* What every page looks like when the agent has no model (ADR-0075, amendment of 2026-12-24): ONE source for all of them.
   Loaded by shared-ui.js when the address says so, and it goes together with the state of the page after the #:
     agent.html?model=none        no model was ever set up. What needs one inside a page that works by hand is not drawn, and
                                  leaves no empty group and no separator behind. Where the agent is what the place is for, one
                                  line says that it needs a model, and one button opens Settings › Models.
     notebook.html?model=down     a model was set up and cannot be used now: everything is drawn, unavailable, with its reason. */
(() => {
  const mode = new URLSearchParams(location.search).get('model');
  const WHY = 'The agent needs its model, and there is no network.';
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const textOf = (node) => node.textContent.trim();
  /* What needs the agent and does not carry its icon. */
  const NAMES = ['Have it reviewed…', 'Have something reviewed…', 'Ask for an independent review', 'Suggest again', 'Discuss', 'Start the review', 'Send the answers', 'Add a speciality…', 'Review again what is open…', 'New session', 'Research session', 'Only from my sources'];
  const CONTROLS = '.btn, [role^="menuitem"], .ag-example, #way-write';
  /* What the agent looked for in a search is read without it; asking it to run again is not (Discover). */
  const asksAgain = (node) => textOf(node) === 'Run again' && location.pathname.endsWith('/discover-search.html');
  const reads = (node) => textOf(node) === 'What the agent looks for…';
  const needsAgent = (node) => !reads(node) && (asksAgain(node) || (node.getAttribute('role') !== 'tab' && !node.matches('.model-pick')
    && (node.matches('.newsess .btn, .ag-example, #way-write') || !!node.querySelector('use[href="#i-sparkle"]') || NAMES.includes(textOf(node)))));
  /* Words that offer the agent, and what they say without it. */
  const WORDS = {
    'Keywords come from your references: the ones their authors print, the ones the agent suggests and you accept, and the ones you write.': 'Keywords come from your references: the ones their authors print, and the ones you write.',
    'A theme is a subject you sort your references into. Write the first one, or let the agent suggest some from your keywords.': 'A theme is a subject you sort your references into. Write the first one.',
    'Write or paste its items. The agent can look for the passage that answers each one, and you confirm it.': 'Write or paste its items. You say which passage answers each one.',
  };
  const PLACES = { 'Write a comment. @ mentions a person or the agent.': 'Write a comment.', 'Write an answer. @ mentions a person or the agent.': 'Write an answer.' };
  const callout = (byHand) => `<div class="callout is-tight needs-model" role="status"><svg class="i" aria-hidden="true"><use href="#i-plug"/></svg><div class="grow"><p><strong>The agent needs a model.</strong></p>${byHand ? `<p class="meta">${byHand}</p>` : ''}</div><a class="btn btn-sm" href="settings-models.html">Set up a model</a></div>`;
  const say = (node, byHand) => { if (node && !node.querySelector('.needs-model')) node.innerHTML = callout(byHand); };
  const before = (node, byHand) => { if (node && !node.parentElement.querySelector(':scope > .needs-model')) node.insertAdjacentHTML('beforebegin', callout(byHand)); };

  /* A list or a menu that lost what it had: no separator that divides nothing, no group and no heading over nothing. */
  function tidy() {
    // A row that opened its own menu goes with it.
    $$('[role="menu"] > [role="none"]').forEach((row) => { if (!row.querySelector(':scope > [role^="menuitem"]')) row.remove(); });
    $$('[role="menu"]').forEach((menu) => {
      let last = null;
      [...menu.children].forEach((row) => { if (row.matches('.menu-sep, [role="separator"]')) { if (!last || last.matches('.menu-sep, [role="separator"]')) row.remove(); else last = row; } else last = row; });
      if (last && last.matches('.menu-sep, [role="separator"]')) last.remove();
    });
    $$('.sc-acts, .cd-actions, .np-ask, .msg-actions, .error-actions, .ag-examples li, .ag-ways li').forEach((group) => { if (!group.children.length) group.remove(); });
    $$('.ag-examples').forEach((list) => { if (!list.children.length) { list.previousElementSibling.remove(); list.remove(); } });
  }

  function none() {
    if (document.getElementById('session-start')) {
      if (location.hash !== '#empty') { location.hash = '#empty'; return; }
      $$('.newsess-wrap, #session-start .muted').forEach((node) => node.remove());
      say(document.querySelector('#session-start .s-composer .col'), 'Everything below works without one.');
    }
    $$(CONTROLS).filter(needsAgent).forEach((node) => node.remove());
    $$('#panel-agent, #panel-dock-agent').forEach((panel) => {
      if (panel.querySelector('.needs-model')) return;
      // The page's own script still writes in what was there, so it is put out of sight and not taken away.
      [...panel.children].forEach((node) => { node.style.display = 'none'; });
      panel.insertAdjacentHTML('beforeend', `<div class="dock-scroll"></div><div class="composer">${callout()}</div>`);
    });
    // Conversations are read through the agent; what a panel wrote is kept in the project and stays listed.
    $$('.sess-group').forEach((group) => { if (!group.querySelector('[data-view="panel"]')) group.remove(); });
    // A session cannot be opened: who wrote a cell stays, with its time.
    $$('.agent-note').forEach((note) => { if (note.querySelector('a')) note.textContent = textOf(note).split(', ').pop(); });
    // Discover: the question is the agent's; the other two ways to begin are the person's.
    const question = document.querySelector('.lit-mode[data-mode="question"]');
    if (question) {
      say(question, 'You can begin from works you have, or build a search yourself.');
      $$('.lit-go').forEach((row) => { row.style.display = question.hidden ? '' : 'none'; });
      if (!question.hidden) $$('#opts').forEach((opts) => { opts.style.display = 'none'; });
    }
    $$('#rq-empty').forEach((empty) => { if (empty.children.length > 1 && !empty.querySelector('#rq-clear')) { if (!empty.querySelector('.needs-model')) empty.insertAdjacentHTML('beforeend', callout('What a vocabulary you import matches with your keywords waits here too.')); } });
    $$('details[data-id="review"] .sc-body').forEach((body) => { if (!body.querySelector('.needs-model') && !body.querySelector('ul')) body.insertAdjacentHTML('beforeend', callout()); });
    // The reviewers' panel: what they wrote and what the person answers stays.
    $$('#rp-new, #rp-running, #rp-answer').forEach((view) => before(view.firstElementChild === view.querySelector('.needs-model') ? null : view.firstElementChild));
    $$('#rp-new #rp-who, #rp-new > .callout:not(.needs-model)').forEach((node) => node.remove());
    // The start of an empty project.
    const ask = document.querySelector('.start-col [aria-label="Ask the agent"]');
    if (ask) { say(ask, 'Everything below works without one.'); $$('#try').forEach((node) => node.remove()); }
    // The checklist of a manuscript: what the button said goes with it.
    $$('.sc-limit').forEach((node) => { if (textOf(node).startsWith('It reads the whole text and suggests a passage')) node.remove(); });
    $$('p').forEach((node) => { const words = WORDS[textOf(node)]; if (words) node.textContent = words; });
    $$('textarea[placeholder]').forEach((box) => { const words = PLACES[box.placeholder]; if (words) box.placeholder = words; });
    tidy();
  }

  function down() {
    $$(CONTROLS).filter(needsAgent).forEach((node) => { node.setAttribute('aria-disabled', 'true'); node.title = WHY; });
    $$('.composer, .s-composer .col').forEach((box) => {
      if (box.querySelector('[data-why]')) return;
      $$('textarea, .send, [aria-label="Attach a file"]', box).forEach((node) => { node.disabled = true; });
      $$('.composer-hint', box).forEach((node) => node.remove());
      box.insertAdjacentHTML('beforeend', `<p class="composer-hint" data-why role="status">${WHY}</p>`);
    });
  }

  addEventListener('DOMContentLoaded', () => {
    if (!document.getElementById('i-plug')) document.body.insertAdjacentHTML('afterbegin', '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><symbol id="i-plug" viewBox="0 0 24 24"><path d="M9 3v5M15 3v5M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0zM12 17v4"/></symbol></svg>');
    const watch = new MutationObserver(() => apply());
    const apply = () => {
      watch.disconnect();
      (mode === 'none' ? none : down)();
      watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    };
    apply();
    addEventListener('hashchange', () => apply());
  });
})();
