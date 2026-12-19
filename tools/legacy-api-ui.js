/* 兼容测试：模拟 Chromium 85 缺失的 API，确认 polyfills 生效且病房能渲染 */
const assert = require('node:assert/strict');
const { launchBrowser, gameUrl } = require('./browser');

(async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      try { delete Array.prototype.at; } catch (e) {}
      try { delete String.prototype.at; } catch (e) {}
      try { delete Array.prototype.findLast; } catch (e) {}
      try { delete Object.hasOwn; } catch (e) {}
      try { delete window.structuredClone; } catch (e) {}
      try { delete AbortSignal.timeout; } catch (e) {}
    });
    await page.goto(gameUrl);
    await page.waitForTimeout(900);
    const api = await page.evaluate(() => ({
      at: typeof Array.prototype.at,
      findLast: typeof Array.prototype.findLast,
      hasOwn: typeof Object.hasOwn,
      structuredClone: typeof structuredClone,
      timeout: typeof AbortSignal.timeout,
    }));
    for (const key of Object.keys(api)) assert.equal(api[key], 'function', key + ' 未被补上');
    await page.evaluate(() => window.__LIFE_GAME.startCase(window.CASEGEN.generate(3, 101)));
    await page.waitForTimeout(900);
    const vitals = await page.locator('#vitals .vpill').count();
    assert.ok(vitals > 0, '生命体征没有渲染');
    assert.deepEqual(errors, []);
    console.log('模拟 Chromium 85（缺失 at/findLast/hasOwn/structuredClone/AbortSignal.timeout）：polyfill 生效，病房渲染正常');
  } finally {
    await browser.close();
  }
})();
