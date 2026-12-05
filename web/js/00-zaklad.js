(async () => {
  const LANG = '{{JAZYK}}';
  const I18N = {{I18N}};
  const translateUI = (key, values) => values ? I18N.js[key].replace(/\{(\w+)\}/g, (_, name) => String(values[name])) : I18N.js[key];
  const reportError = (code) => Object.hasOwn(I18N.report, code) ? I18N.report[code] : translateUI('hlaseni_se_nepovedlo_odeslat_zkuste_to_prosim_za_chvili');
  // zelený rámeček fokusu jen při ovládání klávesnicí (iPhone ho jinak ukazuje na × každého otevřeného okna)
  document.documentElement.classList.add('ukazatel');
  addEventListener('pointerdown', () => document.documentElement.classList.add('ukazatel'), { capture: true, passive: true });
  addEventListener('keydown', (e) => { if (e.key === 'Tab') document.documentElement.classList.remove('ukazatel'); }, { capture: true });

  const getJson = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r.json(); });
  const [TILES, OV] = await Promise.all([getJson('tiles.json'), getJson('overlay.json')]).catch((e) => {
    console.error(e);                                      // výpadek sítě nebo serveru: místo věčného „Načítám mapu…“ říct, co dělat
    const l = document.getElementById('loading'), b = document.createElement('button');
    b.className = 'px-btn'; b.type = 'button'; b.textContent = translateUI('zkusit_znovu'); b.addEventListener('click', () => location.reload());
    const t = document.createElement('p'); t.textContent = translateUI('mapu_se_nepodarilo_nacist_zkontrolujte_pripojeni_k_internetu_a_zk');
    t.style.cssText = 'max-width: 32ch; margin: 0; text-align: center';
    l.replaceChildren(t, b); l.style.cssText = 'pointer-events: auto; align-content: center; gap: 16px; padding: 16px';
    return [];
  });
  if (!TILES) return;
  // real wind for chimney smoke; the map camera looks from the south-west, so east is right and up, north is left and up
  let realWind = null, realWeather = null, applyRealWeather = () => {};
  // model hlásí kód srážek i při 0 mm: padat smí jen to, co opravdu padá
  const wmoWeather = (c, mm) => mm === 0 && ((c >= 51 && c <= 67) || (c >= 71 && c <= 77) || (c >= 80 && c <= 86) || c >= 95) ? 'clear' : (c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95 ? 'rain' : (c >= 71 && c <= 77) || c === 85 || c === 86 ? 'snow' : c === 45 || c === 48 ? 'fog' : 'clear';
  const loadWind = () => fetch(`https://api.open-meteo.com/v1/forecast?latitude=${OV.cam.lat0}&longitude=${OV.cam.lon0}&current=precipitation,wind_speed_10m,wind_direction_10m,weather_code&wind_speed_unit=ms`)
    .then((r) => r.json()).then(({ current: c }) => {
      if ({{POCASI}}) { realWeather = wmoWeather(c.weather_code, c.precipitation); applyRealWeather(); }
      if (!{{VITR}}) return;
      const from = c.wind_direction_10m * Math.PI / 180, e = -Math.sin(from), n = -Math.cos(from);
      realWind = { dx: 0.7071 * (e - n), dy: -0.3536 * (e + n), strength: Math.min(2.2, Math.max(0.15, c.wind_speed_10m / 3)) };
    }).catch(() => {});
  if ({{VITR}} || {{POCASI}}) { loadWind(); setInterval(loadWind, 30 * 60 * 1000); }
  const W = OV.w, Hh = OV.h;
  const $ = (id) => document.getElementById(id);
  const isMobile = () => matchMedia('(max-width: 640px)').matches;
  let uiDepth = 0, uiPop = false, uiBackAt = 0, uiSelf = 0;
  const state = { season: 'summer', night: 0, weather: 'clear', sel: null, hover: null, wip: false };
  const hashTokens = (location.hash || '').slice(1).split('@')[0].split('-');
  const SEASON_TOKEN = { jaro: 'spring', leto: 'summer', podzim: 'autumn', zima: 'winter' };
  for (const t of hashTokens) { if (SEASON_TOKEN[t]) state.season = SEASON_TOKEN[t]; if (t === 'noc') state.night = 1; if (t === 'soumrak') state.night = 0.42; if (t === 'vse') state.wip = true; }
  if (state.season === 'winter') state.weather = 'snow';
  const WIP = Object.values(TILES.chunks || {}).some((c) => c.status !== 'hotovo');


