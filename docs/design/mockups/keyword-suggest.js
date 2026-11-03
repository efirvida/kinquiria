/* Keyword suggest: ONE text field of keywords, with suggestions of the ones that already exist, never required.
   Used by the reference editor (imports-inbox.html). The theme editor and the taxonomy keep keyword-picker.js.
   The person types terms separated by commas or semicolons. The term being typed (the text between the separators
   around the caret) is matched against the library's keywords and preferred terms, on the normalized form: those
   that start with it first, then those that hold it, then those with a variant that holds it. A popover under the
   field lists up to 8 with their documents count (a preferred term has the layers icon) and says how many more
   there are. ArrowUp/ArrowDown move, Enter or a click replaces the term with the chosen form, Esc closes the
   popover only (it is not a modal). A term that matches nothing stays exactly as typed: Enter, a comma or leaving
   the field keeps it, and nothing asks to choose. A form the field already holds is not added twice.
   The pure rules (currentTerm, suggestFor, insertSuggestion, dedupeTerms) are ported to
   packages/workbench-app/src/renderer/views/library/keyword-suggest.ts, which has unit tests.

   const suggest = KeywordSuggest.mount(input, {
     items,        // [{ form, count, term?: true, variants? }]
     menu,         // the popover element (.menu) that holds the listbox and the "N more" note
     list,         // the listbox element (role=listbox) inside it
     more,         // the "N more" note element inside the popover
     unavailable,  // true when the library's keywords could not be read: the field stays plain text
   });
   suggest.set({ items, unavailable });  suggest.close(); */
