/* Moving an old project's vocabulary into its libraries (ADR-0038 decision 6, ADR-0041): the banner of the Keywords page and
   its three-step dialog. One component for keywords.html#old-project and vocabulary-migration.html.
   Needs shared-ui.js and vocabulary-ui.js. Styles: vocabulary-migration.css. Mockup only: nothing is moved.
     VocabularyMigration.mount({ before, onMoved })   writes the banner before the given element. Returns { open(step) }. */
(() => {
  const {icon, fold} = VocabularyUI;
  const row = (what, why, name) => '<li>' + (name ? icon(name) : '') + '<span>' + what + '</span><span class="why tnum">' + why + '</span></li>';
  const banner = '<section class="vm-banner" id="vm-banner" aria-labelledby="vm-banner-title"><span id="vm-icon">' + icon('alert', 'i i-lg') + '</span>'
    + '<div><h2 id="vm-banner-title">This project has a vocabulary of its own from an earlier version</h2>'
    + '<p id="vm-banner-text">Terms and themes now live in the library they describe. The old ones do not show until you move them. No file is deleted.</p></div>'
    + '<div class="vm-actions"><button class="btn btn-primary" type="button" id="vm-open" aria-haspopup="dialog">Review the move…</button></div></section>';
  const dialogHtml = '<div class="scrim vm-scrim" hidden><div class="dialog modal vm-dialog" role="dialog" aria-modal="true" aria-labelledby="vm-title">'
    + '<button class="btn btn-ghost btn-icon btn-sm dialog-close" type="button" aria-label="Close" title="Close">' + icon('x') + '</button>'
    + '<h2 class="dialog-title" id="vm-title">Move the vocabulary into its libraries</h2>'
    + '<ol class="vm-steps" aria-label="Steps"><li id="vm-s1"><span class="n">1</span>Check the plan</li><li id="vm-s2"><span class="n">2</span>Move</li><li id="vm-s3"><span class="n">3</span>Put the old files away</li></ol>'
    + '<div class="vm-body" tabindex="0" role="region" aria-label="Step">'
    + '<div class="vm-panel" id="vm-p1"><p class="dialog-note">Each term goes to the library whose references use it. Nothing has changed yet.</p>'
    + '<table class="table" aria-label="What moves into each library"><colgroup><col><col style="width:120px"><col style="width:110px"><col style="width:90px"><col style="width:80px"></colgroup>'
    + '<thead><tr><th scope="col">Library</th><th scope="col" class="r">Preferred terms</th><th scope="col" class="r">To review</th><th scope="col" class="r">Keywords</th><th scope="col">Themes</th></tr></thead><tbody>'
    + '<tr><td><span class="cell-lead">' + icon('library') + '<span class="cell-title">thesis</span></span></td><td class="r">18</td><td class="r">9</td><td class="r">4</td><td>All 9</td></tr>'
    + '<tr><td><span class="cell-lead">' + icon('library') + '<span class="cell-title">fatigue-lab</span></span></td><td class="r">5</td><td class="r">2</td><td class="r">0</td><td>None</td></tr></tbody></table>'
    + '<div class="vm-folds">'
    + fold('Cannot move', '3', '<ul class="vm-list">' + row('<b>cohesive zone</b>', 'thesis already has a different term with this word') + row('<b>fracture</b>', 'needs Shared reading list, which is read-only') + row('<b>crack tip</b>', 'no library uses it') + '</ul>', { open: true })
    + fold('Divided between two libraries', '1', '<ul class="vm-list">' + row('<b>finite element method</b>', 'thesis: 3 variants · fatigue-lab: 2 variants') + '</ul>')
    + fold('Keywords of the themes', '17', '<ul class="vm-list">' + row('Kept', '14') + row('Kept as plain keywords, because their term goes to another library', '2') + row('Left out, because no library has them', '1') + '</ul>')
    + '</div></div>'
    + '<div class="vm-panel" id="vm-p2" hidden><p class="dialog-note">Moved. Nothing was written to a read-only library.</p><ul class="vm-list" aria-label="What moved">'
    + row('thesis', '18 terms · 9 to review · 4 keywords · 9 themes', 'check-circle') + row('fatigue-lab', '5 terms · 2 to review', 'check-circle') + row('Stayed in the project', '3', 'minus-circle') + '</ul></div>'
    + '<div class="vm-panel" id="vm-p3" hidden><p class="dialog-note">The old files go to the folder <code>vocabulary-migrated-2026-10-31-1042/</code> of the project. Nothing is deleted, and you can move them back.</p>'
    + '<label class="vm-check"><input type="checkbox" id="vm-ack"><span>The 3 that could not move will only be there. A list of them is saved as <code>leftovers.txt</code>.</span></label></div>'
    + '</div><div class="dialog-actions"><span class="vm-foot-note" id="vm-foot-note"></span><button class="btn" type="button" id="vm-cancel">Cancel</button><button class="btn btn-primary" type="button" id="vm-next"></button></div></div></div>';

  function mount({ before, onMoved = () => {} }) {
    before.insertAdjacentHTML('beforebegin', banner);
    document.body.insertAdjacentHTML('beforeend', dialogHtml);
    const $ = s => document.querySelector(s), next = $('#vm-next');
    const dialog = SharedUI.modal({ root: $('.vm-scrim'), initial: next });
    let step = 1;
    const text = { 1: ['Move now', 'You can run this again; it moves nothing twice.'], 2: ['Put the old files away…', 'The old files stay where they are until then.'], 3: ['Put away', ''] };
    function show(n) {
      step = n;
      [1, 2, 3].forEach(i => {
        $('#vm-p' + i).hidden = i !== n;
        const li = $('#vm-s' + i);
        if (i === n) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
        li.classList.toggle('is-done', i < n);
      });
      next.textContent = text[n][0]; $('#vm-foot-note').textContent = text[n][1];
      $('#vm-cancel').hidden = n === 2;
      next.disabled = n === 3 && !$('#vm-ack').checked;
    }
    function done(title, body) {
      $('#vm-banner').classList.add('is-done'); $('#vm-icon').innerHTML = icon('check-circle', 'i i-lg');
      $('#vm-banner-title').textContent = title; $('#vm-banner-text').textContent = body;
    }
    const open = (n = step) => { show(n); dialog.open(next.disabled ? $('#vm-ack') : next, $('#vm-open')); };
    $('.vm-scrim .dialog-close').onclick = dialog.close;
    $('#vm-cancel').onclick = dialog.close;
    $('#vm-open').onclick = () => open();
    $('#vm-ack').onchange = () => { next.disabled = !$('#vm-ack').checked; };
    next.onclick = () => {
      if (step === 1) { show(2); done('Moved into 2 libraries', '3 terms stay in the project until you solve them or put the old files away.'); $('#vm-open').textContent = 'Put the old files away…'; onMoved(); }
      else if (step === 2) show(3);
      else { dialog.close(); done('Old files put away', 'They are in vocabulary-migrated-2026-10-31-1042/. Nothing was deleted.'); $('#vm-open').hidden = true; }
    };
    show(1);
    return { open };
  }
  window.VocabularyMigration = { mount };
})();
