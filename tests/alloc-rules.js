// يتحقّق من م.54 (نقاط الأولوية) وم.57 (حدّ الشراء بلا سقف أسماء) وم.53/55.
const fs = require('fs'), vm = require('vm');
const path = require('path');
const ROOT = path.join(__dirname, '..') + path.sep;
const SRC = fs.readFileSync(ROOT + 'js/targets.js', 'utf8');
const C = require(ROOT + 'js/constitution.js');

let ok = 0, bad = 0;
const t = (n, got, want) => { const p = Object.is(got, want); p ? ok++ : bad++;
  console.log((p ? 'PASS ' : 'FAIL ') + n + `  → ${JSON.stringify(got)} (متوقَّع ${JSON.stringify(want)})`); };

function grab(name) {
  const i = SRC.indexOf('function ' + name + '(');
  if (i < 0) throw new Error('لم تُوجد: ' + name);
  let d = 0;
  for (let k = SRC.indexOf('{', i); k < SRC.length; k++) {
    if (SRC[k] === '{') d++;
    else if (SRC[k] === '}') { d--; if (!d) return SRC.slice(i, k + 1); }
  }
}

{
  const ctx = vm.createContext({ MIN_BUY_SAR: C.MIN_BUY_SAR });
  vm.runInContext(grab('tgMaintenancePlan'), ctx);
  const positions = [50, 30, 20].map(weight => ({ weight, current_price: 100 }));
  const plan = ctx.tgMaintenancePlan(positions, 10000);
  t('الحفاظ على التوازن: الحصص حسب الوزن المستهدف', plan.map(r => r.ideal).join(), '5000,3000,2000');
  t('الحفاظ على التوازن: كل المراكز قابلة للتنفيذ في المثال', plan.map(r => r.quantity).join(), '50,30,20');
  t('دفعة 500 تبقى نقداً وتظهر فيها جميع الحصص', ctx.tgMaintenancePlan(positions, 500)
    .map(r => [r.ideal, r.executableCost].join(':')).join(), '250:0,150:0,100:0');
  const repriced = ctx.tgMaintenancePlan([{ ...positions[0], current_price: 80 }, ...positions.slice(1)], 800);
  t('تظل الحصة والكمية المقدرة ظاهرتين تحت حد الشراء',
    [repriced[0].ideal, repriced[0].quantity, repriced[0].cost, repriced[0].executableCost].join(), '400,5,400,0');
  const blocked = ctx.tgMaintenancePlan([{ ...positions[0], blockReason: 'خروج' }, ...positions.slice(1)], 10000);
  t('الحصة المحظورة تبقى نقداً ولا تتغير حصص البقية', blocked.map(r => r.executableCost).join(), '0,3000,2000');
  const missing = ctx.tgMaintenancePlan([{ weight: 50, current_price: null }, positions[1]], 10000);
  t('السعر الناقص لا يحجب الحصة وكامل الإيداع يقسّم على الأهداف دون 100%',
    missing[0].quantity === null && missing.map(r => r.ideal).join() === '6250,3750', true);
  const over = ctx.tgMaintenancePlan([{ weight: 60 }, { weight: 40 }, { weight: 20 }], 12000.01);
  t('مجموع فوق 100% يقسم كامل الإيداع مع تسوية الهللة', over.map(r => r.ideal).join(), '6000.01,4000,2000');
  const twenty = ctx.tgMaintenancePlan(Array.from({ length: 20 }, () => ({ weight: 5, current_price: 900 })), 48000);
  t('تعرض جميع المراكز العشرين ولو تعذّر تنفيذها بعد تقريب عدد الأسهم',
    twenty.length === 20 && twenty.every(r => r.ideal === 2400 && r.cost === 1800 && r.executableCost === 0), true);
}

