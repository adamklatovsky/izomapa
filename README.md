# izomapa

## Jazyk rozhraní (čeština / srbská latinka / angličtina / němčina)

Jazyk se vybírá **při sestavení**, ne přepínačem pro návštěvníky. V `mesto.json` nastavte `"jazyk": "sr-Latn"`
pro srbskou latinku, `"jazyk": "en"` pro angličtinu, `"jazyk": "de"` pro němčinu nebo `"jazyk": "cs"` pro češtinu.
Bez této volby zůstává čeština, stejně jako v původní šabloně.
Jiné hodnoty jsou chybou. Překládá se ovládání, nápověda, karty budov, hledání, statistiky a zprávy hlášení.
Jazyk se propíše i do HTML, manifestu, Open Graph a strukturovaných metadat. Obce v `obce/*.json` jazyk dědí;
vlastním `jazyk` jej mohou změnit (jejich stránka dostane odpovídající vlastní manifest).

Nové město založte např. `python novy_mesto.py "Chrastava" --jazyk sr-Latn` (Python z `.venv`).
Stejně lze použít `--jazyk en`, `--jazyk de` nebo `--jazyk cs`.
Volba se uloží do konfigurace a nastaví výchozí `titulek`, `h1`, `podtitul` a `popis`. Bez `--jazyk` jsou česky.
Texty v **existujícím** `mesto.json` přeložte zvlášť: pouhá změna jazyka je nepřepisuje.
Názvy míst, adresy, vlastní příběhy, geografická data, interní třídy budov a texty samostatných doplňků zůstávají původní.
Kredit autora a odkazy na zdroje dat zůstávají zachované. Překlad rozhraní nemění dostupnost geografických dat.

Po aktualizaci obnovte HTML, bez stahování dat nebo nového renderu:

```powershell
$env:PYTHONUTF8 = '1'
.\.venv\Scripts\python.exe .\build_html.py
```

Hlášení používají stávající chybové kódy serveru; překládá je klient podle jazyka sestavené stránky, takže server
kvůli jazyku není potřeba znovu nasazovat. Neznámá chyba dostane obecnou zprávu ve vybraném jazyce.

Slovníky jsou v `i18n/cs.json`, `i18n/sr-Latn.json`, `i18n/en.json` a `i18n/de.json`, načítá je `i18n.py`.
Angličtina používá britskou lokalizaci (`en_GB`), němčina německou (`de_DE`). Šablona používá explicitní
`{{i18n:klíč}}`, JavaScript `translateUI('klíč', {parametr: hodnota})`; klient dostane jen vybraný slovník.
Při úpravě udržujte stejné klíče a parametry ve všech čtyřech jazycích (české `city.adjective` navíc používá gramatický rod).
HTML texty mohou obsahovat entity a stávající `{{MESTO}}` apod.; lokalizují se **před** vložením dat města.
Nikdy nenahrazujte texty plošně ve vygenerované stránce ani v datech.

Izometrická pixel-art mapa českého města z otevřených dat, ve stylu SimCity 2000. Celé město s budovami, výškami
změřenými laserem, lesy, poli, ročními obdobími, nocí, počasím a MHD podle jízdních řádů.

