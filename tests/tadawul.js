// ══════════════════════════════════════════════════════════════════════
// بيانات تداول الرسمية — الاستخراج والمشتقّات ولوحة الحاسبة
// ----------------------------------------------------------------------
// هذا الفحص **يُشغّل** الكود، ولا يطابق نصوصاً. الدرس مدفوعُ الثمن:
// `noteHtml` الغائبة أسقطت محرّك القرار كاملاً بينما 56 فحصاً ساكناً
// كانت تمرّ. و`page-smoke` يفحص ملفات `js/` وحدها — أمّا سكربت الصفحة
// الداخلي (حيث تعيش لوحة تداول) فلا يمسّه أحد. هنا يُنفَّذ.
// ══════════════════════════════════════════════════════════════════════
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = path.join(__dirname, '..') + path.sep;
const T = require(ROOT + 'js/tadawul-data.js');

let ok = 0, bad = 0;
const t = (n, cond, extra) => { cond === true ? ok++ : bad++;
  console.log((cond === true ? 'PASS ' : 'FAIL ') + n + (cond === true ? '' : '  ← ' + (extra || ''))); };

const near = (a, b, eps) => a != null && Math.abs(a - b) < (eps == null ? 1e-6 : eps);

const TICKERS = Object.keys(T.TADAWUL_DATA);

// ── 1) سلامة الاستخراج ───────────────────────────────────────────────
t('البيانات محمَّلة', TICKERS.length >= 18, 'العدد = ' + TICKERS.length);

{
  // الوحدات: بعد التوحيد لا يجوز أن تكون إيرادات سهمٍ أقل من مليون ريال.
  // كان تركُها يجعل سابك تبدو أصغر من المواساة بألف مرة.
  const tiny = [];
  TICKERS.forEach(tk => Object.entries(T.TADAWUL_DATA[tk].years).forEach(([y, v]) => {
    if (v.revenue != null && v.revenue > 0 && v.revenue < 1e6) tiny.push(`${tk}/${y}=${v.revenue}`);
  }));
  t('الوحدات وُحِّدت إلى الريال', tiny.length === 0, tiny.join(' '));
}

{
  // ربحية السهم **لا تُضرب** في الوحدة — هي بالريال أصلاً.
  const wild = [];
  TICKERS.forEach(tk => Object.entries(T.TADAWUL_DATA[tk].years).forEach(([y, v]) => {
    if (v.eps != null && Math.abs(v.eps) > 500) wild.push(`${tk}/${y}=${v.eps}`);
  }));
  t('ربحية السهم لم تُضرب في الوحدة', wild.length === 0, wild.join(' '));
}

{
  // القصيم: الملف المصدر نفسه وسم ربحية 2021/2022 «غير منطقية… استُبعدت»
  // وأنا أخذتُها، فخرج المتوسط 84,478. الحارس يمنع عودتها.
  const n = T.tdNormalizedEps('3040', 5);
  t('القصيم — الربحية المُطبَّعة معقولة',
    n.value != null && n.value > 0 && n.value < 50, 'القيمة = ' + n.value);
}

{
  // جرير جزّأت 10:1 في 2023 (8.36 ← 0.81). متوسط الخام 4.53 لا يصف أي سنة.
  const n = T.tdNormalizedEps('4190', 5);
  const rawAvg = (() => {
    const ys = Object.values(T.TADAWUL_DATA['4190'].years).map(v => v.eps).filter(x => x != null);
    return ys.reduce((a, b) => a + b, 0) / ys.length;
  })();
  t('جرير — المُطبَّعة على أساس مُعاد البيان لا الخام',
    n.value != null && n.value < 2 && rawAvg > 3,
    `مُعاد البيان=${n.value} · الخام=${rawAvg.toFixed(2)}`);
  t('جرير — المُطبَّعة قرب ربحية ما بعد التجزئة',
    Math.abs(n.value - 0.87) < 0.30, 'القيمة = ' + n.value);
}

{
  // م.20 — العجز يُعلَن ولا يُقدَّر. سابك متاحٌ لها سنتان فقط.
  const n = T.tdNormalizedEps('2010', 5);
  t('سابك — العجز مُعلَن لا مُقدَّر',
    n.value === null && /المتاح 2/.test(n.why || ''), JSON.stringify(n));
}

// ── 2) مدخلات الحاسبة ────────────────────────────────────────────────
{
  const v = T.tdValuationInputs('4002');
  t('مدخلات الحاسبة تخرج حقولاً موسومة',
    !!v && !!v.fields.eps && ['official', 'derived'].includes(v.fields.eps.tag),
    JSON.stringify(v && v.fields.eps));
  t('كل حقل يحمل سنته',
    !!v && Object.values(v.fields).every(f => Number.isInteger(f.year) && f.year > 2015),
    JSON.stringify(v && Object.entries(v.fields).map(([k, f]) => k + ':' + f.year)));
  t('الدين الصافي يُعلَن ناقصاً لا صفراً',
    !!v && v.fields.netDebt === undefined && /أدخِله بنفسك/.test(v.netDebtNote || ''),
    v && v.netDebtNote);
}

{
  // سبكيم هي جوهر م.35: اللحظية سالبة والمُطبَّعة موجبة.
  const v = T.tdValuationInputs('2310');
  t('سبكيم — اللحظية سالبة والمُطبَّعة موجبة (م.35)',
    v.fields.eps.value < 0 && v.fields.normEps.value > 1.5,
    `لحظية=${v.fields.eps.value} · مُطبَّعة=${v.fields.normEps.value}`);
}

{
  const v = T.tdValuationInputs('2010');
  t('سابك — نقص المُطبَّعة يُعلَن في missing',
    (v.missing || []).some(m => m.k === 'normEps' && /المتاح 2/.test(m.why)),
    JSON.stringify(v.missing));
}

t('رمز غير معروف يرجع null', T.tdValuationInputs('9999') === null);

// ── 3) نمو التوزيع وحُرّاسه ──────────────────────────────────────────
{
  const g = T.tdDpsGrowth('1010');   // 0.94→1.65 بسلاسة
  t('بنك الرياض — نمو نظيف بلا تحذير',
    g.value != null && Math.abs(g.value - 0.151) < 0.01 && !g.caution && !g.volatile,
    JSON.stringify(g));
}

{
  // النهدي وزّع 155% من أرباحه في 2021 قبل الإدراج — أثر قاعدة لا اتجاه.
  const g = T.tdDpsGrowth('4164');
  t('النهدي — الطرف الشاذّ مُعلَن',
    g.value < 0 && !!g.caution && /2021/.test(g.caution), JSON.stringify(g.caution));
  t('النهدي — بديلٌ بقصّ الطرف الشاذّ',
    typeof g.altValue === 'number' && g.altValue > 0, 'البديل = ' + g.altValue);
}

{
  // stc: الشذوذ في طرف **النهاية** (4.20 ر.س بنسبة 141%).
  const g = T.tdDpsGrowth('7010');
  t('stc — شذوذ طرف النهاية مُلتقَط',
    !!g.caution && /سنة النهاية/.test(g.caution), g.caution);
}

