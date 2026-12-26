// ══════════════════════════════════════════════════════════════════════
// 📜 الدستور — مصدر الحقيقة الوحيد لثوابت CLAUDE.md v3.0 (2026-08-23)
// ----------------------------------------------------------------------
// **لماذا ملف واحد:** كانت السقوف مكرَّرة حرفياً في أربعة ملفات
// (targets.js · watchlist.js · settings.js · decision-engine.js). تكرار
// الثابت يعني أن تعديله في ثلاثة مواضع وسهو الرابع يُنتج محرّكين يعطيان
// المالك رقمين مختلفين لنفس السهم في اليوم نفسه — وقد وقع ذلك فعلاً.
// أي رقم دستوري يُقرأ من هنا. ⚠️ ممنوع إعادة كتابته في ملف آخر.
//
// **المرجع:** CLAUDE.md v3.0 — رقم المادة مذكور عند كل ثابت.
// **التعديل:** بقرار مكتوب من المالك فقط (م.73).
// ══════════════════════════════════════════════════════════════════════

const CONST_VERSION = '3.0';

// ── م.25: نظام الفئات الأربع — السقف من الأرقام لا من لافتة يدوية ──
// «السقف الواحد لكل الأسهم خطأ منطقي… ولافتة قيادي الاجتهادية أسوأ».
const CAT = {
  A: { key: 'A', label: 'أ — مرساة',  short: 'أ', cap: 15, boost: 1.30 },
  B: { key: 'B', label: 'ب — أساسية', short: 'ب', cap: 10, boost: 1.15 },
  C: { key: 'C', label: 'ج — داعمة',  short: 'ج', cap: 7,  boost: 1.00 },
  D: { key: 'D', label: 'د — محدودة', short: 'د', cap: 4,  boost: 0.80 },
};
const CAT_ORDER  = ['A', 'B', 'C', 'D'];     // الأعلى سقفاً أولاً
const CAP_BUFFER = 0.75;                     // م.25 — منطقة سماح بلا تنبيه

// ── م.28: سقف القطاع متدرّج، لا عتبة واحدة ──
const SECTOR_BANDS = [
  { max: 25,       state: 'good', action: 'none',    label: 'ضمن السقف' },
  { max: 27.5,     state: 'warn', action: 'notify',  label: 'تنبيه فقط — لا تصحيح' },
  { max: 30,       state: 'warn', action: 'stopAdd', label: 'وقف الإضافة للقطاع' },
  { max: Infinity, state: 'bad',  action: 'correct', label: 'تصحيح إلزامي' },
];
const SECTOR_CAP = 25;

// Asset classification shared by target, risk and diversification screens.
// Explicit metadata wins; legacy VWRA rows are recognized until migrated.
const GLOBAL_EQUITY_SECTOR = 'صناديق أسهم عالمية';
function assetMeta(row) {
  const ticker = String(row?.ticker || '').trim().toUpperCase();
  const etf = row?.asset_type === 'etf' || ticker === 'VWRA';
  const market = row?.market && row.market !== 'saudi' ? row.market : ticker === 'VWRA' ? 'global' : (row?.market || 'saudi');
  return { etf, market, foreign: market !== 'saudi', sector: etf && market !== 'saudi' ? GLOBAL_EQUITY_SECTOR : (row?.sector || '').trim() };
}
function sectorCapApplies(row) { return !assetMeta(row).etf; }

// ── م.29: حجم المحفظة والتنوع ──
const SIZE_MIN = 12, SIZE_MAX = 18, SIZE_GRACE_MAX = 22;   // 22 مؤقتاً أثناء الخروج
const SECTORS_MIN = 8;

// ── م.27: الحد الأدنى للمركز ──
// «مركز 1% من محفظة 230 ألف = 2,300 ريال، دخله ~95 ريال سنوياً».
const POS_MIN_OK = 3, POS_MIN_GRACE = 2;   // <2% خروج فوري · 2–3% مهلة دورتين

// ── م.49: نطاقات انحراف الوزن — النقطة أن الضخّ يصحّح لا البيع ──
const DEV_IGNORE = 1.5;    // ±1.5% لا إجراء إطلاقاً
const DEV_PUMP   = 3.0;    // 1.5–3% تصحيح بالضخّ والتوزيعات فقط

// ── م.48: سقف القيمة — السعر ÷ القيمة العادلة ──
const VALUE_BANDS = [
  { max: 0.85,     key: 'opportunity', label: 'فرصة',  icon: '🟢🟢', state: 'good', boost: 1.50, action: 'accumulate2x' },
  { max: 1.05,     key: 'accumulate',  label: 'تجميع', icon: '🟢',   state: 'good', boost: 1.20, action: 'accumulate' },
  { max: 1.20,     key: 'fair',        label: 'عادل',  icon: '⚪',   state: '',     boost: 0.80, action: 'hold' },
  { max: 1.40,     key: 'trim',        label: 'تخفيف', icon: '🟡',   state: 'warn', boost: 0,    action: 'trim' },
  { max: Infinity, key: 'liquidate',   label: 'تصفية', icon: '🔴',   state: 'bad',  boost: 0,    action: 'exit' },
];

// ── م.39: معامل الثقة بالتشتت — يوسّع نطاقات م.48 ──
const DISPERSION_BANDS = [
  { max: 0.30,     conf: 'high',   widen: 0.00, label: 'عالية' },
  { max: 0.60,     conf: 'medium', widen: 0.10, label: 'متوسطة' },
  { max: Infinity, conf: 'low',    widen: 0.20, label: 'منخفضة — استخدم النموذج الأنسب وحده' },
];

