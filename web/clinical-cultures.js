/* 分阶段的模拟微生物检验。所有时间均为患者模拟时钟上的秒。 */
(function (root) {
'use strict';
const micro = root.MICROBIOLOGY || (typeof module !== 'undefined' && module.exports ? require('./microbiology.js') : null);
const HOUR = 3600;
const cultures = {
  blood_culture: ['血培养（两组）', 220, 3, 6, 12],
  urine_culture: ['尿培养', 95, 2, 4, 8],
  sputum_culture: ['痰／气管吸引物培养', 115, 2, 5, 9],
  pus_culture: ['脓液培养', 105, 2, 4, 8],
  csf_culture: ['腰穿 · 脑脊液常规与培养', 290, 0.25, 4, 8],
};
const tests = {};
for (const [id, [name, cost, first, , final]] of Object.entries(cultures)) {
  tests[id] = { name, group: 'micro', cost, min: first * 60, fields: [], staged: true,
    timing: id === 'csf_culture' ? '常规约 15 min · 培养数小时' : '分阶段 · 约 ' + first + '–' + final + ' 小时',
    desc: '采样时记录感染部位及既往用药。初报、鉴定和终报分别送达，期间可继续经验治疗。' };
}
function blocker(S, id) {
  if (id === 'pus_culture' && !S.abscessSampleAvailable) return '尚无可送检的脓液；可在脓肿切开引流后留样。';
  if (id === 'csf_culture' && (S.map < 65 || S.spo2 < 90 || S.gcs <= 9 || S.seizure > 0.35 ||
      S.icp >= 0.6 || S.coag < 0.5 || (S.plt != null && S.plt < 50))) return '当前循环、呼吸、神经或凝血评估提示腰穿风险，请先稳定病人并开始有指征的经验治疗。';
  return '';
}
for (const [id, test] of Object.entries(tests)) {
  test.canOrder = S => !blocker(S, id);
  test.unavailable = S => blocker(S, id);
}
const row = (label, value, flag) => flag ? { label, value, flag } : { label, value };
function draw(S, key, time) {
  let hash = (S.cas?.seed ?? S.seed ?? 119) | 0;
  for (const char of key + ':' + Math.floor(time)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}
function hasDocumentedAllergy(S) {
  return Boolean(S.penicillinReaction ||
    S.intake?.known?.some(fact => fact.section === 'allergies' && /β-内酰胺|青霉素/.test(fact.text)) ||
    S.diagnosticReports?.some(report => report.type === 'penicillin_skin' && report.values?.penicillinSkinPositive === 1));
}
function reportRows(item, documentedAllergy) {
  if (!item.medicationHint) {
    // 旧版待回订单在采样时已写入提示，确认过敏后不再沿用该提示。
    return documentedAllergy ? item.rows.filter(row => row.label !== '用药提示') : item.rows;
  }
  const { stage, drugs } = item.medicationHint;
  const options = drugs.filter(id => !documentedAllergy || !root.TRAITS?.severeBetaLactamAllergens.has(id))
    .map(id => root.SUBSTANCES?.byId(id)?.n).filter(Boolean).join('、');
  if (!options) return item.rows;
  const text = stage === 'identified' ? '该病原常见覆盖选项有' + options + '。本株药敏待回。' :
    '对本株敏感且能到达此部位：' + options + '。用药前核对过敏史。';
  return [...item.rows, row('用药提示', text)];
}
function makeOrder(S, id, sampledAt = S.t, outside = false) {
  const profile = S.microbiology;
  const [, , preliminary, identified, terminal] = cultures[id];
  const antibiotics = outside ? [] : (S.given || []).filter(order => {
    if (order.t > sampledAt || root.SUBSTANCES?.byId(order.id)?.cls !== '抗菌药') return false;
    return !order.infusionMinutes || Math.min(sampledAt, order.stoppedAt ?? sampledAt) > order.t;
  });
  const prior = antibiotics.some(order => micro.treatmentMultiplier(S, order.id, order.route) > 0);
  const candidate = profile?.kind !== 'virus' && profile?.specimens?.includes(id);
  const blood = id === 'blood_culture';
  const yieldRate = blood ? (['sepsis','bacterialMeningitis','obstructivePyelonephritis'].includes(profile?.caseId) ? 0.83 : 0.30) : 0.97;
  const residualLoad = outside ? 1 : Math.min(1, Math.max(0, S.infection ?? 0) / 0.16);
  const positive = candidate && draw(S, id + ':result', sampledAt) < yieldRate * residualLoad * (prior ? 0.64 : 1);
  const tutorial = (S.intake?.difficulty ?? S.cas?.diff ?? S.diff ?? 1) <= 5;
  const source = outside ? '门诊留样' : '本次急诊留样';
  const common = [row('标本', source), row('采样前抗菌药', outside ? '门诊记录未使用' : antibiotics.length ? '已使用，可能降低检出机会' : '未记录')];
  const spread = 0.92 + 0.16 * draw(S, id + ':time', sampledAt);
  const stages = [];
  function stage(hours, name, rows, { urgent = false, medicationStage } = {}) {
    const item = { at: sampledAt + Math.round(hours * spread * HOUR), name, rows: [...common, ...rows], urgent };
    if (tutorial && medicationStage) item.medicationHint = { stage: medicationStage, drugs: micro.suggestions(profile, medicationStage) };
    stages.push(item);
  }
  if (id === 'csf_culture') {
    const inflamed = profile?.siteId === 'meninges';
    stage(preliminary, '脑脊液初报', [row('脑脊液常规', inflamed ? '白细胞明显升高，以中性粒细胞为主；蛋白升高，脑脊液／血糖比值降低' : '细胞数、蛋白和糖未见典型细菌性炎症组合', inflamed && '异常')], { urgent: inflamed });
  } else {
    stage(preliminary, positive ? '初报阳性' : '阶段初报', [row('初步发现', positive ? profile.gram : '截至此时未见生长，培养继续。', positive && '阳性')], { urgent: !!(positive && blood) });
  }
  if (positive) {
    stage(identified, '菌种鉴定', [row('鉴定', profile.organismName)], { medicationStage: 'identified' });
    const rows = [row('检出菌', profile.organismName)];
    for (const [drugId, category] of Object.entries(profile.susceptibility || {})) {
      const drug = root.SUBSTANCES?.byId(drugId);
      if (drug && ['S','I','R'].includes(category)) rows.push(row(drug.n, category));
    }
    rows.push(row('药敏释义', 'S 敏感；I 增加暴露后敏感；R 耐药。结合感染部位判读。'));
    stage(terminal, '培养及药敏终报', rows, { medicationStage: 'susceptibility' });
  } else {
    stage(blood ? 24 : terminal, '培养终报', [row('最终结果', '本份标本未检出致病菌。请结合感染部位、采样时机和临床反应判断。')]);
  }
  return { readyAt: stages[0].at, done: false, sampledAt, outside, stageIndex: 0, stages };
}
function release(order, id, now, addReport, documentedAllergy = false) {
  while (!order.done && order.readyAt <= now) {
    const item = order.stages[order.stageIndex++];
    addReport({ type: id, kind: 'lab', name: tests[id].name + ' · ' + item.name, sampledAt: order.sampledAt,
      reportedAt: item.at, rows: reportRows(item, documentedAllergy), values: {} }, item.urgent);
    order.done = order.stageIndex === order.stages.length;
    if (!order.done) order.readyAt = order.stages[order.stageIndex].at;
  }
}
function clinicOrder(S) {
  if (S.cas?.genVersion < 18 || S.microbiology?.caseId !== 'pyelonephritis' || draw(S,'clinic',0) > 0.20) return;
  S.tests.urine_culture = makeOrder(S, 'urine_culture', -3 * HOUR, true);
  S.log.push(['入院', '门诊三小时前已留尿培养，可在报告中查看进度。', 'info', 0]);
}
const api = { tests, makeOrder, release, clinicOrder, hasDocumentedAllergy };
root.CLINICAL_CULTURES = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
