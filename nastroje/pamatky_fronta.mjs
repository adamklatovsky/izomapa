// dashboard památek: fronta modelování. Stavbu provede kroky založení → podklady → model (claude -p nebo grok -p, role modelář)
// → náhled → snímky před/po. Krok s hotovým výsledkem přeskočí. Po startu serveru je pozastavená (model spotřebuje
// limit předplatného, rozjíždí ji jen uživatel). Stav ukládá do podklady-soukrome/pamatky/fronta.json, výpis běhu do <slug>/beh.log.
import child_process from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TAJNE = 'Read(**/.env*),Read(**/.dev.vars*),Read(~/.ssh/**),Read(~/.aws/**),Read(~/.claude/**),Read(~/.config/**),Read(~/.netrc),Read(~/.git-credentials),Read(~/.npmrc),Read(~/.docker/**),Read(~/.kube/**),Read(~/Library/**)';
export const NASTROJE = ['claude', 'grok'];
export const MODELY = { claude: ['', 'sonnet', 'opus', 'haiku'], grok: ['grok-4.7', 'grok-4.6', 'grok-4.5'] };
export const MODEL_VYCHOZI = { claude: '', grok: 'grok-4.7' };
// UI a fronta drží holé id; grok --model dostane Fast vypnutý (levnější tarif), CLI nemá --fast
export const modelGroka = (m) => `${m || MODEL_VYCHOZI.grok}[fast=false]`;
export const KROKY = ['zalozeni', 'podklady', 'model', 'nahled', 'snimky'];
const SLUG = /^[a-z0-9-]{1,40}$/;
const jmeno = (f) => path.basename(String(f || ''));
const soubor = (i) => i.file_path || i.path || i.target_file || i.target_directory || '';
const prikazZArgs = (a) => {
  if (!a) return '';
  if (typeof a === 'string') { try { a = JSON.parse(a); } catch { return a; } }
  return String(a.command || a.cmd || '');
};

// grok, jinak agent; IZO_GROK přepíše cestu. Hledá i ~/.local/bin a ~/.grok/bin, dashboard z npm PATH grok často nevidí.
export function prikazGroka(env = process.env) {
  if (env.IZO_GROK) return env.IZO_GROK;
  const win = process.platform === 'win32';
  const pripony = win ? ['.exe', '.cmd', '.bat', ''] : [''];
  const dirs = [...String(env.PATH || '').split(path.delimiter), path.join(os.homedir(), '.local', 'bin'), path.join(os.homedir(), '.grok', 'bin')];
  for (const jm of ['grok', 'agent']) {
    for (const d of dirs) {
      if (!d) continue;
      for (const p of pripony) {
        const f = path.join(d, jm + p);
        try { fs.accessSync(f, fs.constants.X_OK); return f; } catch { /* další */ }
      }
    }
  }
  return 'grok';
}

const GROK_NASTROJ = { read: 'Read', write: 'Write', edit: 'Edit', glob: 'Glob', grep: 'Grep', shell: 'Bash', bash: 'Bash',
  read_file: 'Read', write_file: 'Write', search_replace: 'Edit', run_terminal_command: 'Bash' };

function nastrojUdalosti(e) {
  if (e?.type === 'assistant') return (e.message?.content || []).filter((c) => c.type === 'tool_use').pop() || null;
  if (e?.type !== 'tool_call' || (e.subtype && e.subtype !== 'started')) return null;
  const tc = e.tool_call || {};
  if (tc.readToolCall) return { name: 'Read', input: { file_path: tc.readToolCall.args?.path } };
  if (tc.shellToolCall) return { name: 'Bash', input: { command: tc.shellToolCall.args?.command } };
  if (tc.writeToolCall) return { name: 'Write', input: { file_path: tc.writeToolCall.args?.path } };
  if (tc.editToolCall) return { name: 'Edit', input: { file_path: tc.editToolCall.args?.path } };
  if (tc.function) {
    let a = tc.function.arguments; if (typeof a === 'string') { try { a = JSON.parse(a); } catch { a = {}; } }
    const n = String(tc.function.name || '');
    return { name: GROK_NASTROJ[n] || GROK_NASTROJ[n.toLowerCase()] || n, input: a || {} };
  }
  if (e.toolName || e.rawInput) {
    const n = String(e.toolName || e.title || '');
    return { name: GROK_NASTROJ[n] || GROK_NASTROJ[n.toLowerCase()] || n, input: e.rawInput || {} };
  }
  return null;
}