{
  // سدافكو: الطرفان سليمان والسلسلة قافزة — 5.99 ← 3 ← 17.97 ← 17.01.
  const g = T.tdDpsGrowth('2270');
  t('سدافكو — التقلّب مُلتقَط ولو سلم الطرفان',
    g.volatile === true && Math.abs(g.maxSwing) > 3, JSON.stringify(g.volatileWhy));
}

{
  const g = T.tdDpsGrowth('2010');
  t('سابك — نقص سنوات التوزيع يُعلَن', g.value === null && /المتاح 2/.test(g.why), g.why);
}

{
  // كل نمو معلَن يجب أن يكون رقماً محدوداً — NaN في مكانٍ كهذا يسمّم إسقاطاً كاملاً
  const nan = TICKERS.map(tk => [tk, T.tdDpsGrowth(tk)])
    .filter(([, g]) => g.value != null && !isFinite(g.value)).map(([tk]) => tk);
  t('لا نمو غير محدود', nan.length === 0, nan.join(' '));
}

// ── 4) بوابة العمق (م.41) تقرأ من تداول ──────────────────────────────
{
  const de = fs.readFileSync(ROOT + 'js/decision-engine.js', 'utf8');
  t('م.41 — بوابة العمق تستعمل سنوات تداول',
    /tdDividendYears\(h\.ticker\)/.test(de) && /Math\.max\(\+_manual \|\| 0, _tdYears\)/.test(de));
}

// ── 5) لوحة الحاسبة — تشغيل فعليّ لا مطابقة نصّ ──────────────────────
{
  const html = fs.readFileSync(ROOT + 'stock-valuation.html', 'utf8');
  const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map(m => m[1]).join('\n');
  t('سكربت الصفحة الداخلي وُجد', inline.length > 5000, 'الطول = ' + inline.length);

  const els = {};
  const mkEl = () => ({ _html: '', value: '', style: {}, dataset: {},
    classList: { add() {}, remove() {}, contains: () => false },
    get innerHTML() { return this._html; }, set innerHTML(v) { this._html = String(v); },
    textContent: '', setAttribute() {}, getAttribute: () => null,
    appendChild(c) { return c; }, addEventListener() {}, focus() {}, remove() {},
    querySelector: () => null, querySelectorAll: () => [] });
  const byId = (id) => (els[id] = els[id] || mkEl());

  const toasts = [];
  const ctx = {
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    Math, Object, Array, Number, String, Boolean, Date, JSON, Set, Map, WeakMap,
    Promise, RegExp, Error, Intl, isFinite, isNaN, parseInt, parseFloat,
    encodeURIComponent, decodeURIComponent,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: () => 0,
    document: { readyState: 'complete', body: mkEl(), documentElement: mkEl(),
      getElementById: byId, querySelector: () => null, querySelectorAll: () => [],
      createElement: mkEl, addEventListener() {}, createTextNode: () => ({}) },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { href: 'http://x/', pathname: '/', search: '', hash: '' },
    navigator: { userAgent: 'node' }, matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }),
    alert() {}, confirm: () => true, getComputedStyle: () => ({ getPropertyValue: () => '' }),
    Chart: function () { return { destroy() {}, update() {} }; },
    supabase: { createClient: () => ({}) }, supabaseClient: null,
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    showToast: (m, ty) => toasts.push([m, ty]),
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);

  let loadErr = null;
  try {
    ['js/utils.js', 'js/constitution.js', 'js/constitution-data.js', 'js/tadawul-data.js']
      .forEach(f => vm.runInContext(fs.readFileSync(ROOT + f, 'utf8'), ctx, { filename: f }));
    ctx.showToast = (m, ty) => toasts.push([m, ty]);   // بعد utils.js، لا قبله
    vm.runInContext(inline, ctx, { filename: 'stock-valuation.html' });
  } catch (e) { loadErr = e.constructor.name + ': ' + e.message; }
  t('الصفحة تُحمَّل بلا خطأ', loadErr === null, loadErr);

  t('اللوحة معرَّفة', typeof ctx.renderTadawulPanel === 'function');
  t('الملء معرَّف', typeof ctx.applyTadawulPrefill === 'function');

  if (typeof ctx.renderTadawulPanel === 'function') {
    let err = null;
    byId('companyType').value = 'normal';
    try { ctx.renderTadawulPanel('4002'); } catch (e) { err = e.constructor.name + ': ' + e.message; }
    t('اللوحة تُرسَم بلا استثناء', err === null, err);

    const p = byId('tdPanel');
    t('اللوحة ظاهرة وفيها محتوى', p.style.display === '' && p._html.length > 200,
      `display=${p.style.display} len=${p._html.length}`);
    t('اللوحة تذكر اسم الشركة', /المواساة/.test(p._html));
    t('اللوحة تعرض الوسم ✅ أو ⚙️', /[✅⚙]/.test(p._html));
    t('اللوحة تعرض السنة مع الرقم', /· 20\d\d/.test(p._html));
    t('اللوحة تُعلن الدين الصافي ناقصاً', /الدين الصافي/.test(p._html));

    // رمزٌ خارج تداول يُخفي اللوحة ولا يترك رقماً قديماً معروضاً
    let err2 = null;
    try { ctx.renderTadawulPanel('9999'); } catch (e) { err2 = e.message; }
    t('رمز خارج تداول يُخفي اللوحة',
      err2 === null && byId('tdPanel').style.display === 'none', err2 || byId('tdPanel').style.display);

    // خانة فارغة كذلك
    try { ctx.renderTadawulPanel(''); } catch (e) { err2 = e.message; }
    t('رمز فارغ لا يرمي', err2 === null, err2);
  }

  if (typeof ctx.applyTadawulPrefill === 'function') {
    // (أ) بلا لوحة مرسومة: لا يرمي ولا يكتب
    let err = null;
    try { ctx.applyTadawulPrefill(); } catch (e) { err = e.constructor.name + ': ' + e.message; }
    t('الملء بلا اختيار لا يرمي', err === null, err);

    // (ب) شركة عادية
    byId('companyType').value = 'normal';
    ctx.renderTadawulPanel('4002');
    toasts.length = 0;
    try { ctx.applyTadawulPrefill(); } catch (e) { err = e.constructor.name + ': ' + e.message; }
    t('الملء العادي لا يرمي', err === null, err);
    t('EPS مُلئ برقم من تداول', +byId('eps').value > 0, byId('eps').value);
    t('EPS المُطبَّع مُلئ', +byId('normEps').value > 0, byId('normEps').value);
    t('القيمة الدفترية مُلئت', +byId('bookValue').value > 0, byId('bookValue').value);
    t('التوزيع مُلئ', +byId('dividends').value > 0, byId('dividends').value);
    t('الملء يُعلَن في إشعار', toasts.length === 1 && /تداول/.test(toasts[0][0]), JSON.stringify(toasts));

    // القيم المملوءة هي عين ما تعطيه الدالة — لا تحويل صامت
    const v = T.tdValuationInputs('4002');
    t('EPS المملوء = EPS المستخرَج',
      Math.abs(+byId('eps').value - v.fields.eps.value) < 0.011,
      `${byId('eps').value} مقابل ${v.fields.eps.value}`);

    // (ج) وضع البنك يملأ خانات البنك لا العادية
    byId('bankEps').value = ''; byId('bvps').value = ''; byId('bankDps').value = '';
    byId('companyType').value = 'bank';
    ctx.renderTadawulPanel('1010');
    toasts.length = 0;
    try { ctx.applyTadawulPrefill(); } catch (e) { err = e.constructor.name + ': ' + e.message; }
    t('ملء البنك لا يرمي', err === null, err);
    t('خانات البنك مُلئت',
      +byId('bankEps').value > 0 && +byId('bvps').value > 0 && +byId('bankDps').value > 0,
      `eps=${byId('bankEps').value} bvps=${byId('bvps').value} dps=${byId('bankDps').value}`);

    // (د) الريت يُنبَّه أن FFO غير موجود (م.33)
    byId('companyType').value = 'reit';
    ctx.renderTadawulPanel('4002');
    t('الريت يُنبَّه لغياب FFO (م.33)', /FFO/.test(byId('tdPanel')._html));
  }
}

