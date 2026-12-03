/* 药物相互作用的 PK 时程回归测试 */
require('../prototype/substances.js');
require('../prototype/mentor.js');
const CASEGEN = require('../prototype/generator.js');
const E = require('../prototype/engine.js');
const I = require('../prototype/intake.js');

/* 固定病人身份：对照与处置必须是同一个人，否则性别/年龄差异会污染结论 */
try { const _E = require('../prototype/engine.js'); _E.setIdentity && _E.setIdentity({ name:'测试患者', sex:'男', age:45, weight:70, height:172 }); } catch (e) {}
let pass = 0, fail = 0;
const ok = (name, cond, detail) => { if (cond) { pass++; } else { fail++; console.log('  ✗', name, detail || ''); } };

/* ① 同时给药 → 效应出现（K 上升） */
{
  const S = E.create('hyperkalemia');
  E.give(S, 'captopril', 25);
  E.give(S, 'spironolactone', 25);
  const k0 = S.k;
  for (let i = 0; i < 24; i++) E.tick(S, 60);
  ok('同时给药 → 高钾相互作用出现', S.k - k0 > 0.15, `ΔK=${(S.k-k0).toFixed(2)}`);
}

/* ② 第一种药清除后才给第二种 → 不应出现相互作用 */
{
  const S = E.create('hyperkalemia');
  E.give(S, 'captopril', 25);
  for (let i = 0; i < 420; i++) E.tick(S, 60);
  const k0 = S.k;
  E.give(S, 'spironolactone', 25);
  for (let i = 0; i < 30; i++) E.tick(S, 60);
  ok('前药已清除 → 无相互作用', Math.abs(S.k - k0) < 0.05, `ΔK=${(S.k-k0).toFixed(2)}`);
}

/* ③ 相互作用效应随药物清除而停止累积（不应无限增长） */
{
  const S = E.create('hyperkalemia');
  E.give(S, 'captopril', 25);
  E.give(S, 'spironolactone', 25);
  for (let i = 0; i < 30; i++) E.tick(S, 60);
  const kMid = S.k;
  for (let i = 0; i < 360; i++) E.tick(S, 60);   // 药物已过疗程
  const kEnd = S.k;
  ok('清除后不再继续累积', Math.abs(kEnd - kMid) < 0.60, `Δ=${(kEnd-kMid).toFixed(2)}`);
}

/* 相互作用随浓度减弱，清除后再次合用会开始新一段累计暴露。 */
{
  const spec = { id: 'interaction-reexposure', init: { ...CASEGEN.BASE } };
  const both = E.create(spec), captoprilOnly = E.create(spec);
  const doseBoth = () => {
    E.give(both, 'captopril', 25);
    E.give(both, 'ibuprofen', 400);
  };
  const advance = minutes => {
    for (let i = 0; i < minutes; i++) {
      E.tick(both, 60);
      E.tick(captoprilOnly, 60);
    }
  };
  doseBoth();
  E.give(captoprilOnly, 'captopril', 25);
  const [{ onset, dur }] = both.pk;
  advance(100);
  const firstKidneyEffect = 1 - both.renalFactor;
  const fullToneEffect = both.mod.svr - captoprilOnly.mod.svr;
  const tailMinute = Math.ceil(onset * 0.35 + dur + 2 * dur / 4.5);
  advance(tailMinute - 100);
  const tailToneEffect = both.mod.svr - captoprilOnly.mod.svr;
  advance(Math.ceil(dur * 1.8) + 1 - tailMinute);
  const afterClearance = both.renalFactor;
  ok('合用体征效应跟随当前浓度，清除后归零', fullToneEffect > 0.3 &&
    tailToneEffect > 0.05 && tailToneEffect < 0.1 && both.mod.svr === captoprilOnly.mod.svr);
  doseBoth();
  advance(100);
  ok('持续共存时累积封顶，清除后重新合用可再次损伤肾清除',
    firstKidneyEffect > 0.08 && afterClearance > 1 - firstKidneyEffect - 0.02 &&
    Math.abs(1 - both.renalFactor / afterClearance - firstKidneyEffect) < 0.01);
}

/* ④ 日志只在两药同时存在时记录 */
{
  const S = E.create('hyperkalemia');
  E.give(S, 'captopril', 25);
  // 直接取药物清除后的时间，避免未处置的高钾病例提前结束。
  S.t = (S.pk[0].dur * 1.8 + 1) * 60;
  E.give(S, 'spironolactone', 25);
  const n = S.log.filter(l => String(l[1]).includes('相互作用')).length;
  ok('前药已清除 → 不记相互作用日志', n === 0, `记录 ${n} 条`);
}

/* ⑤ 同时给药时日志有记录 */
{
  const S = E.create('hyperkalemia');
  E.give(S, 'captopril', 25);
  S.t = 10 * 60;
  E.give(S, 'spironolactone', 25);
  const n = S.log.filter(l => String(l[1]).includes('相互作用')).length;
  ok('同时给药 → 记一条相互作用', n === 1, `记录 ${n} 条`);
}

/* 呋塞米本身可以降低血钾，地高辛的额外传导抑制取决于实际低钾。 */
{
  function expose(k, digoxin, furosemide) {
    const S = E.create({ id: 'digoxin-potassium', seed: 101, init: { ...CASEGEN.BASE, k, kProd: 0 } },
      { name: '测试患者', age: 45, sex: '男', weight: 70, height: 172 });
    if (digoxin) E.give(S, 'digoxin', 0.25);
    if (furosemide) E.give(S, 'furosemide', 20);
    for (let i = 0; i < 30; i++) E.tick(S, 60);
    return S;
  }
  for (const k of [2.8, 4.5, 5.7]) {
    const untreated = expose(k, false, false);
    const digoxin = expose(k, true, false);
    const diuretic = expose(k, false, true);
    const both = expose(k, true, true);
    ok(`入院 K ${k}：联用后没有额外失钾`, Math.abs(both.k - diuretic.k) < 0.01);
    ok(`入院 K ${k}：保留地高辛原有减慢心率作用`, digoxin.mod.hr < untreated.mod.hr);
    if (k >= 3.5) {
      ok(`入院 K ${k}：没有低钾时没有额外传导抑制`, both.k >= 3.5 && both.mod.hr === digoxin.mod.hr);
    } else {
      ok('同样低钾，不用呋塞米也会增强地高辛作用', digoxin.mod.hr < expose(4.5, true, false).mod.hr - 1);
      ok('利尿使已低血钾进一步下降时，地高辛的作用进一步增强', both.mod.hr < digoxin.mod.hr);
      both.k = 4.5;
      E.tick(both, 60);
      ok('血钾纠正后额外传导抑制消退，地高辛仍在效', both.mod.hr < 0 && both.mod.hr > digoxin.mod.hr);
    }
  }
}

// 普通规则逐对核对两种开单顺序、连续暴露去重与疗程结束后再次开单。
for (const { a, b, note, acetaminophenCourse, alcoholReaction } of globalThis.SUBSTANCES.INTERACTIONS) {
  if (acetaminophenCourse || alcoholReaction) continue;
  const find = name => globalThis.SUBSTANCES.ALL.find(item => item.n === name).id;
  for (const [first, second] of [[find(a), find(b)], [find(b), find(a)]]) {
    const S = E.create({ id: 'repeat-interaction', init: { ...CASEGEN.BASE } });
    const giveBoth = () => { E.give(S, first); E.give(S, second); };
    const warnings = () => S.log.filter(entry => entry[1].includes(note)).length;
    giveBoth();
    giveBoth();
    ok(a + '+' + b + ' 首段合用提示一次', warnings() === 1);
    for (const id of Object.keys(S.pumps || {})) E.stopPump(S, id);
    S.t += 7 * 86400;
    E.tick(S, 1);
    giveBoth();
    ok(a + '+' + b + ' 第二段合用重新提示', warnings() === 2);
  }
}