const MODELAR_VYCHOZI = `Jsi modelář vlastních modelů památek v projektu izomapa. Než začneš, přečti si celé pamatky/ZADANI_MODELARE.md, pamatky/README.md, pamatky/_kit.js a pamatky/_ukazka.js. Měníš jen pamatky/<slug>.js a podklady-soukrome/pamatky/<slug>/model.md. Nikdy neschvaluj a nezapisuj rozhodnuti.json. Nic necommituj, nenasazuj, nepushuj.`;
// pokyny Groka ber z checkoutu, ze kterého běží dashboard; IZO_ROOT může být jiný checkout s daty
const KOREN_KODU = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// grok --agent v headless režimu session nespustí; pokyny modeláře jdou do promptu a --rules
export function pokynyModelare(root) {
  try {
    const t = fs.readFileSync(path.join(root, '.claude/agents/modelar.md'), 'utf8').replace(/^---[\s\S]*?---\s*/, '').trim();
    if (t) return t;
  } catch { /* soubor chybí: výchozí pokyny */ }
  return MODELAR_VYCHOZI;
}

function pokynyGroka(root) {
  const soubor = path.join(KOREN_KODU, '.claude/agents/modelar.md');
  return fs.existsSync(soubor) ? pokynyModelare(KOREN_KODU) : pokynyModelare(root);
}

// jedna událost stream-json z claude -p nebo grok -p → krátký popis činnosti pro dashboard (null = nic k ukázání)
export function popisUdalosti(e) {
  const t = nastrojUdalosti(e);
  if (!t) return null;
  const i = t.input || {};
  if (t.name === 'Read') return `čte ${jmeno(soubor(i))}`;
  if (t.name === 'Write') return `píše ${jmeno(soubor(i))}`;
  if (t.name === 'Edit') return `upravuje ${jmeno(soubor(i))}`;
  if (t.name === 'Glob' || t.name === 'Grep') return 'hledá v souborech';
  if (t.name === 'Bash') { const c = prikazZArgs(i) || i.command || ''; return /nahled\.mjs/.test(c) ? 'spouští náhled' : /podklady_fotky/.test(c) ? 'stahuje fotky' : 'spouští příkaz'; }
  return t.name;
}

export class Fronta {
  constructor({ root, spawn = child_process.spawn, modelaru = 1, claude = process.env.IZO_CLAUDE || 'claude', grok = prikazGroka() }) {
    Object.assign(this, { root, spawn, claude, grok, modelaru: Math.max(1, Math.min(3, modelaru | 0 || 1)) });
    this.D = path.join(root, 'podklady-soukrome/pamatky'); fs.mkdirSync(this.D, { recursive: true });
    this.F = path.join(this.D, 'fronta.json');
    this.py = fs.existsSync(path.join(root, '.venv/Scripts/python.exe')) ? '.venv/Scripts/python' : '.venv/bin/python';
    let ul = [], m = '', n = 'claude'; try { ({ polozky: ul = [], model: m = '', nastroj: n = 'claude' } = JSON.parse(fs.readFileSync(this.F, 'utf8'))); } catch {}
    this.nastroj = NASTROJE.includes(n) ? n : 'claude';
    this.model = MODELY[this.nastroj].includes(m) ? m : MODEL_VYCHOZI[this.nastroj];
    // po restartu serveru nic neběží: rozpracované zpátky do fronty
    this.polozky = (Array.isArray(ul) ? ul : []).filter((x) => SLUG.test(x?.slug)).map((x) => ({ ...x, ...(x.stav === 'bezi' ? { stav: 'ceka', krok: null } : {}),
      kroky: (x.kroky || []).map(({ od, do: _, ...k }) => (k.stav === 'bezi' ? { ...k, stav: 'ceka' } : { ...k, od, do: _ })) }));
    this.aktivni = false; this.bezi = new Map(); this.zamek = Promise.resolve();
    this.uloz();
  }

