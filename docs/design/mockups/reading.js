/* What is to read, what was read, and what the person takes from it (ADR-0096): ONE source for the details of a reference in
   the Library and in the reader. A page writes <div data-reading-mark></div> where it goes. States by hash, in the Library: #to-read, #read.
     ReadingMark.html(state, sentence)   the section; state is 'to_read', 'read' or ''.
   Only the person marks it: a PDF that was opened is not one that was read. The button that is on takes the mark back, and the
   sentence is there once the work is read, or when it has one. Mockup only: nothing is kept. */
window.ReadingMark = (() => {
  'use strict';
  const SENTENCE = 'Residual stiffness is within 8 % only up to 70 % of the life: enough for our blades, not for the last inspections.';
  const button = (id, label, state) => `<button type="button" aria-pressed="${state === id}" data-reading="${id}">${label}</button>`;
  const html = (state = '', sentence = '') => `<section class="ref-sec ref-reading" aria-labelledby="reading-label">
    <div class="ref-reading-head"><h3 class="ref-label" id="reading-label">Reading</h3><div class="seg" role="group" aria-label="Reading">${button('to_read', 'To read', state)}${button('read', 'Read', state)}</div></div>
    ${state === 'read' || sentence ? `<div class="ref-takeaway"><label class="field-label" for="ref-takeaway">What I take from it</label><textarea class="textarea" id="ref-takeaway" rows="2" maxlength="400" placeholder="In a sentence of your own">${sentence}</textarea></div>` : ''}</section>`;
  const put = (at, state, sentence) => { const parts = document.createElement('div'); parts.innerHTML = html(state, sentence); for (const { name, value } of at.attributes) if (['hidden', 'data-library-only'].includes(name)) parts.firstChild.setAttribute(name, value); at.replaceWith(parts.firstChild); };
  const byHash = { '#to-read': ['to_read'], '#read': ['read', SENTENCE] };
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-reading-mark]').forEach(at => put(at, ...(byHash[location.hash] || [''])));
  });
  document.addEventListener('click', event => {
    const pressed = event.target.closest('.ref-reading [data-reading]');
    if (!pressed) return;
    const section = pressed.closest('.ref-reading'), next = pressed.getAttribute('aria-pressed') === 'true' ? '' : pressed.dataset.reading;
    put(section, next, section.querySelector('textarea')?.value || '');
    document.dispatchEvent(new CustomEvent('reading-marked', { detail: next }));
    document.querySelector(`.ref-reading [data-reading="${pressed.dataset.reading}"]`).focus();
  });
  return { html };
})();
