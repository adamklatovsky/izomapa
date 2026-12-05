// dashboard památek: fronta modelování (nastroje/pamatky_fronta.mjs) s falešným spawn, nic se opravdu nespouští
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { Fronta, KROKY, popisUdalosti, popisCopilotUdalosti, vysledekCopilotu } from '../nastroje/pamatky_fronta.mjs';
import { prikazCli, ukonciCli } from '../nastroje/pamatky_cli.mjs';

// Falešný spawn nesmí záviset na tom, jaká CLI a npm shimy jsou nainstalované na testovacím počítači.
const envCli = { claude: process.env.IZO_CLAUDE, copilot: process.env.IZO_COPILOT };
process.env.IZO_CLAUDE = 'test-claude'; process.env.IZO_COPILOT = 'test-copilot';

assert.deepEqual(KROKY, ['zalozeni', 'podklady', 'model', 'nahled', 'snimky']);
const koreny = [];
const novyKoren = () => {
  const R = fs.mkdtempSync(path.join(os.tmpdir(), 'pamf-'));
  koreny.push(R);
  fs.mkdirSync(path.join(R, 'pamatky')); fs.mkdirSync(path.join(R, 'podklady-soukrome/pamatky'), { recursive: true });
  return R;
};
// falešný spawn: podle skriptu udělá, co by udělal skutečný (soubory), a skončí kódem
function falesny(R, { model = 'ok', zaznam = [] } = {}) {
  let bezi = 0, max = 0;
  const sp = (cmd, args, opt) => {
    const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stderr = new EventEmitter();
    const cele = [cmd, ...args].join(' '); zaznam.push({ cmd, args, opt });
    const slug = args.find((a) => /^[a-z0-9-]+$/.test(a) && !a.startsWith('-')) ;
    const copilot = cmd.endsWith('copilot'), jeModel = copilot || cmd.endsWith('claude');
    if (copilot) assert.equal(JSON.parse(fs.readFileSync(path.join(opt.cwd, '.github/copilot/settings.json'), 'utf8')).disableAllHooks, true);
    if (jeModel) assert.equal(opt.detached, process.platform !== 'win32');
    if (jeModel) { bezi++; max = Math.max(max, bezi); }
    p.kill = () => { setImmediate(() => p.emit('close', null, 'SIGTERM')); };
    setTimeout(() => {
      if (jeModel && model === 'enoent') { bezi--; p.emit('error', Object.assign(new Error('spawn claude ENOENT'), { code: 'ENOENT' })); return; }
      if (jeModel && model === 'visi') return;                      // čeká na kill
      if (cele.includes('--novy')) { const s = args[args.indexOf('--novy') + 1]; fs.writeFileSync(path.join(R, `pamatky/${s}.json`), '{}'); p.stdout.emit('data', `${s} čtverec\n`); }
      if (cele.includes('podklady_md.py')) { fs.mkdirSync(path.join(R, `podklady-soukrome/pamatky/${slug}`), { recursive: true }); fs.writeFileSync(path.join(R, `podklady-soukrome/pamatky/${slug}/podklad.md`), '#'); }
      if (jeModel) {
        const s = /Stavba: ([a-z0-9-]+)/.exec(args[args.indexOf('-p') + 1])[1];
        if (copilot) {
          const data = JSON.stringify({ type: 'tool.execution_start', data: { toolName: 'view', arguments: { path: `${R}/podklad.md` } } }) + '\n'
            + JSON.stringify(model === 'auth' ? { type: 'session.error', data: { message: 'Authentication required: copilot login' } }
              : { type: 'assistant.message', data: { content: ['ok', 'pad', 'syntax', 'export', 'nahled'].includes(model) ? JSON.stringify({
                model: model === 'syntax' ? 'export default function (' : model === 'export' ? 'export default 42' : 'export default () => {}', poznamky: '# Nová věž' }) : 'nemohu model vytvořit' } });
          p.stdout.emit('data', 'null\n'); // ostatní JSON není událost
          p.stdout.emit('data', data.slice(0, 19)); p.stdout.emit('data', data.slice(19)); // rozdělená událost, poslední bez \n
        } else {
          p.stdout.emit('data', JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: `${R}/pamatky/${s}.js` } }] } }) + '\n');
          if (model === 'ok' || model === 'pad') fs.writeFileSync(path.join(R, `pamatky/${s}.js`), 'export default () => {}');
        }
        bezi--;
      }
      p.emit('close', (jeModel && model === 'pad') || (args[0] === 'pamatky/nahled.mjs' && ['export', 'nahled'].includes(model)) ? 1 : 0);
    }, 5);
    return p;
  };
  sp.max = () => max;
  return sp;
}
const dokud = async (f, ms = 3000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 5)); } };
const pol = (F, s) => F.stav().polozky.find((x) => x.slug === s);

