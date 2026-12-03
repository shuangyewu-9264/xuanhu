'use strict';

const assert = require('node:assert/strict');
const G = require('../prototype/generator');
const E = require('../prototype/engine');
const T = require('../prototype/traits');
const SIGNS = require('../prototype/signs');

function patient(age, weight, height, sex = '男') {
  return { name: '测试患者', age, sex, height, weight };
}

function healthy(identity, options = {}) {
  const { genVersion = 17, traits = [], init = {} } = options;
  return E.create({ id: 'age-body-test', genVersion, traits, init: { ...G.BASE, ...init } }, identity);
}

function advance(S, minutes) {
  for (let i = 0; i < minutes * 6; i++) E.tick(S, 10);
  assert.ok(S.running);
}

const six = patient(6, 21, 116);
const adolescent = patient(17, 62, 175);
const adult = patient(18, 70, 172);
assert.equal(T.childGrowthReference(6, '男').height, 116);
assert.equal(T.childGrowthReference(6, '女').bmiObesity, 19.2);
assert.equal(T.childGrowthReference(6, '男').bmiObesity, 18.5);
assert.equal(T.bodyCategory(patient(6, 26, 116)), 'obesity');
assert.equal(T.bodyCategory(patient(6, 26, 116, '女')), 'obesity');
assert.equal(T.bodyCategory(patient(6, 18, 116)), 'normal');
assert.equal(T.bodyCategory(patient(6, 15, 116)), 'severeThinness');
assert.equal(T.bodyCategory(patient(19, 70, 180)), 'normal');

{
  const young = healthy(six);
  const teen = healthy(adolescent);
  const agedIn = healthy(adult);
  advance(young, 20);
  advance(teen, 20);
  advance(agedIn, 20);
  assert.ok(young.vol > 1.4 && young.vol < 1.9);
  assert.ok(young.co < teen.co && young.do2Crit < teen.do2Crit);
  assert.ok(young.hr > teen.hr && young.rr > teen.rr && young.vt < teen.vt);
  assert.equal(E.patientVitalRanges(young).systolicMin, 82);
  assert.equal(E.patientVitalRanges(teen).systolicMin, 90);
  assert.equal(E.patientVitalRanges(agedIn).hrMax, 119);
  for (const patient of [young, teen, agedIn]) {
    assert.ok(patient.paco2 > 35 && patient.paco2 < 46, '自由呼吸时 PaCO₂ 处于同一生理范围');
    assert.ok(patient.na > 137 && patient.na < 143);
    assert.ok(E.dischargeCheck(patient).ok);
  }

  young.gcs = 8;
  E.ACTIONS.intubate.apply(young);
  assert.ok(young.vent);
  assert.ok(E.setVentilatorSettings(young, { fio2: 0.21 }));
  const ventilating = E.ventilatorSettings(young);
  assert.ok(ventilating.targetTidalVolume > 115 && ventilating.targetTidalVolume < 155);
  assert.ok(ventilating.rate > 14);
  advance(young, 15);
  assert.ok(young.paco2 > 34 && young.paco2 < 46);
  assert.ok(young.spo2 > 95);

  const saved = JSON.parse(JSON.stringify({ ...young, cas: undefined }));
  const restored = Object.assign(E.create(young.cas, six), saved);
  E.restorePatient(restored, saved);
  assert.equal(restored.vol, young.vol);
  assert.equal(restored.rbcMass, young.rbcMass);
  assert.equal(E.ventilatorSettings(restored).targetTidalVolume, ventilating.targetTidalVolume);
}

{
  const lighter = healthy(patient(45, 43, 172));
  const reference = healthy(patient(45, 70, 172));
  const heavier = healthy(patient(45, 112, 172));
  assert.ok(lighter.vol < reference.vol && heavier.vol > reference.vol);
  assert.ok(heavier.vol / reference.vol < heavier.patient.weight / reference.patient.weight);
  for (const patient of [lighter, reference, heavier]) {
    patient.vol -= 1;
    patient.rbcMass -= patient.hb;
    advance(patient, 2);
  }
  assert.ok(lighter.map < reference.map && reference.map < heavier.map, '相同绝对失血量对较小循环储量的影响更大');

  const earlier = healthy(patient(45, 112, 172), { genVersion: 16 });
  const earlierReference = healthy(patient(45, 70, 172), { genVersion: 16 });
  assert.equal(earlier.vol, earlierReference.vol, '旧版病例沿用原体型量纲');
}

