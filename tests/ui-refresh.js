const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

let passed = 0, failed = 0;
function check(label, condition) {
  console.log(`${condition ? 'PASS' : 'FAIL'} ${label}`);
  condition ? passed++ : failed++;
}

const dashboard = read('dashboard.html');
const dividends = read('dividends.html');
const targets = read('targets.html');
const css = read('css/ui-refresh.css');

for (const [name, html, bodyClass] of [
  ['لوحة التحكم', dashboard, 'ui-dashboard'],
  ['التوزيعات', dividends, 'ui-dividends'],
  ['الأهداف', targets, 'ui-targets'],
]) {
  check(`${name}: طبقة التحسين محمّلة`, html.includes('css/ui-refresh.css?v=20261204a'));
  check(`${name}: التحسين محصور بالصفحة`, html.includes(`class="ui-refresh ${bodyClass}"`));
  check(`${name}: انتقال سريع داخل المحتوى`, /<main class="main">[\s\S]*?<nav class="page-jumps"/.test(html));
}

check('لوحة التحكم: معالم الأقسام السبعة موجودة',
  ['overview','performance','income','liquidity','risk','allocation','holdings']
    .every(id => dashboard.includes(`id="dashboard-${id}"`)));
check('التوزيعات: نموذج التسجيل مطوي افتراضياً',
  dividends.includes('<details class="card action-panel" id="add-dividend">') && !dividends.includes('<details class="card action-panel" id="add-dividend" open>'));
check('التوزيعات: النموذج والحسابات احتفظت بمعرّفاتها',
  ['div-form','d-date','d-ticker','d-name','d-amount','d-month','d-year'].every(id => dividends.includes(`id="${id}"`)));
check('الأهداف: دليل الحالات مطوي دون حذف محتواه',
  targets.includes('<details class="legend-panel">') && targets.includes('السقف الدستوري'));
check('الأهداف: مناطق العمل الأربع قابلة للوصول',
  ['stock-targets-card','sector-targets-card','rebalancing-card','maintenance-card'].every(id => targets.includes(`id="${id}"`)));
check('الاستجابة: نقاط التوقف للجوال موجودة', css.includes('@media (max-width: 768px)') && css.includes('@media (max-width: 520px)'));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
