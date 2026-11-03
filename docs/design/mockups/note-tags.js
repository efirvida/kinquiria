/* Note tags: ONE text field of tags for a note, shared by every note editor (the reader's Selected passage panel; any place that
   makes a note reuses it). ADR-0030 decisions 2 to 5.
   The person types any text; Enter, a comma or a semicolon keeps it as a tag. While typing, a popover under the field suggests,
   in three groups: tags already used on notes, the project's keywords and its themes. Choosing one is optional.
   A tag chosen from the keywords or the themes is a vocabulary tag (solid chip with the tag icon: a rename there follows through);
   anything else is a free tag (plain chip). Free tags are compared by normal form, so "S–N curve" and "s-n curves" are one tag.
   Backspace on an empty field removes the last tag; Esc closes the popover only.

   const tags = NoteTags.mount(host, {
     id,            // prefix of the ids the field uses
     suggestions,   // { used: [{label, count}], keywords: [{label, count}], themes: [{label}] }
     tags,          // [{ label, kind: 'vocabulary' | 'free' }]
   });
   tags.value();    // the tags as { label, kind }
   tags.set(list);  */
(() => {
  const CAP = 6;
  const icon = name => '<svg class="i" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const normal = value => value.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[-–—]/g, ' ').replace(/\s+/g, ' ');
  const GROUPS = [['used', 'Used on notes', 'file-text'], ['keywords', 'Keywords', 'tag'], ['themes', 'Themes', 'list-tree']];

  function mount(host, { id = 'note-tags', suggestions = {}, tags = [] } = {}) {
    let list = tags.map(tag => ({ ...tag }));
    let active = -1, shown = [];
    host.innerHTML = '<div class="dialog-field note-tags">'
      + '<label class="field-label" for="' + id + '-input">Tags</label>'
      + '<div class="menu-anchor"><div class="tag-edit" id="' + id + '-edit"></div>'
      + '<div class="menu note-tags-menu" id="' + id + '-menu" style="left:0;right:0" hidden><div id="' + id + '-list" role="listbox" aria-label="Suggested tags"></div><p class="menu-note" id="' + id + '-more" hidden></p></div></div>'
      + '<p class="field-help" id="' + id + '-help">Type any tag. Tags already used on notes, and the project’s keywords and themes, are suggested; one from your keywords or themes is kept as a vocabulary tag.</p></div>';
    const edit = host.querySelector('.tag-edit'), menu = host.querySelector('.note-tags-menu'), listbox = host.querySelector('[role=listbox]'), more = host.querySelector('.menu-note');

    const chip = (tag, index) => '<span class="tag' + (tag.kind === 'vocabulary' ? ' tag-solid' : '') + '" title="' + (tag.kind === 'vocabulary' ? 'Vocabulary tag: ' : 'Free tag: ') + esc(tag.label) + '">'
      + (tag.kind === 'vocabulary' ? icon('tag') : '') + esc(tag.label)
      + '<button class="tag-x" type="button" data-remove="' + index + '" aria-label="Remove tag ' + esc(tag.label) + '">' + icon('x') + '</button></span>';
    function paint() {
      const typed = edit.querySelector('input') ? edit.querySelector('input').value : '';
      edit.innerHTML = list.map(chip).join('')
        + '<input class="tag-input" id="' + id + '-input" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="' + id + '-list" aria-describedby="' + id + '-help" placeholder="' + (list.length ? '' : 'Add a tag') + '" autocomplete="off">';
      edit.querySelector('input').value = typed;
    }
    const input = () => edit.querySelector('input');
    const has = label => list.some(tag => normal(tag.label) === normal(label));

    function add(label, kind) {
      const text = label.trim();
      if (!text || has(text)) return false;
      list.push({ label: text, kind });
      return true;
    }
    function kindOf(label) {
      const found = (suggestions.keywords || []).concat(suggestions.themes || []).some(item => normal(item.label) === normal(label));
      return found ? 'vocabulary' : 'free';
    }
    function matches(query) {
      const q = normal(query);
      const out = [];
      GROUPS.forEach(([key]) => {
        const hits = (suggestions[key] || []).filter(item => !has(item.label) && (q === '' || normal(item.label).includes(q)))
          .sort((a, b) => (normal(a.label).startsWith(q) ? 0 : 1) - (normal(b.label).startsWith(q) ? 0 : 1) || (b.count || 0) - (a.count || 0));
        out.push(...hits.map(item => ({ ...item, group: key })));
      });
      const seen = new Set();
      return out.filter(item => { const key = normal(item.label); if (seen.has(key)) return false; seen.add(key); return true; });
    }
    function open() {
      const query = input().value;
      const all = matches(query);
      shown = all.slice(0, CAP);
      if (!shown.length) { close(); return; }
      let html = '', last = '';
      shown.forEach((item, index) => {
        if (item.group !== last) { const g = GROUPS.find(group => group[0] === item.group); html += '<p class="menu-note" role="presentation">' + g[1] + '</p>'; last = item.group; }
        const g = GROUPS.find(group => group[0] === item.group);
        html += '<div class="menu-item" role="option" id="' + id + '-opt-' + index + '" data-index="' + index + '" aria-selected="' + (index === active) + '">' + icon(g[2]) + '<span>' + esc(item.label) + '</span>'
          + (item.count ? '<span class="hint">' + item.count + '</span>' : '') + '</div>';
      });
      listbox.innerHTML = html;
      more.hidden = all.length <= CAP;
      more.textContent = all.length > CAP ? (all.length - CAP) + ' more: keep typing to narrow them' : '';
      menu.hidden = false;
      input().setAttribute('aria-expanded', 'true');
      if (active >= 0) input().setAttribute('aria-activedescendant', id + '-opt-' + active); else input().removeAttribute('aria-activedescendant');
    }
    function close() { menu.hidden = true; active = -1; if (input()) { input().setAttribute('aria-expanded', 'false'); input().removeAttribute('aria-activedescendant'); } }
    function commit(text) {
      const done = text.split(/[,;]/).map(part => part.trim()).filter(Boolean).map(part => add(part, kindOf(part))).some(Boolean);
      input().value = '';
      paint(); close(); input().focus();
      return done;
    }
    function pick(index) {
      const item = shown[index];
      add(item.label, item.group === 'used' ? kindOf(item.label) : 'vocabulary');
      input().value = '';
      paint(); close(); input().focus();
    }

    edit.addEventListener('input', () => { active = -1; open(); });
    edit.addEventListener('focusin', event => { if (event.target.matches('input')) open(); });
    edit.addEventListener('keydown', event => {
      if (!event.target.matches('input')) return;
      const field = event.target;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (menu.hidden) open();
        if (!shown.length) return;
        event.preventDefault();
        active = event.key === 'ArrowDown' ? (active + 1) % shown.length : (active - 1 + shown.length) % shown.length;
        open();
      } else if (event.key === 'Enter') {
        event.preventDefault();
        if (!menu.hidden && active >= 0) pick(active);
        else if (field.value.trim()) commit(field.value);
      } else if (event.key === ',' || event.key === ';') {
        event.preventDefault();
        if (field.value.trim()) commit(field.value);
      } else if (event.key === 'Backspace' && field.value === '' && list.length) {
        list.pop(); paint(); input().focus();
      } else if (event.key === 'Escape' && !menu.hidden) {
        event.preventDefault(); event.stopPropagation(); close();
      }
    });
    edit.addEventListener('focusout', () => setTimeout(() => {
      if (host.contains(document.activeElement)) return;
      if (input() && input().value.trim()) commit(input().value); else close();
    }, 0));
    edit.addEventListener('click', event => {
      const remove = event.target.closest('[data-remove]');
      if (remove) { list.splice(Number(remove.dataset.remove), 1); paint(); input().focus(); return; }
      input().focus();
    });
    menu.addEventListener('mousedown', event => event.preventDefault());
    menu.addEventListener('click', event => { const option = event.target.closest('[data-index]'); if (option) pick(Number(option.dataset.index)); });
    paint();
    return { value: () => list.map(tag => ({ ...tag })), set: next => { list = next.map(tag => ({ ...tag })); paint(); }, close };
  }
  window.NoteTags = { mount };
})();