/* 饮酒与头孢哌酮重叠时，床旁表现和循环变化随实际暴露起落。 */
{
  const base = { id: 'alcohol-interaction-test', init: { ...CASEGEN.BASE } };
  const recent = { ...base, alcoholExposure: { grams: 30, minutesBeforeArrival: 60 } };
  const advance = (S, minutes) => { for (let i = 0; i < minutes; i++) E.tick(S, 60); };
  const reactionEvents = S => S.events.filter(event => event.id === 'alcohol-interaction').length;
  const overlap = E.create(recent), alcoholOnly = E.create(recent), antibioticOnly = E.create(base);
  ok('头孢哌酮警示只读取已问到的院前饮酒信息', !E.alcoholInteractionWarning(overlap, 'cefoperazone'));
  overlap.intake = { known: [{ kind: 'recentAlcoholExposure' }] };
  ok('问清近期饮酒后出现用药警示', E.alcoholInteractionWarning(overlap, 'cefoperazone').includes('双硫仑样反应'));
  delete overlap.intake;
  E.give(overlap, 'cefoperazone');
  E.give(antibioticOnly, 'cefoperazone');
  ok('仅开静滴医嘱时未输送药量，无反应或酒类警示', E.alcoholReaction(overlap).severity === 0 &&
    !E.alcoholInteractionWarning(overlap, 'beer') && reactionEvents(overlap) === 0);
  for (const S of [overlap, antibioticOnly, alcoholOnly]) advance(S, 30);
  ok('两种暴露实际重叠后出现潮红等可见症状，心率上升且灌注压力降低', E.alcoholReaction(overlap).active &&
    overlap.hr > alcoholOnly.hr + 8 && E.bp(overlap).map < E.bp(alcoholOnly).map - 8 && reactionEvents(overlap) === 1);
  ok('单独饮酒或单独使用头孢哌酮无相互作用，另一张床也不受影响',
    [antibioticOnly, alcoholOnly].every(S => E.alcoholReaction(S).severity === 0 && !reactionEvents(S)));

  const restored = { ...JSON.parse(JSON.stringify(overlap)), cas: recent };
  E.restorePatient(restored);
  ok('读档从原给药记录计算同样的相互作用', E.alcoholReaction(restored).severity === E.alcoholReaction(overlap).severity);
  for (const S of [overlap, restored, alcoholOnly]) advance(S, 20);
  ok('连续暴露及读档均只记一次床旁提示', reactionEvents(restored) === 1 && reactionEvents(overlap) === 1 &&
    E.alcoholReaction(restored).severity === E.alcoholReaction(overlap).severity);
  for (const S of [restored, alcoholOnly]) advance(S, 250);
  ok('乙醇清除后症状与循环影响消退', !E.alcoholReaction(restored).active && restored.mod.hr === 0 && restored.mod.svr === 0 &&
    Math.abs(E.bp(restored).map - E.bp(alcoholOnly).map) <= 1);

  const standby = E.create(recent), stopped = E.create(recent);
  E.give(standby, 'cefoperazone');
  E.stopInfusion(standby, standby.pk[0]);
  E.give(stopped, 'cefoperazone');
  advance(stopped, 10);
  E.stopInfusion(stopped, stopped.pk[0]);
  advance(standby, 30);
  advance(stopped, 20);
  ok('开单即停的零剂量输注不留禁酒警示，也不会触发反应', !E.alcoholInteractionWarning(standby, 'vodka') &&
    E.alcoholReaction(standby).severity === 0 && !reactionEvents(standby));
  ok('提前停滴保留已输送部分的风险并减弱反应', E.alcoholReaction(stopped).severity > 0.2 &&
    E.alcoholReaction(stopped).severity < 0.4 && E.alcoholInteractionWarning(stopped, 'vodka').includes('72 小时'));

  const historical = E.create({ ...recent, admission: { medicationHistory: ['既往曾用头孢哌酮'] } });
  const skinTestTime = E.orderTest(historical, 'penicillin_skin');
  E.give(historical, 'ceftriaxone');
  E.give(historical, 'water');
  advance(historical, 30);
  ok('既往用药、皮试、其他头孢以及水不计入该相互作用', skinTestTime != null && !E.alcoholInteractionWarning(historical, 'wine') &&
    E.alcoholReaction(historical).severity === 0 && !reactionEvents(historical));

  for (const drink of ['beer', 'wine', 'vodka']) {
    const before = E.create(base), after = E.create(base), expires = E.create(base);
    ok(`${drink} 实际饮用后会提示头孢哌酮相互作用`, E.give(before, drink) === 1 &&
      E.alcoholInteractionWarning(before, 'cefoperazone').includes('双硫仑样反应'));
    advance(before, 10);
    E.give(before, 'cefoperazone');
    advance(before, 30);
    E.give(after, 'cefoperazone');
    advance(after, 30);
    const warned = E.alcoholInteractionWarning(after, drink).includes('72 小时');
    const given = E.give(after, drink);
    advance(after, 20);
    ok(`${drink} 在给药前、给药后两种顺序均可显出反应`, E.alcoholReaction(before).active &&
      warned && given === 1 && E.alcoholReaction(after).active);

    E.give(expires, 'cefoperazone');
    advance(expires, 30);
    const boundary = 30 * 60 + 72 * 3600;
    expires.t = boundary - 1800;
    E.tick(expires, 1);
    const stillCautions = !expires.pk.length && E.alcoholInteractionWarning(expires, drink);
    E.give(expires, drink, 3);
    advance(expires, 20);
    ok(`${drink} 在头孢哌酮常规药代清除后、风险窗口内饮用仍可有反应`, stillCautions && E.alcoholReaction(expires).active);
    expires.t = boundary;
    ok(`${drink} 距最近实际给药满 72 小时时可结束风险提示与相互作用`,
      !E.alcoholInteractionWarning(expires, drink) && E.alcoholReaction(expires).severity === 0);
  }

  const first = E.create(base), repeat = E.create(base);
  for (const S of [first, repeat]) {
    E.give(S, 'cefoperazone');
    advance(S, 30);
    E.give(S, 'beer');
    advance(S, 10);
  }
  E.give(repeat, 'beer');
  for (const S of [first, repeat]) advance(S, 20);
  ok('先后饮用按实际份数叠加，连续反应只记一次', E.alcoholReaction(repeat).severity > E.alcoholReaction(first).severity + 0.3 &&
    reactionEvents(repeat) === 1);
  advance(repeat, 260);
  E.give(repeat, 'beer', 2);
  advance(repeat, 20);
  ok('上一次暴露清除后再饮可形成新反应', E.alcoholReaction(repeat).active && reactionEvents(repeat) === 2);
}

