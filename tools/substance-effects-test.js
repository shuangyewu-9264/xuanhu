const assert = require('node:assert/strict');
const SUBSTANCES = require('../prototype/substances.js');
const CASEGEN = require('../prototype/generator.js');
const E = require('../prototype/engine.js');

const patient = { name: '物质效应测试', sex: '男', age: 44, weight: 70, height: 172 };
const fixtures = [
  ['普通病例', { id: 'substance-effects', diff: 1, init: { ...CASEGEN.BASE }, patient }],
  ['急诊首诊', { id: 'substance-effects-ed', diff: 6, init: { ...CASEGEN.BASE }, patient }],
  ['无病探索', 'exploration'],
];

function advance(state, minutes) {
  for (let minute = 0; minute < minutes && state.running; minute++) E.tick(state, 60);
  return state;
}

function compare(fixture, id, minutes, multiplier = 1) {
  const control = E.create(fixture, patient);
  const exposed = E.create(fixture, patient);
  const substance = SUBSTANCES.byId(id);
  const dose = substance.dose * multiplier;
  assert.equal(E.give(exposed, id, dose, substance.route), dose, `${id} 应可从默认途径使用`);
  return [advance(exposed, minutes), advance(control, minutes)];
}

for (const [mode, fixture] of fixtures) {
  const magnesiumMinutes = SUBSTANCES.infusionMinutesFor(SUBSTANCES.byId('magnesium').routes[0]);
  const [standardMg, controlMg] = compare(fixture, 'magnesium', magnesiumMinutes);
  const [excessMg] = compare(fixture, 'magnesium', magnesiumMinutes, 5);
  assert.equal(standardMg.mod.rr, controlMg.mod.rr, `${mode} 常规硫酸镁未触发过量呼吸抑制`);
  assert.ok(excessMg.mod.rr < standardMg.mod.rr - 2 && excessMg.rr < standardMg.rr && excessMg.hr < standardMg.hr - 2,
    `${mode} 硫酸镁蓄积应降低呼吸频率与心率`);

  const [insulin, controlInsulin] = compare(fixture, 'insulin', 35);
  assert.ok(insulin.glu < controlInsulin.glu - 0.5 && insulin.k < controlInsulin.k - 0.1,
    `${mode} 胰岛素应同时影响血糖与血钾`);

  const [ibuprofen, controlIbuprofen] = compare(fixture, 'ibuprofen', 80, 5);
  assert.ok(ibuprofen.coag < controlIbuprofen.coag - 0.06 && ibuprofen.renalFactor < controlIbuprofen.renalFactor - 0.02,
    `${mode} 布洛芬过量应削弱止血与肾清除`);

  const [rice, controlRice] = compare(fixture, 'rice', 45);
  const [water, controlWater] = compare(fixture, 'water', 45);
  const [coffee, controlCoffee] = compare(fixture, 'coffee', 45);
  assert.ok(rice.glu > controlRice.glu + 0.5, `${mode} 米饭应使餐后血糖上升`);
  assert.ok(water.na < controlWater.na - 0.25 && water.vol > controlWater.vol,
    `${mode} 饮水应补充体液并轻度稀释血钠`);
  assert.ok(coffee.hr > controlCoffee.hr + 1, `${mode} 咖啡应短暂提高心率`);

  const [redCells, controlRedCells] = compare(fixture, 'c_rbc', 100);
  const [plasma, controlPlasma] = compare(fixture, 'c_plasma', 100);
  assert.ok(redCells.hb > controlRedCells.hb + 3, `${mode} 红细胞应提高血红蛋白`);
  assert.ok(E.coagulation(plasma) > E.coagulation(controlPlasma) + 0.07, `${mode} 血浆应补充凝血能力`);
  assert.equal(plasma.coag, controlPlasma.coag, '输入的凝血因子不计入内源合成');
  assert.ok(redCells.vol > controlRedCells.vol && plasma.vol > controlPlasma.vol,
    `${mode} 输注应增加体液`);
}

