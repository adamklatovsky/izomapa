// Ilustrační žáby, nikoli skutečná pozorování; pohyb podle hodin, bez zvuků.
(() => {
  const ID = 'zaby', api = window.Izomapa;
  if (!api) return;
  let unsub = null, controller = null;
  const pose = (q, i, seconds) => {
    const period = 13 + i % 11, t = ((seconds + i * 7.31) % period + period) % period;
    // Tam a zpět po stejném úseku; žádné hromadění posunů mimo bezpečný kruh.
    const move = t < 0.65 ? t / 0.65 : t < 4 ? 1 : t < 4.65 ? 1 - (t - 4) / 0.65 : 0;
    const jumping = t < 0.65 || (t >= 4 && t < 4.65);
    const phase = t < 0.65 ? t / 0.65 : (t - 4) / 0.65;
    const angle = i * 2.399963;
    return [q[0] + Math.cos(angle) * 0.6 * move, q[1] + Math.sin(angle) * 0.6 * move,
      jumping ? Math.sin(phase * Math.PI) * 0.25 : 0, jumping, t < 4 ? 1 : -1];
  };
  const sprite = (jump, dir, night) => {
    const c = document.createElement('canvas'); c.width = 16; c.height = 12;
    const ctx = c.getContext('2d'), f = 1 - night * 0.55;
    if (dir < 0) { ctx.translate(16, 0); ctx.scale(-1, 1); }
    const rect = (color, x, y, w, h) => {
      ctx.fillStyle = `rgb(${color.map((v) => Math.round(v * f)).join(',')})`; ctx.fillRect(x, y, w, h);
    };
    rect([40, 58, 31], jump ? 1 : 3, jump ? 8 : 7, jump ? 7 : 5, 2);
    rect([67, 107, 42], 5, 4, 7, 5);
    rect([114, 153, 62], 7, 4, 5, 3);
    rect([86, 130, 45], 11, 3, 3, 4);
    rect([175, 183, 89], 11, 3, 2, 2);
    rect([25, 30, 23], 12, 3, 1, 1);
    rect([61, 92, 36], 10, 8, 4, 1);
    return c;
  };
  api.registerPlugin(ID, {
    onInit() {
      const data = api.getPluginData(ID);
      if (!data?.mista?.length) return;
      controller = new AbortController();
      const signal = controller.signal, loaded = new Map(), sprites = new Map();
      const loadTrees = (i) => {
        const pending = [];
        for (const key of data.st?.[i] || []) {
          if (!loaded.has(key)) {
            const task = fetch(`doplnky/${ID}/stromy_${key}.json?${data.stromy[key]}`, { signal })
              .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
              .then((trees) => { if (!signal.aborted) api.addTrees(trees); return true; })
              .catch((e) => { if (!signal.aborted) console.warn(`zaby: stromy ${key} se nepodařilo načíst`, e); return false; });
            loaded.set(key, { ready: false, task });
            task.then((ok) => { loaded.get(key).ready = ok; });
          }
          pending.push(loaded.get(key).ready);
        }
        return pending.every(Boolean);
      };
      const unit = Math.abs(api.toImg(0, 0, 1)[1] - api.toImg(0, 0, 0)[1]) * 0.05;
      const spots = data.mista.map((q, i) => {
        const z = api.gz(q[0], q[1]), ip = api.toImg(q[0], q[1], z);
        const target = api.toImg(q[0] + Math.cos(i * 2.399963), q[1] + Math.sin(i * 2.399963), z);
        return { q, ip, facing: target[0] >= ip[0] ? 1 : -1 };
      });
      let cursor = 0, frameNumber = 0;
      unsub = api.onFrame((ctx, view) => {
        if (view.season === 'winter' || view.snowy || document.getElementById('l-people')?.checked === false) return;
        const u = unit * view.sx;
        if (u < 0.3) return;
        const list = [], now = Date.now() / 1000, night = Math.round(Math.min(1, Math.max(0, view.night)) * 5) / 5;
        const revision = api.getOcclusionRevision();
        const presentation = `${view.sx}|${view.season}|${night}|${revision}`;
        const start = cursor;
        let refreshed = frameNumber++ % 3 !== 0;
        for (let n = 0; n < spots.length; n++) {
          const i = (start + n) % spots.length;
          const { q, ip, facing } = spots[i];
          if ((view.eco && i % 3 !== 0) || !view.vis(ip[0], ip[1], 30) || !loadTrees(i)) continue;
          if (refreshed) {
            const cache = spots[i].cache;
            if (cache?.presentation === presentation) list.push({ p: cache.p, image: cache.image });
            continue;
          }
          const [x, y, h, jump, dir] = pose(q, i, Math.floor(now * 10) / 10), z = api.gz(x, y) + h;
          const p = api.toImg(x, y, z), key = `${jump}|${dir * facing}|${night}`;
          if (!sprites.has(key)) sprites.set(key, sprite(jump, dir * facing, night));
          const signature = `${x}|${y}|${z}|${key}|${presentation}`;
          let cache = spots[i].cache;
          if (!cache || cache.signature !== signature || now - cache.time >= 2 || now < cache.time) {
            // Nejvýš jeden drahý ořez za tři snímky, spravedlivě po místech.
            const image = cache?.image || document.createElement('canvas');
            api.drawOccluded(sprites.get(key), p[0] - 8 * unit, p[1] - 9 * unit, 16 * unit, 12 * unit, x, y, z, view, image);
            cache = spots[i].cache = { image, p, signature, presentation, time: now };
            refreshed = true; cursor = (i + 1) % spots.length;
          }
          if (cache?.presentation === presentation) list.push({ p: cache.p, image: cache.image });
        }
        list.sort((a, b) => a.p[1] - b.p[1]);
        for (const { p, image } of list) {
          ctx.drawImage(image, Math.round(view.ox + (p[0] - 8 * unit) * view.sx),
            Math.round(view.oy + (p[1] - 9 * unit) * view.sx));
        }
      }, { layer: 'world' });
    },
    onDestroy() { unsub?.(); unsub = null; controller?.abort(); controller = null; },
  });
})();
