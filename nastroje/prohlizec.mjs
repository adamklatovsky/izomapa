import { chromium } from 'playwright';

export async function spustProhlizec(options = {}, browserType = chromium) {
  try {
    return await browserType.launch(options);
  } catch (error) {
    if (options.channel || !/^(?:browserType\.launch: )?(?:Executable doesn't exist at |Failed to launch chromium because executable doesn't exist at ).+/m.test(error.message || '')) throw error;
    console.warn('Playwright: Chromium chybí, zkouším nainstalovaný Microsoft Edge.');
    const { executablePath, ...edgeOptions } = options;
    try {
      return await browserType.launch({ ...edgeOptions, channel: 'msedge' });
    } catch (edgeError) {
      throw new AggregateError([error, edgeError],
        'Playwright: Chromium chybí a Microsoft Edge se nepodařilo spustit. Nainstalujte Chromium příkazem "npx playwright install chromium" nebo ověřte instalaci Edge.');
    }
  }
}
