  // ---------- anonymní souhrnná statistika ("statistika": true v mesto.json) ----------
  // Prohlížeč jen sčítá (bez cookies, bez ID) a součty pošle při odchodu (a po každé půlhodině) na /api/stat. #heat=30 = heatmapa pro správce.
  $('statNote').hidden = !{{STATISTIKA}};
  var STAT = { d: {}, act: Date.now(), sec: 0, bucket: null, off: !{{STATISTIKA}} || /heat/.test(location.hash) || navigator.webdriver };
  function st(t, k, n = 1) { if (!STAT || STAT.off || !k) return; const o = STAT.d[t] || (STAT.d[t] = {}); k = String(k).slice(0, 80); o[k] = (o[k] || 0) + n; }
  const statHour = (date) => String(Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Prague' }).format(date)));
  const statActionKey = (b) => b.dataset.s || b.dataset.w || (b.dataset.wip !== undefined ? `wip:${b.dataset.wip}` : '') || b.id || b.getAttribute('aria-label') || b.title || b.textContent.trim();
  const STAT_ACTIONS = {
    help: 'napoveda_a_o_projektu', menu: 'menu', qClear: 'vymazat_hledani', fold: 'zasunout_panel',
    zin: 'priblizit', zout: 'oddalit', home: HOME_VIEW && !HOME_ALL ? 'vychozi_pohled' : 'cela_mapa',
    share: 'sdilet_tento_pohled', mShare: 'sdilet_tento_pohled', mTime: 'denni_doba',
    realTime: 'podle_skutecneho_casu', realWeather: 'podle_skutecneho_pocasi',
    'l-labels': 'popisky', 'l-traffic': 'doprava', 'l-people': 'lide', 'l-pluhy': 'sypace_rsd_zive',
    'l-smoke': 'kour_z_nbsp_kominu', 'l-xmas': 'vanocni_vyzdoba', 'l-hover': 'zvyraznit_budovy',
    followStop: 'prestat_sledovat', cardClose: 'zavrit', helpClose: 'zavrit', plochaClose: 'zavrit',
    plochaBtn: 'pridat_na_plochu', plochaGo: 'pridat_na_plochu_2', repSubmit: 'odeslat',
    'wip:0': 'hotovo', 'wip:1': 'vc_rozpracovaneho',
  };
  function statLabel(t, k) {
    // Staré hledání bez značky může obsahovat vlastní název, nepřekládat jako druh.
    if (t === 's') {
      if (k.startsWith('name:')) return k.slice(5);
      if (k.startsWith('kind:')) { const kind = k.slice(5); return Object.hasOwn(I18N.search, kind) ? I18N.search[kind] : kind; }
      return k;
    }
    if (t === 'a' && Object.hasOwn(STAT_ACTIONS, k)) {
      const key = STAT_ACTIONS[k];
      return (I18N.html[key] || translateUI(key)).replace(/&nbsp;/g, '\u00a0');
    }
    const labels = { spring: 'jaro', summer: 'leto', autumn: 'podzim', winter: 'zima', clear: 'jasno', rain: 'dest', snow: 'snih', fog: 'mlha', 'přes 10 min': 'pres_10_min' };
    return (t === 'a' || t === 'd') && Object.hasOwn(labels, k) ? translateUI(labels[k]) : k;
  }
  if (!STAT.off) {
    st('n', isMobile() ? 'mobil' : 'počítač');
    st('h', statHour(new Date()));
    try { const r = document.referrer && new URL(document.referrer).hostname; if (r && r !== location.hostname) st('r', r.replace(/^www\./, '')); } catch {}
    for (const ev of ['pointerdown', 'keydown', 'wheel']) addEventListener(ev, () => { STAT.act = Date.now(); }, { capture: true, passive: true });
    // Ovládání podle stálých ID; popisy se překládají až v souhrnu.
    addEventListener('click', (e) => {
      const b = e.target.closest?.('button, [role=button], input[type=checkbox]');
      if (!b || b.closest('#places, #results')) return;      // místa a hledání se počítají zvlášť
      st('a', statActionKey(b));
    }, { capture: true, passive: true });
    const BUCKETS = [[30, '0–30 s'], [120, '30 s–2 min'], [600, '2–10 min'], [Infinity, 'přes 10 min']];
    const flush = () => {
      const b = BUCKETS.find(([s]) => STAT.sec < s)[1];
      if (b !== STAT.bucket) { if (STAT.bucket) st('d', STAT.bucket, -1); st('d', b); STAT.bucket = b; }   // délka návštěvy: odeslaná skupina se přesune (přes půlnoc UTC může −1 a +1 padnout do různých dnů)
      if (!Object.keys(STAT.d).length) return;
      const out = {};
      for (const [t, o] of Object.entries(STAT.d)) out[t] = Object.fromEntries(Object.entries(o).filter(([, n]) => n).sort((a, c) => c[1] - a[1]).slice(0, t === 'v' || t === 'k' ? 120 : 30));
      if (navigator.sendBeacon('api/stat', JSON.stringify(out))) STAT.d = {};
    };
    setInterval(() => {
      if (document.hidden || Date.now() - STAT.act > 60000) return;     // minuta bez pohybu se nepočítá
      STAT.sec++; st('c', isMobile() ? 'mobil' : 'počítač');
      const vb = viewer.viewport.getBounds(true);
      if (vb.width * W * UM <= 2500) st('v', `${Math.floor((vb.x + vb.width / 2) * W / 500)}_${Math.floor((vb.y + vb.height / 2) * W / 500)}`);
    }, 1000);
    // kliknutí do mapy po 20 m (100 px vrstvy), pro heatmapu klikání
    viewer.addHandler('canvas-click', (e) => { if (!e.quick) return; const q = viewer.viewport.viewerElementToViewportCoordinates(e.position); st('k', `${Math.floor(q.x * W / 100)}_${Math.floor(q.y * W / 100)}`); });
    setInterval(flush, 30 * 60 * 1000);
    addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
    addEventListener('pagehide', flush);
  }
  // správce: #heat=30 (dní, 0 = vše) přihlásí heslem z /api/stat a ukáže heatmapu prohlížených míst a nejčastější položky
  const heatDni = {{STATISTIKA}} ? (location.hash.match(/heat=(\d+)/) || [])[1] : undefined;
  // #heat připsaný do adresy otevřené mapy stránku nenačte znovu, tak ji načíst
  if ({{STATISTIKA}}) addEventListener('hashchange', () => { if (heatDni === undefined && /heat=\d+/.test(location.hash)) location.reload(); });
  if (heatDni !== undefined) fetch(`api/stat?dni=${heatDni}`, { cache: 'no-store' }).then((r) => r.ok ? r.json() : Promise.reject(r.status)).then((S) => {
    const cv = document.createElement('canvas'); cv.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:5';
    $('osd').append(cv);
    // klasická heatmapa: body jako rozmazané skvrny do průhlednosti, pak obarvení podle hustoty (modrá → zelená → žlutá → červená)
    const VRSTVY = { k: [translateUI('kliky_do_mapy'), 100], v: [translateUI('kam_se_divaji'), 500] };
    let vrstva = Object.keys(S.sum.k || {}).length ? 'k' : 'v';   // '' = heatmapa vypnutá
    const pal = (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 1; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 256, 0);
      [[0.2, '#00f'], [0.45, '#0ff'], [0.6, '#0f0'], [0.8, '#ff0'], [1, '#f00']].forEach(([o, b]) => gr.addColorStop(o, b)); g.fillStyle = gr; g.fillRect(0, 0, 256, 1); return g.getImageData(0, 0, 256, 1).data; })();
    const draw = () => {
      if (!vrstva) return;
      const [, cell] = VRSTVY[vrstva], B = Object.entries(S.sum[vrstva] || {}).map(([k, n]) => [...k.split('_').map(Number), n]), max = Math.max(1, ...B.map((c) => c[2]));
      cv.width = cv.clientWidth; cv.height = cv.clientHeight; const g = cv.getContext('2d');
      const px = (x, y) => viewer.viewport.pixelFromPoint(new OpenSeadragon.Point(x * cell / W, y * cell / W), true);
      const r = Math.max(14, (px(1, 0).x - px(0, 0).x) * 1.2);
      for (const [cx, cy, n] of B) {
        const c = px(cx + 0.5, cy + 0.5); if (c.x < -r || c.y < -r || c.x > cv.width + r || c.y > cv.height + r) continue;
        const gr = g.createRadialGradient(c.x, c.y, 0, c.x, c.y, r); gr.addColorStop(0, `rgba(0,0,0,${0.15 + 0.85 * Math.sqrt(n / max)})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.fillRect(c.x - r, c.y - r, 2 * r, 2 * r);
      }
      if (!cv.width || !cv.height) return;
      const im = g.getImageData(0, 0, cv.width, cv.height), d = im.data;
      for (let i = 3; i < d.length; i += 4) { const a = d[i]; if (!a) continue; const o = a * 4; d[i - 3] = pal[o]; d[i - 2] = pal[o + 1]; d[i - 1] = pal[o + 2]; d[i] = Math.min(220, 60 + a); }
      g.putImageData(im, 0, 0);
    };
    viewer.addHandler('update-viewport', draw); draw();
    // panel správce: období, přepínač heatmapy, souhrnná čísla a pruhové žebříčky
    const E = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const soucet = (o) => Object.values(o || {}).reduce((x, n) => x + n, 0);
    const box = E('section', 'heat-box'), hlava = E('div', 'heat-hlava'), telo = E('div', 'heat-telo');
    const sbal = E('button', 'heat-sbal', '▾'); sbal.type = 'button'; sbal.ariaLabel = translateUI('sbalit_statistiky');
    sbal.addEventListener('click', () => { telo.hidden = !telo.hidden; sbal.textContent = telo.hidden ? '▸' : '▾'; });
    hlava.append(E('h2', '', translateUI('statistiky')), sbal);
    const prepinac = (popis, volby, akt, f) => {
      const r = E('div', 'heat-prep'); r.append(E('span', '', popis));
      for (const [k, t] of volby) { const b = E('button', k === akt ? 'on' : '', t); b.type = 'button'; b.addEventListener('click', () => { r.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); f(k); }); r.append(b); }
      return r;
    };
    const obdobi = prepinac(translateUI('obdobi'), [['7', translateUI('7_dni')], ['30', translateUI('30_dni')], ['0', translateUI('vse')]], String(+heatDni), (k) => { location.hash = location.hash.replace(/heat=\d+/, `heat=${k}`); location.reload(); });
    const heat = prepinac(translateUI('heatmapa'), [['k', translateUI('kliky_value0', {value0: soucet(S.sum.k)})], ['v', translateUI('pohled')], ['', translateUI('vypnout')]], vrstva, (k) => { vrstva = k; cv.hidden = !k; if (k) draw(); });
    const mob = (S.sum.n || {}).mobil || 0, sec = soucet(S.sum.c), dlazdice = (cislo, popis) => { const d = E('div', 'heat-kpi'); d.append(E('b', '', cislo), E('span', '', popis)); return d; };
    const kpi = E('div', 'heat-kpis');
    kpi.append(dlazdice(S.navstev, translateUI('navstev')), dlazdice(S.navstev ? `${Math.round(sec / S.navstev / 6) / 10} min`.replace('.', ',') : '–', translateUI('prumerne_aktivne')), dlazdice(S.navstev ? `${Math.round(mob / S.navstev * 100)} %` : '–', translateUI('z_mobilu')));
    // hodiny jako sloupce 0–23
    const H = S.sum.h || {}, hmax = Math.max(1, ...Object.values(H)), hod = E('div', 'heat-hodiny');
    for (let i = 0; i < 24; i++) { const s = E('i'); s.style.height = `${Math.round((H[i] || 0) / hmax * 100)}%`; s.title = `${i}:00 – ${H[i] || 0}×`; hod.append(s); }
    const NAZ = { a: translateUI('ovladani'), b: translateUI('budovy_a_mista'), s: translateUI('hledani'), r: translateUI('odkud_prisli'), d: translateUI('delka_navstevy') };
    telo.append(obdobi, heat, kpi, E('h3', '', translateUI('kdy_chodi_hodina')), hod);
    for (const [t, nz] of Object.entries(NAZ)) {
      const top = Object.entries(S.sum[t] || {}).filter(([, n]) => n > 0).sort((x, y) => y[1] - x[1]).slice(0, 12);
      if (!top.length) continue;
      const det = E('details'), ul = E('ul', 'heat-pruhy'), m = top[0][1]; det.open = t === 'a' || t === 'b';
      det.append(E('summary', '', nz));
      for (const [k, n] of top) { const li = E('li'); li.style.setProperty('--w', `${n / m * 100}%`); li.append(E('span', '', statLabel(t, k)), E('b', '', n)); ul.append(li); }
      det.append(ul); telo.append(det);
    }
    if (isMobile()) sbal.click();
    box.append(hlava, telo); document.body.append(box);
  }).catch((e) => console.warn('statistika:', e));
