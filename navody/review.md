# Kontrola změny před pull requestem (pro AI agenty)

Kontroluje se rozdíl proti `upstream/main` (nebo `origin/main`): `git diff upstream/main...HEAD`. Kontrola jen
čte a hlásí. Obecné chyby v logice hledej taky, ale hlavně to, co je specifické pro izomapu a obecný reviewer nepozná.

## Kontroly

1. **Žádná data města.** Do PR nepatří `mesto.json`, `mista.json`, `obce/`, nic z `assets/`, `pamatky/*.js|json`
   (kromě `_kit.js`, `_ukazka.js`, `_drobne.js`), `fotky/`, `podklady/`, `podklady-soukrome/`, `build/`, `site/`,
   `data*/`, `.dev.vars`, hesla, klíče. `git diff --stat` a `git status` – co tam nemá být, je nález nejvyšší závažnosti.
2. **Žádný kód konkrétního města ve sdíleném kódu.** Názvy ulic, budov, souřadnice nebo výjimky jednoho města
   v `prep.py`, `overlay.py`, `render.html`, `web/js/` patří do `assets/custom_prep.py` / `assets/custom_models.js`
   (ukázky v `priklady/`), nebo do dat (`assets/upresneni.json`, `mesto.json`).
3. **Struktura zrcadlená s Libercem.** Prohlížeč je `web/js/NN-*.js`, číslo = oddíl, stejně jako v autorově repu
   Liberce, změny se přebírají po souborech. Nepřesouvat kód mezi soubory ani nepřejmenovávat bez dohody s autorem.
   Nový soubor = nové číslo na správném místě.
4. **Windows.** Soubory s češtinou se čtou a zapisují s `encoding='utf-8'`, skripty běží v Git Bash, žádné natvrdo
   `.venv/bin/python` ve skriptech (vzor: `postav.sh`), `PYTHONUTF8=1` ve shellových skriptech.
5. **Cizí texty.** Názvy z OSM, GTFS, Wikidat a texty návštěvníků se do stránky vkládají přes `textContent`, ne
   `innerHTML`; odkazy jen `http(s)`. Server (`hlaseni/worker.js`, `functions/api/`) ověřuje vstupy a SQL má
   vázané parametry.
6. **Render.** Změna `prep.py` nemá bez důvodu měnit scénu: `prep.py` je deterministický, porovnej
   `build/c<i>_<j>/scene.json` před a po na postaveném čtverci. Změna `render.html` znamená nový render celé mapy
   u všech uživatelů (otisk renderu) – má to být v popisu PR.
7. **Výkon prohlížeče.** Změna `web/js/` nebo `doplnky/*/*.js` se měří na postavené mapě s main + touto větví:
   `node nastroje/vykon.mjs "místo=lat,lon,km" …` jednou s doplňkem a jednou bez něj (`bez=id`), na místech, kde
   změna kreslí, v noci (`noc`), když se v noci chová jinak, a při tažení mapy (`posun`). Rozpočet: nejvýš +2 ms JS
   na snímek při 4× zpomaleném CPU; 0 snímků je chyba měření. `drawGround`, `drawOccluded` ani `occluded` se nevolají
   každý snímek pro všechno: plochy do mezipaměti (vzor stopa v doplňku `pole`), zakrytí jen jednou za pár sekund
   a ořez jen u pár velkých objektů (vzor `lode`). Při oddálení, kdy kresba není vidět, doplněk nekreslí ani nepočítá
   (ořez za stromy, masky, plochy): podmínka na přiblížení je na začátku snímku, ne až u každého objektu, a měří se
   i oddálený výřez celé mapy. Čísla patří do popisu PR. Po každém dalším commitu se měření i porovnání `scene.json`
   (bod 6) opakuje na posledním commitu.
8. **Testy a návod.** `./tests/run.sh` a `ruff check .` projdou. Nová volba v `mesto.json` nebo nový nástroj je popsaný v `CLAUDE.md`
   (sekce „Co ladit a jak“) a případně v README.
9. **Stáří dat.** Hlavní zdroj je vždy nejnovější: povrch DMP OK (obnova po 2 letech) s terénem DMR 5G, ortofoto.
   Laser DMP 1G je z let 2009–2013 a smí být jen záloha, kde novější zdroj chybí nebo je nejistý; nikdy podle něj nic
   neubírej (stromy, budovy), co na novějším snímku je. Nástroj vypíše rok použitých dat a `CLAUDE.md` řekne uživateli,
   jak stará data se použijí. Nález: nový kód, který bere DMP 1G jako hlavní zdroj (vrátilo #202, #203, #212, #231).
10. **Velikost dat pro návštěvníka.** `site/overlay.json` stahuje každý návštěvník hned při otevření mapy. Doplněk do něj
   dá jen to nutné; objemná data (stromy kvůli zakrytí, geometrie tras) po čtvercích do `site/doplnky/<id>/…` a stáhnout
   až při přiblížení (vzor `pole`). Velikost `overlay.json` před a po patří do popisu PR; nárůst nad pár kB = nález.
11. **Pro každé město.** Doplněk má fungovat z dat mapy (OSM, Overture, ČÚZK) v běžném městě nebo vesnici, ne jen tam,
   kde někdo ručně obkreslí podklad: ruční data jen jako zpřesnění, `{}` musí stačit (vrátilo #229, #230). Výchozí
   hodnoty ověř i na velkém městě (počet hřišť, rybníků, ulic): pravděpodobnosti a počty takové, aby to nepůsobilo
   přeplněně, a nastavitelné v konfiguraci. Nová viditelná volba dostane otázku v `CLAUDE.md` kroku 3 („Postup pro
   nové město“), ať se agent při stavbě zeptá.
12. **Jeden svět.** Lidé, vozidla a stromy používají modely, které už v šabloně jsou (`web/js/75-chodci.js`,
   `80-vozidla.js`, `stromKresba`), ne vlastní kresby (vrátilo #206).
13. **Ověření na skutečné mapě.** Kromě testů postav mapu (aspoň čtverec) z posledního commitu a porovnej počty
   výstupu s předchozí verzí (sloupy, stromy, místa…): skok o řád znamená chybu, kterou testy nechytí (#218: `else`
   u špatného `if` nechal ze skal kroužky).
14. **Rozsah.** Jedno téma na PR, malý diff. Název česky ve stylu repa („Oprava: …“, „Letadla: …“), v popisu co a proč,
   jak je to ověřené a co ověřené není, podle `.github/pull_request_template.md`. U změny prohlížeče chybí čísla
   výkonu = nález, u změny vzhledu chybí snímky před a po = nález.

## Zpráva

Nálezy seřazené od nejzávažnějšího: `soubor:řádek`, co je špatně, proč to vadí, jak to ověřit nebo opravit.
Na konci verdikt **MŮŽE JÍT** nebo **NEJDŘÍV OPRAVIT** a seznam toho, co jsi nekontroloval.
