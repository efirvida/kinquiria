/* Project cell: the last column "Project" of every table whose rows can belong to the project
   (Keywords, Taxonomy; ADR-0038 decisions 4 and 5). One component, so the mark looks and works the same.
     ProjectCell.html({ name, selected, cited })   cited: a list like "note x, theme y" or ''.
       selected → button "In project" (teal), click removes it from the selection;
       cited only → "Cited" with a link icon, not removable while cited; the title says where;
       neither → button "+ Add", shown on row hover and focus.
     ProjectCell.bind(root, onToggle(name))         one delegated click handler for every cell under root.
   Styles: vocabulary.css (.pc). */
(() => {
  const icon = name => '<svg class="i" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  window.ProjectCell = {
    html({ name, selected, cited }) {
      const n = esc(name);
      if (selected) return '<button class="pc is-on" type="button" data-name="' + n + '" aria-pressed="true" aria-label="' + n + ' is in the project. Remove it" title="' + (cited ? 'Selected, and cited in ' + esc(cited) + '. Click to remove from your selection.' : 'Selected for this project. Click to remove.') + '">' + icon(cited ? 'link' : 'pin') + 'In project</button>';
      if (cited) return '<span class="pc is-cited" role="img" aria-label="' + n + ' is in the project because it is cited in ' + esc(cited) + '" title="In this project: cited in ' + esc(cited) + '. Remove the citations to take it out.">' + icon('link') + 'Cited</span>';
      return '<button class="pc is-add" type="button" data-name="' + n + '" aria-pressed="false" aria-label="Add ' + n + ' to the project" title="Add to this project">' + icon('plus') + 'Add</button>';
    },
    bind(root, onToggle) {
      root.addEventListener('click', event => {
        const button = event.target.closest('button.pc');
        if (!button || !root.contains(button)) return;
        event.stopPropagation();
        onToggle(button.dataset.name);
      });
    },
  };
})();
