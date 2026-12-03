/* 病原确定性、耐药、感染部位覆盖以及感染源控制。 */
'use strict';

const assert = require('node:assert/strict');
const substances = require('../prototype/substances');
const micro = require('../prototype/microbiology');
const generator = require('../prototype/generator');
const engine = require('../prototype/engine');
const traits = require('../prototype/traits');

const sites = {
  cystitis: ['bladder', ['urine_culture']],
  pyelonephritis: ['kidney', ['urine_culture', 'blood_culture']],
  communityPneumonia: ['lung', ['sputum_culture', 'blood_culture']],
  cellulitis: ['skin', []],
  skinAbscess: ['abscess', ['pus_culture']],
  influenza: ['respiratory', ['influenza_pcr']],
  obstructivePyelonephritis: ['kidney', ['blood_culture', 'urine_culture']],
  bacterialMeningitis: ['meninges', ['blood_culture', 'csf_culture']],
  sepsis: ['lung', ['blood_culture', 'sputum_culture']],
  afInfection: ['lung', ['sputum_culture', 'blood_culture']],
};

function encounter(caseId, seed, difficulty = 1, infection = 0.60) {
  const S = { t: 0, seed, diff: difficulty, cas: { id: 'gen', cases: [caseId], age: 67 }, infection };
  micro.initialize(S);
  return S;
}

for (const [caseId, [site, specimens]] of Object.entries(sites)) {
  for (const difficulty of [1, 5, 7]) {
    for (let seed = 0; seed < 128; seed += 1) {
      const S = encounter(caseId, seed, difficulty);
      const profile = S.microbiology;
      assert.equal(profile.siteId, site, caseId);
      assert.deepEqual(profile.specimens, specimens, caseId);
      assert.deepEqual(profile, encounter(caseId, seed, difficulty).microbiology, `${caseId} seed ${seed}`);
      assert.equal(micro.initialize(S), profile, '重复初始化保留同一表型');
      assert.equal(typeof profile.organismName, 'string');
      assert.equal(typeof profile.siteName, 'string');
      assert.equal(profile.kind === 'virus', caseId === 'influenza');
      if (profile.kind === 'bacteria') assert.match(profile.gram, /^革兰/);
      const available = ids => ids.some(id => substances.byId(id)?.routes.some(route => micro.treatmentMultiplier(S, id, route.r) > 0));
      assert.ok(available(micro.suggestions(profile, 'susceptibility')), `种子 ${seed} 的 ${caseId} 有可用药`);
      if (difficulty < 7) assert.ok(available(micro.suggestions(profile)), `低难度 ${caseId} 的经验选择有效`);
    }
  }
}

assert.equal(micro.initialize({ afTrigger: 'infection', tags: ['af'] }).caseId, 'afInfection');
assert.equal(micro.initialize({ afTrigger: 'alcohol', tags: ['af'] }), null);
assert.equal(micro.initialize({ tags: ['asthma'], infection: 0.25 }), null);
assert.equal(micro.treatmentMultiplier({ infection: 0.25 }, 'ceftriaxone', '静滴'), 1);
assert.equal(micro.progressInfection({ infection: 0.25 }, 60), false);

const seeds = Array.from({ length: 512 }, (_, seed) => seed);
const sharedEcoli = seeds.find(seed => ['cystitis', 'pyelonephritis'].every(id => encounter(id, seed).microbiology.organismId === 'ecoli'));
assert.ok(Number.isInteger(sharedEcoli), '可生成跨部位的大肠埃希菌病例');
const cystitis = encounter('cystitis', sharedEcoli, 1, 0.26);
const pyelonephritis = encounter('pyelonephritis', sharedEcoli, 1, 0.49);
assert.equal(cystitis.microbiology.susceptibility.nitrofurantoin, 'S');
assert.equal(pyelonephritis.microbiology.susceptibility.nitrofurantoin, 'S');
assert.equal(micro.treatmentMultiplier(cystitis, 'nitrofurantoin', '口服'), 1);
assert.equal(micro.treatmentMultiplier(pyelonephritis, 'nitrofurantoin', '口服'), 0);
assert.equal(micro.treatmentMultiplier(pyelonephritis, 'ceftriaxone', '静滴'), 1);
assert.equal(pyelonephritis.microbiology.susceptibility.cefoperazone, 'S');
assert.ok(micro.treatmentMultiplier(pyelonephritis, 'cefoperazone', '静滴') >
  micro.treatmentMultiplier(pyelonephritis, 'cefoperazone', '肌注'));