// prochází kroky; po startu pozastavená
{
  const R = novyKoren(), z = [], F = new Fronta({ root: R, spawn: falesny(R, { zaznam: z }) });
  assert.deepEqual(await F.pridej({ slug: 'kino' }), { slug: 'kino' });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(pol(F, 'kino').stav, 'ceka', 'pozastavená fronta nic nespustí');
  assert.equal(F.stav().bezi, false);
  F.spust(); await dokud(() => pol(F, 'kino').stav === 'hotovo');
  assert.deepEqual(pol(F, 'kino').kroky.map((k) => k.stav), ['hotovo', 'hotovo', 'hotovo', 'hotovo', 'hotovo']);
  assert.ok(fs.existsSync(path.join(R, 'pamatky/kino.js')));
  assert.equal(pol(F, 'kino').akci, 1); assert.equal(pol(F, 'kino').posledni, 'píše kino.js');
  const m = z.find((x) => x.cmd.endsWith('claude'));
  const at = m.args[m.args.indexOf('--allowedTools') + 1];
  assert.equal(at, 'Read(./**),Glob(./**),Grep(./**),Edit(pamatky/kino.js),Write(pamatky/kino.js),Edit(podklady-soukrome/pamatky/kino/**),Write(podklady-soukrome/pamatky/kino/**),Bash(node pamatky/nahled.mjs kino:*),Bash(.venv/bin/python pamatky/podklady_fotky.py kino:*)');
  assert.equal(m.args[m.args.indexOf('--permission-mode') + 1], 'dontAsk');
  assert.ok(z.every((x) => !x.opt?.shell), 'bez shellu'); assert.ok(z.every((x) => x.opt?.cwd === R));
  assert.ok(fs.readFileSync(path.join(R, 'podklady-soukrome/pamatky/kino/beh.log'), 'utf8').includes('model'));
  // duplicita
  await F.pridej({ slug: 'kino' }); F.zarad('kino');
  assert.equal(F.stav().polozky.filter((x) => x.slug === 'kino').length, 1);
  // předělávka s komentářem: model běží znovu a dostane komentář
  const n = z.length; F.zarad('kino', 'věž je tlustá'); await dokud(() => pol(F, 'kino').stav === 'hotovo' && z.length > n);
  const m2 = z.slice(n).find((x) => x.cmd.endsWith('claude'));
  assert.ok(m2.args[m2.args.indexOf('-p') + 1].includes('věž je tlustá'));
  assert.ok(!z.slice(n).some((x) => x.args[0] === 'pamatky/podklady_fotky.py'), 'hotové podklady se přeskočí');
}
// dvojklik: souběžné přidání téže stavby = jedna položka
{
  const R = novyKoren(), F = new Fronta({ root: R, spawn: falesny(R) });
  await Promise.all([F.pridej({ slug: 'dvoj' }), F.pridej({ slug: 'dvoj' })]);
  assert.equal(F.stav().polozky.filter((x) => x.slug === 'dvoj').length, 1, 'souběžné přidání');
}
// volba modelu: předá se claude jako --model a přežije restart; neplatný se odmítne
{
  const R = novyKoren(), z = [], F = new Fronta({ root: R, spawn: falesny(R, { zaznam: z }) });
  const arg = (x, k) => (x.args.includes(k) ? x.args[x.args.indexOf(k) + 1] : null);
  await F.pridej({ slug: 'a' }); F.spust(); await dokud(() => pol(F, 'a').stav === 'hotovo');
  assert.equal(arg(z.find((x) => x.cmd.endsWith('claude')), '--model'), null, 'výchozí = bez --model');
  assert.equal(arg(z.find((x) => x.cmd.endsWith('claude')), '--setting-sources'), 'project');
  assert.equal(F.nastavModel('gpt'), false); assert.equal(F.nastavModel('sonnet'), true);
  const n = z.length; F.zarad('a', 'užší věž'); await dokud(() => pol(F, 'a').stav === 'hotovo' && z.length > n);
  assert.equal(arg(z.slice(n).find((x) => x.cmd.endsWith('claude')), '--model'), 'sonnet');
  assert.equal(new Fronta({ root: R, spawn: falesny(R) }).stav().model, 'sonnet');
}
// restart: běžící položka se vrátí do fronty
{
  const R = novyKoren();
  fs.writeFileSync(path.join(R, 'podklady-soukrome/pamatky/fronta.json'), JSON.stringify({ polozky: [{ slug: 'b', stav: 'ceka', kroky: [{ id: 'model', stav: 'bezi', od: 1 }] }, { slug: 'a', stav: 'bezi', krok: 'model', kroky: [{ id: 'zalozeni', stav: 'hotovo' }, { id: 'model', stav: 'bezi', od: 1 }] }] }));
  const F = new Fronta({ root: R, spawn: falesny(R) });
  assert.equal(pol(F, 'a').stav, 'ceka');
  assert.deepEqual(pol(F, 'a').kroky.map((k) => k.stav), ['hotovo', 'ceka'], 'přerušený krok čeká, neběží');
  assert.equal(pol(F, 'a').kroky[1].od, undefined); assert.equal(pol(F, 'a').krok, null);
  assert.equal(pol(F, 'b').kroky[0].stav, 'ceka', 'i u čekající položky z dřívějška');
}
// model bez .js = chyba, další položka pokračuje; claude chybí; zastavení
{
  const R = novyKoren(), F = new Fronta({ root: R, spawn: falesny(R, { model: 'nic' }) });
  await F.pridej({ slug: 'a' }); await F.pridej({ slug: 'b' }); F.spust();
  await dokud(() => ['a', 'b'].every((s) => pol(F, s).stav === 'chyba'));
  assert.match(pol(F, 'a').chyba, /nevznikl/);
}
{
  const R = novyKoren(), F = new Fronta({ root: R, spawn: falesny(R, { model: 'enoent' }) });
  await F.pridej({ slug: 'a' }); F.spust(); await dokud(() => pol(F, 'a').stav === 'chyba');
  assert.match(pol(F, 'a').chyba, /claude není nainstalovaný/);
}
{
  const R = novyKoren(), F = new Fronta({ root: R, spawn: falesny(R, { model: 'visi' }) });
  await F.pridej({ slug: 'a' }); F.spust(); await dokud(() => pol(F, 'a').krok === 'model');
  F.zastav('a'); await dokud(() => pol(F, 'a').stav === 'chyba');
  assert.match(pol(F, 'a').chyba, /zastaveno/);
}
// modelář spadl po zápisu rozpracovaného .js: Zkusit znovu model nepřeskočí a komentář zůstane
{
  const R = novyKoren(), z = [], sp = falesny(R, { model: 'pad', zaznam: z }), F = new Fronta({ root: R, spawn: sp });
  const modely = () => z.filter((x) => x.cmd.endsWith('claude'));
  await F.pridej({ slug: 'a' }); F.spust(); await dokud(() => pol(F, 'a').stav === 'chyba');
  F.zarad('a'); await dokud(() => pol(F, 'a').stav !== 'ceka' && pol(F, 'a').stav !== 'bezi');
  assert.equal(modely().length, 2, 'Zkusit znovu po pádu modeláře spustí model znovu');
  F.zarad('a', 'užší'); await dokud(() => modely().length === 3 && pol(F, 'a').stav === 'chyba');
  F.zarad('a'); await dokud(() => modely().length === 4 && pol(F, 'a').stav === 'chyba');
  assert.ok(modely()[3].args[modely()[3].args.indexOf('-p') + 1].includes('užší'), 'komentář z Předělat se neztratí');
}
// odebrání z fronty: čekající i chybnou ano, běžící ne; soubory stavby zůstanou
{
  const R = novyKoren(), F = new Fronta({ root: R, spawn: falesny(R, { model: 'visi' }) });
  await F.pridej({ slug: 'a' }); await F.pridej({ slug: 'b' });
  assert.equal(F.odeber('b'), true); assert.equal(pol(F, 'b'), undefined);
  F.spust(); await dokud(() => pol(F, 'a').krok === 'model');
  assert.equal(F.odeber('a'), false, 'běžící nejde odebrat');
  F.zastav('a'); await dokud(() => pol(F, 'a').stav === 'chyba');
  assert.equal(F.odeber('a'), true); assert.equal(F.stav().polozky.length, 0);
  assert.ok(fs.existsSync(path.join(R, 'pamatky/a.json')));
  assert.equal(new Fronta({ root: R, spawn: falesny(R) }).stav().polozky.length, 0, 'odebrání přežije restart');
  assert.equal(F.odeber('neni'), false);
}
// souběh: modelaru 1 = nikdy dva modely naráz
{
  const R = novyKoren(), sp = falesny(R), F = new Fronta({ root: R, spawn: sp, modelaru: 1 });
  for (const s of ['a', 'b', 'c']) await F.pridej({ slug: s });
  F.spust(); await dokud(() => F.stav().polozky.every((x) => x.stav === 'hotovo'));
  assert.equal(sp.max(), 1);
}
assert.equal(popisUdalosti({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: '/x/podklad.md' } }] } }), 'čte podklad.md');
assert.equal(popisUdalosti({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'node pamatky/nahled.mjs a --sam' } }] } }), 'spouští náhled');
assert.equal(popisUdalosti({ type: 'system' }), null);

