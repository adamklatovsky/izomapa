import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cisti } from '../functions/api/stat.js';
// drobná čistá logika prohlížeče z web/js (slepí web/sestav.py)
const js=fs.readdirSync('web/js').filter(f=>f.endsWith('.js')).sort().map(f=>fs.readFileSync('web/js/'+f,'utf8')).join('');
// pražské datum RRRRMMDD posunuté o den (včera/zítra pro jízdní řády), přes konec měsíce, roku a přestupný rok
const ymdSrc=js.match(/const ymd = \(d, k\) => \{[^\n]*?\};/)?.[0];assert.ok(ymdSrc);
const ymd=Function(ymdSrc+' return ymd;')();
assert.equal(ymd(20261127,-1),20261126);assert.equal(ymd(20261127,1),20261128);
assert.equal(ymd(20260301,-1),20260228);assert.equal(ymd(20280301,-1),20280229);
assert.equal(ymd(20261231,1),20270101);assert.equal(ymd(20270101,-1),20261231);
// pořadí v hledání: každý druh z indexu má číslo, jinak komparátor vrací NaN
const order=Function('return '+js.match(/const order = (\{[^}]*\});/)[1])();
const kinds=new Set([...js.matchAll(/kind: '([^']+)'/g)].map(m=>m[1]).concat(['adresa','budova']));
for(const k of kinds)assert.ok(Number.isFinite(order[k]),'chybí pořadí pro '+k);
// adresy do hledání: po chybě sítě se načtou při dalším pokusu, po úspěchu jen jednou a vadný soubor nepřidá nic
const addrSrc=js.match(/let addrLoad = null;[\s\S]*?\.catch\(\(\) => \{ addrLoad = null; \}\)\);/)?.[0];assert.ok(addrSrc);
const index=[];let odpoved;
const loadAddr=Function('fetch','index','VER','norm',addrSrc+' return loadAddr;')(async()=>odpoved(),index,'?v=1',(t)=>t.normalize('NFD'));
odpoved=()=>{throw new TypeError('offline');};await loadAddr();assert.equal(index.length,0);
odpoved=()=>({json:async()=>[['Hlavní 1','c0_0',1,2,0],[null]]});await loadAddr();assert.equal(index.length,0,'vadný soubor nesmí přidat část adres');
odpoved=()=>({json:async()=>[['Hlavní 1','c0_0',1,2,0],['Nádraží','c0_0',3,4,1,'zastávka']]});await loadAddr();await loadAddr();
assert.deepEqual(index.map(r=>r.label+'/'+r.kind),['Hlavní 1/adresa','Nádraží/zastávka']);
// Srbská latinka v hledání: đ se na rozdíl od č/ć/š/ž nerozkládá přes NFD.
const normSrc=js.match(/const norm = [^\n]+;/)?.[0];assert.ok(normSrc);
// Překlad karty nemění jméno, adresu ani třídu ve scéně (kostel stále potřebuje věž).
const typeSrc=js.match(/const BUILDING_TYPES = I18N.building;[\s\S]*?const buildingType = [^\n]+;/)?.[0];assert.ok(typeSrc);
const cardSrc=js.match(/function showBuilding\(b\) \{[\s\S]*?\n  \}/)?.[0];assert.ok(cardSrc);
const translateSrc=js.match(/const translateUI = [^\n]+;/)?.[0];assert.ok(translateSrc);
const reportSrc=js.match(/const reportError = [^\n]+;/)?.[0];assert.ok(reportSrc);
const statSrc=fs.readFileSync('web/js/58-statistika.js','utf8').split('  // správce:')[0].replaceAll('{{STATISTIKA}}','true');
const pickSrc=js.match(/function pick\(r\) \{[\s\S]*?renderResults\(\); \}/)?.[0];assert.ok(pickSrc);
const inputSrc=js.match(/\$\('q'\).addEventListener\('input', \(e\) => \{[\s\S]*?\n  \}\);/)?.[0];assert.ok(inputSrc);
const stopSrc=js.match(/function showStop\(s\) \{[\s\S]*?\n  \}/)?.[0];assert.ok(stopSrc);
const rankingSrc=js.match(/const NAZ = \{ a: translateUI\('ovladani'\)[\s\S]*?(?=    if \(isMobile\(\)\) sbal.click\(\);)/)?.[0];assert.ok(rankingSrc);
const stats=(I18N,translateUI,iso)=>{
  const events={};
  class Clock extends Date { constructor(...args){super(...(args.length?args:[iso]));} }
  const result=Function('I18N','translateUI','Date','HOME_VIEW','HOME_ALL','$','location','navigator','isMobile','document','addEventListener','setInterval','viewer',
    statSrc+' return {STAT, statLabel};')(
      I18N,translateUI,Clock,null,false,()=>({}),{hash:'',hostname:'map.example'},{webdriver:false},()=>false,{referrer:''},
      (event,callback)=>{events[event]=callback;},()=>{}, {addHandler(){}}
    );
  return {...result,events};
};
for(const lang of ['cs','sr-Latn','en','de']){
  const I18N=JSON.parse(fs.readFileSync(`i18n/${lang}.json`,'utf8'));
  const translateUI=Function('I18N',translateSrc+' return translateUI;')(I18N);
  for(const [iso,hour] of [['2026-12-05T23:00:00Z','0'],['2026-12-05T00:00:00Z','1'],['2026-12-05T13:00:00Z','14'],['2026-07-05T22:00:00Z','0']]){
    const {STAT}=stats(I18N,translateUI,iso);
    assert.deepEqual(STAT.d.h,{[hour]:1},lang+' canonical Prague hour');
    assert.ok(cisti(STAT.d),'collected hour must pass API validation');
  }
  const {STAT,events,statLabel}=stats(I18N,translateUI,'2026-12-05T13:00:00Z');
  const html=fs.readFileSync('web/app.html','utf8').replace(/\{\{i18n:(\w+)\}\}/g,(_,k)=>I18N.html[k]);
  const label=html.match(/id="zin"[^>]*aria-label="([^"]*)"/)[1];
  assert.equal(label,{cs:'Přiblížit','sr-Latn':'Uvećaj',en:'Zoom in',de:'Vergrößern'}[lang]);
  const control=(id,dataset={},aria=label)=>({id,dataset,getAttribute:()=>aria,title:'custom title',textContent:'custom text',closest:()=>null});
  for(const b of [control('zin'),control('zout'),control('menu',{},I18N.html.menu),control('ignored',{s:'winter'}),control('ignored',{w:'rain'}),control('',{wip:'0'})]){
    events.click({target:{closest:()=>b}});
  }
  assert.deepEqual(STAT.d.a,{zin:1,zout:1,menu:1,winter:1,rain:1,'wip:0':1});
  assert.equal(statLabel('a','zin'),label);
  assert.equal(statLabel('a','menu'),I18N.html.menu);
  assert.equal(statLabel('a','winter'),I18N.js.zima);
  assert.equal(statLabel('a','wip:0'),I18N.html.hotovo);
  assert.equal(statLabel('a','custom title'),'custom title');
  events.click({target:{closest:()=>control('',{},'Custom label')}});
  assert.equal(STAT.d.a['Custom label'],1,'custom controls without an ID keep their label fallback');
  assert.equal(statLabel('a','Custom label'),'Custom label');
  assert.ok(cisti(STAT.d));
  const selections=[];
  const pick=Function('st','$','renderResults','res','cur',pickSrc+' return pick;')((t,k)=>selections.push(k),()=>({}),()=>{},[],0);
  for(const kind of ['adresa','budova','zastávka']){
    pick({kind,label:'Private address',go(){}});
    assert.equal(selections.at(-1),'kind:'+kind);
    assert.equal(statLabel('s',selections.at(-1)),I18N.search[kind]);
  }
  for(const kind of ['místo','ulice','soused'])for(const name of ['adresa','budova','zastávka','kind:adresa','Đorđa']){
    pick({kind,label:name,go(){}});
    assert.equal(selections.at(-1),'name:'+name);
    assert.equal(statLabel('s',selections.at(-1)),name);
  }
  for(const name of ['adresa','budova','zastávka'])assert.equal(statLabel('s',name),name,'ambiguous legacy names stay verbatim');
  assert.equal(statLabel('s','kind:Custom type'),'Custom type');
  assert.ok(cisti({s:Object.fromEntries(selections.map(k=>[k,1]))}),'tagged search keys pass API validation');
  const E=(tag,cls,text)=>({tag,cls,text,children:[],style:{setProperty(){}},append(...items){this.children.push(...items);}});
  const rendered=E('div');
  Function('S','translateUI','statLabel','E','telo','obdobi','heat','kpi','hod',rankingSrc)(
    {sum:{a:{zin:3},s:{'kind:adresa':5,'name:adresa':4,adresa:3,'name:kind:adresa':2}}},
    translateUI,statLabel,E,rendered,null,null,null,null);
  const sections=rendered.children.filter(e=>e?.tag==='details');
  const rowLabels=section=>section.children[1].children.map(li=>li.children[0].text);
  assert.deepEqual(rowLabels(sections[0]),[label],'actual control ranking uses localized display labels');
  assert.deepEqual(rowLabels(sections[1]),[I18N.search.adresa,'adresa','adresa','kind:adresa'],'actual search ranking distinguishes types from names');
  let input;
  const searchIndex=[
    ...['AaZ','AaCh','AaH'].map(label=>({label,n:label.toLowerCase(),kind:'místo',k:'c0_0'})),
    {label:'Aa address',n:'aa address',kind:'adresa',k:'c0_0'},
    {label:'Aa stop',n:'aa stop',kind:'zastávka',k:'c0_0'},
    {label:'Zaa inside',n:'zaa inside',kind:'místo',k:'c0_0'},
  ];
  const results=Function('$','norm','addrLoad','index','shown','LANG','renderResults','let res=[],cur=-1;'+inputSrc+' return ()=>res;')(
    ()=>({addEventListener:(_,f)=>{input=f;}}),s=>s.toLowerCase(),true,searchIndex,()=>true,lang,()=>{});
  input({target:{value:'aa'}});
  assert.deepEqual(results().map(r=>r.label),[
    ...(lang==='cs'?['AaH','AaCh','AaZ']:['AaCh','AaH','AaZ']),
    'Aa stop','Aa address','Zaa inside'
  ],lang+' search preserves prefix/kind priority and collates equal-priority labels');
  let stopCard,dt;
  const showStop=Function('pragueNow','translateUI','stopDepartures','MHD','showCard','cam',stopSrc+' return showStop;')(
    ()=>({s:12*3600}),translateUI,()=>[[dt,[0,0,0,0,0,1]]],{routes:[['7',0]],names:['Den','Đorđa']},c=>{stopCard=c;},{kx:1,ky:1,lon0:0,lat0:0});
  for(const [seconds,time,duration] of [[59,'12:01',I18N.js.ted],[60,'12:01',{cs:'za 1 min','sr-Latn':'za 1 min',en:'in 1 min',de:'in 1 Min.'}[lang]],[150,'12:03',{cs:'za 3 min','sr-Latn':'za 3 min',en:'in 3 min',de:'in 3 Min.'}[lang]]]){
    dt=seconds;showStop({n:0,x:0,y:0});
    assert.deepEqual(stopCard.rows,[[I18N.js.tramvaj+' 7 → Đorđa',`${time} (${duration})`]]);
    assert.equal(stopCard.title,I18N.js.zastavka_value0.replace('{value0}','Den'));
  }
  const reportError=Function('I18N','translateUI',reportSrc+' return reportError;')(I18N,translateUI);
  const norm=Function('LANG',normSrc+' return norm;')(lang);
  for(const [a,b] of [['Čaršija','Carsija'],['Ćuprija','Cuprija'],['Šarampov','Sarampov']])assert.equal(norm(a),norm(b));
  assert.equal(norm('Đorđa')===norm('Djordja'),lang==='sr-Latn');
  assert.equal(reportError('short'),I18N.report.short);
  assert.equal(reportError('salt'),I18N.report.salt);
  assert.equal(reportError('unknown'),I18N.js.hlaseni_se_nepovedlo_odeslat_zkuste_to_prosim_za_chvili);
  assert.equal(reportError('__proto__'),reportError('unknown'));
  const submitSrc=js.match(/\$\('reportForm'\).addEventListener\('submit', async \(e\) => \{[\s\S]*?\n  \}\);/)?.[0];assert.ok(submitSrc);
  let submit,message,payload;
  const note={value:'Đorđa nije tačno'},button={disabled:false};
  const form={addEventListener:(_,f)=>{submit=f;},querySelector:()=>button};
  Function('$','repTarget','repMsg','fetch','translateUI','reportError',submitSrc)(
    id=>id==='reportForm'?form:note,{target:'pt:43.39000,19.65000',title:'Den'},msg=>{message=msg;},
    async(_url,options)=>{payload=JSON.parse(options.body);return{json:async()=>({ok:false,err:'salt',msg:'Wrong server language'})};},translateUI,reportError);
  await submit({preventDefault(){}});
  assert.equal(message,I18N.report.salt);assert.equal(button.disabled,false);
  assert.equal(payload.title,'Den');assert.equal(payload.note,'Đorđa nije tačno');
  let card;
  const showBuilding=Function('I18N','translateUI','state','placeOf','placeByName','DEV','showCard','setReport',typeSrc+cardSrc+' return showBuilding;')(I18N,translateUI,{},()=>null,{},false,(c)=>{card=c;},()=>{});
  const building={cls:'kostel',addr:['Šarampov 1'],text:'Den — Priča',lon:19.65,lat:43.39,id:'c0_0:1'};
  const expected={
    cs:{title:'Kostel',address:'Adresa',type:'Typ',church:'kostel',place:'místo',next:' · další zastávka {value0} Đorđa'},
    'sr-Latn':{title:'Crkva',address:'Adresa',type:'Tip',church:'crkva',place:'mesto',next:' · sledeće stajalište: {value0} Đorđa'},
    en:{title:'Church',address:'Address',type:'Type',church:'church',place:'place',next:' · next stop {value0} Đorđa'},
    de:{title:'Kirche',address:'Adresse',type:'Typ',church:'Kirche',place:'Ort',next:' · nächste Haltestelle {value0} Đorđa'}
  }[lang];
  showBuilding(building);assert.equal(card.title,expected.title);assert.equal(building.cls,'kostel');assert.deepEqual(card.rows[0],[expected.address,'Šarampov 1']);assert.equal(card.text,building.text);
  showBuilding({...building,name:'Crkva Svetog Vasilija'});assert.equal(card.title,'Crkva Svetog Vasilija');assert.deepEqual(card.rows[1],[expected.type,expected.church]);
  showBuilding({...building,cls:'Muzej'});assert.equal(card.title,'Muzej');
  const generic={cs:['budova','dominanta','budova'],'sr-Latn':['zgrada','znamenitost','zgrada'],en:['building','landmark','building'],de:['Gebäude','Wahrzeichen','Gebäude']}[lang];
  ['budova','dominanta','yes'].forEach((cls,i)=>{
    showBuilding({...building,cls,name:'Den'});
    assert.deepEqual(card.rows[1],[expected.type,generic[i]]);
    assert.equal(card.title,'Den');
  });
  showBuilding({...building,cls:'constructor',name:'Den'});assert.equal(card.rows[1][1],'constructor');
  const kinds=I18N.search;
  assert.equal(kinds['místo'],expected.place);
  assert.equal(translateUI('dalsi_zastavka_value0',{value0:'{value0} Đorđa'}),expected.next);
}
console.log('OK: posun pražského data o den, pořadí všech druhů v hledání, načtení adres po chybě sítě');
