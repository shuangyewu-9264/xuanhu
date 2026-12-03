const assert = require('node:assert/strict');
const G = require('../prototype/generator');
const E = require('../prototype/engine');
const Endocrine = require('../prototype/endocrine-emergencies');
const Sub = require('../prototype/substances');
const Dx = require('../prototype/diagnosis');
const Intake = require('../prototype/intake');

const minute = 60;
const patient = { name: '内分泌急症测试', age: 45, sex: '男', weight: 70, height: 175 };
const simulate = (S, minutes) => {
  const end = S.t + minutes * minute;
  while (S.t < end && S.running) {
    const previousTime = S.t;
    const step = Math.min(5, end - S.t);
    E.tick(S, step);
    G.step(S, step, E);
    E.pollTests(S);
    assert.ok(S.t > previousTime || !S.running);
  }
};

{
  const caseData = G.generate(1, 21, ['adrenalCrisis']);
  assert.deepEqual(caseData.cases, ['adrenalCrisis']);
  assert.ok(caseData.admission.history.some(entry => /掌纹和牙龈/.test(entry.text)));
  assert.match(caseData.hint, /氢化可的松.*生理盐水.*补葡萄糖/);
  const admitted = E.create(caseData, patient);
  assert.ok(admitted.na < 130 && admitted.k > 5.5 && admitted.glu < 3.0 && E.bp(admitted).map < 65);
  assert.equal(Dx.classify(admitted).primaryId, 'adrenalCrisis');

  const supportOnly = E.create(caseData, patient);
  const treated = E.create(caseData, patient);
  const saline = [supportOnly, treated];
  saline.forEach(S => assert.equal(E.give(S, 'nacl', 1500, '静滴'), 1500));
  assert.equal(E.give(treated, 'hydrocortisone', 100, '肌注'), 100);
  assert.equal(E.give(treated, 'dextrose50', 25, '静推'), 25);
  saline.forEach(S => simulate(S, 4));
  assert.ok(treated.glu > supportOnly.glu + 0.7, '直接补糖先缓解低血糖');
  assert.equal(treated.adrenalDeficit, 1, '肌注应激激素仍在起效延迟内');
  saline.forEach(S => simulate(S, 25));
  assert.equal(treated.death, null);
  assert.ok(treated.adrenalDeficit < 0.2 && treated.adrenalSvrDrive > supportOnly.adrenalSvrDrive + 4);
  assert.ok(treated.na > supportOnly.na && treated.k < supportOnly.k);
  assert.ok(treated.vol > admitted.vol, '持续补液改善容量');
  assert.ok(supportOnly.cas.extra(supportOnly).some(issue => /肾上腺危象尚未获得/.test(String(issue))));

  const infectionTriggered = G.generate(3, 21, ['adrenalCrisis', 'communityPneumonia']);
  assert.deepEqual(infectionTriggered.cases, ['adrenalCrisis', 'communityPneumonia']);
  assert.ok(infectionTriggered.admission.history.some(entry => /昨天开始发热.*没有加量/.test(entry.text)));
  assert.ok(infectionTriggered.init.temp > 38 && infectionTriggered.init.glu < 3.0);
}

const calcitonin = Sub.byId('calcitonin');
const bisphosphonate = Sub.byId('zoledronicAcid');
assert.deepEqual(calcitonin.routes.map(route => route.r), ['肌注', '皮下']);
assert.equal(calcitonin.unit, 'IU/kg');
assert.equal(bisphosphonate.routes[0].infusionMinutes, 15);
assert.match(calcitonin.clinicalNote, /连续用药的降钙反应会减弱/);
assert.match(bisphosphonate.clinicalNote, /肾功能/);
assert.ok(Sub.search('降钙素').some(item => item.id === 'calcitonin'));

const highCalciumCase = Array.from({ length: 64 }, (_, seed) => G.generate(6, seed, ['pancreatitis']))
  .find(candidate => candidate.init.hypercalcemicPancreatitis);
assert.ok(highCalciumCase, '现有胰腺炎接诊可以出现重度高钙分型');
assert.deepEqual(highCalciumCase.cases, ['pancreatitis']);
assert.ok(Array.from({ length: 512 }, (_, seed) => G.generate(6, seed))
  .some(candidate => candidate.init.hypercalcemicPancreatitis), '日常随机接诊可以抽到高钙分型');
const admitHypercalcemia = () => E.create(highCalciumCase, patient);

