/* Keyword scope: "All in <library> N | In project N" (ADR-0038). One control for every view that shows
   keywords (Keywords, the keyword map). The project's keywords are the selected ones plus the cited ones.
   Default: when the project has keywords, the view opens on "In project"; otherwise on the library.

   const scope = KeywordScope.mount(host, { library, total, inProject, onChange(value) });
   scope.value() → 'library' | 'project';  scope.setCounts(total, inProject) */
(() => {
  const pin = '<svg class="i" aria-hidden="true"><use href="#i-pin"/></svg>';
  window.KeywordScope = {
    mount(host, options) {
      let value = options.inProject > 0 ? 'project' : 'library';
      host.classList.add('seg');
      host.setAttribute('role', 'group');
      host.setAttribute('aria-label', 'Show keywords from');
      host.innerHTML = '<button type="button" data-scope="library">All in ' + options.library + ' <span class="tnum"></span></button>'
        + '<button type="button" data-scope="project">' + pin + 'In project <span class="tnum"></span></button>';
      const buttons = [...host.querySelectorAll('button')];
      const paint = () => buttons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.scope === value)));
      buttons.forEach(button => button.addEventListener('click', () => {
        if (value === button.dataset.scope) return;
        value = button.dataset.scope; paint(); options.onChange(value);
      }));
      const api = {
        value: () => value,
        setCounts(total, inProject) {
          buttons[0].querySelector('.tnum').textContent = total;
          buttons[1].querySelector('.tnum').textContent = inProject;
        },
      };
      api.setCounts(options.total, options.inProject);
      paint();
      return api;
    },
  };
})();
