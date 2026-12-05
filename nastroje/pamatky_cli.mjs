import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

// Node na Windows nespustí .cmd přímo. Standardní npm shim obejdeme spuštěním jeho JS vstupu,
// nikoli shellem: zadání modeláře může obsahovat libovolné metaznaky.
export function prikazCli(cmd, args) {
  if (process.platform !== 'win32') return [cmd, args];
  const maCestu = /[\\/]/.test(cmd), ext = path.extname(cmd);
  const dirs = maCestu ? [''] : (process.env.PATH || '').split(path.delimiter);
  const koncovky = ext ? [''] : ['.exe', '.cmd', '.bat', ''];
  let soubor;
  for (const dir of dirs) {
    for (const konec of koncovky) {
      const f = maCestu ? cmd + konec : path.join(dir.replace(/^"|"$/g, ''), cmd + konec);
      if (fs.existsSync(f) && fs.statSync(f).isFile()) { soubor = f; break; }
    }
    if (soubor) break;
  }
  if (!soubor) return [cmd, args];
  if (!/\.(?:cmd|bat)$/i.test(soubor)) return [soubor, args];
  const obsah = fs.readFileSync(soubor, 'utf8');
  const vstup = /"%_prog%"\s+"%(?:dp0|~dp0)%?[\\/]([^"\r\n]+\.(?:js|cjs|mjs))"\s+%\*/i.exec(obsah)?.[1];
  if (!vstup || !/node(?:\.exe)?/i.test(obsah)) throw new Error(`Nepodporovaný CLI launcher ${soubor}; nastav IZO_CLAUDE / IZO_COPILOT na .exe nebo standardní npm launcher.`);
  const js = path.resolve(path.dirname(soubor), vstup);
  if (!fs.existsSync(js)) throw new Error(`Chybí JS vstup CLI launcheru: ${js}`);
  const lokalniNode = path.join(path.dirname(soubor), 'node.exe');
  const node = fs.existsSync(lokalniNode) ? lokalniNode : prikazCli('node.exe', [])[0];
  return [node, [js, ...args]];
}

// npm launcher může spustit nativní CLI jako potomka; samotné kill() by ho na Windows nechalo běžet.
export function ukonciCli(p, chyba, exec = execFile, signal = process.kill) {
  if (!p) return;
  if (!p.pid) { p.kill(); return; }
  if (process.platform !== 'win32') {
    try { signal(-p.pid, 'SIGTERM'); }
    catch (e) { if (e.code !== 'ESRCH') { chyba(`Zastavení skupiny CLI selhalo: ${e.message}`); p.kill(); } }
    return;
  }
  exec('taskkill', ['/PID', String(p.pid), '/T', '/F'], (e) => {
    if (e && p.exitCode === null) { chyba(`Zastavení stromu CLI selhalo: ${e.message}`); p.kill(); }
  });
}
