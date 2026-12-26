// dashboard památek: fronta modelování (nastroje/pamatky_fronta.mjs) s falešným spawn, nic se opravdu nespouští
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { Fronta, KROKY, MODEL_VYCHOZI, modelGroka, popisUdalosti, prikazGroka, pokynyModelare } from '../nastroje/pamatky_fronta.mjs';

assert.deepEqual(KROKY, ['zalozeni', 'podklady', 'model', 'nahled', 'snimky']);
const novyKoren = () => {
  const R = fs.mkdtempSync(path.join(os.tmpdir(), 'pamf-'));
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
    const jeModel = args.includes('-p') && args.includes('--output-format');
    if (jeModel) { bezi++; max = Math.max(max, bezi); }
    p.kill = () => { setImmediate(() => p.emit('close', null, 'SIGTERM')); };
    setTimeout(() => {
      if (jeModel && model === 'enoent') { bezi--; p.emit('error', Object.assign(new Error(`spawn ${cmd} ENOENT`), { code: 'ENOENT' })); return; }
      if (jeModel && model === 'visi') return;                      // čeká na kill
      if (cele.includes('--novy')) { const s = args[args.indexOf('--novy') + 1]; fs.writeFileSync(path.join(R, `pamatky/${s}.json`), '{}'); p.stdout.emit('data', `${s} čtverec\n`); }
      if (cele.includes('podklady_md.py')) { fs.mkdirSync(path.join(R, `podklady-soukrome/pamatky/${slug}`), { recursive: true }); fs.writeFileSync(path.join(R, `podklady-soukrome/pamatky/${slug}/podklad.md`), '#'); }
      if (jeModel) {
        const s = /Stavba: ([a-z0-9-]+)/.exec(args[args.indexOf('-p') + 1])[1];
        p.stdout.emit('data', JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: `${R}/pamatky/${s}.js` } }] } }) + '\n');
        if (model === 'ok' || model === 'pad') fs.writeFileSync(path.join(R, `pamatky/${s}.js`), 'export default () => {}');
        bezi--;
      }
      p.emit('close', jeModel && model === 'pad' ? 1 : 0);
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
assert.equal(popisUdalosti({ type: 'tool_call', subtype: 'started', tool_call: { readToolCall: { args: { path: '/x/podklad.md' } } } }), 'čte podklad.md');
assert.equal(popisUdalosti({ type: 'tool_call', subtype: 'started', tool_call: { shellToolCall: { args: { command: 'node pamatky/nahled.mjs a --sam' } } } }), 'spouští náhled');
assert.equal(popisUdalosti({ type: 'tool_call', subtype: 'started', tool_call: { function: { name: 'glob', arguments: '{"glob_pattern":"*.js"}' } } }), 'hledá v souborech');
assert.equal(popisUdalosti({ type: 'tool_call', subtype: 'completed', tool_call: { readToolCall: { args: { path: '/x/podklad.md' } } } }), null);
assert.equal(popisUdalosti({ type: 'system' }), null);
assert.equal(prikazGroka({ IZO_GROK: '/tmp/custom-grok', PATH: '' }), '/tmp/custom-grok');
assert.match(pokynyModelare('/tmp/neni-koren'), /Jsi modelář/);
{
  const R = novyKoren();
  fs.mkdirSync(path.join(R, '.claude/agents'), { recursive: true });
  fs.writeFileSync(path.join(R, '.claude/agents/modelar.md'), '---\nname: modelar\n---\n\nJsi modelář vlastních modelů památek.\n');
  assert.equal(pokynyModelare(R), 'Jsi modelář vlastních modelů památek.');
}
// Grok: UI drží grok-4.7 / 4.6 / 4.5, příkaz vždy s [fast=false]; plná práva, bez --agent / sonnet
{
  const R = novyKoren(), z = [], F = new Fronta({ root: R, spawn: falesny(R, { zaznam: z }), grok: 'grok' });
  const arg = (x, k) => (x.args.includes(k) ? x.args[x.args.indexOf(k) + 1] : null);
  const modelCmd = (xs) => xs.find((x) => x.args.includes('-p') && x.args.includes('--output-format'));
  assert.equal(F.nastavNastroj('gpt'), false);
  assert.equal(F.nastavNastroj('grok'), true);
  assert.equal(F.stav().nastroj, 'grok');
  assert.equal(F.stav().model, 'grok-4.7');
  assert.equal(MODEL_VYCHOZI.grok, 'grok-4.7');
  assert.equal(modelGroka('grok-4.7'), 'grok-4.7[fast=false]');
  assert.equal(modelGroka('grok-4.6'), 'grok-4.6[fast=false]');
  assert.equal(modelGroka('grok-4.5'), 'grok-4.5[fast=false]');
  assert.equal(F.nastavModel('sonnet'), false);
  assert.equal(F.nastavModel('grok-4.7[fast=false]'), false, 'příznak patří jen do příkazu, ne do volby v UI');
  assert.equal(F.nastavModel('grok-4.6'), true);
  await F.pridej({ slug: 'g' }); F.spust(); await dokud(() => pol(F, 'g').stav === 'hotovo');
  const m = modelCmd(z);
  assert.equal(m.cmd, 'grok');
  assert.equal(arg(m, '--model'), 'grok-4.6[fast=false]');
  assert.equal(arg(m, '--permission-mode'), 'bypassPermissions');
  assert.equal(arg(m, '--output-format'), 'stream-json');
  assert.equal(arg(m, '--setting-sources'), null);
  assert.ok(!m.args.includes('--verbose'));
  assert.ok(!m.args.includes('--agent'));
  assert.ok(m.args.includes('--always-approve'), 'headless Grok se nemůže zeptat');
  assert.ok(!m.args.includes('--allow'), 'plná práva nemají úzký allow list');
  assert.ok(!m.args.includes('--deny'), 'deny by i při always-approve dál blokoval příkazy');
  assert.ok(!m.args.includes('--disable-web-search'), 'Grok smí web');
  assert.ok(m.args[m.args.indexOf('-p') + 1].includes('Jsi modelář'));
  assert.ok(String(arg(m, '--rules') || '').includes('Jsi modelář'));
  const n = z.length; F.nastavModel('grok-4.5'); F.zarad('g', 'užší věž'); await dokud(() => pol(F, 'g').stav === 'hotovo' && z.length > n);
  assert.equal(arg(modelCmd(z.slice(n)), '--model'), 'grok-4.5[fast=false]');
  F.nastavModel('grok-4.7');
  const n7 = z.length; F.zarad('g', 'vyšší věž'); await dokud(() => pol(F, 'g').stav === 'hotovo' && z.length > n7);
  assert.equal(arg(modelCmd(z.slice(n7)), '--model'), 'grok-4.7[fast=false]');
  const F2 = new Fronta({ root: R, spawn: falesny(R) });
  assert.equal(F2.stav().nastroj, 'grok'); assert.equal(F2.stav().model, 'grok-4.7');
  assert.equal(F2.nastavNastroj('claude'), true);
  assert.equal(F2.stav().model, '', 'po přepnutí na Clauda se model vrátí na výchozí');
}
{
  const R = novyKoren(), F = new Fronta({ root: R, spawn: falesny(R, { model: 'enoent' }), grok: 'grok' });
  F.nastavNastroj('grok');
  await F.pridej({ slug: 'a' }); F.spust(); await dokud(() => pol(F, 'a').stav === 'chyba');
  assert.match(pol(F, 'a').chyba, /grok není nainstalovaný/);
}
