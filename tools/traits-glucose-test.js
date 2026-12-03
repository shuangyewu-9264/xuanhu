'use strict';

const assert = require('node:assert/strict');
require('../prototype/substances.js');
const T = require('../prototype/traits.js');
const G = require('../prototype/generator.js');
const E = require('../prototype/engine.js');

const identity = { name: '测试患者', sex: '男', age: 45, weight: 70, height: 172 };

function bed(id, traits = []) {
  return E.create({ ...G.generate(1, 101, [id]), traits: traits.map(T.byId) }, identity);
}

function advance(S, minutes) {
  const end = S.t + minutes * 60;
  while (S.running && S.t < end) {
    const dt = Math.min(10, end - S.t);
    E.tick(S, dt);
    G.step(S, dt, E);
  }
  assert.equal(S.t, end, S.death?.reason);
}

/* 实际给药触发体质反应后，气体交换、脉氧和氧输送一起变化。 */
for (const [trait, drug, effect] of [
  ['pcn_allergy', 'ceftriaxone', 'anaphyl'],
  ['asthma_hx', 'labetalol', 'bronchospasm'],
]) {
  const control = bed('sepsis');
  const reacted = bed('sepsis', [trait]);
  for (const S of [control, reacted]) {
    assert.ok(E.give(S, drug));
    advance(S, effect === 'bronchospasm' ? 8 : 2);
  }
  assert.ok(reacted[effect] > 0);
  assert.ok(reacted.spo2 < control.spo2 - 3);
  assert.ok(reacted.pao2 < control.pao2 - 10);
  assert.ok(reacted.do2 < control.do2);
}

/* 用同一稳定基线比较不同选择性、剂量和停泵后的效应。 */
{
  function response(id, dose, route) {
    const S = E.create({ id: 'airway', name: '气道反应对照', tags: [], goals: [],
      init: { ...G.BASE }, traits: [T.byId('asthma_hx')] }, identity);
    assert.equal(E.give(S, id, dose, route), dose);
    assert.equal(S.bronchospasm || 0, 0, '开单时药物尚未起效');
    advance(S, 40);
    return S;
  }
  const tiny = response('metoprolol', 0.01, '口服');
  const selective = response('metoprolol', 25, '口服');
  const higher = response('metoprolol', 50, '口服');
  const nonselective = response('propranolol', 20, '口服');
  assert.ok(tiny.bronchospasm < selective.bronchospasm && selective.bronchospasm < nonselective.bronchospasm);
  assert.ok(selective.bronchospasm < higher.bronchospasm);
  const pumped = response('esmolol', 50, '持续静脉泵入');
  const before = pumped.bronchospasm;
  assert.ok(before > 0);
  E.stopPump(pumped, 'esmolol');
  const saved = JSON.parse(JSON.stringify(pumped));
  const resumed = { ...saved, cas: pumped.cas };
  E.restorePatient(resumed);
  for (const S of [pumped, resumed]) advance(S, 15);
  assert.ok(pumped.bronchospasm > 0 && pumped.bronchospasm < before);
  assert.equal(resumed.bronchospasm, pumped.bronchospasm);
}

/* 同一过敏体质对照口服青霉素、三种静脉 β-内酰胺与糖肽类。 */
for (const id of ['amoxicillin', 'ceftriaxone', 'meropenem', 'piperacillin', 'vancomycin']) {
  const S = bed('sepsis', ['pcn_allergy']);
  assert.ok(E.give(S, id));
  advance(S, 0.5);
  assert.equal((S.anaphyl || 0) > 0, id !== 'vancomycin', id);
}

/* 对照两种体质各自的反应，在同一患者上交换其顺序。 */
for (const route of ['口服', '静滴']) {
  function exposed(traits) {
    const S = bed('sepsis', traits);
    assert.ok(E.give(S, 'levofloxacin', 500, route));
    advance(S, 0.5);
    return S;
  }
  const qt = exposed(['long_qt']);
  const warnings = (S, trait) => S.log.filter(entry => entry[2] === 'warn' && entry[1].includes(trait)).length;
  assert.equal(warnings(qt, '长 QT'), 1);
  assert.equal(warnings(exposed(['g6pd']), 'G6PD'), 1);
  for (const traits of [['long_qt', 'g6pd'], ['g6pd', 'long_qt']]) {
    const S = exposed(traits);
    assert.equal(S.qtRisk, qt.qtRisk);
    assert.equal(warnings(S, '长 QT'), 1);
    assert.equal(warnings(S, 'G6PD'), 1);
    assert.equal(S.hemolysis || 0, 0);
  }
}

