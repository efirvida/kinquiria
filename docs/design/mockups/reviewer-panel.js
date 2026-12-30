/* The reviewer panel (ADR-0079): several specialists read one subject, as for a journal; the person answers; judges weigh what stays disputed.
   One page, one moment at a time: #answer (the default), #new, #checking, #running, #outcome. Sample data: every name, figure and cost. */
(() => {
  const icon = AgentUI.icon, $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const small = (id) => icon(id).replace('class="i"', 'class="i i-sm twisty"');
  const quote = (text, where) => `<blockquote class="quote">“${text}”</blockquote><p class="meta"><a href="files-manuscript.html">${where}</a></p>`;
  const PANEL = [
    ['Fatigue of adhesives', 'Damage, load spectra, life of bonded joints', 'Claude Opus 5.5'],
    ['Experimental method', 'Specimens, batches, controls, repetition', 'Qwen 3.6'],
    ['Statistics of life data', 'Scatter, intervals, tests that did not fail', 'Claude Sonnet 5.5'],
    ['Numerical modelling', 'Assumptions, convergence, comparison with tests', 'Qwen 3.6'],
    ['A neighbouring field: polymers', 'Questions what the others take for granted', 'Claude Opus 5.5'],
  ];
  const MAJOR = [
    { title: 'Batch and resin lot change together', by: 'Experimental method and Statistics of life data', quote: ['B3 was cast with resin lot R-4502.', 'sections/methods.tex, line 9'],
      said: [['Experimental method', 'The gain could come from the resin and not from the geometry.', 'A comparison inside one lot, or a sentence that says it cannot be separated.'], ['Statistics of life data', 'The resin lot is not in the model, so its effect is counted as the effect of the geometry.', 'The lot as a factor of the fit.']],
      answer: 'Within lot R-4417 alone the gain is 27 % (12 joints). Added to the results as a second row of Table 4.', settled: ['Resolved', 'Both reviewers accept the comparison inside one lot.'] },
    { title: 'The 30 % has no interval', by: 'Statistics', quote: ['fatigue life exceeds the baseline by 30 %', 'sections/results.tex, line 27'],
      why: 'With 18 joints and this scatter the gain could be small.', need: 'An interval for the ratio of the lives.',
      answer: 'Added: 30 %, with a 95 % interval from 11 % to 52 %. The calculation is in analysis/life_ratio.py.', settled: ['Changed their mind', '“The interval leaves out zero. I withdraw the concern.”'] },
    { title: 'Two load blocks were left out and the text does not say so', by: 'Fatigue of adhesives', quote: ['except for the two highest load blocks, which were excluded', 'Moreau 2017, page 5'],
      why: 'With them the factor is 3.4, not 2.', need: 'Say it and give the reason, or put them back.', answer: '', settled: ['Resolved', 'The text now says it, with both figures.'] },
    { title: 'The specimens may have warmed up', by: 'A neighbouring field: polymers', quote: ['tested at 10 Hz', 'sections/methods.tex, line 14'],
      why: 'At this frequency an epoxy can heat itself, which changes its life. No temperature is reported.', need: 'A temperature record, or a test at a lower frequency.', answer: '', settled: null },
  ];
  const MINOR = ['Name the spectrum in the title or the abstract', 'Give the load ratio in the caption of Figure 3', 'Say how many tests ended without failure', 'Use one symbol for the stress amplitude', 'Cite the standard for the counting method'];
  const EVIDENCE = [
    ['s-supported', 'The fit was run again', 'Same values, 0.4 s'], ['s-supported', 'Compared with a known case', 'Table 3 of Okonkwo 2019, within 1 %'],
    ['s-supported', 'Units and numbers agree', '14 numbers in the text, 14 in the results'], ['s-refuted', 'One quotation was not found', 'Suresh 1998, page 135'],
  ];
  const evidence = (open) => `<details class="ref-fold"${open ? ' open' : ''}><summary>${small('chevron-right')}<span class="label">Checked before anyone gave an opinion</span><span class="meta">3 passed, 1 failed</span></summary>
    <ul class="rp-list" aria-label="Checks">${EVIDENCE.map(([dot, what, how]) => `<li><span class="dot ${dot}"></span><span class="grow">${what}<span class="meta">${how}</span></span><span>${dot === 's-supported' ? 'Passed' : 'Failed'}</span></li>`).join('')}</ul></details>`;
  const REPORT = '<p><b>What is claimed.</b> A stepped overlap lengthens the life of the joint by 30 % under a block spectrum.</p><p><b>Can the design answer it?</b> Partly. Geometry and resin lot change at the same time.</p><p><b>Does the analysis support it?</b> The fit is sound and can be repeated.</p><p><b>Other explanations.</b> The resin; heating during the test.</p>';
  const reports = `<details class="ref-fold"><summary>${small('chevron-right')}<span class="label">The five reports</span><span class="meta">complete, one by one</span></summary>${PANEL.map(([name]) => `<details class="ref-fold rp-report"><summary>${small('chevron-right')}<span class="label">${name}</span></summary><div class="rp-text">${REPORT}</div></details>`).join('')}</details>`;
  const minor = `<details class="ref-fold"><summary>${small('chevron-right')}<span class="label">Minor concerns</span><span class="meta">5, no answer needed</span></summary><ul class="rp-list">${MINOR.map((m) => `<li><span class="grow">${m}</span></li>`).join('')}</ul></details>`;
  const about = `<details class="ref-fold"><summary>${small('chevron-right')}<span class="label">Details</span><span class="meta">models, versions, cost</span></summary><dl class="ab-dl"><dt>Subject</dt><dd>C-004, version 4, and its section of <code>results.tex</code>, frozen today at 10:02</dd><dt>Read by</dt><dd>${PANEL.map((p) => `${p[0]}: ${p[2]}`).join('<br>')}</dd><dt>Saw</dt><dd>The subject, its data, its code and 9 sources. Not the agent's reasons, and not the other reports.</dd><dt>Cost so far</dt><dd>about $6.10</dd></dl></details>`;
  const shared = `<p class="callout is-tight">${icon('info')}<span>Five reviewers from 2 families of models. They can share the same mistakes: when they agree it is not proof.</span></p>`;

  /* ---- 1. Set it up ---- */
  const LEVELS = [['Second look', 'One reviewer. It is one opinion.', 'about $0.30'], ['Review', 'Two reviewers on the same questions.', 'about $1'], ['Panel', 'Several specialists, your answer, and judges.', '$8 to $14, about 40 minutes']];
  $('#rp-new').innerHTML = `
    <div class="rp-block"><h2 class="rp-h">What is reviewed</h2>
      <p class="claim-statement">Fatigue life of the stepped joint exceeds the baseline by 30 %.</p><p class="meta">Claim C-004, with its data, its code and its sources. <button class="btn btn-ghost btn-sm" type="button">Change…</button></p>
      <p class="meta">Before anyone reads, this is run again in a copy of the project: analysis/fit_sn.py.</p>
      <p class="meta">Known case: none. <button class="btn btn-ghost btn-sm" type="button" aria-haspopup="menu" aria-expanded="false" title="A script or a notebook that repeats a case whose result is known, and stops with an error when it does not come out">Choose…</button></p></div>
    <div class="rp-block"><h2 class="rp-h" id="rp-level">How thoroughly</h2>
      <div class="rp-levels" role="radiogroup" aria-labelledby="rp-level">${LEVELS.map(([name, what, cost], i) => `<label class="choice"><input type="radio" name="rp-level" value="${i}"${i === 2 ? ' checked' : ''}><span><b>${name}</b><span class="meta">${what} ${cost[0].toUpperCase() + cost.slice(1)}.</span></span></label>`).join('')}</div></div>
    <div class="rp-block" id="rp-who"><h2 class="rp-h">Who reads it</h2><p class="meta">Suggested for this subject. Each one reads everything and writes a report, without seeing the others.</p>
      <ul class="rows card" aria-label="Reviewers" id="rp-people">${PANEL.map(([name, what, model]) => `<li><div class="grow"><p class="row-title">${name}</p><p class="meta">${what} · ${model}</p></div><div class="acts"><button class="btn btn-ghost btn-icon btn-sm" type="button" aria-label="Edit ${name}" title="Edit">${icon('pencil')}</button><button class="btn btn-ghost btn-icon btn-sm" type="button" data-out aria-label="Remove ${name}" title="Remove">${icon('x')}</button></div></li>`).join('')}</ul>
      <div class="msg-actions"><button class="btn btn-sm" type="button">${icon('plus')}Add a speciality…</button></div></div>
    ${shared}
    <div class="msg-actions rp-end"><button class="btn btn-primary" type="button" id="rp-start">Start the review</button><a class="btn" href="agent.html#review">Cancel</a></div>`;

  /* ---- 2. The checks that need no opinion, while a calculation runs again ---- */
  const TO_COME = [['s-notrun', 'The fit gives the same result when it is run again', 'It is run again in a copy of the project, before anyone reads.', 'Not checked'], ['s-supported', 'Units and numbers agree', '14 numbers in the text, 14 in the results', 'Passed']];
  $('#rp-checking').innerHTML = `<p>You can go on working. The calculation is running again in a copy of the project, and they begin to read when it ends.</p>
    <ul class="rows card" aria-label="Reviewers">${PANEL.map(([name, what]) => `<li><div class="grow"><p class="row-title">${name}</p><p class="meta">${what}</p></div><span class="st">Waiting</span><span class="meta tnum rp-time"></span></li>`).join('')}</ul>
    <details class="ref-fold" open><summary>${small('chevron-right')}<span class="label">Checked before anyone gave an opinion</span><span class="meta">1 passed, 0 failed, 1 not checked</span></summary>
    <ul class="rp-list" aria-label="Checks">${TO_COME.map(([dot, what, how, said]) => `<li><span class="dot ${dot}"></span><span class="grow">${what}<span class="meta">${how}</span></span><span>${said}</span></li>`).join('')}</ul></details>${about}`;

  /* ---- 3. Under way ---- */
  const STATE = [['Report ready', 'is-on', '4 min'], ['Report ready', 'is-on', '6 min'], ['Reading', 'is-run', '3 min'], ['Reading', 'is-run', '3 min'], ['Waiting', '', '']];
  $('#rp-running').innerHTML = `<p>You can go on working. When the five reports are ready you will find it in <b>For you</b>.</p>
    <ul class="rows card" aria-label="Reviewers">${PANEL.map(([name, what], i) => `<li><div class="grow"><p class="row-title">${name}</p><p class="meta">${what}</p></div><span class="${STATE[i][1] === 'is-run' ? 'sess-run' : `st ${STATE[i][1]}`}">${STATE[i][1] === 'is-run' ? '<span class="adot" aria-hidden="true"></span>' : STATE[i][1] ? icon('check-circle') : ''}${STATE[i][0]}</span><span class="meta tnum rp-time">${STATE[i][2]}</span></li>`).join('')}</ul>
    ${evidence(true)}${about}`;

  /* ---- 4. The person answers ---- */
  $('#rp-answer').innerHTML = `<p>The five reports are in: <b>5 major concerns</b> and 5 minor ones. Answer the major ones; each reviewer then reads your answer and the other reports. The ones that say the same are answered together.</p>
    <div class="rp-concerns" aria-label="Major concerns" role="group">${MAJOR.map((c, i) => `
      <details class="rp-concern"${c.answer || i !== 2 ? '' : ' open'}><summary>${small('chevron-right')}<span class="grow"><b>${c.title}</b><span class="meta">${c.by}</span></span><span class="st st-sm" data-state></span></summary>
        <div class="rp-body">${quote(...c.quote)}${c.said ? `<ul class="rp-said" aria-label="What each one says">${c.said.map(([who, why, need]) => `<li><p><b>${who}.</b> ${why}</p><p><b>What would settle it:</b> ${need}</p></li>`).join('')}</ul>` : `<p>${c.why}</p><p><b>What would settle it:</b> ${c.need}</p>`}
          <label class="field-label" for="rp-a${i}">Your answer</label>
          <textarea class="textarea" id="rp-a${i}" rows="3" placeholder="Answer with a result, a change in the text, or say that it is a limitation.">${c.answer}</textarea>
          <div class="msg-actions"><button class="btn btn-sm" type="button" data-draft>${icon('sparkle')}Draft an answer</button><button class="btn btn-sm" type="button" data-limit>It is a limitation</button>${c.said ? '<button class="btn btn-ghost btn-sm" type="button">Answer each one apart</button>' : ''}</div></div>
      </details>`).join('')}</div>
    <div class="msg-actions rp-end"><button class="btn btn-primary" type="button" id="rp-send">Send the answers</button><span class="meta" id="rp-left" role="status"></span></div>
    ${minor}
    ${evidence(false)}${reports}${about}
`;
  const DRAFTS = ['', '', 'The two highest blocks were left out because the clamp slipped. The text now says so and gives both figures: a factor of 2 without them and 3.4 with them.', 'Temperature was not recorded. We add it as a limitation and run three joints at 3 Hz.'];
  const boxes = $$('#rp-answer textarea');
  const count = () => {
    const left = boxes.filter((b) => !b.value.trim()).length;
    boxes.forEach((b) => { const st = $('[data-state]', b.closest('details')), done = b.value.trim(); st.className = `st st-sm ${done ? 'is-on' : 'rp-todo'}`; st.innerHTML = done ? `${icon('check')}Answered` : 'Needs your answer'; });
    $('#rp-left').textContent = left ? `${left} of ${boxes.length} without an answer. They will be sent as not answered.` : 'All of them have an answer.';
  };
  boxes.forEach((b, i) => {
    b.addEventListener('input', count);
    const body = b.closest('.rp-body');
    $('[data-draft]', body).addEventListener('click', () => { b.value = DRAFTS[i] || b.value; b.focus(); count(); });
    $('[data-limit]', body).addEventListener('click', () => { b.value = 'We accept it, and the discussion now names it as a limitation.'; b.focus(); count(); });
  });
  count();

  /* ---- 5. The outcome: an editor's letter ---- */
  const settled = MAJOR.filter((c) => c.settled), open = MAJOR.find((c) => !c.settled);
  $('#rp-outcome').innerHTML = `<p><b>One major concern is still open.</b> Three were settled with your answers. The reviewers agree that the fit is sound and that the design compares what it says, inside one resin lot.</p>
    <section class="rp-block"><h2 class="rp-h">Still open</h2>
      <div class="card rp-open"><p class="row-title">${open.title}</p><p class="meta">${open.by}. The other four did not raise it.</p>${quote(...open.quote)}<p>${open.why}</p>
        <h3 class="rp-h3">Three judges read the reports, your answer and the evidence</h3>
        <ul class="rp-list" aria-label="Judges"><li><span class="dot s-refuted"></span><span class="grow">The concern stands<span class="meta">“10 Hz in a 6 mm bond line is within the range where heating was measured.” Reyes 2021, page 11</span></span></li><li><span class="dot s-inconclusive"></span><span class="grow">Cannot be settled<span class="meta">“No temperature was recorded, so neither side has evidence.”</span></span></li><li><span class="dot s-inconclusive"></span><span class="grow">Cannot be settled<span class="meta">“Three joints at 3 Hz would settle it.”</span></span></li></ul></div></section>
    <section class="rp-block"><h2 class="rp-h">Settled with your answers</h2><ul class="rows card">${settled.map((c) => `<li><div class="grow"><p class="row-title">${c.title}</p><p class="meta">${c.settled[1]}</p></div><span class="st is-on">${icon('check-circle')}${c.settled[0]}</span></li>`).join('')}</ul></section>
    <section class="rp-block"><h2 class="rp-h">What nobody could judge</h2><ul class="rp-plain"><li>Whether the gain holds for other laminates: there are no data.</li><li>The original strain records: they are not in the project.</li></ul></section>
    ${shared}
    <div class="ag-flow" data-flow="panel"><section class="proposal" aria-labelledby="rp-record" data-card="record" hidden>
      <div class="proposal-head">${icon('sparkle').replace('class="i"', 'class="i ico-agent"')}<span class="label">Agent proposes</span><span class="what">what to keep of this review</span><span class="when"></span></div>
      <h2 class="note-title" id="rp-record">Record the review on C-004?</h2><p class="note-body">Every report is kept as its own check, also where they disagree. The open concern stays on the claim until it is settled.</p>
      <div class="card-actions"><button class="btn btn-primary" type="button" data-said="Recorded on <a class='cite' href='ledger.html'>C-004</a>, with 1 concern open">Accept</button><button class="btn" type="button" data-said="Rejected. The review stays in this session.">Reject</button></div></section></div>
    <div class="msg-actions"><button class="btn btn-sm" type="button">${icon('refresh')}Review again what is open…</button></div>
    ${minor}${evidence(false)}${reports}${about}`;
  const record = AgentUI.flow($('[data-flow="panel"]'));

  const VIEWS = { new: ['Have it reviewed', 'Nothing starts until you say so.'], checking: ['Reviewer panel', 'C-004 · Making the checks that need no opinion'], running: ['Reviewer panel', 'C-004 · 2 of 5 reports ready'], answer: ['Reviewer panel', 'C-004 · Waiting for your answers'], outcome: ['Reviewer panel', 'C-004 · Finished today, 11:20'] };
  function route() {
    const view = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'answer';
    Object.keys(VIEWS).forEach((id) => { $(`#rp-${id}`).hidden = id !== view; });
    $('#rp-title').textContent = VIEWS[view][0]; $('#rp-sub').textContent = VIEWS[view][1];
    record('record'); AgentPanel.select(view === 'new' ? '' : 'panel'); $('.convo').scrollTop = 0;
  }
  $('#rp-start').addEventListener('click', () => { location.hash = '#running'; });
  $('#rp-send').addEventListener('click', () => { location.hash = '#outcome'; });
  $('#rp-people').addEventListener('click', (e) => { const b = e.target.closest('[data-out]'); if (b) b.closest('li').remove(); });
  $$('[name="rp-level"]').forEach((r) => r.addEventListener('change', () => { $('#rp-who').hidden = r.value !== '2'; }));
  addEventListener('hashchange', route);
  route();
})();