// ── م.42: بوابة الاستدامة بالمناطق ──
// 42-أ: شركات عادية ودورية — التوزيع ÷ التدفق الحر (أعلى = أفضل)
const SUSTAIN_NORMAL = [
  { min: 1.00,       zone: 'green',  reads: 0, action: 'hold' },
  { min: 0.85,       zone: 'yellow', reads: 0, action: 'watch' },
  { min: 0.60,       zone: 'orange', reads: 2, action: 'demoteCat' },
  { min: -Infinity,  zone: 'red',    reads: 2, action: 'fail' },
];
// 42-ج: الريتات — التوزيع ÷ التدفق التشغيلي (أقل = أفضل، نسبة مئوية)
const SUSTAIN_REIT = [
  { max: 90,        zone: 'green',  reads: 0, action: 'hold' },
  { max: 110,       zone: 'yellow', reads: 0, action: 'watch' },
  { max: 130,       zone: 'orange', reads: 2, action: 'demoteCat' },
  { max: Infinity,  zone: 'red',    reads: 2, action: 'fail' },
];
// 42-ب: مُعدِّل الميزانية — سنوات الجسر ترفع أو تخفض منطقة
const BRIDGE_ADJ = [
  { min: 5, shift: +1 }, { min: 3, shift: 0 }, { min: -Infinity, shift: -1 },
];
// 42-هـ: قص التوزيع — استجابة متدرّجة
const CUT_BANDS = [
  { max: 10,       key: 'adjust',   label: 'تعديل',     action: 'watch' },
  { max: 25,       key: 'reduce',   label: 'تخفيض',     action: 'demoteQuarter' },
  { max: 50,       key: 'material', label: 'قص جوهري',  action: 'demoteCat' },
  { max: 99,       key: 'severe',   label: 'قص حاد',    action: 'failNow' },
  { max: Infinity, key: 'stop',     label: 'انقطاع',    action: 'article46' },
];

// م.42 — تصنيف نسبة التغطية إلى منطقة، مع مُعدِّل الميزانية (42-ب)
// ----------------------------------------------------------------------
// `ratio` للشركات العادية = التوزيع ÷ التدفق الحر (أعلى أفضل).
// وللريتات = التوزيع ÷ التدفق التشغيلي **نسبةً مئوية** (أقل أفضل).
// `bridgeYears` سنوات الجسر: ≥5 ترفع منطقة، <2 تخفضها (42-ب) — والرفع
// مقصود: ميزانيةٌ نظيفة تحتمل توزيعاً غير مغطّى مؤقّتاً، والعكس بالعكس.
const ZONE_ORDER = ['red', 'orange', 'yellow', 'green'];   // الأسوأ أولاً
function sustainZoneOf(ratio, isReit, bridgeYears) {
  if (ratio == null || !isFinite(ratio)) {
    return { zone: null, known: false, reads: 0, action: 'declare',
             why: 'نسبة التغطية غير متوفرة — تُعلَن ولا تُقدَّر (م.20)' };
  }
  const table = isReit ? SUSTAIN_REIT : SUSTAIN_NORMAL;
  const base = isReit
    ? table.find(b => ratio <= b.max)
    : table.find(b => ratio >= b.min);
  let z = base || table[table.length - 1];
  let shifted = null;
  const by = parseFloat(bridgeYears);
  // 42-ب إلزامي في 🟡 و🟠 فقط
  if (isFinite(by) && (z.zone === 'yellow' || z.zone === 'orange')) {
    const adj = BRIDGE_ADJ.find(a => by >= a.min);
    if (adj && adj.shift !== 0) {
      const i = ZONE_ORDER.indexOf(z.zone);
      const j = Math.max(0, Math.min(ZONE_ORDER.length - 1, i + adj.shift));
      if (j !== i) {
        shifted = { from: z.zone, to: ZONE_ORDER[j], years: by };
        z = table.find(b => b.zone === ZONE_ORDER[j]) || z;
      }
    }
  }
  return {
    zone: z.zone, known: true, reads: z.reads, action: z.action, shifted,
    why: `${({ green:'🟢', yellow:'🟡', orange:'🟠', red:'🔴' })[z.zone]} `
       + `${isReit ? 'التوزيع ÷ التدفق التشغيلي' : 'التوزيع ÷ التدفق الحر'} = `
       + `${isReit ? ratio.toFixed(0) + '%' : ratio.toFixed(2)} (م.42${isReit ? '-ج' : '-أ'})`
       + (shifted ? ` — رُفعت/خُفضت منطقة بسنوات الجسر ${shifted.years} (م.42-ب)` : ''),
  };
}

// م.42-هـ — حجم قص التوزيع إلى إجراء متدرّج
function dividendCutBand(cutPct) {
  const c = Math.abs(parseFloat(cutPct));
  if (!isFinite(c)) return null;
  const b = CUT_BANDS.find(x => c <= x.max) || CUT_BANDS[CUT_BANDS.length - 1];
  return { ...b, cutPct: c, why: `قص ${c.toFixed(0)}% — ${b.label} (م.42-هـ)` };
}

// ── م.43: قاعدة التأكيد — لا إشارة من قراءة واحدة إلا القاطعة ──
const CONFIRM_READS = { decisive: 1, strong: 2, medium: 3, weak: 0 };

