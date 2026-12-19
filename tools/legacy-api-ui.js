/* 兼容测试：模拟 Chromium 85 缺失的 API，确认 polyfills 生效、病房正常渲染、大厅接诊不假满 */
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
      try { delete Element.prototype.replaceChildren; } catch (e) {}
    });
    await page.goto(gameUrl);
    await page.waitForTimeout(900);
    const api = await page.evaluate(() => ({
      at: typeof Array.prototype.at,
      findLast: typeof Array.prototype.findLast,
      hasOwn: typeof Object.hasOwn,
      structuredClone: typeof structuredClone,
      timeout: typeof AbortSignal.timeout,
      replaceChildren: typeof Element.prototype.replaceChildren,
    }));
    for (const key of Object.keys(api)) assert.equal(api[key], 'function', key + ' 未被补上');

    /* 启动后应看到大厅（不是半截默认界面） */
    const lobbyShown = await page.evaluate(() => getComputedStyle(document.getElementById('lobby')).display === 'flex');
    assert.ok(lobbyShown, '启动后大厅没有显示');

    /* 从大厅接诊：应进入病房，不是留在旧大厅 */
    await page.locator('#lobby [data-new]').click();
    await page.waitForTimeout(1500);
    let st = await page.evaluate(() => ({
      beds: window.__LIFE_GAME.beds.length,
      lobby: getComputedStyle(document.getElementById('lobby')).display,
      vitals: document.querySelectorAll('#vitals .vpill').length,
    }));
    assert.equal(st.beds, 1, '接诊后床位数不对');
    assert.notEqual(st.lobby, 'flex', '接诊后仍停留在大厅');
    assert.ok(st.vitals > 0, '生命体征没有渲染');

    /* 返回大厅：应列出 1 床；再接诊应变成 2 床并进入病房 */
    await page.evaluate(() => document.getElementById('btnLobby').click());
    await page.waitForTimeout(500);
    const shown = await page.locator('#lobby [data-bed]').count();
    assert.equal(shown, 1, '大厅床位列表不对');
    await page.locator('#lobby [data-new]').click();
    await page.waitForTimeout(1500);
    st = await page.evaluate(() => ({
      beds: window.__LIFE_GAME.beds.length,
      lobby: getComputedStyle(document.getElementById('lobby')).display,
    }));
    assert.equal(st.beds, 2, '第二次接诊后床位数不对');
    assert.notEqual(st.lobby, 'flex', '第二次接诊后仍停留在大厅');
    await page.evaluate(() => document.getElementById('btnLobby').click());
    await page.waitForTimeout(500);
    assert.equal(await page.locator('#lobby [data-bed]').count(), 2, '大厅没有更新为 2 床');

    assert.deepEqual(errors, []);
    console.log('模拟 Chromium 85（缺失 at/findLast/hasOwn/structuredClone/AbortSignal.timeout/replaceChildren）：polyfill 生效，大厅与接诊流程正常');
  } finally {
    await browser.close();
  }
})();
