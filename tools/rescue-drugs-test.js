'use strict';

const assert = require('node:assert/strict');
const substances = require('../prototype/substances.js');
const G = require('../prototype/generator.js');
const E = require('../prototype/engine.js');
const intake = require('../prototype/intake.js');
const share = require('../prototype/share.js');

const rescueDrugs = ['pcc4', 'idarucizumab', 'digoxinFab', 'glucarpidase', 'fibrinogenConcentrate'];
const bed = (id, seed = 101) => E.create(G.generate(7, seed, [id]));

assert.ok(substances.search('4f-pcc').some(drug => drug.id === 'pcc4'));
assert.ok(substances.search('glucarpidase').some(drug => drug.id === 'glucarpidase'));

function advance(S, minutes) {
  const end = S.t + minutes * 60;
  while (S.running && S.t < end) {
    const step = Math.min(10, end - S.t);
    E.tick(S, step);
    G.step(S, step, E);
    E.pollTests(S);
  }
  assert.equal(S.t, end, S.death?.reason);
}

function lab(S, id) {
  E.orderTest(S, id);
  advance(S, E.TESTS[id].min);
  return E.reports(S, id).at(-1);
}

function stabilizeBleed(S) {
  E.give(S, 'nacl', 1000);
  E.give(S, 'prbc', 2);
  E.ACTIONS.endoscopy.apply(S);
  assert.equal(S.bleedingSites.bleed, 0);
}

/* 2 分钟回报快；普通血气稍后返回时，仍保留两次的实际采样时刻和趋势。 */
{
  const S = bed('digoxinTox');
  S.k = 6.1;
  assert.equal(E.orderTest(S, 'abg'), 480);
  S.t = 60;
  S.k = 5.7;
  assert.equal(E.orderTest(S, 'poct_abg'), 180);
  assert.equal(S.cost, 120 + 350);
  assert.equal(E.orderTest(S, 'poct_abg'), 180);
  assert.equal(S.cost, 120 + 350);
  assert.deepEqual(E.TESTS.poct_abg.fields, E.TESTS.abg.fields);
  S.k = 4.0;
  S.t = 180;
  E.pollTests(S);
  const quick = E.reports(S, 'poct_abg').at(-1);
  assert.equal(quick.values.k, 5.7);
  assert.equal(quick.sampledAt, 60);
  assert.ok(quick.rows.some(row => row.label === '采样时 FiO₂'));
  S.t = 480;
  E.pollTests(S);
  assert.equal(E.reports(S, 'abg').at(-1).values.k, 6.1);
  assert.equal(E.knownResults(S).k.reportId, quick.id);
}

{
  const S = bed('warfarinBleed');
  const history = intake.ask(S, 'records', 'medications');
  assert.ok(history.evidence.some(fact => fact.text.includes('华法林')));
  stabilizeBleed(S);
  assert.ok(lab(S, 'coag').values.inr > 5);

  E.give(S, 'idarucizumab');
  advance(S, 6);
  assert.ok(substances.warfarinEffect(S) > 0.9);
  E.give(S, 'pcc4');
  advance(S, 2);
  assert.ok(substances.warfarinEffect(S) > 0.5);
  assert.ok(E.stopInfusion(S, S.pk.find(order => order.id === 'pcc4')));
  advance(S, 10);
  assert.ok(substances.warfarinEffect(S) > 0.5);
  E.give(S, 'pcc4');
  E.give(S, 'vitamin_k');
  advance(S, 11);
  assert.ok(lab(S, 'coag').values.inr < 1.5);
  advance(S, 60);
  assert.ok(S.warfarinLoad < 0.35);
}

{
  const S = bed('dabigatranBleed');
  stabilizeBleed(S);
  const before = lab(S, 'coag');
  assert.ok(before.values.thrombinTime > 80);
  assert.equal(before.values.inr, 1);
  E.give(S, 'idarucizumab');
  advance(S, 6);
  assert.ok(lab(S, 'coag').values.thrombinTime <= 21);
}

{
  const S = bed('digoxinTox');
  assert.ok(lab(S, 'ecg').rows.some(row => row.label === '房室传导'));
  assert.ok(lab(S, 'digoxin_level').values.digoxinLevel > 5);
  const before = S.k;
  E.give(S, 'digoxinFab');
  advance(S, 21);
  assert.ok(S.k < before);
  assert.ok(lab(S, 'digoxin_level').values.digoxinLevel < 1);
  assert.ok(lab(S, 'ecg').rows.every(row => row.label !== '房室传导'));
}

