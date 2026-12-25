/* Shared behaviour of the mockups: ONE implementation of what several pages used to copy.
   Loaded in <head> after theme.js; it only defines window.SharedUI, so nothing runs until a page calls it.
     SharedUI.escape(handler, unlessOpen)   Escape runs handler(event), unless a layer matching unlessOpen is open.
     SharedUI.popover({ button, panel, inside, onChange })
                                            a button that opens a hidden panel; a click outside closes it; Escape
                                            closes it and returns focus to the button. Returns { set, toggle, isOpen }.
     SharedUI.modal({ root, layers, initial, onClose, canClose })
                                            a dialog shown by clearing `hidden` on its layers (root first, then the
                                            scrim): focus goes in, Tab stays inside root, focus returns to the opener.
                                            Escape does NOT close a modal (identity.md, Modals): the corner Close button and
                                            the dialog's own decision buttons call close(). Returns { open, close, hide, restore, isOpen }.
     SharedUI.tabs(tabs)                    click selects a tab and shows its aria-controls panel. Returns select(tab).
     SharedUI.dockTabs()                    the above for every `.dock [role="tab"][aria-controls]`. Returns show(id).
     SharedUI.rovingTabs(nav)               Arrow keys, Home and End move focus along the tabs of nav; Enter follows
                                            the real link, so the route never changes.
   ?model=none and ?model=down in the address of any page: what it draws when the agent has no model (no-model.js). */
(() => {
  const FOCUSABLE = 'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex]:not([tabindex="-1"])';

  function escape(handler, unlessOpen) {
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      if (unlessOpen && document.querySelector(unlessOpen)) return;
      handler(event);
    });
  }

  function popover({ button, panel, inside, onChange }) {
    const isOpen = () => !panel.hidden;
    const set = open => {
      panel.hidden = !open;
      button.setAttribute('aria-expanded', String(open));
      if (onChange) onChange(open);
    };
    button.addEventListener('click', () => set(panel.hidden));
    document.addEventListener('click', event => {
      const within = inside ? event.target.closest(inside) : panel.contains(event.target) || button.contains(event.target);
      if (isOpen() && !within) set(false);
    });
    escape(() => { if (isOpen()) { set(false); button.focus(); } });
    return { set, toggle: () => set(panel.hidden), isOpen };
  }

  function modal({ root, layers = [root], initial, onClose, canClose = () => true }) {
    let opener = null;
    const isOpen = () => !root.hidden;
    const hide = () => { layers.forEach(layer => { layer.hidden = true; }); };
    const restore = () => {
      if (opener && opener !== document.body) opener.focus();
      if (root.contains(document.activeElement)) document.activeElement.blur();
    };
    function open(focus = initial, from = document.activeElement) {
      opener = from;
      layers.forEach(layer => { layer.hidden = false; });
      if (focus) focus.focus();
    }
    function close() {
      if (!canClose()) return;
      hide();
      if (onClose) onClose();
      restore();
    }
    document.addEventListener('keydown', event => {
      if (!isOpen()) return;
      if (event.key !== 'Tab') return;
      const items = [...root.querySelectorAll(FOCUSABLE)];
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
    return { open, close, hide, restore, isOpen };
  }

  function tabs(list) {
    const all = [...list];
    const select = tab => all.forEach(other => {
      const on = other === tab;
      other.setAttribute('aria-selected', on ? 'true' : 'false');
      document.getElementById(other.getAttribute('aria-controls')).hidden = !on;
    });
    all.forEach(tab => tab.addEventListener('click', () => select(tab)));
    return select;
  }

  function dockTabs() {
    const list = [...document.querySelectorAll('.dock [role="tab"][aria-controls]')];
    const select = tabs(list);
    return id => select(list.find(tab => tab.getAttribute('aria-controls') === id));
  }

  function rovingTabs(nav) {
    if (!nav) return [];
    const links = [...nav.querySelectorAll('[role="tab"]')];
    links.forEach((link, index) => {
      link.addEventListener('keydown', event => {
        let next = null;
        if (event.key === 'ArrowRight') next = (index + 1) % links.length;
        else if (event.key === 'ArrowLeft') next = (index + links.length - 1) % links.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = links.length - 1;
        if (next !== null) {
          event.preventDefault();
          links.forEach((item, i) => { item.tabIndex = i === next ? 0 : -1; });
          links[next].focus();
        }
      });
    });
    return links;
  }

  window.SharedUI = { escape, popover, modal, tabs, dockTabs, rovingTabs };

  if (/[?&]model=(none|down)(&|$)/.test(globalThis.location?.search ?? "")) document.write('<script src="no-model.js"><\/script>');
})();
