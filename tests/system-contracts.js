// حرّاس المنظومة: يثبت أن الصفحات تقرأ الحقائق المشتركة بالتعريف نفسه.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
let ok = 0, bad = 0;
function test(name, condition) {
  if (condition) { ok++; console.log('PASS ' + name); }
  else { bad++; console.error('FAIL ' + name); }
}
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

// نشغّل دالة الحسم نفسها من utils.js، لا نسخة مماثلة في الاختبار.
const utils = read('js/utils.js');
const resolverSrc = utils.match(/function resolveActivePortfolioTasks\(rows\) \{[\s\S]*?\n\}/)?.[0];
test('دالة حسم المهمة موجودة', !!resolverSrc);
const ctx = { Date, Number, String, Array, Object };
vm.createContext(ctx);
vm.runInContext(resolverSrc, ctx);

const sample = [
  { id: 'a', ticker: ' 2222 ', status: 'active', type: 'hold', created_at: '2026-11-29T10:00:00Z', updated_at: '2026-11-29T10:00:00Z' },
  { id: 'b', ticker: '2222', status: 'active', type: 'accumulation', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-11-29T11:00:00Z' },
  { id: 'c', ticker: '1120', status: 'done', type: 'liquidation', updated_at: '2026-12-01T00:00:00Z' },
];
const resolved = ctx.resolveActivePortfolioTasks(sample);
test('آخر تحديث هو المرجع', resolved.byTicker['2222']?.id === 'b');
test('الرمز يُوحّد قبل الحسم', Object.keys(resolved.byTicker).length === 1);
test('التكرار يظهر كتعارض', resolved.conflicts['2222'] === 2);

for (const file of ['js/targets.js', 'js/dashboard.js', 'js/decision-engine.js']) {
  test(`${file} يستخدم الحسم المشترك`, read(file).includes('resolveActivePortfolioTasks('));
}
test('اللوحة تفشل بإغلاق عند خطأ مصدر', read('js/dashboard.js').includes('requiredSupaErrors(['));
test('الأهداف لا تنسخ الوزن إلى holdings', !/from\('holdings'\)\.update\(\{\s*target_weight/.test(read('js/targets.js')));

const wealthSrc = utils.match(/function activeSukukTotal\(sukukData\) \{[\s\S]*?(?=\/\/ ── Shared localStorage key constants)/)?.[0];
test('معادلة صافي الثروة المشتركة موجودة', !!wealthSrc);
vm.runInContext(wealthSrc, ctx);
const wealth = ctx.calculateNetWorthComponents({
  holdings: [{ shares: 10, current_price: 100 }],
  portfolioCash: 500,
  sukukData: { opportunities: [{ status: 'مشترك', amount: 200 }] },
  realEstate: [{ current_value: 300, status: 'owned', is_active: true }],
  assets: [{ category: 'sukuk', value: 200 }, { category: 'bank', value: 100 }],
  liabilities: [{ value: 50 }],
});
test('صافي الثروة يشمل المكونات الستة', wealth.netWorth === 2050);
test('الصكوك اليدوية لا تُعد مرتين', wealth.dedupSukuk && wealth.excludedManualSukuk === 200);
for (const file of ['js/dashboard.js', 'js/networth.js', 'js/settings.js']) {
  test(`${file} يستخدم معادلة صافي الثروة`, read(file).includes('calculateNetWorthComponents('));
}

for (const [file, constant] of [
  ['js/decision-engine.js', 'REVIEW_CYCLE_DAYS'],
  ['js/review-log.js', 'REVIEW_DUE_DAYS'],
  ['js/settings.js', 'REVIEW_CYCLE_DAYS'],
  ['js/targets.js', 'TG_REVIEW_CYCLE_DAYS'],
]) {
  test(`${file} يستخدم دورة الدستور`, new RegExp(`const\\s+${constant}\\s*=\\s*CYCLE_DAYS`).test(read(file)));
}

// أي صفحة تحمّل الملف المشترك يجب أن تحمّل الإصدار نفسه.
const htmlFiles = fs.readdirSync(ROOT).filter(f => f.endsWith('.html'));
for (const asset of ['utils', 'constitution']) {
  const versions = new Map();
  for (const file of htmlFiles) {
    const m = read(file).match(new RegExp(`js/${asset}\\.js\\?v=([^"']+)`));
    if (m) versions.set(file, m[1]);
  }
  test(`إصدار ${asset}.js موحّد في ${versions.size} صفحة`, new Set(versions.values()).size === 1);
  test(`${asset}.js يحمل إصدار النشرة الحالية`, [...versions.values()].every(v => v === '20261129b'));
}

console.log(`\n${ok} passed, ${bad} failed`);
if (bad) process.exit(1);
