// dashboard památek: fronta modelování. Stavbu provede kroky založení → podklady → model (Claude / Copilot CLI)
// → náhled → snímky před/po. Krok s hotovým výsledkem přeskočí. Po startu serveru je pozastavená (model spotřebuje
// limit předplatného, rozjíždí ji jen uživatel). Stav ukládá do podklady-soukrome/pamatky/fronta.json, výpis běhu do <slug>/beh.log.
import child_process from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path';
import os from 'node:os';
import { prikazCli, ukonciCli } from './pamatky_cli.mjs';

const TAJNE = 'Read(**/.env*),Read(**/.dev.vars*),Read(~/.ssh/**),Read(~/.aws/**),Read(~/.claude/**),Read(~/.config/**),Read(~/.netrc),Read(~/.git-credentials),Read(~/.npmrc),Read(~/.docker/**),Read(~/.kube/**),Read(~/Library/**)';
export const MODELY = ['', 'sonnet', 'opus', 'haiku'];
export const CLI = ['claude', 'copilot'];
const platnyModel = (cli, m) => typeof m === 'string' && (cli === 'claude' ? MODELY.includes(m) : m === '' || /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(m));
export const KROKY = ['zalozeni', 'podklady', 'model', 'nahled', 'snimky'];
const SLUG = /^[a-z0-9-]{1,40}$/;
const jmeno = (f) => path.basename(String(f || ''));

// jedna událost stream-json z claude -p → krátký popis činnosti pro dashboard (null = nic k ukázání)
export function popisUdalosti(e) {
  const t = e?.type === 'assistant' ? (e.message?.content || []).filter((c) => c.type === 'tool_use').pop() : null;
  if (!t) return null;
  const i = t.input || {};
  if (t.name === 'Read') return `čte ${jmeno(i.file_path)}`;
  if (t.name === 'Write') return `píše ${jmeno(i.file_path)}`;
  if (t.name === 'Edit') return `upravuje ${jmeno(i.file_path)}`;
  if (t.name === 'Glob' || t.name === 'Grep') return 'hledá v souborech';
  if (t.name === 'Bash') return /nahled\.mjs/.test(i.command) ? 'spouští náhled' : /podklady_fotky/.test(i.command) ? 'stahuje fotky' : 'spouští příkaz';
  return t.name;
}

export function popisCopilotUdalosti(e) {
  if (e?.type !== 'tool.execution_start') return null;
  const n = e.data?.toolName, a = e.data?.arguments || {};
  return n === 'view' ? `čte ${jmeno(a.path)}` : n || null;
}

// Copilot nemá zápisové nástroje: výsledek zapisuje dashboard, nikdy cesty dodané agentem.
export function vysledekCopilotu(text) {
  const t = String(text || '').trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/, '$1');
  let j; try { j = JSON.parse(t); } catch { throw new Error('Copilot nevrátil platný JSON s modelem a poznámkami'); }
  if (typeof j?.model !== 'string' || !j.model.trim() || typeof j?.poznamky !== 'string' || !j.poznamky.trim()) throw new Error('Copilot nevrátil neprázdné řetězce model a poznamky');
  return j;
}

export class Fronta {
  constructor({ root, spawn = child_process.spawn, modelaru = 1, claude = process.env.IZO_CLAUDE || 'claude', copilot = process.env.IZO_COPILOT || 'copilot' }) {
    Object.assign(this, { root, spawn, claude, copilot, modelaru: Math.max(1, Math.min(3, modelaru | 0 || 1)) });
    this.D = path.join(root, 'podklady-soukrome/pamatky'); fs.mkdirSync(this.D, { recursive: true });
    this.F = path.join(this.D, 'fronta.json');
    this.py = fs.existsSync(path.join(root, '.venv/Scripts/python.exe')) ? '.venv/Scripts/python' : '.venv/bin/python';
    let ul = [], m = '', cli = 'claude', modely = {};
    try { ({ polozky: ul = [], model: m = '', cli = 'claude', modely = {} } = JSON.parse(fs.readFileSync(this.F, 'utf8'))); } catch {}
    this.cli = CLI.includes(cli) ? cli : 'claude';
    this.modely = { claude: platnyModel('claude', modely?.claude ?? m) ? modely?.claude ?? m : '', copilot: platnyModel('copilot', modely?.copilot) ? modely.copilot : '' };
    // po restartu serveru nic neběží: rozpracované zpátky do fronty
    this.polozky = (Array.isArray(ul) ? ul : []).filter((x) => SLUG.test(x?.slug)).map((x) => ({ ...x, ...(x.stav === 'bezi' ? { stav: 'ceka', krok: null } : {}),
      kroky: (x.kroky || []).map(({ od, do: _, ...k }) => (k.stav === 'bezi' ? { ...k, stav: 'ceka' } : { ...k, od, do: _ })) }));
    this.aktivni = false; this.bezi = new Map(); this.zamek = Promise.resolve();
    this.uloz();
  }