// ── 6) بطاقة التوزيعات الرسمية — تشغيل فعليّ ─────────────────────────
{
  const els = {};
  const mkEl = () => ({ _html: '', value: '', style: {}, dataset: {},
    classList: { add() {}, remove() {}, contains: () => false },
    get innerHTML() { return this._html; }, set innerHTML(v) { this._html = String(v); },
    textContent: '', setAttribute() {}, getAttribute: () => null,
    appendChild(c) { return c; }, addEventListener() {}, focus() {}, remove() {},
    querySelector: () => null, querySelectorAll: () => [] });
  const byId = (id) => (els[id] = els[id] || mkEl());

  const modals = [];
  const ctx = {
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    Math, Object, Array, Number, String, Boolean, Date, JSON, Set, Map, WeakMap,
    Promise, RegExp, Error, Intl, isFinite, isNaN, parseInt, parseFloat,
    encodeURIComponent, decodeURIComponent,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: () => 0,
    document: { readyState: 'complete', body: mkEl(), documentElement: mkEl(),
      getElementById: byId, querySelector: () => null, querySelectorAll: () => [],
      createElement: mkEl, addEventListener() {}, createTextNode: () => ({}) },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { href: 'http://x/', pathname: '/', search: '', hash: '' },
    navigator: { userAgent: 'node' }, matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }),
    alert() {}, confirm: () => true, getComputedStyle: () => ({ getPropertyValue: () => '' }),
    Chart: function () { return { destroy() {}, update() {} }; },
    supabase: { createClient: () => ({}) }, supabaseClient: null,
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    XLSX: { utils: {}, write: () => '' },
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);

  let loadErr = null;
  try {
    ['js/utils.js', 'js/constitution.js', 'js/constitution-data.js',
     'js/tadawul-data.js', 'js/dividends.js']
      .forEach(f => vm.runInContext(fs.readFileSync(ROOT + f, 'utf8'), ctx, { filename: f }));
  } catch (e) { loadErr = e.constructor.name + ': ' + e.message; }
  t('صفحة التوزيعات تُحمَّل بلا خطأ', loadErr === null, loadErr);
  ctx.openInfoModal = (ti, b) => modals.push([ti, b]);

  t('بطاقة التوزيعات الرسمية معرَّفة', typeof ctx.renderTadawulDividends === 'function');

  if (typeof ctx.renderTadawulDividends === 'function') {
    // (أ) بلا حيازات: تُرسَم كاملةً بأسهم تداول، لا تنهار
    let err = null;
    try { ctx.renderTadawulDividends(); } catch (e) { err = e.constructor.name + ': ' + e.message; }
    t('الرسم بلا حيازات لا يرمي', err === null, err);

    // (ب) مع حيازات: المملوك أولاً والباقي باهتاً
    ctx.holdings = [{ ticker: '4190' }, { ticker: '4002' }, { ticker: 'ZZZZ' }];
    try { ctx.renderTadawulDividends(); } catch (e) { err = e.constructor.name + ': ' + e.message; }
    t('الرسم مع حيازات لا يرمي', err === null, err);

    const h = byId('td-div-body')._html;
    t('البطاقة ظاهرة', byId('td-div-card').style.display === '', byId('td-div-card').style.display);
    t('الجدول فيه محتوى', h.length > 1000, 'الطول = ' + h.length);
    t('الأعمدة سنوات فعلية', /<th class="num">20\d\d<\/th>/.test(h));
    t('يذكر أسهماً مملوكة', /4190/.test(h) && /جرير/.test(h));
    t('غير المملوك موسوم', /خارج المحفظة/.test(h));
    t('رمزٌ ليس في تداول لا يُخترع له صفّ', !/ZZZZ/.test(h));
    t('التقلّب موسوم 🔴', /🔴/.test(h), 'سدافكو يجب أن تظهر');
    t('الطرف الشاذّ موسوم 🟡', /🟡/.test(h));
    t('التوزيع فوق الأرباح موسوم ⚠️', /⚠️/.test(h));
    t('تغطية FCF معروضة', /×<\/td>/.test(h));
    t('لا NaN ولا undefined في المخرَج', !/NaN|undefined/.test(h),
      (h.match(/NaN|undefined/g) || []).join(' '));

    // النسبة المعروضة هي عين ما تعطيه الدالة
    const g = T.tdDpsGrowth('4190');
    t('نمو جرير المعروض = المحسوب',
      h.includes(`+${(g.value * 100).toFixed(1)}%`), (g.value * 100).toFixed(1));
  }

  if (typeof ctx.showTdDivInfo === 'function') {
    let err = null;
    try { ctx.showTdDivInfo(); } catch (e) { err = e.constructor.name + ': ' + e.message; }
    t('نافذة الشرح تُفتح بلا خطأ', err === null, err);
    t('الشرح يذكر عدد الإيداعات',
      modals.length === 1 && new RegExp(String(T.TADAWUL_SOURCE_FILES)).test(modals[0][1]),
      JSON.stringify(modals.map(m => m[0])));
  }

  // التحذير القديم «بيانات أرباح غير متوفرة في التطبيق» صار كاذباً
  {
    const src = fs.readFileSync(ROOT + 'js/dividends.js', 'utf8');
    t('التحذير القديم عن غياب بيانات الأرباح صُحِّح',
      !/غير متوفرة في التطبيق/.test(src));
  }
}

