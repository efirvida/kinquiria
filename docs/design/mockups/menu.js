/* Context menu core, shared by the map canvas (map-canvas.js) and the manuscript editor (manuscript-editor.js).
   Each file still draws its own rows and submenus; this file is the one implementation of how a menu opens, is
   placed, answers the keyboard and closes. Loaded before them with <script src="menu.js"></script>.

     Menu.place(menu, x, y, { pad, anchor, flip, rect })
         Put a fixed menu at x, y inside the viewport. flip: past the right or bottom edge, open on the other side of
         the pointer (or of the anchor rect) before clamping; without it the menu is only clamped. rect: measure with
         getBoundingClientRect instead of the layout size.
     Menu.key(event, { rows, active, depth, hasSub, openSub, closeSub, closeAll, activate, escape, tab, swallow })
         The keyboard of one open menu. rows: the focusable rows of the menu that has focus; depth: 0 for the root,
         above 0 for a submenu. ArrowDown/Up wrap, Home/End, ArrowRight opens a submenu, ArrowLeft closes one,
         Enter and Space call activate(row) when given. escape: "sub" closes only the submenu first, "all" closes
         everything. tab: "close" closes without moving focus back, "swallow" keeps the menu open. swallow: also
         preventDefault on keys the menu has no action for. Returns true when the key was a menu key.
     Menu.session({ pointer, refocusOnWindow, onClose })
         Mount, dismiss and unmount one menu at a time. open(element, returnTo, { keys: { on, handler } }) closes the
         previous menu, appends element to the body and listens for a press outside it (pointer: "pointerdown" or
         "mousedown"), window blur and resize. close(refocus) removes it and puts focus back on returnTo.
         Returns { open, close, isOpen, element }. */
(() => {
  function place(menu, x, y, { pad = 6, anchor = null, flip = true, rect = false } = {}) {
    menu.style.left = '0px';
    menu.style.top = '0px';
    const size = rect ? menu.getBoundingClientRect() : { width: menu.offsetWidth, height: menu.offsetHeight };
    const w = size.width, h = size.height;
    let left = x, top = y;
    if (flip && left + w > innerWidth - pad) left = anchor ? anchor.left - w + 4 : x - w;
    if (flip && top + h > innerHeight - pad) top = anchor ? innerHeight - h - pad : y - h;
    left = Math.max(pad, Math.min(left, innerWidth - w - pad));
    top = Math.max(pad, Math.min(top, innerHeight - h - pad));
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  }

  function key(event, { rows, active, depth, hasSub, openSub, closeSub, closeAll, activate, escape = 'all', tab = 'close', swallow = false }) {
    const i = rows.indexOf(active);
    const focus = row => { if (row) row.focus({ preventScroll: true }); };
    switch (event.key) {
      case 'ArrowDown': focus(rows[(i + 1) % rows.length]); break;
      case 'ArrowUp': focus(rows[(i <= 0 ? rows.length : i) - 1]); break;
      case 'Home': focus(rows[0]); break;
      case 'End': focus(rows[rows.length - 1]); break;
      case 'ArrowRight':
        if (active && hasSub(active)) openSub(active);
        else if (!swallow) return false;
        break;
      case 'ArrowLeft':
        if (depth > 0) closeSub(depth);
        else if (!swallow) return false;
        break;
      case 'Enter': case ' ':
        if (!activate) return false;
        if (active) activate(active);
        break;
      case 'Escape':
        if (escape === 'sub' && depth > 0) closeSub(depth); else closeAll(true);
        break;
      case 'Tab':
        if (tab === 'close') { closeAll(false); return true; }
        break;
      default: return false;
    }
    event.preventDefault();
    return true;
  }

  function session({ pointer = 'pointerdown', refocusOnWindow = false, onClose } = {}) {
    let element = null, returnTo = null, off = [];
    const listen = (target, type, handler, capture) => {
      target.addEventListener(type, handler, capture);
      off.push(() => target.removeEventListener(type, handler, capture));
    };
    function close(refocus = true) {
      if (!element) return;
      element.remove();
      element = null;
      off.forEach(undo => undo());
      off = [];
      if (onClose) onClose();
      const back = returnTo;
      returnTo = null;
      if (refocus && back) back.focus();
    }
    function open(menu, back, { keys } = {}) {
      close(false);
      document.body.append(menu);
      element = menu;
      returnTo = back;
      if (keys) {
        if (keys.on === 'document') listen(document, 'keydown', keys.handler, true);
        else listen(menu, 'keydown', keys.handler, false);
      }
      listen(document, pointer, event => { if (!menu.contains(event.target)) close(false); }, true);
      listen(window, 'blur', () => close(refocusOnWindow));
      listen(window, 'resize', () => close(refocusOnWindow));
    }
    return { open, close, isOpen: () => element !== null, get element() { return element; } };
  }

  window.Menu = { place, key, session };
})();
