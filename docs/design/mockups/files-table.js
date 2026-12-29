/* files.html: one CSV as a table, as text and as a chart. Sample data; every state is listed at the top of the page. */
(() => {
  const { icon, el, esc, popup, context, contextAt, say, askAgent } = Files;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const COLS = ['coupon_id', 'batch', 'stress_max_mpa', 'r_ratio', 'cycles', 'failure_mode', 'temp_c'], NUM = [0, 0, 1, 1, 1, 0, 1];
  const FIRST = `BJ-B2-07 B2 61.5 0.1 0 interface 23.1|BJ-B2-11 B2 58.0 0.1 0 NA NA|BJ-B1-03 B1 60.5 0.1 4870 interface 23.0|BJ-B2-02 B2 56.0 0.1 9320 interface 23.2|BJ-B3-01 B3 54.0 0.1 15610 interface 22.9|BJ-B1-05 B1 52.0 0.1 22940 cohesive 23.0|BJ-B2-05 B2 50.0 0.1 38400 interface 23.1|BJ-B3-06 B3 48.0 0.1 61250 interface 23.3|BJ-B3-04 B3 46.0 0.1 97800 cohesive 23.3|BJ-B1-02 B1 44.0 0.1 154300 interface 23.0|BJ-B1-04 B1 42.0 0.1 301900 interface 23.1|BJ-B3-10 B3 40.0 0.1 389100 substrate 23.4|BJ-B1-01 B1 38.0 0.1 523400 cohesive 22.9|BJ-B2-09 B2 36.0 0.1 1204000 substrate 23.2`.split('|').map((r) => r.split(' '));
  const START = [...FIRST];
  for (let i = 0; START.length < 48; i += 1) { const b = i % 3 + 1, s = 55.5 - (i * 7 % 34) * 0.55; START.push([`BJ-B${b}-${String(12 + i).padStart(2, '0')}`, `B${b}`, s.toFixed(1), '0.1', String(Math.round(9200 * Math.exp((56 - s) * 0.235) * (0.75 + (i * 37 % 11) / 20))), ['interface', 'interface', 'cohesive', 'interface', 'substrate'][i % 5], i === 9 || i === 20 ? 'NA' : (22.9 + (i * 5 % 7) / 10).toFixed(1)]); }
  let rows, sort, filter, hidden, sel, range, mode, found, undo, flagged, loading;
  const grid = $('#grid'), foot = $('#foot');
  Files.side($('.sidepanel')); Files.tabs($('#tabs'));

  /* ---------- The table ---------- */
  const shown = () => { let list = rows.map((r, i) => [r, i]); if (filter) list = list.filter(([r]) => filter.values.includes(r[filter.col]));
    if (sort) list.sort((a, b) => (NUM[sort.col] ? a[0][sort.col] - b[0][sort.col] : a[0][sort.col].localeCompare(b[0][sort.col])) * (sort.down ? -1 : 1)); return list; };
  function draw(focus) {
    const list = shown(), cols = COLS.map((c, i) => i).filter((i) => !hidden.includes(i));
    const td = (r, i, c) => { const at = sel && sel[0] === i && sel[1] === c, inR = range && i >= range[0] && i <= range[2] && c >= range[1] && c <= range[3], v = r[c], hit = found && found.hits.some(([a, b]) => a === i && b === c), cur = found && found.hits[found.at] && found.hits[found.at][0] === i && found.hits[found.at][1] === c;
      return `<td role="gridcell" data-cell="${i},${c}" tabindex="${at ? 0 : -1}"${at || inR ? ' aria-selected="true"' : ''} class="${[NUM[c] ? 'r num' : '', at ? 'is-selected' : '', inR ? 'in-range' : '', hit ? 'is-match' : '', cur ? 'is-current' : '', sort && sort.col === c ? 'sorted' : ''].join(' ').trim()}">${v === 'NA' ? '<span class="na">NA</span>' : esc(v)}</td>`; };
    grid.innerHTML = `<table class="table data-table" role="grid" aria-label="coupons.csv" aria-rowcount="${list.length + 1}" aria-colcount="${cols.length + 1}" aria-multiselectable="true"><colgroup><col style="width:48px">${cols.map((c) => `<col style="width:${[108, 66, 132, 78, 100, 116, 80][c]}px">`).join('')}</colgroup>
      <thead><tr aria-rowindex="1"><th scope="col" data-corner aria-label="Row number">#</th>${cols.map((c) => `<th scope="col" data-col="${c}" tabindex="-1" class="${NUM[c] ? 'r' : ''}${sort && sort.col === c ? ' sorted' : ''}${filter && filter.col === c ? ' filtered' : ''}"${sort && sort.col === c ? ` aria-sort="${sort.down ? 'descending' : 'ascending'}"` : ''}>${COLS[c]}${filter && filter.col === c ? ` ${icon('filter', 'i-sm')}` : ''}${sort && sort.col === c ? icon(sort.down ? 'arrow-down' : 'arrow-up') : ''}<span class="col-resize"></span></th>`).join('')}</tr></thead>
      <tbody>${list.map(([r, i], n) => (loading && n > 5 ? `<tr class="is-pending"><th scope="row">${n + 1}</th>${cols.map(() => '<td><span class="skel"></span></td>').join('')}</tr>` : `<tr aria-rowindex="${n + 2}" data-row="${i}"${flagged && Number(r[4]) === 0 ? ' class="is-flagged"' : ''}><th scope="row">${n + 1}</th>${cols.map((c) => td(r, i, c)).join('')}</tr>`)).join('')}</tbody></table>`;
    const say2 = [`${list.length} rows${list.length < rows.length ? ` of ${rows.length}` : ''}`];
    if (sort) say2.push(`ordered by <b>${COLS[sort.col]}</b>${sort.down ? ', largest first' : ''}`);
    if (list.length < rows.length) say2.push(`<b>${rows.length - list.length} rows hidden</b> by the filter`);
    if (hidden.length) say2.push(`<b>${hidden.length} column${hidden.length > 1 ? 's' : ''} hidden</b>`);
    if (range) say2.push(`${(range[2] - range[0] + 1) * (range[3] - range[1] + 1)} cells selected`);
    foot.innerHTML = `<span>${say2.join(' · ')}</span><span class="grow"></span>${filter || hidden.length ? '<button class="btn btn-sm btn-ghost" type="button" id="all-back">Show everything</button>' : ''}`;
    const back = $('#all-back'); if (back) back.addEventListener('click', () => { filter = null; hidden = []; draw(); });
    if (focus) { const c = $('td[tabindex="0"]', grid); if (c) c.focus(); }
  }
  const change = () => { undo = JSON.stringify(rows); dirty(true); };
  function dirty(on) { $('#save').hidden = !on; const d = $('.tab[data-name="coupons.csv"] .mod-dot'); if (d) d.hidden = !on; Files.originalWaits(on); }
  const save = () => { dirty(false); say('Saved'); };
  $('#save').addEventListener('click', save);

  function edit(key) {
    const [r, c] = sel, cell = $(`[data-cell="${r},${c}"]`, grid), was = rows[r][c]; cell.classList.add('is-editing');
    cell.innerHTML = `<input class="cell-input${NUM[c] ? ' r' : ''}" type="text" aria-label="${COLS[c]}, row ${r + 1}" value="${esc(key !== undefined ? key : was === 'NA' ? '' : was)}">`;
    const input = $('input', cell); input.focus(); if (key === undefined) input.select(); let over = false;
    const end = (keep, move) => { if (over) return; over = true; if (keep && input.value !== was) { change(); rows[r][c] = input.value || 'NA'; } if (move) step(...move); else draw(true); };
    input.addEventListener('keydown', (event) => { event.stopPropagation(); if (event.key === 'Enter') { event.preventDefault(); end(true, [1, 0]); } else if (event.key === 'Tab') { event.preventDefault(); end(true, [0, event.shiftKey ? -1 : 1]); } else if (event.key === 'Escape') end(false); });
    input.addEventListener('blur', () => { if (input.isConnected) end(true); });
  }
  function rename(c) {
    const th = $(`th[data-col="${c}"]`, grid); th.classList.add('is-editing'); th.innerHTML = `<input class="cell-input" type="text" aria-label="Name of the column" value="${COLS[c]}">`;
    const input = $('input', th); input.focus(); input.select(); let over = false;
    const end = (keep) => { if (over) return; over = true; if (keep && input.value && input.value !== COLS[c]) { change(); COLS[c] = input.value; } draw(true); };
    input.addEventListener('keydown', (event) => { event.stopPropagation(); if (event.key === 'Enter') end(true); if (event.key === 'Escape') end(false); }); input.addEventListener('blur', () => { if (input.isConnected) end(true); });
  }
  function step(dr, dc, grow) {
    const list = shown().map(([, i]) => i), cols = COLS.map((c, i) => i).filter((i) => !hidden.includes(i));
    const r = Math.max(0, Math.min(list.length - 1, list.indexOf(sel[0]) + dr)), c = Math.max(0, Math.min(cols.length - 1, cols.indexOf(sel[1]) + dc)), from = range ? range.from : [...sel];
    sel = [list[r], cols[c]]; range = null; if (grow) { range = [Math.min(from[0], sel[0]), Math.min(from[1], sel[1]), Math.max(from[0], sel[0]), Math.max(from[1], sel[1])]; range.from = from; }
    draw(true); $('td[tabindex="0"]', grid).scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  grid.addEventListener('click', (event) => { const cell = event.target.closest('[data-cell]'); if (cell && !event.target.closest('input')) { const at = cell.dataset.cell.split(',').map(Number); if (event.shiftKey) { range = [Math.min(sel[0], at[0]), Math.min(sel[1], at[1]), Math.max(sel[0], at[0]), Math.max(sel[1], at[1])]; range.from = [...sel]; } else { range = null; sel = at; } draw(true); } });
  grid.addEventListener('dblclick', (event) => { if (event.target.closest('[data-cell]')) edit(); else { const h = event.target.closest('[data-col]'); if (h) rename(Number(h.dataset.col)); } });
  grid.addEventListener('keydown', (event) => {
    if (!event.target.matches('[data-cell]')) return; const k = event.key, m = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], Home: [0, -99], End: [0, 99], PageDown: [12, 0], PageUp: [-12, 0] }[k];
    if (m) { event.preventDefault(); const far = event.ctrlKey ? 99 : 1; step(m[0] * far, m[1] * far, event.shiftKey); } else if (k === 'F2' || k === 'Enter') { event.preventDefault(); edit(); } else if (k === 'Delete') clear(); else if (k.length === 1 && !event.ctrlKey && !event.altKey) { event.preventDefault(); edit(k); }
  });
  const clear = () => { change(); const [a, b, c, d] = range || [...sel, ...sel]; for (let r = a; r <= c; r += 1) for (let n = b; n <= d; n += 1) rows[r][n] = 'NA'; draw(true); };
  document.addEventListener('keydown', (event) => { if (!event.ctrlKey || event.altKey) return; const k = event.key.toLowerCase(); const run = { s: save, f: () => find(), h: () => find(), z: undoIt }[k]; if (run && mode === 'table') { event.preventDefault(); run(); } });
  function undoIt() { if (undo) { rows = JSON.parse(undo); undo = null; draw(); say('Undone'); } }

  /* ---------- Menus: 8 rows at most, what is near in the first level ---------- */
  const cut = [{ label: 'Cut', key: 'Ctrl+X' }, { label: 'Copy', key: 'Ctrl+C' }, { label: 'Paste', key: 'Ctrl+V' }];
  const addRow = (d) => { change(); rows.splice(sel[0] + d, 0, COLS.map(() => 'NA')); draw(); };
  const insert = { label: 'Insert', sub: [{ label: 'Row above', run: () => addRow(0) }, { label: 'Row below', run: () => addRow(1) }, { label: 'Column to the left' }, { label: 'Column to the right' }] };
  const dropRow = () => { change(); rows.splice(sel[0], 1); draw(); };
  const agent = askAgent(['Look for errors in these cells', 'Explain these values', 'Add a column…']);
  const cellRows = () => [{ label: 'Edit cell', key: 'F2', run: () => edit() }, '-', ...cut, { label: 'Clear', key: 'Delete', run: clear }, '-', insert, { label: 'Delete', sub: [{ label: 'Row', run: dropRow }, { label: 'Column' }] }, '-', agent];
  const rowRows = () => [...cut, '-', { label: 'Insert', sub: insert.sub.slice(0, 2) }, { label: 'Duplicate row', run: () => { change(); rows.splice(sel[0], 0, [...rows[sel[0]]]); draw(); } }, { label: 'Delete row', danger: true, run: dropRow }, '-', agent];
  const by = (col, down) => { sort = { col, down }; draw(); };
  const colRows = (c) => [{ label: 'Order', sub: [{ label: 'Smallest first', run: () => by(c) }, { label: 'Largest first', run: () => by(c, true) }, '-', { label: 'Then by this, smallest first' }, { label: 'Then by this, largest first' }] }, { label: 'Filter…', run: () => openFilter(c) }, '-', { label: 'Rename column', key: 'F2', run: () => rename(c) }, { label: 'Insert', sub: insert.sub.slice(2) }, { label: 'Move or copy', sub: [{ label: 'Move to the left' }, { label: 'Move to the right' }, { label: 'Duplicate' }] }, { label: 'Hide column', run: () => { hidden.push(c); draw(); } }, { label: 'Delete column', danger: true }, '-', agent];
  const view = () => ({ label: 'View', sub: [{ label: 'Keep the header in view', checked: true }, { label: 'Keep columns up to the selected one in view', checked: false }, { label: 'Show hidden columns', run: () => { hidden = []; draw(); } }, { label: 'Clear filters and order', run: () => { filter = null; sort = null; draw(); } }] });
  const clean = { label: 'Clean up', sub: [{ label: 'Remove repeated rows', say: 'No repeated rows' }, { label: 'Remove spaces around values', say: 'No spaces to remove' }] };
  const sep = { label: 'Separator', sub: ['Comma', 'Tab', 'Semicolon'].map((l, i) => ({ label: l, radio: true, checked: i === 0 })) };
  const corner = () => [{ label: 'Select all', key: 'Ctrl+A', run: () => { range = [0, 0, rows.length - 1, 6]; range.from = [0, 0]; draw(true); } }, { label: 'Undo', key: 'Ctrl+Z', run: undoIt }, { label: 'Find and replace', key: 'Ctrl+F', run: () => find() }, '-', clean, view(), sep];
  context(grid, (t) => { if (t.closest('input')) return null; const cell = t.closest('[data-cell]'), row = t.closest('tbody th'), col = t.closest('[data-col]');
    if (cell) { const at = cell.dataset.cell.split(',').map(Number); if (!cell.matches('[aria-selected]')) { sel = at; range = null; draw(true); } return { label: 'Cell', rows: cellRows() }; }
    if (row) { sel = [Number(row.parentElement.dataset.row), 0]; range = [sel[0], 0, sel[0], 6]; range.from = [...sel]; draw(true); return { label: 'Row', rows: rowRows() }; }
    if (col) return { label: `Column ${COLS[col.dataset.col]}`, rows: colRows(Number(col.dataset.col)) };
    return { label: 'Table', rows: corner() }; });
  let numbers = false; // The numbers under the chart.
  const ofChart = () => (mode !== 'chart' || !$('#chart svg') ? [] : [
    { label: 'Export', icon: 'download', sub: [{ label: 'SVG', icon: 'image' }, { label: 'PNG', icon: 'image' }, { label: 'PDF', icon: 'file-text' }, { label: 'Data as CSV', icon: 'table' }, { note: 'What the chart says and the number of rows are always written in the file.' }] },
    { label: 'Show the numbers', checked: numbers, run: () => { numbers = !numbers; drawChart(); } }, '-']);
  popup($('#more'), () => [...ofChart(), { label: 'Undo', key: 'Ctrl+Z', run: undoIt }, ...(mode === 'chart' ? [] : [{ label: 'Find and replace', key: 'Ctrl+F', run: () => find() }]), '-', clean, view(), sep, '-', { label: 'Put in the manuscript…', icon: 'file-text', href: 'files-manuscript.html#insert-table-file' }, Files.openIn('csv'), { label: 'Compare with', sub: [{ label: 'What is saved' }, { label: 'The last snapshot' }, { label: 'The file as it came', run: () => came() }, { label: 'Another file…' }] }, agent], 'More for this table');
  popup($('#sb-pos'), [{ label: 'Encoding', sub: ['UTF-8', 'Latin 1'].map((l, i) => ({ label: l, radio: true, checked: i === 0 })) }, { label: 'Line endings', sub: ['LF', 'CRLF'].map((l, i) => ({ label: l, radio: true, checked: i === 0 })) }, sep], 'This file');

  /* ---------- What each column is, and its unit (ADR-0097) ---------- */
  const SAID = { coupon_id: ['Name of the coupon: batch and number', ''], stress_max_mpa: ['Peak stress of each cycle over the bonded area', 'MPa'], cycles: ['Cycles to failure; 0 is a coupon that broke in the grips', ''], temp_c: ['Temperature of the room when the test began', '°C'] };
  const saidOf = (name) => SAID[name] || ['', ''];
  function drawColumns(open) {
    const said = COLS.filter((name) => saidOf(name).some(Boolean));
    $('#fx-columns').open = !!open;
    $('#fx-columns').innerHTML = `<summary>${icon('chevron-right', 'i-sm twisty')}<span class="label">Columns</span><span class="meta">${said.length === 0 ? 'not described' : `${said.length} of ${COLS.length} described`}</span></summary>
      ${said.length === 0 ? '' : `<dl class="fx-columns">${said.map((name) => `<div><dt>${esc(name)}${saidOf(name)[1] ? `<span class="meta">${esc(saidOf(name)[1])}</span>` : ''}</dt><dd>${esc(saidOf(name)[0])}</dd></div>`).join('')}</dl>`}
      <button class="btn btn-sm" type="button" id="describe">Describe the columns…</button>`;
    $('#describe').addEventListener('click', describe);
  }
  function describe() {
    NoteParts.dialog({ title: 'What the columns are', wide: true, body: `<p class="dialog-note">The table does not change. The agent, the numbers you put in a manuscript and the package to deposit use what you write here.</p>
      <table class="fx-describe"><thead><tr><th scope="col">Column</th><th scope="col">What it is</th><th scope="col">Unit</th></tr></thead><tbody>${COLS.map((name) => `<tr><th scope="row">${esc(name)}</th><td><input class="input" type="text" maxlength="400" aria-label="What ${esc(name)} is" value="${esc(saidOf(name)[0])}"></td><td><input class="input" type="text" maxlength="40" aria-label="Unit of ${esc(name)}" value="${esc(saidOf(name)[1])}"></td></tr>`).join('')}</tbody></table>`,
      actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', run: () => { $$('.fx-describe tbody tr').forEach((tr, i) => { SAID[COLS[i]] = $$('input', tr).map((input) => input.value.trim()); }); drawColumns(true); } }] });
  }

  /* ---------- Filter of a column ---------- */
  function openFilter(c, preset) {
    closeFilter(); const th = $(`th[data-col="${c}"]`, grid), r = th.getBoundingClientRect(), values = [...new Set(rows.map((x) => x[c]))].sort();
    const box = el(`<div class="menu fx-filter" role="dialog" aria-label="Filter ${COLS[c]}" id="fx-filter"><label class="field-label" for="f-how">Show rows where ${COLS[c]}</label><select class="select" id="f-how"><option>is one of</option><option>contains</option><option>is equal to</option><option>is between</option><option>is empty</option><option>is not empty</option></select>
      <ul id="f-values">${values.slice(0, 12).map((v) => `<li><label class="v"><input type="checkbox" value="${v}"${!preset || preset.includes(v) ? ' checked' : ''}>${v}<span class="hint">${rows.filter((x) => x[c] === v).length}</span></label></li>`).join('')}${values.length > 12 ? `<li class="meta">and ${values.length - 12} more values</li>` : ''}</ul><div class="field" id="f-text" hidden><input class="input" type="text" aria-label="Value"></div>
      <div class="card-actions"><button class="btn btn-sm btn-primary" type="button" id="f-ok">Filter</button><button class="btn btn-sm" type="button" id="f-off">Clear</button></div></div>`);
    document.body.append(box); box.style.left = `${Math.min(r.left, innerWidth - 260)}px`; box.style.top = `${r.bottom + 2}px`; const how = $('#f-how'); how.focus();
    how.addEventListener('change', () => { $('#f-values').hidden = how.selectedIndex !== 0; $('#f-text').hidden = ![1, 2, 3].includes(how.selectedIndex); });
    $('#f-ok').addEventListener('click', () => { filter = { col: c, values: $$('#f-values input:checked').map((i) => i.value) }; closeFilter(); draw(); });
    $('#f-off').addEventListener('click', () => { filter = null; closeFilter(); draw(); });
    box.addEventListener('keydown', (event) => { if (event.key === 'Escape') { closeFilter(); draw(true); } });
  }
  const closeFilter = () => { const b = $('#fx-filter'); if (b) b.remove(); };
  document.addEventListener('pointerdown', (event) => { if ($('#fx-filter') && !event.target.closest('#fx-filter')) closeFilter(); });

  /* ---------- Find and replace ---------- */
  const opt = { case: false, whole: false, pattern: false };
  const field = $('#find-text');
  function find(value) { if (mode !== 'table') setMode('table'); $('#find').hidden = false; if (value !== undefined) field.value = value; field.focus(); look(); }
  function look() { const q = field.value; const hits = []; let re = null; if (q) { try { re = new RegExp(opt.pattern ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), opt.case ? '' : 'i'); } catch { re = null; } }
    if (re) shown().forEach(([r, i]) => r.forEach((v, c) => { const m = re.exec(v); if (m && (!opt.whole || m[0] === v)) hits.push([i, c]); }));
    found = q ? { hits, at: 0 } : null; tell(); }
  function tell() { $('#find-count').textContent = !found ? '' : found.hits.length ? `${found.at + 1} of ${found.hits.length}` : opt.pattern && !found.hits.length ? 'No match' : 'Not found'; draw(); const c = $('.is-current', grid); if (c) c.scrollIntoView({ block: 'nearest' }); }
  const go = (d) => { if (found && found.hits.length) { found.at = (found.at + d + found.hits.length) % found.hits.length; tell(); } };
  const shut = () => { $('#find').hidden = true; found = null; draw(true); };
  const put = (list) => { if (!list.length) return; change(); list.forEach(([r, c]) => { rows[r][c] = rows[r][c].replace(new RegExp(opt.pattern ? field.value : field.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), () => $('#find-with').value); }); say(`${list.length} replaced`); look(); };
  field.addEventListener('input', look); field.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); go(event.shiftKey ? -1 : 1); } });
  $('#find').addEventListener('keydown', (event) => { if (event.key === 'Escape') shut(); });
  $('#find-prev').addEventListener('click', () => go(-1)); $('#find-next').addEventListener('click', () => go(1)); $('#find-x').addEventListener('click', shut);
  $('#find-one').addEventListener('click', () => found && put(found.hits.slice(found.at, found.at + 1))); $('#find-all').addEventListener('click', () => found && put(found.hits));
  const how = $('#find-how'); how.removeAttribute('aria-pressed');
  popup(how, () => [['case', 'Same capitals'], ['whole', 'The whole cell'], ['pattern', 'Regular expression']].map(([k, label]) => ({ label, checked: opt[k], run: () => { opt[k] = !opt[k]; look(); } })), 'How to look for it');

  /* ---------- Text ---------- */
  const drawText = () => { $('#text').innerHTML = `<div class="code ed" role="textbox" aria-multiline="true" aria-label="coupons.csv as text" tabindex="0">${[COLS, ...rows].map((r, i) => `<div class="code-line${i === 3 ? ' is-cur' : ''}"><span class="ln">${i + 1}</span><span class="lc">${r.map((v) => (v === 'NA' ? '' : esc(v))).join(',')}</span></div>`).join('')}</div>`; };

  /* ---------- Chart ---------- */
  const TYPES = { points: ['Points', { x: 1, y: 1, z: 0, colour: 0, size: 0 }], line: ['Line', { x: 1, y: 1, colour: 0 }], bars: ['Bars', { x: 1, y: 1, colour: 0 }], histogram: ['Histogram', { x: 1, colour: 0 }], heat: ['Heat map', { x: 1, y: 1, colour: 1 }], surface: ['Surface', { x: 1, y: 1, z: 1 }] };
  const NAMES = { x: 'X', y: 'Y', z: 'Z', colour: 'Colour', size: 'Size' }; let pick;
  const numeric = (type, role) => role === 'z' || role === 'size' || (role === 'y' && type !== 'heat') || (role === 'x' && ['histogram', 'surface', 'points', 'line'].includes(type)) || (role === 'colour' && type === 'heat');
  const side = $('#ch-side'); // The tab Chart of the dock, there while the chart is.
  function drawSide() {
    side.innerHTML = `<label class="row"><span>Kind</span><select class="select" data-role="type">${Object.keys(TYPES).map((t) => `<option value="${t}"${t === pick.type ? ' selected' : ''}>${TYPES[t][0]}</option>`).join('')}</select></label>${Object.entries(TYPES[pick.type][1]).map(([role, need]) => `<label class="row"><span>${NAMES[role]}</span><select class="select" data-role="${role}"><option value="">${need ? 'Choose a column' : 'None'}</option>${COLS.map((c, i) => (numeric(pick.type, role) && !NUM[i] ? '' : `<option value="${i}"${pick[role] === i ? ' selected' : ''}>${c}</option>`)).join('')}</select></label>`).join('')}`;
    $$('select', side).forEach((s) => s.addEventListener('change', () => { const role = s.dataset.role; if (role === 'type') pick = { ...DEFAULT[s.value] }; else pick[role] = s.value === '' ? null : Number(s.value); drawSide(); drawChart(); $(`[data-role="${role}"]`, side).focus(); }));
  }
  const DEFAULT = { points: { type: 'points', x: 4, y: 2, colour: 1 }, line: { type: 'line', x: 4, y: 2 }, bars: { type: 'bars', x: 1, y: 4, colour: null }, histogram: { type: 'histogram', x: 2 }, heat: { type: 'heat', x: 1, y: 5, colour: 4 }, surface: { type: 'surface', x: 2, y: 6, z: 4 } };
  const fmt = (n) => (Math.abs(n) >= 1e6 ? `${+(n / 1e6).toFixed(2)} M` : Math.abs(n) >= 1e4 ? `${Math.round(n / 1e3)} k` : String(+n.toFixed(2)));
  const ticks = (a, b, n = 5) => { const raw = (b - a) / n || 1, p = 10 ** Math.floor(Math.log10(raw)), s = [1, 2, 5, 10].map((k) => k * p).find((k) => k >= raw), out = []; for (let v = Math.ceil(a / s) * s; v <= b + s * 1e-6; v += s) out.push(+v.toFixed(6)); return out; };
  const W = 700, H = 600, L = 64, R = 16, T = 12, B = 48;
  const SHAPE = [(x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`, (x, y, r) => `M${x - r} ${y - r}h${2 * r}v${2 * r}h${-2 * r}z`, (x, y, r) => `M${x} ${y - r * 1.25}L${x + r * 1.2} ${y + r}H${x - r * 1.2}z`];
  function drawChart() {
    const fig = $('#chart'), t = pick.type, need = Object.entries(TYPES[t][1]).filter(([r, n]) => n && (pick[r] === null || pick[r] === undefined)).map(([r]) => NAMES[r]);
    if (need.length) { fig.innerHTML = `<div class="fx-empty" style="margin:auto">${icon('bar-chart')}<h2>Choose a column for ${need.join(' and ')}</h2><p>${TYPES[t][0]} need${t === 'points' ? '' : 's'} it. The columns are in Chart, on the right.</p></div>`; return; }
    if (t === 'surface') { fig.innerHTML = `<div class="fx-empty" style="margin:auto">${icon('box')}<h2>These columns do not make a surface</h2><p>A surface needs one row for each pair of ${COLS[pick.x]} and ${COLS[pick.y]}. This table has ${new Set(rows.map((r) => r[pick.x])).size} × ${new Set(rows.map((r) => r[pick.y])).size} pairs and only ${rows.length} rows. Nothing is filled in.</p><div class="card-actions"><button class="btn" type="button" id="as-3d">Show the rows as points in 3D</button></div></div>`; $('#as-3d').addEventListener('click', () => { pick = { type: 'points', x: pick.x, y: pick.y, z: pick.z, colour: 1 }; drawSide(); drawChart(); }); return; }
    const used = Object.keys(TYPES[t][1]).filter((r) => pick[r] !== null && pick[r] !== undefined), list = shown().map(([r]) => r), ok = list.filter((r) => used.every((k) => r[pick[k]] !== 'NA')), out = list.length - ok.length;
    const names = [...new Set(rows.map((r) => (pick.colour !== null && pick.colour !== undefined && !NUM[pick.colour] ? r[pick.colour] : '')))].filter((x) => x !== 'NA').sort(), col = (r) => `var(--series-${Math.max(0, names.indexOf(r[pick.colour])) + 1})`, shape = (r) => SHAPE[Math.max(0, names.indexOf(r[pick.colour])) % 3];
    const V = (r, k) => Number(r[pick[k]]), lab = (k) => COLS[pick[k]];
    const table = () => `<div class="lb-numbers" id="chart-numbers"><table class="analysis-table"><thead><tr>${used.map((k) => `<th scope="col">${lab(k)}</th>`).join('')}</tr></thead><tbody>${ok.map((r) => `<tr>${used.map((k, i) => (i ? `<td>${esc(r[pick[k]])}</td>` : `<th scope="row">${esc(r[pick[k]])}</th>`)).join('')}</tr>`).join('')}</tbody></table></div>`;
    let body = '', caption = '', key = names.length > 1 ? names.map((n, i) => `<span><svg viewBox="0 0 12 12" aria-hidden="true"><path d="${t === 'points' ? SHAPE[i % 3](6, 6, 4.5) : 'M1 1h10v10h-10z'}" fill="var(--series-${i + 1})"/></svg>${n}</span>`).join('') : '';
    const tip = (r) => [COLS[0] === undefined ? '' : r[0], ...used.map((k) => `${lab(k)}: ${r[pick[k]]}`)].join('\n');
    const frame = (xs, ys, X, Y, xl, yl, xf = fmt) => ys.map((v) => `<path class="g" d="M${L} ${Y(v)}H${W - R}"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${fmt(v)}</text>`).join('') + xs.map((v) => `<text x="${X(v)}" y="${H - B + 18}" text-anchor="middle">${xf(v)}</text>`).join('') + `<path class="ax" d="M${L} ${H - B}H${W - R}"/><text class="t" x="${(L + W - R) / 2}" y="${H - 8}" text-anchor="middle">${xl}</text><text class="t" transform="translate(14 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle">${yl}</text>`;
    const scale = (vals, a, b, zero) => { let lo = zero ? 0 : Math.min(...vals), hi = Math.max(...vals); if (!zero) { const p = (hi - lo) * 0.05 || 1; lo = lo - p < 0 && lo >= 0 ? 0 : lo - p; hi += p; } const f = (v) => a + (v - lo) / (hi - lo || 1) * (b - a); f.t = ticks(lo, hi); return f; };
    if (t === 'points' && pick.z != null) {
      const n = (k) => { const v = ok.map((r) => V(r, k)), lo = Math.min(...v), hi = Math.max(...v); return (r) => (V(r, k) - lo) / (hi - lo || 1); }, nx = n('x'), ny = n('y'), nz = n('z'), P = (a, b, c) => [350 + (a - b) * 240, 400 + (a + b) * 70 - c * 330];
      const p = (...q) => P(...q).join(' '), ends = (k) => { const v = ok.map((r) => V(r, k)); return [fmt(Math.min(...v)), fmt(Math.max(...v))]; }, [x0, x1] = ends('x'), [y0, y1] = ends('y'), [z0, z1] = ends('z'), at = (q, dx, dy, s, a = 'middle', c = '') => `<text class="${c}" x="${q[0] + dx}" y="${q[1] + dy}" text-anchor="${a}">${s}</text>`;
      body = `<path class="g" fill="none" d="M${p(0, 0, 0)}L${p(1, 0, 0)}L${p(1, 1, 0)}L${p(0, 1, 0)}zM${p(0, 0, 0)}V${P(0, 0, 1)[1]}M${p(1, 0, 0)}V${P(1, 0, 1)[1]}L${p(0, 0, 1)}L${p(0, 1, 1)}L${p(0, 1, 0)}"/>${[...ok].sort((a, b) => nx(a) + ny(a) - nx(b) - ny(b)).map((r) => { const q = P(nx(r), ny(r), nz(r)), g = P(nx(r), ny(r), 0); return `<path class="g" d="M${q.join(' ')}V${g[1]}"/><path class="m" tabindex="-1" data-tip="${esc(tip(r))}" d="${shape(r)(...q, 5)}" fill="${col(r)}"/>`; }).join('')}`
        + at(P(1, 1, 0), 0, 24, `${x1} / ${y1}`) + at(P(1, 0, 0), 10, 16, y0, 'start') + at(P(0, 1, 0), -10, 16, x0, 'end') + at(P(0, 1, 0), -10, 0, z0, 'end') + at(P(0, 1, 1), -10, 4, z1, 'end') + at(P(0.5, 1, 0), -14, 26, lab('x'), 'end', 't') + at(P(1, 0.5, 0), 14, 26, lab('y'), 'start', 't') + at(P(0, 1, 0.5), -10, 4, lab('z'), 'end', 't');
      caption = `${lab('z')} against ${lab('x')} and ${lab('y')}`;
    } else if (t === 'points' || t === 'line') {
      const X = scale(ok.map((r) => V(r, 'x')), L + 6, W - R), Y = scale(ok.map((r) => V(r, 'y')), H - B, T), S = pick.size != null ? scale(ok.map((r) => V(r, 'size')), 3, 11) : () => 5;
      const cnum = pick.colour != null && NUM[pick.colour], C = cnum ? scale(ok.map((r) => V(r, 'colour')), 20, 100) : null; if (cnum) { const v = ok.map((r) => V(r, 'colour')); key = `<span>${lab('colour')}</span><span>${fmt(Math.min(...v))}<i class="ch-ramp"></i>${fmt(Math.max(...v))}</span>`; }
      body = frame(X.t, Y.t, X, Y, lab('x'), lab('y'));
      if (t === 'line') body += (names.length > 1 ? names : ['']).map((n, i) => { const g = ok.filter((r) => !n || r[pick.colour] === n).sort((a, b) => V(a, 'x') - V(b, 'x')); return `<path class="l" stroke="var(--series-${i + 1})" d="${g.map((r, j) => `${j ? 'L' : 'M'}${X(V(r, 'x')).toFixed(1)} ${Y(V(r, 'y')).toFixed(1)}`).join('')}"/>${g.map((r) => `<circle class="m" style="stroke:transparent" data-tip="${esc(tip(r))}" cx="${X(V(r, 'x')).toFixed(1)}" cy="${Y(V(r, 'y')).toFixed(1)}" r="7" fill="transparent"/>`).join('')}`; }).join('');
      else body += ok.map((r) => `<path class="m" data-tip="${esc(tip(r))}" d="${shape(r)(+X(V(r, 'x')).toFixed(1), +Y(V(r, 'y')).toFixed(1), S(pick.size != null ? V(r, 'size') : 0))}" fill="${C ? `color-mix(in srgb, var(--series-1) ${C(V(r, 'colour')).toFixed(0)}%, var(--surface))` : col(r)}"${C ? ' style="stroke:var(--series-1);stroke-width:1"' : ''}/>`).join('');
      caption = `${lab('y')} against ${lab('x')}`;
    } else if (t === 'histogram') {
      const v = ok.map((r) => V(r, 'x')), n = Math.ceil(Math.log2(v.length)) + 1, lo = Math.min(...v), w = (Math.max(...v) - lo) / n || 1, bins = Array.from({ length: n }, (_, i) => (names.length > 1 ? names : ['']).map((m) => ok.filter((r) => (!m || r[pick.colour] === m) && Math.min(n - 1, Math.floor((V(r, 'x') - lo) / w)) === i).length));
      const X = (x) => L + 6 + (x - lo) / (w * n) * (W - R - L - 6), Y = scale([Math.max(...bins.flat())], H - B, T, true), k = bins[0].length, bw = (X(lo + w) - X(lo) - 2) / k;
      body = frame(bins.map((_, i) => lo + i * w).concat(lo + n * w), Y.t.filter(Number.isInteger), X, Y, lab('x'), 'rows') + bins.map((b, i) => b.map((c, j) => (c ? `<path class="m" data-tip="${fmt(lo + i * w)} to ${fmt(lo + (i + 1) * w)}\n${names.length > 1 ? names[j] + ': ' : ''}${c} rows" d="${bar(X(lo + i * w) + 1 + j * bw, Y(c), bw, H - B)}" fill="var(--series-${j + 1})"/>` : '')).join('')).join('');
      caption = `${lab('x')} in ${n} groups, each ${fmt(w)} wide`;
    } else {
      const xs = [...new Set(ok.map((r) => r[pick.x]))].sort((a, b) => (NUM[pick.x] ? a - b : a.localeCompare(b))).slice(0, 24);
      if (t === 'bars') {
        const gs = names.length > 1 ? names : [''], cells = xs.map((x) => gs.map((g) => { const m = ok.filter((r) => r[pick.x] === x && (!g || r[pick.colour] === g)); return m.length ? [m.reduce((s, r) => s + V(r, 'y'), 0) / m.length, m.length] : null; })), Y = scale([Math.max(...cells.flat().filter(Boolean).map((c) => c[0]))], H - B, T, true), slot = (W - R - L) / xs.length, bw = Math.min(56, (slot - 24) / gs.length);
        body = frame(xs, Y.t, (x) => L + (xs.indexOf(x) + 0.5) * slot, Y, lab('x'), `${lab('y')}, mean`, (x) => x) + cells.map((c, i) => c.map((m, j) => (m ? `<path class="m" data-tip="${xs[i]}${gs[j] ? ', ' + gs[j] : ''}\nmean ${fmt(m[0])}, n = ${m[1]}" d="${bar(L + (i + 0.5) * slot - bw * gs.length / 2 + j * bw, Y(m[0]), bw, H - B)}" fill="var(--series-${j + 1})"/><text x="${L + (i + 0.5) * slot - bw * gs.length / 2 + (j + 0.5) * bw}" y="${Y(m[0]) - 6}" text-anchor="middle">n = ${m[1]}</text>` : '')).join('')).join('');
        caption = `Mean ${lab('y')} for each ${lab('x')}`;
      } else {
        const ys = [...new Set(ok.map((r) => r[pick.y]))].sort().slice(0, 24), means = ys.map((y) => xs.map((x) => { const m = ok.filter((r) => r[pick.x] === x && r[pick.y] === y); return m.length ? [m.reduce((s, r) => s + V(r, 'colour'), 0) / m.length, m.length] : null; })), all = means.flat().filter(Boolean).map((m) => m[0]), hi = Math.max(...all), lo = Math.min(...all), cw = (W - R - L - 24) / xs.length, ch = (H - B - T) / ys.length;
        body = means.map((row, i) => `<text x="${L + 16}" y="${T + (i + 0.5) * ch + 4}" text-anchor="end">${ys[i]}</text>` + row.map((m, j) => { const p = m ? 8 + (m[0] - lo) / (hi - lo || 1) * 52 : 0; return `<rect class="m" x="${L + 24 + j * cw}" y="${T + i * ch}" width="${cw}" height="${ch}" fill="${m ? `color-mix(in srgb, var(--series-1) ${p.toFixed(0)}%, var(--surface))` : 'var(--surface)'}" data-tip="${xs[j]}, ${ys[i]}\n${m ? `mean ${fmt(m[0])}, n = ${m[1]}` : 'no rows'}"/><text x="${L + 24 + (j + 0.5) * cw}" y="${T + (i + 0.5) * ch + 4}" text-anchor="middle" style="fill:var(--ink)">${m ? `${fmt(m[0])} (${m[1]})` : 'no rows'}</text>`; }).join('')).join('') + xs.map((x, j) => `<text x="${L + 24 + (j + 0.5) * cw}" y="${H - B + 18}" text-anchor="middle">${x}</text>`).join('') + `<text class="t" x="${(L + W) / 2}" y="${H - 8}" text-anchor="middle">${lab('x')}</text>`;
        key = `<span>${lab('colour')}, mean</span><span>${fmt(lo)}<i class="ch-ramp"></i>${fmt(hi)}</span>`; const many = means.flat().filter((m) => m && m[1] > 1).length;
        caption = `Mean ${lab('colour')} for each ${lab('x')} and ${lab('y')}. ${many} cells hold more than one row; the number in brackets says how many`;
      }
    }
    fig.innerHTML = `<div class="ch-key">${key || ''}</div><div class="ch-plot"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${TYPES[t][0]}: ${esc(caption)}, n = ${ok.length}">${body}</svg><div class="ch-tip" hidden></div></div><figcaption><b>${caption}. <i>n</i> = ${ok.length}.</b> ${out ? `${out} of ${list.length} rows are not drawn: a value is missing.` : `All ${list.length} rows are drawn.`}${list.length < rows.length ? ` The filter hides ${rows.length - list.length} more.` : ''}${flagged && used.some((k) => pick[k] === 4) ? ' 2 rows have 0 cycles.' : ''}</figcaption>${numbers ? table() : ''}`;
    const box = $('.ch-tip', fig), plot = $('.ch-plot', fig);
    plot.addEventListener('pointermove', (event) => { const m = event.target.closest('[data-tip]'); box.hidden = !m; if (!m) return; box.innerHTML = esc(m.dataset.tip).replace(/\n/g, '<br>'); const r = plot.getBoundingClientRect(); box.style.left = `${Math.min(event.clientX - r.left + 14, r.width - box.offsetWidth - 4)}px`; box.style.top = `${Math.max(0, event.clientY - r.top - box.offsetHeight - 8)}px`; });
    plot.addEventListener('pointerleave', () => { box.hidden = true; });
  }
  const bar = (x, y, w, base) => { const r = Math.min(4, w / 2, base - y); return `M${x.toFixed(1)} ${base}V${(y + r).toFixed(1)}q0 ${-r} ${r} ${-r}h${(w - 2 * r).toFixed(1)}q${r} 0 ${r} ${r}V${base}z`; };

  function setMode(m) {
    mode = m; $$('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === m)));
    grid.hidden = m !== 'table'; foot.hidden = m !== 'table'; $('#text').hidden = m !== 'text'; $('#chart').hidden = m !== 'chart'; $('#tab-chart').hidden = m !== 'chart'; if (window.FilesDock) { if (m === 'chart') FilesDock('chart'); else if (!$('#panel-chart').hidden) FilesDock('review'); } if (m !== 'table') { $('#find').hidden = true; found = null; }
    if (m === 'text') drawText(); if (m === 'chart') { drawSide(); drawChart(); } if (m === 'table') draw();
  }
  $$('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

  /* ---------- Dock ---------- */
  const review = $('#review');
  function drawReview() {
    review.innerHTML = `<article class="proposal rv is-current" tabindex="0" aria-label="The agent suggests a new column"><div class="proposal-head">${icon('sparkle', 'ico-agent')}<span class="label">The agent suggests</span><span class="when">rows 1 and 2</span></div>
      <p class="proposal-text">Mark the 2 rows with 0 cycles as excluded, in a new column. Nothing is deleted.</p><div class="diff"><ins class="tc by-agent">excluded = true</ins> BJ-B2-07<br><ins class="tc by-agent">excluded = true</ins> BJ-B2-11<br>excluded = false, 46 other rows</div>
      <p class="rv-check">${icon('info')}<span>These tests were stopped and record no failure. The notebook fatigue-sn-fit already leaves them out.</span></p><div class="card-actions"><button class="btn btn-sm btn-primary" type="button" data-yes="1">Accept</button><button class="btn btn-sm" type="button" data-yes="0">Reject</button></div></article>`;
    $$('[data-yes]', review).forEach((b) => b.addEventListener('click', () => decide(b.dataset.yes === '1')));
  }
  function decide(yes) {
    if (yes) { change(); COLS.push('excluded'); NUM.push(0); rows.forEach((r) => r.push(Number(r[4]) === 0 ? 'true' : 'false')); }
    flagged = false; setMode(mode); $('#rv-count').hidden = true;
    review.innerHTML = `<p class="rv-done" role="status">${icon(yes ? 'check' : 'x')}<span>${yes ? 'Accepted. The new column is in the table, not saved yet.' : 'Rejected. The table did not change.'}</span><button class="btn btn-ghost btn-sm" type="button">Undo</button></p>`;
    $('button', review).addEventListener('click', () => { reset(); drawReview(); });
  }
  $('#details').innerHTML = `<p class="fx-title">coupons.csv</p><dl class="fx-facts"><dt>Place</dt><dd>data/coupons.csv</dd><dt>Size</dt><dd>48 rows, 7 columns, 2.9 kB</dd><dt>Text</dt><dd>UTF-8, comma, LF</dd><dt>Changed</dt><dd>today, 09:40</dd><dt>Empty cells</dt><dd>4, shown as NA</dd></dl>
    <details class="ref-fold"><summary>${icon('chevron-right', 'i-sm twisty')}<span class="label">Where is this used?</span><span class="meta">3 places</span></summary><ul class="fx-checks"><li>${icon('notebook')}fatigue-sn-fit.ipynb, cell 1</li><li>${icon('list-checks')}Claim C-004</li><li>${icon('image')}Figure: Cycles to failure by batch</li></ul></details><details class="ref-fold" id="fx-columns"></details>${Files.original('coupons.csv')}`;
  drawColumns();
  Files.dock($('.dock'), 'review');

  /** What is on the page only when the file has been read. */
  const KNOWN = () => [grid, foot, $('.seg'), $('#tab-review'), $('#sb-pos'), ...$('#details').children];
  function reset() { $('#opening').hidden = true; KNOWN().forEach((one) => { one.hidden = false; }); $('#more').setAttribute('aria-label', 'More for this table'); COLS.length = 7; COLS.splice(0, 7, 'coupon_id', 'batch', 'stress_max_mpa', 'r_ratio', 'cycles', 'failure_mode', 'temp_c'); NUM.length = 7; rows = START.map((r) => [...r]); sort = { col: 4 }; filter = null; hidden = []; sel = [2, 2]; range = null; found = null; undo = null; flagged = true; loading = false; numbers = false; pick = { ...DEFAULT.points }; $('#rv-count').hidden = false; $('#notices').innerHTML = ''; $('.fx-original').hidden = false; $('.fx-original input').checked = false; $('#find').hidden = true; closeFilter(); Files.closeMenu(false); dirty(true); $$('.fx-ask').forEach((d) => d.remove()); setMode('table'); drawReview(); FilesDock('review'); }
  const chart = (type, more) => () => { pick = { ...DEFAULT[type], ...more }; setMode('chart'); };
  const at = (sel2) => { const t = $(sel2, grid), r = t.getBoundingClientRect(); t.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 30, clientY: r.bottom - 8 })); };
  const text = (r) => esc(r.join(','));
  const theirs = () => { const same = (from, to) => rows.slice(from, to).map((r, i) => [' ', from + i + 2, text(r)]), n = rows.length; Files.compare($('.main'), { other: 'the other version', places: [
    { line: 4, rows: [[' ', 1, COLS.join(',')], ...same(0, 2), ['-', 4, text(rows[2]).replace('60.5', '<del class="tc by-1">61.5</del>')], ['+', 4, text(rows[2]).replace('60.5', '<ins class="tc by-1">60.5</ins>')], ...same(3, 6)] },
    { line: n + 2, rows: [...same(n - 3, n), ['-', n + 2, '<del class="tc by-1">BJ-B3-17,B3,40.0,0.1,1400000,interface,23.2</del>']] }] }); };
  const conflict = () => { $('#notices').innerHTML = `<section class="notice is-warn conflict" role="alert" aria-labelledby="conflict-title">${icon('alert')}<div class="conflict-body"><h2 class="conflict-title" id="conflict-title">The file changed outside the application</h2><p>Your changes are still here and have not been saved.</p><div class="card-actions"><button class="btn btn-sm" type="button">Use the other version</button><button class="btn btn-sm" type="button">Keep mine</button><button class="btn btn-sm btn-ghost" type="button" data-compare>Compare</button></div></div></section>`; $$('#notices .btn').slice(0, 2).forEach((b) => b.addEventListener('click', () => { $('#notices').innerHTML = ''; })); $('[data-compare]').addEventListener('click', theirs); };
  const kept = () => { dirty(false); $('.fx-original').hidden = true; $('#notices').innerHTML = `<div class="notice is-slim" role="status">${icon('lock')}<p><b>Read only.</b> This is a kept result. To change it, save a copy in the folder of the project.</p><button class="btn btn-sm" type="button">Save a copy</button><button class="btn btn-sm btn-ghost" type="button" data-kept-delete>Delete…</button></div>`; $('[data-kept-delete]').addEventListener('click', () => Files.removeKept('coupons.csv')); };
  const original = (changed) => { dirty(false); $('.fx-original input').checked = true; $('#notices').innerHTML = `<div class="notice is-slim${changed ? ' is-warn' : ''}" role="status">${icon(changed ? 'alert' : 'lock')}<p>${changed ? '<b>It is not as it came.</b> Another program changed this file after 3 December 2026, when you said to keep it.' : '<b>Original data.</b> It is kept as it came since 3 December 2026. To change it, work on a copy.'}</p><button class="btn btn-sm" type="button">Save a copy</button></div>`; };
  const came = () => { const as = (r) => text(r); Files.compare($('.main'), { other: 'the file as it came', whole: true, places: [
    { line: 4, rows: [[' ', 1, COLS.join(',')], [' ', 2, as(rows[0])], [' ', 3, as(rows[1])], ['-', 4, as(rows[2]).replace('60.5', '<del class="tc by-1">61.5</del>')], ['+', 4, as(rows[2]).replace('60.5', '<ins class="tc by-1">60.5</ins>')], [' ', 5, as(rows[3])], [' ', 6, as(rows[4])], [' ', 7, as(rows[5])]] }] }); };
  const cameFrom = (copied) => { dirty(false); FilesDock('details'); $('#details .fx-facts').insertAdjacentHTML('beforeend', `<dt>Came from</dt><dd>campus-cluster, /home/blades/scarf-joint/coupons.csv</dd><dt>Copied</dt><dd>${copied}</dd><dt>Run before it</dt><dd>sbatch scripts/mesh_levels.slurm</dd><dt>Job</dt><dd>11482907</dd><dt>Modules</dt><dd>openmpi/4.1.4, python/3.12</dd>`); };
  Files.states({
    table: () => {}, edit: () => edit(), select: () => { range = [2, 2, 7, 4]; range.from = [2, 2]; draw(); }, rename: () => rename(5), filter: () => openFilter(1, ['B1', 'B3']), filtered: () => { filter = { col: 1, values: ['B2'] }; hidden = [3]; draw(); }, find: () => find('B3'), loading: () => { loading = true; draw(); }, opening: () => { dirty(false); FilesDock('details'); KNOWN().forEach((one) => { one.hidden = true; }); $('#opening').hidden = false; $('#more').setAttribute('aria-label', 'More for this file'); },
    conflict, compare: () => { conflict(); theirs(); }, 'compare-came': came, original: () => { original(); FilesDock('details'); }, 'original-changed': () => { original(true); FilesDock('details'); },
    'came-from': () => cameFrom('today, 09:40'), 'came-changed': () => cameFrom('today, 09:40, and changed here since'),
    'too-large': () => { dirty(false); $('#notices').innerHTML = `<div class="notice is-slim" role="status">${icon('lock')}<p><b>Read only.</b> Files over 2 MB open for reading. All rows are here; you can order, filter, search and copy.</p></div>`; },
    kept, 'kept-delete': () => { kept(); Files.removeKept('coupons.csv'); }, 'kept-used': () => { kept(); Files.removeKept('coupons.csv', { used: true }); },
    text: () => setMode('text'), chart: chart('points'), 'chart-line': chart('line'), 'chart-bars': chart('bars'), 'chart-histogram': chart('histogram'), 'chart-heat': chart('heat'), 'chart-3d': chart('points', { x: 2, y: 6, z: 4 }), 'chart-surface': chart('surface'), 'chart-numbers': () => { numbers = true; chart('points')(); }, 'chart-menu': () => { chart('points')(); $('#more').click(); }, 'chart-empty': chart('points', { y: null }),
    'menu-cell': () => at('td.is-selected'), 'menu-row': () => at('tr[data-row="4"] > th'), 'menu-column': () => at('th[data-col="4"]'), 'menu-corner': () => at('[data-corner]'), 'menu-more': () => $('#more').click(),
    accepted: () => decide(true), review: () => FilesDock('review'), details: () => FilesDock('details'), columns: () => { FilesDock('details'); drawColumns(true); }, 'columns-describe': () => { FilesDock('details'); drawColumns(true); describe(); }, agent: () => FilesDock('agent'),
  }, reset);
})();
