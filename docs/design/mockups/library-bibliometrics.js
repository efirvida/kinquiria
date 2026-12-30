/* The Bibliometrics page (library-bibliometrics.html): sample data, the counts, and the page. Mockup only; no network.
   States by hash: #network and #missing (the other two views), #filters, #net-options, #terms (the network of the words of titles and abstracts), #author (a selection in the dock), #density,
   #expanded (one chart over the whole page; Esc returns), #loading, #nothing (filters that leave no work), #empty (libraries without works), #unknown (works whose details are not known yet: each chart says what it lacks). */
/* ---------- sample data and calculations ---------- */
(function () {
  'use strict';
  const people = ['Chidi Okonkwo', 'Marta Selvaggi', 'Jonas Reuter', 'Priya Raman', 'Henrik Aalto', 'Elena Moreau', 'Sofia Duarte', 'Kenji Nakamura', 'Lena Whitfield', 'Tomas Haverkamp', 'Ana Castellanos', 'Erik Lindqvist'];
  const organisations = ['University of Westbrook', 'Politecnico di Valdera', 'TH Nordmark', 'Northern Coast University'];
  const countries = ['United Kingdom', 'Italy', 'Germany', 'Finland'];
  const venues = ['Composite Structures', 'International Journal of Fatigue', 'Engineering Fracture Mechanics', 'Experimental Mechanics', 'Journal of Adhesion Science', 'Composite Materials Conference'];
  const keywords = ['fatigue', 'adhesive joints', 'cohesive zone', 'spectrum loading', 'glass fibre', 'finite element method', 'environmental ageing', 'damage accumulation'];
  const yearCounts = [5, 8, 11, 14, 17, 21, 24, 23, 28, 19, 14, 10, 6, 2];
  const years = yearCounts.flatMap((n, i) => Array(n).fill(2013 + i)).concat(Array(12).fill(null));
  const titles = ['Stiffness degradation of bonded composite joints', 'Mixed-mode fatigue crack growth in adhesive layers', 'Spectrum loading of glass-fibre laminates', 'Environmental ageing and residual joint strength', 'Calibration of cohesive-zone damage laws', 'Full-field validation of fatigue models', 'Probabilistic life prediction for scarf repairs', 'Cycle counting for variable-amplitude joint tests'];
  const works = years.map((year, i) => {
    const authors = Array.from({ length: 2 + i % 3 }, (_, j) => (i + j * 3) % people.length);
    const versions = i % 11 === 0 ? 2 : 1;
    return {
      id: 'S-' + String(i + 1).padStart(4, '0'), title: titles[i % titles.length] + ' · study ' + (i + 1), year,
      kind: i % 17 === 0 ? null : i % 9 === 0 ? 'Report' : i % 5 === 0 ? 'Conference paper' : 'Journal article',
      venue: i % 13 === 0 ? null : venues[i % venues.length],
      collections: [i < 61 ? 'Bonded joints' : '', i >= 40 && i < 87 ? 'Fatigue models' : '', i >= 100 && i < 118 ? 'Test standards' : '', i >= 120 && i < 159 ? 'FE validation' : ''].filter(Boolean),
      authors, versions,
      authorships: Array.from({ length: versions }, () => authors.map((author, j) => ({ author, organisation: i % 7 === 0 ? null : (author % 4), country: i % 9 === 0 || i % 7 === 0 ? null : author % 4 }))).flat(),
      keywords: i % 8 === 0 ? [] : [...new Set([keywords[i % 8], keywords[(i + 2) % 8], keywords[(i + 3) % 8]])],
      references: i % 6 === 0 ? [] : [...new Set([Math.max(0, i - 1), Math.max(0, i - 3), Math.max(0, i - 8)])].filter(x => x !== i).map(x => 'S-' + String(x + 1).padStart(4, '0')),
      snapshots: { OpenAlex: i % 4 === 0 ? null : (i * 17) % 223, Crossref: i % 3 === 0 ? null : (i * 11) % 137 }
    };
  });
  function scope(filters) {
    return works.filter(w => (!filters.collection || w.collections.includes(filters.collection)) && (!filters.since || (w.year !== null && w.year >= Number(filters.since))) && (!filters.kind || (w.kind || 'Unknown') === filters.kind));
  }
  function rank(values) {
    const counts = new Map();
    values.forEach(v => counts.set(v, (counts.get(v) || 0) + 1));
    return [...counts].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
  }
  function summary(selected, provider) {
    const authorships = selected.flatMap(w => w.authorships);
    const cited = selected.filter(w => w.snapshots[provider] !== null);
    return {
      total: selected.length, dated: selected.filter(w => w.year !== null).length,
      authorships, represented: new Set(authorships.map(a => a.author)).size,
      years: rank(selected.filter(w => w.year !== null).map(w => w.year)).sort((a,b) => a[0]-b[0]),
      kinds: rank(selected.map(w => w.kind || 'Unknown')),
      venues: rank(selected.filter(w => w.venue).map(w => w.venue)),
      authors: rank(authorships.map(a => people[a.author])),
      institutions: rank(authorships.filter(a => a.organisation !== null).map(a => organisations[a.organisation])),
      countries: rank(authorships.filter(a => a.country !== null).map(a => countries[a.country])),
      keywords: rank(selected.flatMap(w => w.keywords)), cited,
      bins: rank(cited.map(w => w.snapshots[provider] === 0 ? '0' : w.snapshots[provider] < 10 ? '1–9' : w.snapshots[provider] < 50 ? '10–49' : w.snapshots[provider] < 100 ? '50–99' : '100+'))
    };
  }
  function network(selected, kind, entity, counting, minOccurrences, minStrength) {
    const weights = new Map(), edges = new Map(), labels = new Map();
    let counted = 0;
    function observe(ids) { [...new Set(ids)].forEach(id => weights.set(id, (weights.get(id) || 0) + 1)); }
    function add(a, b, weight) {
      if (a === b) return;
      const key = JSON.stringify([a, b].sort());
      edges.set(key, (edges.get(key) || 0) + weight);
    }
    function pairs(ids) {
      ids = [...new Set(ids)];
      ids.forEach((a, i) => ids.slice(i + 1).forEach(b => add(a, b, counting === 'full' ? 1 : 1 / (ids.length - 1))));
    }
    selected.forEach(w => labels.set(w.id, w.id + ' · ' + (w.year || 'undated')));
    if (kind === 'coauthorship' || kind === 'keyword-cooccurrence') {
      selected.forEach(w => {
        const ids = kind === 'keyword-cooccurrence' ? w.keywords : entity === 'author' ? w.authors.map(a => people[a]) : w.authorships.filter(a => a[entity] !== null).map(a => entity === 'organisation' ? organisations[a.organisation] : countries[a.country]);
        if (ids.length) counted++;
        observe(ids); pairs(ids);
      });
    } else {
      const selectedIds = new Set(selected.map(w => w.id));
      selected.forEach(w => { observe([w.id]); if (w.references.length) counted++; });
      if (kind === 'citation') selected.forEach(w => w.references.filter(r => selectedIds.has(r)).forEach(r => add(w.id, r, counting === 'full' ? 1 : 1 / w.references.length)));
      if (kind === 'cocitation') selected.forEach(w => {
        const refs = w.references.filter(r => selectedIds.has(r));
        refs.forEach((a, i) => refs.slice(i + 1).forEach(b => add(a, b, counting === 'full' ? 1 : 1 / (w.references.length - 1))));
      });
      if (kind === 'bibliographic-coupling') {
        const citing = new Map();
        selected.forEach(w => w.references.forEach(r => citing.set(r, [...(citing.get(r) || []), w.id])));
        citing.forEach(pairs);
      }
    }
    const nodes = [...weights].filter(([, weight]) => weight >= minOccurrences).map(([id, weight]) => ({ id, label: labels.get(id) || id, weight })).sort((a,b) => b.weight-a.weight || a.id.localeCompare(b.id));
    const kept = new Set(nodes.map(n => n.id));
    const links = [...edges].filter(([key, weight]) => { const [a,b] = JSON.parse(key); return kept.has(a) && kept.has(b) && weight >= minStrength; }).map(([key, weight]) => { const [a,b] = JSON.parse(key); return {a,b,weight}; });
    return { nodes, links, counted, missing: selected.length-counted, denominator: selected.length, droppedItems: weights.size-nodes.length, droppedLinks: edges.size-links.length };
  }
  window.DashboardModel = { works, people, organisations, countries, venues, keywords, scope, summary, network };
})();


