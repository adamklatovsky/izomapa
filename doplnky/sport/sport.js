// Doplněk „Sport“: na hřištích z dat (prep.py, klíč sport ve scéně; hook je převede do světových metrů) hrají ilustrační hráči:
// fotbal (ve všední dny odpoledne trénink v rozlišovacích dresech, o víkendu zápas s rozhodčím), malá kopaná (děti nebo dospělí),
// tenis (dvouhra, občas čtyřhra) a plážový volejbal 2 na 2 (jen v létě, na jaře a na podzim málo). Co se hraje, je los na hřiště
// a půlhodinu, polohy hráčů a míče jsou funkce pražského času, takže všichni návštěvníci vidí totéž. Ne v noci, v dešti, sněhu
// ani mlze; jen zblízka, vrstva Lidé. Vyzkoušet ?sport=1 (hraje se všude a pořád).
(() => {
  const ID = 'sport';
  const Izomapa = window.Izomapa;
  if (!Izomapa) return;
  const FORCE = new URLSearchParams(location.search).get('sport') === '1';
  const PRG = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Prague', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  let offT = -1e15, off = 0;
  const pragueOff = (t) => {                                // posun Europe/Prague proti UTC v sekundách, jednou za minutu (jako kempy)
    if (Math.abs(t - offT) > 60000) {
      const p = Object.fromEntries(PRG.formatToParts(new Date(t)).map((q) => [q.type, +q.value]));
      offT = t; off = Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - t) / 1000);
    }
    return off;
  };
  const layerOn = (id) => { const e = document.getElementById(id); return !e || e.checked; };

  const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const DRESY = [['#c23a2a', '#f2f0ea'], ['#2f6fd1', '#f2f0ea'], ['#f2f0ea', '#1d1f24'], ['#2aa36b', '#f2f0ea'], ['#f2c230', '#1d3a7a'], ['#1d3a7a', '#1d3a7a'], ['#e86a1a', '#1d1f24'], ['#7a1f3a', '#f2f0ea']];
  const SEZ = { summer: 1, spring: 0.8, autumn: 0.8, winter: 0 }, SEZ_V = { summer: 1, spring: 0.25, autumn: 0.25, winter: 0 };
  const clamp = (v, a) => Math.max(-a, Math.min(a, v)), sm = (f) => f * f * (3 - 2 * f);

  // pravděpodobnost hry v půlhodině ve špičce (fotbal: zápas o víkendu i trénink ve všední den, tenis o víkendu; ve všední den 0,6×);
  // ve městě s desítkami hřišť tak hraje jen menší část najednou, město si ji nastaví klíčem `sance` v konfiguraci
  const SANCE = { fotbal: 0.2, maly_fotbal: 0.15, tenis: 0.25, volejbal: 0.25 };
  // co se hraje na hřišti p (i = pořadí) v půlhodině, kam patří loc (pražské sekundy od 1970): null, nebo {n: hráčů na stranu, zapas, deti, seed, dres}
  function hra(p, i, loc, season, force, sance = SANCE) {
    const slot = Math.floor(loc / 1800), h = (loc % 86400) / 3600, vik = (Math.floor(loc / 86400) + 3) % 7 >= 5, druh = p[5];   // 1. 1. 1970 byl čtvrtek
    const r = (k) => rnd(i * 71.3 + slot * 3.17 + k);
    let pst = druh === 'fotbal' ? (vik ? h >= 9 && h < 18 : h >= 16 && h < 20)
      : druh === 'maly_fotbal' ? (vik ? h >= 9 && h < 19 : h >= 15 && h < 20)
      : druh === 'tenis' ? (h >= 8 && h < 20.5) * (vik ? 1 : 0.6) : h >= 10 && h < 20;
    pst *= (sance[druh] ?? SANCE[druh] ?? 0.2) * ((druh === 'volejbal' ? SEZ_V : SEZ)[season] ?? 1);
    if (!force && r(1) >= pst) return null;
    const zapas = druh === 'fotbal' && (force ? r(2) < 0.5 : vik), a = Math.floor(r(4) * DRESY.length), b = (a + 1 + Math.floor(r(5) * (DRESY.length - 1))) % DRESY.length;
    const n = druh === 'fotbal' ? (zapas ? 11 : 6 + Math.floor(r(3) * 4)) : druh === 'maly_fotbal' ? 2 + Math.floor(r(3) * 4) : druh === 'tenis' ? (r(3) < 0.25 ? 2 : 1) : 2;
    const K = p[6];                                   // dresy klubu [[triko, trenýrky], [druhá sada]]: trénink v obou sadách, zápas domácí proti cizím
    const dres = K ? [K[0], zapas ? DRESY[DRESY[a][0] === K[0][0] ? b : a] : K[1] || [K[0][1], K[0][0]]] : [DRESY[a], zapas ? DRESY[b] : [DRESY[a][1], DRESY[a][0]]];
    return { n, zapas, deti: druh === 'maly_fotbal' && r(6) < 0.5, seed: i * 13 + slot % 997, dres };
  }

  // fotbal v čase t (s): hráči [s podél hřiště, w napříč, tým 0/1/2 = rozhodčí, číslo] a míč [s, w, z]; tým 0 brání s < 0
  function fotbal(p, g, t) {
    const L = p[3], W = p[4], k = g.seed;
    const ms = L * (0.3 * Math.sin(t * 0.11 + k) + 0.13 * Math.sin(t * 0.37 + 2 * k) + 0.04 * Math.sin(t * 1.3 + k));
    const mw = W * (0.28 * Math.sin(t * 0.17 + 3 * k) + 0.12 * Math.sin(t * 0.53 + k));
    const mz = 6 * Math.max(0, Math.sin(t * 0.45 + k)) ** 8;   // občas nakopnutý vzduchem
    const out = [];
    for (let T = 0; T < 2; T++) {
      const sg = T ? -1 : 1, bs = ms * sg, bw = mw * sg, tym = [];   // v souřadnicích týmu (brání s < 0)
      const pole = g.n - 1, rady = [Math.ceil(pole / 3), Math.ceil((pole - Math.ceil(pole / 3)) / 2)]; rady.push(pole - rady[0] - rady[1]);
      tym.push([-0.46 * L, clamp(bw * 0.3, 3), T, 0]);                // brankář
      for (let rr = 0, j = 1; rr < 3; rr++) for (let c = 0; c < rady[rr]; c++, j++) {
        const hs = (-0.32 + 0.14 * rr) * L + 0.45 * bs + 1.5 * Math.sin(t * 0.6 + j + k), hw = W * 0.8 * ((c + 0.5) / rady[rr] - 0.5) + 0.35 * bw + 1.5 * Math.sin(t * 0.5 + 2 * j);
        tym.push([clamp(hs, 0.48 * L), clamp(hw, 0.48 * W), T, j]);
      }
      const nej = tym.slice(1).sort((a, b) => Math.hypot(a[0] - bs, a[1] - bw) - Math.hypot(b[0] - bs, b[1] - bw));   // nejbližší jde na míč, druhý pomáhá
      if (nej[0]) { nej[0][0] = bs - 0.7; nej[0][1] = bw; }
      if (nej[1] && g.n > 5) { nej[1][0] = (nej[1][0] + bs) / 2; nej[1][1] = (nej[1][1] + bw) / 2; }
      for (const q of tym) out.push([q[0] * sg, q[1] * sg, T, q[3]]);
    }
    if (g.zapas) out.push([clamp(ms - 7, 0.45 * L), clamp(mw + 0.3 * W * Math.sign(-mw || 1), 0.48 * W), 2, 0]);
    return { hr: out, mic: [ms, mw, mz] };
  }

  // tenis a volejbal: rozehra n úderů po d s, pak pauza do konce cyklu C; úder q letí z poloviny strany(q) do příčné polohy lat(q+1)
  function rozehra(p, g, t, volej) {
    const L = p[3], W = p[4], d = volej ? 1.7 : 1.3, C = volej ? 26 : 20, j = Math.floor(t / C), tc = t - j * C, k = g.seed * 3.1 + j * 17;
    const n = 3 + Math.floor(rnd(k) * 9), sAt = (volej ? 0.3 : 0.45) * L, sir = W * (volej ? 0.3 : 0.35);
    const strana = (q) => ((q + j) % 2 ? 1 : -1), lat = (q) => (rnd(k + q * 5.3) - 0.5) * 2 * sir;
    const q = Math.min(n - 1, Math.floor(tc / d)), f = Math.min(1, tc / d - q), hraje = tc < n * d, out = [];
    for (const sd of [-1, 1]) {
      const qx = strana(q) === sd ? q : q - 1, pr = hraje ? sm(Math.min(1, (tc / d - qx) / 2)) : 1;   // hráč běží od svého úderu k dalšímu
      const w = lat(qx) + (lat(qx + 2) - lat(qx)) * pr, T = sd > 0 ? 1 : 0;
      out.push([sd * (sAt + 0.8), clamp(w, W / 2 + 1), T, 0]);
      if (g.n > 1) out.push([sd * 0.18 * L, clamp(-Math.sign(w || 1) * W * 0.22 + w * 0.2, W / 2), T, 1]);   // spoluhráč u sítě
    }
    const a = [strana(q) * sAt, lat(q)], b = [-strana(q) * sAt, lat(q + 1)];
    return { hr: out, mic: hraje ? [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, 1 + (volej ? 4 : 0.9) * 4 * f * (1 - f)] : null };
  }
  const stav = (p, g, t) => (p[5] === 'tenis' || p[5] === 'volejbal' ? rozehra(p, g, t, p[5] === 'volejbal') : fotbal(p, g, t));
  // ---- kreslení

  Izomapa.registerPlugin(ID, {
    onInit(api) {
      const D = api.getPluginData(ID);
      if (!D || !(D.hriste || []).length) return;
      const toImg = api.toImg, gz = api.gz, MAX = D.max || 160, OCC = new Map(), sance = { ...SANCE, ...D.sance };
      // stromy u hřišť (data čtverců mají jen stromy u cest), aby se hráč za korunou schoval: soubory po čtvercích, stáhnou se, až je hřiště vidět zblízka
      const maStromy = new Set(), stromy = (i) => { for (const k of D.st?.[i] || []) if (!maStromy.has(k)) { maStromy.add(k); fetch(`doplnky/${ID}/stromy_${k}.json?${D.stromy[k]}`).then((r) => (r.ok ? r.json() : [])).then(api.addTrees).catch(() => {}); } };
      let cist = 0;
      const hriste = D.hriste.map((p) => ({ p, c: Math.cos(p[2]), s: Math.sin(p[2]), z: gz(p[0], p[1]), r: Math.max(p[3], p[4]) / 2 }));
      const skryty = (x, y, z) => {                         // skrytý, když je za domem nebo stromem kterákoli část (nohy, trup, hlava), jinak běhá přes koruny; mezipaměť po metrech
        const key = Math.round(x) + ',' + Math.round(y); let v = OCC.get(key);
        if (v === undefined) { if (OCC.size > 5000) OCC.clear(); v = [0.2, 0.9, 1.6].some((h) => api.occluded(x, y, z + h)); OCC.set(key, v); }
        return v;
      };
      const sitSkryta = (H) => [-0.5, -0.25, 0, 0.25, 0.5].some((f) => {   // síť se nekreslí, když ji kus zakrývá strom nebo dům (neořezává se)
        const w = f * (H.p[4] + 1.6), x = H.p[0] - w * H.s, y = H.p[1] + w * H.c;
        return api.occluded(x, y, gz(x, y) + 2.4) || api.occluded(x, y, gz(x, y) + 1.4);
      });
      api.onFrame((ctx, view) => {
        const nowMs = Date.now();                                  // třetí argument onFrame je čas snímku v s od načtení stránky, rozvrh a hra jedou podle skutečných hodin
        if (!layerOn('l-people')) return;
        if (nowMs - cist > 3000) { cist = nowMs; OCC.clear(); for (const H of hriste) H.sk = undefined; }   // stromy a domy čtverců se načítají postupně: zakrytí občas přepočítat
        const u = Math.abs(toImg(0, 0, 1)[1] - toImg(0, 0, 0)[1]) * 0.1 * view.sx;   // jako drawPerson: postava pod 0,3 px na bod se nekreslí
        if (u < 0.3) return;
        if (!FORCE && (view.night > 0.4 || ['rain', 'snow', 'fog'].includes(view.weather))) return;
        const loc = nowMs / 1000 + pragueOff(nowMs), items = [];
        for (let i = 0; i < hriste.length && items.length < MAX; i++) {
          const H = hriste[i], p = H.p, ip = toImg(p[0], p[1], H.z);
          if (!view.vis(ip[0], ip[1], H.r / 0.2 * view.sx + 40)) continue;
          stromy(i);
          const g = hra(p, i, loc, view.season, FORCE, sance), sit = p[5] === 'volejbal' && (g || view.season === 'summer') && !(H.sk ??= sitSkryta(H));
          if (!g && !sit) continue;
          const W3 = (s, w) => [p[0] + s * H.c - w * H.s, p[1] + s * H.s + w * H.c];
          if (sit) {                                          // síť plážového volejbalu: dva sloupky a pás sítě
            const a = W3(0, -p[4] / 2 - 0.8), b = W3(0, p[4] / 2 + 0.8);
            items.push({ y: ip[1], f: () => {
              const P = (q, z) => { const m = toImg(q[0], q[1], H.z + z); return [view.ox + m[0] * view.sx, view.oy + m[1] * view.sx]; };
              const a0 = P(a, 0), a1 = P(a, 2.5), b0 = P(b, 0), b1 = P(b, 2.5), an = P(a, 1.45), bn = P(b, 1.45), at = P(a, 2.4), bt = P(b, 2.4);
              ctx.fillStyle = 'rgba(30,32,36,0.35)'; ctx.beginPath(); ctx.moveTo(...at); ctx.lineTo(...bt); ctx.lineTo(...bn); ctx.lineTo(...an); ctx.fill();
              ctx.lineWidth = Math.max(1, u * 0.6); ctx.strokeStyle = '#f2f0ea'; ctx.beginPath(); ctx.moveTo(...at); ctx.lineTo(...bt); ctx.stroke();
              ctx.strokeStyle = '#2a2a2e'; ctx.beginPath(); ctx.moveTo(...a0); ctx.lineTo(...a1); ctx.moveTo(...b0); ctx.lineTo(...b1); ctx.stroke();
            } });
          }
          if (!g) continue;
          const S = stav(p, g, loc), S0 = stav(p, g, loc - 0.25);
          S.hr.forEach((q, j) => {
            const [x, y] = W3(q[0], q[1]), z = gz(x, y), m = toImg(x, y, z);
            if (!view.vis(m[0], m[1], 30) || skryty(x, y, z)) return;
            const [x0, y0] = W3(S0.hr[j][0], S0.hr[j][1]), v = Math.hypot(x - x0, y - y0) / 0.25, mic = S.mic ? W3(S.mic[0], S.mic[1]) : [p[0], p[1]];
            const dres = q[2] === 2 ? ['#1d1f24', '#1d1f24'] : q[3] === 0 && p[5] === 'fotbal' ? ['#6a6e74', '#1d1f24'] : g.dres[q[2]];   // rozhodčí černě, brankář šedě
            const o = { kid: g.deti, dres, season: 'summer', dx: v > 0.6 ? x - x0 : mic[0] - x, dy: v > 0.6 ? y - y0 : mic[1] - y, frame: v > 0.6 ? Math.floor(loc * (v > 3 ? 8 : 4) + j) % 4 : 0 };
            if (p[5] === 'volejbal') { o.swim = g.dres[q[2]][0]; o.dres = null; }   // plážový volejbal v plavkách
            items.push({ y: m[1], f: () => api.drawPerson(x, y, z, g.seed * 31 + j, o, view) });
          });
          if (S.mic) {
            const [x, y] = W3(S.mic[0], S.mic[1]), z = gz(x, y), m0 = toImg(x, y, z), m1 = toImg(x, y, z + S.mic[2] + 0.11);
            if (!skryty(x, y, z)) items.push({ y: m0[1] + 0.1, f: () => {
              const r = Math.max(0.8, u * 1.1);
              ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(view.ox + m0[0] * view.sx - r, view.oy + m0[1] * view.sx - r / 3, 2 * r, Math.max(1, r * 0.6));
              ctx.fillStyle = p[5] === 'tenis' ? '#e4f05a' : '#fbfbf6'; ctx.fillRect(view.ox + m1[0] * view.sx - r / 2, view.oy + m1[1] * view.sx - r, r * 1.2, r * 1.2);
            } });
          }
        }
        items.sort((a, b) => a.y - b.y);
        for (const it of items) it.f();
      }, { layer: 'world' });
    },
  });
})();
