import { chromium } from 'playwright';
import fs from 'node:fs';

export const linuxExe = process.platform === 'linux' && ['/opt/pw-browsers/chromium-1194/chrome-linux/chrome', '/ms-playwright/chromium-1194/chrome-linux/chrome'].find((p) => fs.existsSync(p));
const prohlizece = new WeakMap();

export function identitaProhlizece(browser) {
  return { prohlizec: prohlizece.get(browser), verze: browser.version() };
}

export async function spustProhlizec(options = {}, browserType = chromium) {
  const launch = async (opts) => {
    const browser = await browserType.launch(opts);
    prohlizece.set(browser, opts.executablePath || opts.channel || 'chromium');
    return browser;
  };
  try {
    return await launch(options);
  } catch (error) {
    if (options.channel || !/^(?:browserType\.launch: )?(?:Executable doesn't exist at |Failed to launch chromium because executable doesn't exist at ).+/m.test(error.message || '')) throw error;
    console.warn('Playwright: Chromium chybí, zkouším nainstalovaný Microsoft Edge.');
    const { executablePath, ...edgeOptions } = options;
    try {
      return await launch({ ...edgeOptions, channel: 'msedge' });
    } catch (edgeError) {
      throw new AggregateError([error, edgeError],
        'Playwright: Chromium chybí a Microsoft Edge se nepodařilo spustit. Nainstalujte Chromium příkazem "npx playwright install chromium" nebo ověřte instalaci Edge.');
    }
  }
}
