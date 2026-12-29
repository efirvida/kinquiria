/* Taking a reference out of sight (ADR-0058): the Remove… menu of a library reference, the notice that follows an
   exclusion, and the confirmation dialog of the two acts that cannot be undone (Delete from a library, Discard of a
   waiting document). One implementation for library.html (dock), the reference modal (reference-modal.js) and
   imports-inbox.html. Mockup only: the sample names and ids are labelled as such. Needs shared-ui.js (SharedUI.modal).

     RemoveDialogs.mountMenu(anchor, { id, noteId, library, title, onExclude })
                                  writes the Remove… menu button into anchor (a .menu-anchor): "Exclude from library" and
                                  "Delete…". A read-only library (hash #edit-readonly) draws it disabled; noteId names the
                                  reason beside it. Returns { button }.
     RemoveDialogs.exclude(foot, { library, dependants })
                                  writes the notice "Excluded. It is waiting in Documents to review. Undo" into foot.
                                  With dependants it lists what rests on the reference, in words. Undo restores it.
     RemoveDialogs.confirm({ kind, many, title, library, hasPdf, excludedFrom, onConfirm, from })
                                  kind "delete" (a library reference) or "discard" (a waiting document). A dialog with a
                                  corner Close, no Esc, Cancel, and a danger button. onConfirm returns { ok:false, message }
                                  to show a refusal (has_dependants) in words and keep the dialog open.
   Hash states: #excluded, #excluded-dependants, #exclude-refused (library.html), #delete, #delete-refused (library.html),
   #discard (imports-inbox.html), #remove-menu (the open menu). */
