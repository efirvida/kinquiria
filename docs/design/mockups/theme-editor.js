/* Theme editor: one dialog for every place that makes, edits or accepts a theme
   (Taxonomy: New theme, Edit; Review queue: Accept… on a proposed theme).
   Three columns (Theme | Includes | Excludes); Includes and Excludes are picked with the shared keyword picker
   (keyword-picker.js). Styles: vocabulary.css (.th-*). Mockup preview only: nothing is persisted or attributed to a real person.
   Needs shared-ui.js (SharedUI.modal) and keyword-picker.js.

   ThemeEditor.open({
     title,            // "New theme" | "Edit <theme>" | "Accept <proposal> as a theme"
     note,             // optional: the line under the title; default says saving adds a line to the theme's history
     name, parent,     // prefilled; parent is a theme name or null (top level)
     definition,       // prefilled
     includes,         // normal forms already picked
     excludes,
     themes,           // names the parent can be
     vocabulary,       // [{ form, count, term? }] every keyword and preferred term of the library
     submit,           // optional: label of the primary button, default "Save"
     onSave({ name, parent, definition, includes, excludes }),
   }) */
(() => {
  const icon = name => '<svg class="i" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const markup = '<div class="scrim th-editor-scrim" hidden>'
    + '<div class="dialog modal th-editor" role="dialog" aria-modal="true" aria-labelledby="th-edit-title" hidden>'
    + '<button class="btn btn-ghost btn-icon btn-sm dialog-close" type="button" aria-label="Close" title="Close"><svg class="i" aria-hidden="true"><use href="#i-x"/></svg></button>'
    + '<div class="th-editor-head"><h2 class="dialog-title" id="th-edit-title">New theme</h2>'
    + '<p class="dialog-note" id="th-edit-note"></p></div>'
    + '<form class="th-editor-cols" onsubmit="return false">'
    + '<section class="th-col" aria-labelledby="th-col-theme"><h3 class="ref-label" id="th-col-theme">Theme</h3>'
    + '<label class="field-label" for="th-label">Theme name</label><input class="input" id="th-label" type="text">'
    + '<label class="field-label" for="th-parent">Parent theme</label><select class="select" id="th-parent"></select>'
    + '<label class="field-label" for="th-definition">Definition</label><textarea class="textarea" id="th-definition" rows="6"></textarea></section>'
    + '<section class="th-col" aria-labelledby="th-inc-l"><h3 class="ref-label" id="th-inc-l">Includes</h3>'
    + '<p class="field-help">A source joins the theme when one of its keywords is here. A preferred term counts all its variants.</p>'
    + '<div class="th-picker" id="th-includes-picker"></div></section>'
    + '<section class="th-col" aria-labelledby="th-exc-l"><h3 class="ref-label" id="th-exc-l">Excludes</h3>'
    + '<p class="field-help">A keyword here keeps the source out of the theme.</p>'
    + '<div class="th-picker" id="th-excludes-picker"></div></section>'
    + '</form>'
    + '<div class="dialog-actions th-editor-foot">'
    + '<p class="meta">' + icon('info') + '<span>Keywords come from the sources; make new ones or preferred terms in <a href="keywords.html">Keywords</a>.</span></p>'
    + '<button class="btn" type="button" id="th-cancel">Cancel</button>'
    + '<button class="btn btn-primary" type="button" id="th-save">' + icon('save') + '<span>Save</span></button>'
    + '</div></div></div>';

  let scrim, dialogEl, options, includes, excludes, dialog;
  const $ = selector => scrim.querySelector(selector);

  function build() {
    document.body.insertAdjacentHTML('beforeend', markup);
    scrim = document.body.lastElementChild; dialogEl = scrim.querySelector('.th-editor');
    dialog = SharedUI.modal({ root: dialogEl, layers: [dialogEl, scrim], initial: $('#th-label') });
    $('#th-cancel').onclick = dialog.close;
    $('.dialog-close').onclick = dialog.close;
    $('#th-save').onclick = () => {
      dialog.hide();
      options.onSave({ name: $('#th-label').value.trim(), parent: $('#th-parent').selectedIndex ? $('#th-parent').value : null,
        definition: $('#th-definition').value.trim(), includes: includes.value(), excludes: excludes.value() });
      dialog.restore();
    };
  }

  window.ThemeEditor = {
    open(next) {
      if (!scrim) build();
      options = next;
      $('#th-edit-title').textContent = next.title || 'New theme';
      $('#th-edit-note').innerHTML = icon('info') + esc(next.note || 'Saving adds a line to the theme’s history: what changed, who and when.');
      $('#th-save span').textContent = next.submit || 'Save';
      $('#th-label').value = next.name || '';
      $('#th-definition').value = next.definition || '';
      $('#th-parent').innerHTML = '<option>None (top level)</option>' + (next.themes || []).filter(name => name !== next.name)
        .map(name => '<option' + (name === next.parent ? ' selected' : '') + '>' + esc(name) + '</option>').join('');
      excludes = null;
      includes = KeywordPicker.mount($('#th-includes-picker'), { label: 'Includes', items: next.vocabulary, chosen: next.includes || [], empty: 'No keyword yet: the theme stays empty.',
        takenBy: form => excludes && excludes.value().indexOf(form) >= 0 ? 'Excludes' : undefined });
      excludes = KeywordPicker.mount($('#th-excludes-picker'), { label: 'Excludes', items: next.vocabulary, chosen: next.excludes || [], empty: 'Nothing excluded.',
        takenBy: form => includes.value().indexOf(form) >= 0 ? 'Includes' : undefined });
      dialog.open();
    },
  };
})();
