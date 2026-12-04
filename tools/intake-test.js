const assert = require('node:assert/strict');
const { isDeepStrictEqual } = require('node:util');
require('../prototype/substances.js');
const E = require('../prototype/engine.js');
const G = require('../prototype/generator.js');
const I = require('../prototype/intake.js');
const SHARE = require('../prototype/share.js');
const pediatricVersion = 17;
const n7CombinationsVersion = 20;
const n7PresentationsVersion = 21;

function discover(S, chart) {
  for (const source of chart.sources.filter(source => source.available)) {
    for (const topic of chart.topics) I.ask(S, source.id, topic.id);
  }
  return I.view(S).known;
}

function clinicalCase({ genVersion, diff, init, ...spec }) {
  const { genVersion: initVersion, diff: initDifficulty, ...clinicalInit } = init;
  return JSON.parse(JSON.stringify({ ...spec, init: clinicalInit }));
}

{
  const pediatricIds = ['asthma', 'hypogly', 'seizure'];
  const protectedIds = new Set(G.MODULES.filter(module => G.minimumDifficulty(module, pediatricVersion) === 7 ||
    module.id === 'varicealBleed').map(module => module.id));
  const reachedAges = new Set();
  const reachedCases = new Set();
  const shared = new Set();
  let count = 0, severeThinness = 0, obesity = 0;
  for (let seed = 0; seed < 1800; seed++) {
    const current = G.generate(7, seed);
    const originalPediatric = G.generateVersion(7, seed, pediatricVersion);
    const previous = G.generateVersion(7, seed, 16);
    assert.equal(current.pediatricAdmission, originalPediatric.pediatricAdmission);
    if (!current.pediatricAdmission) {
      assert.deepEqual(originalPediatric.cases, previous.cases);
      assert.equal(originalPediatric.age, previous.age);
      if (originalPediatric.age >= 20) {
        const bmi = originalPediatric.patient.weight / (originalPediatric.patient.height / 100) ** 2;
        if (bmi < 16) severeThinness++;
        if (bmi >= 30) obesity++;
      }
      continue;
    }
    count++;
    const { tier: previousTier, ...oldCase } = G.generateVersion(7, seed, 19);
    assert.equal(previousTier, G.caseTier(G.MODULES.find(m => m.id === originalPediatric.cases[0])));
    assert.deepEqual(clinicalCase(oldCase), clinicalCase(originalPediatric));
    assert.deepEqual(current.patient, originalPediatric.patient);
    assert.equal(current.cases[0], originalPediatric.cases[0]);
    assert.ok(!protectedIds.has(previous.cases[0]), '保留成人专科自然抽签');
    assert.equal(current.cases.length, 2);
    const [id, infection] = current.cases;
    assert.ok(['influenza', 'communityPneumonia'].includes(infection));
    assert.ok(current.init.infection > 0.18);
    assert.ok(current.admission.history.some(fact => fact.moduleId === infection));
    assert.ok(pediatricIds.includes(id));
    assert.equal(current.age, current.patient.age);
    assert.equal(current.weight, current.patient.weight);
    assert.equal(current.init.height, current.patient.height);
    assert.equal(current.traits.length, 0);
    assert.equal(G.generate(6, seed).pediatricAdmission, undefined);
    assert.equal(G.generate(7, seed, [id]).pediatricAdmission, undefined);
    assert.doesNotMatch(JSON.stringify(current.admission), /慢性阻塞性肺疾病|慢性肾病|慢性贫血|吸烟|饮酒|妊娠/);
    assert.equal(current.alcoholExposure, undefined);
    if (id === 'asthma') assert.ok(current.name.startsWith('急性哮喘 + '));
    if (id === 'hypogly') assert.deepEqual(current.comorbidities, ['1 型糖尿病']);
    if (current.age === 6) assert.ok(current.patient.height < 130 && current.weight < 36);
    if (current.age === 18) assert.ok(current.patient.height > 150 && current.weight > 30);
    reachedAges.add(current.age);
    reachedCases.add(id);
    const key = `${id}:${current.age === 18 ? 18 : current.age < 12 ? 6 : 12}`;
    if (shared.has(key)) continue;
    shared.add(key);
    const bed = E.create(current);
    const chart = I.view(bed);
    if (current.age < 18) assert.ok(chart.sources.some(source => source.id === 'family' && source.available));
    const rebuilt = SHARE.rebuild(SHARE.parse(SHARE.make(bed)).data, E);
    assert.equal(rebuilt.cas.pediatricAdmission, true);
    assert.deepEqual(rebuilt.patient, bed.patient);
    assert.deepEqual(rebuilt.cas.admission, bed.cas.admission);
    assert.deepEqual(rebuilt.cas.cases, bed.cas.cases);
  }
  assert.ok(count > 130 && count < 250);
  assert.ok(obesity > 50 && severeThinness > 20);
  assert.deepEqual(reachedCases, new Set(pediatricIds));
  assert.deepEqual([...reachedAges].sort((a, b) => a - b), Array.from({ length: 13 }, (_, index) => index + 6));
  assert.equal(shared.size, 9);
}

