/* 成人感染病例。部位、病原与药效由微生物系统管理。 */
(function (root) {
'use strict';

function checkInfection(limit, reason, sourceReason) {
  return (S, issue = message => message) => {
    const reasons = [];
    if (sourceReason && S.microbiology?.controlledAt == null) reasons.push(issue(sourceReason));
    if (S.infection > limit) reasons.push(issue(reason, S.infection > 0.5));
    return reasons;
  };
}

const meningitisInfectionCheck = checkInfection(0.19, '中枢感染尚未控制');

function earlyMeningitisSteroid(S, E) {
  const microbiology = root.MICROBIOLOGY;
  if (!S.microbiology || !microbiology || !E?.drugActivity) return 0;
  const antibiotic = S.given?.find(order =>
    root.SUBSTANCES?.byId(order.id)?.eff?.infection < 0 &&
    microbiology.treatmentMultiplier(S, order.id, order.route) > 0 &&
    (!order.infusionMinutes || E.infusionProgress(S, order)?.deliveredDose > 0));
  if (!antibiotic) return 0;
  const activity = E.drugActivity(S, 'dexamethasone', Infinity, order =>
    order.route === '静推' && order.t <= antibiotic.t);
  // 炎症反应可部分缓解，感染负荷只由针对病原的治疗改变。
  return Math.min(0.9, activity * 0.8);
}

// 尿路感染：EAU https://uroweb.org/guidelines/urological-infections/chapter/the-guideline
// 社区肺炎：ATS/IDSA https://www.idsociety.org/practice-guideline/community-acquired-pneumonia-cap-in-adults
// 皮肤感染：IDSA https://www.idsociety.org/practice-guideline/skin-and-soft-tissue-infections/
// 流感：https://www.cdc.gov/flu/signs-symptoms/
// 脑膜炎：https://www.who.int/publications/i/item/9789240108042
const modules = [
  {
    id:'cystitis', name:'急性膀胱炎', weight:1.5, sexReq:'女', ageRange:[18, 65],
    init:{ infection:0.26, wbc:8.7, temp:37.0, hr:85 },
    chief:'尿频、尿痛约 1 天', chiefMinutesBefore:1440,
    history:[
      [1440, '患者自述', '昨天开始频繁想排尿，每次量很少，排尿末有灼痛。'],
      [360, '患者自述', '今天下腹有轻微坠胀，一直未感觉发热、寒战或腰痛。'],
    ],
    goal:['缓解尿路症状，维持正常尿量与生命体征'],
    hint:'尿频、尿急和尿痛提示下尿路病变。问清有无发热及腰痛，结合尿检判断，选择覆盖下尿路的方案。',
    check:checkInfection(0.10, '膀胱炎症状仍明显'),
  },
  {
    id:'pyelonephritis', name:'急性肾盂肾炎', weight:1.25, ageRange:[18, 76],
    init:{ infection:0.49, vol:4.27, temp:38.8, hr:109, rr:19, wbc:15.8, cr:94, lac:1.65 },
    chief:'发热伴右腰痛约 12 小时', chiefMinutesBefore:720,
    history:[
      [2880, '患者自述', '先出现尿频和尿痛。'],
      [720, '患者自述', '昨晚开始发热、打寒战，右侧腰背持续酸痛，伴恶心。'],
      [120, '患者自述', '喝水少，仍能自行排尿。'],
    ],
    goal:['控制上尿路感染，复评体温、灌注与肾功能'],
    hint:'发热、寒战和肋脊角叩击痛提示上尿路受累。留取尿标本并尽早开始有肾实质覆盖的治疗，复核有无梗阻。',
    check:checkInfection(0.18, '上尿路感染尚未稳定'),
  },
  {
    id:'communityPneumonia', name:'社区获得性肺炎', weight:1.55, ageRange:[18, 85],
    init:{ infection:0.47, pulmonaryInfiltrate:0.51, vol:4.42, temp:38.6,
      wbc:13.6, hr:104, rr:23, pao2:72, paco2:35, spo2:93, lac:1.45 },
    chief:'咳嗽、发热约 3 天', chiefMinutesBefore:4320,
    history:[
      [4320, '患者自述', '在家开始咳嗽和发热，后来咳出黄痰。'],
      [720, '患者自述', '深吸气或咳嗽时右侧胸痛，走动时较平时气短。'],
    ],
    goal:['控制肺部感染，稳定氧合和呼吸，复评室内空气血氧'],
    hint:'结合局灶肺部体征与胸部影像判断病灶。尽早评估氧合及严重度，并复评抗感染治疗反应。',
    check:checkInfection(0.18, '肺部感染尚未稳定'),
  },
  {
    id:'cellulitis', name:'非化脓性蜂窝织炎', weight:1.25, ageRange:[18, 76],
    init:{ infection:0.37, temp:37.9, hr:95, wbc:12.4 },
    chief:'左小腿红、肿、疼痛约 1 天', chiefMinutesBefore:1440,
    history:[
      [2880, '患者自述', '左小腿被鞋边磨破一小块皮。'],
      [1440, '患者自述', '小腿逐渐红、热、疼，红的范围向周围扩大。'],
      [120, '患者自述', '未见流脓，按压时痛，仍能行走。'],
    ],
    goal:['控制皮肤感染，复查局部红肿和疼痛趋势'],
    hint:'检查红肿范围、局部温度及有无波动感，区分弥漫炎症与脓腔，按复评结果选择处置。',
    check:checkInfection(0.14, '左小腿局部炎症仍明显'),
  },
  {
    id:'skinAbscess', name:'皮肤脓肿', weight:1.25, ageRange:[18, 75],
    init:{ infection:0.33, temp:37.4, hr:90, wbc:10.8 },
    chief:'右大腿疼痛性肿块约 3 天', chiefMinutesBefore:4320,
    history:[
      [4320, '患者自述', '右大腿外侧先出现一个小红疙瘩，后来逐日增大。'],
      [360, '患者自述', '中心变软，碰到时有明显的胀痛，未自行破溃。'],
    ],
    goal:['引流局部脓腔，复评创面和感染反应'],
    hint:'触诊波动感，评估脓腔位置与范围。完成引流，再根据局部和全身反应判断是否需要抗菌覆盖。',
    check:checkInfection(0.15, '脓肿周围炎症仍明显', '皮肤脓肿尚未完成引流'),
  },
  {
    id:'influenza', name:'流行性感冒', weight:1.50, ageRange:[18, 80],
    init:{ infection:0.38, vol:4.38, temp:38.9, hr:104, rr:19, wbc:5.2 },
    chief:'突发发热、全身酸痛约 1 天', chiefMinutesBefore:1440,
    history:[
      [2880, '患者自述', '同住家人近期发热、咳嗽。', 'personal'],
      [1440, '患者自述', '昨天下午突然发冷和全身酸痛，随后开始头痛、干咳。'],
      [300, '患者自述', '今天咽部发干，乏力明显，未咳出黄痰。'],
    ],
    goal:['体温与全身症状改善，复评氧合与补液需求'],
    hint:'突发发热、干咳和肌痛提示流感，可结合核酸和氧合评估。按发病时间和风险评估抗病毒治疗。',
    check:checkInfection(0.18, '流感的全身症状仍明显'),
  },
  {
    id:'obstructivePyelonephritis', name:'梗阻性肾盂肾炎', weight:1.25, ageRange:[22, 77],
    init:{ infection:0.62, vol:4.08, temp:39.2, hr:121, svr:14.4, rr:23, wbc:17.5,
      cr:143, bun:9.2, renalFactor:0.86, lac:2.55, hco3:21, uo:0.54 },
    chief:'右腰绞痛约 1 天，发热约 6 小时', chiefMinutesBefore:1440,
    history:[
      [1440, '患者自述', '右腰突然一阵阵剧痛，痛感向同侧腹股沟放射。'],
      [360, '患者自述', '疼痛逐渐持续，之后发热、寒战并呕吐。'],
      [120, '患者自述', '过去有过泌尿系结石，这次疼痛未自行缓解。', 'history'],
    ],
    goal:['尽快解除感染性尿路梗阻，稳定灌注并复评肾功能', '安排进一步泌尿外科治疗'],
    hint:'发热合并既往肾绞痛，尽早评估梗阻和全身感染。同步抗感染与支持循环，确认梗阻后联系泌尿团队引流。',
    check:checkInfection(0.19, '解除梗阻后感染仍需稳定', '感染性尿路梗阻尚未完成引流'),
  },
  {
    id:'bacterialMeningitis', name:'急性细菌性脑膜炎', weight:1, ageRange:[18, 72],
    init:{ infection:0.67, vol:4.20, temp:39.4, gcs:13, mod:{ gcs:-2 }, hr:118,
      svr:15.6, rr:22, wbc:18.8, lac:2.35 },
    chief:'发热、剧烈头痛约 16 小时', chiefMinutesBefore:960,
    history:[
      [960, '家属转述', '先发热和头痛，头痛数小时内明显加重。'],
      [240, '家属转述', '开始怕光、反复呕吐，低头时颈项疼痛。'],
      [40, '院前交接', '对答比平时慢，呼唤后能睁眼，未观察到抽搐。'],
    ],
    goal:['尽早控制中枢感染，维持循环、呼吸和意识稳定', '复评神经体征并安排住院治疗'],
    hint:'高热、快速加重的头痛与脑膜刺激征需要紧急评估。避免因等待检查延迟有效抗菌治疗，考虑在首剂抗菌药前或同时加用地塞米松。',
    check(S, issue = reason => reason) {
      const reasons = meningitisInfectionCheck(S, issue);
      if (S.gcs < 15) reasons.push(issue('还需复评意识和神经系统表现', S.gcs < 13));
      return reasons;
    },
    advance(S, minutes, E) {
      let inflammation = S.infection;
      if (S.meningealInflammation != null) {
        // 较重的入院炎症在有效抗感染后逐渐消退，临床复评可见意识恢复晚于感染指标。
        const recovery = -Math.expm1(-minutes / 25);
        S.meningealInflammation = Math.max(S.infection,
          S.meningealInflammation + (S.infection - S.meningealInflammation) * recovery);
        inflammation = S.meningealInflammation;
      }
      const impairment = Math.round(Math.max(0, (inflammation - 0.20) * 4 - earlyMeningitisSteroid(S, E)));
      S.modBase.gcs = impairment ? -impairment : 0;
    },
  },
].map(module => ({ ...module, tag: module.id, since:18 }));

function bedsideFindings(S, type) {
  const present = id => S.tags?.includes(id);
  const load = S.infection ?? 0;
  const abnormal = (label, value) => ({ label, value, flag:'异常' });
  if (type === 'abdomen' && S.gcs > 8) {
    if (present('cystitis') && load > 0.10) return [abnormal('耻骨上区压痛', '轻度压痛')];
    if ((present('pyelonephritis') || present('obstructivePyelonephritis')) && load > 0.18) {
      return [abnormal('肋脊角叩击痛', '右侧明显，左侧无明显叩击痛')];
    }
  }
  if ((type === 'skin' || type === 'legs') && present('cellulitis') && load > 0.14) {
    return [abnormal('左小腿', '片状红肿、皮温较高，有压痛，未触及波动感')];
  }
  if ((type === 'skin' || type === 'legs') && present('skinAbscess')) {
    if (S.microbiology?.controlledAt == null) {
      return [abnormal('右大腿外侧', '局限性红肿，有明显压痛及中心波动感')];
    }
    return [{ label:'右大腿外侧', value:'引流口敷料在位，未触及明确波动感' }];
  }
  if (type === 'airway' && present('influenza') && load > 0.18) {
    return [abnormal('咽部', '轻度充血，无明显脓性附着物')];
  }
  if (type === 'lungs' && present('communityPneumonia') && S.pulmonaryInfiltrate >= 0.35) {
    return [abnormal('右肺底', '可闻局灶湿啰音')];
  }
  if (type === 'neuro' && present('bacterialMeningitis') && load > 0.19 && S.gcs > 8) {
    return [abnormal('脑膜刺激征', '颈项抵抗，屈颈引出不适')];
  }
  return [];
}

const API = { modules, bedsideFindings };
if (typeof module !== 'undefined' && module.exports) module.exports = API;
root.INFECTION_CASES = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