// starý stav: Claude zůstane výchozí a jeho model se neztratí; CLI a modely se pamatují zvlášť
{
  const R = novyKoren();
  fs.writeFileSync(path.join(R, 'podklady-soukrome/pamatky/fronta.json'), JSON.stringify({ model: 'opus', polozky: [] }));
  const F = new Fronta({ root: R, spawn: falesny(R) });
  assert.equal(F.stav().cli, 'claude'); assert.equal(F.model, 'opus');
  assert.equal(F.nastavCli('jiný'), false); assert.equal(F.nastavCli('copilot'), true); assert.equal(F.model, '');
  assert.equal(F.nastavModel('gpt-model'), true);
  assert.equal(F.nastavModel('--allow-all'), false); assert.equal(F.nastavModel('a b'), false); assert.equal(F.nastavModel(null), false);
  assert.equal(F.nastavModel('sonnet', 'claude'), false, 'opožděný požadavek jiného CLI');
  const N = new Fronta({ root: R, spawn: falesny(R) });
  assert.equal(N.stav().cli, 'copilot'); assert.equal(N.model, 'gpt-model');
  N.nastavCli('claude'); assert.equal(N.model, 'opus');
  N.nastavCli('copilot'); assert.equal(N.model, 'gpt-model');
}

// Copilot čte, vrací kód; zapisuje jen dashboard. Argumenty nejsou shell, přežijí metaznaky.
{
  const R = novyKoren(), z = [], F = new Fronta({ root: R, spawn: falesny(R, { zaznam: z }) });
  F.nastavCli('copilot'); F.nastavModel('gpt-model');
  await F.pridej({ slug: 'kino', poznamka: '" & echo test | %PATH% ` $()' }); F.spust();
  await dokud(() => pol(F, 'kino').stav === 'hotovo');
  const m = z.find((x) => x.cmd.endsWith('copilot'));
  assert.ok(m.args.includes('--available-tools=view')); assert.ok(m.args.includes('write')); assert.ok(m.args.includes('shell'));
  assert.ok(m.args.includes('read(**/.env*)')); assert.ok(m.args.includes('--disable-builtin-mcps'));
  assert.ok(!m.args.includes('--allow-all') && !m.args.includes('--allow-all-tools'));
  assert.ok(!m.opt.shell); assert.equal(m.opt.env.COPILOT_ALLOW_ALL, 'false'); assert.equal(m.opt.env.COPILOT_ASSISTED_APPROVAL, 'false');
  assert.notEqual(m.opt.cwd, R);
  assert.ok(m.args.includes('--trust-folder') && m.args.includes('--allow-all-paths'));
  assert.ok(!m.args.includes('--add-dir'), 'projekt není dalším zdrojem hooků');
  assert.ok(!fs.existsSync(m.opt.cwd), 'izolovaná pracovní složka se uklidí');
  assert.equal(m.args[m.args.indexOf('--model') + 1], 'gpt-model');
  assert.ok(m.args[m.args.indexOf('-p') + 1].includes('" & echo test | %PATH% ` $()'));
  assert.equal(pol(F, 'kino').akci, 1); assert.equal(pol(F, 'kino').posledni, 'čte podklad.md');
  assert.equal(fs.readFileSync(path.join(R, 'pamatky/kino.js'), 'utf8'), 'export default () => {}');
  assert.equal(fs.readFileSync(path.join(R, 'podklady-soukrome/pamatky/kino/model.md'), 'utf8'), '# Nová věž');
  F.nastavModel('');
  const n = z.length; F.zarad('kino', 'vyšší'); await dokud(() => pol(F, 'kino').stav === 'hotovo' && z.length > n);
  const m2 = z.slice(n).find((x) => x.cmd.endsWith('copilot'));
  assert.ok(m2.args[1].includes('vyšší')); assert.ok(!m2.args.includes('--model'), 'výchozí Copilot model bez přepsání CLI');
}

