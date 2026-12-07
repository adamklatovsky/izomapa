// dashboard památek: stav stavby se odvozuje ze souborů (nastroje/pamatky_stav.mjs)
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { stavStavby, prehled } from '../nastroje/pamatky_stav.mjs';

const z = { slug: 's', json: {}, maJs: true, jsMtime: 10, snimkyMtime: 20, rozhodnuti: null, vMape: false, fronta: null };
const s = (o) => stavStavby({ ...z, ...o }).sekce;
// Předělat platí jen do nových snímků: předělaný model jde zpátky ke schválení
assert.equal(s({ rozhodnuti: { stav: 'predelat', kdy: new Date(5).toISOString() } }), 'schvalit');
assert.equal(s({ rozhodnuti: { stav: 'predelat', kdy: new Date(30).toISOString() } }), 'predelat');
assert.equal(s({ json: { preskocit: 'zakryté' }, fronta: { stav: 'bezi' } }), 'preskoceno');
assert.equal(s({ fronta: { stav: 'ceka' }, rozhodnuti: { stav: 'ok' } }), 'fronta');
assert.equal(s({ fronta: { stav: 'bezi' } }), 'fronta');
assert.equal(s({ fronta: { stav: 'chyba' } }), 'chyba');
assert.equal(s({ fronta: { stav: 'hotovo' } }), 'schvalit', 'hotová položka fronty už stav neurčuje');
assert.equal(s({ rozhodnuti: { stav: 'predelat' } }), 'predelat');
assert.equal(s({ rozhodnuti: { stav: 'ok' }, vMape: true }), 'mapa');
assert.equal(s({ rozhodnuti: { stav: 'ok' } }), 'render');
assert.equal(s({}), 'schvalit');
assert.equal(s({ rozhodnuti: { stav: 'pozdeji' } }), 'schvalit');
assert.equal(s({ snimkyMtime: 5 }), 'snimky', 'model změněný po snímcích');
assert.equal(s({ snimkyMtime: 0 }), 'snimky');
assert.equal(s({ maJs: false, snimkyMtime: 0 }), 'novy');

// prehled na dočasném kořeni
const R = fs.mkdtempSync(path.join(os.tmpdir(), 'pam-'));
const w = (f, d) => { fs.mkdirSync(path.dirname(path.join(R, f)), { recursive: true }); fs.writeFileSync(path.join(R, f), typeof d === 'string' ? d : JSON.stringify(d)); };
w('pamatky/seznam.json', ['a', 'b', 'chybi']);
w('pamatky/a.json', { nazev: 'Áčko', skupina: '1. výběr' }); w('pamatky/a.js', 'x');
w('pamatky/b.json', { nazev: 'Béčko' });
w('pamatky/schvalene.json', ['a']);
w('podklady-soukrome/pamatky/rozhodnuti.json', { a: { stav: 'ok' } });
w('podklady-soukrome/pamatky/dashboard.json', { a: { slug: 'a', fotky: [{ soubor: 'a/fotky/01.jpg' }], snimky: 5 } });
w('podklady-soukrome/pamatky/img/a_po.jpg', 'jpg');
const p = prehled(R);
assert.deepEqual(p.stavby.map((x) => [x.slug, x.sekce]), [['a', 'mapa'], ['b', 'novy']]);
assert.deepEqual(p.pocty, { mapa: 1, novy: 1 });
assert.equal(p.stavby[0].nazev, 'Áčko'); assert.equal(p.stavby[0].fotky.length, 1, 'podrobnosti z dashboard.json');
w('podklady-soukrome/pamatky/fronta.json', '{rozbité');
assert.equal(prehled(R).stavby.length, 2, 'nečitelná fronta nespadne');
fs.rmSync(R, { recursive: true });
