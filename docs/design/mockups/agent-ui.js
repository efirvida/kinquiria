/* What the agent pages and Claims share, on top of shared-ui.js and menu.js. Loaded in <head>; nothing runs until a page calls it.
     AgentUI.menu(id)        the button #id opens the menu #id-menu: arrow keys, Home, End, Escape; choosing a row closes it.
     AgentUI.modal(id)       the dialog #id with its scrim #id-scrim; every [data-close] inside closes it. Returns SharedUI's modal.
     AgentUI.flow(root)      cards the agent asks one after another. A button with data-said closes its card, leaves that
                             sentence in its place and shows the next card. Returns show(name): start at one card.
     AgentUI.composer(box)   the message box: choosing a model or a thinking level, and the list that "@" opens. */
(() => {
  const icon = (id) => `<svg class="i" aria-hidden="true"><use href="#i-${id}"/></svg>`;

  function menu(id) {
    const button = document.getElementById(id), panel = document.getElementById(id + '-menu');
    if (!button || !panel) return null;
    const rows = () => [...panel.querySelectorAll('.menu-item')].filter((row) => !row.hidden);
    const pop = SharedUI.popover({ button, panel, onChange: (open) => { if (open) rows()[0].focus({ preventScroll: true }); } });
    panel.addEventListener('keydown', (event) => {
      Menu.key(event, { rows: rows(), active: document.activeElement, depth: 0, closeAll: (back) => { pop.set(false); if (back) button.focus(); } });
      if (event.key === 'Escape') event.stopPropagation();
    });
    panel.addEventListener('click', (event) => {
      const row = event.target.closest('.menu-item');
      if (!row || row.getAttribute('aria-disabled') === 'true') return;
      if (row.getAttribute('role') === 'menuitemradio') {
        panel.querySelectorAll(`[role="menuitemradio"][data-group="${row.dataset.group}"]`).forEach((other) => other.setAttribute('aria-checked', String(other === row)));
      }
      if (row.getAttribute('role') === 'menuitemcheckbox') { row.setAttribute('aria-checked', String(row.getAttribute('aria-checked') !== 'true')); return; }
      pop.set(false);
      if (!document.querySelector('.dialog.is-modal:not([hidden])')) button.focus();
    });
    return pop;
  }

  function modal(id) {
    const root = document.getElementById(id);
    const dialog = SharedUI.modal({ root, layers: [root, document.getElementById(id + '-scrim')], initial: root.querySelector('[data-initial]') || root.querySelector('.dialog-close') });
    root.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', dialog.close));
    return dialog;
  }

  function flow(root) {
    const cards = [...root.querySelectorAll('[data-card]')];
    const show = (name) => {
      root.querySelectorAll('.saved-line.is-answer').forEach((line) => line.remove());
      cards.forEach((card) => { card.hidden = card.dataset.card !== name; });
    };
    root.addEventListener('click', (event) => {
      const button = event.target.closest('[data-said]');
      if (!button) return;
      const card = button.closest('[data-card]'), next = cards[cards.indexOf(card) + 1];
      card.insertAdjacentHTML('beforebegin', `<p class="saved-line is-answer" role="status">${icon(button.classList.contains('btn-primary') ? 'check-circle' : 'minus-circle')}<span>${button.dataset.said}</span></p>`);
      card.hidden = true;
      if (next) { next.hidden = false; next.scrollIntoView({ block: 'nearest' }); }
    });
    return show;
  }

  function composer(box) {
    const model = box.querySelector('.model-pick');
    if (model) {
      menu(model.id);
      const list = document.getElementById(model.id + '-menu');
      list.addEventListener('click', () => {
        const on = [...list.querySelectorAll('[aria-checked="true"]')].map((row) => row.dataset.name);
        model.querySelector('span').textContent = on.join(' · ');
      });
    }
    const text = box.querySelector('textarea'), pick = box.querySelector('.mention');
    if (!pick) return { mention() {} };
    const options = [...pick.querySelectorAll('[role="option"]')];
    let at = 0;
    const mark = (index) => {
      at = (index + options.length) % options.length;
      options.forEach((option, i) => option.setAttribute('aria-selected', String(i === at)));
      options[at].scrollIntoView({ block: 'nearest' });
      text.setAttribute('aria-activedescendant', options[at].id);
    };
    const set = (open) => {
      pick.hidden = !open;
      if (open) mark(0); else text.removeAttribute('aria-activedescendant');
    };
    const choose = (option) => { text.value = text.value.replace(/@[^@\s]*$/, '') + '@' + option.dataset.name + ' '; set(false); text.focus(); };
    text.addEventListener('input', () => set(/@[^@\s]*$/.test(text.value)));
    text.addEventListener('keydown', (event) => {
      if (pick.hidden) return;
      if (event.key === 'ArrowDown') mark(at + 1);
      else if (event.key === 'ArrowUp') mark(at - 1);
      else if (event.key === 'Enter' || event.key === 'Tab') choose(options[at]);
      else if (event.key === 'Escape') set(false);
      else return;
      event.preventDefault();
    });
    options.forEach((option) => option.addEventListener('click', () => choose(option)));
    return { mention() { text.value = '@'; text.focus(); set(true); } };
  }

  window.AgentUI = { icon, menu, modal, flow, composer };
})();
