const assert = require('node:assert/strict');
const CHART = require('../prototype/chart');
const { launchBrowser, gameUrl } = require('./browser');

function verifyPlot() {
  const labels = [], dots = [], segments = [];
  const context = new Proxy({
    fillText: text => labels.push(text),
    fillRect: (x, y, width, height) => { if (width === 4 && height === 4) dots.push([x, y]); },
    lineTo(x, y) { if (this.strokeStyle === '#d35400') segments.push([x, y]); },
    measureText: () => ({ width: 12 }),
  }, { get: (target, key) => target[key] ?? (() => {}) });
  const canvas = { clientWidth: 390, clientHeight: 230, getContext: () => context };
  CHART.render(canvas, [{ t: 20, glu: 5 }], 'glu');
  assert.equal(dots.length, 1, '单个有效采样点应可见');
  assert.deepEqual(labels.filter(label => label.includes(':')), ['00:00:20']);

  dots.length = labels.length = 0;
  CHART.render(canvas, [5, null, 6, 7, null, 8].map((glu, i) => ({ t: i * 10, glu })), 'glu');
  assert.equal(dots.length, 2, '两侧的孤立有效点保留');
  assert.equal(segments.length, 1, '折线只连结相邻的有效点');
  assert.deepEqual(labels.filter(label => label.includes(':')), ['00:00:00', '00:00:16', '00:00:33', '00:00:50']);

  labels.length = 0;
  CHART.render(canvas, [{ t: 0, glu: 5 }, { t: 60, glu: 6 }], 'glu');
  assert.deepEqual(labels.filter(label => label.includes(':')), ['00:00:00', '00:00:20', '00:00:40', '00:01:00']);

  labels.length = 0;
  CHART.render(canvas, [{ t: 0, sys: null, dia: null, map: 84 }, { t: 10, sys: null, dia: null, map: 92 }], 'bp');
  const pressureTicks = labels.map(Number).filter(Number.isFinite);
  assert.ok(pressureTicks.length && pressureTicks.every(pressure => pressure > 75 && pressure < 100));

  labels.length = 0;
  CHART.render(canvas, [{ t: 20, glu: null }], 'glu');
  assert.deepEqual(labels, ['还没有足够数据']);
}

