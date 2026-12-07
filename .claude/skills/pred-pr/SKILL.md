---
name: pred-pr
description: Příprava změny obecného kódu izomapy na pull request do adamklatovsky/izomapa – testy, kontrola diffu podle pravidel projektu (žádná data města, žádný kód jednoho města ve sdíleném kódu, struktura zrcadlená s Libercem), název a popis PR. Použij, než pošleš vylepšení šablony autorovi.
---

1. Změna je ve vlastní větvi z `upstream/main` (fork, ne přímo `main`), jedno téma na větev.
2. `./tests/run.sh` projde. Změna `prep.py`: porovnej `scene.json` postaveného čtverce před a po.
   Změna `web/js/` nebo doplňku: změř `nastroje/vykon.mjs` s ním a bez něj (`navody/review.md`, bod 7), nejvýš +2 ms na snímek.
   Obojí znovu na posledním commitu, i po drobném úklidu.
3. Projdi diff podle `navody/review.md` (v Claude Code agent `reviewer`). Nálezy oprav, nebo je napiš do popisu PR.
4. Název česky ve stylu repa („Oprava: …“, „Letadla: …“). Popis napiš podle `.github/pull_request_template.md`
   (`gh pr create --body-file` šablonu sám nepoužije): co a proč, jak je to ověřené, u změny `web/js/` nebo doplňku
   tabulka výkonu se skutečnými čísly z `nastroje/vykon.mjs` (bez změny / se změnou), a co ověřené není. Nevyplněnou
   sekci smaž, nenechávej prázdnou tabulku ani komentáře šablony.
   U změny vzhledu přidej snímky před a po ze stejného místa (`nastroje/vykon.mjs … okno=900x600 snimky=složka`,
   doplněk: `bez=id` pro stav před; render: snímek před `./postav.sh render` a po něm).
   Obrázky do větve PR nedávej: nahraj je do samostatné větve ve forku (bez historie kódu, např. `pr-obrazky`)
   a v popisu je odkaž přes `https://raw.githubusercontent.com/<fork>/<commit>/<soubor>`. Před vložením si je prohlédni.
5. PR otevři, jen když o to uživatel požádá.