(() => {
  const CAP = 8;
  const SEPARATOR = /[,;]/;
  const icon = name => '<svg class="i" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const normalize = value => value.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[-–—]/g, ' ').replace(/\s+/g, ' ');
  const termsOf = text => text.split(SEPARATOR).map(term => term.trim()).filter(Boolean);

  function currentTerm(text, caret) {
    const at = Math.max(0, Math.min(caret, text.length));
    let start = 0, end = text.length;
    for (let i = at - 1; i >= 0; i--) if (SEPARATOR.test(text.charAt(i))) { start = i + 1; break; }
    for (let i = at; i < text.length; i++) if (SEPARATOR.test(text.charAt(i))) { end = i; break; }
    return { start, end, term: text.slice(start, end).trim() };
  }

  /* Typing mistakes a typed term may hold: none up to 3 characters, then 1, then 2. */
  function fuzzyLimit(length) { return length <= 3 ? 0 : length <= 7 ? 1 : 2; }

  /* Edit distance (insert, delete, replace, swap of neighbours); limit + 1 when over the limit. */
  function editDistance(a, b, limit) {
    if (Math.abs(a.length - b.length) > limit) return limit + 1;
    const rows = [];
    for (let i = 0; i <= a.length; i++) {
      rows.push([]);
      for (let j = 0; j <= b.length; j++) {
        if (i === 0 || j === 0) { rows[i][j] = i + j; continue; }
        const cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        let best = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a.charAt(i - 1) === b.charAt(j - 2) && a.charAt(i - 2) === b.charAt(j - 1)) best = Math.min(best, rows[i - 2][j - 2] + 1);
        rows[i][j] = best;
      }
    }
    return Math.min(rows[a.length][b.length], limit + 1);
  }

  /* The typed words are each the start of some word of the form, in any order (two or more words only). */
  function wordsStartWords(query, form) {
    const typed = query.split(' ');
    if (typed.length < 2) return false;
    const words = form.split(' ');
    return typed.every(word => words.some(candidate => candidate.startsWith(word)));
  }

  /* Smallest distance between the typed text and the start of a text, one of its words or the whole of it, with the
     typed length give or take the mistakes allowed; undefined when no part is within the mistakes allowed for the length. */
  function fuzzyDistance(query, texts) {
    const limit = fuzzyLimit(query.length);
    if (limit === 0) return undefined;
    let best = limit + 1;
    texts.forEach(text => [text].concat(text.split(' ')).forEach(word => {
      for (let length = Math.max(1, query.length - limit); length <= query.length + limit; length++) best = Math.min(best, editDistance(query, word.slice(0, length), limit));
    }));
    return best <= limit ? best : undefined;
  }

  /* Best first: starts with it, holds it, a variant holds it, the typed words start the form's words in any order, then
     a typo-tolerant match. Within a group the list's order stands; the fuzzy group goes by fewest mistakes. */
  function suggestFor(items, typed, held, cap) {
    const query = normalize(typed);
    if (!query) return { shown: [], more: 0 };
    const taken = new Set(held.map(normalize));
    const ranked = [];
    items.forEach((item, order) => {
      const form = normalize(item.form);
      if (taken.has(form)) return;
      const variants = (item.variants || []).map(normalize);
      let rank = -1, distance = 0;
      if (form.startsWith(query)) rank = 0;
      else if (form.includes(query)) rank = 1;
      else if (variants.some(v => v.includes(query))) rank = 2;
      else if (wordsStartWords(query, form)) rank = 3;
      else {
        const near = fuzzyDistance(query, [form].concat(variants));
        if (near !== undefined) { rank = 4; distance = near; }
      }
      if (rank >= 0) ranked.push({ item, rank, distance, order });
    });
    const sorted = ranked.sort((a, b) => a.rank - b.rank || a.distance - b.distance || a.order - b.order).map(entry => entry.item);
    return { shown: sorted.slice(0, cap), more: Math.max(0, sorted.length - cap) };
  }

  /* How well one normalized text matches the typed one: 0 starts with it, 1 holds it, 3 its words start the text's words,
     4 within the mistakes allowed (fewer is closer). */
  function scoreText(query, text) {
    if (text.startsWith(query)) return { rank: 0, distance: 0 };
    if (text.includes(query)) return { rank: 1, distance: 0 };
    if (wordsStartWords(query, text)) return { rank: 3, distance: 0 };
    const near = fuzzyDistance(query, [text]);
    return near === undefined ? undefined : { rank: 4, distance: near };
  }

  /* The variants of a suggestion that match the typed text, the closest first (the list's order breaks ties), at most
     two, so the row says why the term was offered. The form itself is never listed, nor a variant spelled like it. */
  function matchedVariants(item, typed) {
    const query = normalize(typed);
    if (!query) return [];
    const seen = new Set([normalize(item.form)]);
    const found = [];
    (item.variants || []).forEach((printed, order) => {
      const text = normalize(printed);
      if (seen.has(text)) return;
      seen.add(text);
      const score = scoreText(query, text);
      if (score) found.push({ printed, rank: score.rank, distance: score.distance, order });
    });
    return found.sort((a, b) => a.rank - b.rank || a.distance - b.distance || a.order - b.order).slice(0, 2).map(entry => entry.printed);
  }

  function insertSuggestion(text, caret, form) {
    const { start, end } = currentTerm(text, caret);
    const before = text.slice(0, start).replace(/\s+$/, '');
    const after = text.slice(end);
    const duplicate = termsOf(text.slice(0, start) + after).some(term => normalize(term) === normalize(form));
    const lead = before ? ' ' : '';
    if (duplicate) return { text: before + lead + after.replace(/^\s*[,;]\s*/, ''), caret: before.length + lead.length };
    const atEnd = !after.trim();
    return { text: before + lead + form + (atEnd ? ', ' : after), caret: before.length + lead.length + form.length + (atEnd ? 2 : 0) };
  }

  function dedupeTerms(text) {
    const seen = new Set();
    return termsOf(text).filter(term => { const key = normalize(term); if (seen.has(key)) return false; seen.add(key); return true; }).join(', ');
  }

  window.KeywordSuggest = {
    normalize, currentTerm, suggestFor, matchedVariants, insertSuggestion, dedupeTerms,
    mount(input, options) {
      const { menu, list, more } = options;
      let items = options.items || [];
      let unavailable = !!options.unavailable;
      let shown = [];
      let active = -1;
      const id = input.id + '-opt-';

      function close() {
        shown = []; active = -1;
        menu.hidden = true;
        list.innerHTML = '';
        more.hidden = true;
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
      }
      function paintActive() {
        list.querySelectorAll('[role="option"]').forEach((option, index) => option.setAttribute('aria-selected', index === active ? 'true' : 'false'));
        if (active >= 0) input.setAttribute('aria-activedescendant', id + active);
        else input.removeAttribute('aria-activedescendant');
        const option = list.children[active];
        if (option && option.scrollIntoView) option.scrollIntoView({ block: 'nearest' });
      }
      function open() {
        if (unavailable) return close();
        const text = input.value;
        const { start, end, term } = currentTerm(text, input.selectionStart == null ? text.length : input.selectionStart);
        const found = suggestFor(items, term, termsOf(text.slice(0, start) + text.slice(end)), CAP);
        if (!found.shown.length) return close();
        shown = found.shown; active = -1;
        const variants = shown.map(row => matchedVariants(row, term));
        list.innerHTML = shown.map((row, index) => '<div class="menu-item" role="option" id="' + id + index + '" aria-selected="false" data-form="' + esc(row.form) + '">'
          + (row.term ? icon('layers') : '') + '<span>' + esc(row.form) + '</span>'
          + (variants[index].length ? '<span class="meta">· ' + variants[index].map(esc).join(', ') + '</span>' : '')
          + '<span class="hint tnum">' + row.count + '</span></div>').join('');
        more.hidden = !found.more;
        more.textContent = found.more ? found.more + ' more. Keep typing to narrow them.' : '';
        menu.hidden = false;
        input.setAttribute('aria-expanded', 'true');
        input.removeAttribute('aria-activedescendant');
      }
      function choose(form) {
        const next = insertSuggestion(input.value, input.selectionStart == null ? input.value.length : input.selectionStart, form);
        input.value = next.text;
        input.setSelectionRange(next.caret, next.caret);
        close();
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
      }

      input.addEventListener('input', open);
      input.addEventListener('click', () => { if (!menu.hidden) open(); });
      input.addEventListener('keydown', event => {
        if (event.key === 'Escape') { if (!menu.hidden) { close(); event.stopPropagation(); } return; }
        if (menu.hidden) { if (event.key === 'ArrowDown' && input.value.trim()) open(); return; }
        if (event.key === 'ArrowDown') { event.preventDefault(); active = (active + 1) % shown.length; paintActive(); }
        else if (event.key === 'ArrowUp') { event.preventDefault(); active = active <= 0 ? shown.length - 1 : active - 1; paintActive(); }
        else if (event.key === 'Enter') { event.preventDefault(); if (active >= 0) choose(shown[active].form); else close(); }
        else if (event.key === 'Tab') close();
      });
      input.addEventListener('blur', () => {
        close();
        const deduped = dedupeTerms(input.value);
        if (deduped.split(', ').filter(Boolean).length !== termsOf(input.value).length) {
          input.value = deduped;
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
      });
      /* A click on an option must not take the focus from the field. */
      list.addEventListener('mousedown', event => event.preventDefault());
      list.addEventListener('click', event => {
        const option = event.target.closest('[role="option"]');
        if (option) choose(option.dataset.form);
      });
      close();
      return {
        close,
        open,
        set(next) { items = next.items || []; unavailable = !!next.unavailable; close(); },
      };
    },
  };
})();
