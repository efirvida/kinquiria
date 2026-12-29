/* What the application can download for a person: ONE row and ONE question for every such thing, used by Welcome and Settings.
     <li data-setup="pixi" data-state="missing"></li>
   States: missing, downloading, failed, mismatch, offline, ready (kept by the application), own (the person's own copy).
   Nothing is downloaded before the question is answered (ADR-0061 and ADR-0066, amendments of 2026-12-23).
   Address: #pixi=confirm, #pixi=downloading, #pixi=failed … shows one item in one state; items can be joined with &.
   Sample data: every size, version and percentage. */
(() => {
  /** The best first, by our test; the numbers are those of the application (`embedding-models.ts`). */
  const MODELS = [
    { name: 'EmbeddingGemma 300m', tag: 'Recommended', why: 'Finds best. The slowest to prepare a library.', found: 75, size: '218 MB', licence: 'Gemma Terms of Use' },
    { name: 'Multilingual E5 small', why: 'The lightest and the fastest. For an older computer or a very large library.', found: 62, size: '118 MB', licence: 'MIT' },
  ];
  const ITEMS = {
    pixi: { name: 'pixi', title: 'Environments', need: 'Notebooks and scripts need pixi, a free program that makes their environments.', ready: 'pixi 0.39 · in the application’s folder', own: 'pixi 0.39 · your own copy, never changed by the application',
      what: 'pixi makes the environments your notebooks and scripts run in: Python, R or Julia, with the packages you choose.', from: 'github.com', size: '30 MB', disk: '75 MB', without: 'Until then, notebooks open but cannot run.', after: 'If you install your own pixi later, the application uses yours.' },
    tectonic: { name: 'Tectonic', title: 'PDF of your manuscripts', need: 'Making a PDF needs LaTeX. Tectonic is a small one.', ready: 'Tectonic 0.15 · in the application’s folder', own: 'TeX Live 2025 · your own copy, never changed by the application',
      what: 'Tectonic turns a manuscript into a PDF. It fetches the LaTeX packages a document needs while it builds, so the first builds need the network.', from: 'github.com', size: '24 MB', disk: '62 MB', without: 'Until then, you can write but not make a PDF.', after: 'You can use a LaTeX of your own instead.' },
    tinytex: { name: 'TinyTeX', title: 'TinyTeX', need: 'A small TeX Live with latexmk and the packages most documents need.', ready: 'In the application’s folder',
      what: 'TinyTeX is a small TeX Live with latexmk and the packages most documents need.', from: 'github.com', size: '90 MB', disk: '250 MB', without: 'Until then, you can write but not make a PDF.' },
    ltex: { name: 'LTeX+', title: 'Grammar and spelling', need: 'LTeX+ checks your manuscripts as you write. It works without the network.', ready: 'LTeX+ 19 · works without the network',
      what: 'LTeX+ checks grammar and spelling on this computer. None of your text is sent anywhere. The download includes the Java it needs.', from: 'github.com', size: '190 MB', disk: '280 MB', without: 'Until then, manuscripts are not checked.' },
    word: { name: 'Pandoc', title: 'Word documents', need: 'Making a Word document needs Pandoc, a free program.', ready: 'Pandoc 3.15 · in the application’s folder',
      what: 'Pandoc turns a manuscript into a Word document. It runs on this computer; none of your text is sent anywhere.', from: 'github.com', size: '19 MB', disk: '64 MB', without: 'Until then, a manuscript cannot be exported to Word.' },
    memory: { name: 'Engram', title: 'Memory of the agent', need: 'To remember what you told it in earlier sessions, the agent needs Engram, a small free program.', ready: 'Engram 3.9.0 · in the application’s folder',
      what: 'Engram keeps short reminders of what you tell the agent: what you prefer, what you decided and what did not work. Each project has its own. They stay on this computer.', from: 'github.com', size: '9 MB', disk: '23 MB', without: 'Until then, the agent begins each session without them.', after: 'What it remembers stays if you take Engram away.' },
    meaning: { name: 'the search model', title: 'Search by meaning', need: 'Finds passages that say the same in other words, or in another language. Without it, search matches words only.', ready: 'All 2,351 passages are prepared',
      what: 'The model finds passages that say the same thing in other words, and across languages. It runs on this computer; no text leaves it. Your library is prepared while you work.', from: 'huggingface.co', size: '218 MB', choices: MODELS, without: 'Until then, search matches words only.' },
    lean: { name: 'Lean', title: 'Proofs', need: 'Checking a derivation needs Lean and Mathlib, its library of mathematics.', ready: 'Lean 4.37.1 with Mathlib · in the application’s folder', own: 'Lean 4.37.1 · your own copy, never changed by the application',
      what: 'Lean checks a derivation step by step, from the hypotheses you write to the conclusion. It says nothing about whether the hypotheses hold for your data.', from: 'github.com and the store of Mathlib', size: '1.1 GB', disk: '10.3 GB', without: 'Until then, Lean files open as text.' },
    grobid: { name: 'GROBID', title: 'GROBID', need: 'Reads the reference list of a PDF best. Runs on this computer.', ready: 'Runs on this computer',
      what: 'GROBID reads a PDF into sections and references. It runs on this computer; nothing is uploaded.', from: 'github.com', size: '640 MB', disk: '1.4 GB', without: 'Until then, the built-in reader is used.' },
  };
  const icon = (n) => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const rows = [...document.querySelectorAll('[data-setup]')];
  if (!rows.length) return;

  const scrim = document.createElement('div');
  scrim.className = 'scrim'; scrim.hidden = true;
  document.body.append(scrim);
  const ask = SharedUI.modal({ root: scrim });
  const timers = {};

  const bar = (it, done) => `<div class="tool-prog"><span class="progress" role="progressbar" aria-label="Download of ${it.name}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${done}"><span style="width:${done}%"></span></span><span class="tnum">${done} %</span></div>`;
  const TEXT = {
    missing: (it) => it.need,
    downloading: (it, done) => done === 100 ? 'All of it is here, and it is being unpacked. You can go on working.' : `Downloading from ${it.from}. You can go on working.`,
    failed: (it) => `The connection to ${it.from} closed. Nothing was installed. ${it.without}`,
    mismatch: (it) => `The file is not the one expected, so it was deleted. ${it.without}`,
    offline: (it) => `There is no network, so ${it.name} cannot be downloaded now. ${it.without}`,
    ready: (it) => it.ready, own: (it) => it.own,
  };
  const HEAD = { failed: ['alert', 'Not downloaded'], mismatch: ['alert', 'Not installed'], offline: ['link-off', 'No network'] };
  function draw(row, state, done = 42) {
    const id = row.dataset.setup, it = ITEMS[id];
    row.dataset.state = state;
    const ready = state === 'ready' || state === 'own', bad = HEAD[state];
    row.innerHTML = `<div class="grow"><p class="row-title">${(ready && row.dataset.readyTitle) || row.dataset.title || it.title}</p>
      ${bad ? `<p class="st st-sm ${state === 'offline' ? 'is-off' : 'is-error'}" role="alert">${icon(bad[0])}${bad[1]}</p>` : ''}
      <p class="meta">${(ready && row.dataset.ready) || (state === 'missing' && row.dataset.need) || TEXT[state](it, done)}</p>${state === 'downloading' ? bar(it, done) : ''}</div>
      <div class="acts">${
        state === 'missing' ? `<button class="btn btn-sm" type="button" data-ask aria-label="Download ${it.name}…">${icon('download')}Download…</button>`
        : state === 'downloading' ? `<button class="btn btn-sm" type="button" data-cancel aria-label="Cancel the download of ${it.name}">Cancel</button>`
        : bad ? `<button class="btn btn-sm" type="button" data-again>${icon('refresh')}Try again</button>`
        : `<span class="st is-on">${icon('check-circle')}Ready</span>`}
        ${'later' in row.dataset && state === 'missing' ? '<button class="btn btn-ghost btn-sm" type="button" data-later>Not now</button>' : ''}
        ${state === 'ready' && !('later' in row.dataset) ? `<button class="btn btn-ghost btn-sm" type="button" data-remove aria-label="Remove ${it.name}">Remove</button>` : ''}</div>`;
    row.dispatchEvent(new CustomEvent('setup', { bubbles: true, detail: { id, state, ready } }));
  }
  function start(row) {
    let n = 0; clearInterval(timers[row.dataset.setup]); draw(row, 'downloading', 0);
    row.querySelector('button').focus();
    timers[row.dataset.setup] = setInterval(() => { n += 5; if (n > 115) { clearInterval(timers[row.dataset.setup]); draw(row, 'ready'); return; } if (n > 100) return;
      if (n === 100) row.querySelector('.meta').textContent = TEXT.downloading(null, 100);
      row.querySelector('.progress').setAttribute('aria-valuenow', n); row.querySelector('.progress > span').style.width = n + '%'; row.querySelector('.tnum').textContent = n + ' %'; }, 200);
  }
  function confirm(row, from) {
    const it = ITEMS[row.dataset.setup];
    scrim.innerHTML = `<section class="dialog is-modal set-dialog" role="dialog" aria-modal="true" aria-labelledby="ask-title" aria-describedby="ask-what">
      <button class="btn btn-ghost btn-icon btn-sm dialog-close" type="button" aria-label="Close" title="Close">${icon('x')}</button>
      <h2 class="dialog-title" id="ask-title">Download ${it.name}?</h2>
      <p class="dlg-text" id="ask-what">${it.what}</p>
      ${it.choices ? `<div class="choices" role="radiogroup" aria-label="Which model"><p class="meta">The best first. Our test: 260 questions about 50 papers, and whether the answer was among the first five passages found.</p>${it.choices.map((c, i) => `<label class="choice"><input type="radio" name="setup-choice" data-size="${c.size}"${i ? '' : ' checked'}><span><b>${c.name}</b>${c.tag ? `<span class="tag">${c.tag}</span>` : ''}<span class="meta">${c.why}</span><span class="meta">${c.found} of 100 answers found · ${c.size} · ${c.licence}</span></span></label>`).join('')}</div>` : ''}
      <dl class="ask-facts"><div><dt>From</dt><dd>${it.from}</dd></div><div><dt>Download</dt><dd data-size-of>about ${it.size}</dd></div>${it.disk ? `<div><dt>On disk</dt><dd>about ${it.disk}</dd></div>` : ''}</dl>
      <p class="meta">It is kept in the application’s own folder, needs no administrator rights, and is checked before it is used. You can remove it in Settings. ${it.after || ''}</p>
      <div class="dialog-actions"><button class="btn" type="button" data-no>Not now</button><button class="btn btn-primary" type="button" data-yes>${icon('download')}Download</button></div></section>`;
    ask.open(scrim.querySelector('[data-yes]'), from);
    scrim.querySelectorAll('[data-no], .dialog-close').forEach((b) => b.addEventListener('click', ask.close));
    scrim.querySelectorAll('[data-size]').forEach((r) => r.addEventListener('change', () => { scrim.querySelector('[data-size-of]').textContent = 'about ' + r.dataset.size; }));
    scrim.querySelector('[data-yes]').addEventListener('click', () => { ask.close(); start(row); });
  }
  document.addEventListener('click', (e) => {
    const row = e.target.closest('[data-setup]');
    if (!row) return;
    if (e.target.closest('[data-ask]')) confirm(row, e.target.closest('button'));
    else if (e.target.closest('[data-again]')) start(row);
    else if (e.target.closest('[data-cancel], [data-remove]')) { clearInterval(timers[row.dataset.setup]); draw(row, 'missing'); row.querySelector('button').focus(); }
  });
  function route() {
    const wanted = {};
    decodeURIComponent(location.hash.slice(1)).split('&').forEach((p) => { const [k, v] = p.split('='); if (v) wanted[k === 'g' ? 'ltex' : k] = v === 'none' ? 'missing' : v; });
    rows.forEach((row) => {
      const w = wanted[row.dataset.setup];
      draw(row, w === 'confirm' ? 'missing' : w || row.dataset.state || 'missing');
      if (w === 'confirm') confirm(row, row.querySelector('[data-ask]'));
      if (w) row.scrollIntoView({ block: 'center' });
    });
  }
  addEventListener('hashchange', route);
  route();
  window.SetupItems = { draw };
})();
