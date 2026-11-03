/* Keyword picker: choose keywords and preferred terms that already exist, never free text.
   One source for every place that picks keywords: the preferred term editor (term-editor.js)
   and the theme form's Includes and Excludes (taxonomy.html). Styles: vocabulary.css (.kt-*).

   const picker = KeywordPicker.mount(host, {
     label,            // accessible name of the list, e.g. "Keywords in thesis"
     items,            // [{ form, count, term?: true, variants? }]  term: a preferred term; variants: the forms it holds (the filter matches them too)
     chosen,           // forms already picked
     takenBy(form),    // optional: name of what already holds the form (row disabled, "in X")
     takenText(owner), // optional: the note of a disabled row, instead of "in X" (e.g. "Already confirmed here")
     filterLabel,      // optional: placeholder of the filter, default "Filter keywords"
     noMatch,          // optional: text when the filter matches nothing, default "No keyword matches."
     empty,            // text when nothing is picked
     onChange(chosen),
   });
   picker.value()  → the picked forms;  picker.set(forms) */
(() => {
  const icon = name => '<svg class="i" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const normalize = value => value.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[-–—]/g, ' ').replace(/\s+/g, ' ');
  let seq = 0;
  window.KeywordPicker = {
    mount(host, options) {
      const id = 'kp-' + (++seq);
      let chosen = [...new Set(options.chosen || [])];
      host.innerHTML = '<div class="tag-edit kt-picked" role="group" aria-label="Picked: ' + esc(options.label) + '"></div>'
        + '<div class="field kt-pick-filter">' + icon('search') + '<input class="input" type="search" id="' + id + '-filter" placeholder="' + esc(options.filterLabel || 'Filter keywords') + '" aria-label="Filter ' + esc(options.label) + '"></div>'
        + '<div class="kt-pick" role="group" aria-label="' + esc(options.label) + '"></div>';
      const picked = host.querySelector('.kt-picked'), filter = host.querySelector('input'), list = host.querySelector('.kt-pick');
      const changed = () => options.onChange && options.onChange([...chosen]);
      function renderList() {
        const query = normalize(filter.value);
        const matches = row => !query || normalize(row.form).includes(query) || (row.variants || []).some(variant => normalize(variant).includes(query));
        list.innerHTML = options.items.filter(matches).map(row => {
          const owner = options.takenBy && options.takenBy(row.form);
          return '<label class="' + (owner ? 'is-taken' : '') + '"' + (owner ? ' title="' + esc(options.takenText ? options.takenText(owner) : 'Already in ' + owner) + '"' : '') + '><input type="checkbox" value="' + esc(row.form) + '"' + (chosen.includes(row.form) ? ' checked' : '') + (owner ? ' disabled' : '') + '>'
            + '<span class="kt-li-name">' + (row.term ? icon('layers') : '') + esc(row.form) + '</span>' + (owner ? '<span class="meta">' + esc(options.takenText ? options.takenText(owner) : 'in ' + owner) + '</span>' : '') + '<span class="kt-count tnum">' + row.count + '</span></label>';
        }).join('') || '<p class="meta kt-empty">' + esc(options.noMatch || 'No keyword matches.') + '</p>';
        list.querySelectorAll('input').forEach(box => box.onchange = () => {
          chosen = box.checked ? [...chosen, box.value] : chosen.filter(form => form !== box.value);
          renderPicked(); changed();
        });
      }
      function renderPicked() {
        picked.innerHTML = chosen.length ? chosen.map(form => '<span class="tag">' + esc(form) + '<button class="tag-x" type="button" aria-label="Remove ' + esc(form) + '" data-form="' + esc(form) + '">' + icon('x') + '</button></span>').join('') : '<span class="meta">' + esc(options.empty || 'Pick keywords below.') + '</span>';
        picked.querySelectorAll('.tag-x').forEach(button => button.onclick = () => {
          chosen = chosen.filter(form => form !== button.dataset.form);
          renderPicked(); renderList(); changed(); filter.focus();
        });
      }
      filter.oninput = renderList;
      renderPicked(); renderList();
      return {
        value: () => [...chosen],
        set(forms) { chosen = [...new Set(forms)]; filter.value = ''; renderPicked(); renderList(); },
        focus: () => filter.focus(),
      };
    },
  };
})();