{
  const S = admitHypercalcemia();
  const startIon = S.ca;
  assert.ok(startIon > 1.8 && Endocrine.totalCalcium(S) > 3.5);
  assert.equal(Dx.classify(S).primaryId, 'hypercalcemia');
  assert.ok(['severe', 'critical'].includes(Dx.classify(S).severity));
  assert.ok(E.orderTest(S, 'lipase') > 0);
  assert.ok(E.orderTest(S, 'total_calcium') > 0);
  assert.ok(E.orderTest(S, 'poct_ica') > 0);
  assert.equal(E.give(S, 'calcitonin', 4, '肌注'), 4);
  assert.equal(E.give(S, 'nacl', 1000, '静滴'), 1000);
  simulate(S, 12);
  assert.equal(S.death, null);
  assert.ok(S.ca < startIon - 0.16);
  const due = E.orderTest(S, 'poct_ica');
  assert.ok(due > S.t);
  simulate(S, (due - S.t) / minute);
  const initial = E.reports(S, 'poct_ica')[0];
  const recheck = E.reports(S, 'poct_ica').at(-1);
  assert.ok(initial.values.ca - recheck.values.ca > 0.16);
  const total = E.reports(S, 'total_calcium')[0];
  assert.ok(total.values.totalCalcium > 3.5 && total.values.albumin >= 35);
  const repeatTotal = E.orderTest(S, 'total_calcium');
  assert.ok(repeatTotal > S.t);
  assert.equal(E.give(S, 'nacl', 1000, '静滴'), 1000);
  assert.equal(E.give(S, 'zoledronicAcid', 4, '静滴'), 4);
  simulate(S, (repeatTotal - S.t) / minute);
  assert.ok(E.reports(S, 'total_calcium').at(-1).values.totalCalcium < total.values.totalCalcium);
  simulate(S, 23);
  assert.equal(E.give(S, 'nacl', 500, '静滴'), 500);
  simulate(S, 58);
  assert.equal(S.death, null);
  assert.ok(S.ca <= 1.45 && Endocrine.totalCalcium(S) <= 2.8, '完整床位病程可等到唑来膦酸持续降钙');
  assert.equal(Dx.classify(S).primaryId, 'hypercalcemicPancreatitis', '回报保留结案诊断所需的早期异常');
}

{
  const S = admitHypercalcemia();
  assert.equal(E.give(S, 'zoledronicAcid', 4, '静滴'), 4);
  assert.equal(E.give(S, 'zoledronicAcid', 4, '静滴'), null, '同疗程不可叠加第二剂');
  const baseline = S.ca;
  for (const time of [15, 35, 70, 100, 150]) {
    S.t = time * minute;
    Endocrine.advanceCalcium(S, 0, E);
    if (time < 38) assert.equal(S.ca, baseline, '静滴完成后仍有起效延迟');
    if (time === 70) assert.ok(S.ca < baseline - 0.25);
    if (time >= 100) assert.ok(S.ca < baseline - 0.55, '缓慢起效后维持降钙');
  }

  const stopped = admitHypercalcemia();
  assert.equal(E.give(stopped, 'zoledronicAcid', 4, '静滴'), 4);
  assert.equal(E.stopInfusion(stopped, stopped.pk.at(-1)), true);
  stopped.t = 100 * minute;
  Endocrine.advanceCalcium(stopped, 0, E);
  assert.equal(stopped.ca, baseline, '未输注的药量没有后续效应');

  const impaired = admitHypercalcemia();
  impaired.gfr = 40;
  assert.match(Endocrine.medicationAdvice(impaired, 'zoledronicAcid'), /延长输注/);
  assert.equal(E.give(impaired, 'zoledronicAcid', 3, '静滴'), 3);
  assert.equal(impaired.given.at(-1).infusionMinutes, 30);
  const severe = admitHypercalcemia();
  severe.gfr = 22;
  assert.equal(E.give(severe, 'zoledronicAcid', 4, '静滴'), null);
  assert.equal(E.give(severe, 'calcitonin', 4, '皮下'), 4);
}

