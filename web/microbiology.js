(function (root) {
'use strict';

// 游戏内分别建模药敏、给药途径及病灶覆盖。速率和相对效力均为模拟参数。
// 参考 IDSA AMR（尿路感染）、ATS/IDSA CAP、IDSA SSTI、NICE NG240 与 CDC 流感抗病毒指南。
// 头孢哌酮抗菌谱与适应症参考 CEFOBID 美国说明书（Pfizer）。
const ORGANISMS = {
  ecoli: {
    name: '大肠埃希菌', gram: '革兰阴性杆菌',
    susceptible: ['nitrofurantoin', 'cephalexin', 'cefazolin', 'ceftriaxone', 'cefoperazone', 'levofloxacin', 'co_trimoxazole', 'piperacillin', 'meropenem'],
    resistant: ['amoxicillin', 'ampicillin'],
  },
  klebsiella: {
    name: '肺炎克雷伯菌', gram: '革兰阴性杆菌',
    susceptible: ['cefazolin', 'ceftriaxone', 'cefoperazone', 'levofloxacin', 'co_trimoxazole', 'piperacillin', 'meropenem'],
    resistant: ['amoxicillin', 'ampicillin'],
  },
  proteus: {
    name: '奇异变形杆菌', gram: '革兰阴性杆菌',
    susceptible: ['cephalexin', 'cefazolin', 'ceftriaxone', 'cefoperazone', 'levofloxacin', 'co_trimoxazole', 'piperacillin', 'meropenem'],
    resistant: ['nitrofurantoin'],
  },
  saprophyticus: {
    name: '腐生葡萄球菌', gram: '革兰阳性球菌',
    susceptible: ['nitrofurantoin', 'cephalexin', 'cefazolin', 'levofloxacin', 'vancomycin'],
  },
  pneumococcus: {
    name: '肺炎链球菌', gram: '革兰阳性双球菌',
    susceptible: ['amoxicillin', 'ampicillin', 'ceftriaxone', 'cefoperazone', 'azithromycin', 'levofloxacin', 'piperacillin', 'meropenem', 'vancomycin', 'chloramphenicol'],
  },
  haemophilus: {
    name: '流感嗜血杆菌', gram: '革兰阴性球杆菌',
    susceptible: ['amoxicillin', 'ampicillin', 'ceftriaxone', 'cefoperazone', 'azithromycin', 'levofloxacin', 'piperacillin', 'meropenem'],
  },
  groupAStrep: {
    name: '化脓性链球菌', gram: '革兰阳性链状球菌',
    susceptible: ['amoxicillin', 'ampicillin', 'cephalexin', 'cefazolin', 'ceftriaxone', 'cefoperazone', 'azithromycin', 'piperacillin', 'meropenem', 'vancomycin'],
  },
  aureus: {
    name: '金黄色葡萄球菌', gram: '革兰阳性成簇球菌',
    susceptible: ['cephalexin', 'cefazolin', 'ceftriaxone', 'cefoperazone', 'piperacillin', 'meropenem', 'vancomycin'],
    resistant: ['amoxicillin', 'ampicillin'],
  },
  meningococcus: {
    name: '脑膜炎奈瑟菌', gram: '革兰阴性双球菌',
    susceptible: ['ampicillin', 'ceftriaxone', 'meropenem', 'chloramphenicol'],
  },
  listeria: {
    name: '单核细胞增生李斯特菌', gram: '革兰阳性杆菌',
    susceptible: ['amoxicillin', 'ampicillin', 'meropenem', 'co_trimoxazole'],
    resistant: ['ceftriaxone', 'cefoperazone'],
  },
  influenzaA: { name: '甲型流感病毒', susceptible: ['oseltamivir'], kind: 'virus' },
  influenzaB: { name: '乙型流感病毒', susceptible: ['oseltamivir'], kind: 'virus' },
};

const SITES = {
  bladder: { name: '膀胱', systemic: 0.15, fever: 0.30, limit: 0.42, growth: 0.0018, recoveryBelow: 0.13 },
  kidney: { name: '肾盂及肾实质', systemic: 0.55, fever: 1.40, limit: 0.86, growth: 0.0020, recoveryBelow: 0.17 },
  lung: { name: '肺实质', systemic: 0.60, fever: 1.30, limit: 0.89, growth: 0.0020, recoveryBelow: 0.18 },
  skin: { name: '皮肤及皮下组织', systemic: 0.20, fever: 0.95, limit: 0.48, growth: 0.0016, recoveryBelow: 0.14 },
  abscess: { name: '皮下脓腔', systemic: 0.24, fever: 0.65, limit: 0.62, growth: 0.0018, recoveryBelow: 0.14 },
  respiratory: { name: '呼吸道', systemic: 0.34, fever: 1.75, limit: 0.60, growth: 0.0014, recoveryBelow: 0.20 },
  meninges: { name: '脑膜及脑脊液', systemic: 0.78, fever: 1.35, limit: 1, growth: 0.0038, recoveryBelow: 0.18 },
};

const URINARY_ORGANISMS = ['ecoli', 'ecoli', 'ecoli', 'klebsiella', 'proteus'];
const PULMONARY_ORGANISMS = ['pneumococcus', 'pneumococcus', 'pneumococcus', 'haemophilus'];
const CASES = {
  sepsis: { site: 'lung', organisms: PULMONARY_ORGANISMS, specimens: ['blood_culture', 'sputum_culture'],
    empiric: ['ceftriaxone', 'piperacillin'], preferred: ['ceftriaxone', 'piperacillin', 'levofloxacin', 'meropenem', 'vancomycin', 'cefoperazone'],
    systemic: 1, fever: 1, limit: 1, growth: 0.0060 },
  obstructivePyelonephritis: { site: 'kidney', organisms: URINARY_ORGANISMS, specimens: ['blood_culture', 'urine_culture'],
    empiric: ['ceftriaxone', 'piperacillin'], preferred: ['ceftriaxone', 'piperacillin', 'levofloxacin', 'co_trimoxazole', 'meropenem', 'cefoperazone'],
    sourceControl: 'urinary_decompression', systemic: 0.95, limit: 1, growth: 0.0045 },
  bacterialMeningitis: { site: 'meninges', organisms: ['pneumococcus', 'pneumococcus', 'meningococcus'],
    specimens: ['blood_culture', 'csf_culture'], empiric: ['ceftriaxone', 'vancomycin'] },
  pyelonephritis: { site: 'kidney', organisms: URINARY_ORGANISMS, specimens: ['urine_culture', 'blood_culture'], empiric: ['ceftriaxone'] },
  communityPneumonia: { site: 'lung', organisms: PULMONARY_ORGANISMS, specimens: ['sputum_culture', 'blood_culture'],
    empiric: ['ceftriaxone', 'azithromycin', 'levofloxacin'] },
  skinAbscess: { site: 'abscess', organisms: ['aureus'], specimens: ['pus_culture'],
    empiric: ['cefazolin', 'vancomycin'], sourceControl: 'abscess_drainage' },
  cystitis: { site: 'bladder', organisms: ['ecoli', 'ecoli', 'ecoli', 'saprophyticus'], specimens: ['urine_culture'],
    empiric: ['nitrofurantoin', 'cephalexin'] },
  cellulitis: { site: 'skin', organisms: ['groupAStrep', 'groupAStrep', 'groupAStrep', 'aureus'], specimens: [],
    empiric: ['cephalexin', 'cefazolin'] },
  influenza: { site: 'respiratory', organisms: ['influenzaA', 'influenzaA', 'influenzaB'], specimens: ['influenza_pcr'],
    empiric: ['oseltamivir'] },
  afInfection: { site: 'lung', organisms: PULMONARY_ORGANISMS, specimens: ['sputum_culture', 'blood_culture'],
    empiric: ['ceftriaxone', 'azithromycin', 'levofloxacin'] },
};

const IV = '静滴';
const ORAL = '口服';
const IM = '肌注';
const REACH = {
  nitrofurantoin: { [ORAL]: { bladder: 1 } },
  amoxicillin: { [ORAL]: { lung: 0.90, skin: 0.85 } },
  ampicillin: { [IV]: { skin: 0.9, lung: 0.9, meninges: 1 } },
  cephalexin: { [ORAL]: { bladder: 0.95, skin: 1, abscess: 0.85 } },
  cefazolin: { [IV]: { bladder: 0.85, kidney: 0.75, skin: 1, abscess: 1 } },
  ceftriaxone: {
    [IV]: { bladder: 0.85, kidney: 1, lung: 1, skin: 0.75, abscess: 0.70, meninges: 1 },
    [IM]: { bladder: 0.60, kidney: 0.50, lung: 0.50, skin: 0.55, abscess: 0.50 },
  },
  cefoperazone: {
    [IV]: { bladder: 0.9, kidney: 0.9, lung: 0.95, skin: 0.8, abscess: 0.70 },
    [IM]: { bladder: 0.65, kidney: 0.55, lung: 0.55, skin: 0.60, abscess: 0.50 },
  },
  azithromycin: { [ORAL]: { lung: 0.80 }, [IV]: { lung: 0.95 } },
  levofloxacin: { [IV]: { bladder: 0.85, kidney: 1, lung: 1 }, [ORAL]: { bladder: 0.85, kidney: 0.90, lung: 0.95 } },
  piperacillin: { [IV]: { bladder: 0.85, kidney: 1, lung: 1, skin: 0.85, abscess: 0.85 } },
  meropenem: { [IV]: { bladder: 0.85, kidney: 1, lung: 1, skin: 0.85, abscess: 0.85, meninges: 0.95 } },
  vancomycin: { [IV]: { lung: 0.70, skin: 0.95, abscess: 1, meninges: 0.70 } },
  chloramphenicol: { [IV]: { meninges: 1 } },
  co_trimoxazole: { [IV]: { bladder: 0.9, kidney: 1, meninges: 1 } },
  oseltamivir: { [ORAL]: { respiratory: 1 } },
};
const OTHER_ANTI_INFECTIVES = new Set([
  'acyclovir', 'ganciclovir', 'ribavirin', 'entecavir', 'nirmatrelvir',
  'fluconazole', 'voriconazole', 'caspofungin', 'amphotericin_b',
]);
const PREFERRED_OPTIONS = {
  bladder: ['nitrofurantoin', 'cephalexin', 'cefazolin', 'co_trimoxazole', 'levofloxacin', 'ceftriaxone', 'piperacillin', 'meropenem', 'cefoperazone'],
  kidney: ['ceftriaxone', 'levofloxacin', 'co_trimoxazole', 'cefazolin', 'piperacillin', 'meropenem', 'cefoperazone'],
  lung: ['amoxicillin', 'ceftriaxone', 'azithromycin', 'levofloxacin', 'ampicillin', 'piperacillin', 'meropenem', 'vancomycin', 'cefoperazone'],
  skin: ['amoxicillin', 'cephalexin', 'cefazolin', 'vancomycin'],
  abscess: ['cefazolin', 'cephalexin', 'vancomycin'],
  respiratory: ['oseltamivir'],
  meninges: ['ceftriaxone', 'ampicillin', 'vancomycin', 'meropenem', 'chloramphenicol', 'co_trimoxazole'],
};
const SOURCE_CONTROL = {
  abscess_drainage: { multiplier: 0.40, floor: 0.27, relief: 0.19 },
  urinary_decompression: { multiplier: 0.35, floor: 0.42, relief: 0.13 },
};

function seededRoll(seed, key) {
  let hash = 2166136261;
  const input = `${seed ?? 0}:${key}`;
  for (let i = 0; i < input.length; i += 1) hash = Math.imul(hash ^ input.charCodeAt(i), 16777619);
  hash = Math.imul(hash ^ hash >>> 16, 0x7feb352d);
  hash = Math.imul(hash ^ hash >>> 15, 0x846ca68b);
  return ((hash ^ hash >>> 16) >>> 0) / 4294967296;
}

function baselineSusceptibility(organismId) {
  const { susceptible, resistant = [] } = ORGANISMS[organismId];
  return Object.fromEntries([...susceptible.map(id => [id, 'S']), ...resistant.map(id => [id, 'R'])]);
}

function susceptibilityFor(organismId, resistanceRisk, resistanceRoll) {
  const susceptibility = baselineSusceptibility(organismId);
  let resistant = [];
  if (resistanceRisk && resistanceRoll < 0.55) {
    if (organismId === 'ecoli' || organismId === 'klebsiella') {
      resistant = ['cephalexin', 'cefazolin', 'ceftriaxone', 'cefoperazone', 'piperacillin'];
      if (resistanceRoll < 0.26) resistant.push('levofloxacin');
    } else if (organismId === 'aureus') {
      resistant = ['cephalexin', 'cefazolin', 'ceftriaxone', 'cefoperazone', 'piperacillin', 'meropenem'];
    } else if (organismId === 'haemophilus') {
      resistant = ['amoxicillin', 'ampicillin'];
    } else if (organismId === 'pneumococcus') {
      resistant = ['azithromycin'];
    }
  }
  for (const id of resistant) if (Object.hasOwn(susceptibility, id)) susceptibility[id] = 'R';
  return susceptibility;
}

function caseFor({ caseId, tags = [], afTrigger }) {
  return Object.keys(CASES).find(key => key === caseId || tags.includes(key)) ??
    (afTrigger === 'infection' ? 'afInfection' : null);
}

function priorCare(id, seed, difficulty, genVersion) {
  if (!id || id === 'influenza' || id === 'bacterialMeningitis' || difficulty < 7 || genVersion < 18) return null;
  const roll = seededRoll(seed, `${id}:priorCare`);
  if (roll >= 0.40) return null;
  const weeks = 2 + Math.floor(seededRoll(seed, `${id}:priorCareTime`) * 5);
  const history = roll < 0.20 ? '因其他疾病在医院住过几天，住院期间用过静脉抗菌药，记不清药名。' :
    '曾在外院门诊用过几天抗菌药，记不清药名和疗程。';
  return { caseId: id, elapsedMinutes: weeks * 7 * 1440, source: '患者自述', text: `约 ${weeks} 周前${history}` };
}

function resistanceHistory(options = {}) {
  return priorCare(caseFor(options), options.seed, options.difficulty ?? 1, options.genVersion);
}

function createProfile(options = {}) {
  const { seed, difficulty = 1, age, genVersion } = options;
  const id = caseFor(options);
  if (!id) return null;
  const definition = CASES[id];
  const listeriaRisk = id === 'bacterialMeningitis' && difficulty >= 7 && age >= 60;
  const organismRoll = seededRoll(seed, `${id}:organism`);
  const organismId = listeriaRisk && organismRoll < 0.25 ? 'listeria' :
    definition.organisms[Math.floor(organismRoll * definition.organisms.length)];
  const organism = ORGANISMS[organismId];
  return {
    caseId: id, organismId, organismName: organism.name, kind: organism.kind ?? 'bacteria', gram: organism.gram ?? null,
    siteId: definition.site, siteName: SITES[definition.site].name,
    susceptibility: susceptibilityFor(organismId, priorCare(id, seed, difficulty, genVersion), seededRoll(seed, `${id}:susceptibility`)),
    specimens: [...definition.specimens], listeriaRisk, sourceControl: definition.sourceControl ?? null, controlledAt: null,
  };
}

function initialize(S) {
  if (S.microbiology) return S.microbiology;
  const profile = createProfile({
    caseId: S.cas?.id,
    tags: [...(S.tags ?? []), ...(S.cas?.tags ?? []), ...(S.cas?.cases ?? [])],
    afTrigger: S.afTrigger ?? S.cas?.init?.afTrigger,
    seed: S.seed ?? S.cas?.seed,
    difficulty: S.diff ?? S.cas?.diff ?? S.intake?.difficulty,
    age: S.patient?.age ?? S.cas?.age,
    genVersion: S.genVersion ?? S.cas?.genVersion,
  });
  if (profile) S.microbiology = profile;
  return profile;
}

function restoreSusceptibility(profile) {
  const susceptibility = profile?.susceptibility;
  if (!susceptibility || Object.hasOwn(susceptibility, 'cefoperazone') ||
      !Object.hasOwn(ORGANISMS, profile.organismId)) return;
  const organism = ORGANISMS[profile.organismId];
  if (organism.resistant?.includes('cefoperazone')) {
    susceptibility.cefoperazone = 'R';
  } else if (organism.susceptible.includes('cefoperazone')) {
    const cephalosporinResult = susceptibility.ceftriaxone;
    if (cephalosporinResult === 'S' || cephalosporinResult === 'R') {
      susceptibility.cefoperazone = cephalosporinResult;
    }
  }
}

function hasPendingSourceControl(S) {
  return Boolean(S.microbiology?.sourceControl && S.microbiology.controlledAt == null);
}

function completeSourceControl(S, id) {
  if (!hasPendingSourceControl(S) || S.microbiology.sourceControl !== id) return false;
  S.microbiology.controlledAt = S.t ?? 0;
  S.infection = Math.max(0, (S.infection ?? 0) - SOURCE_CONTROL[id].relief);
  return true;
}

function treatmentMultiplier(S, drugId, route) {
  const profile = S.microbiology;
  if (!profile) return 1;
  const routes = REACH[drugId];
  if (!routes) return OTHER_ANTI_INFECTIVES.has(drugId) ? 0 : 1;
  if (profile.susceptibility[drugId] !== 'S') return 0;
  const actualRoute = route ?? Object.keys(routes)[0];
  const reach = routes[actualRoute]?.[profile.siteId] ?? 0;
  return hasPendingSourceControl(S) ? reach * SOURCE_CONTROL[profile.sourceControl].multiplier : reach;
}

function suggestions(profile, stage = 'empiric') {
  if (!profile) return [];
  const definition = CASES[profile.caseId];
  if (stage === 'empiric') {
    return profile.listeriaRisk ? [...definition.empiric, 'ampicillin'] : [...definition.empiric];
  }
  const susceptibility = stage === 'susceptibility'
    ? profile.susceptibility : baselineSusceptibility(profile.organismId);
  const options = definition.preferred ?? PREFERRED_OPTIONS[profile.siteId];
  return options.filter(id => susceptibility[id] === 'S');
}

function systemicMultiplier(S) {
  const profile = S.microbiology;
  if (!profile) return 1;
  return CASES[profile.caseId].systemic ?? SITES[profile.siteId].systemic;
}

function feverMultiplier(S) {
  const profile = S.microbiology;
  if (!profile) return 1;
  return CASES[profile.caseId].fever ?? SITES[profile.siteId].fever;
}

function ongoingTreatment(S) {
  let strongest = 0;
  for (const order of S.pk ?? []) {
    if (!Object.hasOwn(REACH, order.id)) continue;
    const reach = treatmentMultiplier(S, order.id, order.route);
    if (reach === 0) continue;
    const age = ((S.t ?? 0) - order.t) / 60 - (order.onset ?? 0) * 0.35;
    if (age <= 0) continue;
    const ramp = order.infusionMinutes || 30;
    const deliveredAt = order.stoppedAt == null || !order.infusionMinutes ? ramp :
      Math.max(0, Math.min(ramp, (order.stoppedAt - order.t) / 60));
    const delivered = Math.min(age, deliveredAt) / ramp;
    const halfActivity = Math.max(60, Math.min(240, (order.dur ?? 240) * 0.6));
    const waning = 2 ** (-Math.max(0, age - deliveredAt) / halfActivity);
    const strength = reach * Math.min(1, delivered * (order.scale ?? 1)) * waning;
    strongest = Math.max(strongest, strength);
  }
  return strongest;
}

function progressInfection(S, dtMin) {
  const profile = S.microbiology;
  if (!profile) return false;
  if (!(dtMin > 0)) return true;
  const definition = CASES[profile.caseId];
  const site = SITES[profile.siteId];
  const current = S.infection ?? 0;
  const pending = hasPendingSourceControl(S);
  const floor = pending ? SOURCE_CONTROL[profile.sourceControl].floor : 0;
  const drainedAbscess = profile.sourceControl === 'abscess_drainage' && !pending;
  const resolvingInfluenza = profile.kind === 'virus' && (S.t ?? 0) >= 36 * 3600;
  if (!pending && (current < site.recoveryBelow || drainedAbscess || resolvingInfluenza)) {
    S.infection = Math.max(0, current - 0.0012 * dtMin);
  } else {
    const limit = definition.limit ?? site.limit;
    const growth = (definition.growth ?? site.growth) * Math.max(0.25, 2 - (S.immunity ?? 1));
    const increase = Math.max(0, limit - current) * (1 - Math.exp(-growth * dtMin));
    // 输注完成后，已给到的有效剂量仍会一段时间抑制病灶复燃。
    const pressure = ongoingTreatment(S);
    const change = increase * (1 - pressure) - 0.0014 * pressure * dtMin;
    S.infection = Math.max(floor, Math.min(1, current + change));
  }
  return true;
}

const API = { createProfile, initialize, restoreSusceptibility, resistanceHistory, treatmentMultiplier, suggestions, systemicMultiplier, feverMultiplier,
  hasPendingSourceControl, completeSourceControl, progressInfection };
if (typeof module !== 'undefined' && module.exports) module.exports = API;
root.MICROBIOLOGY = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
