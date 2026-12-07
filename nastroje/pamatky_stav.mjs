// dashboard památek: v jaké fázi je každá stavba. Stav se odvozuje ze souborů (ne z vlastní databáze),
// takže sedí i s prací udělanou mimo dashboard (agent v Claude Code, ruční úprava modelu).
import fs from 'node:fs'; import path from 'node:path';

export const SEKCE = ['fronta', 'schvalit', 'chyba', 'predelat', 'snimky', 'render', 'mapa', 'novy', 'preskoceno'];

export function stavStavby({ json, maJs, jsMtime, snimkyMtime, rozhodnuti, vMape, fronta }) {
  if (json?.preskocit) return { sekce: 'preskoceno', stitek: 'Přeskočeno' };
  if (fronta && (fronta.stav === 'ceka' || fronta.stav === 'bezi')) return { sekce: 'fronta', stitek: fronta.stav === 'bezi' ? 'Pracuje se' : 'Ve frontě' };
  if (fronta?.stav === 'chyba') return { sekce: 'chyba', stitek: 'Chyba' };
  const st = rozhodnuti?.stav;
  // Předělat platí, dokud nevzniknou nové snímky (předělaný model jde znovu ke schválení)
  if (st === 'predelat' && !(snimkyMtime > Date.parse(rozhodnuti.kdy || 0))) return { sekce: 'predelat', stitek: 'Předělat' };
  if (st === 'ok') return vMape ? { sekce: 'mapa', stitek: 'V mapě' } : { sekce: 'render', stitek: 'Schváleno, čeká na render' };
  if (!maJs) return { sekce: 'novy', stitek: 'Bez modelu' };
  if (!snimkyMtime || snimkyMtime < jsMtime) return { sekce: 'snimky', stitek: 'Chybí snímky' };
  return { sekce: 'schvalit', stitek: st === 'pozdeji' ? 'Později' : 'Ke schválení' };
}

const cti = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return def; } };
const mtime = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };

// fronta = položky živé fronty (server); bez ní se čte fronta.json
export function prehled(root, fronta) {
  const P = path.join(root, 'pamatky'), D = path.join(root, 'podklady-soukrome/pamatky');
  const seznam = cti(path.join(P, 'seznam.json'), []), schvalene = new Set(cti(path.join(P, 'schvalene.json'), []));
  const roz = cti(path.join(D, 'rozhodnuti.json'), {}), dash = cti(path.join(D, 'dashboard.json'), {});
  const F = fronta || cti(path.join(D, 'fronta.json'), {}).polozky || [];
  const fr = Object.fromEntries((Array.isArray(F) ? F : []).map((x) => [x.slug, x]));
  const stavby = [], pocty = {};
  for (const slug of Array.isArray(seznam) ? seznam : []) {
    const json = cti(path.join(P, `${slug}.json`), null); if (!json) continue;
    const js = path.join(P, `${slug}.js`), snimky = mtime(path.join(D, 'img', `${slug}_po.jpg`));
    const { sekce, stitek } = stavStavby({ json, maJs: fs.existsSync(js), jsMtime: mtime(js), snimkyMtime: snimky, rozhodnuti: roz[slug], vMape: schvalene.has(slug), fronta: fr[slug] });
    pocty[sekce] = (pocty[sekce] || 0) + 1;
    stavby.push({ ...dash[slug], slug, nazev: json.nazev, skupina: json.skupina, lat: json.lat, lon: json.lon, adresa: json.adresa, oids: json.oids || [],
      sekce, stitek, rozhodnuti: roz[slug] || null, fronta: fr[slug] || null, snimky: Math.round(snimky) });
  }
  return { stavby, pocty };
}
