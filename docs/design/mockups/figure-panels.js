/* figure-panels.html: a figure of several panels (ADR-0088). Sample data; the states are listed at the top of the page. */
(() => {
  const { icon, popup, ask, askAgent } = Files;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const WIDTH = 190, GAP = 4, STRIP = 4.76;
  /* The pictures: a curve that is drawn and a photograph. */
  const PICTURES = {
    'sn-curve.svg': [640, 420, '<rect width="640" height="420" fill="#fff"/><path d="M70 30v330h540" fill="none" stroke="#222" stroke-width="1.5"/><path d="M90 60C170 190 300 262 590 318" fill="none" stroke="#0072b2" stroke-width="3"/>' + Array.from({ length: 24 }, (_, i) => { const t = i / 23; return `<circle cx="${95 + t * 480}" cy="${(68 + 255 * (1 - Math.exp(-2.6 * t)) * 1.06 + (i * 37 % 23) - 11).toFixed(0)}" r="5" fill="none" stroke="#d55e00" stroke-width="2"/>`; }).join('') + '<g font-family="Arial, sans-serif" font-size="20" fill="#222"><text x="340" y="400" text-anchor="middle">Cycles to failure</text><text transform="translate(38 195) rotate(-90)" text-anchor="middle">Peak stress, MPa</text></g>'],
    'fractograph-b2-07.png': [600, 450, '<rect width="600" height="450" fill="#5b5f57"/>' + Array.from({ length: 34 }, (_, i) => `<path d="M${(i * 53) % 600} ${(i * 97) % 450}q40 ${20 + (i % 5) * 9} 96 ${(i % 7) * 6}" stroke="${i % 3 ? '#8b9284' : '#2e312c'}" stroke-width="${3 + (i % 4) * 3}" fill="none" stroke-linecap="round"/>`).join('') + '<circle cx="380" cy="190" r="46" fill="#a33b2a" opacity=".55"/><circle cx="210" cy="300" r="38" fill="#4d8b3a" opacity=".55"/><path d="M470 420h90" stroke="#fff" stroke-width="6"/>'],
  };
  const drawing = (name) => { const [w, h, inside] = PICTURES[name]; return `<img src="data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${inside}</svg>`)}" alt="">`; };
  const ROW = ['sn-curve.svg', 'fractograph-b2-07.png'];
  const percent = (part, whole) => `${((100 * part) / whole).toFixed(3)}%`;
  /* What is read of the other parts of the figure, as the page of the app says it. */
  const page = ({ look = '', on = 0, missing = false, mm = WIDTH }) => { const each = (mm - GAP) / 2, HEIGHT = STRIP + each * 0.75; return `<div class="fp-page ${look}" role="group" aria-label="Figure of 2 panels" style="aspect-ratio:${mm} / ${HEIGHT}">${ROW.map((name, i) => {
    const x = i * (each + GAP), tall = each * (PICTURES[name][1] / PICTURES[name][0]), letter = 'ab'[i], gone = missing && i === 1;
    return `<span class="fp-letter" aria-hidden="true" style="left:${percent(x, mm)};top:0;font-size:${((100 * 3.53) / mm).toFixed(3)}cqw">${letter}</span><button class="fp-panel${gone ? ' is-missing' : ''}" type="button" aria-pressed="${i === on}" aria-label="Panel ${letter}, ${name}" style="left:${percent(x, mm)};top:${percent(STRIP, HEIGHT)};width:${percent(each, mm)};height:${percent(tall, HEIGHT)}">${gone ? icon('image') : drawing(name)}</button>`; }).join('')}</div>`; };
  const EMPTY = `<div class="fx-empty">${icon('columns')}<h2>This figure has no panels yet</h2><p>Add a picture of the project: PNG, JPEG or SVG.</p><div class="card-actions"><button class="btn btn-primary" type="button" data-go="choose">${icon('plus')}Add a picture…</button></div></div>`;

  /* ---------- Parts of the dock ---------- */
  const STEPS = [['Panels', 'panels'], ['Sizes', 'sizes'], ['Caption', 'caption'], ['Picture', 'picture']];
  let fields = 0;
  const note = (ico, text, kind = '') => `<p class="cd-line-note ${kind}">${icon(ico)}<span>${text}</span></p>`;
  const select = (label, list, now) => { const id = `fp-${++fields}`; return `<div><label class="field-label" for="${id}">${label}</label><select class="select" id="${id}">${list.map((o) => `<option${o === now ? ' selected' : ''}>${o}</option>`).join('')}</select></div>`; };
  const number = (label, value) => { const id = `fp-${++fields}`; return `<div><label class="field-label" for="${id}">${label}</label><input class="input num" id="${id}" type="number" step="any" value="${value}"></div>`; };
  const words = (label, value, rows, help = '') => { const id = `fp-${++fields}`; return `<div><label class="field-label" for="${id}">${label}</label><textarea class="textarea" id="${id}" rows="${rows}">${value}</textarea>${help && `<p class="field-help">${help}</p>`}</div>`; };
  const group = (title, body, more = '') => { const id = `fp-${++fields}`; return `<section class="cd-group" aria-labelledby="${id}"><h2 id="${id}">${title}${more}</h2>${body}</section>`; };
  const button = (label, { ico, go, kind = '', off } = {}) => `<button class="btn btn-sm ${kind}" type="button"${go ? ` data-go="${go}"` : ''}${off ? ' disabled' : ''}>${ico ? icon(ico) : ''}${label}</button>`;
  const actions = (...list) => `<div class="cd-actions">${list.join('')}</div>`;
  const small = (label, ico, off) => `<button class="btn btn-sm btn-ghost btn-icon" type="button" aria-label="${label}" title="${label}"${off ? ' disabled' : ''}>${icon(ico)}</button>`;
  const row = (letter, name, share, on, mark) => `<button class="cd-row" type="button" aria-pressed="${on}"><span class="fp-row-letter">${letter}</span><span class="trunc">${name}</span>${mark ? `<span class="fp-row-mark" role="img" aria-label="${mark}" title="${mark}">${icon('alert')}</span>` : ''}<span class="meta">${share}</span></button>`;
  const letters = () => group('Letters and gap', `<div class="cd-two">${select('Letters', ['a, b, c', '(a), (b), (c)', 'A, B, C', 'None'], 'a, b, c')}${number('Letter size, pt', 10)}</div><div class="cd-two">${number('Gap between panels, mm', GAP)}</div>`);
  const rows = (on = 0, mark = '') => group('Row 1', `<div class="cd-series">${ROW.map((name, i) => row('ab'[i], name, '50 %', i === on, i === 1 ? mark : '')).join('')}</div>`, `<button class="btn btn-sm btn-ghost" type="button" aria-label="Add a panel to row 1" data-go="choose">${icon('plus')}Add</button>`)
    + actions(button('Add a row', { ico: 'plus', go: 'choose', kind: 'btn-ghost' }));
  const panel = (i, more = '') => group(`Panel ${'ab'[i]}`, `<p class="meta">figures/${ROW[i]}</p>${more}<div class="cd-two">${number('Share of the row', 1)}</div><div class="cd-actions">${small('Earlier', 'arrow-left', i === 0)}${small('Later', 'arrow-right', false)}${small('Remove', 'trash')}</div>`);
  const next = (to, label, off) => `<button class="btn btn-primary" type="button"${off ? ' disabled' : ` data-go="${to}"`}>${label}</button>`;
  const JOURNAL = 'The journal of the manuscript', TYPED = 'Sizes I type';
  const RULES = [['One column, mm', 90], ['One and a half, mm', 140], ['Two columns, mm', 190], ['Smallest resolution, dpi', 300], ['Smallest letter, pt', 7], ['Largest letter, pt', 12]];
  const width = (columns = true, mm = WIDTH) => group('Width', `<div class="cd-two">${number('Width, mm', mm)}</div>${columns ? actions(button('One column, 90 mm'), button('One and a half, 140 mm'), button('Two columns, 190 mm')) : ''}`);
  const against = (now, body) => group('Compare with', select('Sizes of the figure', [JOURNAL, TYPED], now) + body);
  const measured = (list) => group('What is measured', `<div class="fp-measured">${list.join('')}</div>`);
  const INSIDE = note('info', 'The letters inside panel b cannot be measured: they are dots of a picture.');
  const MEASURED = [note('ruler', '190 mm wide and 74.5 mm high. The columns are 90, 140 and 190 mm.'), note('type', 'Letters of the panels: 10 pt.'), note('type', 'Text inside panel a: 8.2 pt.'), note('image', 'Panel b: 328 dpi as printed. At least 300 is asked for.'), INSIDE];
  const OFF = [note('alert', '150 mm wide and 59.5 mm high. The columns are 90, 140 and 190 mm.', 'is-warn'), note('type', 'Letters of the panels: 10 pt.'), note('alert', 'Text inside panel a: 6.5 pt. At least 7 is asked for.', 'is-warn'), note('alert', 'Panel b: 209 dpi as printed. At least 300 is asked for.', 'is-warn'), INSIDE];
  const PLAIN = [note('ruler', '190 mm wide and 74.5 mm high.'), note('type', 'Letters of the panels: 10 pt.'), note('type', 'Text inside panel a: 8.2 pt.'), note('image', 'Panel b: 328 dpi as printed.'), INSIDE];
  const CAPTION = 'Fatigue life of the bonded joints. (a) Peak stress against cycles to failure for 46 coupons. (b) Fracture surface of coupon B2-07.';
  const ALT = 'Two panels. Left: a curve that falls as the cycles grow, with one circle for each coupon. Right: a photograph of a fracture surface.';
  const asking = (off = '') => actions(`<button class="btn btn-sm btn-ask" type="button" data-go="proposed"${off ? ' aria-disabled="true"' : ''}>${icon('sparkle')}Ask the agent to propose both</button>`) + note('info', off || 'It reads the code and the output recorded for these panels, and nothing else.');
  const captions = (caption = CAPTION, alt = ALT) => group('Words of the figure', words('Caption', caption, 5) + words('Alternative text', alt, 4, 'For a person who cannot see it.'));
  const resolution = (more = '') => group('Picture', `<div class="cd-two">${select('Resolution', ['300 dpi', '600 dpi', '1200 dpi'], '600 dpi')}</div><p class="meta">4488 × 1760 pixels</p>${more}`);

  function view({ step = 0, body, foot = '', stage = {}, empty = false, size = `${WIDTH} × 74.5 mm` }) {
    FilesDock('figure');
    const look = stage.look || '';
    $('#steps').innerHTML = STEPS.map(([name, go], i) => `<button type="button" aria-pressed="${i === step}" data-go="${go}"${empty && i > 0 ? ' disabled' : ''}>${name}</button>`).join('');
    $('#tools').innerHTML = `<button class="btn btn-sm btn-ghost btn-icon" type="button" aria-label="Undo" title="Undo (Ctrl+Z)">${icon('undo')}</button>${empty ? '' : `<button class="btn btn-sm btn-ghost btn-icon" type="button" aria-label="Smaller" title="Smaller (-)">${icon('minus-circle')}</button><button class="btn btn-sm btn-ghost" type="button" title="Fit the picture (0)">Fit</button><button class="btn btn-sm btn-ghost btn-icon" type="button" aria-label="Larger" title="Larger (+)">${icon('plus')}</button><div class="seg" role="group" aria-label="Look at the colours">${[['', 'As it is', 'panels'], ['is-grey', 'Without colour', 'without-colour'], ['is-red-green', 'Red-green colour blindness', 'red-green']].map(([kind, name, go]) => `<button type="button" aria-pressed="${kind === look}" data-go="${go}">${name}</button>`).join('')}</div>`}<span class="cd-where" aria-live="off">${empty || stage.missing ? '' : size}</span>`;
    $('#stage').innerHTML = empty ? EMPTY : page(stage) + '<svg class="fp-filter" aria-hidden="true"><filter id="fp-red-green" color-interpolation-filters="linearRGB"><feColorMatrix values="0.367 0.861 -0.228 0 0 0.280 0.673 0.047 0 0 -0.012 0.043 0.969 0 0 0 0 0 1 0"/></filter></svg>';
    $('#step').innerHTML = body; $('#foot').innerHTML = foot; $('#sb-pos').textContent = empty ? 'Figure, no panels' : 'Figure, 2 panels';
    $$('[data-go]').forEach((b) => b.addEventListener('click', () => { if (b.getAttribute('aria-disabled') !== 'true') location.hash = b.dataset.go; }));
  }
  const panels = (o = {}) => view({ body: rows(o.on || 0, o.mark) + panel(o.on || 0, o.more) + letters(), foot: next('sizes', 'Next: sizes'), stage: { on: o.on || 0, ...o.stage } });
  const sizes = (body, size, stage) => view({ step: 1, body, size, stage, foot: next('caption', 'Next: caption') });
  const caption = (body) => view({ step: 2, body, foot: next('picture', 'Next: picture') });
  const S = {
    panels: () => panels(),
    empty: () => view({ empty: true, body: letters(), foot: next('sizes', 'Next: sizes', true) }),
    changed: () => panels({ on: 1, mark: 'Changed', more: note('alert', 'This picture changed after you put it here.', 'is-warn') + actions(button('Take the new one', { ico: 'refresh', go: 'panels' })) }),
    missing: () => panels({ on: 1, mark: 'No picture', stage: { missing: true }, more: note('alert', 'This picture is not in the project any more.', 'is-warn') + actions(button('Choose another…', { go: 'choose' })) }),
    'left-out': () => panels({ more: note('alert', 'Some of this drawing cannot be printed, and is left out.', 'is-warn') }),
    choose: () => { S.panels(); ask({ title: 'Add a picture', body: `<div class="np-body"><div class="field">${icon('search')}<input class="input" type="search" aria-label="Search the files of the project" placeholder="Search the files of the project"></div><div class="np-choices np-pick" role="radiogroup" aria-label="Add a picture">${[['fractograph-b2-07.png', 'figures'], ['setup.png', 'figures'], ['sn-curve.svg', 'figures']].map(([name, where], i) => `<label class="np-choice"><input type="radio" name="np-pick"${i ? '' : ' checked'}><span><b>${name}</b><span class="meta">${where}</span></span></label>`).join('')}</div><p class="meta">PNG, JPEG or SVG. A PDF cannot be a panel: save it as SVG or PNG first.</p></div>`, actions: [{ label: 'Cancel' }, { label: 'Add', kind: 'btn-primary' }] }); $('.np-body .input').focus(); },
    'without-colour': () => panels({ stage: { look: 'is-grey' } }),
    'red-green': () => panels({ stage: { look: 'is-red-green' } }),
    sizes: () => sizes(width() + against(JOURNAL, '<p class="meta">Composite Structures, for main.tex</p>') + measured(MEASURED)),
    below: () => sizes(width(true, 150) + against(JOURNAL, '<p class="meta">Composite Structures, for main.tex</p>') + measured(OFF), '150 × 59.5 mm', { mm: 150 }),
    'no-rules': () => sizes(width(false) + against(JOURNAL, note('info', 'No journal with sizes for figures is chosen for main.tex.') + actions(button('Choose a journal…', { ico: 'list-checks' }))) + measured(PLAIN)),
    'not-measured': () => sizes(width() + against(JOURNAL, '<p class="meta">Composite Structures, for main.tex</p>') + measured([note('ruler', '190 mm wide. The columns are 90, 140 and 190 mm.'), ...MEASURED.slice(1, 3), note('alert', 'Panel b has no picture, so nothing of it is measured.', 'is-warn')]), '', { missing: true }),
    'no-manuscript': () => sizes(width(false) + against(JOURNAL, note('info', 'This project has no manuscript yet.')) + measured(PLAIN)),
    typed: () => sizes(width() + against(TYPED, `<div class="cd-two">${RULES.map(([name, size]) => number(name, size)).join('')}</div>`) + measured(MEASURED)),
    caption: () => caption(captions() + asking()),
    proposed: () => caption(`<section class="cd-suggest" aria-labelledby="su-h"><h2 id="su-h">${icon('sparkle')}What the agent proposes</h2><dl class="fx-facts"><dt>Caption</dt><dd class="fp-words">${CAPTION}</dd><dt>Alternative text</dt><dd class="fp-words">${ALT}</dd></dl>${note('info', '1 sentence was left out: it had a number that is not in what was recorded.')}${actions(button('Use it', { kind: 'btn-primary', go: 'caption' }), button('Not now', { go: 'caption' }))}</section>` + captions('', '')),
    'no-model': () => caption(captions() + asking('The agent needs a model. You can write both yourself, or <a href="settings-models.html">set up a model</a>.')),
    'no-runs': () => caption(captions() + asking('No run that made these pictures is recorded, so there is nothing to read.')),
    picture: () => view({ step: 3, body: resolution(), foot: '<button class="btn btn-primary" type="button" data-go="saved">Make the picture</button>' }),
    saved: () => view({ step: 3, body: resolution(`<div class="cd-group">${note('check', 'Saved as <b>figures/life-and-fracture.svg</b> and <b>figures/life-and-fracture.png</b>.', 'is-ok')}${actions(button('Open the picture', { ico: 'image' }), button('Put in the manuscript…', { ico: 'file-text' }))}</div>`), foot: '<button class="btn btn-primary" type="button" disabled>Make the picture</button>' }),
    'changed-by-hand': () => view({ step: 3, body: resolution(note('alert', 'figures/life-and-fracture.svg was changed by somebody after it was written, so it was left as it is.', 'is-warn')), foot: '<button class="btn btn-primary" type="button" data-go="saved">Write it over the changed picture</button>' }),
  };
  Files.side($('.sidepanel')); Files.tabs($('#tabs')); Files.dock($('.dock'), 'figure');
  Files.reveal('figures/life-and-fracture.kqfigure', 'columns');
  popup($('#more'), () => [Files.openIn('kqfigure'), { label: 'Open as', sub: [{ label: 'Figure', radio: true, checked: true }, { label: 'Text', radio: true, checked: false }] }, '-', { label: 'Copy path', key: 'Ctrl+Alt+C' }, { label: 'Show in the file manager' }, '-', askAgent(['Describe it', 'Find where it is used'])], 'More for this file');
  Files.states(S, () => { $$('.fx-ask').forEach((d) => d.remove()); Files.closeMenu(false); });
})();