/* 规范剂量不会自动确诊溶血；解热药过量按已有 24 小时暴露窗口告警。 */
for (const id of ['aspirin', 'vitamin_k', 'furosemide', 'acetaminophen']) {
  const S = bed('sepsis', ['g6pd']);
  const control = bed('sepsis');
  for (const patient of [S, control]) {
    assert.ok(E.give(patient, id));
    advance(patient, 2);
  }
  assert.equal(S.hemolysis || 0, 0, id);
  assert.equal(S.rbcMass, control.rbcMass, id);
}

{
  const S = bed('sepsis', ['g6pd']);
  const warnings = () => S.log.filter(entry => entry[2] === 'warn' && entry[1].includes('G6PD')).length;
  assert.ok(E.give(S, 'acetaminophen', 5000));
  assert.equal(warnings(), 0);
  assert.ok(E.give(S, 'paracetamol', 5000));
  assert.equal(warnings(), 1);
  assert.equal(S.hemolysis || 0, 0);
  S.t += 86400;
  assert.ok(E.give(S, 'acetaminophen', 500));
  assert.equal(warnings(), 1);
}

/* 保留旧档中已发生的急性溶血，推进同一时长时红细胞损失与分步无关。 */
{
  const patient = bed('sepsis', ['g6pd']);
  patient.hemolysis = 0.6;
  const saved = JSON.parse(JSON.stringify(patient));
  const restored = { ...saved, cas: patient.cas };
  E.restorePatient(restored);
  T.tick(patient, 720);
  for (let i = 0; i < 12; i++) T.tick(restored, 60);
  assert.ok(Math.abs(restored.hemolysis - 0.3) < 1e-10);
  assert.ok(restored.rbcMass < saved.rbcMass);
  assert.ok(Math.abs(patient.rbcMass - restored.rbcMass) < 1e-8);
}

function longQtBed() {
  return E.create({ id: 'qt-exposure', init: { ...G.BASE }, traits: [T.byId('long_qt')] }, identity);
}

/* 同药重复给药的有效期重叠能诱发骤停，开单与起效之间保留识别时间。 */
{
  const S = longQtBed();
  const give = () => assert.equal(E.give(S, 'ondansetron', 4, '静推'), 4);
  give();
  give();
  assert.equal(S.rhythm, 'sinus');
  advance(S, 1);
  assert.equal(S.qtRisk, 0);
  assert.equal(S.rhythm, 'sinus');
  for (let second = 0; second < 15 * 60 && !E.isArrest(S); second++) E.tick(S, 1);
  assert.equal(S.rhythm, 'vf');
  assert.ok(S.qtRisk > 1.25);
  const vfEvents = () => S.events.filter(event => event.id === 'vf');
  assert.equal(vfEvents().length, 1);
  assert.match(vfEvents()[0].msg, /长 QT.*室颤/);
  assert.equal(vfEvents()[0].t, S.t);
  assert.equal(S.arrests, 1);
  assert.deepEqual([S.hr, S.sv, S.co, S.rr, S.spontaneousRr, S.gcs], [0, 0, 0, 0, 0, 3]);
  assert.equal(S._vfMin, 0);
  E.tick(S, 1);
  assert.ok(S._vfMin > 0);
  const arrestMinutes = S._vfMin;
  give();
  assert.equal(S._vfMin, arrestMinutes);
  S.rhythm = 'asystole';
  give();
  E.tick(S, 1);
  assert.equal(S.rhythm, 'asystole');
  assert.equal(S.arrests, 1);
  assert.equal(vfEvents().length, 1);
}

/* 两种药的暴露可以叠加。结束的上一疗程和极小追加量不会形成危险叠加。 */
{
  const combination = longQtBed();
  E.give(combination, 'amiodarone', 150, '静推');
  E.give(combination, 'ondansetron', 4, '静推');
  for (let second = 0; second < 15 * 60 && !E.isArrest(combination); second++) E.tick(combination, 1);
  assert.equal(combination.rhythm, 'vf');

  const separated = longQtBed();
  E.give(separated, 'ondansetron', 4, '静推');
  advance(separated, 220);
  assert.equal(separated.qtRisk, 0);
  assert.equal(separated.pk.length, 0);
  assert.equal(separated.rhythm, 'sinus');
  E.give(separated, 'ondansetron', 4, '静推');
  E.give(separated, 'ondansetron', 0.01, '静推');
  advance(separated, 15);
  assert.ok(separated.qtRisk > 1 && separated.qtRisk < 1.01);
  assert.equal(separated.rhythm, 'sinus');
  assert.equal(separated.arrests, 0);
}