assert.equal(micro.treatmentMultiplier(pyelonephritis, 'cefoperazone', '口服'), 0);
assert.ok(micro.suggestions(pyelonephritis.microbiology, 'susceptibility').includes('cefoperazone'));
assert.ok(traits.severeBetaLactamAllergens.has('cefoperazone'));
assert.equal(substances.byId('cefoperazone').skinTest, undefined);
assert.ok(!micro.suggestions(pyelonephritis.microbiology, 'susceptibility').includes('nitrofurantoin'));
micro.progressInfection(cystitis, 12 * 60);
assert.ok(cystitis.infection < 0.42, '半天后膀胱炎仍保持局部负荷');
assert.ok(micro.systemicMultiplier(cystitis) < micro.systemicMultiplier(pyelonephritis));

const flu = encounter('influenza', 10);
for (const id of ['ceftriaxone', 'cefoperazone', 'meropenem', 'acyclovir', 'fluconazole']) {
  assert.equal(micro.treatmentMultiplier(flu, id), 0, `${id} 对流感的覆盖为零`);
}
assert.equal(micro.treatmentMultiplier(flu, 'oseltamivir', '口服'), 1);
assert.equal(micro.treatmentMultiplier(pyelonephritis, 'oseltamivir', '口服'), 0);

const resistantUrinarySeed = seeds.find(seed => encounter('pyelonephritis', seed, 7).microbiology.susceptibility.ceftriaxone === 'R');
assert.ok(Number.isInteger(resistantUrinarySeed));
const resistantUrinary = encounter('pyelonephritis', resistantUrinarySeed, 7);
const history = micro.resistanceHistory({ caseId: 'pyelonephritis', seed: resistantUrinarySeed, difficulty: 7, genVersion: 18 });
assert.match(history?.text ?? '', /抗菌药/);
assert.doesNotMatch(history.text, /耐药|药敏|大肠埃希菌/);
assert.equal(micro.resistanceHistory({ caseId: 'pyelonephritis', seed: resistantUrinarySeed, difficulty: 6, genVersion: 18 }), null);
assert.equal(micro.resistanceHistory({ caseId: 'pyelonephritis', seed: resistantUrinarySeed, difficulty: 7, genVersion: 17 }), null);
assert.ok(seeds.some(seed => encounter('pyelonephritis', seed, 7).microbiology.susceptibility.ceftriaxone === 'S' &&
  micro.resistanceHistory({ caseId: 'pyelonephritis', seed, difficulty: 7 })), '既往抗菌药史不揭晓本株耐药');
assert.equal(micro.treatmentMultiplier(resistantUrinary, 'ceftriaxone', '静滴'), 0);
assert.equal(resistantUrinary.microbiology.susceptibility.cefoperazone, 'R');
assert.equal(micro.treatmentMultiplier(resistantUrinary, 'cefoperazone', '静滴'), 0);
assert.ok(!micro.suggestions(resistantUrinary.microbiology, 'susceptibility').includes('cefoperazone'));
assert.equal(micro.treatmentMultiplier(resistantUrinary, 'meropenem', '静滴'), 1);
assert.ok(micro.suggestions(resistantUrinary.microbiology, 'identified').includes('ceftriaxone'));
assert.ok(!micro.suggestions(resistantUrinary.microbiology, 'susceptibility').includes('ceftriaxone'));
assert.equal(encounter('pyelonephritis', resistantUrinarySeed, 6).microbiology.susceptibility.ceftriaxone, 'S');

const listeriaSeed = seeds.find(seed => encounter('bacterialMeningitis', seed, 7).microbiology.organismId === 'listeria');
assert.ok(Number.isInteger(listeriaSeed));
const listeria = encounter('bacterialMeningitis', listeriaSeed, 7);
assert.ok(micro.suggestions(listeria.microbiology).includes('ampicillin'));
assert.equal(micro.treatmentMultiplier(listeria, 'ceftriaxone', '静滴'), 0);
assert.equal(micro.treatmentMultiplier(listeria, 'cefoperazone', '静滴'), 0);
assert.equal(micro.treatmentMultiplier(listeria, 'ampicillin', '静滴'), 1);
assert.equal(micro.treatmentMultiplier(listeria, 'amoxicillin', '口服'), 0);
const youngMeningitis = micro.createProfile({ caseId: 'bacterialMeningitis', seed: listeriaSeed, difficulty: 7, age: 38 });
assert.ok(!micro.suggestions(youngMeningitis).includes('ampicillin'));
assert.equal(micro.treatmentMultiplier({ microbiology: youngMeningitis }, 'ceftriaxone', '肌注'), 0);

