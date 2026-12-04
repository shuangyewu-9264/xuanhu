/* 门脉高压出血的生成、药效、镜下诊治和存档回归。 */
'use strict';
const assert = require('node:assert/strict');
const substances = require('../prototype/substances');
const G = require('../prototype/generator');
const E = require('../prototype/engine');
const diagnosis = require('../prototype/diagnosis');
const share = require('../prototype/share');
const { rescue } = require('./n7-rescue-test');

const condition = 'varicealBleed';
const minute = 60;
const subtypes = ['esophageal', 'gastricFundal'];
const actions = { esophageal: 'variceal_banding', gastricFundal: 'variceal_glue' };
const subtypeText = { esophageal: /食管.*曲张/, gastricFundal: /胃底.*曲张/ };
const previousVersion = 14;
const standaloneVersion = 15;
const mixedVersion = 16;
const companions = {
  asthma: { history: /喘鸣/, name: /支气管痉挛/, limit: /气道痉挛尚未缓解/ },
  hypogly: { history: /胰岛素/, name: /低血糖/, limit: /血糖.*出院目标/ },
  bph: { history: /排尿|尿不出/, name: /急性尿潴留/, limit: /急性尿潴留未解除/ },
};
const octreotidePump = substances.byId('octreotide').routes.find(route => route.pumpHalfLife);

function advance(S, seconds) {
  while (seconds > 0 && S.running) {
    const dt = Math.min(5, seconds);
    E.tick(S, dt);
    G.step(S, dt, E);
    seconds -= dt;
  }
}

function reload(S, saved = JSON.parse(JSON.stringify(S))) {
  const original = S.cas;
  const cas = original.seed == null ? original : G.generateVersion(original.diff, original.seed,
    original.genVersion, original.cases);
  const restored = Object.assign(E.create(cas), saved, { cas });
  E.restorePatient(restored, saved);
  E.restoreBleeding(restored, saved);
  return restored;
}

function give(S, id, dose, route) {
  const result = E.orderMedication(S, id, dose, route);
  assert.ok(result.ok, `${id}：${result.reason || result.status}`);
}

function ensureAccess(S) {
  for (const type of ['piv', 'io', 'piv']) {
    if (E.accessState(S).available) return;
    const result = E.startAccess(S, type);
    assert.ok(result.ok, result.reason);
    advance(S, result.attempt.endsAt - S.t);
  }
  assert.ok(E.accessState(S).available, '复苏前建立血管通路');
}

function completeEndoscopy(S) {
  const ready = E.orderTest(S, 'upper_endoscopy');
  assert.ok(Number.isFinite(ready), S.log.at(-1)?.[1]);
  advance(S, ready - S.t);
  E.pollTests(S);
  const report = E.reports(S, 'endoscopy').at(-1);
  assert.ok(report, '应取得包含镜下所见的报告');
  return report;
}

function reportText(report) {
  return report.rows.map(({ label, value }) => `${label} ${value}`).join('\n');
}

function seedsBySubtype(difficulty, only) {
  const seeds = new Map();
  for (let seed = 0; seed < 2048 && seeds.size < subtypes.length; seed++) {
    const cas = G.generate(difficulty, seed, only);
    if (cas.cases[0] !== condition) continue;
    if (difficulty <= 2 || only) assert.deepEqual(cas.cases, [condition]);
    if (difficulty < 7 && cas.cases.length !== 1) continue;
    const subtype = E.create(cas).varicealBleed.subtype;
    if (!seeds.has(subtype)) seeds.set(subtype, seed);
  }
  assert.deepEqual([...seeds.keys()].sort(), [...subtypes].sort(), `难度 ${difficulty} 覆盖两种亚型`);
  return seeds;
}

