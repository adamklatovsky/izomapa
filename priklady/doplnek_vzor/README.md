# Vzorový doplněk (`vzor_doplnku`)

Minimální klientská šablona doplňku pro systém doplňků a knihoven v Izomapě.

## Jak vyzkoušet

1. Zkopíruj složku vzoru do `doplnky/vzor_doplnku/`.
2. Zkopíruj `vzor_doplnku.sample.json` do `assets/doplnky/vzor_doplnku.json` (tím se doplněk automaticky zapne; případně ho nastav v `assets/doplnky.json` podle `priklady/doplnky.sample.json`).
3. Spusť `python overlay.py` a otevři náhled mapy (`npm run nahled`).

## Soubory doplňku (`doplnky/<id>/`)

- `manifest.json`: definice ID, `hook` (výchozí `overlay_hook.py`), `libs` (seznam knihoven z `knihovny/`), `scripts`, `styles` a volitelných `defaults`.
- `overlay_hook.py`: volitelný build-time hook `build_overlay(ctx)`:
  - `ctx` obsahuje: `plugin_id`, `plugin_config`, `mesto`, `cam`, `project_xy(lat, lon)`, `assets_dir`, `data_file` (`assets/doplnky/<id>.json`), `plugin_dir`, `site_dir`, `build_dir`.
  - Vrací `dict` (uloží se do `site/overlay.json` pod `doplnky.<id>.data`) nebo `False`/`None` (doplněk se přeskočí a jeho assety ani knihovny se na web nekopírují).
  - `overlay.json` stahuje každý návštěvník hned při otevření mapy, proto do vráceného `dict` dej jen to nutné (polohy, nastavení).
    Objemná data (stromy kvůli zakrytí, geometrie tras, body po celé mapě) zapiš po čtvercích do
    `ctx['site_dir']/doplnky/<id>/<co>_<i>_<j>.json` a do `dict` dej jen seznam čtverců s otiskem obsahu (kvůli cache prohlížeče).
    Prohlížeč soubor stáhne jednou, až je místo vidět zblízka (`` fetch(`doplnky/${ID}/stromy_${k}.json?${otisk}`) ``).
    Vzor: `doplnky/pole` (`overlay_hook.py` a `pole.js`, funkce `stromy`), totéž `kempy`. Kontrola: `navody/review.md`, bod 10.
- `vzor.js` + `vzor.css`: klientská část registrovaná přes `window.Izomapa.registerPlugin(id, { onInit(api), onDestroy() })`.

## Sdílené knihovny (`knihovny/<lib>/`)

- Každá knihovna leží v `knihovny/<lib>/<lib>.js` (volitelně i `<lib>.css`), bez vlastního manifestu.
- Registruje se přes `Izomapa.registerLib('<lib>', api)` a doplněk ji získá přes `api.getLib('<lib>')`.
- Zavaděč knihovnu zkopíruje do `site/doplnky/_libs/<lib>/` a načte ji do prohlížeče **nejvýš 1× a vždy před skripty doplňků** (pouze pokud ji alespoň jeden aktivní doplněk uvede v `"libs"`).

## Přehled `window.Izomapa`

- **Data a konfigurace:** `getPluginData(id)`, `getPluginConfig(id)`, `getLib(id)`, `registerLib(id, api)`
- **Vstupy a UI:** `onMapClick(fn, { priority })` *(vrať `true` pro zachycení kliknutí)*, `setClickCapture(en)`, `setCursor(cur)`, `setPinsVisible(vis)`, `getUiSlot('sidebar-tabs')`, `getPluginLayer(id)`
- **Pohled a prostředí:** `getView()`, `panTo(x, y, zoom, animated)`, `getEnvironment()`, `setEnvironment({ season, weather, rain, night, realTime, realWeather })`
- **Animační plátno:** `onFrame((ctx, view, t) => ..., { layer = 'sky', priority = 0 })` *(vrstvy `'world'` před mraky/počasím, `'sky'` nad mraky před popisky/počasím, `'top'` navrch; `view` obsahuje `sx, ox, oy, cw, ch, dpr, dt, now, moving, night, season, weather, snowy, wind, eco, toScreen(ix, iy), vis(ix, iy, m)`)*
- **Hry s vlastním vozidlem a doplňky na požádání:** `onChunkData(fn)` *(data čtverců z `overlay/<čtverec>.json`: silnice, pěší cesty, voda, pro načtené i budoucí čtverce)*, `nacti(x0, y0, x1, y1)` *(data čtverců v obdélníku obrázku hned)*, `drawBehind(img, ix, iy, iw, ih, x, y, z, view)` *(kresba schovaná za domy a stromy)*, `zakryto(x, y, z)` *(0 vidět, 1 za stromem, 2 za domem)*, `strom(x, y, r)`, `budova(x, y)` *(výška střechy pod bodem)*, `meze()` *(hranice mapy ve světových metrech)*, `loadPlugin(id)` *(doplněk s `"kdy"` jiným než `hned`, viz `doplnky/rallye`)*
- **Převody souřadnic:** `getCam()`, `toImg(x, y, h)`, `imgToWorld(ix, iy)`, `gz(x, y)`, `latLonToWorld(lat, lon)`, `worldToLatLon(x, y)`, `latLonToImg(lat, lon, hOffset)`
- **Zakrytí:** `occluded(x, y, z, r = 0, h = 0)` *(je bod světa (metry, `z` absolutní výška jako z `gz`) zakrytý budovou, mostovkou nebo stromem? S `r`/`h` kontroluje kvádr ±`r` m kolem bodu od `z` do `z + h` a vrátí `true`, jen když je zakrytý celý; hodí se na drobné postavy a celé objekty)*, `drawOccluded(img, ix, iy, iw, ih, x, y, z, view)` *(nakreslí obrázek v pixelech mapy na `ix, iy` a vyřízne z něj budovy a stromy před bodem `x, y, z`, jako u aut; `view` z `onFrame`)*, `drawGround(img, ix, iy, iw, ih, bbox, view)` *(totéž pro plochu ležící na terénu (stopa na poli, skvrna): vyřízne všechny stromy a domy, jejichž kresba ji překrývá, `bbox` = `[x0, y0, x1, y1]` plochy v metrech)*, `addTrees(list)` *(stromy `[x, y, z, výška, jehličnan, druh]` ve světě navíc k těm v datech čtverců, které mají zakrývat postavy doplňku; data čtverců mají jen stromy u cest)*
- **Postava:** `drawPerson(x, y, z, i, o, view)` *(nakreslí v bodě světa postavu chodce mapy z `web/js/75-chodci.js`: body po 10 cm, oblečení podle období a čísla postavy `i`. `o` = `{kid, dx, dy` směr pohybu ve světě`, frame` krok 0–3`, season` jiné období než v mapě`, swim` barva plavek`}`. Zakrytí neřeší (zeptej se `occluded`, u stojících postav stačí jednou za pár sekund); vrátí `false`, když je mapa moc oddálená. Lidé v doplňku tak vypadají stejně jako chodci mapy)*