// ── م.44: الإشارات القاطعة — خمس فقط، بلا مرونة ولا تأكيد ──
const DECISIVE_SIGNALS = [
  'انقطاع التوزيع كلياً',
  'خسارة تشغيلية في النشاط الأساسي',
  'إخلال معلن بتعهد دين',
  'رأي مراجع متحفظ أو ممتنع',
  'الاستبعادات الدائمة (م.12)',
];

// ── م.12: الاستبعادات الدائمة — ممنوع اقتراحها تحت أي ظرف ──
const BANNED_TICKERS = { '4339': 'دراية ريت', '1111': 'تداول القابضة' };
// م.55/5: ممنوع توجيه سيولة — بقرار المالك الصريح
const NO_ACCUMULATE = { '2270': 'سدافكو — لا تجميع مهما كانت الإشارات (م.55)' };

// ══════════════════════════════════════════════════════════════════════
// م.30 — تركيز العامل الواحد: نسبة المحفظة المرتبطة بالإنفاق الحكومي
// ----------------------------------------------------------------------
// «الطاقة مباشرة، البنوك عبر الودائع وتمويل المشاريع، الأسمنت عبر
// الإنشاءات، التجزئة والصحة عبر الدخل المحلي.»
//
// ⚠️ **مادة إفصاح فقط.** لا تولّد إشارة بيع ولا تُخصم من درجة التقييم —
// احتراماً للمادة 9 (المحفظة 100% سعودية بقرار المالك، ولا تُنتقد عليه).
// الرقم يُعرَض ليُعرَف، لا ليُعاقَب عليه.
//
// المعاملات تقديرية بنصّ الدستور («التقدير الحالي ~70%») — فتُعلَن كذلك،
// ولا تُقدَّم على أنها قياس. م.20: ما ليس قياساً لا يُعرَض كقياس.
// ══════════════════════════════════════════════════════════════════════
// ⚠️ المفاتيح هنا يجب أن تطابق `OFFICIAL_SECTORS` في `js/tickerdb.js`
// حرفاً بحرف، لأن `r.sector` يأتي من هناك. وكانت ستة مفاتيح لا تطابق أي
// قطاع رسمي («البتروكيماويات» و«الأسمنت» — والرسمي «المواد الاساسية» —
// و«التجزئة الكمالية» و«تجزئة الأغذية» و«الاستثمار والتمويل»، وأخطرها
// «الاتصالات» بألف وصل مقابل «الإتصالات» الرسمية بهمزة قطع: فارق حرف
// واحد). فكانت سابك والأسمنت والاتصالات والريتات كلها تسقط إلى 0.45،
// وثلاثة عشر قطاعاً رسمياً بلا معامل — فيخرج إفصاح م.30 أدنى بوضوح من
// «~70%» المذكورة في الدستور. إفصاح فقط، لا يولّد إشارة بيع (م.9).
const GOV_EXPOSURE = {
  'الطاقة': 1.00,
  'المرافق العامة': 1.00,
  'المواد الاساسية': 0.80,              // بتروكيماويات + أسمنت + تعدين
  'السلع الرأسمالية': 0.70,
  'البنوك': 0.70,
  'الخدمات المالية': 0.60,
  'إدارة وتطوير العقارات': 0.60,
  'الصناديق العقارية المتداولة': 0.60,
  'الإتصالات': 0.60,
  'الخدمات التجارية والمهنية': 0.60,
  'النقل': 0.55,
  'الرعاية الصحية': 0.55,
  'الأدوية': 0.50,
  'التأمين': 0.50,
  'التطبيقات وخدمات التقنية': 0.50,
  'الإعلام والترفيه': 0.45,
  'تجزئة وتوزيع السلع الكمالية': 0.45,
  'تجزئة وتوزيع السلع الاستهلاكية': 0.45,
  'الخدمات الإستهلاكية': 0.45,
  'السلع طويلة الأجل': 0.45,
  'المنتجات المنزلية و الشخصية': 0.40,
  'إنتاج الأغذية': 0.40,
  'صناديق المؤشرات': 0.45,
  'أخرى': 0.45,
};

// أسماء قديمة أو مُدخَلة يدوياً — تُردّ إلى القطاع الرسمي بدل أن تسقط
const GOV_ALIASES = {
  'البتروكيماويات': 'المواد الاساسية',
  'الأسمنت': 'المواد الاساسية',
  'التعدين': 'المواد الاساسية',
  'التجزئة الكمالية': 'تجزئة وتوزيع السلع الكمالية',
  'تجزئة الأغذية': 'تجزئة وتوزيع السلع الاستهلاكية',
  'الاستثمار والتمويل': 'الخدمات المالية',
};
const GOV_DEFAULT = 0.45;   // قطاع غير مُدرَج — يُعلَن أنه افتراضي

// توحيد كتابة الهمزات والتطويل حتى لا يُسقط فارقُ حرفٍ قطاعاً كاملاً
function _govNormSector(s) {
  return String(s || '').trim()
    .replace(/[أإآ]/g, 'ا')   // أ إ آ ← ا
    .replace(/ـ/g, '')                        // تطويل
    .replace(/\s+/g, ' ');
}
const _GOV_NORM = (() => {
  const m = {};
  Object.keys(GOV_EXPOSURE).forEach(k => { m[_govNormSector(k)] = GOV_EXPOSURE[k]; });
  Object.keys(GOV_ALIASES).forEach(k => {
    const t = GOV_EXPOSURE[GOV_ALIASES[k]];
    if (t != null) m[_govNormSector(k)] = t;
  });
  return m;
})();