// ═══ دفعة قابلة للتنفيذ: العدد تحكمه الميزانية لا سقف ثابت ═══
{
  const ctx = { console, Math, Object, Array, Number, String, isFinite, JSON,
    MIN_BUY_SAR: C.MIN_BUY_SAR, CASCADE_MAX_ROUNDS: 60, CASCADE_MIN_STEP: 0.005 };
  vm.createContext(ctx);
  vm.runInContext(grab('tgBuildExecutableBatch'), ctx);
  const cands = ['A', 'B', 'C', 'D', 'E'].map((ticker, i) => ({
    ticker, name: ticker, current_price: 100, maxAlloc: 10000,
    priority: 10 - i, effScore: 1,
  }));
  const b8500 = ctx.tgBuildExecutableBatch(cands, 8500);
  t('8,500 ر.س تختار أربعة أسماء لا اسمين', b8500.selected.map(x => x.ticker).join(''), 'ABCD');
  t('ويبقى 500 ر.س للتوزيع الإضافي', b8500.remaining, 500);
  t('والخامس مؤجّل بسبب الحد الأدنى', /500.*2,000/.test(b8500.deferred[0].why), true);

  vm.runInContext(grab('cascadeAllocate') + '\n' + grab('allocateWithMinimums'), ctx);
  const allocated = ctx.allocateWithMinimums(b8500.selected, 8500, c => c.priority);
  t('الأسماء الأربعة كلها تستوفي 2,000 فعلياً', allocated.every(x => x.allocated >= 2000), true);
  t('والـ500 الزائدة تُعاد توزيعها ولا تضيع',
    Math.round(allocated.reduce((s, x) => s + x.allocated, 0)), 8500);

  const b12500 = ctx.tgBuildExecutableBatch(cands, 12500);
  t('12,500 ر.س تمرّر خمسة أسماء مؤهلة', b12500.selected.length, 5);
  t('وتترك 2,500 ر.س للتوزيع الإضافي', b12500.remaining, 2500);

  const priced = ctx.tgBuildExecutableBatch([
    { ticker: 'X', current_price: 900, maxAlloc: 5000 },
  ], 2500);
  t('الحد الأدنى يراعي الأسهم الصحيحة: 3 × 900', priced.deferred[0].minAlloc, 2700);
  t('فلا ينفذ شراءً فعلياً دون 2,000', priced.selected.length, 0);

  const unpriced = ctx.tgBuildExecutableBatch([
    { ticker: 'Z', current_price: 0, maxAlloc: 5000 },
  ], 5000);
  t('السهم بلا سعر يبقى ظاهراً لكنه لا يدخل خطة شراء وهمية', unpriced.selected.length, 0);
  t('ويُعلَن سبب تعذّر التنفيذ', /لا يوجد سعر مرجعي/.test(unpriced.deferred[0].why), true);
}