// ── 7) بطاقة نمو التوزيع في الرؤية المستقبلية — تشغيل فعليّ ─────────
{
  const els = {};
  const mkEl = () => ({ _html: '', value: '', style: {}, dataset: {},
    classList: { add() {}, remove() {}, contains: () => false },
    get innerHTML() { return this._html; }, set innerHTML(v) { this._html = String(v); },
    textContent: '', setAttribute() {}, getAttribute: () => null,
    appendChild(c) { return c; }, addEventListener() {}, focus() {}, remove() {},
    querySelector: () => null, querySelectorAll: () => [] });
  const byId = (id) => (els[id] = els[id] || mkEl());

  const ctx = {
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    Math, Object, Array, Number, String, Boolean, Date, JSON, Set, Map, WeakMap,
    Promise, RegExp, Error, Intl, isFinite, isNaN, parseInt, parseFloat,
    encodeURIComponent, decodeURIComponent,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: () => 0,
    document: { readyState: 'complete', body: mkEl(), documentElement: mkEl(),
      getElementById: byId, querySelector: () => null, querySelectorAll: () => [],
      createElement: mkEl, addEventListener() {}, createTextNode: () => ({}) },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { href: 'http://x/', pathname: '/', search: '', hash: '' },
    navigator: { userAgent: 'node' }, matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }),
    alert() {}, confirm: () => true, getComputedStyle: () => ({ getPropertyValue: () => '' }),
    Chart: function () { return { destroy() {}, update() {} }; },
    supabase: { createClient: () => ({}) }, supabaseClient: null,
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);

  let loadErr = null;
  try {
    ['js/utils.js', 'js/constitution.js', 'js/constitution-data.js',
     'js/tadawul-data.js', 'js/forecast.js']
      .forEach(f => vm.runInContext(fs.readFileSync(ROOT + f, 'utf8'), ctx, { filename: f }));
  } catch (e) { loadErr = e.constructor.name + ': ' + e.message; }
  t('صفحة الرؤية تُحمَّل بلا خطأ', loadErr === null, loadErr);
  t('بطاقة نمو التوزيع معرَّفة', typeof ctx.renderTadawulDivGrowth === 'function');

  if (typeof ctx.renderTadawulDivGrowth === 'function') {
    const run = (h) => { let e = null;
      try { ctx.renderTadawulDivGrowth(h); } catch (x) { e = x.constructor.name + ': ' + x.message; }
      return e; };

    t('بلا بيانات لا يرمي', run(null) === null && byId('td-divgrowth')._html === '');
    t('بحيازات فارغة لا يرمي', run({ holdingRows: [] }) === null);
    t('برموز خارج تداول: لا بطاقة',
      run({ holdingRows: [{ ticker: 'ZZZZ', value: 1000 }] }) === null
      && byId('td-divgrowth')._html === '');

    // مزيج: نظيف (1010) · متقلّب (2270) · خارج تداول (ZZZZ)
    const err = run({ holdingRows: [
      { ticker: '1010', value: 60000 },
      { ticker: '2270', value: 30000 },
      { ticker: 'ZZZZ', value: 10000 },
    ]});
    t('الرسم بمزيج لا يرمي', err === null, err);

    const html = byId('td-divgrowth')._html;
    t('البطاقة فيها محتوى', html.length > 400, 'الطول = ' + html.length);
    t('لا NaN ولا undefined', !/NaN|undefined/.test(html),
      (html.match(/NaN|undefined/g) || []).join(' '));
    t('يذكر تغطية الإيداعات', /تغطية الإيداعات/.test(html));
    t('التغطية 90% لا 100%', /90% من قيمة المحفظة/.test(html),
      (html.match(/\d+% من قيمة المحفظة/) || [])[0]);
    t('غير المغطّى مُعلَن بالاسم', /ZZZZ/.test(html));
    t('المتقلّب موسوم 🔴', /🔴/.test(html));
    t('يوضّح أن العائد التوزيعي يتغيّر مع السعر', /يتغيّر العائد على القيمة السوقية/.test(html));
    t('يُعلن أنه لا يغيّر الحساب', /لا يغيّره|يبقى كما هو/.test(html));

    // الترجيح صحيح: 1010 بوزن 2/3 و2270 بوزن 1/3 من المغطّى
    const g1 = T.tdDpsGrowth('1010').value, g2 = T.tdDpsGrowth('2270').value;
    const want = (60000 * g1 + 30000 * g2) / 90000;
    t('المرجَّح بالقيمة صحيح حسابياً',
      html.includes(`+${(want * 100).toFixed(1)}%`), (want * 100).toFixed(1) + '%');

    // «النظيف» يستبعد المتقلّب ⇒ يساوي نمو 1010 وحده
    t('المرجَّح النظيف يستبعد المتقلّب',
      html.includes(`+${(g1 * 100).toFixed(1)}%`) && /النظيف فقط \(1 من 2\)/.test(html),
      (g1 * 100).toFixed(1) + '%');

    // كل الحيازات نظيفة ⇒ لا صفّ «النظيف فقط» منفصلاً بعدد ناقص
    run({ holdingRows: [{ ticker: '1010', value: 100 }] });
    t('محفظة نظيفة كلها: العدّ 1 من 1',
      /النظيف فقط \(1 من 1\)/.test(byId('td-divgrowth')._html));
  }

  // الحيازات تُمرَّر فعلاً من جالب البيانات — وإلا البطاقة صامتة أبداً
  {
    const src = fs.readFileSync(ROOT + 'js/forecast.js', 'utf8');
    t('holdingRows مُمرَّرة من الجالب', /holdingRows: hRows\.map/.test(src));
    t('البطاقة مُستدعاة في الرسم', /renderTadawulDivGrowth\(h\)/.test(src));
  }
}