function govExposure(rows) {
  const total = (rows || []).reduce((a, r) => a + (+r.value || 0), 0);
  if (!(total > 0)) return { pct: null, total: 0, unknown: [], why: 'لا حيازات' };
  const unknown = [];
  let weighted = 0;
  (rows || []).forEach(r => {
    const sec = String(r.sector || '').trim();
    if (assetMeta(r).foreign) return; // international exposure is not Saudi spending exposure
    const f = _GOV_NORM[_govNormSector(sec)];
    if (f == null && sec && !unknown.includes(sec)) unknown.push(sec);
    weighted += (+r.value || 0) * (f == null ? GOV_DEFAULT : f);
  });
  return {
    pct: weighted / total * 100, total, unknown,
    why: 'إفصاح فقط (م.30): لا يولّد إشارة بيع ولا يُخصم من درجة التقييم (م.9). '
       + 'المعاملات تقديرية بنصّ الدستور، لا قياس.',
  };
}

// ══════════════════════════════════════════════════════════════════════
// الكسر الهيكلي — أكتوبر 2016
// ----------------------------------------------------------------------
// Abid (2026) — VECM و Bai–Perron على تاسي 2010–2025 — يحدّد كسراً هيكلياً
// في **أكتوبر 2016** مع بدء رؤية 2030، تنخفض بعده حساسية المؤشر لأسعار
// النفط بوضوح وترتفع أهمية العوامل النقدية.
//
// الأثر العملي: أي **علاقة بنيوية** تُقدَّر من بيانات تسبق هذا التاريخ
// تصف سوقاً بمعاملات مختلفة. يُعلَن ذلك ولا يُطبَّق صامتاً.
//
// ⚠️ ولا يُبتَر تاريخ **العوائد** عند 2016: الكسر في علاقة تاسي بالنفط
// والمتغيّرات الكلّية، لا في كون العائد عائداً. وقصُّ السلسلة إلى ما بعد
// 2016 يُسقط انهيارَي 2006 و2008 فيجعل توزيع المخاطر **أكثر تفاؤلاً** —
// وهو عكس الغرض. القاعدة: أعلِن الكسر، ولا تحذف التاريخ.
const STRUCTURAL_BREAK_YEAR  = 2016;
const STRUCTURAL_BREAK_LABEL = 'أكتوبر 2016 — رؤية 2030';

// هل تمتدّ نافذة البيانات إلى ما قبل الكسر؟ (إفصاح لا منع)
function spansStructuralBreak(fromYear) {
  const y = parseInt(fromYear, 10);
  if (!isFinite(y)) return { spans: false, known: false };
  return {
    spans: y < STRUCTURAL_BREAK_YEAR, known: true,
    fromYear: y, breakYear: STRUCTURAL_BREAK_YEAR,
    why: y < STRUCTURAL_BREAK_YEAR
      ? `النافذة تبدأ ${y} وتعبر الكسر الهيكلي (${STRUCTURAL_BREAK_LABEL}) — `
        + 'حساسية تاسي للنفط قبله أعلى منها بعده، فالمعاملات المقدَّرة عبر '
        + 'الكسر متوسّطٌ لحالتين لا وصفٌ لواحدة (Abid 2026).'
      : `النافذة كلها بعد الكسر الهيكلي (${STRUCTURAL_BREAK_LABEL}).`,
  };
}

// ══════════════════════════════════════════════════════════════════════
// م.30 — الوجه الثاني للعامل الواحد: التعرّض لدورة النفط
// ----------------------------------------------------------------------
// إفصاح م.30 كان يقيس محرّكاً واحداً (الإنفاق الحكومي). والأوراق تُرجّح أن
// المحرّك الأعمق لتاسي هو **النفط نفسه**:
//   • Aljifri (2020) — VECM على تاسي 1988Q1–2018Q1، وهي أطول دراسة زمنية
//     على المؤشر: «تاسي مدفوع جوهرياً بابتكارات أسعار النفط»، والعلاقة مع
//     عرض النقود M2 سالبة.
//   • Abid (2026) — VECM و Bai–Perron على 2010–2025: كسرٌ هيكلي في
//     **أكتوبر 2016** مع رؤية 2030، تنخفض بعده حساسية تاسي للنفط بوضوح
//     **ولا تختفي**، وترتفع أهمية العوامل النقدية.
//   • Wasiuzzaman (2022): تسعة قطاعات فقط من واحد وعشرين تأثّر تقلّبها
//     معنوياً في كوفيد — أي أن القطاعات **لا تتحرّك مستقلّة**، فعدّ
//     القطاعات وحده لا يصف التنويع.
//
// ⚠️ هذه المادة **إفصاح لا تقييد** — نصّها: «لا تولّد إشارة بيع، ولا
// تُخصم من درجة التقييم، احتراماً للمادة 9». فالرقم يُعرَض ويُشرَح ولا
// يدخل أي قرار وزن ولا يُنقص أي درجة.
//
// والمعاملات **تقديرية معايَرة على ما بعد الكسر**، لا مقيسة انحدارياً على
// محفظتك — وهذا يُعلَن كما تُلزم م.20، ولا يُقدَّم قياساً.
// ══════════════════════════════════════════════════════════════════════
const OIL_BETA_SECTOR = {
  'الطاقة': 1.00,                          // إيراد مباشر من النفط والغاز
  'المواد الاساسية': 0.75,                 // لقيم مدعوم بالنفط + إنشاءات
  'المرافق العامة': 0.60,                  // وقود مدعوم + إنفاق حكومي
  'السلع الرأسمالية': 0.55,
  'البنوك': 0.55,                          // ودائع حكومية + تمويل مشاريع
  'الخدمات المالية': 0.50,
  'النقل': 0.50,
  'إدارة وتطوير العقارات': 0.45,
  'الصناديق العقارية المتداولة': 0.45,
  'الخدمات التجارية والمهنية': 0.45,
  'صناديق المؤشرات': 0.45,
  'أخرى': 0.40,
  'التطبيقات وخدمات التقنية': 0.35,
  'تجزئة وتوزيع السلع الكمالية': 0.35,     // الإنفاق التقديري يتبع الدورة
  'الخدمات الإستهلاكية': 0.35,
  'السلع طويلة الأجل': 0.35,
  'الإعلام والترفيه': 0.30,
  'الإتصالات': 0.25,                       // طلب سكّاني لا دوري
  'التأمين': 0.25,                         // إلزامي: مركبات وصحّي
  'الرعاية الصحية': 0.20,
  'الأدوية': 0.20,
  'المنتجات المنزلية و الشخصية': 0.20,
  'إنتاج الأغذية': 0.20,
  'تجزئة وتوزيع السلع الاستهلاكية': 0.20,
};
const OIL_BETA_DEFAULT = 0.40;