// 核对公开给药入口、不同出血部位和两种 PPI 对氯吡格雷的区别。
function ppiCourse(sites, orders, minutes) {
  const S = E.create({ id: 'ppi-course', init: { ...CASEGEN.BASE, bleedingSites: sites },
    prehospitalAccess: { type: 'cvc', side: 'right' } }, patient);
  for (const [id, dose, route] of orders) assert.ok(E.orderMedication(S, id, dose, route).ok);
  return advance(S, minutes);
}
const pantoprazoleIV = ['pantoprazole', 40, '静滴'];
const pantoprazolePO = ['pantoprazole', 40, '口服'];
const omeprazole = ['omeprazole', 80, '静推'];
const clopidogrel = ['clopidogrel', 300, '口服'];
for (const order of [pantoprazoleIV, pantoprazolePO, omeprazole]) {
  const bleed = { bleed: 0.003 };
  const control = ppiCourse(bleed, [], 50);
  const treated = ppiCourse(bleed, [order], 50);
  assert.ok(treated.rbcMass > control.rbcMass && treated.bleedingSites.bleed === bleed.bleed && !treated.bleedStopped);
  assert.equal(ppiCourse({ trauma: 0.003 }, [order], 50).rbcMass, ppiCourse({ trauma: 0.003 }, [], 50).rbcMass);
}
assert.equal(ppiCourse({ bleed: 0.003 }, [pantoprazolePO], 5).rbcMass, ppiCourse({ bleed: 0.003 }, [], 5).rbcMass);
const baseline = ppiCourse({}, [], 60).coag;
const mono = ppiCourse({}, [clopidogrel], 60).coag;
assert.equal(ppiCourse({}, [clopidogrel, pantoprazoleIV], 60).coag, mono);
for (const orders of [[omeprazole, clopidogrel], [clopidogrel, omeprazole]]) {
  const combined = ppiCourse({}, orders, 60).coag;
  assert.ok(mono < combined && combined < baseline, '奥美拉唑部分减弱氯吡格雷作用');
}

// 去除抽签差异，比较同一例室颤在药物起效前后的除颤结果。
function shockWith(prescriptionTime, dose, atMinute) {
  const S = E.create(fixtures[0][1], patient);
  if (dose > 0) {
    S.t = prescriptionTime * 60;
    E.give(S, 'amiodarone', dose, '静推');
  }
  S.t = atMinute * 60;
  S.rhythm = 'vf';
  S.defibChargeStartedAt = S.t - E.defibChargeSeconds(S.defibEnergy);
  const random = Math.random;
  try {
    Math.random = () => 0.65;
    E.ACTIONS.defib.apply(S);
  } finally { Math.random = random; }
  return S.rhythm;
}
assert.equal(shockWith(0, 0, 5), 'vf');
assert.equal(shockWith(5, 150, 5), 'vf', '刚下医嘱时药效尚未建立');
assert.equal(shockWith(0, 15, 5), 'vf', '过小剂量不产生完整除颤加成');
assert.equal(shockWith(0, 150, 5), 'sinus');

const standard = E.create('exploration');
const stacked = E.create('exploration');
standard.icp = stacked.icp = 1.1;
for (const S of [standard, stacked]) {
  const bags = S === standard ? 1 : 5;
  for (let i = 0; i < bags; i++) E.give(S, 'mannitol', 250, '静滴');
  assert.equal(S.icp, 1.1, '开单时还未送药');
  advance(S, 30);
}
assert.ok(stacked.renalFactor < standard.renalFactor - 0.03, '多袋输注后的过量暴露损伤肾清除');
assert.ok(stacked.icp < standard.icp && stacked.icp >= 0);

const legacyMannitol = E.create(fixtures[0][1], patient);
const untreatedIcp = E.create(fixtures[0][1], patient);
legacyMannitol.icp = untreatedIcp.icp = 0.8;
const mannitol = SUBSTANCES.byId('mannitol');
legacyMannitol.pk.push({ id: mannitol.id, n: mannitol.n, t: 0, route: mannitol.route, onset: mannitol.onset,
  dur: mannitol.dur, eff: { icp: mannitol.eff.icp }, scale: 1 });
advance(legacyMannitol, 20);
advance(untreatedIcp, 20);
assert.equal(legacyMannitol.icp, untreatedIcp.icp, '旧版即刻结算的甘露醇读档后保持既有降压效果');