{
  const ids = new Set(['aorticDissection','aorticDissectionB','mtxDelayed','digoxinTox','warfarinBleed',
    'dabigatranBleed','fibrinogenBleed','thyroid','myxedema','tca','atrialFibrillationRvr','avnrt',
    'completeHeartBlock','monomorphicVt','nstemi','inferiorRvMi']);
  const specialistIds = version => new Set(G.MODULES.filter(m => (m.since ?? 1) <= version &&
    G.minimumDifficulty(m, version) === 7).map(m => m.id));
  assert.deepEqual(specialistIds(13), ids);
  assert.deepEqual(specialistIds(pediatricVersion), new Set([...ids, 'amnioticFluidEmbolism']));
  assert.deepEqual(specialistIds(G.VERSION), new Set([
    ...ids, 'amnioticFluidEmbolism', 'obstructivePyelonephritis', 'bacterialMeningitis',
  ]));
  const v9SpecialistIds = new Set(G.MODULES.filter(m => m.since === 9).map(m => m.id));
  const seen = new Set();
  const counts = new Set();
  const biliaryTypes = new Set();
  for (const id of ids) {
    assert.throws(() => G.generate(5, 2, [id]), /难度 7/);
    assert.throws(() => G.generate(6, 2, [id]), /难度 7/);
    assert.throws(() => G.generate(6, 2, ['dka', id]), /难度 7/);
    assert.deepEqual(G.generateVersion(6, 2, 9, [id]).cases, [id]);
    if (!v9SpecialistIds.has(id)) assert.deepEqual(G.generateVersion(5, 2, 8, [id]).cases, [id]);
  }
  for (let difficulty = 1; difficulty < 7; difficulty++) {
    assert.throws(() => G.generate(difficulty, 2, ['amnioticFluidEmbolism']), /难度 7/);
  }
  for (let difficulty = 1; difficulty <= 7; difficulty++) {
    for (let seed = 0; seed < 2048; seed++) {
      const v12 = G.generateVersion(difficulty, seed, 12);
      const oldDifficulty = difficulty < 6 ? difficulty : difficulty - 1;
      const old = G.generateVersion(oldDifficulty, seed, 9);
      const v10 = G.generateVersion(difficulty, seed, 10);
      assert.equal(v12.diff, difficulty);
      assert.equal(v12.init.diff, difficulty);
      if (difficulty < 7) assert.ok(v12.cases.every(id => !ids.has(id)));
      else for (const id of v12.cases.filter(id => ids.has(id))) seen.add(id);
      if (v10.cases.some(id => v9SpecialistIds.has(id))) assert.equal(v10.cases.length, 1);
      assert.deepEqual(v10.cases, old.cases);
      assert.deepEqual(v10.patient, old.patient);
      if (difficulty >= 6) assert.deepEqual(clinicalCase(v10), clinicalCase(old));
      if (difficulty === 7 && v10.cases.some(id => ids.has(id))) {
        assert.equal(v12.cases[0], v10.cases.find(id => ids.has(id)));
        assert.equal(new Set(v12.cases).size, v12.cases.length);
        assert.ok(v12.cases.slice(1).every(id => ['hypogly', 'bph', 'asthma'].includes(id)));
        counts.add(v12.cases.length);
        if (v12.init.rhythm === 'pulseless_vt') assert.equal(v12.cases.length, 1);
      } else if (difficulty === 7 && v10.cases.includes('pancreatitis')) {
        const { biliaryType, bileDuctStoneRemoved, ...init } = v12.init;
        biliaryTypes.add(biliaryType);
        assert.equal(bileDuctStoneRemoved, false);
        assert.ok(!v12.comorbidities.includes('胆石症'));
        assert.deepEqual(clinicalCase({
          ...v12, init, complaint: v10.complaint, comorbidities: v10.comorbidities,
          admission: { ...v12.admission, background: v10.admission.background },
        }), clinicalCase(v10));
      } else {
        assert.deepEqual(clinicalCase(v12), clinicalCase(v10));
      }
    }
  }
  assert.deepEqual(seen, ids);
  assert.deepEqual(counts, new Set([1, 2, 3]));
  assert.deepEqual(biliaryTypes, new Set(['none', 'gallbladder', 'duct']));
}

for (const [id, difficulty] of [['apap', 6], ['tca', 7]]) {
  const statuses = new Set();
  for (let seed = 0; seed < 40; seed++) {
    const original = G.generateVersion(difficulty, seed, 12, [id]);
    const current = G.generateVersion(difficulty, seed, 13, [id]);
    assert.deepEqual(current.cases, original.cases);
    assert.deepEqual(current.patient, original.patient);
    assert.equal(original.init.gastricIngestions, undefined);
    const [ingestion] = current.init.gastricIngestions;
    assert.equal(ingestion.id, id);
    assert.equal(ingestion.route, '口服');
    const history = current.admission.history.find(entry => entry.moduleId === id && entry.section === 'medications');
    assert.equal(history.minutesBefore, ingestion.minutesBefore);

    const bed = E.create(current);
    const status = E.lavageAssessment(bed).status;
    assert.equal(status, ingestion.minutesBefore > 60 ? 'expired' : bed.gcs <= 12 ? 'airway' : 'ready');
    statuses.add(status);
  }
  assert.ok(statuses.has('expired'));
  assert.ok(statuses.has('airway') || statuses.has('ready'));
}

{
  for (const [version, seed] of [[13, 502], [G.VERSION, 169]]) {
    const original = E.create(G.generateVersion(6, seed, version));
    const parsed = SHARE.parse(SHARE.make(original));
    assert.equal(parsed.data.g, version);
    const rebuilt = SHARE.rebuild(parsed.data, E);
    assert.ok(original.gastricIngestions.some(entry => entry.id === 'apap' && entry.remaining > 0));
    assert.deepEqual(rebuilt.gastricIngestions, original.gastricIngestions);
    assert.deepEqual(rebuilt.cas.admission, original.cas.admission);
  }
}

for (const seed of [66, 76]) {
  const S = E.create(G.generateVersion(7, seed, pediatricVersion));
  assert.ok(S.tags.includes('hypogly') && S.traits.some(t => t.id === 't2dm'));
  assert.ok(S.glu < 3.9 && S.insulinLoad > 0, '保留胰岛素暴露后的实际低血糖');
  assert.doesNotMatch(I.view(S).chief.text, /到院前大汗、反应变差/);
}