// نطاقات الإفصاح — تُوصف ولا تُحكَم
const OIL_BETA_BANDS = [
  { max: 0.35,     key: 'low',  state: 'good', label: 'تعرّض منخفض لدورة النفط' },
  { max: 0.55,     key: 'mid',  state: 'warn', label: 'تعرّض متوسط' },
  { max: 0.70,     key: 'high', state: 'warn', label: 'تعرّض مرتفع' },
  { max: Infinity, key: 'conc', state: 'bad',  label: 'تركّز على عامل واحد' },
];

const _OIL_NORM = (() => {
  const m = {};
  Object.keys(OIL_BETA_SECTOR).forEach(k => { m[_govNormSector(k)] = OIL_BETA_SECTOR[k]; });
  Object.keys(GOV_ALIASES).forEach(k => {
    const t = OIL_BETA_SECTOR[GOV_ALIASES[k]];
    if (t != null) m[_govNormSector(k)] = t;
  });
  return m;
})();

// بيتا النفط المرجّحة بالقيمة + تفكيكها بالقطاع (م.30 — إفصاح)
function oilBeta(rows) {
  const total = (rows || []).reduce((a, r) => a + (+r.value || 0), 0);
  if (!(total > 0)) return { beta: null, total: 0, unknown: [], why: 'لا حيازات' };

  const unknown = [];
  const byBucket = {};
  let weighted = 0;
  (rows || []).forEach(r => {
    const sec = String(r.sector || '').trim();
    if (assetMeta(r).foreign) {
      byBucket['عالمي'] = (byBucket['عالمي'] || 0) + (+r.value || 0);
      return;
    }
    const b = _OIL_NORM[_govNormSector(sec)];
    if (b == null && sec && !unknown.includes(sec)) unknown.push(sec);
    const use = (b == null) ? OIL_BETA_DEFAULT : b;
    const v = +r.value || 0;
    weighted += v * use;
    const k = use >= 0.70 ? 'مرتبط بالنفط مباشرةً'
            : use >= 0.45 ? 'مرتبط بالإنفاق والدورة'
            : 'مرتبط بالطلب السكّاني';
    byBucket[k] = (byBucket[k] || 0) + v;
  });

  const beta = weighted / total;
  const band = OIL_BETA_BANDS.find(x => beta <= x.max) || OIL_BETA_BANDS[OIL_BETA_BANDS.length - 1];
  const buckets = Object.keys(byBucket)
    .map(k => ({ label: k, pct: byBucket[k] / total * 100 }))
    .sort((a, b) => b.pct - a.pct);

  // تركّز العوامل: مقلوب هيرفندال على الحصص الثلاث — «كم عاملاً فعّالاً»
  const hhi = buckets.reduce((a, x) => a + Math.pow(x.pct / 100, 2), 0);

  return {
    beta, band, buckets, unknown, total,
    effectiveFactors: hhi > 0 ? 1 / hhi : null,
    breakYear: STRUCTURAL_BREAK_YEAR,
    why: 'إفصاح فقط (م.30): لا يولّد إشارة بيع ولا يُخصم من درجة التقييم (م.9). '
       + 'المعاملات تقديرية معايَرة على ما بعد كسر 2016، لا مقيسة على محفظتك (م.20).',
  };
}

// ── م.7: المعالم الرقمية ──
const GOAL_MONTHLY_INCOME = 6000;      // ريال شهرياً بحلول 2045
const GOAL_PORTFOLIO      = 1310000;   // عند عائد 5.5%
const GOAL_FIRE           = 1800000;
const MONTHLY_INJECTION   = 8000;      // من يناير 2027
const INJECTION_START     = '2027-01-01';
const DIV_GROWTH_WEIGHTED  = 0.0276;   // م.7 — نمو التوزيع المرجّح المسجَّل
const ASSUMED_YIELD       = 0.055;     // م.7 — العائد الذي يُشتقّ منه GOAL_PORTFOLIO
const HORIZON_YEAR        = 2055;
const ACCUM_END_YEAR      = 2044;      // م.1 — مرحلة التجميع حتى 2044-12-31
const TRANSITION_END_YEAR = 2047;
const WITHDRAW_START_YEAR = 2048;

// ── م.18: حداثة البيانات — تجاوز الحد يُعلَّم ⚠️ ولا يُبنى عليه قرار وزن ──
const FRESH_DAYS = { price: 7, analystTarget: 90, beta: 180, marketCap: 30 };

