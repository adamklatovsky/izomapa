// Doplněk „Ptáci na jezeře“: ilustrační ptáci (assets/doplnky/ptaci.json), nejde o skutečné pozorování. Voda: ručně kreslené jezero
// a rybníky z dat mapy (vody v overlay_hook.py), hloučků na každé vodě podle plochy.
// Hloučky labutí a divokých kachen pomalu plují tam a zpět podél břehu (3–30 m od něj, po vodě); na jaře a v létě má část
// hloučků mláďata (kachna s káčaty v řadě za sebou, pár labutí s šedými mláďaty). Volavky stojí v rákosí (body z rákosí
// u vody, viz overlay_hook.py), každých 5 minut popojdou o pár metrů a jednou za 20 minut přeletí jinam. V zimě je jezero
// zamrzlé: nic neplave, na ledu stojí a sedí hloučky racků. Za soumraku jednou za čas přeletí nad jezerem hejno (husy do V,
// v létě hejnko kachen). V noci jen spící hloučky na vodě (hlava schovaná, ztmavlé barvy). Všechny polohy se počítají
// z hodin a z čísla hloučku, takže všichni návštěvníci vidí totéž. Ptáci se kreslí po bodech 10 cm jako chodci, jen zblízka,
// patří k vrstvě Lidé (vlastní vrstvu „Zvířata“ jádro zatím nemá). ?ptaci=hejno: přelet hned a pak jeden za druhým, i ve dne (v konzoli izoPtaci()).
// Kolonie ("kolonie"): v sezóně (výchozí jaro a léto) sedí racci chechtaví na ostrůvku, část plave kolem a část krouží nad ním,
// jen ve dne; na podzim tam sedí nanejvýš pár, v zimě nikdo. Racci za lodí ("racci_za_lodi"): za zádí jedoucího parníku
// (doplněk lode zveřejní polohy přes Izomapa.getLib('lode')) letí hlouček racků, krouží a dohánějí loď; ve dne, ne v zimě.
// ?ptaci=racci: kolonie v každém ročním období i v noci; racci za lodí jen za jedoucím parníkem (lode v noci nejezdí).
(() => {
  const ID = 'ptaci';
  const Izomapa = window.Izomapa;
  if (!Izomapa) return;
  let unsub = null, unsubSky = null, unsubClick = null, pop = null;

  const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const layerOn = (id) => { const e = document.getElementById(id); return !e || e.checked; };
  const QP = new URLSearchParams(location.search).get('ptaci'), TEST = QP === 'hejno', RTEST = QP === 'racci';
  const WEATHER = { clear: 1, fog: 1, rain: 0.6, snow: 0.8 };
  // barvy (RGB); v noci a za soumraku se ztmaví jako dlaždice
  const RGB = { out: [24, 26, 32], w: [246, 246, 240], k: [27, 28, 32], dg: [150, 152, 150], br: [122, 74, 52], gr: [34, 98, 60], y: [226, 196, 60],
    bn: [140, 106, 70], bl: [112, 84, 56], or: [228, 128, 40], ch: [196, 168, 92], gy: [150, 140, 128], pk: [214, 150, 140], lg: [176, 186, 196],
    ly: [196, 176, 96], hg: [150, 156, 162], hd: [94, 100, 110], hw: [222, 224, 222], fl: [66, 60, 54], hk: [70, 52, 46], rb: [176, 46, 40] };
  let palF = -1, PAL = {};
  const palette = (night) => {
    const f = Math.round((1 - 0.55 * Math.min(1, night)) * 50) / 50;
    if (f !== palF) { palF = f; PAL = Object.fromEntries(Object.entries(RGB).map(([k, c]) => [k, k === 'out' ? 'rgba(24,26,32,0.85)' : `rgb(${c.map((q) => Math.round(q * f)).join(',')})`])); }
    return PAL;
  };

  // postavy: obdélníky [x, y, š, v, barva] v bodech 10 cm, čelem doprava, y = 0 je hladina (nebo led), nahoru záporně
  const FIG = {
    kacer: [[-3, -2, 5, 2, 'dg'], [-3.8, -2.6, 1, 1, 'k'], [1, -2, 1.5, 2, 'br'], [1.6, -4, 1.5, 2, 'gr'], [1.6, -2.4, 1.5, 0.4, 'w'], [3.1, -3.4, 1, 0.7, 'y']],
    kachna: [[-3, -2, 5, 2, 'bn'], [-3.8, -2.4, 1, 0.8, 'bn'], [1.6, -4, 1.5, 2, 'bl'], [3.1, -3.4, 1, 0.7, 'or']],
    kacerS: [[-3, -2, 5, 2, 'dg'], [-3.8, -2.6, 1, 1, 'k'], [0, -3.2, 1.8, 1.4, 'gr']],          // spí: hlava na zádech
    kachnaS: [[-3, -2, 5, 2, 'bn'], [0, -3.2, 1.8, 1.4, 'bl']],
    kace: [[-1, -1, 2, 1, 'ch'], [0.5, -2, 1, 1, 'ch']],
    labut: [[-6, -3, 10, 3, 'w'], [-7, -4, 2, 1.5, 'w'], [-4, -4, 6, 1, 'w'], [3, -8, 1.2, 5, 'w'], [3, -9, 2.6, 1.4, 'w'], [5.6, -8.7, 1.3, 0.8, 'or'], [5.2, -9.1, 0.5, 0.6, 'k']],
    labutS: [[-6, -3, 10, 3, 'w'], [-7, -4, 2, 1.5, 'w'], [-4, -4, 6, 1, 'w'], [1, -5, 2.2, 1.4, 'w'], [3.2, -4.8, 0.8, 0.6, 'or']],
    mlade: [[-3, -2, 5, 2, 'gy'], [1.5, -4, 0.8, 2, 'gy'], [1.5, -4.6, 1.6, 1, 'gy'], [3.1, -4.4, 0.6, 0.5, 'k']],
    racek: [[-0.8, -1.6, 0.4, 1.6, 'pk'], [0.3, -1.6, 0.4, 1.6, 'pk'], [-2.5, -3.6, 4.2, 2, 'w'], [-3, -3.6, 3.5, 0.9, 'lg'], [-3.6, -3.4, 1, 0.6, 'k'], [1.4, -4.8, 1.5, 1.4, 'w'], [2.9, -4.3, 0.8, 0.5, 'y']],
    volavka: [[-0.8, -5, 0.4, 5, 'ly'], [0.4, -5, 0.4, 5, 'ly'], [-2.5, -8, 4, 3, 'hg'], [-2.5, -8, 3.2, 1.2, 'hd'], [-3.3, -6.5, 1, 1, 'hd'], [1, -11, 0.8, 3.5, 'hw'], [1, -12, 1.6, 1.2, 'hw'], [-0.2, -11.8, 1.4, 0.4, 'k'], [2.6, -11.7, 1.8, 0.5, 'y']],
    letA: [[-3, -1.2, 5, 1.2, 'hg'], [2, -1.6, 1.3, 1.2, 'hw'], [3.3, -1.2, 1.6, 0.4, 'y'], [-5.5, -0.8, 2.5, 0.4, 'ly'], [-1.8, -4.2, 3.2, 3, 'hd']],   // volavka v letu, křídla nahoře
    letB: [[-3, -1.2, 5, 1.2, 'hg'], [2, -1.6, 1.3, 1.2, 'hw'], [3.3, -1.2, 1.6, 0.4, 'y'], [-5.5, -0.8, 2.5, 0.4, 'ly'], [-1.8, 0, 3.2, 2.6, 'hd']],
    hejnoA: [[-1, -0.5, 2, 1, 'fl'], [-4, -2, 3, 1, 'fl'], [1, -2, 3, 1, 'fl'], [-1.5, -1, 1, 1, 'fl'], [0.5, -1, 1, 1, 'fl']],   // pták hejna zespodu, křídla nahoru / dolů
    hejnoB: [[-1, -0.5, 2, 1, 'fl'], [-4, 0.5, 3, 1, 'fl'], [1, 0.5, 3, 1, 'fl']],
  };
  FIG.racekS = FIG.racek.slice(2).map(([x, y, w, h, c]) => [x, y + 1.5, w, h, c]);             // sedí: bez nohou, níž
  FIG.volavkaK = FIG.volavka.map((r, i) => (i === 0 ? [-1.4, -5, 0.4, 5, 'ly'] : i === 1 ? [1, -5, 0.4, 5, 'ly'] : r));   // krok
  const bar = (F, m) => F.map((r, i) => (m[i] ? [...r.slice(0, 4), m[i]] : r));                 // přebarví obdélníky podle indexu
  FIG.racekL = bar(FIG.racek, { 0: 'rb', 1: 'rb', 5: 'hk', 6: 'rb' });                        // svatební šat (jaro, léto): tmavá hlava, červený zobák a nohy
  FIG.racekLS = bar(FIG.racekS, { 3: 'hk', 4: 'rb' });
  FIG.racekA = [[-2.5, -1, 4.5, 1.2, 'w'], [-3.5, -0.9, 1, 0.8, 'w'], [2, -1.4, 1.3, 1.1, 'hk'], [3.3, -1, 0.7, 0.4, 'rb'], [-1.5, -3.6, 2.6, 2.6, 'lg'], [-1.5, -4.2, 2.6, 0.7, 'k']];   // racek v letu, křídla nahoře
  FIG.racekB = [...FIG.racekA.slice(0, 4), [-1.5, 0.2, 2.6, 2.2, 'lg'], [-1.5, 2.2, 2.6, 0.6, 'k']];                                   // křídla dole
  FIG.racekAz = bar(FIG.racekA, { 2: 'w' }); FIG.racekBz = bar(FIG.racekB, { 2: 'w' });      // prostý šat (podzim): bílá hlava
  const BOX = Object.fromEntries(Object.entries(FIG).map(([k, F]) => [k, F.reduce((b, [x, y, w, h]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x + w), Math.max(b[3], y + h)], [1e9, 1e9, -1e9, -1e9])]));
  const NAME = { kachny: 'Kachna divoká', labute: 'Labuť velká', volavka: 'Volavka popelavá', racci: 'Racek chechtavý', husy: 'Husy, přelet hejna', hejnko: 'Kachny, přelet hejna' };

  Izomapa.registerPlugin(ID, {
    onInit(api) {
      const D = api.getPluginData(ID);
      if (!D?.vody?.length) return;
      const W = (q) => api.latLonToWorld(q[0], q[1]), toImg = api.toImg, gz = api.gz;
      // vodní plochy (ručně kreslené jezero, rybníky z dat mapy): každá má své hrany, obdélník a plochu (m²);
      // prstence jako v doplňku lode: sudo-liché pravidlo (ostrovy jsou díry) a vzdálenost od břehu
      const B = D.vody.map((v) => {
        const V = { E: [], x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9, A: 0 };
        v.forEach((r0, k) => {
          const r = r0.map(W); let a = 0;
          for (let i = 0, j = r.length - 1; i < r.length; j = i++) { V.E.push([r[j], r[i]]); a += r[j][0] * r[i][1] - r[i][0] * r[j][1]; }
          for (const [x, y] of r) { V.x0 = Math.min(V.x0, x); V.y0 = Math.min(V.y0, y); V.x1 = Math.max(V.x1, x); V.y1 = Math.max(V.y1, y); }
          V.A += (k ? -1 : 1) * Math.abs(a) / 2;
        });
        return V;
      });
      const inside = (V, x, y) => { if (x < V.x0 || x > V.x1 || y < V.y0 || y > V.y1) return false; let c = false; for (const [[xj, yj], [xi, yi]] of V.E) if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; return c; };
      const dist = (V, x, y) => { let m = 1e9; for (const [a, b] of V.E) { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1))); m = Math.min(m, Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy)); } return m; };
      const band = (V, x, y, a, b) => { if (!inside(V, x, y)) return false; const d = dist(V, x, y); return d >= a && d <= b; };
      const C = [(B[0].x0 + B[0].x1) / 2, (B[0].y0 + B[0].y1) / 2], RL = Math.hypot(B[0].x1 - B[0].x0, B[0].y1 - B[0].y0) / 2;   // přelety nad největší (první) vodou
      const spot = (V, z, a, b, h, R) => {                    // pevné místo podle čísla z: kolem h do R m, jinak kdekoli na vodě V
        for (let t = 0; t < 400; t++) {
          const p = h ? [h[0] + (rnd(z + t * 2) - 0.5) * 2 * R, h[1] + (rnd(z + t * 2 + 1) - 0.5) * 2 * R] : [V.x0 + rnd(z + t * 2) * (V.x1 - V.x0), V.y0 + rnd(z + t * 2 + 1) * (V.y1 - V.y0)];
          if (band(V, p[0], p[1], a, b)) return p;
        }
        return null;
      };
      // počet hloučků na vodě podle plochy (m² na hlouček), nejvýš počet z konfigurace; malá voda pod `min` m² žádný
      const nPro = (V, max, m2, min = 0) => (V.A < min ? 0 : Math.min(max, Math.max(1, Math.round(V.A / m2))));

      // hloučky na vodě: smyčka tam a zpět podél břehu (každý úsek ověřený po 3 m, celý 3–30 m od břehu), jako kajaky v lode.js
      const nest = (D.hnizdiste || []).map((h) => ({ druh: h.druh, p: W(h.q) }));
      const flocks = [];
      const addFlocks = (V, bi, druh, n, nMin, nMax, v, cfg) => {   // bi: pořadí vody, ať má každá jiné hloučky (první voda jako dřív)
        const homes = nest.filter((h) => (h.druh === druh || (druh === 'kachny' ? h.druh === 'kachna' : h.druh === 'labut'))
          && h.p[0] > V.x0 - 60 && h.p[0] < V.x1 + 60 && h.p[1] > V.y0 - 60 && h.p[1] < V.y1 + 60);
        for (let k = 0; k < n; k++) {
          const z = (druh === 'labute' ? 5000 : 1000) + k * 97 + bi * 100003, h = homes.length ? homes[k % homes.length].p : null;
          const p = spot(V, z, 5, 25, h, 60); if (!p) continue;
          const pts = [p];
          for (let leg = 0, t = 0; leg < 6 && t < 200; t++) {
            const a = rnd(z + 300 + t * 2) * 6.283, L = 10 + rnd(z + 301 + t * 2) * 25, c = pts[pts.length - 1], q = [c[0] + Math.cos(a) * L, c[1] + Math.sin(a) * L];
            const n = Math.ceil(L / 3); let good = Math.hypot(q[0] - p[0], q[1] - p[1]) < 120;
            for (let i = 1; good && i <= n; i++) good = band(V, c[0] + (q[0] - c[0]) * i / n, c[1] + (q[1] - c[1]) * i / n, 3, 30);
            if (good) { pts.push(q); leg++; }
          }
          for (let i = pts.length - 2; i >= 0; i--) pts.push(pts[i]);   // tam a zpět
          const len = [0]; for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
          const [lo, hi] = cfg?.pocet ?? [nMin, nMax], N = lo + Math.floor(rnd(z + 7) * (hi - lo + 1)), sw = druh === 'labute';
          const m = [];                                        // členové: pevný posun od středu hloučku (labutě dál od sebe)
          for (let j = 0; j < N; j++) { const a = rnd(z + 20 + j) * 6.283, r = (sw ? 2 : 0.8) + (sw ? 4 : 2.8) * Math.sqrt(rnd(z + 40 + j)); m.push({ dx: Math.cos(a) * r, dy: Math.sin(a) * r, f: sw ? 'labut' : rnd(z + 60 + j) < 0.5 ? 'kacer' : 'kachna', ph: rnd(z + 80 + j) * 6.28 }); }
          flocks.push({ V, druh, z, pts, len, m, v: v * (0.8 + rnd(z + 8) * 0.4), off: rnd(z + 9) * 1e4, q: rnd(z + 10), young: rnd(z + 11) < (sw ? 0.6 : 0.5), nY: (sw ? 2 : 4) + Math.floor(rnd(z + 12) * 4) });
        }
      };
      B.forEach((V, bi) => {                                 // kachny na hlouček 5 ha, labutě 10 ha a jen na vodě od 1 ha
        addFlocks(V, bi, 'kachny', nPro(V, D.kachny?.hloucky ?? 6, 5e4), 3, 8, 0.25, D.kachny);
        addFlocks(V, bi, 'labute', nPro(V, D.labute?.hloucky ?? 3, 1e5, 1e4), 2, 4, 0.18, D.labute);
      });
      const flockPose = (F, now, still) => {
        const L = F.len[F.len.length - 1], s = still || L < 1 ? 0 : ((now / 1000 * F.v + F.off) % L + L) % L; let i = 1; while (i < F.len.length - 1 && F.len[i] < s) i++;
        const a = F.pts[i - 1], b = F.pts[i] || a, f = (s - F.len[i - 1]) / ((F.len[i] - F.len[i - 1]) || 1);
        return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, hx: b[0] - a[0], hy: b[1] - a[1] };
      };

      // volavky: body v rákosí; okno 5 min = stojí na místě, na konci okna popojde (pár metrů) nebo za 20 min přeletí jinam
      const REED = (D.rakosi || []).map(W), WIN = 300;
      const herons = REED.length ? Array.from({ length: Math.max(0, D.volavky ?? 3) }, (_, i) => i) : [];
      const heronSpot = (i, w) => {
        const b = REED[Math.floor(rnd(i * 13 + Math.floor(w / 4) * 7.7) * REED.length)], j = [(rnd(i * 5 + w * 3.3) - 0.5) * 5, (rnd(i * 7 + w * 2.9) - 0.5) * 5];
        return [b[0] + j[0], b[1] + j[1]];
      };
      const heronPose = (i, now) => {
        const t = now / 1000 + rnd(i + 40) * WIN * 4, w = Math.floor(t / WIN), f = t - w * WIN, a = heronSpot(i, w), b = heronSpot(i, w + 1);
        const d = Math.hypot(b[0] - a[0], b[1] - a[1]), fly = d > 12, dur = fly ? Math.min(60, 8 + d / 9) : d / 0.35, g = (f - (WIN - dur)) / dur;
        if (g < 0) return { x: a[0], y: a[1], h: 0, m: 'stand', dir: rnd(i * 3 + w) < 0.5 ? -1 : 1 };
        return { x: a[0] + (b[0] - a[0]) * g, y: a[1] + (b[1] - a[1]) * g, h: fly ? Math.sin(Math.PI * g) * Math.min(20, 4 + d * 0.15) : 0, m: fly ? 'fly' : 'walk', to: b, from: a };
      };

      // racci na ledu (zima): hloučky na pevných místech dál od břehu, každý pták podle minuty stojí nebo sedí a otáčí se
      const gulls = [];
      for (const [bi, V] of B.entries()) for (let k = 0; k < nPro(V, D.racci?.hloucky ?? 4, 2e5); k++) {   // hlouček na 20 ha
        const z = 9000 + k * 89 + bi * 100003, p = spot(V, z, 25, 1e9, null, 0); if (!p) continue;
        const [lo, hi] = D.racci?.pocet ?? [5, 12], N = lo + Math.floor(rnd(z + 3) * (hi - lo + 1)), q = rnd(z + 4);
        for (let j = 0; j < N; j++) { const a = rnd(z + 10 + j) * 6.283, r = 7 * Math.sqrt(rnd(z + 30 + j)), x = p[0] + Math.cos(a) * r, y = p[1] + Math.sin(a) * r; if (band(V, x, y, 3, 1e9)) gulls.push({ x, y, z: z + j, q }); }
      }

      // kolonie: členové s pevnou rolí podle čísla; sedí na souši do r m od středu (mimo vodu), plavou u ní, nebo krouží nad ní
      const colonies = (D.kolonie || []).map((K, k) => {
        const c = W(K.q), r = K.r ?? 15, N = K.pocet ?? 30, z0 = 20000 + k * 151, zc = gz(c[0], c[1]) + (K.vyska ?? 0), land = [], wat = [];
        const V = B.find((b) => c[0] > b.x0 - r - 12 && c[0] < b.x1 + r + 12 && c[1] > b.y0 - r - 12 && c[1] < b.y1 + r + 12) || B[0];   // voda kolem ostrůvku
        for (let t = 0; t < N * 60 && (land.length < N || wat.length < N); t++) {
          const a = rnd(z0 + t * 2) * 6.283, d = (r + 12) * Math.sqrt(rnd(z0 + t * 2 + 1)), x = c[0] + Math.cos(a) * d, y = c[1] + Math.sin(a) * d;
          if (!inside(V, x, y)) { if (d <= r) land.push([x, y]); } else if (dist(V, x, y) > 1.5) wat.push([x, y]);
        }
        const m = [];
        for (let j = 0; j < N; j++) {
          const z = z0 + 200 + j * 7, g = rnd(z), fly = g < (K.letu ?? 0.25), swim = !fly && (g < (K.letu ?? 0.25) + 0.15 || !land.length);
          const p = (swim ? wat : land)[j % ((swim ? wat : land).length || 1)] || c;
          m.push({ j, z, fly, swim, x: p[0], y: p[1], zz: swim ? gz(p[0], p[1]) : gz(p[0], p[1]) + (K.vyska ?? 0), q: rnd(z + 1), ph: rnd(z + 2) * 6.283,
            rr: r * (0.5 + rnd(z + 3)), h: 8 + rnd(z + 4) * 16, w: (rnd(z + 5) < 0.5 ? -1 : 1) * (0.25 + rnd(z + 6) * 0.25) });
        }
        return { c, zc, m, sezona: K.sezona || ['spring', 'summer'] };
      });
      const RZL = D.racci_za_lodi;                           // racci za jedoucím parníkem: počet [nejméně, nejvíc] na loď

      // přelet hejna za soumraku: okna po interval_min minutách, v okně s pravděpodobností "sance" jeden přelet přes jezero
      const HJ = D.hejna || {}, VF = 13, LF = 2 * RL + 600, DUR = LF / VF, IV = TEST ? Math.ceil(DUR) + 5 : Math.max(3, HJ.interval_min ?? 12) * 60;
      const flyover = (now, season) => {
        const t = now / 1000, w = Math.floor(t / IV);
        if (!TEST && rnd(w * 1.3 + 5) >= (HJ.sance ?? 0.6)) return null;
        const t0 = w * IV + (TEST ? 1 : rnd(w * 2.7 + 1) * Math.max(0, IV - DUR)), g = (t - t0) / DUR;
        if (g < 0 || g > 1) return null;
        const a = rnd(w * 2.1 + 3) * 6.283, ux = Math.cos(a), uy = Math.sin(a), cx = C[0] + (rnd(w * 3.3) - 0.5) * RL * 0.6, cy = C[1] + (rnd(w * 4.1) - 0.5) * RL * 0.6;
        const husy = season !== 'summer', n = 7 + Math.floor(rnd(w * 5.9) * 9);
        return { x: cx + ux * (g - 0.5) * LF, y: cy + uy * (g - 0.5) * LF, ux, uy, n, husy, w, z: gz(C[0], C[1]) + 40 };
      };

      const drawn = [];                                      // ptáci na obrazovce v posledním snímku [x, y, š, v, název]
      if (TEST || RTEST) window.izoPtaci = () => ({ vody: B.map((V) => [Math.round(V.A / 1e4), flocks.filter((F) => F.V === V).length]), flocks: flocks.length, gulls: gulls.length, herons: herons.length, reed: REED.length, colonies: colonies.map((K) => K.m.length),
        ships: api.getLib('lode')?.parniky?.length ?? null, drawn: drawn.map((d) => d[4]) });   // test: přehled v konzoli
      const unit = (view) => Math.abs(toImg(0, 0, 1)[1] - toImg(0, 0, 0)[1]) * 0.1 * view.sx;   // bod 10 cm jako u chodců
      // položka: [x, y, z, postava, směr, vlnky (půl délky v bodech) nebo 0, název, kontrola zakrytí]
      const adder = (view, list) => (x, y, z, f, dir, rip, nm, occ = true) => {
        const ip = toImg(x, y, z);
        if (view.vis(ip[0], ip[1], 40) && !(occ && api.occluded(x, y, z + 0.3))) list.push([ip, f, dir, rip, nm]);
      };
      const face = (x, y, hx, hy) => { const a = toImg(x, y, 0), b = toImg(x + hx, y + hy, 0); return b[0] >= a[0] ? 1 : -1; };   // čelem doprava, nebo doleva na obrazovce
      const paint = (ctx, view, list, u, P) => {
        const { sx, ox, oy } = view;
        list.sort((a, b) => a[0][1] - b[0][1]);
        for (const [ip, f, dir, rip, nm] of list) {
          const X = Math.round(ox + ip[0] * sx), Y = Math.round(oy + ip[1] * sx), F = FIG[f], Q = (x, y, w, h) => [Math.round(X + (dir > 0 ? x : -x - w) * u), Math.round(Y + y * u), Math.max(1, Math.round(w * u)), Math.max(1, Math.round(h * u))];
          if (rip) { ctx.fillStyle = 'rgba(236,246,255,0.55)'; ctx.fillRect(...Q(-rip, 0, rip * 2, 0.8)); }   // vlnky kolem plovoucího ptáka
          ctx.fillStyle = P.out; for (const [x, y, w, h] of F) { const q = Q(x, y, w, h); ctx.fillRect(q[0] - 1, q[1] - 1, q[2] + 2, q[3] + 2); }
          for (const [x, y, w, h, c] of F) { ctx.fillStyle = P[c]; ctx.fillRect(...Q(x, y, w, h)); }
          const B = BOX[f], a = Q(B[0], B[1], B[2] - B[0], B[3] - B[1]); drawn.push([a[0], a[1], a[2], a[3], nm]);
        }
      };
      unsub = api.onFrame((ctx, view) => {
        drawn.length = 0;
        if (!layerOn('l-people')) return;
        const { night, season } = view, now = Date.now(), tt = now / 1000, u = unit(view);
        if (u < 0.3) return;
        const P = palette(night), share = (WEATHER[view.weather] ?? 1) * (view.eco ? 0.6 : 1), dark = night > 0.6, list = [], add = adder(view, list);
        if (season === 'winter') {
          if (!dark) for (const g of gulls) if (g.q < share) { const s = Math.floor(tt / 60 + rnd(g.z) * 7); add(g.x, g.y, gz(g.x, g.y), rnd(g.z * 3 + s) < 0.4 ? 'racekS' : 'racek', rnd(g.z * 5 + s) < 0.5 ? -1 : 1, 0, 'racci'); }
        } else {
          const kids = season === 'spring' || season === 'summer';
          for (const F of flocks) {
            if (F.q >= share) continue;
            const c = flockPose(F, now, dark), z = gz(c.x, c.y), dirF = face(c.x, c.y, c.hx, c.hy), sw = F.druh === 'labute';
            if (!view.vis(...toImg(c.x, c.y, z).slice(0, 2), 120)) continue;
            if (kids && F.young && !dark) {                    // rodina: rodiče vpředu, mláďata v řadě za nimi
              const l = Math.hypot(c.hx, c.hy) || 1, bx = -c.hx / l, by = -c.hy / l;
              const adults = sw ? [[by * 1.2, -bx * 1.2], [-by * 1.2, bx * 1.2]] : [[0, 0]];
              for (const [dx, dy] of adults) add(c.x + dx, c.y + dy, z, sw ? 'labut' : 'kachna', dirF, sw ? 6 : 3, F.druh);
              for (let j = 0; j < F.nY; j++) { const s = (sw ? 2.2 : 0.9) + j * (sw ? 1 : 0.55), wq = Math.sin(tt * 0.8 + j * 1.7) * 0.25, x = c.x + bx * s + by * wq, y = c.y + by * s - bx * wq; if (inside(F.V, x, y)) add(x, y, z, sw ? 'mlade' : 'kace', dirF, sw ? 3 : 1, F.druh); }
              continue;
            }
            for (const M of F.m) {                             // hlouček: kolébají se kolem svého místa, občas se otočí
              const k = dark ? 0.45 : 1, x = c.x + M.dx * k + (dark ? 0 : Math.sin(tt * 0.1 + M.ph) * 0.6), y = c.y + M.dy * k + (dark ? 0 : Math.cos(tt * 0.08 + M.ph) * 0.6);
              if (!inside(F.V, x, y)) continue;
              const dir = rnd(M.ph * 100 + Math.floor(tt / 30)) < 0.8 ? dirF : -dirF;
              add(x, y, z, dark ? M.f + 'S' : M.f, dir, dark ? 0 : sw ? 6 : 3, F.druh);
            }
          }
          if (!dark) for (const i of herons) {
            const p = heronPose(i, now), z = gz(p.x, p.y) + p.h, fly = p.m === 'fly' && p.h > 1;
            const f = fly ? (Math.sin(tt * 6 + i) > 0 ? 'letA' : 'letB') : p.m === 'walk' && Math.sin(tt * 5) > 0 ? 'volavkaK' : 'volavka';
            add(p.x, p.y, z, f, p.dir ?? face(p.from[0], p.from[1], p.to[0] - p.from[0], p.to[1] - p.from[1]), 0, 'volavka', !fly || p.h < 4);
          }
        }
        const breed = season === 'spring' || season === 'summer', g = breed ? 'racekL' : 'racek';
        if (!dark || RTEST) for (const K of colonies) {      // kolonie racků: v sezóně celá, na podzim pár sedících, v zimě nic
          const inS = RTEST || K.sezona.includes(season);
          if ((!inS && season === 'winter') || !view.vis(...toImg(K.c[0], K.c[1], K.zc).slice(0, 2), 400)) continue;
          for (const M of K.m) {
            if ((!inS && (M.fly || M.j >= 3)) || (M.q >= share && !RTEST)) continue;
            if (M.fly) {                                       // krouží po elipse kolem středu, mávají
              const a = tt * M.w + M.ph, x = K.c[0] + Math.cos(a) * M.rr, y = K.c[1] + Math.sin(a) * M.rr * 0.8;
              add(x, y, K.zc + M.h + Math.sin(tt * 0.7 + M.ph) * 1.5, (Math.sin(tt * 6 + M.ph * 3) > 0 ? 'racekA' : 'racekB') + (breed ? '' : 'z'), face(x, y, -Math.sin(a) * M.w, Math.cos(a) * M.w), 0, 'racci', false);
            } else {                                           // sedí nebo stojí, po 20 s se přesadí a otočí
              const s = Math.floor(tt / 20 + M.ph);
              add(M.x, M.y, M.zz, M.swim || rnd(M.z * 3 + s) >= 0.35 ? g + 'S' : g, rnd(M.z * 5 + s) < 0.5 ? -1 : 1, M.swim ? 3 : 0, 'racci');
            }
          }
        }
        if (TEST || (night >= 0.2 && night <= 0.65)) {         // soumrak (#soumrak = 0,42)
          const H = flyover(now, season);
          if (H) for (let j = 0; j < H.n; j++) {
            const r = Math.ceil(j / 2), sd = j % 2 ? 1 : -1;   // husy do V (vedoucí vpředu), kachny volné hejnko
            const [b, l] = H.husy ? [-r * 3.5, sd * r * 3] : [(rnd(H.w + j * 3.1) - 0.5) * 14, (rnd(H.w + j * 4.3) - 0.5) * 12];
            add(H.x + H.ux * b - H.uy * l, H.y + H.uy * b + H.ux * l, H.z + (rnd(j + 9) - 0.5) * 2, Math.sin(tt * (H.husy ? 4 : 7) + j * 1.3) > 0 ? 'hejnoA' : 'hejnoB', 1, 0, H.husy ? 'husy' : 'hejnko', false);
          }
        }
        paint(ctx, view, list, u, P);
      }, { layer: 'world' });

      // racci za lodí: vrstva sky běží po vrstvě world s parníky, takže se kreslí nad nimi a s polohami ze stejného snímku
      if (RZL) unsubSky = api.onFrame((ctx, view) => {
        const lode = api.getLib('lode')?.parniky, { night, season } = view, u = unit(view);
        if (!lode?.length || !layerOn('l-people') || season === 'winter' || (night > 0.45 && !RTEST) || u < 0.3) return;
        const tt = Date.now() / 1000, list = [], add = adder(view, list), [lo, hi] = RZL.pocet ?? [3, 6], breed = season === 'spring' || season === 'summer';
        for (const S of lode) {
          const fx = Math.cos(S.h), fy = Math.sin(S.h), z0 = gz(S.x, S.y), N = lo + Math.floor(rnd(S.i * 31 + 5) * (hi - lo + 1));
          for (let j = 0; j < (view.eco ? Math.ceil(N / 2) : N); j++) {
            const z = 30000 + S.i * 50 + j, ph = rnd(z) * 6.283, om = 0.5 + rnd(z + 1) * 0.5, a = tt * om + ph, R = 2 + rnd(z + 2) * 3;
            // podél lodi (s) za zádí s doháněním sem a tam, napříč (w) do stran, k tomu malý kruh
            const s = -S.len / 2 - 3 - rnd(z + 3) * 10 + Math.sin(tt * 0.3 + ph) * 4 + Math.cos(a) * R, w = (rnd(z + 4) - 0.5) * 10 + Math.sin(a) * R;
            const vs = 2 + 1.2 * Math.cos(tt * 0.3 + ph) - Math.sin(a) * R * om, vw = Math.cos(a) * R * om;   // rychlost vůči vodě (loď ~2 m/s)
            const x = S.x + fx * s - fy * w, y = S.y + fy * s + fx * w;
            add(x, y, z0 + 3 + rnd(z + 5) * 5 + Math.sin(tt * 0.9 + ph) * 1.2, (Math.sin(tt * 6 + ph * 3) > 0.2 ? 'racekA' : 'racekB') + (breed ? '' : 'z'), face(x, y, fx * vs - fy * vw, fy * vs + fx * vw), 0, 'racci', false);
          }
        }
        paint(ctx, view, list, u, palette(night));
      }, { priority: 1 });

      // kliknutí na ptáka: bublina s druhem a upozorněním, že jde o ilustraci (jako u doplňku lode)
      const closePop = () => { if (pop) { pop.remove(); pop = null; } };
      unsubClick = api.onMapClick?.((e) => {
        closePop();
        const r = document.getElementById('osd')?.getBoundingClientRect(), pad = 8;
        const hit = [...drawn].reverse().find(([x, y, w, h]) => e.screenX >= x - pad && e.screenX <= x + w + pad && e.screenY >= y - pad && e.screenY <= y + h + pad);
        if (!r || !hit) return false;
        pop = document.createElement('div');
        pop.style.cssText = 'position:fixed;z-index:50;max-width:260px;padding:8px 10px;border-radius:6px;background:rgba(24,26,32,.92);color:#f2f2ee;'
          + 'font:13px/1.35 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.4)';
        if (matchMedia('(max-width: 640px)').matches) Object.assign(pop.style, { left: '8px', right: '8px', maxWidth: 'none', bottom: 'calc(72px + env(safe-area-inset-bottom, 0px))' });
        else { pop.style.left = `${Math.min(r.left + e.screenX + 12, innerWidth - 272)}px`; pop.style.top = `${Math.max(8, r.top + e.screenY - 70)}px`; }
        const b = document.createElement('b'); b.textContent = `${NAME[hit[4]]} · ilustrační`; pop.appendChild(b);
        const t = document.createElement('div'); t.textContent = 'Ptáci na mapě jsou ilustrační: počty a polohy jsou vymyšlené podle hodin, nejde o skutečné pozorování.';
        pop.appendChild(t); document.body.appendChild(pop);
        return true;
      }, { priority: 4 });
    },
    onDestroy() { if (unsub) unsub(); if (unsubSky) unsubSky(); if (unsubClick) unsubClick(); if (pop) pop.remove(); },
  });
})();