**Živá ukázka: [izomapa.fun](https://izomapa.fun)**, izometrický Liberec. Otevřete si ji a projděte, jak hotová mapa
vypadá a co umí (roční období, noc, počasí, jezdící MHD, klikací budovy).

[![Izometrický Liberec na izomapa.fun – klikněte pro živou mapu](priklady/liberec.webp)](https://izomapa.fun)

Liberec si dál vyvíjím a starám se o něj sám, proto
tu nejsou jeho ručně vyladěné stavby, příběhy míst ani hra Najdi Vildu. Prosím, nedělejte další Liberec. Postavte si
svoje město. Tenhle repozitář je přesně na to.

Autor: [Adam Klatovský](https://www.adamklatovsky.cz/). Je to zdarma. Když vám to ušetří práci,
[kupte mi kafe ☕](https://donate.stripe.com/7sY7sE41Qg0C0DP5TY8g001). Jak to vzniklo, popisuju v článku
[Jak jsem s AI postavil izometrický Liberec](https://www.adamklatovsky.cz/blog/jak-jsem-s-ai-postavil-izometricky-liberec).

![Izometrická Chrastava, postavená tímhle repem bez ručních úprav](priklady/chrastava.webp)

*Chrastava u Liberce: 9 čtverců, postaveno od nuly za zhruba hodinu, bez jediné ruční úpravy.*

## Jak si udělat svoje město

Počítá se s tím, že to budete dělat s AI agentem. Vyzkoušené je to s [Claude Code](https://claude.com/claude-code),
jiní agenti (třeba Codex) by měli zvládnout totéž, ale nezkoušel jsem to. V repu je `CLAUDE.md` (a `AGENTS.md` s odkazem
na něj), návod přímo pro AI. Stačí repo stáhnout, otevřít ho v agentovi a napsat:

```sh
git clone https://github.com/adamklatovsky/izomapa.git
cd izomapa
```

> Udělej mi izometrickou mapu Chrastavy.

Místo Chrastavy napište svoje město. Agent založí město, stáhne data, postaví mapu a ukáže vám náhled. Potom s ním ladíte to, co z dat poznat nejde:
kostely, radnici, zámek, příběhy míst.

> **Pozor: výsledek je potřeba projít.** Otevřená data mají chyby a AI je dělá taky: budova na špatném místě,
> nesmyslná výška, les tam, kde je louka, nebo vymyšlený detail v příběhu místa. Mapu si projděte čtvrť po čtvrti
> a porovnejte se skutečností. Nejlíp to zvládne někdo, kdo město dobře zná. Než ji pustíte ven, ověřte hlavně
> texty a fakta.

Bez AI to jde taky:

```sh
./setup.sh                          # první spuštění: Python prostředí, Node, Chromium
.venv/bin/python novy_mesto.py "Chrastava"   # najde hranici obce a zapíše mesto.json (na Windows .venv\Scripts\python)
.venv/bin/python novy_mesto.py "Název" --bbox 50.175,15.785,50.245,15.885 --stred 50.2054,15.8301   # obdélník místo hranice obce; (0, 0) leží ve --stred
./postav.sh                         # stáhne data a postaví celé město do složky site/
npm run nahled                      # náhled na http://localhost:8000
```

## Základní, nebo detailní rozlišení

Mapa v prohlížeči není živé 3D, ale předem vykreslené obrázky (dlaždice). Rozlišení určuje, kolik metrů ukazuje jeden
pixel obrázku. Agent se na něj zeptá při zakládání města a řekne vám, jak velký web z toho vyjde. Bez agenta:
`novy_mesto.py "Název" --detailni`, nebo později v `mesto.json` `"rozliseni": "detailni"` a `./postav.sh render`.

![Kostel v Chrastavě při největším přiblížení: vlevo základní rozlišení, vpravo detailní](priklady/rozliseni_kostel.webp)

*Kostel v Chrastavě při největším přiblížení. Model je v obou případech stejný, vpravo je jen vykreslený do 2× jemnějších
pixelů: ostřejší ciferníky, fiály a okna. Na běžném přiblížení (celé náměstí) rozdíl nepoznáte.*

| | **Základní** (0,2 m na pixel, výchozí) | **Detailní** (0,1 m na pixel) |
|---|---|---|
| Vzhled | pixel-art jako na [izomapa.fun](https://izomapa.fun) | při největším přiblížení ostřejší okna, hodiny, římsy a vlastní modely památek |
| Velikost webu na čtverec 2,3 × 2,3 km | 80–230 MB, ~450 souborů | zhruba 2,7× víc, ~1 400 souborů |
| Kolik návštěvník stáhne | výchozí stav | celá mapa stejně, při přiblížení na ulici o 35–60 % víc |
| Plynulost v prohlížeči | plynulá | plynulá; na slabém telefonu může při přiblížení krátce zaškobrtnout, než dorazí detail |
| Sestavení mapy (render a dlaždice) | ~4 GB paměti na čtverec | zhruba 3× déle, ~8 GB paměti na čtverec (počítač s 16 GB) |
| Hodí se pro | větší města, slabší počítač, hosting s limitem velikosti nebo počtu souborů | vesnice a malá města (zhruba do 10 čtverců), hlavně s vlastními modely památek |

Proč se mapa nezpomalí: prohlížeč nic nepočítá ve 3D, jen skládá obrázky a stahuje jen ty, které jsou zrovna na
obrazovce. Detailní rozlišení přidá jednu úroveň přiblížení navíc, která se načte, až když ji člověk opravdu přiblíží.
Auta, MHD, počasí a obrysy budov při najetí myší fungují v obou rozlišeních stejně.

Změřeno na zkušební Chrastavě (2 čtverce, 4 roční období a noc, Mac s M4 a 16 GB): web 161 MB a 800 souborů
proti 443 MB a 2 600 souborům, `./postav.sh render` 2 minuty proti 6 minutám. Stahování dat je u obou stejné.
Velikost záleží na hustotě zástavby, pole a lesy se komprimují líp než centrum města.

Když si nejste jistí, začněte základním. Přepnout jde kdykoli, jen se celá mapa vykreslí znovu (data se znovu
nestahují).

## K čemu se to hodí

- hravá mapa obce na web města, infocentra, školy nebo spolku,
- výstava, kronika, výuka zeměpisu a místní historie,
- vlastní projekt pro radost: najít svůj dům, přepnout na zimu, ukázat to sousedům,
- naučit se, co všechno se dá postavit z otevřených dat a s AI.

## K čemu se to nehodí

- **Navigace a přesné měření.** Je to vizualizace, ne digitální dvojče. Lampy, auta, část stromů a hroby jsou
  doplněné podle typu území, ne podle skutečnosti.
- **Mimo Česko** (bez úprav). Výšky budov, ortofoto a pole jsou z dat ČÚZK. V zahraničí poběží základ z OpenStreetMap,
  ale bez laserových výšek a bez lesa a polí podle skutečnosti.
- **Velká města na slabém počítači.** Renderuje se na grafické kartě. Malé město je hotové za hodinu, krajské město
  zabere den a desítky GB.
- **Zázrak na jedno kliknutí.** Automaticky vyjde celé město, ale dominanty (kostel, radnice, zámek) budou obecné,
  dokud je s AI nedoladíte podle fotek.

## Co vyjde automaticky a co je ruční práce

| automaticky z dat | ručně (s AI, podle fotek a ortofota) |
|---|---|
| všechny budovy z OpenStreetMap s půdorysem | tvar dominant: věže, kopule, barvy (`assets/dominanty.json`) |
| skutečné výšky budov a tvar střech (výškopis ČÚZK) | příběhy míst (`mista.json`), jen když o ně požádáte |
| les jen tam, kde opravdu je (ortofoto ČÚZK) | oprava chyb v OpenStreetMap |
| pole s plodinou podle ročního období, louky (ZABAGED) | vlastní modely zvláštních staveb |
| terén, voda, silnice, koleje, sjezdovky, parkoviště podle OSM | vlastní 3D modely památek s dashboardem Před / po (`pamatky/`) |
| mosty a lávky ve 3D s pozvolnými nájezdy, krátké podjezdy | skrytí zdvojených budov z dat (`"skryt_budovy"`) |
| 4 roční období, noc, déšť, sníh, mlha | sousední mapy: cedule s odkazem na hraně mapy (`"sousedi"`) |
| auta s přednostmi na kruhových objezdech, MHD podle jízdních řádů (GTFS) | |
| chodci (v dešti s deštníky), cyklisti, lyžaři, dětská hřiště, tenisové kurty s čarami, pláže | |
| klikací budovy s adresou, hledání, názvy částí obce a ulic | |
| | semafory a železniční přejezdy (`nastroje/semafory.py`, `nastroje/prejezdy.py`) |
| | skutečná letadla a živé sypače ŘSD (jen na Cloudflare, `"letadla"`, `"pluhy"`) |
| | vánoční výzdoba: strom, kluziště, stánky, zapnutá podle data (`assets/vanoce.json`, `./vanoce.sh`) |
| | doplňky: hra Najdeš to?, letiště s provozem malých letadel, lodě, kajaky a koupání na jezeře, lidé na plážích, traktory a kombajny na polích, v zimě bruslaři, lední jachty a snowkiting (`doplnky/`, ilustrační provoz) |
| | hlášení nepřesností od lidí s administrací (volitelný server, `hlaseni/`) |

**Mosty a lávky** jsou skutečné 3D mostovky: nad silnicí nebo tratí mají podjezdnou výšku a nájezdy na ně vedou
pozvolna po navazující silnici (stoupání do 6 %, u trati 3 %), takže nevypadají jako skokánky. Auta i MHD po nich
jezdí nahoře. Mostovka je souvislý pás (bez zubů a mezer na ohybech), nízké nájezdy jsou zemní násyp s travnatým
svahem a souběžné mostovky (dva jednosměrné pásy) nemají zábradlí mezi sebou. Jednosměrný pás dvoupásové silnice
je užší než obousměrná silnice a sjezdy mají jeden pruh. Kratší podjezdy pod silnicí nebo tratí jsou vidět jako cesta, nad kterou vede most.

**Příběhy míst se samy negenerují.** Mapa je bez nich úplně v pořádku. Vzniknou jen tehdy, když o ně agenta
požádáte. Návod mu ukládá psát jen z ověřených zdrojů (web obce, Památkový katalog, Wikipedie) a nic si nevymýšlet,
ale i tak se může splést, proto fakta před zveřejněním ověřte.

## Vlastní modely památek (volitelné)

![Dashboard Před / po: kostel sv. Vavřince v Chrastavě před vlastním modelem a po něm](priklady/pamatky_dashboard.webp)

*Dashboard Před / po: kostel sv. Vavřince v Chrastavě. Vlevo, jak ho z dat postaví automatika, vpravo model, který
agent napsal podle fotek z Wikimedia Commons, ortofota a laseru ČÚZK. Pod tím model ze čtyř stran a tlačítka
Schváleno / Předělat / Později.*

Kostel, radnice, zámek nebo kašna jsou z dat jen obecné budovy, ale právě podle nich lidé svoje město na mapě poznají.
Když je mapa hotová, napište agentovi:

> Udělej modely památek.

Jak to funguje:

1. **Kandidáti.** Agent najde kulturní památky ve vašem městě (Wikidata, Ústřední seznam kulturních památek),
   dominanty a pojmenované budovy z OpenStreetMap a seřadí je podle toho, kolik z nich je z pohledu mapy (od jihozápadu)
   opravdu vidět. Spolu vyberete, které vymodelovat. Začněte pár nejviditelnějšími.
2. **Podklady.** Ke každé stavbě stáhne fotky z Wikimedia Commons, výřez ortofota ČÚZK s obrysy budov a laserové výšky.
   Vaše vlastní fotky ve složce `fotky/<stavba>/` jsou ještě lepší. Podklady zůstávají jen na vašem počítači.
3. **Model.** Agent (u více staveb tým: koordinátor, modeláři a rešeršér) napíše 3D model ze stavebnice: zdi s okny
   a římsami, střechy, věže, báně, sochy. Model nahradí obecnou budovu ve stejném půdorysu, sousední domy na něj navazují.
4. **Dashboard Před / po** (`npm run pamatky`, http://127.0.0.1:8792, běží jen na vašem počítači): stejný výřez mapy
   bez modelu a s modelem (po kliknutí přepínáte mezerníkem na stejném místě), model ze čtyř stran, fotky a poznámky
   modeláře. U každé stavby kliknete **Schváleno**, **Předělat** s komentářem (agent model opraví) nebo **Později**.
   Schvaluje vždy člověk, ne agent.
5. **Do mapy** jdou jen schválené modely. `pamatky/render_mapa.sh` přepočítá jen čtverce, kterých se týkají,
   a obnoví klikací vrstvu, aby obrys při najetí myší seděl i s věží.

![Radnice v Chrastavě v dashboardu Před / po](priklady/pamatky_radnice.webp)

*Radnice v Chrastavě: z dat obecný dům s červenou střechou, jako model žlutá novorenesanční budova se štítem do náměstí
a hodinovou věží. Obě ukázky jsou rychlé zkušební modely na pár kol ladění; s více koly a vlastními fotkami vyjdou
detailnější.*

Jak moc je detail modelu na mapě vidět, záleží na rozlišení (viz [Základní, nebo detailní rozlišení](#základní-nebo-detailní-rozlišení)):
v detailním je znát i členění oken nebo ciferník, v základním hlavně tvar, střechy a věže. Na velikost webu má model
vliv jen přes rozlišení, ne přes svou složitost.

Velká stavba v plné kvalitě spotřebuje znatelnou část limitu předplatného AI, malý dům nebo socha mnohem méně.
Modely i podklady zůstávají u vás (jsou v `.gitignore`). Podrobný návod je v [pamatky/README.md](pamatky/README.md),
postup pro agenty v [pamatky/ZADANI_MODELARE.md](pamatky/ZADANI_MODELARE.md).

## Data a licence

| zdroj | co z něj je | licence, povinnost |
|---|---|---|
| [OpenStreetMap](https://www.openstreetmap.org/copyright) přes [Overture Maps](https://overturemaps.org/) | budovy, adresy, ulice, voda, využití území, místa | ODbL: uvést „© přispěvatelé OpenStreetMap“ |
| [ČÚZK](https://geoportal.cuzk.cz/): DMP OK, DMR 5G | výšky budov a tvar střech (povrch z leteckých snímků minus terén) | CC BY 4.0: uvést „© ČÚZK“ |
| ČÚZK: DMP 1G | laser 2009–2013: stavby pod stromy, les, stromy, směr hřebene (pomocný, když se stáhne) | CC BY 4.0 |
| ČÚZK: ortofoto | kde je les, barvy polí | CC BY 4.0 |
| ČÚZK: ZABAGED | orná půda, louky, sady | CC BY 4.0 |
| ČÚZK: RÚIAN (volitelné, `nastroje/ruian.py`) | typy budov a počet podlaží | CC BY 4.0 |
| [Terrarium](https://registry.opendata.aws/terrain-tiles/) (AWS Open Data) | terén | s uvedením zdroje |
| jízdní řády GTFS dopravce | MHD | **podmínky konkrétního dopravce si ověřte** |
| [Celostátní sčítání dopravy ŘSD](https://www.rsd.cz/silnice-a-dalnice/scitani-dopravy) (volitelné, `"doprava"` v `mesto.json`) | kolik aut jezdí po které silnici | **podmínky si ověřte**: web ŘSD uvádí CC BY-SA 4.0, u souboru licence není; denní křivka je odhad |
| [Wikidata](https://www.wikidata.org/) (volitelné, `pamatky/`) | seznam kulturních památek pro vlastní modely | CC0 |
| [Wikimedia Commons](https://commons.wikimedia.org/) (volitelné, `pamatky/`) | fotky jako podklad pro modely | různé licence: jen místní podklad, nezveřejňovat |
| [Open-Meteo](https://open-meteo.com/) (volitelné, `"vitr": true` a `"pocasi": true` v `mesto.json`) | skutečný vítr pro kouř z komínů, skutečné počasí v mapě | CC BY 4.0, zdarma jen pro nekomerční použití; prohlížeč návštěvníka se k službě připojuje přímo |

Prohlížeč má zdroje dat v patičce nápovědy, nechte je tam.

**Nikdy neobkreslujte z Google Maps, Apple Maps ani Mapy.cz.** Jejich podmínky to zakazují. Prohlížet si je jako
vodítko je v pořádku. Tvary a barvy berte z ortofota ČÚZK a z vlastních fotek.

Kód je © 2026 Adam Klatovský pod licencí **AGPL-3.0** (soubor `LICENSE`). Kdo ho upraví a pustí jako web, musí zveřejnit
i svoje úpravy a zachovat informaci o autorovi.

## Co potřebujete

- Mac s Apple Silicon (M1 a novější), nebo PC s grafickou kartou. Bez GPU (v cloudu) to jde taky, ale řádově pomaleji.
  Na Windows skripty spouštějte v Git Bash (`sh ./setup.sh`, `sh ./postav.sh`) a před ručním spuštěním
  Pythonu (`novy_mesto.py` apod.) nastavte `export PYTHONUTF8=1`.
- Python 3.9+, Node 18+.
- Disk: malé město jednotky GB, krajské město desítky GB. Detailní rozlišení zhruba dvojnásobek.
- Paměť: na detailní rozlišení aspoň 16 GB (skládání dlaždic jednoho čtverce si vezme až 6 GB).
- Hosting pro statický web. Výsledek je obyčejná složka `site/` s tisíci obrázků, nahrajete ji kamkoli, kde zvládnou
  hodně souborů. Kam a jak, je na vás.

## Jak to funguje

Žádná AI tu nekreslí obrázky. Mapa je vlastní 3D scéna (three.js) vyrenderovaná v prohlížeči bez okna a styl dělají
shadery: stupňované světlo, obrysy, světlé hrany a sjednocená paleta. Mezi dlaždicemi proto nejsou švy a nic se
nevymýšlí. AI (Claude) pomáhá psát pravidla, dívá se na rendery a opravuje, co nesedí.

Město je skládačka čtverců 2,3 × 2,3 km. Každý čtverec se připraví a vyrenderuje zvlášť a sousedé si navzájem
kreslí pás přes šev, takže na sebe navazují.

```
novy_mesto.py   hranice obce -> mesto.json (střed, čtverce, výšky, texty)
fetch_data.py   OpenStreetMap/Overture + terén, místa, části obce -> data*/
dmp_fetch.py    listy výškopisu ČÚZK -> build/dmpok/ (DMP OK), build/dmr/ (DMR 5G), build/dmp/ (laser DMP 1G)
dmp_vysky.py    změřené výšky budov -> assets/dmp_vysky.json
nastroje/       les.py (ortofoto, maska lesa), zabaged.py (pole, louky), pole.py (pole podle barvy)
prep.py         data -> scéna čtverce (budovy, stromy, textury terénu podle ročního období)
render.html     renderer (three.js), render.mjs ho pouští po dlaždicích v Chromiu
dzi.py          dlaždice -> Deep Zoom pyramidy (WebP) do site/tiles/
vanoce.sh       vánoční výzdoba jako průhledná vrstva (jen čtverce s výzdobou)
overlay.py      klikací vrstva: obrysy budov, adresy, ulice, místa, doprava
mhd.py          jízdní řády GTFS -> site/mhd.json (krajské GTFS ořízne na mapu)
road_route.py   trasy autobusů po silnicích pro GTFS bez shapes.txt (např. IDS JMK)
pamatky/        volitelné vlastní modely památek: kandidáti, podklady, stavebnice, náhled, dashboard Před / po
hlaseni/        volitelný server: hlášení nepřesností a administrace /admin
web/           prohlížeč: šablona app.html + styly css/ + skript js/ po částech, web/sestav.py je slepí,
               build_html.py z toho udělá site/index.html
```

## Hlášení nepřesností od lidí (volitelné)

Na mapě si lidé rychle všimnou, co nesedí. Proto je k dispozici i sběr připomínek: v kartě budovy nebo místa je
tlačítko **Nahlásit nepřesnost**, člověk napíše pár slov a vy je pak vidíte v jednoduché administraci na `/admin`
(seskupené podle budovy, s počtem hlášení, odkazem „Na mapě“ a stavy nové / vyřešené / zamítnuté).

Statický web sám hlášení uložit neumí, potřebuje malý server. Hotový je ve složce `hlaseni/` pro Cloudflare Workers
s databází D1 (na malou mapu stačí bezplatný tarif). Jinde to jde taky, `hlaseni/worker.js` je krátký a agent ho
přepíše pro jiný hosting.

1. V `mesto.json` nastavte `"hlaseni": true` a spusťte `.venv/bin/python build_html.py` (v mapě se objeví tlačítko a do `site/`
   přibude `admin.html`).
2. `npm install` (doinstaluje nástroj wrangler, `setup.sh` ho kvůli velikosti vynechává),
   `cp hlaseni/wrangler.example.jsonc wrangler.jsonc`, doplňte název a `npx wrangler d1 create izomapa-hlaseni`
   (vypíše `database_id`, to patří do `wrangler.jsonc`).
3. `npx wrangler d1 migrations apply izomapa-hlaseni --remote`
4. `npx wrangler secret put ADMIN_PASSWORD` (heslo do administrace), `npx wrangler secret put SALT` (dlouhý náhodný řetězec, viz níž) a `npx wrangler deploy`.

Ukládá se jen text hlášení, místo na mapě a otisk (hash) IP adresy kvůli limitu 3 hlášení za hodinu, ne IP samotná
(IPv6 po celých /64; otisk pro limit starší než hodina se smaže při dalším přijatém hlášení, zůstává jen denní otisk proti dvojímu nahlášení).
Bez `"hlaseni": true` se tlačítko nezobrazí a web zůstane čistě statický.

**Nastavte ještě `SALT`:** `npx wrangler secret put SALT` (libovolný dlouhý náhodný řetězec; lokálně v `.dev.vars`).
Bez něj server hlášení nepřijme: z otisku IP se solí známou z kódu by šla IP adresa zpětně dopočítat, kdyby databáze unikla.
Starší verze bez `SALT` fungovala s výchozí solí z kódu: po aktualizaci ho nastavte, jinak mapa na každé hlášení odpoví,
že ho teď nejde přijmout. Před spamem chrání jen limit 3 hlášení za hodinu na IP adresu (`worker.js` umí i Cloudflare
Turnstile přes `TURNSTILE_SECRET`, ale formulář v mapě zatím token neposílá, takže ho nezapínejte).

### Anonymní statistika návštěv (volitelné)

Jazyk rozhraní nemění ukládané hodiny ani ID ovládání; souhrn je překládá až při zobrazení.
Hodiny jsou vždy 0–23 v časové zóně Europe/Prague. Nové volby hledání rozlišují druh (`kind:`)
a vlastní název (`name:`), aby se názvy míst nikdy nepřekládaly. Starší souhrny hledání bez značky
se zobrazují beze změny, protože u nich nelze bezpečně odlišit název od druhu.

Na stejném serveru jde zapnout i souhrnnou statistiku: `"statistika": true` v `mesto.json` a `build_html.py`.
Mapa pak počítá, kolik lidí přišlo, z jakého zařízení a v kolik hodin, co si prohlížejí, na co klikají a co hledají,
a součty jedné návštěvy pošle při odchodu na `/api/stat`. Neukládá cookies, ID návštěvníka ani IP adresu.
Tabulku přidá migrace `hlaseni/migrations/0002_stat.sql` (krok 3 výše, `migrations apply` ji u běžícího serveru doplní),
přehled chrání stejné heslo `ADMIN_PASSWORD`. Přehled otevřete na mapě s `#heat=30` na konci adresy (počet dní, `0` = vše):
heatmapa kliků nebo pohledu a panel se souhrny.
Server přijme jen známé souhrny v pevném tvaru, jen z vlastní adresy mapy (`Origin`) a nejvýš 20 000 zápisů za den.
Adresy z hledání a budovy bez jména se ukládají jen jako druh, ne konkrétně. Endpoint běží, kdykoli je navázaná databáze `DB`,
i bez `"statistika": true`; proti zahlcení pomůže pravidlo Rate limiting v Cloudflare na `/api/stat`.

## Známé pasti

- **Chyby v OpenStreetMap** se do mapy propíšou: kostel na špatném místě, potok pod domy, rybník jako asfalt.
  Oprava je nejlepší přímo v OpenStreetMap, pomůže to všem.
- **Výšky jsou z leteckých snímků ČÚZK** (DMP OK, obnova po dvou letech; rok vypíše `dmp_fetch.py`). Novější stavby v nich
  chybí, ty mají výšku z OpenStreetMap nebo odhad. Malá stavba pod stromy dostane výšku z laseru 2009–2013, nebo odhad.
  Budovy s pochybným měřením jsou v `build/dmp_kontrola.csv`.
- **Švy mezi čtverci.** Po úpravě stavby do 80 m od hranice čtverce přerenderujte i souseda.
- **Celý čtverec, ne pár dlaždic.** Grafická karta může vrátit o odstín jiné barvy, proto se renderuje celý čtverec.
- **Obrys budovy při najetí myší** se počítá z dat. Když změníte tvar nebo výšku stavby, spusťte `overlay.py`
  a obrys zkontrolujte.

## Podpora a kafe

Repozitář dávám k dispozici, jak je. Podporu neposkytuju, na issues a pull requesty se podívám, až budu mít čas.

Když vám repo ušetřilo práci, můžete mi [koupit kafe ☕](https://donate.stripe.com/7sY7sE41Qg0C0DP5TY8g001).
Až bude vaše mapa venku, pošlete mi ji do [katalogu map](https://izomapa.fun/mesta/) (tlačítko „Přidat město“),
rád ji tam zveřejním.

## Prosba: nechte v mapě kredit

Izomapu ladím každý den. Desítky hodin práce na liberecké mapě (zrychlení, rendery, nové vychytávky) průběžně
převádím sem, aby je měl každý zdarma. Rád to dávám dál a jediné, o co prosím, je trochu uznání:

- **Nechte v mapě odkaz „Vytvořeno nástrojem izomapa od Adama Klatovského“** (je v O projektu a v nápovědě).
  Je nenápadný a vaší mapě nijak nepřekáží.
- **Když mapu sdílíte na sociálních sítích,** označte prosím izomapu: Instagram
  [@izomapa.fun](https://www.instagram.com/izomapa.fun/), Facebook [izomapa](https://www.facebook.com/izomapa).
- **Když u sebe něco vylepšíte** (rychlost, render, nová funkce, oprava), pošlete to prosím zpátky jako
  [pull request](https://github.com/adamklatovsky/izomapa/pulls). Já sem dávám svoje vylepšení z Liberce, je fér,
  když se to vrátí a pomůže i ostatním. Stačí obecná část, bez dat a úprav vašeho města.
- Nevydávejte prosím izomapu za vlastní výtvor. Mapa vašeho města je vaše práce, nástroj pod ní je moje.

Nic z toho není podmínka, je to prosba. Kdo ji dodrží, dělá mi radost a dává smysl tomu, že to dál dávám zdarma.

Prosím, nepojmenovávejte svoje projekty „Izomapa“ a nepoužívejte domény izomapa.fun a izomapa.cz. Pojmenujte je po svém městě.

## Verze

Izomapa dostává nové verze, když se sejde více hotových vylepšení. Přehled změn
najdete v [přehledu vydání](https://github.com/adamklatovsky/izomapa/releases).
Před aktualizací si zálohujte vlastní data a úpravy města; podívejte se do poznámek
k vydání, zda je potřeba znovu připravit data nebo vyrenderovat mapu.
