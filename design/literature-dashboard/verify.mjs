/* Finite offline structural, arithmetic, scope, script and interaction checks. No writes. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const canonical = fs.readFileSync('docs/design/mockups/library-bibliometrics.html','utf8');
const preview = fs.readFileSync('design/literature-dashboard/01-dashboard.html','utf8');
const script = fs.readFileSync('design/literature-dashboard/dashboard.js','utf8');
const manifest = JSON.parse(fs.readFileSync('design/literature-dashboard/design.json','utf8'));
let assertions = 0;
function check(condition, message) { assert.ok(condition, message); assertions++; }
check(manifest.feature === 'odd/tasks/literature-completion.md', 'feature locator');
for (const art of manifest.artboards) check(fs.existsSync(path.join('design/literature-dashboard',art.file)) && art.width===1600 && art.height===1000,'manifest artboard');
for (const match of preview.matchAll(/<(?:script|link|iframe|img)\b[^>]*(?:src|href)="([^"]+)"/g)) throw new Error('Preview external asset: '+match[1]);
check(!/@import|url\s*\(/.test(preview),'no CSS asset requests');
check(!/<iframe\b/.test(preview),'no iframe');
for (const match of preview.matchAll(/\bhref="([^"#][^"]*\.html(?:#[^"]*)?)"/g)) check(fs.existsSync(path.resolve('design/literature-dashboard',match[1].split('#')[0])),'preview navigation '+match[1]);
for (const match of canonical.matchAll(/<(?:script|link)\b[^>]*(?:src|href)="([^":]+)"/g)) check(fs.existsSync(path.resolve('docs/design/mockups',match[1])),'canonical resource '+match[1]);
const dashboard = text => text.split('<!-- dashboard:start -->')[1].split('<!-- dashboard:end -->')[0];
const idsInMarkup = text => [...text.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
check(dashboard(canonical)===dashboard(preview).replaceAll('../../docs/design/mockups/',''),'identical dashboard content');
// The two HTML mockups carry self-contained interaction scripts; dashboard.js is the synthetic model exercised by the VM checks below, not an imported asset.
const inlineScriptCount = text => [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].length;
check(inlineScriptCount(canonical) > 0 && inlineScriptCount(preview) > 0,'canonical and preview contain inline interaction scripts');
for (const name of ['theme.js','notify.js']) {
  check(canonical.includes('src="'+name+'"'),'canonical shared '+name);
  check(preview.replaceAll('../../docs/design/mockups/','').includes(fs.readFileSync('docs/design/mockups/'+name,'utf8')),'preview shared '+name);
}
const tokens=fs.readFileSync('docs/design/tokens.css','utf8');
check(preview.includes(tokens),'exact light/dark/system token source');
check(fs.readFileSync('design/system.html','utf8').includes(tokens),'system board tokens');
const tokenNames = new Set([...tokens.matchAll(/(--[\w-]+):/g)].map(x=>x[1]));
const css=fs.readFileSync('docs/design/mockups/library.css','utf8').split('/* ---------- Bibliometrics dashboard')[1];
for(const v of css.matchAll(/var\((--[\w-]+)/g)) check(tokenNames.has(v[1]),'source token '+v[1]);
check(!/#[0-9a-f]{3,8}\b/i.test(css),'no dashboard hex colors');
for(const family of ['font-sans','font-serif','font-mono']) check(preview.includes(tokens.match(new RegExp('--'+family+':[^;]+;'))[0]),'exact font '+family);
for (const [name,html] of [['canonical',canonical],['preview',preview],['system',fs.readFileSync('design/system.html','utf8')]]) {
  const ids=idsInMarkup(html);
  check(ids.length===new Set(ids).size,name+' unique IDs');
  for(const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) new vm.Script(match[1],{filename:name});
}
check((dashboard(canonical).match(/class="analysis-block/g)||[]).length===10,'ten analytical blocks');
check(!fs.readFileSync('docs/design/mockups/library.html','utf8').includes('id="bars-chart"'),'References remains chart-free');

// S8: only one workbench level. Search modes and dock panels remain independent.
const navigationScript = fs.readFileSync('design/literature-dashboard/navigation.js','utf8');
const routes = ['library.html','library-bibliometrics.html','library-manager.html#libraries','library-manager.html#same-work','folder-import.html'];
const labels = ['References','Bibliometrics','Libraries','Same work','Import'];
const pages = new Map();
for (const [file,active] of [['library.html',0],['library-bibliometrics.html',1],['library-chart.html',1],['library-manager.html',2],['folder-import.html',4],['discover.html',-1]]) {
  const html = fs.readFileSync('docs/design/mockups/'+file,'utf8'); pages.set(file,html);
  const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/)[1];
  const navs = [...main.matchAll(/<nav class="tabbar library-views"[^>]*>([\s\S]*?)<\/nav>/g)];
  check(navs.length===1,file+' one functional row');
  check(!/aria-label="Open views"|tab-close|cohesive zone fatigue, 2019\+/.test(main),file+' no instance/search/close tabs');
  check((main.match(/class="tabbar/g)||[]).length===1,file+' no second workbench tabbar');
  const links = [...navs[0][1].matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)];
  check(links.length===5,file+' five functional links');
  links.forEach((link,i)=>{
    const attrs=link[1],target=attrs.match(/href="([^"]+)"/)[1];
    check(target===routes[i] && attrs.includes('aria-label="'+labels[i]+'"') && attrs.includes('role="tab"'),file+' canonical '+labels[i]);
    check(attrs.includes('aria-selected="'+String(i===active)+'"') && attrs.includes('aria-current="page"')===(i===active),file+' current '+labels[i]);
    check(fs.existsSync('docs/design/mockups/'+target.split('#')[0]),file+' route exists '+target);
    const controls=attrs.match(/aria-controls="([^"]+)"/);
    if(controls) check(html.includes('id="'+controls[1]+'"'),file+' local panel '+controls[1]);
  });
  for(const icon of navs[0][1].matchAll(/<use href="#([^"]+)"/g)) check(html.includes('id="'+icon[1]+'"'),file+' functional icon '+icon[1]);
  check(html.includes(navigationScript),file+' shared navigation controller');
  check(html.includes('id="library-context-unavailable"'),file+' honest sidebar context limitation');
  check(html.includes('aria-disabled="true" aria-describedby="library-context-unavailable"'),file+' alternate context disabled');
  const ids=idsInMarkup(html);
  check(ids.length===new Set(ids).size,file+' unique IDs');
  for(const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) { new vm.Script(match[1],{filename:file}); assertions++; }
  check(html.includes('aria-label="Dock panels"') && html.includes('src="theme.js"') && html.includes('src="notify.js"'),file+' shell controls preserved');
}
for(const target of routes.filter(x=>x.includes('#'))) check(pages.get('library-manager.html').includes(target.endsWith('#same-work')?'id="panel-same"':'id="panel-libraries"'),'manager hash has panel '+target);
check(!/<label>Library<select/.test(canonical),'no redundant dashboard library switcher');
const libraryTree = canonical.match(/<ul class="tree" role="tree" aria-label="Libraries and collections">([\s\S]*?)<\/ul>/)?.[1] ?? '';
check(libraryTree.includes('All libraries in the path') && /aria-selected="true"/.test(libraryTree),'project aggregate is the selected library context');
check(libraryTree.includes('Group shared') && canonical.includes('Group shared is included in the project path but unavailable'),'unavailable project library is disclosed');
check(canonical.includes('Inbox is registered but not selected in project.yaml, so it is excluded'),'registry-only library is explicitly excluded');
check(canonical.includes('value="thesis::C-0001">thesis · Bonded joints'),'collection filter identifies library and collection');
check(pages.get('discover.html').includes('aria-label="How to search"'),'Discover task modes remain');
for(const mode of ['ask','sources','build']) check(pages.get('discover.html').includes('id="mode-tab-'+mode+'"') && pages.get('discover.html').includes('id="mode-'+mode+'"'),'Discover '+mode+' control and panel');
for(const file of ['library.html','library-bibliometrics.html']) check(pages.get(file).includes('href="discover.html"'),'existing Discover sidebar route '+file);
check(pages.get('library-chart.html').includes('<h1 id="xl-heading">Publications per year</h1>') && pages.get('library-chart.html').includes('aria-label="Collapse chart and return to Bibliometrics"'),'expanded title/Collapse preserved');
check(preview.includes(navigationScript),'preview shared navigation controller');
for(const route of routes) check(preview.includes('href="../../docs/design/mockups/'+route+'"'),'preview canonical functional route '+route);

// Execute the actual fixture and handlers against a tiny event/DOM double, not a browser.
class Element {
  constructor(id,value='') { this.id=id;this.value=value;this.innerHTML='';this.textContent='';this.listeners={};this.attrs={};this.hidden=false;this.open=false;this.scrollTop=0;this.offsetTop=900;this.focused=false; }
  addEventListener(name,fn) { (this.listeners[name]??=[]).push(fn); }
  fire(name,event={}) { for(const fn of this.listeners[name]||[]) fn({preventDefault(){},...event}); }
  setAttribute(k,v) { this.attrs[k]=v; }
  removeAttribute(k) { delete this.attrs[k]; }
  querySelector() { return this.use??=new Element('use'); }
  focus() { this.focused=true; }
  showModal() { this.open=true; }
  close() { this.open=false; }
}
// Navigation key handling and hash/back-forward synchronization (DOM double only).
for(const initialHash of ['#libraries','#same-work','#folder-ok','#folder-bad']) {
  const links=['tab-references','tab-bibliometrics','tab-libraries','tab-same','tab-import'].map(id=>new Element(id));
  const panels={'panel-libraries':new Element('panel-libraries'),'panel-same':new Element('panel-same')};
  const events={},location={hash:initialHash};
  const navContext={location,window:{addEventListener(name,fn){events[name]=fn;}},document:{querySelector(){return {querySelectorAll(){return links;}};},getElementById(id){return panels[id];}}};
  vm.runInNewContext(navigationScript,navContext,{timeout:1000});
  const same=initialHash==='#same-work';
  check(panels['panel-libraries'].hidden===same && panels['panel-same'].hidden===!same,'manager initial hash '+initialHash);
  check(links.filter(x=>x.attrs['aria-current']==='page').length===1 && links[same?3:2].attrs['aria-selected']==='true','manager single selected/current '+initialHash);
  location.hash=same?'#libraries':'#same-work';events.hashchange();
  check(panels['panel-libraries'].hidden===!same && panels['panel-same'].hidden===same && links[same?2:3].attrs['aria-current']==='page','manager hash change/back-forward '+initialHash);
  links[0].fire('keydown',{key:'ArrowLeft'});check(links[4].focused && links[4].tabIndex===0,'navigation left wraps');
  links[4].fire('keydown',{key:'Home'});check(links[0].focused && links[0].tabIndex===0,'navigation Home');
  links[0].fire('keydown',{key:'End'});check(links[4].tabIndex===0,'navigation End');
  links[4].fire('keydown',{key:'ArrowRight'});check(links[0].tabIndex===0 && links.filter(x=>x.tabIndex===0).length===1,'navigation right wraps/single tab stop');
  check(location.hash===(same?'#libraries':'#same-work'),'arrow focus never changes function');
}
const elements=new Map();
for(const m of canonical.matchAll(/\bid="([^"]+)"/g)) elements.set(m[1],new Element(m[1]));
for(const m of canonical.matchAll(/<select\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)) {
 const options=[...m[2].matchAll(/<option([^>]*)>([^<]*)<\/option>/g)];
 const option=options.find(o=>/\bselected\b/.test(o[1]))||options[0];
 elements.get(m[1]).value=/value="([^"]*)"/.exec(option[1])?.[1]??option[2];
}
const classes=new Set(),scroll=new Element('scroll'),events={};
const workbench={classList:{toggle(name,on){on?classes.add(name):classes.delete(name);}}};
const document={
 getElementById(id){if(!elements.has(id))elements.set(id,new Element(id));return elements.get(id);},
 querySelector(selector){return selector==='.workbench'?workbench:selector==='.dashboard-scroll'?scroll:null;},
 addEventListener(name,fn){(events[name]??=[]).push(fn);},
 createElement(){return {click(){}};}
};
const context={window:{},document,console,Blob,URL,setTimeout};
vm.runInNewContext(script,context,{timeout:5000});
const M=context.window.DashboardModel;
const el=id=>elements.get(id);
check(M.works.length===214,'214 source works');
check(M.works.every(w => w.libraryId === 'thesis' && w.qualifiedRef === 'thesis::' + w.sourceId && w.id === w.qualifiedRef && w.references.every(ref => ref.startsWith('thesis::'))),'work and reference rows retain library-qualified attribution');
check(M.scope({collection:'thesis::C-0001'}).length===61,'library-qualified collection filter resolves to its collection');
check(el('scope-note').textContent.includes('Partial results') && el('scope-note').textContent.includes('Group shared') && el('scope-note').textContent.includes('totals are incomplete'),'aggregate omission warning is explicit');
check(M.summary(M.works,'OpenAlex').dated===202,'202 dated + 12 undated');
const sum=rows=>rows.reduce((n,x)=>n+x[1],0);
let scopes=0,networks=0;
for(const collection of ['', 'Bonded joints','Fatigue models','Test standards','FE validation'])
for(const since of ['', '2019','2023'])
for(const kind of ['', 'Journal article','Conference paper','Report','Unknown']) {
 const selected=M.scope({collection,since,kind});scopes++;
 check(selected.every(w=>(!collection||w.collections.includes(collection))&&(!since||(w.year!==null&&w.year>=Number(since)))&&(!kind||(w.kind||'Unknown')===kind)),'scope predicates');
 for(const provider of ['OpenAlex','Crossref']) {
  const s=M.summary(selected,provider),a=s.authorships;
  check(sum(s.years)===s.dated && s.dated<=s.total,'year denominator');
  check(sum(s.kinds)===s.total,'type partition');
  check(sum(s.venues)===selected.filter(w=>w.venue).length,'venue partition');
  check(sum(s.authors)===a.length,'version authorship units');
  check(sum(s.institutions)===a.filter(x=>x.organisation!==null).length,'institution denominator');
  check(sum(s.countries)===a.filter(x=>x.country!==null).length,'country denominator');
  check(sum(s.bins)===s.cited.length && s.cited.length<=s.total,'snapshot partition, one provider');
  check(sum(s.keywords)===selected.reduce((n,w)=>n+w.keywords.length,0),'keyword incidences');
  check(s.keywords.every(x=>x[1]<=s.total),'keyword distinct sources');
 }
 for(const kind of ['coauthorship','keyword-cooccurrence','citation','cocitation','bibliographic-coupling'])
 for(const counting of ['full','fractional']) {
  const g=M.network(selected,kind,'author',counting,1,0);networks++;
  check(g.counted+g.missing===selected.length,'network coverage');
  check(g.links.every(l=>g.nodes.some(n=>n.id===l.a)&&g.nodes.some(n=>n.id===l.b)&&l.a!==l.b&&Number.isFinite(l.weight)&&l.weight>0),'network links');
  const reduced=M.network(selected,kind,'author',counting,5,2);
  check(reduced.nodes.length+reduced.droppedItems===g.nodes.length,'node threshold accounting');
  check(reduced.links.length+reduced.droppedLinks===g.links.length,'edge threshold accounting');
 }
}
for(const [collection,count] of [['Bonded joints',61],['Fatigue models',47],['Test standards',18],['FE validation',39]]) check(M.scope({collection}).length===count,'sidebar collection agreement');
// Tiny independent expected network: verifies meanings, not just self-consistency.
const toy=[
 {id:'a',year:2020,authors:[0,1,2],authorships:[{author:0,organisation:0,country:0}],keywords:['x','y','z'],references:['b','c']},
 {id:'b',year:2019,authors:[0,1],authorships:[],keywords:['x','y'],references:['c']},
 {id:'c',year:2018,authors:[],authorships:[],keywords:[],references:[]}
];
check(M.network(toy,'coauthorship','author','full',0,0).links.find(l=>l.a===M.people[0]&&l.b===M.people[1])?.weight===2,'full pair accumulation');
check(M.network(toy,'keyword-cooccurrence','author','fractional',0,0).links.find(l=>l.a==='x'&&l.b==='y')?.weight===1.5,'fractional pairs');
check(M.network(toy,'citation','author','fractional',0,0).links.find(l=>l.a==='a'&&l.b==='b')?.weight===.5,'fractional citation outdegree');
check(M.network(toy,'cocitation','author','full',0,0).links[0].weight===1,'cocitation shared citer');
check(M.network(toy,'bibliographic-coupling','author','full',0,0).links[0].weight===1,'coupling shared reference');
for(const entity of ['organisation','country']) check(M.network(toy,'coauthorship',entity,'full',0,0).counted===1,'coauthor entity coverage');
// S11/S12: exercise the real renderer, not a source-string-only claim.
check(el('net-chart').innerHTML.includes('role="button"') && !el('net-chart').innerHTML.includes('circular schematic'),'connected numbered nodes are inspectable');
check(el('network-data').innerHTML.includes('<caption>Retained nodes</caption>') && el('network-data').innerHTML.includes('<caption>Retained links</caption>'),'structured retained network tables');
check(el('network-technical').innerHTML.includes('Threshold exclusions') && el('network-technical').innerHTML.includes('Provider completeness'),'structured technical details');
const originalNetwork = M.network;
M.network = (...args) => ({...originalNetwork(...args), links: []});
el('network-kind').fire('change');
check(el('net-chart').innerHTML.includes('No relationships to display') && !el('net-chart').innerHTML.includes('<circle'),'zero links never plots disconnected points');
check(el('network-data').innerHTML.includes('Not plotted') && el('network-data').innerHTML.includes('No retained links.'),'unplotted nodes remain inspectable');
M.network = originalNetwork;
el('network-kind').fire('change');
const initial=el('kpis').innerHTML;
el('scope-collection').value='Bonded joints';el('scope-collection').fire('change');
check(el('kpis').innerHTML!==initial && el('kpis').innerHTML.includes('61'),'collection changes rendered KPI');
el('scope-since').value='2023';el('scope-since').fire('change');
check(el('scope-note').textContent.includes('0 selected works') && el('net-chart').innerHTML.includes('No nodes'),'empty state');
el('scope-reset').fire('click');check(el('kpis').innerHTML===initial,'reset restores all panels');
el('citation-provider').value='Crossref';el('citation-provider').fire('change');
check(el('citations-note').textContent.includes('Crossref') && el('kpis').innerHTML.includes('Crossref'),'provider synchronized');
el('net-max').fire('click');check(classes.has('is-dashboard-max')&&el('net-max').attrs['aria-pressed']==='true'&&el('net-max').focused,'expand state and focus');
for(const fn of events.keydown)fn({key:'Escape',preventDefault(){}});
check(!classes.has('is-dashboard-max')&&el('net-max').attrs['aria-pressed']==='false'&&el('net-max').focused,'Escape restores and focuses');
el('net-chart').fire('keydown',{key:'+'});check(el('network-transform').attrs.transform.includes('scale(1.2)'),'keyboard zoom');
el('net-chart').fire('keydown',{key:'ArrowRight'});check(el('network-transform').attrs.transform.includes('translate(20 0)'),'keyboard pan');
el('net-fit').fire('click');check(el('network-transform').attrs.transform.includes('scale(1)')&&el('network-transform').attrs.transform.includes('translate(0 0)'),'Fit resets');
const target={closest(selector){return selector==='[data-drill]'?{dataset:{drill:'venue',value:'Composite Structures'}}:null;}};
scroll.fire('click',{target});check(el('work-dialog').open&&el('work-dialog-body').innerHTML.includes('Composite Structures'),'drill-down modal');
for(const fn of events.keydown)fn({key:'Escape',preventDefault(){}});
check(!el('work-dialog').open,'Escape closes detail before layout');
console.log('PASS S8 six-page single functional navigation/real links/current/hash/keyboard/sidebar limits; Discover modes and chart controls; manifest/navigation/offline assets; exact tokens/themes/fonts; 10 panels; inline syntax; '+scopes+' filter scopes × 2 providers; '+networks+' networks + threshold accounting; toy network meanings; empty/reset/provider/drill/maximize/Escape/Fit/keyboard states.');
console.log('Assertions: '+assertions+'. DOM double only: no browser layout, screenshots, accessibility or parity claim.');