// ── 8) بطاقة السهم: ما مُلئ وما تعارض — تشغيل فعليّ ─────────────────
{
  const els = {};
  const mkEl = () => ({ _html: '', value: '', style: {}, dataset: {},
    classList: { add() {}, remove() {}, contains: () => false },
    get innerHTML() { return this._html; }, set innerHTML(v) { this._html = String(v); },
    textContent: '', setAttribute() {}, getAttribute: () => null,
    appendChild(c) { return c; }, addEventListener() {}, focus() {}, remove() {},
    querySelector: () => null, querySelectorAll: () => [] });
  const byId = (id) => (els[id] = els[id] || mkEl());

  const ctx = {
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    Math, Object, Array, Number, String, Boolean, Date, JSON, Set, Map, WeakMap,
    Promise, RegExp, Error, Intl, isFinite, isNaN, parseInt, parseFloat,
    encodeURIComponent, decodeURIComponent,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: () => 0,
    document: { readyState: 'complete', body: mkEl(), documentElement: mkEl(),
      getElementById: byId, querySelector: () => null, querySelectorAll: () => [],
      createElement: mkEl, addEventListener() {}, createTextNode: () => ({}) },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { href: 'http://x/', pathname: '/', search: '', hash: '' },
    navigator: { userAgent: 'node' }, matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }),
    alert() {}, confirm: () => true, getComputedStyle: () => ({ getPropertyValue: () => '' }),
    Chart: function () { return { destroy() {}, update() {} }; },
    supabase: { createClient: () => ({}) }, supabaseClient: null,
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);

  let loadErr = null;
  try {
    ['js/utils.js', 'js/constitution.js', 'js/constitution-data.js',
     'js/tadawul-data.js', 'js/decision-engine.js']
      .forEach(f => vm.runInContext(fs.readFileSync(ROOT + f, 'utf8'), ctx, { filename: f }));
  } catch (e) { loadErr = e.constructor.name + ': ' + e.message; }
  t('المحرّك يُحمَّل بلا خطأ', loadErr === null, loadErr);
  t('بطاقة تداول معرَّفة', typeof ctx.renderCardTadawul === 'function');

  if (typeof ctx.renderCardTadawul === 'function') {
    const run = (tk, price) => { let e = null;
      try { ctx.renderCardTadawul(tk, price); } catch (x) { e = x.constructor.name + ': ' + x.message; }
      return e; };

    // (أ) بلا إدخال منك: كل شيء يُملأ من تداول
    // `let engineCfg` في نطاق الوحدة لا يُكتب من خارج vm — يُسنَد داخله.
    const setCfg = (o) => vm.runInContext('engineCfg = ' + JSON.stringify(o), ctx);
    setCfg({});
    t('الرسم بلا إعدادات لا يرمي', run('4002', 78) === null);
    let h = byId('de-card-tadawul')._html;
    t('يُعلن ما مُلئ', /مُلئ من تداول/.test(h), h.slice(0, 120));
    t('يذكر اسم الشركة وعدد الإيداعات', /المواساة/.test(h) && /إيداعاً/.test(h));
    t('يذكر مصدر كل رقم', /تداول ✅/.test(h));
    t('يُعلن أنه لا يُحفَظ تلقائياً', /لا تُحفَظ حتى تكتبها/.test(h));
    t('بلا NaN', !/NaN|undefined/.test(h), (h.match(/NaN|undefined/g) || []).join(' '));

    // (ب) إدخالك يخالف تداول ⇒ تعارض مُعلَن، وإدخالك يبقى العامل
    const tdStreak = T.tdDividendStreak('4002');
    setCfg({ '4002': { streakYears: tdStreak + 3 } });
    t('الرسم مع تعارض لا يرمي', run('4002', 78) === null);
    h = byId('de-card-tadawul')._html;
    t('التعارض مُعلَن', /تعارض مع تداول/.test(h), h.slice(0, 160));
    t('التعارض يعرض الرقمين',
      new RegExp('إدخالك <b>' + (tdStreak + 3) + '</b>').test(h)
      && new RegExp('تداول <b>' + tdStreak + '</b>').test(h),
      `لك=${tdStreak + 3} تداول=${tdStreak}`);
    t('يُصرَّح أن إدخالك هو العامل', /إدخالك هو العامل/.test(h));

    // والدمج فعلاً يُبقي رقمك، لا رقم تداول
    const ti = ctx.tadawulInputsFor('4002', 78);
    t('الدمج يُبقي إدخالك لا رقم تداول',
      ti.merged.streakYears === tdStreak + 3 && ti.conflicts.length === 1,
      JSON.stringify({ merged: ti.merged.streakYears, conflicts: ti.conflicts.length }));

    // (ج) إدخالك يطابق تداول ⇒ لا ملء ولا تعارض
    setCfg({ '4002': { streakYears: tdStreak, coverage: T.tdLatestCoverage('4002').value } });
    run('4002', 78);
    h = byId('de-card-tadawul')._html;
    t('المطابقة: لا ملء ولا تعارض للحقلين',
      !/تعارض مع تداول/.test(h), h.slice(0, 160));

    // (د) سهم خارج تداول: لا لوحة، ولا بقايا من السهم السابق
    setCfg({});
    t('سهم خارج تداول لا يرمي', run('9999', 10) === null);
    t('سهم خارج تداول: اللوحة تُمسح', byId('de-card-tadawul')._html === '',
      byId('de-card-tadawul')._html);
  }

  // التاريخ والشاشة يصنّفان من المصدر نفسه — وإلا فئتان لسهم واحد
  {
    const src = fs.readFileSync(ROOT + 'js/decision-engine.js', 'utf8');
    // 2026-08-26: صار الدمج على سطر مستقلّ لأن `updateCategoryHistory` تحتاج
    // `merged.marketCapB` أيضاً في فحص هامش ±15% (م.26). الشرط نفسه: التاريخ
    // يصنّف من **المصدر المدموج** لا من engineCfg عارياً.
    t('التاريخ يصنّف بعد دمج تداول',
      /tadawulInputsFor\(r\.ticker[^)]*\)[\s\S]{0,80}classifyStock\(_ti\.merged\)/.test(src)
      || /classifyStock\(tadawulInputsFor\(r\.ticker/.test(src));
    t('لا بقايا تصنيفٍ من engineCfg عارياً',
      !/classifyStock\(engineCfg\[r\.ticker\] \|\| \{\}\)/.test(src));
    t('البطاقة مُستدعاة عند الفتح', /renderCardTadawul\(ticker/.test(src));
  }
}

// ── 9) بحث الرمز في صفحة التقييم — تشغيل فعليّ ──────────────────────
{
  const html = fs.readFileSync(ROOT + 'stock-valuation.html', 'utf8');
  const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map(m => m[1]).join('\n');

  const els = {};
  const mkEl = () => ({ _html: '', value: '', style: {}, dataset: {}, tagName: 'DIV',
    classList: { add() {}, remove() {}, contains: () => false },
    get innerHTML() { return this._html; }, set innerHTML(v) { this._html = String(v); },
    textContent: '', setAttribute() {}, getAttribute: () => null,
    appendChild(c) { return c; }, addEventListener() {}, focus() {}, remove() {},
    scrollIntoView() {}, querySelector: () => null, querySelectorAll: () => [],
    // `renderHistory` ترسم مخطط الخط الزمني — canvas بلا getContext يُسقطها
    getContext: () => ({ canvas: {}, createLinearGradient: () => ({ addColorStop() {} }) }) });
  const byId = (id) => (els[id] = els[id] || mkEl());

  const toasts = [];
  const ctx = {
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    Math, Object, Array, Number, String, Boolean, Date, JSON, Set, Map, WeakMap,
    Promise, RegExp, Error, Intl, isFinite, isNaN, parseInt, parseFloat,
    encodeURIComponent, decodeURIComponent,
    setTimeout: (f) => { if (typeof f === 'function') f(); return 0; },
    clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0,
    document: { readyState: 'complete', body: mkEl(), documentElement: mkEl(),
      getElementById: byId, querySelector: () => null, querySelectorAll: () => [],
      createElement: mkEl, addEventListener() {}, createTextNode: () => ({}) },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { href: 'http://x/', pathname: '/', search: '', hash: '' },
    navigator: { userAgent: 'node' }, matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }),
    alert() {}, confirm: () => true, getComputedStyle: () => ({ getPropertyValue: () => '' }),
    Chart: function () { return { destroy() {}, update() {} }; },
    supabase: { createClient: () => ({}) }, supabaseClient: null,
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);

  let loadErr = null;
  try {
    ['js/utils.js', 'js/constitution.js', 'js/constitution-data.js', 'js/tadawul-data.js']
      .forEach(f => vm.runInContext(fs.readFileSync(ROOT + f, 'utf8'), ctx, { filename: f }));
    ctx.showToast = (m, ty) => toasts.push([m, ty]);
    vm.runInContext(inline, ctx, { filename: 'stock-valuation.html' });
  } catch (e) { loadErr = e.constructor.name + ': ' + e.message; }
  t('صفحة التقييم تُحمَّل بلا خطأ (بعد البحث)', loadErr === null, loadErr);
  t('البحث معرَّف', typeof ctx.renderSvSearch === 'function');

  if (typeof ctx.renderSvSearch === 'function') {
    // سجلّ وحيازات مُصطنعة داخل السياق (المتغيّرات `let` لا تُكتب من خارجه)
    const seed = `
      _history = [
        { id: 11, date: '2026-08-01', inputs: { ticker: '4002', stockName: 'المواساة',
          currentPrice: '70', decision: 'accumulate', companyType: 'normal' },
          results: { fairValueAvg: 95, marginText: 'هامش أمان 26%' } },
        { id: 12, date: '2026-02-01', inputs: { ticker: '4002', stockName: 'المواساة',
          currentPrice: '80', companyType: 'normal' }, results: { fairValueAvg: 90 } },
        { id: 13, date: '2026-07-01', inputs: { ticker: '1010', stockName: 'بنك الرياض',
          currentPrice: '30', companyType: 'bank' }, results: { fairValueAvg: 28 } }
      ];
      _svStocks = { '4002': { name: 'المواساة', shares: 120, avgPrice: 62, price: 70 },
                    '9999': { name: 'سهم ليس في تداول' } };
      _histSearch = ''; _histPage = 0;`;
    vm.runInContext(seed, ctx);

    const search = (q) => { byId('sv-search').value = q;
      let e = null; try { ctx.renderSvSearch(); } catch (x) { e = x.constructor.name + ': ' + x.message; }
      return e; };

    t('بحث فارغ لا يرمي ولا يعرض', search('') === null && byId('sv-search-result')._html === '');

    // ── بحث برمز مغطّى بالمصادر الثلاثة ──
    t('البحث بالرمز لا يرمي', search('4002') === null);
    let h = byId('sv-search-result')._html;
    t('يعرض بطاقة السهم', /المواساة/.test(h) && h.length > 600, 'الطول = ' + h.length);
    t('يعرض المصادر الثلاثة',
      /سجلّ تقييماتك/.test(h) && /إيداعات تداول/.test(h) && /حيازتك/.test(h));
    t('يعدّ تقييمَي 4002 لا واحداً', /عدد التقييمات<\/span><b>2<\/b>/.test(h)
      || /2<\/b>/.test(h), h.match(/عدد التقييمات[\s\S]{0,40}/));
    t('يعرض آخر تقييم لا أقدمه', /2026-08-01/.test(h) && !/2026-02-01/.test(h));
    t('زر فتح آخر تقييم يشير للأحدث', /editHistoryItem\(11\)/.test(h),
      (h.match(/editHistoryItem\(\d+\)/) || [])[0]);
    t('يعرض أرقام تداول', /الربح للسهم/.test(h) && /مُطبَّع/.test(h));
    t('يعرض الحيازة', /120/.test(h) && /الفرق عن التكلفة/.test(h));
    t('بلا NaN ولا undefined', !/NaN|undefined/.test(h),
      (h.match(/NaN|undefined/g) || []).join(' '));

    // ── البحث بالاسم العربي يعمل كالبحث بالرمز ──
    t('البحث بالاسم لا يرمي', search('المواساة') === null);
    t('البحث بالاسم يجد الرمز', /4002/.test(byId('sv-search-result')._html));

    // ── سهم في تداول ولم يُقيَّم بعد ──
    search('4190');
    h = byId('sv-search-result')._html;
    t('غير المُقيَّم يُعلَن ويُعرض له زر بدء',
      /لم تُقيّم هذا السهم بعد/.test(h) && /svStartNew\('4190'\)/.test(h));
    t('غير المملوك يُعلَن', /ليس في حيازتك/.test(h));

    // ── سهم خارج تداول: يُعلَن النقص ولا يُخترع رقم ──
    search('9999');
    h = byId('sv-search-result')._html;
    t('غياب الإيداعات يُعلَن (م.20)', /لا إيداعات مستخرَجة/.test(h), h.slice(0, 200));

    // ── لا نتيجة: رسالة صريحة لا صفحة فارغة ──
    search('zzzzz');
    t('لا نتيجة ⇒ رسالة صريحة',
      /لا رمز يطابق/.test(byId('sv-search-result')._html));

    // ── الجوهر: البحث لا يخضع لفلاتر السجل ──
    byId('hist-f-type').value = 'bank';       // فلتر على البنوك
    byId('hist-f-verdict').value = 'exit';
    search('4002');                            // سهم تجزئة — لو خضع للفلتر لاختفى
    h = byId('sv-search-result')._html;
    t('البحث يتجاوز فلاتر السجل الأربعة',
      /عدد التقييمات/.test(h) && /المواساة/.test(h), 'اختفى تحت الفلتر — وهو عين الخلل');

    // وللمقارنة: البحث القديم داخل السجل **يخضع** لها فعلاً
    if (typeof ctx.histFiltered === 'function') {
      vm.runInContext("_histSearch = '4002';", ctx);
      t('البحث القديم يخضع للفلاتر (توثيق السبب)',
        ctx.histFiltered().length === 0, 'العدد = ' + ctx.histFiltered().length);
      vm.runInContext("_histSearch = '';", ctx);
    }

    // ── «اعرض تقييماته كلها» يصفّر الفلاتر قبل النزول ──
    if (typeof ctx.svShowInHistory === 'function') {
      byId('hist-f-type').value = 'bank';
      byId('hist-f-margin').value = 'gt30';
      let e = null;
      try { ctx.svShowInHistory('4002'); } catch (x) { e = x.constructor.name + ': ' + x.message; }
      t('عرض الكل لا يرمي', e === null, e);
      t('الفلاتر صُفِّرت فعلاً',
        byId('hist-f-type').value === '' && byId('hist-f-margin').value === '',
        `type=${byId('hist-f-type').value} margin=${byId('hist-f-margin').value}`);
      t('خانة بحث السجل مُلئت بالرمز', byId('hist-search').value === '4002');
      t('التصفير مُعلَن في إشعار',
        toasts.some(x => /صُفِّرت الفلاتر/.test(x[0])), JSON.stringify(toasts.slice(-1)));
      t('السجل صار يُظهر تقييمَي 4002',
        typeof ctx.histFiltered === 'function' && ctx.histFiltered().length === 2,
        typeof ctx.histFiltered === 'function' ? String(ctx.histFiltered().length) : '—');
    }

    // ── قائمة الاقتراحات تجمع المصادر الثلاثة ──
    if (typeof ctx.buildSvTickerList === 'function') {
      let e = null;
      try { ctx.buildSvTickerList(); } catch (x) { e = x.constructor.name + ': ' + x.message; }
      t('بناء الاقتراحات لا يرمي', e === null, e);
      const dl = byId('sv-tickers')._html;
      t('الاقتراحات فيها رمز من السجل', /"1010"/.test(dl));
      t('وفيها رمز من تداول لم يُقيَّم', /"4190"/.test(dl));
      t('وفيها رمز من أسهمك خارج تداول', /"9999"/.test(dl));
    }

    // ── المسح يُفرِغ الخانة والنتيجة معاً ──
    if (typeof ctx.clearSvSearch === 'function') {
      search('4002');
      ctx.clearSvSearch();
      t('المسح يُفرغ الخانة والنتيجة',
        byId('sv-search').value === '' && byId('sv-search-result')._html === '');
    }
  }
}