async function main() {
  verifyPlot();
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      const raf = window.requestAnimationFrame.bind(window);
      let time = 0;
      window.requestAnimationFrame = callback => {
        if (callback.name !== 'loop') return raf(callback);
        window.advanceWardFrames = count => { for (let i = 0; i < count; i++) callback(time += 500); };
        return 0;
      };
    });
    const captureCharts = () => page.evaluate(() => {
      const render = window.CHART.render;
      window.chartFrames = [];
      window.CHART.render = (canvas, history, group) => {
        window.chartFrames.push({ history: structuredClone(history), group });
        render(canvas, history, group);
      };
    });
    await page.goto(gameUrl);
    await captureCharts();
    await page.evaluate(() => window.__LIFE_GAME.startCase('exploration', false, 1));
    const dismissAdmission = async () => {
      const intro = page.locator('#admissionIntro');
      await intro.click();
      await intro.waitFor({ state: 'detached' });
    };
    const advance = count => page.evaluate(n => window.advanceWardFrames(n), count);
    const chart = page.locator('#sheet.on #chartCv');
    const snapshot = () => chart.evaluate(canvas => canvas.toDataURL());
    const lastFrame = () => page.evaluate(() => window.chartFrames.at(-1));
    const drawCount = () => page.evaluate(() => window.chartFrames.length);
    const closeChart = () => page.locator('#sheetClose').click();

    await dismissAdmission();
    await advance(3);
    await page.locator('#miniEcg').click();
    const initial = await snapshot();
    const before = await lastFrame();
    await advance(2);
    assert.equal(await drawCount(), 1, '同一采样无须重绘');
    await advance(30);
    assert.ok((await lastFrame()).history.length > before.history.length);
    assert.notEqual(await snapshot(), initial, '已打开的图在新采样后更新');

    await closeChart();
    await page.locator('#pause').click();
    await page.locator('#miniEcg').click();
    const pausedTime = await page.evaluate(() => window.__LIFE_GAME.S.t);
    const pausedDraws = await drawCount();
    await advance(30);
    assert.equal(await page.evaluate(() => window.__LIFE_GAME.S.t), pausedTime);
    assert.equal(await drawCount(), pausedDraws, '暂停不产生新采样或重绘');
    const firstBedHistory = (await lastFrame()).history;

    await page.evaluate(() => {
      const game = window.__LIFE_GAME;
      game.startCase({ id: 'chart-ed-test', diff: 6, tags: [], goals: [], init: { ...window.CASEGEN.BASE } });
      game.E.tick(game.S, 1);
    });
    await dismissAdmission();
    assert.equal(await chart.count(), 0, '接诊切床关闭旧床趋势图');
    await page.evaluate(() => window.openChart('k'));
    assert.deepEqual(await page.locator('#sheetList [data-g]').evaluateAll(tabs => tabs.map(tab => tab.dataset.g)), ['bp', 'hr']);
    const edChart = await lastFrame();
    assert.equal(edChart.group, 'bp');
    assert.deepEqual(Object.keys(edChart.history[0]).sort(), ['dia', 'hr', 'map', 'rr', 'sys', 't']);
    const secondBedTime = await page.evaluate(() => window.__LIFE_GAME.S.history.at(-1).t);
    assert.equal(edChart.history.at(-1).t, secondBedTime, '高难度图使用当前床采样');

    await page.evaluate(() => {
      const game = window.__LIFE_GAME;
      game.switchBed(game.beds[0].S);
    });
    assert.equal(await chart.count(), 0, '切回原床关闭高难度图');
    await page.evaluate(() => window.openChart('k'));
    assert.equal((await lastFrame()).group, 'k');
    assert.deepEqual((await lastFrame()).history, firstBedHistory);

    await page.evaluate(() => {
      const init = { ...window.CASEGEN.BASE, svr: 9, vol: 4 };
      window.__LIFE_GAME.startCase({ id: 'pulsatile-low-pressure-test', diff: 1, tags: [], goals: [], init });
    });
    await dismissAdmission();
    const pressure = page.locator('#vitals [data-v="bp"]');
    const pressureValue = pressure.locator('.v');
    const readSigns = () => page.evaluate(() => window.SIGNS.detect(window.__LIFE_GAME.S).map(sign => sign.id));
    assert.equal(await pressure.locator('.k').textContent(), '血压');
    assert.match(await pressureValue.textContent(), /^\d+\|\d+$/);
    assert.equal(await pressure.evaluate(el => el.classList.contains('bad')), true);
    assert.ok((await readSigns()).some(id => ['hypotension', 'severe_hypotension'].includes(id)));

    const map = await page.evaluate(() => {
      const game = window.__LIFE_GAME;
      const previous = game.S;
      const init = { ...window.CASEGEN.BASE, rhythm: 'pea', vol: 5, svr: 22 };
      game.startCase({ id: 'nonpulsatile-pressure-test', diff: 1, tags: [], goals: [], init });
      const patient = game.S;
      if (!game.E.advancedDeviceAction(patient, 'vaEcmo', true).ok) throw new Error('VA-ECMO 启动失败');
      const { map, sys, dia } = game.E.bp(patient);
      if (map !== sys || sys !== dia) throw new Error('引擎血压应沿用内部计算格式');
      patient.history = [{ t: 1, sys: 120, dia: 80, map: 93 }, { t: 11, sys, dia }, { t: 21, sys, dia, map }];
      game.switchBed(previous);
      game.switchBed(patient);
      return map;
    });
    await dismissAdmission();
    assert.equal(await pressure.locator('.k').textContent(), '平均动脉压');
    assert.equal(await pressureValue.textContent(), String(map));
    assert.equal(await pressure.evaluate(el => el.classList.contains('bad')), false);
    const falseAlerts = ['hypotension', 'severe_hypotension', 'narrow_pulse_pressure', 'arrest_low_perfusion'];
    assert.ok((await readSigns()).every(id => !falseAlerts.includes(id)));

    const assertPressureHistory = async () => {
      await page.evaluate(() => window.openChart('bp'));
      const history = (await lastFrame()).history.map(({ sys, dia, map }) => ({ sys, dia, map }));
      assert.deepEqual(history, [{ sys: 120, dia: 80, map: 93 }, { sys: null, dia: null, map }, { sys: null, dia: null, map }]);
    };
    await assertPressureHistory();
    await page.reload();
    await captureCharts();
    await page.locator('#lobby [data-bed][aria-current="true"]').click();
    assert.equal(await pressureValue.textContent(), String(map));
    await assertPressureHistory();

    await page.evaluate(() => {
      const game = window.__LIFE_GAME;
      const unsupported = game.S;
      if (!game.E.advancedDeviceAction(unsupported, 'vaEcmo', false).ok) throw new Error('VA-ECMO 撤除失败');
      game.switchBed(game.beds[2].S);
      game.switchBed(unsupported);
    });
    assert.equal(await pressureValue.textContent(), '0');
    assert.equal(await pressure.evaluate(el => el.classList.contains('bad')), true);
    assert.ok((await readSigns()).includes('arrest_low_perfusion'));
    assert.ok((await readSigns()).every(id => !['hypotension', 'severe_hypotension', 'narrow_pulse_pressure'].includes(id)));
    assert.deepEqual(errors, []);
    console.log('指标走势、暂停与切床信息边界、无搏动 MAP 和旧档监护通过');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
