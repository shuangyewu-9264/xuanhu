const assert = require('node:assert/strict');
const { launchBrowser, gameUrl } = require('./browser');

async function main() {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      const raf = window.requestAnimationFrame.bind(window);
      let frameTime = 0;
      window.requestAnimationFrame = callback => {
        if (callback.name !== 'loop') return raf(callback);
        window.advanceCatalogFrame = () => callback(frameTime += 500);
        return 0;
      };
    });
    await page.goto(gameUrl);

    const orders = await page.evaluate(() => window.SUBSTANCES.ALL.flatMap(item =>
      (item.routes || []).flatMap((route, routeIndex, routes) => {
        const timed = route.infusionMinutes || route.infusionMinutesPerUnit;
        const pump = !!route.pumpHalfLife;
        if (!pump && !timed && !/静滴|静脉滴注|输液|挂液|输血|输注|泵入/.test(route.r)) return [];
        const minutes = route.infusionMinutesPerUnit == null ? route.infusionMinutes :
          route.infusionMinutesPerUnit * route.d;
        return [{ id: item.id, name: item.n, route: route.r, routeIndex, routeCount: routes.length,
           pump, minutes, defaultRate: route.d, unit: route.unit || item.unit,
           pediatricDextrose: item.id === 'dextrose10' && route.pediatricOnly === true }];
      })));
    assert.ok(orders.some(order => order.pump) && orders.some(order => order.minutes > 0),
      '药库需同时覆盖定时输注与持续泵药');
     assert.equal(orders.filter(order => order.pediatricDextrose).length, 1);

    const failures = [];
    for (const order of orders) {
      const result = await page.evaluate(order => {
        const select = selector => document.querySelector(selector);
        const expect = (condition, reason) => {
          if (!condition) throw new Error(reason);
        };
        const click = selector => {
          const element = select(selector);
          expect(element?.getClientRects().length > 0 && !element.disabled, '入口不可用 ' + selector);
          element.click();
        };
        const game = window.__LIFE_GAME;
        const panel = select('#infusionPanel');
        const list = select('#infusionList');
        const detail = '#detail.on[data-view="infusions"]';
         const { id, name, route, routeIndex, routeCount, pump, minutes, defaultRate, unit, pediatricDextrose } = order;
        const itemId = CSS.escape(id);
        const previousToast = select('#toast.on')?.textContent;

        try {
          expect(pump || minutes > 0, '药库途径缺少输注时长');
           const admission = pediatricDextrose ? window.CASEGEN.generate(7, 19) : {
            ...game.E.CASES.exploration,
            prehospitalAccess: { type: 'cvc', side: 'right' },
           };
           game.startCase(admission, true, admission.diff);
          click('#admissionIntro');
           expect(pediatricDextrose ? game.S.cas.pediatricAdmission && game.S.patient.age === 6 && game.S.glu < 3
             : game.S.patient.age >= 18, '未使用此输注途径适用的年龄和病情');
          expect(panel.hidden && !list.children.length, '新床位已有床旁输注');

          click('#btnDrug');
          const search = select('#sheet.on #drugSearch');
          expect(search, '药库缺少搜索入口');
          search.value = name;
          search.dispatchEvent(new Event('input', { bubbles: true }));
          click(`#drugList button[data-id="${itemId}"]`);

          if (routeCount > 1) {
            const button = `#sheet.on [data-ri="${routeIndex}"]`;
            expect(select(button)?.textContent.trim() === route, '医嘱缺少目标给药途径');
            click(button);
            expect(select(button).getAttribute('aria-pressed') === 'true', '目标给药途径未选中');
          }
          const confirm = '#sheet.on #dGo';
          expect(select(confirm)?.textContent.trim().startsWith(`开始${route} ${name}`), '医嘱确认文案未匹配');
          click(confirm);
          expect(!panel.hidden && list.children.length === 1, '给药后床旁在挂列表未出现');
          const row = list.firstElementChild;
          expect(row.querySelector('.infusion-name').textContent === name, '床旁在挂药物名称未匹配');
          expect(row.querySelector('.infusion-state').textContent === (pump ? '持续泵入' : route), '床旁在挂状态未匹配');
          const progress = row.querySelector('progress');
          expect(progress, '床旁在挂进度条未出现');
          if (pump) {
            expect(progress.position === -1, '持续泵进度条应使用未定进度');
            const rate = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 3, useGrouping: false }).format(defaultRate);
            expect(row.querySelector('.infusion-meta').textContent === `泵速 ${rate} ${unit}`, '床旁泵速或单位未匹配');
          } else {
            expect(progress.value === 0 && Math.abs(progress.max - minutes) < 1e-7, '定时进度初始值或时长未匹配');
            game.S.t += minutes * 60 / 4;
            window.advanceCatalogFrame();
            window.advanceCatalogFrame();
            expect(progress.value >= minutes / 4 && progress.value < minutes, '定时进度未随模拟时间推进');
            const amounts = row.querySelector('.infusion-meta').textContent;
            expect(/已输 .+剩余 /.test(amounts), '床旁缺少已输量或剩余时间');
            if (unit === 'mL') expect(/^已输 <?\d+ \/ /.test(amounts), '床旁体积应显示整毫升');
            else if (unit === 'U' && ['输血', '输注'].includes(route)) expect(/^已输 \d+\.\d{2} \/ /.test(amounts), '血制品已输量应显示两位小数');
            else expect(/^已输 <?\d+(?:\.\d)? \/ /.test(amounts), '床旁已输药量最多显示一位小数');
          }

          click('#sheet.on #sheetClose');
          click('#bedsideInfusionDetails');
          if (pump) {
            click(`${detail} [data-pump-id="${itemId}"]`);
            click('#sheet.on #dStop');
          } else {
            click(`${detail} [data-infusion-id="${itemId}"]`);
            click(`${detail} [data-stop-infusion]`);
          }
          expect(panel.hidden && !list.children.length, '停止后床旁仍显示在挂药物');
          const active = select(`${detail} .infusion-section:first-child`);
          expect(active?.querySelector('.infusion-empty'), '停止后详情仍显示在挂药物');
          expect(select(detail).textContent.includes(pump ? '已停泵' : '已停止'), '近期记录未显示停止状态');
          return null;
        } catch (error) {
          const toast = select('#toast.on')?.textContent;
          return toast && toast !== previousToast ? `${error.message}（提示：${toast}）` : error.message;
        }
      }, order);
      if (result) failures.push(`${order.name} · ${order.route}：${result}`);
    }

    assert.deepEqual([...failures, ...errors], [], '药库输注走查发现异常');
    const restrictions = await page.evaluate(() => {
      const game = window.__LIFE_GAME;
      const { E } = game;
      const select = selector => document.querySelector(selector);
      const advance = () => { window.advanceCatalogFrame(); window.advanceCatalogFrame(); };
      const openDrug = id => {
        if (!select('#sheet.on #drugSearch')) select('#btnDrug').click();
        const search = select('#drugSearch');
        search.value = window.SUBSTANCES.byId(id).n;
        search.dispatchEvent(new Event('input', { bubbles: true }));
        select(`#drugList button[data-id="${id}"]`).click();
      };
      const confirmation = () => {
        const button = select('#sheet.on #dGo');
        return button ? [button.disabled, button.hasAttribute('data-open-access'), button.textContent.trim()] : null;
      };

      game.startCase({ ...E.CASES.exploration, prehospitalAccess: { type: 'cvc', side: 'right' } }, true);
      select('#admissionIntro').click();
      const { S } = game;
      E.give(S, 'calcitonin', 4, '肌注');
      openDrug('calcitonin');
      const cooldown = confirmation();
      S.t = S.given.at(-1).t + 600;
      advance();
      const afterCooldown = confirmation();
      select('#dGo').click();
      const calcitoninOrders = S.given.filter(order => order.id === 'calcitonin').length;

      const lines = S.vascularAccess.lines;
      S.vascularAccess.lines = [];
      S.ca = 1.7;
      openDrug('zoledronicAcid');
      const withoutAccess = confirmation();
      S.ca = 1;
      select('#dGo').click();
      const blockedBeforeRefresh = confirmation();
      advance();
      const blockedWithoutAccess = confirmation();

      S.ca = 1.7;
      S.renalFactor = 0.48;
      advance();
      const restoredWithoutAccess = confirmation();
      S.vascularAccess.lines = lines;
      advance();
      const impairedWithAccess = confirmation();

      S.renalFactor = 0.08;
      advance();
      const blockedWithAccess = confirmation();
      S.renalFactor = 1;
      advance();
      const restoredWithAccess = confirmation();

      S.gfr = 45;
      select('#dGo').click();
      const revisedBeforeGiving = confirmation();
      E.endCase(S, 'discharge');
      select('#dGo').click();
      const endedWithoutGiving = !S.given.some(order => order.id === 'zoledronicAcid');
      return { cooldown, afterCooldown, calcitoninOrders, withoutAccess, blockedBeforeRefresh, blockedWithoutAccess,
        restoredWithoutAccess, impairedWithAccess, blockedWithAccess, restoredWithAccess, revisedBeforeGiving, endedWithoutGiving };
    });
    assert.equal(restrictions.cooldown[0], true);
    assert.equal(restrictions.afterCooldown[0], false);
    assert.equal(restrictions.calcitoninOrders, 2);
    assert.deepEqual(restrictions.withoutAccess, [false, true, '前往建立通路']);
    assert.deepEqual(restrictions.blockedBeforeRefresh?.slice(0, 2), [true, false]);
    assert.deepEqual(restrictions.blockedWithoutAccess?.slice(0, 2), [true, false]);
    assert.deepEqual(restrictions.restoredWithoutAccess, [false, true, '前往建立通路']);
    assert.deepEqual(restrictions.impairedWithAccess.slice(0, 2), [false, false]);
    assert.match(restrictions.impairedWithAccess[2], /输注 30 分钟/);
    assert.deepEqual(restrictions.blockedWithAccess.slice(0, 2), [true, false]);
    assert.deepEqual(restrictions.restoredWithAccess.slice(0, 2), [false, false]);
    assert.match(restrictions.restoredWithAccess[2], /输注 15 分钟/);
    assert.match(restrictions.revisedBeforeGiving?.[2] ?? '', /输注 30 分钟/);
    assert.equal(restrictions.endedWithoutGiving, true);
    assert.deepEqual(errors, [], '给药条件刷新出现浏览器错误');
    const continuous = orders.filter(order => order.pump).length;
    console.log(`药库共 ${orders.length} 条输注途径通过给药、床旁显示及停止检查（${orders.length - continuous} 条定时输注，${continuous} 条持续泵药），降钙药复用间隔、禁忌和通路状态刷新通过。`);
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
