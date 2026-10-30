/* Synthetic design fixture and pure calculations. No backend or network calls. */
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
  const collectionIds = { 'Bonded joints': 'thesis::C-0001', 'Fatigue models': 'thesis::C-0002', 'Test standards': 'thesis::C-0003', 'FE validation': 'thesis::C-0004' };
  const works = years.map((year, i) => {
    const sourceId = 'S-' + String(i + 1).padStart(4, '0');
    const authors = Array.from({ length: 2 + i % 3 }, (_, j) => (i + j * 3) % people.length);
    const versions = i % 11 === 0 ? 2 : 1;
    const collections = [i < 61 ? 'Bonded joints' : '', i >= 40 && i < 87 ? 'Fatigue models' : '', i >= 100 && i < 118 ? 'Test standards' : '', i >= 120 && i < 159 ? 'FE validation' : ''].filter(Boolean);
    return {
      id: 'thesis::' + sourceId, sourceId, libraryId: 'thesis', qualifiedRef: 'thesis::' + sourceId,
      title: titles[i % titles.length] + ' · study ' + (i + 1), year,
      kind: i % 17 === 0 ? null : i % 9 === 0 ? 'Report' : i % 5 === 0 ? 'Conference paper' : 'Journal article',
      venue: i % 13 === 0 ? null : venues[i % venues.length],
      collections, collectionIds: collections.map(name => collectionIds[name]),
      authors, versions,
      authorships: Array.from({ length: versions }, () => authors.map((author, j) => ({ author, organisation: i % 7 === 0 ? null : (author % 4), country: i % 9 === 0 || i % 7 === 0 ? null : author % 4 }))).flat(),
      keywords: i % 8 === 0 ? [] : [...new Set([keywords[i % 8], keywords[(i + 2) % 8], keywords[(i + 3) % 8]])],
      references: i % 6 === 0 ? [] : [...new Set([Math.max(0, i - 1), Math.max(0, i - 3), Math.max(0, i - 8)])].filter(x => x !== i).map(x => 'thesis::S-' + String(x + 1).padStart(4, '0')),
      snapshots: { OpenAlex: i % 4 === 0 ? null : (i * 17) % 223, Crossref: i % 3 === 0 ? null : (i * 11) % 137 }
    };
  });
  function scope(filters) {
    return works.filter(w => (!filters.collection || w.collections.includes(filters.collection) || w.collectionIds.includes(filters.collection)) && (!filters.since || (w.year !== null && w.year >= Number(filters.since))) && (!filters.kind || (w.kind || 'Unknown') === filters.kind));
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

/* All views share the same selection; these handlers only operate on the fixture. */
(function () {
  'use strict';
  const M = window.DashboardModel;
  const $ = id => document.getElementById(id);
  const filters = ['scope-collection', 'scope-since', 'scope-kind'];
  let selected = [], currentNetwork, maximized = false, previousScroll = 0;
  const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  function rows(host, data, denominator, unit, drill) {
    $(host).innerHTML = data.length ? data.map(([label, count], i) => '<li><span class="rank-number">' + (i+1) + '</span><span class="rank-label">' + (drill ? '<button class="rank-link" data-drill="' + drill + '" data-value="' + escape(label) + '">' + escape(label) + '</button>' : escape(label)) + '<span class="rank-track"><span style="width:' + (100*count/Math.max(1,denominator)) + '%"></span></span></span><b>' + count + '</b><span class="rank-unit">' + unit + '</span></li>').join('') : '<li>No data in this selection.</li>';
  }
  function note(id, value) { $(id).textContent = value; }
  function render() {
    selected = M.scope({collection: $('scope-collection').value, since: $('scope-since').value, kind: $('scope-kind').value});
    const s = M.summary(selected, $('citation-provider').value), n = s.total, a = s.authorships.length;
    const missingYear = M.scope({collection: $('scope-collection').value, kind: $('scope-kind').value}).filter(w => !w.year).length;
    note('scope-note', n + ' selected works · Partial results: Group shared is unavailable; project totals are incomplete. 1 of 2 project libraries contributed. ' + ( $('scope-since').value ? missingYear + ' undated works excluded by temporal filter.' : (n-s.dated) + ' undated works included in totals, excluded from production chart.'));
    const period = s.years.length ? s.years[0][0] + '–' + s.years[s.years.length-1][0] : 'No dated works';
    $('kpis').innerHTML = [['Selected works', n, 'distinct sources'], ['Publication period', period, s.dated + '/' + n + ' dated works'], ['Represented authors', s.represented, a + ' version-level authorships'], ['Venues', s.venues.length, selected.filter(w => w.venue).length + '/' + n + ' works with venue'], ['Citation snapshots', s.cited.length + '/' + n, $('citation-provider').value + ' · 2026-10-24']].map(x => '<div><dt>'+x[0]+'</dt><dd>'+x[1]+'</dd><span>'+x[2]+'</span></div>').join('');
    const max = Math.max(1, ...s.years.map(x => x[1]));
    $('production-chart').innerHTML = '<svg viewBox="0 0 580 190" role="img" aria-label="Works by earliest issued year; exact values in table below"><line x1="30" y1="155" x2="570" y2="155" class="axis"/>' + s.years.map(([year,count],i) => { const width=530/Math.max(1,s.years.length), x=35+i*width, h=count/max*110; return '<g><title>'+year+': '+count+' works</title><rect x="'+x+'" y="'+(155-h)+'" width="'+(width-9)+'" height="'+h+'"/><text x="'+(x+(width-9)/2)+'" y="'+(148-h)+'" text-anchor="middle">'+count+'</text><text x="'+(x+(width-9)/2)+'" y="177" text-anchor="middle">'+String(year).slice(2)+'</text></g>'; }).join('') + '</svg>';
    note('production-note', s.dated + '/' + n + ' works plotted; ' + (n-s.dated) + ' lack a year. Earliest parsable issued version; 2026 partial to 2026-10-25. Axis: year (20xx) / works.');
    $('production-table').innerHTML = s.years.map(x => '<tr><th scope="row">'+x[0]+'</th><td>'+x[1]+'</td></tr>').join('');
    rows('types-list', s.kinds, n, 'works', 'kind');
    note('types-note', n + ' works; ' + selected.filter(w => !w.kind).length + ' unknown kind. Each work counts once. Click a kind to scope all panels.');
    rows('venues-list', s.venues, n, 'works', 'venue');
    note('venues-note', selected.filter(w => w.venue).length + '/' + n + ' works with venue; ' + selected.filter(w => !w.venue).length + ' missing. One declared container per work in fixture.');
    rows('authors-list', s.authors.slice(0,5), a, 'authorships', 'author');
    note('authors-note', 'Top 5 of ' + s.represented + ' authors · ' + a + ' version-level authorships, none excluded. Repeated versions count again; not unique papers. ' + new Set(s.authorships.filter(x => x.author % 4 === 0).map(x => x.author)).size + ' represented authors lack ORCID.');
    const inst = s.authorships.filter(x => x.organisation !== null).length, country = s.authorships.filter(x => x.country !== null).length;
    rows('institutions-list', s.institutions, a, 'authorships', 'institution');
    note('institutions-note', inst + '/' + a + ' authorships with affiliation; ' + (a-inst) + ' missing. Once per institution per authorship; fixture affiliations all resolved.');
    rows('countries-list', s.countries, a, 'authorships', 'country');
    note('countries-note', country + '/' + a + ' authorships with country; ' + (a-country) + ' missing. Countries of affiliations, not nationality.');
    rows('keywords-list', s.keywords.slice(0,10), n, 'works', 'keyword');
    note('keywords-note', selected.filter(w => w.keywords.length).length + '/' + n + ' works with usable keywords; ' + selected.filter(w => !w.keywords.length).length + ' missing. Top 10. Once per source per normal form; rows overlap. Library metadata, not project concepts or themes.');
    const provider = $('citation-provider').value;
    const ordered = [...s.cited].sort((a,b) => b.snapshots[provider]-a.snapshots[provider] || a.id.localeCompare(b.id));
    $('cited-table').innerHTML = ordered.slice(0,5).map(w => '<tr><td><button class="rank-link" data-work="'+w.id+'">'+escape(w.title)+'</button><small>'+w.id+' · '+(w.year || 'undated')+'</small></td><td>'+w.snapshots[provider]+'</td></tr>').join('') || '<tr><td colspan="2">No snapshots for this selection.</td></tr>';
    rows('snapshot-list', ['0','1–9','10–49','50–99','100+'].map(bin => [bin, s.bins.find(x => x[0]===bin)?.[1] || 0]), s.cited.length, 'works');
    note('citations-note', s.cited.length + '/' + n + ' works with ' + provider + ' count as of 2026-10-24; ' + (n-s.cited.length) + ' missing, not zero. Provider snapshots are never added together. Ranking: top 5.');
    const coverage = [['Publication year',s.dated],['Work kind',selected.filter(w=>w.kind).length],['Venue',selected.filter(w=>w.venue).length],['Keywords',selected.filter(w=>w.keywords.length).length],['Stored references',selected.filter(w=>w.references.length).length],['Citation snapshot ('+provider+')',s.cited.length]];
    $('coverage-table').innerHTML = coverage.map(([label,count]) => '<tr><th scope="row">'+label+'</th><td>'+count+'/'+n+'</td><td>'+(n-count)+'</td></tr>').join('');
    renderNetwork();
  }
  // Breadth-first layers of observed connections; never inferred communities.
  function relationLayout(items, links) {
    const ids = new Set(items.map(item => item.id)), neighbours = new Map();
    links.forEach(link => {
      if (!ids.has(link.a) || !ids.has(link.b) || link.a === link.b) return;
      [[link.a, link.b], [link.b, link.a]].forEach(([a,b]) => {
        if (!neighbours.has(a)) neighbours.set(a, new Set());
        neighbours.get(a).add(b);
      });
    });
    const order = (a,b) => neighbours.get(b).size - neighbours.get(a).size || a.localeCompare(b);
    const unseen = new Set([...neighbours.keys()].sort(order)), components = [];
    while (unseen.size) {
      let layer = [unseen.values().next().value];
      unseen.delete(layer[0]);
      const layers = [];
      while (layer.length) {
        layers.push(layer);
        const next = [];
        layer.forEach(id => [...neighbours.get(id)].sort(order).forEach(neighbour => { if (unseen.delete(neighbour)) next.push(neighbour); }));
        layer = next.sort(order);
      }
      components.push(layers);
    }
    const positions = new Map();
    components.forEach((layers, component) => layers.forEach((layer, depth) => layer.forEach((id,index) => {
      positions.set(id, {x: layers.length === 1 ? 300 : 55 + depth * 490 / (layers.length - 1), y: 35 + (component + (index + .5) / layer.length) * 260 / components.length});
    })));
    return positions;
  }
  function inspectNode(id) {
    const node = currentNetwork.nodes.find(n => n.id === id);
    if (!node) return;
    const links = currentNetwork.links.filter(link => link.a === id || link.b === id);
    note('network-selection', node.label + ' · ' + node.weight + ' occurrences · ' + links.length + ' retained links. Inspect the labeled endpoints and strengths in the retained links table.');
  }
  function renderNetwork() {
    const kind=$('network-kind').value, entity=$('network-entity').value;
    $('network-entity').disabled = kind !== 'coauthorship';
    note('entity-note', kind === 'coauthorship' ? 'Select authors, organisations or affiliation countries.' : kind === 'keyword-cooccurrence' ? 'Nodes: keyword normal forms; no concept expansion.' : 'Nodes: selected works. Citation edges are undirected; reciprocal citations sum.');
    currentNetwork = M.network(selected,kind,entity,$('network-counting').value,Number($('network-occurrences').value),Number($('network-strength').value));
    const g=currentNetwork, shown=g.nodes.slice(0,20), ids=new Set(shown.map(n=>n.id)), links=g.links.filter(l=>ids.has(l.a)&&ids.has(l.b));
    const positions = relationLayout(shown, links), labels = new Map(g.nodes.map(n => [n.id, n.label]));
    note('network-note', g.counted+'/'+g.denominator+' works counted · '+g.missing+' missing metadata · '+g.links.length+' retained links. Display: '+positions.size+'/'+g.nodes.length+' connected nodes, '+links.length+'/'+g.links.length+' retained links. Provider completeness unknown.');
    $('net-chart').innerHTML='<svg viewBox="0 0 600 330" role="group" aria-label="'+escape(kind)+'; connection-based layout, not inferred communities. Inspect numbered nodes and links below."><g id="network-transform">'+links.map(l=>{const a=positions.get(l.a),b=positions.get(l.b);return '<line class="network-edge" x1="'+a.x+'" y1="'+a.y+'" x2="'+b.x+'" y2="'+b.y+'" stroke-width="'+(1+Math.min(3,l.weight))+'"><title>'+escape(labels.get(l.a)+' — '+labels.get(l.b))+': '+l.weight.toFixed(3)+'</title></line>';}).join('')+shown.map((n,i)=>{const p=positions.get(n.id);if(!p)return '';return '<g role="button" tabindex="0" data-inspect="'+escape(n.id)+'" aria-label="Inspect '+escape(n.label)+'"><circle cx="'+p.x+'" cy="'+p.y+'" r="'+(5+Math.min(12,Math.sqrt(n.weight)))+'"><title>'+escape(n.label)+': '+n.weight+' source occurrences</title></circle><text x="'+p.x+'" y="'+(p.y-18)+'" text-anchor="middle">'+(i+1)+'</text></g>';}).join('')+'</g></svg>';
    $('network-data').innerHTML='<table class="analysis-table"><caption>Retained nodes</caption><thead><tr><th>Figure</th><th>Node</th><th>Occurrences</th></tr></thead><tbody>'+g.nodes.map(n=>'<tr><td>'+(positions.has(n.id)?shown.findIndex(item=>item.id===n.id)+1:'Not plotted')+'</td><td><button class="rank-link" data-inspect="'+escape(n.id)+'">'+escape(n.label)+'</button></td><td>'+n.weight+'</td></tr>').join('')+'</tbody></table><table class="analysis-table"><caption>Retained links</caption><thead><tr><th>From</th><th>To</th><th>Strength</th></tr></thead><tbody>'+g.links.map(l=>'<tr><td>'+escape(labels.get(l.a))+'</td><td>'+escape(labels.get(l.b))+'</td><td>'+l.weight.toFixed(3)+'</td></tr>').join('')+'</tbody></table>'+(!g.links.length?'<p>No retained links.</p>':'');
    $('network-technical').innerHTML='<dl class="network-facts"><dt>Threshold exclusions</dt><dd>'+g.droppedItems+' nodes / '+g.droppedLinks+' links</dd><dt>Display omissions</dt><dd>'+(g.nodes.length-shown.length)+' nodes / '+(g.links.length-links.length)+' links; at most 20 nodes by occurrences before hiding isolates</dd><dt>Provider completeness</dt><dd>Unknown. Stored references may be incomplete; missing is not zero.</dd><dt>Counting</dt><dd>'+($('network-counting').value==='full'?'Full: each observed pair contributes 1.':'Fractional: pairs contribute 1/(n−1); citation 1/outdegree; coupling 1/(selected citing works−1).')+'</dd><dt>Provenance</dt><dd>Synthetic design fixture, not live library data. Full retained data is included in the JSON export.</dd></dl>';
    if (!positions.size) $('net-chart').innerHTML='<p class="dashboard-empty"><strong>No relationships to display</strong><br>No links between displayed nodes meet this selection and its thresholds. Retained nodes and links remain available below and in the export.</p>';
    if (!shown.length) $('net-chart').innerHTML='<p class="dashboard-empty">No nodes meet these thresholds. Lower thresholds or reset the selection.</p>';
    zoom=1;dx=0;dy=0;
    note('network-selection','Focus the figure: + / − zoom, arrow keys pan. Fit resets; Escape restores the layout.');
  }
  function setMax(on) {
    if (on) previousScroll = document.querySelector('.dashboard-scroll').scrollTop;
    maximized=on;
    document.querySelector('.workbench').classList.toggle('is-dashboard-max',on);
    $('net-max').setAttribute('aria-pressed',String(on));
    $('net-max').setAttribute('aria-label',on?'Restore network layout (Escape)':'Expand network (Escape to return)');
    $('net-max').querySelector('use').setAttribute('href',on?'#i-minimize':'#i-maximize');
    document.querySelector('.dashboard-scroll').scrollTop = on ? 0 : previousScroll;
    $('net-max').focus();
  }
  function download(filename, data, type) {
    const url=URL.createObjectURL(new Blob([data],{type}));
    const link=document.createElement('a');link.href=url;link.download=filename;link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  filters.concat(['citation-provider']).forEach(id=>$(id).addEventListener('change',render));
  ['network-kind','network-entity','network-counting','network-occurrences','network-strength'].forEach(id=>$(id).addEventListener('change',renderNetwork));
  $('scope-reset').addEventListener('click',()=>{filters.forEach(id=>$(id).value='');render();});
  $('net-max').addEventListener('click',()=>setMax(!maximized));
  $('net-fit').addEventListener('click',()=>{const g=$('network-transform');if(g)g.removeAttribute('transform');note('network-selection','Fit restored the schematic view.');});
  let zoom=1, dx=0, dy=0;
  function moveGraph() { const g=$('network-transform');if(g)g.setAttribute('transform','translate('+dx+' '+dy+') translate(300 165) scale('+zoom+') translate(-300 -165)'); }
  $('net-chart').addEventListener('keydown',e=>{if(!['+','=','-','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();if(e.key==='+'||e.key==='=')zoom=Math.min(3,zoom+.2);if(e.key==='-')zoom=Math.max(.4,zoom-.2);if(e.key==='ArrowLeft')dx-=20;if(e.key==='ArrowRight')dx+=20;if(e.key==='ArrowUp')dy-=20;if(e.key==='ArrowDown')dy+=20;moveGraph();});
  $('net-fit').addEventListener('click',()=>{zoom=1;dx=0;dy=0;moveGraph();});
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||document.querySelector('[role="menu"]:not([hidden]), .nc:not([hidden]), #tasks:not([hidden])'))return;
    if($('work-dialog').open){$('work-dialog').close();return;}
    if(maximized){e.preventDefault();setMax(false);}
  });
  $('dashboard-export').addEventListener('click',()=>{
    const data={caption:'Synthetic design fixture, not current-library data',filters:Object.fromEntries(filters.map(id=>[id,$(id).value])),unit:'distinct source works; authorship metrics version-level',provider:$('citation-provider').value,asOf:'2026-10-24',works:selected};
    download('bibliometrics-sample.json',JSON.stringify(data,null,2),'application/json');
  });
  $('network-export').addEventListener('click',()=>download('network-sample.json',JSON.stringify({caption:'Synthetic fixture; schematic positions; provider completeness unknown',kind:$('network-kind').value,entity:$('network-entity').value,counting:$('network-counting').value,minOccurrences:$('network-occurrences').value,minStrength:$('network-strength').value,...currentNetwork},null,2),'application/json'));
  document.querySelector('.dashboard-scroll').addEventListener('click',e=>{
    const inspected=e.target.closest('[data-inspect]');
    if(inspected){inspectNode(inspected.dataset.inspect);return;}
    const work=e.target.closest('[data-work]'),drill=e.target.closest('[data-drill]');
    if(drill&&drill.dataset.drill==='kind'){$('scope-kind').value=drill.dataset.value;render();return;}
    if(!work&&!drill)return;
    const type=drill?.dataset.drill,value=drill?.dataset.value;
    const matches=work?selected.filter(w=>w.id===work.dataset.work):selected.filter(w=>type==='venue'?w.venue===value:type==='author'?w.authorships.some(a=>M.people[a.author]===value):type==='institution'?w.authorships.some(a=>M.organisations[a.organisation]===value):type==='country'?w.authorships.some(a=>M.countries[a.country]===value):w.keywords.includes(value));
    note('work-dialog-title',work?'Sample work details':value+' · '+matches.length+' selected works');
    $('work-dialog-body').innerHTML=matches.map(w=>'<li><b>'+escape(w.title)+'</b><p>'+w.id+' · '+(w.year||'No year')+' · '+(w.kind||'Unknown kind')+' · '+(w.venue||'No venue')+'</p><p>'+w.authorships.length+' version-level authorships · '+w.versions+' version(s) · '+w.references.length+' stored references</p></li>').join('');
    $('work-dialog').showModal();
  });
  $('net-chart').addEventListener('keydown',e=>{const target=e.target?.closest('[data-inspect]');if(target&&(e.key==='Enter'||e.key===' ')){e.preventDefault();inspectNode(target.dataset.inspect);}});
  render();
})();