  get model() { return this.modely[this.cli]; }
  stav() { return { bezi: this.aktivni, modelaru: this.modelaru, cli: this.cli, model: this.model, modely: this.modely, polozky: this.polozky }; }
  nastavCli(cli) { if (!CLI.includes(cli)) return false; this.cli = cli; this.uloz(); return true; }
  // platí pro další spuštěné stavby; opožděný požadavek UI nesmí změnit model jiného CLI
  nastavModel(m, cli = this.cli) { if (cli !== this.cli || !platnyModel(cli, m)) return false; this.modely[cli] = m; this.uloz(); return true; }
  spust() { this.aktivni = true; this.tik(); }
  pozastav() { this.aktivni = false; }

  uloz() {
    const t = this.F + '.tmp'; fs.writeFileSync(t, JSON.stringify({ cli: this.cli, model: this.modely.claude, modely: this.modely, polozky: this.polozky }, null, 1)); fs.renameSync(t, this.F);
  }

  // nová stavba: založení (sestav.py) hned, je rychlé a nic nestojí; do fronty jde až založená
  // pod zámkem: dvojklik nesmí založit stavbu dvakrát ani přepsat seznam.json souběžně
  pridej(o) { return this.zamkni(() => this.pridejHned(o)); }

  async pridejHned({ slug, adresa, oid, nazev, poznamka }) {
    if (slug !== undefined && !SLUG.test(String(slug))) return { chyba: 'neplatný slug' };
    if (slug && this.polozky.some((x) => x.slug === slug)) return { slug };
    if (slug && !fs.existsSync(path.join(this.root, `pamatky/${slug}.json`))) {
      const r = await this.proved([this.py, ['pamatky/sestav.py', '--novy', slug]]);
      if (r.kod !== 0 || !fs.existsSync(path.join(this.root, `pamatky/${slug}.json`))) return { chyba: r.vystup.trim().split('\n').slice(-3).join('\n') || 'založení selhalo' };
    } else if (!slug) {
      if (!adresa && !oid) return { chyba: 'chybí adresa nebo stavba' };
      if (oid && !/^[\p{L}\p{N} _.-]{1,80}$/u.test(String(oid))) return { chyba: 'neplatné id budovy' };
      const r = await this.proved([this.py, ['pamatky/sestav.py', ...(oid ? ['--oid', String(oid)] : ['--adresa', String(adresa).slice(0, 200)]), ...(nazev ? ['--nazev', String(nazev).slice(0, 120)] : [])]]);
      slug = /slug: ([a-z0-9-]+)/.exec(r.vystup)?.[1];
      if (r.kod !== 0 || !slug) return { chyba: r.vystup.trim().split('\n').slice(-3).join('\n') || 'založení selhalo' };
    }
    if (this.polozky.some((x) => x.slug === slug)) return { slug };
    this.polozky.push(this.nova(slug, { poznamka: String(poznamka || '').slice(0, 2000) }));
    this.uloz(); this.tik();
    return { slug };
  }

  nova(slug, o = {}) {
    return { slug, stav: 'ceka', krok: null, kroky: KROKY.map((id) => ({ id, stav: id === 'zalozeni' ? 'hotovo' : 'ceka' })), akci: 0, posledni: '', chyba: null, modelZnovu: false, ...o };
  }

  // znovu do fronty (Předělat s komentářem, Zkusit znovu)
  zarad(slug, komentar) {
    if (!SLUG.test(String(slug))) return false;
    const k = String(komentar || '').slice(0, 4000), x = this.polozky.find((p) => p.slug === slug);
    if (x?.stav === 'bezi') { x.znovu = true; if (k) x.komentar = k; }
    else if (x?.stav === 'ceka') { if (k) x.komentar = k; }
    else {
      // model, který spadl uprostřed práce, mohl nechat rozpracovaný .js: Zkusit znovu ho nepřeskočí
      const modelZnovu = !!x?.kroky?.some((s) => s.id === 'model' && s.stav === 'chyba');
      const n = this.nova(slug, { poznamka: x?.poznamka || '', komentar: k || (modelZnovu ? x.komentar || '' : ''), modelZnovu });
      if (x) Object.assign(x, n, { znovu: false }); else this.polozky.push(n);
    }
    this.uloz(); this.tik(); return true;
  }

