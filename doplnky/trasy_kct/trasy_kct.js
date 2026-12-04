// Doplněk „Turistické trasy KČT“: značené trasy z OpenStreetMap (nastroje/trasy_kct.py, hook overlay_hook.py) jako pásová
// značka KČT podél cesty (bílý okraj, barevný střed), jen zblízka a se zapnutým přepínačem „Turistické trasy“ ve Vrstvách (doplněk si ho přidá sám). Souběh tras je v datech rozestoupený
// vedle sebe; kusy pod korunami lesa (hook je označí `les`) jsou poloprůhledná přerušovaná čára přes koruny, u ostatních
// vyřízne stromy a domy drawGround. Klik na čáru: bublina s trasou. Rozcestníky KČT (když jsou v datech) jako šedý sloupek
// se žlutými tabulkami a bílo-červeným pruhem; najetí myší ukáže název a výšku, klik bublinu.
(() => {
  const ID = 'trasy_kct';
  const Izomapa = window.Izomapa;
  if (!Izomapa) return;
  let unsub = null, unsubClick = null, offMove = null, pop = null;
  const closePop = () => { if (pop) { pop.remove(); pop = null; } };
  const BARVY = { red: ['#d42a2a', 'červená'], blue: ['#2360c4', 'modrá'], green: ['#239a42', 'zelená'], yellow: ['#f0c419', 'žlutá'] };
  const DRUH = { peak: 'odbočka na vrchol', interesting_object: 'odbočka k zajímavému místu', ruin: 'odbočka ke zřícenině', spring: 'odbočka k prameni', local: 'místní trasa' };
  const layerOn = (id) => { const e = document.getElementById(id); return !e || e.checked; };
  const MIN_SX = 0.3;                                      // jen zblízka

  Izomapa.registerPlugin(ID, {
    onInit(api) {
      const D = api.getPluginData(ID);
      if (!D || (!Object.keys(D.useky || {}).length && !(D.rozc || []).length)) return;
      const toImg = api.toImg, gz = api.gz;
      // úseky jsou v souborech po čtvercích (hook je dává do čtverce podle středu obálky) a stahují se, až jsou vidět zblízka
      const segs = [], maCtverec = new Set();
      const pridej = (list) => {
        for (const u of list) {
          const xs = u.p.map((p) => p[0]), ys = u.p.map((p) => p[1]), t = D.trasy[u.t];
          if (t && BARVY[t.barva]) segs.push({ t, p: u.p, les: !!u.les, q: null, bb: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
        }
      };
      const stahni = (vb) => {                               // čtverce, jejichž úseky mohou sahat do výřezu vb (střed úseku je ve čtverci, úsek přesahuje nejvýš o presah)
        const lo = (v) => Math.floor((v - D.presah + D.pul) / (2 * D.pul)), hi = (v) => Math.floor((v + D.presah + D.pul) / (2 * D.pul));
        for (let i = lo(vb[0]); i <= hi(vb[2]); i++) for (let j = lo(vb[1]); j <= hi(vb[3]); j++) {
          const k = `${i}_${j}`;
          if (!D.useky[k] || maCtverec.has(k)) continue;
          maCtverec.add(k);
          fetch(`doplnky/${ID}/useky_${k}.json?${D.useky[k]}`).then((r) => (r.ok ? r.json() : [])).then((l) => { pridej(l); V = null; T.t = -1e9; }).catch(() => maCtverec.delete(k));
        }
      };
      const dense = (p) => {                                 // body po 5 m s výškou terénu, ať čára kopíruje svah i na dlouhém rovném kusu
        const out = [];
        for (let k = 0; k + 1 < p.length; k++) {
          const [ax, ay] = p[k], [bx, by] = p[k + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 5));
          for (let j = 0; j < n; j++) { const x = ax + (bx - ax) * j / n, y = ay + (by - ay) * j / n; out.push([x, y, gz(x, y)]); }
        }
        const [x, y] = p[p.length - 1]; out.push([x, y, gz(x, y)]);
        return out;
      };
      if (!document.getElementById('l-kct')) {               // vlastní přepínač ve Vrstvách, před „Zvýraznit budovy“
        const lab = document.createElement('label'), box = document.getElementById('l-hover')?.closest('label');
        lab.innerHTML = '<input type="checkbox" id="l-kct" checked> Turistické trasy';
        if (box) box.before(lab); else document.querySelector('.layers')?.append(lab);
        lab.firstChild.addEventListener('change', () => closePop());
      }
      const cv = document.createElement('canvas'), g = cv.getContext('2d');
      // ořez stromy a domy (drawGround) je drahý, proto je výsledek v mezipaměti T a ve snímku se jen vloží (jako stopa v doplňku pole):
      // při posunu mapy nově nejvýš 5× za sekundu (mezitím se starý obrázek posune s mapou), v klidu jednou za 3 s (stromy, které se mezitím načetly)
      const T = { c: document.createElement('canvas'), q: null, t: -1e9 };
      let drawn = [], rozc = [], V = null;                 // poslední promítnutí: [segment, body na obrazovce], rozcestníky na obrazovce, výřez V
      const ROZC = (D.rozc || []).map(([x, y, n, e]) => ({ x, y, z: gz(x, y), n, e }));
      let hov = null;                                      // rozcestník pod myší (popisek s názvem)

      unsub = api.onFrame((ctx, view) => {
        const { sx, ox, oy, cw, ch, now } = view;
        if (sx < MIN_SX || !layerOn('l-kct')) { drawn = []; rozc = []; hov = null; V = null; if (pop) closePop(); return; }
        if (!V || V.sx !== sx || V.ox !== ox || V.oy !== oy || V.cw !== cw || V.ch !== ch) project(view);
        if (drawn.length) trails(ctx, view);
        if (rozc.length) guideposts(ctx, view);
      }, { layer: 'world' });

      function trails(ctx, view) {
        const { sx, ox, oy, cw, ch, now } = view;
        const w = drawn.w, moved = T.sx !== sx || T.ox !== ox || T.oy !== oy || T.cw !== cw || T.ch !== ch;
        ctx.globalAlpha = 1 - 0.55 * view.night;              // v noci tmavne s mapou
        if (T.season !== view.season || now - T.t >= (moved ? 200 : 3000)) ground(view);
        if (T.q) { if (moved) ctx.drawImage(T.c, ox + T.q[0] * sx, oy + T.q[1] * sx, T.q[2] * sx, T.q[3] * sx); else ctx.drawImage(T.c, 0, 0); }
        // les: cesta je pod korunami, tak ji jen naznačit přerušovanou čárou přes ně (jako cesta lesem v turistické mapě)
        ctx.save(); ctx.lineCap = 'butt'; ctx.lineJoin = 'round'; ctx.setLineDash([w * 1.6, w * 1.1]);
        for (const [col, lw, al] of [[null, w * 0.8, 0.4], [1, Math.max(1, w / 3), 0.7]]) {
          ctx.lineWidth = lw; ctx.globalAlpha = al * (1 - 0.55 * view.night);
          for (const [s, P] of drawn) {
            if (!s.les) continue;
            ctx.strokeStyle = col ? BARVY[s.t.barva][0] : '#f4f4ef';
            ctx.beginPath(); P.forEach(([X, Y], k) => (k ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y))); ctx.stroke();
          }
        }
        ctx.restore();
      }

      function guideposts(ctx, view) {                     // sloupek 2,6 m, nahoře bílo-červený pruh, dvě žluté tabulky se šipkami
        ctx.save(); ctx.globalAlpha = 1 - 0.45 * view.night;
        for (const r of rozc) {
          const { X, Y, H, u, s } = r;
          if (skryty(s, view.now)) continue;
          const pw = Math.max(1, Math.ceil(u * 0.6)), px = X - Math.ceil(u / 3);
          ctx.fillStyle = '#7a7d82'; ctx.fillRect(px, Y - H, pw, H);
          ctx.fillStyle = '#f4f4f0'; ctx.fillRect(px, Y - H - u, pw, u);
          ctx.fillStyle = '#d23a2e'; ctx.fillRect(px, Y - H - Math.ceil(u / 2), pw, Math.ceil(u / 3));
          ctx.fillStyle = '#f2c230';
          for (const [d, t] of [[1, 0.6], [-1, 2.2]]) {
            ctx.beginPath(); ctx.moveTo(X, Y - H + u * t); ctx.lineTo(X + d * u * 3, Y - H + u * t); ctx.lineTo(X + d * u * 3.7, Y - H + u * (t + 0.6));
            ctx.lineTo(X + d * u * 3, Y - H + u * (t + 1.2)); ctx.lineTo(X, Y - H + u * (t + 1.2)); ctx.fill();
          }
          if (hov === s) {                                 // popisek nad sloupkem
            ctx.font = `bold ${Math.max(11, Math.round(12 * Math.min(1.4, view.sx)))}px system-ui, sans-serif`;
            const lab = (s.n || 'Turistický rozcestník') + (s.e != null ? ` · ${s.e} m` : ''), tw = ctx.measureText(lab).width, bx = X - tw / 2 - 5, by = Y - H - u - 24;
            ctx.globalAlpha = 1; ctx.fillStyle = 'rgba(27,35,51,.92)'; ctx.fillRect(bx, by, tw + 10, 18); ctx.fillStyle = '#f2c230'; ctx.fillRect(bx, by + 17, tw + 10, 2);
            ctx.fillStyle = '#e9e6dc'; ctx.textBaseline = 'middle'; ctx.fillText(lab, bx + 5, by + 9);
          }
        }
        ctx.restore();
      }
      // zakrytí domem nebo stromem nezávisí na výřezu, jen na tom, co je načtené: počítá se jednou za 2 s na rozcestník, ne každý snímek
      const skryty = (s, now) => { if (!(now - s.ot < 2000)) { s.oc = api.occluded(s.x, s.y, s.z + 1.3); s.ot = now; } return s.oc; };
      const rozcAt = (X, Y) => rozc.find((r) => Math.hypot(r.X - X, r.Y - r.H * 0.6 - Y) < r.rr && !r.s.oc)?.s || null;   // schovaný za domem nebo stromem ne
      const osd = document.getElementById('osd');
      const onMove = (e) => {                              // najetí myší: popisek a ruka (po obsluze mapy, ať přebije kurzor budovy)
        if (e.pointerType === 'touch' || !rozc.length) { hov = null; return; }
        const b = osd.getBoundingClientRect(), h = rozcAt(e.clientX - b.left, e.clientY - b.top);
        hov = h;
        if (h) osd.style.cursor = 'pointer';
      };
      osd?.addEventListener('pointermove', onMove);
      offMove = () => osd?.removeEventListener('pointermove', onMove);

      function project(view) {                             // úseky ve výřezu na obrazovku (jen když se výřez změnil)
        const { sx, ox, oy, cw, ch } = view;
        V = { sx, ox, oy, cw, ch }; drawn = []; rozc = [];
        // výřez obrazovky v metrech (+40 m na terén): úseky mimo se nepromítají a drawGround dostane jen výřez, ne celé kilometrové úseky
        const cor = [[0, 0], [cw, 0], [0, ch], [cw, ch]].map(([X, Y]) => api.imgToWorld((X - ox) / sx, (Y - oy) / sx));
        const vb = [Math.min(...cor.map((p) => p[0])) - 40, Math.min(...cor.map((p) => p[1])) - 40, Math.max(...cor.map((p) => p[0])) + 40, Math.max(...cor.map((p) => p[1])) + 40];
        stahni(vb);
        const bb = [1e9, 1e9, -1e9, -1e9];
        for (const s of segs) {
          if (s.bb[2] < vb[0] || s.bb[0] > vb[2] || s.bb[3] < vb[1] || s.bb[1] > vb[3]) continue;
          if (!s.q) s.q = dense(s.p);
          const P = s.q.map(([x, y, z]) => { const q = toImg(x, y, z); return [ox + q[0] * sx, oy + q[1] * sx]; });
          if (P.every(([X]) => X < -20) || P.every(([X]) => X > cw + 20) || P.every(([, Y]) => Y < -20) || P.every(([, Y]) => Y > ch + 20)) continue;
          drawn.push([s, P]);
          if (s.les) continue;
          bb[0] = Math.max(vb[0], Math.min(bb[0], s.bb[0])); bb[1] = Math.max(vb[1], Math.min(bb[1], s.bb[1])); bb[2] = Math.min(vb[2], Math.max(bb[2], s.bb[2])); bb[3] = Math.min(vb[3], Math.max(bb[3], s.bb[3]));
        }
        drawn.bb = bb; drawn.w = Math.max(3, 1.2 / 0.2 * sx);   // pás 1,2 m, barevný střed třetina (jako značka KČT)
        // rozcestníky ve výřezu na obrazovce: pata X, Y, výška sloupku H (2,6 m), jednotka tabulek u, dosah kliknutí rr kolem tabulek (0,6 výšky)
        for (const s of ROZC) {
          if (s.x < vb[0] || s.x > vb[2] || s.y < vb[1] || s.y > vb[3]) continue;
          const q = toImg(s.x, s.y, s.z), H = Math.round((q[1] - toImg(s.x, s.y, s.z + 2.6)[1]) * sx);
          rozc.push({ s, X: Math.round(ox + q[0] * sx), Y: Math.round(oy + q[1] * sx), H, u: Math.max(2, Math.round(sx * 2.4)), rr: Math.max(16, 20 * sx) });
        }
        rozc.sort((a, b) => a.Y - b.Y);                    // vzadu dřív
      }

      function ground(view) {                              // pásy mimo les na celou obrazovku do pomocného plátna, jedním drawGround s ořezem do T.c
        const { sx, ox, oy, cw, ch, now } = view, bb = drawn.bb, w = drawn.w;
        Object.assign(T, { sx, ox, oy, cw, ch, t: now, season: view.season, q: null });
        if (bb[0] >= 1e9) return;                           // jen úseky v lese
        const PW = Math.ceil(cw / 128) * 128, PH = Math.ceil(ch / 128) * 128;   // rozměr po 128 px, ať se plátno nepřealokuje
        if (cv.width !== PW || cv.height !== PH) { cv.width = PW; cv.height = PH; } else g.clearRect(0, 0, PW, PH);
        g.lineCap = 'round'; g.lineJoin = 'round';
        for (const [col, lw] of [[null, w], [1, Math.max(1, w / 3)]]) {
          g.lineWidth = lw;
          for (const [s, P] of drawn) {
            if (s.les) continue;
            g.strokeStyle = col ? BARVY[s.t.barva][0] : '#f4f4ef';
            g.beginPath(); P.forEach(([X, Y], k) => (k ? g.lineTo(X, Y) : g.moveTo(X, Y))); g.stroke();
          }
        }
        T.q = [-ox / sx, -oy / sx, PW / sx, PH / sx];
        api.drawGround(cv, ...T.q, bb, view, T.c);
      }

      // klik na čáru (do 2 px od okraje pásu, ať nepřebije zastávku nebo vozidlo na téže ulici): bublina s názvem a barvou; rozcestník a čára schovaná za stromem nebo domem ne
      const near = (X, Y, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], f = Math.max(0, Math.min(1, ((X - a[0]) * dx + (Y - a[1]) * dy) / (dx * dx + dy * dy || 1))); return [Math.hypot(X - a[0] - dx * f, Y - a[1] - dy * f), f]; };
      unsubClick = api.onMapClick?.((e) => {
        closePop();
        const X = e.screenX, Y = e.screenY;
        const rz = rozcAt(X, Y);
        if (rz) {
          bubble(X, Y, rz.n || 'Turistický rozcestník', `Turistický rozcestník KČT${rz.e != null ? `, ${rz.e} m n. m.` : '.'} Podle OpenStreetMap.`, null);
          return true;
        }
        if (!drawn.length) return false;
        let best = null;
        for (const [s, P] of drawn) for (let k = 0; k + 1 < P.length; k++) {
          const [d, f] = near(X, Y, P[k], P[k + 1]);
          if (d <= drawn.w / 2 + 2 && (!best || d < best.d)) best = { d, s, x: s.q[k][0] + (s.q[k + 1][0] - s.q[k][0]) * f, y: s.q[k][1] + (s.q[k + 1][1] - s.q[k][1]) * f };
        }
        if (!best || (!best.s.les && api.occluded(best.x, best.y, gz(best.x, best.y) + 0.3))) return false;
        const t = best.s.t;
        return bubble(X, Y, (t.nazev || '').replace(/^\[.\]\s*/, '') || 'Turistická trasa',   // OSM píše na začátek zkratku barvy, [Ž] …
          `Turistická trasa KČT, ${BARVY[t.barva][1]} značka${t.ref ? `, č. ${t.ref}` : ''}${DRUH[t.druh] ? ` (${DRUH[t.druh]})` : ''}. Podle OpenStreetMap.`, BARVY[t.barva][0]);
      }, { priority: 2 });

      function bubble(X, Y, title, text, barva) {          // bublina u kliknutí; barva = malá pásová značka před názvem
        const r = osd?.getBoundingClientRect();
        if (!r) return false;
        pop = document.createElement('div');
        pop.style.cssText = 'position:fixed;z-index:50;max-width:260px;padding:8px 10px;border-radius:6px;background:rgba(24,26,32,.92);color:#f2f2ee;'
          + 'font:13px/1.35 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.4)';
        if (matchMedia('(max-width: 640px)').matches) {      // telefon: dole nad lištou jako karta místa (jako lode)
          Object.assign(pop.style, { left: '8px', right: '8px', maxWidth: 'none', bottom: 'calc(72px + env(safe-area-inset-bottom, 0px))' });
        } else { pop.style.left = `${Math.min(r.left + X + 12, innerWidth - 272)}px`; pop.style.top = `${Math.max(8, r.top + Y - 70)}px`; }
        const b = document.createElement('b');
        b.textContent = title;
        const sw = document.createElement('span');          // malá pásová značka: bílá, barva, bílá; u rozcestníku žlutá tabulka
        sw.style.cssText = `display:inline-block;width:18px;height:12px;margin-right:6px;vertical-align:-1px;background:${barva ? `linear-gradient(#fff 33%,${barva} 33% 67%,#fff 67%)` : '#f2c230;clip-path:polygon(0 0,75% 0,100% 50%,75% 100%,0 100%)'}`;
        b.prepend(sw); pop.appendChild(b);
        const d = document.createElement('div');
        d.textContent = text;
        pop.appendChild(d); document.body.appendChild(pop);
        return true;
      }
    },
    onDestroy() { if (unsub) unsub(); if (unsubClick) unsubClick(); if (offMove) offMove(); if (pop) pop.remove(); },
  });
})();