/* 院内地高辛与既有中毒使用同一游离负荷，按实际静注和 Fab 给入量变化。 */
{
  const create = (initial = {}, identity = {}) => E.create({ id: 'ward-digoxin',
    prehospitalAccess: { type: 'cvc', side: 'right' }, init: { ...G.BASE, ...initial } },
  { name: '测试患者', sex: '男', age: 45, height: 172, weight: 70, ...identity });
  const normal = create();
  const smaller = create({}, { weight: 45 });
  const renal = create({ renalFactor: 0.2 });
  const partial = create();
  const stopped = create();
  const control = create();
  for (const S of [normal, smaller, renal, partial, stopped]) {
    const order = E.orderMedication(S, 'digoxin');
    assert.ok(order.ok, order.reason);
    assert.equal(S.given.at(-1).infusionMinutes, 5);
    assert.equal(substances.digoxinLevel(S), 0);
  }
  assert.ok(E.stopInfusion(stopped, stopped.pk.at(-1)));
  for (const S of [normal, smaller, renal, partial, stopped, control]) advance(S, 2.5);
  assert.ok(E.stopInfusion(partial, partial.pk.at(-1)));
  for (const S of [normal, smaller, renal, partial, stopped, control]) advance(S, 7.5);
  const therapeutic = substances.digoxinLevel(normal);
  assert.ok(therapeutic > 0.5 && therapeutic < 1);
  assert.ok(substances.digoxinLevel(smaller) > therapeutic);
  assert.ok(Math.abs(substances.digoxinLevel(partial) / therapeutic - 0.5) < 0.01);
  assert.equal(substances.digoxinLevel(stopped), 0);
  assert.ok(normal.mod.hr < control.mod.hr && normal.mod.sv > control.mod.sv);
  assert.ok(Math.abs(normal.k - control.k) < 0.01);
  for (const S of [normal, renal]) advance(S, 6 * 60);
  assert.ok(substances.digoxinLevel(renal) > substances.digoxinLevel(normal));
  assert.ok(lab(normal, 'digoxin_level').values.digoxinLevel > 0.5, '输注和旧通用药效结束后仍可检出');

  const toxic = create();
  for (let i = 0; i < 5; i += 1) assert.equal(E.give(toxic, 'digoxin'), 0.25);
  advance(toxic, 20);
  const unbound = substances.digoxinLevel(toxic);
  assert.ok(unbound > 3);
  assert.ok(lab(toxic, 'ecg').rows.some(row => row.label === '房室传导'));
  assert.equal(E.give(toxic, 'digoxinFab'), 4);
  advance(toxic, 10);
  assert.ok(E.stopInfusion(toxic, toxic.pk.find(order => order.id === 'digoxinFab')));
  const afterPartialFab = substances.digoxinLevel(toxic);
  assert.ok(afterPartialFab > 0.4 && afterPartialFab < 1.2);
  assert.equal(E.give(toxic, 'digoxinFab', 1), 1);
  advance(toxic, 22);
  assert.equal(lab(toxic, 'digoxin_level').values.digoxinLevel, 0);
  assert.ok(lab(toxic, 'ecg').rows.every(row => row.label !== '房室传导'));

  const legacy = create();
  const legacyWithFab = create();
  for (const S of [legacy, legacyWithFab]) {
    S.given.push({ id: 'digoxin', route: '静推', d: 0.25, t: 0 });
    S.t = 3600;
    delete S.digoxinKineticsVersion;
  }
  legacyWithFab.given.push({ id: 'digoxinFab', route: '静滴', d: 1, t: 1200, infusionMinutes: 20, stoppedAt: 1500 });
  E.restorePatient(legacy);
  E.restorePatient(legacyWithFab);
  const migrated = substances.digoxinLevel(legacy);
  assert.ok(migrated > 0.5 && migrated < 1);
  assert.ok(Math.abs(substances.digoxinLevel(legacyWithFab) / migrated - 0.5) < 0.01);
  E.restorePatient(legacy);
  assert.equal(substances.digoxinLevel(legacy), migrated);

  const legacyAdmission = bed('digoxinTox');
  legacyAdmission.digoxinLoad = 0.22;
  delete legacyAdmission.digoxinKineticsVersion;
  E.restorePatient(legacyAdmission);
  assert.equal(legacyAdmission.digoxinLoad, 0.22);
}

{
  const S = bed('mtxDelayed');
  assert.ok(intake.ask(S, 'records', 'medications').evidence.some(fact => fact.text.includes('48 小时')));
  E.give(S, 'nacl', 500);
  assert.ok(lab(S, 'methotrexate_level').values.mtxLevel > 10);
  const enzymeAt = S.t;
  E.give(S, 'glucarpidase');
  advance(S, 3);
  assert.ok(S.mtxLevel < 0.5);
  assert.ok(S.cr > 180 && S.mtxCellularStress > 0.5);
  E.give(S, 'leucovorin');
  advance(S, 11);
  assert.equal(S.mtxFolinicReserve, 0);
  advance(S, (enzymeAt + 121 * 60 - S.t) / 60);
  E.give(S, 'leucovorin');
  advance(S, 30);
  assert.ok(S.mtxCellularStress < 0.25);
  assert.ok(lab(S, 'methotrexate_level').values.mtxLevel < 0.5);
}