const oliguria = { id: 'diuresis-volume-balance', init: { ...CASEGEN.BASE, vol: 3.4, renalFactor: 0.05 } };
for (const [id, dose, legacyVolumeEffect] of [
  ['furosemide', 40, -0.45], ['spironolactone', 20, -0.2], ['hydrochlorothiazide', 25, -0.35],
]) {
  const control = E.create(oliguria, patient);
  const treated = E.create(oliguria, patient);
  for (const S of [control, treated]) S.tags.push('aki', 'bph');
  assert.equal(E.give(treated, id, dose), dose);
  const legacy = { ...JSON.parse(JSON.stringify(treated)), cas: treated.cas };
  legacy.pk[0].eff.vol = legacyVolumeEffect;
  E.restorePatient(legacy);
  const states = [control, treated, legacy];
  const urine = states.map(() => 0);
  for (let minute = 0; minute < 90; minute++) {
    states.forEach((S, index) => {
      urine[index] += S.uo;
      E.tick(S, 60);
    });
  }
  const extraLiters = (urine[1] - urine[0]) / 1000;
  assert.ok(extraLiters > 0 && extraLiters < 0.01 && states.every(S => S.running), `${id} 少尿时仅有少量额外尿量`);
  assert.ok(Math.abs(control.vol - treated.vol - extraLiters * 0.4) < 1e-9 &&
    Math.abs(control.interstitium - treated.interstitium - extraLiters * 0.6) < 1e-9,
    `${id} 少尿时的血浆和组织间液损失与额外尿量一致`);
  assert.deepEqual([legacy.vol, legacy.interstitium, urine[2]], [treated.vol, treated.interstitium, urine[1]],
    `${id} 读档后继续按实际尿量改变容量`);
}

const [coldPatient, warmPatient] = [E.create('exploration'), E.create('exploration')];
coldPatient.temp = 29.5;
E.tick(coldPatient, 60);
E.tick(warmPatient, 60);
assert.ok(coldPatient.vo2 < warmPatient.vo2 && coldPatient.hr < warmPatient.hr && coldPatient._vfRisk > 0);

for (const exposure of SUBSTANCES.ALL.filter(item => item.kind === 'virus')) {
  assert.equal(exposure.cost, 0, `${exposure.n} 为模拟暴露`);
  const [exposed, control] = compare('exploration', exposure.id, 240);
  assert.ok(exposed.infection > control.infection + 0.005, `${exposure.n} 应改变模拟感染状态`);
}

const [cold] = compare('exploration', 'v_rhino', 240);
assert.ok(cold.temp < 38, '轻度模拟感染应维持低热或正常体温');
const [respiratoryExposure, controlRespiration] = compare('exploration', 'v_corona', 240);
assert.ok(respiratoryExposure.spo2 < controlRespiration.spo2 - 0.3, '有低氧效应的模拟暴露应降低血氧');

const cellDeficiency = { id: 'substance-cell-counts', init: { ...CASEGEN.BASE, wbc: 3, plt: 42, coag: 0.58 } };
const [platelets, controlPlatelets] = compare(cellDeficiency, 'c_plt', 100);
const [whiteCells, controlWhiteCells] = compare(cellDeficiency, 'c_wbc', 100);
assert.ok(platelets.plt > controlPlatelets.plt + 15 && platelets.coag > controlPlatelets.coag + 0.1,
  '补充血小板应同时改变血小板计数和止血能力');
assert.ok(whiteCells.wbc > controlWhiteCells.wbc + 0.2, '输注白细胞应改变白细胞计数');

const pairs = SUBSTANCES.INTERACTIONS.map(({ a, b }) => [a, b].sort().join('|'));
for (const procedure of ['intubate', 'chestTube']) {
  const [treated, control] = compare('exploration', 'ketamine', 2);
  assert.ok(treated.gcs < control.gcs && treated.mod.hr > control.mod.hr);
  for (const S of [treated, control]) {
    S.tensionPTX = 0.4;
    S.diff = 1;
    E.ACTIONS[procedure].apply(S);
  }
  assert.ok(control.procedureStress.strength > (treated.procedureStress?.strength || 0));
  assert.ok(treated.log.some(([, msg]) => msg.includes('氯胺酮已起效')));
  assert.equal(treated.vent, control.vent);
}
const [sedated] = compare('exploration', 'ketamine', 2);
const [overdose] = compare('exploration', 'ketamine', 2, 5);
assert.ok(overdose.mod.rr < sedated.mod.rr);
advance(sedated, 18);
assert.ok(sedated.gcs >= 14);
assert.equal(new Set(pairs).size, pairs.length, '每组相互作用只计算一次');