{
  const sharedIds = new Set(G.MODULES.filter(module => G.minimumDifficulty(module) === 1).map(module => module.id));
  const modules = new Map(G.MODULES.map(module => [module.id, module]));
  const candidates = new Map();
  const obstructiveCompanions = new Set();
  let tierOneCount = 0;
  let worsenedTierOneCount = 0;
  for (let difficulty = 1; difficulty <= 7; difficulty++) {
    const seen = new Set();
    for (let seed = 0; seed < 2300; seed++) {
      const spec = G.generate(difficulty, seed);
      const tiers = spec.cases.map(id => G.caseTier(modules.get(id)));
      assert.equal(spec.tier, Math.max(...tiers));
      const limit = difficulty <= 2 || spec.tier === 3 ? 1 : difficulty === 3 || spec.tier === 2 ? 2 : 3;
      assert.ok(spec.cases.length <= limit);
      if (difficulty === 7) {
        const v20 = G.generateVersion(difficulty, seed, n7CombinationsVersion);
        const v21 = G.generateVersion(difficulty, seed, n7PresentationsVersion);
        const { init, ...clinical } = clinicalCase(spec);
        const { init: initV21, ...clinicalV21 } = clinicalCase(v21);
        assert.equal(spec.cases.length === 1, spec.tier === 3, `N7 种子 ${seed}：${spec.cases.join(' + ')}`);
        assert.deepEqual(clinical, clinicalV21, `N7 种子 ${seed} 的病例资料`);
        assert.deepEqual(v21.cases, v20.cases, `N7 种子 ${seed} 的抽病结果`);
        assert.deepEqual(v21.patient, v20.patient);
        assert.deepEqual(v21.traits, v20.traits);
        assert.deepEqual(v21.comorbidities, v20.comorbidities);
        assert.equal(v21.bloodType, v20.bloodType);
        assert.deepEqual(v21.admission.background, v20.admission.background);
        assert.deepEqual(v21.admission.medicationHistory, v20.admission.medicationHistory);
        assert.equal(init.hardScale, v20.init.hardScale);
        assert.equal(initV21.hardScale, v20.init.hardScale);
        if (spec.tier === 1) {
          assert.deepEqual({ ...clinicalV21, init: initV21 }, clinicalCase(v20));
          tierOneCount++;
          if (!isDeepStrictEqual(init, initV21)) worsenedTierOneCount++;
        } else {
          assert.deepEqual(init, initV21, `N7 种子 ${seed} 的 ${spec.tier} 级病情`);
        }
      } else if (seed < 100) {
        for (const version of [19, n7CombinationsVersion, n7PresentationsVersion]) {
          assert.deepEqual(clinicalCase(spec), clinicalCase(G.generateVersion(difficulty, seed, version)));
        }
      }
      for (const id of spec.cases) {
        assert.ok(difficulty >= G.minimumDifficulty(modules.get(id)));
        seen.add(id);
      }
      if (spec.cases[0] === 'obstructivePyelonephritis' && spec.cases.length === 2) {
        obstructiveCompanions.add(spec.cases[1]);
      }
      if (!spec.pediatricAdmission && !candidates.has(spec.cases[0])) candidates.set(spec.cases[0], spec);
    }
    assert.deepEqual(seen, difficulty < 7 ? sharedIds : new Set(modules.keys()));
  }
  const tierOneWorseningRate = worsenedTierOneCount / tierOneCount;
  assert.ok(tierOneWorseningRate >= 0.06 && tierOneWorseningRate <= 0.14,
    `N7 一级加重病例 ${worsenedTierOneCount}/${tierOneCount}，预期约 10%`);
  assert.throws(() => G.generate(6, 43, ['co', 'bph', 'sepsis']), /数量超过上限/);
  assert.throws(() => G.generate(7, 43, ['aorticDissection', 'asthma']), /单病种/);
  assert.throws(() => G.generate(7, 43, ['bacterialMeningitis', 'asthma']), /单病种/);
  assert.deepEqual(G.generate(6, 43, ['co', 'bph', 'apap']).cases, ['co', 'bph', 'apap']);
  assert.deepEqual(G.generate(6, 43, ['adrenalCrisis', 'communityPneumonia']).cases, ['adrenalCrisis', 'communityPneumonia']);
  assert.deepEqual(obstructiveCompanions, new Set(['asthma', 'hypogly']));
  assert.throws(() => G.generate(7, 43, ['obstructivePyelonephritis', 'cystitis']), /病情冲突/);
  for (const [id, exam, finding] of [
    ['cystitis', 'abdomen', /耻骨上区压痛/],
    ['pyelonephritis', 'abdomen', /肋脊角叩击痛/],
    ['communityPneumonia', 'lungs', /右肺底.*湿啰音/],
    ['cellulitis', 'skin', /左小腿.*片状红肿/],
    ['skinAbscess', 'skin', /右大腿外侧.*中心波动感/],
    ['influenza', 'airway', /咽部.*轻度充血/],
    ['obstructivePyelonephritis', 'abdomen', /肋脊角叩击痛/],
    ['bacterialMeningitis', 'neuro', /脑膜刺激征.*颈项抵抗/],
  ]) {
    const bed = E.create(candidates.get(id));
    const rebuilt = SHARE.rebuild(SHARE.parse(SHARE.make(bed)).data, E);
    assert.equal(bed.cas.pediatricAdmission, undefined);
    assert.equal(bed.microbiology.caseId, id);
    assert.deepEqual(rebuilt.cas.admission, bed.cas.admission);
    assert.deepEqual(rebuilt.microbiology, bed.microbiology);
    assert.match(E.examine(bed, exam).rows.map(row => row.label + row.value).join(), finding);
    const undisclosed = E.create(G.generate(7, 43, [id]));
    assert.equal(I.view(undisclosed).known.length, 0);
    assert.ok(discover(undisclosed, I.view(undisclosed)).some(fact =>
      undisclosed.cas.admission.history.some(entry => entry.moduleId === id && entry.text === fact.text)));
  }
}

