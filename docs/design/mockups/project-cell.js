/* Project cell: the last column "Project" of every table whose rows can belong to the project
   (Keywords, Taxonomy; ADR-0038 decisions 4 and 5). One component, so the mark looks and works the same.
     ProjectCell.html({ name, selected, cited })   cited: a list like "note x, theme y" or ''.
       At rest the cell says the state in words: "In project", "Cited" (it is used somewhere, so it cannot be taken out) or nothing.
       On the hovered or focused row it offers the one action: "Remove" or "Add".
     ProjectCell.bind(root, onToggle(name))         one delegated click handler for every cell under root.
   Styles: vocabulary.css (.pc). */
(() => {
  const icon = name => '<svg class="i" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  window.ProjectCell = {
    html({ name, selected, cited }) {
      const n = esc(name);
      if (selected) return '<span class="pc-box"><span class="pc is-on"' + (cited ? ' title="Also cited in ' + esc(cited) + '"' : '') + '>' + icon(cited ? 'link' : 'pin') + 'In project</span>'
        + '<button class="pc is-act" type="button" data-name="' + n + '" aria-label="Remove ' + n + ' from the project">' + icon('x') + 'Remove</button></span>';
      if (cited) return '<span class="pc is-cited" title="In this project because it is cited in ' + esc(cited) + '. Remove the citations to take it out.">' + icon('link') + 'Cited</span>';
      return '<button class="pc is-act" type="button" data-name="' + n + '" aria-label="Add ' + n + ' to the project">' + icon('plus') + 'Add</button>';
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