  stav() { return { bezi: this.aktivni, modelaru: this.modelaru, nastroj: this.nastroj, model: this.model, polozky: this.polozky }; }
  // nástroj modeláře (claude / grok); platí pro další spuštěné stavby, model se srovná na volby toho nástroje
  nastavNastroj(n) {
    if (!NASTROJE.includes(n)) return false;
    this.nastroj = n;
    if (!MODELY[n].includes(this.model)) this.model = MODEL_VYCHOZI[n];
    this.uloz(); return true;
  }
  // model modeláře (Claude: '' = výchozí model claude; Grok: grok-4.7 / 4.6 / 4.5); platí pro další spuštěné stavby
  nastavModel(m) { if (!MODELY[this.nastroj].includes(m)) return false; this.model = m; this.uloz(); return true; }
  spust() { this.aktivni = true; this.tik(); }
  pozastav() { this.aktivni = false; }

  uloz() {
    const t = this.F + '.tmp'; fs.writeFileSync(t, JSON.stringify({ nastroj: this.nastroj, model: this.model, polozky: this.polozky }, null, 1)); fs.renameSync(t, this.F);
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
    x.zastaveno = true; this.bezi.get(slug)?.kill(); return true;
  }

  tik() {
    if (!this.aktivni) return;
    while (this.bezi.size < this.modelaru) {
      const x = this.polozky.find((p) => p.stav === 'ceka'); if (!x) return;
      x.stav = 'bezi'; this.bezi.set(x.slug, null); this.uloz();
      this.zpracuj(x).catch((e) => Object.assign(x, { stav: 'chyba', krok: null, chyba: String(e?.message || e) })).finally(() => { this.bezi.delete(x.slug); this.uloz(); this.tik(); });
    }
  }

  // jeden proces: výstup do beh.log, u modelu stream-json → průběh; vrátí {kod, vystup}
  proved([cmd, args], x, model = false) {
    return new Promise((hotovo) => {
      let vystup = '', zbytek = '';
      const log = x && path.join(this.D, x.slug, 'beh.log');
      const pis = (t) => { vystup += t; if (log) fs.appendFileSync(log, t); };
      let p;
      try { p = this.spawn(cmd, args, { cwd: this.root, env: { ...process.env, PYTHONUTF8: '1' }, stdio: ['ignore', 'pipe', 'pipe'] }); }
      catch (e) { hotovo({ kod: -1, vystup: e.message, enoent: e.code === 'ENOENT' }); return; }
      if (x) this.bezi.set(x.slug, p);
      p.stdout.setEncoding?.('utf8'); p.stderr.setEncoding?.('utf8');   // české znaky na hranici bloků
      p.stdout.on('data', (d) => {
        if (!model) { pis(String(d)); return; }
        const r = (zbytek + d).split('\n'); zbytek = r.pop();
        for (const l of r) {
          let e; try { e = JSON.parse(l); } catch { pis(l + '\n'); continue; }
          const c = popisUdalosti(e);
          if (c) { x.akci++; x.posledni = c; pis(`  · ${c}\n`); this.uloz(); }
          if (e.type === 'result') pis(`\n${e.result || ''}\n`);
        }
      });
      p.stderr.on('data', (d) => pis(String(d)));
      p.on('error', (e) => hotovo({ kod: -1, vystup: vystup + e.message, enoent: e.code === 'ENOENT' }));
      p.on('close', (kod) => hotovo({ kod: kod ?? -1, vystup }));
    });
  }

