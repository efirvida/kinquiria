/* Sample vocabulary of the mockups: ONE list for every page that shows keywords, so the counts agree.
   Mockup preview only: nothing here is persisted. The real app reads the library; its parity seed mirrors this list.
     VocabularyFixture.keywords      keywords by normal form: documents per origin and the labels as printed (mutable).
     VocabularyFixture.terms         preferred terms with their variants and history (mutable).
     VocabularyFixture.documents     sample documents; titleAt(i) continues the list for a long one.
     VocabularyFixture.project       names the project selected (ADR-0038); cited maps a name to where the project refers to it.
     VocabularyFixture.themes        taxonomy themes (ADR-0040): name, parent, includes (keywords or preferred terms) and the change log.
     VocabularyFixture.themeProposals   the agent's theme proposals, as taxonomy.themes.list returns them (state pending | accepted | rejected).
     VocabularyFixture.proposalRefs     mockup only: the citation (first author, year) of each evidence ref; the app reads it from the reference.
     VocabularyFixture.themeHubs(names)    each theme with its own Includes among the keywords or terms called names (derived, never stored).
     VocabularyFixture.themePath(name)     the themes from the top one down to name.
     VocabularyFixture.documentAt(i) / documentsFor(seed, n)   a sample document {cite, title}; n of them for a pair of keywords.
     VocabularyFixture.entries()     one row per preferred term and per keyword outside a term, most documents first.
     VocabularyFixture.entry(name)   the row called name (a term, or a keyword written in any case).
     VocabularyFixture.provenance(row) / where(name) / inProjectOf(name) / byForm / termOf   helpers over the above.
     VocabularyFixture.toggleProject(names)   adds or removes names from the project's selection. */