const seizureFixture = fixtures[0][1];
for (const [id, multiplier, minutes] of [['theophylline', 5, 30], ['lithium', 5, 120], ['amitriptyline', 4.1, 120]]) {
  const [exposed, control] = compare(seizureFixture, id, minutes, multiplier);
  assert.ok(E.convulsionSigns(exposed), `${id} 过量可见抽搐`);
  assert.equal(E.convulsionSigns(control), null);
  if (id === 'amitriptyline') assert.ok(exposed.tca > 0.2, '阿米替林仍有三环类心脏毒性');
  advance(exposed, 1000);
  assert.ok(exposed.running && exposed.pk.length === 0);
  assert.equal(exposed.seizure, 0, `${id} 清除后抽搐消退`);
  assert.equal(E.convulsionSigns(exposed), null);
}

{
  const [exposed] = compare(seizureFixture, 'theophylline', 30, 5);
  const { cas, ...snapshot } = exposed;
  const saved = JSON.parse(JSON.stringify(snapshot));
  const restored = Object.assign(E.create(seizureFixture, patient), saved);
  E.restorePatient(restored, saved);
  assert.equal(advance(restored, 1).seizure, advance(exposed, 1).seizure, '药源性抽搐从存档续接病程');
  assert.equal(E.give(exposed, 'diazepam', 10), 10);
  assert.equal(advance(exposed, 1).seizure, 0, '止惊后已清除的药源性分量不会回流');

  const { drugSeizure, ...legacySave } = saved;
  legacySave.pk = [];
  const legacy = Object.assign(E.create(seizureFixture, patient), legacySave);
  E.restorePatient(legacy, legacySave);
  assert.ok(E.convulsionSigns(legacy));
  assert.equal(advance(legacy, 240).seizure, 0, '旧档的药源性抽搐可在药物清除后消退');
}

{
  const primary = { ...seizureFixture, tags: ['seizure'], init: { ...CASEGEN.BASE, seizure: 0.25 } };
  const [exposed, control] = compare(primary, 'theophylline', 30, 5);
  assert.ok(exposed.seizure > control.seizure, '可在原发抽搐上叠加药源性抽搐');
  advance(exposed, 240);
  advance(control, 240);
  assert.ok(Math.abs(exposed.seizure - control.seizure) < 1e-9 && E.convulsionSigns(exposed),
    '药源性部分消退后保留病例原发抽搐');
}

const treatedWithAccess = { prehospitalAccess: { type: 'cvc', side: 'right' } };
function reloadWithCase(state, spec, omit = []) {
  const { cas, ...savedState } = state;
  const saved = JSON.parse(JSON.stringify(savedState));
  for (const field of omit) delete saved[field];
  const restored = Object.assign(E.create(spec, state.patient), saved);
  E.restorePatient(restored, saved);
  return restored;
}

