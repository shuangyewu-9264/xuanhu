const assert = require('node:assert/strict');
const { launchBrowser, gameUrl, enterWard } = require('./browser');

async function checkPediatricGlucose(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, offline: true });
  try {
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = callback => callback.name === 'loop' ? 0 : raf(callback);
    });
    await page.goto(gameUrl);
    const code = await page.evaluate(() => {
      const spec = window.CASEGEN.generate(7, 19);
      return window.SHARE.make(window.LIFE.create(spec));
    });

    await page.locator('#lobby [data-act="consult"]').click();
    await page.locator('#cIn').fill(code);
    await page.locator('#cParse').click();
    assert.match(await page.locator('#cPreview').innerText(), /6 岁 · 23 kg[\s\S]*第 7 级/);
    await page.locator('#cTake').click();
    await page.locator('#lobby').waitFor({ state: 'hidden' });
    const admission = await page.evaluate(() => {
      const { S } = window.__LIFE_GAME;
      return [S.patient.age, S.patient.weight, S.diff, S.cas.pediatricAdmission, S.cas.cases[0], S.glu];
    });
    assert.deepEqual(admission.slice(0, 5), [6, 23, 7, true, 'hypogly']);
    assert.ok(admission[5] < 3);

    await page.locator('#btnDrug').click();
    await page.getByRole('searchbox', { name: '搜索全库' }).fill('10% 葡萄糖');
    const item = page.locator('#drugList [data-id="dextrose10"]');
    assert.match(await item.innerText(), /缓慢静注[\s\S]*46\s*mL/);
    await item.click();
    const give = page.locator('#dGo');
    const pediatricRoute = page.getByRole('button', { name: '缓慢静注', exact: true });
    assert.equal(await pediatricRoute.getAttribute('aria-pressed'), 'true');
    assert.match(await page.locator('[data-weight-dose]').innerText(), /实际体重 23 kg · 参考 2 mL\/kg · 本次总量 46 mL/);
    assert.match(await give.innerText(), /缓慢静注.*46\s*mL.*3\s*分钟/);
    assert.ok(await give.isEnabled());
    assert.ok(await page.locator('#dPlus').isDisabled());

    await page.getByRole('button', { name: '静滴', exact: true }).click();
    assert.ok(await give.isDisabled());
    await pediatricRoute.click();
    await give.click();
    assert.match(await page.locator('#infusionList').innerText(), /10% 葡萄糖[\s\S]*缓慢静注/);

    const result = await page.evaluate(code => {
      const { E, S } = window.__LIFE_GAME;
      const untreated = window.SHARE.rebuild(window.SHARE.parse(code).data, E);
      const order = S.given.at(-1);
      const values = [order?.id, order?.d, order?.route, order?.infusionMinutes];
      for (const state of [S, untreated]) {
        for (let elapsed = 0; elapsed < 180; elapsed += 5) {
          E.tick(state, 5);
          window.CASEGEN.step(state, 5, E);
        }
      }
      return { values, treated: S.glu, untreated: untreated.glu };
    }, code);
    assert.deepEqual(result.values, ['dextrose10', 46, '缓慢静注', 3]);
    assert.ok(result.treated >= 4 && result.treated > result.untreated + 1.5);
    assert.deepEqual(errors, []);
    console.log(`6 岁 N7 低血糖患儿已完成 46 mL 缓慢静注，给药/对照血糖 ${result.treated.toFixed(2)} / ${result.untreated.toFixed(2)} mmol/L。`);
  } finally {
    await page.close();
  }
}