/* 镇静和通气抑制结算共同暴露，拮抗剂只影响各自的药物。 */
{
  const spec = { id: 'sedative-alcohol-test', init: { ...CASEGEN.BASE } };
  const advance = (S, minutes) => { for (let i = 0; i < minutes * 12; i++) E.tick(S, 5); };
  const ventilation = S => S.rr * S.vt;
  for (const [sedative, antagonist] of [['morphine', 'naloxone'], ['midazolam', 'flumazenil']]) {
    const dry = E.create(spec), mixed = E.create(spec), alcohol = E.create(spec), reversedAlcohol = E.create(spec);
    for (const S of [mixed, alcohol, reversedAlcohol]) E.give(S, 'vodka', 3);
    const alcoholWarning = E.alcoholInteractionWarning(mixed, sedative);
    E.give(dry, sedative);
    E.give(mixed, sedative);
    ok(`${sedative} 与乙醇先后开单均有镇静和呼吸抑制提示`, alcoholWarning.includes('呼吸抑制') &&
      E.alcoholInteractionWarning(dry, 'vodka').includes('呼吸抑制'));
    for (const S of [dry, mixed, alcohol, reversedAlcohol]) advance(S, 15);
    ok(`${sedative} 合并乙醇加重通气抑制和意识障碍`, mixed.paco2 > dry.paco2 + 1 &&
      ventilation(mixed) < ventilation(dry) && mixed.gcs < dry.gcs);
    const originalGcs = mixed.gcs;
    E.give(mixed, antagonist);
    E.give(reversedAlcohol, antagonist);
    for (const S of [mixed, alcohol, reversedAlcohol]) advance(S, 5);
    ok(`${antagonist} 减弱共同暴露中可逆转的药效，保留纯乙醇效应`, mixed.gcs > originalGcs &&
      alcohol.gcs === reversedAlcohol.gcs && Math.abs(alcohol.paco2 - reversedAlcohol.paco2) < 1e-9);
  }

  const unasked = E.create('opioid');
  ok('未获取院前药物线索时不提示具体联用', !E.alcoholInteractionWarning(unasked, 'beer'));
  const observed = I.ask(unasked, 'ems', 'medications').evidence;
  ok('现场发现药品仅作为暴露线索，不等同于确认用药', observed.some(note => note.text.includes('吗啡药品')) &&
    !E.alcoholInteractionWarning(unasked, 'beer'));
  ok('明显意识障碍时拒绝经口酒类，未登记摄入', E.orderMedication(unasked, 'vodka', 2).reason.includes('经口饮用') &&
    E.give(unasked, 'wine') === null && !unasked.given.some(order => order.id === 'wine' || order.id === 'vodka'));
  E.ACTIONS.oxygen.apply(unasked);
  for (let i = 0; i < 5; i++) {
    E.give(unasked, 'naloxone');
    advance(unasked, 2);
  }
  const confirmed = I.ask(unasked, 'patient', 'medications').evidence;
  ok('意识恢复并从患者取得院前吗啡用药证据后，提示联用风险',
    confirmed.some(note => note.kind === 'morphineExposure') && E.alcoholInteractionWarning(unasked, 'beer').includes('呼吸抑制'));
  const ventilated = E.create(spec);
  ventilated.gcs = 8;
  E.ACTIONS.intubate.apply(ventilated);
  ventilated.gcs = 15;
  ok('清醒但正气管插管的患者不可经口饮酒', ventilated.vent && ventilated.gcs >= 13 && E.give(ventilated, 'beer') === null);

  const current = E.create(spec), legacy = E.create(spec);
  for (const S of [current, legacy]) E.give(S, 'wine', 3);
  legacy.pk[0].eff = { ...legacy.pk[0].eff, gcs: -0.7 };
  for (const S of [current, legacy]) advance(S, 20);
  ok('旧饮酒存档沿真实乙醇暴露结算，避免叠加旧镇静参数', current.gcs < 15 && current.gcs === legacy.gcs &&
    current.mod.gcs === legacy.mod.gcs && current.paco2 === legacy.paco2);
}

/* 氟马西尼只用于适宜的苯二氮卓逆转，临床可见严重禁忌可拦截给药。 */
{
  const spec = { id: 'flumazenil-safety-test', init: { ...CASEGEN.BASE } };
  const make = init => E.create({ ...spec, init: { ...spec.init, ...init } });
  const severe = make({ tca: 0.75 }), convulsion = make({ seizure: 0.85 });
  E.give(severe, 'midazolam');
  const initialCosts = severe.cost;
  const refused = E.orderMedication(severe, 'flumazenil');
  ok('严重传导异常使氟马西尼医嘱被拦下，不透露未问到的毒物或收费', !refused.ok &&
    refused.reason.includes('QRS') && !refused.reason.includes('三环') && severe.cost === initialCosts &&
    E.give(severe, 'flumazenil') === null && !severe.given.some(order => order.id === 'flumazenil'));

  E.give(convulsion, 'diazepam', 20);
  const restored = { ...JSON.parse(JSON.stringify(convulsion)), cas: convulsion.cas };
  E.restorePatient(restored);
  ok('已被苯二氮卓控制的严重抽搐仍拦截氟马西尼，读档继续保护', !E.convulsionSigns(convulsion) &&
    [convulsion, restored].every(S => E.orderMedication(S, 'flumazenil').reason.includes('危及生命')));

  const documented = E.create(CASEGEN.generate(7, 502, ['tca']));
  documented.qrsWide = 0.40;
  const notYetKnown = E.orderMedication(documented, 'flumazenil');
  const verified = I.ask(documented, 'witness', 'medications').evidence;
  ok('询得三环类用药及存在临床异常时，氟马西尼禁忌读取实际问诊证据', notYetKnown.status === 'access' &&
    verified.some(note => note.kind === 'tricyclicExposure') &&
    E.orderMedication(documented, 'flumazenil').reason.includes('三环类中毒线索'));

  const occult = make({ tca: 0.5 }), untreated = make({ tca: 0.5 });
  for (const S of [occult, untreated]) E.give(S, 'midazolam');
  ok('尚未发现严重临床表现时，氟马西尼可开单', E.give(occult, 'flumazenil') === 0.2);
  for (let i = 0; i < 108; i++) for (const S of [occult, untreated]) E.tick(S, 5);
  ok('隐匿三环毒性遇氟马西尼后增加抽搐风险', Boolean(E.convulsionSigns(occult)) && !E.convulsionSigns(untreated) &&
    occult.events.filter(event => event.id === 'flumazenil-seizure').length === 1);
}

