import assert from 'node:assert/strict';
import fs from 'node:fs';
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
for(const lang of ['cs','sr-Latn','en','de']){
  const I18N=JSON.parse(fs.readFileSync(`i18n/${lang}.json`,'utf8'));
  const translateUI=Function('I18N',translateSrc+' return translateUI;')(I18N);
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
  const kinds=I18N.search;
  assert.equal(kinds['místo'],expected.place);
  assert.equal(translateUI('dalsi_zastavka_value0',{value0:'{value0} Đorđa'}),expected.next);
}
console.log('OK: posun pražského data o den, pořadí všech druhů v hledání, načtení adres po chybě sítě');
