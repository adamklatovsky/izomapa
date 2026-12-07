## Co a proč

<!-- Co se mění a proč. Jedno téma na PR, bez dat a úprav města (navody/review.md). -->

## Jak to vypadá

<!-- U změny vzhledu (render, prohlížeč, doplněk) snímky před a po ze stejného místa, jinak smaž.
     Snímky (jen mapa, bez ovládání): node nastroje/vykon.mjs "místo=lat,lon,km" okno=900x600 snimky=pred bez=<id>
     a totéž se snimky=po bez bez=. Změna renderu: snimky=pred před ./postav.sh render, snimky=po po něm.
     Obrázky nepatří do větve PR: přetáhni je do popisu ve webu GitHubu, nebo je nahraj do samostatné větve
     ve svém forku a odkaž https://raw.githubusercontent.com/<fork>/<commit>/<soubor>. -->

## Jak je to ověřené

- [ ] `./tests/run.sh` a `ruff check .` prošly
- [ ] změna `prep.py`: `scene.json` postaveného čtverce před a po (`cmp`), případně proč se mění
- [ ] změna `render.html`: znamená nový render celé mapy u všech uživatelů
- [ ] doplněk: funguje z dat mapy (`{}` stačí), velikost `site/overlay.json` před a po: … kB → … kB
- [ ] nová data: rok použitých dat, hlavní zdroj DMP OK / DMR 5G / ortofoto, laser DMP 1G jen záloha

## Výkon prohlížeče

<!-- Vyplň, když se mění web/js/ nebo doplnky/*/*.js, jinak smaž. Měřeno na main + této větvi, na posledním commitu:
     node nastroje/vykon.mjs "místo=lat,lon,km" …            (s doplňkem)
     node nastroje/vykon.mjs "místo=lat,lon,km" … bez=<id>   (bez něj; podle potřeby i noc a posun)
     Rozpočet: nejvýš +2 ms JS na snímek při 4× zpomaleném CPU (navody/review.md, bod 7). -->

| místo (mapa, lat,lon,km) | bez změny | se změnou |
|---|---|---|
| | ms | ms |

## Co ověřené není

<!-- Prohlížeče, zařízení, města nebo případy, které jsi nezkoušel. -->