(() => {
  'use strict';
  const icon = (name, extra) => '<svg class="i' + (extra ? ' ' + extra : '') + '" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const READ_ONLY = 'Read-only library: nothing can be removed from it';
  const SAMPLE_DEPENDANTS = { claims: ['C-004', 'C-011'], evidenceLinks: ['EL-0001'], notes: 3 };
  const REFUSAL = 'Not deleted. Claims C-004 and C-011 rest on this reference. Settle them first, or exclude it instead.';

  /* The pages that open the reference modal (Keywords, Taxonomy, Vocabulary map) do not draw every icon used here. */
  const ICONS = {
    trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4L17.5 7M10 11v6M14 11v6"/>',
    'x-circle': '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>'
  };
  const missing = Object.keys(ICONS).filter(name => !document.getElementById('i-' + name));
  if (missing.length) {
    document.body.insertAdjacentHTML('beforeend', '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>' +
      missing.map(name => '<symbol id="i-' + name + '" viewBox="0 0 24 24">' + ICONS[name] + '</symbol>').join('') + '</defs></svg>');
  }

  /* ---------- the Remove… menu ---------- */
  function mountMenu(anchor, { id, noteId, library, title, onExclude }) {
    anchor.classList.add('rm-anchor');
    anchor.innerHTML =
      '<button class="btn btn-sm" type="button" id="' + id + '" aria-haspopup="menu" aria-expanded="false" aria-controls="' + id + '-menu">Remove…' + icon('chevron-down', 'i-sm') + '</button>' +
      '<div class="menu is-up" id="' + id + '-menu" role="menu" aria-label="Remove" hidden>' +
      '<button class="menu-item" type="button" role="menuitem" data-act="exclude" title="Sends it back to Documents to review. You can add it again.">' + icon('inbox') + 'Exclude from library</button>' +
      '<button class="menu-item" type="button" role="menuitem" data-act="delete" aria-haspopup="dialog" title="Removes it and its PDF copy for good. Your notes stay.">' + icon('trash') + 'Delete…</button>' +
      '</div>';
    const button = anchor.querySelector('button.btn'), menu = anchor.querySelector('.menu');
    if (location.hash === '#edit-readonly') {
      button.disabled = true; button.setAttribute('aria-disabled', 'true'); button.title = READ_ONLY;
      if (noteId) button.setAttribute('aria-describedby', noteId);
      return { button };
    }
    const pop = SharedUI.popover({ button, panel: menu });
    menu.addEventListener('click', event => {
      const item = event.target.closest('.menu-item'); if (!item) return;
      pop.set(false);
      if (item.dataset.act === 'exclude') onExclude();
      else confirm({
        kind: 'delete', title: title(), library, from: button,
        onConfirm: () => {
          if (location.hash === '#delete-refused') return { ok: false, message: REFUSAL };
          deleted(anchor.parentElement, button);
          return { ok: true };
        }
      });
    });
    if (location.hash === '#remove-menu') pop.set(true);
    return { button, menu, pop };
  }

  /* ---------- the notice after Exclude ---------- */
  function exclude(foot, { library, dependants }) {
    foot.querySelector('.rm-notice')?.remove();
    if (location.hash === '#exclude-refused') {
      const refused = document.createElement('div');
      refused.className = 'rm-notice is-error';
      refused.setAttribute('role', 'alert');
      refused.innerHTML = icon('x-circle') + '<div class="rm-notice-text"><p>Not excluded. That library is read-only.</p></div>';
      foot.prepend(refused);
      return;
    }
    const note = document.createElement('div');
    note.className = 'rm-notice' + (dependants ? ' is-warn' : '');
    note.setAttribute('role', 'status');
    const list = dependants
      ? '<p>These rest on it and stay as they are:</p><ul class="rm-deps"><li>Claims: ' + dependants.claims.join(', ') + '</li><li>Evidence links: ' + dependants.evidenceLinks.join(', ') +
        '</li><li>Notes: ' + dependants.notes + '</li></ul>'
      : '';
    note.innerHTML = icon(dependants ? 'alert' : 'check-circle') +
      '<div class="rm-notice-text"><p>Excluded. It is waiting in Documents to review.</p>' + list + '</div>' +
      '<button class="btn btn-sm rm-undo" type="button">Undo</button>';
    foot.prepend(note);
    note.querySelector('.rm-undo').onclick = () => {
      note.classList.remove('is-warn');
      note.innerHTML = icon('check-circle') + '<div class="rm-notice-text"><p>Back in ' + esc(library) + '.</p></div>';
    };
  }

  /* After Delete: the reference is gone, and the notice says what was kept. There is no Undo. */
  function deleted(foot, button) {
    foot.querySelector('.rm-notice')?.remove();
    const note = document.createElement('div');
    note.className = 'rm-notice';
    note.setAttribute('role', 'status');
    note.innerHTML = icon('check-circle') + '<div class="rm-notice-text"><p>Deleted. Your notes and annotations stay in the project.</p></div>';
    foot.prepend(note);
    button.disabled = true; button.setAttribute('aria-disabled', 'true');
  }

  /* ---------- the confirmation dialog ---------- */
  let dialog;
  function build() {
    if (dialog) return dialog;
    document.body.insertAdjacentHTML('beforeend',
      '<div class="scrim" id="rm-scrim" hidden></div>' +
      '<div class="dialog is-modal rm-dialog" id="rm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="rm-title" aria-describedby="rm-note" hidden>' +
      '<button class="btn btn-ghost btn-icon btn-sm dialog-close" type="button" aria-label="Close" title="Close">' + icon('x') + '</button>' +
      '<div class="dialog-head">' + icon('trash', 'i-lg') + '<div><h2 class="dialog-title" id="rm-title"></h2><p class="dialog-note" id="rm-note"></p></div></div>' +
      '<div class="notice is-error rm-refusal" id="rm-refusal" role="alert" hidden></div>' +
      '<dl class="rm-effects"><dt>Goes</dt><dd id="rm-goes"></dd><dt>Stays</dt><dd id="rm-stays"></dd></dl>' +
      '<div class="dialog-actions"><button class="btn" type="button" id="rm-cancel">Cancel</button><button class="btn btn-danger" type="button" id="rm-confirm"></button></div>' +
      '</div>');
    const root = document.getElementById('rm-dialog');
    const modal = SharedUI.modal({ root, layers: [root, document.getElementById('rm-scrim')], initial: document.getElementById('rm-cancel') });
    root.querySelector('.dialog-close').onclick = modal.close;
    document.getElementById('rm-cancel').onclick = modal.close;
    dialog = { root, modal, confirm: document.getElementById('rm-confirm'), refusal: document.getElementById('rm-refusal') };
    return dialog;
  }

  function confirm({ kind, many, title, library, hasPdf = true, excludedFrom, onConfirm, from }) {
    const d = build();
    const deleting = kind === 'delete';
    const name = '<b>' + esc(title) + '</b>';
    document.getElementById('rm-title').textContent = many ? (deleting ? 'Delete these references?' : 'Discard these documents?') : deleting ? 'Delete this reference?' : 'Discard this document?';
    document.getElementById('rm-note').innerHTML = deleting
      ? 'Delete ' + name + ' from <b>' + esc(library) + '</b>?'
      : 'Discard ' + name + '?';
    document.getElementById('rm-goes').textContent = many
      ? (deleting ? 'The references leave the library for good, and their PDF copies are removed.' : 'The documents leave Documents to review, and the PDF copies kept for them are removed.')
      : deleting
      ? 'The reference leaves the library for good, and its PDF copy is removed.'
      : (hasPdf ? 'The document leaves Documents to review, and the PDF copy kept for it is removed.' : 'The document leaves Documents to review. The .bib file is not changed.') +
        (excludedFrom ? ' It was excluded from ' + excludedFrom + ', so it is deleted from there too.' : '');
    document.getElementById('rm-stays').textContent = 'Your notes and annotations stay in the project.';
    d.confirm.innerHTML = icon('trash') + (deleting ? 'Delete' : 'Discard');
    d.refusal.hidden = true; d.refusal.innerHTML = '';
    d.confirm.onclick = () => {
      const answer = onConfirm();
      if (answer && answer.ok === false) {
        d.refusal.hidden = false;
        d.refusal.innerHTML = icon('x-circle') + '<p>' + esc(answer.message) + '</p>';
        return;
      }
      d.modal.close();
    };
    d.modal.open(document.getElementById('rm-cancel'), from);
    return d;
  }

  window.RemoveDialogs = { mountMenu, exclude, confirm, READ_ONLY, SAMPLE_DEPENDANTS, REFUSAL };
})();