  // pryč z fronty (čekající nebo chybná); soubory stavby zůstávají, stav se pak čte jen z nich
  odeber(slug) {
    const i = this.polozky.findIndex((p) => p.slug === slug);
    if (i < 0 || this.polozky[i].stav === 'bezi') return false;
    this.polozky.splice(i, 1); this.uloz(); return true;
  }

  zastav(slug) {
    const x = this.polozky.find((p) => p.slug === slug); if (!x) return false;
    if (x.stav === 'ceka') { Object.assign(x, { stav: 'chyba', chyba: 'zastaveno' }); this.uloz(); return true; }
    x.zastaveno = true;
    const p = this.bezi.get(slug);
    if (x.krok === 'model') ukonciCli(p, (e) => fs.appendFileSync(path.join(this.D, slug, 'beh.log'), `\n${e}\n`));
    else p?.kill();
    return true;
  }

  tik() {
    if (!this.aktivni) return;
    while (this.bezi.size < this.modelaru) {
      const x = this.polozky.find((p) => p.stav === 'ceka'); if (!x) return;
      Object.assign(x, { stav: 'bezi', cli: this.cli, model: this.model }); this.bezi.set(x.slug, null); this.uloz();
      this.zpracuj(x).catch((e) => Object.assign(x, { stav: 'chyba', krok: null, chyba: String(e?.message || e) })).finally(() => { this.bezi.delete(x.slug); this.uloz(); this.tik(); });
    }
  }

  // jeden proces: výstup do beh.log, u modelu stream-json → průběh; vrátí {kod, vystup}
  proved([cmd, args], x, model = false) {
    // Primární prázdná složka vypne osobní i pluginové hooky bez změny uživatelského nastavení.
    const izolace = model === 'copilot' ? fs.mkdtempSync(path.join(os.tmpdir(), 'izomapa-copilot-')) : null;
    if (izolace) {
      fs.mkdirSync(path.join(izolace, '.github/copilot'), { recursive: true });
      fs.writeFileSync(path.join(izolace, '.github/copilot/settings.json'), '{"disableAllHooks":true}');
    }
    return new Promise((hotovo) => {
      let vystup = '', zbytek = '', odpoved = '', chyba = '';
      const log = x && path.join(this.D, x.slug, 'beh.log');
      const pis = (t) => { vystup += t; if (log) fs.appendFileSync(log, t); };
      let p;
      try {
        if (model) [cmd, args] = prikazCli(/[\\/]/.test(cmd) ? path.resolve(this.root, cmd) : cmd, args);
        p = this.spawn(cmd, args, { cwd: izolace || this.root, detached: (!!model || x?.krok === 'model') && process.platform !== 'win32', env: { ...process.env, PYTHONUTF8: '1',
        ...(model === 'copilot' ? { COPILOT_ALLOW_ALL: 'false', COPILOT_ASSISTED_APPROVAL: 'false' } : {}) }, stdio: ['ignore', 'pipe', 'pipe'] }); }
      catch (e) { hotovo({ kod: -1, vystup: e.message, enoent: e.code === 'ENOENT' }); return; }
      if (x) this.bezi.set(x.slug, p);
      p.stdout.setEncoding?.('utf8'); p.stderr.setEncoding?.('utf8');   // české znaky na hranici bloků
      const radek = (l) => {
        let e; try { e = JSON.parse(l); } catch { pis(l + '\n'); return; }
        if (!e || typeof e !== 'object') { pis(l + '\n'); return; }
        const c = model === 'copilot' ? popisCopilotUdalosti(e) : popisUdalosti(e);
        if (c) { x.akci++; x.posledni = c; pis(`  · ${c}\n`); this.uloz(); }
        if (model === 'copilot') {
          if (e.type === 'assistant.message') { odpoved = e.data?.content || ''; pis(`\n${odpoved}\n`); }
          if (e.type === 'session.error') { chyba = e.data?.message || 'Copilot oznámil chybu'; pis(`\n${chyba}\n`); }
        } else if (e.type === 'result') pis(`\n${e.result || ''}\n`);
      };
      p.stdout.on('data', (d) => {
        if (!model) { pis(String(d)); return; }
        const r = (zbytek + d).split('\n'); zbytek = r.pop();
        for (const l of r) radek(l);
      });
      p.stderr.on('data', (d) => pis(String(d)));
      p.on('error', (e) => hotovo({ kod: -1, vystup: vystup + e.message, enoent: e.code === 'ENOENT' }));
      p.on('close', (kod) => { if (zbytek) radek(zbytek); hotovo({ kod: chyba ? -1 : kod ?? -1, vystup, odpoved }); });
    }).finally(() => { if (izolace) fs.rmSync(izolace, { recursive: true, force: true }); });
  }

