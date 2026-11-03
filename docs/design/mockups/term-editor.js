/* Preferred term editor: one dialog for every place that makes or edits a preferred term
   (Keywords: New preferred term, Edit…, Make a preferred term…; Review queue: Accept on a pairing).
   The variants are picked with the shared keyword picker (keyword-picker.js). Styles: vocabulary.css (.kt-*).
   Mockup preview only: nothing is persisted or attributed to a real person. Needs shared-ui.js (SharedUI.modal).

   TermEditor.open({
     title,            // "New preferred term" | "Edit preferred term" | "Accept as a preferred term"
     name,             // the preferred term, prefilled
     chosen,           // normal forms already picked
     keywords,         // [{ form, count }] every keyword of the library
     ownerOf(form),    // name of the preferred term that already holds the form, or undefined
     editing,          // name of the term being edited: its own variants stay pickable
     submit,           // label of the primary button
     onSave({ name, variants }),
   }) */
(() => {
  const icon = name => '<svg class="i" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const normalize = value => value.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[-–—]/g, ' ').replace(/\s+/g, ' ');
  const markup = '<div class="scrim term-scrim" hidden>'
    + '<div class="dialog modal kt-editor" role="dialog" aria-modal="true" aria-labelledby="term-title">'
    + '<button class="btn btn-ghost btn-icon btn-sm dialog-close" type="button" aria-label="Close" title="Close"><svg class="i" aria-hidden="true"><use href="#i-x"/></svg></button>'
    + '<h2 class="dialog-title" id="term-title">New preferred term</h2>'
    + '<form>'
    + '<div class="dialog-field"><label class="field-label" for="term-name">Preferred term</label>'
    + '<input class="input" id="term-name" autocomplete="off" required aria-describedby="term-name-note">'
    + '<p class="field-help" id="term-name-note">The word that stays in the list. It can be one of the variants or a new word.</p></div>'
    + '<div class="dialog-field"><span class="field-label" id="term-variants-label">Variants <span class="tnum" id="term-picked-count">0</span></span>'
    + '<div id="term-picker"></div></div>'
    + '<p class="notice is-error" role="alert" hidden></p>'
    + '<p class="dialog-note kt-note">' + icon('history') + 'Recorded with your name. Printed forms stay in source metadata.</p>'
    + '<div class="dialog-actions"><button class="btn" type="button" id="term-cancel">Cancel</button><button class="btn btn-primary" type="submit">Save preferred term</button></div>'
    + '</form></div></div>';

  let root, options, picker, dialog, busy = false;
  const $ = selector => root.querySelector(selector);

  function build() {
    document.body.insertAdjacentHTML('beforeend', markup);
    root = document.body.lastElementChild;
    $('#term-name').oninput = () => { $('#term-name').dataset.touched = '1'; validate(); };
    dialog = SharedUI.modal({ root, initial: $('#term-name'), canClose: () => !busy });
    $('.dialog-close').onclick = dialog.close;
    $('#term-cancel').onclick = dialog.close;
    $('form').onsubmit = save;
  }
  const chosen = () => picker ? picker.value() : [];
  const problem = () => !$('#term-name').value.trim() ? 'Enter the preferred term.' : chosen().length < 2 ? 'A preferred term needs at least two variants.' : '';
  function validate() {
    $('#term-picked-count').textContent = chosen().length;
    const error = problem(), alert = $('[role="alert"]');
    alert.textContent = error; alert.hidden = !error || !$('#term-name').dataset.touched;
    $('[type="submit"]').disabled = !!error;
  }
  function save(event) {
    event.preventDefault(); $('#term-name').dataset.touched = '1';
    if (problem() || busy) { validate(); return; }
    busy = true; const submit = $('[type="submit"]'), label = submit.textContent; submit.textContent = 'Saving…';
    setTimeout(() => {
      busy = false; submit.textContent = label; dialog.hide();
      options.onSave({ name: $('#term-name').value.trim(), variants: chosen() });
      dialog.restore();
    }, 300);
  }
  window.TermEditor = {
    open(next) {
      if (!root) build();
      options = next;
      $('#term-title').textContent = next.title || 'New preferred term';
      $('[type="submit"]').textContent = next.submit || 'Save preferred term';
      $('#term-name').value = next.name || ''; delete $('#term-name').dataset.touched;
      picker = KeywordPicker.mount($('#term-picker'), {
        label: 'Keywords in thesis',
        items: next.keywords,
        chosen: next.chosen || [],
        takenBy: form => { const owner = next.ownerOf(form); return owner && owner !== next.editing ? owner : undefined; },
        empty: 'Pick at least two keywords below.',
        onChange: validate,
      });
      dialog.open(); validate();
    },
  };
})();