async function checkAlcoholInteraction(browser) {
  const page = await browser.newPage({ offline: true });
  try {
    await page.addInitScript(() => {
      const frame = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = callback => callback.name === 'loop' ? 0 : frame(callback);
    });
    await page.goto(gameUrl);
    await page.evaluate(() => window.__LIFE_GAME.startCase(window.CASEGEN.generate(7, 116), true, 7));
    await page.locator('#admissionIntro').click();
    const openItem = async (name, id) => {
      await page.locator('#btnDrug').click();
      await page.getByRole('searchbox', { name: '搜索全库' }).fill(name);
      await page.locator(`#drugList [data-id="${id}"]`).click();
    };
    const warning = page.locator('[data-alcohol-warning]');
    await openItem('头孢哌酮', 'cefoperazone');
    assert.equal(await warning.count(), 0, '首诊时药卡应保留未问出的病史');
    await page.locator('#sheetClose').click();
    await page.locator('#btnAdmission').click();
    await page.locator('#historySources').click();
    const list = page.locator('#sheetList');
    await list.getByText('患者自述', { exact: true }).click();
    await list.getByText('用药与暴露', { exact: true }).click();
    assert.match(await page.locator('#dKv').innerText(), /葡萄酒/);
    await page.locator('#detailX').click();
    await page.locator('#sheetClose').click();
    await openItem('头孢哌酮', 'cefoperazone');
    assert.match(await warning.innerText(), /近期.*饮酒/);
    await page.getByRole('button', { name: '肌注', exact: true }).click();
    await page.locator('#dGo').click();
    await page.locator('#sheetClose').click();
    await page.evaluate(() => {
      const { E, S } = window.__LIFE_GAME;
      for (let i = 0; i < 60; i++) {
        E.tick(S, 10);
        window.CASEGEN.step(S, 10, E);
      }
    });
    await openItem('啤酒', 'beer');
    assert.match(await warning.innerText(), /72 小时内用过头孢哌酮/);
    await page.locator('#sheetClose').click();
    await page.locator('#btnBody').click();
    await list.getByRole('button', { name: /^床旁查体/ }).click();
    await list.getByRole('button', { name: /^皮肤与伤口检查/ }).click();
    assert.match(await page.locator('#dKv').innerText(), /潮红.*出汗/);
  } finally {
    await page.close();
  }
}

