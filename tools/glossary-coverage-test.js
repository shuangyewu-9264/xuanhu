/* 术语表全覆盖测试：游戏里能看到的检查、操作、设备、药物、疾病、心律与状态标签都要能查到 */
const assert = require('node:assert/strict');
const fs = require('fs');

require('../prototype/substances.js');
require('../prototype/generator.js');
require('../prototype/signs.js');
require('../prototype/exams.js');
require('../prototype/formulas.js');
const E = require('../prototype/engine.js');
const G = require('../prototype/glossary.js');

G.search('');
const names = new Set(G.TERMS.map(t => t.n));
const missing = [];
const check = (label, items) => {
  for (const name of items) {
    if (!name) continue;
    const hit = names.has(name) || G.TERMS.some(t => t.abbr === name || t.alt === name);
    if (!hit) missing.push(`${label}:${name}`);
  }
};

/* 疾病 */
check('疾病', globalThis.CASEGEN.MODULES.map(m => m.name));
/* 体征 */
check('体征', globalThis.SIGNS.catalog().map(s => s.name));
/* 检查与查体 */
check('检查', [...Object.values(E.TESTS), ...Object.values(E.EXAMS)].map(t => t.name));
/* 操作 */
check('操作', Object.values(E.ACTIONS).map(a => a.name));
/* 高级设备 */
check('设备', Object.values(E.ADVANCED_DEVICES).map(d => d.name));
/* 药物 */
check('药物', (globalThis.SUBSTANCES ? globalThis.SUBSTANCES.ALL : []).filter(d => d.kind === 'drug').map(d => d.n));
/* 心律标签（ecg.js 的 LABELS + 特殊标签） */
const ecg = fs.readFileSync(__dirname + '/../prototype/ecg.js', 'utf8');
const rhythmLabels = [...ecg.matchAll(/'(窦性心律[^']*|心室颤动|心静止|有组织心电活动|心房颤动|规则窄 QRS 心动过速|三度房室传导阻滞|单形性室速|心室起搏[^']*|心律未识别|缓慢心室节律|RR 间期不规则)'/g)]
  .map(m => m[1]);
check('心律', [...new Set(rhythmLabels)]);

if (missing.length) {
  console.log('缺少术语（' + missing.length + '）：');
  for (const m of missing) console.log('  ' + m);
  process.exit(1);
}

const cats = {};
for (const t of G.TERMS) {
  const c = G.categoryOf(t);
  cats[c] = (cats[c] || 0) + 1;
}
console.log('术语表 ' + G.TERMS.length + ' 条，全部覆盖：');
console.log('  ' + Object.entries(cats).map(([k, v]) => k + ' ' + v).join(' · '));