/* 间歇血透只清除已进入体内的锂和茶碱，停机后原途径继续吸收或输注。 */
{
  const spec = { id: 'dialyzable-overdose-test', init: { ...CASEGEN.BASE } };
  const advance = (S, minutes) => { for (let i = 0; i < minutes; i++) E.tick(S, 60); };
  const activity = S => E.drugOrderActivity(S.pk[0], S.t);
  const lithium = E.create(spec), lithiumControl = E.create(spec);
  for (const S of [lithium, lithiumControl]) {
    E.give(S, 'lithium', 1500);
    advance(S, 75);
  }
  E.ACTIONS.dialysis.apply(lithium);
  for (const S of [lithium, lithiumControl]) advance(S, 180);
  ok('重度锂盐中毒血透后药物负荷及抽搐下降，原有透析降钾仍工作',
    activity(lithium) < 0.65 * activity(lithiumControl) && lithium.gcs > lithiumControl.gcs &&
    lithium.seizure < lithiumControl.seizure && lithium.k < lithiumControl.k - 0.4);

  const early = E.create(spec);
  E.give(early, 'lithium', 1800);
  E.ACTIONS.dialysis.apply(early);
  advance(early, 12);
  ok('口服锂尚未起效时血透不清除未吸收药量', activity(early) === 0 && !early.pk[0].dialyticLoss);
  advance(early, 24);
  const beforeStop = activity(early), lossAtStop = early.pk[0].dialyticLoss.t;
  E.stopDialysis(early);
  const restored = { ...JSON.parse(JSON.stringify(early)), cas: spec };
  E.restorePatient(restored);
  for (const S of [early, restored]) advance(S, 30);
  ok('停透后仍吸收的锂可使毒性再现，读档不抹掉已清除量', activity(early) > beforeStop + 2 &&
    activity(early) === activity(restored) && early.pk[0].dialyticLoss.t === lossAtStop && early.seizure > 0.25);
  const atRestart = activity(restored);
  E.ACTIONS.dialysis.apply(restored);
  advance(restored, 120);
  ok('恢复血透后重新清除循环中的锂', activity(restored) < atRestart && restored.pk[0].dialyticLoss.t > lossAtStop);

  const theophylline = E.create(spec), theophyllineControl = E.create(spec);
  for (const S of [theophylline, theophyllineControl]) {
    E.give(S, 'theophylline', 1250);
    advance(S, 20);
  }
  E.ACTIONS.hemoperfusion.apply(theophylline);
  ok('可行血透时重度茶碱中毒优先提示血透', theophylline.log.at(-1)[1].includes('重度茶碱中毒优先血液透析'));
  E.ACTIONS.dialysis.apply(theophylline);
  for (const S of [theophylline, theophyllineControl]) advance(S, 30);
  ok('茶碱静滴过量时增设血透可加快清除并降低抽搐强度', activity(theophylline) < 0.9 * activity(theophyllineControl) &&
    theophylline.seizure < theophyllineControl.seizure);

  const clipped = E.create(spec), split = E.create(spec);
  for (const S of [clipped, split]) {
    E.give(S, 'theophylline', 1250);
    E.ACTIONS.dialysis.apply(S);
    advance(S, 5);
    E.stopInfusion(S, S.pk[0]);
    S.dialysisUntil = 10 * 60;
  }
  E.tick(clipped, 10 * 60);
  advance(split, 10);
  ok('输注中止和透析结束跨步时只清除两段医嘱内实际进入的剂量',
    clipped.pk[0].dialyticLoss.t === 10 * 60 && Math.abs(activity(clipped) - activity(split)) < 1e-9 &&
    E.infusionProgress(clipped, clipped.pk[0]).deliveredDose === 312.5);

  const other = E.create({ ...spec, tags: ['tca'], init: { ...spec.init, tca: 0.33 } });
  E.ACTIONS.dialysis.apply(other);
  advance(other, 15);
  ok('三环类心脏毒性和无相关用药病例的药代不受此透析联动影响', other.tca === 0.33 &&
    !other.pk.some(order => order.dialyticLoss) && other.k < spec.init.k);
}

// 同一总量拆单后仍形成同等共同暴露。
{
  const spec = { id: 'split-interaction-dose', init: { ...CASEGEN.BASE } };
  const whole = E.create(spec), split = E.create(spec);
  for (const S of [whole, split]) E.give(S, 'captopril', 25);
  E.give(whole, 'spironolactone', 20);
  E.give(split, 'spironolactone', 10);
  E.give(split, 'spironolactone', 10);
  for (let i = 0; i < 45; i++) for (const S of [whole, split]) E.tick(S, 60);
  const key = '卡托普利|螺内酯';
  ok('口服药拆单后的重叠暴露和血钾变化相同', whole._ixAcc?.[key] > 0 &&
    Math.abs(whole._ixAcc[key] - split._ixAcc?.[key]) < 1e-9 && Math.abs(whole.k - split.k) < 1e-9);

  const states = [E.create(spec), E.create(spec), E.create(spec), E.create(spec)];
  for (const [i, S] of states.entries()) {
    if (i < 2) E.give(S, 'metoprolol', 5, '静推');
    if (i % 2 === 0) E.give(S, 'amiodarone', 150, '静滴');
    else for (let n = 0; n < 2; n++) E.give(S, 'amiodarone', 75, '静滴');
    for (let n = 0; n < 10; n++) E.tick(S, 60);
  }
  const [together, togetherSplit, drugOnly, drugOnlySplit] = states.map(S => S.mod.hr);
  ok('输注拆为两单时保留相同的联合降心率幅度', together < drugOnly &&
    Math.abs((together - drugOnly) - (togetherSplit - drugOnlySplit)) < 1e-9);

  const heparinWhole = E.create(spec), heparinSplit = E.create(spec);
  for (const S of [heparinWhole, heparinSplit]) E.give(S, 'heparin', 5000, '静推');
  E.give(heparinWhole, 'aspirin', 300);
  E.give(heparinSplit, 'aspirin', 150);
  E.give(heparinSplit, 'aspirin', 150);
  for (let i = 0; i < 25; i++) for (const S of [heparinWhole, heparinSplit]) E.tick(S, 60);
  ok('肝素合用阿司匹林拆单时保留相同的凝血效应',
    Math.abs(E.coagulation(heparinWhole) - E.coagulation(heparinSplit)) < 1e-9);
}

{
  const S = E.create({ id: 'stopped-infusion-reexposure', init: { ...CASEGEN.BASE } });
  const warnings = () => S.log.filter(entry => entry[1].startsWith('相互作用：')).length;
  E.give(S, 'amiodarone', 150, '静滴');
  E.give(S, 'metoprolol', 5, '静推');
  E.tick(S, 60);
  E.stopInfusion(S, S.pk[0]);
  for (let minute = 0; minute < 35; minute++) E.tick(S, 60);
  ok('停输残余暴露消退后可重新提示', warnings() === 1 &&
    E.give(S, 'amiodarone', 150, '静滴') === 150 && warnings() === 2);
  E.give(S, 'metoprolol', 5, '静推');
  ok('新的共同暴露只提示一次', warnings() === 2);
}

{
  const spec = { id: 'sustained-acetaminophen-interaction', init: { ...CASEGEN.BASE } };
  const warfarinOnly = E.create(spec);
  E.give(warfarinOnly, 'warfarin');
  for (let i = 0; i < 160; i++) E.tick(warfarinOnly, 60);
  for (const [label, doses, intervalHours, qualified] of [
    ['单次常规剂量', 1, 6, false], ['一天集中给药', 12, 2, false], ['连续两天达到每日剂量', 8, 6, false],
    ['连续三天达到每日剂量', 12, 6, true],
  ]) {
    for (const warfarinFirst of [true, false]) {
      const S = E.create(spec);
      for (let i = 0; i < doses - 1; i++) {
        S.t = i * intervalHours * 3600;
        E.give(S, 'acetaminophen');
      }
      S.t = (doses - 1) * intervalHours * 3600;
      const drugs = warfarinFirst ? ['warfarin', 'acetaminophen'] : ['acetaminophen', 'warfarin'];
      for (const id of drugs) E.give(S, id);
      for (let i = 0; i < 160; i++) E.tick(S, 60);
      const warnings = S.log.filter(entry => entry[1].startsWith('相互作用：')).length;
      ok(label + ' 的两种开单顺序符合对乙酰氨基酚门槛', qualified
        ? warnings === 1 && S.coag < warfarinOnly.coag - 0.05
        : warnings === 0 && Math.abs(warfarinOnly.coag - S.coag) < 1e-9);
    }
  }
}

