/* 速记公式与术语表收录的回归测试 */
const assert = require('node:assert/strict');
require('../prototype/substances.js');
require('../prototype/generator.js');
require('../prototype/signs.js');
require('../prototype/exams.js');
require('../prototype/formulas.js');
const F = require('../prototype/formulas.js');
const G = require('../prototype/glossary.js');

assert.ok(F.LIST.length >= 20, '公式至少 20 条，实际 ' + F.LIST.length);

const ids = new Set();
for (const f of F.LIST) {
  assert.ok(f.id && !ids.has(f.id), '公式 id 唯一：' + f.id);
  ids.add(f.id);
  assert.ok(f.name, f.id + ' 缺少名称');
  assert.ok(f.expr && f.expr.length >= 4, f.id + ' 缺少公式');
  assert.ok(f.example, f.id + ' 缺少代入示例');
  assert.ok(f.note, f.id + ' 缺少提示');
  assert.ok(Array.isArray(f.vars) && f.vars.length, f.id + ' 缺少变量说明');
  for (const v of f.vars) assert.ok(v.length >= 3, f.id + ' 变量需含 符号/含义/单位');
}

/* 每条公式都要能在术语表里查到（同名或带缩写） */
G.search('');
const names = new Set(G.TERMS.map(t => t.n));
for (const f of F.LIST) {
  const hit = names.has(f.name) || names.has(f.name + '（' + f.abbr + '）');
  assert.ok(hit, '术语表缺少公式：' + f.name);
}

/* 装置操作与公式分类都要有内容 */
const cats = {};
for (const t of G.TERMS) {
  const c = G.categoryOf(t);
  cats[c] = (cats[c] || 0) + 1;
}
assert.ok(cats['装置操作'] >= 10, '装置操作条目不足：' + (cats['装置操作'] || 0));
assert.ok(cats['速记公式'] >= 15, '速记公式条目不足：' + (cats['速记公式'] || 0));

/* 搜「速记」能按分类命中公式 */
assert.ok(G.search('速记').length >= 15, '按分类名「速记」搜索应命中公式');

console.log(`公式 ${F.LIST.length} 条；术语表 ${G.TERMS.length} 条（装置 ${cats['装置操作']}、公式 ${cats['速记公式']}）；全部通过`);