(() => {
  const icon = name => '<svg class="i" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  const normalize = value => value.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[-–—]/g, ' ').replace(/\s+/g, ' ');
  const keywords = [
    {form: 'finite element method', extracted: 28, inferred: 3, manual: 0, printed: ['finite element method', 'Finite Element Method', 'finite-element method']},
    {form: 'fem', extracted: 17, inferred: 0, manual: 0, printed: ['FEM', 'fem']},
    {form: 'metodo de elementos finitos', extracted: 4, inferred: 0, manual: 0, printed: ['método de elementos finitos']},
    {form: 'cohesive zone model', extracted: 21, inferred: 2, manual: 0, printed: ['cohesive zone model', 'Cohesive Zone Model']},
    {form: 'czm', extracted: 9, inferred: 0, manual: 0, printed: ['CZM']},
    {form: 'cohesive zone modelling', extracted: 5, inferred: 1, manual: 0, printed: ['cohesive-zone modelling', 'Cohesive zone modelling']},
    {form: 's-n curve', extracted: 19, inferred: 0, manual: 0, printed: ['S–N curve', 'S-N curve']},
    {form: 'variable amplitude loading', extracted: 12, inferred: 2, manual: 0, printed: ['variable amplitude loading', 'Variable-amplitude loading']},
    {form: 'spectrum loading', extracted: 9, inferred: 2, manual: 0, printed: ['spectrum loading', 'Spectrum loading']},
    {form: 'stiffness degradation', extracted: 3, inferred: 5, manual: 0, printed: ['stiffness degradation']},
    {form: 'bond line thickness', extracted: 7, inferred: 0, manual: 0, printed: ['bond line thickness', 'Bond-line thickness']},
    {form: 'wohler curve', extracted: 5, inferred: 1, manual: 0, printed: ['Wöhler curve', 'Wohler curve'], pending: 'A proposal to make it a variant of “s-n curve” waits in Suggested keywords'},
    {form: 'scarf repair', extracted: 0, inferred: 0, manual: 3, printed: []},
    {form: 'damage accumulation', extracted: 0, inferred: 4, manual: 0, printed: []},
    {form: 'rainflow counting', extracted: 9, inferred: 0, manual: 0, printed: ['rainflow counting', 'Rainflow counting']},
    {form: 'rainflow cycle counting', extracted: 5, inferred: 1, manual: 0, printed: ['rainflow cycle counting']},
    {form: 'load sequence effects', extracted: 1, inferred: 2, manual: 0, printed: ['load sequence effects', 'Load-sequence effects']},
    {form: 'constant amplitude', extracted: 8, inferred: 1, manual: 0, printed: ['constant amplitude', 'Constant amplitude']},
    {form: 'thermal cycling', extracted: 4, inferred: 0, manual: 0, printed: ['thermal cycling']},
    {form: 'wind turbine', extracted: 13, inferred: 1, manual: 0, printed: ['wind turbine', 'Wind turbine']},
    {form: 'iea 15mw wind turbine', extracted: 6, inferred: 0, manual: 0, printed: ['IEA 15MW wind turbine', 'IEA 15 MW wind turbine']},
    {form: 'monopile foundation', extracted: 4, inferred: 0, manual: 0, printed: ['monopile foundation', 'Monopile foundations']},
    {form: 'floating platform', extracted: 3, inferred: 1, manual: 0, printed: ['floating platform', 'Floating platform']},
    {form: 'mooring line fatigue', extracted: 3, inferred: 0, manual: 0, printed: ['mooring line fatigue']},
    {form: 'nrel phase vi', extracted: 4, inferred: 0, manual: 0, printed: ['NREL Phase VI', 'NREL Phase-VI']},
  ].map(row => ({...row, count: row.extracted + row.inferred + row.manual}));
  const terms = [
    {name: 'FEM', variants: ['finite element method', 'fem', 'metodo de elementos finitos'], history: [['2026-10-29', 'Preferred term created from 3 keywords · E. Firvida']]},
    {name: 'cohesive zone model', variants: ['cohesive zone model', 'czm', 'cohesive zone modelling'], history: [['2026-09-30', 'czm added · E. Firvida'], ['2026-09-12', 'Preferred term created from 2 keywords · E. Firvida']]},
    {name: 'rainflow counting', variants: ['rainflow counting', 'rainflow cycle counting'], history: [['2026-10-12', 'Preferred term created from 2 keywords · E. Firvida']]},
  ];
  /* The taxonomy (ADR-0040): only Includes make a keyword belong to a theme. The tree mirrors taxonomy.html. */
  const themes = [
    {name: 'Fatigue models', definition: 'Models that predict how many cycles a part survives.', parent: null, includes: ['s-n curve', 'wohler curve'], history: [['2026-08-20', 'Theme created · E. Firvida', ['s-n curve', 'wohler curve']]]},
    {name: 'S–N and stress-life', definition: 'Life predicted from stress amplitude against cycles to failure.', parent: 'Fatigue models', includes: ['s-n curve', 'constant amplitude'], history: [['2026-08-20', 'Theme created · E. Firvida', ['s-n curve', 'constant amplitude']]]},
    {name: 'Damage accumulation', definition: 'How cycles of different size add up to damage.', parent: 'Fatigue models', includes: ['damage accumulation', 'stiffness degradation'], history: [['2026-09-03', 'stiffness degradation added to Includes · E. Firvida', ['stiffness degradation']], ['2026-08-20', 'Theme created with damage accumulation · E. Firvida', ['damage accumulation']]]},
    {name: 'Cohesive zone models', definition: 'Cohesive laws for adhesive layers and delamination.', parent: 'Fatigue models', includes: ['cohesive zone model'], history: [['2026-09-12', 'Theme created · E. Firvida', ['cohesive zone model']]]},
    {name: 'Loading and spectra', definition: 'The load histories a part sees in service.', parent: null, includes: ['spectrum loading'], history: [['2026-09-18', 'Theme created · E. Firvida', ['spectrum loading']]]},
    {name: 'Variable-amplitude loading', definition: 'Load spectra whose amplitude changes from cycle to cycle.', parent: 'Loading and spectra', includes: ['variable amplitude loading', 'spectrum loading', 'rainflow counting', 'load sequence effects'], history: [['2026-10-02', 'Includes set to 4 keywords · E. Firvida', ['variable amplitude loading', 'spectrum loading', 'rainflow counting', 'load sequence effects']]]},
    {name: 'Environment and ageing', definition: 'Moisture, temperature and ageing of bonded joints.', parent: null, includes: ['bond line thickness'], history: [['2026-09-22', 'Theme created · E. Firvida', ['bond line thickness']]]},
    {name: 'Validation and test methods', definition: 'Methods that check a model against a test.', parent: null, includes: ['fem', 'scarf repair'], history: [['2026-10-05', 'scarf repair added to Includes · E. Firvida', ['scarf repair']], ['2026-09-25', 'Theme created with FEM · E. Firvida', ['fem']]]},
    {name: 'Wind turbines', definition: 'Wind turbines and the rotors, blades and test campaigns studied in the project.', parent: null, includes: ['wind turbine', 'iea 15mw wind turbine', 'nrel phase vi'], history: [['2026-10-26', 'NREL Phase VI added to Includes · E. Firvida', ['nrel phase vi']], ['2026-10-19', 'IEA 15MW wind turbine added to Includes · E. Firvida', ['iea 15mw wind turbine']], ['2026-10-19', 'Theme created with wind turbine · E. Firvida', ['wind turbine']]]},
    {name: 'Offshore wind turbines', definition: 'Turbines on fixed or floating foundations at sea.', parent: 'Wind turbines', includes: ['monopile foundation', 'floating platform'], history: [['2026-10-27', 'floating platform added to Includes · E. Firvida', ['floating platform']], ['2026-10-27', 'Theme created with monopile foundation · E. Firvida', ['monopile foundation']]]},
    {name: 'Floating wind turbines', definition: 'Turbines on moored floating platforms.', parent: 'Offshore wind turbines', includes: ['mooring line fatigue'], history: [['2026-10-28', 'Theme created with mooring line fatigue · E. Firvida', ['mooring line fatigue']]]},
  ];
  /* The agent's theme proposals (taxonomy.themes.list). Pending ones wait in the review queue; a person accepts them in the
     theme editor or rejects them. Mockup sample data for the wind-turbine fatigue library. */
  const themeProposals = [
    {id: 'tp-1', name: 'Finite element modelling', parentThemeId: null, definition: 'Finite element models of bonded joints and blades: meshing, element formulations and the calibration of the model against a test.',
      includes: ['finite element method', 'fem', 'metodo de elementos finitos'], excludes: ['cohesive zone model'],
      rationale: 'Three keywords name the same method in two languages, but no theme collects them: FEM sits only under Validation and test methods. Cohesive zone models already has its own theme, so it is left out.',
      evidence: [
        {ref: 'okonkwo-2019', field: 'abstract', quote: 'A finite element model of the scarf joint predicts the peel stress at the taper tip before any test.'},
        {ref: 'sato-2021', field: 'abstract', quote: 'We compare finite element meshes of increasing density for cohesive elements in explicit dynamics.'},
        {ref: 'ibrahim-2022', field: 'abstract', quote: 'A surrogate model replaces repeated FEM runs during the calibration of the damage law.'},
        {ref: 'nakamura-2020', field: 'abstract', quote: 'The law is implemented in a finite-element code and checked against double cantilever beam tests.'},
      ], model: 'Sonnet 5.5', ts: '2026-10-31T09:42:00Z', state: 'pending'},
    {id: 'tp-2', name: 'Fixed-foundation fatigue', parentThemeId: 'Offshore wind turbines', definition: 'Fatigue of turbines on fixed foundations, such as monopiles, under wave and wind loading.',
      includes: ['monopile foundation'], excludes: ['floating platform', 'mooring line fatigue'],
      rationale: 'Offshore wind turbines has a child for floating platforms but none for fixed foundations, and four sources use “monopile foundation” in the abstract.',
      evidence: [
        {ref: 'ledesma-2022', field: 'abstract', quote: 'Fatigue damage at the monopile foundation weld is dominated by the wave spectrum in shallow water.'},
        {ref: 'hartmann-2023', field: 'title', quote: 'Monopile foundation fatigue under combined wind and wave loading'},
      ], model: 'Sonnet 5.5', ts: '2026-10-31T09:42:00Z', state: 'pending'},
    {id: 'tp-3', name: 'Blade tip deflection', parentThemeId: null, definition: 'Deflection of the blade tip under load.',
      includes: ['wind turbine'], excludes: [],
      rationale: 'One source mentions the tip deflection of a blade in the abstract.',
      evidence: [{ref: 'whitfield-2021', field: 'abstract', quote: 'The tip deflection of the blade was recorded during the test.'}],
      model: 'Sonnet 5.5', ts: '2026-10-30T16:05:00Z', state: 'rejected', decidedBy: 'E. Firvida'},
  ];
  const proposalRefs = {'okonkwo-2019': 'Okonkwo 2019', 'sato-2021': 'Sato 2021', 'ibrahim-2022': 'Ibrahim 2022', 'nakamura-2020': 'Nakamura 2020', 'ledesma-2022': 'Ledesma 2022', 'hartmann-2023': 'Hartmann 2023', 'whitfield-2021': 'Whitfield 2021'};
  const documents = [
    ['Whitfield 2021', 'Mixed-mode fatigue of bonded composite joints'],
    ['Nakamura 2020', 'Cohesive laws for adhesive layers under spectrum loading'],
    ['Okonkwo 2019', 'A finite element study of scarf repairs in wind blades'],
    ['Duarte 2023', 'Variable amplitude fatigue of thick adhesive bond lines'],
    ['Castellanos 2024', 'Stiffness degradation in bonded joints: a review'],
    ['Lindqvist 2022', 'Digital image correlation of crack tip fields in adhesive layers'],
    ['Haverkamp 2018', 'Rainflow counting versus cycle-block approaches for joints'],
    ['Moreau 2017', 'Environmental ageing and bond-line fatigue of epoxy joints'],
    ['Ibrahim 2022', 'Surrogate-assisted calibration of damage laws in laminates'],
    ['Sato 2021', 'Mesh sensitivity of cohesive elements in explicit dynamics'],
  ];
  /* Sample titles for the rest of a long list; a mockup has no real document set. */
  const titleAt = i => documents[i % documents.length][1] + (i >= documents.length ? ' (part ' + (Math.floor(i / documents.length) + 1) + ')' : '');
  /* The project's selection: kept in the project, never written to the library (ADR-0038). */
  const project = new Set(['FEM', 'cohesive zone model', 's-n curve']);
  /* Cited keywords are in the project without being picked (ADR-0038 decision 5): derived from where the
     project refers to them, or to a preferred term, theme or keyword map that contains them. */
  const cited = {
    'variable amplitude loading': [['note', 'spectrum-loading-hypotheses', 'notes.html'], ['theme', 'Variable-amplitude loading', 'taxonomy.html']],
    'spectrum loading': [['theme', 'Variable-amplitude loading', 'taxonomy.html']],
    'cohesive zone model': [['map', 'bonded-joints-early-failure', 'map.html']],
  };
  const byForm = form => keywords.find(row => row.form === form);
  const termOf = form => terms.find(term => term.variants.includes(form));
  const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
  const inProjectOf = name => project.has(name) || !!cited[name];
  function entries() {
    const termRows = terms.map(term => {
      const members = term.variants.map(byForm).filter(Boolean);
      return {kind: 'term', name: term.name, term, members, extracted: sum(members, 'extracted'), inferred: sum(members, 'inferred'), manual: sum(members, 'manual'), count: sum(members, 'count'), pending: members.find(m => m.pending)?.pending};
    });
    const loose = keywords.filter(row => !termOf(row.form)).map(row => ({kind: 'keyword', name: row.form, members: [row], ...row}));
    return [...termRows, ...loose].sort((a, b) => b.count - a.count);
  }
  /* A row by the name a page shows: a preferred term, or a keyword in any case. */
  const entry = name => entries().find(row => row.name === name) || entries().find(row => normalize(row.name) === normalize(name));
  function provenance(row) {
    const parts = [];
    if (row.extracted) parts.push('<span title="Extracted from the sources’ metadata">' + row.extracted + ' extracted</span>');
    if (row.inferred) parts.push('<span class="is-inferred" title="Inferred by the agent, not declared by the authors">' + icon('sparkle') + row.inferred + ' inferred</span>');
    if (row.manual) parts.push('<span title="Written by you">' + icon('user') + row.manual + ' manual</span>');
    return '<span class="kt-prov">' + (parts.join('') || '<span>manual, no documents yet</span>') + '</span>';
  }
  /* Add or remove names from the project's selection; a cited name stays in the project while it is cited. */
  function toggleProject(names) {
    names = names.filter(name => project.has(name) || !cited[name] || names.some(other => !project.has(other) && !cited[other]));
    const add = names.some(name => !project.has(name) && !cited[name]);
    names.forEach(name => add ? project.add(name) : project.delete(name));
  }
  /* The node a name stands for: a preferred term gathers its variants, so a variant never becomes a node of its own. */
  const nodeKey = name => {
    const form = normalize(name), term = terms.find(t => normalize(t.name) === form || t.variants.some(v => normalize(v) === form));
    return term ? normalize(term.name) : keywords.some(row => normalize(row.form) === form) ? form : null;
  };
  /* Each theme with its own Includes (never inherited) that stand for one of the given names: a preferred term
     gathers its variants, so a keyword and its term are one node. Returns [{name, parent, definition, includes: [name]}]. */
  function themeHubs(names) {
    const at = {};
    names.forEach(name => { const key = nodeKey(name); if (key) (at[key] = at[key] || []).push(name); });
    return themes.map(theme => ({name: theme.name, parent: theme.parent, definition: theme.definition,
      includes: [...new Set(theme.includes.map(nodeKey).filter(key => key && at[key]))].flatMap(key => at[key])}));
  }
  const themePath = name => { const theme = themes.find(t => t.name === name); return theme ? [...(theme.parent ? themePath(theme.parent) : []), name] : []; };
  /* Sample documents for a pair of keywords: a mockup has no real document set. cite is the in-text citation. */
  const documentAt = i => ({cite: documents[i % documents.length][0] + (i >= documents.length ? String.fromCharCode(96 + Math.floor(i / documents.length) + 1) : ''), title: titleAt(i)});
  const documentsFor = (seed, n) => {
    const start = [...seed].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % documents.length;
    return Array.from({length: n}, (_, i) => documentAt(start + i));
  };
  const where = name => cited[name].map(([kind, label]) => kind + ' ' + label).join(', ');
  window.VocabularyFixture = {keywords, terms, themes, themeProposals, proposalRefs, themeHubs, themePath, nodeKey, documentAt, documentsFor, documents, titleAt, project, cited, byForm, termOf, inProjectOf, entries, entry, provenance, where, toggleProject, normalize};
})();