// 对照仅相差阿片医嘱，分别检查拮抗期与拮抗消退后的联合药效。
for (const [opioid, sedative] of [['morphine', 'diazepam'], ['fentanyl', 'midazolam'], ['morphine', 'zolpidem']]) {
  const spec = { id: 'opioid-interaction', init: { ...CASEGEN.BASE } };
  const control = E.create(spec), combination = E.create(spec);
  E.give(combination, opioid);
  for (const S of [control, combination]) {
    E.give(S, sedative);
    E.give(S, 'naloxone');
    E.tick(S, 15 * 60);
  }
  ok(opioid + '/' + sedative + ' 拮抗期间保留镇静药自身效应',
    control.mod.gcs < 0 && combination.mod.gcs === control.mod.gcs && combination.mod.rr === control.mod.rr);
  for (const S of [control, combination]) E.tick(S, 31 * 60);
  ok(opioid + '/' + sedative + ' 拮抗消退后仍有联合抑制',
    combination.mod.rr < control.mod.rr && combination.mod.gcs < control.mod.gcs);
}
{
  const S = E.create({ id: 'antagonist-only', init: { ...CASEGEN.BASE } });
  E.give(S, 'naloxone');
  S.pk.at(-1).eff = { rr: 5, gcs: 3 }; // 旧档曾保存这两个直接效应。
  E.tick(S, 60);
  ok('无阿片时旧医嘱不会额外兴奋呼吸或意识', S.mod.rr === 0 && S.mod.gcs === 0);
}

// 开泵和普通给药共用相互作用提示；未输入即停泵不会产生暴露。
for (const [pump, other] of [['norepi', 'chlorpromazine'], ['heparin', 'aspirin']]) {
  for (const pumpFirst of [true, false]) {
    const S = E.create('hyperkalemia');
    const start = () => E.give(S, pump, undefined, '持续静脉泵入');
    if (pumpFirst) start();
    E.give(S, other);
    if (!pumpFirst) start();
    E.give(S, other);
    ok(pump + ' 两种开单顺序各提示一次', S.log.filter(l => l[1].includes('相互作用')).length === 1);
  }
  const S = E.create('hyperkalemia');
  E.give(S, pump, undefined, '持续静脉泵入');
  E.stopPump(S, pump);
  E.give(S, other);
  ok(pump + ' 未输入即停泵无提示', !S.log.some(l => l[1].includes('相互作用')));
}

/* 固定总量的胰岛素泵入：开始、逐步给药、存档续接与结束 */
{
  const S = E.create('dka');
  const dose = E.give(S, 'insulin', undefined, '泵入');
  const order = S.given[0];
  ok('默认泵入使用所选途径的总量和时长', dose === 2 && order.d === 2 &&
    order.infusionMinutes === 60 && S.log[0][1] === '开始泵入 胰岛素（总量 2 U，输注 60 分钟）');
  ok('开泵时尚未送入胰岛素', E.insulinActivity(S) === 0);
  for (let i = 0; i < 5; i++) E.tick(S, 0.2);
  ok('小步长输入也会累积', E.insulinActivity(S) > 0 && E.insulinActivity(S) < 0.001);
  for (let i = 0; i < 30; i++) E.tick(S, 60);
  const mid = E.insulinActivity(S);
  ok('输注中生效且尚未完成', mid > 0.05 && mid < 0.1 &&
    !S.log.some(([, line]) => line.includes('泵入完成')));

  const restored = { ...JSON.parse(JSON.stringify(S)), cas: S.cas };
  ok('中途恢复存档时保持当前胰岛素效应', E.insulinActivity(restored) === mid);
  while (restored.running && restored.t + 60 < 3600) E.tick(restored, 60);
  E.tick(restored, 3600 - restored.t + 0.2);
  const atEnd = E.insulinActivity(restored);
  E.tick(restored, 60);
  const completions = restored.log.filter(([, line]) => line.includes('泵入完成'));
  ok('跨过终点时只记录一次完成与医嘱时长', completions.length === 1 &&
    completions[0][1] === '胰岛素 泵入完成（总量 2 U，输注 60 分钟）' && completions[0][3] === 3600);
  const expectedAtEnd = 0.2 * (90 / 60) * (1 - Math.exp(-60 / 90)) * Math.exp(-0.2 / 60 / 90);
  ok('累计输注满 2 U 后只余药效衰减', Math.abs(atEnd - expectedAtEnd) < 1e-9 &&
    Math.abs(E.insulinActivity(restored) - atEnd * Math.exp(-1 / 90)) < 1e-9);

  const [action] = restored.given;
  ok('给药记录保留新泵入的总量和时长', action?.d === 2 && action.infusionMinutes === 60 && action.unit === 'U');
}

/* 停掉同一时刻的其中一笔胰岛素医嘱，保存另一笔的完整输注。 */
{
  const spec = { id: 'infusion-stop-test', init: { ...CASEGEN.BASE } };
  const S = E.create(spec);
  E.give(S, 'insulin', 2, '泵入');
  E.give(S, 'insulin', 2, '泵入');
  const [first, second] = S.pk;
  const charges = [S.cost, S.drugCost, S.given[1].cost];
  for (let i = 0; i < 30; i++) E.tick(S, 60);
  const activity = E.insulinActivity(S);
  const otherBed = E.create(spec);
  E.give(otherBed, 'insulin', 2, '泵入');
  ok('只允许停当前床位的实际医嘱', !E.stopInfusion(otherBed, second) && !E.stopInfusion(S, { ...second }));
  ok('停泵即刻保留胰岛素药效和已计费用',
    E.stopInfusion(S, second) && !E.stopInfusion(S, second) &&
    E.insulinActivity(S) === activity && E.infusionProgress(S, first).running &&
    [S.cost, S.drugCost, S.given[1].cost].every((amount, i) => amount === charges[i]));
  const stop = S.log.filter(([, line]) => line.startsWith('停止泵入 胰岛素'));
  ok('同名医嘱按条停用并记录停泵时刻和已输量',
    S.given[0].stoppedAt == null && S.given[1].stoppedAt === 1800 &&
    stop.length === 1 && stop[0][1] === '停止泵入 胰岛素（医嘱 #2，已输 1 / 2 U）' &&
    stop[0][3] === 1800 && stop[0][5] === true);
  const restored = { ...JSON.parse(JSON.stringify(S)), cas: S.cas };
  for (let i = 0; i < 31; i++) E.tick(restored, 60);
  const completed = E.infusionProgress(restored, restored.given[0]);
  const stopped = E.infusionProgress(restored, restored.given[1]);
  const completeActivity = 0.2 * (90 / 60) * (1 - Math.exp(-60 / 90)) * Math.exp(-1 / 90);
  const stoppedActivity = activity / 2 * Math.exp(-31 / 90);
  ok('半程停泵存档重载后剂量维持在 1 U，只有另一条医嘱自动完成',
    !stopped.running && stopped.elapsedMinutes === 30 && stopped.remainingMinutes === 0 && stopped.deliveredDose === 1 &&
    !completed.running && completed.deliveredDose === 2 && !E.stopInfusion(restored, restored.pk[0]) &&
    restored.log.filter(([, line]) => line.includes('胰岛素 泵入完成')).length === 1 &&
    Math.abs(E.insulinActivity(restored) - completeActivity - stoppedActivity) < 1e-9);
}

/* 旧版相同时间、剂量的输注没有给药记录索引，也能单独停用。 */
{
  const S = E.create({ id: 'legacy-infusion-stop-test', init: { ...CASEGEN.BASE } });
  E.give(S, 'insulin', 2, '泵入');
  E.give(S, 'insulin', 2, '泵入');
  for (const order of S.pk) delete order.givenIndex;
  const [first, second] = S.pk;
  ok('开单即停的旧医嘱留下零剂量记录',
    E.stopInfusion(S, second) && S.given[0].stoppedAt == null && S.given[1].stoppedAt === 0 &&
    E.infusionProgress(S, second).deliveredDose === 0 && E.infusionProgress(S, first).running);
}