assert.ok(G.VERSION >= mixedVersion);
assert.throws(() => G.generateVersion(5, 1, mixedVersion, [condition]), /难度 6/);
assert.deepEqual(G.generate(1, 1, [condition]).cases, [condition]);
for (const companion of [...Object.keys(companions), 'bleed']) {
  assert.throws(() => G.generate(2, 1, [condition, companion]), /单病种/);
  assert.throws(() => G.generateVersion(6, 1, mixedVersion, [condition, companion]), /单病种/);
  assert.throws(() => G.generateVersion(7, 1, standaloneVersion, [condition, companion]), /单病种/);
}
for (const difficulty of [3, 4, 5, 6, 7]) {
  for (const companion of Object.keys(companions)) {
    assert.deepEqual(G.generate(difficulty, 1, [companion, condition]).cases, [condition, companion]);
  }
}
assert.throws(() => G.generate(7, 1, [condition, 'asthma', 'hypogly']), /伴病数量/);
for (const incompatible of ['bleed', 'digoxinTox', condition, 'unknown']) {
  assert.throws(() => G.generate(7, 1, [condition, incompatible]), RangeError, `不兼容的伴病 ${incompatible}`);
}
for (const [seed, cases, patient] of [
  [2, ['burn', 'asthma', 'hypogly'], '徐洁'],
  [43, ['fallTrauma'], '郑志强'],
  [502, ['apap', 'bph', 'htnEmergency'], '冯辉'],
]) {
  const legacy = G.generateVersion(6, seed, previousVersion);
  assert.deepEqual(legacy.cases, cases, `v14 种子 ${seed}`);
  assert.equal(legacy.patient.name, patient);
  assert.equal(E.create(legacy).varicealBleed, undefined);
}
for (const difficulty of [1, 6, 7]) {
  for (const [subtype, seed] of seedsBySubtype(difficulty)) {
    const natural = G.generate(difficulty, seed);
    const replay = G.generateVersion(difficulty, seed, natural.genVersion);
    assert.deepEqual(replay.init, natural.init);
    const S = E.create(replay);
    assert.equal(S.varicealBleed.subtype, subtype);
    assert.ok(S.varicealBleed.bleedingActive && S.bleedingSites[condition] > 0);
    assert.equal(S.bleedingSites.bleed, undefined);
    assert.ok(!G.generateVersion(difficulty, seed, previousVersion).cases.includes(condition));
  }
}

/* 固定的第 15 版会诊码须按原版重建，即使新版本同种子会自然叠加伴病。 */
{
  const code = 'HX2-eyJ2IjoyLCJjIjoiZ2VuIiwicyI6MTI1LCJnIjoxNSwiZCI6NywicCI6eyJuIjo' +
    'i6YOR55CzIiwieCI6IuWlsyIsImEiOjY5LCJ3Ijo1MywiaCI6MTU5fX0-7usa';
  const parsed = share.parse(code);
  assert.ok(parsed.ok, parsed.err);
  const legacy = share.rebuild(parsed.data, E);
  assert.equal(legacy.cas.genVersion, standaloneVersion);
  assert.deepEqual(legacy.cas.cases, [condition]);
  assert.deepEqual(G.generateVersion(7, legacy.cas.seed, mixedVersion).cases, [condition, 'bph']);
  assert.equal(legacy.patient.name, '郑琳');
  assert.equal(legacy.varicealBleed.subtype, 'gastricFundal');
  assert.equal(share.make(legacy), code);
}

