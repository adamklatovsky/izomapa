// Anonymní souhrnná statistika mapy ("statistika": true v mesto.json), Cloudflare Pages Function nebo worker z hlaseni/.
// POST /api/stat: součty jedné návštěvy (bez ID, bez IP) → jeden řádek v D1 (binding DB, tabulka stat z hlaseni/migrations).
// GET /api/stat?dni=30: součty za období, jen se správcovským heslem (HTTP Basic, secret ADMIN_PASSWORD).
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
// typ: [nejvíc klíčů, tvar klíče, nejmenší a největší hodnota]; ostatní typy odmítne (i "constructor" a spol. z prototypu)
const VOLNY = /^[^\u0000-\u001f]{1,80}$/, ZARIZENI = /^(mobil|počítač)$/;
const TYPY = {
  a: [30, VOLNY, 1, 3600], b: [30, VOLNY, 1, 3600], s: [30, VOLNY, 1, 3600], r: [30, /^[a-z0-9.-]{1,80}$/, 1, 3600],
  n: [1, ZARIZENI, 1, 1], h: [1, /^(1?\d|2[0-3])$/, 1, 1], c: [2, ZARIZENI, 1, 3600],
  d: [2, /^(0–30 s|30 s–2 min|2–10 min|přes 10 min)$/, -1, 1],              // délka návštěvy: −1 přesouvá z dřívější skupiny
  v: [120, /^-?\d{1,5}_-?\d{1,5}$/, 1, 3600], k: [120, /^-?\d{1,5}_-?\d{1,5}$/, 1, 3600],
};
const MAX_DEN = 20000;   // pojistka proti zaplnění D1: víc řádků za den se nezapíše

export function isAdmin(req, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const h = req.headers.get('authorization') || '';
  if (!h.startsWith('Basic ')) return false;
  let dec = ''; try { dec = atob(h.slice(6)); } catch { return false; }
  const pass = dec.slice(dec.indexOf(':') + 1);
  if (pass.length !== env.ADMIN_PASSWORD.length) return false;   // porovnání v konstantním čase
  let d = 0; for (let i = 0; i < pass.length; i++) d |= pass.charCodeAt(i) ^ env.ADMIN_PASSWORD.charCodeAt(i);
  return d === 0;
}

export function cisti(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  const out = {};
  for (const [t, o] of Object.entries(d)) {
    if (!Object.hasOwn(TYPY, t) || !o || typeof o !== 'object' || Array.isArray(o)) return null;
    const [max, tvar, od, doo] = TYPY[t], e = Object.entries(o);
    if (e.length > max) return null;
    for (const [k, n] of e) if (!tvar.test(k) || !Number.isInteger(n) || n < od || n > doo || n === 0) return null;
    out[t] = o;
  }
  return Object.keys(out).length ? out : null;
}

export async function onRequest({ request: req, env }) {
  if (!env.DB) return json({ ok: false, err: 'no db' }, 404);
  if (req.method === 'POST') {
    const o = req.headers.get('origin');                     // jen z vlastní mapy (sendBeacon posílá Origin)
    if (o && o !== new URL(req.url).origin) return json({ ok: false }, 403);
    if (+req.headers.get('content-length') > 16000) return json({ ok: false }, 413);
    const txt = await req.text();
    if (txt.length > 16000) return json({ ok: false }, 413);
    let d; try { d = cisti(JSON.parse(txt)); } catch { d = null; }
    if (!d) return json({ ok: false }, 400);
    const den = new Date().toISOString().slice(0, 10);
    if ((await env.DB.prepare('SELECT COUNT(*) n FROM stat WHERE day = ?').bind(den).first()).n >= MAX_DEN) return json({ ok: false }, 429);
    await env.DB.prepare('INSERT INTO stat (day, data) VALUES (?, ?)').bind(den, JSON.stringify(d)).run();
    return json({ ok: true });
  }
  if (!isAdmin(req, env)) return new Response('Přihlášení do statistiky', { status: 401, headers: { 'www-authenticate': 'Basic realm="izomapa admin", charset="UTF-8"' } });
  const dni = Math.min(3650, Math.max(0, +new URL(req.url).searchParams.get('dni') || 0));
  const od = dni ? new Date(Date.now() - dni * 864e5).toISOString().slice(0, 10) : '0000';
  // shortcut: sčítá řádky v JS (každý řádek = jedna odeslaná dávka), při statisících řádků za období přejít na denní souhrny
  const rows = (await env.DB.prepare('SELECT data FROM stat WHERE day >= ?').bind(od).all()).results;
  const sum = Object.create(null);
  let navstev = 0;
  for (const r of rows) {
    const d = JSON.parse(r.data);                                 // starší řádky prošly jen volnější kontrolou
    for (const [t, o] of Object.entries(d)) { if (!Object.hasOwn(TYPY, t)) continue; const s = sum[t] || (sum[t] = Object.create(null)); for (const [k, n] of Object.entries(o)) s[k] = (s[k] || 0) + n; }
    for (const n of Object.values(d.n || {})) navstev += n;      // zařízení se posílá jen v první dávce návštěvy
  }
  return json({ navstev, sum });
}