// volba se zachytí už při spuštění stavby, ne až po podkladech
{
  const R = novyKoren(), z = [], F = new Fronta({ root: R, spawn: falesny(R, { zaznam: z }) });
  F.nastavModel('sonnet');
  await F.pridej({ slug: 'a' }); await F.pridej({ slug: 'b' }); F.spust();
  F.nastavCli('copilot'); F.nastavModel('gpt-model');
  await dokud(() => ['a', 'b'].every((s) => pol(F, s).stav === 'hotovo'));
  const a = z.find((x) => x.cmd.endsWith('claude')), b = z.find((x) => x.cmd.endsWith('copilot'));
  assert.equal(a.args[a.args.indexOf('--model') + 1], 'sonnet');
  assert.equal(b.args[b.args.indexOf('--model') + 1], 'gpt-model');
}

// chybné odpovědi / autentizace / pád nic nezapíšou, další stavba pokračuje
for (const model of ['nic', 'auth', 'pad', 'enoent', 'syntax', 'export', 'nahled']) {
  const R = novyKoren(), F = new Fronta({ root: R, spawn: falesny(R, { model }) });
  F.nastavCli('copilot');
  await F.pridej({ slug: 'a' }); await F.pridej({ slug: 'b' });
  fs.writeFileSync(path.join(R, 'pamatky/a.js'), 'původní');
  fs.mkdirSync(path.join(R, 'podklady-soukrome/pamatky/a'), { recursive: true });
  fs.writeFileSync(path.join(R, 'podklady-soukrome/pamatky/a/model.md'), 'původní poznámky');
  F.zarad('a', 'předělat'); F.spust();
  await dokud(() => ['a', 'b'].every((s) => pol(F, s).stav === 'chyba'));
  assert.equal(fs.readFileSync(path.join(R, 'pamatky/a.js'), 'utf8'), 'původní');
  assert.equal(fs.readFileSync(path.join(R, 'podklady-soukrome/pamatky/a/model.md'), 'utf8'), 'původní poznámky');
  assert.ok(!fs.existsSync(path.join(R, 'pamatky/b.js')));
  if (model === 'auth') assert.match(pol(F, 'a').chyba, /copilot login/);
  if (model === 'enoent') assert.match(pol(F, 'a').chyba, /copilot není nainstalovaný/);
}
{
  const R = novyKoren(), F = new Fronta({ root: R, spawn: falesny(R, { model: 'visi' }) });
  F.nastavCli('copilot');
  await F.pridej({ slug: 'a' }); F.spust(); await dokud(() => pol(F, 'a').krok === 'model');
  F.zastav('a'); await dokud(() => pol(F, 'a').stav === 'chyba');
  assert.match(pol(F, 'a').chyba, /zastaveno/); assert.ok(!fs.existsSync(path.join(R, 'pamatky/a.js')));
}
assert.equal(popisCopilotUdalosti({ type: 'assistant.message', data: {} }), null);
assert.throws(() => vysledekCopilotu('{"model":"", "poznamky":"x"}'), /neprázdné/);
assert.throws(() => vysledekCopilotu('{"model":"x"}'), /neprázdné/);
assert.deepEqual(vysledekCopilotu('```json\n{"model":"x","poznamky":"p"}\n```'), { model: 'x', poznamky: 'p' });

