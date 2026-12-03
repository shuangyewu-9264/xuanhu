const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { launchBrowser, gameUrl, enterWard } = require('./browser');

async function main() {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(process.argv[2] ? pathToFileURL(process.argv[2]).href : gameUrl);
    await enterWard(page, { admit: true });
    const seed = await page.evaluate(() => {
      const game = window.__LIFE_GAME;
      for (let i = 0; i < 100; i++) {
        const spec = CASEGEN.generate(5, i, ['pyelonephritis']);
        const s = game.E.create(spec, spec.patient);
        if (!s.tests.urine_culture && CLINICAL_CULTURES.makeOrder(s, 'urine_culture').stages.length === 3) {
          game.startCase(spec, true, 5);
          return i;
        }
      }
    });
    assert.ok(Number.isInteger(seed));
    await page.locator('#btnBody').click();
    await page.locator('#checkSearch').fill('尿培养');
    await page.locator('#sheetList').getByText('尿培养', { exact: true }).click();
    const order = await page.evaluate(() => window.__LIFE_GAME.S.tests.urine_culture);
    assert.ok(order && !order.done);
    await page.locator('#sheetClose').click();
    await page.locator('#btnBlood').click();
    assert.match(await page.locator('#detail').innerText(), /尿培养.*待回报/);
    await page.locator('#detailX').click();
    // Simulate the end of the ED encounter while the specimen is still being processed.
    await page.evaluate(() => {
      const { S, E } = window.__LIFE_GAME;
      E.endCase(S, 'discharge', '完成急诊治疗');
    });
    const followup = page.getByRole('button', { name: '快进至下次补报' });
    await followup.waitFor({ timeout: 10000 });
    for (let i = 0; i < 3; i++) await followup.click();
    const detail = page.locator('.case-review-body');
    const finalReport = detail.locator('details').filter({ has: page.locator('summary', { hasText: '培养及药敏终报' }) });
    await finalReport.locator('summary').click();
    assert.match(await finalReport.innerText(), /用药提示/);
    assert.equal(await followup.count(), 0);
    assert.ok(await page.evaluate(() => JSON.parse(localStorage.getItem('life.records'))[0].培养复阅时间 > 0));
    assert.deepEqual(errors, []);
    console.log('手机离线界面通过：尿培养开单、待报告结案、原病历分阶段补报与药敏复阅');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