/* 输注以实送剂量起效。零输注和提前停输与完整输注的峰值有别。 */
{
  function expose(deliveredMinutes) {
    const S = longQtBed();
    E.give(S, 'amiodarone', 150, '静滴');
    assert.equal(S.qtRisk, 0);
    advance(S, deliveredMinutes);
    if (deliveredMinutes < 10) assert.ok(E.stopInfusion(S, S.pk[0]));
    advance(S, 11.75 - deliveredMinutes);
    return S;
  }
  const [zero, partial, full] = [0, 2, 10].map(expose);
  assert.equal(zero.qtRisk, 0);
  assert.ok(partial.qtRisk > 0 && partial.qtRisk < 0.3);
  assert.ok(full.qtRisk > 0.99);
  for (const S of [zero, partial, full]) assert.equal(S.rhythm, 'sinus');
}

/* 左氧氟沙星两条目录途径分别完整起效时，单剂稳定，给药重叠才累积到发作。 */
{
  const iv = longQtBed(), oral = longQtBed(), combined = longQtBed();
  assert.equal(E.give(iv, 'levofloxacin'), 500);
  assert.equal(iv.pk[0].route, '静滴');
  assert.equal(E.give(oral, 'levofloxacin', undefined, '口服'), 500);
  assert.equal(E.give(combined, 'levofloxacin'), 500);
  assert.equal(E.give(combined, 'levofloxacin', undefined, '口服'), 500);
  for (const S of [iv, oral]) {
    advance(S, 46);
    assert.equal(S.rhythm, 'sinus');
    assert.ok(S.qtRisk > 0.75 && S.qtRisk <= 1);
  }
  for (let elapsed = 0; elapsed < 60 * 60 && !E.isArrest(combined); elapsed += 10) E.tick(combined, 10);
  assert.equal(combined.rhythm, 'vf');
  assert.ok(combined.qtRisk > 1.25);
}

/* 旧档的计次被当前有效药代替代，已发生的节律、风险积分和记录继续保留。 */
{
  const original = longQtBed();
  E.give(original, 'ondansetron', 4, '静推');
  advance(original, 10);
  original.qtRisk = 99;
  original._vfRisk = 0.5;
  const read = () => {
    const saved = JSON.parse(JSON.stringify(original));
    const restored = { ...saved, cas: original.cas };
    E.restorePatient(restored, saved);
    return restored;
  };
  const restored = read();
  assert.equal(restored.qtRisk, 1);
  assert.equal(restored._vfRisk, 0.5);
  assert.equal(restored.given.length, 1);
  assert.equal(restored.rhythm, 'sinus');
  E.give(restored, 'ondansetron', 0.01, '静推');
  advance(restored, 15);
  assert.equal(restored.rhythm, 'sinus');
  original.t += 220 * 60;
  assert.equal(read().qtRisk, 0);
}

/* 过敏负荷随肾上腺素剂量有序下降，开单即停的输注没有作用。 */
{
  function allergy() {
    const S = bed('sepsis', ['pcn_allergy']);
    assert.ok(E.give(S, 'ceftriaxone'));
    advance(S, 0.5);
    return S;
  }
  const [control, tiny, small, full] = [0, 0.01, 0.1, 1].map(dose => {
    const S = allergy();
    if (dose) assert.equal(E.give(S, 'epi', dose, '静推'), dose);
    advance(S, 5);
    return S;
  });
  assert.ok(control.anaphyl > tiny.anaphyl && tiny.anaphyl > small.anaphyl && small.anaphyl > full.anaphyl);
  assert.ok(full.spo2 > small.spo2);
  advance(full, 7);
  assert.equal(full.anaphyl, 0);

  const stopped = allergy();
  assert.equal(E.give(stopped, 'epi', 1, '泵入'), 1);
  assert.ok(E.stopInfusion(stopped, stopped.pk.at(-1)));
  advance(stopped, 5);
  assert.equal(stopped.anaphyl, control.anaphyl);
}

/* 体质对各药的时程独立计算，读档后仍与肾功能因素叠加。 */
{
  const control = bed('sepsis', ['ckd']);
  const slow = bed('sepsis', ['ckd', 'slow_cyp']);
  for (const S of [control, slow]) assert.ok(E.give(S, 'diazepam'));
  assert.ok(slow.pk.at(-1).dur > control.pk.at(-1).dur);
  control.t = slow.t = 180 * 60;
  assert.ok(E.benzodiazepineExposure(slow).load > E.benzodiazepineExposure(control).load);
  const restored = { ...JSON.parse(JSON.stringify(slow)), cas: slow.cas };
  E.restorePatient(restored);
  for (const id of ['diazepam', 'lorazepam', 'clopidogrel']) {
    for (const S of [control, restored]) assert.ok(E.give(S, id));
    const reference = control.pk.at(-1).dur;
    const actual = restored.pk.at(-1).dur;
    if (id === 'diazepam') assert.equal(actual, slow.pk[0].dur);
    else assert.equal(actual, reference);
  }
  assert.equal(restored.clopidogrelResist, true);
}