  // nemodelové kroky (python, headless Chromium) po jednom, ať se o paměť nepřou
  zamkni(f) { const r = this.zamek.then(f, f); this.zamek = r.catch(() => {}); return r; }

  prompt(x) {
    const d = path.join(this.D, x.slug), md = path.join(d, 'model.md');
    return [`Jsi modelář Dashboard. Stavba: ${x.slug}.`,
      'Postupuj podle pamatky/ZADANI_MODELARE.md, ale jen pro tuhle jednu stavbu: zámek ve frontě ani _hotovo.txt neřeš, frontu řídí dashboard.',
      `Měníš jen pamatky/${x.slug}.js a podklady-soukrome/pamatky/${x.slug}/model.md. Snímky před/po udělá dashboard sám.`,
      x.poznamka && `Poznámka uživatele: ${x.poznamka}`,
      x.komentar && `Uživatel chce model předělat. Jeho komentář k předchozí verzi: ${x.komentar}`,
      x.komentar && fs.existsSync(md) && `Tvoje poznámky k předchozí verzi (model.md):\n${fs.readFileSync(md, 'utf8').slice(0, 6000)}`,
    ].filter(Boolean).join('\n\n');
  }

  copilotPrikaz(x) {
    const s = x.slug;
    const prompt = [this.prompt(x),
      `Kořen projektu je ${this.root}. Všechny relativní cesty v zadání a podkladech vztahuj k tomuto kořeni, nikoli k pracovní složce procesu.`,
      'Než začneš, přečti celé pamatky/ZADANI_MODELARE.md, pamatky/README.md, pamatky/_kit.js a pamatky/_ukazka.js. Měřítko podle rozliseni v mesto.json.',
      `Podklady jsou v podklady-soukrome/pamatky/${s}/podklad.md a souborech, na které odkazuje; pro předělávku přečti i pamatky/${s}.js.`,
      'V tomto běhu máš jen nástroj view pro čtení souborů, obrázků a adresářů. Nic nezapisuj ani nespouštěj. Náhled a snímky spustí dashboard po tvé odpovědi.',
      'Vrať jako poslední odpověď pouze JSON objekt {"model":"úplný zdroj ES modulu","poznamky":"poznámky modeláře v Markdownu"}. Žádné diffy, zkrácení ani zástupné části kódu. Dashboard zapíše model a model.md za tebe. Pokud model nemůžeš vytvořit, vysvětli důvod a nevydávej neúplný model za hotový.',
    ].join('\n\n');
    const tajne = ['**/.env*', '**/.dev.vars*', '**/.git/**', '**/.copilot/**', '~/.ssh/**', '~/.aws/**', '~/.claude/**', '~/.copilot/**', '~/.config/**', '~/.netrc', '~/.git-credentials', '~/.npmrc', '~/.docker/**', '~/.kube/**', '~/Library/**'];
    return [this.copilot, ['-p', prompt, '--output-format', 'json', '--no-color', '--no-custom-instructions', '--disable-builtin-mcps', '--disallow-temp-dir', '--no-ask-user', '--trust-folder', '--allow-all-paths',
      '--available-tools=view', '--allow-tool', `read(${path.join(this.root, '**')})`, '--deny-tool', 'write', '--deny-tool', 'shell',
      ...tajne.flatMap((p) => ['--deny-tool', `read(${p})`]), ...(x.model ? ['--model', x.model] : [])]];
  }