/* 普通补液和红细胞共享模拟时钟；停止其中一项不影响另一项或存档续输。 */
{
  const spec = { id: 'fluid-blood-infusion-test', init: { ...CASEGEN.BASE } };
  const S = E.create(spec);
  const [volume, redCells] = [S.vol, S.rbcMass];
  E.give(S, 'nacl', 500);
  E.give(S, 'c_rbc', 1);
  const [fluid, blood] = S.pk;
  ok('补液、输血开单时体液与红细胞质量未改变', S.vol === volume && S.rbcMass === redCells &&
    fluid.infusionMinutes === 15 && blood.infusionMinutes === 10);
  for (let minute = 0; minute < 5; minute++) E.tick(S, 60);
  const partialMass = S.rbcMass;
  ok('输注中分段进入体液和红细胞，红细胞只输了一半', S.vol > volume &&
    partialMass > redCells && partialMass < redCells + 10 * volume && E.infusionProgress(S, blood).deliveredDose === 0.5);
  E.stopInfusion(S, blood);
  const restored = JSON.parse(JSON.stringify({ ...S, cas: undefined }));
  restored.cas = spec;
  E.restorePatient(restored);
  for (let minute = 0; minute < 11; minute++) E.tick(restored, 60);
  ok('读档后的输液正常完成，已停红细胞不追加并保持已输量', restored.rbcMass === partialMass &&
    E.infusionProgress(restored, restored.given[0]).deliveredDose === 500 &&
    E.infusionProgress(restored, restored.given[1]).deliveredDose === 0.5 &&
    restored.log.filter(([, line]) => line.includes('静滴完成')).length === 1 &&
    !restored.log.some(([, line]) => line.includes('输血完成') || line.includes('输注完成')));
}

for (const [id, total, delivered, display] of [
  ['prbc', 2, 0.777667, '0.78 / 2 U'],
  ['c_plt', 1, 0.2, '0.20 / 1 U'],
  ['nacl', 500, 242.667, '243 / 500 mL'],
]) {
  const S = E.create({ id: 'stop-infusion-display', init: { ...CASEGEN.BASE } });
  E.give(S, id, total);
  const order = S.pk[0];
  S.t = order.t + order.infusionMinutes * 60 * delivered / total;
  ok(id + ' 停用日志按单位显示，实际输注量保留精度', E.stopInfusion(S, order) &&
    S.log.at(-1)[1].includes('已输 ' + display + '）') &&
    Math.abs(E.infusionProgress(S, order).deliveredDose - delivered) < 1e-9);
}

/* 无物质目录时，旧医嘱也会输到停止为止。已结算的旧存档不会重开医嘱。 */
{
  const catalog = globalThis.SUBSTANCES;
  const spec = { id: 'legacy-fluid-infusion-test', init: { ...CASEGEN.BASE } };
  try {
    delete globalThis.SUBSTANCES;
    const S = E.create(spec);
    const before = [S.vol, S.cl];
    E.give(S, 'saline', 500);
    const [order] = S.pk;
    ok('旧版补液也按容量登记输注且开单无瞬时效应', order.infusionMinutes === 15 &&
      S.vol === before[0] && S.cl === before[1]);
    E.tick(S, 60);
    ok('旧版补液推进后增加体液和氯，停用写入实际已输量',
      S.vol > before[0] && S.cl > before[1] && E.stopInfusion(S, order) &&
      E.infusionProgress(S, S.given[0]).deliveredDose === 500 / 15);
    const old = E.create(spec);
    old.rbcMass += 50;
    old.given.push({ id: 'prbc', n: '浓缩红细胞', d: 1, unit: 'U', route: '输血', t: 0 });
    const settledMass = old.rbcMass;
    E.restorePatient(old);
    E.tick(old, 60);
    ok('旧版已结算的输血读档后不重复输注', old.rbcMass === settledMass && old.pk.length === 0);
  } finally {
    globalThis.SUBSTANCES = catalog;
  }
}

/* 快速碱化按静推实际剂量起效，普通静滴由输注段推进。 */
{
  const spec = { id: 'bicarbonate-delivery-test', init: { ...CASEGEN.BASE, tca: 0.5 } };
  const slow = E.create(spec);
  const fast = E.create(spec);
  const start = slow.tca;
  E.give(slow, 'bicarb', 150, '静滴');
  E.give(fast, 'bicarb', 75, '静推');
  ok('碳酸氢钠静推按实际剂量立即起效，静滴等待送药', slow.tca === start &&
    Math.abs(start - fast.tca - 0.06) < 1e-9 && E.infusionProgress(slow, slow.pk[0]).running);
}

/* 解毒剂应用已输的实际剂量，以标准剂量为效应标尺。 */
{
  const spec = { id: 'nac-delivery-test', init: { ...CASEGEN.BASE } };
  const S = E.create(spec);
  S.tox.apap = 600;
  E.give(S, 'nacetylcysteine', 15);
  const [order] = S.pk;
  ok('小剂量解毒剂开单时药效仍为零', S.tox.apap === 600 && E.infusedDrugActivity(S, order.id) === 0);
  for (let minute = 0; minute < order.infusionMinutes; minute++) E.tick(S, 60);
  ok('十分之一参考量的解毒剂只清除小部分负荷',
    Math.abs(S.tox.apap - 540) < 1e-9 && E.infusedDrugActivity(S, order.id) < 0.2);
}

for (const [condition, drug, hint, standardRescueCare = false] of [
  ['apap', 'nacetylcysteine', 'nac'], ['organophosphate', 'pralidoxime', 'pra'], ['warfarinBleed', 'pcc4', 'reversal'],
  ['dabigatranBleed', 'idarucizumab', 'reversal'], ['digoxinTox', 'digoxinFab', 'fab'],
  ['mtxDelayed', 'glucarpidase', 'rescue'], ['mtxDelayed', 'leucovorin', 'support', true],
  ['fibrinogenBleed', 'cryoprecipitate', 'replace'], ['fibrinogenBleed', 'fibrinogenConcentrate', 'replace'],
  ['pe', 'alteplase', 'anti'],
]) {
  const S = E.create(CASEGEN.generateVersion(2, 101, 8, [condition]));
  S.standardRescueCare = standardRescueCare;
  const hasHint = () => MENTOR.hints(S).some(entry => entry.id === hint);
  const before = hasHint();
  E.give(S, drug);
  E.stopInfusion(S, S.pk.at(-1));
  E.tick(S, 1);
  const atZeroDose = hasHint();
  E.give(S, drug);
  E.tick(S, 1);
  ok(`${drug} 在取消零剂量医嘱后保留导师提示，实际输注后撤下提示`, before && atZeroDose && !hasHint());
}