/* 隔离病例内这一路糖输出，其他病程与生理进展保持一致。 */
{
  const control = bed('hhs');
  const hhs = bed('hhs');
  control.glucoseIn = 0;
  for (const oldProduction of [0, 0.05]) {
    const restored = { ...JSON.parse(JSON.stringify(hhs)), cas: hhs.cas, glucoseIn: oldProduction };
    E.restorePatient(restored);
    E.tick(restored, 10);
    const newBed = bed('hhs');
    E.tick(newBed, 10);
    assert.equal(restored.glu, newBed.glu);
  }
  advance(control, 30);
  advance(hhs, 30);
  assert.ok(hhs.glu > control.glu + 0.1);
}

/* 同一低钾 DKA 病例，静推和泵入均有转钾作用，旧医嘱中的目录降糖及降钾不会重复执行。 */
for (const [route, dose] of [['静推', 10], ['泵入', 7]]) {
  const control = bed('dka');
  const treated = bed('dka');
  control.k = treated.k = 3.2;
  assert.equal(E.give(treated, 'insulin', dose, route), dose);
  const saved = JSON.parse(JSON.stringify(treated));
  saved.pk.at(-1).eff = { k: -0.8, glu: -4 };
  const restored = { ...saved, cas: treated.cas };
  E.restorePatient(restored, saved);
  for (const S of [control, treated, restored]) advance(S, 60);
  assert.ok(treated.k < control.k - 0.1, route);
  assert.ok(treated.glu < control.glu - 2, route);
  assert.ok(treated.ketoneBurden < control.ketoneBurden, route);
  for (const key of ['k', 'glu', 'ketoneBurden']) assert.equal(restored[key], treated[key], key);
}

/* 补糖和胰高血糖素升高血糖，各类病例中的胰岛素负荷仍按自身时程消退。 */
for (const scenario of [
  { id: 'fixed-hypogly', init: { ...G.BASE, glu: 2.1, insulinLoad: 6 } },
  G.generate(1, 101, ['hypogly']),
  G.generate(7, 101, ['varicealBleed', 'hypogly']),
]) {
  const control = E.create(scenario, identity);
  advance(control, 30);
  assert.ok(control.glu < 3.6);
  for (const [drug, dose, route] of [
    ['dextrose50', 25, '静推'], ['dextrose10', 500, '静滴'], ['glucagon', 1, '静推'],
  ]) {
    const rescued = E.create(scenario, identity);
    assert.equal(E.give(rescued, drug, dose, route), dose);
    advance(rescued, 30);
    assert.ok(rescued.glu > 4 && rescued.gcs > control.gcs, drug);
    assert.equal(rescued.insulinLoad, control.insulinLoad, drug);
  }
}

/* 单次补糖后可复测出改善，过量胰岛素继续输注则会复发。停输保留已送达的部分。 */
{
  function treatment() {
    const scenario = { ...G.generate(1, 101, ['hypogly']), prehospitalAccess: { type: 'piv' } };
    const S = E.create(scenario, identity);
    assert.equal(E.orderMedication(S, 'insulin', 20, '泵入').status, 'given');
    assert.equal(E.orderMedication(S, 'dextrose50', 25, '静推').status, 'given');
    advance(S, 8);
    assert.equal(E.orderTest(S, 'glucose'), S.t + 60);
    return S;
  }
  const continued = treatment();
  const stopped = treatment();
  const order = stopped.pk.find(p => p.id === 'insulin');
  const active = E.insulinActivity(stopped);
  assert.ok(E.stopInfusion(stopped, order));
  assert.equal(E.insulinActivity(stopped), active);
  for (const S of [continued, stopped]) {
    advance(S, 1);
    E.pollTests(S);
    assert.ok(E.reports(S, 'glucose').at(-1).values.glu > 4);
    advance(S, 66);
    assert.equal(E.orderTest(S, 'glucose'), S.t + 60);
    advance(S, 1);
    E.pollTests(S);
  }
  assert.ok(E.reports(continued, 'glucose').at(-1).values.glu < 3.6);
  assert.ok(E.reports(stopped, 'glucose').at(-1).values.glu > 5);
  assert.ok(E.insulinActivity(stopped) > 0 && E.insulinActivity(stopped) < E.insulinActivity(continued));
}

console.log('过敏低氧、肾上腺素剂量、长 QT 有效暴露、CYP2C19 慢代谢、血糖与胰岛素效应验证通过');