  async zpracuj(x) {
    const s = x.slug, js = path.join(this.root, `pamatky/${s}.js`);
    fs.mkdirSync(path.join(this.D, s), { recursive: true }); fs.writeFileSync(path.join(this.D, s, 'beh.log'), '');
    Object.assign(x, { chyba: null, akci: 0, posledni: '', zastaveno: false, znovu: false });
    const krok = (id) => x.kroky.find((k) => k.id === id);
    const selhal = (id, zprava) => { Object.assign(krok(id), { stav: 'chyba', do: Date.now() }); Object.assign(x, { stav: 'chyba', chyba: x.zastaveno ? 'zastaveno' : zprava }); };
    const posledni = (v) => v.trim().split('\n').slice(-4).join('\n');
    const P = (skript) => [this.py, [skript, s]], N = (skript) => [process.execPath, [skript, s]];
    const plan = {
      podklady: fs.existsSync(path.join(this.D, s, 'podklad.md')) ? null
        : ['pamatky/podklady_fotky.py', 'pamatky/podklady_orto.py', 'pamatky/podklady_laser.py', 'pamatky/podklady_md.py'].map(P),
      model: fs.existsSync(js) && !x.komentar && !x.modelZnovu ? null : x.cli,
      nahled: [N('pamatky/nahled.mjs')],
      snimky: [N('pamatky/pred_po.mjs')],
    };
    for (const id of KROKY.slice(1)) {
      const k = krok(id); x.krok = id; Object.assign(k, { stav: 'bezi', od: Date.now(), do: null }); this.uloz();
      fs.appendFileSync(path.join(this.D, s, 'beh.log'), `\n== ${id} ==\n`);
      if (plan[id] === null) { Object.assign(k, { stav: 'preskoceno', do: Date.now() }); continue; }
      if (id === 'model') {
        const pred = fs.existsSync(js) ? fs.statSync(js).mtimeMs : 0;
        const at = ['Read(./**)', 'Glob(./**)', 'Grep(./**)', `Edit(pamatky/${s}.js)`, `Write(pamatky/${s}.js)`, `Edit(podklady-soukrome/pamatky/${s}/**)`, `Write(podklady-soukrome/pamatky/${s}/**)`,
          `Bash(node pamatky/nahled.mjs ${s}:*)`, `Bash(${this.py} pamatky/podklady_fotky.py ${s}:*)`].join(',');
        const prikaz = x.cli === 'copilot' ? this.copilotPrikaz(x) : [this.claude, ['-p', this.prompt(x), '--agent', 'modelar', '--permission-mode', 'dontAsk', '--allowedTools', at,
          // jen nastavení repa: povolení z ~/.claude a settings.local.json (git, curl…) by modelář jinak zdědil
          '--setting-sources', 'project', '--disallowedTools', TAJNE, ...(x.model ? ['--model', x.model] : []), '--output-format', 'stream-json', '--verbose']];
        const r = await this.proved(prikaz, x, x.cli);
        if (r.enoent) { selhal(id, `${x.cli} není nainstalovaný (příkaz ${prikaz[0]})`); return; }
        if (r.kod !== 0) { selhal(id, `modelář skončil chybou ${r.kod}: ${posledni(r.vystup)}`); return; }
        if (x.zastaveno) { selhal(id, 'zastaveno'); return; }
        if (x.cli === 'copilot') {
          let j; try { j = vysledekCopilotu(r.odpoved); } catch (e) { selhal(id, e.message); return; }
          const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'izomapa-model-')), soubor = path.join(temp, 'model.mjs');
          try {
            fs.writeFileSync(soubor, j.model);
            // --check kód nespouští; import i výchozí funkci ověří až izolovaný prohlížeč.
            child_process.execFileSync(process.execPath, ['--check', soubor], { stdio: ['ignore', 'pipe', 'pipe'] });
            const n = await this.zamkni(() => x.zastaveno ? { kod: -1, vystup: 'zastaveno' }
              : this.proved([process.execPath, ['pamatky/nahled.mjs', s, `--model-file=${soubor}`]], x));
            if (n.kod !== 0 || x.zastaveno) { selhal(id, `Ověření modelu selhalo: ${posledni(n.vystup)}`); return; }
          } catch (e) { selhal(id, `Ověření modelu selhalo: ${String(e.stderr || e.message)}`); return; }
          finally { fs.rmSync(temp, { recursive: true, force: true }); }
          fs.writeFileSync(path.join(this.D, s, 'model.md'), j.poznamky);
          fs.writeFileSync(js, j.model);
          plan.nahled = null; // náhled už proběhl s kandidátem, který se teprve teď uloží
        }
        if (!fs.existsSync(js) || fs.statSync(js).mtimeMs === pred) { selhal(id, `model pamatky/${s}.js nevznikl ani se nezměnil (důvod v podklady-soukrome/pamatky/${s}/model.md)`); return; }
      } else {
        for (const c of plan[id]) {
          const r = await this.zamkni(() => (x.zastaveno ? { kod: -1, vystup: '' } : this.proved(c, x)));
          if (r.kod !== 0) { selhal(id, `${c[1][0]} skončil chybou: ${posledni(r.vystup)}`); return; }
        }
      }
      if (x.zastaveno) { selhal(id, 'zastaveno'); return; }
      Object.assign(k, { stav: 'hotovo', do: Date.now() });
    }
    Object.assign(x, { stav: 'hotovo', krok: null, komentar: x.znovu ? x.komentar : '' });
    if (x.znovu) Object.assign(x, this.nova(s, { poznamka: x.poznamka, komentar: x.komentar }));
  }
}