/* 持续泵入沿模拟时钟生效，调速和停泵沿用当时的药物浓度。 */
for (const [id, rate, unit, halfLife] of [
  ['dobutamine', 5, 'μg/kg/min', 2], ['isoproterenol', 1, 'μg/min', 3],
  ['vasopressin', 0.03, 'U/min', 5],
]) {
  const S = E.create('dka');
  const otherBed = E.create('dka');
  const sub = globalThis.SUBSTANCES.byId(id);
  ok(`${sub.n} 默认持续静脉泵入，开泵时没有瞬时药效`,
    E.give(S, id, undefined, '静推') == null &&
    [0, -1, NaN, Infinity].every(invalid => E.give(S, id, invalid) == null) &&
    E.give(S, id) === rate && E.pumpEffect(S, id) === 0 &&
    S.given[0].route === '持续静脉泵入' &&
    S.log[0][1] === `开始持续静脉泵入 ${sub.n}（${rate} ${unit}）`);
  const cost = S.cost;
  ok(`${sub.n} 重复同速医嘱不叠加，也不影响其他床位`,
    E.give(S, id, rate) == null && E.pumpRate(S, id) === rate && E.pumpRate(otherBed, id) === 0 &&
    S.cost === cost && S.given.length === 1 && S.pk.length === 0 &&
    E.dischargeCheck(S).reasons.some(reason => reason.includes(`泵入${sub.n}`)));
  for (let i = 0; i < 40; i++) E.tick(S, 60);
  const effect = E.pumpEffect(S, id);
  const costBeforeAdjust = S.cost;
  ok(`${sub.n} 连续泵入超过既往单次疗程后仍生效`, S.t === 2400 &&
    effect > 0.99 && Object.entries(sub.eff).every(([key, value]) =>
      Math.abs(S.mod[key] - S.modBase[key] - value * effect) < 1e-9));

  const restored = { ...JSON.parse(JSON.stringify(S)), cas: S.cas };
  ok(`${sub.n} 存档续接原泵速和药效，调速没有瞬时跳变`,
    E.pumpRate(restored, id) === rate && E.pumpEffect(restored, id) === effect &&
    E.give(restored, id, rate / 2) === rate / 2 && E.pumpEffect(restored, id) === effect &&
    E.pumpRate(restored, id) === rate / 2 && restored.cost === costBeforeAdjust);
  E.tick(restored, halfLife * 60);
  const adjusted = E.pumpEffect(restored, id);
  ok(`${sub.n} 降低泵速后药效逐渐减弱`, adjusted < effect && adjusted > 0.57);
  ok(`${sub.n} 停泵记录实际速率，出院评估识别泵已停`,
    E.stopPump(restored, id) === rate / 2 && E.pumpRate(restored, id) === 0 &&
    E.stopPump(restored, id) == null && E.pumpEffect(restored, id) === adjusted &&
    !E.dischargeCheck(restored).reasons.some(reason => reason.includes(`泵入${sub.n}`)));
  E.tick(restored, halfLife * 60);
  const concentration = effect => 3 * effect / (4 - effect);
  ok(`${sub.n} 停泵一个半衰期后浓度减半`,
    Math.abs(concentration(E.pumpEffect(restored, id)) - concentration(adjusted) / 2) < 1e-9);
  const orders = restored.given;
  ok(`${sub.n} 给药记录保留开始、改速与停泵`, orders.length === 3 &&
    orders.every((order, i) => order.pumpAction === ['start', 'adjust', 'stop'][i] && order.unit === unit) &&
    orders[2].d === rate / 2);
  const residual = E.pumpEffect(restored, id);
  ok(`${sub.n} 重新开泵时延续停泵后的残余浓度`,
    E.give(restored, id) === rate && E.pumpEffect(restored, id) === residual);
}

{
  const spec = { id: 'dopamine-diuresis-test', init: { ...CASEGEN.BASE } };
  const S = E.create(spec);
  const control = E.create(spec);
  E.give(S, 'dopamine');
  ok('多巴胺持续泵纳入循环支持，并在开泵时没有瞬时利尿',
    E.activeCirculationSupport(S).running.includes('dopamine') && S.uo === control.uo);
  for (let minute = 0; minute < 5; minute++) {
    E.tick(S, 60);
    E.tick(control, 60);
  }
  const infusedDifference = S.uo - control.uo;
  E.stopPump(S, 'dopamine');
  for (let minute = 0; minute < 12; minute++) {
    E.tick(S, 60);
    E.tick(control, 60);
  }
  ok('多巴胺随泵入增加尿量，停泵后药效随残余浓度减弱',
    infusedDifference > 0.3 && S.uo - control.uo < infusedDifference / 2);
}

{
  const S = E.create({ id: 'finish-pumps-test', init: { ...CASEGEN.BASE } });
  for (const id of ['dopamine', 'nitroprusside', 'norepi']) E.give(S, id);
  E.give(S, 'heparin', 1200, '持续静脉泵入');
  E.tick(S, 5);
  E.stopPump(S, 'norepi');
  E.pausePump(S, 'heparin');
  const { cost, drugCost } = S;
  const heparin = E.pumpDelivery(S, 'heparin');
  E.endCase(S, 'death', '结案测试');
  E.finishPumps(S);
  const stops = S.given.filter(order => order.pumpAction === 'stop').map(order => order.id);
  ok('结案关闭运行和暂停的给药泵，已停的泵只记一次',
    !S.running && stops.length === 4 && new Set(stops).size === 4 &&
    Object.values(S.pumps).every(pump => !pump.rate && !pump.pausedRate));
  ok('结案保留已输时段，清理泵路不重复计费',
    S.cost === cost && S.drugCost === drugCost && E.pumpDelivery(S, 'heparin') === heparin && heparin.seconds === 5);
}

{
  const S = E.create({ id: 'nitroprusside-discharge-test', init: { ...CASEGEN.BASE } });
  E.give(S, 'nitroprusside');
  const running = E.dischargeCheck(S);
  E.stopPump(S, 'nitroprusside');
  const stopped = E.dischargeCheck(S);
  ok('硝普钠输注时需评估停泵后血压，不触发升压药留观', !running.ok &&
    running.majorReasons.some(reason => reason.includes('硝普钠')) && !running.circulationObservation && stopped.ok);
}

/* 血管加压素和其他循环支持泵共用撤除支持后的观察窗口。 */
{
  const S = E.create({ id: 'vasopressin-test', init: { ...CASEGEN.BASE } });
  const observe = () => E.dischargeCheck(S).circulationObservation;
  E.give(S, 'norepi');
  E.give(S, 'vasopressin', 0.03, '泵入');
  E.stopPump(S, 'norepi');
  ok('仅剩血管加压素仍不符合出院条件', !E.dischargeCheck(S).ok &&
    observe()?.phase === 'active' && observe().reason.includes('血管加压素'));
  E.stopPump(S, 'vasopressin');
  const justStopped = observe();
  for (let i = 0; i < 14; i++) E.tick(S, 60);
  E.tick(S, 59);
  const oneSecondLeft = !E.dischargeCheck(S).ok && observe()?.remainingSeconds === 1;
  E.tick(S, 1);
  ok('停完循环支持泵后稳定满 15 分钟方可出院', justStopped?.remainingSeconds === 900 &&
    oneSecondLeft && observe()?.phase === 'complete' && E.dischargeCheck(S).ok);
}

