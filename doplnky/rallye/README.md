# Rallye (`rallye`)

Hra na mapě: rychlostní zkoušky v ulicích města se soutěžním vozem třídy Rally2. Na mapě je tlačítko s vlaječkou, hra se
návštěvníkovi stáhne až po kliknutí na něj (nebo odkazem `#rallye`).

**Autoři.** Původní nápad a první verzi napsal Petr ([PetrMB](https://github.com/PetrMB), PR #140, doplněk `rz`): stavba trati
klikáním po silnicích, mezičasy a tabulka. Pro [Izometrický Liberec](https://izomapa.fun) hru výrazně přepracoval Adam Klatovský:
nová fyzika, model vozu, zvuky, trať za domy a stromy, rozpis zatáček, přízrak soupeře, ovládání na mobilu. Tahle verze doplněk
`rz` z PR #140 nahrazuje, obě najednou nezapínejte (byla by to stejná hra dvakrát).

## Co umí
- **Tratě:** připravené ze souboru města, vlastní postavená klikáním a sdílená odkazem `#rallye=<kód>`. Okno ukáže trať na mapě,
  délku, stoupání, počet zatáček a čas automatického jezdce k pokoření. Volná jízda začíná tam, kam hráč klikne do mapy.
  Připravená trať jde poslat přímo odkazem `#rallye=<id>` nebo `?trat=<id>` (číslo verze na konci id lze vynechat: `#rallye=namesti`).
- **Stavba trati:** každý klik přidá bod a trať se k němu dovede po silnicích. Trať se nikdy neotáčí na místě, okruh se na start
  vrací jinou cestou. V každém kliknutém bodě je při jízdě brána s mezičasem. Víc kol jen na okruhu.
- **Fyzika:** arkádový model, ať to baví i bez tréninku. Vůz jede tam, kam míří, do smyku jde jen ruční brzdou. Přilnavost podle
  povrchu (asfalt, dlažba pěších zón, šotolina polních cest, tráva) a podle mapy: déšť = mokro, zima = sníh. Kopce z terénu, skoky.
- **Svět:** domy jsou překážky, v rybníku jízda končí koupelí. Kmeny stromů zastaví jen ve volné jízdě a na vlastní trati, na
  připravených tratích se společnou tabulkou ne (ať o pořadí nerozhoduje strom z dat). Po dobu jízdy je vypnutá doprava, chodci
  i popisky ulic.
- **Trať za domy a stromy:** na viditelné silnici plná čára, za domem přerušovaná s okraji silnice, za stromy celá silnice
  nakreslená přes koruny (stromy jsou v dlaždicích napevno).
- **Jízda po trati:** postup se počítá do 16 m od čáry, zkratky ne. Mimo trať se rozsvítí červené hlášení a na mapě bliká značka,
  kam se vrátit; návrat tlačítkem nebo klávesou R stojí 5 s.
- **Přístroje:** čas, odstup od soupeře, mezičasy, rozpis dvou nejbližších zatáček (šipka natočená podle směru trati na
  obrazovce, 1 nejostřejší až 6 rychlá), rychloměr. Na mobilu tlačítka dole a náhled trati z okna,
  na telefonu naležato vlastní rozložení s větším záběrem.
- **Soupeř:** přízrak (jede plynule po vyhlazené stopě) vlastní nejlepší jízdy, se serverem nejrychlejší jízda ze společné tabulky, jinak automatický jezdec.
- **Zvuk:** motor, gumy, povrch, rány. Vše vyrobené v prohlížeči (Web Audio), žádné soubory. Klávesa M nebo tlačítko ho vypne.

Ovládání: šipky nebo WASD, mezerník ruční brzda, R zpět na trať (+5 s), Enter znovu od startu, M zvuk, Esc konec.

## Zapnutí
V `assets/doplnky.json`:

```json
{ "rallye": { "enabled": true } }
```

Pak `python overlay.py` (render není potřeba). Bez dalších souborů hra nabízí stavbu vlastní trati a volnou jízdu.

**Připravené tratě** (volitelné) patří do `assets/doplnky/rallye.json`, ukázka pro Chrastavu je v `priklady/rallye.json`:

```json
{
  "nazev": "Rallye Chrastava",
  "trate": [
    { "id": "namesti-1", "nazev": "RZ Náměstí", "popis": "Městský okruh kolem náměstí. Dvě kola.", "kola": 2, "okruh": true,
      "body": [[50.81713, 14.96947], [50.81765, 14.96603], [50.81583, 14.96835]] }
  ]
}
```

`body` jsou průjezdní body [lat, lon] na trati po směru jízdy, mezi nimi hra vede trať sama po silnicích. Nejsnáz vzniknou tak,
že trať postavíte ve hře, dáte Sdílet trať a body přepíšete sem. Vybírejte ulice mezi domy: v lese není přes koruny vidět, kudy
jet. `id` (`a–z`, `0–9`, `-`) je klíč výsledků, po změně bodů dejte nové, ať se nemíchají časy ze staré trati.

**Vstupní tlačítko** jde vypnout (`"vstup": null`), hra se pak otevírá jen odkazem `#rallye`.

## Společná tabulka (volitelné)
Bez serveru si každý prohlížeč vede časy sám. Pro společnou TOP 10 připravených tratí a přízrak nejrychlejší jízdy nastavte:

```json
{ "rallye": { "enabled": true, "server_url": "/api/rallye" } }
```

Protokol je v `server/SPEC.md`, vzor pro Cloudflare Pages Functions + KV v `server/cloudflare/[akce].js` (zkopírujte do
`functions/api/rallye/[akce].js` a navažte KV jako `RALLYE`). Připravené tratě se se serverem jezdí vždy jako na suchu, ať jsou
časy srovnatelné; jméno má nejvýš 12 znaků.

## Soubory
| soubor | co v něm je |
|---|---|
| `fyzika.js` | fyzika vozu, povrchy, nárazy, automatický jezdec; bez DOM |
| `trat.js` | síť cest z dat čtverců, hledání cesty bez otoček, trasa přes body, kontroly, rozpis zatáček, kód trati; bez DOM |
| `auto.js` | model vozu z konvexních dílů kreslený jako pixel art, bod po bodu s hloubkou |
| `zvuk.js` | zvuky (Web Audio) |
| `rallye.js` | hra: okno, stavba trati, jízda, efekty, přístroje, výsledky |
| `overlay_hook.py` | připravené tratě ze souboru města |
| `server/` | protokol společné tabulky a vzorový server |

Hra používá háčky rozhraní `window.Izomapa` přidané kvůli ní do `web/js/90-doplnky-api.js`: `onChunkData` (data čtverců),
`nacti` (data kolem místa hned), `drawBehind` (kresba schovaná za domy a stromy), `zakryto` (čím je bod zakrytý), `strom`,
`budova` (výška střechy pod bodem), `meze` (hranice mapy) a `loadPlugin` s načítáním na požádání (`kdy`, `vstup`).

Testy: `node tests/test-rallye.mjs` (fyzika, síť, trať, vzorový server) a `tests/test_doplnek_rallye.py` (tratě ze souboru,
zavaděč). V prohlížeči ladění přes `__rallye.hra` v konzoli.

## Co hra neumí
- Společnou tabulku pro vlastní a sdílené tratě (server by plnily stovky tabulek).
- Lesní cesty jsou v dlaždicích schované pod korunami, vůz po nich jede „po stromech“.
- Vzorový server nemá administraci: nevhodný záznam se maže ručně v úložišti KV.