{
  const S = admitHypercalcemia();
  const baseline = S.ca;
  assert.equal(E.give(S, 'calcitonin', 4, '肌注'), 4);
  S.t = 12 * minute;
  Endocrine.advanceCalcium(S, 0, E);
  const firstDrop = baseline - S.ca;
  assert.ok(firstDrop > 0.20);
  for (const time of [12, 24, 36, 48]) {
    S.t = time * minute;
    assert.equal(E.give(S, 'calcitonin', 4, '肌注'), 4);
  }
  S.t = 60 * minute;
  Endocrine.advanceCalcium(S, 0, E);
  assert.ok(baseline - S.ca < firstDrop * 0.4, '反复给药后出现快速耐受');
  S.t = 72 * minute;
  Endocrine.advanceCalcium(S, 0, E);
  assert.ok(Math.abs(S.ca - baseline) < 1e-5, '短效消退时高钙可回升');
}

{
  const combined = admitHypercalcemia();
  const durableOnly = admitHypercalcemia();
  const reboundIssue = S => E.dischargeCheck(S).reasons.some(reason => /快速降钙后仍需复评/.test(reason));
  for (const S of [combined, durableOnly]) {
    S.ca = 1.97;
    S.gfr = 85;
    assert.equal(E.give(S, 'zoledronicAcid', 4, '静滴'), 4);
  }
  combined.t = 90 * minute;
  assert.equal(E.give(combined, 'calcitonin', 4, '肌注'), 4);
  for (const S of [combined, durableOnly]) {
    S.t = 102 * minute;
    Endocrine.advanceCalcium(S, 0, E);
  }
  assert.ok(durableOnly.ca <= 1.45 && Endocrine.totalCalcium(durableOnly) <= 2.8);
  assert.ok(combined.ca < durableOnly.ca);
  assert.equal(reboundIssue(combined), false, '持久药效足够时，降钙素的附加效应不应阻塞出院');

  const shortOnly = admitHypercalcemia();
  shortOnly.ca = 1.42;
  shortOnly.albumin = 42;
  assert.ok(Endocrine.totalCalcium(shortOnly) > 2.8);
  assert.equal(E.give(shortOnly, 'calcitonin', 4, '肌注'), 4);
  shortOnly.t = 12 * minute;
  Endocrine.advanceCalcium(shortOnly, 0, E);
  assert.ok(Endocrine.totalCalcium(shortOnly) <= 2.8);
  assert.equal(reboundIssue(shortOnly), true, '只在短效药覆盖下达标的总钙需复评');
}

{
  const catalog = new Set(Dx.catalog().map(entry => entry.id));
  for (const id of ['cystitis', 'pyelonephritis', 'communityPneumonia', 'cellulitis', 'skinAbscess', 'influenza',
    'obstructivePyelonephritis', 'bacterialMeningitis', 'adrenalCrisis']) {
    assert.ok(catalog.has(id), `${id} 有相应结案诊断`);
  }
  function admit(id) {
    const S = E.create(G.generate(7, 19, [id]));
    Intake.init(S);
    S.admissionVitals = E.snapshot(S);
    return S;
  }
  function report(S, id) {
    const due = E.orderTest(S, id);
    assert.ok(due > S.t);
    simulate(S, (due - S.t) / minute);
    return E.reports(S, id).at(-1);
  }

  for (const id of ['cystitis', 'pyelonephritis', 'communityPneumonia', 'cellulitis', 'skinAbscess', 'influenza', 'bacterialMeningitis']) {
    const S = admit(id);
    const dx = Dx.classify(S);
    assert.equal(dx.primaryId, id);
    assert.ok(!dx.evidence.some(item => item.includes(S.microbiology.organismName)), '结案证据不提前披露病原');
  }
  const obstructive = admit('obstructivePyelonephritis');
  assert.notEqual(Dx.classify(obstructive).primaryId, 'obstructivePyelonephritis');
  assert.equal(report(obstructive, 'renal_us').values.upperTractObstruction, 1);
  assert.equal(Dx.classify(obstructive).primaryId, 'obstructivePyelonephritis');

  const pneumonia = admit('communityPneumonia');
  assert.match(report(pneumonia, 'cxr').rows[0].value, /斑片状实变/);
  assert.match(Dx.classify(pneumonia).evidence.join(' '), /胸片记录/);
  const viral = admit('influenza');
  assert.equal(report(viral, 'influenza_pcr').rows[0].flag, '阳性');
  assert.match(Dx.classify(viral).evidence.join(' '), /核酸阳性/);
  const meningitis = admit('bacterialMeningitis');
  assert.ok(report(meningitis, 'csf_culture').rows.some(item => item.label === '脑脊液常规' && item.flag === '异常'));
  assert.match(Dx.classify(meningitis).evidence.join(' '), /脑脊液报告/);
}

console.log('内分泌急症测试通过');
