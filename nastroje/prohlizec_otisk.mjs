import { spustProhlizec, identitaProhlizece, linuxExe } from './prohlizec.mjs';

const browser = await spustProhlizec(linuxExe ? { executablePath: linuxExe } : {});
try { console.log(JSON.stringify(identitaProhlizece(browser))); }
finally { await browser.close(); }
