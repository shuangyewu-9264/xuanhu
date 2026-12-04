const assert = require('node:assert/strict');
require('../prototype/substances');
const G = require('../prototype/generator');
const E = require('../prototype/engine');
const C = require('../prototype/clinical-cultures');
const INTAKE = require('../prototype/intake');

function patient(id, difficulty, seed) {
  const cas = G.generate(difficulty, seed, [id]);
  return E.create(cas, cas.patient);
}
function collect(S, id) {
  E.orderTest(S, id);
  const order = S.tests[id];
  assert.ok(order && !order.done);
  return order;
}
function finish(S, id) {
  const order = S.tests[id];
  while (!order.done) {
    S.t = order.readyAt;
    E.pollTests(S);
  }
  return E.reports(S, id);
}
for (const level of [1, 5, 6, 7]) {
  let bed;
  for (let seed = 1; seed < 300; seed++) {
    const candidate = patient('pyelonephritis', level, seed);
    if (!candidate.tests.urine_culture && candidate.microbiology.organismId === 'ecoli' &&
        C.makeOrder(candidate, 'urine_culture').stages.length === 3) { bed = candidate; break; }
  }
  assert.ok(bed);
  const order = collect(bed, 'urine_culture');
  const charge = bed.cost;
  assert.equal(E.orderTest(bed, 'urine_culture'), order.readyAt);
  assert.equal(bed.cost, charge);
  const saved = JSON.parse(JSON.stringify(order));
  const restored = patient('pyelonephritis', level, bed.cas.seed);
  restored.tests.urine_culture = saved;
  assert.equal(E.reports(bed, 'urine_culture').length, 0);
  bed.t = order.readyAt - 1;
  E.pollTests(bed);
  assert.equal(E.reports(bed, 'urine_culture').length, 0);
  bed.t++;
  E.pollTests(bed);
  const first = E.reports(bed, 'urine_culture')[0];
  assert.doesNotMatch(JSON.stringify(first.rows), /大肠埃希菌|头孢曲松/);
  assert.ok(first.reportedAt > 3600 && first.reportedAt < 4 * 3600);
  const reports = finish(bed, 'urine_culture');
  assert.deepEqual(reports, finish(restored, 'urine_culture'));
  assert.equal(reports.length, 3);
  assert.match(reports[1].rows.find(r => r.label === '鉴定').value, /大肠埃希菌/);
  assert.ok(reports[2].rows.some(r => r.label === '头孢曲松' && ['S','R'].includes(r.value)));
  assert.equal(reports[2].rows.some(r => r.label === '用药提示'), level <= 5);
  assert.doesNotMatch(reports[2].rows.find(r => r.label === '用药提示')?.value ?? '', /呋喃妥因/);
}
{
  const bed = E.create(G.generate(5, 909));
  INTAKE.init(bed);
  const order = collect(bed, 'urine_culture');
  bed.t = order.readyAt;
  E.pollTests(bed);
  collect(bed, 'penicillin_skin');
  assert.equal(C.hasDocumentedAllergy(bed), false);
  bed.t = order.readyAt;
  E.pollTests(bed);
  assert.equal(E.knownResults(bed).penicillinSkinPositive.value, 1);
  const reports = finish(bed, 'urine_culture');
  for (const report of reports.slice(1)) {
    const hint = report.rows.find(r => r.label === '用药提示').value;
    assert.match(hint, /左氧氟沙星/);
    assert.doesNotMatch(hint, /头孢|哌拉西林|美罗培南/);
  }
  assert.equal(reports[2].rows.find(r => r.label === '头孢曲松').value, 'S');
}
{
  const bed = E.create(G.generate(5, 909));
  INTAKE.init(bed);
  const order = collect(bed, 'urine_culture');
  bed.t = order.stages[1].at;
  E.pollTests(bed);
  assert.match(E.reports(bed, 'urine_culture').at(-1).rows.find(r => r.label === '用药提示').value, /头孢曲松/);
  assert.equal(INTAKE.ask(bed, 'patient', 'allergies').status, 'learned');
  const legacyOrder = JSON.parse(JSON.stringify(order));
  delete legacyOrder.stages[2].medicationHint;
  legacyOrder.stages[2].rows.push({ label: '用药提示', value: '对本株敏感且能到达此部位：头孢曲松。用药前核对过敏史。' });
  bed.tests.urine_culture = JSON.parse(JSON.stringify(order));
  const final = finish(bed, 'urine_culture').at(-1);
  assert.doesNotMatch(final.rows.find(r => r.label === '用药提示').value, /头孢|哌拉西林|美罗培南/);
  assert.equal(final.rows.find(r => r.label === '头孢曲松').value, 'S');
  bed.tests.urine_culture = legacyOrder;
  const legacy = finish(bed, 'urine_culture').at(-1);
  assert.deepEqual(legacy.rows, final.rows.filter(r => r.label !== '用药提示'));
}
{
  const bed = patient('influenza', 3, 45);
  const order = collect(bed, 'blood_culture');
  const reports = finish(bed, 'blood_culture');
  assert.match(reports[0].rows.at(-1).value, /截至/);
  assert.match(reports[1].rows.at(-1).value, /未检出/);
  assert.ok(order.done);
  assert.ok(reports[1].reportedAt > 18 * 3600);
}
{
  const bed = patient('skinAbscess', 2, 42);
  E.ACTIONS.abscess_drainage.apply(bed);
  assert.equal(bed.microbiology.controlledAt, null);
  assert.equal(E.orderTest(bed, 'pus_culture'), null);
  E.examine(bed, 'skin');
  E.ACTIONS.abscess_drainage.apply(bed);
  assert.equal(bed.microbiology.controlledAt, 0);
  E.give(bed, 'cefazolin');
  bed.t = 900;
  assert.equal(collect(bed, 'pus_culture').sampledAt, 0);
  assert.ok(finish(bed, 'pus_culture').every(report => report.rows.find(r => r.label === '采样前抗菌药').value === '未记录'));
  assert.equal(E.orderTest(bed, 'pus_culture'), null);
}
{
  const bed = patient('obstructivePyelonephritis', 7, 12);
  E.ACTIONS.catheter.apply(bed);
  E.ACTIONS.nephrostomy.apply(bed);
  assert.equal(bed.microbiology.controlledAt, null);
  bed.t = E.orderTest(bed, 'renal_us');
  E.pollTests(bed);
  E.ACTIONS.nephrostomy.apply(bed);
  assert.equal(bed.microbiology.controlledAt, bed.t);
  const cost = bed.cost;
  E.ACTIONS.ureteral_stent.apply(bed);
  assert.equal(bed.cost, cost);
}
{
  const withPneumoniaShunt = cas => ({ ...cas, init: { ...cas.init, pneumoniaGasExchangeLoad: 0.10 } });
  const advance = (S, seconds) => {
    while (seconds > 0 && S.running) {
      const step = Math.min(5, seconds);
      E.tick(S, step);
      G.step(S, step, E);
      seconds -= step;
    }
    assert.ok(S.running);
  };

  const adult = G.generateVersion(7, 42, 20, ['communityPneumonia']);
  const olderAdult = G.generateVersion(7, 2845, 20);
  assert.ok(olderAdult.patient.age >= 65 && olderAdult.init.chronicPaco2 > 40);
  for (const cas of [adult, olderAdult]) {
    const legacy = E.create(cas);
    const acute = E.create(withPneumoniaShunt(cas));
    assert.equal(legacy.shuntSrc.pneumonia, undefined);
    assert.equal(acute.shuntSrc.pneumonia, 0.10);
    assert.ok(acute.pao2 < legacy.pao2 && acute.spo2 < legacy.spo2, '新增分流应降低首帧氧合');
  }
  const child = E.create(G.generateVersion(7, 4, 20));
  assert.ok(child.patient.age < 18 && child.tags.includes('communityPneumonia'));
  advance(child, 60);
  assert.equal(child.pneumoniaGasExchangeLoad, undefined);
  assert.equal(child.shuntSrc.pneumonia, undefined);

  const cas = withPneumoniaShunt(adult);
  const roomAir = E.create(cas);
  const oxygenOnly = E.create(cas);
  const treated = E.create(cas);
  E.setOxygenFlow(oxygenOnly, 2);
  E.setOxygenFlow(treated, 2);
  for (const S of [roomAir, oxygenOnly, treated]) advance(S, 60);
  assert.ok(oxygenOnly.spo2 > roomAir.spo2 + 1, '氧疗先改善实际氧合');
  const access = E.startAccess(treated, 'piv');
  assert.ok(access.ok);
  const accessSeconds = access.attempt.endsAt - treated.t;
  for (const S of [oxygenOnly, treated]) advance(S, accessSeconds);
  assert.equal(treated.microbiology.susceptibility.ceftriaxone, 'S');
  assert.ok(E.orderMedication(treated, 'ceftriaxone', 2, '静滴').ok);
  for (const S of [oxygenOnly, treated]) advance(S, 30 * 60);
  assert.ok(treated.infection < oxygenOnly.infection && treated.pneumoniaGasExchangeLoad > 0.02,
    '感染先好转，分流负担稍后回落');

  const saved = JSON.parse(JSON.stringify({ ...treated, cas: undefined }));
  const restored = Object.assign(E.create(cas), saved);
  E.restorePatient(restored, saved);
  for (const S of [oxygenOnly, treated, restored]) advance(S, 60 * 60);
  assert.equal(restored.pneumoniaGasExchangeLoad, treated.pneumoniaGasExchangeLoad);
  assert.equal(restored.shuntSrc.pneumonia, treated.shuntSrc.pneumonia);
  assert.ok(oxygenOnly.infection >= adult.init.infection && oxygenOnly.pneumoniaGasExchangeLoad >= 0.10);
  assert.ok(restored.infection < 0.18 && restored.pneumoniaGasExchangeLoad < 0.02);
  assert.ok(restored.pulmonaryInfiltrate > 0.45 && E.roomAirSaturation(restored) >= 94,
    '撤氧评估随氧合改善，肺浸润仍可在影像上显示');
}
console.log('培养时间线、采样快照、病历回放、难度提示、病灶引流与肺炎氧合通过。');
