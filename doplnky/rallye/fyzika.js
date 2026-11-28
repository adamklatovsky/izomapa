// Rallye (doplněk): fyzika vozu a automatický jezdec. Bez DOM, jde pustit i v Node (tests/test_rallye.mjs).
// Arkádový model (první verze se dvěma nápravami a třecí kružnicí „plavala“ a nedala se ustát):
// vůz jede tam, kam míří. Volant určuje rychlost stáčení, nejvýš tolik, kolik dovolí přilnavost (v rychlosti se zatáčka sama otevře,
// vůz se ale nikdy neroztočí) a boční skluz se hned srovná do směru přídě. Brzdy působí proti pohybu, ať vůz míří kamkoli.
// Do smyku jde jen ruční brzdou: zadek ujede, vůz se ochotně stáčí, a po puštění se sám srovná. Povrch a počasí mění přilnavost
// (zatáčky, brzdy, rozjezd). K tomu svah (kopce z terénu mapy), skoky přes horizonty a nárazy do domů a stromů s odrazem.
// Jednotky SI, svět: x na východ, y na sever, hd = směr přídě (rad), u vpřed, v vlevo, r stáčení vlevo.
(function (R) {
  'use strict';
  const G = 9.81, H = 1 / 240;                      // krok výpočtu
  const AUTO = {
    m: 1390, Iz: 2050, pred: 2.05, zad: 2.05, pul: 0.92,       // hmotnost a moment setrvačnosti (nárazy), obrys vozu
    K: 400 * 0.9 * 785.4,                           // moment × účinnost × (7500 ot./min v rad/s): síla na kolech = tah × K / rychlost stupně
    stupne: [15, 23, 31, 39, 47.5],                 // rychlost (m/s) na omezovači v 1.–5. stupni (171 km/h)
    cda: 0.85,
    bok: 1.5, brzdy: 1.4, tah: 0.9,                 // zatáčení, brzdy a rozjezd jako násobek přilnavosti povrchu (mu × g)
    rejd: 0.24,                                     // křivost při plném rejdu (1/m): v malé rychlosti poloměr ~4 m
    drz: 14,                                        // jak rychle (1/s) se boční skluz srovná do směru přídě; ruční brzda ho pustí na RUCNI
  };
  const RUCNI = 1.4;
  // povrchy: mu přilnavost, crr valivý odpor, k2 odpor rostoucí s rychlostí (hrboly, drny: po trávě nejvýš ~110 km/h)
  const POVRCH = {
    asfalt: { mu: 1.22, crr: 0.014 },
    dlazba: { mu: 1.02, crr: 0.02 },
    sotolina: { mu: 0.8, crr: 0.035, k2: 0.4 },
    trava: { mu: 0.54, crr: 0.085, k2: 5.5 },
  };
  // podmínky z mapy: déšť (mokro), zima (sníh na všem, pneumatiky s hroty), sněžení
  const MOKRO = { asfalt: 0.8, dlazba: 0.68, sotolina: 0.9, trava: 0.78 };
  const ZIMA = { asfalt: 0.6, dlazba: 0.52, sotolina: 0.58, trava: 0.72 };
  const povrchCache = {};
  function povrch(typ, pod) {                       // pod: { mokro, zima, snezi }
    const k = typ + (pod && pod.mokro ? 'm' : '') + (pod && pod.zima ? 'z' : '') + (pod && pod.snezi ? 's' : '');
    if (povrchCache[k]) return povrchCache[k];
    const p = { ...(POVRCH[typ] || POVRCH.trava), typ };
    if (pod && pod.zima) { p.mu *= ZIMA[typ] || 0.6; p.crr += typ === 'trava' ? 0.05 : 0.012; p.snih = true; }
    else if (pod && pod.mokro) { p.mu *= MOKRO[typ] || 0.8; p.mokro = true; }
    if (pod && pod.snezi) p.mu *= 0.9;
    return (povrchCache[k] = p);
  }
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const rejd = (rych) => Math.min(0.5, 0.12 + 30 / (rych * rych + 30));    // natočení předních kol v kresbě (v rychlosti menší)
  const tah = (n) => (n >= 1 ? 0 : n < 0.45 ? 0.72 + 0.28 * n / 0.45 : n < 0.8 ? 1 : 1 - (n - 0.8));   // průběh momentu podle otáček (0–1)
  const mu0 = POVRCH.asfalt.mu;
  // největší rychlost stáčení při rychlosti u na povrchu s přilnavostí mu: dole ji omezuje rejd, nahoře přilnavost
  const tocMax = (u, mu) => Math.min(AUTO.rejd * Math.abs(u), AUTO.bok * mu * G / Math.max(Math.abs(u), 1));

  function novy(x, y, hd) {
    return { x, y, hd, u: 0, v: 0, r: 0, d: 0, vol: 0, drift: 0, st: 0, n: 0.15, cut: 0, ax: 0, ay: 0, z: null, vz: 0, zg: null, vzduch: 0, spin: 0, smyk: 0, brzdi: false,
      naraz: 0, dopad: 0, let: 0, povrch: POVRCH.asfalt };
  }

  // jeden krok H; vs = { plyn 0–1, brzda 0–1, volant −1…1 (+ vlevo), rucni }, env = { povrch(x, y), zem(x, y), sklon(x, y, hd) -> stoupání ve směru hd (0,1 = 10 %), pevne(x, y) }
  function krokH(s, vs, env) {
    const A = AUTO, dt = H, P = env.povrch ? env.povrch(s.x, s.y) : POVRCH.asfalt, mg = P.mu * G;
    s.povrch = P;
    const rych = Math.hypot(s.u, s.v), u0 = s.u;
    // volant: klávesa je buď nic, nebo plný rejd, proto se dotáčí plynule (plný rejd za šestinu vteřiny, zpět rychleji)
    const kam = clamp(vs.volant || 0, -1, 1), kv = (kam ? 6 : 9) * dt;
    s.vol += clamp(kam - s.vol, -kv, kv);
    s.d = s.vol * rejd(rych);
    // plyn, brzda a zpátečka: brzda za jízdy brzdí, ve stoje couvá; při couvání brzdí plyn
    let plyn = vs.plyn, brzda = vs.brzda, zpet = false;
    if (s.u < -0.5) { zpet = true; [plyn, brzda] = [brzda, plyn]; } else if (s.u <= 0.5 && brzda > 0 && plyn === 0) { zpet = true; plyn = brzda; brzda = 0; }
    s.brzdi = brzda > 0.05 || (zpet && vs.brzda > 0);
    // převodovka: řadí sama, při řazení krátce přeruší tah
    let Fd = 0;
    if (zpet) { s.st = -1; s.n = clamp(Math.abs(s.u) / 9, 0.15, 1); Fd = s.u > -8 ? -plyn * 6500 : 0; }
    else {
      if (s.st < 1) s.st = 1;
      const V = A.stupne;
      if (s.cut <= 0) {
        if (s.st < V.length && s.u / V[s.st - 1] > 0.965 && plyn > 0.2) { s.st++; s.cut = 0.06; }
        else if (s.st > 1 && s.u / V[s.st - 2] < 0.78) { s.st--; s.cut = 0.09; }
      }
      const n = s.u / V[s.st - 1];
      s.cut -= dt;
      if (s.cut <= 0) Fd = plyn * tah(s.st === 1 ? Math.max(n, 0.45) : n) * A.K / V[s.st - 1];
      if (plyn < 0.05 && s.u > 1) Fd -= (0.03 + 0.05 * n) * A.m * G;                // brzdění motorem
      s.n += (clamp(Math.max(n, plyn * (s.st === 1 ? 0.5 : 0) + 0.15) + s.spin * 0.25, 0.12, 1) - s.n) * Math.min(1, dt * 14);
    }
    // výška: karoserie letí setrvačností, když jí silnice za horizontem uteče; do 30 cm nad zemí ji ale kola ještě drží (propérování),
    // takže drobné zlomy v datech silnice vůz jen zhoupnou. Skok je až nad 30 cm: bez tahu, brzd a řízení, s dopadem.
    const zg = env.zem ? env.zem(s.x, s.y) : 0;
    if (s.z === null) { s.z = zg; s.zg = zg; }
    const zf = s.z + s.vz * dt - 0.5 * G * dt * dt; s.vz -= G * dt; s.dopad = 0;
    if (zf <= zg + 0.002) {                         // na zemi: výška i svislá rychlost podle terénu (schod v datech, třeba nájezd na most, není katapult)
      const vzg = (zg - s.zg) / dt;
      if (s.let > 0.1 && vzg - s.vz > 1.5) { s.dopad = Math.min(15, vzg - s.vz); s.vz = Math.min(vzg, 12); }
      else s.vz = Math.min(vzg, s.vz + G * dt + 25 * dt);         // nahoru nejvýš 25 m/s²: skutečný nájezd ano, schod ne
      s.z = zg; s.let = 0;
    } else s.z = zf;
    s.zg = zg;
    const veVzduchu = s.z - zg > 0.3;
    if (veVzduchu) s.let += dt;
    s.vzduch = veVzduchu ? s.vzduch + dt : 0;
    // ruční brzda: zadek ztratí vedení (jen za jízdy); po puštění se přilnavost vrátí za necelou půlvteřinu a vůz se srovná
    const rucni = !!vs.rucni && !zpet;
    s.drift += clamp((rucni && rych > 3 && !veVzduchu ? 1 : 0) - s.drift, -2.2 * dt, 7 * dt);
    let ax = -0.5 * 1.2 * A.cda * s.u * Math.abs(s.u) / A.m;                          // odpor vzduchu
    if (!veVzduchu) {
      // tah motoru nejvýš tolik, kolik kola přenesou (zbytek je protáčení: kouř, na sněhu pomalý rozjezd)
      const maxT = A.tah * mg * A.m;
      s.spin = Math.max(0, Math.abs(Fd) / maxT - 1);
      ax += clamp(Fd * (rucni ? 0.5 : 1), -maxT, maxT) / A.m;
      ax -= P.crr * G * Math.tanh(s.u * 2) + (P.k2 || 0) * s.u * Math.abs(s.u) / A.m;
      if (env.sklon) ax -= G * clamp(env.sklon(s.x, s.y, s.hd), -0.22, 0.22);   // silnice nemá víc než ~20 %, strmější je jen zlom v datech
      // stáčení: podle volantu, nejvýš co dovolí přilnavost; ve smyku ochotněji. Zatáčka na hraně přilnavosti vůz přibrzďuje (dře gumy).
      const rk = A.rejd * Math.abs(s.u), rg = A.bok * mg / Math.max(Math.abs(s.u), 1);
      const rm = Math.min(rk, rg) + (Math.min(rk * 1.3, 2.6) - Math.min(rk, rg)) * s.drift;
      s.r += (s.vol * rm * (s.u < 0 ? -1 : 1) - s.r) * Math.min(1, dt * 10);
      if (rk > rg) ax -= 4 * s.vol * s.vol * (1 - rg / rk) * Math.sign(s.u);
    } else { s.spin = 0; s.r *= 1 - 0.3 * dt; }
    // těleso se otočí, rychlost ve světě zůstane: složky v souřadnicích vozu se pootočí
    s.u += (ax + s.v * s.r) * dt; s.v -= u0 * s.r * dt;
    if (!veVzduchu) {
      // brzdy proti směru pohybu (i ve skluzu), ruční brzda brzdí zadními koly
      const brz = (brzda * A.brzdy + (rucni ? 0.45 : 0)) * mg * dt, w = Math.hypot(s.u, s.v);
      if (brz > 0 && w > 0) { const f = Math.max(0, 1 - brz / w); s.u *= f; s.v *= f; }
      // boční skluz se srovná do směru přídě: na pevném povrchu hned, na šotolině a sněhu pomaleji (vůz se lehce nese), ve smyku skoro vůbec
      const kg = A.drz * Math.min(1, P.mu / mu0) ** 1.5, k = kg + (RUCNI - kg) * s.drift, dv = clamp(s.v * (1 - Math.exp(-k * dt)), -2.4 * mg * dt, 2.4 * mg * dt);
      s.v -= dv;
    }
    s.smyk = veVzduchu ? 0 : Math.max(rych > 3 ? Math.atan2(Math.abs(s.v), Math.max(Math.abs(s.u), 3)) : 0, s.drift * (rych > 4 ? 0.5 : 0));
    s.ax += ((s.u - u0) / dt - s.ax) * Math.min(1, dt * 12); s.ay += (s.u * s.r - s.ay) * Math.min(1, dt * 12);
    // stojící vůz drží na místě (i ve svahu), dokud řidič nepřidá
    if (Math.hypot(s.u, s.v) < 0.35 && plyn < 0.05 && !veVzduchu) { s.u = 0; s.v = 0; s.r = 0; }
    const ch = Math.cos(s.hd), sh = Math.sin(s.hd);
    s.x += (s.u * ch - s.v * sh) * dt; s.y += (s.u * sh + s.v * ch) * dt; s.hd += s.r * dt;
    if (s.dopad) { s.u *= Math.max(0.8, 1 - 0.012 * s.dopad); }
    if (env.pevne && rych > 0.2) naraz(s, env);
  }

  // nárazy: osm bodů po obvodu vozu; bod uvnitř domu nebo kmene -> vůz se vysune ven a dostane impuls v místě dotyku
  // (čelní náraz zastaví, šikmý škrtne a roztočí). Normálu stěny odhadne z okolí bodu (kde je volno).
  const BODY = [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]];
  const KRUH = Array.from({ length: 12 }, (_, i) => [Math.cos(i * Math.PI / 6), Math.sin(i * Math.PI / 6)]);
  function naraz(s, env) {
    const A = AUTO;
    for (const [fs, ft] of BODY) {
      const ls = fs > 0 ? A.pred * fs : A.zad * fs, lt = A.pul * ft;
      let ch = Math.cos(s.hd), sh = Math.sin(s.hd), px = s.x + ls * ch - lt * sh, py = s.y + ls * sh + lt * ch;
      if (!env.pevne(px, py)) continue;
      let nx = 0, ny = 0;
      for (const rr of [0.7, 1.5]) { for (const [kx, ky] of KRUH) if (!env.pevne(px + kx * rr, py + ky * rr)) { nx += kx; ny += ky; } if (nx || ny) break; }
      let nl = Math.hypot(nx, ny);
      if (nl < 1e-6) { nx = s.x - px; ny = s.y - py; nl = Math.hypot(nx, ny) || 1; }   // hluboko ve zdi: ven směrem ke středu vozu
      nx /= nl; ny /= nl;
      for (let k = 0; k < 20 && env.pevne(px, py); k++) { s.x += nx * 0.06; s.y += ny * 0.06; px += nx * 0.06; py += ny * 0.06; }
      // rychlost bodu dotyku ve světě a impuls (odraz 0,2 + tření o zeď)
      const rx = px - s.x, ry = py - s.y, vx = s.u * ch - s.v * sh - s.r * ry, vy = s.u * sh + s.v * ch + s.r * rx, vn = vx * nx + vy * ny;
      if (vn >= 0) continue;
      const rn = rx * ny - ry * nx, j = -(1.2) * vn / (1 / A.m + rn * rn / A.Iz);
      const tx = -ny, ty = nx, vt = vx * tx + vy * ty, rt = rx * ty - ry * tx, jt = clamp(-vt / (1 / A.m + rt * rt / A.Iz), -0.35 * j, 0.35 * j);
      const Jx = j * nx + jt * tx, Jy = j * ny + jt * ty;
      let wx = s.u * ch - s.v * sh + Jx / A.m, wy = s.u * sh + s.v * ch + Jy / A.m;
      s.r = clamp(s.r + (rx * Jy - ry * Jx) / A.Iz, -4, 4);
      s.u = wx * ch + wy * sh; s.v = -wx * sh + wy * ch;
      s.naraz = Math.max(s.naraz, -vn);
    }
  }

  // posun o dt (více kroků H); zbytek času si stav nese dál. s.naraz (m/s, síla nejtvrdšího nárazu) si čte a nuluje hra.
  function krok(s, vs, dt, env) {
    s.zb = (s.zb || 0) + Math.min(dt, 0.1);
    let dop = 0;
    while (s.zb >= H) { krokH(s, vs, env); s.zb -= H; if (s.dopad > dop) dop = s.dopad; }
    s.dopad = dop;
  }

  // ---------- automatický jezdec: jede po trati (čára po ~5 m s délkami), brzdí před zatáčkami podle křivosti ----------
  // T = { w: [[x, y]…], len: [m…] }; rychlostní profil pro suchý asfalt (um = jak moc jde na hranu, 0–1), jiný povrch přepočítá ridic()
  function profil(T, um) {
    const n = T.w.length, v = new Float32Array(n), K = Math.max(2, Math.round(9 / ((T.len[n - 1] || 1) / Math.max(1, n - 1))));
    const bok = AUTO.bok * mu0 * G * um, brz = AUTO.brzdy * mu0 * G * um * 0.7, vmax = AUTO.stupne[AUTO.stupne.length - 1];
    for (let i = 0; i < n; i++) {
      const a = T.w[Math.max(0, i - K)], b = T.w[i], c = T.w[Math.min(n - 1, i + K)];
      const x1 = b[0] - a[0], y1 = b[1] - a[1], x2 = c[0] - b[0], y2 = c[1] - b[1], l1 = Math.hypot(x1, y1), l2 = Math.hypot(x2, y2);
      const k = l1 > 0.5 && l2 > 0.5 ? Math.abs(Math.atan2(x1 * y2 - y1 * x2, x1 * x2 + y1 * y2)) / ((l1 + l2) / 2) : 0;
      v[i] = Math.min(vmax, Math.sqrt(bok / Math.max(k, 1e-4)));
    }
    for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * brz * (T.len[i + 1] - T.len[i])));   // brzdit včas
    return v;
  }
  // řízení pro stav s na trati T v místě i (index nejbližšího bodu, hlídá si ho volající): míří na bod před sebou
  function ridic(s, T, vp, i) {
    const rych = Math.hypot(s.u, s.v), Ld = 5 + 0.3 * rych, n = T.w.length;
    let j = i; while (j < n - 1 && T.len[j] - T.len[i] < Ld) j++;
    const dx = T.w[j][0] - s.x, dy = T.w[j][1] - s.y, al = Math.atan2(dy, dx) - s.hd, a = Math.atan2(Math.sin(al), Math.cos(al));
    const chce = Math.abs(a) > 1.5 ? Math.sign(a) * 9 : Math.max(rych, 2) * 2 * Math.sin(a) / Math.max(Math.hypot(dx, dy), 1);   // stáčení, které vůz dovede obloukem do cíle; cíl za zády = plný rejd
    let k = i; while (k < n - 1 && T.len[k] - T.len[i] < rych * 0.25) k++;
    let vt = Math.min(vp[i], vp[k]) * Math.sqrt(Math.min(1, s.povrch.mu / mu0));               // šotolina, mokro, sníh: pomaleji
    if (s.povrch.typ === 'trava') vt = Math.min(vt, 9);                                        // vyjel z cesty: zpomalit a vrátit se
    const vs = { plyn: 0, brzda: 0, volant: clamp(chce / Math.max(tocMax(Math.max(rych, 2), s.povrch.mu), 0.05), -1, 1), rucni: false };
    if (s.u < vt - 0.8) vs.plyn = 1; else if (s.u > vt + 0.8) vs.brzda = clamp((s.u - vt) / 3, 0.2, 1); else vs.plyn = 0.3;
    return vs;
  }
  // projede celou trať nanečisto (bez nárazů) a vrátí { t, stopa: [[x, y, hd]… po 0,1 s], mezi: [t ve ¼, ½, ¾] }, nebo null, když se ztratí
  function projed(T, env, um) {
    const n = T.w.length, Lc = T.len[n - 1], vp = profil(T, um);
    const s = novy(T.w[0][0], T.w[0][1], Math.atan2(T.w[Math.min(n - 1, 2)][1] - T.w[0][1], T.w[Math.min(n - 1, 2)][0] - T.w[0][0]));
    const e = { povrch: env.povrch, zem: env.zem, sklon: env.sklon }, stopa = [], mezi = [];
    let i = 0, t = 0, mimo = 0, kroku = 0;
    while (t < 1800) {
      while (i < n - 1 && Math.hypot(T.w[i + 1][0] - s.x, T.w[i + 1][1] - s.y) <= Math.hypot(T.w[i][0] - s.x, T.w[i][1] - s.y)) i++;
      mimo = Math.hypot(T.w[i][0] - s.x, T.w[i][1] - s.y) > 14 ? mimo + 0.05 : 0; if (mimo > 4) return null;
      if (T.len[i] >= Lc - 6) break;
      const vs = ridic(s, T, vp, i);
      for (let k = 0; k < 12; k++) krokH(s, vs, e);                              // 12 × 1/240 = 0,05 s
      t += 0.05;
      if (++kroku % 2 === 0) stopa.push([Math.round(s.x * 10) / 10, Math.round(s.y * 10) / 10, Math.round(s.hd * 100) / 100]);
      while (mezi.length < 3 && T.len[i] >= Lc * (mezi.length + 1) / 4) mezi.push(Math.round(t * 100) / 100);
    }
    if (t >= 1800 || mezi.length < 3) return null;
    return { t: Math.round(t * 100) / 100, stopa, mezi };
  }

  Object.assign(R, { fyzika: { G, H, AUTO, POVRCH, povrch, novy, krok, krokH, rejd, tocMax, profil, ridic, projed } });
})(globalThis.__rallye = globalThis.__rallye || {});
