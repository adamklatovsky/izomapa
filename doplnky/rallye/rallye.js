// Rallye (doplněk, kdy: hash:rallye + vstupní tlačítko): rychlostní zkoušky v ulicích města. Soutěžní vůz jede po skutečné mapě:
// přilnavost podle povrchu (asfalt, dlažba pěších zón, šotolina polních cest, tráva) a podle počasí a období na mapě (mokro, sníh),
// kopce z terénu, skoky přes horizonty, nárazy do skutečných domů a stromů, pád do rybníka. Tratě: připravené ze souboru města
// (assets/doplnky/rallye.json přes overlay_hook.py), vlastní postavená klikáním po silnicích, nebo sdílená odkazem #rallye=<kód>.
// Se serverem ("server_url" v nastavení, vzor v server/) mají připravené tratě společnou tabulku TOP 10 a přízrak nejrychlejší jízdy;
// bez něj se časy ukládají jen v prohlížeči a soupeřem je vlastní nejlepší jízda nebo automatický jezdec.
// Původní nápad a první verze: Petr (PetrMB), PR #140 šablony izomapa (stavba trati po silnicích, mezičasy, tabulka). Pro Izometrický
// Liberec hru výrazně přepracoval Adam Klatovský: fyzika (fyzika.js), síť a trať (trat.js), model vozu (auto.js), zvuky (zvuk.js).
(function () {
  'use strict';
  const ID = 'rallye', RL = globalThis.__rallye || {}, F = RL.fyzika, T = RL.trat, A = RL.auto, Zv = RL.zvuk, Izomapa = window.Izomapa;
  if (!Izomapa || !F || !T || !A || !Zv) return;
  const MIN_L = 300, MAX_L = 30000, LS = 'izo-rallye', LSD = 'izo-rallye-duch', LSJ = 'izo-rallye-jmeno', LSN = 'izo-rallye-napoveda', UM = 0.6, MIMO = 0.6;   // MIMO: po kolika vteřinách mimo trať se to hlásí      // UM: jak moc jde automatický jezdec na hranu (čas k pokoření pro začátečníka)
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
  const cas = (t) => { const m = Math.floor(t / 60); return `${m}:${(t - m * 60).toFixed(2).padStart(5, '0').replace('.', ',')}`; };
  const rozdil = (d) => `${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(2).replace('.', ',')}`;
  const km = (m) => (m / 1000).toFixed(m < 9950 ? 2 : 1).replace('.', ',');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cti = (k) => { try { return JSON.parse(localStorage.getItem(k) || '{}') || {}; } catch { return {}; } };
  const pis = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const MQ = matchMedia('(max-width: 640px), (pointer: coarse)'), mobil = () => MQ.matches;   // ptá se několikrát za snímek: dotaz se zakládá jednou
  let uklid = [];
  const stopaCisla = (stopa) => stopa.flatMap((p) => [Math.round(p[0] * 10), Math.round(p[1] * 10), Math.round(p[2] * 100)]);   // stopa jízdy jako celá čísla (úložiště, server)
  const stopaZCisel = (c) => { const s = []; for (let i = 0; i + 2 < c.length; i += 3) s.push([c[i] / 10, c[i + 1] / 10, c[i + 2] / 100]); return s; };

  Izomapa.registerPlugin(ID, {
    onInit(api) {
      const cam = api.getCam(), gz = api.gz, toImg = api.toImg, M = api.meze();
      // ---------- svět: síť cest a rybníky z dat čtverců, povrch, výška, pevné překážky ----------
      const S = T.novaSit(), rybniky = [];
      api.onChunkData((k, d) => {
        T.pridej(S, d);
        for (const P of (d.water && d.water.ponds) || []) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x, y] of P) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } rybniky.push([P, x0, y0, x1, y1]); }
      });
      const obd = (x0, y0, x1, y1) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) { const p = toImg(x, y, gz(x, y)); a = Math.min(a, p[0]); b = Math.min(b, p[1]); c = Math.max(c, p[0]); d = Math.max(d, p[1]); } return [a - 300, b - 300, c + 300, d + 300]; };
      const nactiOkoli = (x, y, r, jenZaklad) => api.nacti(...obd(x - r, y - r, x + r, y + r), jenZaklad);
      let POD = {};
      // podmínky jízdy podle mapy (déšť = mokro, zima = sníh); připravené tratě se společnou tabulkou se jezdí vždy na suchu, ať jsou časy srovnatelné
      const podminky = (d) => { const e = api.getEnvironment(); POD = d && SPOLECNE.has(d.id) ? {} : { mokro: e.weather === 'rain', zima: e.season === 'winter', snezi: e.weather === 'snow' }; };
      const podText = () => (POD.zima ? (POD.snezi ? 'sníh, sněží' : 'sníh a led') : POD.mokro ? 'mokro' : 'sucho');
      const povrchXY = (x, y) => F.povrch(T.povrchV(S, x, y)[0] || 'trava', POD);
      // terén je mřížka po ~57 m se zlomy na hranách: pod vozem ho vyhladit (jinak by každý zlom byl skok; takhle skáče jen rychlý vůz přes výrazný horizont)
      const hlad = (x, y) => (2 * gz(x, y) + gz(x + 15, y) + gz(x - 15, y) + gz(x, y + 15) + gz(x, y - 15)) / 6;
      const G = { rezim: '', trat: null, Tr: null, auto: null, K: { plyn: 0, brzda: 0, vlevo: 0, vpravo: 0, rucni: 0 }, cast: [], stopy: [], skl: 0, otres: 0 };
      // výška pod vozem: na silnici výška silnice z dat (mosty, zářezy, náspy), jinde vyhlazený terén (trat.js plocha); hráč, přízrak a automat mají každý svou
      const PL = T.plocha(S, hlad), PLD = T.plocha(S, hlad);
      const zem = (x, y) => (G.auto ? PL.zem(x, y) : hlad(x, y));
      function pevne(x, y) {                                      // dům, kmen stromu nebo okraj mapy
        if (x < M[0] + 12 || x > M[2] - 12 || y < M[1] + 12 || y > M[3] - 12) return true;
        const a = G.auto; if (a && a.z !== null && a.z - gz(x, y) > 2.5) return false;   // na mostě: domy pod ním nevadí
        if (T.povrchV(S, x, y)[0]) return false;                  // na silnici je volno (průjezdy pod domy, úzké uličky starého města)
        if (api.budova(x, y) > 1) return true;
        // připravená trať se společnou tabulkou: kmeny nepřekáží. Stromy se mění s každým novým renderem mapy (třeba nové stromy z ortofota)
        // a stopa rekordu by vedla skrz ně, tabulka časů by pak přestala být spravedlivá. Jinde (volná jízda, vlastní tratě) překáží dál.
        return !(a && G.trat && SPOLECNE.has(G.trat.id)) && !!api.strom(x, y, 0.4);
      }
      const vRybniku = (x, y) => { const [ix, iy] = toImg(x, y, gz(x, y)); for (const [P, x0, y0, x1, y1] of rybniky) { if (ix < x0 || ix > x1 || iy < y0 || iy > y1) continue; let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > iy) !== (P[j][1] > iy) && ix < (P[j][0] - P[i][0]) * (iy - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; if (c) return true; } return false; };
      const skryty = (x, y, z) => api.zakryto(x, y, z) === 2;    // bod je z pohledu mapy za domem nebo mostem (háček jádra: 0 vidět, 1 za stromem, 2 za domem)
      const ENV = { povrch: povrchXY, zem, sklon: () => G.skl, pevne };                       // stoupání ve směru jízdy se počítá jednou za snímek (krokHry)

      // ---------- tratě ----------
      // def: { id, nazev, popis, kola, okruh, body: [[lat, lon]…] }; vrátí trať připravenou k jízdě, nebo null (bez silnice / bez cesty)
      async function pripravTrat(def) {
        const W = def.body.map(([la, lo]) => api.latLonToWorld(la, lo));
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x, y] of W) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
        await api.nacti(...obd(x0 - 700, y0 - 700, x1 + 700, y1 + 700), true);
        const P = W.map(([x, y]) => (def.kod ? T.prichyt(S, x, y, 12) : T.prichyt(S, x, y, 60, 'asfalt') || T.prichyt(S, x, y, 60)));   // body vlastní trati leží na cestě, na kterou se kliklo (i pěší zóna nebo šotolina)
        if (P.some((p) => !p)) return null;
        const lap = T.trasa(S, P, def.okruh); if (!lap) return null;
        return hotovaTrat(def, lap);
      }
      const zTrati = (Tr, s) => { let i = Tr.zi || 0; if (Tr.len[i] > s) i = 0; while (i < Tr.len.length - 1 && Tr.len[i + 1] <= s) i++; Tr.zi = i; return Tr.zs[i]; };   // výška trati v místě s
      function hotovaTrat(def, lap) {
        const Tr = T.udelejTrat(lap, def.kola);
        { const p = T.plocha(S, hlad); Tr.zs = Tr.w.map(([x, y]) => p.zem(x, y)); }                 // výška trati bod po bodu (po mostech vrchem)
        Tr.im = Tr.w.map(([x, y], i) => toImg(x, y, Tr.zs[i] + 0.3));
        // okraje a povrch cesty bod po bodu: za domy se okraje kreslí jako vodítko, za stromy celá silnice přes koruny
        { const n = Tr.w.length, sit = Tr.w.map(([x, y]) => T.povrchV(S, x, y));
          const med = sit.map((q, i) => [-2, -1, 0, 1, 2].map((k) => (sit[i + k] || q)[2] || 3).sort((a, b) => a - b)[2]);   // medián z pěti bodů: křižovatka s jinak širokou cestou nesmí udělat na okraji zub
          const hw = med.map((h, i) => [-3, -2, -1, 0, 1, 2, 3].reduce((s, k) => s + (med[i + k] ?? h), 0) / 7);          // a změna třídy silnice se rozloží do délky
          const kraj = (k) => Tr.w.map(([x, y], i) => { const a = Tr.w[Math.max(0, i - 1)], b = Tr.w[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, h = hw[i] * k; return toImg(x - (b[1] - a[1]) / l * h, y + (b[0] - a[0]) / l * h, Tr.zs[i] + 0.3); });
          Tr.imL = kraj(1); Tr.imP = kraj(-1); Tr.pov = sit.map((q) => (q[0] === 'asfalt' && q[2] < 4 ? 'ulice' : q[0] || 'asfalt')); }
        Tr.rozpis = T.rozpis(Tr);
        // šipka zatáčky v rozpisu je natočená tak, jak trať do zatáčky vjíždí na obrazovce (nahoru = jako na značce, doleva = o čtvrt otáčky vlevo…)
        for (const q of Tr.rozpis) { const i = Math.max(2, T.bod(Tr, q.s).i), a = Tr.im[i - 2], b = Tr.im[i]; q.uh = Math.round(Math.atan2(b[0] - a[0], a[1] - b[1]) * 12 / Math.PI) * 15; }
        let nah = 0; for (let i = 1; i < Tr.lapPts; i++) nah += Math.max(0, Tr.zs[i] - Tr.zs[i - 1]);
        Tr.stoupani = Math.round(nah * def.kola);
        // mezičasy: připravené tratě ve čtvrtinách (společná tabulka čeká tři), vlastní trať v každém kliknutém bodě a na konci každého kola
        if (def.kod) { const K = T.kontroly(Tr, def.body.slice(1).map(([la, lo]) => api.latLonToWorld(la, lo))); Tr.mezi = []; for (let k = 0; k < def.kola; k++) Tr.mezi.push(...(k ? [[k * Tr.lapL, `${k + 1}. KOLO`]] : []), ...K.map((q) => [q + k * Tr.lapL, ''])); }
        else Tr.mezi = [0.25, 0.5, 0.75].map((f) => [f * Tr.L, '']);
        { let n = 0; Tr.meziT = Tr.mezi.map((q) => q[1] || `M${++n}`); Tr.mezi = Tr.mezi.map((q) => q[0]); }
        // brány: start, cíl a mezičasy; sloupky 5,5 m od osy, transparent ve výšce 5 m
        const brana = (s, barva, text) => { const q = T.bod(Tr, s), z = zTrati(Tr, s), nx = -Math.sin(q.hd) * 5.5, ny = Math.cos(q.hd) * 5.5, I = (k, h) => toImg(q.x + nx * k, q.y + ny * k, z + h); return { s, barva, text, z, A: I(1, 0), B: I(-1, 0), A2: I(1, 5), B2: I(-1, 5), w: [[q.x + nx, q.y + ny], [q.x - nx, q.y - ny], [q.x, q.y]] }; };
        Tr.brany = [brana(3, '#3f9a48', 'START'), brana(Tr.L - 3, '#c8402e', 'CÍL'),
          ...Tr.mezi.map((s, k) => brana(s, '#d9962b', Tr.meziT[k])).filter((b) => def.kod || (b.s % Tr.lapL > 25 && Tr.lapL - b.s % Tr.lapL > 25))];
        return { ...def, Tr };
      }
      // automatický jezdec (fyzika.js) projede trať nanečisto v dnešních podmínkách: čas k pokoření a přízrak, dokud hráč nemá vlastní
      function automat(d) { const k = podText(); if (!d.au || d.auPod !== k) { const p = T.plocha(S, hlad); d.au = F.projed(d.Tr, { povrch: povrchXY, zem: p.zem, sklon: p.sklon }, UM); if (d.au) d.au.kdo = 'automat'; d.auPod = k; } return d.au; }
      const vysledky = (id) => (cti(LS)[id] || []);
      function ulozVysledek(id, z) { const V = cti(LS), L = V[id] || []; L.push(z); L.sort((a, b) => a.t - b.t); V[id] = L.slice(0, 10); pis(LS, V); return V[id]; }
      function ulozDucha(id, t, stopa) {                          // přízrak nejlepší jízdy; drží se jen pro šest naposledy jetých tratí (velikost úložiště)
        const D = cti(LSD); D[id] = { t, c: Date.now(), s: stopaCisla(stopa) };
        const K = Object.keys(D).sort((a, b) => D[b].c - D[a].c); for (const k of K.slice(6)) delete D[k];
        pis(LSD, D);
      }
      function nactiDucha(id) { const d = cti(LSD)[id]; if (!d || !Array.isArray(d.s)) return null; const nej = vysledky(id)[0]; return { t: d.t, stopa: stopaZCisel(d.s), kdo: 'vaše nejlepší jízda', mezi: (nej && nej.s) || null }; }
      // společná tabulka připravených tratí (server podle server/SPEC.md): d.top = { top: [{ j, t, s, p, d }], duch: { j, t } }, null = server není dostupný
      async function nactiTop(d) {
        if (!SPOLECNE.has(d.id) || (d.top && Date.now() - d.topCas < 30000)) return;   // čerstvou tabulku (hlavně po vlastním zápisu) nepřepisovat odpovědí z cache
        try { const r = await fetch(`${SERVER}/top?trat=${encodeURIComponent(d.id)}`), j = r.ok ? await r.json() : null; d.top = j && j.ok && Array.isArray(j.top) ? j : null; d.topCas = Date.now(); } catch { d.top = null; }
      }
      async function stahniDucha(d) {                              // stopa nejrychlejší zapsané jízdy (jednou na rekord)
        const rek = d.top && d.top.duch; if (!rek) return null;
        if (d.rekord && d.rekord.t === rek.t) return d.rekord;
        try {
          const r = await fetch(`${SERVER}/duch?trat=${encodeURIComponent(d.id)}&t=${rek.t}`, { signal: AbortSignal.timeout(5000) }), j = r.ok ? await r.json() : null;
          if (!j || !Array.isArray(j.stopa) || j.stopa.length < 30) return null;
          const prvni = d.top.top[0];
          return (d.rekord = { t: +j.t, stopa: stopaZCisel(j.stopa), kdo: String(j.j).slice(0, 12), mezi: prvni && prvni.t === j.t && prvni.s.length === 3 ? prvni.s : null });
        } catch { return null; }
      }

      // ---------- rozhraní: tlačítko, okno s tratěmi, přístroje, stavba trati ----------
      // vstupní tlačítko s vlaječkou dělá jádro (config.vstup v assets/doplnky.json): je na mapě pro všechny a první klik hru stáhne; tady se jen převezme
      let btn = document.querySelector('.dop-vstup[data-doplnek="rallye"]');
      if (!btn) { btn = el('button', 'px-btn dop-vstup', '🏁'); btn.type = 'button'; btn.setAttribute('aria-label', 'Hra Rallye'); (api.getUiSlot('sidebar-tabs') || document.body).appendChild(btn); }   // bez vstupu v nastavení (jen #rallye)
      const dlg = el('dialog', 'help ral-dlg'); dlg.setAttribute('aria-labelledby', 'ralTitle');
      dlg.innerHTML = `<button type="button" class="px-btn close" data-r="zavrit" aria-label="Zavřít">×</button>
        <h2 id="ralTitle">Rallye</h2>
        <p class="ral-vysl" data-r="vysl" hidden></p>
        <form class="ral-zapis" data-r="zapis" hidden><label>Jméno do tabulky <input data-r="jmeno" maxlength="12" autocomplete="nickname" spellcheck="false" required minlength="2"></label>
          <button type="submit" class="px-btn ral-hl" data-r="zapsat">Zapsat čas</button><span data-r="zapisInfo" aria-live="polite"></span></form>
        <div class="ral-trate" data-r="trate" role="listbox" aria-label="Tratě"></div>
        <div class="ral-detail" data-r="detail" aria-live="polite"></div>
        <p class="ral-akce"><button type="button" class="px-btn ral-hl" data-r="start">Na start</button>
          <button type="button" class="px-btn ral-jen-mobil" data-r="nahled"><span aria-hidden="true">👁</span> Náhled trati</button>
          <button type="button" class="px-btn" data-r="volno">Volná jízda</button>
          <button type="button" class="px-btn" data-r="stavet">Postavit vlastní trať</button>
          <button type="button" class="px-btn" data-r="sdilet" hidden>Sdílet trať</button></p>
        <p class="muted" data-r="sdileno" hidden></p>
        <details><summary>Pravidla a ovládání</summary>
          <p><b>O co jde:</b> projet trať od startu do cíle co nejrychleji. Čas běží od zeleného světla.</p>
          <p><b>Jeďte po trati.</b> Trať je žlutá čára na silnici. Zatáčky si trochu řezat můžete, jen nevyjeďte od trati moc daleko. Když se to stane, nahoře se rozsvítí červené „Mimo trať“ a jízda se přestane počítat. Na mapě začne blikat kolečko, kam se musíte vrátit. Dojeďte k němu, nebo zmáčkněte R: vůz se postaví zpátky na trať a dostanete 5 vteřin penalizace.</p>
          <p><b>Brány</b> nejsou povinné průjezdy, jen měří mezičas. Stačí jet po trati a mezičasy se zapíšou samy.</p>
          <p class="ral-rucka"><b>Ruční brzda je to nejlepší na celé hře.</b> Před ostrou zatáčkou zatočte a podržte mezerník (na mobilu tlačítko „ruční“): zadek ujede a vůz se kolem zatáčky stočí. Pusťte ji a vůz se sám srovná. Jízda na ručku je fakt super zábava.</p>
          <p><b>Řízení:</b> vůz jede tam, kam míří, a řadí sám. Brzdy berou hned, stačí brzdit těsně před zatáčkou. V rychlosti vůz zatáčí míň. Na šotolině, mokru a sněhu klouže a tráva ho hodně zpomalí.</p>
          <p><b>Pozor na domy.</b> Náraz vás hodně zdrží. Ve volné jízdě a na vlastní trati vás zastaví i stromy. Koupel v rybníku stojí 5 vteřin.</p>
          <p><b>Rozpis nahoře</b> hlásí dvě nejbližší zatáčky jako spolujezdec. Šipka ukazuje, kam se trať na obrazovce stočí. Číslo říká, jak je zatáčka ostrá: 1 je nejostřejší, 6 se dá jet naplno. Za ním je vzdálenost. Vracák je otočka skoro do protisměru.</p>
          <p><b>Soupeř:</b> průsvitný vůz na trati je vaše nejlepší jízda, nebo nejrychlejší jízda ze společné tabulky, když ji mapa má. Dokud žádná není, jede automat. Číslo vedle času říká, o kolik vteřin jste za ním (červeně) nebo před ním (zeleně).</p>
          <p data-r="oTabulce"><b>Tabulka:</b> po dojetí připravené trati se můžete jménem zapsat do společné TOP 10. Připravené tratě se jezdí vždy jako na suchu, ať je na mapě déšť nebo sníh. Časy jsou tak pro všechny srovnatelné.</p>
          <p><b>Klávesy:</b> šipky nebo WASD, mezerník ruční brzda, R zpět na trať (+5 s), Enter znovu od startu, M zvuk, Esc konec. Na mobilu jsou tlačítka dole.</p>
          <p><b>Volná jízda:</b> kliknete do mapy, kde chcete začít, a jezdíte po městě bez trati a bez času.</p></details>`;
      document.body.appendChild(dlg);
      const $ = (k) => dlg.querySelector(`[data-r="${k}"]`);
      // stupnice rychloměru: 0–200 km/h na třech čtvrtinách kruhu, dílek po 10, číslo po 40
      const DILKY = Array.from({ length: 21 }, (_, i) => {
        const a = (-135 + 13.5 * i) * Math.PI / 180, bod = (r) => [(100 + r * Math.sin(a)).toFixed(1), (100 - r * Math.cos(a)).toFixed(1)], velky = i % 2 === 0, [x1, y1] = bod(82), [x2, y2] = bod(velky ? 69 : 75), [tx, ty] = bod(55);
        return `<line class="ral-b-dilek${velky ? '' : ' maly'}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>` + (i % 4 === 0 ? `<text class="ral-b-cislo" x="${tx}" y="${ty}">${i * 10}</text>` : '');
      }).join('');
      const hud = el('div', 'ral-hud', `<div class="ral-nahore"><div class="ral-cas"><b data-h="cas">0:00,00</b><span data-h="odstup" title="Odstup od soupeře"></span><span data-h="mezi"></span></div>
          <div class="ral-prubeh" aria-hidden="true"><i data-h="prubeh"></i><u data-h="duch"></u></div>
          <div class="ral-rozpis" data-h="rozpis" aria-live="off"></div><div class="ral-info" data-h="info" aria-live="polite"></div></div>
        <div class="ral-budik"><svg viewBox="0 0 200 200" aria-hidden="true"><circle class="ral-b-kruh" cx="100" cy="100" r="96"/>
          <circle class="ral-b-ot" data-h="ot" cx="100" cy="100" r="89" pathLength="360" stroke-dasharray="0 360" transform="rotate(135 100 100)"/>${DILKY}
          <line class="ral-b-rucka" data-h="rucka" x1="100" y1="114" x2="100" y2="30" transform="rotate(-135 100 100)"/><circle class="ral-b-stred" cx="100" cy="100" r="7"/></svg>
          <b data-h="kmh">0</b><span>km/h</span><em data-h="st">N</em></div>
        <div class="ral-svetla" data-h="svetla" hidden></div>
        <div class="ral-vlevo"><button type="button" class="px-btn ral-konec" data-h="konec">Konec</button><button type="button" class="px-btn" data-h="reset" title="Zpět na trať (R), při měřené jízdě +5 s">Na trať</button><button type="button" class="px-btn" data-h="zvuk" title="Zvuk (M)">Zvuk</button></div>`);
      hud.hidden = true; document.body.appendChild(hud);
      const H = Object.fromEntries([...hud.querySelectorAll('[data-h]')].map((e) => [e.dataset.h, e]));
      const txt = (e, t) => { if (e.textContent !== t) e.textContent = t; };
      const pad = el('div', 'ral-pad');
      for (const [k, t, l] of [['vlevo', '◀', 'Vlevo'], ['vpravo', '▶', 'Vpravo'], ['rucni', 'ruční', 'Ruční brzda'], ['brzda', 'brzda', 'Brzda a zpátečka'], ['plyn', 'plyn', 'Plyn']]) {
        const b = el('button', 'px-btn ral-p-' + k, t); b.type = 'button'; b.setAttribute('aria-label', l);
        b.addEventListener('pointerdown', (e) => { e.preventDefault(); G.K[k] = 1; b.classList.add('on'); try { b.setPointerCapture(e.pointerId); } catch {} });
        for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, () => { G.K[k] = 0; b.classList.remove('on'); });
        b.addEventListener('contextmenu', (e) => e.preventDefault());
        pad.appendChild(b);
      }
      // prst podržený mezi tlačítky by na iPhonu vyvolal lupu pro výběr textu a posouval mapu: pás s ovládáním dotyky pohltí
      pad.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
      hud.appendChild(pad);
      // lišta nahoře: stavba vlastní trati, výběr místa pro volnou jízdu (třída ral-misto schová, co patří jen ke stavbě), nebo na mobilu
      // náhled vybrané trati na mapě (ral-nahled: jen Na start a Zpět na výběr; okno by trať na malém displeji zakrylo)
      const ed = el('div', 'ral-editor', `<div class="ral-ed-text"><b data-e="nadpis"></b> <span data-e="info" aria-live="polite"></span></div>
        <div class="ral-editor-akce"><button type="button" class="px-btn" data-e="zpet" data-s>Zpět o bod</button>
        <label data-s><input type="checkbox" data-e="okruh"> Udělej okruh</label>
        <label data-s>Počet kol <select data-e="kola" disabled>${[1, 2, 3, 4, 5].map((k) => `<option>${k}</option>`).join('')}</select></label>
        <button type="button" class="px-btn" data-e="napoveda" data-s>Nápověda</button>
        <button type="button" class="px-btn ral-hl" data-e="hotovo" data-s>Hotovo</button> <button type="button" class="px-btn ral-hl" data-e="jed" data-n>Na start</button>
        <button type="button" class="px-btn" data-e="zrusit">Zrušit</button></div>`);
      ed.hidden = true; document.body.appendChild(ed);
      const E_ = (k) => ed.querySelector(`[data-e="${k}"]`);
      const nap = el('dialog', 'help ral-nap'); nap.setAttribute('aria-labelledby', 'ralNap');
      nap.innerHTML = `<button type="button" class="px-btn close" data-n="zavrit" aria-label="Zavřít">×</button>
        <h2 id="ralNap">Jak postavit trať</h2>
        <p><b>Klikejte na silnice.</b> První klik je start, každý další přidá bod a trať se k němu sama dovede po silnicích. Poslední bod je cíl.</p>
        <p><b>Co klik, to kontrola.</b> V každém bodě bude při jízdě brána s mezičasem. Chcete mezičas na určitém místě? Klikněte tam.</p>
        <p><b>Udělej okruh</b> vrátí trať z posledního bodu na start jinou cestou, než kudy přijela, a dovolí zvolit <b>počet kol</b> (1 až 5). Když se okruh neuzavře, přidejte bod v ulici, kudy se má vracet.</p>
        <p><b>Oprava:</b> Zpět o bod (na klávesnici Backspace) smaže poslední bod. Mapa se posouvá tažením a přibližuje jako jindy, bod přidá jen krátké kliknutí nebo ťuknutí.</p>
        <p><b>Hotovo</b> dá trať do seznamu: můžete ji hned jet a tlačítkem Sdílet trať poslat odkazem. Trať má aspoň ${MIN_L} m, nejvýš ${MAX_L / 1000} km a 60 bodů.</p>`;
      document.body.appendChild(nap);
      nap.querySelector('[data-n="zavrit"]').addEventListener('click', () => nap.close());

      // ---------- okno: seznam tratí a detail vybrané ----------
      // připravené tratě a název hry ze souboru města (overlay_hook.py), společná tabulka jen se serverem ("server_url" v nastavení doplňku)
      const DATA = api.getPluginData(ID) || {}, SERVER = String(api.getPluginConfig(ID).server_url || '').replace(/\/+$/, '');
      const TRATE = (DATA.trate || []).map((d) => ({ ...d })), SPOLECNE = new Set(SERVER ? TRATE.map((d) => d.id) : []);
      if (DATA.nazev) dlg.querySelector('#ralTitle').textContent = DATA.nazev;
      if (!SERVER) $('oTabulce').remove();
      let vybrana = null, vlastni = null, hledam = 0;
      function seznam() {
        const B = $('trate'); B.replaceChildren();
        for (const d of [...TRATE, ...(vlastni ? [vlastni] : [])]) {
          const nej = vysledky(d.id)[0], b = el('button', 'ral-trat' + (vybrana && vybrana.id === d.id ? ' on' : ''));
          b.type = 'button'; b.setAttribute('role', 'option'); b.setAttribute('aria-selected', vybrana && vybrana.id === d.id ? 'true' : 'false');
          b.append(el('b', '', esc(d.nazev)), el('span', '', nej ? cas(nej.t) : 'bez času'));
          b.addEventListener('click', () => vyber(d)); B.appendChild(b);
        }
      }
      async function vyber(d) {
        const ja = ++hledam; vybrana = d; seznam(); $('sdileno').hidden = true;
        $('detail').innerHTML = `<p class="muted">Hledám trať po silnicích…</p>`; $('start').disabled = $('nahled').disabled = true; $('sdilet').hidden = true;
        const t = d.Tr ? d : await pripravTrat(d);
        if (ja !== hledam) return;
        if (!t) { $('detail').innerHTML = `<p>Trať se nepodařilo najít (chybí silnice u některého bodu).</p>`; return; }
        Object.assign(d, t); podminky(d); detail(d);
        $('start').disabled = $('nahled').disabled = false; $('sdilet').hidden = !d.kod;
        ukazTrat(d.Tr);
        nactiTop(d).then(() => { if (ja === hledam) detail(d); });
      }
      const jmenoHrace = () => { const j = cti(LSJ); return typeof j === 'string' ? j : ''; };
      const klic = (j) => String(j).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
      function detail(d) {                                         // popis trati, čísla a tabulka: společná TOP 10 (připravené tratě), jinak časy z tohoto prohlížeče
        const Tr = d.Tr, L = vysledky(d.id), au = automat(d), spol = d.top ? d.top.top : null, rek = d.top && d.top.duch, ja = klic(jmenoHrace()), malo = Tr.mezi.length <= 4;
        let tab;
        if (spol && spol.length) tab = `<table class="ral-tab"><caption>TOP 10</caption><tr><th>#</th><th>Jméno</th><th>Čas</th><th>Kdy</th></tr>${spol.map((r, i) => `<tr${ja && klic(r.j) === ja ? ' class="ja"' : ''}><td>${i + 1}.</td><td class="jm">${esc(r.j)}</td><td>${cas(r.t)}</td><td>${esc(new Date(String(r.d).replace(' ', 'T') + 'Z').toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric' }))}</td></tr>`).join('')}</table>`
          + (L.length ? `<p class="muted">Váš nejlepší čas tady: ${cas(L[0].t)}</p>` : '');
        else if (spol) tab = `<p class="muted">Společná tabulka je zatím prázdná. První zapsaný čas ji otevře.</p>`;
        else tab = (L.length ? `<table class="ral-tab"><caption>Vaše časy</caption><tr><th>#</th><th>Čas</th>${malo ? '<th>Mezičasy</th>' : ''}<th>Povrch</th><th>Kdy</th></tr>${L.map((r, i) => `<tr><td>${i + 1}.</td><td>${cas(r.t)}</td>${malo ? `<td>${(r.s || []).map(cas).join(' · ')}</td>` : ''}<td>${esc(r.p || '')}</td><td>${esc(r.d || '')}</td></tr>`).join('')}</table>` : '<p class="muted">Zatím bez času. První jízda se počítá.</p>')
          + (SPOLECNE.has(d.id) && d.top === null ? '<p class="muted">Společná tabulka teď není dostupná, časy se ukládají jen v tomhle prohlížeči.</p>' : '');
        $('detail').innerHTML = `<p>${esc(d.popis || '')}</p>
          <p class="ral-cisla"><span><b>${km(Tr.L)} km</b>${d.kola > 1 ? ` (${d.kola} kola)` : ''}</span><span><b>${Tr.stoupani} m</b> stoupání</span><span><b>${Tr.rozpis.length}</b> zatáček</span><span>${SPOLECNE.has(d.id) ? 'vůz drží vždy jako <b>na suchu</b>' : `dnes <b>${podText()}</b>`}</span>${d.kod && Tr.mezi.length ? `<span><b>${Tr.mezi.length}</b> ${Tr.mezi.length === 1 ? 'mezičas' : Tr.mezi.length < 5 ? 'mezičasy' : 'mezičasů'}</span>` : ''}${rek ? `<span>rekord <b>${esc(rek.j)} ${cas(rek.t)}</b></span>` : ''}${au ? `<span>automat <b>${cas(au.t)}</b></span>` : ''}</p>${tab}`;
      }
      function ukazTrat(Tr) {                                      // mapa za oknem ukáže celou trať (na počítači vpravo od okna)
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < Tr.lapPts; i++) { const p = Tr.im[i]; x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
        const siroky = innerWidth > 1000, sirka = Math.max((x1 - x0) / (siroky ? 0.42 : 0.8), (y1 - y0) / 0.7 * innerWidth / innerHeight, 400);
        G.nahled = Tr; api.panTo((x0 + x1) / 2 - (siroky ? 0.24 * sirka : 0), (y0 + y1) / 2, cam.w / sirka, true); api.redraw();
      }
      function otevri(zprava) {
        if (G.rezim) return;
        podminky(vybrana); $('vysl').hidden = !zprava; if (zprava) $('vysl').textContent = zprava;
        const P = zprava ? G.posledni : null; $('zapis').hidden = !P;         // po dojetí připravené trati: zápis do společné tabulky
        if (P) { $('jmeno').value = jmenoHrace(); $('zapsat').disabled = false; const T10 = P.d.top && P.d.top.top, m = T10 ? T10.filter((r) => r.t < P.z.t).length + 1 : 0; $('zapisInfo').textContent = !T10 ? '' : m <= 10 ? `Stačí to na ${m}. místo.` : `Do TOP 10 chybí ${(P.z.t - T10[9].t).toFixed(2).replace('.', ',')} s.`; }
        seznam(); if (!dlg.open) dlg.showModal();
        const d = vybrana || TRATE[0] || vlastni;
        if (d) vyber(d); else { $('detail').innerHTML = '<p>Připravená trať tu zatím není. Postavte si vlastní, nebo vyjeďte na volnou jízdu.</p>'; $('start').disabled = $('nahled').disabled = true; }   // město bez tratí v assets/doplnky/rallye.json
      }

      // ---------- stavba vlastní trati (klikáním, po silnicích) a výběr místa pro volnou jízdu ----------
      // body = přichycené body, lap = trasa přes ně, kruh = totéž uzavřené do okruhu (null, když okruh uzavřít nejde), cek = číslo čekajícího kliknutí
      const B = { on: false, misto: false, nahled: false, body: [], lap: null, kruh: null, cek: 0 };
      const lapStavby = () => B.kruh || B.lap || [];
      function infoStavby(t) {
        const n = B.body.length, l = T.delka(lapStavby()), k = B.kruh ? +E_('kola').value : 1;
        E_('info').textContent = t || (B.nahled ? `${km(vybrana.Tr.L)} km · ${vybrana.Tr.rozpis.length} zatáček` : B.misto ? 'Klikněte do mapy, kde chcete začít.' : !n ? 'Klikněte na silnici, tam bude start.' : n === 1 ? 'Start je. Další klik přidá bod a trať se k němu dovede po silnicích.'
          : `${n} ${n < 5 ? 'body' : 'bodů'} · ${B.kruh ? 'kolo ' : ''}${km(l)} km${k > 1 ? ` · celkem ${km(l * k)} km` : ''}` + (E_('okruh').checked && !B.kruh ? ' · okruh se tudy neuzavře (zpět na start vede jen stejná cesta), přidejte bod jinou ulicí' : ''));
        api.redraw();
      }
      function prepocti(t) {                                       // po každé změně bodů nebo zaškrtnutí okruhu
        const n = B.body.length, okruh = E_('okruh').checked;
        B.lap = n > 1 ? T.trasa(S, B.body, false) : null; B.kruh = okruh && n > 1 ? T.trasa(S, B.body, true) : null;
        E_('kola').disabled = !okruh; if (!okruh) E_('kola').value = '1';
        infoStavby(t);
      }
      function stavet(co) {                                        // co: 'stavba' | 'misto' (volná jízda) | 'nahled' (vybraná trať na mapě)
        dlg.close(); hledam++; Object.assign(B, { on: true, misto: co === 'misto', nahled: co === 'nahled', body: [], lap: null, kruh: null }); B.cek++;   // hledam++: rozpracovaný výběr trati v okně už mapu neposune
        ed.hidden = false; ed.classList.toggle('ral-misto', co !== 'stavba'); ed.classList.toggle('ral-nahled', B.nahled); E_('okruh').checked = false;
        E_('nadpis').textContent = B.nahled ? vybrana.nazev : B.misto ? 'Volná jízda' : 'Stavba trati'; E_('zrusit').textContent = B.nahled ? 'Zpět na výběr' : 'Zrušit';
        G.rezim = co; document.body.classList.add('ral-stavi'); api.setClickCapture(true); api.setCursor(B.nahled ? '' : 'crosshair'); prepocti();
        if (B.nahled) ukazTrat(vybrana.Tr);
        if (co === 'stavba' && cti(LSN) !== 1) { pis(LSN, 1); nap.showModal(); }   // napoprvé se nápověda otevře sama, pak tlačítkem
      }
      function konecStavby() { B.on = false; B.cek++; ed.hidden = true; G.rezim = ''; document.body.classList.remove('ral-stavi'); if (nap.open) nap.close(); api.setClickCapture(false); api.setCursor(''); api.redraw(); }
      const unClick = api.onMapClick((e) => {
        if (!B.on) return false;
        if (B.nahled) return true;                                // náhled: mapa se jen prohlíží
        const [x, y] = api.imgToWorld(e.x, e.y), ja = ++B.cek;
        if (B.misto) Zv.start();                                  // zvuk se musí povolit přímo v kliknutí
        infoStavby('Načítám silnice…');
        nactiOkoli(x, y, B.misto ? 500 : 1200, !B.misto).then(() => {
          if (!B.on || ja !== B.cek) return;                      // mezitím přišel jiný klik, Zpět o bod nebo konec
          const p = T.prichyt(S, x, y, 40, null, B.misto ? 0 : 4);
          if (B.misto) {                                          // volná jízda: na silnici po směru ulice, jinde přesně tam, kam se kliklo
            if (!p && pevne(x, y)) return infoStavby('Tady stojí dům nebo strom. Klikněte na ulici nebo na volnou plochu.');
            konecStavby(); return start(true, p ? { x: p.x, y: p.y, hd: Math.atan2(p.b.y - p.a.y, p.b.x - p.a.x) } : { x, y, hd: 0 });
          }
          if (!p) return infoStavby('Tady není silnice. Klikněte blíž k ulici.');
          const n = B.body.length, posl = B.body[n - 1];
          if (n >= 60) return infoStavby('Nejvýš 60 bodů.');
          if (n && Math.hypot(p.x - posl.x, p.y - posl.y) < 8) return infoStavby('Tenhle bod už na trati je. Klikněte dál.');
          let q = p, lap = n ? T.trasa(S, [...B.body, p], false) : null;
          if (n && !lap) { q = T.prichyt(S, x, y, 60, 'asfalt', 4); lap = q && T.trasa(S, [...B.body, q], false); }   // kousek cesty bez napojení: zkusit nejbližší silnici
          if (n && !lap) return infoStavby(T.cesta(S, posl, p) ? 'Sem by se trať musela otočit na místě. Klikněte dál po směru jízdy, nebo vraťte poslední bod.' : 'Sem se po silnici nedá dojet.');
          if (lap && T.delka(lap) > MAX_L) return infoStavby(`Trať by byla delší než ${MAX_L / 1000} km.`);
          B.body.push(q); prepocti();
        });
        return true;
      }, { priority: 10 });
      E_('zpet').addEventListener('click', () => { B.cek++; B.body.pop(); prepocti(); });
      E_('okruh').addEventListener('change', () => prepocti());
      E_('kola').addEventListener('change', () => infoStavby());
      E_('napoveda').addEventListener('click', () => nap.showModal());
      E_('zrusit').addEventListener('click', () => { konecStavby(); otevri(); });
      E_('jed').addEventListener('click', () => { konecStavby(); start(false); });
      E_('hotovo').addEventListener('click', async () => {
        const okruh = E_('okruh').checked, lap = lapStavby();
        if (okruh && !B.kruh) return infoStavby('Okruh se neuzavřel. Přidejte bod v ulici, kudy se má vracet na start, nebo okruh vypněte.');
        if (T.delka(lap) < MIN_L) return infoStavby(`Trať musí mít aspoň ${MIN_L} m.`);
        const body = B.body.map((p) => api.worldToLatLon(p.x, p.y).map((v) => Math.round(v * 1e5) / 1e5)), kola = okruh ? +E_('kola').value : 1, kod = T.kod(body, kola, okruh);
        // trať se složí z uložených bodů stejně jako z odkazu: kdo ji dostane sdílenou, jede přesně tu samou
        const d = await pripravTrat({ id: 'v-' + T.otisk(kod), nazev: 'Vlastní trať', popis: 'Trať postavená klikáním po silnicích.', kola, okruh, body, kod });
        if (!d) return infoStavby('Trať se nepodařilo složit. Zkuste poslední bod vrátit a dát ho jinam.');
        konecStavby(); vlastni = d; vybrana = d; otevri();
      });
      async function zOdkazu(kod) {                               // #rallye=<kód>: body z odkazu, cesta po silnicích se spočítá znovu
        const p = TRATE.find((d) => d.id === kod || d.id.replace(/-\d+$/, '') === kod); if (p) { vybrana = p; return true; }   // připravená trať jménem (#rallye=<id> nebo ?trat=<id>); číslo verze v id se mění
        const t = T.dekod(kod); if (!t) return false;
        const kola = t.okruh ? t.kola : 1, k = T.kod(t.body, kola, t.okruh);      // víc kol jen na okruhu
        const d = await pripravTrat({ id: 'v-' + T.otisk(k), nazev: 'Sdílená trať', popis: 'Trať z odkazu.', kola, okruh: t.okruh, body: t.body, kod: k });
        if (!d || d.Tr.lapL < MIN_L || d.Tr.L > MAX_L * 10) return false;
        vlastni = d; vybrana = d; return true;
      }
      $('sdilet').addEventListener('click', async () => {
        const u = `${location.origin}${location.pathname}#rallye=${vybrana.kod}`; let ok = false;
        try { await navigator.clipboard.writeText(u); ok = true; } catch {}
        $('sdileno').hidden = false; $('sdileno').textContent = ok ? 'Odkaz na trať je ve schránce.' : u;
      });

      // ---------- jízda ----------
      // rozměry okna jen při změně: čtení innerWidth uprostřed snímku nutí prohlížeč hned přepočítat styly celé stránky (na slabém telefonu ~4 ms)
      let okno = [innerWidth, innerHeight]; const zmenaOkna = () => { okno = [innerWidth, innerHeight]; }; addEventListener('resize', zmenaOkna);
      const CV = document.createElement('canvas'); CV.width = CV.height = A.VEL; const CG = CV.getContext('2d', { willReadFrequently: true });
      const CD = document.createElement('canvas'); CD.width = CD.height = A.VEL; const DG = CD.getContext('2d', { willReadFrequently: true });
      const vrstvy = {};                                          // uzavřená trať: bez dopravy, chodců a označování budov, po jízdě zpět
      function uzavri(on) {
        api.setClickCapture(on);                                   // při jízdě se budovy pod myší nezvýrazňují a kliknutí do mapy neotvírá jejich kartu
        for (const id of ['l-traffic', 'l-people', 'l-labels']) {     // doprava, chodci a popisky (místa, ulice): při jízdě je nikdo nečte a stojí výkon
          const c = document.getElementById(id); if (!c) continue;
          if (on && vrstvy[id] === undefined) { vrstvy[id] = c.checked; if (c.checked) { c.checked = false; c.dispatchEvent(new Event('change')); } }
          else if (!on && vrstvy[id] !== undefined) { if (c.checked !== vrstvy[id]) { c.checked = vrstvy[id]; c.dispatchEvent(new Event('change')); } delete vrstvy[id]; } }
      }
      function naMisto(x, y, hd, z) { const a = F.novy(x, y, hd); G.auto = a; PL.nastav(z); a.z = zem(x, y); a.zg = a.z; G.lx = G.ly = 0; G.cv = 0; G.zp = null; return a; }   // zp: poloha v minulém snímku pro záznam stopy (po přemístění žádná)
      async function start(volno, misto) {                          // misto { x, y, hd }: kde začíná volná jízda
        const d = vybrana; if (!volno && !(d && d.Tr)) return;
        Zv.start();                                                // hned v kliknutí nebo stisku klávesy, jinak prohlížeč zvuk nepovolí
        dlg.close(); podminky(volno ? null : d); G.cast.length = 0; G.stopy.length = 0; G.otevrene = [null, null];
        let p;
        if (volno) { p = misto; G.trat = null; G.Tr = null; await nactiOkoli(p.x, p.y, 350, false);
        } else {
          G.trat = d; G.Tr = d.Tr; G.Tr.pi = 1;
          const q = T.bod(G.Tr, 1), q2 = T.bod(G.Tr, 12); p = { x: q.x, y: q.y, hd: Math.atan2(q2.y - q.y, q2.x - q.x) };
          await nactiOkoli(p.x, p.y, 350, false);
          // soupeř: nejrychlejší zapsaná jízda ze společné tabulky nebo vlastní nejlepší (ta rychlejší), jinak automatický jezdec v dnešních podmínkách
          G.au = automat(d); const vl = nactiDucha(d.id), rek = d.top && d.top.duch;
          G.duch = (rek && (!vl || rek.t < vl.t) ? await stahniDucha(d) : null) || vl || G.au;
          G.nejMezi = G.duch && G.duch.mezi && G.duch.mezi.length === G.Tr.mezi.length ? G.duch.mezi : null;
          G.dSt = G.duch ? T.hladka(G.duch.stopa) : null;          // vyhlazená stopa: kreslení přízraku i odstup (starší záznamy mají vzorky v nepřesných časech)
          G.dSs = G.dSt ? T.postup(G.Tr, G.dSt) : null;
        }
        naMisto(p.x, p.y, p.hd, G.Tr ? zTrati(G.Tr, 1) : undefined); PLD.nastav(G.Tr ? zTrati(G.Tr, 1) : undefined); G.posledni = null;
        Object.assign(G, { rezim: volno ? 'volno' : 'odpocet', t: 0, s: 0, cd: 4.2, sp: [], narazu: 0, zaznam: [], zt: 0, mimoT: 0, protiT: 0, stojiT: 0, nacteno: 0, last: performance.now(), hlaska: '', hlaskaT: 0, trest: 0, cdN: -1, svetlaT: 0, rI: 0, rKlic: '', dJ: 0 });
        uzavri(true); hud.hidden = false; hud.classList.toggle('ral-volno', !!volno); document.body.classList.add('ral-jede'); H.svetla.hidden = !!volno;
        txt(H.mezi, ''); txt(H.odstup, ''); txt(H.info, volno ? 'Volná jízda' : ''); H.rozpis.replaceChildren(); H.cas.parentNode.hidden = !!volno; H.prubeh.parentNode.hidden = !!volno;
        if (!volno && G.duch) hlaska(`Soupeř: ${G.duch.kdo} ${cas(G.duch.t)}`, 4);
        if (document.activeElement) document.activeElement.blur();
        addEventListener('keydown', kd, true); addEventListener('keyup', ku, true); addEventListener('blur', pust);
        cancelAnimationFrame(G.raf); G.raf = requestAnimationFrame(tik);
      }
      function pust() { for (const k in G.K) G.K[k] = 0; for (const b of pad.children) b.classList.remove('on'); }
      function konec(dojel) {
        const d = G.trat, t = G.t, volno = G.rezim === 'volno';
        cancelAnimationFrame(G.raf); G.rezim = ''; G.auto = null; G.duch = null; pust(); Zv.stop();
        if (dojel) { Zv.pip(660, 130); Zv.pip(880, 130, 0.15); Zv.pip(1320, 380, 0.3); }
        removeEventListener('keydown', kd, true); removeEventListener('keyup', ku, true); removeEventListener('blur', pust);
        hud.hidden = true; document.body.classList.remove('ral-jede'); uzavri(false); api.redraw();
        let zprava = '';
        if (dojel && d) {
          const L0 = vysledky(d.id), nej = L0[0], z = { t: Math.round(t * 100) / 100, s: G.sp.map((v) => Math.round(v * 100) / 100), d: new Date().toLocaleDateString('cs-CZ'), p: podText() };
          if (SPOLECNE.has(d.id)) G.posledni = { d, z, stopa: stopaCisla(G.zaznam) };
          const L = ulozVysledek(d.id, z), poradi = L.indexOf(L.find((r) => r.t === z.t)) + 1;
          if (!nej || z.t < nej.t) ulozDucha(d.id, z.t, G.zaznam);
          zprava = `Cíl! ${cas(z.t)}` + (nej ? (z.t < nej.t ? `, nový rekord (${rozdil(z.t - nej.t)} s)` : `, ${rozdil(z.t - nej.t)} s za vaším rekordem`) : ', první čas na trati')
            + (G.au ? (z.t < G.au.t ? ` · automat poražen o ${(G.au.t - z.t).toFixed(2).replace('.', ',')} s` : ` · automat byl o ${(z.t - G.au.t).toFixed(2).replace('.', ',')} s rychlejší`) : '') + (G.narazu ? ` · nárazů: ${G.narazu}` : ' · bez škrábnutí');
        } else if (!volno) zprava = 'Jízda ukončena před cílem.';
        otevri(zprava);
      }
      function hlaska(t, s = 1.6) { G.hlaska = t; G.hlaskaT = s; }
      function zpetNaTrat(trest) {                                 // trest: při měřené jízdě +5 s (klávesa R, tlačítko, koupel)
        const a = G.auto; if (!a) return;
        let x, y, hd;
        let z; if (G.Tr) { const q = T.bod(G.Tr, Math.max(1, G.s)); x = q.x; y = q.y; hd = q.hd; z = zTrati(G.Tr, Math.max(1, G.s)); }
        else { const q = T.prichyt(S, a.x, a.y, 500); if (!q) return; x = q.x; y = q.y; hd = Math.atan2(q.b.y - q.a.y, q.b.x - q.a.x); }
        naMisto(x, y, hd, z); G.otevrene = [null, null]; G.stojiT = 0;
        if (trest && G.rezim === 'jizda') { G.t += 5; G.trest += 5; for (let i = 0; i < 50 && G.zaznam.length < 9000; i++) G.zaznam.push([x, y, hd]); hlaska('Zpět na trati +5 s', 2.2); }   // přízrak z této jízdy těch 5 s stojí
        else hlaska('Zpět na trati');
      }
      const prach = (x, y, z, vx, vy, vz, barva, vel, zivot, tiha, nad) => { if (G.cast.length < G.maxCast) G.cast.push({ x, y, z, vx, vy, vz, barva, vel, t: 0, zivot, tiha: tiha || 0, nad: !!nad }); };   // nad: kreslí se přes vůz (jiskry)
      function efekty(a, dt, rych, vx, vy) {
        const P = a.povrch, ch = Math.cos(a.hd), sh = Math.sin(a.hd), K = A.K;
        // částice od zadních kol: kouř z gum na asfaltu jen ve smyku, prach ze šotoliny a sníh pořád, drny z trávy, vodní tříšť na mokru
        const smyk = a.smyk > 0.16 || a.spin > 0.15, vzduch = a.vzduch > 0 || (G.skryt = (G.zakr = api.zakryto(a.x, a.y, a.z + 0.5)) === 2);   // za domem bez prachu a stop (kreslily by se přes střechu)
        let barva = null, hustota = 0, vel = 0.5, ziv = 0.7;
        if (P.snih) { barva = '#f4f7fb'; hustota = rych * 0.9 + (smyk ? 30 : 0); vel = 0.45; ziv = 0.6; }
        else if (P.typ === 'sotolina') { barva = '#bfa983'; hustota = rych * 1.4 + (smyk ? 40 : 0); vel = 0.7; ziv = 1.3; }
        else if (P.typ === 'trava') { barva = Math.random() < 0.5 ? '#6c8a4a' : '#7b6549'; hustota = rych * 0.8 + (smyk ? 25 : 0); vel = 0.35; ziv = 0.5; }
        else if (P.mokro) { barva = '#cfdbe6'; hustota = rych * 1.1; vel = 0.4; ziv = 0.45; }
        else if ((smyk && rych > 5) || a.spin > 0.3) { barva = '#dcdcd8'; hustota = 30 + rych; vel = 0.6; ziv = 0.9; }   // i kouř od kol při startu
        if (barva && !vzduch && (rych > 2 || a.spin > 0.3)) {
          G.castZb = (G.castZb || 0) + hustota * dt * (G.maxCast / 240);
          while (G.castZb >= 1) { G.castZb--; const t = (Math.random() < 0.5 ? 1 : -1) * 0.8 * K, s = -1.5 * K, r = () => Math.random() - 0.5;
            prach(a.x + s * ch - t * sh + r(), a.y + s * sh + t * ch + r(), a.z + 0.15, vx * 0.25 + r() * 2.5, vy * 0.25 + r() * 2.5, 0.6 + Math.random() * 1.4, barva, vel * (0.7 + Math.random() * 0.8), ziv * (0.6 + Math.random() * 0.7), P.typ === 'trava' ? 5 : 0.4); }
        }
        if (a.naraz > 1.5) {                                      // náraz: jiskry a úlomky, otřes obrazu
          const n = Math.min(26, Math.round(a.naraz * 2.5));
          for (let i = 0; i < n; i++) prach(a.x + ch * 1.6, a.y + sh * 1.6, a.z + 0.5, vx * 0.3 + (Math.random() - 0.5) * 12, vy * 0.3 + (Math.random() - 0.5) * 12, 2 + Math.random() * 5, Math.random() < 0.6 ? '#ffd36a' : '#f08a3a', 0.22, 0.35 + Math.random() * 0.4, 12, true);
          G.otres = Math.min(1, a.naraz / 12); G.narazu++; hlaska(a.naraz > 9 ? 'Rána!' : 'Škrtnutí'); Zv.rana(Math.min(1, a.naraz / 12));
        }
        a.naraz = 0;
        // šlehnutí z výfuku při ubrání plynu ve vysokých otáčkách
        if (G.plynPred > 0.5 && G.K.plyn < 0.1 && a.n > 0.72 && !G.skryt) for (let i = 0; i < 5; i++) prach(a.x - ch * 2.2 * K + sh * 0.5 * K, a.y - sh * 2.2 * K - ch * 0.5 * K, a.z + 0.35 * K, vx * 0.8 - ch * (2 + Math.random() * 3), vy * 0.8 - sh * (2 + Math.random() * 3), 0.2, i % 2 ? '#ffb347' : '#ff6a2a', 0.28, 0.12 + Math.random() * 0.12, 0, true);
        G.plynPred = G.K.plyn;
        if (a.dopad > 1.4) { for (let i = 0; i < 14; i++) prach(a.x + (Math.random() - 0.5) * 3, a.y + (Math.random() - 0.5) * 3, a.z + 0.1, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, 0.5 + Math.random(), P.snih ? '#f4f7fb' : P.typ === 'asfalt' ? '#cfcfcb' : '#bfa983', 0.6, 0.8, 0.5); G.otres = Math.max(G.otres, 0.35); hlaska('Dopad'); Zv.rana(0.45); }
        if (a.vzduch > 0.35 && G.hlaska !== 'Skok!') hlaska('Skok!', 0.9);
        for (let i = G.cast.length - 1; i >= 0; i--) { const p = G.cast[i]; p.t += dt; if (p.t >= p.zivot) { G.cast[i] = G.cast[G.cast.length - 1]; G.cast.pop(); continue; } p.vz -= p.tiha * dt; p.vx *= 1 - 1.8 * dt; p.vy *= 1 - 1.8 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; }
        // stopy zadních kol: černé čáry ve smyku a při brzdění na asfaltu, vyjeté koleje ve sněhu, hlíně a trávě
        const stopa = vzduch ? null : P.snih ? 'rgba(128,146,170,.5)' : P.typ === 'trava' ? (rych > 3 ? 'rgba(84,70,48,.42)' : null) : P.typ === 'sotolina' ? (smyk ? 'rgba(96,80,58,.4)' : null) : (smyk || (a.brzdi && rych > 12)) && rych > 4 ? 'rgba(20,20,23,.5)' : null;
        [0.78, -0.78].forEach((t, i) => {
          let o = G.otevrene[i];
          if (!stopa) { G.otevrene[i] = null; return; }
          const wx = a.x - 1.3 * K * ch - t * K * sh, wy = a.y - 1.3 * K * sh + t * K * ch, p = toImg(wx, wy, a.z + 0.04);
          if (!o || o.b !== stopa || o.p.length > 160) { const n = { b: stopa, p: o ? o.p.slice(-2) : [], bb: [1e9, 1e9, -1e9, -1e9] }; G.stopy.push(n); G.otevrene[i] = o = n; if (G.stopy.length > 90) G.stopy.shift(); }
          const m = o.p.length; if (m && Math.hypot(o.p[m - 2] - p[0], o.p[m - 1] - p[1]) < 0.6 / cam.mpp) return;
          o.p.push(p[0], p[1]); o.bb[0] = Math.min(o.bb[0], p[0]); o.bb[1] = Math.min(o.bb[1], p[1]); o.bb[2] = Math.max(o.bb[2], p[0]); o.bb[3] = Math.max(o.bb[3], p[1]);
        });
      }
      function krokHry(dt) {
        const a = G.auto, K = G.K, jede = G.rezim === 'jizda' || G.rezim === 'volno';
        if (G.rezim === 'odpocet') {
          G.cd -= dt; const n = G.cd > 3 ? 0 : G.cd > 2 ? 1 : G.cd > 1 ? 2 : G.cd > 0 ? 3 : 4;
          if (n !== G.cdN) { G.cdN = n; if (n === 4) Zv.pip(880, 480); else if (n) Zv.pip(440, 150); H.svetla.hidden = false; H.svetla.className = 'ral-svetla' + (n === 4 ? ' jed' : ''); H.svetla.innerHTML = n === 4 ? '<b>START</b>' : [1, 2, 3].map((k) => `<i class="${k <= n ? 'on' : ''}"></i>`).join(''); }
          if (G.cd <= 0) { G.rezim = 'jizda'; G.svetlaT = 0.9; }
        } else if (G.svetlaT > 0) { G.svetlaT -= dt; if (G.svetlaT <= 0) H.svetla.hidden = true; }
        G.skl = PL.sklon(a.x, a.y, a.hd);
        const vs = jede ? { plyn: K.plyn, brzda: K.brzda, volant: K.vlevo - K.vpravo, rucni: !!K.rucni } : { plyn: 0, brzda: 0, volant: K.vlevo - K.vpravo, rucni: true };
        F.krok(a, vs, dt, ENV);
        if (!jede) a.n += (0.18 + 0.7 * K.plyn - a.n) * Math.min(1, dt * 10);     // na startu jen túruje
        const ch = Math.cos(a.hd), sh = Math.sin(a.hd), vx = a.u * ch - a.v * sh, vy = a.u * sh + a.v * ch, rych = Math.hypot(vx, vy);
        efekty(a, dt, rych, vx, vy); Zv.tik(a, Math.max(K.plyn, a.st < 0 ? K.brzda : 0), rych);
        if (performance.now() - G.nacteno > 400) { G.nacteno = performance.now(); nactiOkoli(a.x + vx * 1.5, a.y + vy * 1.5, 230, false); }
        if (a.vzduch === 0 && a.z - gz(a.x, a.y) < 1 && vRybniku(a.x, a.y)) {      // koupel: šplouchnutí, zpět na trať a pět vteřin k dobru soupeři
          for (let i = 0; i < 40; i++) prach(a.x, a.y, a.z + 0.2, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, 3 + Math.random() * 5, '#bcd6ea', 0.5, 0.9, 10);
          Zv.rana(0.8, true); zpetNaTrat(true); hlaska(G.rezim === 'jizda' ? 'Koupel! +5 s' : 'Koupel!', 2.2);
        }
        if (G.rezim === 'jizda') {
          G.t += dt;
          const Tr = G.Tr, pr = T.proj(Tr, a.x, a.y, G.s);
          if (pr.d < 16 && pr.s > G.s) G.s = pr.s;
          // mimo trať = postup se nepočítá: vůz je dál než 16 m od čáry, nebo si kus trati zkrátil (postup se hledá nejvýš 60 m dopředu) a jede
          // po čáře o kus dál. Hráč to musí vědět hned a vidět, kam se vrátit (značka v kresbě), jinak mu trať po 300 m „zmizí".
          G.mimoT = pr.d > 16 ? G.mimoT + dt : 0;
          const smer = T.bod(Tr, G.s).hd, proti = !G.mimoT && Math.cos(smer - Math.atan2(vy, vx)) < -0.3 && rych > 4; G.protiT = proti ? G.protiT + dt : 0;   // mimo trať směr nic neříká
          G.stojiT = rych < 1 && K.plyn ? G.stojiT + dt : 0;        // opřený o strom nebo zeď
          if (G.mimoT > MIMO) hlaska(`Mimo trať, postup se nepočítá. Vraťte se ke značce, nebo ${mobil() ? 'ťukněte na Na trať' : 'R'} (+5 s)`, 0.4);   // na mobilu klávesa R není
          else if (G.protiT > 1.2) hlaska('Protisměr!', 0.4); else if (G.stojiT > 2) hlaska(`Vůz stojí? Couvněte, nebo ${mobil() ? 'ťukněte na Na trať' : 'R = zpět na trať'} (+5 s)`, 0.4);
          // záznam stopy po 0,1 s: poloha přesně v čase vzorku (mezi minulým a tímhle snímkem), ne až v tomhle snímku. Jinak je každý vzorek
          // o 0–50 ms pozdě a přízrak z takové stopy cuká (rychlost mezi vzorky kolísala o desítky procent)
          G.zt += dt;
          if (G.zt >= 0.1 && G.zaznam.length < 9000) { G.zt -= 0.1; const z = G.zp, f = z && dt > 0 ? Math.min(1, G.zt / dt) : 0; let dh = z ? a.hd - z[2] : 0; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); G.zaznam.push(f ? [a.x - (a.x - z[0]) * f, a.y - (a.y - z[1]) * f, a.hd - dh * f] : [a.x, a.y, a.hd]); }
          G.zp = [a.x, a.y, a.hd];
          while (G.sp.length < Tr.mezi.length && G.s >= Tr.mezi[G.sp.length]) {
            const k = G.sp.length; G.sp.push(G.t); Zv.pip(660, 90); Zv.pip(990, 110, 0.1);
            const ref = G.nejMezi && G.nejMezi[k], d = ref ? G.t - ref : null;
            H.mezi.className = d === null ? '' : d > 0 ? 'plus' : 'minus'; txt(H.mezi, `${Tr.meziT[k].replace('KOLO', 'kolo')} ${cas(G.t)}${d === null ? '' : ' ' + rozdil(d)}`);
          }
          if (G.sp.length === Tr.mezi.length && G.s >= Tr.L - 4) return konec(true);
        }
        // pohled: kousek před vozem ve směru jízdy, s rychlostí se oddaluje; při nárazu se otřese
        G.cv += (rych - G.cv) * Math.min(1, dt * 1.4); G.lx += (vx * 0.7 - G.lx) * Math.min(1, dt * 2.2); G.ly += (vy * 0.7 - G.ly) * Math.min(1, dt * 2.2);
        G.otres = Math.max(0, G.otres - dt * 3);
        const [ix, iy] = toImg(a.x + G.lx, a.y + G.ly, a.z), ot = G.otres * 6 / cam.mpp * 0.2, m = mobil();
        // šířka záběru v metrech: na počítači v klidu 100 m, v plné rychlosti 160 m. Na mobilu 33 až 68 m (na šířku 45 až 80 m) přes kratší stranu displeje
        // (při širším záběru je vůz moc malý): telefon na šířku tak vidí stejně daleko nahoru a dolů jako telefon na výšku do stran
        const lezi = okno[0] > okno[1];                    // telefon na šířku: o třetinu dál, s 33 m na výšku se v pomalé jízdě špatně řídilo
        const zaber = m ? ((lezi ? 45 : 33) + G.cv * 0.7) * okno[0] / Math.min(okno[0], okno[1]) : 100 + G.cv * 1.3;
        api.panTo(ix + (Math.random() - 0.5) * ot, iy + (Math.random() - 0.5) * ot, cam.w * cam.mpp / zaber, false);
        pristroje(a, rych, dt);
      }
      function pristroje(a, rych, dt) {
        txt(H.kmh, String(Math.round(rych * 3.6))); txt(H.st, a.st < 0 ? 'R' : rych < 0.3 && G.rezim !== 'jizda' && G.rezim !== 'volno' ? 'N' : String(a.st || 1));
        const ot = Math.round(270 * Math.max(0.04, Math.min(1, a.n))), uhel = Math.round((-135 + 270 * Math.min(1, rych * 3.6 / 200)) * 2) / 2;
        if (ot !== G.bOt) { G.bOt = ot; H.ot.setAttribute('stroke-dasharray', `${ot} 360`); H.ot.classList.toggle('cervene', a.n > 0.9); }
        if (uhel !== G.bUhel) { G.bUhel = uhel; H.rucka.setAttribute('transform', `rotate(${uhel} 100 100)`); }
        H.info.classList.toggle('varuj', G.rezim === 'jizda' && G.mimoT > MIMO);
        H.reset.classList.toggle('blika', G.rezim === 'jizda' && (G.mimoT > MIMO || G.stojiT > 2));   // tlačítko Na trať bliká, když je ho potřeba (mimo trať, zaseknutý vůz)
        if (G.hlaskaT > 0) { G.hlaskaT -= dt; txt(H.info, G.hlaska); } else if (G.rezim !== 'volno') txt(H.info, ''); else txt(H.info, 'Volná jízda · ' + (a.povrch.snih ? 'sníh' : a.povrch.typ === 'sotolina' ? 'šotolina' : a.povrch.typ === 'trava' ? 'tráva' : a.povrch.typ === 'dlazba' ? 'dlažba' : 'asfalt'));
        if (!G.Tr) return;
        // přístroje se přepisují jen při změně: čas 20× za vteřinu, průběh po tisícinách trati (každý zápis je pro prohlížeč nové rozvržení a kreslení)
        const c20 = Math.floor(G.t * 20), pr = (G.s / G.Tr.L).toFixed(3);
        if (c20 !== G.bCas) { G.bCas = c20; txt(H.cas, cas(G.t)); }
        if (pr !== G.bPr) { G.bPr = pr; H.prubeh.style.transform = `scaleX(${pr})`; }
        if (G.duch && G.dSs) {                                    // soupeř: značka v průběhu trati a odstup v místě, kde hráč právě je
          const du = `${(100 * Math.min(1, G.dSs[Math.min(G.dSs.length - 1, Math.max(0, Math.floor(G.t * 10) - 1))] / G.Tr.L)).toFixed(1)}%`;
          if (du !== G.bDu) { G.bDu = du; H.duch.style.left = du; } H.duch.hidden = false;
          const [o, j] = G.rezim === 'jizda' ? T.odstup(G.dSs, G.s, G.t, G.dJ) : [null, G.dJ]; G.dJ = j;
          const tr = o === null ? '' : o > 0 ? 'plus' : 'minus'; if (H.odstup.className !== tr) H.odstup.className = tr;
          txt(H.odstup, o === null ? '' : `${o > 0 ? '+' : '−'}${Math.abs(o).toFixed(1).replace('.', ',')}`);
        } else { H.duch.hidden = true; txt(H.odstup, ''); }
        // rozpis: nejbližší dvě zatáčky před vozem; posledních 300 m místo druhé zatáčky vzdálenost do cíle
        const R_ = G.Tr.rozpis; let i = G.rI || 0; while (i < R_.length && R_[i].s1 < G.s) i++; G.rI = i;
        const doCile = G.Tr.L - G.s < 300 ? Math.max(0, Math.round((G.Tr.L - G.s) / 10) * 10) : -1, klic = `${i}|${R_[i] ? Math.round((R_[i].s - G.s) / 10) : ''}|${doCile}`;
        if (klic !== G.rKlic) {
          G.rKlic = klic; H.rozpis.replaceChildren();
          for (const q of R_.slice(i, i + (doCile < 0 ? 2 : 1))) {
            const d = Math.max(0, Math.round((q.s - G.s) / 10) * 10), e = el('span', `ral-zat st${q.st}${q === R_[i] && d < 40 ? ' ted' : ''}`), sipka = el('i', '', q.smer === 'L' ? '↰' : '↱');
            sipka.style.transform = `rotate(${q.uh}deg)`;
            e.append(sipka, el('b', '', q.vlasenka ? 'vracák' : String(q.st)), el('u', '', d > 0 ? `${d} m` : (q.dlouha ? 'dlouhá' : 'teď')));
            H.rozpis.appendChild(e);
          }
          if (doCile >= 0) { const e = el('span', 'ral-zat cil'); e.append(el('i', '', '🏁'), el('b', '', 'cíl'), el('u', '', `${doCile} m`)); H.rozpis.appendChild(e); }
        }
      }
      function tik(now) {
        if (!G.auto) return;
        const dt = Math.min(0.05, Math.max(0, (now - G.last) / 1000)); G.last = now;
        G.maxCast = mobil() ? 110 : 260;
        krokHry(dt);
        if (!G.auto) return;
        api.redraw(); G.raf = requestAnimationFrame(tik);
      }

      // ---------- kreslení do mapy ----------
      function vuz(ctx, v, q, duch) {                             // q: { x, y, z, hd, d, roll, pitch, brzdi }
        const g = duch ? DG : CG, c = duch ? CD : CV;
        // kresba vozu bod po bodu je drahá: nová jen když se vůz znatelně pootočil nebo naklonil (krok 1,4° dělá na přídi méně než jeden bod kresby)
        const o = { hd: Math.round(q.hd * 40) / 40, d: Math.round((q.d || 0) * 20) / 20, roll: Math.round((q.roll || 0) * 50) / 50, pitch: Math.round((q.pitch || 0) * 50) / 50, brzdi: !!q.brzdi, noc: v.night > 0.45 };
        const klic = `${o.hd}|${o.d}|${o.roll}|${o.pitch}|${o.brzdi}|${o.noc}`;
        if (g.klic !== klic) { g.klic = klic; A.kresli(g, cam, { ...o, barvy: duch ? A.DUCH : null }); }
        const b = toImg(q.x, q.y, q.z), k = 1 / (A.PXM * cam.mpp), ix = b[0] - A.CX * k, iy = b[1] - A.CY * k, iw = A.VEL * k;
        if (duch) { ctx.globalAlpha = 0.5; api.drawBehind(c, ix, iy, iw, iw, q.x, q.y, q.z, v); ctx.globalAlpha = 1; return; }
        ctx.globalAlpha = G.zakr === 1 ? 0.85 : 0.3; ctx.drawImage(c, Math.round(v.ox + ix * v.sx), Math.round(v.oy + iy * v.sx), Math.round(iw * v.sx), Math.round(iw * v.sx)); ctx.globalAlpha = 1;   // za domem prosvítá, za stromy je vidět skoro celý (jede po silnici nakreslené přes koruny)
        api.drawBehind(c, ix, iy, iw, iw, q.x, q.y, q.z, v);
      }
      const PISMO = getComputedStyle(document.body).fontFamily || 'sans-serif';
      // trať před vozem a brány. Na viditelné silnici plná čára; za domem čára přerušovaná a okraje silnice (ať je poznat, kudy ulice vede);
      // za stromy celá silnice nakreslená přes koruny (dlaždice mají stromy napevno, vykácet je bez nového renderu nejde)
      const CESTA = { asfalt: [56, 60, 68], ulice: [88, 88, 94], dlazba: [150, 142, 128], sotolina: [146, 128, 98], snih: [226, 232, 240] };   // barvy cest z dlaždic (hlavní silnice jsou tmavší než ulice)
      function kresliTrat(ctx, v, Tr, od, po) {
        const { sx, ox, oy } = v, m = sx / cam.mpp, ted = performance.now(), n = Tr.im.length;
        if (!Tr.skr) { Tr.skr = new Uint8Array(n); Tr.skrT = new Float64Array(n).fill(-1e9); }
        // čím je bod trati zakrytý: zjišťuje se nejvýš jednou za 0,7 s (domy a stromy se donačítají během jízdy), body se střídají, ať to nepadne na jeden snímek
        const skr = (i) => { if (ted - Tr.skrT[i] > 700) { Tr.skrT[i] = ted + (i % 9) * 35; const w = Tr.w[i]; Tr.skr[i] = api.zakryto(w[0], w[1], Tr.zs[i] + 0.3); } return Tr.skr[i]; };
        let i0 = 0; while (i0 < n - 2 && Tr.len[i0 + 1] < od) i0++;
        let i1 = i0 + 1; while (i1 < n - 1 && Tr.len[i1] <= po) i1++;
        // jen co je v záběru (a 30 m za okrajem kvůli mezerám mezi korunami): silnice za vozem zůstane, dokud neodjede z obrazu, a mimo obraz se nic nezjišťuje
        const kraj = 30 * m, vid = (i) => { const p = Tr.im[i], x = ox + p[0] * sx, y = oy + p[1] * sx; return x > -kraj && x < v.cw + kraj && y > -kraj && y < v.ch + kraj; };
        while (i0 < i1 - 1 && !vid(i0)) i0++;
        while (i1 > i0 + 1 && !vid(i1)) i1--;
        for (let i = i0; i <= i1; i++) skr(i);
        // mezera mezi korunami (do 25 m na obě strany jsou stromy) se bere jako za stromy, ať plocha silnice není rozsekaná
        const K = Tr.skr, D = new Uint8Array(i1 - i0 + 1), druh = (i) => D[i - i0];
        for (let i = i0, s = -1e9; i <= i1; i++) { if (K[i] === 1) s = Tr.len[i]; D[i - i0] = K[i] || (Tr.len[i] - s < 25 ? 1 : 0); }
        for (let i = i1, s = 1e9; i >= i0; i--) { if (K[i] === 1) s = Tr.len[i]; else if (!K[i] && s - Tr.len[i] >= 25) D[i - i0] = 0; }
        const X = (p) => ox + p[0] * sx, Y = (p) => oy + p[1] * sx, tma = 1 - 0.55 * v.night;
        const useky = []; for (let i = i0, a = i0, d = druh(i0); i <= i1; i++) { const e = i < i1 ? druh(i + 1) : -1; if (e !== d) { useky.push([a, Math.min(i + 1, i1), d]); a = i + 1; d = e; } }
        const cara = (P, a, b) => { ctx.moveTo(X(P[a]), Y(P[a])); for (let i = a + 1; i <= b; i++) ctx.lineTo(X(P[i]), Y(P[i])); };
        ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
        for (const [a, b, d] of useky) {                          // za stromy: plocha silnice
          if (d !== 1) continue;
          const c = CESTA[v.snowy ? 'snih' : Tr.pov[a]];
          ctx.fillStyle = `rgba(${c.map((q) => Math.round(q * tma)).join(',')},.82)`; ctx.beginPath(); cara(Tr.imL, a, b); for (let i = b; i >= a; i--) ctx.lineTo(X(Tr.imP[i]), Y(Tr.imP[i])); ctx.closePath(); ctx.fill();
        }
        ctx.beginPath(); for (const [a, b, d] of useky) if (d) { cara(Tr.imL, a, b); cara(Tr.imP, a, b); }       // okraje silnice za stromy a za domy
        ctx.lineWidth = Math.max(1.5, 0.22 * m); ctx.strokeStyle = 'rgba(244,240,228,.6)'; ctx.stroke();
        ctx.beginPath();
        for (const [a, b, d] of useky) {
          if (d !== 2) { cara(Tr.im, a, b); continue; }
          // za domem přerušovaně; čárky drží na místě podle vzdálenosti na trati (čárkování od vozu se s jízdou posouvalo a blikalo)
          for (let s0 = Math.floor(Tr.len[a] / 6) * 6, j = a; s0 < Tr.len[b]; s0 += 6) {
            const sA = Math.max(s0, Tr.len[a]), sB = Math.min(s0 + 3.2, Tr.len[b]); if (sB <= sA) continue;
            const naS = (s) => { const f = (s - Tr.len[j]) / ((Tr.len[j + 1] - Tr.len[j]) || 1), p = Tr.im[j], q = Tr.im[j + 1]; return [ox + (p[0] + (q[0] - p[0]) * f) * sx, oy + (p[1] + (q[1] - p[1]) * f) * sx]; };
            while (j < b - 1 && Tr.len[j + 1] < sA) j++;
            ctx.moveTo(...naS(sA)); while (j < b - 1 && Tr.len[j + 1] < sB) { j++; ctx.lineTo(X(Tr.im[j]), Y(Tr.im[j])); } ctx.lineTo(...naS(sB));
          }
        }
        ctx.lineWidth = Math.max(2, 0.55 * m); ctx.strokeStyle = 'rgba(242,198,109,.5)'; ctx.stroke();
        for (const b of Tr.brany) {
          if (b.s < od - 30 || b.s > po) continue;
          const P = (p) => [ox + p[0] * sx, oy + p[1] * sx], Aa = P(b.A), Bb = P(b.B), A2 = P(b.A2), B2 = P(b.B2), cil = b.text === 'CÍL', h = (cil ? 1.9 : 1.3) * m;
          const za = (k, vys) => skryty(b.w[k][0], b.w[k][1], b.z + vys);      // sloupek (v půli výšky) nebo transparent za domem
          const naU = (u, w) => [A2[0] + (B2[0] - A2[0]) * u, A2[1] + (B2[1] - A2[1]) * u + h * w];
          if (cil) {                                              // cílová čára na silnici a brána, která prosvítá i přes dům (cíl musí být vidět vždy)
            ctx.lineWidth = Math.max(3, 1.1 * m); ctx.strokeStyle = '#f2f2ee'; ctx.beginPath(); ctx.moveTo(...Aa); ctx.lineTo(...Bb); ctx.stroke();
            ctx.setLineDash([1.1 * m, 1.1 * m]); ctx.strokeStyle = '#17181d'; ctx.beginPath(); ctx.moveTo(...Aa); ctx.lineTo(...Bb); ctx.stroke(); ctx.setLineDash([]);
            if (za(2, 4.4)) ctx.globalAlpha = 0.6;
          }
          ctx.strokeStyle = '#23252b'; ctx.lineWidth = Math.max(2, 0.35 * m); ctx.beginPath(); if (cil || !za(0, 2.5)) { ctx.moveTo(...Aa); ctx.lineTo(...A2); } if (cil || !za(1, 2.5)) { ctx.moveTo(...Bb); ctx.lineTo(...B2); } ctx.stroke();
          if (!cil && za(2, 4.4)) continue;
          ctx.fillStyle = b.barva; ctx.beginPath(); ctx.moveTo(...A2); ctx.lineTo(...B2); ctx.lineTo(...naU(1, 1)); ctx.lineTo(...naU(0, 1)); ctx.closePath(); ctx.fill();
          if (cil) { const n = 12; for (let k = 0; k < n; k++) for (let r = 0; r < 2; r++) { ctx.fillStyle = (k + r) % 2 ? '#17181d' : '#f2f2ee'; ctx.beginPath(); ctx.moveTo(...naU(k / n, 0.62 + 0.19 * r)); ctx.lineTo(...naU((k + 1) / n, 0.62 + 0.19 * r)); ctx.lineTo(...naU((k + 1) / n, 0.81 + 0.19 * r)); ctx.lineTo(...naU(k / n, 0.81 + 0.19 * r)); ctx.fill(); } }
          if (sx > 0.25) { ctx.fillStyle = '#fff'; ctx.font = `700 ${Math.max(8, 0.62 * 1.3 * m)}px ${PISMO}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(b.text, ...naU(0.5, cil ? 0.31 : 0.5)); }
          ctx.globalAlpha = 1;
        }
      }
      function kresliStavbu(ctx, v) {                              // náhled rozestavěné trati: oranžová čára, body, zelený start
        const Pt = (x, y) => { const p = toImg(x, y, gz(x, y) + 0.5); return [v.ox + p[0] * v.sx, v.oy + p[1] * v.sx]; }, lap = lapStavby();
        if (lap.length > 1) { ctx.lineCap = 'round'; ctx.lineJoin = 'round'; for (const [c, w] of [['rgba(29,31,36,.75)', 9], ['#f08a24', 5]]) { ctx.strokeStyle = c; ctx.lineWidth = Math.max(w * 0.5, v.sx * w * 0.6); ctx.beginPath(); lap.forEach(([x, y], i) => { const [X, Y] = Pt(x, y); if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); }); ctx.stroke(); } }
        B.body.forEach((p, i) => { const [X, Y] = !i && B.kruh ? Pt(...B.kruh[0]) : Pt(p.x, p.y), r = Math.max(5, v.sx * 4);   // start okruhu tam, kde okruh opravdu začíná (z odbočky se posouvá na křižovatku)
           ctx.fillStyle = !i ? '#3f9a48' : i === B.body.length - 1 && !B.kruh ? '#f2f2ee' : '#f2c66d'; ctx.strokeStyle = '#1d1f24'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X, Y, r, 0, 7); ctx.fill(); ctx.stroke(); });
      }
      const unFrame = api.onFrame((ctx, v) => {
        if (B.on && !B.nahled) return kresliStavbu(ctx, v);
        const a = G.auto;
        if (!a) {                                                 // otevřené okno: celá trať na mapě, start zeleně, cíl šachovnicí
          const Tr = G.nahled; if (!Tr || !(dlg.open || B.nahled)) return;
          const P = (i) => [v.ox + Tr.im[i][0] * v.sx, v.oy + Tr.im[i][1] * v.sx];
          ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          for (const [c, w] of [['rgba(20,22,28,.85)', 7], ['#f2a13a', 4]]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); for (let i = 0; i < Tr.lapPts; i++) { const p = P(i); if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); } ctx.stroke(); }
          for (const [i, c] of [[Tr.lapPts - 1, '#f2f2ee'], [0, '#3f9a48']]) { const p = P(i); ctx.fillStyle = c; ctx.strokeStyle = '#14161c'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p[0], p[1], 7, 0, 7); ctx.fill(); ctx.stroke(); }
          return;
        }
        const { sx, ox, oy } = v, m = sx / cam.mpp, Scr = (x, y, z) => { const p = toImg(x, y, z); return [ox + p[0] * sx, oy + p[1] * sx]; };
        if (G.Tr) kresliTrat(ctx, v, G.Tr, G.s - 200, G.s + 300);
        if (G.Tr && G.rezim === 'jizda' && G.mimoT > MIMO) {      // mimo trať: blikající značka v místě, kde se postup zastavil, a čára k ní od vozu
          const q = T.bod(G.Tr, G.s), Z = Scr(q.x, q.y, zTrati(G.Tr, G.s) + 0.3), V = Scr(a.x, a.y, a.z + 0.3), r = (2.2 + 0.9 * Math.sin(v.now / 140)) * m;
          ctx.lineCap = 'butt'; ctx.setLineDash([1.6 * m, 1.6 * m]); ctx.lineWidth = Math.max(2, 0.4 * m); ctx.strokeStyle = 'rgba(255,106,74,.85)'; ctx.beginPath(); ctx.moveTo(...V); ctx.lineTo(...Z); ctx.stroke(); ctx.setLineDash([]);
          ctx.lineWidth = Math.max(3, 0.6 * m); ctx.strokeStyle = '#ff6a4a'; ctx.fillStyle = 'rgba(255,106,74,.3)'; ctx.beginPath(); ctx.arc(Z[0], Z[1], r, 0, 7); ctx.fill(); ctx.stroke();
        }
        // stopy pneumatik
        ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(1, 0.26 * A.K * m);
        const x0 = -ox / sx, y0 = -oy / sx, x1 = (v.cw - ox) / sx, y1 = (v.ch - oy) / sx;
        for (const st of G.stopy) { if (st.p.length < 4 || st.bb[0] > x1 || st.bb[2] < x0 || st.bb[1] > y1 || st.bb[3] < y0) continue; ctx.strokeStyle = st.b; ctx.beginPath(); for (let i = 0; i < st.p.length; i += 2) { if (i) ctx.lineTo(ox + st.p[i] * sx, oy + st.p[i + 1] * sx); else ctx.moveTo(ox + st.p[i] * sx, oy + st.p[i + 1] * sx); } ctx.stroke(); }
        // přízrak soupeře; první vzorek stopy je z času 0,1 s (start v ní není), do té doby stojí na startu pod vozem
        if (G.duch && G.rezim === 'jizda') { const k = G.dSt, f = G.t * 10 - 1, i = Math.floor(f); if (i >= 0 && i < k.length - 1) { const p = k[i], q = k[i + 1], u = f - i; let dh = q[2] - p[2]; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); const x = p[0] + (q[0] - p[0]) * u, y = p[1] + (q[1] - p[1]) * u, z = PLD.zem(x, y), [gx, gy] = Scr(x, y, z), kraj = 6 * m; if (Math.hypot(x - a.x, y - a.y) > 4 && gx > -kraj && gx < v.cw + kraj && gy > -kraj && gy < v.ch + kraj) vuz(ctx, v, { x, y, z, hd: p[2] + dh * u }, true); } }   // mimo obraz se nekreslí
        // stín vozu (při skoku zůstane na zemi)
        const ch = Math.cos(a.hd), sh = Math.sin(a.hd), zg = Math.min(a.z, zem(a.x, a.y)), K = A.K;
        ctx.fillStyle = 'rgba(12,14,20,.3)'; ctx.beginPath();
        [[2.1, 0.95], [2.1, -0.95], [-2.1, -0.95], [-2.1, 0.95]].forEach(([s, t], i) => { const p = Scr(a.x + (s * ch - t * sh) * K + 0.5, a.y + (s * sh + t * ch) * K - 0.35, zg + 0.03); if (i) ctx.lineTo(...p); else ctx.moveTo(...p); }); ctx.closePath(); ctx.fill();
        // světla v noci: kužel před vozem
        if (v.night > 0.3) { const n = Math.min(1, (v.night - 0.3) / 0.4), P = (s, t) => Scr(a.x + s * ch - t * sh, a.y + s * sh + t * ch, a.z + 0.4); ctx.fillStyle = `rgba(255,236,170,${(0.26 * n).toFixed(2)})`; ctx.beginPath(); ctx.moveTo(...P(2.4, 0.8)); ctx.lineTo(...P(30, 9)); ctx.lineTo(...P(34, 0)); ctx.lineTo(...P(30, -9)); ctx.lineTo(...P(2.4, -0.8)); ctx.closePath(); ctx.fill(); }
        const cast = (pred) => { for (const p of G.cast) { if (p.nad !== pred) continue; const [X, Y] = Scr(p.x, p.y, p.z), q = Math.max(1, Math.round(p.vel * (0.6 + 0.8 * p.t / p.zivot) * m)); ctx.globalAlpha = Math.min(1, 1.5 * (1 - p.t / p.zivot)) * (pred ? 1 : 0.75); ctx.fillStyle = p.barva; ctx.fillRect(Math.round(X - q / 2), Math.round(Y - q / 2), q, q); } ctx.globalAlpha = 1; };
        cast(false);
        const hrb = a.povrch.typ === 'asfalt' && !a.povrch.snih ? 0 : Math.sin(v.now / 38) * 0.015 * Math.min(1, Math.hypot(a.u, a.v) / 15);   // na nerovném povrchu se vůz chvěje
        vuz(ctx, v, { x: a.x, y: a.y, z: a.z + hrb, hd: a.hd, d: a.d, roll: Math.max(-0.15, Math.min(0.15, a.ay * 0.011)), pitch: Math.max(-0.09, Math.min(0.09, -a.ax * 0.006)) + (a.vzduch > 0 ? -0.05 : 0), brzdi: a.brzdi }, false);
        cast(true);                                               // jiskry přes vůz
        if (a.brzdi && v.night > 0.3) { ctx.fillStyle = 'rgba(255,60,40,.35)'; for (const t of [0.6, -0.6]) { const [X, Y] = Scr(a.x - 2.2 * K * ch - t * K * sh, a.y - 2.2 * K * sh + t * K * ch, a.z + 0.75 * K); ctx.fillRect(X - 1.2 * m, Y - 0.8 * m, 2.4 * m, 1.6 * m); } }
      }, { layer: 'world', priority: 5 });

      // ---------- události ----------
      const KLAV = { ArrowUp: 'plyn', KeyW: 'plyn', ArrowDown: 'brzda', KeyS: 'brzda', ArrowLeft: 'vlevo', KeyA: 'vlevo', ArrowRight: 'vpravo', KeyD: 'vpravo', Space: 'rucni' };
      const vstup = (e) => !!(e.target && e.target.closest && e.target.closest('input, textarea, select, [contenteditable]'));
      function kd(e) {
        if (!G.auto || vstup(e)) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return konec(false); }
        if (e.code === 'KeyM') { e.preventDefault(); if (!e.repeat) zvukTl(Zv.prepni()); return; }
        if (e.code === 'KeyR') { e.preventDefault(); if (!e.repeat) zpetNaTrat(true); return; }
        if (e.code === 'Enter' && G.Tr) { e.preventDefault(); return start(false); }
        const k = KLAV[e.code]; if (!k) return;
        G.K[k] = 1; e.preventDefault(); e.stopPropagation();        // šipky by jinak posouvaly mapu
      }
      function ku(e) { const k = KLAV[e.code]; if (k) { G.K[k] = 0; if (G.auto) { e.preventDefault(); e.stopPropagation(); } } }
      const kdStavba = (e) => { if (!B.on || nap.open) return; if (e.key === 'Escape') { e.preventDefault(); konecStavby(); otevri(); } else if (e.key === 'Backspace' && !B.misto && !B.nahled) { e.preventDefault(); E_('zpet').click(); } };
      addEventListener('keydown', kdStavba, true);
      btn.addEventListener('click', () => { if (!B.on) otevri(); });
      $('zavrit').addEventListener('click', () => dlg.close());
      $('start').addEventListener('click', () => start(false));
      $('volno').addEventListener('click', () => stavet('misto'));
      $('stavet').addEventListener('click', () => stavet('stavba'));
      $('nahled').addEventListener('click', () => { if (vybrana && vybrana.Tr) stavet('nahled'); });
      H.konec.addEventListener('click', () => konec(false));
      H.reset.addEventListener('click', () => { zpetNaTrat(true); H.reset.blur(); });
      const zvukTl = (on) => { H.zvuk.classList.toggle('vyp', !on); H.zvuk.setAttribute('aria-pressed', String(on)); };
      zvukTl(Zv.zapnuty()); H.zvuk.addEventListener('click', () => { zvukTl(Zv.prepni()); H.zvuk.blur(); });
      const skryto = () => { if (G.auto) Zv.pauza(document.hidden); };          // schovaná záložka: hra stojí, motor nesmí hučet dál
      document.addEventListener('visibilitychange', skryto);
      $('zapis').addEventListener('submit', async (e) => {
        e.preventDefault(); const P = G.posledni, jmeno = $('jmeno').value.trim(); if (!P) return;
        if (klic(jmeno).length < 2) { $('zapisInfo').textContent = 'Napište jméno (aspoň 2 písmena nebo číslice).'; return; }
        pis(LSJ, jmeno); $('zapsat').disabled = true; $('zapisInfo').textContent = 'Zapisuji…';
        let j = null; try { const r = await fetch(`${SERVER}/zapis`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ trat: P.d.id, delka: Math.round(P.d.Tr.L), jmeno, t: P.z.t, mezi: P.z.s, stopa: P.stopa }) }); j = await r.json(); } catch {}
        if (!j || !j.ok) { $('zapsat').disabled = false; $('zapisInfo').textContent = (j && j.err) || 'Zápis se nepovedl, server není dostupný.'; return; }
        P.d.top = j; P.d.topCas = Date.now(); G.posledni = null; $('zapis').hidden = true;
        $('vysl').textContent = j.zlepseni ? `Zapsáno: ${j.jmeno}, ${cas(j.nej)}, ${j.poradi}. místo.` : `V tabulce zůstává váš lepší čas ${cas(j.nej)} (${j.poradi}. místo).`;
        if (vybrana === P.d) detail(P.d);
      });

      const m = /(?:^|[#-])rallye=([0-9a-z.-]+)/i.exec(location.hash.split('@')[0]) || /^()([0-9a-z-]+)$/i.exec(new URLSearchParams(location.search).get('trat') || '');   // #rallye=<kód> nebo ?trat=<id připravené trati>
      (m ? zOdkazu(m[1] || m[2]) : Promise.resolve(false)).then(() => otevri());
      globalThis.__rallye.hra = { G, S, B, ENV, ukazTrat, hotovaTrat, start, konec, vyber, otevri, TRATE, pripravTrat, zpetNaTrat, povrchXY, pevne, nactiTop };   // pro testy (tests/test_stranka.mjs) a ladění
      uklid = [() => { if (G.auto) konec(false); }, () => document.removeEventListener('visibilitychange', skryto), () => removeEventListener('keydown', kdStavba, true), () => removeEventListener('resize', zmenaOkna), unFrame, unClick, () => { btn.remove(); dlg.remove(); hud.remove(); ed.remove(); nap.remove(); document.body.classList.remove('ral-stavi', 'ral-jede'); }];
    },
    onDestroy() { for (const f of uklid) try { f(); } catch {} uklid = []; },
  });
})();