{
  for (const [seed, cases, changes] of [
    [3, ['nstemi', 'hypogly'], { coronaryIschemia: 1, contractility: -1 }],
    [5, ['atrialFibrillationRvr', 'asthma'], { airwayResistance: 1 }],
    [19, ['hypogly', 'communityPneumonia'], { pneumoniaGasExchangeLoad: 1 }],
    [23, ['atrialFibrillationRvr', 'hypogly'], { vol: -1 }],
    [34, ['avnrt', 'bph'], { hr: 1, ventricularRate: 1 }],
    [36, ['obstructivePyelonephritis', 'asthma'], { vol: -1, infection: 1 }],
    [69, ['warfarinBleed', 'hypogly'], { insulinLoad: 1, glu: 0 }],
    [187, ['varicealBleed', 'asthma'], { vol: -1 }],
    [295, ['pyelonephritis', 'bph'], { vol: -1, infection: 1 }],
    [1149, ['communityPneumonia', 'dka'], { pneumoniaGasExchangeLoad: 1 }],
    [90, ['amnioticFluidEmbolism'], { fibrinogen: -1, plt: -1 }],
    [249, ['aorticDissection'], { aorticDissectionLoad: 1, tamponade: 1 }],
    [268, ['bacterialMeningitis'], { infection: 1, meningealInflammation: 1, gcs: -1 }],
    [435, ['aorticDissectionB'], { aorticDissectionLoad: 1, aorticLegMalperfusion: 1 }],
  ]) {
    const previous = G.generateVersion(7, seed, n7CombinationsVersion);
    const current = G.generateVersion(7, seed, n7PresentationsVersion);
    assert.deepEqual(current.cases, cases);
    for (const [field, direction] of Object.entries(changes)) {
      const delta = current.init[field] - (previous.init[field] ?? 0);
      assert.equal(Math.sign(delta), direction, `N7 种子 ${seed}：${field}`);
    }
    if (!current.pediatricAdmission) {
      assert.deepEqual(clinicalCase(G.generate(7, seed, cases)),
        clinicalCase(G.generateVersion(7, seed, n7PresentationsVersion, cases)));
      assert.deepEqual(clinicalCase(G.generateVersion(7, seed, n7PresentationsVersion, cases)),
        clinicalCase(G.generateVersion(7, seed, n7CombinationsVersion, cases)));
    }
  }
  for (const seed of [4, 33, 67, 83, 182, 296]) {
    assert.deepEqual(clinicalCase(G.generateVersion(7, seed, n7PresentationsVersion)),
      clinicalCase(G.generateVersion(7, seed, n7CombinationsVersion)));
  }
}

{
  const codeV20 = 'HX2-eyJ2IjoyLCJjIjoiZ2VuIiwicyI6MTE0OSwiZyI6MjAsImQiOjcsInAiOnsibiI6IumDremcniIsIngiOiLlpbMiLCJhIjo2NSwidyI6OTEsImgiOjE1N319-ithl';
  const previousBed = SHARE.rebuild(SHARE.parse(codeV20).data, E);
  assert.equal(previousBed.cas.genVersion, n7CombinationsVersion);
  assert.deepEqual(previousBed.cas.cases, ['communityPneumonia', 'dka']);
  assert.equal(previousBed.cas.init.pneumoniaGasExchangeLoad, undefined);
  assert.equal(E.snapshot(previousBed).pao2, 69);
  assert.equal(SHARE.make(previousBed), codeV20);

  const currentBed = E.create(G.generateVersion(7, previousBed.seed, n7PresentationsVersion));
  assert.ok(currentBed.pao2 < previousBed.pao2 && currentBed.spo2 < previousBed.spo2);
  const parsed = SHARE.parse(SHARE.make(currentBed));
  assert.equal(parsed.data.g, n7PresentationsVersion);
  const rebuilt = SHARE.rebuild(parsed.data, E);
  assert.deepEqual(rebuilt.cas.init, currentBed.cas.init);
  assert.deepEqual(E.snapshot(rebuilt), E.snapshot(currentBed));
}

