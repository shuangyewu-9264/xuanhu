(function (root) {
'use strict';

const SITE = 'varicealBleed';
const OBSERVATION_SECONDS = 20 * 60;
const EARLY_REBLEED_SECONDS = 30 * 60;
const SUBTYPES = {
  esophageal: { method: 'banding', pressure: 23, flowThreshold: 15, rate: 0.020 },
  gastricFundal: { method: 'glue', pressure: 24, flowThreshold: 15.5, rate: 0.025 },
};
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function initialState(subtype) {
  return {
    subtype,
    portalPressureMmHg: SUBTYPES[subtype].pressure,
    bleedingActive: true,
    hemostasis: 'none',
    hemostasisAt: null,
    lastRebleedAt: null,
    rebleedRisk: 0,
    portalTherapyDelivered: false,
    antibioticProphylaxis: false,
    antibioticDoseG: 0,
  };
}

function presentation(module, gastricFundal) {
  const subtype = gastricFundal ? 'gastricFundal' : 'esophageal';
  const { rate } = SUBTYPES[subtype];
  return {
    ...module,
    init: {
      ...module.init,
      ...(gastricFundal ? { hb: 73, vol: 3.90, lac: 2.8 } : {}),
      varicealBleed: initialState(subtype),
    },
    drivers: { bleedRate: rate },
  };
}

function hasCurrentHemostasis(bleed) {
  return bleed.hemostasisAt != null && bleed.rebleedRisk < 1;
}

function applyVaricealHemostasis(S, method) {
  const bleed = S.varicealBleed;
  if (!bleed || !S.running || S.death || S.discharged || S.dischargeOutcome ||
      method !== SUBTYPES[bleed.subtype].method || hasCurrentHemostasis(bleed)) return false;
  bleed.hemostasis = method;
  bleed.hemostasisAt = S.t;
  bleed.rebleedRisk = 0;
  bleed.bleedingActive = false;
  return true;
}

function recordAntibioticDelivery(S, grams) {
  const bleed = S.varicealBleed;
  if (!bleed || bleed.antibioticProphylaxis) return;
  bleed.antibioticDoseG += grams;
  bleed.antibioticProphylaxis = bleed.antibioticDoseG >= 1 - 1e-7;
}

function advance(S, dtMin, activity) {
  const bleed = S.varicealBleed;
  const subtype = SUBTYPES[bleed.subtype];
  // Portal pressure is driven by the underlying liver disease and splanchnic flow.
  // Large-volume resuscitation can increase pressure again even when MAP has improved.
  const volumeEffect = Math.max(0, S.vol - 4.55) * 4 - clamp((4.05 - S.vol) * 2, 0, 3);
  const overfill = clamp((S.vol - 4.8) / 0.8, 0, 1);
  bleed.portalPressureMmHg = clamp(subtype.pressure + volumeEffect - 9.5 * clamp(activity, 0, 1), 5, 42);
  if (activity >= 0.20) bleed.portalTherapyDelivered = true;

  if (hasCurrentHemostasis(bleed)) {
    const highPressure = clamp((bleed.portalPressureMmHg - 16) / 8, 0, 1);
    const vulnerableMinutes = clamp((bleed.hemostasisAt + EARLY_REBLEED_SECONDS - S.t) / 60 + dtMin, 0, dtMin);
    const infectionRisk = bleed.antibioticProphylaxis ? 0 : 0.03;
    const recovery = bleed.antibioticProphylaxis ? 0.05 * (1 - highPressure) : 0;
    bleed.rebleedRisk = clamp(bleed.rebleedRisk + (0.055 * highPressure + infectionRisk - recovery) * vulnerableMinutes
      + (0.095 * overfill - 0.02 * (1 - overfill)) * dtMin, 0, 1);
    if (bleed.rebleedRisk >= 1) bleed.lastRebleedAt = S.t;
  }

  const flow = hasCurrentHemostasis(bleed) ? 0 : subtype.rate * Math.max(0,
    (bleed.portalPressureMmHg - subtype.flowThreshold) / (subtype.pressure - subtype.flowThreshold));
  bleed.bleedingActive = flow > 0;
  return flow;
}

function observation(S) {
  const bleed = S.varicealBleed;
  if (!hasCurrentHemostasis(bleed)) return null;
  const endsAt = bleed.hemostasisAt + OBSERVATION_SECONDS;
  return S.t < endsAt - 1e-7 ? { endsAt, reason: '内镜止血后观察未满 20 分钟' } : null;
}

function dischargeReasons(S, issue = reason => reason) {
  const bleed = S.varicealBleed;
  const waiting = observation(S);
  const reasons = [];
  if (!hasCurrentHemostasis(bleed)) reasons.push(issue('上消化道出血未获持久止血'));
  if (!bleed.portalTherapyDelivered) reasons.push(issue('尚未接受降低门静脉压力的急性期治疗'));
  if (!bleed.antibioticProphylaxis) reasons.push(issue('肝硬化伴上消化道出血的抗菌预防尚未完成首剂'));
  if (S.hb < 70) reasons.push(issue(`血红蛋白 ${Math.round(S.hb)} g/L，需恢复至 ≥70 g/L`, S.hb < 60));
  if (waiting) reasons.push(waiting.reason);
  return reasons;
}

const API = { SITE, presentation, hasCurrentHemostasis, applyVaricealHemostasis, recordAntibioticDelivery, advance, observation, dischargeReasons };
if (typeof module !== 'undefined' && module.exports) module.exports = API;
root.VARICEAL_BLEEDING = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
