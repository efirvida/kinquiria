/* files-lean.html: a Lean file with its goals (ADR-0085). Sample data; the states are listed at the top of the page. */
(() => {
  const { icon, esc, popup, context, say, askAgent } = Files;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const HEAD = `import Mathlib

open Finset

/-- Basquin: cycles to failure at a stress amplitude σ. -/
noncomputable def life (C m σ : ℝ) : ℝ := C / σ ^ m

/-- Miner: the damage of n i cycles at each σ i. -/
noncomputable def damage (s : Finset ℕ) (n σ : ℕ → ℝ) (C m : ℝ) : ℝ :=
  ∑ i ∈ s, n i / life C m (σ i)

/-- The m-th power mean of the stresses. -/
noncomputable def eqStress (s : Finset ℕ) (n σ : ℕ → ℝ) (m : ℝ) : ℝ :=
  ((∑ i ∈ s, n i * σ i ^ m) / ∑ i ∈ s, n i) ^ (1 / m)

theorem mean_nonneg (s : Finset ℕ) (n σ : ℕ → ℝ) (m : ℝ)
    (hn : ∀ i ∈ s, 0 ≤ n i) (hσ : ∀ i ∈ s, 0 ≤ σ i) (hN : 0 < ∑ i ∈ s, n i) :
    0 ≤ (∑ i ∈ s, n i * σ i ^ m) / ∑ i ∈ s, n i := by
  exact div_nonneg (sum_nonneg fun i hi => mul_nonneg (hn i hi) (Real.rpow_nonneg (hσ i hi) m)) hN.le

/-- All the cycles at the equivalent stress do the damage of the spectrum. -/
theorem damage_eqStress (s : Finset ℕ) (n σ : ℕ → ℝ) (C m : ℝ)
    (hC : 0 < C) (hm : 0 < m) (hn : ∀ i ∈ s, 0 ≤ n i) (hσ : ∀ i ∈ s, 0 ≤ σ i)
    (hN : 0 < ∑ i ∈ s, n i) :
    (∑ i ∈ s, n i) / life C m (eqStress s n σ m) = damage s n σ C m := by
`;
  const REST = { open: '  have h0 := mean_nonneg s n σ m hn hσ hN\n  unfold damage life\n  rw [pow_eqStress h1 hm]\n', gap: '  have h0 := mean_nonneg s n σ m hn hσ hN\n  sorry\n', done: '  have h0 := mean_nonneg s n σ m hn hσ hN\n  unfold damage life\n  rw [pow_eqStress h0 hm]\n  simp_rw [div_div_eq_mul_div]\n  rw [← sum_div]\n  field_simp\n' };
  const GOAL = ['m C : ℝ', 'hC : 0 < C', 'hm : 0 < m', 'h0 : 0 ≤ (∑ i ∈ s, n i * σ i ^ m) / ∑ i ∈ s, n i'];
  const TARGET = '(∑ i ∈ s, n i) / (C / eqStress s n σ m ^ m) = ∑ i ∈ s, n i / (C / σ i ^ m)';
  const MARK = { proved: ['check-circle', 'Proved', 'is-on'], gap: ['alert', 'Has a gap', 'is-error'], rests: ['alert', 'Rests on a gap', 'is-error'], error: ['alert', 'Not proved', 'is-error'], assumes: ['alert', 'Rests on an assumption', 'is-error'], changed: ['refresh', 'Changed since it was checked', 'is-off'], none: ['circle-dashed', 'Not checked', 'is-off'] };
  const WHY = { gap: 'A line says “sorry”: this step is left without a proof.', rests: 'It uses mean_nonneg, which has a gap.', assumes: 'The file takes endurance as true, without a proof.', error: 'Lean does not accept line 28.' };
  Files.side($('.sidepanel')); Files.tabs($('#tabs'));
  $('#page-title').textContent = 'proofs/fatigue.lean'; $('#md-mode').hidden = true; FileIcons.retab($('#tab-open'), 'fatigue.lean');
  const dirty = (on) => { $('#save').hidden = !on; const d = $('#tab-open .mod-dot'); if (d) d.hidden = !on; };
  $('#save').addEventListener('click', () => { dirty(false); say('Saved'); });

  function editor(kind, cur, mark) {
    const lines = (HEAD + REST[kind]).split('\n');
    $('#doc').className = 'md-split is-one';
    $('#doc').innerHTML = `<div class="ed-scroll"><div class="code ed" role="textbox" aria-multiline="true" aria-label="fatigue.lean" tabindex="0" id="code">${lines.map((l, i) => `<div class="code-line${i + 1 === cur ? ' is-cur' : ''}"><span class="ln">${i + 1}</span><span class="lc">${mark && mark[0] === i + 1 ? esc(l).replace(esc(mark[1]), `<span class="${mark[2]}">${esc(mark[1])}</span>`) : esc(l)}${i + 1 === cur ? '<span class="caret"></span>' : ''}</span></div>`).join('')}</div></div>`;
    $('#sb-pos').textContent = `Ln ${cur}, Col 7 · Lean`;
  }
  const head = (title, act = '') => `<div class="ln-head"><h2 class="ref-label grow">${title}</h2>${act}</div>`;
  const goals = (cur, body) => `<section class="ln-sec" aria-label="Goals">${head(`To prove at line ${cur}`)}${body}</section>`;
  const still = `<pre class="ln-goal" role="group" tabindex="0" aria-label="Goal">${GOAL.map(esc).join('\n')}\n<b>⊢ ${esc(TARGET)}</b></pre>`;
  const said = (text) => `<section class="ln-sec" aria-label="What Lean says">${head('What Lean says')}<pre class="ln-goal">${esc(text)}</pre></section>`;
  function theorems(states, when, stop) {
    return `<section class="ln-sec" aria-label="Theorems of this file">${head('Theorems of this file', `<button class="btn btn-sm" type="button" id="check">${stop ? 'Stop' : 'Check'}</button>`)}
      <ul class="ln-list">${Object.entries(states).map(([name, s]) => `<li><div class="ln-top"><span class="mono grow">${name}</span>${s === 'proved' ? `<button class="btn btn-ghost btn-icon btn-sm" type="button" data-more aria-haspopup="menu" aria-label="More about ${name}" title="More">${icon('more')}</button>` : ''}</div><span class="st st-sm ${MARK[s][2]}">${icon(MARK[s][0])}${MARK[s][1]}</span>${WHY[s] ? `<p class="meta">${WHY[s]}</p>` : ''}</li>`).join('')}</ul>
      <p class="meta">${when}</p></section>`;
  }
  const CHECKED = 'Checked today at 09:41 with Lean 4.37.1 and Mathlib 4.37.1. It rests on nothing but the usual axioms of Lean.';
  const NOT = 'Check builds the whole file and says what each theorem rests on.';
  const menu = () => $$('[data-more]').forEach((b) => popup(b, () => [{ label: 'Use it in a claim…', icon: 'target', run: () => { location.href = 'ledger.html#new-proof'; } }, '-', { label: 'Copy its name', icon: 'copy' }]));
  function show(kind, cur, mark, dock) { editor(kind, cur, mark); $('#goals').innerHTML = dock; menu(); const c = $('#check'); if (c) c.addEventListener('click', () => { location.hash = c.textContent === 'Stop' ? 'proved' : 'checking'; }); FilesDock('goals'); }
  popup($('#sb-pos'), () => [{ label: 'Go to line…', key: 'Ctrl+G' }, '-', { label: 'Language', sub: [{ label: 'Lean', checked: true }, { label: 'Plain text' }] }]);
  Files.dock($('.dock'), 'goals');
  $('#details').innerHTML = '<p class="fx-title">fatigue.lean</p><dl class="fx-facts"><dt>Place</dt><dd>proofs/fatigue.lean</dd><dt>Size</dt><dd>1.4 kB</dd><dt>Lean</dt><dd>4.37.1, with Mathlib 4.37.1</dd><dt>Changed</dt><dd>today, 09:38</dd></dl>';
  Files.reveal('proofs/fatigue.lean', 'file-text');
  context($('#doc'), () => ({ label: 'Text', rows: [{ label: 'Cut', key: 'Ctrl+X' }, { label: 'Copy', key: 'Ctrl+C' }, { label: 'Paste', key: 'Ctrl+V' }, '-', { label: 'Go to where it is defined', key: 'F12' }, { label: 'Find and replace', key: 'Ctrl+F' }, { label: 'Change every one like this', key: 'Ctrl+F2' }, '-', askAgent(['Finish this proof', 'Explain this step', 'Say what the theorem states, in words'])] }));
  popup($('#more'), () => [{ label: 'Find and replace', key: 'Ctrl+F' }, { label: 'Wrap long lines', key: 'Alt+Z', checked: false }]);

  const BOTH = (a, b) => ({ mean_nonneg: a, damage_eqStress: b });
  Files.states({
    goals: () => { dirty(true); show('open', 28, [28, 'pow_eqStress h1', 'ln-err'], goals(28, still) + said('unknown identifier ‘h1’') + theorems(BOTH('proved', 'error'), NOT)); },
    proved: () => show('done', 31, null, goals(31, '<p class="meta">Nothing left: this proof is complete.</p>') + theorems(BOTH('proved', 'proved'), CHECKED)),
    gap: () => show('gap', 27, [27, 'sorry', 'ln-warn'], goals(27, still) + theorems(BOTH('proved', 'gap'), CHECKED.split(' It rests')[0])),
    rests: () => show('done', 31, null, goals(31, '<p class="meta">Nothing left: this proof is complete.</p>') + theorems(BOTH('gap', 'rests'), CHECKED.split(' It rests')[0])),
    changed: () => { dirty(true); show('done', 28, null, goals(28, still) + theorems(BOTH('proved', 'changed'), 'Checked today at 09:41, before the last change.')); },
    reading: () => show('done', 24, null, '<p class="fx-empty" role="status">Lean is reading the file. The first time takes some seconds.</p>'),
    // The caret is in a definition; the caret is after a step that was left with a “sorry”; nothing is declared yet.
    outside: () => show('done', 6, null, goals(6, '<p class="meta">The cursor is not in a proof. Put it inside one, and here is what is left to prove.</p>') + theorems(BOTH('proved', 'proved'), CHECKED)),
    'after-gap': () => show('gap', 28, null, goals(28, '<p class="meta">Nothing left to prove here.</p>') + theorems(BOTH('proved', 'gap'), CHECKED.split(' It rests')[0])),
    empty: () => show('done', 1, null, goals(1, '<p class="meta">The cursor is not in a proof. Put it inside one, and here is what is left to prove.</p>') + theorems({}, 'This file has no theorems yet.')),
    // A theorem on an axiom of the file; a file Lean did not accept when it was checked; one its kernel refuses; a check that did not end.
    assumes: () => show('done', 31, null, goals(31, '<p class="meta">Nothing left: this proof is complete.</p>') + theorems(BOTH('proved', 'assumes'), CHECKED.split(' It rests')[0])),
    refused: () => show('done', 31, null, goals(31, '<p class="meta">Nothing left: this proof is complete.</p>') + theorems(BOTH('none', 'none'), 'Checked today at 09:41: the kernel of Lean refuses what this file builds, so nothing in it counts as proved.')),
    'check-failed': () => show('done', 31, null, goals(31, '<p class="meta">Nothing left: this proof is complete.</p>') + theorems(BOTH('none', 'none'), 'The check of today at 09:41 did not end. It needed more memory than this computer can give it.')),
    // Lean runs what is written in a file to read it: it asks once in each project. And Lean that stopped.
    ask: () => { show('done', 1, null, '<section class="ln-sec" aria-label="Lean"><p class="meta">To read this file, Lean runs what is written in it, as a notebook does. Do it only with files you trust.</p><p class="ln-act"><button class="btn btn-sm" type="button" id="allow">Read the files of this project</button></p></section>'); $('#allow').addEventListener('click', () => { location.hash = 'reading'; }); },
    stopped: () => { show('done', 1, null, '<section class="ln-sec" aria-label="Lean"><p class="meta" role="status">Lean ended by itself while it read this file. It may need more memory.</p><p class="ln-act"><button class="btn btn-sm" type="button" id="again">Try again</button></p></section>'); $('#again').addEventListener('click', () => { location.hash = 'reading'; }); },
    // The pointer rests on a name: what Lean knows of it, and what it says is wrong there.
    hover: () => { show('open', 28, [28, 'pow_eqStress h1', 'ln-err'], goals(28, still) + said('unknown identifier ‘h1’') + theorems(BOTH('proved', 'error'), NOT)); const at = $('.ln-err').getBoundingClientRect(); const tip = document.createElement('div'); tip.className = 'cm-tooltip cm-tooltip-hover ln-tip'; tip.setAttribute('role', 'tooltip'); tip.innerHTML = '<p>unknown identifier ‘h1’</p><pre>pow_eqStress (h : 0 ≤ mean) (hm : 0 &lt; m) : eqStress s n σ m ^ m = mean</pre><p class="meta">The equivalent stress to the m-th power is the mean.</p>'; document.body.append(tip); tip.style.left = `${at.left}px`; tip.style.top = `${at.top - tip.offsetHeight - 2}px`; },
    checking: () => show('done', 31, null, goals(31, '<p class="meta">Nothing left: this proof is complete.</p>') + theorems(BOTH('none', 'none'), 'Lean checks the file…', true)),
    missing: () => { show('done', 1, null, ''); $('#lean-setup').hidden = false; },
    'theorem-menu': () => { show('done', 31, null, goals(31, '<p class="meta">Nothing left: this proof is complete.</p>') + theorems(BOTH('proved', 'proved'), CHECKED)); $$('[data-more]')[1].click(); },
    details: () => FilesDock('details'), agent: () => FilesDock('agent'),
  }, () => { $('#lean-setup').hidden = true; Files.closeMenu(false); $('.ln-tip')?.remove(); dirty(false); if (!location.hash.slice(1)) { location.hash = 'goals'; } else show('done', 31, null, goals(31, '<p class="meta">Nothing left: this proof is complete.</p>') + theorems(BOTH('proved', 'proved'), CHECKED)); });
})();