{
  for (const [seed, cases, field, direction] of [
    [105, ['hypogly', 'influenza'], 'infection', 1],
    [2449, ['pancreatitis', 'co', 'asthma'], 'airwayResistance', 1],
    [7413, ['opioid', 'hypogly', 'asthma'], 'insulinLoad', 1],
    [85, ['pancreatitis', 'apap', 'co'], 'gsh', -1],
    [5807, ['asthma', 'opioid', 'bph'], 'renalFactor', -1],
    [16058, ['pancreatitis', 'opioid', 'co'], 'coHb', 1],
    [3817, ['opioid', 'pancreatitis', 'asthma'], 'vol', -1],
  ]) {
    const previous = G.generateVersion(7, seed, n7PresentationsVersion);
    const current = G.generate(7, seed);
    assert.equal(current.tier, 1);
    assert.deepEqual(current.cases, cases);
    assert.equal(Math.sign(current.init[field] - previous.init[field]), direction, `N7 一级种子 ${seed}：${field}`);
    assert.deepEqual(current.init, { ...previous.init, [field]: current.init[field], genVersion: current.genVersion });
    assert.deepEqual(G.generate(7, seed).init, current.init);
    if (!current.pediatricAdmission) {
      assert.deepEqual(clinicalCase(G.generate(7, seed, cases)),
        clinicalCase(G.generateVersion(7, seed, n7PresentationsVersion, cases)));
    }
  }

  for (const seed of [5807, 7413]) {
    const previous = E.create(G.generateVersion(7, seed, n7PresentationsVersion));
    const current = E.create(G.generate(7, seed));
    assert.equal(current.airwayResistance, previous.airwayResistance);
    for (const bed of [previous, current]) {
      for (let elapsed = 0; elapsed < 12 * 60 && !E.isArrest(bed); elapsed += 2) {
        E.tick(bed, 2);
        G.step(bed, 2, E);
      }
    }
    assert.ok((current.arrestStartedAt ?? Infinity) >= (previous.arrestStartedAt ?? Infinity),
      `N7 一级种子 ${seed} 的骤停不可提前`);
  }

  const codeV21 = 'HX2-eyJ2IjoyLCJjIjoiZ2VuIiwicyI6MTA1LCJnIjoyMSwiZCI6NywicCI6eyJuIjoi5qKB5rSLIiwieCI6IueUtyIsImEiOjE0LCJ3Ijo0MSwiaCI6MTU5fX0-64n6';
  const previousBed = SHARE.rebuild(SHARE.parse(codeV21).data, E);
  assert.equal(previousBed.cas.genVersion, n7PresentationsVersion);
  assert.deepEqual(previousBed.cas.cases, ['hypogly', 'influenza']);
  assert.equal(previousBed.cas.init.infection, 0.38);
  assert.equal(SHARE.make(previousBed), codeV21);

  const currentBed = E.create(G.generate(7, previousBed.seed));
  assert.ok(currentBed.infection > previousBed.infection);
  const parsed = SHARE.parse(SHARE.make(currentBed));
  assert.equal(parsed.data.g, 22);
  const rebuilt = SHARE.rebuild(parsed.data, E);
  assert.deepEqual(rebuilt.cas.init, currentBed.cas.init);
  assert.deepEqual(E.snapshot(rebuilt), E.snapshot(currentBed));
}

{
  const spec = G.generate(7, 19, ['bacterialMeningitis']);
  const testAdjunct = (before, antibiotics, after) => {
    const S = E.create(spec);
    if (before) assert.equal(E.give(S, 'dexamethasone', 10, '静推'), 10);
    if (antibiotics) assert.equal(E.give(S, 'ceftriaxone', 2, '静滴'), 2);
    S.t = 60;
    if (after) assert.equal(E.give(S, 'dexamethasone', 10, '静推'), 10);
    S.t = 43 * 60;
    const burden = S.infection;
    G.step(S, 1, E);
    assert.equal(S.infection, burden);
    return S.modBase.gcs;
  };
  assert.equal(testAdjunct(true, true, false), -1);
  assert.equal(testAdjunct(true, false, false), -2);
  assert.equal(testAdjunct(false, true, true), -2);
}

for (const module of G.MODULES) {
  for (const seed of [1, 42, 170, 457]) {
    let previousCount = Infinity;
    for (let difficulty = G.minimumDifficulty(module); difficulty <= 7; difficulty++) {
      const spec = G.generate(difficulty, seed, [module.id]);
      if (difficulty === 7) assert.deepEqual(clinicalCase(spec),
        clinicalCase(G.generateVersion(difficulty, seed, n7PresentationsVersion, [module.id])));
      const S = E.create(spec);
      const chart = I.view(S);
      assert.equal(chart.difficulty, difficulty);
      assert.equal(chart.chief.section, 'chief');
      assert.ok(chart.chief.text && !chart.chief.text.includes('；'), module.id);
      assert.ok(chart.chief.source !== 'patient' || S.gcs >= 13, module.id);
      assert.ok(chart.known.length <= previousCount, `${module.id}, level ${difficulty}`);
      previousCount = chart.known.length;
      if (difficulty >= 6) {
        assert.equal(chart.known.length, 0);
        const known = discover(S, chart);
        assert.ok(known.length > 0, `${module.id} must have a source for more information`);
        assert.equal(known.length, new Set(known.map(fact => fact.id)).size);
      }
    }
  }
}

for (const seed of [...Array.from({ length: 64 }, (_, index) => index + 1), 915]) {
  const fifth = G.generate(5, seed);
  const sixth = G.generate(6, seed);
  assert.equal(sixth.init.diff, 6);
  assert.equal(sixth.diff, 6);
  assert.deepEqual(sixth.init, { ...fifth.init, diff: 6 });
  assert.deepEqual(sixth.cases, fifth.cases);
  assert.deepEqual(sixth.patient, fifth.patient);
  assert.deepEqual(sixth.traits, fifth.traits);
  assert.equal(sixth.bloodType, fifth.bloodType);
  const s5 = E.create(fifth);
  const s6 = E.create(sixth);
  assert.deepEqual(I.view(s5).sources, I.view(s6).sources);
  assert.deepEqual(I.view(s5).chief, I.view(s6).chief);
  assert.ok(!I.view(s6).known.length);
  assert.ok(discover(s6, I.view(s6)).length);
}

for (const seed of [0, 1, 3]) {
  const old = E.create(G.generateVersion(6, seed, 9));
  const seventh = E.create(G.generateVersion(7, seed, 10));
  const sixth = E.create(G.generate(6, seed));
  assert.deepEqual(I.view(seventh), { ...I.view(old), difficulty: 7 });
  assert.equal(E.procedureRisk(seventh, 0.1), E.procedureRisk(old, 0.1));
  assert.ok(E.procedureRisk(sixth, 0.1) >= 0.1);
  for (let t = 0; t < 60; t += 2) {
    for (const state of [old, seventh]) {
      E.tick(state, 2);
      G.step(state, 2, E);
    }
  }
  assert.deepEqual(E.snapshot(seventh), E.snapshot(old));
}

for (const id of ['hyperkalemia', 'dka', 'bleed', 'sepsis', 'opioid']) {
  const S = E.create(id);
  I.init(S, 6);
  const chart = I.view(S);
  assert.ok(chart.chief.text);
  assert.equal(chart.known.length, 0);
  assert.ok(discover(S, chart).length, id);
}