async function main() {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, offline: true });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('life.realismRules', JSON.stringify({ insurance: true }));
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = callback => callback.name === 'loop' ? 0 : raf(callback);
    });
    await page.goto(gameUrl);
    await enterWard(page, { admit: true });
    await page.evaluate(() => {
      const game = window.__LIFE_GAME;
      game.startCase({ ...game.S.cas, prehospitalAccess: { type: 'cvc', side: 'right' } }, true);
    });
    await page.locator('#admissionIntro').click();
    await page.evaluate(() => {
      const { S } = window.__LIFE_GAME;
      // Start one yuan below the deductible to exercise a partially reimbursed order.
      S.cost = 799;
      S.bedCost = 0;
      S.ins = { t: '职工医保', rate: 0.78, ded: 800, cap: 30000, income: 5000, oopCap: 15000 };
    });
    await page.locator('#btnDrug').click();
    const catalog = page.locator('#drugList');
    const search = page.getByRole('searchbox', { name: '搜索全库' });
    const quick = catalog.locator('details[data-section="急救"]');
    assert.equal(await catalog.locator('details[open]').count(), 0);
    await quick.locator('summary').press('Enter');
    const atropine = quick.locator('[data-id="atropine"]');
    await atropine.waitFor({ state: 'visible', timeout: 4000 });
    await atropine.click();
    await page.getByRole('button', { name: '返回药物列表' }).click();
    assert.ok(await atropine.isVisible());
    const digestive = catalog.locator('details[data-section="消化系统"]');
    await digestive.locator('summary').click();
    assert.ok(await digestive.locator('[data-id="octreotide"]').isVisible());

    await search.fill('泮托拉唑');
    await catalog.locator('[data-id="pantoprazole"]').click();
    assert.match(await page.locator('#dGo').innerText(), /静滴.*40\s*mg.*15\s*分钟/);
    await page.getByRole('button', { name: '返回药物列表' }).click();
    await search.fill('罗氏芬');
    assert.equal(await catalog.locator('button.drow').count(), 1);
    assert.ok(await catalog.locator('[data-id="ceftriaxone"]').isVisible());
    await search.fill('先锋必');
    const cefoperazone = catalog.locator('[data-id="cefoperazone"]');
    assert.match(await cefoperazone.innerText(), /头孢哌酮/);
    await cefoperazone.click();
    assert.match(await page.locator('#dGo').innerText(), /静滴.*2\s*g.*30\s*分钟/);
    assert.match(await page.locator('#sheetList').innerText(), /72 小时内避免饮酒/);
    const intramuscular = page.getByRole('button', { name: '肌注', exact: true });
    await intramuscular.click();
    assert.equal(await intramuscular.getAttribute('aria-pressed'), 'true');
    assert.match(await page.locator('#dGo').innerText(), /头孢哌酮.*1\s*g/);
    await page.getByRole('button', { name: '返回药物列表' }).click();
    await search.fill('泰能');
    assert.match(await catalog.innerText(), /亚胺培南\/西司他丁.*暂未收录/s);
    await search.fill('');
    assert.ok(await atropine.isVisible());
    await page.getByRole('button', { name: '食物', exact: true }).click();
    assert.equal(await catalog.locator('details').count(), 1);
    await search.fill('抗感染');
    assert.ok(await catalog.locator('[data-id="ceftriaxone"]').isVisible());
    await page.getByRole('button', { name: '药品', exact: true }).click();
    assert.equal(await search.inputValue(), '');
    await catalog.locator('details[data-section="循环与心律"] summary').click();
    await catalog.locator('details[data-section="循环与心律"] [data-id="nicardipine"]').click();
    const give = page.locator('#dGo');
    assert.match(await give.innerText(), /尼卡地平.*5 mg\/h/);
    await page.locator('#dPlus').click();
    assert.match(await give.innerText(), /7\.5 mg\/h/);
    await give.click();
    assert.equal(await page.evaluate(() => window.LIFE.pumpRate(window.__LIFE_GAME.S, 'nicardipine')), 7.5);

    assert.ok(await catalog.locator('details[data-section="循环与心律"]').evaluate(section => section.open));
    await search.fill('左乙拉西坦');
    await catalog.locator('[data-id="levetiracetam"]').click();
    assert.match(await give.innerText(), /静滴.*2000\s*mg.*15\s*分钟/);
    const price = await page.evaluate(() => window.SUBSTANCES.byId('levetiracetam').cost);
    const covered = Math.round(Math.max(0, price - 1) * 0.78 * 100) / 100;
    const expected = '预计新增自付 ¥' + (price - covered).toFixed(2);
    assert.ok((await page.locator('#sheetList').innerText()).includes(expected));
    await give.click();
    assert.ok(await page.evaluate(() => window.__LIFE_GAME.S.given.some(g => g.id === 'levetiracetam' && g.infusionMinutes === 15)));
    assert.equal(await search.inputValue(), '左乙拉西坦');
    await search.fill('10% 葡萄糖');
    await catalog.locator('[data-id="dextrose10"]').click();
    assert.equal(await page.getByRole('button', { name: '静滴', exact: true }).getAttribute('aria-pressed'), 'true');
    assert.match(await give.innerText(), /静滴.*500\s*mL.*30\s*分钟/);
    assert.equal(await page.locator('[data-weight-dose]').count(), 0);
    await page.getByRole('button', { name: '缓慢静注', exact: true }).click();
    assert.ok(await give.isDisabled());
    await page.getByRole('button', { name: '返回药物列表' }).click();
    await search.fill('50% 葡萄糖');
    await catalog.locator('[data-id="dextrose50"]').click();
    assert.match(await give.innerText(), /给予.*25\s*mL/);
    assert.ok(await give.isEnabled());
    await page.locator('#sheetClose').click();
    await page.locator('#btnMenu').click();
    await page.getByText('费用与医保', { exact: true }).click();
    const bill = page.locator('#dKv');
    assert.equal(await bill.locator('dt:has-text("医保支付") + dd').innerText(), '¥' + covered.toFixed(2));
    assert.equal(await bill.locator('dt:has-text("家庭自付") + dd').innerText(), '¥' + (799 + price - covered).toFixed(2));
    assert.deepEqual(errors, []);
    console.log('药库分类、跨类搜索、返回列表，以及新药的泵入与静滴医嘱均通过。');
    await checkPediatricGlucose(browser);
    await checkAlcoholInteraction(browser);
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