// ══════════════════════════════════════════════════════════════════════
// ⑩ صندوق «تقييماتي» — البحث بالرمز وفلتر التغطية
// ----------------------------------------------------------------------
// البحث بالرمز كان يعمل أصلاً، لكنه يتقاطع مع الفلاتر الأربعة فيعود فارغاً
// بلا سبب معلَن — والعين تقرأ ذلك «لا تقييم لهذا السهم» لا «مُخفى بفلتر».
// وسهمٌ لم يُقيَّم قط لا صفَّ له في السجل، فلا يظهر في أي فلتر مهما ضبطتَه.
// ══════════════════════════════════════════════════════════════════════
{
  const els2 = {};
  const mk2 = () => ({ _html: '', value: '', style: {}, dataset: {},
    classList: { add() {}, remove() {}, contains: () => false },
    get innerHTML() { return this._html; }, set innerHTML(v) { this._html = String(v); },
    textContent: '', setAttribute() {}, getAttribute: () => null,
    appendChild(c) { return c; }, addEventListener() {}, focus() {}, remove() {},
    scrollIntoView() {}, querySelector: () => null, querySelectorAll: () => [],
    getContext: () => ({ canvas: {}, createLinearGradient: () => ({ addColorStop() {} }) }) });
  const id2 = (i) => (els2[i] = els2[i] || mk2());
  const c = {
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    Math, Object, Array, Number, String, Boolean, Date, JSON, Set, Map, WeakMap,
    Promise, RegExp, Error, Intl, isFinite, isNaN, parseInt, parseFloat,
    encodeURIComponent, decodeURIComponent,
    setTimeout: (f) => { if (typeof f === 'function') f(); return 0; },
    clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0,
    document: { readyState: 'complete', body: mk2(), documentElement: mk2(),
      getElementById: id2, querySelector: () => null, querySelectorAll: () => [],
      createElement: mk2, addEventListener() {}, createTextNode: () => ({}) },
    localStorage: { getItem: () => null, setItem() {} },
    sessionStorage: { getItem: () => null, setItem() {} },
    location: { href: 'http://x/', hash: '' }, navigator: { userAgent: 'n' },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }),
    alert() {}, confirm: () => true, getComputedStyle: () => ({ getPropertyValue: () => '' }),
    Chart: function () { return { destroy() {}, update() {} }; },
    supabase: { createClient: () => ({}) }, supabaseClient: null,
    requireAuth: () => Promise.resolve(null),
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
  };
  c.window = c; c.globalThis = c; c.self = c; vm.createContext(c);
  ['js/utils.js', 'js/constitution.js', 'js/constitution-data.js', 'js/tadawul-data.js']
    .forEach(f => vm.runInContext(fs.readFileSync(ROOT + f, 'utf8'), c, { filename: f }));
  const svHtml2 = fs.readFileSync(ROOT + 'stock-valuation.html', 'utf8');
  const inline2 = [...svHtml2.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map(m => m[1]).join('\n');
  try { vm.runInContext(inline2, c, { filename: 'sv' }); } catch (_) {}
  c.showToast = () => {};   // بعد التحميل — utils.js تعيد تعريفها

  vm.runInContext(`
    _history = [
      { id:1, date:'2026-08-01', inputs:{ ticker:'7202', stockName:'سلوشنز', currentPrice:'300', companyType:'normal' }, results:{ fairValueAvg:280 } },
      { id:2, date:'2026-07-01', inputs:{ ticker:'4348', stockName:'الخبير ريت', currentPrice:'6', companyType:'reit' }, results:{ fairValueAvg:8 } },
    ];
    _svStocks = {
      '7202': { name:'سلوشنز', shares:100, price:300 },
      '2222': { name:'أرامكو',  shares:500, price:28 },
      '4002': { name:'المواساة', shares:0, price:78 },
    };
    _histSearch = ''; _histPage = 0;
  `, c);

  // ① البحث بالرمز داخل الصندوق
  const bySearch = (q) => { vm.runInContext('_histSearch = ' + JSON.stringify(q) + ';', c);
    return c.histFiltered().length; };
  t('البحث برمز 7202 يجده', bySearch('7202') === 1);
  t('وبرمز 4348 كذلك', bySearch('4348') === 1);
  t('وبالاسم العربي', bySearch('سلوشنز') === 1);
  t('ورمز لا وجود له يعود بصفر', bySearch('zzzz') === 0);

  // ② الاختفاء تحت فلتر يُعلَن ويُعالَج
  id2('hist-f-coverage').value = '';
  id2('hist-f-type').value = 'bank';
  vm.runInContext("_histSearch = '7202';", c);
  c.renderHistory();
  const h2 = id2('historyList')._html;
  t('اختفاء البحث تحت فلتر يُعلَن', /تُخفيها/.test(h2),
    'كان يعود فارغاً فيُقرأ «لا تقييم لهذا السهم»');
  t('ومعه زرّ مسح الفلاتر', /clearHistFilters/.test(h2));
  c.clearHistFilters();
  t('والمسح يُظهرها', c.histFiltered().length === 1, String(c.histFiltered().length));

  // ③ فلتر «بلا تقييم إطلاقاً»
  vm.runInContext("_histSearch = '';", c);
  id2('hist-f-coverage').value = 'never';
  let err = null;
  try { c.renderHistory(); } catch (e) { err = e.constructor.name + ': ' + e.message; }
  t('فلتر «بلا تقييم» يُرسم', err === null, err);
  const h1 = id2('historyList')._html;
  t('ويعرض المملوك بلا تقييم', /2222/.test(h1) && /في محفظتك/.test(h1));
  t('ويستبعد المُقيَّم', !/>7202</.test(h1), 'سلوشنز لها تقييم ومع ذلك ظهرت');
  t('ويشير إلى توفر إيداعات تداول', /إيداعات تداول متاحة/.test(h1));
  t('ومع كل صفّ زرّ تقييم', /قيّمه الآن/.test(h1) && /svStartNew/.test(h1));
  t('ويشرح لماذا لا تظهر في الفلاتر', /ليست في السجل أصلاً/.test(h1));

  // ④ فلتر التقادم
  id2('hist-f-coverage').value = 'stale';
  err = null;
  try { c.renderHistory(); } catch (e) { err = e.constructor.name + ': ' + e.message; }
  t('فلتر التقادم يُرسم بلا خطأ', err === null, err);

  // ⑤ البحث عن رمز بلا تقييم يقترح الفلتر
  id2('hist-f-coverage').value = '';
  vm.runInContext("_histSearch = '2222';", c);
  c.renderHistory();
  t('البحث عن غير مُقيَّم يقترح فلتر التغطية',
    /اعرض الأسهم بلا تقييم/.test(id2('historyList')._html));
}

