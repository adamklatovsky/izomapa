// Doplněk „Nehody“: ilustrační dopravní nehoda na místě, kde Policie ČR skutečně evidovala nehody (nastroje/nehody.py,
// hook overlay_hook.py: místa na krajnici silnice). V každém půlhodinovém okně (podle skutečných hodin, všichni návštěvníci
// vidí totéž) se s pravděpodobností `sance` objeví scéna na nejvýš `najednou` místech, losovaných váženě počtem nehod.
// Scéna stojí na krajnici: pomačkané auto (u srážky dvě) našikmo, policejní auto s blikajícími modrými majáky, výstražný
// trojúhelník, policisté v reflexních vestách, u míst se zraněnými někdy sanitka. Žádní zranění ani oheň. Ve dne i v noci,
// ne v nejvyšším oddálení, vrstva Doprava. Klik ukáže, co na místě evidovala policie. Vyzkoušet ?nehody=1 (scéna na všech
// místech s aspoň 2 nehodami), v konzoli izoNehody() vypíše kreslená místa.
(() => {
  const ID = 'nehody';
  const Izomapa = window.Izomapa;
  if (!Izomapa) return;
  const FORCE = new URLSearchParams(location.search).get('nehody') === '1';
  let unsubFrame = null, unsubClick = null, pop = null;
  const layerOn = (id) => { const e = document.getElementById(id); return !e || e.checked; };
  const NDIR = 32;
  const SUNV = (() => { const v = [0.38, -0.68, 0.62], n = Math.hypot(...v); return v.map((q) => q / n); })();
  const lit = (rgb, d) => { const f = (0.62 + 0.42 * Math.max(0, d)) / 0.88; return `rgb(${rgb.map((q) => Math.min(255, Math.round(q * f))).join(',')})`; };
  const DRUH = ['jiný druh nehody', 'srážka s jedoucím vozidlem', 'srážka se zaparkovaným vozidlem', 'náraz do pevné překážky', 'srážka s chodcem',
    'srážka s lesní zvěří', 'srážka s domácím zvířetem', 'srážka s vlakem', 'srážka s tramvají', 'havárie'];

  const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const OKNO = 1800;                                         // s; posun pražského času proti UTC je násobek 30 min, okna sedí na :00 a :30
  // indexy míst se scénou v okně slot (Date.now() / 1000 / OKNO): nejvýš najednou míst váženě počtem nehod, jen s pravděpodobností sance
  function vyber(mista, slot, najednou, sance, force) {
    if (force) return mista.map((m, i) => (m[4] >= 2 ? i : -1)).filter((i) => i >= 0);
    if (!mista.length || rnd(slot * 0.731 + 5.1) >= sance) return [];
    const out = [], celk = mista.reduce((s, m) => s + m[4], 0);
    for (let k = 0; k < 20 && out.length < Math.min(najednou, mista.length); k++) {
      let r = rnd(slot * 1.917 + k * 7.3) * celk, i = 0;
      while (i < mista.length - 1 && (r -= mista[i][4]) >= 0) i++;
      if (!out.includes(i)) out.push(i);
    }
    return out;
  }
  // scéna místa m v okně: druh nehody losovaný podle počtů, vozidla [druh, u podél silnice, v od krajnice ven, natočení proti silnici, barva]
  // a policisté [u, v, směr]; u, v v metrech (pás u -12…9, v 0…3 hlídá hook, aby nebyl v domě)
  const BARVY = [[178, 36, 32], [44, 84, 150], [210, 210, 206], [40, 42, 46], [120, 124, 130], [36, 96, 60], [196, 150, 40]];
  function scena(m, slot) {
    const r = (k) => rnd(slot * 3.1 + m[0] * 0.013 + m[1] * 0.007 + k), dr = m[5];
    let q = r(1) * dr.reduce((s, v) => s + v, 0), druh = 0;
    while (druh < 9 && (q -= dr[druh]) >= 0) druh++;
    const dve = [0, 1, 2, 7, 8].includes(druh), c1 = BARVY[Math.floor(r(2) * BARVY.length)], c2 = BARVY[(BARVY.indexOf(c1) + 1 + Math.floor(r(3) * 6)) % BARVY.length];
    const sg = r(4) < 0.5 ? 1 : -1, vz = [['bourane', 1, 1.5, sg * (0.35 + r(5) * 0.3), c1], ['policie', 6.6, 1.5, 0, null]];
    if (dve) vz.push(['bourane', -3.6, 1.6, -sg * (0.2 + r(6) * 0.4), c2]);
    if (m[6] > 0 && r(7) < 0.6) vz.push(['sanitka', -8.8, 1.6, 0, null]);
    return { druh, vz, troj: [-12, 0.4], lide: [[3.6, 2.7, -1], [-1.2 + (dve ? 0 : -1.5), 2.8, 1]] };
  }
  // ---- kreslení

  // modely: kvádry [s0, s1, t0, t1, z0, z1, rgb] (s dopředu, t doleva, z nahoru; metry), jako v doplňku tezba
  const DK = [32, 32, 36], GL = [58, 74, 92], BL = [24, 64, 168], FL = [196, 226, 40], ZL = [238, 204, 36], ZE = [36, 132, 72], BI = [236, 238, 240];
  function model(kind, c) {
    const B = [], box = (...a) => B.push(a);
    const pas = (s0, s1, w, zz, rgb) => zz.forEach((z, j) => j && box(s0, s1, -w, w, zz[j - 1], z, rgb[j - 1]));   // karoserie po vrstvách: pruhy bez přesahu (přes střechu by prosvítaly)
    const kola = (L, w) => { for (const t of [-1, 1]) for (const s of [L * 0.32, -L * 0.32]) box(s - 0.32, s + 0.32, t * w - 0.12, t * w + 0.12, 0, 0.62, DK); };
    if (kind === 'bourane') {                                // pomačkaná předek a kapota: nižší, užší, tmavší, vybité sklo
      const d = c.map((v) => v * 0.7);
      kola(4.2, 0.82);
      box(-2.1, 1.2, -0.88, 0.88, 0.3, 0.95, c); box(1.2, 1.75, -0.8, 0.7, 0.3, 0.75, d); box(1.75, 1.95, -0.6, 0.5, 0.25, 0.6, DK);
      box(-1.4, 0.6, -0.8, 0.8, 0.95, 1.42, [150, 168, 182]); box(-1.3, 0.5, -0.8, 0.8, 1.42, 1.48, c);
      box(0.6, 1.25, -0.75, 0.75, 0.95, 1.05, d);
    } else if (kind === 'policie') {                         // stříbrnobílá s modrým a reflexním žlutozeleným pruhem, rampa majáků
      kola(4.6, 0.84);
      pas(-2.3, 2.3, 0.9, [0.3, 0.46, 0.62, 0.78, 0.98], [BI, BL, FL, BI]);
      box(-1.5, 0.8, -0.82, 0.82, 0.98, 1.44, GL); box(-1.4, 0.7, -0.82, 0.82, 1.44, 1.5, BI); box(-0.55, -0.15, -0.6, 0.6, 1.5, 1.62, [40, 50, 70]);
    } else if (kind === 'sanitka') {                         // žlutá dodávka se zeleným pruhem
      kola(5.8, 0.94);
      pas(-2.9, 1.6, 1.0, [0.35, 0.95, 1.35, 2.55], [ZL, ZE, ZL]);
      box(1.6, 2.9, -0.95, 0.95, 0.35, 1.1, ZL); box(1.6, 2.4, -0.92, 0.92, 1.1, 1.9, GL); box(1.3, 1.6, -0.8, 0.8, 2.55, 2.68, [40, 50, 70]);
    } else if (kind === 'troj') {
      box(-0.03, 0.03, -0.25, 0.25, 0, 0.12, [200, 30, 30]); box(-0.03, 0.03, -0.16, 0.16, 0.12, 0.28, [200, 30, 30]); box(-0.03, 0.03, -0.07, 0.07, 0.28, 0.42, [200, 30, 30]);
    }
    return B;
  }
  const MAJAK = { policie: [[-0.35, 0.45, 1.62], [-0.35, -0.45, 1.62]], sanitka: [[1.45, 0.7, 2.7], [1.45, -0.7, 2.7], [-2.85, 0.8, 2.6], [-2.85, -0.8, 2.6]] };
  const DELKA = { bourane: 4.2, policie: 4.6, sanitka: 5.8 };

  Izomapa.registerPlugin(ID, {
    onInit(api) {
      const D = api.getPluginData(ID);
      if (!D || !(D.mista || []).length) return;
      const toImg = api.toImg, gz = api.gz, M = D.mista, OCC = new Map();
      // stromy u scén (data čtverců mají jen stromy u cest) jsou v souborech po čtvercích a stahují se, až je místo vidět zblízka
      const maStromy = new Set();
      const stromy = (i) => { for (const k of (D.st || [])[i] || []) if (!maStromy.has(k)) { maStromy.add(k); fetch(`doplnky/${ID}/stromy_${k}.json?${D.stromy[k]}`).then((r) => (r.ok ? r.json() : [])).then(api.addTrees).catch(() => {}); } };
      let cist = 0, drawn = [];
      const skryty = (x, y, z, h) => {                       // zakrytí domem nebo stromem po metrech, mezipaměť (jako sport)
        const key = Math.round(x) + ',' + Math.round(y) + ',' + h; let v = OCC.get(key);
        if (v === undefined) { if (OCC.size > 3000) OCC.clear(); v = [0.2, h / 2, h].some((dz) => api.occluded(x, y, z + dz)); OCC.set(key, v); }   // stačí zakrytý kus (koruna přes hlavu): jinak se kreslí přes strom
        return v;
      };
      const SPR = new Map(), Q = 2;                        // sprite ve dvojnásobném rozlišení: pruhy a majáky aut zblízka nerozmazané
      function sprite(kind, c, k) {
        const key = `${kind}${c}${k}`; if (SPR.has(key)) return SPR.get(key);
        const a = k / NDIR * Math.PI * 2, fx = Math.cos(a), fy = Math.sin(a), sxv = -fy, syv = fx;
        const O = toImg(0, 0, 0), R = (s, t, h) => { const p = toImg(fx * s + sxv * t, fy * s + syv * t, h); return [(p[0] - O[0]) * Q, (p[1] - O[1]) * Q]; };
        const vis = (nx, ny) => nx + ny < 0, sun = (nx, ny, nz) => nx * SUNV[0] + ny * SUNV[1] + nz * SUNV[2];
        const boxes = model(kind, c).map((b) => [b, b[4], R((b[0] + b[1]) / 2, (b[2] + b[3]) / 2, 0)[1]]).sort((p, q) => p[1] - q[1] || p[2] - q[2]);
        const faces = [];
        for (const [[s0, s1, t0, t1, z0, z1, rgb]] of boxes) {
          for (const [nx, ny, P0, P1] of [[fx, fy, [s1, t0], [s1, t1]], [-fx, -fy, [s0, t1], [s0, t0]], [sxv, syv, [s1, t1], [s0, t1]], [-sxv, -syv, [s0, t0], [s1, t0]]])
            if (vis(nx, ny)) faces.push([[R(P0[0], P0[1], z0), R(P1[0], P1[1], z0), R(P1[0], P1[1], z1), R(P0[0], P0[1], z1)], lit(rgb, sun(nx, ny, 0))]);
          faces.push([[R(s0, t0, z1), R(s1, t0, z1), R(s1, t1, z1), R(s0, t1, z1)], lit(rgb, sun(0, 0, 1))]);
        }
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (const [pts] of faces) for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
        x0 = Math.floor(x0) - 1; y0 = Math.floor(y0) - 1;
        const cw = Math.ceil(x1) - x0 + 2, chh = Math.ceil(y1) - y0 + 2, cv = document.createElement('canvas'); cv.width = cw; cv.height = chh;
        const g = cv.getContext('2d');
        for (const [pts, fill] of faces) { g.fillStyle = fill; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x - x0, y - y0) : g.moveTo(x - x0, y - y0))); g.closePath(); g.fill(); }
        const im = g.getImageData(0, 0, cw, chh), d = im.data, solid = new Uint8Array(cw * chh);
        for (let i = 0; i < cw * chh; i++) { solid[i] = d[i * 4 + 3] >= 110 ? 1 : 0; d[i * 4 + 3] = solid[i] ? 255 : 0; }
        if (kind !== 'troj') for (let y = 0; y < chh; y++) for (let x = 0; x < cw; x++) {   // obrys 1 px jako stroje v tezba
          const i = y * cw + x; if (solid[i]) continue;
          if ((x > 0 && solid[i - 1]) || (x < cw - 1 && solid[i + 1]) || (y > 0 && solid[i - cw]) || (y < chh - 1 && solid[i + cw])) d.set([27, 28, 34, 255], i * 4);
        }
        g.putImageData(im, 0, 0);
        const spr = { c: cv, x0: x0 / Q, y0: y0 / Q, w: cw / Q, h: chh / Q }; SPR.set(key, spr); return spr;
      }
      const W = (m, u, v) => { const a = m[2], n = m[3]; return [m[0] + Math.cos(a) * u - Math.sin(a) * n * v, m[1] + Math.sin(a) * u + Math.cos(a) * n * v]; };
      window.izoNehody = () => drawn.map(([, , , i]) => api.worldToLatLon(M[i][0], M[i][1]).map((v) => +v.toFixed(5)));

      unsubFrame = api.onFrame((ctx, view) => {
        drawn = [];
        const nowMs = Date.now();                            // třetí argument onFrame je čas od načtení stránky v s, rozvrh jede podle skutečných hodin
        if (!layerOn('l-traffic')) return;
        const { sx, ox, oy } = view;
        if (sx <= 0.12) return;
        if (nowMs - cist > 3000) { cist = nowMs; OCC.clear(); }   // stromy a domy čtverců se načítají postupně
        const slot = Math.floor(nowMs / 1000 / OKNO), items = [], noc = view.night > 0.4;
        for (const i of vyber(M, slot, D.najednou ?? 1, D.sance ?? 0.35, FORCE)) {
          const m = M[i], z0 = gz(m[0], m[1]), c = toImg(m[0], m[1], z0);
          if (!view.vis(c[0], c[1], 20 / 0.2 * sx + 60)) continue;
          stromy(i);
          const S = scena(m, slot);
          drawn.push([ox + c[0] * sx, oy + c[1] * sx, Math.max(24, 12 / 0.2 * sx), i]);
          for (const [kind, u, v, da, col] of S.vz) {
            const [x, y] = W(m, u, v), z = gz(x, y), h = m[2] + da, [ix, iy] = toImg(x, y, z), k = ((Math.round(h / (Math.PI * 2) * NDIR) % NDIR) + NDIR) % NDIR;
            items.push({ y: iy, f: () => {
              const spr = sprite(kind, col, k);
              api.drawOccluded(spr.c, ix + spr.x0, iy + spr.y0, spr.w, spr.h, x, y, z + 0.5, view);
              const mj = MAJAK[kind];
              if (!mj || skryty(x, y, z + 1.6, 0)) return;
              const t = nowMs / 1000, r = Math.max(1.5, 0.22 / 0.2 * sx);
              mj.forEach(([s, w, hz], j) => {                // dva majáky střídavě, rychlý dvojzáblesk
                const f = (t * 2.2 + (j % 2) * 0.5 + i * 0.37) % 1, on = f < 0.12 || (f > 0.2 && f < 0.3);
                const px = x + Math.cos(h) * s - Math.sin(h) * w, py = y + Math.sin(h) * s + Math.cos(h) * w, p = toImg(px, py, z + hz), X = ox + p[0] * sx, Y = oy + p[1] * sx;
                ctx.fillStyle = on ? '#9cc4ff' : '#1d3f9a'; ctx.fillRect(X - r / 2, Y - r / 2, r, r);
                if (!on) return;
                const G = (noc ? 7 : 2.5) / 0.2 * sx, gr = ctx.createRadialGradient(X, Y, 0, X, Y, G);
                gr.addColorStop(0, noc ? 'rgba(70,130,255,0.55)' : 'rgba(90,150,255,0.45)'); gr.addColorStop(1, 'rgba(60,110,255,0)');
                ctx.fillStyle = gr; ctx.fillRect(X - G, Y - G, 2 * G, 2 * G);
              });
            } });
          }
          { const [x, y] = W(m, ...S.troj), z = gz(x, y), [ix, iy] = toImg(x, y, z), k = ((Math.round(m[2] / (Math.PI * 2) * NDIR) % NDIR) + NDIR) % NDIR;
            items.push({ y: iy, f: () => { const spr = sprite('troj', null, k); api.drawOccluded(spr.c, ix + spr.x0, iy + spr.y0, spr.w, spr.h, x, y, z + 0.2, view); } }); }
          S.lide.forEach(([u, v, sm], j) => {
            const [x, y] = W(m, u, v), z = gz(x, y), [, iy] = toImg(x, y, z);
            if (skryty(x, y, z, 1.6)) return;
            const krok = Math.sin(nowMs / 4000 + j * 2) > 0.6, dx = Math.cos(m[2]) * sm, dy = Math.sin(m[2]) * sm;   // občas pár kroků podél silnice
            items.push({ y: iy, f: () => api.drawPerson(x, y, z, 7 + i * 5 + j, { vesta: ['#c8e03a', '#1e2a44'], dx, dy, frame: krok ? Math.floor(nowMs / 250) % 4 : 0 }, view) });
          });
        }
        items.sort((a, b) => a.y - b.y);
        for (const it of items) it.f();
      }, { layer: 'world' });

      const closePop = () => { if (pop) { pop.remove(); pop = null; } };
      const osd = document.getElementById('osd');
      unsubClick = api.onMapClick((e) => {
        closePop();
        let best = null, bd = 1e9;
        for (const [X, Y, r, i] of drawn) { const d = Math.hypot(X - e.screenX, Y - e.screenY); if (d < r && d < bd) { bd = d; best = i; } }
        if (best === null) return false;
        const m = M[best], r = osd?.getBoundingClientRect() || { left: 0, top: 0 }, n = m[4];
        pop = document.createElement('div');
        pop.style.cssText = 'position:fixed;z-index:50;max-width:280px;padding:8px 10px;border-radius:6px;background:rgba(24,26,32,.92);color:#f2f2ee;'
          + 'font:13px/1.35 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.4)';
        if (matchMedia('(max-width: 640px)').matches) Object.assign(pop.style, { left: '8px', right: '8px', maxWidth: 'none', bottom: 'calc(72px + env(safe-area-inset-bottom, 0px))' });
        else { pop.style.left = `${Math.min(r.left + e.screenX + 12, innerWidth - 292)}px`; pop.style.top = `${Math.max(8, r.top + e.screenY - 80)}px`; }
        const b = document.createElement('b'); b.textContent = 'Ilustrační scéna'; pop.appendChild(b);
        const druhy = m[5].map((c, d) => [c, d]).filter(([c]) => c).sort((p, q) => q[0] - p[0]).map(([c, d]) => (c > 1 ? `${c}× ` : '') + DRUH[d]).join(', ');
        const t = document.createElement('div');
        t.textContent = `Na tomto místě Policie ČR evidovala za ${D.obdobi || 'sledované období'} ${n} ${n === 1 ? 'nehodu' : n < 5 ? 'nehody' : 'nehod'} (${druhy})`
          + (m[6] ? `, zraněných osob: ${m[6]}.` : '.') + ' Auta a lidé ve scéně jsou vymyšlení.';
        pop.appendChild(t);
        const a = document.createElement(D.url ? 'a' : 'span'); a.style.color = '#8cc4ff'; a.textContent = 'Zdroj: ' + D.zdroj;
        if (D.url) { a.target = '_blank'; a.rel = 'noopener'; a.href = D.url; }
        pop.appendChild(a);
        document.body.appendChild(pop);
        return true;
      }, { priority: 5 });
    },
    onDestroy() { if (unsubFrame) unsubFrame(); if (unsubClick) unsubClick(); if (pop) pop.remove(); },
  });
})();