{
  assert.equal(T.frailtyChance(64), 0);
  assert.ok(T.frailtyChance(65) > 0 && T.frailtyChance(87) < 1);
  assert.ok(T.frailtyChance(87) > T.frailtyChance(65));
  const frailty = T.byId('elderly_frailty');
  const identity = patient(78, 70, 172);
  const init = { vol: 3.2, contractility: 0.70 };
  const robust = healthy(identity, { init });
  const frail = healthy(identity, { init, traits: [frailty] });
  assert.equal(robust.map, frail.map, '同年龄健康状态不被衰弱固定钳制');
  advance(robust, 12);
  advance(frail, 12);
  assert.ok(frail.compReserve < robust.compReserve);

  let frailCount = 0;
  let olderCount = 0;
  const adultShapes = new Set();
  const childAges = new Set();
  for (let seed = 0; seed < 1000; seed++) {
    const generated = G.generate(7, seed);
    if (generated.patient.age < 18) childAges.add(generated.patient.age);
    else adultShapes.add(T.bodyCategory(generated.patient));
    if (generated.patient.age >= 65) {
      olderCount++;
      if (generated.traits.some(trait => trait.id === frailty.id)) frailCount++;
    }
  }
  assert.ok(childAges.has(6) && childAges.has(17));
  assert.ok(adultShapes.has('severeThinness') && adultShapes.has('obesity'));
  assert.ok(frailCount > 5 && frailCount < olderCount / 2);
}

{
  const asthma = E.create(G.generateVersion(7, 154, 17));
  const grown = healthy(patient(45, 70, 172));
  const detect = S => Object.fromEntries(SIGNS.detect(S).map(sign => [sign.id, sign]));
  assert.equal(asthma.patient.age, 7);
  assert.equal(E.snapshot(asthma).hr, 135);
  assert.equal(E.patientVitalRanges(asthma).hrMax, 140);
  assert.equal(detect(asthma).tachycardia, undefined);

  asthma.hr = 141;
  asthma.rr = 31;
  assert.match(detect(asthma).tachycardia.brief, /140 次/);
  assert.match(detect(asthma).tachypnea.brief, /30 次/);
  asthma.rr = 29;
  assert.equal(detect(asthma).tachypnea, undefined);
  assert.equal(detect(asthma).respiratory_failure_pattern, undefined);
  asthma.hr = 72;
  asthma.rr = 13;
  assert.match(detect(asthma).bradycardia.brief, /75 次/);
  assert.match(detect(asthma).bradypnea.brief, /16 次/);

  grown.hr = 135;
  grown.rr = 29;
  assert.match(detect(grown).tachycardia.brief, /130 次/);
  assert.match(detect(grown).tachypnea.brief, /28 次/);
  grown.hr = 72;
  grown.rr = 13;
  assert.equal(detect(grown).bradycardia, undefined);
  assert.equal(detect(grown).bradypnea, undefined);

  const child = E.create(G.generate(7, 19));
  assert.equal(child.patient.age, 6);
  const breathingReasons = reasons => reasons.filter(reason => reason.startsWith('呼吸 '));
  child.rr = 26;
  assert.deepEqual(breathingReasons(E.dischargeCheck(child).reasons), []);
  child.rr = 31;
  const borderline = E.dischargeCheck(child);
  assert.deepEqual(breathingReasons(borderline.reasons), ['呼吸 31 次/分，出院目标 16–30 次/分']);
  assert.deepEqual(breathingReasons(borderline.majorReasons), []);
  child.rr = 40;
  assert.equal(breathingReasons(E.dischargeCheck(child).majorReasons).length, 1);
  const adultAtEighteen = healthy(adult);
  adultAtEighteen.rr = 26;
  assert.deepEqual(breathingReasons(E.dischargeCheck(adultAtEighteen).reasons), ['呼吸 26 次/分，出院目标 10–22 次/分']);

  const pressure = healthy(patient(7, 25, 124));
  const stroke = pressure.sv;
  pressure.svr = 10;
  pressure.sv = stroke * 0.95;
  assert.equal(E.bp(pressure).sys, 85);
  assert.equal(detect(pressure).hypotension, undefined);
  pressure.sv = stroke * 0.87;
  assert.match(detect(pressure).hypotension.brief, /84 mmHg/);
  assert.equal(detect(pressure).severe_hypotension, undefined);
  pressure.sv = stroke * 0.75;
  assert.equal(detect(pressure).hypotension, undefined);
  assert.match(detect(pressure).severe_hypotension.brief, /74 mmHg/);
}