  // nemodelové kroky (python, headless Chromium) po jednom, ať se o paměť nepřou
  zamkni(f) { const r = this.zamek.then(f, f); this.zamek = r.catch(() => {}); return r; }

  prompt(x, grok = false) {
    const d = path.join(this.D, x.slug), md = path.join(d, 'model.md');
    return [grok && pokynyGroka(this.root),
      `Jsi modelář Dashboard. Stavba: ${x.slug}.`,
      'Postupuj podle pamatky/ZADANI_MODELARE.md, ale jen pro tuhle jednu stavbu: zámek ve frontě ani _hotovo.txt neřeš, frontu řídí dashboard.',
      `Měníš jen pamatky/${x.slug}.js a podklady-soukrome/pamatky/${x.slug}/model.md. Snímky před/po udělá dashboard sám.`,
      x.poznamka && `Poznámka uživatele: ${x.poznamka}`,
      x.komentar && `Uživatel chce model předělat. Jeho komentář k předchozí verzi: ${x.komentar}`,
      x.komentar && fs.existsSync(md) && `Tvoje poznámky k předchozí verzi (model.md):\n${fs.readFileSync(md, 'utf8').slice(0, 6000)}`,
    ].filter(Boolean).join('\n\n');
  }

  prikazModelu(s, x) {
    const soubory = ['Read(./**)', 'Glob(./**)', 'Grep(./**)', `Edit(pamatky/${s}.js)`, `Write(pamatky/${s}.js)`, `Edit(podklady-soukrome/pamatky/${s}/**)`, `Write(podklady-soukrome/pamatky/${s}/**)`];
    if (this.nastroj === 'grok') {
      // grok --agent headless nespustí, --setting-sources a --verbose nezná
      // Grok má plná práva: headless běh se nemůže zeptat a model jinak zastaví i běžné příkazy jako ls a node.
      return [this.grok, ['-p', this.prompt(x, true), '--rules', pokynyGroka(this.root), '--permission-mode', 'bypassPermissions',
        '--always-approve', '--model', modelGroka(this.model), '--output-format', 'stream-json']];
    }
    const allow = [...soubory, `Bash(node pamatky/nahled.mjs ${s}:*)`, `Bash(${this.py} pamatky/podklady_fotky.py ${s}:*)`];
    return [this.claude, ['-p', this.prompt(x), '--agent', 'modelar', '--permission-mode', 'dontAsk', '--allowedTools', allow.join(','),
      // jen nastavení repa: povolení z ~/.claude a settings.local.json (git, curl…) by modelář jinak zdědil
      '--setting-sources', 'project', '--disallowedTools', TAJNE, ...(this.model ? ['--model', this.model] : []), '--output-format', 'stream-json', '--verbose']];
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
      model: fs.existsSync(js) && !x.komentar && !x.modelZnovu ? null : this.nastroj,
      nahled: [N('pamatky/nahled.mjs')],
      snimky: [N('pamatky/pred_po.mjs')],
    };
    for (const id of KROKY.slice(1)) {
      const k = krok(id); x.krok = id; Object.assign(k, { stav: 'bezi', od: Date.now(), do: null }); this.uloz();
      fs.appendFileSync(path.join(this.D, s, 'beh.log'), `\n== ${id} ==\n`);
      if (plan[id] === null) { Object.assign(k, { stav: 'preskoceno', do: Date.now() }); continue; }
      if (id === 'model') {
        const pred = fs.existsSync(js) ? fs.statSync(js).mtimeMs : 0;
        const prikaz = this.nastroj, cmd = this.prikazModelu(s, x);
        const r = await this.proved(cmd, x, true);
        if (r.enoent) { selhal(id, `${prikaz} není nainstalovaný (příkaz ${prikaz} v PATH)`); return; }
        if (r.kod !== 0) { selhal(id, `modelář skončil chybou ${r.kod}: ${posledni(r.vystup)}`); return; }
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