// ═══ م.54 — معادلة النقاط ═══
function priorityCtx({ cats = {}, vals = {} } = {}) {
  const ctx = { console, Math, Object, Array, Number, String, isFinite, parseFloat, JSON,
    formatNum: (v, d) => Number(v).toFixed(d ?? 2),
    valuationLatest: vals,
    tgCategoryOf: tk => cats[tk] || { known: false, boost: 1, short: '؟' },
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(ROOT + 'js/constitution.js', 'utf8'), ctx, { filename: 'constitution.js' });
  vm.runInContext(grab('tgPriorityOf'), ctx);
  return ctx;
}
{
  const cats = {
    A: { known: true, boost: C.CAT.A.boost, short: 'أ' },
    D: { known: true, boost: C.CAT.D.boost, short: 'د' },
    U: { known: false, boost: 1, short: '؟' },
  };
  const vals = {
    A: { fairValueAvg: 100 },   // السعر 80 ⇒ 0.80× ⇒ 🟢🟢 فرصة (1.50)
    D: { fairValueAvg: 100 },
    U: { fairValueAvg: 100 },
  };
  const c = priorityCtx({ cats, vals });
  const P = (tk, gap, price) => c.tgPriorityOf(tk, gap, price);

  // العجز 5 نقاط · فئة أ (1.30) · منطقة فرصة (1.50) = 9.75
  t('م.54 أ في منطقة فرصة', +P('A', 5, 80).priority.toFixed(4), 9.75);
  // نفس العجز · فئة د (0.80) · فرصة (1.50) = 6.00
  t('م.54 د في منطقة فرصة', +P('D', 5, 80).priority.toFixed(4), 6);
  // ⚠️ الجوهر: الفئة تقلب الترتيب عند تساوي العجز والمنطقة
  t('م.54 الفئة تقلب الترتيب', P('A', 5, 80).priority > P('D', 5, 80).priority, true);
  // العجز 5 · أ · منطقة تجميع 1.00× ⇒ 1.20 = 7.80
  t('م.54 منطقة تجميع (1.20)', +P('A', 5, 100).priority.toFixed(4), 7.8);
  // العجز 5 · أ · منطقة عادل 1.10× ⇒ 0.80 = 5.20
  t('م.54 منطقة عادل (0.80)', +P('A', 5, 110).priority.toFixed(4), 5.2);
  // ⚠️ عجز أكبر في منطقة أسوأ يخسر أمام عجز أصغر في منطقة أفضل
  t('م.54 المنطقة تغلب العجز الأكبر',
    P('A', 5, 80).priority > P('A', 8, 110).priority, true);   // 9.75 > 8.32

  // م.21 — غير المصنَّف محايد 1.00 لا 0.80 (لا يُعاقَب بنقص بيانات)
  t('م.21 غير المصنَّف محايد', +P('U', 5, 80).priority.toFixed(4), 7.5);
  t('…وأعلى من فئة د', P('U', 5, 80).priority > P('D', 5, 80).priority, true);

  // بلا تقييم عادل ⇒ معامل محايد ويُعلَن
  const noVal = priorityCtx({ cats, vals: {} });
  t('بلا تقييم ⇒ معامل محايد', +noVal.tgPriorityOf('A', 5, 80).priority.toFixed(4), 6.5);
  t('…ويُعلَن في السبب', /بلا تقييم عادل/.test(noVal.tgPriorityOf('A', 5, 80).why), true);

  // م.55/4 — 🟡 و🔴 محظورتان
  t('م.55/4 منطقة تخفيف محظورة',  P('A', 5, 130).blockedByZone, true);   // 1.30×
  t('م.55/4 منطقة تصفية محظورة',  P('A', 5, 150).blockedByZone, true);   // 1.50×
  t('ومنطقة عادل مسموحة',         P('A', 5, 110).blockedByZone, false);
}

// ═══ م.57 — حدّ الشراء بلا سقف لعدد الأسماء ═══
{
  const ctx = { console, Math, Object, Array, Number, isFinite, JSON,
    formatSAR: v => Math.round(v).toLocaleString('en-US'),
    MIN_BUY_SAR: C.MIN_BUY_SAR };
  vm.createContext(ctx);
  vm.runInContext('const _batchCut = [];\n' + grab('applyExecutionLimits') + '\n' + grab('dropBelowMin')
                + '\nglobalThis.__cut = _batchCut;', ctx);

  const cands = [
    { ticker: 'A', name: 'أ', priority: 10, effScore: 1 },
    { ticker: 'B', name: 'ب', priority: 8,  effScore: 1 },
    { ticker: 'C', name: 'ج', priority: 6,  effScore: 1 },
    { ticker: 'D', name: 'د', priority: 4,  effScore: 1 },
  ];
  const keep = ctx.applyExecutionLimits(cands);
  t('…وتمرّ أربعة أسماء مؤهلة', keep.length, 4);
  t('…مع بقاء ترتيب النقاط', keep.map(x => x.ticker).join(''), 'ABCD');
  t('…ولا يؤجَّل اسم بسبب العدد', ctx.__cut.length, 0);

  // الحدّ الأدنى
  ctx.__cut.length = 0;
  const allocs = [
    { ticker: 'A', name: 'أ', allocated: 5000 },
    { ticker: 'B', name: 'ب', allocated: 1200 },   // دون 2,000
    { ticker: 'C', name: 'ج', allocated: 2000 },   // عند الحدّ بالضبط ⇒ يمرّ
  ];
  const out = ctx.dropBelowMin(allocs);
  t('م.57 يسقط ما دون 2,000', out.map(x => x.ticker).join(''), 'AC');
  t('…والحدّ نفسه يمرّ', out.some(x => x.ticker === 'C'), true);
  t('…ويُعلَن السبب بالمبلغ', /دون الحدّ الأدنى/.test(ctx.__cut[0].why), true);
  // صفر لا يُعدّ سقوطاً بالحدّ (لم يُخصَّص له شيء أصلاً)
  ctx.__cut.length = 0;
  t('التخصيص صفر لا يُعلَن كسقوط',
    ctx.dropBelowMin([{ ticker: 'Z', allocated: 0 }]).length, 1);
}