{
  function encounter(id, identity = six, genVersion = 20) {
    return E.create({ id, genVersion, pediatricAdmission: true, seed: 1, init: { ...G.BASE, infection: 0.60 } }, identity);
  }

  // 剂量卡也显示在没有感染的儿科入院病例中，避免从剂量推断伴病。
  for (const [weight, dose] of [[15, 30], [15.1, 45], [23, 45], [23.1, 60], [40, 60], [40.1, 75]]) {
    const child = encounter('age-body-test', { ...six, weight });
    const guide = E.medicationDoseGuide(child, 'oseltamivir', '口服');
    assert.equal(guide.referenceDose, dose);
    assert.equal(guide.maxDose, dose);
    assert.equal(guide.unit, 'mg');
  }

  const oldest = encounter('influenza', { ...six, age: 18, weight: 65 });
  assert.equal(E.medicationDoseGuide(oldest, 'oseltamivir').referenceDose, 75);
  oldest.vent = true;
  assert.match(E.orderMedication(oldest, 'oseltamivir', 75, '口服').reason, /无法安全口服/);

  const flu = encounter('influenza');
  assert.equal(E.medicationDoseGuide(flu, 'oseltamivir').referenceDose, 45);
  flu.gcs = 12;
  assert.match(E.orderMedication(flu, 'oseltamivir', 45, '口服').reason, /无法安全口服/);
  flu.gcs = 15;
  flu.vent = true;
  assert.equal(E.give(flu, 'oseltamivir', 45, '口服'), null);
  flu.vent = false;
  assert.equal(E.give(flu, 'oseltamivir', 75, '口服'), null);
  delete flu.patient.weight;
  assert.match(E.medicationDoseGuide(flu, 'oseltamivir').unavailableReason, /确认患儿体重/);

  const pneumonia = encounter('communityPneumonia');
  const ceftriaxone = E.medicationDoseGuide(pneumonia, 'ceftriaxone');
  assert.equal(ceftriaxone.referenceDose, 1.05);
  assert.equal(ceftriaxone.route, '静滴');
  assert.equal(ceftriaxone.perKg, 0.05);
  assert.equal(ceftriaxone.unit, 'g');
  assert.equal(ceftriaxone.protocolMaxDose, 2);
  assert.equal(E.give(pneumonia, 'ceftriaxone', 2, '静滴'), null);
  assert.equal(E.medicationDoseGuide(encounter('communityPneumonia', adolescent), 'ceftriaxone').referenceDose, 2);
  assert.equal(E.medicationDoseGuide(pneumonia, 'ceftriaxone', '肌注').pediatricAdapted, false);
  for (const [identity, version] of [[adult, 20], [six, 19]]) {
    const previous = encounter('communityPneumonia', identity, version);
    assert.equal(E.medicationDoseGuide(previous, 'ceftriaxone').referenceDose, 2);
    assert.equal(E.medicationDoseGuide(previous, 'oseltamivir').referenceDose, 75);
  }

  for (const [infection, drug] of [['influenza', 'oseltamivir'], ['communityPneumonia', 'ceftriaxone']]) {
    const untreated = encounter(infection);
    const undertreated = encounter(infection);
    const treated = encounter(infection);
    const guide = E.medicationDoseGuide(treated, drug);
    assert.equal(E.give(treated, drug), guide.referenceDose);
    assert.equal(E.give(undertreated, drug, guide.referenceDose / 2), guide.referenceDose / 2);
    for (const S of [untreated, undertreated, treated]) advance(S, 90);
    assert.ok(treated.infection < 0.25, `${infection} 的儿童常规剂量降低感染负荷`);
    assert.ok(treated.infection + 0.10 < undertreated.infection && undertreated.infection < untreated.infection);
  }
}

console.log('儿童生长参照、体征、通气、循环体积、抗感染给药及成人体型回归通过');