// Windows npm shim: spouští JS přímo, libovolné argumenty nepředá cmd.exe
if (process.platform === 'win32') {
  const R = novyKoren(), js = path.join(R, 'cli.js'), cmd = path.join(R, 'copilot.cmd');
  fs.writeFileSync(js, '');
  fs.writeFileSync(cmd, '@ECHO off\r\nSET "_prog=node.exe"\r\n"%_prog%" "%dp0%\\cli.js" %*\r\n');
  const args = ['-p', '" & echo nope | %PATH%'], [c, a] = prikazCli(cmd, args);
  assert.equal(c, prikazCli('node.exe', [])[0]); assert.deepEqual(a, [js, ...args]);
  fs.writeFileSync(path.join(R, 'node.exe'), '');
  assert.equal(prikazCli(cmd, args)[0], path.join(R, 'node.exe'), 'lokální Node launcheru má přednost');
  fs.writeFileSync(path.join(R, 'copilot'), '#!/bin/sh\nexit 1\n');
  const predPath = process.env.PATH;
  try {
    process.env.PATH = R;
    assert.deepEqual(prikazCli('copilot', args), [path.join(R, 'node.exe'), [js, ...args]], 'Windows vybere .cmd, ne unixový npm shim bez přípony');
    fs.renameSync(path.join(R, 'node.exe'), path.join(R, 'copilot-node.exe'));
    const N = path.join(R, 'runtime'); fs.mkdirSync(N); fs.writeFileSync(path.join(N, 'node.exe'), '');
    process.env.PATH = R + path.delimiter + N;
    assert.equal(prikazCli('copilot', args)[0], path.join(N, 'node.exe'), 'bez lokálního Node rozhoduje PATH, ne runtime dashboardu');
  } finally { process.env.PATH = predPath; }
  fs.writeFileSync(cmd, '@exit /b 1\r\n'); assert.throws(() => prikazCli(cmd, args), /Nepodporovaný/);
  let prikaz, chyba, kills = 0;
  const p = { pid: 1234, exitCode: null, kill: () => { kills++; } };
  ukonciCli(p, (e) => { chyba = e; }, (c, a, cb) => { prikaz = [c, a]; cb(null); });
  assert.deepEqual(prikaz, ['taskkill', ['/PID', '1234', '/T', '/F']]); assert.equal(kills, 0);
  ukonciCli(p, (e) => { chyba = e; }, (_c, _a, cb) => cb(new Error('odepřeno')));
  assert.match(chyba, /odepřeno/); assert.equal(kills, 1, 'selhání ukončení stromu je v logu, rodič se zastaví');
}
if (process.platform !== 'win32') {
  let skupina;
  ukonciCli({ pid: 1234 }, assert.fail, undefined, (pid, sig) => { skupina = [pid, sig]; });
  assert.deepEqual(skupina, [-1234, 'SIGTERM']);
}
for (const R of koreny) fs.rmSync(R, { recursive: true, force: true });
for (const [k, v] of [['IZO_CLAUDE', envCli.claude], ['IZO_COPILOT', envCli.copilot]]) {
  if (v === undefined) delete process.env[k]; else process.env[k] = v;
}
