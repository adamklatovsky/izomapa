# Server společné tabulky doplňku Rallye

Volitelný. Bez `server_url` vede každý prohlížeč časy sám (localStorage) a soupeřem je vlastní nejlepší jízda nebo automat.
Se serverem mají **připravené tratě** (z `assets/doplnky/rallye.json`) společnou TOP 10 a přízrak nejrychlejší jízdy. Vlastní
a sdílené tratě tabulku nemají, server by jinak plnily stovky tabulek.

`server_url` je základ adresy (např. `/api/rallye`), hra k němu přidává:

- `GET <server_url>/top?trat=<id>` → `{ ok: true, top: [{ j, t, s: [m1, m2, m3], d }], duch: { j, t } | null }`
  (nejvýš 10 řádků podle času `t` v sekundách; `j` jméno, `s` mezičasy, `d` čas zápisu `RRRR-MM-DD HH:MM:SS` v UTC)
- `GET <server_url>/duch?trat=<id>&t=<čas rekordu>` → `{ ok: true, j, t, stopa: [x, y, směr, x, y, směr, …] }`, bez rekordu 404.
  Stopa je jízda po 0,1 s: poloha v decimetrech a směr v setinách radiánu, celá čísla. `t` v adrese jen obchází cache.
- `POST <server_url>/zapis` s JSON `{ trat, delka, jmeno, t, mezi: [m1, m2, m3], stopa }` →
  `{ ok: true, zlepseni, jmeno, nej, poradi, top, duch }`, chyba `{ ok: false, err: "text pro hráče" }`

Jedno jméno má na trati jeden řádek s nejlepším časem (jména se porovnávají bez diakritiky a velikosti písmen). Jméno je cizí text:
server ho očistí (písmena, číslice, mezera a `. _ -`, nejvýš 12 znaků), hra ho do stránky vkládá jen jako text.

Server má odmítnout nevěrohodné záznamy: id trati `[a-z0-9-]{1,40}`, délka 300 m až 300 km, průměr nejvýš 40 m/s (`t ≥ delka / 40`),
čas do hodiny, rostoucí mezičasy menší než cílový čas, stopa dlouhá jako jízda. Hra běží v prohlížeči, takže to není ochrana proti
cílenému podvodu, jen proti chybám a hrubým nesmyslům. Podvodný nebo nevhodný záznam smažte v úložišti ručně.

Vzorová implementace pro Cloudflare Pages Functions + KV: `cloudflare/[akce].js` (test `tests/test-rallye.mjs`).
