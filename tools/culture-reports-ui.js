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
    await page.evaluate(() => window.__LIFE_GAME.startCase(CASEGEN.generate(5, 909), true, 5));
    await page.locator('#btnBody').click();
    await page.locator('#checkSearch').fill('尿培养');
    await page.locator('#sheetList').getByText('尿培养', { exact: true }).click();
    const order = await page.evaluate(() => window.__LIFE_GAME.S.tests.urine_culture);
    assert.ok(order && !order.done);
    await page.locator('#sheetClose').click();
    await page.locator('#btnBlood').click();
    assert.match(await page.locator('#detail').innerText(), /尿培养.*待回报/);
    const advanceCulture = () => page.evaluate(() => {
      const { S } = window.__LIFE_GAME;
      S.t = S.tests.urine_culture.readyAt;
    });
    await advanceCulture();
    await page.locator('#detail summary').filter({ hasText: '查看本次' }).waitFor();
    await page.locator('#detailX').click();
    await page.locator('#btnBody').click();
    await page.locator('#checkSearch').fill('尿培养');
    await page.locator('#sheetList').getByText('查看上次报告', { exact: true }).click();
    await page.locator('#dName').filter({ hasText: '初报阳性' }).waitFor();
    await advanceCulture();
    await page.locator('#dName').filter({ hasText: '菌种鉴定' }).waitFor();
    assert.match(await page.locator('#dKv').innerText(), /用药提示.*头孢曲松/s);
    // The allergy becomes known after identification and before the pending final report.
    const learned = await page.evaluate(() => {
      const { S, E } = window.__LIFE_GAME;
      const result = INTAKE.ask(S, 'patient', 'allergies');
      E.endCase(S, 'discharge', '完成急诊治疗');
      return result.status;
    });
    assert.equal(learned, 'learned');
    const followup = page.getByRole('button', { name: '快进至下次补报' });
    await followup.waitFor({ timeout: 10000 });
    await followup.click();
    const detail = page.locator('.case-review-body');
    const finalReport = detail.locator('details').filter({ has: page.locator('summary', { hasText: '培养及药敏终报' }) });
    await finalReport.locator('summary').click();
    const ceftriaxone = finalReport.locator('dt').filter({ hasText: /^头孢曲松$/ }).locator('xpath=following-sibling::dd[1]');
    const advice = finalReport.locator('dt').filter({ hasText: /^用药提示$/ }).locator('xpath=following-sibling::dd[1]');
    assert.equal(await ceftriaxone.innerText(), 'S');
    assert.match(await advice.innerText(), /左氧氟沙星/);
    assert.doesNotMatch(await advice.innerText(), /头孢|哌拉西林|美罗培南/);
    assert.equal(await followup.count(), 0);
    assert.ok(await page.evaluate(() => {
      const stored = JSON.parse(localStorage.getItem('life.records'))[0];
      return stored.培养复阅时间 > 0 && stored.培养过敏已知;
    }));
    await page.evaluate(() => {
      const game = window.__LIFE_GAME;
      game.startCase(CASEGEN.generate(5, 1, ['pyelonephritis']), true, 5);
      game.E.endCase(game.S, 'discharge', '完成急诊治疗');
    });
    const log = page.locator('.case-review-log li');
    await log.first().locator('time').filter({ hasText: '入院前 60 分钟' }).waitFor();
    assert.match(await log.nth(1).innerText(), /门诊三小时前已留尿培养/);
    // Reopen an older record where the first culture was appended using its old negative timestamp.
    await page.evaluate(() => {
      const records = JSON.parse(localStorage.getItem('life.records'));
      const stored = records[0];
      const row = stored.操作日志.shift();
      row[0] = '-2:-1';
      stored.操作日志.push(row);
      localStorage.setItem('life.records', JSON.stringify(records));
    });
    await page.reload();
    await page.locator('#lobby [data-act="records"]').click();
    await page.locator('#sheetList').getByText('急性肾盂肾炎', { exact: true }).click();
    assert.match(await log.first().innerText(), /入院前 60 分钟.*尿培养/s);
    assert.match(await log.nth(1).innerText(), /门诊三小时前已留尿培养/);
    assert.deepEqual(errors, []);
    console.log('手机离线界面通过：尿培养开单、待报告结案、原病历分阶段补报与药敏复阅');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
