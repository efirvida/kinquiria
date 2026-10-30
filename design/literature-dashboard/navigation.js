/* Literature mockup navigation: functional views, never open library instances. */
(function () {
  'use strict';
  var nav = document.querySelector('.library-views');
  if (!nav) return;
  var links = Array.prototype.slice.call(nav.querySelectorAll('[role="tab"]'));
  links.forEach(function (link, index) {
    link.addEventListener('keydown', function (event) {
      var next = null;
      if (event.key === 'ArrowRight') next = (index + 1) % links.length;
      else if (event.key === 'ArrowLeft') next = (index + links.length - 1) % links.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = links.length - 1;
      if (next !== null) {
        event.preventDefault();
        links.forEach(function (item, i) { item.tabIndex = i === next ? 0 : -1; });
        links[next].focus();
      }
      // Enter follows the real link. Arrows move focus without changing the route.
    });
  });
  if (!document.getElementById('panel-libraries')) return;
  function syncManager() {
    var same = location.hash === '#same-work';
    links.forEach(function (link) {
      var on = link.id === (same ? 'tab-same' : 'tab-libraries');
      link.setAttribute('aria-selected', String(on));
      link.tabIndex = on ? 0 : -1;
      if (on) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    document.getElementById('panel-libraries').hidden = same;
    document.getElementById('panel-same').hidden = !same;
  }
  window.addEventListener('hashchange', syncManager);
  syncManager();
})();