/* 尼卡地平走降压泵路径，并影响高血压病例的床旁血管张力。 */
{
  const spec = CASEGEN.generate(2, 101, ['htnEmergency']);
  const S = E.create(spec);
  const control = E.create(spec);
  const sub = SUBSTANCES.byId('nicardipine');
  const startMap = E.bp(S).map;
  ok('尼卡地平仅按合法静脉泵速开泵，带教识别高血压急症用药',
    E.give(S, sub.id, 5, '静推') == null && E.give(S, sub.id, 15.1) == null &&
    E.give(S, sub.id) === 5 && S.given[0].unit === 'mg/h' && E.pumpEffect(S, sub.id) === 0 &&
    MENTOR.evaluate(S, 'drug', sub.id).ok);
  for (let i = 0; i < 75; i++) {
    for (const state of [S, control]) {
      E.tick(state, 60);
      CASEGEN.step(state, 60, E);
    }
    if (i === 59) ok('尼卡地平起始泵速在第一小时逐步降压',
      E.bp(S).map < E.bp(control).map && E.bp(S).map >= startMap * 0.75 &&
      S.eff.norepi === 0 && S.mod.svr < 0);
  }
  const check = E.dischargeCheck(S);
  ok('尼卡地平持续控制血管张力，用泵时暂缓出院',
    CASEGEN.vascularTone(S).controlled && !CASEGEN.vascularTone(control).controlled &&
    check.reasons.some(reason => reason.includes('仍在持续静脉泵入尼卡地平')) &&
    !check.circulationObservation);
  ok('尼卡地平调速可到 15 mg/h，停泵后药效逐渐消退且无升压观察条件',
    E.give(S, sub.id, 15, sub.route) === 15 &&
    E.give(S, sub.id, 16, sub.route) == null && E.pumpRate(S, sub.id) === 15 &&
    E.stopPump(S, sub.id) === 15 && E.pumpEffect(S, sub.id) > 0 &&
    !E.dischargeCheck(S).circulationObservation);
}

/* 左乙拉西坦走定时静滴路径，止惊在输注过程中逐步起效。 */
{
  const spec = CASEGEN.generate(2, 101, ['seizure']);
  const S = E.create(spec);
  const control = E.create(spec);
  const id = 'levetiracetam';
  ok('左乙拉西坦仅按合法静滴剂量给药，带教优先提示一线止惊',
    E.give(S, id, 2000, '静推') == null && E.give(S, id, 3001) == null &&
    [0, -1, NaN].every(dose => E.give(S, id, dose) == null) && S.given.length === 0 &&
    !MENTOR.evaluate(S, 'drug', id).ok);
  for (const state of [S, control]) E.give(state, 'diazepam', 10);
  ok('一线止惊后仍抽搐，左乙拉西坦开始静滴且无瞬时止惊',
    MENTOR.hints(S).some(hint => hint.id === id) && MENTOR.evaluate(S, 'drug', id).ok &&
    E.give(S, id) === 2000 && S.seizure === control.seizure &&
    S.log[1][1] === '开始静滴 左乙拉西坦（总量 2000 mg，输注 15 分钟）');
  for (let i = 0; i < 14; i++) {
    for (const state of [S, control]) {
      E.tick(state, 60);
      CASEGEN.step(state, 60, E);
    }
    if (i === 0) ok('静滴初期仍可观察到抽搐', S.seizure < control.seizure &&
      E.convulsionSigns(S) && S.mod.gcs < control.mod.gcs);
  }
  const restored = { ...JSON.parse(JSON.stringify(S)), cas: S.cas };
  E.tick(restored, 60);
  CASEGEN.step(restored, 60, E);
  E.tick(restored, 60);
  const completion = restored.log.filter(([, line]) => line.includes('左乙拉西坦 静滴完成'));
  const order = restored.given.find(drug => drug.id === id);
  ok('左乙拉西坦静滴止惊，存档续接准确记录完成时点和给药途径',
    !E.convulsionSigns(restored) && E.convulsionSigns(control) &&
    completion.length === 1 && completion[0][3] === 900 &&
    order?.d === 2000 && order.infusionMinutes === 15 && order.unit === 'mg' && order.route === '静滴');
}

/* 左乙拉西坦提前停用后，已输入的药量仍按延迟时间起效和衰减。 */
{
  const S = E.create({ id: 'seizure-infusion-stop-test', init: { ...CASEGEN.BASE, seizure: 0.9 } });
  E.give(S, 'levetiracetam');
  const [order] = S.pk;
  E.tick(S, 60);
  E.tick(S, 60);
  const seizureBeforeStop = S.seizure;
  ok('提前停止左乙拉西坦只记录部分剂量和需要显示的静滴途径',
    E.stopInfusion(S, order) && S.seizure === seizureBeforeStop &&
    S.log.at(-1)[1] === '停止静滴 左乙拉西坦（医嘱 #1，已输 266.667 / 2000 mg）');
  E.tick(S, 60);
  const gcsEffect = S.mod.gcs - S.modBase.gcs;
  const seizureAfterLag = S.seizure;
  for (let i = 0; i < 15; i++) E.tick(S, 60);
  ok('左乙拉西坦只应用已送达的止惊剂量，既有意识效应逐渐减退',
    seizureAfterLag < seizureBeforeStop && Math.abs(S.seizure - (0.9 - 0.65 * (2 / 15))) < 1e-9 &&
    gcsEffect < 0 && S.mod.gcs - S.modBase.gcs > gcsEffect &&
    !S.log.some(([, line]) => line.includes('静滴完成')));
}

/* 旧版血管加压素泵入医嘱仍按原定时程结束。 */
{
  const S = E.create({ id: 'vasopressin-test', init: { ...CASEGEN.BASE } });
  const order = { id: 'vasopressin', n: '血管加压素', route: '泵入', t: 187, onset: 2,
                  dur: 20, eff: { svr: 4, hr: 2 }, scale: 1 };
  const saved = { t: 187, pk: [order] };
  Object.assign(S, saved);
  E.restoreDischargeObservation(S, saved);
  for (let i = 0; i < 10; i++) E.tick(S, 60);
  const legacy = E.dischargeCheck(S).circulationObservation;
  const legacyEffect = S.mod.svr;
  for (let i = 0; i < 27; i++) E.tick(S, 60);
  ok('旧版血管加压素记录维持药效并自动结束，无需手动停泵',
    legacy?.phase === 'legacy' && legacy.remainingSeconds === 1560 && legacyEffect === 4 &&
    E.pumpRate(S, 'vasopressin') === 0 && S.pk.length === 0 && S.mod.svr === 0 &&
    E.dischargeCheck(S).circulationObservation?.phase === 'observing');
}

/* 既有静推存档走原 PK 时程，到期清除。 */
{
  const S = E.create('dka');
  const { id, n, eff } = globalThis.SUBSTANCES.byId('dobutamine');
  S.pk.push({ id, n, route: '静推', t: 0, dur: 20, onset: 3, eff, scale: 1 });
  delete S.pumps;
  for (let i = 0; i < 10; i++) E.tick(S, 60);
  const legacyEffect = S.mod.sv;
  for (let i = 0; i < 27; i++) E.tick(S, 60);
  ok('旧版多巴酚丁胺保留暂时药效，到期清除', legacyEffect === 16 &&
    E.pumpRate(S, id) === 0 && S.pk.length === 0 && S.mod.sv === 0);
}

/* 静推仍即时生效，旧泵入记录缺少时长时不会重新启动泵。 */
{
  const S = E.create('sepsis');
  E.give(S, 'insulin', 2, '静推');
  ok('静推的已给剂量与即时效应保持一致', E.insulinActivity(S) === 0.2 &&
    S.log[0][1] === '给予 胰岛素 2U（静推）');
  S.pk[0].route = S.given[0].route = '泵入';
  E.tick(S, 60);
  ok('旧泵入记录保持原有药效', E.insulinActivity(S) < 0.2 &&
    !S.log.some(([, line]) => line.includes('泵入完成')));
}

console.log(`相互作用与输注 PK 测试：${pass}/${pass+fail} 通过`);
process.exit(fail ? 1 : 0);