const hypoglycemia = E.create(G.generate(6, 42, ['hypogly']));
assert.match(I.ask(hypoglycemia, 'family', 'present').evidence[0].text, /大汗.*反应变差/);
assert.match(I.ask(hypoglycemia, 'family', 'medications').evidence[0].text, /注射胰岛素后未进食/);

const pesticide = E.create(G.generate(6, 42, ['organophosphate']));
assert.match(I.ask(pesticide, 'witness', 'medications').evidence[0].text, /喷洒农药/);
assert.match(I.ask(pesticide, 'witness', 'present').evidence[0].text, /两小时后.*流涎/);
assert.match(I.ask(pesticide, 'ems', 'prehospital').evidence[0].text, /瞳孔/);

const fire = E.create(G.generateVersion(6, 42, pediatricVersion, ['burn', 'co', 'heatstroke']));
const fireExposure = I.ask(fire, 'witness', 'medications').evidence.map(item => item.text).join('');
assert.match(fireExposure, /火场.*烟气/);
assert.match(fireExposure, /火场.*高温/);
assert.doesNotMatch(fireExposure, /燃气热水器|四小时/);

const ingestion = E.create(G.generateVersion(7, 42, 12, ['tca', 'apap']));
assert.equal(I.view(ingestion).chief.source, 'ems');
ingestion.gcs = 15;
const ingested = I.ask(ingestion, 'patient', 'medications').evidence;
assert.equal(ingested.length, 1);
assert.match(ingested[0].text, /对乙酰氨基酚和阿米替林/);
assert.equal(ingested[0].minutesBefore, 240);
const afterIngestion = I.ask(ingestion, 'patient', 'present').evidence;
assert.ok(afterIngestion.some(item => item.text.includes('口干')));
assert.ok(afterIngestion.every(item => item.minutesBefore === null));

const mixed = E.create(G.generateVersion(6, 42, pediatricVersion, ['asthma', 'opioid', 'aki']));
assert.match(I.view(mixed).chief.text, /呼之不应/);
const mixedHandoff = I.ask(mixed, 'ems', 'prehospital').evidence.map(item => item.text).join('');
assert.match(mixedHandoff, /喘鸣/);
assert.match(mixedHandoff, /水肿/);
assert.doesNotMatch(mixedHandoff, /患者说话断续/);

const trauma = E.create(G.generate(6, 42, ['tamponade', 'tbi']));
const traumaScene = I.ask(trauma, 'witness', 'present').evidence;
assert.equal(traumaScene.find(item => item.text.includes('交通事故')).minutesBefore, null);
assert.ok(traumaScene.some(item => item.text.includes('一小时后')));

const legacyExposureCase = G.generate(6, 42, ['organophosphate']);
const exposureText = '到院前喷洒农药，约两小时后出现大汗、流涎和呕吐。';
legacyExposureCase.admission.history = [{ moduleId: 'organophosphate', minutesBefore: null, source: '现场人员转述', text: exposureText }];
const legacyExposure = E.create(legacyExposureCase);
assert.match(I.ask(legacyExposure, 'witness', 'medications').evidence[0].text, /喷洒农药/);

const persisted = E.create(G.generate(6, 42, ['organophosphate']));
const { chief, contacts } = I.init(persisted);
persisted.intake = JSON.parse(JSON.stringify({ version: 1, difficulty: '6', chief, contacts,
  known: [{ id: 'intake-1p67tvx', section: 'present', text: exposureText, source: 'witness',
    sourceLabel: '现场目击者', minutesBefore: null, obtainedAt: 127 }],
}));
for (const topic of ['present', 'medications']) {
  const result = I.ask(persisted, 'witness', topic);
  assert.equal(result.status, 'known');
  assert.equal(result.evidence[0].source, 'witness');
  assert.equal(result.evidence[0].obtainedAt, 127);
}
assert.equal(I.view(persisted).known.length, 2);
assert.equal(I.view(persisted).difficulty, 6);
assert.equal(I.ask(persisted, 'witness', 'typo').status, 'unavailable');
assert.equal(I.view(persisted).inquiries.length, 0);

const savedSeizure = E.create(G.generate(6, 42, ['seizure']));
const seizureIntake = I.init(savedSeizure);
savedSeizure.intake = { ...seizureIntake, version: 1, contacts: { ...seizureIntake.contacts, witness: false },
  chief: { ...seizureIntake.chief, source: 'ems', sourceLabel: '急救交接' },
  known: [{ id: 'intake-1', section: 'prehospital', text: '开始持续抽搐，伴牙关紧闭和发绀。',
    source: 'ems', sourceLabel: '急救交接', minutesBefore: 20, obtainedAt: 11 }],
};
assert.equal(I.view(savedSeizure).sources.find(item => item.id === 'witness').available, false);
assert.equal(I.ask(savedSeizure, 'ems', 'prehospital').status, 'known');
assert.ok(I.view(savedSeizure).known.every(item => item.source === 'ems' && item.obtainedAt === 11));

// An unresponsive patient without family cannot supply subjective symptoms.
const noFamily = Array.from({ length: 64 }, (_, i) => E.create(G.generate(6, i + 1, ['pancreatitis'])))
  .find(S => S.gcs < 13 && !I.view(S).sources.find(source => source.id === 'family').available);
assert.equal(I.view(noFamily).chief.source, 'ems');
assert.equal(I.view(noFamily).chief.minutesBefore, null);
assert.match(I.view(noFamily).chief.text, /无法自述/);
assert.doesNotMatch(I.view(noFamily).chief.text, /疼痛|剧痛|8 小时/);
assert.equal(I.ask(noFamily, 'patient', 'present').status, 'unavailable');
assert.equal(I.ask(noFamily, 'ems', 'present').status, 'unknown');
assert.equal(I.ask(noFamily, 'ems', 'prehospital').status, 'learned');

