/* Build a search (ADR-0074): rows of alternatives and the same search as text. Either one can be edited.
   Operators, fields and precedence are those of packages/discovery/src/query.ts. */
const LitBuild = (() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const icon = (n, c = 'i i-sm') => `<svg class="${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const FIELDS = [['', 'Title and abstract'], ['title', 'Title only'], ['abstract', 'Abstract only'], ['author', 'Author']];
  /* The vocabulary: a theme searches its keywords and those of the themes below it; a preferred term, its variants. */
  const V = VocabularyFixture, low = (s) => s.toLowerCase();
  const themeOf = (n) => V.themes.find((x) => low(x.name) === low(n)), below = (n) => V.themes.filter((x) => x.parent === n);
  const entryOf = (n) => V.entries().find((x) => low(x.name) === low(n));
  const variants = (n) => { const e = entryOf(n); return e && e.kind === 'term' ? e.term.variants.filter((v) => low(v) !== low(n)) : []; };
  const inTheme = (n) => { const x = themeOf(n); return x ? [...new Set([...x.includes, ...below(n).flatMap((b) => inTheme(b.name))])] : []; };
  const forms = (t) => t.f ? [t.v] : t.theme ? [...new Set(inTheme(t.v).flatMap((n) => [n, ...syn(n)]))] : [t.v, ...syn(t.v)];
  const syn = (n) => ($('#qb-syn').checked ? variants(n) : []);
  const sent = (t) => forms(t).filter((v) => !(t.off || []).includes(v));
  const KNOWN = [...V.themes.map((x) => [x.name, 'Theme']), ...V.entries().map((x) => [x.name, x.kind === 'term' ? 'Preferred term' : 'Keyword']), ['Okonkwo, S.', 'Author']];
  let rows = [
    { terms: [{ v: 'cohesive zone model' }, { v: 's-n curve' }] },
    { join: 'AND', terms: [{ v: 'Variable-amplitude loading', theme: true }, { v: 'block loading' }] },
    { join: 'AND', terms: [{ v: 'adhesive joint' }] },
    { not: true, terms: [{ v: 'bolted joint' }] },
  ];
  const quote = (t) => (t.f ? `${t.f}:` : '') + (/^[^\s()":]+$/.test(t.v) && !/^(AND|OR|NOT)$/.test(t.v) ? t.v : `"${t.v}"`);
  const texts = (r) => r.terms.flatMap((t) => sent(t).map((v) => quote({ v, f: t.f })));
  const text = () => {
    const full = rows.filter((r) => r.terms.length), body = (r) => { const x = [...new Set(texts(r))]; return x.length > 1 ? `(${x.join(' OR ')})` : x[0]; };
    const yes = full.filter((r) => !r.not).map((r, i) => (i ? `${r.join} ` : '') + body(r)), no = full.filter((r) => r.not).map((r) => `NOT ${body(r)}`);
    if (no.length && yes.some((l) => l.startsWith('OR '))) { yes[0] = `(${yes[0]}`; yes[yes.length - 1] += ')'; }
    return [...yes, ...no].join('\n');
  };
  /* Text to rows. null: cannot be read. false: right, but too nested for rows. */
  function read(q) {
    const tok = q.match(/(?:title:|abstract:|author:)?"[^"]*"|[()]|[^\s()"]+/g) || [];
    if (!tok.length || (q.match(/"/g) || []).length % 2) return null;
    let i = 0; const out = [], term = () => { const m = /^(?:(title|abstract|author):)?"?(.*?)"?$/.exec(tok[i++]); return { v: m[2], ...(m[1] ? { f: m[1] } : {}) }; };
    const bad = (x) => !x || ['AND', 'OR', ')'].includes(x);
    while (i < tok.length) {
      const row = { terms: [] };
      if (out.length) { row.join = 'AND'; if (tok[i] === 'AND' || tok[i] === 'OR') row.join = tok[i++]; }
      if (tok[i] === 'NOT') { row.not = true; i++; }
      if (bad(tok[i]) || tok[i] === 'NOT') return null;
      if (tok[i] === '(') {
        i++; for (;;) { if (bad(tok[i])) return null; if (tok[i] === '(' || tok[i] === 'NOT') return false; row.terms.push(term()); if (tok[i] === ')') { i++; break; } if (!tok[i]) return null; if (tok[i] !== 'OR') return false; i++; }
      } else row.terms.push(term());
      if (row.not && row.join === 'OR') return false;
      out.push(row);
    }
    return out.some((r) => r.join === 'OR') && out.some((r) => r.not) ? false : out;
  }
  const say = (m, bad) => { $('#qb-say').textContent = m; $('#qb-say').classList.toggle('is-bad', !!bad); $('#go').disabled = !!bad && !$('[data-mode="words"]').hidden; };
  const mixed = () => { const j = rows.slice(1).filter((r) => !r.not).map((r) => r.join); return j.includes('AND') && j.includes('OR') ? ' “and” is applied before “or”.' : ''; };
  /* What each source can take: providers.ts and providers-more.ts. */
  const note = () => {
    const all = rows.flatMap((r) => r.terms), field = all.some((t) => t.f), plain = rows.every((r) => !r.not && r.join !== 'OR' && r.terms.length < 2 && r.terms.every((t) => sent(t).length < 2));
    const mix = rows.some((r) => new Set(r.terms.map((t) => t.f || '')).size > 1) || rows.some((r) => r.not && r.terms.some((t) => t.f));
    const out = [...(mix ? ['OpenAlex (it cannot mix fields in one concept, or leave out by field)'] : []), ...(field || !plain ? ['Crossref (it takes only words joined by “and”)'] : []), ...(field ? ['Semantic Scholar (it cannot search in one field)'] : [])];
    say((out.length ? `Not asked with this search: ${out.join('; ')}.` : 'Every source chosen can run this search.') + mixed());
  };
  function draw(keepText) {
    $('#qb').innerHTML = rows.map((r, n) => {
      const name = r.not ? 'Leave out' : `Concept ${rows.slice(0, n + 1).filter((x) => !x.not).length}`;
      const lead = r.not ? '<span class="qb-join is-not">not</span>' : n ? `<button class="qb-join" type="button" data-join="${n}" title="Change between and / or" aria-label="Joined with ${r.join.toLowerCase()}. Change">${r.join.toLowerCase()}</button>` : '<span class="qb-join"></span>';
      return `<div class="qb-row" role="group" aria-label="${name}">${lead}<div class="qb-terms">${r.terms.map((t, i) => {
        const n1 = sent(t).length, s = !t.f && (t.theme || n1 > 1), f = t.f && FIELDS.find((x) => x[0] === t.f)[1];
        return `${i ? '<span class="meta">or</span>' : ''}<span class="menu-anchor"><button class="chip" type="button" data-term="${n},${i}" aria-haspopup="menu" aria-expanded="false">${t.theme ? icon('list-tree') : entryOf(t.v) ? icon(entryOf(t.v).kind === 'term' ? 'layers' : 'tag') : ''}${esc(t.v)}${f ? ` <span class="meta">${f.toLowerCase()}</span>` : s ? ` <span class="meta" title="${esc(sent(t).join(', '))}">${n1} words</span>` : ''}${icon('chevron-down')}</button></span>`; }).join('')}
        <span class="menu-anchor qb-new"><input class="input" type="text" data-new="${n}" autocomplete="off" aria-label="Add a term to ${name}" placeholder="${r.terms.length ? 'or…' : 'Word, phrase, theme or author'}"></span></div>
        <button class="btn btn-ghost btn-icon btn-sm" type="button" data-drop="${n}" aria-label="Remove ${name}" title="Remove">${icon('x', 'i')}</button></div>`; }).join('');
    $('#qb').classList.remove('is-off');
    $('#qb-not').hidden = rows.some((r) => r.not);
    if (!keepText) $('#qb-q').value = text();
    note();
  }
  const close = () => { $$('.qb .menu').forEach((m) => m.remove()); $$('[data-term]').forEach((b) => b.setAttribute('aria-expanded', 'false')); };
  const add = (n, v, f) => { rows[n].terms.push({ v, ...(f ? { f } : {}), ...(f === undefined && themeOf(v) ? { theme: true } : {}) }); draw(); $(`[data-new="${n}"]`).focus(); };
  const menu = (at, label, html) => { close(); const m = document.createElement('div'); m.className = 'menu qb-menu'; m.setAttribute('role', 'menu'); m.setAttribute('aria-label', label); m.innerHTML = html; at.append(m); return m; };
  const item = (d, a, b = '') => `<button class="menu-item" type="button" role="menuitem" ${d}><span class="grow">${a}</span><span class="meta">${b}</span></button>`;
  $('#qb').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.join) { rows[d.join].join = rows[d.join].join === 'AND' ? 'OR' : 'AND'; draw(); $(`[data-join="${d.join}"]`).focus(); }
    else if (d.drop) { rows.splice(+d.drop, 1); if (!rows.some((r) => !r.not)) rows.unshift({ terms: [] }); if (rows[0]) delete rows[0].join; draw(); }
    else if (d.term) {
      if (b.getAttribute('aria-expanded') === 'true') { close(); return; }
      const [n, i] = d.term.split(',').map(Number), t = rows[n].terms[i];
      const m = menu(b.parentNode, `Options of ${t.v}`, (forms(t).length > 1 ? '<p class="menu-label">Words it searches</p><div class="qb-words">' + forms(t).map((w) => `<label class="save-watch"><input type="checkbox" data-word="${esc(w)}"${(t.off || []).includes(w) ? '' : ' checked'}> ${esc(w)}</label>`).join('') + '</div><div class="menu-sep" role="separator"></div>' : '') + (t.theme ? '' : FIELDS.map(([f, l]) => item(`data-field="${f}"`, l, (t.f || '') === f ? 'now' : '')).join('') + '<div class="menu-sep" role="separator"></div>') + (t.theme || t.f || entryOf(t.v) ? '' : '<a class="menu-item" role="menuitem" href="keywords.html#new-keyword"><span class="grow">Add it to my vocabulary…</span></a>') + item('data-out', rows[n].not ? 'Search for it' : 'Leave it out') + item('data-del', 'Remove'));
      b.setAttribute('aria-expanded', 'true'); m.querySelector('input,button').focus();
      m.onchange = (ev) => { const w = ev.target.dataset.word, off = new Set(t.off || []); if (ev.target.checked) off.delete(w); else off.add(w); if (off.size === forms(t).length) { ev.target.checked = true; return; } t.off = [...off]; $('#qb-q').value = text(); const c = $('.meta', b); if (c) c.textContent = `${sent(t).length} words`; };
      m.onclick = (ev) => { ev.stopPropagation(); const x = ev.target.closest('button'); if (!x) return;
        if ('field' in x.dataset) { if (x.dataset.field) t.f = x.dataset.field; else delete t.f; }
        else { rows[n].terms.splice(i, 1); if ('out' in x.dataset) { if (rows[n].not) rows.splice(n, 0, { join: 'AND', terms: [t] }); else { let r = rows.find((y) => y.not); if (!r) rows.push(r = { not: true, terms: [] }); r.terms.push(t); } } rows = rows.filter((y) => y.terms.length); if (!rows.some((y) => !y.not)) rows.unshift({ terms: [] }); delete rows[0].join; }
        draw(); };
    }
  });
  $('#qb').addEventListener('input', (e) => {
    const n = e.target.dataset.new, v = e.target.value.trim(); if (n === undefined) return; if (!v) { close(); return; }
    const hit = KNOWN.filter(([k]) => k.toLowerCase().includes(v.toLowerCase())).slice(0, 4);
    const m = menu(e.target.parentNode, 'Suggestions', hit.map(([k, w]) => item(`data-v="${esc(k)}"${w === 'Author' ? ' data-f="author"' : w === 'Theme' ? '' : ' data-f=""'}`, esc(k), w)).join('') + (hit.length ? '<div class="menu-sep" role="separator"></div>' : '') + FIELDS.map(([f, l]) => item(`data-v="${esc(v)}" data-f="${f}"`, `“${esc(v)}”`, l.toLowerCase())).join(''));
    m.onclick = (ev) => { ev.stopPropagation(); const x = ev.target.closest('button'); if (x) add(+n, x.dataset.v, x.dataset.f); };
  });
  $('#qb').addEventListener('keydown', (e) => {
    if (e.target.dataset.new !== undefined && e.key === 'Enter' && e.target.value.trim()) { e.preventDefault(); add(+e.target.dataset.new, e.target.value.trim().replace(/"/g, '')); }
    const m = $('.qb .menu'); if (!m) return;
    if (e.key === 'Escape') { const b = m.parentNode.querySelector('[data-term],input'); close(); b.focus(); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const l = $$('button', m), i = l.indexOf(document.activeElement); l[(i + (e.key === 'ArrowDown' ? 1 : l.length - (i < 0 ? 0 : 1))) % l.length].focus(); }
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('.qb .menu-anchor')) close(); });
  $('#qb-add').onclick = () => { const at = rows.findIndex((r) => r.not), n = at < 0 ? rows.length : at; rows.splice(n, 0, { join: rows[1] && !rows[1].not ? rows[1].join : 'AND', terms: [] }); draw(); $(`[data-new="${n}"]`).focus(); };
  $('#qb-not').onclick = () => { rows.push({ not: true, terms: [] }); draw(); $(`[data-new="${rows.length - 1}"]`).focus(); };
  $('#qb-syn').onchange = () => draw();
  /* A search that rows cannot show stays open: closed, nothing would say what runs. */
  $('#qb-fold').addEventListener('toggle', () => { if (!$('#qb-fold').open && ($('#qb').classList.contains('is-off') || $('#qb-say').classList.contains('is-bad'))) $('#qb-fold').open = true; });
  $('#qb-q').oninput = (e) => {
    const r = read(e.target.value);
    if (r) { rows = r; $('#qb-syn').checked = false; draw(true); }
    else { $('#qb').classList.toggle('is-off', r === false); $('#qb-fold').open = true; say(r === null ? 'This cannot be read yet: look for a missing quote, bracket or word.' : 'This search runs as written. It is too nested to show as rows.', r === null); }
  };
  /* Your vocabulary beside the search: themes as a tree, with what they hold, and the rest below. */
  const ticked = new Set(), openT = new Set(['Fatigue models', 'Loading and spectra', 'Variable-amplitude loading']); let scope = 'project';
  const key = (k, n) => `${k}:${n}`;
  function vocab() {
    const q = low($('#vd-find').value.trim()), hit = (n) => !q || low(n).includes(q) || variants(n).some((v) => low(v).includes(q));
    const wind = (n) => scope === 'project' && /wind|turbine|monopile|platform|mooring|nrel/i.test(n);
    const line = (k, n, depth, ico, count, twist = '') => `<div class="vd-row" style="--d:${depth}">${twist || '<span class="vd-tw"></span>'}<label><input type="checkbox" data-tick="${esc(key(k, n))}"${ticked.has(key(k, n)) ? ' checked' : ''}>${icon(ico)}<span class="trunc">${esc(n)}</span></label><span class="meta">${count}</span></div>`;
    const leaf = (n, d) => { const e = entryOf(n), v = variants(n).length; return line('word', n, d, e && e.kind === 'term' ? 'layers' : 'tag', v ? `${v + 1} words` : ''); };
    const tree = (x, d) => { if (wind(x.name)) return ''; const kids = below(x.name).map((b) => tree(b, d + 1)).join(''), own = x.includes.filter((n) => hit(n) || low(x.name).includes(q)); if (q && !hit(x.name) && !kids && !own.length) return '';
      const on = q || openT.has(x.name); return line('theme', x.name, d, 'list-tree', inTheme(x.name).length, `<button class="vd-tw" type="button" data-fold="${esc(x.name)}" aria-expanded="${!!on}" aria-label="${on ? 'Fold' : 'Unfold'} ${esc(x.name)}">${icon(on ? 'chevron-down' : 'chevron-right')}</button>`) + (on ? kids + own.map((n) => leaf(n, d + 1)).join('') : ''); };
    const used = new Set(V.themes.flatMap((x) => x.includes.map(low))), rest = V.entries().filter((e) => !used.has(low(e.name)) && hit(e.name) && !wind(e.name));
    const themes = V.themes.filter((x) => !x.parent).map((x) => tree(x, 0)).join('');
    $('#vd-list').innerHTML = (themes ? `<h3 class="section-label">Themes</h3>${themes}` : '') + (rest.length ? `<h3 class="section-label">In no theme</h3>${rest.map((e) => leaf(e.name, 0)).join('')}` : '') || '<p class="meta">Nothing with that word. You can still type it in the search.</p>';
    foot();
  }
  function foot() {
    const n = ticked.size, dis = n ? '' : ' disabled';
    $('#vd-foot').innerHTML = `<p class="meta" role="status">${n ? `${n} ticked` : 'Nothing ticked'}</p><button class="btn btn-sm btn-primary" type="button" data-put="one"${dis}>${n > 1 ? 'Add as one concept (or)' : 'Add as a concept'}</button>${n > 1 ? '<button class="btn btn-sm" type="button" data-put="each">One concept each (and)</button>' : ''}<button class="btn btn-sm btn-ghost" type="button" data-put="not"${dis}>Leave out</button>`;
  }
  const take = (list, how) => {
    rows = rows.filter((r) => r.terms.length); const at = () => { const i = rows.findIndex((r) => r.not); return i < 0 ? rows.length : i; };
    if (how === 'not') { let r = rows.find((x) => x.not); if (!r) rows.push(r = { not: true, terms: [] }); r.terms.push(...list); }
    else (how === 'each' ? list.map((x) => [x]) : [list]).forEach((terms) => rows.splice(at(), 0, { join: 'AND', terms }));
    if (rows[0]) delete rows[0].join; if (rows.every((r) => r.not)) rows.unshift({ terms: [] }); draw();
  };
  const asTerm = (k) => { const n = k.slice(k.indexOf(':') + 1); return k.startsWith('theme') ? { v: n, theme: true } : { v: n }; };
  $('#vd-find').oninput = vocab;
  $('#vd-list').addEventListener('change', (e) => { const k = e.target.dataset.tick; if (e.target.checked) ticked.add(k); else ticked.delete(k); foot(); });
  $('#vd-list').addEventListener('click', (e) => { const b = e.target.closest('[data-fold]'); if (!b) return; const n = b.dataset.fold; if (!openT.delete(n)) openT.add(n); vocab(); $$('[data-fold]').find((x) => x.dataset.fold === n).focus(); });
  $('#vd-foot').addEventListener('click', (e) => { const b = e.target.closest('[data-put]'); if (!b) return; take([...ticked].map(asTerm), b.dataset.put); ticked.clear(); vocab(); });
  $$('#vdock .seg [data-k]').forEach((b) => b.addEventListener('click', () => { scope = b.dataset.k; vocab(); }));
  function mode(k) {
    $$('[aria-label="Start from"] [data-k]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === k)));
    $$('.lit-mode').forEach((m) => { m.hidden = m.dataset.mode !== k; });
    $$('#opts [data-for]').forEach((o) => { o.hidden = !o.dataset.for.split(' ').includes(k); });
    $("#new-search").classList.toggle('is-build', k === 'words'); $('#go').disabled = false; $('#go-why').hidden = true;
    $('#opts-t').textContent = k === 'works' ? 'Any year · 1 step' : 'Any year · 5 sources'; open(k === 'words');
  }
  const open = (on) => { $('#opts').hidden = !on; $('#opts-b').setAttribute('aria-expanded', String(on)); };
  $('#opts-b').onclick = () => open($('#opts').hidden);
  const hash = () => { if (location.hash.startsWith('#build')) {
    /* #build=Name|Name comes from Vocabulary: a theme or the keywords selected there, as the first concept. */
    const from = decodeURIComponent(location.hash.slice(7)).split('|').filter(Boolean); if (from.length) { rows = [{ terms: from.map((v) => (themeOf(v) && !entryOf(v) ? { v: themeOf(v).name, theme: true } : { v })) }]; draw(); } mode('words'); } else if (location.hash === '#start') mode('question');
    /* The project has no access to the network: why it cannot search is said beside the button. */
    else if (location.hash === '#works-no-network') { mode('works'); $('#go').disabled = true; $('#go-why').hidden = false; }
    /* From an open problem: only the works that state it, and not the library (ADR-0017). */
    else if (location.hash === '#works-problem') { mode('works'); $('.lit-works').innerHTML = '<span class="chip chip-selected">Works that state P-002</span><button class="btn btn-ghost btn-sm" type="button">Use all my works</button>'; $('[data-mode="works"] .meta').textContent = 'Whether parameters calibrated in mode I hold in mixed-mode fatigue'; } };
  draw(); vocab(); mode('question'); hash(); addEventListener('hashchange', hash);
  return { mode };
})();
