# Kontrola významných budov (pro AI agenty)

Ověř, jestli významné budovy v postavené mapě odpovídají skutečnosti: nádraží a zastávky, školy, obchody,
úřady, kostely, budovy na náměstí, sportoviště, hasiči, nemocnice. Kontrola jen čte a hlásí, nic neopravuje.
Opravy navrhni koordinátorovi (hlavnímu agentovi), ten je probere s uživatelem.

## Zadání

Koordinátor ti dá okruh, třeba „školy“, „náměstí v X“ nebo „nádraží a autobusové zastávky“. Bez zadání vezmi
nejvýraznější budovy z celé mapy, nejvýš 15.

## Postup

1. **Seznam:** najdi budovy daného okruhu v datech: `data_all/building.parquet` (třída, název),
   `data_all/address.parquet`, `assets/ruian_budovy.json` (způsob využití, podlaží). Dál `assets/dominanty.json`
   a `assets/upresneni.json` (co už je ručně upravené) a `mista.json`. Když data nestačí, použij OSM přes Overpass,
   s `User-Agent: izomapa-kontrola/1.0`, bez jména a kontaktu autora šablony.
2. **Mapa:** `.venv/bin/python nastroje/vyrez_orto.py lat lon r výstup [season]` udělá výřez renderu a ortofota
   ČÚZK kolem bodu. Výstupy dávej do `build/kontrola/`. Výřezy si opravdu prohlédni.
   Když běží náhled (http://127.0.0.1:8000, odkaz `#leto@lat,lon,km`), zkontroluj i kartu budovy: název a typ.
3. **Skutečnost** ber z těchto zdrojů:
   - ortofoto ČÚZK (střecha, půdorys, barvy, plochy kolem budovy);
   - výšky ČÚZK (`build/dmp_kontrola.csv`, `assets/dmp_vysky.json`, zdroj u budovy v `build/dmp_vysky.json`);
   - RÚIAN (podlaží);
   - u památek Památkový katalog;
   - volně licencované fotky z Wikimedia Commons (uveď licenci);
   - fotky od uživatele (`fotky/`).
   **Nikdy** nepoužívej Google Maps, Apple Maps ani Mapy.cz.
   Laser bývá starší než nová stavba. Když nesedí s ortofotem, platí ortofoto a napiš to.
4. **Co kontrolovat:**
   - budova chybí, je navíc nebo je zdvojená;
   - tvar střechy (sedlová, valbová, plochá, mansardová) a směr hřebene;
   - podlaží a výška, barva zdí a střechy;
   - věže, podloubí, přístřešky;
   - plochy kolem budovy: parkoviště, dvůr, nástupiště, hřiště (zpevněné, nebo tráva?);
   - název a typ v kartě.

   Okolí, které s budovou souvisí (hřiště školy, parkoviště obchodu), patří ke kontrole taky.
5. **Viditelnost:** mapa se kreslí od jihozápadu, vidět jsou jen jižní a západní stěny. Vady na severní a
   východní straně hlas jako drobné.

## Zpráva

Seznam nálezů seřazený podle toho, jak moc jsou na mapě vidět. U každého uveď:
- objekt a jeho lat/lon;
- co je v mapě;
- co je ve skutečnosti a podle jakého zdroje;
- závažnost (výrazné / drobné);
- návrh opravy:
  - konkrétní fragment JSON pro `assets/upresneni.json` (`b`, `custom_bld`, `skryt_budovy`, `plochy`),
  - nebo pro `assets/dominanty.json` (`spec`),
  - nebo „oprava v OSM“,
  - nebo „potřebuje změnu sdíleného kódu: …“.

Přilož cesty k výřezům. Stručně uveď i to, co sedí, a to, co jsi nekontroloval. Odhady označ jako odhady a nic si
nevymýšlej. Pro postup oprav použij sekci „Co ladit a jak“ v `CLAUDE.md`.