// ═══ الوصل الفعلي في المحرّك ═══
{
  const has = re => re.test(SRC);
  t('التقييد يسبق حساب الأسهم',
    SRC.indexOf('applyExecutionLimits(candidates)') < SRC.indexOf('function buildRows'), true);
  t('وطرق التوزيع الثلاث تمرّ بالحدّ الأدنى',
    (SRC.match(/dropBelowMin\(/g) || []).length >= 4, true);
  t('والترتيب بنقاط م.54', has(/\(b\.priority - a\.priority\) \|\| \(b\.effScore - a\.effScore\)/), true);
  t('وم.53\\/4 تستبعد قائمة الخروج المؤجل', has(/!tgDeferredExits\[c\.ticker\]/), true);
  t('والقائمة تُقرأ من مفتاح محرّك القرار', has(/loadUserSetting\('deferred_exits_v1'\)/), true);
  t('قائمة المؤهلين الكاملة منفصلة عن قائمة التوزيع المختارة',
    has(/const allocationCandidates = candidates\.filter/) && has(/كل الأسهم المؤهلة/), true);
  t('اختيار المستخدم هو الذي يدخل حساب الميزانية',
    has(/applyExecutionLimits\(allocationCandidates\)/), true);
  t('واللافتة في المخرَج الرئيسي لا الخروج المبكر',
    SRC.indexOf('const _batchCut = []') < SRC.indexOf('${_batchCut.length ?'), true);
  t('ولافتة م.31 كذلك',
    SRC.indexOf('const expiredNote') < SRC.indexOf('${expiredNote}'), true);
}

// ═══ محرّك القرار يطبّق القاعدتين نفسيهما (لا يفترق عن محرّك التوازن) ═══
{
  const DE = fs.readFileSync(ROOT + 'js/decision-engine.js', 'utf8');
  const hasDE = re => re.test(DE);
  t('م.54 planPointsOf معرَّفة', hasDE(/function planPointsOf\(r, gapPct\)/), true);
  t('…وتُمرَّر مع كل أمر تجميع', hasDE(/points: planPointsOf\(r, gapPct\)/), true);
  t('…والترتيب بها لا برتبة الخطورة',
    hasDE(/out\.adds\.sort\(\(a, b\) => \(b\.points \|\| 0\) - \(a\.points \|\| 0\)\)/), true);
  t('م.57 حدّ الشراء 2,000 لا 500', hasDE(/gapPct > 0 && sar >= MIN_BUY_SAR/), true);
  t('…والبيع يبقى على حدّه الأدنى', hasDE(/gapPct < 0 && sar >= PLAN_MIN_SAR/), true);
  t('م.57 لا يقصّ أو يؤجّل أوامر التجميع بعد ترتيبها',
    hasDE(/out\.adds\.slice\(|out\.adds\.length\s*>\s*MAX_NAMES_PER_BATCH/), false);
  // ⚠️ اسمان مختلفان لمعنيين مختلفين — لا يُدمجان
  t('نقاط م.54 ليست حقل priority', hasDE(/لا تخلطها بحقل/), true);
}

console.log(`\n${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