const mixed = new Map();
for (let seed = 0; seed < 2048; seed++) {
  const cas = G.generate(7, seed);
  const [primary, companion] = cas.cases;
  if (primary !== condition) continue;
  assert.equal(cas.cases.length, 2, `N7 种子 ${seed} 只叠加一种伴病`);
  assert.ok(Object.hasOwn(companions, companion), `N7 种子 ${seed} 的伴病须兼容`);
  const key = `${cas.init.varicealBleed.subtype}:${companion}`;
  if (!mixed.has(key)) mixed.set(key, cas);
}
for (const subtype of subtypes) {
  for (const [companion, { history, name, limit }] of Object.entries(companions)) {
    const cas = mixed.get(`${subtype}:${companion}`);
    assert.ok(cas, `缺少自然接诊 ${subtype}+${companion}`);
    const explicit = G.generate(7, cas.seed, [condition, companion]);
    assert.deepEqual(explicit.cases, cas.cases);
    const previous = G.generateVersion(7, cas.seed, 20);
    assert.deepEqual(explicit.init, { ...previous.init, genVersion: explicit.genVersion });
    assert.ok(cas.init.vol <= explicit.init.vol);
    assert.deepEqual(cas.init, { ...explicit.init, vol: cas.init.vol });
    assert.deepEqual(G.generate(7, cas.seed, [condition]).cases, [condition]);
    assert.match(cas.chief, /呕血/);
    assert.match(cas.name, /曲张静脉出血/);
    assert.match(cas.name, name);
    assert.ok(cas.admission.history.some(fact => fact.moduleId === companion && history.test(fact.text)));

    const admitted = E.create(cas);
    const parsed = share.parse(share.make(admitted));
    assert.ok(parsed.ok, parsed.err);
    assert.equal(parsed.data.g, G.VERSION);
    const untreated = share.rebuild(parsed.data, E);
    assert.deepEqual(untreated.cas.cases, cas.cases);
    assert.deepEqual(untreated.cas.init, cas.init);
    assert.deepEqual(untreated.patient, admitted.patient);
    assert.ok(untreated.bleedingSites[condition] > 0);
    assert.equal(untreated.bleedingSites.bleed, undefined);
    assert.ok(E.dischargeCheck(untreated).reasons.some(reason => limit.test(reason)));
    assert.ok(E.dischargeCheck(untreated).reasons.some(reason => /未获持久止血/.test(reason)));
    advance(untreated, minute);
    assert.ok(untreated.rbcMass < admitted.rbcMass);
    assert.ok(untreated.varicealBleed.bleedingActive);

    const { S, outcome, assessment } = rescue(cas);
    assert.equal(outcome?.status, 'normal', `${subtype}+${companion}：${assessment.reasons.join('、')}`);
    assert.deepEqual(S.dischargeOutcome, outcome);
    assert.equal(S.bleedingSites[condition], 0);
    assert.ok(E.reports(S, 'endoscopy').some(report => report.kind === 'procedure' &&
      report.values?.varicealSubtype === subtype && report.values.upperGiBleeding === 0));
    const dx = diagnosis.classify(S);
    assert.equal(dx.primaryId, condition);
    assert.ok(dx.evidence.some(item => subtypeText[subtype].test(item)));
    if (companion === 'asthma') {
      assert.ok(untreated.airwayResistance > admitted.airwayResistance);
      assert.ok(S.given.some(order => order.id === 'salbutamol') && S.airwayResistance <= 0.30);
    } else if (companion === 'hypogly') {
      assert.ok(untreated.glu < 4);
      assert.ok(diagnosis.classifyAll(admitted).some(item => item.primaryId === 'hypoglycemia'));
      assert.ok(S.given.some(order => order.id === 'dextrose50') && S.glu >= 4);
    } else {
      assert.equal(admitted.patient.sex, '男');
      assert.ok(admitted.patient.age >= 60 && admitted.patient.age <= 72);
      assert.ok(!untreated.urineDrained && S.urineDrained);
    }
  }
}

const seeds = seedsBySubtype(6, [condition]);
const bed = subtype => E.create(G.generate(6, seeds.get(subtype), [condition]));

for (const subtype of subtypes) {
  const untreated = bed(subtype);
  const medicated = reload(untreated);
  const acidSuppressed = reload(untreated);
  const initialRbcMass = untreated.rbcMass;
  assert.ok(octreotidePump, '奥曲肽应提供持续静脉泵入');
  assert.equal(E.give(medicated, 'octreotide', 50, '静推'), 50);
  assert.equal(E.give(medicated, 'octreotide', octreotidePump.d, octreotidePump.r), octreotidePump.d);
  assert.equal(E.give(acidSuppressed, 'omeprazole', 80, '静推'), 80);
  for (const S of [untreated, medicated, acidSuppressed]) advance(S, 10 * minute);
  const delivered = medicated.pumps.octreotide.delivery;
  assert.equal(delivered.unit, 'μg');
  assert.ok(Math.abs(delivered.dose - octreotidePump.d / 6) < 1e-8, '持续十分钟的实际剂量为小时泵速的六分之一');
  assert.ok(untreated.rbcMass < initialRbcMass, '活动性出血减少红细胞质量');
  assert.ok(medicated.varicealBleed.portalPressureMmHg < untreated.varicealBleed.portalPressureMmHg);
  assert.equal(medicated.varicealBleed.hemostasis, 'none', '降低流速后仍需要内镜治疗');
  assert.ok(medicated.bleedingSites[condition] < untreated.bleedingSites[condition]);
  assert.ok(medicated.rbcMass > untreated.rbcMass, '药效减少实际失血量');
  assert.equal(acidSuppressed.bleedingSites[condition], untreated.bleedingSites[condition]);
  assert.equal(acidSuppressed.rbcMass, untreated.rbcMass);
}

/* 保留旧的奥曲肽与胰岛素相互作用。 */
{
  const insulin = E.create({ id: 'octreotide-interaction', init: { ...G.BASE, glu: 19 } });
  const overlap = reload(insulin);
  for (const S of [insulin, overlap]) assert.equal(E.give(S, 'insulin', 5, '静推'), 5);
  assert.equal(E.give(overlap, 'octreotide', 50, '静推'), 50);
  for (const S of [insulin, overlap]) advance(S, 30 * minute);
  assert.ok(overlap.glu < insulin.glu);
}