/* ---------- the page ---------- */
(() => {
  'use strict';
  const M = window.DashboardModel, $ = id => document.getElementById(id);
  const { icon, esc, menu, exportRows } = LibraryUI;
  SharedUI.dockTabs(); SharedUI.rovingTabs(document.querySelector('.library-views'));
  const FILTERS = ['scope-collection', 'scope-since', 'scope-kind'];
  const COUNTED = '2026-10-24';
  let selected = [], net, view = 'charts', provider = 'OpenAlex', countryView = 'map', full = null;
  const open = new Set();   // the rankings shown whole
  const TOP = 5;

  /* What each ranking counts and how a click finds its works. */
  const RANKS = {
    types: { unit: 'works', of: s => s.kinds, has: value => w => (w.kind || 'Unknown') === value },
    venues: { unit: 'works', of: s => s.venues, has: value => w => w.venue === value },
    keywords: { unit: 'works', of: s => s.keywords, has: value => w => w.keywords.includes(value) },
    authors: { unit: 'times', of: s => s.authors, has: value => w => w.authorships.some(a => M.people[a.author] === value), people: true },
    institutions: { unit: 'times', of: s => s.institutions, has: value => w => w.authorships.some(a => M.organisations[a.organisation] === value), people: true },
    countries: { unit: 'times', of: s => s.countries, has: value => w => w.authorships.some(a => M.countries[a.country] === value), people: true }
  };
  const tableOf = (head, rows) => '<table class="analysis-table"><thead><tr>' + head.map(h => '<th scope="col">' + h + '</th>').join('') + '</tr></thead><tbody>' + rows.map(r => '<tr>' + r.map((c, i) => i ? '<td>' + esc(c) + '</td>' : '<th scope="row">' + esc(c) + '</th>').join('') + '</tr>').join('') + '</tbody></table>';

  function render() {
    const until = $('scope-since').selectedOptions[0].dataset.until;
    selected = M.scope({ collection: $('scope-collection').selectedOptions[0].value && $('scope-collection').selectedOptions[0].textContent.split(' · ').pop(), since: $('scope-since').value, kind: $('scope-kind').value }).filter(w => !until || w.year <= Number(until));
    if (location.hash === '#nothing' || location.hash === '#empty') selected = [];
    if (location.hash === '#unknown') selected = selected.slice(0, 12).map(w => ({ ...w, year: null, venue: null, keywords: [], references: [], authorships: [], snapshots: { OpenAlex: null, Crossref: null } }));
    const s = M.summary(selected, provider), n = s.total, a = s.authorships.length;
    const on = FILTERS.filter(id => $(id).value).length;
    $('scope-label').textContent = on ? 'Filters · ' + on : 'Filters';
    $('scope-note').textContent = n + ' works from thesis. Lab shared could not be read.';
    const period = s.years.length ? s.years[0][0] + '–' + s.years[s.years.length - 1][0] : '—';
    $('kpis').innerHTML = [['Works', n, 'from 1 of 2 libraries'], ['Years', period, s.dated + ' of ' + n + ' have a year'], ['Authors', s.represented, 'in ' + n + ' works'], ['Venues', s.venues.length, selected.filter(w => w.venue).length + ' of ' + n + ' have one'], ['With citations', s.cited.length, 'of ' + n + ' · ' + provider + ', ' + COUNTED]].map(([label, value, sub]) => '<div><dt>' + label + '</dt><dd>' + value + '</dd><dd class="kpi-sub">' + sub + '</dd></div>').join('');

    const max = Math.max(1, ...s.years.map(x => x[1]));
    $('production-chart').innerHTML = s.years.length ? '<svg viewBox="0 0 580 190" role="img" aria-label="Works per year. The numbers are in More, Show the numbers"><line x1="30" y1="155" x2="570" y2="155" class="axis"/>' + s.years.map(([year, count], i) => { const width = 530 / Math.max(1, s.years.length), x = 35 + i * width, h = count / max * 110; return '<g><title>' + year + ': ' + count + ' works</title><rect x="' + x + '" y="' + (155 - h) + '" width="' + (width - 9) + '" height="' + h + '"/><text x="' + (x + (width - 9) / 2) + '" y="' + (148 - h) + '" text-anchor="middle">' + count + '</text><text x="' + (x + (width - 9) / 2) + '" y="177" text-anchor="middle">' + year + '</text></g>'; }).join('') + '</svg>' : why('None of these ' + n + ' works has a year.');
    $('production-note').textContent = s.dated + ' of ' + n + ' works; ' + (n - s.dated) + ' have no year. 2026 is not complete.';
    $('production-numbers').innerHTML = tableOf(['Year', 'Works'], s.years);

    Object.entries(RANKS).forEach(([name, rank]) => {
      const all = rank.of(s), rows = open.has(name + '-list') ? all : all.slice(0, TOP), of = rank.people ? a : n;
      $(name + '-list').innerHTML = rows.map(([label, count], i) => '<li class="lb-rank" role="option" aria-selected="false" tabindex="' + (i ? -1 : 0) + '" data-drill="' + name + '" data-value="' + esc(label) + '"><span class="rank-number">' + (i + 1) + '</span><span class="rank-label"><span class="rank-link">' + esc(label) + '</span><span class="rank-track"><span style="width:' + 100 * count / Math.max(1, of) + '%"></span></span></span><b>' + count + '</b><span class="rank-unit">' + rank.unit + '</span></li>').join('');
      instead(name + '-list', all.length, n, LACKS[name]);
      toggle(name + '-list', all.length);
      $(name + '-numbers').innerHTML = tableOf(['Name', rank.unit === 'works' ? 'Works' : 'Times'], all);
    });
    const missing = test => selected.filter(w => !test(w)).length, inst = s.authorships.filter(x => x.organisation !== null).length, land = s.authorships.filter(x => x.country !== null).length;
    $('types-note').textContent = n + ' works; the kind of ' + missing(w => w.kind) + ' is unknown.';
    $('venues-note').textContent = n - missing(w => w.venue) + ' of ' + n + ' works; ' + missing(w => w.venue) + ' have no venue.';
    $('keywords-note').textContent = n - missing(w => w.keywords.length) + ' of ' + n + ' works; ' + missing(w => w.keywords.length) + ' have none. One work can have several.';
    $('authors-note').textContent = s.represented + ' authors, ' + a + ' times in all. A work with two versions counts twice.';
    $('institutions-note').textContent = inst + ' of ' + a + ' times; ' + (a - inst) + ' have no institution.';
    $('countries-note').textContent = land + ' of ' + a + ' times; ' + (a - land) + ' have no country. Where the authors work, not their nationality.';
    map(s.countries);
    instead('countries-map', s.countries.length, n, LACKS.countries);

    const ordered = [...s.cited].sort((x, y) => y.snapshots[provider] - x.snapshots[provider] || x.id.localeCompare(y.id));
    $('cited-table').innerHTML = (open.has('cited-table') ? ordered.slice(0, 50) : ordered.slice(0, TOP)).map((w, i) => '<tr class="lb-rank" aria-selected="false" tabindex="' + (i ? -1 : 0) + '" data-work="' + w.id + '"><td><span class="rank-link">' + esc(w.title) + '</span><small>' + (w.year || 'No year') + '</small></td><td>' + w.snapshots[provider] + '</td></tr>').join('');
    instead($('cited-table').parentElement, ordered.length, n, LACKS.citations);
    $('snapshot-list').hidden = !ordered.length;
    toggle('cited-table', Math.min(50, ordered.length));
    $('snapshot-list').innerHTML = ['0', '1–9', '10–49', '50–99', '100+'].map(bin => { const count = s.bins.find(x => x[0] === bin)?.[1] || 0; return '<li><span class="rank-label">' + bin + ' citations<span class="rank-track"><span style="width:' + 100 * count / Math.max(1, s.cited.length) + '%"></span></span></span><b>' + count + '</b><span class="rank-unit">works</span></li>'; }).join('');
    $('citations-note').textContent = s.cited.length + ' of ' + n + ' works; ' + (n - s.cited.length) + ' have no count, which is not zero. ' + provider + ', ' + COUNTED + '.';
    $('citations-numbers').innerHTML = tableOf(['Work', 'Citations'], ordered.map(w => [w.title, w.snapshots[provider]]));
    $('coverage-table').innerHTML = [['Year', s.dated], ['Kind', n - missing(w => w.kind)], ['Venue', n - missing(w => w.venue)], ['Keywords', n - missing(w => w.keywords.length)], ['References it cites', n - missing(w => w.references.length)], ['Citation count, ' + provider, s.cited.length]].map(([label, count]) => '<tr><th scope="row">' + label + '</th><td>' + count + ' of ' + n + '</td><td>' + (n - count) + '</td></tr>').join('');
    network();
  }
  /* A chart with nothing to draw says why, and offers what can fill it: completing the library asks again for the details of each work. */
  const LACKS = {
    types: 'The kind of these works is not known.', venues: 'None of these works has a venue.', keywords: 'None of these works has a keyword.', authors: 'None of these works has an author.',
    institutions: 'It is not known where the authors of these works work.', countries: 'It is not known where the authors of these works work.', citations: 'None of these works has a citation count.'
  };
  // Completing a library asks for what a source knows of a work, not for its keywords, where its authors work or what it cites.
  const FILLS = [LACKS.types, LACKS.venues, LACKS.authors, LACKS.citations];
  const why = text => '<div class="dashboard-empty">' + '<p>' + text + '</p>' + (FILLS.includes(text) || /a year\.$|an abstract\.$/.test(text) ? '<a class="btn btn-sm" href="library.html#complete">' + icon('download') + 'Complete this library…</a>' : '') + '</div>';
  function instead(host, some, n, text) {
    const node = typeof host === 'string' ? $(host) : host;
    if (node.nextElementSibling?.matches('.dashboard-empty')) node.nextElementSibling.remove();
    node.hidden = !some;
    if (!some) node.insertAdjacentHTML('afterend', why(text));
  }
  function toggle(id, total) {
    const button = document.querySelector('[data-rank-toggle="' + id + '"]');
    button.hidden = total <= TOP; button.setAttribute('aria-expanded', String(open.has(id)));
    button.textContent = open.has(id) ? 'Show the first ' + TOP : 'Show all ' + total;
  }
  function map(countries) {
    const counts = new Map(countries), max = Math.max(1, ...counts.values());
    document.querySelectorAll('.country-shapes path').forEach(path => {
      const count = counts.get(path.dataset.country);
      path.classList.toggle('has-data', !!count);
      path.style.fillOpacity = count ? .3 + .7 * count / max : '';
      path.querySelector('title').textContent = path.dataset.country + (count ? ': ' + count + ' times' : ': none known');
    });
    $('country-map-labels').innerHTML = countries.map(([name, count]) => '<button class="chip" type="button" data-drill="countries" data-value="' + esc(name) + '">' + esc(name) + ' <b>' + count + '</b></button>').join('');
  }

  /* ---------- the network ---------- */
  const SEED = 1;
  /* Positions: linked dots attract, all dots push away; the start is a circle, so the same data gives the same drawing. */
  function layout(nodes, links) {
    const linked = nodes.filter(node => links.some(l => l.a === node.id || l.b === node.id)), of = new Map();
    linked.forEach((node, i) => { const turn = i * 2.4 + SEED; of.set(node.id, { x: 300 + 120 * Math.cos(turn), y: 165 + 80 * Math.sin(turn) }); });
    const all = [...of.values()], top = Math.max(1, ...links.map(l => l.weight));
    for (let step = 0; step < 400; step++) {
      const heat = 8 * (1 - step / 400), move = new Map(all.map(p => [p, { x: (300 - p.x) * .02, y: (165 - p.y) * .05 }]));
      all.forEach((p, i) => all.slice(i + 1).forEach(q => { const x = p.x - q.x, y = p.y - q.y, d2 = Math.max(20, x * x + y * y), f = 2600 / d2; move.get(p).x += x * f / Math.sqrt(d2); move.get(p).y += y * f / Math.sqrt(d2); move.get(q).x -= x * f / Math.sqrt(d2); move.get(q).y -= y * f / Math.sqrt(d2); }));
      links.forEach(l => { const p = of.get(l.a), q = of.get(l.b), f = .012 * (1 + l.weight / top); move.get(p).x += (q.x - p.x) * f; move.get(p).y += (q.y - p.y) * f; move.get(q).x += (p.x - q.x) * f; move.get(q).y += (p.y - q.y) * f; });
      all.forEach(p => { const m = move.get(p), size = Math.max(1, Math.hypot(m.x, m.y) / heat); p.x += m.x / size; p.y += m.y / size; });
    }
    const span = key => { const v = all.map(p => p[key]); return [Math.min(...v), Math.max(...v)]; };
    if (all.length) { const [x0, x1] = span('x'), [y0, y1] = span('y'); all.forEach(p => { p.x = 60 + 480 * (p.x - x0) / Math.max(1, x1 - x0); p.y = 36 + 264 * (p.y - y0) / Math.max(1, y1 - y0); }); }
    return of;
  }
  /* Groups: a dot moves to the group that holds more of its links than chance would give, in a fixed order. */
  function groups(nodes, links) {
    const of = new Map(nodes.map((node, i) => [node.id, i])), degree = new Map(nodes.map(node => [node.id, links.reduce((sum, l) => sum + (l.a === node.id || l.b === node.id ? l.weight : 0), 0)]));
    const total = Math.max(1, 2 * links.reduce((sum, l) => sum + l.weight, 0));
    for (let round = 0; round < 20; round++) nodes.forEach(node => {
      const votes = new Map([[of.get(node.id), 0]]);
      links.forEach(l => { const other = l.a === node.id ? l.b : l.b === node.id ? l.a : null; if (other) votes.set(of.get(other), (votes.get(of.get(other)) || 0) + l.weight); });
      const gain = ([group, weight]) => weight - degree.get(node.id) * nodes.reduce((sum, n) => sum + (n !== node && of.get(n.id) === group ? degree.get(n.id) : 0), 0) / total;
      of.set(node.id, [...votes].sort((x, y) => gain(y) - gain(x) || x[0] - y[0])[0][0]);
    });
    const names = [...new Set(of.values())];
    return new Map([...of].map(([id, group]) => [id, names.indexOf(group) + 1]));
  }
  const worksOf = node => { const kind = $('network-kind').value, entity = $('network-entity').value; return kind === 'coauthorship' ? selected.filter(RANKS[{ author: 'authors', organisation: 'institutions', country: 'countries' }[entity]].has(node.id)) : kind === 'keyword-cooccurrence' || kind === 'terms' ? selected.filter(RANKS.keywords.has(node.id)) : selected.filter(w => w.id === node.id); };
  const mean = list => list.length ? list.reduce((x, y) => x + y, 0) / list.length : null;
  let zoom = 1, dx = 0, dy = 0;
  function network() {
    const kind = $('network-kind').value, colour = $('network-colour').value, density = $('network-view').value === 'density';
    $('network-entity').disabled = kind !== 'coauthorship';
    net = M.network(selected, kind === 'terms' ? 'keyword-cooccurrence' : kind, $('network-entity').value, $('network-counting').value, Number($('network-occurrences').value), Number($('network-strength').value));
    const nodes = net.nodes.slice(0, 20), ids = new Set(nodes.map(node => node.id)), links = net.links.filter(l => ids.has(l.a) && ids.has(l.b));
    const at = layout(nodes, links), drawn = nodes.filter(node => at.has(node.id)), group = groups(drawn, links);
    const values = new Map(drawn.map(node => { const works = worksOf(node); return [node.id, colour === 'year' ? mean(works.filter(w => w.year).map(w => w.year)) : colour === 'cited' ? mean(works.filter(w => w.snapshots[provider] !== null).map(w => w.snapshots[provider])) : null]; }));
    const known = [...values.values()].filter(v => v !== null), low = Math.min(...known), high = Math.max(...known);
    const paint = node => colour === 'group' ? 'fill:var(--series-' + ((group.get(node.id) - 1) % 8 + 1) + ')' : colour === 'one' ? '' : values.get(node.id) === null ? 'fill:var(--surface);stroke:var(--ink-muted)' : 'fill:color-mix(in srgb, var(--series-1) ' + Math.round(25 + 75 * (values.get(node.id) - low) / Math.max(.01, high - low)) + '%, var(--surface));stroke:var(--series-1)';
    const label = node => esc(node.label.replace(/^S-\d+ · /, m => 'Work ' + Number(m.slice(2, 6)) + ', '));
    $('net-chart').innerHTML = drawn.length ? '<svg viewBox="0 0 600 330"><g id="network-transform">' +
      (density ? drawn.map(node => [44, 32, 20].map(r => '<circle class="lb-heat" cx="' + at.get(node.id).x + '" cy="' + at.get(node.id).y + '" r="' + (r + Math.min(14, node.weight / 3)) + '"/>').join('')).join('') : links.map(l => { const a = at.get(l.a), b = at.get(l.b); return '<line class="network-edge" x1="' + a.x + '" y1="' + a.y + '" x2="' + b.x + '" y2="' + b.y + '" stroke-width="' + (1 + Math.min(3, l.weight)) + '"/>'; }).join('')) +
      drawn.map((node, i) => { const p = at.get(node.id); return '<g role="button" tabindex="' + (i ? -1 : 0) + '" data-inspect="' + esc(node.id) + '" aria-label="' + label(node) + ', ' + node.weight + ' works, group ' + group.get(node.id) + '"><circle cx="' + p.x + '" cy="' + p.y + '" r="' + (density ? 3 : 5 + Math.min(12, Math.sqrt(node.weight))) + '" style="' + (density ? '' : paint(node)) + '"/>' + (i < 12 ? '<text x="' + p.x + '" y="' + (p.y - 16) + '" text-anchor="middle">' + label(node) + '</text>' : '') + '</g>'; }).join('') + '</g></svg>'
      : !net.counted ? why({ coauthorship: 'None of these works has an author.', 'keyword-cooccurrence': 'None of these works has a keyword.', terms: 'None of these works has a title or an abstract.' }[kind] || 'It is not known what these works cite.')
      : '<p class="dashboard-empty">' + (Number($('network-occurrences').value) === 1 && Number($('network-strength').value) === 0 ? 'Nothing links these works in this way.' : net.nodes.length ? 'These works have no links this strong. Lower the limits in Options.' : 'Nothing is seen this often. Lower the limits in Options.') + '</p>';
    const count = Math.max(0, ...group.values());
    $('network-legend').innerHTML = density || !drawn.length || colour === 'one' ? '' : colour === 'group' ? Array.from({ length: count }, (_, i) => '<span><i style="background:var(--series-' + (i % 8 + 1) + ')"></i>Group ' + (i + 1) + '</span>').join('') : '<span>' + (colour === 'year' ? Math.round(low) : Math.round(low) + ' citations') + '</span><i class="lb-scale"></i><span>' + (colour === 'year' ? Math.round(high) : Math.round(high)) + '</span><span><i class="lb-unknown"></i>Not known</span>';
    $('network-note').textContent = 'From ' + net.counted + ' of ' + net.denominator + ' works; ' + net.missing + ' lack the data. ' + drawn.length + ' of ' + net.nodes.length + ' dots and ' + links.length + ' of ' + net.links.length + ' links are drawn: the most frequent. Groups come from the links alone.';
    $('network-count').textContent = net.nodes.length + ' and ' + net.links.length;
    list();
    $('network-technical').innerHTML = '<dl class="network-facts"><dt>Left out by the limits</dt><dd>' + net.droppedItems + ' dots, ' + net.droppedLinks + ' links</dd><dt>Counting</dt><dd>' + ($('network-counting').value === 'full' ? 'Full: every pair counts 1.' : 'Fractional: a work with many names counts less for each pair.') + '</dd><dt>Groups</dt><dd>' + count + ', found with seed ' + SEED + '. The same data and seed give the same groups.</dd><dt>References</dt><dd>As the sources gave them. A list can be incomplete.</dd></dl>';
    zoom = 1; dx = 0; dy = 0;
  }
  function list() {
    const query = $('network-search').value.trim().toLowerCase(), names = new Map(net.nodes.map(node => [node.id, node.label]));
    const nodes = net.nodes.filter(node => node.label.toLowerCase().includes(query)), links = net.links.filter(l => (names.get(l.a) + ' ' + names.get(l.b)).toLowerCase().includes(query)).sort((x, y) => y.weight - x.weight);
    $('network-data').innerHTML = '<table class="analysis-table"><caption>Dots: ' + Math.min(50, nodes.length) + ' of ' + nodes.length + '</caption><thead><tr><th scope="col">Name</th><th scope="col">Works</th></tr></thead><tbody>' + nodes.slice(0, 50).map(node => '<tr><td><button class="rank-link" type="button" data-inspect="' + esc(node.id) + '">' + esc(node.label) + '</button></td><td>' + node.weight + '</td></tr>').join('') + '</tbody></table><table class="analysis-table"><caption>Links: ' + Math.min(50, links.length) + ' of ' + links.length + '</caption><thead><tr><th scope="col">Between</th><th scope="col">Strength</th></tr></thead><tbody>' + links.slice(0, 50).map(l => '<tr><td>' + esc(names.get(l.a)) + ' and ' + esc(names.get(l.b)) + '</td><td>' + (Number.isInteger(l.weight) ? l.weight : l.weight.toFixed(2)) + '</td></tr>').join('') + '</tbody></table>';
  }
  const place = () => { const g = $('network-transform'); if (g) g.setAttribute('transform', 'translate(' + dx + ' ' + dy + ') translate(300 165) scale(' + zoom + ') translate(-300 -165)'); };
  $('net-chart').addEventListener('keydown', event => {
    const dot = event.target.closest('[data-inspect]');
    if (dot && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); inspect(dot.dataset.inspect); return; }
    const act = { '+': () => { zoom = Math.min(3, zoom + .2); }, '=': () => { zoom = Math.min(3, zoom + .2); }, '-': () => { zoom = Math.max(.4, zoom - .2); }, ArrowLeft: () => { dx -= 20; }, ArrowRight: () => { dx += 20; }, ArrowUp: () => { dy -= 20; }, ArrowDown: () => { dy += 20; } }[event.key];
    if (act) { event.preventDefault(); act(); place(); }
  });
  $('net-chart').addEventListener('wheel', event => { if (!event.ctrlKey) return; event.preventDefault(); zoom = Math.max(.4, Math.min(3, zoom - Math.sign(event.deltaY) * .1)); place(); }, { passive: false });
  $('net-fit').onclick = () => { zoom = 1; dx = 0; dy = 0; place(); };

  /* ---------- the dock: what is selected ---------- */
  const body = $('ref-body');
  const fill = html => { document.getElementById('tab-reference').click(); $('ref-none').hidden = true; body.hidden = false; body.innerHTML = html; body.scrollTop = 0; };
  let last;
  function works(kind, title, list, extra = '') {
    last = [kind, title, list, extra];
    fill('<section class="ref-sec"><div class="ref-kind"><span class="chip">' + kind + '</span></div><h2 class="ref-title">' + esc(title) + '</h2><p class="ref-line">' + list.length + ' works of this selection</p>' + extra + '</section><section class="ref-sec"><h3 class="ref-label">Works</h3><ul class="lb-works">' + list.slice(0, 10).map(w => '<li><button class="rank-link" type="button" data-work="' + w.id + '">' + esc(w.title) + '</button><p class="meta">' + (w.year || 'No year') + ' · ' + (w.venue || 'No venue') + '</p></li>').join('') + '</ul>' + (list.length > 10 ? '<p class="meta">10 of ' + list.length + ' works. <a href="library.html">See all in References</a></p>' : '') + '</section>');
  }
  function work(id) {
    const w = M.works.find(entry => entry.id === id), back = last;
    fill('<section class="ref-sec">' + (back ? '<button class="btn btn-ghost btn-sm lb-back" type="button" data-back>' + icon('arrow-left') + esc(back[1]) + '</button>' : '') + '<div class="ref-kind"><span class="chip">' + icon('file-text') + (w.kind || 'Unknown kind') + '</span></div><h2 class="ref-title">' + esc(w.title) + '</h2><p class="lb-authors">' + w.authors.map(a => M.people[a]).join(', ') + '</p><p class="ref-line">' + (w.venue || 'No venue') + ' · ' + (w.year || 'no year') + ' · ' + (w.snapshots[provider] === null ? 'citations unknown' : 'cited by ' + w.snapshots[provider]) + '</p><div class="ref-actions"><a class="btn" href="library.html">' + icon('book-open') + 'Open in References</a></div></section>');
  }
  const KIND = { types: 'Kind of work', venues: 'Venue', keywords: 'Keyword', authors: 'Author', institutions: 'Institution', countries: 'Country' };
  function drill(name, value) { works(KIND[name], value, selected.filter(RANKS[name].has(value)), name === 'types' ? '<div class="ref-actions"><button class="btn btn-sm" type="button" data-only="' + esc(value) + '">' + icon('filter') + 'Show only these</button></div>' : name === 'authors' ? '<div class="ref-actions"><button class="btn btn-sm" type="button" data-same>' + icon('link') + 'Same person as…</button></div>' : ''); }
  function inspect(id) {
    const node = net.nodes.find(entry => entry.id === id), near = net.links.filter(l => l.a === id || l.b === id).sort((x, y) => y.weight - x.weight);
    const names = new Map(net.nodes.map(entry => [entry.id, entry.label]));
    works('Dot', node.label, worksOf(node), '<h3 class="ref-label">Linked to ' + near.length + '</h3><ul class="keywords">' + near.slice(0, 6).map(l => { const other = l.a === id ? l.b : l.a; return '<li><button class="chip" type="button" data-inspect="' + esc(other) + '">' + esc(names.get(other)) + '</button></li>'; }).join('') + '</ul>' + (near.length > 6 ? '<p class="meta">The 6 strongest of ' + near.length + '</p>' : ''));
  }
  document.addEventListener('click', event => {
    const target = event.target.closest('[data-work], [data-drill], [data-inspect], [data-back], [data-only], [data-rank-toggle], .country-shapes path.has-data');
    if (!target) return;
    const d = target.dataset;
    if (target.matches('.lb-rank')) { document.querySelectorAll('.lb-rank').forEach(row => row.setAttribute('aria-selected', String(row === target))); [...target.parentElement.children].forEach(row => { row.tabIndex = row === target ? 0 : -1; }); target.focus(); }
    if (d.work) work(d.work);
    else if (d.drill) { drill(d.drill, d.value); }
    else if (d.inspect) inspect(d.inspect);
    else if ('back' in d) works(...last);
    else if (d.only) { $('scope-kind').value = d.only; render(); }
    else if (d.rankToggle) { if (!open.delete(d.rankToggle)) open.add(d.rankToggle); render(); }
    else drill('countries', d.country);
  });

  /* A ranking is one stop of the Tab key: the arrows go through its rows, Enter shows the works. */
  document.querySelector('.dashboard-scroll').addEventListener('keydown', event => {
    if (!event.target.matches('.lb-rank')) return;
    const to = { ArrowDown: event.target.nextElementSibling, ArrowUp: event.target.previousElementSibling }[event.key];
    if (to) { event.preventDefault(); event.target.tabIndex = -1; to.tabIndex = 0; to.focus(); }
    else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.target.click(); }
  });

  /* ---------- filters, options, "…", one chart over the whole page ---------- */
  const popover = (button, panel) => SharedUI.popover({ button, panel, onChange: on => { if (!on) return; const at = button.getBoundingClientRect(); panel.style.left = at.left + 'px'; panel.style.top = at.bottom + 4 + 'px'; panel.querySelector('select:not(:disabled)').focus(); } });
  const filterPanel = popover($('scope-filter'), $('scope-panel')), netPanel = popover($('net-options'), $('net-panel'));
  $('scope-panel').addEventListener('change', render);
  $('net-panel').addEventListener('change', network);
  $('network-kind').addEventListener('change', network);
  $('network-search').addEventListener('input', list);
  $('scope-reset').onclick = () => { FILTERS.forEach(id => { $(id).value = ''; }); render(); };

  function save(name, type) {
    const block = document.querySelector('[data-chart="' + name + '"]'), note = name + '. ' + block.querySelector('.denominator').textContent;
    const table = block.querySelector('.lb-numbers table, #network-data table, #coverage');
    const text = type === 'csv' && table ? '# ' + note + '\n' + [...table.rows].map(row => [...row.cells].map(c => '"' + c.textContent.replace(/"/g, '""') + '"').join(',')).join('\n') : note;
    const link = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    link.href = url; link.download = name.toLowerCase().replace(/ /g, '-') + '.' + type; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function expand(block) {
    if (full) { full.classList.remove('is-full'); full.querySelector('.lb-restore').hidden = true; }
    const before = full; full = block;
    document.querySelector('.workbench').classList.toggle('lb-full-chart', !!block);
    if (block) { block.classList.add('is-full'); block.querySelector('.lb-restore').hidden = false; block.querySelector('.lb-restore').focus(); }
    else if (before) before.querySelector('[data-more]').focus();
  }
  document.querySelectorAll('.lb-restore').forEach(button => { button.onclick = () => expand(null); });
  SharedUI.escape(event => { if (full) { event.preventDefault(); expand(null); } }, '[role="menu"]:not([hidden]), .menu:not([hidden]), .nc:not([hidden])');
  document.querySelectorAll('[data-more]').forEach(button => {
    const id = button.dataset.more, block = button.closest('.analysis-block'), name = block.dataset.chart, numbers = $(id + '-numbers');
    menu(button, name, () => [
      full ? { label: 'Back to all', icon: 'minimize', key: 'Esc', act: () => expand(null) } : { label: 'Expand', icon: 'maximize', act: () => expand(block) },
      { label: 'Export', icon: 'download', sub: exportRows(name, id === 'network' ? [{ label: 'VOSviewer', icon: 'share', act: () => save(name, 'vosviewer.json') }] : [], save) },
      ...(numbers ? [{ label: 'Show the numbers', checked: !numbers.hidden, act: on => { numbers.hidden = !on; } }] : []),
      ...(id === 'citations' ? [{ sep: true }, ...['OpenAlex', 'Crossref'].filter(name => name !== provider).map(name => ({ label: 'Use the counts of ' + name, icon: 'refresh', act: () => { provider = name; render(); } }))] : []),
      ...(id === 'countries' ? [{ sep: true }, { label: countryView === 'map' ? 'Show as a list' : 'Show as a map', icon: countryView === 'map' ? 'table' : 'compass', act: () => { countryView = countryView === 'map' ? 'list' : 'map'; $('countries-map').hidden = countryView !== 'map'; $('countries-ranking').hidden = countryView === 'map'; } }] : []),
      ...(id === 'keywords' ? [{ sep: true }, { label: 'Open in Vocabulary', icon: 'tag', act: () => { location.href = 'keywords.html'; } }] : [])
    ]);
  });
  menu($('bib-more'), 'More', [
    { label: 'Complete this library…', icon: 'download', act: () => { location.href = 'library.html#complete'; } },
    { label: 'Export the works', icon: 'table', act: () => save('What is missing', 'csv') }
  ]);

  function setView(name) {
    view = name;
    ['charts', 'network', 'missing'].forEach(id => { $('view-' + id).hidden = id !== name; });
    document.querySelectorAll('[data-view]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.view === name)));
  }
  document.querySelectorAll('[data-view]').forEach(button => { button.onclick = () => { expand(null); setView(button.dataset.view); }; });
  function show() {
    const hash = location.hash.slice(1);
    $('network-view').value = hash === 'density' ? 'density' : 'links';
    if (hash === 'terms') $('network-kind').value = 'terms';
    if (hash === 'nothing') $('scope-kind').selectedIndex = 1;
    render();
    setView({ network: 'network', terms: 'network', 'net-options': 'network', density: 'network', missing: 'missing' }[hash] || 'charts');
    document.querySelector('.dashboard-loading').hidden = hash !== 'loading';
    document.querySelector('.dashboard-scroll').setAttribute('aria-busy', String(hash === 'loading'));
    if (hash === 'loading') $('scope-note').textContent = 'Counting again…';
    if (hash === 'filters') filterPanel.set(true);
    if (hash === 'net-options' || hash === 'terms') netPanel.set(true);
    if (hash === 'author') drill('authors', M.people[5]);
    if (hash === 'expanded') expand($('production-panel'));
    $('none-match').hidden = hash !== 'nothing'; $('none-yet').hidden = hash !== 'empty';
    if (hash === 'nothing' || hash === 'empty') ['charts', 'network', 'missing'].forEach(id => { $('view-' + id).hidden = true; });
  }
  $('none-clear').onclick = () => { $('scope-reset').click(); location.hash = ''; };
  window.addEventListener('hashchange', show);
  show();
})();
