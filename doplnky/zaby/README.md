# Žáby

Volitelný doplněk kreslí malé pixelové žáby na souši u rybníků a jezer. Občas poskočí tam a zpět,
bez zvuků. Jde o **ilustrační zvířata, nikoli skutečná pozorování nebo údaje o výskytu**.
Stejné místo a čas dávají všem návštěvníkům stejný pohyb.

## Zapnutí

Do `assets/doplnky/zaby.json` ulož `{}` nebo zkopíruj `priklady/zaby.sample.json`.
Spusť `overlay.py` Pythonem z `.venv` (Windows: `.venv\Scripts\python overlay.py`).
Doplněk se automaticky aktivuje, pokud nepoužíváš explicitní seznam v `assets/doplnky.json`;
v takovém případě do něj přidej také `zaby`. Nový render dlaždic není potřeba.

Žáby patří k vrstvě **Lidé**, kreslí se jen při velkém přiblížení, nikdy v zimě ani při sněhové pokrývce.
V úsporném režimu se kreslí třetina. Zakrývají je domy a stromy; dodatečné stromy se načítají
po čtvercích až při přiblížení k místu. Pokud jejich načtení selže, žáby daného místa zůstanou skryté
a konzole vypíše chybu; opakování načtení lze vyvolat obnovením stránky.
Výběr stromů používá konzervativní dosah 114 m, který pokrývá celé okolí prohledávané zakrývacím API.
Stojící žáby používají uložený ořez: obnova se zařadí při změně pozice, zoomu, sezóny, barev nebo zakrývacích dat,
nebo po dvou sekundách. Provádí se nejvýš jeden ořez za tři snímky, spravedlivě po místech; při prvním přiblížení
se proto žáby objeví postupně. Staré ořezy po změně zakrývacích dat nebo zoomu se nezobrazí.
Pohyb se vzorkuje po 0,1 s a obrázek čekající na obnovu zůstává na své původní pozici.
V popisu zveřejněné mapy označ žáby jako ilustrační.

## Konfigurace

| Klíč | Výchozí | Význam |
|---|---|---|
| `enabled` | `true` | Vypnutí celého doplňku |
| `max_zab` | `32` | Celkový počet míst, celé číslo 0–64 (0 vypne doplněk) |
| `rybniky_ha` | `0.5` | Nejmenší plocha stojaté vody v hektarech; 0 vynechá automatické vody |
| `breh_auto` | `true` | Automatické rozmístění na březích |
| `mista` | `[]` | Ruční body `[lat, lon]` na souši, např. u mokřadu; mají přednost před automatickými |
| `vynechat` | `[]` | Body `[lat, lon]` vynechaných vod (uvnitř nebo do 30 m od vody) |

Automatická voda pochází z `data_all/water.parquet` přes společný helper `nastroje/vody.py`.
Bez tohoto souboru fungují jen ruční místa. Řeky, bazény a čistírny se automaticky nepoužívají,
ostrovy nedostávají automatická místa. Všechny mokřady nejsou v těchto datech: jejich místa zadej ručně.
`vynechat` neodstraňuje výslovně zadaná ruční místa.

Ruční i automatické body musí mít kolem sebe volný kruh pro celý skok, ležet uvnitř mapy,
mimo načtenou vodu, půdorysy budov, kmeny a pás 8 m od os silnic. Místa jsou od sebe alespoň 4 m.
Nevhodný ruční bod build vypíše a vynechá; chybná konfigurace je chyba buildu.
Kontrola překážek závisí na datech mapy (scénách a silnicích), proto rozmístění před zveřejněním prohlédni.
Žáby mají tělo přibližně 35–45 cm, záměrně ilustrační pro čitelnost; jednotka kresby je 5 cm,
skok dosahuje nejvýš 0,6 m od výchozího místa a 0,25 m nad terén.

Pro čistě ruční rozmístění použij `{"breh_auto": false, "mista": [[lat, lon]]}` se skutečnými
číselnými souřadnicemi namísto `lat` a `lon`.
