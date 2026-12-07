// Doplněk „Rybáři“: ilustrační rybáři u jezera (místa spočítá overlay_hook.py z obrysu vody v assets/doplnky/lode.json).
// Na břehu sedí na stoličce s prutem, vlasec ke splávku ve vodě; občas nahodí a občas vytáhne rybu. Na loďce na kotvě sedí 1–2.
// V zimě (zimní dlaždice kreslí jezero jako led) jen na ledu u díry, na bedničce, s krátkým prutem a v zimní bundě; za deště ne.
// Kdo kde sedí, kdy nahazuje a kdy chytí, se počítá z hodin a čísla místa, takže všichni návštěvníci vidí totéž. Ráno a večer
// víc, v noci nikdo, za deště málo. Postavy po 10 cm jako chodci, jen zblízka, vrstva Lidé. ?rybari=1 = všechna místa obsazená,
// nahazuje se každých 20 s a v konzoli izoRybari() vypíše místa.
(() => {
  const ID = 'rybari';
  const Izomapa = window.Izomapa;
  if (!Izomapa) return;
  let unsub = null, unsubClick = null, pop = null;

  const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const SEASON = { spring: 0.7, summer: 0.8, autumn: 1, winter: 1 };
  const WEATHER = { clear: 1, fog: 0.7, rain: 0.2, snow: 0.4 };
  // podíl podle pražské hodiny (se skutečným časem): za svítání a večer nejvíc
  const HOUR = [0, 0, 0, 0, 0.3, 0.8, 1, 1, 0.8, 0.55, 0.45, 0.4, 0.35, 0.35, 0.4, 0.5, 0.7, 0.9, 1, 1, 0.8, 0.4, 0.1, 0];
  const SESSION = 3 * 3600;                                  // rybář sedí na místě nejvýš 3 h, pak se místo znovu losuje
  const FORCE = new URLSearchParams(location.search).get('rybari') === '1';
  const layerOn = (id) => { const e = document.getElementById(id); return !e || e.checked; };
  const PRG = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Prague', hourCycle: 'h23', hour: '2-digit' });
  let hourT = -1e15, hour = 12, realT = false;
  const SKIN = ['#e8b894', '#d9a27c', '#f0c8a8', '#c99a74'];
  const TOP = {                                              // rybářské barvy: olivová, khaki, maskáč, v zimě bundy
    summer: ['#6b7a3a', '#c9b98a', '#e8e4da', '#2f4a6b', '#8a2f2f', '#4a5a2a'],
    spring: ['#4a5a2a', '#6b7a3a', '#7a6a4a', '#2f4a6b', '#3d4a3a'],
    autumn: ['#4a5a2a', '#5a4a30', '#6b7a3a', '#3d4a3a', '#7a3a2a'],
    winter: ['#1f2a3a', '#7a1f2a', '#2f5a3f', '#c23a2a', '#3b5a7a', '#2b2b30', '#d6a12a'],
  };
  const HAT = { summer: ['#6b7a3a', '#e8e4da', '#c9b98a', '#2f6fd1'], spring: ['#4a5a2a', '#6b7a3a', '#2b2b30'], autumn: ['#4a5a2a', '#7a3a2a', '#2b2b30'], winter: ['#c23a2a', '#f2c230', '#2f6fd1', '#e8e4da', '#2aa36b'] };
  const BOAT = [[74, 120, 86], [232, 232, 226], [150, 108, 66], [176, 64, 48]];   // ne modrá, ta by splynula s vodou
  const OUT = 'rgba(24,26,32,0.85)';
  const rgb = (c, f = 1) => `rgb(${c.map((q) => Math.min(255, Math.round(q * f))).join(',')})`;

  Izomapa.registerPlugin(ID, {
    onInit(api) {
      const D = api.getPluginData(ID);
      if (!D) return;
      const toImg = api.toImg, gz = api.gz, N = D.pocet || {};
      // stromy u rybářů (data čtverců mají jen stromy u cest): soubory po čtvercích, stáhnou se, až je rybář vidět zblízka
      const maStromy = new Set(), stromy = (o) => { for (const k of o.k === 'breh' ? D.st?.[o.i] || [] : []) if (!maStromy.has(k)) { maStromy.add(k); fetch(`doplnky/${ID}/stromy_${k}.json?${D.stromy[k]}`).then((r) => (r.ok ? r.json() : [])).then(api.addTrees).catch(() => {}); } };
      const breh = (D.breh || []).map(([x, y, wx, wy, L], i) => ({ k: 'breh', i, x, y, w: [wx, wy], L }));
      const lodky = (D.lodky || []).map(([x, y, h], i) => ({ k: 'lodky', i: 5000 + i, x, y, h, c: BOAT[i % BOAT.length], two: rnd(5000 + i) < 0.5 }));
      const led = (D.led || []).map(([x, y, a], i) => ({ k: 'led', i: 9000 + i, x, y, w: [Math.cos(a), Math.sin(a)], L: 0.7 }));
      const pool = { breh, lodky, led };
      const here = (o, now, share) => {                       // sedí tu právě teď? okno SESSION posunuté podle místa
        if (FORCE) return true;
        const n = pool[o.k].length, cap = N[o.k] ?? 10, w = Math.floor((now / 1000 + rnd(o.i + 3) * SESSION) / SESSION);
        return rnd(o.i * 7.13 + w * 1.37) < share * Math.min(1, cap / Math.max(1, n));
      };
      // fáze jednoho kola: nahození (0–2,6 s), čekání, u úlovku záběr a vytažení ryby (posledních 7 s)
      const cycle = (o, now) => {
        const T = FORCE ? 20 : 70 + rnd(o.i + 11) * 90, s = now / 1000 + rnd(o.i + 13) * T, n = Math.floor(s / T), p = s - n * T;
        return { p, T, fish: rnd(o.i * 3.7 + n * 0.91) < (FORCE ? 0.6 : 0.3) };
      };
      const drawn = [];                                      // [x, y, š, v, druh] na obrazovce pro kliknutí
      const cv = document.createElement('canvas'), g = cv.getContext('2d');

      // postava sedící bokem k vodě (dir 1 = doprava), body po 10 cm: obrys pod všemi díly, pak díly
      function person(R, dir, o, season, seat) {
        const P = [], S = (x, y, w, h, c) => P.push([dir > 0 ? x : -x - w, y, w, h, c]);
        const top = TOP[season][Math.floor(rnd(o.i + 21) * TOP[season].length)], hat = HAT[season][Math.floor(rnd(o.i + 22) * HAT[season].length)];
        const skin = SKIN[o.i % SKIN.length], pants = ['#2a2a2e', '#3d4a3a', '#4a4038'][o.i % 3], y0 = -seat;   // y0: výška sedu
        if (seat >= 4) {                                     // stolička (léto) nebo bednička (zima)
          if (season === 'winter') { S(-3, -4, 6, 4, '#d8d2c2'); S(-3, -4, 6, 1, '#2f6fd1'); }
          else { S(-2, -4, 1, 4, '#5a4030'); S(1, -4, 1, 4, '#5a4030'); S(-2.5, -4.5, 5, 1, '#7a5a3a'); }
        }
        S(3, -1.5, 2, 1.5, '#2a2c31'); S(3, y0 - 0.5, 1.5, seat - 1, pants);        // boty a holeně
        S(-1, y0 - 2, 5, 2, pants);                                                   // stehna
        const wide = season === 'winter' ? 0.5 : 0;
        S(-1.5 - wide, y0 - 7.5, 3.5 + 2 * wide, 6, top);                            // trup
        S(1.5, y0 - 6.5, 3, 1.2, top); S(4.2, y0 - 6.5, 1, 1, season === 'winter' ? '#1d1f24' : skin);   // ruka k prutu
        S(-1, y0 - 10.5, 3, 3, skin); S(-1.5, y0 - 11, 4, 1.3, hat);                 // hlava a čepice / klobouk
        if (season !== 'winter') S(2, y0 - 10, 1.3, 0.6, hat);                       // kšilt
        for (const [x, y, w, h] of P) R(x - 0.5, y - 0.5, w + 1, h + 1, OUT);
        for (const [x, y, w, h, c] of P) R(x, y, w, h, c);
        return [dir * 4.7, y0 - 6];                                                  // ruka (body)
      }

      // jeden rybář: postava, prut, vlasec, splávek a ryba do pomocného plátna (obrazovka), body relativně k místu
      function fisher(o, ox0, oy0, u, view, now, base) {
        const { sx } = view, season = view.season, ice = o.k === 'led';
        const fx = o.x + o.w[0] * o.L, fy = o.y + o.w[1] * o.L, fz = ice ? base : gz(fx, fy);
        const A = toImg(o.x, o.y, base), F = toImg(fx, fy, fz), dir = F[0] >= A[0] ? 1 : -1;
        const R = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(ox0 + x * u, oy0 + y * u, w * u, h * u); };
        const C = cycle(o, now), t = now / 1000;
        if (ice) { R(dir * 12 - 2.5, -1, 5, 2, '#eef3f6'); R(dir * 12 - 1.8, -0.7, 3.6, 1.4, '#1d3a52'); }   // díra v ledu pod špičkou prutu
        const hand = person(R, dir, o, season, o.k === 'lodky' ? 2 : 4);
        const Lr = ice ? 0.8 : o.k === 'lodky' ? 2.4 : 3;
        let a = ice ? -0.35 + Math.sin(t * 3 + o.i) * 0.12 : 0.6 + Math.sin(t * 0.7 + o.i) * 0.03, lineOn = true, fl = [F[0], F[1]], fishP = null;
        const bite = C.fish && C.p > C.T - 7, reel = C.fish && C.p > C.T - 4;
        if (!ice && C.p < 2.6) {                              // nahození: prut dozadu, švih dopředu, splávek letí obloukem
          const f = C.p / 2.6;
          a = f < 0.35 ? 0.6 + f / 0.35 * 1.3 : f < 0.5 ? 1.9 - (f - 0.35) / 0.15 * 1.4 : 0.5;
          lineOn = f >= 0.45;
        }
        if (bite && !reel) a += Math.sin(t * 14) > 0 ? 0.15 : 0;   // záběr: špička cuká
        if (reel) a = ice ? 0.5 : 1.15;
        const hx = ox0 + hand[0] * u, hy = oy0 + hand[1] * u;
        let tx = hx + dir * 8 * u * Math.cos(a), ty = hy - 8 * u * Math.sin(a);   // na ledu krátký prut bokem nad díru
        if (!ice) {                                          // na vodě prut ve směru ke splávku (promítnutý ze světa)
          const hz = base + (o.k === 'lodky' ? 0.7 : 0.9), hw = toImg(o.x + o.w[0] * 0.45, o.y + o.w[1] * 0.45, hz);
          const T = toImg(o.x + o.w[0] * (0.45 + Lr * Math.cos(a)), o.y + o.w[1] * (0.45 + Lr * Math.cos(a)), hz + Lr * Math.sin(a));
          tx = hx + (T[0] - hw[0]) * sx; ty = hy + (T[1] - hw[1]) * sx;
        }
        fl = ice ? [ox0 + dir * 12 * u, oy0] : [ox0 + (F[0] - A[0]) * sx, oy0 + (F[1] - A[1]) * sx];
        if (!ice && C.p < 2.6 && lineOn) {                   // splávek v letu
          const f = Math.min(1, (C.p / 2.6 - 0.45) / 0.55);
          fl = [tx + (fl[0] - tx) * f, ty + (fl[1] - ty) * f - Math.sin(f * Math.PI) * 6 * u];
        }
        if (reel) {                                          // ryba z vody ke špičce prutu, mrská se
          const f = Math.min(1, (C.p - (C.T - 4)) / 2.5);
          fishP = [fl[0] + (tx - fl[0]) * f, fl[1] + (ty + 4 * u - fl[1]) * f];
          fl = fishP;
        }
        g.strokeStyle = '#3a2f26'; g.lineWidth = Math.max(1, u * 0.8);             // prut
        g.beginPath(); g.moveTo(hx, hy); g.lineTo(tx, ty); g.stroke();
        if (lineOn) {                                        // vlasec: tenký, s malým průvěsem
          g.strokeStyle = 'rgba(236,240,244,0.75)'; g.lineWidth = 1;
          g.beginPath(); g.moveTo(tx, ty); g.quadraticCurveTo((tx + fl[0]) / 2, Math.max(ty, fl[1]) + (reel ? 0 : 2 * u), fl[0], fl[1]); g.stroke();
        }
        if (fishP) {
          const wig = Math.sin(t * 18) > 0 ? 1 : -1;
          R((fishP[0] - ox0) / u - 0.5, (fishP[1] - oy0) / u, 1, 3, OUT); R((fishP[0] - ox0) / u - 0.4, (fishP[1] - oy0) / u + 0.2, 0.8, 2.4, '#c8d0d6');
          R((fishP[0] - ox0) / u - 0.5 + wig * 0.4, (fishP[1] - oy0) / u + 2.6, 1, 0.8, '#8a96a0');
        } else if (lineOn && !ice && !(bite && Math.sin(t * 9) > 0)) {   // splávek, při záběru se noří
          const bob = Math.sin(t * 2 + o.i) > 0.7 ? 0.5 : 0;
          R((fl[0] - ox0) / u - 0.5, (fl[1] - oy0) / u - 1 + bob, 1, 1, '#e8402a'); R((fl[0] - ox0) / u - 0.5, (fl[1] - oy0) / u + bob, 1, 0.5, '#f2f0ea');
        }
        return [Math.min(0, tx - ox0, fl[0] - ox0), Math.min(-12 * u, ty - oy0), Math.max(0, tx - ox0, fl[0] - ox0), 0];
      }

      // loďka na kotvě: trup z promítnutých bodů (bok, okraj, dno), uvnitř 1–2 rybáři bokem k vodě
      function boat(o, ox0, oy0, u, view, now, base) {
        const { sx } = view, h = o.h + Math.sin(now / 1000 / 20 + o.i) * 0.08, fx = Math.cos(h), fy = Math.sin(h);
        const A = toImg(o.x, o.y, base), P = (s, tt, z) => { const p = toImg(o.x + fx * s - fy * tt, o.y + fy * s + fx * tt, base + z); return [ox0 + (p[0] - A[0]) * sx, oy0 + (p[1] - A[1]) * sx]; };
        const hull = [[-1.9, -0.65], [1.2, -0.65], [2.0, 0], [1.2, 0.65], [-1.9, 0.65]];
        const poly = (pts, c) => { g.fillStyle = c; g.beginPath(); pts.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); };
        g.strokeStyle = OUT; g.lineWidth = 1;
        poly(hull.map(([s, tt]) => P(s, tt, 0)), rgb(o.c, 0.6));
        for (let k = 0; k < hull.length; k++) {               // boky natočené ke kameře (od jihozápadu)
          const [s0, t0] = hull[k], [s1, t1] = hull[(k + 1) % hull.length], nx = (t1 - t0) * fx + (s1 - s0) * fy, ny = (t1 - t0) * fy - (s1 - s0) * fx;
          if (nx + ny < 0) poly([P(s0, t0, 0), P(s1, t1, 0), P(s1, t1, 0.4), P(s0, t0, 0.4)], rgb(o.c, 0.8));
        }
        const top = hull.map(([s, tt]) => P(s, tt, 0.4));
        poly(top, rgb(o.c, 1.05)); g.beginPath(); top.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.stroke();
        poly(hull.map(([s, tt]) => P(s * 0.85, tt * 0.75, 0.15)), '#5a4a3a');        // dno
        poly([P(-0.1, -0.6, 0.35), P(0.2, -0.6, 0.35), P(0.2, 0.6, 0.35), P(-0.1, 0.6, 0.35)], '#8a6a46');   // lavička
        const crew = o.two ? [-1.0, 0.9] : [-0.5];
        const ppl = crew.map((s, k) => {                     // každý chytá na jinou stranu loďky
          const sd = k % 2 ? -1 : 1, px = o.x + fx * s, py = o.y + fy * s, q = P(s, 0, 0.15);
          return { k: 'lodky', i: o.i * 10 + k, x: px, y: py, w: [-fy * sd, fx * sd], L: 7, q };
        }).sort((p, q) => p.q[1] - q.q[1]);
        let bb = [-10 * u, -14 * u, 10 * u, 0];
        for (const p of ppl) { const e = fisher(p, p.q[0], p.q[1], u, view, now, base + 0.15); bb = [Math.min(bb[0], e[0] + p.q[0] - ox0), Math.min(bb[1], e[1] + p.q[1] - oy0), Math.max(bb[2], e[2] + p.q[0] - ox0), bb[3]]; }
        return bb;
      }

      unsub = api.onFrame((ctx, view) => {
        drawn.length = 0;
        const { sx, ox, oy } = view, winter = view.season === 'winter';
        if (!layerOn('l-people') || (!FORCE && (view.night > 0.45 || (winter && view.weather === 'rain')))) return;
        const hpx = Math.abs(toImg(0, 0, 1)[1] - toImg(0, 0, 0)[1]), u = hpx * 0.1 * sx;   // bod 10 cm jako chodci
        if (u < 0.35) return;                                 // jen zblízka
        const now = Date.now();
        if (Math.abs(now - hourT) > 30000) { hourT = now; hour = +PRG.format(new Date(now)) % 24; realT = !!api.getEnvironment?.().realTime; }
        const tf = realT ? HOUR[hour] : view.night > 0.05 ? 1 : 0.6;   // bez skutečného času: za soumraku víc
        const share = (SEASON[view.season] ?? 0.7) * (winter && view.weather === 'snow' ? 1 : WEATHER[view.weather] ?? 1) * tf * (view.eco ? 0.5 : 1);
        const list = [];
        for (const o of winter ? led : [...breh, ...lodky]) {
          if (!here(o, now, share)) continue;
          const z = gz(o.x, o.y), ip = toImg(o.x, o.y, z);
          if (view.vis(ip[0], ip[1], 80)) { stromy(o); list.push([o, ip, z]); }
        }
        list.sort((a, b) => a[1][1] - b[1][1]);
        const O = toImg(0, 0, 0), mpx = Math.max(...[[1, 0], [0, 1]].map(([x, y]) => { const p = toImg(x, y, 0); return Math.hypot(p[0] - O[0], p[1] - O[1]); })) * sx;
        const span = Math.ceil(16 * mpx + 45 * u);            // pomocné plátno kolem místa: splávek do 9 m, loďka, prut nad hlavou
        if (cv.width !== 2 * span) { cv.width = 2 * span; cv.height = 2 * span; }
        for (const [o, ip, z] of list) {
          g.clearRect(0, 0, cv.width, cv.height);
          const e = o.k === 'lodky' ? boat(o, span, span, u, view, now, z) : fisher(o, span, span, u, view, now, z);
          if (view.night > 0.05) { g.globalCompositeOperation = 'source-atop'; g.fillStyle = `rgba(14,20,44,${Math.min(0.6, view.night * 0.9)})`; g.fillRect(0, 0, cv.width, cv.height); g.globalCompositeOperation = 'source-over'; }   // za soumraku ztmavit
          api.drawOccluded(cv, ip[0] - span / sx, ip[1] - span / sx, 2 * span / sx, 2 * span / sx, o.x, o.y, z + 0.5, view);   // stromy a domy před rybářem ho zakryjí
          const X = ox + ip[0] * sx, Y = oy + ip[1] * sx;
          if (!api.occluded(o.x, o.y, z + 1.2)) drawn.push([X + Math.min(e[0], -6 * u) - 8, Y + e[1] - 8, Math.max(e[2], 6 * u) - Math.min(e[0], -6 * u) + 16, -e[1] + 12, o.k]);
        }
      }, { layer: 'world' });

      if (FORCE) window.izoRybari = () => Object.fromEntries(Object.entries(pool).map(([k, v]) => [k, v.map((o) => api.worldToLatLon(o.x, o.y))]));

      // kliknutí na rybáře: bublina, že jde o ilustrační postavu (jako u doplňku lode)
      const closePop = () => { if (pop) { pop.remove(); pop = null; } };
      unsubClick = api.onMapClick?.((e) => {
        closePop();
        const r = document.getElementById('osd')?.getBoundingClientRect();
        const hit = [...drawn].reverse().find(([x, y, w, h]) => e.screenX >= x && e.screenX <= x + w && e.screenY >= y && e.screenY <= y + h);
        if (!r || !hit) return false;
        pop = document.createElement('div');
        pop.style.cssText = 'position:fixed;z-index:50;max-width:260px;padding:8px 10px;border-radius:6px;background:rgba(24,26,32,.92);color:#f2f2ee;'
          + 'font:13px/1.35 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.4)';
        if (matchMedia('(max-width: 640px)').matches) Object.assign(pop.style, { left: '8px', right: '8px', maxWidth: 'none', bottom: 'calc(72px + env(safe-area-inset-bottom, 0px))' });
        else { pop.style.left = `${Math.min(r.left + e.screenX + 12, innerWidth - 272)}px`; pop.style.top = `${Math.max(8, r.top + e.screenY - 70)}px`; }
        const b = document.createElement('b');
        b.textContent = { breh: 'Rybář na břehu', lodky: 'Rybáři na loďce', led: 'Rybář na ledu' }[hit[4]] + ' · ilustrační';
        const t = document.createElement('div');
        t.textContent = 'Rybáři jsou ilustrační, nejde o skutečné lidi ani o místa, kde se smí chytat. Lov ryb řídí rybářský řád a povolenka revíru'
          + (hit[4] === 'led' ? '; na led jen v mrazivé zimě, když je dost silný.' : '.');
        pop.append(b, t); document.body.appendChild(pop);
        return true;
      }, { priority: 4 });
    },
    onDestroy() { if (unsub) unsub(); if (unsubClick) unsubClick(); if (pop) pop.remove(); delete window.izoRybari; },
  });
})();
