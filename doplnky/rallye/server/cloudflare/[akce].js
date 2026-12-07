// Vzorový server společné tabulky doplňku Rallye pro Cloudflare Pages Functions + KV. Protokol: ../SPEC.md.
// Instalace: zkopírujte do functions/api/rallye/[akce].js, v Cloudflare vytvořte KV namespace a navažte ho jako RALLYE
// (wrangler.toml: [[kv_namespaces]] binding = "RALLYE", id = "…"), v assets/doplnky.json nastavte "rallye": { "server_url": "/api/rallye" }.
// zkratka: KV nemá transakce, dva zápisy na stejnou trať ve stejné vteřině se mohou přepsat; pro tabulku jednoho města to stačí.
const PRUMER = 40, MAX_TELO = 300000, MAX_BODU = 9000, RADKU = 50;   // m/s nejvyšší průměr; stopa po 0,1 s nejvýš 15 minut; kolik jmen si trať pamatuje
const J = (v, s = 200, cache = 'no-store') => new Response(JSON.stringify(v), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cache, 'x-content-type-options': 'nosniff' } });

// jméno: písmena, číslice, mezera a . _ - (žádné řídicí ani neviditelné znaky), nejvýš 12 znaků (delší se na mobilu do tabulky nevejde)
export const cisteJmeno = (t) => String(t ?? '').normalize('NFC').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 12).trim();
export const klicJmena = (j) => j.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
// zápis z prohlížeče -> očištěný záznam, nebo text chyby pro hráče
export function overZapis(d) {
  if (!d || typeof d !== 'object') return 'Neplatný požadavek.';
  const trat = String(d.trat || ''), L = +d.delka, t = Math.round(+d.t * 100) / 100, jmeno = cisteJmeno(d.jmeno);
  if (!/^[a-z0-9-]{1,40}$/.test(trat) || !(L >= 300 && L <= 300000)) return 'Tahle trať společnou tabulku nemá.';
  if (klicJmena(jmeno).length < 2) return 'Napište jméno (aspoň 2 písmena nebo číslice).';
  if (!(t >= L / PRUMER && t <= 3600)) return 'Tenhle čas na trati zajet nejde.';
  const mezi = Array.isArray(d.mezi) ? d.mezi.map((v) => Math.round(+v * 100) / 100) : [];
  if (mezi.length !== 3 || !(mezi[0] > 0 && mezi[1] > mezi[0] && mezi[2] > mezi[1] && t > mezi[2])) return 'Mezičasy nesedí.';
  const s = d.stopa, n = Array.isArray(s) ? s.length / 3 : 0, ceka = Math.min(MAX_BODU, t * 10);
  if (!Number.isInteger(n) || n < ceka * 0.9 || n > Math.min(MAX_BODU, t * 10 * 1.1 + 5) || !s.every((v) => Number.isInteger(v) && Math.abs(v) < 1e7)) return 'Záznam jízdy nesedí k času.';
  return { trat, jmeno, klic: klicJmena(jmeno), t, mezi, stopa: s };
}
const ven = (L) => ({ top: L.slice(0, 10).map((r) => ({ j: r.j, t: r.t, s: r.s, d: r.d })), duch: L[0] ? { j: L[0].j, t: L[0].t } : null });

export async function onRequest({ request, env, params }) {
  if (!env.RALLYE) return J({ ok: false, err: 'Tabulka není na serveru zapnutá.' }, 501);
  const akce = String(params.akce || ''), u = new URL(request.url), trat = u.searchParams.get('trat') || '';
  if (request.method === 'GET' && (akce === 'top' || akce === 'duch')) {
    if (!/^[a-z0-9-]{1,40}$/.test(trat)) return J({ ok: false, err: 'Neznámá trať' }, 404);
    if (akce === 'top') return J({ ok: true, ...ven((await env.RALLYE.get(`top:${trat}`, 'json')) || []) }, 200, 'public, max-age=20');
    const d = await env.RALLYE.get(`duch:${trat}`, 'json');
    return d ? J({ ok: true, ...d }, 200, 'public, max-age=300') : J({ ok: false }, 404);
  }
  if (request.method === 'POST' && akce === 'zapis') {
    const puvod = request.headers.get('origin');
    if (puvod && puvod !== u.origin) return J({ ok: false, err: 'Požadavek z cizí stránky' }, 403);
    let d; try { const txt = await request.text(); if (txt.length > MAX_TELO) return J({ ok: false, err: 'Moc velký záznam' }, 413); d = JSON.parse(txt); } catch { return J({ ok: false, err: 'Neplatný požadavek.' }, 400); }
    const z = overZapis(d); if (typeof z === 'string') return J({ ok: false, err: z }, 400);
    const L = (await env.RALLYE.get(`top:${z.trat}`, 'json')) || [], stary = L.find((r) => r.k === z.klic), zlepseni = !stary || z.t < stary.t;
    if (zlepseni) {                                             // jedno jméno = jeden řádek s nejlepším časem
      const radek = { k: z.klic, j: z.jmeno, t: z.t, s: z.mezi, d: new Date().toISOString().slice(0, 19).replace('T', ' ') };
      if (stary) Object.assign(stary, radek); else L.push(radek);
      L.sort((a, b) => a.t - b.t); L.length = Math.min(L.length, RADKU);
      await env.RALLYE.put(`top:${z.trat}`, JSON.stringify(L));
      if (L[0].k === z.klic) await env.RALLYE.put(`duch:${z.trat}`, JSON.stringify({ j: z.jmeno, t: z.t, stopa: z.stopa }));   // nejrychlejší čas trati: jeho stopa je nový přízrak
    }
    const muj = zlepseni ? z.t : stary.t;
    return J({ ok: true, zlepseni, jmeno: z.jmeno, nej: muj, poradi: L.filter((r) => r.t < muj).length + 1, ...ven(L) });
  }
  return J({ ok: false, err: 'Neznámá akce' }, 404);
}