{
  const spec = { id: 'opioid-respiratory-effects', ...treatedWithAccess, init: { ...CASEGEN.BASE } };
  const create = () => E.create(spec, patient);
  const order = (S, id, dose) => assert.equal(E.orderMedication(S, id, dose, '静推').status, 'given');
  const [control, divided, single] = [create(), create(), create()];
  order(divided, 'morphine', 5);
  order(divided, 'morphine', 5);
  order(single, 'morphine', 10);
  assert.equal(divided.addict, single.addict, '同一时刻分次给药只计一次暴露');
  const previousVersion = reloadWithCase({ ...divided, addict: 2 / 12, opioidDependenceVersion: 1 }, spec);
  assert.equal(previousVersion.addict, single.addict);
  const firstDose = create();
  order(firstDose, 'morphine', 5);
  const sameTime = reloadWithCase(firstDose, spec);
  order(sameTime, 'morphine', 5);
  assert.equal(sameTime.addict, single.addict, '读档保留该时刻已计入的暴露');
  for (const S of [control, divided, single]) advance(S, 5);
  assert.ok(divided.vt < control.vt && divided.paco2 > control.paco2 + 5);
  assert.deepEqual([divided.vt, divided.paco2, divided.gcs], [single.vt, single.paco2, single.gcs]);

  const [untreated, trace, partial, reference] = [create(), create(), create(), create()];
  for (const S of [untreated, trace, partial, reference]) order(S, 'morphine', 5);
  order(trace, 'naloxone', 0.000004);
  order(partial, 'naloxone', 0.2);
  order(reference, 'naloxone', 0.4);
  for (const S of [untreated, trace, partial, reference]) advance(S, 5);
  assert.ok(Math.abs(trace.paco2 - untreated.paco2) < 0.01);
  assert.ok(reference.paco2 + 1 < partial.paco2 && partial.paco2 + 1 < untreated.paco2);
  const restored = reloadWithCase(partial, spec);
  assert.equal(advance(restored, 1).paco2, advance(partial, 1).paco2);

  const fentanyl = create();
  order(fentanyl, 'fentanyl', 50);
  const legacy = reloadWithCase({ ...fentanyl, addict: 50 / 60 }, spec, ['opioidDependenceVersion']);
  for (const S of [fentanyl, legacy]) {
    advance(S, 150);
    assert.equal(S.withdraw, 0, '单次常规芬太尼给药停效后不触发戒断');
    assert.equal(S.gcs, 15);
  }
}

{
  const spec = { ...E.CASES.opioid, ...treatedWithAccess };
  const [control, redosed, partial, reversed] = Array.from({ length: 4 }, () => E.create(spec, patient));
  for (const S of [control, redosed, partial, reversed]) E.ACTIONS.intubate.apply(S);
  assert.equal(E.orderMedication(partial, 'naloxone', 0.05, '静推').status, 'given');
  assert.equal(E.orderMedication(reversed, 'naloxone', 0.4, '静推').status, 'given');
  for (const S of [control, redosed, partial, reversed]) advance(S, 6);
  assert.equal(partial.rr, reversed.rr, '机控频率独立于阿片拮抗程度');
  assert.ok(partial.spontaneousCO2 > reversed.spontaneousCO2 + 30);
  assert.ok(E.examine(partial, 'pupils').rows.every(row => row.value === '明显缩小'));
  assert.ok(E.examine(reversed, 'pupils').rows.every(row => row.value !== '明显缩小'));
  advance(reversed, 49);
  assert.ok(reversed.opioidDepress > 0.3 && reversed.spontaneousCO2 > 55, '拮抗消退后仍可出现抑制');

  for (const S of [control, redosed]) advance(S, 114);
  assert.equal(E.orderMedication(redosed, 'fentanyl', 50, '静推').status, 'given');
  for (const S of [control, redosed]) advance(S, 10);
  assert.equal(control.opioidDepress, redosed.opioidDepress, '院前中毒独立清除');
  assert.equal(control.paco2, redosed.paco2);
  assert.ok(redosed.spontaneousCO2 > control.spontaneousCO2 + 20, '追加药仅改变自主通气评估');
}

{
  const spec = { ...E.CASES.opioid, ...treatedWithAccess };
  const full = E.create(spec, patient);
  E.ACTIONS.intubate.apply(full);
  const order = (S, dose) => assert.equal(E.orderMedication(S, 'naloxone', dose, '静推').status, 'given');
  order(full, 0.4);
  advance(full, 40);
  const partial = reloadWithCase(full, spec);
  const legacy = reloadWithCase({ ...full, pk: full.pk.filter(p => p.id !== 'naloxone') }, spec);
  order(partial, 0.2);
  order(legacy, 0.000004);
  for (const S of [full, partial, legacy]) advance(S, 5);
  assert.equal(partial.spontaneousCO2, full.spontaneousCO2);
  assert.equal(legacy.spontaneousCO2, full.spontaneousCO2, '追加微量医嘱保留旧档的完整拮抗窗口');
  const restored = reloadWithCase(legacy, spec);
  for (const S of [full, partial, legacy, restored]) advance(S, 8);
  assert.ok(partial.spontaneousCO2 > 55 && partial.spontaneousCO2 < full.spontaneousCO2 - 10);
  assert.ok(Math.abs(full.spontaneousCO2 - legacy.spontaneousCO2) < 0.02, '旧档完整窗口到期后只有微量医嘱继续起效');
  assert.equal(restored.spontaneousCO2, legacy.spontaneousCO2);
}