function startResuscitation(S) {
  ensureAccess(S);
  give(S, 'octreotide', 50, '静推');
  give(S, 'octreotide', octreotidePump.d, octreotidePump.r);
  give(S, 'ceftriaxone', 1, '静滴');
  give(S, 'prbc', 2, '输血');
  if (S.map < 65) give(S, 'nacl', 500, '静滴');
  if (S.spo2 < 92) E.ACTIONS.oxygen.apply(S);
  for (let elapsed = 0; elapsed < 20 && S.map < 70; elapsed++) {
    if (elapsed >= 4 && S.map < 65 && E.pumpRate(S, 'norepi') === 0) give(S, 'norepi', 6, '泵入');
    advance(S, minute);
  }
  assert.ok(S.running && S.map >= 65 && S.spo2 >= 90, JSON.stringify(E.bp(S)));
}

function assertRejected(S, action) {
  const cost = S.cost;
  const rate = S.bleedingSites[condition];
  const hemostasisAt = S.varicealBleed.hemostasisAt;
  E.ACTIONS[action].apply(S);
  assert.equal(S.cost, cost, `${action} 未执行时不计费`);
  assert.equal(S.bleedingSites[condition], rate, `${action} 未执行时出血量保持`);
  assert.equal(S.varicealBleed.hemostasisAt, hemostasisAt);
}

const postoperative = new Map();
for (const subtype of subtypes) {
  let S = bed(subtype);
  const correct = actions[subtype];
  const wrong = actions[subtypes.find(id => id !== subtype)];
  assertRejected(S, correct);
  assertRejected(S, 'endoscopy');
  startResuscitation(S);

  const hypoxic = reload(S);
  hypoxic.spo2 = 86;
  const hypoxicCost = hypoxic.cost;
  assert.equal(E.orderTest(hypoxic, 'upper_endoscopy'), null);
  assert.equal(hypoxic.cost, hypoxicCost);

  const activeAtSampling = Number(S.bleedingSites[condition] > 0);
  const beforeScope = S.cost;
  const ready = E.orderTest(S, 'upper_endoscopy');
  assert.ok(Number.isFinite(ready), S.log.at(-1)?.[1]);
  assert.ok(Math.abs(S.cost - beforeScope - E.TESTS.upper_endoscopy.cost) < 1e-7);
  assert.ok(ready > S.t, '检查回报需要模拟时间');
  assert.equal(E.reports(S, 'endoscopy').length, 0);
  assertRejected(S, correct);
  const pendingCost = S.cost;
  E.orderTest(S, 'upper_endoscopy');
  assert.equal(S.cost, pendingCost, '等待回报期间重复开立不重复计费');

  S = reload(S);
  advance(S, ready - S.t);
  E.pollTests(S);
  const report = E.reports(S, 'endoscopy').at(-1);
  assert.equal(report.kind, 'endoscopy');
  assert.equal(report.values.varicealSubtype, subtype);
  assert.equal(report.values.upperGiBleeding, activeAtSampling);
  assert.match(reportText(report), subtypeText[subtype]);
  assert.equal(S.varicealBleed.hemostasis, 'none', '检查只确定出血来源');
  assert.deepEqual(E.getReport(reload(S), report.id), report);
  assertRejected(S, wrong);

  const unstable = reload(S);
  unstable.map = 42;
  assertRejected(unstable, correct);
  const beforeTreatment = S.cost;
  E.ACTIONS[correct].apply(S);
  assert.equal(S.bleedingSites[condition], 0, S.log.at(-1)?.[1]);
  assert.ok(!S.varicealBleed.bleedingActive);
  assert.ok(Math.abs(S.cost - beforeTreatment - E.ACTIONS[correct].cost) < 1e-7);
  const receipt = E.reports(S, 'endoscopy').at(-1);
  assert.equal(receipt.kind, 'procedure');
  assert.equal(receipt.values.varicealSubtype, subtype);
  assert.equal(receipt.values.upperGiBleeding, 0);
  assert.equal(receipt.values.varicealHemostasis, subtype === 'esophageal' ? 'banding' : 'glue');
  assertRejected(S, correct);
  S = reload(S);
  assert.equal(E.getReport(S, receipt.id).id, receipt.id);
  assert.equal(S.bleedingSites[condition], 0);
  assert.ok(E.dischargeCheck(S).reasons.some(reason => /止血后观察/.test(reason)));
  postoperative.set(subtype, S);
}