// Initial and current speaking ability are independent.
const intubated = E.create(G.generate(6, 42, ['highK']));
intubated.admissionVitals = { gcs: 15, vent: 1, rhythm: 'sinus' };
intubated.vent = 1;
assert.notEqual(I.view(intubated).chief.source, 'patient');
assert.equal(I.ask(intubated, 'patient', 'present').status, 'unavailable');
intubated.vent = 0;
assert.equal(I.ask(intubated, 'patient', 'present').status, 'learned');
const arrested = E.create(G.generate(6, 42, ['highK']));
arrested.rhythm = 'vf';
assert.notEqual(I.view(arrested).chief.source, 'patient');
assert.equal(I.ask(arrested, 'patient', 'present').status, 'unavailable');

// Inquiry evidence keeps its original source and timestamp after reloading.
const unconscious = E.create('opioid');
// This scenario needs a patient who recalls and discloses the medication.
unconscious.seed = 42;
I.init(unconscious, 6);
assert.equal(I.view(unconscious).chief.source, 'ems');
assert.equal(I.ask(unconscious, 'patient', 'medications').status, 'unavailable');
const handoff = I.ask(unconscious, 'ems', 'medications').evidence[0];
assert.equal(handoff.source, 'ems');
unconscious.gcs = 15;
unconscious.t = 123;
const recollection = I.ask(unconscious, 'patient', 'medications').evidence[0];
assert.equal(recollection.source, 'patient');
assert.equal(recollection.obtainedAt, 123);
const reloaded = Object.assign(E.create('opioid'), { intake: JSON.parse(JSON.stringify(unconscious.intake)), t: 200, gcs: 15 });
assert.deepEqual(I.view(reloaded).known, [handoff, recollection]);
assert.equal(I.view(reloaded).difficulty, 6);
assert.deepEqual(I.ask(reloaded, 'patient', 'medications').evidence, [recollection]);

const legacy = E.create('hyperkalemia');
legacy.t = 600;
legacy.gcs = 7;
assert.equal(I.view(legacy).difficulty, 1);
assert.equal(I.ask(legacy, 'patient', 'present').status, 'unavailable');
assert.ok(I.view(legacy).known.some(fact => fact.section === 'history' && fact.text === '慢性肾病 3 期'));
assert.equal(I.ask(legacy, 'ems', 'allergies').evidence.length, 0);

