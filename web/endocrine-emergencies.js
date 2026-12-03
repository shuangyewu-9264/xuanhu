(function (root) {
'use strict';

const CALCITONIN = 'calcitonin';
const ZOLEDRONIC_ACID = 'zoledronicAcid';
const MINUTE = 60;
const CALCITONIN_INTERVAL = 10 * MINUTE;
const CALCITONIN_COURSE_GAP = 3 * 60 * MINUTE;
const ZOLEDRONIC_REDOSE_INTERVAL = 7 * 24 * 60 * MINUTE;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function advanceAdrenalCrisis(S, dtMin) {
  const steroid = (S.given || []).find(order => order.id === 'hydrocortisone' && order.d >= 100 &&
    (order.route === '静推' || order.route === '肌注'));
  const delay = steroid?.route === '肌注' ? 5 : 3;
  const treatedAt = steroid ? steroid.t + delay * MINUTE : Infinity;
  const maintenance = (S.given || []).findLast(order => order.id === 'hydrocortisone' && order.d >= 50 &&
    (order.route === '静推' || order.route === '肌注') && order.t + MINUTE < S.t);
  const covered = S.t >= treatedAt && maintenance && S.t - maintenance.t < 6 * 60 * MINUTE;
  const deficit = S.adrenalDeficit;
  S.adrenalDeficit = covered ? deficit * Math.exp(-dtMin / 12) : Math.min(1, deficit + 0.018 * dtMin);
  S.adrenalSvrDrive = -6.2 * S.adrenalDeficit;

  const volumeScale = S.bodyPhysiology?.volume ?? 1;
  const volume = S.vol / volumeScale;
  const perfusion = clamp((S.map - 45) / 25, 0, 1);
  const effectiveVolume = clamp((volume - 3.1) / 0.9, 0, 1);
  const recovery = (1 - S.adrenalDeficit) * perfusion * effectiveVolume;
  const sodiumRate = 0.080 * recovery * clamp((137 - S.na) / 7, 0, 1) - 0.019 * S.adrenalDeficit;
  S.naMass += sodiumRate * (S.ecfVd + S.freeWater) * dtMin;
  S.k = clamp(S.k + (0.014 * S.adrenalDeficit - 0.025 * recovery * clamp((S.k - 4.3) / 1.3, 0, 1)) * dtMin, 1.2, 9.8);
  S.glu = clamp(S.glu + (0.016 * recovery * clamp((4.6 - S.glu) / 1.8, 0, 1) - 0.034 * S.adrenalDeficit) * dtMin, 0.4, 45);
  S.vol = Math.max(2.1 * volumeScale, S.vol - 0.004 * S.adrenalDeficit * volumeScale * dtMin);
}

const adrenalCrisis = {
  id: 'adrenalCrisis', name: '肾上腺危象', tag: 'adrenalCrisis', since: 18, minDifficulty: 1, weight: 1,
  ageRange: [20, 75],
  comorbidities: ['原发性肾上腺功能减退'],
  chief: '乏力、呕吐，起身时险些晕倒', chiefMinutesBefore: 360,
  init: { vol: 3.52, k: 5.8, na: 127, hco3: 20, lac: 2.7, glu: 2.8,
    cr: 116, bun: 9.0, temp: 37.3, gcs: 13, hr: 113, sv: 45, svr: 13.2,
    rr: 23, pao2: 92, paco2: 33, spo2: 97, uo: 0.42, cvp: 2, adrenalDeficit: 1, adrenalSvrDrive: -6.2 },
  history: [
    [1440, '家属补充', '近一天胃口很差，今天反复呕吐、腹部隐痛，服下的晨间激素也吐了出来。'],
    [null, '既往病历与用药记录', '长期口服氢化可的松和氟氢可的松，随身带有类固醇急救卡。', 'medications'],
    [0, '入院体征', '明显乏力，反应较慢，口腔黏膜干燥。掌纹和牙龈有色素沉着，起身时头晕加重。'],
  ],
  goal: ['及时给予应激剂量氢化可的松', '补足循环容量，平均动脉压 ≥65 mmHg', '复测血糖与钠钾，确认持续恢复'],
  hint: '怀疑肾上腺危象时，立即给予氢化可的松 100 mg 静推或肌注，并开始生理盐水补液。床旁查血糖，低血糖立即补葡萄糖，再复测血糖与钠钾。有感染诱因时同步处理。',
  advance: advanceAdrenalCrisis,
  check(S, issue = reason => reason) {
    const reasons = [];
    if (S.adrenalDeficit > 0.35) reasons.push(issue('肾上腺危象尚未获得足量应激激素替代并起效', true));
    if (S.vol / (S.bodyPhysiology?.volume ?? 1) < 3.85 || S.map < 65) reasons.push(issue('肾上腺危象的循环容量或灌注仍不足', S.map < 60));
    if (S.glu < 3.9) reasons.push(issue('血糖仍低于 3.9 mmol/L', S.glu < 3));
    if (S.na < 130) reasons.push(issue('血钠仍低于 130 mmol/L', S.na < 125));
    if (S.k > 5.5) reasons.push(issue('高钾尚未缓解', S.k >= 6.0));
    return reasons;
  },
};

function adrenalPresentation(module, infectionCompanion) {
  if (!infectionCompanion) return module;
  return {
    ...module,
    init: { ...module.init, temp: 38.3 },
    history: [
      [1440, '家属补充', '昨天开始发热，服下的晨间激素也吐了出来，患病后没有加量。'],
      ...module.history.slice(1),
    ],
  };
}

function totalCalcium(S, ionizedCalcium = S.ca) {
  // 以离子钙和白蛋白估算未校正总钙，两个检验项目分别使用各自参考范围。
  return clamp(2.34 + 1.95 * (ionizedCalcium - 1.18) + 0.020 * ((S.albumin ?? 40) - 40), 0.8, 5.0);
}

function hypercalcemiaPresentation(module) {
  return {
    ...module,
    comorbidities: ['原发性甲状旁腺功能亢进'],
    init: { ...module.init, hypercalcemicPancreatitis: true, ca: 1.97, albumin: 38, vol: 3.67, k: 4.0,
      temp: 37.7, lac: 3.0, cr: 112, glu: 7.4 },
    history: [
      ...module.history,
      [4320, '患者自述', '发病前几天已明显口渴、多尿，排便减少。'],
      [null, '既往病历', '曾反复肾结石，门诊多次查到血钙和甲状旁腺激素升高，约了外科门诊复评。'],
    ],
    goal: [...module.goal, '复查血清总钙和床旁离子钙，确认高钙持续缓解'],
    hint: '查看既往血钙和甲状旁腺记录，补充生理盐水并复查总钙、离子钙及肾功能。症状性重度高钙可在专科评估下用鲑鱼降钙素短期过渡，唑来膦酸起效较慢。后续仍需处理甲状旁腺病因。',
    check(S, issue = reason => reason) {
      const reasons = module.check?.(S, issue) ?? [];
      if (S.ca > 1.45 || totalCalcium(S) > 2.8) reasons.push(issue('血钙仍偏高，需继续治疗并复查', S.ca >= 1.8));
      else {
        const { shortEffect } = calciumDrugEffects(S, root.LIFE);
        const afterCalcitonin = S.ca + shortEffect;
        if (shortEffect > 0.08 && (afterCalcitonin > 1.45 || totalCalcium(S, afterCalcitonin) > 2.8)) {
          reasons.push(issue('快速降钙后仍需复评血钙能否维持稳定'));
        }
      }
      return reasons;
    },
  };
}

function renalClearance(S) {
  if (Number.isFinite(S.gfr) && S.gfr > 0) return S.gfr;
  const age = S.patient?.age ?? S.age ?? 55;
  const weight = S.patient?.weight ?? S.weight ?? 70;
  const sexFactor = (S.patient?.sex ?? S.sex) === '女' ? 0.85 : 1;
  return sexFactor * (140 - age) * weight / (72 * Math.max(0.3, S.cr / 88.4));
}

function calciumOrders(S, id) {
  return (S.given || []).filter(order => order.id === id);
}

function medicationIssue(S, id, route, dose) {
  if (id === CALCITONIN) {
    if (dose > 8) return '鲑鱼降钙素单次剂量上限为 8 IU/kg。';
    const recent = calciumOrders(S, id).at(-1);
    if (recent && S.t - recent.t < CALCITONIN_INTERVAL) return '距上次降钙素给药过近，待复查血钙并评估后续剂量。';
  }
  if (id === ZOLEDRONIC_ACID) {
    if (dose > 4) return '唑来膦酸单次剂量上限为 4 mg。';
    if (S.ca < 1.12) return '当前离子钙偏低，需先纠正低钙。';
    if (renalClearance(S) < 30 || S.cr >= 400) return '当前存在重度肾功能受损，需专科评估降钙治疗方案。';
    if (calciumOrders(S, id).some(order => (order.stoppedAt == null || order.stoppedAt > order.t) &&
        S.t - order.t < ZOLEDRONIC_REDOSE_INTERVAL)) return '本疗程已开立唑来膦酸，需观察完整降钙反应；临床再次用药至少间隔 7 天。';
  }
  return '';
}

function medicationAdvice(S, id) {
  const issue = medicationIssue(S, id);
  if (issue) return issue;
  if (id === ZOLEDRONIC_ACID && renalClearance(S) < 60) return '估算肾清除偏低，需评估减量、延长输注并复查肾功能。';
  return '';
}

function adjustInfusionMinutes(S, id, minutes) {
  if (id === ZOLEDRONIC_ACID && renalClearance(S) < 60) return Math.max(30, minutes);
  return minutes;
}

function calcitoninResponse(S, orders) {
  let courseStart = -Infinity;
  let lastDoseAt = -Infinity;
  let response = 0;
  for (const order of orders) {
    if (order.t - lastDoseAt >= CALCITONIN_COURSE_GAP) courseStart = order.t;
    lastDoseAt = order.t;
    const age = (S.t - order.t) / MINUTE - (order.route === '皮下' ? 5 : 3);
    const earlyEffect = clamp(age / 9, 0, 1) * Math.exp(-Math.max(0, age - 9) / 11);
    const tolerance = clamp((65 - (S.t - courseStart) / MINUTE) / 30, 0, 1);
    response += 0.27 * clamp(order.d / 4, 0, 1.35) * earlyEffect * tolerance;
  }
  return Math.min(0.37, response);
}

function zoledronicResponse(S, order, E) {
  const progress = E?.infusionProgress?.(S, order);
  if (!progress || progress.running || progress.deliveredDose <= 0) return 0;
  const minutesAfterInfusion = (S.t - (progress.stoppedAt ?? progress.completedAt)) / MINUTE;
  const onset = clamp((minutesAfterInfusion - 23) / 52, 0, 1);
  return 0.58 * clamp(progress.deliveredDose / 4, 0, 1) * onset * Math.exp(-Math.max(0, minutesAfterInfusion - 75) / (7 * 24 * 60));
}

function calciumDrugEffects(S, E) {
  const zoledronicEffect = Math.max(0, ...calciumOrders(S, ZOLEDRONIC_ACID).map(order => zoledronicResponse(S, order, E)));
  const shortEffect = calcitoninResponse(S, calciumOrders(S, CALCITONIN)) * (1 - 0.55 * clamp(zoledronicEffect / 0.58, 0, 1));
  return { shortEffect, zoledronicEffect };
}

function advanceCalcium(S, dtMin, E) {
  const currentReduction = S.calciumDrugReduction ?? 0;
  if (currentReduction || S.given?.some(order => order.id === CALCITONIN || order.id === ZOLEDRONIC_ACID)) {
    // 模拟时间压缩，保留降钙素先起效、耐受后回升与双膦酸盐缓慢持续的次序。
    const { shortEffect, zoledronicEffect } = calciumDrugEffects(S, E);
    const change = currentReduction - (shortEffect + zoledronicEffect);
    const nextCalcium = clamp(S.ca + change, 0.5, 2.2);
    S.calciumDrugReduction = Math.max(0, currentReduction + S.ca - nextCalcium);
    S.ca = nextCalcium;
  }
  if (S.hypercalcemicPancreatitis) {
    // 恢复有效循环容量改善肾钙排泄，持续高钙仍需处理原发病因。
    const euvolemia = clamp((S.vol / (S.bodyPhysiology?.volume ?? 1) - 3.65) / 0.65, 0, 1);
    const response = 0.016 * euvolemia * clamp(renalClearance(S) / 75, 0, 1);
    const excessBeforeDrug = S.ca + (S.calciumDrugReduction ?? 0) - 1.63;
    if (excessBeforeDrug > 0) S.ca = Math.max(0.5, S.ca - excessBeforeDrug * -Math.expm1(-response * dtMin));
  }
}

const API = { adrenalCrisis, adrenalPresentation, hypercalcemiaPresentation, totalCalcium, medicationIssue,
  medicationAdvice, adjustInfusionMinutes, advanceCalcium };
if (typeof module !== 'undefined' && module.exports) module.exports = API;
root.ENDOCRINE_EMERGENCIES = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