for (const [S, expected] of [[pyelonephritis, 'S'], [resistantUrinary, 'R'], [listeria, 'R'], [flu, undefined]]) {
  const saved = JSON.parse(JSON.stringify(S.microbiology));
  delete saved.susceptibility.cefoperazone;
  micro.restoreSusceptibility(saved);
  assert.equal(saved.susceptibility.cefoperazone, expected);
  assert.deepEqual(saved, S.microbiology);
}
const recorded = { organismId: 'ecoli', susceptibility: { ceftriaxone: 'S', cefoperazone: 'R' } };
micro.restoreSusceptibility(recorded);
assert.equal(recorded.susceptibility.cefoperazone, 'R');

for (const [caseId, controlId, drug] of [
  ['skinAbscess', 'abscess_drainage', 'cefazolin'],
  ['obstructivePyelonephritis', 'urinary_decompression', 'ceftriaxone'],
]) {
  const S = encounter(caseId, 10);
  const pending = micro.treatmentMultiplier(S, drug, '静滴');
  assert.ok(pending > 0 && pending < 1);
  assert.equal(micro.completeSourceControl(S, 'incorrect'), false);
  S.infection = 0.01;
  micro.progressInfection(S, 1);
  const beforeControl = S.infection;
  assert.ok(beforeControl > 0.20, '待处理的感染源维持病灶负荷');
  assert.equal(micro.completeSourceControl(S, controlId), true);
  assert.equal(micro.completeSourceControl(S, controlId), false);
  assert.equal(micro.hasPendingSourceControl(S), false);
  assert.equal(micro.treatmentMultiplier(S, drug, '静滴'), 1);
  assert.ok(S.infection < beforeControl);
}

function afterInfusion(seed, stoppedAt) {
  const S = encounter('pyelonephritis', seed, 7);
  S.t = 90 * 60;
  S.pk = [{ id: 'ceftriaxone', route: '静滴', t: 0, infusionMinutes: 30, onset: 20, dur: 120, scale: 1, stoppedAt }];
  micro.progressInfection(S, 1);
  return S.infection;
}

const susceptibleSeed = seeds.find(seed => encounter('pyelonephritis', seed, 7).microbiology.susceptibility.ceftriaxone === 'S');
assert.ok(afterInfusion(susceptibleSeed) < afterInfusion(resistantUrinarySeed), '输注结束后有效覆盖仍抑制感染');
assert.equal(afterInfusion(susceptibleSeed, 0), afterInfusion(resistantUrinarySeed), '停止且未给入的药物不产生持续作用');

function advance(S, seconds) {
  while (seconds > 0 && S.running) {
    const step = Math.min(5, seconds);
    engine.tick(S, step);
    generator.step(S, step, engine);
    seconds -= step;
  }
}

function clinicalUrinary(caseId, drug, dose, route) {
  const S = engine.create(generator.generate(1, 32, [caseId]));
  assert.equal(S.microbiology.organismId, 'ecoli');
  if (route === '静滴' && !engine.accessState(S).available) {
    const access = engine.startAccess(S, 'piv');
    assert.ok(access.ok);
    advance(S, access.attempt.endsAt - S.t);
  }
  const result = engine.orderMedication(S, drug, dose, route);
  assert.ok(result.ok, result.reason);
  advance(S, 90 * 60);
  assert.ok(S.running);
  return S.infection;
}

assert.ok(clinicalUrinary('cystitis', 'nitrofurantoin', 100, '口服') < 0.10);
assert.ok(clinicalUrinary('pyelonephritis', 'nitrofurantoin', 100, '口服') > 0.40);
assert.ok(clinicalUrinary('pyelonephritis', 'ceftriaxone', 2, '静滴') < 0.18);
assert.ok(clinicalUrinary('pyelonephritis', 'cefoperazone', 2, '静滴') < 0.18);

console.log('微生物抗感染验证通过');