for (const [subtype, baseline] of postoperative) {
  const supported = reload(baseline);
  const firstScope = E.reports(supported, 'endoscopy').find(report => report.kind === 'endoscopy');
  for (let elapsed = 0; elapsed < 40 && !E.dischargeCheck(supported).ok; elapsed++) {
    if (E.pumpRate(supported, 'norepi') && supported.map >= 75) E.stopPump(supported, 'norepi');
    if (supported.o2 && E.roomAirSaturation(supported) >= 94) E.ACTIONS.oxygen_off.apply(supported);
    advance(supported, minute);
  }
  assert.ok(supported.varicealBleed.antibioticProphylaxis, '首剂输注达到预防剂量');
  assert.ok(supported.varicealBleed.portalTherapyDelivered, '急性期给药实际生效');
  assert.equal(supported.varicealBleed.lastRebleedAt, null);
  const discharge = E.dischargeCheck(supported);
  assert.ok(discharge.ok, `${subtype} 完整救治后可出院：${discharge.reasons.join('、')}`);

  // 用同一次成功止血后的病床，隔离高血容量造成的早期复发。
  const stressed = reload(baseline);
  E.stopPump(stressed, 'octreotide');
  stressed.vol = 5.8;
  advance(stressed, 5 * minute);
  const recovered = reload(stressed);
  assert.deepEqual(recovered.varicealBleed, stressed.varicealBleed);
  for (let elapsed = 0; elapsed < 30 && stressed.varicealBleed.lastRebleedAt == null; elapsed++) {
    advance(stressed, minute);
    advance(recovered, minute);
  }
  assert.ok(stressed.varicealBleed.lastRebleedAt > firstScope.sampledAt, '停用控压药并过度扩容可诱发再出血');
  assert.equal(recovered.varicealBleed.lastRebleedAt, stressed.varicealBleed.lastRebleedAt);
  const recurrence = stressed.events.filter(event => event.id === 'variceal-rebleeding');
  assert.deepEqual(recurrence, [{ id: 'variceal-rebleeding', t: stressed.varicealBleed.lastRebleedAt,
    msg: '患者在内镜止血后再次呕出鲜血', lvl: 'crit' }]);
  assert.ok(stressed.log.some(([, message, severity, time, , visible]) =>
    message === recurrence[0].msg && time === recurrence[0].t && severity === 'bad' && visible === true));
  assert.ok(stressed.bleedingSites[condition] > 0);
  const correct = actions[subtype];
  assertRejected(stressed, correct);
  const fresh = completeEndoscopy(stressed);
  assert.equal(fresh.values.varicealSubtype, subtype);
  assert.ok(fresh.sampledAt >= stressed.varicealBleed.lastRebleedAt);
  assert.equal(fresh.values.upperGiBleeding, 1);
  assert.ok(E.varicealEndoscopyAssessment(stressed, correct).ok, '新证据解锁复发后的针对性治疗');
  E.ACTIONS[correct].apply(stressed);
  assert.equal(stressed.bleedingSites[condition], 0, stressed.log.at(-1)?.[1]);
  assert.ok(stressed.varicealBleed.hemostasisAt > stressed.varicealBleed.lastRebleedAt);
}

/* 经典溃疡性出血继续用原入口，旧式总出血率存档仍能恢复。 */
{
  const S = E.create('bleed');
  const rate = S.bleedRate;
  const legacySave = JSON.parse(JSON.stringify(S));
  delete legacySave.bleedingSites;
  const restored = reload(S, legacySave);
  assert.equal(restored.bleedingSites.bleed, rate);
  assert.equal(restored.varicealBleed, undefined);
  E.ACTIONS.endoscopy.apply(restored);
  assert.equal(restored.cost, 0);
  assert.equal(E.give(restored, 'nacl', 2000, '静滴'), 2000);
  advance(restored, 15 * minute);
  E.ACTIONS.endoscopy.apply(restored);
  assert.equal(restored.bleedingSites.bleed, 0);
  const report = E.reports(restored, 'endoscopy').at(-1);
  assert.match(reportText(report), /可见活动性出血[\s\S]*未见继续出血/);
  assert.equal(report.values?.varicealSubtype, undefined);
  assert.equal(E.getReport(reload(restored), report.id).id, report.id);
}

console.log('曲张出血回归通过');
