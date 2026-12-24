/* Where the vocabulary shown comes from (ADR-0038): this project, one library, or all of them. One menu button for every
   vocabulary page. A read-only library is marked with a lock; its keywords can be chosen for the project and not changed.
   Default: this project when it has keywords, otherwise the library.

   const scope = KeywordScope.mount(host, { library, total, inProject, project: true, onChange(value) });
     project: false   the page has no "this project" view (Taxonomy).
   scope.value() → 'project' | 'library' | 'shared' | 'all';  scope.readOnly() → a reason in words, or '';  scope.setCounts(total, inProject);  scope.set(value) */
(() => {
  const icon = (name, cls = 'i') => '<svg class="' + cls + '" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  window.KeywordScope = {
    mount(host, options) {
      const withProject = options.project !== false;
      const rows = [
        ...(withProject ? [['project', 'pin', 'This project', options.inProject]] : []),
        ['library', 'library', options.library, options.total],
        ['shared', 'lock', 'Lab shared', 1204, 'Read-only'],
        ['all', 'library', 'All libraries', options.total + 1204],
      ];
      let value = withProject && options.inProject > 0 ? 'project' : 'library';
      host.className = 'menu-anchor';
      host.innerHTML = '<button class="btn btn-sm" type="button" id="kt-scope-button" aria-haspopup="menu" aria-expanded="false" aria-controls="kt-scope-menu"></button>'
        + '<div class="menu vt-menu-start" id="kt-scope-menu" role="menu" aria-label="Show from" hidden>'
        + rows.map(([key, name, label, n, note]) => '<button class="menu-item" type="button" role="menuitemradio" aria-checked="false" data-scope="' + key + '">' + icon(name) + '<span>' + label + '</span>' + (note ? '<span class="meta">' + note + '</span>' : '') + '<span class="hint tnum">' + n + '</span></button>').join('') + '</div>';
      const button = host.querySelector('#kt-scope-button'), items = [...host.querySelectorAll('[data-scope]')];
      const paint = () => {
        const row = rows.find(([key]) => key === value);
        button.innerHTML = icon(row[1]) + row[2] + icon('chevron-down', 'i i-sm');
        items.forEach(item => item.setAttribute('aria-checked', String(item.dataset.scope === value)));
      };
      const set = next => { if (next === value) return; value = next; paint(); options.onChange(value); };
      items.forEach(item => item.addEventListener('click', () => set(item.dataset.scope)));
      VocabularyUI.menu('kt-scope-button');
      paint();
      return {
        value: () => value, set,
        readOnly: () => value === 'shared' ? 'Lab shared is read-only' : '',
        setCounts(total, inProject) {
          const put = (key, n) => { const item = items.find(i => i.dataset.scope === key); if (item) item.querySelector('.hint').textContent = n; };
          put('library', total); put('project', inProject); put('all', total + 1204);
        },
      };
    },
  };
})();
