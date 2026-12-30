/* The assistant of the first start (ADR-0090): one subject on each step, over Welcome. Its rows and its questions are those of setup-items.js.
   Address: #first&setup (the agent) · #first&setup-pdf (no LaTeX) · #setup-pdf-own (a LaTeX that lacks Biber, beside Tectonic) · #setup-pdf-both (both, to choose) ·
   #first&setup-notebooks · #first&setup-isolation · #first&setup-optional · #setup-done. With &on=windows, &on=macos or &on=other the system is another one. */
(() => {
  const icon = (n, c = 'i') => `<svg class="${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const hash = decodeURIComponent(location.hash.slice(1)).split('&');
  const on = (hash.find((h) => h.startsWith('on=')) || 'on=fedora').slice(3);
  const SYSTEMS = {
    fedora: { name: 'Fedora Linux 44', latex: 'sudo dnf install texlive-scheme-medium latexmk biber', biber: 'sudo dnf install biber', isolation: 'sudo dnf install bubblewrap socat ripgrep' },
    macos: { name: 'macOS', latex: 'brew install --cask mactex-no-gui', biber: 'sudo tlmgr install biber' },
    windows: { name: 'Windows', latex: 'winget install MiKTeX.MiKTeX' },
    other: { name: 'NixOS', isolation: '' },
  };
  const system = SYSTEMS[on], linux = 'isolation' in system;
  /* One line to copy, and where to run it. */
  const command = (line) => `<div class="command"><code class="mono">${line}</code><button class="btn btn-sm" type="button" data-copy>${icon('copy')}Copy</button></div>`;
  const row = (id, state, title) => `<li class="step-row" data-setup="${id}" data-state="${state}"${title ? ` data-title="${title}"` : ''}></li>`;
  const plain = (title, text, acts = '', extra = '') => `<li class="step-row"><div class="grow"><p class="row-title">${title}</p><p class="meta">${text}</p>${extra}</div>${acts ? `<div class="acts">${acts}</div>` : ''}</li>`;
  const ready = `<span class="st is-on">${icon('check-circle')}Ready</span>`;
  const again = `<button class="btn btn-sm" type="button">${icon('refresh')}Look again</button>`;
  const own = hash.includes('setup-pdf-own') || hash.includes('setup-pdf-both') || hash.includes('setup-done');
  const both = hash.includes('setup-pdf-both');

  const latexHow = system.latex
    ? `<details class="is-folded" id="own-latex"><summary>${icon('chevron-right', 'i twisty')}<span class="label">Install a complete LaTeX instead</span></summary><p class="meta">Needed for minted and other special packages. It takes several GB. Run this in a terminal and come back:</p>${command(system.latex)}</details>`
    : `<details class="is-folded" id="own-latex"><summary>${icon('chevron-right', 'i twisty')}<span class="label">Install a complete LaTeX instead</span></summary><p class="meta">Needed for minted and other special packages. Install TeX Live, latexmk and Biber as your system does it, and come back.</p></details>`;
  const STEPS = [
    { id: 'agent', label: 'The agent', title: 'Connect the agent', text: 'It reads, searches and writes with you. It needs a model provider, with a key or your account. Without it, everything you do by hand works.',
      body: () => `<ul class="setup-steps">${hash.includes('setup-done') ? plain('Model provider', 'Anthropic, signed in with your account.', ready) : plain('Model provider', 'None is connected.', '<a class="btn btn-sm" href="settings-models.html?project=none#none&amp;connect">Connect…</a>')}</ul>` },
    { id: 'pdf', label: 'PDF of your manuscripts', title: 'Make PDFs of your manuscripts', text: 'Manuscripts are written in LaTeX. Without it you can write, but not make a PDF.',
      body: () => both || own
        ? `${both ? `<fieldset class="choices"><legend class="sr-only">LaTeX to use</legend>
          <label class="choice"><input type="radio" name="latex" checked><span><b>TeX Live 2026</b><span class="meta">Your own copy, at /usr/bin. The application never changes it.</span></span></label>
          <label class="choice"><input type="radio" name="latex"><span><b>Tectonic 0.17</b><span class="meta">In the application’s folder. It fetches the packages a document needs while it builds.</span></span></label></fieldset>`
          : `<ul class="setup-steps">${plain('LaTeX: TeX Live 2026', 'Your own copy, at /usr/bin. The application never changes it.', ready)}${row('tectonic', 'missing', 'Tectonic')}</ul>`}
          <div class="lacks"><p class="warn-line">${icon('alert')}<span>Biber is missing, so documents that use biblatex cannot be built with TeX Live 2026.</span></p>${system.biber ? `<p class="meta">To install it, run this in a terminal and come back:</p>${command(system.biber)}` : ''}${again}</div>`
        : `<ul class="setup-steps">${row('tectonic', 'missing', 'Tectonic')}</ul>${latexHow}` },
    { id: 'notebooks', label: 'Notebooks and scripts', title: 'Run notebooks and scripts', text: 'Python, R or Julia, each project with its own packages. Without it, notebooks open but cannot run.',
      body: () => `<ul class="setup-steps">${row('pixi', hash.includes('setup-done') ? 'own' : 'missing')}</ul>` },
    ...(linux ? [{ id: 'isolation', label: 'Isolation', title: 'Let the agent’s commands run isolated', text: 'The agent runs its commands where they can touch only your project. Without it, the agent does not run commands. Everything else works.',
      body: () => (isolated ? `<ul class="setup-steps">${plain('Isolation', 'The agent’s commands run isolated.', ready)}</ul>` : `<ul class="setup-steps">${plain('Isolation', 'The application needs three small programs of your system: bubblewrap, socat and ripgrep.', again)}</ul>${system.isolation ? `<p class="meta">Run this in a terminal and come back:</p>${command(system.isolation)}` : ''}`) }] : []),
    { id: 'optional', label: 'Optional', title: 'Add these when you want them', text: 'They work on this computer, without the network. You can also add them later.', body: () => `<ul class="setup-steps">${row('ltex', 'missing')}${row('meaning', 'missing')}${row('memory', 'missing')}</ul>` },
  ];
  const isolated = !hash.includes('setup-isolation');
  const DONE = hash.includes('setup-done') ? ['agent', 'pdf', 'notebooks', 'isolation'] : isolated && linux ? ['isolation'] : [];

  const scrim = document.createElement('div');
  scrim.className = 'scrim'; scrim.hidden = true;
  document.body.insertBefore(scrim, document.querySelector('.scrim'));
  const modal = SharedUI.modal({ root: scrim });
  let at = 0;
  function draw() {
    const step = STEPS[at], last = at === STEPS.length - 1;
    scrim.innerHTML = `<section class="dialog is-modal set-dialog setup-guide" role="dialog" aria-modal="true" aria-labelledby="guide-title">
      <button class="btn btn-ghost btn-icon btn-sm dialog-close" type="button" aria-label="Close" title="Close">${icon('x')}</button>
      <div><h2 class="dialog-title" id="guide-title">Set up this computer</h2><p class="meta">${system.name}. Nothing here is compulsory, and you can come back later.</p></div>
      <div class="guide-cols">
        <nav aria-label="Steps"><ol>${STEPS.map((s, i) => `<li><button type="button" class="guide-step"${i === at ? ' aria-current="step"' : ''} data-step="${i}">${DONE.includes(s.id) ? icon('check-circle') : `<span class="guide-n" aria-hidden="true">${i + 1}</span>`}<span>${s.label}</span>${DONE.includes(s.id) ? '<span class="sr-only">Ready</span>' : ''}</button></li>`).join('')}</ol></nav>
        <div class="guide-body"><h3>${step.title}</h3><p class="dlg-text">${step.text}</p>${step.body()}</div>
      </div>
      <div class="dialog-actions">${at > 0 ? '<button class="btn btn-ghost" type="button" data-step="' + (at - 1) + '">Back</button>' : ''}<button class="btn btn-primary" type="button" ${last ? 'data-end' : `data-step="${at + 1}"`}>${last ? 'Done' : 'Next'}</button></div></section>`;
    scrim.querySelectorAll('[data-setup]').forEach((r) => SetupItems.draw(r, r.dataset.state));
  }
  function open(id, from) { at = Math.max(0, STEPS.findIndex((s) => s.id === id)); draw(); modal.open(scrim.querySelector('.dialog-actions .btn-primary'), from); }
  scrim.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.step) { at = Number(b.dataset.step); draw(); scrim.querySelector('.dialog-actions .btn-primary').focus(); }
    else if ('end' in b.dataset || b.classList.contains('dialog-close')) modal.close();
    else if ('copy' in b.dataset) { navigator.clipboard?.writeText(b.previousElementSibling.textContent); b.innerHTML = `${icon('check')}Copied`; }
  });
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-guide]'); if (b) open('agent', b); });
  const wanted = hash.find((h) => /^setup(-|$)/.test(h));
  if (wanted) open({ setup: 'agent', 'setup-done': 'pdf', 'setup-pdf-own': 'pdf', 'setup-pdf-both': 'pdf' }[wanted] || wanted.slice(6));
})();
