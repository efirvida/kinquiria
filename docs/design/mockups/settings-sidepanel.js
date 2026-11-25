/* Settings side panel: ONE source for every Settings screen (settings, settings-models,
   settings-providers, settings-sources, settings-tools, settings-notifications). A page writes
   <aside class="sidepanel" aria-label="Settings sections" data-current="…"></aside> followed by
   <script src="settings-sidepanel.js"></script>. data-current: models | providers (also lights the
   Models row) | sources | tools | permissions | notifications | appearance. */
(() => {
  const aside = document.currentScript.previousElementSibling;
  if (!aside || !aside.classList.contains('sidepanel')) return;
  aside.innerHTML = `
      <div class="panel-head">
        <h2 class="panel-title">Settings</h2>
      </div>
      <div class="panel-tools">
        <div class="field">
          <svg class="i" aria-hidden="true"><use href="#i-search"/></svg>
          <label class="sr-only" for="settings-search">Search settings</label>
          <input class="input" id="settings-search" type="search" placeholder="Search settings">
        </div>
      </div>
      <div class="panel-body">
        <nav class="tree" aria-label="Settings sections">
          <a class="tree-row" href="settings-models.html"><svg class="i" aria-hidden="true"><use href="#i-bot"/></svg><span class="label">Models</span><span class="trail"><span class="tag">2 connected</span></span></a>
          <a class="tree-row" href="settings-sources.html"><svg class="i" aria-hidden="true"><use href="#i-database"/></svg><span class="label">Data sources</span><span class="trail"><span class="tag">2 keys set</span></span></a>
          <a class="tree-row" href="settings-tools.html"><svg class="i" aria-hidden="true"><use href="#i-hammer"/></svg><span class="label">Tools and packages</span><span class="trail"><span class="tag">1 installing</span></span></a>
          <a class="tree-row" href="environments.html"><svg class="i" aria-hidden="true"><use href="#i-box"/></svg><span class="label">Environments</span></a>
          <a class="tree-row" href="settings.html"><svg class="i" aria-hidden="true"><use href="#i-shield-check"/></svg><span class="label">Permissions and sandbox</span></a>
          <a class="tree-row" href="#"><svg class="i" aria-hidden="true"><use href="#i-file-code"/></svg><span class="label">Editor and LaTeX</span></a>
          <a class="tree-row" href="settings-appearance.html"><svg class="i" aria-hidden="true"><use href="#i-palette"/></svg><span class="label">Appearance</span></a>
          <a class="tree-row" href="settings-notifications.html"><svg class="i" aria-hidden="true"><use href="#i-bell"/></svg><span class="label">Notifications</span></a>
          <a class="tree-row" href="#"><svg class="i" aria-hidden="true"><use href="#i-info"/></svg><span class="label">About</span></a>
        </nav>
      </div>
`;
  const links = { models: 'settings-models.html', providers: 'settings-models.html', sources: 'settings-sources.html', tools: 'settings-tools.html', permissions: 'settings.html', notifications: 'settings-notifications.html', appearance: 'settings-appearance.html' };
  const current = aside.dataset.current;
  aside.querySelector('a.tree-row[href="' + links[current] + '"]')?.setAttribute('aria-current', 'page');
  /* The Models page updates this tag when no provider is connected. */
  if (current === 'models') aside.querySelector('a.tree-row[href="settings-models.html"] .tag').id = 'conn-tag';
})();