{
  const salbutamol = ['salbutamol', 2.5, '吸入'];
  const ipratropium = ['ipratropium', 0.5, '吸入'];
  const prepare = (spec, orders) => {
    const S = E.create(spec, patient);
    for (const order of orders) assert.equal(E.orderMedication(S, ...order).status, 'given');
    return S;
  };
  const run = (S, minutes) => {
    for (let seconds = 0; seconds < minutes * 60 && S.running; seconds += 10) {
      E.tick(S, 10);
      CASEGEN.step(S, 10, E);
    }
    return S;
  };
  const edema = { ...CASEGEN.generate(2, 101, ['edema']), ...treatedWithAccess };
  const edemaControl = run(prepare(edema, []), 20);
  for (const [order, rr, spo2] of [[salbutamol, -3, 4], [ipratropium, -2, 3]]) {
    const treated = prepare(edema, [order]);
    const old = { ...treated, pk: treated.pk.map(p => ({ ...p, eff: { ...p.eff, rr, spo2 } })) };
    const restored = run(reloadWithCase(old, edema), 20);
    run(treated, 20);
    assert.equal(treated.airwayResistance, edemaControl.airwayResistance);
    assert.equal(treated.mod.rr, edemaControl.mod.rr);
    assert.equal(treated.mod.spo2, edemaControl.mod.spo2);
    assert.ok(Math.abs(treated.spo2 - edemaControl.spo2) < 1, '肺水肿无可逆痉挛，吸入药无直接氧合增益');
    assert.deepEqual([restored.spo2, restored.rr, restored.k], [treated.spo2, treated.rr, treated.k]);
  }

  const asthma = { ...CASEGEN.generate(2, 101, ['asthma']), ...treatedWithAccess };
  const [asthmaControl, onlyIpratropium, onlySalbutamol, combined] =
    [[], [ipratropium], [salbutamol], [salbutamol, ipratropium]].map(orders => run(prepare(asthma, orders), 10));
  assert.ok(onlyIpratropium.airwayResistance < asthmaControl.airwayResistance - 0.08);
  assert.ok(onlyIpratropium.spo2 > asthmaControl.spo2 + 1);
  assert.ok(onlySalbutamol.airwayResistance < onlyIpratropium.airwayResistance - 0.2);
  assert.ok(combined.airwayResistance < onlySalbutamol.airwayResistance - 0.08 && combined.spo2 > onlySalbutamol.spo2);

  const highK = { ...E.CASES.hyperkalemia, ...treatedWithAccess };
  const highKControl = run(prepare(highK, []), 20);
  const potassiumShift = run(prepare(highK, [salbutamol]), 20);
  assert.ok(potassiumShift.k < highKControl.k - 0.05 && potassiumShift.hr > highKControl.hr + 2);
}

{
  const spec = { id: 'absorbed-pesticide-treatment', ...treatedWithAccess,
    init: { ...CASEGEN.BASE, tox: { op: 2 } } };
  const [control, atropine, smallDose, oxime] = Array.from({ length: 4 }, () => E.create(spec, patient));
  assert.equal(E.orderMedication(atropine, 'atropine', 1, '口服').ok, false);
  assert.ok(E.orderMedication(atropine, 'atropine', 1, '静推').ok);
  assert.ok(E.orderMedication(smallDose, 'atropine', 0.25, '静推').ok);
  assert.ok(E.orderMedication(oxime, 'pralidoxime', 1, '静滴').ok);
  assert.equal(atropine.tox.op, control.tox.op);
  assert.equal(oxime.tox.op, control.tox.op);
  for (const state of [control, atropine, smallDose, oxime]) advance(state, 5);
  assert.equal(atropine.acheActivity, control.acheActivity);
  assert.ok(oxime.acheActivity > control.acheActivity);
  assert.ok(atropine.hr > smallDose.hr && smallDose.hr > control.hr);
  assert.match(E.auscultate(control).left, /痰鸣音/);
  assert.doesNotMatch(E.auscultate(atropine).left, /痰鸣音/);

  const restored = reloadWithCase(atropine, spec, ['opExposureActive']);
  assert.equal(advance(restored, 55).cholinergic, advance(atropine, 55).cholinergic);
  assert.match(E.auscultate(restored).left, /痰鸣音/, '受体阻断减弱后，未恢复的酶活性仍可造成分泌物增多');
  assert.equal(restored.tox.op, control.tox.op);
}

