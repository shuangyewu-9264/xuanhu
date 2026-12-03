/* ==========================================================================
 * 特殊体质（Traits）
 *  - 每个病人随机带 0–2 种体质，改变基线或对特定药物产生特殊反应
 *  - 让"同一种病、同一套药"因体质不同而有不同后果
 * ========================================================================== */
(function (root) {
'use strict';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const QT_RISK_DRUGS = new Set([
  'amiodarone', 'haloperidol', 'clozapine', 'levofloxacin', 'fluconazole', 'voriconazole', 'ondansetron',
]);

// WHO 2007 年龄别身高与 BMI。只保存整岁生日所在月的公开参照值。
const CHILD_GROWTH_REFERENCE = {
  男: [
    [116, 12.1, 13, 15.3, 16.8, 18.5, 20.7], // 6
    [121.7, 12.3, 13.1, 15.5, 17, 19, 21.6], // 7
    [127.3, 12.4, 13.3, 15.7, 17.4, 19.7, 22.8], // 8
    [132.6, 12.6, 13.5, 16, 17.9, 20.5, 24.3], // 9
    [137.8, 12.8, 13.7, 16.4, 18.5, 21.4, 26.1], // 10
    [143.1, 13.1, 14.1, 16.9, 19.2, 22.5, 28], // 11
    [149.1, 13.4, 14.5, 17.5, 19.9, 23.6, 30], // 12
    [156, 13.8, 14.9, 18.2, 20.8, 24.8, 31.7], // 13
    [163.2, 14.3, 15.5, 19, 21.8, 25.9, 33.1], // 14
    [169, 14.7, 16, 19.8, 22.7, 27, 34.1], // 15
    [172.9, 15.1, 16.5, 20.5, 23.5, 27.9, 34.8], // 16
    [175.2, 15.4, 16.9, 21.1, 24.3, 28.6, 35.2], // 17
    [176.1, 15.7, 17.3, 21.7, 24.9, 29.2, 35.4], // 18
    [176.5, 15.9, 17.6, 22.2, 25.4, 29.7, 35.5], // 19
  ],
  女: [
    [115.1, 11.7, 12.7, 15.3, 17, 19.2, 22.1], // 6
    [120.8, 11.8, 12.7, 15.4, 17.3, 19.8, 23.3], // 7
    [126.6, 11.9, 12.9, 15.7, 17.7, 20.6, 24.8], // 8
    [132.5, 12.1, 13.1, 16.1, 18.3, 21.5, 26.5], // 9
    [138.6, 12.4, 13.5, 16.6, 19, 22.6, 28.4], // 10
    [145, 12.7, 13.9, 17.2, 19.9, 23.7, 30.2], // 11
    [151.2, 13.2, 14.4, 18, 20.8, 25, 31.9], // 12
    [156.4, 13.6, 14.9, 18.8, 21.8, 26.2, 33.4], // 13
    [159.8, 14, 15.4, 19.6, 22.7, 27.3, 34.7], // 14
    [161.7, 14.4, 15.9, 20.2, 23.5, 28.2, 35.5], // 15
    [162.5, 14.6, 16.2, 20.7, 24.1, 28.9, 36.1], // 16
    [162.9, 14.7, 16.4, 21, 24.5, 29.3, 36.3], // 17
    [163.1, 14.7, 16.4, 21.3, 24.8, 29.5, 36.3], // 18
    [163.2, 14.7, 16.5, 21.4, 25, 29.7, 36.2], // 19
  ],
};

function childGrowthReference(age, sex) {
  if (!Number.isFinite(age) || age < 6 || age >= 20) return null;
  const row = CHILD_GROWTH_REFERENCE[sex]?.[Math.floor(age) - 6];
  if (!row) return null;
  const [height, bmiSevereThinness, bmiThinness, bmiMedian, bmiOverweight, bmiObesity, bmiSevereObesity] = row;
  return { height, bmiMedian, bmiSevereThinness, bmiThinness, bmiOverweight, bmiObesity, bmiSevereObesity };
}

function bodyCategory(patient) {
  const { age, sex, height, weight } = patient ?? {};
  if (!(height > 0 && weight > 0 && age >= 6)) return null;
  const bmi = weight / (height / 100) ** 2;
  if (age < 20) {
    const ref = childGrowthReference(age, sex);
    if (!ref) return null;
    if (bmi < ref.bmiSevereThinness) return 'severeThinness';
    if (bmi < ref.bmiThinness) return 'underweight';
    if (bmi > ref.bmiSevereObesity) return 'severeObesity';
    if (bmi > ref.bmiObesity) return 'obesity';
    if (bmi > ref.bmiOverweight) return 'overweight';
    return 'normal';
  }
  if (bmi < 16) return 'severeThinness';
  if (bmi < 18.5) return 'underweight';
  if (bmi >= 40) return 'severeObesity';
  if (bmi >= 30) return 'obesity';
  if (bmi >= 25) return 'overweight';
  return 'normal';
}

// 人群随年龄风险上升。具体抽样率是游戏参数，身体储备与生理年龄分别处理。
function frailtyChance(age) {
  if (!(age >= 65)) return 0;
  return [0.07, 0.10, 0.15, 0.22, 0.30][Math.min(4, Math.floor((age - 65) / 5))];
}

const ELDERLY_FRAILTY = {
  id: 'elderly_frailty', n: '老年衰弱', short: '衰弱',
  desc: '平日活动与生理储备下降，低灌注时更容易耗竭代偿。',
  appliesTo: patient => patient?.age >= 65,
  compensationScale: 0.78,
  init: {},
};

const severeBetaLactamAllergens = new Set(['amoxicillin', 'ampicillin', 'ceftriaxone', 'cefoperazone', 'cefazolin', 'cephalexin', 'piperacillin', 'meropenem']);
const TRAITS = [
  {
    id: 'pcn_allergy', n: 'β-内酰胺过敏', short: '青霉素过敏',
    desc: '对青霉素类/头孢类过敏，给药后可发生过敏性休克',
    init: {},
    onDrug(S, sub, dose) {
      if (!severeBetaLactamAllergens.has(sub.id)) return null;
      S.anaphyl = clamp((S.anaphyl || 0) + 0.85, 0, 1);
      if (sub.skinTest === 'penicillin_skin') S.penicillinReaction = true;
      S.log.push([E_fmt(S.t), `过敏反应：${sub.n} 触发过敏性休克`, 'bad', S.t]);
      return 'anaphylaxis';
    },
  },
  {
    id: 'long_qt', n: '长 QT 综合征', short: '长 QT',
    desc: 'QT 间期延长，使用延长 QT 的药物易诱发尖端扭转型室速',
    init: {},
    onDrug(S, sub) {
      if (!QT_RISK_DRUGS.has(sub.id)) return null;
      S.log.push([E_fmt(S.t), `长 QT 体质：${sub.n} 用药期间需留意心律变化`, 'warn', S.t]);
      return 'qt';
    },
  },
  {
    id: 'asthma_hx', n: '哮喘史', short: '哮喘史',
    desc: '既往哮喘，β 阻滞剂起效时可能出现支气管痉挛，非选择性药物影响更明显',
    init: { spo2: -2 },
  },
  {
    id: 'ckd', n: '慢性肾病 3 期', short: 'CKD',
    desc: '肾小球滤过率下降，药物排泄变慢、血钾基线偏高',
    init: { cr: 95, k: 0.45, uo: -0.25 },
    pkScale: 1.7,
    onDrug() { return null; },
  },
  {
    id: 't2dm', n: '2 型糖尿病', short: '糖尿病',
    desc: '糖代谢异常，血糖基线偏高、对胰岛素反应迟钝',
    appliesTo: (_patient, comorbidities) => !comorbidities.includes('1 型糖尿病'),
    init: { glu: 3.2, insulinBase: -0.25 },
    onDrug() { return null; },
  },
  {
    id: 'g6pd', n: 'G6PD 缺乏', short: 'G6PD',
    desc: '红细胞缺乏葡萄糖-6-磷酸脱氢酶，氧化性药物可致溶血',
    init: {},
    onDrug(S, sub) {
      const overdose = sub.id === 'acetaminophen' && root.LIFE.acetaminophenExposure(S).highRisk;
      if (sub.id !== 'levofloxacin' && !overdose) return null;
      S.log.push([E_fmt(S.t), `G6PD 缺乏：${sub.n}${overdose ? '高剂量暴露' : ''}，需留意溶血征象`, 'warn']);
      return 'hemolysisRisk';
    },
  },
  {
    id: 'slow_cyp', n: 'CYP2C19 慢代谢', short: '慢代谢',
    desc: '氯吡格雷活化减少，地西泮、奥美拉唑和苯妥英钠作用延长',
    init: {},
    pkDurationScale: { diazepam: 1.8, omeprazole: 1.8, phenytoin: 1.8 },
    onDrug(S, sub) {
      if (sub.id === 'clopidogrel') { S.clopidogrelResist = true; return 'resist'; }
      return null;
    },
  },
  {
    id: 'baseline_htn', n: '原发性高血压', short: '基线高血压',
    desc: '基线血管张力偏高，血压长期处于较高水平，出血耐受差',
    init: { svr: 2.6, vol: 0.1 },
    onDrug() { return null; },
  },
  {
    id: 'elderly_renal', n: '老年（肾功能生理性下降）', short: '老年',
    desc: '年龄相关清除率下降，药物半衰期延长',
    appliesTo: patient => patient?.age >= 65,
    init: { cr: 25 },
    pkScale: 1.35,
    onDrug() { return null; },
  },
];

function E_fmt(s) {
  const m = Math.floor(s / 60), mm = m % 60, hh = Math.floor(m / 60);
  return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
}
const fmt = E_fmt;

function forPatient(traits, patient, comorbidities = []) {
  return traits.filter(t => !t.appliesTo || t.appliesTo(patient, comorbidities));
}

function setTraits(S, traits) {
  S.traits = traits;
  /* PK 延长系数：CKD/老年 → 药效更持久 */
  S.pkScale = traits.reduce((scale, t) => scale * (t.pkScale || 1), 1);
}

function pkDurationMultiplier(S, drugId) {
  return (S.traits || []).reduce((scale, trait) => scale * (trait.pkDurationScale?.[drugId] || 1), S.pkScale || 1);
}

/* 旧版种子的入院数值包含当时抽到的所有体质加值。 */
function applyInit(S, traits, legacy = false) {
  const sampled = traits || [];
  const eligible = forPatient(sampled, S.patient, S.cas?.comorbidities);
  for (const t of legacy ? sampled : eligible) {
    const d = t.init || {};
    for (const k in d) {
      const v = d[k];
      if (['vol','k','na','glu','cr','hb','hr','svr','rr','spo2','temp','gcs','uo','insulinBase','lactProd'].includes(k)) {
        S[k] = (typeof S[k] === 'number') ? S[k] + v : v;
      }
    }
  }
  setTraits(S, eligible);
  return S;
}

function byId(id) {
  return id === ELDERLY_FRAILTY.id ? ELDERLY_FRAILTY : TRAITS.find(t => t.id === id);
}

function updateQtExposure(S) {
  const longQt = S.traits?.some(trait => trait.id === 'long_qt');
  if (!longQt && S.qtRisk == null) return;
  let exposure = 0;
  if (longQt) {
    for (const order of S.pk || []) {
      if (!QT_RISK_DRUGS.has(order.id)) continue;
      const activity = root.LIFE.drugOrderActivity(order, S.t);
      if (Number.isFinite(activity) && activity > 0) exposure += activity;
    }
  }
  S.qtRisk = Math.min(2, exposure);
}

/* JSON 存档只保留数据，恢复体质的给药钩子并核对当前患者资料。 */
function restore(S) {
  const traits = (S.traits || []).map(t => byId(t.id) || t);
  setTraits(S, forPatient(traits, S.patient, S.cas?.comorbidities));
  // 旧档保存的是给药次数，按当前仍在体内的药效重算。
  updateQtExposure(S);
}

/* 给药时的体质检查 */
function onDrug(S, sub, dose) {
  let firstReaction = null;
  for (const trait of S.traits || []) {
    try {
      const reaction = trait.onDrug?.(S, sub, dose);
      if (!firstReaction && reaction) firstReaction = reaction;
    } catch {
      // Keep processing the other traits if a legacy hook is unusable.
      continue;
    }
  }
  return firstReaction;
}

/* 每帧：体质带来的持续后果 */
function tick(S, dtMin) {
  updateQtExposure(S);
  /* 过敏性休克：血管扩张 + 气道痉挛，肾上腺素可逆转 */
  if (S.anaphyl > 0) {
    const epi = root.LIFE?.drugActivity(S, 'epi', 20) || 0;
    S.anaphyl = clamp(S.anaphyl + (0.002 - 0.16 * epi) * dtMin, 0, 1);
  }
  const previousSpasm = S.bronchospasm || 0;
  const reactiveAirway = S.traits?.some(t => t.id === 'asthma_hx');
  if (previousSpasm > 0 || (reactiveAirway && (S.pk?.length || S.pumps?.esmolol))) {
    const E = root.LIFE;
    // 游戏内的相对气道效应与消退半时；各药起效和停泵后的余效沿用原有药代。
    let blockade = 0;
    if (reactiveAirway) {
      blockade = 0.2 * E.pumpEffect(S, 'esmolol');
      for (const order of S.pk || []) {
        if (order.id === 'labetalol' || order.id === 'propranolol') blockade += E.drugOrderActivity(order, S.t);
        if (order.id === 'metoprolol' || order.id === 'atenolol') blockade += 0.2 * E.drugOrderActivity(order, S.t);
      }
    }
    const relief = Math.max(E.drugActivity(S, 'salbutamol'), E.drugActivity(S, 'epi'), E.drugActivity(S, 'salmeterol'));
    const target = clamp(blockade, 0, 1) * (1 - 0.6 * relief);
    const residual = previousSpasm * Math.exp(-Math.LN2 * dtMin * (1 + 2 * relief) / 15);
    S.bronchospasm = Math.max(target, residual);
    if (S.bronchospasm < 0.0001) S.bronchospasm = 0;
    if (previousSpasm <= 0.25 && S.bronchospasm > 0.25) {
      S.log.push([E_fmt(S.t), '哮喘史：β 阻滞剂起效后出现支气管痉挛', 'warn', S.t]);
    }
  }
  if (S.hemolysis > 0) {
    /* 溶血丢的是红细胞质量（v0.3：hb 是 rbcMass/vol 的导出量，不再直接写 hb） */
    // 游戏中的一次急性发作逐渐消退，积分得到本步损失的红细胞量。
    const recoveryRate = Math.LN2 / (12 * 60);
    const resolved = S.hemolysis * -Math.expm1(-recoveryRate * dtMin);
    S.rbcMass -= Math.min(Math.max(0, S.rbcMass - 20), 0.06 * S.vol * resolved / recoveryRate);
    S.hemolysis -= resolved;
  }
}

/* 体质对生理量的影响，供引擎读取 */
function modifiers(S) {
  const m = { svr: 0, rr: 0, spo2: 0, hr: 0 };
  if (S.anaphyl > 0) { m.svr -= S.anaphyl * 9; m.rr += S.anaphyl * 8; m.spo2 -= S.anaphyl * 14; }
  if (S.bronchospasm > 0) { m.rr += S.bronchospasm * 6; m.spo2 -= S.bronchospasm * 10; }
  return m;
}

const API = { TRAITS, applyInit, forPatient, restore, onDrug, tick, modifiers, pkDurationMultiplier, byId,
  childGrowthReference, bodyCategory, frailtyChance, severeBetaLactamAllergens };
if (typeof module !== 'undefined' && module.exports) module.exports = API;
root.TRAITS = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