// ── م.19: وسم البيانات — كل رقم في أي مخرَج يحمل وسماً ──
const DATA_TAG = {
  official: '✅',   // منقول حرفياً من ملف تداول
  derived:  '⚙️',   // مشتق بحساب من أرقام ملف تداول
  external: '⚠️',   // مصدر خارجي — لا يُبنى عليه قرار وزن
  missing:  '❌',   // غير متوفر
};

// ── م.57: تكاليف التنفيذ ──
const MIN_BUY_SAR = 2000;      // الحد الأدنى لأي عملية شراء

// ── م.1: الدورة ──
const CYCLE_DAYS = 183;        // ستة أشهر — مراجعة شاملة
const QUARTER_DAYS = 92;       // مراجعة ربعية مختصرة (م.60)

// ── م.31: أولوية الهدف الفردي — صالحة **دورة واحدة** ثم تُجدَّد أو تُقصّ ──
// «سقف يُتجاوز دائماً بلا مراجعة ليس سقفاً».
const OVERRIDE_VALID_DAYS = CYCLE_DAYS;

// ── ملحق ب: أبعاد درجة التقييم ──
const RATING_DIMS = [
  { key: 'continuity', label: 'استمرارية التوزيع',     weight: 30 },
  { key: 'yield',      label: 'العائد التوزيعي',        weight: 20 },
  { key: 'quality',    label: 'جودة المكونات ومتانتها', weight: 15 },
  { key: 'growth',     label: 'نمو التوزيع',            weight: 15 },
  { key: 'diversity',  label: 'التنوع الحقيقي',         weight: 15 },
  { key: 'entry',      label: 'التسعير عند الدخول',     weight: 5 },
];

// ══════════════════════════════════════════════════════════════════════
// المصنِّف — م.25 و26
// ----------------------------------------------------------------------
// **م.21 حاكمة هنا:** «ممنوع تخفيض وزن أو إصدار إشارة بيع بسبب غياب ملف
// أو بيان عند المحرك». فالمدخل الناقص **لا** ينزل بالسهم إلى الفئة (د) —
// وهي أدنى سقفاً — بل يُرجِع `known:false` مع بيان ما ينقص بالضبط، ويُبقي
// المحرّك على الفئة المحفوظة سابقاً إن وُجدت.
//
// المدخلات: { marketCapB (مليار ر.س) · sovereignPct · streakYears ·
//             coverage · isManagedFund }
// ══════════════════════════════════════════════════════════════════════
function classifyStock(f) {
  f = f || {};
  const mc     = _cNum(f.marketCapB);
  const sov    = _cNum(f.sovereignPct);
  const streak = _cNum(f.streakYears);
  const cov    = _cNum(f.coverage);

  const cat = (k, why) => ({ cat: k, ...CAT[k], why, known: true, missing: [] });
  const unknown = (miss) => ({
    cat: null, key: null, label: 'غير مصنَّف', short: '؟', cap: null, boost: 1,
    known: false, missing: miss,
    why: `بيانات ناقصة: ${miss.join('، ')} — تُعلَن ولا تُقدَّر (م.20)، ولا تُنزَّل الفئة بسببها (م.21)`,
  });

  // (د) لها مسار مستقل: صندوق مُدار برسوم يكفي وحده (م.25 — شرط «أو»)
  if (f.isManagedFund === true) return cat('D', 'صندوق مُدار برسوم (م.25)');

  // (د) تُحسم بشرط واحد متاح — ولا تحتاج بقية المدخلات
  if (mc != null && mc < 2)         return cat('D', `قيمة سوقية ${mc} مليار < 2 (م.25)`);
  if (streak != null && streak < 4) return cat('D', `توزيع متصل ${streak} سنوات < 4 (م.25)`);

  const missing = [];
  if (mc == null)     missing.push('القيمة السوقية');
  if (streak == null) missing.push('سنوات التوزيع المتصل');
  if (missing.length) return unknown(missing);

  // (أ) مرساة — الثلاثة معاً إلزامية
  if (mc > 100) {
    if (sov == null) return unknown(['الملكية السيادية']);
    if (sov >= 30 && streak >= 5)
      return cat('A', `قيمة سوقية ${mc} مليار · ملكية سيادية ${sov}% · توزيع متصل ${streak} سنوات (م.25)`);
    // استوفى الحجم ولم يستوفِ بقية شروط (أ) ⇒ ينزل لِما تثبته الأرقام
  }
  // (ب) أساسية
  if (mc >= 10 && mc <= 100 && streak >= 5) {
    if (cov == null) return unknown(['تغطية التوزيع']);
    if (cov >= 0.85)
      return cat('B', `قيمة سوقية ${mc} مليار · توزيع متصل ${streak} · تغطية ${cov} (م.25)`);
  }
  // (ج) داعمة
  if (mc >= 2 && mc <= 10 && streak >= 4)
    return cat('C', `قيمة سوقية ${mc} مليار · توزيع متصل ${streak} سنوات (م.25)`);

  // استوفى حجماً أعلى ولم يستوفِ شروطه النوعية ⇒ أدنى ما تثبته الأرقام
  if (mc >= 10)
    return cat('C', 'الحجم أعلى لكن شروط الفئة النوعية غير مستوفاة — يُصنَّف بأدنى ما تثبته الأرقام (م.25)');
  return cat('D', 'لم تُستوفَ شروط أي فئة أعلى (م.25)');
}
function _cNum(v) { const n = parseFloat(v); return isFinite(n) ? n : null; }