for (const drug of ['fibrinogenConcentrate', 'cryoprecipitate']) {
  const S = bed('fibrinogenBleed', 102);
  stabilizeBleed(S);
  assert.ok(lab(S, 'coag').values.fibrinogen < 1.0);
  E.give(S, drug);
  advance(S, 26);
  assert.ok(lab(S, 'coag').values.fibrinogen >= 1.7);
}

/* 无指征时没有特异生理效应，输注医嘱仍按剂量和途径校验。 */
{
  const identity = { name:'测试患者', sex:'男', age:45, weight:70, height:172 };
  const control = E.create({ id:'rescue-control', init:{ ...G.BASE } }, identity);
  const treated = E.create({ id:'rescue-control', init:{ ...G.BASE } }, identity);
  for (const id of rescueDrugs) {
    const sub = substances.byId(id);
    assert.equal(sub.rescue, true);
    assert.equal(E.give(treated, id, -1), null);
    assert.equal(E.give(treated, id, sub.routes[0].maxDose + 1), null);
    assert.equal(E.give(treated, id, sub.dose, '口服'), null);
    assert.equal(E.give(treated, id), sub.dose);
  }
  advance(control, 30);
  advance(treated, 30);
  for (const field of ['hr', 'coag', 'k', 'cr']) assert.equal(treated[field], control[field]);

  assert.equal(E.give(treated, 'digoxinFab', 0.5), 0.5);
  assert.equal(treated.given.at(-1).cost, 8000);
  assert.equal(treated.pk.at(-1).dose, 0.5);
}

/* 新开的华法林与既有中毒共用 INR 及维生素 K 依赖因子。 */
{
  const identity = { name: '测试患者', sex: '男', age: 45, weight: 70, height: 172 };
  const create = () => E.create({ id: 'ward-warfarin', init: { ...G.BASE } }, identity);
  const control = create();
  const heparin = create();
  const single = create();
  const repeated = create();
  const pcc = create();
  const combined = create();
  const treated = [single, repeated, pcc, combined];
  assert.ok(E.give(heparin, 'heparin'));
  for (const patient of treated) assert.ok(E.give(patient, 'warfarin'));
  for (const patient of [control, heparin, ...treated]) advance(patient, 60);
  assert.equal(lab(single, 'coag').values.inr, 1, '口服后首小时仍无明显 INR 变化');
  const heparinLab = lab(heparin, 'coag').values;
  assert.equal(heparinLab.inr, 1);
  assert.ok(heparinLab.heparinAntiXa > 0 && heparinLab.aptt > 29);

  for (const patient of [control, ...treated]) advance(patient, 180 - patient.t / 60);
  assert.ok(E.give(repeated, 'warfarin'));
  for (const patient of [control, ...treated]) advance(patient, 300);
  const firstInr = lab(single, 'coag').values.inr;
  assert.ok(firstInr > 1.5 && single.coag < control.coag);
  assert.ok(lab(repeated, 'coag').values.inr > firstInr + 0.5, '重复给药继续叠加因子缺口');
  for (const patient of [control, pcc, combined]) {
    assert.ok(E.give(patient, 'pcc4'));
    if (patient !== pcc) assert.ok(E.give(patient, 'vitamin_k'));
    advance(patient, 20);
    assert.ok(lab(patient, 'coag').values.inr < 1.5);
    advance(patient, 285);
  }
  assert.ok(lab(pcc, 'coag').values.inr > 1.5, '单用 PCC 后仍有残留的华法林作用');
  assert.ok(lab(combined, 'coag').values.inr < 1.5, '联用维生素 K 维持因子纠正');
  assert.equal(control.coag, 1, 'PCC 和维生素 K 不提升无缺口患者的凝血值');

  const toxicityControl = bed('warfarinBleed');
  const toxicityTreated = bed('warfarinBleed');
  for (const patient of [toxicityControl, toxicityTreated]) stabilizeBleed(patient);
  assert.ok(E.give(toxicityTreated, 'warfarin'));
  for (const patient of [toxicityControl, toxicityTreated]) advance(patient, 240);
  assert.ok(lab(toxicityTreated, 'coag').values.inr > lab(toxicityControl, 'coag').values.inr);

  const legacy = create();
  assert.ok(E.give(legacy, 'warfarin'));
  legacy.t = 480 * 60;
  legacy.coag = 0.66;
  legacy.coagulationKineticsVersion = 2;
  E.restorePatient(legacy);
  assert.equal(legacy.coag, 0.66);
  assert.ok(legacy.warfarinLoad > 0);
  const restored = legacy.warfarinLoad;
  E.restorePatient(legacy);
  assert.equal(legacy.warfarinLoad, restored, '旧口服医嘱不重复迁移');
}

