// Rallye (doplněk): silniční síť z dat čtverců, hledání cesty, trať, rozpis zatáček a kód trati do odkazu.
// Bez DOM, jde pustit i v Node (tests/test_rallye.mjs). Stavba trati klikáním a hledání cesty vychází ze šablony izomapa, PR #140 (Petr).
(function (R) {
  'use strict';
  // polovina šířky a povrch podle třídy (šířky jako prep.py RW); z pěších čar jen pěší zóny (dlažba) a lesní a polní cesty (šotolina)
  const TRIDA = {
    trunk: [4.5, 'asfalt', 1], primary: [5, 'asfalt', 1], secondary: [4.5, 'asfalt', 1], tertiary: [4, 'asfalt', 1], residential: [3, 'asfalt', 1],
    unclassified: [3, 'asfalt', 1], living_street: [2.5, 'asfalt', 1.1], service: [1.9, 'asfalt', 1.5], p: [2.6, 'dlazba', 1.6], t: [2.2, 'sotolina', 1.3],
  };
  const BUNKA = 48;
  const kb = (i, j) => (i + 4096) * 8192 + j + 4096;
  const novaSit = () => ({ uzly: new Map(), mriz: new Map(), plochy: new Map(), useku: 0 });
  function uzel(S, x, y) { const k = Math.round(x) + '|' + Math.round(y); let n = S.uzly.get(k); if (!n) { n = { x, y, e: [] }; S.uzly.set(k, n); } return n; }
  function cara(S, w, c, zs) {
    const T = TRIDA[c]; if (!T || !w || w.length < 2) return;
    for (let i = 1; i < w.length; i++) {
      const a = uzel(S, w[i - 1][0], w[i - 1][1]), b = uzel(S, w[i][0], w[i][1]);
      if (a === b || a.e.some((q) => q.n === b)) continue;                      // stejný úsek z vedlejšího čtverce nebo podruhé
      const l = Math.hypot(b.x - a.x, b.y - a.y), sg = { a, b, l, hw: T[0], typ: T[1], za: zs ? w[i - 1][2] : null, zb: zs ? w[i][2] : null };
      a.e.push({ n: b, l: l * T[2], sg }); b.e.push({ n: a, l: l * T[2], sg }); S.useku++;
      const p = sg.hw + 1, i0 = Math.floor((Math.min(a.x, b.x) - p) / BUNKA), i1 = Math.floor((Math.max(a.x, b.x) + p) / BUNKA), j0 = Math.floor((Math.min(a.y, b.y) - p) / BUNKA), j1 = Math.floor((Math.max(a.y, b.y) + p) / BUNKA);
      for (let ci = i0; ci <= i1; ci++) for (let cj = j0; cj <= j1; cj++) { const k = kb(ci, cj); let q = S.mriz.get(k); if (!q) S.mriz.set(k, q = []); q.push(sg); }
    }
  }
  // základ čtverce (dily/<čtverec>.json): silnice roads [{c, w: [[x, y, z]…]}], pěší čáry walk {l, c} a pěší plochy walk.a (náměstí)
  function pridej(S, d) {
    for (const r of d.roads || []) cara(S, r.w, r.c, true);
    const W = d.walk || {};
    (W.l || []).forEach((l, i) => { const c = W.c[i]; if (c === 'p' || c === 't') cara(S, l, c, false); });
    for (const P of W.a || []) {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const [x, y] of P) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      for (let ci = Math.floor(x0 / BUNKA); ci <= Math.floor(x1 / BUNKA); ci++) for (let cj = Math.floor(y0 / BUNKA); cj <= Math.floor(y1 / BUNKA); cj++) { const k = kb(ci, cj); let q = S.plochy.get(k); if (!q) S.plochy.set(k, q = []); q.push(P); }
    }
  }
  const vPoly = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const xi = P[i][0], yi = P[i][1], xj = P[j][0], yj = P[j][1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  const kUseku = (sg, x, y) => {
    const dx = sg.b.x - sg.a.x, dy = sg.b.y - sg.a.y, f = Math.max(0, Math.min(1, ((x - sg.a.x) * dx + (y - sg.a.y) * dy) / (dx * dx + dy * dy || 1)));
    return [Math.hypot(x - sg.a.x - dx * f, y - sg.a.y - dy * f), f];
  };
  // povrch pod bodem: 'asfalt' | 'dlazba' | 'sotolina' | null (mimo cesty). Druhá hodnota: výška silnice z dat (jen silnice), jinak null. Třetí: polovina šířky cesty (plocha 0).
  const PORADI = { asfalt: 3, dlazba: 2, sotolina: 1 };
  function povrchV(S, x, y) {
    let typ = null, z = null, hw = 0;
    for (const sg of S.mriz.get(kb(Math.floor(x / BUNKA), Math.floor(y / BUNKA))) || []) {
      const [d, f] = kUseku(sg, x, y);
      if (d > sg.hw + 0.4 || (typ && (PORADI[sg.typ] < PORADI[typ] || (sg.typ === typ && sg.hw <= hw)))) continue;   // na křižovatce širší z cest
      typ = sg.typ; hw = sg.hw; z = sg.za === null ? null : sg.za + (sg.zb - sg.za) * f;
    }
    if (!typ) for (const P of S.plochy.get(kb(Math.floor(x / BUNKA), Math.floor(y / BUNKA))) || []) if (vPoly(x, y, P)) return ['dlazba', null, 0];
    return [typ, z, hw];
  }
  // výška silnice pod bodem (z dat čtverců): když se silnice kříží nad sebou (most nad ulicí), ta nejblíž výšce zRef. null = tady silnice s výškou není.
  function vyskaV(S, x, y, zRef) {
    let z = null;
    for (const sg of S.mriz.get(kb(Math.floor(x / BUNKA), Math.floor(y / BUNKA))) || []) {
      if (sg.za === null) continue;
      const [d, f] = kUseku(sg, x, y); if (d > sg.hw + 0.4) continue;
      const h = sg.za + (sg.zb - sg.za) * f; if (z === null || Math.abs(h - zRef) < Math.abs(z - zRef)) z = h;
    }
    return z;
  }
  // jízdní plocha pod jedním vozem: na silnici výška silnice (mosty, zářezy a náspy přesně, hrubá mřížka terénu je nezná), mimo ni terén.
  // Drží návaznost: z křížících se silnic bere tu nejblíž poslední výšce a silnici víc než 4,2 m nad sebou nebere vůbec (most nad hlavou;
  // podjezdná výška mostů je 5,2 m). Výška silnice je průměr pěti bodů ±6 m ve směru jízdy: data silnic mají zlomy, na kterých by vůz
  // poskakoval i ve čtyřicítce (průměr kolem vozu nemá zpoždění jako filtr podél jízdy, ten dělal hrby na koncích mostů). Schod mezi
  // silnicí a terénem (najetí z trávy nebo z cesty bez výšky, vyjetí ze silnice) se rozpustí podél jízdy se sklonem nejvýš 10 %.
  // teren(x, y) = výška terénu.
  const OKNO = [-6, -3, 0, 3, 6];
  function plocha(S, teren) {
    let z = null, off = 0, lx = 0, ly = 0, hned = true, skl = 0, mx = 1, my = 0, naSil = false, c = 0, Lc = 10;   // c: zbytek schodu po přechodu silnice/terén
    return {
      zem(x, y) {
        const g = teren(x, y), d = Math.hypot(x - lx, y - ly), jede = !hned && d > 0.02;
        if (jede) { mx = (x - lx) / d; my = (y - ly) / d; }
        const zs = vyskaV(S, x, y, z === null ? g : z); let cil = null;
        if (zs !== null && (z === null || zs - z < 4.2)) { let sum = 0, n = 0; for (const k of OKNO) { const q = k ? vyskaV(S, x + mx * k, y + my * k, zs) : zs; if (q !== null && Math.abs(q - zs) < 3) { sum += q; n++; } } cil = sum / n - g; }
        const sil = cil !== null, zaklad = sil ? cil : 0;
        if (hned) c = 0; else if (sil !== naSil) { c = off - zaklad; Lc = Math.max(6, 10 * Math.abs(c)); } else c *= Math.exp(-d / Lc);
        off = zaklad + c; naSil = sil;
        const zn = g + off;
        if (jede) skl += ((zn - z) / d - skl) * (1 - Math.exp(-d / 3));       // stoupání ve směru pohybu, jak ho vůz právě projel
        lx = x; ly = y; hned = false; return (z = zn);
      },
      sklon: (x, y, hd) => (Math.cos(hd) * mx + Math.sin(hd) * my < 0 ? -skl : skl),   // stoupání ve směru přídě hd (při couvání opačné)
      nastav(zRef) { z = zRef === undefined ? null : zRef; off = 0; c = 0; skl = 0; hned = true; },
    };
  }
  // nejbližší místo na cestě (typ: jen tento povrch): úsek, poměr f, bod. kraj = nejmenší odstup od konců úseku v metrech: bod stavěné trati
  // nesmí ležet přímo na křižovatce, po uložení do odkazu (zaokrouhlení na metr) by se mohl přichytit na vedlejší ulici a trať by vedla jinudy
  function prichyt(S, x, y, max = 40, typ, kraj = 0) {
    let best = null; const r = Math.ceil(max / BUNKA), ci = Math.floor(x / BUNKA), cj = Math.floor(y / BUNKA);
    for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) for (const sg of S.mriz.get(kb(i, j)) || []) {
      if (typ && sg.typ !== typ) continue;
      const [d, f] = kUseku(sg, x, y);
      if (d < max && (!best || d < best.d)) best = { sg, a: sg.a, b: sg.b, f, d };
    }
    if (!best) return null;
    const m = Math.min(0.5, kraj / (best.sg.l || 1)); best.f = Math.max(m, Math.min(1 - m, best.f));
    best.x = best.a.x + (best.b.x - best.a.x) * best.f; best.y = best.a.y + (best.b.y - best.a.y) * best.f;
    return best;
  }
  // nejkratší cesta (Dijkstra) mezi dvěma přichycenými body: [[x, y]…] nebo null. Trať se nikdy neotáčí na místě:
  // o.zad = uzel úseku A.sg, od kterého trať do A přijela (tím směrem se nevyjíždí a úsek A.sg se nejede zpět), o.pres = uzel, přes který se
  // musí přijet do B (okruh se vrací na start zezadu), o.uz = už projeté úseky (jedou se znovu, jen když je objížďka víc než 2,5× delší).
  // Výsledek má .od (uzel, kterým se z A vyjelo), .zad (uzel, od kterého se do B přijelo) a .sg (projeté úseky).
  function cesta(S, A, B, o = {}) {
    const zad = o.zad || null, pres = o.pres || null, uz = o.uz;
    if (A.sg === B.sg) {                                          // oba body na jednom úseku: rovnou, pokud to není otočka
      const smer = B.f >= A.f ? A.sg.b : A.sg.a, zaB = smer === A.sg.b ? A.sg.a : A.sg.b;
      if (smer !== zad && (!pres || pres === zaB)) return Object.assign([[A.x, A.y], [B.x, B.y]], { od: smer, zad: zaB, sg: [A.sg] });
    }
    const dist = new Map(), prev = new Map(), h = [];
    const push = (n, d, p, sg) => { if (d >= (dist.get(n) ?? Infinity)) return; dist.set(n, d); prev.set(n, [p, sg]); h.push([d, n]); let i = h.length - 1; while (i) { const j = (i - 1) >> 1; if (h[j][0] <= h[i][0]) break; [h[i], h[j]] = [h[j], h[i]]; i = j; } };
    const pop = () => { const t = h[0], l = h.pop(); if (h.length) { h[0] = l; let i = 0; for (;;) { const a = 2 * i + 1, b = a + 1; let m = i; if (a < h.length && h[a][0] < h[m][0]) m = a; if (b < h.length && h[b][0] < h[m][0]) m = b; if (m === i) break; [h[i], h[m]] = [h[m], h[i]]; i = m; } } return t; };
    const k = (P, n) => Math.hypot(n.x - P.x, n.y - P.y);
    for (const n of [A.a, A.b]) if (n !== zad) push(n, k(A, n), null, A.sg);
    // cíl na stejném úseku za zády: přijet se dá jen z té strany, kde bod leží (jinak by se přejel a vracelo se)
    const kudy = pres ? [pres] : A.sg === B.sg ? [B.f < A.f ? B.a : B.b] : [B.a, B.b], cil = new Map(kudy.map((n) => [n, k(B, n)]));
    let konec = null, nej = Infinity, n = 0;
    while (h.length && n++ < 400000) {
      const [d, u] = pop();
      if (d > (dist.get(u) ?? Infinity) || d >= nej) continue;
      if (cil.has(u) && d + cil.get(u) < nej) { nej = d + cil.get(u); konec = u; }
      for (const e of u.e) if (!(zad && e.sg === A.sg) && !(pres && e.sg === B.sg)) push(e.n, d + e.l * (uz && uz.has(e.sg) ? 2.5 : 1), u, e.sg);   // úsek startu ani cíle se nepřejíždí celý (bod by se minul a vracelo by se)
    }
    if (!konec) return null;
    const c = [[B.x, B.y]], sg = [B.sg]; let od = konec;
    for (let u = konec; u; u = prev.get(u)[0]) { c.push([u.x, u.y]); sg.push(prev.get(u)[1]); od = u; }
    c.push([A.x, A.y]);
    return Object.assign(c.reverse(), { od, zad: konec, sg });
  }
  const vzd = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const naUsecce = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], f = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p[0] - a[0] - dx * f, p[1] - a[1] - dy * f) < 0.5; };
  // připojí cestu c za trať. Kus, kterým se cesta vrací po trati zpět (bod kliknutý kousek za křižovatkou), z trati ubere a vrátí jeho délku.
  function pripoj(lap, c) {
    let v = 0;
    for (const p of (lap.length ? c.slice(1) : c)) {
      const n = lap.length;
      if (n > 1 && vzd(p, lap[n - 1]) > 0.05 && naUsecce(p, lap[n - 2], lap[n - 1])) { v += vzd(p, lap[n - 1]); lap.pop(); }
      if (!lap.length || vzd(p, lap[lap.length - 1]) > 0.05) lap.push(p);
    }
    return v;
  }
  // okruh: společný kus odjezdu ze startu a příjezdu do cíle (start kliknutý v odbočce) se ubere, start se posune na křižovatku. Vrátí ubranou délku.
  function srovnejStart(lap) {
    let v = 0;
    while (lap.length > 4) {
      const a = lap[0], x = lap[1], y = lap[lap.length - 2], dx = vzd(a, x), dy = vzd(a, y);
      if (!naUsecce(y, a, x) && !naUsecce(x, a, y)) break;
      if (Math.abs(dx - dy) < 0.5) { v += dx; lap.shift(); lap.pop(); } else if (dy < dx) { v += dy; lap[0] = y; lap.pop(); } else { v += dx; lap.shift(); lap[lap.length - 1] = x; }
    }
    return v;
  }
  // trasa přes přichycené body: cesty po silnicích za sebou (okruh se vrátí na start). Každý kus nejdřív nejkratší cestou; když by se po
  // trati vracela víc než VRAT metrů (otočka na místě), tak cestou, která pokračuje ve směru jízdy. null = někam se nedá dojet bez otočky.
  const VRAT = 30;
  function trasa(S, P, okruh) {
    let lap = [], zad = null, zad0 = null; const uz = new Set();
    for (let i = 1; i <= P.length - (okruh ? 0 : 1); i++) {
      const A = P[i - 1], B = P[i % P.length], posl = i === P.length;
      let c = null, l2 = null;
      // poslední kus okruhu se na start vrací zezadu; když to nejde (start ve slepé odbočce), vrátí se odbočkou a start se posune na křižovatku
      for (const o of [{ uz }, { zad, uz, pres: posl ? zad0 : null }, ...(posl ? [{ zad, uz }] : [])].entries()) {
        c = cesta(S, A, B, o[1]); if (!c) continue;
        l2 = lap.slice(); const v = pripoj(l2, c) + (posl ? srovnejStart(l2) : 0);
        if (o[0] || v <= VRAT) break;
        c = null;
      }
      if (!c) return null;
      if (i === 1) zad0 = c.od === A.sg.a ? A.sg.b : A.sg.a;
      lap = l2; zad = c.zad; for (const q of c.sg) uz.add(q);
    }
    if (lap.length < 2) return null;
    // pojistka: nikde se nesmí jet zpět po stejné čáře (u okruhu ani přes cíl do dalšího kola)
    const m = lap.length, zpet = (a, b, c) => { const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1]; return ux * vx + uy * vy < -0.98 * Math.hypot(ux, uy) * Math.hypot(vx, vy); };
    for (let i = 1; i < m - 1; i++) if (zpet(lap[i - 1], lap[i], lap[i + 1])) return null;
    if (okruh && (m < 4 || vzd(lap[0], lap[m - 1]) > 1 || zpet(lap[m - 2], lap[0], lap[1]))) return null;
    return lap;
  }
  const delka = (c) => c.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - c[i - 1][0], p[1] - c[i - 1][1]) : 0), 0);

  // ---------- trať pro jízdu: kolo zahuštěné po 5 m se zaoblenými rohy, kola za sebou, délky ----------
  function udelejTrat(lap0, kola) {
    let lap = [];
    for (let i = 0; i < lap0.length; i++) {
      if (i) { const a = lap0[i - 1], b = lap0[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5); for (let k = 1; k < n; k++) lap.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); }
      const p = lap0[i]; if (!lap.length || Math.hypot(p[0] - lap[lap.length - 1][0], p[1] - lap[lap.length - 1][1]) > 0.3) lap.push([p[0], p[1]]);
    }
    for (let k = 0; k < 2; k++) lap = lap.map((p, i) => (i && i < lap.length - 1 ? [(lap[i - 1][0] + 2 * p[0] + lap[i + 1][0]) / 4, (lap[i - 1][1] + 2 * p[1] + lap[i + 1][1]) / 4] : p));   // rohy křižovatek do oblouku
    const w = [...lap]; for (let k = 1; k < kola; k++) w.push(...lap.slice(1));
    const len = [0]; for (let i = 1; i < w.length; i++) len.push(len[i - 1] + Math.hypot(w[i][0] - w[i - 1][0], w[i][1] - w[i - 1][1]));
    return { w, len, L: len[len.length - 1], lapL: len[lap.length - 1], lapPts: lap.length, kola };
  }
  function bod(T, s) {                                             // bod a směr trati ve vzdálenosti s
    const len = T.len, w = T.w; let lo = 1, hi = len.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (len[m] < s) lo = m + 1; else hi = m; }
    const a = w[lo - 1], b = w[lo], f = Math.max(0, Math.min(1, (s - len[lo - 1]) / ((len[lo] - len[lo - 1]) || 1)));
    return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, hd: Math.atan2(b[1] - a[1], b[0] - a[0]), i: lo };
  }
  // nejbližší bod trati jen v okně kolem dosavadního postupu s0 (40 m zpět, 60 m vpřed): trať se může křížit a zkratky se nepočítají
  function proj(T, x, y, s0) {
    const len = T.len, w = T.w; let best = null, i0 = T.pi || 1;
    while (i0 > 1 && len[i0 - 1] > s0 - 40) i0--; while (i0 < w.length - 1 && len[i0] < s0 - 40) i0++;
    T.pi = i0;
    for (let i = i0; i < w.length; i++) {
      if (len[i - 1] > s0 + 60) break;
      const a = w[i - 1], b = w[i], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
      const f = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2)), d = Math.hypot(x - a[0] - dx * f, y - a[1] - dy * f);
      if (!best || d < best.d) best = { d, s: len[i - 1] + Math.sqrt(l2) * f, i };
    }
    return best || { d: 1e9, s: s0, i: i0 };
  }
  // průjezdní body vlastní trati jako kontroly s mezičasem: vzdálenost každého bodu [x, y] od startu kola (body jdou po trati za sebou).
  // Bod kliknutý kousek vedle (za křižovatkou, do VRAT metrů) se bere v nejbližším místě trati. Vynechá bod do 25 m od startu, od cíle
  // nebo od předchozí kontroly a bod, který na trati neleží (start okruhu posunutý na křižovatku).
  function kontroly(T, body) {
    const o = []; let i0 = 1, s0 = 0;
    for (const [x, y] of body) {
      // první průjezd kolem bodu za předchozí kontrolou (trať se může křížit nebo bod míjet podruhé): nejdřív přesně, pak s tolerancí
      const prujezd = (tol) => {
        let nej = null;
        for (let i = i0; i < T.lapPts; i++) {
          const a = T.w[i - 1], b = T.w[i], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, f = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2)), d = Math.hypot(x - a[0] - dx * f, y - a[1] - dy * f);
          if (d < tol) { if (!nej || d < nej.d) nej = { d, i, s: T.len[i - 1] + Math.sqrt(l2) * f }; } else if (nej) break;
        }
        return nej;
      };
      const nej = prujezd(6) || prujezd(VRAT + 5);
      if (!nej) continue;
      i0 = nej.i;
      if (nej.s - s0 > 25 && T.lapL - nej.s > 25) { o.push(nej.s); s0 = nej.s; }
    }
    return o;
  }
  // rozpis zatáček jako u spolujezdce: [{ s (začátek, m), s1, smer 'L' | 'P', st 1 (nejostřejší) … 6 (rychlá), vlasenka, dlouha }]
  function rozpis(T) {
    const w = T.w, n = w.length, K = 2, th = new Float64Array(n), kr = new Float64Array(n), out = [];
    for (let i = 0; i < n; i++) { const a = w[Math.max(0, i - K)], b = w[Math.min(n - 1, i + K)]; th[i] = Math.atan2(b[1] - a[1], b[0] - a[0]); }
    for (let i = 1; i < n - 1; i++) { let d = th[i + 1] - th[i - 1]; d = Math.atan2(Math.sin(d), Math.cos(d)); kr[i] = d / ((T.len[i + 1] - T.len[i - 1]) || 1); }
    let i = 1;
    while (i < n - 1) {
      if (Math.abs(kr[i]) < 1 / 260) { i++; continue; }
      const sg = Math.sign(kr[i]); let j = i, mezera = 0, konec = i, uhel = 0, kmax = 0;
      while (j < n - 1 && mezera < 3) { if (Math.sign(kr[j]) === sg && Math.abs(kr[j]) >= 1 / 260) { mezera = 0; konec = j; uhel += Math.abs(kr[j]) * (T.len[j + 1] - T.len[j]); kmax = Math.max(kmax, Math.abs(kr[j])); } else mezera++; j++; }
      const r = 1 / kmax, st = r < 11 ? 1 : r < 19 ? 2 : r < 31 ? 3 : r < 52 ? 4 : r < 90 ? 5 : 6;
      if (uhel > 0.22 && (st < 6 || uhel > 0.5)) out.push({ s: T.len[i], s1: T.len[konec], smer: sg > 0 ? 'L' : 'P', st, vlasenka: st <= 2 && uhel > 2.2, dlouha: T.len[konec] - T.len[i] > 70, uhel });
      i = konec + 1;
    }
    return out;
  }

  // ---------- kód trati do odkazu: počet kol, okruh, body [lat, lon] × 1e5 jako rozdíly (zigzag, base36) oddělené tečkou ----------
  const zz = (v) => (v < 0 ? -2 * v - 1 : 2 * v).toString(36), odzz = (s) => { const v = parseInt(s, 36); return v % 2 ? -(v + 1) / 2 : v / 2; };
  function kod(body, kola, okruh) {
    let pa = 0, po = 0; const q = [];
    for (const [la, lo] of body) { const a = Math.round(la * 1e5), o = Math.round(lo * 1e5); q.push(zz(a - pa), zz(o - po)); pa = a; po = o; }
    return `${kola}${okruh ? 'o' : ''}.${q.join('.')}`;
  }
  function dekod(s) {
    const m = /^(\d{1,2})(o?)\.([0-9a-z.]{3,1400})$/.exec(String(s || '').trim().toLowerCase());
    if (!m) return null;
    const c = m[3].split('.'); if (c.length % 2 || c.length < 4 || c.length > 160 || c.some((q) => !/^[0-9a-z]{1,8}$/.test(q))) return null;
    let a = 0, o = 0; const body = [];
    for (let i = 0; i < c.length; i += 2) { a += odzz(c[i]); o += odzz(c[i + 1]); body.push([a / 1e5, o / 1e5]); }
    if (body.some(([x, y]) => !(Math.abs(x) <= 90 && Math.abs(y) <= 180))) return null;
    return { kola: Math.max(1, Math.min(10, +m[1])), okruh: m[2] === 'o', body };
  }
  const otisk = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };

  // stopa soupeře [[x, y, směr]…] po 0,1 s vyhlazená pro kreslení a odstup. Starší záznamy braly vzorek až ve snímku po uplynutí 0,1 s
  // (o 0–50 ms pozdě), rychlost mezi sousedními vzorky rekordu tak skákala třeba 63 → 32 → 55 m/s a přízrak cukal. Hladí se jen postup
  // po vlastní dráze (trojúhelníkové okno ±0,4 s), dráha zůstává: zatáčky se neřežou. Chyba při brzdění 15 m/s² je do 0,3 m.
  function hladka(st) {
    const n = st.length; if (n < 3) return st;
    const s = [0]; for (let i = 1; i < n; i++) s.push(s[i - 1] + Math.hypot(st[i][0] - st[i - 1][0], st[i][1] - st[i - 1][1]));
    const o = []; let j = 0;
    for (let i = 0; i < n; i++) {
      let S = 0; for (let k = -4; k <= 4; k++) S += s[Math.min(n - 1, Math.max(0, i + k))] * (5 - Math.abs(k)) / 25;
      while (j < n - 2 && s[j + 1] < S) j++;
      const p = st[j], q = st[j + 1], l = s[j + 1] - s[j];
      if (!(l > 0)) { o.push([p[0], p[1], st[i][2]]); continue; }           // vůz stojí (otáčí se na místě, čeká po návratu na trať): směr z původního vzorku
      const u = Math.min(1, Math.max(0, (S - s[j]) / l)); let dh = q[2] - p[2]; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      o.push([p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, p[2] + dh * u]);
    }
    return o;
  }
  // soupeř (stopa jízdy po 0,1 s: [x, y, …]): kam na trati dojel v každé desetině vteřiny (metry od startu, neklesá)
  function postup(T, stopa) { const tr = { w: T.w, len: T.len }, o = new Float32Array(stopa.length); let s = 0; for (let i = 0; i < stopa.length; i++) { const q = proj(tr, stopa[i][0], stopa[i][1], s); if (q && q.s > s) s = q.s; o[i] = s; } return o; }
  // o kolik vteřin je hráč v místě s a čase t za soupeřem (záporné = vede); j = kde se hledalo minule (vrací se zpět). null, dokud to
  // nejde říct: prvních 20 m (rozjezd) a za místem, kam soupeř nedojel. Stopa nemá start: vzorek i je poloha v čase (i + 1) / 10 s.
  function odstup(D, s, t, j) {
    while (j < D.length - 1 && D[j] < s) j++;
    if (j < 1 || D[j] < s || s < 20) return [null, j];
    return [t - (j + Math.max(0, Math.min(1, (s - D[j - 1]) / ((D[j] - D[j - 1]) || 1)))) / 10, j];
  }

  Object.assign(R, { trat: { TRIDA, novaSit, pridej, povrchV, vyskaV, plocha, prichyt, cesta, trasa, delka, udelejTrat, bod, proj, kontroly, hladka, postup, odstup, rozpis, kod, dekod, otisk } });
})(globalThis.__rallye = globalThis.__rallye || {});