for (const seed of [42, 43]) {
  const incoming = G.generate(2, seed, ['fallTrauma']);
  const old = G.generateVersion(2, seed, 6, ['fallTrauma']);
  const side = incoming.prehospitalAccess.side === 'left' ? '左' : '右';
  assert.equal(incoming.prehospitalAccess.type, 'piv');
  assert.ok(incoming.admission.history.some(entry => entry.source === '院前交接' &&
    entry.text.includes(side + '前臂外周静脉留置针在位')));
  assert.equal(old.prehospitalAccess, undefined);
  assert.equal(old.patient.name, incoming.patient.name);
}
{
  const codeV18 = 'HX2-eyJ2IjoyLCJjIjoiZ2VuIiwicyI6MTE2LCJnIjoxOCwiZCI6NywicCI6eyJuIjoi546L5YWwIiwieCI6IuWlsyIsImEiOjQwLCJ3Ijo3NSwiaCI6MTY0fX0-56n0';
  const previous = SHARE.rebuild(SHARE.parse(codeV18).data, E);
  const current = G.generateVersion(7, 116, 19);
  const isRecentDrink = fact => fact.kind === 'recentAlcoholExposure';
  const { alcoholExposure, ...clinical } = current;
  assert.deepEqual(alcoholExposure, { grams: 30, minutesBeforeArrival: 60 });
  assert.equal(current.admission.history.filter(isRecentDrink).length, 1);
  assert.deepEqual(clinicalCase({ ...clinical, admission: { ...current.admission,
    history: current.admission.history.filter(fact => !isRecentDrink(fact)),
  } }), clinicalCase(previous.cas));
  assert.equal(SHARE.make(previous), codeV18);
  assert.equal(previous.cas.alcoholExposure, undefined);
  assert.ok(!discover(previous, I.view(previous)).some(isRecentDrink));

  const bed = E.create(current);
  const chart = I.view(bed);
  assert.ok(!chart.known.some(isRecentDrink));
  assert.doesNotMatch(JSON.stringify(chart), /葡萄酒/);
  assert.ok(!I.ask(bed, 'family', 'personal').evidence.some(isRecentDrink));
  const asked = I.ask(bed, 'patient', 'medications').evidence.find(isRecentDrink);
  assert.equal(asked.source, 'patient');
  assert.equal(asked.minutesBefore, alcoholExposure.minutesBeforeArrival);
  assert.match(asked.text, /葡萄酒/);
  assert.deepEqual(I.view(bed).known.filter(isRecentDrink), [asked]);
  assert.deepEqual(I.ask(bed, 'family', 'medications').evidence.filter(isRecentDrink), [asked]);

  const shared = SHARE.rebuild(SHARE.parse(SHARE.make(bed)).data, E);
  assert.deepEqual(shared.cas.alcoholExposure, alcoholExposure);
  assert.deepEqual(shared.cas.admission, current.admission);
  assert.ok(!I.view(shared).known.some(isRecentDrink));
  assert.deepEqual(I.ask(shared, 'patient', 'medications').evidence.find(isRecentDrink), asked);

  const lowDifficulty = E.create(G.generate(1, 116));
  assert.ok(I.view(lowDifficulty).known.some(isRecentDrink));
  const dependent = E.create(G.generate(6, 51));
  assert.equal(I.ask(dependent, 'patient', 'medications').status, 'unavailable');
  assert.ok(!I.view(dependent).known.some(isRecentDrink));
  const witnessed = I.ask(dependent, 'family', 'medications').evidence.find(isRecentDrink);
  assert.equal(witnessed.source, 'family');
  assert.equal(witnessed.minutesBefore, dependent.cas.alcoholExposure.minutesBeforeArrival);

  const backgroundOnly = G.generate(1, 116, ['skinAbscess']);
  backgroundOnly.admission.background.push('平时偶尔饮酒。');
  const backgroundBed = E.create(backgroundOnly);
  const background = I.ask(backgroundBed, 'patient', 'personal').evidence.find(fact => /偶尔饮酒/.test(fact.text));
  assert.equal(background.minutesBefore, null);
  assert.equal(background.kind, undefined);
  assert.equal(backgroundBed.cas.alcoholExposure, undefined);
}
{
  const seed = 3;
  const S = E.create(G.generate(7, seed));
  I.init(S, 7);
  const admissionCode = SHARE.make(S);
  assert.match(admissionCode, /^HX2-/);
  assert.ok(admissionCode.length < 150);
  const { name: n, sex: x, age: a, weight: w, height: h } = S.patient;
  assert.deepEqual(SHARE.parse(admissionCode), {
    ok: true, data: { v: 2, c: 'gen', s: seed, g: G.VERSION, d: 7, p: { n, x, a, w, h } },
  });
  for (const count of [0, 5, 80, 120, 200]) {
    S.t = count * 60;
    const doses = Math.floor(count / 2);
    S.given = Array.from({ length: doses }, (_, i) => ({ t: i * 60, id: 'insulin', d: 2, unit: 'U', infusionMinutes: 60 }));
    S.log = Array.from({ length: count - doses }, (_, i) => ['00:00', '操作 静脉通路', '', i * 60]);
    assert.equal(SHARE.make(S), admissionCode, `${count} 条操作后会诊码一致`);
  }
  S.finalScore = 23;
  E.endCase(S, 'death', '测试结局');
  assert.equal(SHARE.make(S), admissionCode);
  const wrapped = admissionCode.match(/.{1,30}/g).join('\n');
  const restarted = SHARE.rebuild(SHARE.parse(wrapped).data, E);
  I.init(restarted, 7);
  assert.deepEqual(restarted.patient, S.patient);
  assert.deepEqual(restarted.cas.cases, S.cas.cases);
  assert.deepEqual([restarted.t, restarted.seed, restarted.intake.difficulty, restarted.running, restarted.death], [0, seed, 7, true, null]);
  assert.deepEqual([restarted.given.length, restarted.log.length, restarted.intake.known.length], [0, 0, 0]);
  for (const code of [admissionCode, wrapped, admissionCode.slice(0, -2) + '\n' + admissionCode.slice(-2)]) {
    assert.deepEqual(SHARE.parse('Case to review:\n' + code + '\nPlease review.'), SHARE.parse(admissionCode));
  }
  assert.match(SHARE.parse(admissionCode.slice(0, -1)).err, /截断/);
  assert.match(SHARE.parse(admissionCode.slice(0, -1) + ' Thanks').err, /截断/);
  assert.match(SHARE.parse('HX2-').err, /不完整/);
}
{
  const code = 'HX2-eyJ2IjoyLCJjIjoiZ2VuIiwicyI6NzAxMjQ2Nzc5LCJnIjoxMSwiZCI6MywicCI6eyJuIjoi5a6L5by6IiwieCI6IueUtyIsImEiOjcxLCJ3Ijo2MSwiaCI6MTcwfX0-awk9';
  const parsed = SHARE.parse('转诊病例：\n' + code.match(/.{1,17}/g).join('\n') + '。');
  assert.ok(parsed.ok);
  const original = SHARE.rebuild(parsed.data, E);
  const exported = SHARE.make(original);
  const compatible = SHARE.parse(exported).data;
  assert.equal(compatible.g, 10);
  const rebuilt = SHARE.rebuild(compatible, E);
  assert.deepEqual(rebuilt.patient, original.patient);
  assert.deepEqual(rebuilt.cas.cases, ['liverFailure', 'trauma']);
  assert.deepEqual(rebuilt.cas.cases, original.cas.cases);
  assert.equal(SHARE.make(rebuilt), exported);
  assert.equal(SHARE.parse(code + '\n' + exported).ok, false);
}
{
  const oldCode = 'HX2-eyJ2IjoyLCJjIjoiZ2VuIiwicyI6MzA1MjksImciOjExLCJkIjo3LCJwIjp7Im4iOiLlvKDmtakiLCJ4Ijoi55S3IiwiYSI6MzksInciOjg2LCJoIjoxNzl9fQ-z78m';
  const { data } = SHARE.parse(oldCode);
  for (const [version, difficulty, savedDifficulty, visible] of [[11, 7, '7', false], [12, 7, ' 7 ', true], [12, 6, '6', false]]) {
    const admission = { ...data, g: version, d: difficulty };
    const original = SHARE.rebuild(admission, E);
    const saved = JSON.parse(JSON.stringify({ intake: { ...I.init(original), difficulty: savedDifficulty } }));
    const restored = Object.assign(SHARE.rebuild(admission, E), saved);
    assert.equal(I.view(restored).difficulty, difficulty);
    assert.equal(E.TESTS.biliary_us.visible(restored), visible);
    assert.equal(E.ACTIONS.ercp.visible(restored), visible);
    assert.equal(SHARE.make(restored), version === 11 ? oldCode : SHARE.make(original));
  }
  const malformed = SHARE.rebuild({ ...data, g: 12 }, E);
  I.init(malformed).difficulty = '7.5';
  assert.equal(I.view(malformed).difficulty, '7.5');
  assert.equal(E.TESTS.biliary_us.visible(malformed), false);
}
console.log('入院问诊与会诊码回归通过');