// ══════════════════════════════════════════════════════════════════════
// م.26 — المنطقة الميتة ±15% حول العتبة، **قبل** عدّ الدورتين
// ----------------------------------------------------------------------
// المادة تشترط شرطين معاً: «الترقية: تجاوز العتبة بـ+15% لمدة دورتين»
// و«التنزيل: النزول تحتها بـ−15% لمدة دورتين». وكان الكود يعدّ الدورتين
// فقط ولا يفحص ±15% إطلاقاً — لا وجود لـ0.15 في الملف — بينما نصّ السبب
// المطبوع يقول «تجاوز العتبة بـ±15%». فسهمٌ عند 100.4 مليار يبدأ عدّ
// دورتيه وهو داخل المنطقة الميتة التي كان يجب أن تمنع العدّ أصلاً، وهذا
// هو عين التذبذب عند الحدود الذي بُنيت المادة لمنعه.
//
// `catRankOf` يرتّب الفئات تنازلياً بالحجم (أ=0 … د=3)، فالترقية تعني
// انخفاض الرتبة. و`hysteresisEligible` تُجيب: هل تجاوز الرقمُ العتبةَ
// بالهامش المطلوب في اتجاه الحركة؟
// ══════════════════════════════════════════════════════════════════════
const HYST_MARGIN = 0.15;
const CAT_RANK = { A: 0, B: 1, C: 2, D: 3 };
function catRankOf(k) { return CAT_RANK[k] != null ? CAT_RANK[k] : 99; }

// هل بلغ المقياس هامشَ م.26 في اتجاه الحركة؟
//   value: القيمة المقيسة · threshold: العتبة المنصوص عليها
//   upgrading: true للترقية (تجاوز +15%) · false للتنزيل (نزول −15%)
function hysteresisEligible(value, threshold, upgrading) {
  const v = _cNum(value), t = _cNum(threshold);
  if (v == null || t == null || t === 0) return true;   // بلا مقياس: لا نمنع (م.21)
  return upgrading ? v >= t * (1 + HYST_MARGIN) : v <= t * (1 - HYST_MARGIN);
}

function applyHysteresis(prev, next, streakCycles, forceNow, marginMet) {
  if (forceNow) return { cat: next, moved: true, why: 'استثناء فوري (م.26): انقطاع توزيع أو خسارة تشغيلية أو إخلال بتعهد' };
  if (!prev || !next || prev === next) return { cat: next || prev, moved: false, why: '' };
  // المنطقة الميتة: لم يتجاوز الهامش ⇒ لا تُعدّ الدورة أصلاً
  if (marginMet === false) {
    return { cat: prev, moved: false, deadZone: true,
      why: 'داخل المنطقة الميتة ±15% حول العتبة — لا يُعدّ التغيّر ولا تبدأ الدورتان (م.26)' };
  }
  if ((streakCycles || 0) >= 2) return { cat: next, moved: true, why: 'تجاوز العتبة بـ±15% لدورتين متتاليتين (م.26)' };
  return { cat: prev, moved: false, why: 'بين العتبتين — يبقى في فئته الحالية حتى تكتمل دورتان (م.26)' };
}

// السقف الفعّال لسهم: من فئته. غير المصنَّف بلا سقف مفروض (م.21)
function capOfCategory(catKey) { return CAT[catKey] ? CAT[catKey].cap : null; }

// م.28 — أي نطاق قطاعي ينطبق
function sectorBandOf(pct) {
  return SECTOR_BANDS.find(b => pct <= b.max) || SECTOR_BANDS[SECTOR_BANDS.length - 1];
}

// م.48 (+ م.39) — منطقة السعر مقابل القيمة العادلة، موسَّعة بمعامل الثقة
// ----------------------------------------------------------------------
// ⚠️ م.39 تقول «وسّع نطاقات المادة 42 بـ**±**10%» — والإشارة ± مقصودة:
// التوسيع في **الاتجاهين**. وكان التطبيق يضرب كل سقف صعوداً فقط، فتتمدّد
// منطقة التجميع وتنكمش منطقتا التخفيف والتصفية **كلما قلّت الثقة** — أي
// أن الجهل بالقيمة كان يولّد إغراءً بالشراء.
//
// قياس منطبق: تشتّت 65% (ثقة منخفضة، widen 0.20) ونسبة سعر 1.25.
// م.48 الخام تضع 1.25 في 🟡 «تخفيف» وتمنع م.55/4 توجيه أي سيولة إليه.
// وبالتوسيع الصاعد: 1.05 × 1.20 = 1.26 ≥ 1.25 ⇒ «تجميع» ⇒ **أمر شراء
// بسعر 1.25 ضعف القيمة العادلة**، وبناءً على نماذج لا تتفق أصلاً.
//
// القاعدة الصحيحة: عدم اليقين يُشدّد جانب الشراء ويُرخي جانب البيع —
// فلا يخلق شراءً أبداً، ويؤخّر بيعاً قد يكون مبنياً على رقم مهزوز.
function valueBandOf(ratio, dispersion) {
  const d = DISPERSION_BANDS.find(x => (dispersion == null ? 0 : dispersion) <= x.max);
  const w = d ? d.widen : 0;
  const isBuySide = b => b.action === 'accumulate2x' || b.action === 'accumulate';
  const band = VALUE_BANDS.find(b =>
                 b.max === Infinity || ratio <= b.max * (isBuySide(b) ? 1 - w : 1 + w))
            || VALUE_BANDS[VALUE_BANDS.length - 1];
  return { ...band, confidence: d ? d.conf : 'high', widen: w };
}

