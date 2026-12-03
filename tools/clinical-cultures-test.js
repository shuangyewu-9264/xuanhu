const assert = require('node:assert/strict');
require('../prototype/substances');
const G = require('../prototype/generator');
const E = require('../prototype/engine');
const C = require('../prototype/clinical-cultures');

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
console.log('培养时间线、采样快照、病历回放、难度提示与病灶引流通过。');
