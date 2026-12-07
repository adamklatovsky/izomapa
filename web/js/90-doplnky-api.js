  let SWIM = {}, nSWIM = 0;                                             // oblečení chodce přepsané na plavky (drawPerson)
  window.Izomapa = {
    libs: pluginLibs,
    registerLib(id, api) { if (id) pluginLibs[id] = api; },
    getLib: (id) => pluginLibs[id] ?? null,
    getPluginData: (id) => OV.doplnky?.[id]?.data ?? null,
    getPluginConfig: (id) => OV.doplnky?.[id]?.config ?? {},
    registerPlugin(id, inst) {
      if (pluginRegistry[id]?.onDestroy) try { pluginRegistry[id].onDestroy(); } catch {}
      pluginRegistry[id] = inst || {};
      if (inst?.onInit) { if (ready) inst.onInit(window.Izomapa); else layersReady.then(() => inst.onInit(window.Izomapa)); }
    },
    onMapClick(fn, options = { priority: 0 }) {
      const entry = { fn, priority: options?.priority ?? 0 };
      pluginClicks.push(entry); pluginClicks.sort((a, b) => b.priority - a.priority);
      return () => { const i = pluginClicks.indexOf(entry); if (i >= 0) pluginClicks.splice(i, 1); };
    },
    onFrame(fn, options = {}) {
      if (typeof fn !== 'function') return () => {};
      const layer = options?.layer === 'world' || options?.layer === 'top' ? options.layer : 'sky';
      const entry = { fn, layer, priority: options?.priority ?? 0 };
      pluginFrames.push(entry); pluginFrames.sort((a, b) => b.priority - a.priority);
      return () => { const i = pluginFrames.indexOf(entry); if (i >= 0) pluginFrames.splice(i, 1); };
    },
    setClickCapture(en) { pluginCapture = Boolean(en); if (pluginCapture) state.hover = null; },   // doplněk si bere mapu: zvýrazněná budova pod myší zhasne hned
    setCursor(cur) { pluginCursor = cur || ''; $('osd').style.cursor = pluginCursor; },
    setPinsVisible(vis) { document.body.classList.toggle('plugins-hide-pins', !vis); },
    getPluginLayer(id) {
      let el = $('pluginLayers').querySelector(`[data-plugin="${id}"]`);
      if (!el) { el = document.createElement('div'); el.dataset.plugin = id; el.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;'; $('pluginLayers').appendChild(el); }
      return el;
    },
    getView() { const c = viewer.viewport.getCenter(true); return { x: c.x * W, y: c.y * W, zoom: viewer.viewport.getZoom(true) }; },
    getCam: () => ({ ...cam, w: W, h: Hh }),
    toImg: (x, y, h = 0) => toImg(x, y, h),
    imgToWorld: (ix, iy) => imgToWorld(ix, iy),
    gz: (x, y) => gz(x, y),
    occluded(x, y, z, r = 0, h = 0) {                                    // bod (nebo kvádr ±r m kolem x, y, výška z až z + h) celý za budovou, mostovkou nebo stromem
      const S = r ? [-r, 0, r] : [0], H = h ? [0, h / 2, h] : [0];
      for (const dx of S) for (const dy of S) for (const dz of H) if (!svetloSkryte(x + dx, y + dy, z + dz)) return false;
      return true;
    },
    drawOccluded: (img, ix, iy, iw, ih, x, y, z, view) => drawBehindTrees(img, ix, iy, iw, ih, x, y, z, view.sx, view.ox, view.oy),   // obrázek v pixelech mapy, ořízne ho, co je před bodem (x, y, z)
    // plocha ležící na terénu (stopa, skvrna) v pixelech mapy, oříznutá stromy a domy, které na ní stojí nebo před ní; bbox = [x0, y0, x1, y1]
    // plochy v m. Ořez je drahý: s plátnem out se výsledek nekreslí do mapy, ale uloží do něj (mezipaměť, ve snímku ho pak stačí vložit)
    drawGround(img, ix, iy, iw, ih, bbox, view, out) {
      const c = (v, d) => Math.floor(v / 16) + d;                        // buňky stromů +-2 (32 m) kolem plochy: korunu přes ni může mít i strom stojící vedle
      const cells = [c(bbox[0], -2), c(bbox[1], -2), c(bbox[2], 2), c(bbox[3], 2)];
      if (!out) return drawBehindTrees(img, ix, iy, iw, ih, 0, 0, 0, view.sx, view.ox, view.oy, cells);
      out.width = Math.round(iw * view.sx); out.height = Math.round(ih * view.sx);   // nastavení rozměru plátno i smaže
      drawBehindTrees(img, ix, iy, iw, ih, 0, 0, 0, view.sx, -ix * view.sx, -iy * view.sx, cells, out.getContext('2d'));
    },
    addTrees(list) {                                                     // stromy [x, y, z, výška, jehličnan, druh] (jako trees v datech čtverce) navíc pro occluded a drawOccluded
      for (const t of list || []) {
        const q = tgk(t[0], t[1]); if (!TG.has(q)) TG.set(q, []);
        const c = TG.get(q); if (!c.some((s) => s[0] === t[0] && s[1] === t[1])) c.push(t);   // strom u cesty už v datech čtverce je
      }
    },
    // postava jako chodci mapy (75-chodci.js: body po 10 cm, oblečení podle období) v bodě světa; i = číslo postavy (oblečení),
    // o = { kid, dx, dy: směr pohybu ve světě, frame: krok 0–3, season, swim: barva plavek, vesta: [vesta, kalhoty] (policista, dělník: oblečení podle období, vždy dlouhé kalhoty), dres: [triko, trenýrky] (sportovec) }. Zakrytí neřeší (occluded);
    // vrátí false, když je mapa moc oddálená a postava se nekreslí
    drawPerson(x, y, z, i, o, view) {
      const u = Math.abs(toImg(0, 0, 1)[1] - toImg(0, 0, 0)[1]) * 0.1 * view.sx;
      if (u < 0.3) return false;
      const season = o.season || state.season, kid = !!o.kid, key = season + (kid ? 'k' : '') + i + (o.swim ? 's' + o.swim : '') + (o.vesta ? 'v' + o.vesta : '') + (o.dres ? 'd' + o.dres : '');
      let f = outfitOf(season, i, kid);
      if ((o.swim || o.dres || o.vesta) && !SWIM[key] && ++nSWIM > 4000) { SWIM = {}; nSWIM = 1; }   // los dresů se mění po půlhodinách: strop jako PSPR
      if (o.swim) f = SWIM[key] || (SWIM[key] = { ...f, top: 'tank', topC: i % 2 ? o.swim : f.skin, bot: 'shorts', botC: o.swim, shoes: f.skin, bag: null, hat: null, scarf: null, gloves: null, glasses: false });
      if (o.vesta) f = SWIM[key] || (SWIM[key] = { ...f, top: ['tank', 'dress'].includes(f.top) ? 'tee' : f.top, topC: o.vesta[0], bot: 'trousers', botC: o.vesta[1], bag: null, glasses: false });
      if (o.dres) f = SWIM[key] || (SWIM[key] = { ...f, top: 'tee', topC: o.dres[0], bot: 'shorts', botC: o.dres[1], bag: null, hat: null, scarf: null, gloves: null });
      const ip = toImg(x, y, z), s1 = toImg(x + (o.dx || 0), y + (o.dy || 0), z), X = view.ox + ip[0] * view.sx, Y = view.oy + ip[1] * view.sx;
      ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(X - 2.5 * u, Y - 0.6 * u, 5 * u, Math.max(1, u));
      ctx.drawImage(personSprite(f, key, s1[1] < ip[1], s1[0] < ip[0], o.frame || 0, Math.min(4, Math.round(state.night * 5)), false), X - (PCX + 1.5) * u, Y - (PBASE + 2) * u, (PGW + 2) * u, (PGH + 2) * u);
      return true;
    },
    latLonToWorld: (lat, lon) => [(lon - cam.lon0) * cam.kx, (lat - cam.lat0) * cam.ky],
    worldToLatLon: (x, y) => { const [lon, lat] = lonlat(x, y); return [lat, lon]; },
    latLonToImg: (lat, lon, hOffset = 0) => { const x = (lon - cam.lon0) * cam.kx, y = (lat - cam.lat0) * cam.ky; return toImg(x, y, gz(x, y) + hOffset); },
    panTo(x, y, zoom, animated = true) {
      if (Number.isFinite(x) && Number.isFinite(y)) viewer.viewport.panTo(new OpenSeadragon.Point(x / W, y / W), !animated);
      if (Number.isFinite(zoom)) viewer.viewport.zoomTo(zoom, null, !animated);
    },
    getEnvironment: () => ({ night: state.night, rain: state.weather === 'rain', weather: state.weather, season: state.season, realTime: $('realTime').checked, realWeather: $('realWeather').checked }),
    setEnvironment(env = {}) {
      if (env.season) setSeason(env.season);
      if (env.realWeather !== undefined) { $('realWeather').checked = Boolean(env.realWeather); if (env.realWeather) applyRealWeather(); }
      else if (env.weather !== undefined || env.rain !== undefined) $('realWeather').checked = false;
      const w = env.weather !== undefined ? env.weather : (env.rain !== undefined ? (env.rain ? 'rain' : 'clear') : undefined);
      if (w !== undefined) setWeather(w);
      if (env.realTime !== undefined) { $('realTime').checked = Boolean(env.realTime); if (env.realTime) tickReal(); }
      else if (typeof env.night === 'number') $('realTime').checked = false;
      if (typeof env.night === 'number') { state.night = Math.max(0, Math.min(1, env.night)); $('night').value = Math.round(state.night * 100); applyTime(); }
    },
    getUiSlot(slotName = 'sidebar-tabs') { return slotName === 'sidebar-tabs' ? $('pluginTabsSlot') : null; },
    loadPlugin: (id) => loadPlugin(id),                 // doplněk s "kdy": "rucne" (nebo dřív, než nastane jeho chvíle)
    // pro hry s vlastním vozidlem (doplněk rallye): data čtverců, kresba schovaná za domy a stromy, čím je bod zakrytý, strom, dům, hranice mapy
    onChunkData(fn) { for (const [k, c] of Object.entries(CH)) if (c.buildings) fn(k, c); onChunk.push(fn); },   // fn(klíč čtverce, data z overlay/<čtverec>.json) pro načtené i budoucí čtverce
    nacti(x0, y0, x1, y1) {                             // obdélník v bodech obrázku: data čtverců hned, bez čekání na přiblížení
      const P = [];
      for (const l of LAYERS) if (shown(l.key) && l.x * W <= x1 && (l.x + l.w) * W >= x0 && l.y * W <= y1 && (l.y + l.w * (l.hrel || 0.56)) * W >= y0) P.push(loadChunk(l.key));
      return Promise.all(P);
    },
    drawBehind: (img, ix, iy, iw, ih, x, y, z, v) => drawBehindTrees(img, ix, iy, iw, ih, x, y, z, v.sx, v.ox, v.oy),   // v = view z onFrame
    zakryto: (x, y, z) => svetloSkryte(x, y, z),        // 0 = bod je vidět, 1 = za stromem, 2 = za domem nebo mostem
    strom(x, y, r) {                                    // strom (ne keř) s kmenem do r metrů od bodu, jinak null; jen z načtených čtverců
      for (let i = Math.floor((x - r) / 16); i <= Math.floor((x + r) / 16); i++) for (let j = Math.floor((y - r) / 16); j <= Math.floor((y + r) / 16); j++)
        for (const t of TG.get(tgc(i, j)) || []) if (t[5] !== 1 && t[3] >= 3 && Math.hypot(t[0] - x, t[1] - y) < r) return t;
      return null;
    },
    budova(x, y) {                                      // výška střechy budovy pod bodem světa v metrech nad zemí, 0 = bez budovy (půdorys fb a obrys hull z načtených čtverců)
      const [ix, iy] = toImg(x, y, gz(x, y)); let h = 0;
      for (const b of grid.get(Math.floor(ix / CELL) + ',' + Math.floor(iy / CELL)) || []) {
        if (!b.fb || ix < b.bb[0] || ix > b.bb[2] || iy < b.bb[1] || iy > b.bb[3] || !shown(b.k) || !b.fb.some((P) => inPoly(ix, iy, P))) continue;
        if (b.hv === undefined) { let f = 1e9, t = 1e9; for (const P of b.fb) for (const q of P) f = Math.min(f, q[1]); for (const q of b.hull) t = Math.min(t, q[1]); b.hv = Math.max(0, (f - t) / Math.abs(toImg(0, 0, 0)[1] - toImg(0, 0, 1)[1])); }
        h = Math.max(h, b.hv);
      }
      return h;
    },
    meze() {                                            // obdélník čtverců mapy ve světových metrech [x0, y0, x1, y1]
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const g of cam.grounds) { x0 = Math.min(x0, g.cx - cam.half); x1 = Math.max(x1, g.cx + cam.half); y0 = Math.min(y0, g.cy - cam.half); y1 = Math.max(y1, g.cy + cam.half); }
      return [x0, y0, x1, y1];
    },
    redraw() {},                                        // mapa se kreslí každý snímek; háček je tu kvůli doplňkům sdíleným s mapami, které kreslí úsporně
  };
  let loadPlugin = () => Promise.resolve(false);        // Izomapa.loadPlugin: doplněk na požádání (skutečná funkce níž, když mapa nějaké doplňky má)
  if (OV.doplnky && Object.keys(OV.doplnky).length) {
    const loadedStyles = new Set(), loadedScripts = new Map(), pluginLoad = {};
    const loadStyle = (href) => {
      if (!href || loadedStyles.has(href)) return;
      loadedStyles.add(href);
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.appendChild(l);
    };
    const loadScript = (src) => {
      if (!src) return Promise.resolve();
      if (loadedScripts.has(src)) return loadedScripts.get(src);
      const p = new Promise((resolve) => {
        const s = document.createElement('script'); s.src = src; s.async = false;
        s.onload = () => resolve(true);
        s.onerror = () => { console.warn('Nepodařilo se načíst skript doplňku:', src); resolve(false); };
        document.body.appendChild(s);
      });
      loadedScripts.set(src, p);
      return p;
    };
    // Kdy se doplněk načte ("kdy" v manifest.json nebo v assets/doplnky.json): hned (výchozí) | hash:<text> (adresa obsahuje #…<text>) |
    // datum:MM-DD..MM-DD | priblizeni | rucne (jen Izomapa.loadPlugin). Nenačtený doplněk návštěvníka nic nestojí.
    const hned = Object.values(OV.doplnky).filter((p) => !p.kdy || p.kdy === 'hned');
    layersReady.then(async () => {                       // doplňky „hned“ najednou: nejdřív všechny knihovny, pak skripty v pořadí doplňků
      const libUrls = [];
      for (const p of hned) {
        for (const href of p.lib_styles || []) loadStyle(href);
        for (const src of p.lib_scripts || []) if (!libUrls.includes(src)) libUrls.push(src);
      }
      if (libUrls.length) await Promise.all(libUrls.map(loadScript));
      for (const p of hned) {
        for (const href of p.styles || []) loadStyle(href);
        for (const src of p.scripts || []) loadScript(src);
      }
    });
    loadPlugin = (id) => {                               // jeden doplněk na požádání: jeho knihovny, pak skripty
      const p = OV.doplnky[id];
      if (!p) return Promise.resolve(false);
      return pluginLoad[id] ||= layersReady.then(async () => {
        for (const href of [...(p.lib_styles || []), ...(p.styles || [])]) loadStyle(href);
        await Promise.all((p.lib_scripts || []).map(loadScript));
        await Promise.all((p.scripts || []).map(loadScript));
        return true;
      });
    };
    for (const [id, p] of Object.entries(OV.doplnky)) {
      const kdy = p.kdy || 'hned', [druh, arg = ''] = kdy.split(/:(.*)/), vs = p.config?.vstup;
      if (vs) {                                          // "vstup" { ikona, popis } v nastavení: tlačítko pro všechny, první klik doplněk stáhne
        const b = document.createElement('button'); b.type = 'button'; b.className = 'px-btn dop-vstup'; b.dataset.doplnek = id;
        b.textContent = String(vs.ikona || '•'); b.title = String(vs.popis || id); b.setAttribute('aria-label', b.title);
        b.addEventListener('click', () => loadPlugin(id), { once: true }); $('pluginTabsSlot').appendChild(b);
      }
      if (druh === 'hash') { const zk = () => { if (location.hash.includes(arg)) loadPlugin(id); }; zk(); addEventListener('hashchange', zk); }
      else if (druh === 'datum') {                       // sezónní doplněk, i přes Nový rok (12-01..01-06)
        const [od, po] = arg.split('..'), dnes = new Intl.DateTimeFormat('sv-SE').format(new Date()).slice(5);
        if (od && po && (od <= po ? dnes >= od && dnes <= po : dnes >= od || dnes <= po)) loadPlugin(id);
      } else if (kdy === 'priblizeni') {                 // až když jsou vidět domy (stejný práh jako data čtverců)
        const zk = () => { if (viewer.viewport.getBounds(true).width <= 1.3) { viewer.removeHandler('animation-finish', zk); loadPlugin(id); } };
        viewer.addHandler('animation-finish', zk); layersReady.then(zk);
      }
    }
  }
})();
