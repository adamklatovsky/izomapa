// Rallye (doplněk): model soutěžního vozu (hatchback třídy Rally2) a jeho kresba do malého plátna ve stylu mapy.
// Vůz je složený z konvexních dílů (karoserie, kabina, křídlo, kola…), každý díl ze stěn stínovaných stejným sluncem jako vozidla
// v mapě (od jihovýchodu). Kreslí se jako pixel art: bez poloprůhledných okrajů a s tmavým obrysem, 1 bod = 8 cm světa (vůz je 1,4× zvětšený,
// postavy chodců mají body po 10 cm). Natočení je plynulé (ne po směrech), přední kola se natáčejí, karoserie se naklání a předklání.
// Stěny se kreslí bod po bodu s hloubkou (z-buffer): díly se překrývají správně z každého úhlu (kolo je pod blatníkem, ne přes kapotu).
// Polepy a okna proto leží pár centimetrů nad plochou, na které jsou, a nepřesahují přes její zlom.
(function (R) {
  'use strict';
  const SUN = (() => { const v = [0.38, -0.68, 0.62], n = Math.hypot(...v); return v.map((q) => q / n); })();
  const POHLED = [0.612, 0.612, -0.5];                      // směr od kamery do mapy (větší x + y je dál, výš je blíž)
  const K = 1.4, PXM = 12.5;                               // zvětšení vozu proti skutečnosti (v ulicích by zanikl) a bodů kresby na metr světa
  const BARVY = {                                            // lak: bílá s červenou zádí, tmavomodrý pruh, žluté doplňky
    bila: [240, 241, 236], cervena: [206, 38, 44], modra: [26, 44, 92], zluta: [242, 198, 60], sklo: [56, 74, 98], tma: [30, 31, 36],
    guma: [24, 24, 27], rafek: [226, 228, 224], karbon: [52, 54, 60], svetlo: [255, 244, 200], zadni: [150, 24, 24], zadniOn: [255, 70, 50], zast: [44, 45, 52],
  };
  const lit = (rgb, d) => { const f = (0.62 + 0.42 * Math.max(0, d)) / 0.88; return [Math.min(255, Math.round(rgb[0] * f)), Math.min(255, Math.round(rgb[1] * f)), Math.min(255, Math.round(rgb[2] * f))]; };

  // ---------- stavba modelu: díl = { c: [s, t, h] střed (stěny se otáčejí ven od něj), f: [[body, barva]…], kolo } ; souřadnice vozu s vpřed, t vlevo, h nahoru (m) ----------
  const kvadr = (s0, s1, t0, t1, h0, h1, rgb, top) => ({ c: [(s0 + s1) / 2, (t0 + t1) / 2, (h0 + h1) / 2], f: [
    [[[s1, t0, h0], [s1, t1, h0], [s1, t1, h1], [s1, t0, h1]], rgb], [[[s0, t0, h0], [s0, t1, h0], [s0, t1, h1], [s0, t0, h1]], rgb],
    [[[s0, t1, h0], [s1, t1, h0], [s1, t1, h1], [s0, t1, h1]], rgb], [[[s0, t0, h0], [s1, t0, h0], [s1, t0, h1], [s0, t0, h1]], rgb],
    [[[s0, t0, h1], [s1, t0, h1], [s1, t1, h1], [s0, t1, h1]], top || rgb]] });
  // řezy karoserie odzadu dopředu: [s, půlšířka, spodek, vršek]
  const REZY = [[-2.05, 0.72, 0.34, 0.84], [-1.92, 0.88, 0.25, 0.98], [-1.2, 0.9, 0.22, 1.0], [0.78, 0.9, 0.22, 0.98], [1.5, 0.89, 0.22, 0.87], [1.93, 0.82, 0.25, 0.76], [2.05, 0.66, 0.34, 0.64]];
  const vrsek = (s) => { for (let i = 1; i < REZY.length; i++) if (s <= REZY[i][0]) { const a = REZY[i - 1], b = REZY[i], f = (s - a[0]) / (b[0] - a[0]); return a[3] + (b[3] - a[3]) * f; } return REZY[REZY.length - 1][3]; };
  const bok = (s) => { for (let i = 1; i < REZY.length; i++) if (s <= REZY[i][0]) { const a = REZY[i - 1], b = REZY[i], f = (s - a[0]) / (b[0] - a[0]); return a[1] + (b[1] - a[1]) * f; } return REZY[REZY.length - 1][1]; };
  function karoserie(B, o) {
    const f = [], n = REZY.length;
    for (let i = 0; i < n - 1; i++) {
      const [s0, w0, a0, b0] = REZY[i], [s1, w1, a1, b1] = REZY[i + 1], m = (s0 + s1) / 2;
      const barva = m < -1.0 ? B.cervena : B.bila;
      for (const z of [1, -1]) f.push([[[s0, z * w0, a0], [s1, z * w1, a1], [s1, z * w1, b1], [s0, z * w0, b0]], barva]);
      f.push([[[s0, w0, b0], [s1, w1, b1], [s1, -w1, b1], [s0, -w0, b0]], m < -1.0 ? B.cervena : B.bila]);
    }
    { const [s, w, a, b] = REZY[0]; f.push([[[s, -w, a], [s, w, a], [s, w, b], [s, -w, b]], B.cervena]); }
    { const [s, w, a, b] = REZY[n - 1]; f.push([[[s, -w, a], [s, w, a], [s, w, b], [s, -w, b]], B.bila]); }
    // lak na bocích: šikmý přechod bílé do červené s modrým pruhem, žlutý práh, startovní číslo na dveřích, podběhy
    for (const z of [1, -1]) {
      const t = (s) => z * (bok(s) + 0.012), P = (s, h) => [s, t(s), h];
      f.push([[P(-1.2, 0.24), P(-0.2, 0.24), P(-0.95, 0.99), P(-1.2, 0.99)], B.cervena]);
      f.push([[P(-0.2, 0.24), P(0.02, 0.24), P(-0.73, 0.99), P(-0.95, 0.99)], B.modra]);
      for (let i = 1; i < n; i++) { const a = Math.max(-1.9, REZY[i - 1][0]), b = Math.min(1.9, REZY[i][0]); if (b > a) f.push([[P(a, 0.25), P(b, 0.25), P(b, 0.34), P(a, 0.34)], B.zluta]); }   // práh po úsecích karoserie (každý je rovina)
      f.push([[P(0.05, 0.5), P(0.62, 0.5), P(0.62, 0.92), P(0.05, 0.92)], B.bila], [[P(0.02, 0.47), P(0.65, 0.47), P(0.65, 0.5), P(0.02, 0.5)], B.tma], [[P(0.02, 0.92), P(0.65, 0.92), P(0.65, 0.95), P(0.02, 0.95)], B.tma]);
      f.push([[P(0.26, 0.56), P(0.4, 0.56), P(0.4, 0.86), P(0.26, 0.86)], B.tma]);                 // číslo 1
      for (const ks of [-1.3, 1.3]) { const a = []; for (let k = 0; k <= 6; k++) { const u = Math.PI * k / 6, q = ks - Math.cos(u) * 0.45; a.push([q, z * (bok(q) + 0.035), 0.3 + Math.sin(u) * 0.46]); } f.push([a, B.tma]); }   // podběhy: dál od boku, oblouk jde přes zlom karoserie
    }
    // kapota: modrý pruh a černá mřížka sání, maska a světla vpředu, zadní světla (při brzdění svítí)
    const H = (s, t) => [s, t, vrsek(s) + 0.012];
    for (const [a, b] of [[0.8, 1.5], [1.5, 1.93]]) f.push([[H(a, -0.2), H(b, -0.2), H(b, 0.2), H(a, 0.2)], B.modra]);
    f.push([[H(1.05, -0.5), H(1.3, -0.5), H(1.3, -0.3), H(1.05, -0.3)], B.tma], [[H(1.05, 0.3), H(1.3, 0.3), H(1.3, 0.5), H(1.05, 0.5)], B.tma]);
    f.push([[H(1.93, -0.8), H(2.05, -0.64), H(2.05, -0.36), H(1.93, -0.42)], B.svetlo], [[H(1.93, 0.42), H(2.05, 0.36), H(2.05, 0.64), H(1.93, 0.8)], B.svetlo]);
    f.push([[[2.062, -0.4, 0.36], [2.062, 0.4, 0.36], [2.062, 0.4, 0.56], [2.062, -0.4, 0.56]], B.tma]);
    for (const z of [1, -1]) f.push([[[2.062, z * 0.42, 0.5], [2.062, z * 0.64, 0.5], [2.062, z * 0.64, 0.62], [2.062, z * 0.42, 0.62]], B.svetlo]);
    const zs = o.brzdi ? B.zadniOn : B.zadni;
    for (const z of [1, -1]) f.push([[[-2.062, z * 0.36, 0.64], [-2.062, z * 0.7, 0.64], [-2.062, z * 0.7, 0.82], [-2.062, z * 0.36, 0.82]], zs]);
    f.push([[[-2.062, -0.3, 0.4], [-2.062, 0.3, 0.4], [-2.062, 0.3, 0.52], [-2.062, -0.3, 0.52]], B.zluta]);       // tabulka rallye vzadu
    return { c: [0, 0, 0.55], f };
  }
  function kabina(B) {                                       // prosklená nástavba: dole u pasu širší a delší, nahoře střecha
    const a = [[-1.82, -0.84, 0.99], [0.82, -0.84, 0.97], [0.82, 0.84, 0.97], [-1.82, 0.84, 0.99]], b = [[-1.5, -0.66, 1.43], [0.08, -0.66, 1.43], [0.08, 0.66, 1.43], [-1.5, 0.66, 1.43]];
    const f = [], mix = (p, q, u) => [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, p[2] + (q[2] - p[2]) * u];
    const C = [-0.5, 0, 1.2];
    const dil = (Q, u0, u1, v0, v1, o = 0.014) => {            // výřez stěny Q (dole a–b, nahoře d–c), o metrů nad ní (ven od středu kabiny)
      const L = (u, v) => mix(mix(Q[0], Q[1], u), mix(Q[3], Q[2], u), v), e1 = [Q[1][0] - Q[0][0], Q[1][1] - Q[0][1], Q[1][2] - Q[0][2]], e2 = [Q[3][0] - Q[0][0], Q[3][1] - Q[0][1], Q[3][2] - Q[0][2]];
      let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; const nl = Math.hypot(...n) || 1, m = L(0.5, 0.5);
      const zn = (n[0] * (m[0] - C[0]) + n[1] * (m[1] - C[1]) + n[2] * (m[2] - C[2]) < 0 ? -o : o) / nl;
      return [L(u0, v0), L(u1, v0), L(u1, v1), L(u0, v1)].map((p) => [p[0] + n[0] * zn, p[1] + n[1] * zn, p[2] + n[2] * zn]);
    };
    for (const [i, j] of [[0, 1], [2, 3]]) {                 // boky: rám v barvě vozu, dvě okna, mezi nimi sloupek
      const Q = [a[i], a[j], b[j], b[i]], prava = i === 0;
      f.push([Q, B.bila]);
      f.push([dil(Q, prava ? 0.1 : 0.06, prava ? 0.5 : 0.46, 0.14, 0.86), B.sklo], [dil(Q, prava ? 0.54 : 0.5, prava ? 0.94 : 0.9, 0.14, 0.86), B.sklo]);
    }
    { const Q = [a[1], a[2], b[2], b[1]]; f.push([Q, B.bila], [dil(Q, 0.06, 0.94, 0.08, 0.92), B.sklo], [dil(Q, 0.06, 0.94, 0.78, 0.92, 0.028), B.modra]); }   // čelní sklo s clonou
    { const Q = [a[3], a[0], b[0], b[3]]; f.push([Q, B.cervena], [dil(Q, 0.1, 0.9, 0.2, 0.9), B.sklo]); }                                              // zadní sklo
    f.push([b, B.karbon], [[[-1.2, -0.42, 1.435], [-0.3, -0.42, 1.435], [-0.3, 0.42, 1.435], [-1.2, 0.42, 1.435]], B.bila],
      [[[-0.86, -0.07, 1.44], [-0.64, -0.07, 1.44], [-0.64, 0.07, 1.44], [-0.86, 0.07, 1.44]], B.tma]);                                                  // střecha s polem pro číslo
    return { c: C, f };
  }
  function kolo(B, s, t, d) {                                // osmiboká pneumatika s ráfkem, d = natočení (přední kola)
    const r = 0.335, w = 0.13, f = [], cd = Math.cos(d), sd = Math.sin(d), z = Math.sign(t);
    const V = (a, rr, tt) => { const ls = Math.cos(a) * rr, h = r + Math.sin(a) * rr; return [s + ls * cd - tt * sd, t + ls * sd + tt * cd, h]; };
    const o = [], ri = [], i = [];
    for (let k = 0; k < 8; k++) { const a = (k + 0.5) * Math.PI / 4; o.push(V(a, r, z * w)); ri.push(V(a, r * 0.62, z * (w + 0.01))); i.push(V(a, r, -z * w)); }
    for (let k = 0; k < 8; k++) f.push([[o[k], o[(k + 1) % 8], i[(k + 1) % 8], i[k]], B.guma]);     // běhoun
    f.push([o, B.guma], [ri, B.rafek], [[V(0.4, r * 0.2, z * (w + 0.02)), V(2.5, r * 0.2, z * (w + 0.02)), V(4.6, r * 0.2, z * (w + 0.02))], B.karbon]);
    return { c: [s, t + z * 0.1, 0.3], f, kolo: 1 };
  }
  function dily(o) {
    const B = o.barvy || BARVY, D = [karoserie(B, o), kabina(B)];
    for (const s of [-1.3, 1.3]) for (const t of [-0.83, 0.83]) D.push(kolo(B, s, t, s > 0 ? o.d || 0 : 0));
    for (const z of [1, -1]) {
      D.push(kvadr(0.6, 0.78, z > 0 ? 0.88 : -1.06, z > 0 ? 1.06 : -0.88, 1.0, 1.13, B.cervena));         // zrcátka
      D.push(kvadr(-2.14, -1.7, z > 0 ? 0.8 : -0.84, z > 0 ? 0.84 : -0.8, 1.3, 1.62, B.modra));            // bočnice křídla
      D.push(kvadr(-1.72, -1.64, z > 0 ? 0.62 : -0.92, z > 0 ? 0.92 : -0.62, 0.04, 0.34, B.zast));                   // zástěrky za zadními koly
      D.push(kvadr(0.86, 0.94, z > 0 ? 0.62 : -0.92, z > 0 ? 0.92 : -0.62, 0.04, 0.3, B.zast));
    }
    D.push(kvadr(-2.12, -1.74, -0.8, 0.8, 1.52, 1.58, B.karbon));                                                    // křídlo
    D.push(kvadr(-1.96, -1.86, -0.34, -0.26, 1.2, 1.52, B.tma), kvadr(-1.96, -1.86, 0.26, 0.34, 1.2, 1.52, B.tma));
    D.push(kvadr(-0.2, 0.06, -0.17, 0.17, 1.43, 1.52, B.karbon));                                                     // sání na střeše
    if (o.noc) {                                             // noční rampa: čtyři přídavné světlomety na kapotě
      D.push(kvadr(1.62, 1.8, -0.56, 0.56, vrsek(1.7), vrsek(1.7) + 0.2, B.tma));
      const h = vrsek(1.7) + 0.04;
      D.push({ c: [1.7, 0, h + 0.07], f: [-0.42, -0.15, 0.15, 0.42].map((t) => [[[1.815, t - 0.1, h], [1.815, t + 0.1, h], [1.815, t + 0.1, h + 0.14], [1.815, t - 0.1, h + 0.14]], B.svetlo]) });
    }
    return D;
  }

  // ---------- kresba ----------
  // g = kontext čtvercového plátna (strana VEL), kam = { X, Y } z mapy (osy obrázku ve světě), o = { hd, d, roll, pitch, brzdi, noc, barvy }
  const VEL = 112, CX = 56, CY = 70, ZB = new Float32Array(VEL * VEL), plny = new Uint8Array(VEL * VEL), obrazy = new WeakMap();
  function kresli(g, kam, o) {
    const X = kam.X, Y = kam.Y, k = PXM * K, ch = Math.cos(o.hd), sh = Math.sin(o.hd), roll = o.roll || 0, pitch = o.pitch || 0;
    const W = (p, pevne) => { const h = pevne ? p[2] : p[2] + p[1] * roll - p[0] * pitch; return [p[0] * ch - p[1] * sh, p[0] * sh + p[1] * ch, h]; };   // vůz -> svět (posun od středu)
    let im = obrazy.get(g); if (!im) obrazy.set(g, im = g.createImageData(VEL, VEL));
    const q = im.data; q.fill(0); ZB.fill(Infinity);
    const px = [], py = [], pz = [];
    for (const d of dily(o)) {
      const c = W(d.c, d.kolo);
      for (const [pts, rgb] of d.f) {
        const w = pts.map((p) => W(p, d.kolo));
        // normála stěny, otočená ven od středu dílu; odvrácené stěny se nekreslí
        const a = w[0], b = w[1], e = w[2]; let nx = (b[1] - a[1]) * (e[2] - a[2]) - (b[2] - a[2]) * (e[1] - a[1]), ny = (b[2] - a[2]) * (e[0] - a[0]) - (b[0] - a[0]) * (e[2] - a[2]), nz = (b[0] - a[0]) * (e[1] - a[1]) - (b[1] - a[1]) * (e[0] - a[0]);
        const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
        let mx = 0, my = 0, mz = 0; for (const p of w) { mx += p[0]; my += p[1]; mz += p[2]; } mx /= w.length; my /= w.length; mz /= w.length;
        if (nx * (mx - c[0]) + ny * (my - c[1]) + nz * (mz - c[2]) < 0) { nx = -nx; ny = -ny; nz = -nz; }
        if (nx * POHLED[0] + ny * POHLED[1] + nz * POHLED[2] >= -0.02) continue;
        const [cr, cg, cb] = lit(rgb, nx * SUN[0] + ny * SUN[1] + nz * SUN[2]);
        for (let i = 0; i < w.length; i++) { const p = w[i]; px[i] = CX + (p[0] * X[0] + p[2] * X[1] - p[1] * X[2]) * k; py[i] = CY - (p[0] * Y[0] + p[2] * Y[1] - p[1] * Y[2]) * k; pz[i] = p[0] * POHLED[0] + p[1] * POHLED[1] + p[2] * POHLED[2]; }
        // vějíř trojúhelníků; bod se zapíše, když je blíž ke kameře než to, co tam už je (0,3 bodu přes hranu: sousední stěny bez škvír)
        for (let i = 1; i < w.length - 1; i++) {
          const ax = px[0], ay = py[0], bx = px[i], by = py[i], ex = px[i + 1], ey = py[i + 1], S2 = (bx - ax) * (ey - ay) - (by - ay) * (ex - ax);
          if (Math.abs(S2) < 1e-6) continue;
          const z = S2 > 0 ? 1 : -1, l0 = 0.3 * Math.hypot(ex - bx, ey - by), l1 = 0.3 * Math.hypot(ax - ex, ay - ey), l2 = 0.3 * Math.hypot(bx - ax, by - ay);
          const x0 = Math.max(0, Math.floor(Math.min(ax, bx, ex) - 0.5)), x1 = Math.min(VEL - 1, Math.ceil(Math.max(ax, bx, ex) + 0.5)), y0 = Math.max(0, Math.floor(Math.min(ay, by, ey) - 0.5)), y1 = Math.min(VEL - 1, Math.ceil(Math.max(ay, by, ey) + 0.5));
          for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const fx = x + 0.5, fy = y + 0.5;
            const w0 = ((ex - bx) * (fy - by) - (ey - by) * (fx - bx)) * z, w1 = ((ax - ex) * (fy - ey) - (ay - ey) * (fx - ex)) * z, w2 = ((bx - ax) * (fy - ay) - (by - ay) * (fx - ax)) * z;
            if (w0 < -l0 || w1 < -l1 || w2 < -l2) continue;
            const hl = (w0 * pz[0] + w1 * pz[i] + w2 * pz[i + 1]) / (S2 * z), j = y * VEL + x;
            if (hl >= ZB[j]) continue;
            ZB[j] = hl; q[j * 4] = cr; q[j * 4 + 1] = cg; q[j * 4 + 2] = cb; q[j * 4 + 3] = 255;
          }
        }
      }
    }
    // jako render mapy: tmavý obrys 1 bod kolem siluety
    for (let i = 0; i < VEL * VEL; i++) plny[i] = q[i * 4 + 3] ? 1 : 0;
    for (let y = 1; y < VEL - 1; y++) for (let x = 1; x < VEL - 1; x++) {
      const i = y * VEL + x; if (plny[i]) continue;
      if (plny[i - 1] || plny[i + 1] || plny[i - VEL] || plny[i + VEL]) { q[i * 4] = 24; q[i * 4 + 1] = 25; q[i * 4 + 2] = 31; q[i * 4 + 3] = 255; }
    }
    g.putImageData(im, 0, 0);
  }
  const DUCH = Object.fromEntries(Object.keys(BARVY).map((k) => [k, k === 'sklo' || k === 'tma' || k === 'guma' || k === 'karbon' ? [70, 110, 150] : [150, 205, 240]]));   // soupeř: jednobarevný přízrak

  Object.assign(R, { auto: { K, PXM, VEL, CX, CY, BARVY, DUCH, kresli } });
})(globalThis.__rallye = globalThis.__rallye || {});