// م.49 — نطاق انحراف الوزن عن الهدف
function deviationBandOf(dev) {
  const a = Math.abs(dev);
  if (a <= DEV_IGNORE) return { key: 'ignore', action: 'none',   label: 'ضمن ±1.5% — لا إجراء (م.49)' };
  if (a <= DEV_PUMP)   return { key: 'pump',   action: 'pump',   label: 'تصحيح بالضخّ والتوزيعات فقط، لا بيع (م.49 و58)' };
  return { key: 'active', action: 'active', label: 'تصحيح نشط (م.49)' };
}

// م.27 — الحد الأدنى للمركز
function positionSizeVerdict(weightPct) {
  if (weightPct >= POS_MIN_OK)    return { key: 'ok',    state: 'good', label: 'مقبول (م.27)' };
  if (weightPct >= POS_MIN_GRACE) return { key: 'grace', state: 'warn', label: 'مهلة دورتين للرفع بالضخّ، ثم خروج كامل (م.27)' };
  return { key: 'exit', state: 'bad', label: 'خروج كامل في الدورة الحالية (م.27)' };
}

// م.12 و55 — أعلام المنع
function isBanned(tk)       { return Object.prototype.hasOwnProperty.call(BANNED_TICKERS, String(tk)); }
function isNoAccumulate(tk) { return Object.prototype.hasOwnProperty.call(NO_ACCUMULATE, String(tk)); }

// م.1 — مرحلة المحفظة حسب التاريخ (م.62 قد تُقدّمها بشرط الدخل)
function portfolioPhase(d) {
  const y = (d || new Date()).getFullYear();
  if (y <= ACCUM_END_YEAR)      return { key: 'accumulation', label: 'مرحلة التجميع' };
  if (y <= TRANSITION_END_YEAR) return { key: 'transition',   label: 'مرحلة الانتقال' };
  return { key: 'withdrawal', label: 'مرحلة السحب' };
}

// م.2 — التعادل الحقيقي: متوسط التكلفة ناقص ما استُرِدّ توزيعاً
function trueBreakEven(avgCost, totalDivReceived, shares) {
  if (!(shares > 0) || !(avgCost > 0)) return null;
  return avgCost - ((+totalDivReceived || 0) / shares);
}

// م.31 — هل ما زال تجاوز الهدف الفردي سارياً؟ صلاحيته دورة واحدة.
function overrideStatus(setOnISO, now) {
  if (!setOnISO) return { valid: false, expired: false, unknownDate: true,
    why: 'لا تاريخ تحديد مسجَّل — لا يمكن قياس صلاحية الدورة (م.31)' };
  const t = new Date(setOnISO).getTime();
  if (!isFinite(t)) return { valid: false, expired: false, unknownDate: true, why: 'تاريخ غير صالح' };
  const days = Math.floor(((now ? now.getTime() : Date.now()) - t) / 86400000);
  const left = OVERRIDE_VALID_DAYS - days;
  return left >= 0
    ? { valid: true,  expired: false, unknownDate: false, daysLeft: left,
        why: `التجاوز ساري — يُجدَّد صراحةً بعد ${left} يوماً (م.31)` }
    : { valid: false, expired: true,  unknownDate: false, daysLeft: 0, overdueDays: -left,
        why: `انقضت دورة التجاوز منذ ${-left} يوماً — يُجدَّد صراحةً أو يُقصّ للسقف (م.31)` };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    CONST_VERSION, CAT, CAT_ORDER, CAP_BUFFER, SECTOR_BANDS, SECTOR_CAP,
    SIZE_MIN, SIZE_MAX, SIZE_GRACE_MAX, SECTORS_MIN, POS_MIN_OK, POS_MIN_GRACE,
    DEV_IGNORE, DEV_PUMP, VALUE_BANDS, DISPERSION_BANDS,
    SUSTAIN_NORMAL, SUSTAIN_REIT, BRIDGE_ADJ, CUT_BANDS,
    CONFIRM_READS, DECISIVE_SIGNALS, BANNED_TICKERS, NO_ACCUMULATE,
    GOAL_MONTHLY_INCOME, GOAL_PORTFOLIO, GOAL_FIRE, MONTHLY_INJECTION, INJECTION_START,
    DIV_GROWTH_WEIGHTED, ASSUMED_YIELD,
    HORIZON_YEAR, ACCUM_END_YEAR, TRANSITION_END_YEAR, WITHDRAW_START_YEAR,
    FRESH_DAYS, DATA_TAG, MIN_BUY_SAR, CYCLE_DAYS, QUARTER_DAYS,
    OVERRIDE_VALID_DAYS, RATING_DIMS,
    GOV_EXPOSURE, GOV_DEFAULT, govExposure,
    OIL_BETA_SECTOR, OIL_BETA_DEFAULT, OIL_BETA_BANDS, oilBeta,
    STRUCTURAL_BREAK_YEAR, STRUCTURAL_BREAK_LABEL, spansStructuralBreak,
    ZONE_ORDER, sustainZoneOf, dividendCutBand,
    classifyStock, applyHysteresis, hysteresisEligible, catRankOf, HYST_MARGIN,
    capOfCategory, sectorBandOf, valueBandOf,
    deviationBandOf, positionSizeVerdict, isBanned, isNoAccumulate,
    portfolioPhase, trueBreakEven, overrideStatus,
  };
}
