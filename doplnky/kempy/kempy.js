// Doplněk „Kempy“: v kempech z OSM (místa vybral hook overlay_hook.py mimo budovy a kmeny) stojí stany, karavany a obytňáky,
// u stanů a karavanů auta. Obsazenost podle ročního období a dne v týdnu (léto plno, o víkendu víc, jaro a podzim pár, zima skoro
// nic), host zůstává tři dny; vše z pražského data, takže všichni návštěvníci vidí totéž. Večer a v noci svítí část stanů
// a oken karavanů a u části hoří ohníček s lidmi kolem (za deště a sněžení ne). Jen zblízka, vrstva Lidé. Kreslí se jako stroje
// v doplňku pole (kvádry a jehlany stínované sluncem, obrys 1 px). Kliknutí na stan nebo karavan ukáže kemp; obsazenost je ilustrační.
(() => {
  const ID = 'kempy';
  const Izomapa = window.Izomapa;
  if (!Izomapa) return;
  let unsub = null, unsubClick = null, pop = null;

  const NDIR = 16, MIN_SX = 0.6, MAX_OBJ = 600;         // oddálená mapa: stan by měl pár pixelů a drawOccluded v lese je drahé; MAX_OBJ = strop objektů na snímek
  const MAX_OREZ = 4;                                    // ořez stromy a domy (drawOccluded) je drahý: jen u karavanů a obytňáků, nejvýš tolik za snímek
  const SUNV = (() => { const v = [0.38, -0.68, 0.62], n = Math.hypot(...v); return v.map((q) => q / n); })();
  const lit = (rgb, d, f) => { const k = (0.62 + 0.42 * Math.max(0, d)) / 0.88 * f; return `rgb(${rgb.map((q) => Math.min(255, Math.round(q * k))).join(',')})`; };
  const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const PRG = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Prague', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  let offT = -1e15, off = 0;
  const pragueOff = (t) => {                                // posun Europe/Prague proti UTC v sekundách, jednou za minutu
    if (Math.abs(t - offT) > 60000) {
      const p = Object.fromEntries(PRG.formatToParts(new Date(t)).map((q) => [q.type, +q.value]));
      offT = t; off = Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - t) / 1000);
    }
    return off;
  };
  const layerOn = (id) => { const e = document.getElementById(id); return !e || e.checked; };

  // obsazenost [všední den, sobota]; pátek a neděle mezi tím
  const OCC = { summer: [0.5, 0.92], spring: [0.06, 0.2], autumn: [0.04, 0.14], winter: [0.01, 0.03] };
  const WEEKEND = [0, 0, 0, 0, 0.55, 1, 0.65];               // pondělí … neděle
  const share = (season, day) => {
    const [a, b] = OCC[season] ?? OCC.summer, w = (day + 3) % 7;   // 1. 1. 1970 byl čtvrtek
    return Math.min(0.95, (a + (b - a) * WEEKEND[w]) * (0.85 + 0.3 * rnd(day * 3.7)));
  };

  const WHITE = [232, 230, 222], WHITE2 = [208, 206, 200], DK = [40, 40, 42], GLASS = [58, 74, 90], WIN = [70, 86, 100], GLOW = [255, 206, 120];
  const TENT = [[214, 72, 44], [52, 120, 64], [44, 92, 168], [230, 176, 46], [120, 128, 64], [216, 112, 40], [80, 150, 170], [150, 60, 110]];
  const CAR = [[190, 40, 36], [40, 60, 120], [210, 210, 214], [60, 62, 66], [140, 146, 150], [30, 90, 70], [120, 30, 30], [230, 230, 226]];
  const STRIPE = [[180, 52, 44], [44, 92, 168], [90, 98, 104], [196, 140, 52]];
  const SKIN = ['#f0c8a0', '#e0b088', '#c89068', '#8a5a3a'], SHIRT = ['#c23a2a', '#2f6fd1', '#e8e4da', '#2aa36b', '#f2c230', '#5a3a7a', '#7a7f88'], HAIR = ['#3a2a1a', '#6a4a2a', '#c8a868', '#1d1f24', '#8a8a88'];

  // díly modelu (s dopředu, t doleva, z nahoru; metry): {f: stěny [[s, t, z]…], c: barva, o: pořadí, ref: bod uvnitř (natočení stěny ven), w: okno, g: svítí}
  function model(kind, col) {
    const P = [], box = (s0, s1, t0, t1, z0, z1, c, o = 0, w = 0) => P.push({ c, o, w, z0, ref: [(s0 + s1) / 2, (t0 + t1) / 2, (z0 + z1) / 2], f: [
      [[s0, t0, z0], [s1, t0, z0], [s1, t1, z0], [s0, t1, z0]], [[s0, t0, z1], [s1, t0, z1], [s1, t1, z1], [s0, t1, z1]],
      [[s0, t0, z0], [s1, t0, z0], [s1, t0, z1], [s0, t0, z1]], [[s0, t1, z0], [s1, t1, z0], [s1, t1, z1], [s0, t1, z1]],
      [[s0, t0, z0], [s0, t1, z0], [s0, t1, z1], [s0, t0, z1]], [[s1, t0, z0], [s1, t1, z0], [s1, t1, z1], [s1, t0, z1]]] });
    // pruh nebo okna na boku (tenké desky na t = ±W, s ends i na čelech): plný kvádr přes celou šířku by vnitřkem prosvítal na střechu
    const band = (s0, s1, z0, z1, W, c, o, w = 0, ends = false) => {
      box(s0, s1, W, W + 0.03, z0, z1, c, o, w); box(s0, s1, -W - 0.03, -W, z0, z1, c, o, w);
      if (ends) { box(s1, s1 + 0.03, -W, W, z0, z1, c, o, w); box(s0 - 0.03, s0, -W, W, z0, z1, c, o, w); }
    };
    // stan: obdélník s0..s1 × t0..t1 dole, hřeben r0..r1 ve výšce h (r = s: svislé čelo, jinak valbový „iglú“), vchod vepředu
    const tent = (s0, s1, t0, t1, r0, r1, h, c) => {
      const ref = [(s0 + s1) / 2, 0, h / 3];
      P.push({ c, o: 0, z0: 0, g: 1, ref, f: [[[s0, t1, 0], [s1, t1, 0], [r1, 0, h], [r0, 0, h]], [[s0, t0, 0], [s1, t0, 0], [r1, 0, h], [r0, 0, h]],
        [[s1, t0, 0], [s1, t1, 0], [r1, 0, h]], [[s0, t0, 0], [s0, t1, 0], [r0, 0, h]]] });
      const e = 0.03, dz = 0.72 * h, ds = (s1 - r1) * 0.72, dw = Math.abs(t1) * 0.4;
      P.push({ c: c.map((q) => q * 0.45), o: 1, z0: 0, ref, f: [[[s1 + e, -dw, 0], [s1 + e, dw, 0], [s1 - ds + e, 0, dz]]] });
    };
    if (kind === 'stan') tent(-1.1, 1.1, -0.95, 0.95, -0.25, 0.25, 1.15, col);
    else if (kind === 'stan2') tent(-1.9, 1.9, -1.25, 1.25, -1.9, 1.9, 1.7, col);
    else if (kind === 'karavan') {
      box(-0.45, 0.45, -1.0, 1.0, 0, 0.62, DK, -1); box(2.4, 3.5, -0.08, 0.08, 0.3, 0.42, DK, -1);
      box(-2.4, 2.4, -1.1, 1.1, 0.35, 2.45, WHITE); box(-0.3, 0.3, -0.3, 0.3, 2.45, 2.6, WHITE2, 1);
      band(-2.4, 2.4, 1.05, 1.2, 1.1, col, 1, 0, true);
      band(-1.7, -0.6, 1.45, 1.95, 1.1, WIN, 2, 1); band(0.5, 1.6, 1.45, 1.95, 1.1, WIN, 2, 1); box(2.4, 2.43, -0.6, 0.6, 1.5, 1.9, WIN, 2, 1);
    } else if (kind === 'obytnak') {
      box(-2.6, -1.8, -1.0, 1.0, 0, 0.7, DK, -1); box(2.3, 3.0, -1.0, 1.0, 0, 0.7, DK, -1);
      box(-3.4, 2.0, -1.15, 1.15, 0.45, 3.0, WHITE); box(2.0, 3.4, -1.05, 1.05, 0.45, 1.9, WHITE); box(2.0, 2.9, -1.15, 1.15, 2.1, 3.0, WHITE);
      box(3.4, 3.43, -0.95, 0.95, 1.05, 1.8, GLASS, 1); band(-3.4, 2.0, 1.1, 1.3, 1.15, col, 1); box(-3.43, -3.4, -1.15, 1.15, 1.1, 1.3, col, 1);
      band(-2.6, -1.2, 1.7, 2.3, 1.15, WIN, 2, 1); band(-0.6, 0.6, 1.7, 2.3, 1.15, WIN, 2, 1);
    } else {                                                 // auto
      box(-1.6, -1.0, -0.85, 0.85, 0, 0.55, DK, -1); box(1.0, 1.6, -0.85, 0.85, 0, 0.55, DK, -1);
      box(-2.1, 2.1, -0.88, 0.88, 0.3, 0.95, col); box(-1.3, 0.7, -0.8, 0.8, 0.95, 1.45, GLASS); box(-1.2, 0.6, -0.8, 0.8, 1.45, 1.5, col);
    }
    return P;
  }

  Izomapa.registerPlugin(ID, {
    onInit(api) {
      const D = api.getPluginData(ID);
      if (!D || !(D.kempy || []).length) return;
      // koruny v kempu a kolem (stany se za nimi schovají) jsou v souborech po čtvercích a stahují se, až je kemp vidět zblízka
      const maStromy = new Set();
      const stromy = (K) => { for (const k of K.st || []) if (!maStromy.has(k)) { maStromy.add(k); fetch(`doplnky/${ID}/stromy_${k}.json?${D.stromy[k]}`).then((r) => (r.ok ? r.json() : [])).then(api.addTrees).catch(() => {}); } };
      const toImg = api.toImg, gz = api.gz;
      const O3 = toImg(0, 0, 0), col3 = (x, y, z) => { const p = toImg(x, y, z); return [p[0] - O3[0], p[1] - O3[1]]; };
      // směr ke kameře: nulový vektor promítání (toImg je lineární), nahoru kladný
      const V = (() => { const a = col3(1, 0, 0), b = col3(0, 1, 0), c = col3(0, 0, 1); const v = [b[0] * c[1] - c[0] * b[1], c[0] * a[1] - a[0] * c[1], a[0] * b[1] - b[0] * a[1]]; return v[2] < 0 ? v.map((q) => -q) : v; })();
      const camps = D.kempy.map((K, ci) => {
        const r = Math.max(10, ...K.m.map(([x, y]) => Math.hypot(x - K.c[0], y - K.c[1]))) + 10;
        return { ...K, ci, r, fires: (D.ohniste || []).filter(([x, y]) => Math.hypot(x - K.c[0], y - K.c[1]) < r) };
      });

      const SPR = new Map();
      function sprite(kind, col, k, nf, glow) {               // nf = ztmavení v noci, glow = svítí uvnitř (stan, okna)
        const key = `${kind}${col}${k}${nf}${glow}`; if (SPR.has(key)) return SPR.get(key);
        const a = k / NDIR * Math.PI * 2, fx = Math.cos(a), fy = Math.sin(a);
        const R = (s, t, z) => col3(fx * s - fy * t, fy * s + fx * t, z);
        const W3 = (s, t, z) => [fx * s - fy * t, fy * s + fx * t, z];
        const parts = model(kind, col).map((p) => [p, p.o, p.z0, R(p.ref[0], p.ref[1], 0)[1]]).sort((p, q) => p[1] - q[1] || p[2] - q[2] || p[3] - q[3]);
        const faces = [];
        for (const [p] of parts) {
          const ref = W3(...p.ref);
          for (const f of p.f) {
            const w = f.map((q) => W3(...q)), n = [0, 0, 0], m = [0, 0, 0];
            for (let i = 0; i < w.length; i++) {               // normála (Newell) natočená od bodu uvnitř dílu ven
              const A = w[i], B = w[(i + 1) % w.length];
              n[0] += (A[1] - B[1]) * (A[2] + B[2]); n[1] += (A[2] - B[2]) * (A[0] + B[0]); n[2] += (A[0] - B[0]) * (A[1] + B[1]);
              for (let j = 0; j < 3; j++) m[j] += A[j] / w.length;
            }
            const nl = Math.hypot(...n) || 1, sg = (m[0] - ref[0]) * n[0] + (m[1] - ref[1]) * n[1] + (m[2] - ref[2]) * n[2] < 0 ? -1 : 1;
            for (let j = 0; j < 3; j++) n[j] *= sg / nl;
            if (n[0] * V[0] + n[1] * V[1] + n[2] * V[2] <= 1e-6) continue;
            const on = glow && (p.g || p.w), d = n[0] * SUNV[0] + n[1] * SUNV[1] + n[2] * SUNV[2];
            const fill = on ? (p.w ? lit(GLOW, 1, 1) : lit(p.c.map((q, j) => q * 0.45 + GLOW[j] * 0.55), d, 1)) : lit(p.c, d, nf);
            faces.push([f.map((q) => R(...q)), fill]);
          }
        }
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (const [pts] of faces) for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
        x0 = Math.floor(x0) - 1; y0 = Math.floor(y0) - 1;
        const cw = Math.ceil(x1) - x0 + 2, chh = Math.ceil(y1) - y0 + 2, cv = document.createElement('canvas'); cv.width = cw; cv.height = chh;
        const g = cv.getContext('2d');
        for (const [pts, fill] of faces) { g.fillStyle = fill; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x - x0, y - y0) : g.moveTo(x - x0, y - y0))); g.closePath(); g.fill(); }
        const im = g.getImageData(0, 0, cw, chh), dd = im.data, solid = new Uint8Array(cw * chh);
        for (let i = 0; i < cw * chh; i++) { solid[i] = dd[i * 4 + 3] >= 110 ? 1 : 0; dd[i * 4 + 3] = solid[i] ? 255 : 0; }
        for (let y = 0; y < chh; y++) for (let x = 0; x < cw; x++) {   // obrys 1 px jako u strojů v doplňku pole
          const i = y * cw + x; if (solid[i]) continue;
          if ((x > 0 && solid[i - 1]) || (x < cw - 1 && solid[i + 1]) || (y > 0 && solid[i - cw]) || (y < chh - 1 && solid[i + cw])) dd.set([27, 28, 34, 255], i * 4);
        }
        g.putImageData(im, 0, 0);
        const spr = { c: cv, x0, y0 }; SPR.set(key, spr); return spr;
      }

      // obsazení kempu na den: místo i je obsazené, když je jeho los v tomto třídenním pobytu pod podílem dne
      const plans = new Map();
      function plan(C, season, day) {
        const key = season + day, old = plans.get(C.ci); if (old && old.key === key) return old;
        const sh = share(season, day), units = [];
        C.m.forEach(([x, y, free], i) => {
          const sd = C.ci * 7919 + i * 31, stay = Math.floor((day + Math.floor(rnd(sd) * 3)) / 3), q = (j) => rnd(sd * 1.31 + stay * 17.3 + j);
          if (q(0) >= sh) return;
          const tents = C.stany && season !== 'winter', r = q(1);
          const kind = tents && r < 0.36 ? 'stan' : tents && r < 0.56 ? 'stan2' : (tents ? r < 0.8 : r < 0.55) ? 'karavan' : 'obytnak';
          const a = Math.floor(q(2) * NDIR), an = a / NDIR * Math.PI * 2, fx = Math.cos(an), fy = Math.sin(an);
          const u = { C, x, y, k: a, kind, col: (kind.startsWith('stan') ? TENT : STRIPE)[Math.floor(q(3) * 8) % (kind.startsWith('stan') ? 8 : 4)],
            free, light: q(4), fire: kind !== 'obytnak' && q(5) < 0.3, ppl: 1 + Math.floor(q(6) * 3), sd };
          units.push(u);
          if (kind !== 'obytnak' && (kind === 'karavan' || q(7) < 0.6)) {   // auto vedle (u karavanu vždy)
            const side = kind === 'karavan' ? -3.3 : 3.2, cx = x - fy * side, cy = y + fx * side;
            units.push({ C, x: cx, y: cy, k: (a + (q(8) < 0.5 ? 0 : NDIR / 2)) % NDIR, kind: 'auto', col: CAR[Math.floor(q(9) * 8)], light: 1, sd, free });
          }
          if (u.fire) { const d = kind === 'karavan' ? 4.6 : 3.2; u.fx = x + fx * d + fy * 0.8; u.fy = y + fy * d - fx * 0.8; }   // před vchodem, u karavanu za ojí
        });
        const p = { key, units, sh }; plans.set(C.ci, p); return p;
      }

      // zakrytí stromem nebo domem se neptá každý snímek (jako lidé na pláži v doplňku lode): jednou za ms (rozložené podle polohy)
      const skryte = (o, x, y, z, now, ms) => { if (!(now < o.hT)) { o.hid = api.occluded(x, y, z); o.hT = now + ms * (0.75 + 0.5 * rnd(x * 7.1 + y)); } return o.hid; };
      const VELKE = { karavan: 1, obytnak: 1 };
      const drawn = [];
      unsub = api.onFrame((ctx, view) => {
        drawn.length = 0;
        const { sx, ox, oy, night } = view;
        if (sx < MIN_SX || !layerOn('l-people')) return;
        const now = Date.now(), loc = now / 1000 + pragueOff(now), day = Math.floor(loc / 86400), hr = (loc - day * 86400) / 3600;
        const env = api.getEnvironment?.() || {}, deep = env.realTime && hr > 1.5 && hr < 5;   // skutečný čas: po půl druhé ohně dohoří, svítí málokdo
        const dark = night > 0.3, nf = night < 0.35 ? 1 : night < 0.7 ? 0.78 : 0.6;
        const fireOn = dark && !deep && view.weather !== 'rain' && view.weather !== 'snow', lightShare = deep ? 0.08 : 0.45;
        const list = [];
        for (const C of camps) {
          const c = toImg(C.c[0], C.c[1], gz(C.c[0], C.c[1]));
          if (!view.vis(c[0], c[1], C.r / 0.2 * sx + 80)) continue;
          stromy(C);
          const P = plan(C, view.season, day);
          for (const u of P.units) {
            if (view.eco && (u.sd & 1)) continue;             // úsporný režim: polovina míst (auto se stanem spolu)
            if (list.length > MAX_OBJ) break;
            const z = gz(u.x, u.y), ip = toImg(u.x, u.y, z);
            if (!view.vis(ip[0], ip[1], 60)) continue;
            // se zakrytým středem (pod korunou, za domem) se nekreslí; ptá se jednou za 3 s (data čtverců se dohrávají)
            if (!u.free && view.now - (u.hidT ?? -1e9) > 3000 * (0.75 + 0.5 * rnd(u.sd + 0.5))) { u.hid = api.occluded(u.x, u.y, z + 0.3); u.hidT = view.now; }
            if (!u.hid) list.push({ t: 0, u, z, ip });
            if (u.fire && fireOn) {
              const fz = gz(u.fx, u.fy), fp = toImg(u.fx, u.fy, fz);
              list.push({ t: 1, u, o: u.fo || (u.fo = {}), x: u.fx, y: u.fy, z: fz, ip: fp });
              for (let j = 0; j < u.ppl; j++) {               // lidé kolem ohně, obličejem k němu
                const an = Math.PI * (0.15 + 0.7 * j / Math.max(1, u.ppl - 1) + rnd(u.sd + j) * 0.2) + (u.k / NDIR) * Math.PI * 2, x = u.fx + Math.cos(an) * 1.2, y = u.fy + Math.sin(an) * 1.2, pz = gz(x, y), pp = toImg(x, y, pz);
                list.push({ t: 2, u, j, o: (u.po || (u.po = []))[j] || (u.po[j] = {}), x, y, z: pz, ip: pp, d: pp[0] < fp[0] ? 1 : -1 });
              }
            }
          }
          if (fireOn && P.sh > 0.05) C.fires.forEach(([x, y], i) => {   // ohniště z OSM hoří, když je v kempu kdo
            const fz = gz(x, y), fp = toImg(x, y, fz); if (view.vis(fp[0], fp[1], 60)) list.push({ t: 1, u: null, o: (C.fo || (C.fo = C.fires.map(() => ({}))))[i], x, y, z: fz, ip: fp });
          });
        }
        if (!list.length) return;
        list.sort((a, b) => a.ip[1] - b.ip[1]);
        const tt = view.now / 1000, hpx = Math.abs(col3(0, 0, 1)[1]), u10 = hpx * 0.1 * sx;   // bod 10 cm jako u chodců
        let orez = 0;
        for (const e of list) {
          const X = ox + e.ip[0] * sx, Y = oy + e.ip[1] * sx;
          if (e.t === 0) {
            const u = e.u, glow = dark && u.kind !== 'auto' && u.light < lightShare ? 1 : 0, spr = sprite(u.kind, u.col, u.k, nf, glow);
            const orezat = !u.free && VELKE[u.kind] && orez < MAX_OREZ;
            if (!orezat) ctx.drawImage(spr.c, Math.round(ox + (e.ip[0] + spr.x0) * sx), Math.round(oy + (e.ip[1] + spr.y0) * sx), Math.round(spr.c.width * sx), Math.round(spr.c.height * sx));   // nic před ním (hook), malý nebo nad strop: bez ořezu
            else { orez++; api.drawOccluded(spr.c, e.ip[0] + spr.x0, e.ip[1] + spr.y0, spr.c.width, spr.c.height, u.x, u.y, e.z + 0.3, view); }
            drawn.push([ox + (e.ip[0] + spr.x0) * sx, oy + (e.ip[1] + spr.y0) * sx, spr.c.width * sx, spr.c.height * sx, u.C, u, e.z]);
          } else if (e.t === 1) {                               // ohníček: záře na zemi, polena, plameny po pixelech
            if (skryte(e.o, e.x, e.y, e.z + 0.3, view.now, 2000)) continue;
            const p = Math.max(1, Math.round(sx)), fl = rnd(Math.floor(tt * 9) + e.x);
            const rg = ctx.createRadialGradient(X, Y, 0, X, Y, 22 * sx);
            rg.addColorStop(0, `rgba(255,170,80,${0.32 + 0.08 * fl})`); rg.addColorStop(1, 'rgba(255,150,60,0)');
            ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = rg; ctx.fillRect(X - 22 * sx, Y - 22 * sx, 44 * sx, 44 * sx); ctx.restore();
            const x0 = Math.round(X - 2 * p), y0 = Math.round(Y);
            ctx.fillStyle = '#4a3020'; ctx.fillRect(x0, y0 - p, 4 * p, p); ctx.fillStyle = '#6a4428'; ctx.fillRect(x0 + p, y0 - 2 * p, 2 * p, p);
            for (let j = 0; j < 3; j++) {
              const h = 1 + Math.floor(rnd(Math.floor(tt * 10) * 3 + j + e.y) * 3);
              ctx.fillStyle = '#e8541c'; ctx.fillRect(x0 + (j + 0.5) * p, y0 - (2 + h) * p, p, h * p);
              ctx.fillStyle = '#ffd24a'; ctx.fillRect(x0 + (j + 0.5) * p, y0 - (2 + Math.max(1, h - 1)) * p, p, Math.max(1, h - 1) * p * 0.6);
            }
            if (fl > 0.7) { ctx.fillStyle = '#ffb040'; ctx.fillRect(x0 + Math.floor(fl * 4) * p, y0 - (6 + Math.floor(fl * 3)) * p, p, p); }   // jiskra
          } else {                                              // sedící postava u ohně (body po 10 cm, d zrcadlí)
            if (u10 < 0.3 || skryte(e.o, e.x, e.y, e.z + 0.4, view.now, 2000)) continue;
            const s = e.u.sd + e.j * 13, M = (x0, y0, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(X + (e.d > 0 ? x0 : -x0 - w) * u10), Math.round(Y + y0 * u10), Math.max(1, Math.round(w * u10)), Math.max(1, Math.round(h * u10))); };
            const OUT = 'rgba(24,26,32,0.85)', skin = SKIN[s % 4], shirt = SHIRT[Math.floor(rnd(s) * SHIRT.length)], hair = HAIR[Math.floor(rnd(s + 1) * HAIR.length)];
            M(-1, -3, 5, 2.5, OUT); M(-0.5, -2.5, 4, 1.5, '#2f3a52'); M(-3, -9, 4, 7, OUT); M(-2.5, -8.5, 3, 5, shirt);
            M(-3, -12, 4, 4, OUT); M(-2.5, -11.5, 3, 3, skin); M(-2.5, -11.5, 3, 1, hair);
          }
        }
      }, { layer: 'world' });

      // kliknutí na stan, karavan nebo auto: bublina s kempem (jako u lodí v doplňku lode)
      const closePop = () => { if (pop) { pop.remove(); pop = null; } };
      unsubClick = api.onMapClick?.((e) => {
        closePop();
        const r = document.getElementById('osd')?.getBoundingClientRect();
        const hit = [...drawn].reverse().find(([x, y, w, h, , u, z]) => e.screenX >= x - 4 && e.screenX <= x + w + 4 && e.screenY >= y - 4 && e.screenY <= y + h + 4
          && !api.occluded(u.x, u.y, z + 0.3, 1, 1.5));   // stan celý pod korunou nebo za domem neukradne klik na budovu
        if (!r || !hit) return false;
        const C = hit[4];
        pop = document.createElement('div');
        pop.style.cssText = 'position:fixed;z-index:50;max-width:260px;padding:8px 10px;border-radius:6px;background:rgba(24,26,32,.92);color:#f2f2ee;'
          + 'font:13px/1.35 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.4)';
        if (matchMedia('(max-width: 640px)').matches) {   // telefon: dole nad lištou jako karta místa
          Object.assign(pop.style, { left: '8px', right: '8px', maxWidth: 'none', bottom: 'calc(72px + env(safe-area-inset-bottom, 0px))' });
        } else { pop.style.left = `${Math.min(r.left + e.screenX + 12, innerWidth - 272)}px`; pop.style.top = `${Math.max(8, r.top + e.screenY - 70)}px`; }
        const b = document.createElement('b'); b.textContent = C.nazev; pop.appendChild(b);
        const t = document.createElement('div'); t.textContent = 'Kemp. Stany, karavany a ohně na mapě jsou ilustrační, obsazenost neodpovídá skutečnosti.'; pop.appendChild(t);
        if (/^https?:\/\//i.test(C.web || '')) {
          const a = document.createElement('a'); a.href = C.web; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = C.web.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
          a.style.color = '#9cc8ff'; const d = document.createElement('div'); d.appendChild(a); pop.appendChild(d);
        }
        document.body.appendChild(pop);
        return true;
      }, { priority: 4 });
    },
    onDestroy() { if (unsub) unsub(); if (unsubClick) unsubClick(); if (pop) pop.remove(); },
  });
})();
