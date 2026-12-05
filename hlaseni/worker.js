// Volitelný server pro hlášení nepřesností (Cloudflare Worker + databáze D1): statický web ze site/,
// POST /api/report uloží hlášení z mapy, /admin je přehled hlášení. Návod je v README (Hlášení nepřesností).
// /admin a /api/admin/* chrání heslo (HTTP Basic, secret ADMIN_PASSWORD: `npx wrangler secret put ADMIN_PASSWORD`).
// Uživatelské jméno se nekontroluje. Ukládá se jen text hlášení a hash IP adresy (kvůli limitu), ne IP samotná.
import { onRequest as flights } from '../functions/api/flights.js';
import { onRequest as pluhy } from '../functions/api/pluhy.js';
import { onRequest as stat } from '../functions/api/stat.js';
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

// IPv6 jako celá /64 (jedna domácnost / jeden telefon), jinak by střídání adres v ní obešlo limit; IPv4 i ::ffff:1.2.3.4 celé
function ipKey(ip) {
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [a, b] = ip.split('::'), h = a ? a.split(':') : [], t = b ? b.split(':') : [];
  const g = b === undefined ? h : [...h, ...Array(8 - h.length - t.length).fill('0'), ...t];
  return g.slice(0, 4).map((x) => (parseInt(x, 16) || 0).toString(16)).join(':') + '::/64';
}

async function sha(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].slice(0, 12).map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function isAdmin(req, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const h = req.headers.get('authorization') || '';
  if (!h.startsWith('Basic ')) return false;
  // atob dává bajty, prohlížeč posílá heslo v UTF-8 (charset="UTF-8" v hlavičce www-authenticate), jinak by heslo s diakritikou neprošlo
  let dec = ''; try { dec = new TextDecoder().decode(Uint8Array.from(atob(h.slice(6)), (c) => c.charCodeAt(0))); } catch { return false; }
  const pass = dec.slice(dec.indexOf(':') + 1);
  // porovnávají se otisky stejné délky, takže čas nezávisí na délce ani obsahu hesla
  return (await sha(pass)) === (await sha(env.ADMIN_PASSWORD));
}

async function report(req, env) {
  // bez tajné soli by šlo z uniklé databáze dopočítat IP adresy z otisků, proto se nic neuloží (správce: npx wrangler secret put SALT)
  if (!env.SALT) return json({ ok: false, err: 'salt', msg: 'Prijave trenutno nisu dostupne jer server mape nije podešen. Pokušajte kasnije.' }, 503);
  let d; try { d = await req.json(); } catch { return json({ ok: false, err: 'bad json' }, 400); }
  const target = String(d.target || '').slice(0, 80), note = String(d.note || '').trim().slice(0, 500), kind = 'text';
  if (!/^(b:[0-9a-f-]{36}|c-?\d+_-?\d+:\d+|pt:-?[\d.]+,-?[\d.]+)$/.test(target)) return json({ ok: false, err: 'bad input', msg: 'Prijavu nije moguće povezati sa mestom na mapi.' }, 400);
  if (note.length < 3) return json({ ok: false, err: 'short', msg: 'Opišite šta nije tačno (bar nekoliko reči).' }, 400);
  if (env.TURNSTILE_SECRET) {
    const f = new FormData(); f.append('secret', env.TURNSTILE_SECRET); f.append('response', String(d.token || '')); f.append('remoteip', req.headers.get('cf-connecting-ip') || '');
    const r = await (await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: f })).json();
    if (!r.success) return json({ ok: false, err: 'captcha' }, 403);
  }
  const day = new Date().toISOString().slice(0, 10), ip = ipKey(req.headers.get('cf-connecting-ip') || 'local');
  const who = await sha(ip + '|' + day + '|' + env.SALT);
  const dev = await sha(ip + '|dev|' + env.SALT);
  // limit: 3 hlášení za hodinu z jednoho zařízení (IP); kontrola i zápis v jednom příkazu, ať souběžné žádosti limit nepřeskočí
  let ins;
  try {
    ins = await env.DB.prepare(`INSERT INTO reports (target, title, kind, note, lon, lat, who, dev)
      SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM reports WHERE dev = ? AND created > datetime('now', '-1 hour')) < 3`)
      .bind(target, String(d.title || '').slice(0, 120), kind, note, +d.lon || null, +d.lat || null, who, dev, dev).run();
  } catch (e) {
    if (String(e).includes('UNIQUE')) return json({ ok: false, err: 'dup', msg: 'Ovo mesto ste već prijavili danas. Hvala.' }, 409);
    throw e;
  }
  if (!ins.meta.changes) return json({ ok: false, err: 'limit', msg: 'Sa ovog uređaja su već poslate 3 prijave u poslednjih sat vremena. Pokušajte kasnije.' }, 429);
  // otisk zařízení je potřeba jen hodinu kvůli limitu, déle by propojoval hlášení jednoho člověka napříč dny
  await env.DB.prepare("UPDATE reports SET dev = NULL WHERE dev IS NOT NULL AND created <= datetime('now', '-1 hour')").run();
  return json({ ok: true });
}

