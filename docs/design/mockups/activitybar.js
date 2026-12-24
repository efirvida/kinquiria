/* Activity bar: ONE source for every screen. A page writes
     <nav class="activitybar" aria-label="Activities" data-current="library"></nav><script src="activitybar.js"></script>
   data-current: agent | files | library | notes | analysis | claims | settings.
   Icons only by default; the name is the accessible name and the tooltip. "Icons and names" is chosen in
   Settings > Appearance and kept here in localStorage (ADR-0075). */
(() => {
  const nav = document.currentScript.previousElementSibling;
  if (!nav || !nav.classList.contains('activitybar')) return;
  const PLACES = [
    ['agent', 'agent.html', 'Agent', 'sparkle'],
    ['files', 'files.html', 'Files', 'folder'],
    ['library', 'library.html', 'Library', 'library'],
    ['notes', 'notes.html', 'Notes', 'network'],
    ['analysis', 'analysis.html', 'Analysis', 'bar-chart'],
    ['claims', 'ledger.html', 'Claims', 'list-checks'],
    null,
    ['settings', 'settings-models.html', 'Settings', 'sliders'],
  ];
  const ICONS = {
    sparkle: '<path d="M11 3l1.9 5.6L18.5 10.5l-5.6 1.9L11 18l-1.9-5.6L3.5 10.5l5.6-1.9z"/><path d="M19 15.5v4M17 17.5h4"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    library: '<path d="M4.5 4v16M9.5 4v16M14 5.5l5 14.5"/>',
    'network': '<circle cx="12" cy="5" r="2"/><circle cx="5" cy="19" r="2"/><circle cx="19" cy="19" r="2"/><path d="M12 7v4.5M12 11.5l-6 5.5M12 11.5l6 5.5"/>',
    'bar-chart': '<path d="M6 20v-5M12 20V6M18 20v-9"/>',
    'list-checks': '<path d="M10.5 6H21M10.5 12H21M10.5 18H21M3 6l1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/>',
    'sliders': '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.2"/><circle cx="8" cy="17" r="2.2"/>',
  };
  const missing = Object.keys(ICONS).filter((id) => !document.getElementById('i-' + id));
  if (missing.length) document.body.insertAdjacentHTML('afterbegin', '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">' + missing.map((id) => '<symbol id="i-' + id + '" viewBox="0 0 24 24">' + ICONS[id] + '</symbol>').join('') + '</svg>');
  nav.innerHTML = PLACES.map((p) => p === null ? '<span class="spacer"></span>'
    : `<a class="act" href="${p[1]}" aria-label="${p[2]}" title="${p[2]}"${p[0] === nav.dataset.current ? ' aria-current="page"' : ''}><svg class="i i-lg" aria-hidden="true"><use href="#i-${p[3]}"/></svg><span class="act-name" aria-hidden="true">${p[2]}</span></a>`).join('');
  const KEY = 'gs-rail-names';
  const names = () => { try { return localStorage.getItem(KEY) === 'on'; } catch { return false; } };
  const paint = () => nav.classList.toggle('has-labels', names());
  window.ActivityBar = { names, set(on) { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private window */ } document.querySelectorAll('.activitybar').forEach((n) => n.classList.toggle('has-labels', on)); } };
  paint();
})();