{
  const spec = { ...CASEGEN.generate(6, 101, ['preeclampsia']), ...treatedWithAccess };
  const [control, magnesium, cancelled] = Array.from({ length: 3 }, () => E.create(spec));
  assert.equal(E.orderMedication(magnesium, 'magnesium', 4, '静推').ok, false);
  assert.equal(E.orderMedication(magnesium, 'magnesium', 0, '静滴').ok, false);
  assert.ok(E.orderMedication(magnesium, 'magnesium', 4, '静滴').ok);
  assert.ok(E.orderMedication(cancelled, 'magnesium', 4, '静滴').ok);
  assert.equal(E.drugActivity(magnesium, 'magnesium'), 0);
  E.stopInfusion(cancelled, cancelled.pk.at(-1));
  const observation = E.conditionReviewBaseline(control);
  const advanceCase = (state, minutes) => {
    for (let minute = 0; minute < minutes; minute++) {
      E.tick(state, 60);
      CASEGEN.step(state, 60, E);
    }
  };
  for (const state of [control, magnesium, cancelled]) advanceCase(state, 18);
  assert.ok(E.convulsionSigns(control) && E.convulsionSigns(cancelled));
  assert.equal(E.convulsionSigns(magnesium), null);
  assert.match(E.conditionReviewChange(control, observation), /抽搐/);
  assert.ok(control.log.some(([, message, level, , , visible]) => visible && level === 'bad' && /出现全身抽搐/.test(message)));
  assert.ok(E.dischargeCheck(control).reasons.some(reason => reason.includes('子痫相关抽搐')));
  assert.equal(magnesium.delivered, false, '用药后仍需产科处置');

  const restored = reloadWithCase(control, spec);
  const old = reloadWithCase(magnesium, spec, ['eclampsiaRisk', 'eclampticSeizure', 'lastEclampticSeizureAt']);
  assert.equal(old.eclampsiaRisk, 0);
  assert.equal(old.eclampticSeizure, 0);
  for (const state of [control, restored, old]) advanceCase(state, 1);
  assert.equal(restored.eclampticSeizure, control.eclampticSeizure);
  assert.equal(restored.lastEclampticSeizureAt, control.lastEclampticSeizureAt);
  assert.equal(restored.log.filter(([, message]) => /出现全身抽搐/.test(message)).length, 1);
  assert.doesNotMatch(restored.events.find(event => event.id === 'eclamptic-seizure').msg, /子痫/);
}

{
  const { byId } = require('../prototype/traits.js');
  const spec = { id: 'long-qt-magnesium', ...treatedWithAccess, traits: [byId('long_qt')], init: { ...CASEGEN.BASE } };
  const [control, standard, lowDose, cancelled] = Array.from({ length: 4 }, () => E.create(spec, patient));
  for (const state of [control, standard, lowDose, cancelled]) {
    assert.ok(E.orderMedication(state, 'ondansetron', 9).ok);
  }
  for (const [state, dose] of [[standard, 2], [lowDose, 0.5], [cancelled, 2]]) {
    assert.ok(E.orderMedication(state, 'magnesium', dose, '静滴').ok);
  }
  E.stopInfusion(cancelled, cancelled.pk.at(-1));
  for (const state of [control, standard, lowDose, cancelled]) advance(state, 6);
  assert.equal(standard.qtRisk, control.qtRisk, '硫酸镁降低室性心律风险时保留促 QT 暴露');
  assert.ok(standard._vfRisk < lowDose._vfRisk && lowDose._vfRisk < control._vfRisk);
  assert.equal(cancelled._vfRisk, control._vfRisk);

  advance(standard, 2);
  advance(control, 2);
  assert.equal(control.rhythm, 'vf');
  assert.equal(standard.rhythm, 'sinus');
  standard.rhythm = 'vf';
  assert.equal(advance(standard, 1).rhythm, 'vf', '已经出现室颤时继续按原有复苏流程处理');
}

console.log('普通病例、急诊首诊与无病探索的物质效应通过');