/* 氨甲环酸以出血来源筛选短时抗纤溶效应。 */
{
  const identity = { name: '测试患者', sex: '男', age: 45, weight: 70, height: 172 };
  const drug = 'tranexamic_acid';
  for (const [id, difficulty] of [['trauma', 3], ['bleed', 3], ['amnioticFluidEmbolism', 7]]) {
    const spec = G.generate(difficulty, 101, [id]);
    const control = E.create(spec, identity);
    const treatment = E.create(spec, identity);
    if (id === 'amnioticFluidEmbolism') {
      for (const patient of [control, treatment]) {
        E.setOxygenFlow(patient, 15);
        E.give(patient, 'norepi', 10, '泵入');
      }
    }
    assert.ok(E.give(treatment, drug));
    advance(control, 20);
    advance(treatment, 20);

    assert.equal(treatment.coag, control.coag, '氨甲环酸不累加凝血因子');
    if (id === 'trauma') {
      assert.ok(treatment.rbcMass > control.rbcMass);
      assert.ok(treatment.bleedingSites.trauma > 0, '仍需针对出血源止血');
    } else if (id === 'amnioticFluidEmbolism') {
      assert.ok(treatment.afeBloodLoss < control.afeBloodLoss);
      assert.ok(treatment.fibrinogen < 2, '仍需处理纤维蛋白原缺失');
    } else {
      assert.equal(treatment.rbcMass, control.rbcMass, '胃肠道出血无常规获益');
      assert.equal(treatment.vol, control.vol);
    }
  }

  const admission = G.generate(7, 101, ['fallTrauma']).admission;
  const lateSpec = { id: 'txa-late-trauma', admission, init: { ...G.BASE, bleedingSites: { fallTrauma: 0.01 } } };
  const lateControl = E.create(lateSpec, identity);
  const lateTreated = E.create(lateSpec, identity);
  // 病史记录受伤在入院前 35 分钟，入院 150 分钟后给药已超 3 小时。
  lateControl.t = lateTreated.t = 150 * 60;
  assert.ok(E.give(lateTreated, drug));
  advance(lateControl, 20);
  advance(lateTreated, 20);
  assert.ok(E.drugActivity(lateTreated, drug) > 0);
  assert.equal(lateTreated.rbcMass, lateControl.rbcMass, '伤后超过三小时的用药无早期抗纤溶收益');

  const healthy = E.create({ id: 'txa-timecourse', init: { ...G.BASE } }, identity);
  assert.ok(E.give(healthy, drug));
  advance(healthy, 420);
  assert.equal(E.drugActivity(healthy, drug), 0);
  assert.equal(E.coagulation(healthy), 1, '效期结束后没有持续性凝血提升');

  healthy.coagulationKineticsVersion = 1;
  healthy.coag = 1.2789;
  E.restorePatient(healthy);
  assert.ok(Math.abs(healthy.coag - 1) < 0.005, '旧版全身性凝血加成不随存档保留');
  const restored = healthy.coag;
  E.restorePatient(healthy);
  assert.equal(healthy.coag, restored, '连续读档不重复扣减');
}

/* 实际随机入口能抽到每个新病例，病历及会诊码仍依版本和种子复现。 */
{
  const ids = new Set(['warfarinBleed', 'dabigatranBleed', 'digoxinTox', 'mtxDelayed', 'fibrinogenBleed']);
  for (let seed = 0; seed < 1000 && ids.size; seed++) {
    const spec = G.generate(7, seed);
    if (!ids.delete(spec.cases[0])) continue;
    const older = G.generateVersion(1, seed, 4);
    assert.notEqual(older.cases[0], spec.cases[0]);
    for (const entry of [spec, older]) {
      const S = E.create(entry);
      const parsed = share.parse(share.make(S));
      assert.ok(parsed.ok);
      assert.deepEqual([parsed.data.g, parsed.data.d], [entry.genVersion, entry.diff]);
      const rebuilt = share.rebuild(parsed.data, E);
      assert.deepEqual(rebuilt.cas.cases, S.cas.cases);
      assert.deepEqual(rebuilt.cas.init, S.cas.init);
      assert.deepEqual(rebuilt.cas.admission, S.cas.admission);
      assert.deepEqual(rebuilt.patient, S.patient);
    }
  }
  assert.equal(ids.size, 0);
  assert.equal(share.rebuild({ c: 'gen', g: 9, d: 7, s: 3 }, E), null);
}

console.log('救援药针对性、输注、病例证据、快速血气及会诊码验证通过');
