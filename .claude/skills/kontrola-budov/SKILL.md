---
name: kontrola-budov
description: Kontrola významných budov izomapy proti skutečnosti (nádraží, zastávky, školy, obchody, budovy na náměstí…) – render vedle ortofota ČÚZK, laser, RÚIAN, volné fotky. Použij, když uživatel chce ověřit, jestli budovy v mapě sedí s realitou.
---

Postupuj podle `navody/kontrola_budov.md`. Kontrola jen čte a hlásí, opravy probereš s uživatelem podle sekce
„Co ladit a jak“ v `CLAUDE.md` a pak je zapíšeš najednou (`assets/upresneni.json`, `assets/dominanty.json`) a
pustíš `./postav.sh render`. V Claude Code ji můžeš rozdělit po okruzích mezi agenty `kontrolor-budov`
(běží souběžně, každý jen čte).
