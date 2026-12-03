/* 提示可达性审计：上级医师的每条建议必须指向游戏里真实存在的操作/药物 */
const assert = require('node:assert/strict');
require('../prototype/substances.js');
require('../prototype/generator.js');
require('../prototype/mentor.js');
const E = require('../prototype/engine.js');
const Intake = require('../prototype/intake.js');
const G = globalThis.CASEGEN, M = globalThis.MENTOR, SUB = globalThis.SUBSTANCES;

/* 未实现的医疗概念（若出现在提示里，说明玩家照做会找不到入口） */
const MISSING = ['高压氧', '交叉配血', '血库', '呼吸机参数', '动脉穿刺', '中心静脉置管', '肺动脉导管测压', '胃管', '导尿管冲洗', '亚低温'];
/* 存在的操作名（用于正向核对） */
const ACT_NAMES = [...Object.values(E.ACTIONS), ...Object.values(E.ADVANCED_DEVICES), require('../prototype/pe-intervention')].map(a => a.name);
const DRUG_NAMES = SUB.DRUGS.map(d => d.n);

let hits = [], checked = 0;
for (const m of G.MODULES) {
  const texts = [];
  if (m.hint) texts.push(['case-hint', m.hint]);
  const rules = (M.RULES && M.RULES[m.tag]) || [];
  for (const r of rules) texts.push(['mentor:' + r.id, [r.c, r.d, r.s].filter(Boolean).join(' ')]);
  for (const [tag, t] of texts) {
    checked++;
    for (const w of MISSING) if (t.includes(w)) hits.push(`${m.id}/${tag} → 提到未实现的「${w}」`);
  }
}
/* 提示里若写\"操作 → X\"，X 必须是真实操作名或药物名（给个大致校验） */
for (const m of G.MODULES) {
  const all = [m.hint || ''].concat(((M.RULES && M.RULES[m.tag]) || []).map(r => r.s || '')).join(' ');
  const mm = all.match(/操作\s*→\s*([^\s，。；、）)]+)/g) || [];
  for (const s of mm) {
    const name = s.replace(/操作\s*→\s*/, '').trim();
    const ok = ACT_NAMES.some(a => a.includes(name) || name.includes(a));
    if (!ok) hits.push(`${m.id} → 「操作 → ${name}」没有对应操作`);
  }
  const md = all.match(/给药\s*→\s*([^\s，。；、）)]+)/g) || [];
  for (const s of md) {
    const name = s.replace(/给药\s*→\s*/, '').trim();
    const ok = DRUG_NAMES.some(d => d.includes(name) || name.includes(d));
    if (!ok) hits.push(`${m.id} → 「给药 → ${name}」没有对应药物`);
  }
}
console.log(`提示审计：检查 ${checked} 条提示/规则`);
if (hits.length) { hits.forEach(h => console.log('  ✗', h)); process.exit(1); }
console.log('✓ 所有提示都指向可执行的操作或药物');

function advance(S, until) {
  while (S.running && S.t < until) {
    E.tick(S, 1);
    G.step(S, 1, E);
  }
  E.pollTests(S);
}

for (const difficulty of [1, 5, 6]) {
  const S = E.create(G.generate(difficulty, 301));
  assert.equal(M.advise(S, 'learning').id, 'fluid', '入院低灌注时先给循环处置提示');
  advance(S, 180);
  const before = M.advise(S, 'learning');
  assert.doesNotMatch(before.text, /血钙升高|降钙素|甲状旁腺/);
  if (difficulty >= 5) assert.match(before.text, /补查血钙/);
  const readyAt = E.orderTest(S, 'poct_ica');
  assert.notEqual(M.advise(S, 'learning').id, 'highCalcium');
  advance(S, readyAt);
  assert.ok(E.knownResults(S).ca);
  if (difficulty === 1) {
    assert.notEqual(M.advise(S, 'learning').id, 'highCalcium');
  } else {
    assert.match(M.advise(S, 'learning').text, /血钙升高.*降钙素/);
    assert.doesNotMatch(M.advise(S, 'attending').text, /降钙素/);
    assert.equal(M.advise(S, 'expert').empty, true);
    const stabilizedSpo2 = S.spo2;
    S.spo2 = 82;
    assert.notEqual(M.advise(S, 'learning').id, 'highCalcium', '重度低氧时暂停非即时处置的血钙提示');
    S.spo2 = stabilizedSpo2;
    S.ca = 1.18;
    advance(S, E.orderTest(S, 'total_calcium'));
    assert.ok(E.knownResults(S).totalCalcium.value < 2.8);
    assert.notEqual(M.advise(S, 'learning').id, 'highCalcium', '较新的总钙复测优先于先前的离子钙结果');
  }
}

const combined = E.create(G.generate(6, 109));
Intake.init(combined);
assert.deepEqual(combined.cas.cases, ['cellulitis', 'adrenalCrisis']);
assert.equal(M.advise(combined, 'learning').id, 'metabolic');
assert.doesNotMatch(M.advise(combined, 'learning').text, /氢化可的松/);
assert.equal(Intake.ask(combined, 'records', 'medications').status, 'learned');
assert.match(M.advise(combined, 'learning').text, /氢化可的松.*纠正低血糖/);
