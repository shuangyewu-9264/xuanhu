/* =========================================================================
 * 诊断分类器 · diagnosis.js
 * 用途：从当前生理状态反推临床诊断标签，供行医手册与界面提示使用。
 * 接口：window.DIAGNOSIS.classify(S) -> {
 *         primary, confidence, evidence[], differential[], severity, tags[]
 *       }
 * 原则：
 *   1) 以当前状态为准（LIFE.snapshot 的稳定字段），不读开局诊断标签；
 *   2) 判定基于指标组合，单一异常只给低置信度；
 *   3) 中毒类缺少化验字段时可用 S.tox / S.given / 可选的病程字段做辅助证据，
 *      字段缺失时自动降级，不抛错。
 * 只读：不修改 S，不修改引擎/生成器。
 * ========================================================================= */
(function (root) {
'use strict';

const EMERGENCY_CASES = root.EMERGENCY_CASES || (typeof module !== 'undefined' && module.exports ? require('./emergency-cases.js') : null);
const CORONARY_EMERGENCIES = root.CORONARY_EMERGENCIES || (typeof module !== 'undefined' && module.exports ? require('./coronary-emergencies.js') : null);
const DIAGNOSTICS = root.LIFE_EXAMS || (typeof module !== 'undefined' && module.exports ? require('./exams.js') : null);

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const num = v => (typeof v === 'number' && isFinite(v)) ? v : null;
const round2 = x => Math.round(x * 100) / 100;
const spo2Below = (s, threshold) => s.spo2 != null && s.spo2 < threshold;
const spo2Evidence = s => s.spo2 == null ? 'SpO₂ 无信号' : `SpO₂ ${s.spo2}%`;
const isArrest = S => root.LIFE?.isArrest?.(S) ?? ['vf', 'asystole', 'pea', 'pulseless_vt'].includes(S.rhythm);

/* ---------------- 状态读取 ---------------- */
function getSnapshot(S) {
  if (root.LIFE && typeof root.LIFE.snapshot === 'function') {
    try {
      const s = root.LIFE.snapshot(S);
      if (s && typeof s === 'object') return s;
    } catch (e) { /* 降级到手读 */ }
  }
  let sys = num(S.sys), dia = num(S.dia), map = num(S.map);
  if (root.LIFE && typeof root.LIFE.bp === 'function') {
    try { const b = root.LIFE.bp(S); sys = b.sys; dia = b.dia; map = b.map; } catch (e) {}
  }
  const hr = num(S.hr) || 0;
  const sv = num(S.sv) || 0;
  return {
    hr: Math.round(hr),
    sys: sys == null ? Math.round(S.sys || 0) : sys,
    dia: dia == null ? Math.round(S.dia || 0) : dia,
    map: map == null ? Math.round(S.map || 0) : map,
    rr: Math.round(num(S.rr) || 0),
    spo2: isArrest(S) ? null : num(S.spo2),
    temp: num(S.temp) == null ? null : Math.round(S.temp * 10) / 10,
    gcs: Math.round(num(S.gcs) || 0),
    k: Math.round((num(S.k) || 0) * 10) / 10,
    na: Math.round(num(S.na) || 0),
    cl: Math.round(num(S.cl) || 0),
    ca: Math.round((num(S.ca) || 0) * 100) / 100,
    ph: Math.round((S.ph != null ? num(S.ph) : 7.4) * 100) / 100,
    paco2: Math.round(num(S.paco2) || 0),
    pao2: Math.round(num(S.pao2) || 0),
    hco3: Math.round(num(S.hco3) || 0),
    lac: Math.round((num(S.lac) || 0) * 10) / 10,
    glu: Math.round((num(S.glu) || 0) * 10) / 10,
    cr: Math.round(num(S.cr) || 0),
    bun: Math.round((num(S.bun) || 0) * 10) / 10,
    hb: Math.round(num(S.hb) || 0),
    uo: num(S.uo) || 0, uoHourly: round2((num(S.uo) || 0) * 60),
    rhythm: S.rhythm || 'sinus',
    ef: Math.round((num(S.cEff) != null ? num(S.cEff) : num(S.contractility) || 0) * 100),
    lungWater: num(S.lungWater), pvr: num(S.pvr), shunt: num(S.shunt),
  };
}

/* 从日志条目取文本（兼容 [时间,文本,色调] 与 [文本,色调]） */
function logText(l) {
  if (!l) return '';
  return String(l[1] != null ? l[1] : l[0] || '');
}
function givenAny(c, ids, names) {
  for (const g of c.given) {
    if (!g) continue;
    if (ids && ids.indexOf(g.id) >= 0) return true;
    if (names && names.some(n => String(g.n || '').indexOf(n) >= 0)) return true;
  }
  return false;
}

/* ---------------- 酸碱判读 ---------------- */
function acidBase(s) {
  const ph = s.ph, pco2 = s.paco2, hco3 = s.hco3;
  const ag = (s.na || 140) - (s.cl || 103) - hco3;
  const acidemia = ph < 7.35, alkalemia = ph > 7.45;
  let ma = 0, mk = 0, ra = 0, rk = 0;

  if (hco3 < 22) ma = clamp((22 - hco3) / 10, 0, 1) * (acidemia ? 1 : 0.30);
  if (hco3 > 26) mk = clamp((hco3 - 26) / 10, 0, 1) * (alkalemia ? 1 : 0.30);
  if (pco2 > 45) ra = clamp((pco2 - 45) / 20, 0, 1) * (acidemia ? 1 : 0.30);
  if (pco2 < 35) rk = clamp((35 - pco2) / 15, 0, 1) * (alkalemia ? 1 : 0.30);

  /* 代偿判读：把「代偿性改变」与「真正合并的第二种紊乱」分开 */
  if (hco3 < 22) {
    const exp = 1.5 * hco3 + 8;                      // Winter 公式
    if (pco2 > exp + 8) ra = Math.max(ra, 0.55);
    else if (pco2 < exp - 8) rk = Math.max(rk, 0.45);
  }
  if (pco2 > 45) {
    const exp = 24 + Math.max(0, pco2 - 40) * 0.12;  // 急性呼酸代偿
    if (hco3 < exp - 4) ma = Math.max(ma, 0.55);
    else if (hco3 > exp + 5) mk = Math.max(mk, 0.50);
  }
  if (hco3 > 26) {
    const exp = 0.7 * hco3 + 21;                     // 代碱预期 PaCO₂
    if (pco2 > exp + 8) ra = Math.max(ra, 0.50);
    else if (pco2 < exp - 8) rk = Math.max(rk, 0.45);
  }
  if (pco2 < 35) {
    const exp = 24 - Math.max(0, 40 - pco2) * 0.20;  // 急性呼碱代偿
    if (hco3 < exp - 4) ma = Math.max(ma, 0.50);
    else if (hco3 > exp + 5) mk = Math.max(mk, 0.45);
  }

  const items = [
    { key: 'metAcid', name: '代谢性酸中毒', score: ma, tag: 'metAcidosis',
      diff: ['糖尿病酮症酸中毒', '乳酸酸中毒', '急性肾损伤', '中毒'] },
    { key: 'metAlk', name: '代谢性碱中毒', score: mk, tag: 'metAlkalosis',
      diff: ['呕吐/胃液丢失', '利尿剂过量', '低钾血症'] },
    { key: 'respAcid', name: '呼吸性酸中毒', score: ra, tag: 'respAcidosis',
      diff: ['阿片类药物过量', 'COPD 急性加重', '呼吸肌疲劳'] },
    { key: 'respAlk', name: '呼吸性碱中毒', score: rk, tag: 'respAlkalosis',
      diff: ['焦虑性过度通气', '脓毒症早期', '急性肺栓塞'] },
  ].filter(x => x.score >= 0.35).sort((a, b) => b.score - a.score);

  return {
    ph, pco2, hco3, ag, acidemia, alkalemia,
    ma, mk, ra, rk,
    items,
    primary: items[0] || null,
    tags: items.map(x => x.tag),
  };
}

/* ---------------- 上下文 ---------------- */
function buildContext(S) {
  const s = getSnapshot(S);
  const ab = acidBase(s);
  const given = Array.isArray(S.given) ? S.given : [];
  const log = Array.isArray(S.log) ? S.log : [];
  const c = {
    S, s, ab, given, log,
    tox: (S.tox && typeof S.tox === 'object') ? S.tox : {},
    flag: k => {
      const v = S[k];
      return (typeof v === 'number' && isFinite(v)) ? v : null;
    },
    givenAny: (ids, names) => givenAny(c, ids, names),
    logHas: pat => log.some(l => pat.test(logText(l))),
    observed: field => S.diagnosticReports?.some(report => report.values?.[field] > 0),
  };
  return c;
}

function dkaKetoneEvidence(S) {
  const current = DIAGNOSTICS.ketoneGrade(S.ketoneBurden);
  if (current !== '未记录' && current !== '明显升高') return null;

  let latest;
  const sampledAt = report => report.sampledAt ?? report.reportedAt ?? -1;
  for (const report of S.diagnosticReports || []) {
    if (report.type !== 'ketones') continue;
    if (!latest || sampledAt(report) > sampledAt(latest) ||
        (sampledAt(report) === sampledAt(latest) && (report.reportedAt ?? -1) >= (latest.reportedAt ?? -1))) {
      latest = report;
    }
  }

  const result = Number.isFinite(latest?.values?.ketoneBurden)
    ? DIAGNOSTICS.ketoneGrade(latest.values.ketoneBurden)
    : latest?.rows?.find(row => row.label === '血酮（模拟定性）')?.value;
  if (result === '明显升高') return '床旁血酮明显升高';
  // 报告可落后于病程变化，按当前模型归类时标明证据来源。
  return current === '明显升高' ? '模拟血酮负荷明显升高' : null;
}

function heatExposure(c) {
  return (c.flag('heatstrokeDrive') ?? 0) > 0.20 || c.S.env?.heat ||
    c.logHas(/高温暴露|高温车间|烈日暴晒/);
}

function myxedemaPattern(c) {
  const s = c.s, temp = c.flag('temp');
  return (c.flag('myxedemaSeverity') ?? 0) > 0.35 && temp != null && temp < 35.5 &&
    s.gcs >= 3 && s.gcs < 14 && s.hr > 0 && s.hr < 60 && ((s.rr > 0 && s.rr <= 12) || s.paco2 > 45);
}

function documentedHistory(c, pattern) {
  return [c.S.intake?.chief, ...(c.S.intake?.known || [])].some(fact => pattern.test(fact?.text || ''));
}

function reportedFinding(c, types, label, matches = item => item.flag === '异常' || item.flag === '阳性') {
  return (c.S.diagnosticReports || []).some(report => types.includes(report.type) &&
    report.rows?.some(item => label.test(item.label) && matches(item)));
}

function documentedFever(c, threshold = 38) {
  return Math.max(c.s.temp ?? 0, c.S.admissionVitals?.temp ?? 0) >= threshold;
}

function urinaryInfectionEvidence(c) {
  const pyuria = reportedFinding(c, ['urinalysis'], /白细胞/);
  const urineCulture = reportedFinding(c, ['urine_culture'], /初步发现|鉴定|检出菌/,
    item => item.flag === '阳性' || item.label === '鉴定' || item.label === '检出菌');
  return pyuria ? '尿白细胞或白细胞酯酶升高' : urineCulture ? '已回报的尿培养提示细菌生长' : '';
}

function rightVentricularInfarction(c) {
  return c.observed('inferiorStElevation') && (c.observed('rightV4StElevation') || c.observed('rvHypokinesis'));
}

/* ---------------- 诊断规则 ----------------
 * 每条规则返回 null 或 { score: 0..1, evidence: [] }。
 * priority 只在分数接近时用于排序，不改变分数本身。
 * ------------------------------------------ */
const RULES = [
  /* ===== 局灶感染 ===== */
  {
    id: 'obstructivePyelonephritis', name: '梗阻性肾盂肾炎', priority: 96,
    tags: ['obstructivePyelonephritis', 'infection', 'renal'], diff: ['急性肾盂肾炎', '单纯输尿管结石'],
    test(c) {
      if (!c.observed('upperTractObstruction')) return null;
      const urine = urinaryInfectionEvidence(c);
      if (!documentedFever(c) && !urine) return null;
      return { score: 0.98, evidence: ['超声提示结石伴上尿路梗阻', urine || '病程中记录发热'] };
    },
  },
  {
    id: 'pyelonephritis', name: '急性肾盂肾炎', priority: 85,
    tags: ['pyelonephritis', 'infection', 'renal'], diff: ['急性膀胱炎', '感染性尿路梗阻', '肾绞痛'],
    test(c) {
      if (c.observed('upperTractObstruction')) return null;
      const flank = reportedFinding(c, ['abdomen'], /肋脊角叩击痛/) || documentedHistory(c, /腰痛|腰背.*痛|腰绞痛/);
      const urine = urinaryInfectionEvidence(c);
      if (!flank || (!documentedFever(c) && !urine)) return null;
      return { score: urine ? 0.94 : 0.81, evidence: ['腰痛或肋脊角叩击痛提示上尿路受累', urine || '病程中记录发热'] };
    },
  },
  {
    id: 'cystitis', name: '急性膀胱炎', priority: 78,
    tags: ['cystitis', 'infection', 'urinary'], diff: ['急性肾盂肾炎', '尿道炎', '尿路结石'],
    test(c) {
      if (documentedFever(c) || !documentedHistory(c, /尿频|频繁想排尿/) || !documentedHistory(c, /尿痛|排尿末有灼痛/)) return null;
      const urine = urinaryInfectionEvidence(c);
      return { score: urine ? 0.93 : 0.79, evidence: ['已问得尿频和排尿痛', urine] };
    },
  },
  {
    id: 'communityPneumonia', name: '社区获得性肺炎', priority: 87,
    tags: ['communityPneumonia', 'infection', 'respiratory'], diff: ['流行性感冒', '肺水肿', '急性肺栓塞'],
    test(c) {
      const consolidation = reportedFinding(c, ['cxr'], /影像所见/,
        item => /斑片状实变/.test(item.value));
      const cough = documentedHistory(c, /咳嗽|咳痰|咳出.*痰/);
      if (consolidation && (cough || documentedFever(c))) return { score: 0.96, evidence: ['胸片记录局灶斑片状实变，且有呼吸道症状或发热'] };
      if (!cough || !documentedFever(c) || !(c.flag('pulmonaryInfiltrate') >= 0.35)) return null;
      return { score: 0.82, evidence: ['已问得咳嗽，伴发热和局灶肺部病变（推演）'] };
    },
  },
  {
    id: 'cellulitis', name: '非化脓性蜂窝织炎', priority: 79,
    tags: ['cellulitis', 'infection', 'skin'], diff: ['皮肤脓肿', '深静脉血栓', '接触性皮炎'],
    test(c) {
      if (c.observed('drainableAbscess')) return null;
      const skin = reportedFinding(c, ['skin', 'legs', 'soft_tissue_us'], /左小腿|软组织/,
        item => /片状红肿.*未触及波动感|蜂窝样水肿/.test(item.value));
      if (skin) return { score: 0.94, evidence: ['局部弥漫红肿、皮温升高或蜂窝样水肿，未见明确脓腔'] };
      if (!documentedHistory(c, /小腿.*红[、，].*肿[、，].*(疼|痛)/)) return null;
      return { score: 0.76, evidence: ['病史记录小腿红肿疼痛'] };
    },
  },
  {
    id: 'skinAbscess', name: '皮肤脓肿', priority: 82,
    tags: ['skinAbscess', 'infection', 'skin'], diff: ['非化脓性蜂窝织炎', '感染性皮脂腺囊肿'],
    test(c) {
      if (c.observed('drainableAbscess') || c.S.abscessSampleAvailable) {
        return { score: 0.96, evidence: ['检查或引流支持存在局部脓腔'] };
      }
      if (!documentedHistory(c, /大腿.*疼痛性肿块/)) return null;
      return { score: 0.73, evidence: ['病史记录局限性疼痛肿块，需复查波动感或软组织超声'] };
    },
  },
  {
    id: 'influenza', name: '流行性感冒', priority: 77,
    tags: ['influenza', 'infection', 'respiratory'], diff: ['其他病毒性呼吸道感染', '社区获得性肺炎'],
    test(c) {
      if (reportedFinding(c, ['influenza_pcr'], /流感病毒核酸/)) {
        return { score: 0.98, evidence: ['已回报流感病毒核酸阳性'] };
      }
      if (!documentedFever(c) || !documentedHistory(c, /突发发热.*全身酸痛|突然发冷.*全身酸痛/)) return null;
      return { score: 0.77, evidence: ['突发发热伴全身肌痛'] };
    },
  },
  {
    id: 'bacterialMeningitis', name: '急性细菌性脑膜炎', priority: 96,
    tags: ['bacterialMeningitis', 'infection', 'neurologic'], diff: ['病毒性脑膜脑炎', '蛛网膜下腔出血', '重症感染相关脑病'],
    test(c) {
      if (reportedFinding(c, ['csf_culture'], /脑脊液常规/)) {
        return { score: 0.99, evidence: ['脑脊液报告呈中性粒细胞升高、蛋白升高和糖比降低'] };
      }
      const meningism = reportedFinding(c, ['neuro'], /脑膜刺激征/);
      const headache = documentedHistory(c, /剧烈头痛|头痛.*明显加重/);
      if (!documentedFever(c) || !(meningism || (headache && c.s.gcs < 14))) return null;
      return { score: meningism ? 0.92 : 0.83, evidence: [meningism ? '高热合并检查记录的脑膜刺激征' : '高热伴快速加重的头痛和意识改变'] };
    },
  },

  /* ===== 内分泌 ===== */
  {
    id: 'adrenalCrisis', name: '肾上腺危象', priority: 94,
    tags: ['adrenalCrisis', 'endocrine', 'circulation'], diff: ['感染性休克', '单纯低血糖', '容量不足'],
    test(c) {
      const { s } = c;
      const established = documentedHistory(c, /氢化可的松.*氟氢可的松|类固醇急救卡|原发性肾上腺功能减退/);
      const hypotension = (s.map > 0 && s.map < 65) || (s.sys > 0 && s.sys < 90);
      const hyponatremia = s.na > 0 && s.na < 132;
      const hyperkalemia = s.k >= 5.5;
      const hypoglycemia = s.glu > 0 && s.glu < 3.9;
      if (!hypotension || !hyponatremia || !(hyperkalemia && (hypoglycemia || established) || hypoglycemia && established)) return null;
      const evidence = ['低血压伴低血钠', hyperkalemia && `血钾 ${s.k} mmol/L`, hypoglycemia && `血糖 ${s.glu} mmol/L`,
        established && '已获既往肾上腺激素替代记录'];
      return { score: established ? 0.99 : 0.92, evidence };
    },
  },
  {
    id: 'hypercalcemia', name: '高钙血症', priority: 83,
    tags: ['hypercalcemia', 'electrolyte'], diff: ['甲状旁腺功能亢进', '药物相关高钙血症', '其他原因的腹痛和脱水'],
    test(c) {
      const { ca } = c.s;
      if (ca < 1.45) return null;
      return { score: ca >= 1.75 ? 0.88 : 0.69, evidence: [`离子钙 ${ca} mmol/L`] };
    },
  },
  {
    id: 'hypercalcemicPancreatitis', name: '急性胰腺炎伴高钙血症', priority: 93,
    tags: ['pancreatitis', 'hypercalcemia', 'electrolyte'], diff: ['胆源性急性胰腺炎', '其他原因的急性胰腺炎'],
    test(c) {
      const lipase = reportedFinding(c, ['lipase'], /脂肪酶/);
      const calc = (c.S.diagnosticReports || []).find(report => (report.type === 'poct_ica' && report.values?.ca >= 1.45) ||
        (report.type === 'total_calcium' && report.values?.totalCalcium >= 2.8));
      if (!lipase || !(calc || c.s.ca >= 1.45)) return null;
      return { score: 0.97, evidence: ['胰脂肪酶明显升高', calc ? '已回报总钙或离子钙升高' : `离子钙 ${c.s.ca} mmol/L`] };
    },
  },

  {
    id:'aorticDissection', name:'急性 Stanford A 型主动脉夹层', priority:97, tags:['aorticDissection', 'circulation'],
    diff:['急性冠脉综合征', '肺栓塞', '心包压塞'],
    test(c) {
      if (EMERGENCY_CASES.hasEvidence(c.S, 'aorta_cta', 'ascendingAortaDissection')) {
        const evidence = ['主动脉 CTA 见升主动脉内膜片及真假腔'];
        if (EMERGENCY_CASES.hasEvidence(c.S, 'aorta_cta', 'aorticArchInvolvement')) evidence.push('夹层延伸至主动脉弓');
        return { score:0.99, evidence };
      }
      return null;
    },
  },
  {
    id:'aorticDissectionB', name:'复杂 Stanford B 型主动脉夹层', priority:97, tags:['aorticDissectionB', 'circulation'],
    diff:['急性下肢动脉闭塞', '其他主动脉急症', '非血管性急性背痛'],
    test(c) {
      if (!EMERGENCY_CASES.tevarEvidence(c.S)) return null;
      return { score:0.99, evidence:['主动脉 CTA 证实降主动脉真假腔，升主动脉未受累', '远端分支灌注减低'] };
    },
  },
  {
    id:'fallTrauma', name:'高处坠落伤 / 胸腹多发伤', priority:97, tags:['fallTrauma', 'bleeding', 'trauma'],
    diff:['单纯胸部外伤', '腹腔内出血', '脊柱损伤'],
    test(c) {
      if (EMERGENCY_CASES.hasEvidence(c.S, 'trauma_ct', 'bluntMultisystemTrauma')) {
        return { score:0.99, evidence:['创伤 CT 记录胸部、脾脏及胸腰段脊柱损伤'] };
      }
      const fall = [c.S.intake?.chief, ...(c.S.intake?.known || [])].some(fact => /坠落/.test(fact?.text || ''));
      if (!fall || !(c.S.tensionPTX > 0 || c.S.bleedingSites?.fallTrauma > 0)) return null;
      return { score:0.68, evidence:['已取得坠落伤病史', '呼吸或循环存在创伤性异常'] };
    },
  },
  {
    id: 'varicealBleed', name: '肝硬化门静脉高压性曲张静脉出血', priority: 98,
    tags: ['varicealBleed', 'bleed', 'hemorrhage'], diff: ['消化性溃疡出血', '门静脉高压性胃病'],
    test(c) {
      const report = root.LIFE?.upperEndoscopyReport(c.S);
      const source = report?.values?.varicealSubtype;
      if (source !== 'esophageal' && source !== 'gastricFundal') return null;
      const site = source === 'esophageal' ? '食管' : '胃底';
      return { score: 0.99, evidence: [`上消化道内镜定位${site}曲张静脉出血源`] };
    },
  },
  ...[
    ['warfarinBleed', '华法林相关大出血', c => c.flag('warfarinLoad') > 0.35, '华法林抗凝负荷持续'],
    ['dabigatranBleed', '达比加群相关大出血', c => c.flag('dabigatranLoad') > 0.35, '直接凝血酶抑制作用持续'],
    ['fibrinogenBleed', '大出血伴低纤维蛋白原', c => c.flag('fibrinogen') != null && c.S.fibrinogen < 1.7, '纤维蛋白原不足'],
  ].map(([id, name, matches, finding]) => ({
    id, name, priority: 93, tags: [id, 'bleeding'],
    diff: ['消化道出血', '凝血因子缺乏'],
    test(c) {
      if (!matches(c) || !(c.S.bleedingSites?.bleed > 0) || c.s.hb >= 100) return null;
      return { score: 0.96, evidence: [finding, '活动性消化道出血', `血红蛋白 ${c.s.hb} g/L`] };
    },
  })),
  {
    id: 'digoxinTox', name: '地高辛中毒', priority: 93, tags: ['digoxinTox', 'arrhythmia'],
    diff: ['高钾血症', '传导阻滞'],
    test(c) {
      if (!(c.flag('digoxinLoad') > 0.3) || (c.s.hr >= 60 && c.s.k < 5.5)) return null;
      return { score: 0.96, evidence: ['地高辛暴露伴心肌毒性', `心率 ${c.s.hr} 次/分，血钾 ${c.s.k} mmol/L`] };
    },
  },
  {
    id: 'mtxDelayed', name: '甲氨蝶呤延迟清除', priority: 93, tags: ['mtxDelayed', 'renal'],
    diff: ['急性肾损伤', '容量不足'],
    test(c) {
      if (!(c.flag('mtxLevel') > 1 && c.flag('mtxHoursAtArrival') >= 24 && c.s.cr > 130)) return null;
      return { score: 0.96, evidence: ['高剂量甲氨蝶呤治疗后仍有药物蓄积', `肌酐 ${c.s.cr} µmol/L`] };
    },
  },

  /* ===== 心律失常 / 骤停 ===== */
  {
    id: 'vf', name: '心室颤动', priority: 100,
    tags: ['vf', 'arrhythmia', 'arrest'],
    diff: ['室性心动过速', '尖端扭转型室速', '心电图伪差'],
    test(c) {
      if (c.s.rhythm !== 'vf') return null;
      return {
        score: 1,
        evidence: ['心电图：心室颤动，无有效心室射血',
                   `意识 GCS ${c.s.gcs}，可触及大动脉搏动消失（推演）`],
      };
    },
  },
  {
    id: 'asystole', name: '心静止', priority: 99,
    tags: ['asystole', 'arrhythmia', 'arrest'],
    diff: ['心室颤动', '严重心动过缓', '心电图导联脱落'],
    test(c) {
      if (c.s.rhythm !== 'asystole') return null;
      return {
        score: 1,
        evidence: ['心电图：心电活动消失（心静止）', `意识 GCS ${c.s.gcs}`],
      };
    },
  },
  {
    id: 'atrialFibrillationRvr', name: '心房颤动伴快速心室率', priority: 92,
    tags: ['atrialFibrillationRvr', 'arrhythmia'], diff: ['心房扑动伴不同比例传导', '多源性房性心动过速'],
    test(c) {
      if (c.s.rhythm !== 'af' || c.s.hr < 110) return null;
      return { score: 0.94, evidence: ['心电节律绝对不齐，可见细小颤动波', `心室率 ${c.s.hr} 次/分`] };
    },
  },
  {
    id: 'avnrt', name: '房室结折返性心动过速', priority: 92,
    tags: ['avnrt', 'arrhythmia'], diff: ['房室折返性心动过速', '房性心动过速'],
    test(c) {
      if (c.s.rhythm !== 'avnrt') return null;
      return { score: 0.94, evidence: ['规则窄 QRS 心动过速，P 波藏于 QRS 末端或紧随其后', `心室率 ${c.s.hr} 次/分`] };
    },
  },
  {
    id: 'completeHeartBlock', name: '三度房室传导阻滞', priority: 96,
    tags: ['completeHeartBlock', 'arrhythmia'], diff: ['高度房室传导阻滞', '窦性心动过缓'],
    test(c) {
      if (c.s.rhythm !== 'complete_block') return null;
      const evidence = ['房室分离，P 波与 QRS 各自规则', `心室率 ${c.s.hr} 次/分`];
      if (c.S.paced) evidence.push('起搏尖峰后可见心室电捕获');
      return { score: 0.97, evidence };
    },
  },
  {
    id: 'monomorphicVt', name: '单形性室性心动过速', priority: 98,
    tags: ['monomorphicVt', 'arrhythmia'], diff: ['室上性心动过速伴差异传导', '预激性心动过速'],
    test(c) {
      if (c.s.rhythm !== 'monomorphic_vt' && c.s.rhythm !== 'pulseless_vt') return null;
      const evidence = ['规则宽 QRS 心动过速，各搏形态一致', `心室率 ${c.s.hr} 次/分`];
      const pulse = c.S.centralPulseCheck;
      if (pulse?.rhythm === c.s.rhythm) evidence.push(pulse.present ? '查体可触及中央动脉搏动' : '查体未触及中央动脉搏动');
      return { score: 0.98, evidence };
    },
  },
  {
    id: 'inferiorRvMi', name: '急性下壁 ST 段抬高型心肌梗死合并右室梗死', priority: 98,
    tags: ['inferiorRvMi', 'stemi', 'acs'], diff: ['孤立下壁心肌梗死', '急性肺栓塞'],
    test(c) {
      if (!rightVentricularInfarction(c)) return null;
      const right = c.observed('rightV4StElevation');
      const rvMotion = c.observed('rvHypokinesis');
      const evidence = ['II、III、aVF 导联 ST 段抬高伴镜像压低'];
      if (right) evidence.push('右胸导联 V4R 可见 ST 段抬高');
      if (rvMotion) evidence.push('超声见右室游离壁收缩减弱');
      return { score: 0.98, evidence };
    },
  },
  {
    id: 'stemi', name: '急性 ST 段抬高型心肌梗死', priority: 97,
    tags: ['stemi', 'acs'], diff: ['急性心包炎', '主动脉夹层累及冠脉'],
    test(c) {
      if (!c.observed('acuteStElevation') || rightVentricularInfarction(c)) return null;
      return { score: 0.97, evidence: ['12 导联心电图记录相邻导联 ST 段抬高'] };
    },
  },
  {
    id: 'nstemi', name: '非 ST 段抬高型心肌梗死', priority: 97,
    tags: ['nstemi', 'acs'], diff: ['不稳定型心绞痛', '其他原因导致的急性心肌损伤', '主动脉夹层'],
    test(c) {
      if (c.observed('acuteStElevation') || !c.observed('ischemicStDepression')) return null;
      const samples = CORONARY_EMERGENCIES?.troponinTrendSamples(c.S);
      if (!samples) return null;
      const evidence = [`两次高敏肌钙蛋白 I ${samples.map(report => report.values.troponin).join(' → ')} ng/L`,
        '12 导联记录缺血性 ST 段压低'];
      if (c.observed('regionalWallMotionAbnormality')) evidence.push('超声见左室节段性收缩减弱');
      return { score: 0.98, evidence };
    },
  },

  /* ===== 电解质 ===== */
  {
    id: 'highK', name: '高钾血症', priority: 90,
    tags: ['highK', 'electrolyte', 'hyperkalemia'],
    diff: ['急性肾损伤', '横纹肌溶解', '代谢性酸中毒', '标本溶血'],
    test(c) {
      const k = c.s.k;
      if (k < 5.5) return null;
      let sc = k >= 7 ? 0.95 : k >= 6.5 ? 0.88 : k >= 6 ? 0.74 : 0.60;
      const ev = [`血钾 ${k} mmol/L（≥ 5.5）`];
      if (k >= 6.5) ev.push('心电图（推演）：T 波高尖、QRS 增宽');
      if (c.s.ph < 7.30) { sc += 0.03; ev.push(`pH ${c.s.ph}，酸中毒促进钾向细胞外转移`); }
      if (c.s.cr > 200 || c.s.uo < 0.5) {
        sc += 0.03;
        ev.push(`肌酐 ${c.s.cr} µmol/L，尿量 ${c.s.uoHourly} mL/h，肾脏排钾减少`);
      }
      if (isArrest(c.s) && k >= 6.5) {
        sc = Math.max(sc, 0.96);
        ev.push('已出现恶性心律失常，符合高钾的心肌毒性');
      }
      return { score: clamp(sc, 0, 0.97), evidence: ev.slice(0, 5) };
    },
  },
  {
    id: 'lowK', name: '低钾血症', priority: 64,
    tags: ['lowK', 'electrolyte', 'hypokalemia'],
    diff: ['低镁血症', '代谢性碱中毒', '胰岛素过量'],
    test(c) {
      const k = c.s.k;
      if (k >= 3.5) return null;
      let sc = k < 3.0 ? 0.80 : 0.55;
      const ev = [`血钾 ${k} mmol/L（< 3.5）`];
      if (c.s.ph > 7.45) { sc += 0.04; ev.push(`pH ${c.s.ph}，碱中毒促进钾内移`); }
      if (c.givenAny(['insulin', 'salbutamol'], ['胰岛素', '沙丁胺醇'])) {
        sc += 0.05; ev.push('近期使用胰岛素/β₂ 激动剂');
      }
      return { score: clamp(sc, 0, 0.9), evidence: ev };
    },
  },
  {
    id: 'highNa', name: '高钠血症', priority: 58,
    tags: ['highNa', 'electrolyte', 'sodium'],
    diff: ['尿崩症', '脱水', '高渗液输注过多'],
    test(c) {
      const na = c.s.na;
      if (na <= 145) return null;
      return {
        score: clamp(0.55 + (na - 145) * 0.02, 0.55, 0.88),
        evidence: [`血钠 ${na} mmol/L（> 145）`,
                   `意识 GCS ${c.s.gcs}，尿量 ${c.s.uoHourly} mL/h`],
      };
    },
  },
  {
    id: 'lowNa', name: '低钠血症', priority: 72,
    tags: ['lowNa', 'electrolyte', 'sodium'],
    diff: ['抗利尿激素分泌异常', '心力衰竭稀释性低钠', '利尿剂相关低钠'],
    test(c) {
      const na = c.s.na;
      if (na >= 135) return null;
      let sc = na < 120 ? 0.90 : na < 125 ? 0.82 : na < 130 ? 0.68 : 0.52;
      const ev = [`血钠 ${na} mmol/L（< 135）`];
      if (na < 125) ev.push(`意识 GCS ${c.s.gcs}，提示低钠性脑病风险`);
      return { score: sc, evidence: ev };
    },
  },

  /* ===== 酸碱失衡（非特异，分数低于具体病因） ===== */
  {
    id: 'metAcid', name: '代谢性酸中毒', priority: 55,
    tags: ['metAcidosis', 'acidBase'],
    diff: ['糖尿病酮症酸中毒', '乳酸酸中毒', '急性肾损伤', '中毒'],
    test(c) {
      const ab = c.ab;
      if (!ab || ab.ma < 0.35) return null;
      const sc = clamp(0.40 + 0.42 * ab.ma, 0, 0.82);
      const ev = [`pH ${c.s.ph}`, `HCO₃⁻ ${c.s.hco3} mmol/L`];
      if (ab.ag > 16) ev.push(`阴离子间隙 ${ab.ag} mmol/L（> 16）`);
      if (c.s.lac > 2) ev.push(`乳酸 ${c.s.lac} mmol/L，提示组织低灌注或代谢紊乱`);
      return { score: sc, evidence: ev.slice(0, 5) };
    },
  },
  {
    id: 'metAlk', name: '代谢性碱中毒', priority: 50,
    tags: ['metAlkalosis', 'acidBase'],
    diff: ['呕吐/胃液丢失', '利尿剂过量', '低钾血症'],
    test(c) {
      const ab = c.ab;
      if (!ab || ab.mk < 0.35) return null;
      return {
        score: clamp(0.40 + 0.40 * ab.mk, 0, 0.80),
        evidence: [`pH ${c.s.ph}`, `HCO₃⁻ ${c.s.hco3} mmol/L`, `PaCO₂ ${c.s.paco2} mmHg`],
      };
    },
  },
  {
    id: 'respAcid', name: '呼吸性酸中毒', priority: 52,
    tags: ['respAcidosis', 'acidBase'],
    diff: ['阿片类药物过量', 'COPD 急性加重', '呼吸肌疲劳', '气道梗阻'],
    test(c) {
      const ab = c.ab;
      if (!ab || ab.ra < 0.35) return null;
      return {
        score: clamp(0.40 + 0.42 * ab.ra, 0, 0.85),
        evidence: [`PaCO₂ ${c.s.paco2} mmHg`, `pH ${c.s.ph}`,
                   `呼吸 ${c.s.rr} 次/分，${spo2Evidence(c.s)}`],
      };
    },
  },
  {
    id: 'respAlk', name: '呼吸性碱中毒', priority: 48,
    tags: ['respAlkalosis', 'acidBase'],
    diff: ['焦虑性过度通气', '脓毒症早期', '急性肺栓塞', '高热'],
    test(c) {
      const ab = c.ab;
      if (!ab || ab.rk < 0.35) return null;
      return {
        score: clamp(0.38 + 0.40 * ab.rk, 0, 0.80),
        evidence: [`PaCO₂ ${c.s.paco2} mmHg`, `pH ${c.s.ph}`,
                   `呼吸 ${c.s.rr} 次/分`],
      };
    },
  },

  /* ===== 糖代谢 ===== */
  {
    id: 'dka', name: '糖尿病酮症酸中毒', priority: 93,
    tags: ['dka', 'hyperglycemia', 'metAcidosis', 'ketosis', 'acidBase'],
    diff: ['高渗高血糖状态', '乳酸酸中毒', '饥饿性酮症', '酒精性酮症酸中毒'],
    test(c) {
      const { s, S } = c;
      const knownDiabetes = Boolean(S.cas?.diabetesType) ||
        S.cas?.comorbidities?.some(name => /^(?:[12]\s*型\s*)?糖尿病$/.test(name));
      if (s.glu < 11.1 && !knownDiabetes) return null;
      const lowPh = s.ph < 7.30;
      const lowBicarbonate = s.hco3 < 18;
      if (!lowPh && !lowBicarbonate) return null;
      const ketone = dkaKetoneEvidence(S);
      if (!ketone) return null;

      const evidence = [`血糖 ${s.glu} mmol/L`, `pH ${s.ph}`, `HCO₃⁻ ${s.hco3} mmol/L`, ketone];
      if (s.glu < 11.1) evidence.push('既往有糖尿病');
      const score = 0.86 + (lowPh && lowBicarbonate ? 0.10 : 0);
      return { score, evidence };
    },
  },
  {
    id: 'hypoglycemia', name: '低血糖', priority: 80,
    tags: ['hypoglycemia', 'glucose'],
    diff: ['胰岛素过量', '肾上腺皮质功能不全', '脓毒症', '肝衰竭'],
    test(c) {
      const glu = c.s.glu;
      if (glu >= 3.9) return null;
      let sc = glu < 2.2 ? 0.93 : glu < 3.0 ? 0.84 : 0.62;
      const ev = [`血糖 ${glu} mmol/L（< 3.9）`];
      if (c.s.gcs < 12) { sc += 0.04; ev.push(`意识 GCS ${c.s.gcs}，低血糖脑病可能`); }
      if (c.givenAny(['insulin'], ['胰岛素'])) ev.push('近期使用胰岛素');
      return { score: clamp(sc, 0, 0.97), evidence: ev };
    },
  },
  {
    id: 'hyperglycemia', name: '高血糖', priority: 45,
    tags: ['hyperglycemia', 'glucose'],
    diff: ['糖尿病酮症酸中毒', '高渗高血糖状态', '应激性高血糖'],
    test(c) {
      const glu = c.s.glu;
      if (glu <= 11.1) return null;
      return {
        score: clamp(0.50 + (glu - 11.1) * 0.01, 0.50, 0.72),
        evidence: [`血糖 ${glu} mmol/L（> 11.1）`, `pH ${c.s.ph}，HCO₃⁻ ${c.s.hco3} mmol/L`],
      };
    },
  },

  /* ===== 休克 / 循环 ===== */
  {
    id: 'septicShock', name: '感染性休克', priority: 88,
    tags: ['sepsis', 'shock', 'infection'],
    diff: ['失血性休克', '心源性休克', '肾上腺危象', '甲状腺危象'],
    test(c) {
      const s = c.s;
      const inf = c.flag('infection');
      if (!(inf > 0)) return null;
      const systemic = inf * (root.MICROBIOLOGY?.systemicMultiplier(c.S) ?? 1);
      // 有感染灶的患者也可能仅有局部感染或短暂灌注异常。
      if (c.S.microbiology && (systemic < 0.25 || s.lac <= 2)) return null;
      if (c.S.microbiology && s.map >= 65 && s.sys >= 90) {
        const support = root.LIFE?.activeCirculationSupport?.(c.S);
        if (!support?.running?.length && !support?.timed?.length) return null;
      }
      const hyperosmolar = s.glu >= 30 && 2 * s.na + s.glu >= 320;
      const ketoacidosis = s.glu >= 13 && s.ph < 7.25 && s.hco3 <= 15;
      const adrenalPattern = s.na > 0 && s.na < 132 && s.k >= 5.5 && s.glu > 0 && s.glu < 3.9;
      if (systemic < 0.40 && (hyperosmolar || ketoacidosis || adrenalPattern)) return null;
      const fever = s.temp >= 38.3;
      const hypoperf = s.sys < 95 || s.lac > 2.5;
      const tachy = s.hr > 100;
      const noninfectiousHeat = heatExposure(c) || (c.flag('thyroidHeatDrive') ?? 0) > 0.20 ||
        (c.flag('seizure') ?? 0) > 0.2;
      if (!hypoperf || !tachy || (systemic <= 0.40 && (!fever || noninfectiousHeat))) return null;
      let sc = 0.68 + (s.lac > 4 ? 0.10 : 0) + (s.temp >= 39 ? 0.06 : 0)
             + (systemic > 0.50 ? 0.05 : 0);
      const ev = [`收缩压 ${s.sys} mmHg，心率 ${s.hr} 次/分`, `乳酸 ${s.lac} mmol/L`];
      if (num(s.temp) != null) ev.unshift(`体温 ${s.temp}℃`);
      return { score: clamp(sc, 0, 0.95), evidence: ev.slice(0, 5) };
    },
  },
  {
    id: 'hemorrhagicShock', name: '失血性休克', priority: 86,
    tags: ['bleed', 'shock', 'hemorrhage', 'anemia'],
    diff: ['感染性休克', '心源性休克', '稀释性凝血病', '过敏性休克'],
    test(c) {
      const s = c.s;
      if (s.hb >= 95) return null;
      if (!(s.sys < 95 || s.hr > 110 || s.hb < 80)) return null;
      const activeBleeding = c.S.bleedRate > 0;
      const bleedingHistory = c.logHas(/呕血|黑便|内镜下止血成功|出血点已控制|外出血明显减少/);
      if (!activeBleeding && !bleedingHistory) return null;
      let sc = 0.62 + (s.hb < 80 ? 0.10 : 0) + (s.sys < 90 ? 0.08 : 0)
             + (s.lac > 2 ? 0.05 : 0);
      const ev = [`血红蛋白 ${s.hb} g/L（< 95）`, `收缩压 ${s.sys} mmHg，心率 ${s.hr} 次/分`,
                 `乳酸 ${s.lac} mmol/L`];
      ev.push(activeBleeding ? '存在持续失血' : '病史或处置记录有近期失血证据');
      return { score: clamp(sc, 0, 0.95), evidence: ev.slice(0, 5) };
    },
  },
  {
    id: 'tamponade', name: '急性心包填塞', priority: 88,
    tags: ['tamponade', 'shock'], diff: ['张力性气胸', '急性肺栓塞'],
    test(c) {
      const { s, S } = c;
      if (!(S.tamponade > 0.3 && S.cvp > 9 && (s.sys < 95 || s.sys - s.dia < 25))) return null;
      return { score: 0.90, evidence: ['心包内压升高', `中心静脉压 ${Math.round(S.cvp)} mmHg`,
        `收缩压 ${s.sys} mmHg，脉压 ${s.sys - s.dia} mmHg`] };
    },
  },
  {
    id: 'seizure', name: '癫痫持续状态', priority: 95,
    tags: ['seizure', 'neurologic'], diff: ['晕厥伴短暂抽搐', '低血糖相关抽搐', '中毒相关抽搐'],
    test(c) {
      const history = [c.S.intake?.chief, ...(c.S.intake?.known || [])].filter(fact =>
        ['chief', 'present', 'prehospital'].includes(fact?.section));
      const convulsionDuration = /(?:持续(?:抽搐|惊厥)|(?:抽搐|惊厥)持续)\s*(?:约|超过|已达|至少)?\s*(\d+)\s*分钟/;
      const prolonged = history.some(fact => Number(fact.text?.match(convulsionDuration)?.[1]) >= 5);
      const onset = history.some(fact => fact.minutesBefore >= 5 && /开始持续(?:抽搐|惊厥)/.test(fact.text));
      const ongoing = reportedFinding(c, ['neuro'], /肢体活动/, item => /持续肢体抽搐/.test(item.value));
      if (!prolonged && !(onset && ongoing)) return null;
      const evidence = [prolonged ? '病史记录本次持续抽搐至少 5 分钟' : '病史记录持续抽搐在至少 5 分钟前开始'];
      if (ongoing) evidence.push('神经查体记录持续肢体抽搐');
      return { score: ongoing ? 0.98 : 0.94, evidence };
    },
  },
  {
    id: 'intracranialHematoma', name: '颅内血肿伴颅压升高', priority: 88,
    tags: ['tbi', 'icp'], diff: ['其他颅内占位', '弥漫性脑水肿'],
    test(c) {
      const { s, S } = c;
      if (!(S.hematoma > 0.25 && S.icp > 0.6 && s.gcs < 14)) return null;
      return { score: 0.90, evidence: ['存在颅内血肿，颅内压升高', `意识 GCS ${s.gcs}`] };
    },
  },
  {
    id: 'cardiogenicShock', name: '心源性休克', priority: 82,
    tags: ['cardiogenic', 'shock', 'heartFailure'],
    diff: ['急性心肌梗死', '心包填塞', '急性肺栓塞', '严重心律失常'],
    test(c) {
      const s = c.s;
      if (s.ef >= 45 || s.sys >= 90) return null;
      let sc = 0.68 + (s.ef < 35 ? 0.08 : 0) + (spo2Below(s, 90) ? 0.05 : 0);
      const ev = [`射血分数 ${s.ef}%（< 45%）`, `收缩压 ${s.sys} mmHg（< 90）`,
                 `意识 GCS ${s.gcs}，尿量 ${s.uoHourly} mL/h`];
      return { score: clamp(sc, 0, 0.9), evidence: ev };
    },
  },
  {
    id: 'acuteLVF', name: '急性左心衰', priority: 84,
    tags: ['edema', 'heartFailure', 'dyspnea'],
    diff: ['COPD 急性加重', '急性肺栓塞', '肺炎', '急性呼吸窘迫综合征'],
    test(c) {
      const s = c.s;
      const lw = num(c.S?.lungWater) ?? num(s.lungWater);
      const edema = DIAGNOSTICS.pulmonaryCongestionGrade(lw) > 0;
      const wedge = num(c.S?.pcwp);
      if (s.ef >= 48 && !(edema && wedge > 18)) return null;
      if (!(edema || spo2Below(s, 93) || s.rr > 26)) return null;
      let sc = (edema ? 0.78 : 0.72) + (spo2Below(s, 88) ? 0.08 : 0)
             + (s.rr > 30 ? 0.04 : 0) + (s.sys < 100 ? 0.03 : 0);
      const ev = [];
      if (edema) ev.push(`肺水指数 ${lw.toFixed(2)}，提示肺淤血`);
      if (edema && wedge > 18) ev.push(`肺毛细血管楔压 ${Math.round(wedge)} mmHg，提示左心充盈压升高`);
      ev.push(`射血分数 ${s.ef}%`, `${spo2Evidence(s)}，呼吸 ${s.rr} 次/分`,
              `收缩压 ${s.sys} mmHg`);
      if (s.uo < 0.5) ev.push(`尿量 ${s.uoHourly} mL/h，容量负荷可能过重`);
      return { score: clamp(sc, 0, 0.94), evidence: ev.slice(0, 5) };
    },
  },
  {
    id: 'pe', name: '急性肺栓塞', priority: 76,
    tags: ['pe', 'thrombosis', 'shock'],
    diff: ['急性左心衰', '肺炎', '气胸', '急性冠脉综合征'],
    test(c) {
      const s = c.s;
      const pvr = num(s.pvr), shunt = num(s.shunt);
      const src = (c.S && c.S.shuntSrc) || {};
      const clotShunt = num(src.clot) || 0;
      const elevatedPvr = pvr != null && pvr > 6;
      const elevatedClotShunt = clotShunt > 0.10;
      // 张力性气胸本身即可抬高肺血管阻力；合并时保留血栓本身的证据。
      if (c.S?.tensionPTX > 0.05 && !(c.S?.clot > 0.1 || elevatedClotShunt)) return null;
      const direct = elevatedPvr || elevatedClotShunt;
      const pattern = spo2Below(s, 90) && s.hr > 115 && s.sys < 95
        && s.ef >= 45 && s.ef <= 68 && num(s.temp) != null && s.temp < 38 && s.rr > 24;
      if (!direct && !pattern) return null;
      let sc = direct ? 0.80 : 0.76;
      if (pvr != null && pvr > 8) sc += 0.05;
      if (pvr != null && pvr > 10) sc += 0.03;
      if (clotShunt > 0.15) sc += 0.04;
      if (!direct) sc += (s.ef <= 58 ? 0.05 : 0) + (s.lac > 2 ? 0.03 : 0);
      const ev = [`${spo2Evidence(s)}，呼吸 ${s.rr} 次/分`,
                  `心率 ${s.hr} 次/分，收缩压 ${s.sys} mmHg`];
      if (elevatedPvr) ev.push(`肺血管阻力 ${pvr}（> 6，提示肺循环梗阻）`);
      if (elevatedClotShunt) ev.push(`血栓相关分流 ${(clotShunt * 100).toFixed(0)}%`);
      if (shunt != null && shunt > 0) ev.push(`肺内分流 ${(shunt * 100).toFixed(0)}%`);
      if (!direct) ev.push(`射血分数 ${s.ef}%，体温 ${s.temp}℃`);
      return { score: clamp(sc, 0, 0.94), evidence: ev.slice(0, 5) };
    },
  },
  {
    id: 'acuteRespFailure', name: '急性呼吸衰竭', priority: 70,
    tags: ['respFailure', 'hypoxia'],
    diff: ['急性肺栓塞', '气胸', '哮喘持续状态', '阿片类药物过量'],
    test(c) {
      const s = c.s;
      const hypox = spo2Below(s, 90) || s.pao2 < 60;
      if (!(hypox && (s.rr > 28 || s.pao2 < 60))) return null;
      let sc = 0.62 + (spo2Below(s, 85) ? 0.08 : 0) + (s.rr > 32 ? 0.05 : 0);
      return {
        score: clamp(sc, 0, 0.85),
        evidence: [`${spo2Evidence(s)}，PaO₂ ${s.pao2} mmHg`, `呼吸 ${s.rr} 次/分`,
                   `PaCO₂ ${s.paco2} mmHg，pH ${s.ph}`],
      };
    },
  },
  {
    id: 'asthma', name: '支气管哮喘急性发作', priority: 74,
    tags: ['asthma', 'bronchospasm', 'respFailure'],
    diff: ['急性左心衰', '急性肺栓塞', '异物吸入', 'COPD 急性加重'],
    test(c) {
      const s = c.s;
      if (!spo2Below(s, 92) || s.rr < 24) return null;
      if (s.ef < 65 || s.temp >= 38.5) return null;
      /* 肺循环梗阻或肺水肿时，喘鸣样表现不应误判为单纯气道痉挛 */
      if (num(s.pvr) != null && num(s.pvr) > 6) return null;
      if (num(s.shunt) != null && num(s.shunt) > 0.15) return null;
      if (num(s.lungWater) != null && num(s.lungWater) > 0.30) return null;
      const ob = c.flag('airwayResistance') != null ? c.flag('airwayResistance') : c.flag('obstruct');
      const vdvt = root.LIFE?.effectiveDeadSpace?.(c.S) ?? c.flag('vdvt');
      const airwayEvidence = (ob != null && ob > 0.25)
        || (vdvt != null && vdvt > 0.55)
        || c.logHas(/喘鸣|哮鸣|喘息|哮喘|COPD/);
      if (!airwayEvidence) return null;   // 没有气道痉挛证据时，归入急性呼吸衰竭而不是哮喘
      let sc = 0.65 + (s.rr >= 30 ? 0.08 : 0) + (spo2Below(s, 88) ? 0.08 : 0)
             + (ob != null && ob > 0.30 ? 0.10 : 0);
      const ev = [`${spo2Evidence(s)}，呼吸 ${s.rr} 次/分`, `射血分数 ${s.ef}%（心功能不支持肺水肿）`];
      if (num(s.temp) != null) ev.push(`体温 ${s.temp}℃`);
      if (ob != null) ev.push(`气道痉挛程度 ${Math.round(ob * 100)}%`);
      return { score: clamp(sc, 0, 0.93), evidence: ev.slice(0, 5) };
    },
  },
  {
    id: 'urinaryRetention', name: '急性尿潴留', priority: 80,
    tags: ['urinaryRetention', 'urinary'], diff: ['急性肾损伤所致少尿', '神经源性膀胱'],
    test(c) {
      const drained = c.logHas(/引流潴留尿液/);
      const distended = reportedFinding(c, ['abdomen'], /耻骨上区/, item => /可触及充盈膀胱/.test(item.value));
      const unableToVoid = documentedHistory(c, /(?:无法|不能)自行排尿/);
      if (!drained && !(distended && unableToVoid)) return null;
      return { score: 0.93, evidence: [drained ? '导尿处置记录引流潴留尿液' : '病史记录无法自行排尿，查体触及充盈膀胱'] };
    },
  },
  {
    id: 'htnEmergency', name: '高血压急症', priority: 68,
    tags: ['htn', 'hypertensiveEmergency'],
    diff: ['脑出血', '蛛网膜下腔出血', '子痫', '焦虑性血压升高'],
    test(c) {
      const s = c.s;
      if (s.sys < 180 && s.map < 130) return null;
      let sc = 0.70 + (s.sys > 200 ? 0.08 : 0) + (s.map > 150 ? 0.06 : 0)
             + (s.gcs < 13 ? 0.05 : 0);
      const ev = [`收缩压 ${s.sys} mmHg，平均动脉压 ${s.map} mmHg`];
      if (s.gcs < 14) ev.push(`意识 GCS ${s.gcs}，提示高血压脑病`);
      return { score: clamp(sc, 0, 0.9), evidence: ev };
    },
  },

  /* ===== 中毒 / 内分泌 ===== */
  {
    id: 'co', name: '一氧化碳中毒', priority: 89,
    tags: ['co', 'tox', 'dysoxia'],
    diff: ['烟雾吸入伴其他中毒', '低氧性损伤', '急性冠脉综合征'],
    test(c) {
      // 与本模拟的 COHb 恢复门槛一致。脉搏血氧读数不参与判定。
      const coHb = c.flag('coHb');
      if (!(coHb > 0.10)) return null;
      return {
        score: clamp(0.75 + coHb * 0.30, 0.78, 0.94),
        evidence: [`模拟碳氧血红蛋白 ${Math.round(coHb * 100)}%`, `意识 GCS ${c.s.gcs}`],
      };
    },
  },
  {
    id: 'opioidOD', name: '阿片类药物过量', priority: 91,
    tags: ['opioid', 'tox', 'respDepression'],
    diff: ['有机磷中毒', '苯二氮卓过量', '低血糖', '脑卒中'],
    test(c) {
      const s = c.s;
      const exp = c.givenAny(
        ['morphine', 'fentanyl', 'oxycodone', 'hydrocodone', 'codeine', 'tramadol', 'heroin', 'methadone'],
        ['吗啡', '芬太尼', '羟考酮', '可待因', '曲马多', '海洛因', '美沙酮'])
        || c.S.opioidTox === true || (c.flag('opioidDepress') ?? 0) > 0.20;
      const sedated = root.LIFE?.benzodiazepineExposure?.(c.S).sedated;
      const pattern = s.rr <= 10 && s.gcs <= 9;
      if (!exp && !pattern) return null;
      if (!exp && (sedated || myxedemaPattern(c))) return null;
      let sc = 0.55 + (pattern ? 0.25 : 0) + (exp ? 0.08 : 0)
             + (spo2Below(s, 90) ? 0.05 : 0) + (s.rr < 6 ? 0.05 : 0);
      const ev = [`呼吸 ${s.rr} 次/分，意识 GCS ${s.gcs}`];
      if (exp) ev.push('用药/暴露记录提示阿片类物质');
      if (spo2Below(s, 92)) ev.push(`${spo2Evidence(s)}，存在低氧`);
      return { score: clamp(sc, 0, 0.97), evidence: ev };
    },
  },
  {
    id: 'organophosphate', name: '有机磷中毒', priority: 89,
    tags: ['organophosphate', 'tox', 'cholinergic'],
    diff: ['阿片类药物过量', '氨基甲酸酯中毒', '胆碱能危象', '急性胃肠炎'],
    test(c) {
      const s = c.s;
      const exp = c.givenAny(['organophosphate', 'parathion', 'malathion', 'dimethoate'],
                             ['有机磷', '敌敌畏', '乐果', '对硫磷'])
        || (num(c.tox.op) || 0) > 0
        || (c.flag('opTox') != null && c.flag('opTox') > 0.25);
      const cholinergic = s.hr < 62 && spo2Below(s, 93) && s.gcs < 15
        && s.rr >= 12 && num(s.temp) != null && s.temp < 38.5;
      if (!exp && !cholinergic) return null;
      let sc = exp ? 0.72 : 0.55;
      sc += (s.hr < 55 ? 0.08 : 0) + (spo2Below(s, 88) ? 0.06 : 0)
          + (c.flag('opTox') != null && c.flag('opTox') > 0.40 ? 0.08 : 0)
          + (cholinergic ? 0.06 : 0);
      const ev = [`心率 ${s.hr} 次/分，${spo2Evidence(s)}，意识 GCS ${s.gcs}`];
      if (exp) ev.push('暴露记录/毒物检测提示有机磷');
      ev.push('毒蕈碱样表现（推演）：分泌物增多、瞳孔缩小、支气管痉挛');
      return { score: clamp(sc, 0, 0.96), evidence: ev.slice(0, 5) };
    },
  },
  {
    id: 'benzoOD', name: '苯二氮卓过量', priority: 78,
    tags: ['benzo', 'tox', 'overdose'],
    diff: ['阿片类药物过量', '酒精中毒', '低血糖', '脑血管意外'],
    test(c) {
      const s = c.s;
      if (!root.LIFE?.benzodiazepineExposure?.(c.S).overdose) return null;
      const sc = 0.75 + (s.gcs < 10 ? 0.10 : 0) + (s.rr < 10 ? 0.05 : 0);
      const ev = ['当前苯二氮卓镇静负荷偏高', `意识 GCS ${s.gcs}，呼吸 ${s.rr} 次/分`];
      return { score: clamp(sc, 0, 0.94), evidence: ev };
    },
  },
  {
    id: 'apapOD', name: '对乙酰氨基酚中毒', priority: 77,
    tags: ['apap', 'tox', 'liver'],
    diff: ['病毒性肝炎', '酒精性肝病', '其他药物性肝损伤', '急性肾损伤'],
    test(c) {
      const s = c.s;
      const exposure = root.LIFE?.acetaminophenExposure?.(c.S);
      const dmg = c.flag('apapDamage');
      const gsh = num(s.gsh), napqi = num(s.napqi);
      const hepato = num(s.hepato) != null ? num(s.hepato) : num(s.hepatotox);
      const metabolic = (gsh != null && gsh < 0.60) || (napqi != null && napqi > 0.05)
        || (hepato != null && hepato > 0.01);
      const specificInjury = (dmg != null && dmg > 0.01) || (gsh != null && gsh < 0.60 && napqi != null && napqi > 0.05);
      if (!(exposure?.known || specificInjury || (exposure?.highRisk && metabolic))) return null;
      const sc = 0.65 + (exposure?.known || exposure?.highRisk ? 0.10 : 0) + clamp(dmg || 0, 0, 1) * 0.20
             + (metabolic ? 0.10 : 0);
      const ev = [];
      if (exposure?.known) ev.push('入院病史记录对乙酰氨基酚过量');
      if (exposure?.mg24h > 0) ev.push(`近 24 小时病房给药 ${Math.round(exposure.mg24h)} mg`);
      else if (metabolic) ev.push('毒物代谢指标提示对乙酰氨基酚肝毒性通路激活');
      if (dmg != null) ev.push(`肝毒性累积 ${Math.round(dmg * 100)}%`);
      if (gsh != null && gsh < 0.60) ev.push(`谷胱甘肽储备 ${gsh.toFixed(2)}（< 0.60，解毒能力耗竭）`);
      if (napqi != null && napqi > 0.05) ev.push(`NAPQI 蓄积 ${napqi.toFixed(2)}`);
      if (hepato != null && hepato > 0.01) ev.push(`肝细胞损伤 ${(hepato * 100).toFixed(0)}%`);
      if (s.cr > 130) ev.push(`肌酐 ${s.cr} µmol/L，出现肝肾联合损伤`);
      return { score: clamp(sc, 0, 0.94), evidence: ev.slice(0, 5) };
    },
  },
  {
    id: 'heatstroke', name: '热射病', priority: 89,
    tags: ['heatstroke', 'hyperthermia'],
    diff: ['甲状腺危象', '感染性休克', '抗胆碱能中毒'],
    test(c) {
      const s = c.s, temp = c.flag('temp');
      if (temp == null || !(s.gcs >= 3 && s.gcs < 14)) return null;
      const prehospitalTemp = c.flag('heatstrokePrehospitalTemp');
      if (temp < 39.5 && prehospitalTemp >= 40) {
        return { score: 0.90, evidence: [`院前高温暴露后核心体温 ${prehospitalTemp.toFixed(1)}℃`,
          `院前已降温，当前 ${s.temp}℃，仍有意识障碍（GCS ${s.gcs}）`] };
      }
      if (temp < 39.5 || !heatExposure(c)) return null;
      const score = 0.83 + (temp >= 40 ? 0.07 : 0) + (s.gcs <= 12 ? 0.04 : 0);
      return { score, evidence: ['高温暴露或热负荷升高', `体温 ${s.temp}℃，意识 GCS ${s.gcs}`] };
    },
  },
  {
    id: 'myxedema', name: '甲减危象', priority: 89,
    tags: ['myxedema', 'endocrine', 'hypothermia'],
    diff: ['阿片类药物过量', '原发性低体温', '肾上腺危象'],
    test(c) {
      if (!myxedemaPattern(c)) return null;
      const s = c.s;
      const score = 0.83 + (c.S.temp < 35 ? 0.06 : 0) + (s.gcs <= 9 ? 0.04 : 0);
      return { score, evidence: ['甲状腺激素不足（推演）', `体温 ${s.temp}℃，意识 GCS ${s.gcs}`,
        `心率 ${s.hr} 次/分，呼吸 ${s.rr} 次/分`] };
    },
  },
  {
    id: 'thyroidStorm', name: '甲状腺危象', priority: 83,
    tags: ['thyroid', 'endocrine', 'hyperthermia'],
    diff: ['感染性休克', '恶性高热', '抗胆碱能中毒', '嗜铬细胞瘤危象'],
    test(c) {
      const s = c.s;
      if (num(s.temp) == null || s.temp < 39.0 || s.hr < 125) return null;
      if (s.ef < 85) return null;
      const inf = c.flag('infection');
      if (inf != null && inf > 0.45) return null;
      let sc = 0.68 + (s.temp >= 39.5 ? 0.10 : 0) + (s.hr >= 140 ? 0.08 : 0)
             + (s.gcs < 14 ? 0.04 : 0);
      const ev = [`体温 ${s.temp}℃，心率 ${s.hr} 次/分`,
                 `射血分数 ${s.ef}%（高动力循环）`, `意识 GCS ${s.gcs}`];
      return { score: clamp(sc, 0, 0.95), evidence: ev };
    },
  },
  {
    id: 'anaphylaxis', name: '过敏反应', priority: 79,
    tags: ['anaphylaxis', 'shock', 'allergy'],
    diff: ['感染性休克', '血管迷走性晕厥', '哮喘急性发作'],
    test(c) {
      const a = c.flag('anaphyl');
      if (a == null || a <= 0.15) return null;
      const s = c.s;
      let sc = 0.66 + clamp(a, 0, 1) * 0.18
             + (s.sys < 90 ? 0.06 : 0) + (spo2Below(s, 92) ? 0.04 : 0);
      const ev = [`过敏反应程度 ${Math.round(a * 100)}%`,
                 `收缩压 ${s.sys} mmHg，${spo2Evidence(s)}`];
      return { score: clamp(sc, 0, 0.94), evidence: ev };
    },
  },

  /* ===== 肾脏 ===== */
  {
    id: 'aki', name: '急性肾损伤', priority: 60,
    tags: ['aki', 'renal'],
    diff: ['慢性肾脏病急性加重', '肾前性氮质血症', '尿路梗阻'],
    test(c) {
      const s = c.s;
      if (s.cr < 200) return null;
      let sc = 0.52 + (s.cr > 300 ? 0.10 : 0) + (s.uo < 0.5 ? 0.06 : 0);
      const ev = [`肌酐 ${s.cr} µmol/L（> 200）`, `尿量 ${s.uoHourly} mL/h`];
      if (s.k > 5.0) ev.push(`血钾 ${s.k} mmol/L，排钾受影响`);
      return { score: clamp(sc, 0, 0.8), evidence: ev };
    },
  },
];

/* ---------------- 分级 ---------------- */
function severityOf(s, temp) {
  const measuredTemp = num(temp) != null;
  const severeTemp = measuredTemp && (root.LIFE?.temperatureStatus
    ? root.LIFE.temperatureStatus(temp) === 'crit' : temp < 35 || temp >= 39.5);
  if (isArrest(s) || s.k > 7 || s.sys < 70 || spo2Below(s, 80)
      || s.gcs <= 6 || s.ph < 6.95) return 'critical';
  if (s.k > 6.0 || s.k < 2.8 || s.na < 120 || s.ca >= 1.75 || s.sys < 85 || spo2Below(s, 88)
      || s.gcs <= 9 || s.ph < 7.15 || s.hco3 < 10 || s.lac > 4 || severeTemp
      || s.hb < 80 || s.cr > 350
      || (num(s.gsh) != null && num(s.gsh) < 0.25)
      || (num(s.napqi) != null && num(s.napqi) > 0.50)
      || (num(s.hepato) != null && num(s.hepato) > 0.40)) return 'severe';
  if (s.k > 5.5 || s.k < 3.2 || s.na > 148 || s.na < 130
      || s.ph < 7.32 || s.ph > 7.46 || s.hco3 < 20 || spo2Below(s, 94)
      || s.sys < 100 || s.gcs < 14 || s.glu < 3.9 || s.glu > 13
      || s.lac > 2.5 || (measuredTemp && (temp < 36 || temp > 38.5)) || s.cr > 200 || s.hb < 100
      || s.uo < 0.5 || s.hr > 130 || s.hr < 50 || s.rr > 28 || s.rr < 10
      || (num(s.gsh) != null && num(s.gsh) < 0.60)
      || (num(s.napqi) != null && num(s.napqi) > 0.05)
      || (num(s.hepato) != null && num(s.hepato) > 0.01)) {
    return 'moderate';
  }
  return 'mild';
}

/* ---------------- 分类主函数 ---------------- */

/* 一次遭遇里同时成立的所有诊断（用于双病理建档）；minScore 默认 0.55 */
function classifyAll(S, minScore) {
  const min = (minScore == null) ? 0.55 : minScore;
  if (!S || typeof S !== 'object') return [];
  const c = buildContext(S);
  const hits = [];
  for (const r of RULES) {
    try {
      const out = r.test(c);
      if (out && out.score > 0) {
        hits.push({ rule: r, score: clamp(out.score, 0, 1),
                    evidence: Array.isArray(out.evidence) ? out.evidence.filter(Boolean) : [] });
      }
    } catch (e) { /* 单条失败不影响整体 */ }
  }
  hits.sort((a, b) => b.score - a.score || b.rule.priority - a.rule.priority);

  const sev = severityOf(c.s, S.temp);
  const seen = new Set();
  const out = [];
  for (const h of hits) {
    if (h.score < min) continue;
    if (seen.has(h.rule.name)) continue;
    seen.add(h.rule.name);
    out.push({
      primary: h.rule.name,
      primaryId: h.rule.id,
      name: h.rule.name,
      confidence: Math.round(h.score * 100) / 100,
      evidence: h.evidence,
      differential: (h.rule.diff || []).slice(0, 3),
      severity: sev,
      tags: (h.rule.tags || []).slice(),
      acidBase: abSummary(c.ab),
    });
  }
  return out;
}

function classify(S) {
  if (!S || typeof S !== 'object') {
    return {
      primary: '无明确急性诊断', confidence: 0.2,
      evidence: ['无可用状态数据'], differential: [], severity: 'mild', tags: ['stable'],
    };
  }

  const c = buildContext(S);
  const hits = [];
  for (const r of RULES) {
    try {
      const out = r.test(c);
      if (out && out.score > 0) {
        hits.push({
          rule: r,
          score: clamp(out.score, 0, 1),
          evidence: Array.isArray(out.evidence) ? out.evidence.filter(Boolean) : [],
        });
      }
    } catch (e) { /* 单条规则失败不影响整体 */ }
  }
  hits.sort((a, b) => b.score - a.score || b.rule.priority - a.rule.priority);

  const top = hits[0];
  if (!top || top.score < 0.35) {
    const sev = severityOf(c.s, S.temp);
    const abName = c.ab.primary ? c.ab.primary.name : null;
    return {
      primary: abName || '无明确急性诊断',
      confidence: abName ? 0.45 : 0.30,
      evidence: abName
        ? [`pH ${c.s.ph}，HCO₃⁻ ${c.s.hco3} mmol/L，PaCO₂ ${c.s.paco2} mmHg`]
        : ['现有体征与化验尚未匹配到具体诊断'],
      differential: abName ? (c.ab.primary.diff || []).slice(0, 3) : ['早期中毒', '代偿期电解质紊乱'],
      severity: sev,
      tags: abName ? (c.ab.tags || []).slice() : (sev === 'mild' ? ['stable'] : []),
      acidBase: abSummary(c.ab),
    };
  }

  const second = hits.find(h => h.rule.name !== top.rule.name && h.score >= 0.35);
  const margin = second ? top.score - second.score : top.score;

  let conf = 0.42 + 0.50 * top.score + 0.02 * Math.min(4, top.evidence.length);
  if (second && margin < 0.10) conf -= 0.08;
  if (top.score < 0.60) conf -= 0.08;
  conf = clamp(round2(conf), 0.30, 0.97);

  const diff = [];
  if (second && margin <= 0.15) diff.push(second.rule.name);
  for (const d of (top.rule.diff || [])) diff.push(d);
  const differential = [];
  for (const d of diff) {
    if (d !== top.rule.name && differential.indexOf(d) < 0) differential.push(d);
    if (differential.length >= 3) break;
  }

  const tags = [];
  for (const t of (top.rule.tags || [])) if (tags.indexOf(t) < 0) tags.push(t);
  for (const t of (c.ab.tags || [])) if (tags.indexOf(t) < 0) tags.push(t);
  const sev = severityOf(c.s, S.temp);
  if (sev === 'critical' && tags.indexOf('critical') < 0) tags.push('critical');

  const evidence = top.evidence.slice(0, 5);
  if (c.ab.items.length > 1 && top.rule.id !== c.ab.items[1].key) {
    const secondAb = c.ab.items[1];
    if (secondAb && evidence.indexOf(secondAb.name) < 0) evidence.push(`合并${secondAb.name}`);
  }

  return {
    primary: top.rule.name,
    primaryId: top.rule.id,
    confidence: conf,
    evidence: evidence.slice(0, 5),
    differential,
    severity: sev,
    tags,
    acidBase: abSummary(c.ab),
  };
}

function abSummary(ab) {
  if (!ab) return null;
  return {
    ph: ab.ph, hco3: ab.hco3, paco2: ab.pco2, anionGap: ab.ag,
    state: ab.items.map(x => x.name),
  };
}

function catalog() {
  return RULES.map(r => ({ id: r.id, name: r.name, tags: (r.tags || []).slice() }));
}

const API = { classifyAll, classify, catalog, version: '1.0.0' };
if (typeof module !== 'undefined' && module.exports) module.exports = API;
root.DIAGNOSIS = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