async function adminList(req, env) {
  const u = new URL(req.url), min = Math.max(1, +u.searchParams.get('min') || 1), st = u.searchParams.get('status') || 'nove';
  const groups = await env.DB.prepare(
    `SELECT target, MAX(title) title, COUNT(*) n, MAX(created) last, AVG(lon) lon, AVG(lat) lat, (SELECT note FROM reports r2 WHERE r2.target = reports.target ORDER BY created DESC LIMIT 1) note
     FROM reports WHERE status = ? GROUP BY target HAVING n >= ? ORDER BY n DESC, last DESC LIMIT 500`).bind(st, min).all();
  return json({ groups: groups.results });
}

async function adminDetail(req, env) {
  const t = new URL(req.url).searchParams.get('target') || '';
  const r = await env.DB.prepare('SELECT id, created, kind, note, status FROM reports WHERE target = ? ORDER BY created DESC').bind(t).all();
  return json({ items: r.results });
}

async function adminSet(req, env) {
  // CSRF: prohlížeč k cizímu formuláři přibalí uložené heslo (Basic), Origin ale prozradí cizí stránku
  const o = req.headers.get('origin');
  if (o && o !== new URL(req.url).origin) return json({ ok: false, err: 'origin' }, 403);
  let d; try { d = await req.json(); } catch { return json({ ok: false, err: 'bad json' }, 400); }
  if (!['nove', 'vyreseno', 'zamitnuto'].includes(d?.status)) return json({ ok: false }, 400);
  await env.DB.prepare('UPDATE reports SET status = ? WHERE target = ?').bind(d.status, String(d.target || '')).run();
  return json({ ok: true });
}

export default {
  async fetch(req, env) {
    const p = new URL(req.url).pathname;
    if (p === '/api/flights') return flights({ request: req });
    if (p === '/api/pluhy') return pluhy({ request: req });
    if (p === '/api/stat') return stat({ request: req, env });
    if (p === '/api/report' && req.method === 'POST') return report(req, env);
    if (p.startsWith('/api/admin/') || p === '/admin' || p === '/admin.html') {
      if (!(await isAdmin(req, env))) return new Response('Přihlášení do administrace', { status: 401, headers: { 'www-authenticate': 'Basic realm="izomapa admin", charset="UTF-8"' } });
      if (p === '/api/admin/list') return adminList(req, env);
      if (p === '/api/admin/detail') return adminDetail(req, env);
      if (p === '/api/admin/status' && req.method === 'POST') return adminSet(req, env);
      if (p === '/admin' || p === '/admin.html') return env.ASSETS.fetch(req);   // assets podávají admin.html na /admin
    }
    return env.ASSETS.fetch(req);
  },
};
