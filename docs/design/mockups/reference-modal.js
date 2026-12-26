/* Reference modal: the reference detail of the Library dock (library.html #panel-reference) in a dialog, for every
   page that lists documents without a Library dock (Keywords, Taxonomy). One component: the markup, the loading
   and the wiring of "Show more" and of the keyword chips live here. Needs shared-ui.js (SharedUI.modal).
   The detail is loaded from library.html so its markup has one source; the app renders both with ReferenceDetail.
     (its Edit metadata button opens ReferenceEditor, reference-editor.js: the same editor as the Library dock's)
     ReferenceModal.mount({ before })   writes the dialog into <body> (before `before`, else last).
       returns { open(button) }         shows the detail titled with button's text; focus returns to button on close. */
(() => {
  const icon = name => '<svg class="i" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const markup = '<div class="scrim ref-scrim" hidden>'
    + '<div class="dialog modal ref-modal" role="dialog" aria-modal="true" aria-labelledby="ref-title">'
    + '<button class="btn btn-ghost btn-icon btn-sm dialog-close" type="button" id="ref-modal-close" aria-label="Close" title="Close">' + icon('x') + '</button>'
    + '<div class="ref-modal-head">'
    + '<span class="meta">Reference</span>'
    + '</div>'
    + '<div class="ref-scroll ref-modal-body" id="ref-modal-body"></div>'
    + '<div class="dock-foot ref-modal-foot"><button class="btn btn-sm" type="button" id="ref-modal-edit" aria-haspopup="dialog">' + icon('pencil') + 'Edit metadata</button><span class="menu-anchor" id="ref-modal-remove-anchor"></span></div>'
    + '</div></div>';
  let mounted;

  function wire(body) {
    const kwList = body.querySelector('#kw-list'), kwAdd = body.querySelector('#kw-add');
    if (kwList && kwAdd) {
      kwList.onclick = event => {
        const chip = event.target.closest('button.chip'); if (!chip) return;
        chip.setAttribute('aria-pressed', String(chip.getAttribute('aria-pressed') !== 'true'));
        const n = kwList.querySelectorAll('button.chip[aria-pressed="true"]').length;
        kwAdd.disabled = !n; kwAdd.textContent = n ? 'Add ' + n + ' to project keywords' : 'Add to project keywords';
      };
      kwAdd.onclick = () => {
        kwList.querySelectorAll('button.chip[aria-pressed="true"]').forEach(chip => { chip.closest('li').innerHTML = '<span class="chip chip-selected" title="In the project’s keywords">' + icon('check') + esc(chip.textContent.trim()) + '</span>'; });
        kwAdd.disabled = true; kwAdd.textContent = 'Add to project keywords';
      };
    }
    const more = body.querySelector('.abstract-more');
    if (more) more.onclick = () => {
      const open = more.getAttribute('aria-expanded') === 'true';
      body.querySelector('#' + more.getAttribute('aria-controls')).classList.toggle('is-clamped', open);
      more.setAttribute('aria-expanded', String(!open)); more.firstChild.nodeValue = open ? 'Show more' : 'Show less';
    };
  }

  function mount({ before = null } = {}) {
    if (mounted) return mounted;
    document.body.insertBefore(new DOMParser().parseFromString(markup, 'text/html').body.firstElementChild, before);
    const root = document.querySelector('.ref-scrim'), close = root.querySelector('#ref-modal-close'), body = root.querySelector('#ref-modal-body');
    const modal = SharedUI.modal({ root, initial: close });
    close.onclick = modal.close;
    /* The same editor as the Library dock's (reference-editor.js), loaded the first time it is asked for. */
    const edit = root.querySelector('#ref-modal-edit');
    edit.onclick = async () => {
      if (!window.ReferenceEditor) await new Promise((resolve, reject) => { const s = document.createElement('script'); s.src = 'reference-editor.js'; s.onload = resolve; s.onerror = reject; document.head.append(s); });
      ReferenceEditor.mount({}).open(edit);
    };
    if (location.hash === '#edit-readonly') {
      const note = document.createElement('p');
      note.className = 'meta edit-note'; note.id = 'ref-modal-edit-note'; note.textContent = 'Read-only library: nothing can be edited here';
      edit.parentElement.append(note); edit.disabled = true; edit.setAttribute('aria-disabled', 'true'); edit.setAttribute('aria-describedby', note.id); edit.title = note.textContent;
    }
    /* Remove… (remove-dialogs.js), loaded the first time the modal is mounted; the reference is in the library "Thesis". */
    const foot = root.querySelector('.ref-modal-foot');
    const script = document.createElement('script');
    script.src = 'remove-dialogs.js';
    script.onload = () => RemoveDialogs.mountMenu(root.querySelector('#ref-modal-remove-anchor'), {
      id: 'ref-modal-remove', noteId: 'ref-modal-edit-note', library: 'Thesis', title: () => body.querySelector('.ref-title').textContent,
      onExclude: () => RemoveDialogs.exclude(foot, { library: 'Thesis', dependants: null })
    });
    document.head.append(script);
    root.addEventListener('click', event => { if (event.target === event.currentTarget) modal.close(); });
    async function open(button) {
      if (!body.dataset.loaded) {
        try {
          const page = new DOMParser().parseFromString(await (await fetch('library.html')).text(), 'text/html');
          body.innerHTML = page.querySelector('#ref-body').innerHTML;
          /* Here is room: the abstract is whole and the details are open. */
          body.querySelector('#abstract-text').classList.remove('is-clamped'); body.querySelector('.abstract-more').remove(); body.querySelector('#ref-details').open = true;
          body.dataset.loaded = '1';
          wire(body);
        } catch { body.innerHTML = '<p class="meta">Open this mockup from the mockup server to see the reference.</p>'; }
      }
      const title = body.querySelector('.ref-title');
      if (title) title.textContent = button.textContent;
      modal.open(close, button);
    }
    mounted = {open};
    return mounted;
  }
  window.ReferenceModal = {mount};
})();
