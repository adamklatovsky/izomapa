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
    setClickCapture(en) { pluginCapture = Boolean(en); },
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
    getOcclusionRevision: () => occlusionRevision,
    drawOccluded(img, ix, iy, iw, ih, x, y, z, view, out) {   // s out uloží ořez pro opakované kreslení stojícího objektu
      if (!out) return drawBehindTrees(img, ix, iy, iw, ih, x, y, z, view.sx, view.ox, view.oy);
      out.width = Math.max(1, Math.round(iw * view.sx)); out.height = Math.max(1, Math.round(ih * view.sx));
      const dst = out.getContext('2d'); dst.imageSmoothingEnabled = false;
      drawBehindTrees(img, ix, iy, iw, ih, x, y, z, view.sx, -ix * view.sx, -iy * view.sx, null, dst);
    },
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
        const c = TG.get(q); if (!c.some((s) => s[0] === t[0] && s[1] === t[1])) { c.push(t); occlusionRevision++; }   // strom u cesty už v datech čtverce je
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
  };
  if (OV.doplnky && Object.keys(OV.doplnky).length) {
    const loadedStyles = new Set(), loadedScripts = new Map();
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
    layersReady.then(async () => {
      const list = Object.values(OV.doplnky);
      const libUrls = [];
      for (const p of list) {
        for (const href of p.lib_styles || []) loadStyle(href);
        for (const src of p.lib_scripts || []) if (!libUrls.includes(src)) libUrls.push(src);
      }
      if (libUrls.length) await Promise.all(libUrls.map(loadScript));
      for (const p of list) {
        for (const href of p.styles || []) loadStyle(href);
        for (const src of p.scripts || []) loadScript(src);
      }
    });
  }
})();