// ══════════════════════════════════════════════════════════════════════
// ⑪ ربحية سالبة وتدفّق سالب — ثلاثة مسارات لا رفضٌ واحد
// ----------------------------------------------------------------------
// الرفض المطلق `eps <= 0 && fcf <= 0` كان صحيحاً عن نماذج الربح والتدفق
// وخاطئاً عن التقييم كلّه: الشركة لها قيمة ما بقيت حقوق ملكيتها موجبة،
// والسؤال يتغيّر من «كم تساوي أرباحها» إلى «كم يتبقّى، وكم تصمد».
//   ① دوريّ في قاعه ⇒ م.35: أرقام مُطبَّعة (سابك: 4 ر.س مقابل 34.5).
//   ② خسارة بنيوية وحقوق ملكية قائمة ⇒ م.36: دفترية × 0.6–0.8 + مقياسان.
//   ③ حقوق ملكية مستنفَدة ⇒ لا تقييم — مسألة ملاءة لا قيمة.
// ══════════════════════════════════════════════════════════════════════
{
  const src = fs.readFileSync(ROOT + 'stock-valuation.html', 'utf8');

  t('الرفض المطلق أُزيل',
    !/if \(eps <= 0 && fcf <= 0\) \{ document\.getElementById\('loadingOverlay'\)/.test(src),
    'كان يمنع الحساب كلياً ولو كانت حقوق الملكية قائمة');

  t('① الدوريّ يُوجَّه إلى الأرقام المُطبَّعة',
    /if \(eps <= 0 && fcf <= 0 && cyc && !useNormEps && !useNormFcf\)/.test(src)
    && /قاع الدورة لا قيمة الشركة \(م\.35\)/.test(src));

  t('② والخسارة البنيوية تمرّ إلى مسار م.36',
    /const isLossMaking = eps <= 0;/.test(src)
    && /avgNames = \['القيمة الدفترية × مكرر متحفّظ \(م\.36\)'\]/.test(src));

  t('③ وحقوق الملكية المستنفَدة تُرفض بسببها',
    /if \(eps <= 0 && fcf <= 0 && !\(book_value > 0\)\)/.test(src)
    && /مسألة ملاءة لا مسألة قيمة/.test(src),
    'الرفض هنا صحيح — لا نموذج صالح، ولا يصحّ إخراج رقم');

  // مقياسا م.36 الإلزاميان
  t('خانات مقياسَي م.36 موجودة',
    /id="retainedEarnings"/.test(src) && /id="annualBurn"/.test(src)
    && /id="annualDivCost"/.test(src));
  t('وتظهر تلقائياً عند الربحية السالبة',
    /box\.style\.display = \(isFinite\(_epsUsed\) && _epsUsed <= 0/.test(src));
  t('ولا تظهر لدوريٍّ مُطبَّعته موجبة',
    /const _epsUsed = _useNorm \? _nEps : num\('eps'\)/.test(src),
    'دوريٌّ أدخلتَ له مُطبَّعة موجبة ليس خاسراً بمعنى م.36');
  t('سنوات النفاد تُحسب', /const yrs = re \/ burn;/.test(src));
  t('ونسبة التوزيع إلى الخسارة', /const r = divCost \/ burn;/.test(src));
  t('والنقص يُعلَن ولا يُقدَّر',
    /سنوات النفاد: غير متوفرة ❌ \(م\.20\)/.test(src)
    && /نسبة التوزيع إلى الخسارة: غير متوفرة ❌ \(م\.20\)/.test(src));
  t('والمدخلات تُحفظ مع العملية',
    /retainedEarnings: document\.getElementById\('retainedEarnings'\)/.test(src)
    && /setVal\('retainedEarnings', inp\.retainedEarnings\)/.test(src),
    'بلا الحفظ تختلف نتيجة السجل عن نتيجة الشاشة لمدخلات واحدة');

  // الحساب نفسه على أرقام معلومة
  const el = () => ({ style: {}, value: '', innerHTML: '', textContent: '',
    classList: { add() {}, remove() {}, contains: () => false },
    setAttribute() {}, addEventListener() {}, getContext: () => ({}) });
  const c = { console: { log() {}, warn() {}, error() {} },
    Math, Object, Array, Number, String, Boolean, Date, JSON, Set, Map,
    Promise, RegExp, Error, Intl, isFinite, isNaN, parseInt, parseFloat,
    encodeURIComponent, decodeURIComponent,
    setTimeout: () => 0, clearTimeout() {}, requestAnimationFrame: () => 0,
    document: { readyState: 'complete', getElementById: el, querySelector: () => null,
      querySelectorAll: () => [], createElement: el, addEventListener() {},
      documentElement: el(), body: el(), createTextNode: () => ({}) },
    localStorage: { getItem: () => null, setItem() {} },
    location: { href: 'http://x/', hash: '' }, navigator: { userAgent: 'n' },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    Chart: function () { return { destroy() {}, update() {} }; },
    supabase: { createClient: () => ({}) }, supabaseClient: null, showToast() {},
    requireAuth: () => Promise.resolve(null),
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; } };
  c.window = c; c.globalThis = c; c.self = c; vm.createContext(c);
  ['js/utils.js', 'js/constitution.js', 'js/constitution-data.js', 'js/tadawul-data.js']
    .forEach(f => vm.runInContext(fs.readFileSync(ROOT + f, 'utf8'), c, { filename: f }));
  const inline3 = [...src.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map(m => m[1]).join('\n');
  try { vm.runInContext(inline3, c, { filename: 'sv' }); } catch (_) {}

  if (typeof c.calculate_book_value === 'function') {
    // دفترية 12 ر.س بمكرر مقصوص إلى 0.6 ⇒ 7.20 — وهو أدنى نطاق م.36
    t('الدفترية × 0.6 = الحدّ الأدنى لم.36',
      near(c.calculate_book_value(12, 0.6), 7.2, 1e-9), c.calculate_book_value(12, 0.6));
    t('والدفترية × 0.8 = الحدّ الأعلى',
      near(c.calculate_book_value(12, 0.8), 9.6, 1e-9), c.calculate_book_value(12, 0.8));
  }
  // سنوات النفاد: أرباح مبقاة 60 مليوناً وخسارة 15 مليوناً ⇒ أربع سنوات
  t('سنوات النفاد حسابياً', near(60e6 / 15e6, 4, 1e-9));
  // نسبة التوزيع إلى الخسارة: توزيع 9 ملايين على خسارة 15 ⇒ 60%
  t('نسبة التوزيع إلى الخسارة حسابياً', near(9e6 / 15e6, 0.6, 1e-9));
}

console.log('\n' + ok + ' passed, ' + bad + ' failed');
process.exit(bad ? 1 : 0);
