/* ==========================================================================
 * 速记公式：游戏里会用到的计算式子，每条都带一个代入示例。
 *
 *   FORMULAS.LIST      全部公式
 *   FORMULAS.get(id)   取一条
 *   FORMULAS.search(q) 按名称/符号/变量搜索
 *
 * 这些式子是给玩家在床边心算用的，变量命名尽量短，示例都代入真实数字。
 * ========================================================================== */
(function (root) {
  'use strict';

  const LIST = [
    {
      id: 'map', name: '平均动脉压', abbr: 'MAP',
      expr: 'MAP = (收缩压 + 2 × 舒张压) ÷ 3',
      vars: [['SBP', '收缩压', 'mmHg'], ['DBP', '舒张压', 'mmHg']],
      example: '血压 90/60 → (90 + 120) ÷ 3 = 70 mmHg',
      note: '低于 65 提示器官灌注不足；低于 55 随时可能失代偿。',
      tags: ['formula'],
    },
    {
      id: 'si', name: '休克指数', abbr: 'SI',
      expr: 'SI = 心率 ÷ 收缩压',
      vars: [['HR', '心率', '次/分'], ['SBP', '收缩压', 'mmHg']],
      example: '心率 110、收缩压 100 → SI = 1.1（提示失血可能）',
      note: '≥1.0 提示明显失血，比单看血压更早；≥1.5 常伴休克。',
      tags: ['formula'],
    },
    {
      id: 'pf', name: '氧合指数', abbr: 'P/F',
      expr: 'P/F = PaO₂ ÷ FiO₂（FiO₂ 用小数）',
      vars: [['PaO₂', '动脉氧分压', 'mmHg'], ['FiO₂', '吸入氧浓度', '0.21–1.0']],
      example: 'PaO₂ 90、FiO₂ 0.4 → 90 ÷ 0.4 = 225（中度 ARDS）',
      note: '>400 正常；≤300 轻、≤200 中、≤100 重度 ARDS。',
      tags: ['formula'],
    },
    {
      id: 'pao2', name: '肺泡氧分压', abbr: 'PAO₂',
      expr: 'PAO₂ = FiO₂ × (760 − 47) − PaCO₂ ÷ 0.8',
      vars: [['FiO₂', '吸入氧浓度', '0.21–1.0'], ['PaCO₂', '动脉二氧化碳分压', 'mmHg']],
      example: 'FiO₂ 0.21、PaCO₂ 40 → 0.21×713 − 50 = 100 mmHg',
      note: '用来算 A-a 梯度；吸空气时 A-a 应 <15 mmHg（年轻人）。',
      tags: ['formula'],
    },
    {
      id: 'va', name: '肺泡通气量', abbr: 'VA',
      expr: 'VA = (潮气量 − 解剖死腔) × 呼吸频率',
      vars: [['VT', '潮气量', 'mL'], ['VD', '解剖死腔约 2.2 mL/kg', 'mL'], ['RR', '呼吸频率', '次/分']],
      example: 'VT 450、RR 14、体重 70 kg → (450 − 154) × 14 ≈ 4.1 L/min',
      note: 'PaCO₂ 与肺泡通气量成反比：通气量翻倍，PaCO₂ 约减半。',
      tags: ['formula'],
    },
    {
      id: 'mv', name: '分钟通气量', abbr: 'MV',
      expr: 'MV = 潮气量 × 呼吸频率 ÷ 1000',
      vars: [['VT', '潮气量', 'mL'], ['RR', '呼吸频率', '次/分']],
      example: 'VT 450、RR 14 → 6.3 L/min',
      note: '成人静息约 5–8 L/min；想降 PaCO₂ 先加频率，别一味加潮气量。',
      tags: ['formula'],
    },
    {
      id: 'ibw', name: '理想体重', abbr: 'IBW',
      expr: '男 = 50 + 0.9 × (身高cm − 152)；女 = 45.5 + 0.9 × (身高cm − 152)',
      vars: [['身高', '厘米', 'cm']],
      example: '男 178 cm → 50 + 0.9×26 ≈ 73 kg',
      note: '这是成人估算潮气量的参考。游戏内按体重给药以实际体重为基础，部分给药途径设有体重上限。',
      tags: ['formula'],
    },
    {
      id: 'vt', name: '肺保护潮气量',
      expr: '成人潮气量参考 = 6–8 mL/kg × 理想体重',
      vars: [['IBW', '理想体重', 'kg']],
      example: 'IBW 73 kg → 440–580 mL，取 450 mL',
      note: '成人 ARDS 参考 6 mL/kg，健康肺可到 8 mL/kg。游戏中的儿童目标潮气量随年龄和体型调整。',
      tags: ['formula'],
    },
    {
      id: 'cao2', name: '动脉氧含量', abbr: 'CaO₂',
      expr: 'CaO₂ = 1.34 × Hb × SaO₂ + 0.003 × PaO₂',
      vars: [['Hb', '血红蛋白', 'g/dL'], ['SaO₂', '动脉血氧饱和度', '0–1'], ['PaO₂', '动脉氧分压', 'mmHg']],
      example: 'Hb 120、SaO₂ 0.98、PaO₂ 95 → 157 + 0.3 ≈ 157 mL/L',
      note: '90% 以上来自血红蛋白；贫血时补氧几乎救不了氧输送。',
      tags: ['formula'],
    },
    {
      id: 'do2', name: '氧输送', abbr: 'DO₂',
      expr: 'DO₂ = 心输出量 × CaO₂ × 10',
      vars: [['CO', '心输出量', 'L/min'], ['CaO₂', '动脉氧含量', 'mL/L']],
      example: 'CO 5、CaO₂ 157 → 5 × 157 × 10 ≈ 785 mL/min',
      note: '成人正常约 900–1100 mL/min；低于 330–500 组织开始无氧代谢。',
      tags: ['formula'],
    },
    {
      id: 'ag', name: '阴离子间隙', abbr: 'AG',
      expr: 'AG = Na⁺ − (Cl⁻ + HCO₃⁻)',
      vars: [['Na', '血钠', 'mmol/L'], ['Cl', '血氯', 'mmol/L'], ['HCO₃', '碳酸氢根', 'mmol/L']],
      example: 'Na 140、Cl 105、HCO₃ 12 → AG = 23（高 AG 代酸）',
      note: '正常 8–12；升高提示乳酸、酮体、尿毒症、中毒等有机酸堆积。',
      tags: ['formula'],
    },
    {
      id: 'paCO2', name: '代酸的预计 PaCO₂', abbr: 'Winters',
      expr: '预计 PaCO₂ = 1.5 × HCO₃⁻ + 8 ± 2',
      vars: [['HCO₃', '碳酸氢根', 'mmol/L']],
      example: 'HCO₃ 12 → 预计 26 ± 2；实测 40 说明合并呼吸性酸中毒',
      note: '实测与预计差 >2 就是混合型酸碱紊乱。',
      tags: ['formula'],
    },
    {
      id: 'na', name: '高血糖时的校正血钠',
      expr: '校正 Na = 实测 Na + 1.6 × (血糖 − 5.5) ÷ 5.5',
      vars: [['血糖', 'mmol/L', 'mmol/L']],
      example: '实测 130、血糖 33 → 130 + 1.6×5 = 138 mmol/L',
      note: '血糖每升高 5.5 mmol/L，血钠约被稀释 1.6；看"真钠"要校正。',
      tags: ['formula'],
    },
    {
      id: 'osm', name: '有效渗透压',
      expr: '渗透压 = 2 × Na + 血糖 + 尿素氮',
      vars: [['Na', 'mmol/L', 'mmol/L'], ['血糖', 'mmol/L', 'mmol/L'], ['BUN', 'mmol/L', 'mmol/L']],
      example: 'Na 150、血糖 40、BUN 20 → 360 mOsm/kg（高渗）',
      note: '>300 提示高渗状态；HHS 常 >320。',
      tags: ['formula'],
    },
    {
      id: 'water', name: '自由水缺失',
      expr: '缺失 = 0.6 × 体重 × (Na ÷ 140 − 1)',
      vars: [['体重', 'kg', 'kg'], ['Na', 'mmol/L', 'mmol/L']],
      example: '体重 70、Na 155 → 0.6×70×(1.107−1) ≈ 4.5 L',
      note: '高钠时算补液量的起点；24 小时血钠下降不超过 10 mmol/L。',
      tags: ['formula'],
    },
    {
      id: 'nadef', name: '补钠量',
      expr: '补钠 = 体重 × 0.6 × (目标 Na − 实测 Na)',
      vars: [['体重', 'kg', 'kg'], ['Na', 'mmol/L', 'mmol/L']],
      example: '70 kg、实测 122、目标 126 → 70×0.6×4 ≈ 168 mmol',
      note: '低钠首日升幅 ≤10 mmol/L；过快会脱髓鞘。',
      tags: ['formula'],
    },
    {
      id: 'ccr', name: '肌酐清除率', abbr: 'Cockcroft-Gault',
      expr: 'CrCl = (140 − 年龄) × 体重 ÷ (72 × 肌酐)；女性再 × 0.85',
      vars: [['年龄', '岁', '岁'], ['体重', 'kg', 'kg'], ['Cr', 'mg/dL', 'mg/dL']],
      example: '60 岁、70 kg、Cr 1.2 → 80×70 ÷ 86.4 ≈ 65 mL/min',
      note: '游戏里的肌酐是 mg/dL 还是 µmol/L 看单位提示；用于判断药物减量。',
      tags: ['formula'],
    },
    {
      id: 'k', name: '补钾速度上限',
      expr: '外周 ≤10 mmol/h；中心静脉 ≤20 mmol/h（需监护）',
      vars: [['K', '血钾', 'mmol/L']],
      example: '血钾 2.8、需补 60 mmol → 至少分 6 小时',
      note: '浓度外周 ≤40 mmol/L；过快会致命性心律失常。',
      tags: ['formula'],
    },
    {
      id: 'pump', name: '泵速换算', abbr: 'mL/h',
      expr: 'mL/h = 每小时总剂量 ÷ 药液浓度',
      vars: [['总剂量', '每小时给药量', 'µg/h、mg/h 或 U/h'], ['浓度', '与剂量单位对应的药液浓度', 'µg/mL、mg/mL 或 U/mL']],
      example: '去甲 8 µg/min、浓度 16 µg/mL → 8×60÷16 = 30 mL/h',
      note: '以给药页显示的单位为准。µg/kg/min 先乘用于给药的体重，再乘 60；µg/min 直接乘 60；U/h 或 mg/h 已按小时计。',
      tags: ['formula'],
    },
    {
      id: 'insulin', name: '胰岛素起始速率',
      expr: '起始 = 0.05–0.1 U/kg/h',
      vars: [['体重', 'kg', 'kg']],
      example: '70 kg → 3.5–7 U/h；每小时血糖降幅 ≤4 mmol/L',
      note: 'DKA 与 HHS 都要小剂量持续；降太快会脑水肿。',
      tags: ['formula'],
    },
    {
      id: 'fluid', name: '脓毒症首剂补液',
      expr: '30 mL/kg 晶体液在 3 小时内给完',
      vars: [['体重', 'kg', 'kg']],
      example: '70 kg → 2100 mL，约 2 袋 1000 mL 再加 100',
      note: '补完复评血压与乳酸；仍低再加升压药，别无限灌。',
      tags: ['formula'],
    },
    {
      id: 'transfuse', name: '输血阈值',
      expr: 'Hb < 70 g/L 输血；合并心脏病放宽到 < 80 g/L',
      vars: [['Hb', 'g/L', 'g/L']],
      example: 'Hb 65、无心脏病 → 输；Hb 85 → 暂不输',
      note: '限制性输血不劣于宽松策略，还能减少容量负荷。',
      tags: ['formula'],
    },
    {
      id: 'defib', name: '除颤能量选择',
      expr: '成人预设 120、150、200 J；儿童首次 2 J/kg，后续 4 J/kg，上限 200 J',
      vars: [['能量', '电击能量', 'J'], ['体重', '儿童实际体重', 'kg']],
      example: '游戏中 30 kg 的儿童，首次 60 J，后续 120 J',
      note: '游戏对 6–17 岁儿童按实际体重预设能量。室颤或无脉室速电击后立即按压 2 分钟，再判断心律。',
      tags: ['formula'],
    },
    {
      id: 'urine', name: '尿量按体重折算',
      expr: 'mL/kg/h = 每小时尿量 ÷ 体重',
      vars: [['尿量', 'mL/h', 'mL/h'], ['体重', 'kg', 'kg']],
      example: '70 kg、尿量 35 mL/h → 0.5 mL/kg/h（达标边缘）',
      note: '少尿 <0.5；无尿 <0.1；多尿 >3。',
      tags: ['formula'],
    },
    {
      id: 'temp', name: '亚低温复温速度',
      expr: '复温 ≤0.25–0.5 ℃/h',
      vars: [['温度', '℃', '℃']],
      example: '从 33 ℃ 回到 36 ℃ 至少需要 6–12 小时',
      note: '复温过快会诱发低血压、高钾与心律失常。',
      tags: ['formula'],
    },
  ];

  function get(id) {
    return LIST.find(item => item.id === id) || null;
  }

  function search(q) {
    const query = (q || '').trim().toLowerCase();
    if (!query) return LIST;
    return LIST.filter(item => {
      const hay = [item.name, item.abbr, item.expr, item.example, item.note,
        ...(item.vars || []).flat()].join(' ').toLowerCase();
      return hay.includes(query);
    });
  }

  const API = { LIST, get, search, count: LIST.length };
  root.FORMULAS = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
