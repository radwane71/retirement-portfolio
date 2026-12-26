const MONTHS_AR = [
  'يناير','فبراير','مارس','أبريل','مايو','يونيو',
  'يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'
];

// ══ تدرّج ألوان المخططات المشترك ══
// AUDIT-FIX 2026-08: التدرّج السابق كان قوس قزح غير مُتحقَّق منه، وأوّله لون
// الواجهة الذهبي الساطع (لمعان 0.80) الذي يخرج خارج النطاق الآمن فتطلع
// المساحات المملوءة مغسولة. هذه السبعة مُتحقَّق منها آلياً وتجتاز الفحوص
// الأربعة (نطاق اللمعان + أرضية التشبّع + الفصل عند عمى الألوان + التباين)
// على السطحين الداكن #1c2128 والفاتح #ffffff، وتطابق --series-1..6 في CSS.
// تُسنَد بالترتيب الثابت ولا تُدوَّر — السلسلة الثامنة فأكثر تأخذ اللون
// المحايد أدناه وتُجمَّع تحت «أخرى» (تدوير الألوان يوهم بتمييز غير موجود).
const CHART_COLORS = [
  '#bd8612', // ذهبي
  '#4287f5', // أزرق
  '#28a745', // أخضر
  '#9d5bd2', // بنفسجي
  '#e5484d', // أحمر
  '#0d92ad', // سماوي
  '#c2410c', // برتقالي محروق
];
const CHART_COLOR_OTHER = '#8b949e'; // محايد لِما بعد السابعة

// ── جسر رموز التصميم ──────────────────────────────────────────────
// Chart.js وSVG يحتاجان قيمة لون صريحة لا var()، فنقرأ الرمز وقت الاستدعاء.
// نقرأ من document.body لأن الثيم الفاتح مُعرَّف على body.light-mode.
// هذه النسخة المشتركة هي المرجع — الصفحات التي تحمّل utils.js تستغني بها
// عن نسخ الجسر محلياً.
function cssVar(name, fallback = '') {
  try {
    const v = getComputedStyle(document.body).getPropertyValue(name).trim();
    return v || fallback;
  } catch { return fallback; }
}

// لون السلسلة رقم i — من رموز CSS، والمصفوفة أعلاه احتياطي.
// يعيد المحايد بدل التدوير بعد السابعة (التدوير يوهم بتمييز غير موجود).
function chartColor(i) {
  if (i >= CHART_COLORS.length) return cssVar('--text-2', CHART_COLOR_OTHER);
  return cssVar(`--series-${i + 1}`, CHART_COLORS[i]);
}

// جميع الحقول تُدخل يدوياً من قِبل المستخدم — لا توجد قاعدة بيانات مسبقة
const SECTOR_DB = {};

// قاموس أسماء الأسهم السعودية — احتياطي فقط للصفحات التي لا تحمّل tickerdb.js
// AUDIT-FIX 2026-08: الأسماء مُزامَنة حرفياً مع OFFICIAL_TICKERS (المصدر الرسمي)
// — النسخة القديمة كانت تحوي ~30 اسماً خاطئاً ورمزين ملغيين (1040، 8130)
const TICKER_DB = {
  '1010':'الرياض','1020':'الجزيرة','1030':'الإستثمار',
  '1050':'بي اس اف','1060':'الأول','1080':'العربي',
  '1120':'الراجحي','1140':'البلاد','1150':'الإنماء',
  '1180':'الأهلي','2010':'سابك','2030':'المصافي',
  '2060':'التصنيع','2090':'جبسكو','2200':'أنابيب',
  '2222':'أرامكو السعودية','2350':'كيان السعودية',
  '4001':'أسواق ع العثيم','4007':'الحمادي','4008':'ساكو',
  '4009':'السعودي الألماني الصحية','4020':'العقارية','4031':'الخدمات الأرضية',
  '4050':'ساسكو','4150':'التعمير','4160':'ثمار',
  '4190':'جرير','4200':'الدريس','4210':'الأبحاث والإعلام',
  '4230':'البحر الأحمر','4260':'بدجت السعودية','4280':'المملكة',
  '4334':'المعذر ريت','4344':'سدكو كابيتال ريت','4345':'الإنماء ريت للتجزئة',
  '6010':'نادك','6020':'جاكو','6040':'تبوك الزراعية',
  '6050':'الأسماك','7010':'اس تي سي','7020':'إتحاد إتصالات',
  '7030':'زين السعودية','8010':'التعاونية','8030':'ميدغلف للتأمين',
  '8060':'ولاء','8100':'سايكو','8120':'إتحاد الخليج الأهلية',
  '8150':'أسيج','8160':'التأمين العربية','8180':'الصقر للتأمين',
  '8200':'الإعادة السعودية','8210':'بوبا العربية','8230':'تكافل الراجحي',
};

// Inline select option sets
const INLINE_OPTS = {
  txtype:  [{v:'buy',l:'شراء'},{v:'sell',l:'بيع'},{v:'grant',l:'أسهم منحة'}],
  month:   MONTHS_AR.map((m,i) => ({v:String(i+1),l:m})),
  status:  [{v:'owned',l:'مملوك'},{v:'rented',l:'مؤجر'},{v:'sold',l:'مباع'}],
  cftype:  [{v:'deposit',l:'إيداع'},{v:'withdrawal',l:'سحب'}]
};

// ── Formatting ────────────────────────────────────────────────
function formatSAR(amount, showSign = false) {
  const raw = parseFloat(amount) || 0;
  // L-3: treat -0 as zero so we never render "+0.00 ر.س" or "-0.00 ر.س"
  // ⚠️ الإشارة تُشتقّ من الرقم **بعد التقريب**: شرط `num < 0` وحده يلتقط
  // الصفر الحسابي ولا يلتقط ما يُقرَّب إليه، فكانت −٠.٠٠١ تُطبع «−٠.٠٠ ر.س».
  const num = Math.round(raw * 100) / 100;
  const abs = Math.abs(num).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sign = showSign ? (num > 0 ? '+' : num < 0 ? '-' : '') : (num < 0 ? '-' : '');
  return `${sign}${abs} ر.س`;
}

function formatNum(num, decimals = 2) {
  return (parseFloat(num) || 0).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

// عدد الأسهم: يُظهر أعداداً صحيحة بدون أصفار، وكسور بحد أقصى 4 أرقام بدون trailing zeros
function formatShares(num) {
  const v = parseFloat(num) || 0;
  if (v === Math.floor(v)) return v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  // كسور: أزل الأصفار اللاحقة حتى 4 خانات
  return v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 4 });
}

function formatDate(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('ar-SA', { year: 'numeric', month: 'short', day: 'numeric' });
}

// AUDIT-FIX: use local calendar date instead of UTC to avoid off-by-one for UTC+3 after 9pm
function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// M-6: parse a YYYY-MM-DD string as local midnight — avoids UTC-shift date-off-by-one
function parseDateLocal(s) {
  if (!s) return null;
  const [y, m, d] = String(s).split('-').map(Number);
  if (!y || !m || !d) return null;
  // ⚠️ الحارس كان يلتقط الصفر وحده لا التجاوز، و`new Date` تدحرج المستحيل
  // صامتةً: '2026-02-30' ← 2026-03-02 · '2026-13-01' ← 2027-01-01. والتاريخ
  // يحكم WAC وXIRR وTTM، فانزياحه بلا إنذار يسري إلى كل رقم مبنيٍ عليه.
  // المسار الواقعي: بيانات مستوردة أو معدّلة مباشرة — لا حقل الإدخال.
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return dt;
}

// دورية التوزيع — التعريف الوحيد المعتمد في المشروع.
// AUDIT-FIX 2026-08-22: كان المنطق مكرَّراً حرفياً في خمسة ملفات (لوحة التحكم،
// الأرباح، الأداء، محرّك القرار، التقرير) وكلها بلا حارس: الدورية تُستنتج من
// **وسيط الفجوات**، وفجوة واحدة متقاربة — دفعة مرحلية ثم ختامية، أو إعلان ثم
// صرف — تقلب موزّعاً **سنوياً** إلى «شهري».
//
// والأثر ليس تجميلياً: عتبة «منقطع» تتبع الدورية بـ(365÷freq)×1.75، فتصير
// 53 يوماً بدل 638، ويُستبعد سهم سليم من جدول الدخل المتوقَّع بعد 81 يوماً من
// آخر توزيع — أي يختفي صفّه ويهبط دخلك المعروض بلا سبب حقيقي.
//
// الحارس: الدورية العالية تحتاج شاهدين — عدد فجوات كافٍ **و** عدد دفعات فعلي
// في آخر 12 شهراً يطابقها (شهري ≥6، ربعي ≥3، نصفي ≥2). وإلا نهبط لأقرب دورية
// تدعمها البيانات. لا نرفع الدورية بشاهد واحد أبداً.
//
// dates: مصفوفة تواريخ ISO للتوزيعات المستلَمة (بأي ترتيب).
function inferDividendFrequency(dates, asOf) {
  const iso = (dates || []).filter(Boolean).map(String).sort();
  if (iso.length < 2) return 1;
  const ms = d => { const p = (typeof parseDateLocal === 'function') ? parseDateLocal(d) : null; return (p || new Date(d)).getTime(); };
  // ══════════════════════════════════════════════════════════════════
  // الدورية = **المعدّل** عبر المدى، لا وسيط الفجوات
  // ------------------------------------------------------------------
  // الوسيط كان يلتقط الفجوة **القصيرة** في النمط المتناوب (مرحليٌّ ثم
  // ختاميٌّ، وهو الغالب سعودياً): موزّع نصف سنوي يدفع في أبريل وأغسطس
  // فجواته 120 و245 يوماً ⇒ الوسيط 120 ⇒ «ربعي» ⇒ خطأ.
  // والنمط المتناوب ليس شذوذاً حتى يُقاوَم بالوسيط — هو القاعدة.
  //
  // المعدّل يصفه بدقّة: عدد الفجوات × 365 ÷ المدى الكامل. للنمط أعلاه
  // 5×365÷853 = 2.14 ⇒ 2 ✅، وللربعي المنتظم 3.99 ⇒ 4 ✅.
  // ══════════════════════════════════════════════════════════════════
  const spanDays = Math.max(1, Math.round((ms(iso[iso.length - 1]) - ms(iso[0])) / 86400000));
  const rate = (iso.length - 1) * 365 / spanDays;
  const SCALE = [1, 2, 4, 12];
  let freq = SCALE.reduce((best, f) =>
    Math.abs(Math.log(rate / f)) < Math.abs(Math.log(rate / best)) ? f : best, 1);

  // ══════════════════════════════════════════════════════════════════
  // ⚠️ الحارس يمنع **تضخيم** الدورية من تاريخٍ قصير — ولا يُنزّلها لتوقّف
  // ------------------------------------------------------------------
  // كان الشرط `ttmCount < MIN_PAYS[freq]` يُنزّل الدورية كلما قلّت دفعات
  // آخر 12 شهراً — وهذه **حلقة تغذية راجعة**: السهم الذي *توقّف* عن
  // التوزيع تُنزَّل دوريته **بسبب توقّفه**، و`dividendStaleDays` تشتقّ
  // عتبة الانقطاع منها، فيُمنح تسامح 639 يوماً بدل 160.
  //
  // قياس فعلي: موزّع ربعي منتظم توقّف منذ 400 يوم — استلمتَ صفراً في اثني
  // عشر شهراً — وكان يُصنَّف «سنوياً · غير منقطع»، وبطاقة الدخل تَعِدك
  // بدخلٍ سنوي منه. وانقطاع التوزيع «إشارة قاطعة» بلا تأكيد (م.44).
  //
  // فالحارس الآن على **قِصَر التاريخ** وحده: دوريةٌ عالية تحتاج مدىً
  // يكفي لإثباتها. أمّا الانقطاع فيكشفه `dividendStaleDays` على الدورية
  // البنيوية — وهو دوره أصلاً.
  // ══════════════════════════════════════════════════════════════════
  const MIN_SPAN = { 12: 180, 4: 270, 2: 365, 1: 0 };
  while (freq > 1 && spanDays < MIN_SPAN[freq]) {
    freq = freq === 12 ? 4 : freq === 4 ? 2 : 1;
  }
  return freq;
}

// عتبة اعتبار التوزيع «منقطعاً» بالأيام — مشتقّة من الدورية.
function dividendStaleDays(freq) {
  return (365 / Math.max(1, +freq || 1)) * 1.75;
}

// تاريخ التوزيعة كتدفّق نقدي — التعريف الوحيد المعتمد في المشروع.
// AUDIT-FIX 2026-08-21 (#44): كان لسجلّ بلا حقل `date` خمس معالجات متمايزة داخل
// XIRR: لوحة التحكم تبني التاريخ من سنة/شهر، الرؤية المستقبلية تفترض 1 يونيو
// مسقوفاً باليوم، §10 في التقرير يفترض 1 يونيو بلا سقف، و§34 (المحفظة وكل مركز)
// يُسقط السجل كلياً. فأربع صفحات تطبع «XIRR» بأربع مجموعات تدفّقات مختلفة.
// القاعدة المعتمدة الآن:
//   ① حقل date موجود ⇒ يُقرأ محلياً (parseDateLocal) لا UTC.
//   ② غائب وسنة/شهر موجودان ⇒ أول ذلك الشهر — أدقّ ما تسمح به البيانات، ولا
//      يُقحم افتراض «يونيو» على توزيعة معلومة الشهر.
//   ③ غائب والشهر مجهول ⇒ null (يُسقَط) — الدستور §8: لا تقدير صامت.
//   ④ تاريخ لاحق لليوم (توزيع مُعلَن لم يُصرف) ⇒ null: لم يدخل جيبك بعد،
//      وإدخاله كتدفّق موجب يضخّم العائد.
function dividendFlowDate(d, asOf) {
  const now = asOf instanceof Date ? asOf : new Date();
  let dt = null;
  if (d && d.date) dt = (typeof parseDateLocal === 'function' ? parseDateLocal(d.date) : null) || new Date(d.date);
  else if (d && d.year && d.month) dt = new Date(+d.year, (+d.month) - 1, 1);
  if (!dt || isNaN(dt)) return null;
  if (dt > now) return null;
  return dt;
}

// ── تصدير CSV ─────────────────────────────────────────────────
// headers: مصفوفة أسماء الأعمدة بالعربي
// rows:    مصفوفة مصفوفات (كل صف = مصفوفة قيم مرتبة بنفس ترتيب headers)
function exportCSV(filename, headers, rows) {
  const BOM = '﻿';   // يجعل Excel يقرأ العربية صحيحاً
  const escape = v => {
    const s = v == null ? '' : String(v);
    return (s.includes(',') || s.includes('"') || s.includes('\n'))
      ? '"' + s.replace(/"/g, '""') + '"'
      : s;
  };
  const lines = [
    headers.map(escape).join(','),
    ...rows.map(r => r.map(escape).join(','))
  ];
  const blob = new Blob([BOM + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // L-4: defer revoke so browser finishes consuming the blob URL before it's released
  setTimeout(() => URL.revokeObjectURL(url), 100);
}

// HTML-attribute-safe escape
function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ══════════════════════════════════════════════════════════════════════
// تهريب قيمة تُوضَع **داخل نصّ JavaScript داخل خاصية HTML**
//   مثال: خاصية onclick تستدعي دالةً ووسيطها نصٌّ بين علامتَي اقتباس مفردة،
//   والقيمة تُمرَّر عبر escAttrJs بدل esc.
// ----------------------------------------------------------------------
// `esc` وحدها **لا تكفي** هنا وهذا ليس تشدّداً نظرياً: هي تحوّل ' إلى
// &#39;، ومحلّل HTML يفكّ الكيان **قبل** أن يرى محرّك JavaScript النصّ —
// فتعود ' سليمةً وتُنهي النصّ وتفتح الباب لتنفيذ كود.
// العلاج: تهريب JavaScript أولاً (الشرطة المائلة العكسية، ثم '، ثم
// الأسطر الجديدة) ثم تهريب HTML فوقه. عندئذ تصير ' مسبوقةً بشرطة مائلة
// عكسية ثم &#39;، ويفكّها المحلّل إلى ' مهرَّبة — وهو التهريب الصحيح
// داخل JavaScript، فتبقى القيمة **وسيطاً نصّياً واحداً** لا كوداً.
// القاعدة: أي قيمة نصّية حرّة (بريد، اسم، رمز سهم) تُمرَّر عبر هذه لا عبر
// `esc`. والأفضل منهما معاً: خاصية data + مستمع مفوَّض، بلا نصّ JS أصلاً.
// ══════════════════════════════════════════════════════════════════════
function escAttrJs(v) {
  return esc(
    String(v == null ? '' : v)
      .split('\\').join('\\\\')
      .split("'").join("\\'")
      .split('\r').join('')
      .split('\n').join('\\n')
  );
}

// ── ID generator ─────────────────────────────────────────────
function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return 'id_' + crypto.randomUUID().replace(/-/g, '');
  return 'id_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9);
}

// ── User-scoped localStorage key ──────────────────────────────
// Call only after requireAuth() has run (sets window._currentUserId).
// Falls back to global key so reads before auth still work for non-sensitive prefs.
function userLsKey(key) {
  return window._currentUserId ? `u:${window._currentUserId}:${key}` : key;
}

// ── Confirmation dialog (mobile-safe, replaces window.confirm) ─
function confirmAsync(message) {
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px';
    overlay.innerHTML = `
      <div style="background:var(--bg-2,#1c2128);border:1px solid var(--border,#30363d);border-radius:12px;max-width:420px;width:100%;padding:24px 20px;box-shadow:0 8px 32px rgba(0,0,0,.5)">
        <p style="margin:0 0 20px;color:var(--text-1,#e6edf3);font-size:.92rem;line-height:1.6">${esc(message)}</p>
        <div style="display:flex;justify-content:flex-end;gap:10px">
          <button id="cdlg-cancel"  class="btn btn-secondary" style="min-width:80px">إلغاء</button>
          <button id="cdlg-confirm" class="btn btn-danger"    style="min-width:80px">تأكيد</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    // AUDIT-FIX 2026-08: إزالة مستمع Escape في كل مسارات الإغلاق (كان يتراكم مع كل حوار)
    function esc_key(e) { if (e.key === 'Escape') cleanup(false); }
    const cleanup = (val) => { document.removeEventListener('keydown', esc_key); overlay.remove(); resolve(val); };
    overlay.querySelector('#cdlg-confirm').onclick = () => cleanup(true);
    overlay.querySelector('#cdlg-cancel').onclick  = () => cleanup(false);
    overlay.addEventListener('click', e => { if (e.target === overlay) cleanup(false); });
    document.addEventListener('keydown', esc_key);
  });
}

// ── مزامنة إعدادات المستخدم عبر الأجهزة (user_settings table) ──
// يُخزَّن كل إعداد كـ JSON في Supabase ويُستخدم localStorage كـ cache

async function saveUserSetting(key, value) {
  try {
    const { data: { user } } = await supabaseClient.auth.getUser();
    if (!user?.id) return false;
    // نحفظ نسخة الجهاز فوراً حتى لا يضيع إدخال المالك عند ضعف الاتصال،
    // ونوسمها معلّقة حتى ينجح Supabase. القراءة تبقى remote-first.
    const cacheKey = userLsKey(key);
    try {
      localStorage.setItem(cacheKey, JSON.stringify(value));
      localStorage.setItem(`${cacheKey}__sync_pending`, new Date().toISOString());
    } catch (_) {}
    const { error } = await supabaseClient.from('user_settings').upsert(
      { user_id: user.id, key, value: JSON.stringify(value), updated_at: new Date().toISOString() },
      { onConflict: 'user_id,key' }
    );
    if (!error) {
      try { localStorage.removeItem(`${cacheKey}__sync_pending`); } catch (_) {}
      return true;
    }
    console.error('[saveUserSetting]', key, error);
    return false;
  } catch { return false; }
}

function _readUserSettingCache(key) {
  try {
    const raw = localStorage.getItem(userLsKey(key)) ?? localStorage.getItem(key);
    return raw == null ? null : JSON.parse(raw);
  } catch (_) { return null; }
}

async function loadUserSettingState(key) {
  const cached = _readUserSettingCache(key);
  try {
    // H-2: always filter by user_id so RLS misconfiguration can never return another user's setting
    const { data: { user } } = await supabaseClient.auth.getUser();
    if (!user?.id) return { value: cached, source: cached == null ? 'missing' : 'cache', stale: cached != null, error: new Error('no authenticated user') };
    const { data, error } = await supabaseClient.from('user_settings')
      .select('value,updated_at').eq('user_id', user.id).eq('key', key).maybeSingle();
    if (error) return { value: cached, source: cached == null ? 'missing' : 'cache', stale: cached != null, error };
    if (!data?.value) return { value: null, source: 'remote', stale: false, error: null };
    const value = JSON.parse(data.value);
    try {
      localStorage.setItem(userLsKey(key), JSON.stringify(value));
      localStorage.removeItem(`${userLsKey(key)}__sync_pending`);
    } catch (_) {}
    return { value, source: 'remote', stale: false, error: null, updatedAt: data.updated_at || null };
  } catch (error) {
    return { value: cached, source: cached == null ? 'missing' : 'cache', stale: cached != null, error };
  }
}

async function loadUserSetting(key) {
  return (await loadUserSettingState(key)).value;
}

// ── Error boundary موحّد لاستعلامات Supabase ─────────────────
async function supaQuery(queryFn, errorMsg = 'خطأ في تحميل البيانات') {
  try {
    const { data, error } = await queryFn();
    if (error) throw error;
    return data;
  } catch (e) {
    showToast(errorMsg, 'error');
    console.error('[supaQuery]', errorMsg, e);
    return null;
  }
}

// ── المهمة النشطة للسهم: تعريف واحد لكل الصفحات ───────────────
// تبعثر هذا الحسم سابقاً بين Targets وDashboard وDecision Engine:
// صفحة ترتب بالإنشاء، وأخرى بالتحديث، وثالثة بلا ترتيب. النتيجة
// كانت نطاقات مختلفة للرمز نفسه. هذه الدالة هي المرجع الوحيد:
//   1) updated_at الأحدث، 2) created_at، 3) id كحاسم قطعي.
// تعيد byTicker وconflicts حتى لا يختفي تكرار قائم بصمت.
function resolveActivePortfolioTasks(rows) {
  const clean = (Array.isArray(rows) ? rows : [])
    .filter(t => t && t.status !== 'cancelled' && t.status !== 'done' && String(t.ticker || '').trim())
    .map(t => ({ ...t, ticker: String(t.ticker).trim().toUpperCase() }));

  const stamp = (t, key) => {
    const ms = Date.parse(t?.[key] || '');
    return Number.isFinite(ms) ? ms : 0;
  };
  clean.sort((a, b) =>
    stamp(b, 'updated_at') - stamp(a, 'updated_at') ||
    stamp(b, 'created_at') - stamp(a, 'created_at') ||
    String(b.id || '').localeCompare(String(a.id || ''))
  );

  const byTicker = {};
  const counts = {};
  clean.forEach(t => {
    counts[t.ticker] = (counts[t.ticker] || 0) + 1;
    if (!byTicker[t.ticker]) byTicker[t.ticker] = t;
  });
  const conflicts = Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 1));
  return { byTicker, conflicts, ordered: clean };
}

function portfolioTaskZone(task) {
  const positive = value => value != null && Number.isFinite(+value) && +value > 0 ? +value : null;
  if (!task) return { entry_price: null, trim_from: null, trim_to: null, exit_price: null };
  return {
    // المهام القديمة قد تخزّن سعر التجميع في target_price.
    entry_price: positive(task.accumulate_at ?? (task.type === 'accumulation' ? task.target_price : null)),
    trim_from:   positive(task.trim_from),
    trim_to:     positive(task.trim_to),
    exit_price:  positive(task.liquidate_above),
  };
}

// Supabase-js لا يرفض Promise عند خطأ PostgREST؛ يعيد {data:null,error}.
// لذلك Promise.all/Promise.allSettled وحدهما لا يحميان من تحويل مصدر متعذر إلى [].
function requiredSupaErrors(namedResults) {
  return (namedResults || [])
    .filter(([, result]) => result?.error)
    .map(([name, result]) => ({ name, error: result.error }));
}

// ── صافي الثروة: معادلة واحدة للوحة وصفحة صافي الثروة والتقارير ──
function activeSukukTotal(sukukData) {
  return (sukukData?.opportunities || [])
    .filter(o => o.status === 'مشترك')
    .reduce((sum, o) => sum + (+o.amount || 0), 0);
}

function calculateNetWorthComponents({ holdings = [], portfolioCash = 0, sukukData = {}, realEstate = [], assets = [], liabilities = [] } = {}) {
  const activeAssets = assets.filter(a => a?.is_active !== false);
  const activeLiabilities = liabilities.filter(l => l?.is_active !== false);
  const stocks = holdings.reduce((s, h) => s + (+h.shares || 0) * (+h.current_price || 0), 0);
  const brokerCash = +portfolioCash || 0;
  const sukuk = activeSukukTotal(sukukData);
  const realEstateValue = realEstate
    .filter(r => r?.is_active !== false && r?.status !== 'sold')
    .reduce((s, r) => s + (+r.current_value || 0), 0);
  const manualSukuk = activeAssets.filter(a => a.category === 'sukuk').reduce((s, a) => s + (+a.value || 0), 0);
  const dedupSukuk = sukuk > 0 && manualSukuk > 0;
  const otherAssets = activeAssets.reduce((s, a) =>
    s + (dedupSukuk && a.category === 'sukuk' ? 0 : (+a.value || 0)), 0);
  const totalLiabilities = activeLiabilities.reduce((s, l) => s + (+l.value || 0), 0);
  const totalAssets = stocks + brokerCash + sukuk + realEstateValue + otherAssets;
  return {
    stocks, brokerCash, sukuk, realEstate: realEstateValue, otherAssets,
    totalAssets, totalLiabilities, netWorth: totalAssets - totalLiabilities,
    dedupSukuk, excludedManualSukuk: dedupSukuk ? manualSukuk : 0,
  };
}

// ── Shared localStorage key constants (TD-3) ──────────────────
// Centralised here so every page uses the same string — no risk of drift.
const RET_GOAL_LS_KEY    = 'retirement_goal_v1';
const SUKUK_PLANNER_KEY  = 'sukuk_planner_v1';

// ── XIRR — معدل العائد الداخلي السنوي المعدَّل بالزمن ────────
// Input: مصفوفة { date: Date, amount: number }
// الشراء = سالب، البيع/التوزيع/القيمة الحالية = موجب
// Output: النسبة المئوية السنوية، أو null إذا تعذّر الحساب
function computeXIRR(flows) {
  if (!flows || flows.length < 2) return null;
  // Guard: all entries must have a valid Date
  if (flows.some(c => !(c.date instanceof Date) || isNaN(c.date.getTime()))) return null;
  const cf = flows.slice().sort((a, b) => a.date - b.date);
  const t0    = cf[0].date;
  const years = cf.map(c => (c.date - t0) / (365 * 86400000));
  const amts  = cf.map(c => c.amount);
  if (!amts.some(a => a > 0) || !amts.some(a => a < 0)) return null;
  // AUDIT-FIX: guard against all-zero amounts which would make flowScale=0 and cause
  // REL_TOL=0, meaning any NPV passes the convergence check and returns a spurious rate.
  const totalAbsFlow = amts.reduce((s, a) => s + Math.abs(a), 0);
  if (totalAbsFlow < 1e-9) return null;

  // H-3: relative tolerance — 0.01% of total absolute flow magnitude
  const flowScale = amts.reduce((s, a) => s + Math.abs(a), 0) || 1;
  const REL_TOL   = flowScale * 1e-4;

  const npv  = r => amts.reduce((s, a, i) => s + a / Math.pow(1 + r, years[i]), 0);
  const dNpv = r => amts.reduce((s, a, i) => s - years[i] * a / Math.pow(1 + r, years[i] + 1), 0);

  // Newton-Raphson
  let r = 0.1;
  for (let i = 0; i < 100; i++) {
    const f = npv(r), d = dNpv(r);
    if (!isFinite(f) || !isFinite(d) || d === 0) break;
    const r2 = r - f / d;
    if (!isFinite(r2)) break;
    if (Math.abs(r2 - r) < 1e-7) { r = r2; break; }
    r = r2;
    if (r <= -0.9999) r = -0.9999;
  }
  // fallback: بحث ثنائي
  if (!isFinite(r) || Math.abs(npv(r)) > REL_TOL) {
    let lo = -0.9999, hi = 10;
    if (npv(lo) * npv(hi) > 0) return null;
    for (let i = 0; i < 200; i++) {
      const mid = (lo + hi) / 2;
      const fm  = npv(mid);
      if (Math.abs(fm) < REL_TOL) { r = mid; break; }
      if (npv(lo) * fm < 0) hi = mid; else lo = mid;
      r = mid;
    }
  }
  if (!isFinite(r) || r <= -0.9999 || r > 100) return null;
  // تحقق أخير: النتيجة يجب أن تقرّب NPV من الصفر بالنسبة لحجم التدفقات
  if (Math.abs(npv(r)) > REL_TOL) return null;
  return r * 100;
}

// ── UI helpers ────────────────────────────────────────────────
// مدّة بقاء الإشعار — بطلب المالك 2026-08-24: «يظهر وبعد 15 ثانية يختفي».
// ⚠️ مرتبط بـ`animation: toast-shrink 15s` في css/style.css — يُغيَّران معاً.
const TOAST_MS = 15000;

function showToast(msg, type = 'info') {
  // أنشئ الحاوية إن لم تكن موجودة
  let stack = document.getElementById('toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.id = 'toast-stack';
    document.body.appendChild(stack);
  }

  // أنشئ عنصر الإشعار
  const item = document.createElement('div');
  item.className = `toast-item ${type}`;
  // H-1: build toast DOM safely — never inject msg as innerHTML to prevent XSS
  item.innerHTML = `
    <div class="toast-body">
      <span class="toast-msg"></span>
      <button class="toast-close" title="إغلاق">✕</button>
    </div>
    <div class="toast-timer"></div>
  `;
  item.querySelector('.toast-msg').textContent = msg;

  // ── دالة مساعدة: ابدأ العداد التلقائي ──
  function startTimer(delay) {
    clearTimeout(item._timer);
    item._timer = setTimeout(() => dismissToast(item), delay);
  }

  // ── المرور بالفأرة يوقف العدّاد، والمغادرة تستأنفه من جديد ──
  // (الاستئناف بالمدّة الكاملة مقصود: من عاد بعينه إلى الإشعار يريد قراءته.)
  item.addEventListener('mouseenter', () => { clearTimeout(item._timer); });
  item.addEventListener('mouseleave', () => {
    if (!item.classList.contains('expanded')) startTimer(TOAST_MS);
  });

  // ── النقر يُثبّت الإشعار (يوقف العدّاد) ونقرة ثانية تستأنفه ──
  // المهمّ على الجوّال حيث لا وجود لمرور الفأرة: رسالةٌ طويلة تحتاج وقتاً
  // أطول من 15 ثانية تُثبَّت بلمسة بدل أن تختفي وسط القراءة.
  item.addEventListener('click', (e) => {
    if (e.target.classList.contains('toast-close')) return;
    if (item.classList.toggle('expanded')) clearTimeout(item._timer);
    else startTimer(TOAST_MS);
  });

  // زر الإغلاق
  item.querySelector('.toast-close').addEventListener('click', (e) => {
    e.stopPropagation();
    dismissToast(item);
  });

  stack.appendChild(item);

  // ── الظهور: rAF للحركة السلسة، و setTimeout حارساً ──
  // rAF لا تُنفَّذ في مستند مخفيّ (تبويب في الخلفية)، فكان الإشعار يبقى
  // شفافاً ثم يُحذف بعد 15 ثانية بلا أن يراه أحد. setTimeout تُنفَّذ في
  // المخفيّ (مُقيَّدة لا مُعطَّلة)، فتضمن الظهور ولو بلا حركة.
  const show = () => item.classList.add('visible');
  requestAnimationFrame(() => requestAnimationFrame(show));
  setTimeout(show, 60);

  // اختفاء تلقائي بعد TOAST_MS — نفس المدّة التي يعدّها شريط CSS بالضبط.
  // ⚠️ الرقمان مرتبطان: تغييرُ أحدهما بلا الآخر يجعل الشريط يفرغ والإشعار
  // باقياً، أو الإشعار يختفي والشريط في منتصفه.
  startTimer(TOAST_MS);
}

function dismissToast(item) {
  clearTimeout(item._timer);
  item.classList.add('hiding');
  setTimeout(() => item.remove(), 350);
}

function setActiveNav(linkId) {
  document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
  const el = document.getElementById(linkId);
  if (el) el.classList.add('active');
  initNavGroups();
}

// ── Collapsible nav groups ────────────────────────────────────
function toggleNavGroup(id) {
  const body = document.getElementById(id);
  const btn  = body && body.previousElementSibling;
  if (!body) return;
  const isOpen = body.classList.toggle('open');
  if (btn) btn.classList.toggle('open', isOpen);
  try {
    const state = JSON.parse(localStorage.getItem('nav_groups_v1') || '{}');
    state[id] = isOpen;
    localStorage.setItem('nav_groups_v1', JSON.stringify(state));
  } catch(e) {}
}

function initNavGroups() {
  const GROUPS = ['grp-portfolio', 'grp-finance', 'grp-other', 'grp-life', 'grp-learn'];
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('nav_groups_v1') || '{}'); } catch(e) {}

  GROUPS.forEach(id => {
    const body = document.getElementById(id);
    const btn  = body && body.previousElementSibling;
    if (!body) return;
    const hasActive = body.querySelector('.nav-link.active');
    // Auto-open group containing active page; otherwise use saved state (default open)
    const shouldOpen = hasActive || (saved[id] !== false);
    body.classList.toggle('open', !!shouldOpen);
    if (btn) btn.classList.toggle('open', !!shouldOpen);
  });
}

// ── Finance ───────────────────────────────────────────────────
// C-1: commission rate as a named constant — verify against your broker agreement.
// Common Tadawul rates: Aljazira/SNB = 0.15% (0.0015), Mubasher/Albilad = 0.25% (0.0025).
const COMMISSION_RATE = 0.0015; // 1.5‰ — update if your broker charges differently
const VAT_RATE        = 0.15;   // ضريبة القيمة المضافة على العمولة (م.2 و10)

// ══════════════════════════════════════════════════════════════════════
// لا سقف للعمولة — بقرار المالك (2026-08-26)
// ----------------------------------------------------------------------
// كان السقف 100 ر.س، وهو يقيّد العمولة فوق 66,667 ر.س للعملية الواحدة.
// قرار المالك: «العمولة بلا حد — بكرا تكون المحفظة مليونية وممكن العمولة
// تتجاوز الـ100 بالراحة». وهو الجدول القياسي في تداول أصلاً (نسبة بلا
// حدّ أقصى)، والسقف كان يُنقص العمولة فيُنقص متوسط التكلفة **دائماً** —
// أي في اتجاه إظهار ربح أكبر — ومنه التعادل الحقيقي الذي تقوم عليه م.45.
//
// ⚠️ أثر رجعي: **لا يوجد**. `calcCommission` تملأ حقول النموذج وقت الإدخال
// فقط، والمخزَّن هو `total` وكل الحسابات تقرؤه. فالمعاملات القائمة لا
// تتغيّر؛ التغيير يسري على الجديد وعلى أي معاملة تُفتح للتعديل.
//
// الحدّ الأدنى: `0` أي بلا حدّ. أكثر عقود الوساطة تفرض حداً أدنى للعملية،
// فإن كان في عقدك فاضبطه هنا — تركه صفراً يُنقص تكلفة العمليات الصغيرة.
// ══════════════════════════════════════════════════════════════════════
const COMMISSION_CAP = Infinity; // ر.س — بلا سقف (الجدول القياسي)
const COMMISSION_MIN = 0;        // ر.س — الحد الأدنى للعملية (0 ⇒ بلا حدّ)

function calcCommission(shares, price) {
  // نضرب بـ 10000 ونقسم لاحقاً لتجنب أخطاء الفاصلة العائمة في العمليات الحسابية
  const cap10k     = (COMMISSION_CAP > 0 && isFinite(COMMISSION_CAP)) ? COMMISSION_CAP * 10000 : Infinity;
  const min10k     = (COMMISSION_MIN > 0) ? COMMISSION_MIN * 10000 : 0;
  const tv10k      = Math.round(parseFloat(shares) * parseFloat(price) * 10000);
  const comm10k    = Math.min(Math.max(Math.round(tv10k * COMMISSION_RATE), min10k), cap10k);
  const vat10k     = Math.round(comm10k * VAT_RATE);
  const tradeValue = tv10k   / 10000;
  const commission = comm10k / 10000;
  const vat        = vat10k  / 10000;
  return {
    tradeValue,
    commission: +commission.toFixed(4),
    vat:        +vat.toFixed(4),
    totalBuy:   +((tv10k + comm10k + vat10k) / 10000).toFixed(4),
    totalSell:  +((tv10k - comm10k - vat10k) / 10000).toFixed(4)
  };
}

// ── Shared "explain this card" modal (ⓘ) ──────────────────────
// يُستخدم في كل الصفحات (عدا لوحة التحكم التي لها نسخة خاصة بأرقام حيّة).
// الصفحة تُعرّف window.CARD_INFO = { key: { title, body } } وتضع أزرار:
//   <button class="info-btn" type="button" onclick="showCardInfo('key')">ⓘ</button>
// body يمكن أن يكون نصاً أو دالة تُعيد نصاً (لحساب أرقام عند الفتح).
window.openInfoModal = function(title, bodyHtml) {
  let ov = document.getElementById('tharwa-info-modal');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'tharwa-info-modal';
    ov.className = 'modal-overlay';
    ov.style.display = 'none';
    ov.innerHTML =
      '<div class="modal" style="max-width:480px">' +
        '<div class="modal-header">' +
          '<span class="modal-title" id="tharwa-info-title">—</span>' +
          '<button class="modal-close" type="button" aria-label="إغلاق">✕</button>' +
        '</div>' +
        '<div id="tharwa-info-body" style="padding:4px 0 8px;line-height:1.8;font-size:0.92rem"></div>' +
      '</div>';
    document.body.appendChild(ov);
    const close = () => { ov.style.display = 'none'; };
    ov.addEventListener('click', e => { if (e.target === ov) close(); });
    ov.querySelector('.modal-close').addEventListener('click', close);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  }
  ov.querySelector('#tharwa-info-title').textContent = title;
  ov.querySelector('#tharwa-info-body').innerHTML = bodyHtml;
  ov.style.display = 'flex';
};

// نسخة مشتركة — تقرأ من window.CARD_INFO. لوحة التحكم تُعرّف نسختها الخاصة
// (function declaration في dashboard.js تُحمَّل لاحقاً وتتجاوز هذه على صفحتها فقط).
window.showCardInfo = function(key) {
  const c = (window.CARD_INFO || {})[key];
  if (!c) return;
  const body = typeof c.body === 'function' ? c.body() : c.body;
  openInfoModal(c.title, body);
};

// ══════════════════════════════════════════════════════════════
// شارة نضج البيانات — هل المؤشر كافٍ للحكم على المحفظة أم مبكّر؟
// ──────────────────────────────────────────────────────────────
// الهدف: تنبيه لطيف بأن الرقم *صحيح* لكن المحفظة حديثة أو البيانات
// قليلة، فالمؤشر لا يكفي للحكم بعد. لا نزعج عند الكفاية (لا شارة).
//
//   'reliable' → لا شارة (كافٍ للحكم)
//   'early'    → 🌱 مبكّر (البيانات صحيحة لكن المحفظة حديثة)
//   'sparse'   → ⏳ تقريبي (نقاط بيانات قليلة)
//   'na'       → ⚪ غير متوفر (لا بيانات للحساب أصلاً)
//
// الاستخدام: ضع الناتج بجانب عنوان الكرت أو الرقم:
//   el.innerHTML = 'XIRR ' + maturityBadge('early', 'المحفظة أقل من سنة…');
// ──────────────────────────────────────────────────────────────
window.MATURITY_META = {
  early:  { icon: '🌱', label: 'مبكّر',      color: '#f0b429' },
  sparse: { icon: '⏳', label: 'تقريبي',     color: '#3b82f6' },
  na:     { icon: '⚪', label: 'غير متوفر',  color: '#8b949e' },
};

function maturityBadge(level, reason) {
  if (!level || level === 'reliable') return '';
  const m = window.MATURITY_META[level] || window.MATURITY_META.na;
  const safe = String(reason || '').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  // نضيف زر تلميح قابل للنقر (للموبايل) عبر showMaturityInfo، ونص title (للماوس).
  return `<span class="maturity-badge" role="button" tabindex="0"
    title="ℹ️ ${safe}"
    onclick="showMaturityInfo('${level}', this)"
    data-reason="${safe}"
    style="cursor:help">${m.icon}</span>`;
}

// نافذة تشرح معنى الشارة عند نقرها (مفيدة على الجوال حيث لا يوجد hover)
window.showMaturityInfo = function(level, el) {
  const m = window.MATURITY_META[level] || window.MATURITY_META.na;
  const reason = el?.getAttribute('data-reason') || '';
  if (typeof openInfoModal === 'function') {
    openInfoModal(`${m.icon} مؤشر ${m.label}`,
      `<p style="line-height:1.9">${reason}</p>` +
      `<p class="info-note" style="margin-top:8px;font-size:.85rem;color:var(--text-muted)">` +
      `الرقم المعروض <b>صحيح</b> ومبني على بياناتك الفعلية — الشارة تعني فقط أنه ` +
      `<b>غير كافٍ للحكم النهائي على المحفظة بعد</b>. كلما طال عمر المحفظة وزادت البيانات، ` +
      `تختفي الشارة ويصبح المؤشر موثوقاً.</p>`);
  }
};

// عمر المحفظة بالأشهر من أقدم تاريخ (معاملة/تدفق). يقبل نصوص YYYY-MM-DD أو Date.
function portfolioAgeMonths(firstDate) {
  if (!firstDate) return 0;
  const d = (firstDate instanceof Date) ? firstDate
    : (typeof parseDateLocal === 'function' ? parseDateLocal(firstDate) : new Date(firstDate));
  if (!d || isNaN(d)) return 0;
  return Math.max(0, (Date.now() - d.getTime()) / (30.44 * 86400000));
}

// تقييم نضج مؤشر حسب نوعه وسياق المحفظة.
// kind: 'return' | 'risk' | 'divYield' | 'divGrowth' | 'breakeven' | 'diversification' | 'income'
// ctx : { ageMonths, snapshots, divYears, divCount, stockCount }
// يُرجع { level, reason }.
function assessMetricMaturity(kind, ctx) {
  const c = ctx || {};
  const age = +c.ageMonths || 0;
  const snaps = +c.snapshots || 0;
  const divYears = +c.divYears || 0;
  const divCount = +c.divCount || 0;
  const stocks = +c.stockCount || 0;
  const R = (level, reason) => ({ level, reason });

  switch (kind) {
    case 'return': // XIRR / TWR / عائد سنوي
      if (age < 6)  return R('early',  'محفظتك أقل من 6 أشهر. العائد السنوي هنا مُستنتَج من فترة قصيرة جداً، فيتضخّم أو ينهار مع أي حركة سعر. يحتاج ≥ 12 شهراً ليصبح ذا معنى.');
      if (age < 12) return R('early',  'محفظتك أقل من سنة. العائد السنوي مؤشر أوّلي فقط — يستقر عادةً بعد 12–24 شهراً من التداول.');
      if (age < 24) return R('sparse', 'محفظتك أقل من سنتين. العائد أفضل الآن لكنه ما زال متأثراً بأداء السنة الأولى بشكل كبير.');
      return R('reliable');
    case 'risk': // Sharpe / Sortino / تذبذب / أقصى تراجع
      // ⚠️ العتبات مُعايَرة على **فترات العائد** لا اللقطات الخام، ومصدرها
      // أن التقلّب في تاسي عنقودي: عيّنةٌ قصيرة قد تقع كلها داخل عنقود واحد
      // فتقيس هدوءه أو اضطرابه لا تقلّب المحفظة (AL-Besher 2026 · Habibou 2015).
      // الخطأ المعياري النسبي للتقلّب ≈ 1÷√(2(n−1)):
      //   12 ⇒ ±21%   ·   30 ⇒ ±13%   ·   60 ⇒ ±9%
      // فـ60 هي عتبة الاستقرار، و12 هو الحدّ الذي دونه لا يُعرض رقم أصلاً.
      if (snaps < 12) return R('na',     `تحتاج ≥ 12 فترة عائد (لديك ${snaps}). دون ذلك يقيس الرقم عنقود تقلّب واحداً لا تقلّب محفظتك.`);
      if (snaps < 30) return R('early',  `لديك ${snaps} فترة عائد. دقّة تقدير التقلّب ±${Math.round(100 / Math.sqrt(2 * (snaps - 1)))}% — المقاييس أوّلية وتستقرّ عند 60 فترة.`);
      if (snaps < 60) return R('sparse', `لديك ${snaps} فترة عائد. دقّة التقدير ±${Math.round(100 / Math.sqrt(2 * (snaps - 1)))}% — تتحسّن حتى 60 فترة، وعندها يُعدّ التقدير مستقرّاً.`);
      return R('reliable');
    case 'divYield': // Forward / YOC / العائد التوزيعي
      if (divCount < 1) return R('na',    'لا توجد توزيعات مسجّلة بعد — العائد التوزيعي غير قابل للحساب حتى تستلم أول توزيعة وتسجّلها.');
      if (divYears < 1) return R('early', 'لم تكتمل دورة توزيع سنوية كاملة بعد. العائد المتوقّع مبني على توزيعات جزئية، فقد يكون أعلى أو أقل من الواقع السنوي.');
      return R('reliable');
    case 'divGrowth': // نمو التوزيعات CAGR
      if (divYears < 2) return R('early',  'قياس نمو التوزيعات يحتاج سنتين تقويميتين مكتملتين على الأقل. لديك أقل من ذلك، فالنمو غير قابل للقياس بعد.');
      if (divYears < 3) return R('sparse', 'سنتان فقط من التوزيعات — معدّل النمو مؤشر أوّلي، سنة واحدة استثنائية قد تضخّمه.');
      return R('reliable');
    case 'breakeven': // استرداد رأس المال / نقطة التعادل
      if (age < 12) return R('early', 'محفظتك أقل من سنة. من الطبيعي أن تكون نسبة الاسترداد منخفضة في مرحلة البناء — هذا لا يدل على ضعف، بل على أن الوقت لم يكفِ للنمو والتوزيعات بعد.');
      return R('reliable');
    case 'diversification': // HHI / العدد الفعّال
      if (stocks < 3) return R('early', `لديك ${stocks} سهم فقط. مقياس التنويع يصف وضعك الحالي بدقة، لكن المحفظة ما زالت في طور التكوين — الحكم على جودة التنويع يحتاج بناءً أوسع.`);
      return R('reliable');
    case 'income': // تغطية الدخل الشهري / FIRE
      if (age < 12) return R('early', 'في مرحلة بناء المحفظة، تغطية الدخل تكون منخفضة بطبيعتها. الحكم على مسارك نحو الدخل المستهدف يحتاج سنة على الأقل من التداول والتوزيعات.');
      return R('reliable');
    default:
      return R('reliable');
  }
}

// ── Chart defaults ────────────────────────────────────────────
function chartDefaults() {
  const light = document.body.classList.contains('light-mode');
  const textColor     = light ? '#52606d' : '#8b949e';
  const tooltipBg     = light ? '#eaecf1' : '#1c2128';
  const tooltipTitle  = light ? '#1a1d24' : '#e6edf3';
  const tooltipBorder = light ? '#bcc2cc' : '#30363d';
  const gridColor     = light ? 'rgba(0,0,0,0.09)' : 'rgba(48,54,61,0.6)';
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { labels: { color: textColor, font: { family: 'Tajawal', size: 12 }, padding: 14, usePointStyle: true } },
      tooltip: {
        backgroundColor: tooltipBg, titleColor: tooltipTitle, bodyColor: textColor,
        borderColor: tooltipBorder, borderWidth: 1, padding: 10,
        titleFont: { family: 'Tajawal' }, bodyFont: { family: 'Tajawal' }
      }
    },
    scales: {
      x: { ticks: { color: textColor, font: { family: 'Tajawal' } }, grid: { color: gridColor } },
      y: { ticks: { color: textColor, font: { family: 'Tajawal' } }, grid: { color: gridColor } }
    }
  };
}

// ── Theme & Font Zoom ─────────────────────────────────────────
(function initThemeAndZoom() {
  // Theme
  const savedTheme = localStorage.getItem('tharwa-theme') || 'dark';
  // يُوضع على html أيضاً — انظر التعليق في toggleTheme
  if (savedTheme === 'light') {
    document.documentElement.classList.add('light-mode');
    document.body.classList.add('light-mode');
  }

  // Font zoom (base 15px, steps of 1px, range 11-21)
  const ZOOM_MIN = 11, ZOOM_MAX = 21, ZOOM_DEF = 15;
  let zoomPx = parseInt(localStorage.getItem('tharwa-zoom') || ZOOM_DEF);
  if (isNaN(zoomPx)) zoomPx = ZOOM_DEF; // AUDIT-FIX: قيمة فاسدة كانت تكتب fontSize="NaNpx"
  if (zoomPx < ZOOM_MIN) zoomPx = ZOOM_MIN;
  if (zoomPx > ZOOM_MAX) zoomPx = ZOOM_MAX;
  document.documentElement.style.fontSize = zoomPx + 'px';

  function applyZoom(px) {
    zoomPx = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, px));
    document.documentElement.style.fontSize = zoomPx + 'px';
    localStorage.setItem('tharwa-zoom', zoomPx);
    const lbl = document.querySelector('.zoom-label');
    if (lbl) lbl.textContent = Math.round(zoomPx / ZOOM_DEF * 100) + '%';
  }

  window.zoomIn  = () => applyZoom(zoomPx + 1);
  window.zoomOut = () => applyZoom(zoomPx - 1);
  window.getZoomPct = () => Math.round(zoomPx / ZOOM_DEF * 100);

  // Inject widget after DOM ready
  document.addEventListener('DOMContentLoaded', () => {
    // Only inject on pages with sidebar (not login/maintenance)
    if (!document.querySelector('.sidebar')) return;
    const w = document.createElement('div');
    w.className = 'font-zoom-widget';
    w.innerHTML = `
      <button onclick="zoomOut()" title="تصغير الخط">A−</button>
      <span class="zoom-label">${window.getZoomPct()}%</span>
      <button onclick="zoomIn()" title="تكبير الخط">A+</button>`;
    document.body.appendChild(w);
  });
})();

// ── Notes Popup (shared — used by salary, life-goals, inventory, school) ─────
window.showNotePopup = function(btnEl) {
  const existing = document.getElementById('note-popup');
  if (existing) {
    if (existing._srcBtn === btnEl) { existing.remove(); return; }
    existing.remove();
  }
  // Decode stored HTML entities back to plain text, then render safely via DOM
  const raw = btnEl.dataset.note || '';
  const txt = raw
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

  const popup = document.createElement('div');
  popup.id = 'note-popup';
  popup._srcBtn = btnEl;

  const header = document.createElement('div');
  header.className = 'note-popup-header';
  const headerTitle = document.createElement('span');
  headerTitle.textContent = '📝 ملاحظة';
  const closeBtn = document.createElement('button');
  closeBtn.className = 'note-popup-close';
  closeBtn.textContent = '✕';
  closeBtn.onclick = () => popup.remove();
  header.appendChild(headerTitle);
  header.appendChild(closeBtn);

  const body = document.createElement('div');
  body.className = 'note-popup-body';
  // Render plain text with line breaks — no innerHTML, no XSS
  txt.split('\n').forEach((line, i) => {
    if (i > 0) body.appendChild(document.createElement('br'));
    body.appendChild(document.createTextNode(line));
  });

  popup.appendChild(header);
  popup.appendChild(body);
  document.body.appendChild(popup);
  const rect = btnEl.getBoundingClientRect();
  const sY = window.scrollY || 0, sX = window.scrollX || 0;
  let top  = rect.bottom + sY + 6;
  let left = rect.left  + sX - 180;
  if (left < 8) left = 8;
  if (left + 300 > window.innerWidth - 8) left = window.innerWidth - 308;
  popup.style.top = top + 'px'; popup.style.left = left + 'px';
  setTimeout(() => {
    document.addEventListener('click', function outside(e) {
      if (!popup.contains(e.target) && e.target !== btnEl) {
        popup.remove(); document.removeEventListener('click', outside);
      }
    });
  }, 0);
};

// AUDIT-FIX 2026-08: الصنف يوضع على <html> أيضاً لا على <body> وحده.
// السبب: خلفية الصفحة مرسومة على html، ورموز الثيم كانت مُعرَّفة على body —
// ومتغيّرات CSS تنزل من الأب للابن ولا تصعد، فيبقى html داكناً في الوضع
// الفاتح بينما البطاقات تبيضّ ⇒ «صفحة سوداء وبوكسات بيضاء».
window.toggleTheme = function(isLight) {
  const el = [document.documentElement, document.body];
  if (isLight) {
    el.forEach(e => e.classList.add('light-mode'));
    localStorage.setItem('tharwa-theme', 'light');
  } else {
    el.forEach(e => e.classList.remove('light-mode'));
    localStorage.setItem('tharwa-theme', 'dark');
  }
};

// ══════════════════════════════════════════════════════════════
// Mobile Navigation Drawer
// يُحقن المكوّنان (topbar + overlay) في DOM عند التحميل
// لا يحتاج تعديل HTML في أي صفحة
// ══════════════════════════════════════════════════════════════
(function setupMobileNav() {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', _initMobileNav);
  } else {
    _initMobileNav();
  }
})();

function _initMobileNav() {
  // inject only once
  if (document.getElementById('mobile-topbar')) return;

  // ── اسم الصفحة الحالية من العنصر النشط ────────────────────
  const activeLink = document.querySelector('.nav-link.active');
  const pageName   = activeLink
    ? (activeLink.querySelector('span:not(.icon)')?.textContent?.trim() || '')
    : document.title.split('-')[0].trim();

  // ── Top bar ────────────────────────────────────────────────
  const topbar = document.createElement('div');
  topbar.id = 'mobile-topbar';
  topbar.innerHTML = `
    <div class="mobile-topbar-brand">
      <img src="apple-touch-icon.png" alt="ثروة">
      <span>ثروة</span>
      ${pageName ? `<span class="mobile-topbar-page">/ ${pageName}</span>` : ''}
    </div>
    <button class="hamburger-btn" id="hamburger-btn" aria-label="القائمة" onclick="toggleMobileNav()">
      <span></span><span></span><span></span>
    </button>`;
  document.body.prepend(topbar);

  // ── Overlay ─────────────────────────────────────────────────
  const overlay = document.createElement('div');
  overlay.id = 'mobile-overlay';
  overlay.addEventListener('click', closeMobileNav);
  document.body.appendChild(overlay);

  // ── Close drawer on any nav-link click ──────────────────────
  document.querySelectorAll('.nav-link').forEach(link => {
    link.addEventListener('click', () => closeMobileNav());
  });

  // ── Close drawer on Escape key ──────────────────────────────
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeMobileNav();
  });

  // ── Update page name after setActiveNav() runs ───────────────
  // setActiveNav تُستدعى في init() كل صفحة — ننتظر قليلاً
  setTimeout(() => {
    const active = document.querySelector('.nav-link.active');
    const pageEl = document.querySelector('.mobile-topbar-page');
    if (active && pageEl) {
      const nm = active.querySelector('span:not(.icon)')?.textContent?.trim();
      if (nm) pageEl.textContent = '/ ' + nm;
    }
  }, 400);

  // ── Swipe-to-close (touch gesture) ──────────────────────────
  let touchStartX = 0;
  const sidebar = document.querySelector('.sidebar');
  if (sidebar) {
    sidebar.addEventListener('touchstart', e => {
      touchStartX = e.touches[0].clientX;
    }, { passive: true });
    sidebar.addEventListener('touchend', e => {
      const dx = touchStartX - e.changedTouches[0].clientX;
      if (dx > 60) closeMobileNav(); // swipe left → close
    }, { passive: true });
  }
}

window.toggleMobileNav = function() {
  const sidebar = document.querySelector('.sidebar');
  const overlay = document.getElementById('mobile-overlay');
  const btn     = document.getElementById('hamburger-btn');
  if (!sidebar) return;
  const isOpen = sidebar.classList.toggle('mobile-open');
  overlay?.classList.toggle('active', isOpen);
  btn?.classList.toggle('open', isOpen);
  // منع scroll الصفحة الخلفية عند فتح الدراور
  document.body.style.overflow = isOpen ? 'hidden' : '';
};

window.closeMobileNav = function() {
  const sidebar = document.querySelector('.sidebar');
  const overlay = document.getElementById('mobile-overlay');
  const btn     = document.getElementById('hamburger-btn');
  sidebar?.classList.remove('mobile-open');
  overlay?.classList.remove('active');
  btn?.classList.remove('open');
  document.body.style.overflow = '';
};

// ── Inline Editing ────────────────────────────────────────────
// Allowlist: only these table→field combinations may be written via inline edit.
// Prevents a user manipulating data-* attributes to update arbitrary rows/fields.
const INLINE_EDIT_ALLOWLIST = {
  transactions:     new Set(['date','ticker','name','type','shares','price','notes']),
  // AUDIT-FIX (2026-08-21): أُزيل target_weight — مصدر الحقيقة لهدف الوزن هو
  // stock_targets.target_pct (تقرؤه صفحة الأهداف ومحرّك القرار)، وholdings.target_weight
  // نسخة عرض تُداس عند كل تحميل. تحريره سطرياً كان يعطي إحساساً كاذباً بالحفظ.
  holdings:         new Set(['ticker','name','sector','shares','avg_price','current_price','notes','price_manual']),
  // AUDIT-FIX 2026-08: الأسماء تطابق أعمدة الصفحة الفعلية (كانت rent_amount/purchase_price/address وهمية)
  real_estate:      new Set(['current_value','status','name','type','purchase_value','monthly_rental','purchase_date']),
  dividends:        new Set(['amount','date','year','month','ticker','name','notes']),
  cashflow_entries: new Set(['amount','date','type','notes','description']),
  stock_targets:    new Set(['target_pct','notes']),
  sector_targets:   new Set(['target_pct']),
  life_goals:       new Set(['title','target_amount','saved_amount','target_date','notes','status','priority']),
  salary_entries:   new Set(['amount','date','notes','type','description']),
  inventory_items:  new Set(['name','value','notes','category','status','purchase_date','purchase_price']),
  tasks:            new Set(['title','status','priority','notes','due_date','description']),
  review_logs:      new Set(['notes','rating','date']),
  watchlist:        new Set(['ticker','name','target_price','notes','sector']),
  // AUDIT-FIX 2026-08: جداول صافي الثروة كانت غائبة فيظهر «حقل غير مصرح به» لكل نقرة
  nw_assets:            new Set(['name','value']),
  nw_liabilities:       new Set(['name','value']),
  net_worth_snapshots:  new Set(['date','total_value','notes']),
};

// AUDIT-FIX 2026-08: حقول مالية يُرفض فيها الصفر والسالب (كان -100 سهم يحذف الحيازة)
const INLINE_POSITIVE_FIELDS = new Set([
  'shares','amount','avg_price','current_price','purchase_value',
  'current_value','total_value','purchase_price','target_amount',
]);
// حقول تقبل الصفر لكن ليس السالب (سعر المنحة 0 مشروع، إيجار 0 مشروع)
const INLINE_NONNEG_FIELDS = new Set([
  'price','monthly_rental','value','saved_amount','target_pct',
  'target_price',
]);

function enableInlineEditing(tbody, postSaveFn) {
  if (tbody._ieEnabled) return;
  tbody._ieEnabled = true;

  tbody.addEventListener('click', async (e) => {
    if (tbody._ieBusy) return;
    const td = e.target.closest('td.editable');
    if (!td || td.querySelector('.inline-input')) return;

    tbody._ieBusy = true;
    const { table, id, field, type } = td.dataset;
    await _doInlineEdit(td, tbody, { table, id, field, type, raw: td.dataset.raw, selectKey: td.dataset.select }, postSaveFn);
  });
}

async function _doInlineEdit(td, tbody, { table, id, field, type, raw, selectKey }, postSaveFn) {
  // Security: reject unknown table or field to prevent DOM-attribute manipulation attacks
  if (!INLINE_EDIT_ALLOWLIST[table] || !INLINE_EDIT_ALLOWLIST[table].has(field)) {
    showToast('حقل غير مصرح به', 'error');
    tbody._ieBusy = false;
    return;
  }
  const origHTML = td.innerHTML;
  const opts = selectKey ? INLINE_OPTS[selectKey] : null;
  let el;

  if (opts) {
    el = document.createElement('select');
    el.className = 'inline-input';
    opts.forEach(o => {
      const op = document.createElement('option');
      op.value = o.v; op.textContent = o.l;
      if (String(o.v) === String(raw)) op.selected = true;
      el.appendChild(op);
    });
  } else {
    el = document.createElement('input');
    el.className = 'inline-input';
    el.type  = type === 'number' ? 'number' : (type === 'date' ? 'date' : 'text');
    el.value = raw == null ? '' : raw;
    if (type === 'number') el.step = 'any';
  }

  td.innerHTML = '';
  td.appendChild(el);
  el.focus();
  if (el.type === 'text') el.select?.();

  let done = false;

  async function commit() {
    if (done) return;
    done = true;
    const newVal = el.value;

    if (String(newVal) === String(raw ?? '')) {
      td.innerHTML = origHTML;
      tbody._ieBusy = false;
      return;
    }

    // H-7: reject empty/NaN for numeric fields instead of silently writing 0
    let updateVal;
    if (type === 'number') {
      const n = parseFloat(newVal);
      if (isNaN(n)) {
        showToast('قيمة غير صالحة — أدخل رقماً', 'error');
        td.innerHTML = origHTML;
        tbody._ieBusy = false;
        return;
      }
      // AUDIT-FIX 2026-08: منع القيم السالبة/الصفرية للحقول المالية
      if (INLINE_POSITIVE_FIELDS.has(field) && n <= 0) {
        showToast('القيمة يجب أن تكون أكبر من صفر', 'error');
        td.innerHTML = origHTML;
        tbody._ieBusy = false;
        return;
      }
      if (INLINE_NONNEG_FIELDS.has(field) && n < 0) {
        showToast('القيمة لا يمكن أن تكون سالبة', 'error');
        td.innerHTML = origHTML;
        tbody._ieBusy = false;
        return;
      }
      updateVal = n;
    } else {
      updateVal = newVal;
    }
    td.innerHTML = '<span class="text-muted small">يتم الحفظ…</span>';

    const { error } = await supabaseClient.from(table).update({ [field]: updateVal })
      .eq('id', id).eq('user_id', window._currentUserId);
    tbody._ieBusy = false;

    if (error) {
      showToast('خطأ في الحفظ: ' + error.message, 'error');
      td.innerHTML = origHTML;
      return;
    }

    showToast('تم الحفظ ✓', 'success');
    if (postSaveFn) await postSaveFn(id, field, updateVal);
  }

  el.addEventListener('blur', commit);
  el.addEventListener('keydown', e => {
    if (e.key === 'Enter')  { e.preventDefault(); el.blur(); }
    if (e.key === 'Escape') { done = true; tbody._ieBusy = false; td.innerHTML = origHTML; }
  });
}

// ══════════════════════════════════════════════════════════════════════
// 🧩 مقياس التنويع — دالة نقية مشتركة (المصدر الوحيد للحقيقة)
// تُستخدم في لوحة التحكم (renderDiversificationCard) وفي صفحة أسهم المراقبة
// (تحليل أثر الإضافة) — أي تعديل هنا ينعكس تلقائياً على الصفحتين.
// المنهجية: HHI خام → موضع المؤشر، مُعايَر للمستثمر الفردي
//   (Evans & Archer 1968: 15 سهماً فعّالاً تُزيل ~90% من المخاطر القابلة للتنويع)
// ----------------------------------------------------------------------
// المُدخل: positions = [{ value:Number, sector:String }]
// المُخرج: null إذا لا توجد مراكز/قيمة، وإلا كائن يضم كل مقاييس التنويع.
// ══════════════════════════════════════════════════════════════════════
function computeDiversification(positions) {
  const items = (positions || []).filter(p => +p.value > 0);
  const totalVal = items.reduce((s, p) => s + +p.value, 0);
  if (!items.length || totalVal <= 0) return null;

  const n = items.length;
  const weights = items.map(p => +p.value / totalVal);
  const hhi = weights.reduce((s, w) => s + w * w, 0);          // 1/n .. 1.0
  // AUDIT-FIX 2026-08-22: التقريب للعرض فقط. كان الرقم المقرَّب يُقارَن بعتبة
  // Evans & Archer (≥15)، فمحفظة عددها الفعّال 14.5 تُقرَّب إلى 15 وتُمنح
  // «بلغت نطاق التنويع الموصى به ✓» وهي دونه فعلاً. التقريب قبل المقارنة
  // بعتبة يقلب الحكم — نُبقي الدقيق للمقارنات والتقدّم، والمقرَّب للعرض.
  const effectiveNExact = Math.max(1, 1 / hhi);
  const effectiveN = Math.max(1, Math.round(1 / hhi));         // N_فعّال (للعرض)

  // إحصاءات القطاعات
  const secMap = {};
  items.forEach(p => {
    const k = (p.sector || '').trim() || 'غير مصنف';
    secMap[k] = (secMap[k] || 0) + +p.value / totalVal;        // وزن نسبي 0..1
  });
  const sectorCount = Object.keys(secMap).length;
  const secHHI = Object.values(secMap).reduce((s, w) => s + w * w, 0);

  // أكبر مركز
  const sorted = [...items].sort((a, b) => +b.value - +a.value);
  const top1Pct  = sorted[0] ? (+sorted[0].value / totalVal * 100) : 0;
  const top1Name = sorted[0]?.label || '';

  // ── موضع المؤشر: مشتقّ من HHI الخام مباشرةً ─────────────────
  // نقاط التحويل: [HHI_خام → gaugePos %]  (0 = مركّز تماماً، 100 = تنوع واسع)
  const bps = [
    [1.000,  0], [0.500,  8], [0.250, 22], [0.150, 40],
    [0.100, 62], [0.067, 80], [0.050, 88], [0.033, 93],
    [0.020, 97], [0.000, 100]
  ];
  let stockGauge = 100;
  for (let i = 0; i < bps.length - 1; i++) {
    const [h1, g1] = bps[i], [h2, g2] = bps[i + 1];
    if (hhi >= h2) {
      const t = (hhi - h2) / (h1 - h2);
      stockGauge = g2 + t * (g1 - g2);
      break;
    }
  }

  // معامل القطاعات: 0.70 (قطاع واحد) → 1.00 (≥ 6 قطاعات فعّالة)
  const effSectors   = secHHI > 0 ? 1 / secHHI : sectorCount;
  const sectorFactor = Math.min(1.0, 0.70 + 0.30 * Math.min(1, effSectors / 6));
  const gaugePos = Math.min(97, Math.max(3, Math.round(stockGauge * sectorFactor)));

  // تحديد المنطقة — نفس عتبات لوحة التحكم
  let zoneLabel, zoneColor;
  if      (gaugePos < 22) { zoneLabel = 'مركّز جداً';  zoneColor = '#ef4444'; }
  else if (gaugePos < 40) { zoneLabel = 'تركيز ملحوظ'; zoneColor = '#f97316'; }
  else if (gaugePos < 60) { zoneLabel = 'تنوع معقول';  zoneColor = '#84cc16'; }
  else if (gaugePos < 80) { zoneLabel = 'تنوع جيد';    zoneColor = '#22c55e'; }
  else                    { zoneLabel = 'تنوع ممتاز';  zoneColor = '#10b981'; }

  // ── تنبيه الارتباط بالوكالة (Correlation Proxy) ─────────────────
  // HHI يقيس تركيز الأوزان لا الترابط الفعلي. محفظة من 10 بنوك سعودية تبدو
  // "متنوعة" بـHHI منخفض، لكن ارتباط البنوك فيما بينها ~0.9 → تنويع اسمي لا فعلي.
  // نكشف الحالة عبر الوكيل المتاح بلا سلاسل أسعار: عدد أسهم يوحي بالتنويع (n≥6)
  // لكن قطاعاً واحداً يهيمن. topSector = أكبر وزن قطاع.
  let topSectorName = '', topSectorPct = 0;
  Object.keys(secMap).forEach(k => {
    if (secMap[k] > topSectorPct) { topSectorPct = secMap[k]; topSectorName = k; }
  });
  topSectorPct *= 100;
  // عدد الأسهم داخل القطاع المهيمن
  const topSectorCount = items.filter(p =>
    ((p.sector || '').trim() || 'غير مصنف') === topSectorName).length;
  // تنبيه: المحفظة تبدو متنوعة عددياً (≥6 أسهم، gaugePos≥40) لكن قطاع واحد
  // يمثّل ≥40% ويضم ≥3 أسهم مترابطة → التنويع الحقيقي أقل مما يظهره HHI.
  const corrWarn = (n >= 6 && gaugePos >= 40 && topSectorPct >= 40 && topSectorCount >= 3);
  const corrMsg = corrWarn
    ? `${topSectorName} يمثّل ${Math.round(topSectorPct)}% عبر ${topSectorCount} أسهم — `
      + `الأسهم داخل القطاع الواحد مترابطة الحركة، فالتنويع الفعلي أقل مما يوحي به المؤشر.`
    : '';

  return {
    totalVal, n, hhi, effectiveN, effectiveNExact,
    secMap, sectorCount, secHHI, effSectors,
    top1Pct, top1Name,
    topSectorName, topSectorPct, topSectorCount,
    corrWarn, corrMsg,
    stockGauge, sectorFactor, gaugePos, zoneLabel, zoneColor,
  };
}

// ══════════════════════════════════════════════════════════════════════
// 📋 لبنات العرض المشتركة — noteHtml و kvsHtml
// ----------------------------------------------------------------------
// كانتا مكرَّرتين حرفياً في 11 ملفاً وغائبتين عن هذا الملف وعن
// js/decision-engine.js. النتيجة: استعمالهما في المحرّك أسقط `runEngine`
// كاملاً بـReferenceError، فماتت الصفحة — لا قسمٌ منها.
//
// تعريفهما هنا يجعلهما متاحتين لكل صفحة تحمّل utils.js. النُّسخ المحلية
// في الملفات الأخرى تدهس هذه بنفس السلوك بلا ضرر، وتُنظَّف تباعاً.
// ⚠️ js/settings.js يعرّف `noteHtml(state, html)` بترتيب معكوس — نسخته
// المحلية تحكم هناك، ولا تُوحَّد بلا مراجعة كل مواضعها.
// ══════════════════════════════════════════════════════════════════════
function noteHtml(icon, html, state = '') {
  return `<div class="note"${state ? ` data-state="${state}"` : ''}><span class="ic">${icon}</span><div>${html}</div></div>`;
}
// ══════════════════════════════════════════════════════════════════════
// الطيّ — مكوّن واحد لكل شرح طويل في المنصّة
// ----------------------------------------------------------------------
// بلاغ المالك 2026-08-27: «مضيّعتني كأنه كتاب ومقال أجلس أقرأه كل يوم…
// حطها minimized، أنا إذا بغيت أنا أكبّر». والقاعدة التي طلبها عامّة:
// **البطاقة تعرض بياناتها، والشرح خلف نقرة.**
//
// وهذا **غير** طبقة التنقية (`declutter.js`): تلك مفتاح عام يُخفي كل
// الشروح أو يُظهرها دفعةً واحدة، وهذا طيٌّ لكل كتلة على حدة يبقى متاحاً
// دائماً. الاثنان يتعايشان: المطويّ لا يُحسب نصّاً ظاهراً.
//
// `openByDefault` للحالات التي يكون فيها الشرح **تحذيراً** لا تعليماً —
// إخفاء تحذير خلف نقرة قرارٌ لا يخصّ التبسيط.
function foldHtml(summary, html, opts = {}) {
  const { icon = 'ℹ️', openByDefault = false, cls = '' } = opts;
  return `<details class="fold${cls ? ' ' + cls : ''}"${openByDefault ? ' open' : ''}>`
       + `<summary><span class="fold-ic">${icon}</span><span>${summary}</span></summary>`
       + `<div class="fold-body">${html}</div></details>`;
}

// ملاحظة إعلامية مطويّة — نفس محتوى `noteHtml` بلا احتلال الشاشة.
// الملاحظة **بحالة** (تحذير/خطر) لا تُطوى: تُعاد كما هي.
function noteFold(summary, icon, html, state = '') {
  if (state) return noteHtml(icon, html, state);
  return foldHtml(summary, html, { icon });
}

function kvsHtml(items) {
  return `<div class="kvs">${(items || []).filter(Boolean)
    .map(([k, v]) => `<div class="kv"><span>${k}</span><b>${v}</b></div>`).join('')}</div>`;
}

// ══════════════════════════════════════════════════════════════════════
// سجل حاسبة القيمة العادلة: الطابع الزمني والترتيب — تعريف واحد للمنصّة
// ----------------------------------------------------------------------
// أربع صفحات (المهام، الأهداف، محرّك القرار، الحاسبة) تأخذ **أول ظهور**
// للرمز في المصفوفة على أنه آخر تقييم. كان ذلك صحيحاً حين كانت الحاسبة
// وحدها تكتب بـunshift. وباستيراد السجل التاريخي صار الافتراض هشّاً:
// ترتيبٌ واحد مقلوب يجعل تقييم 2017 هو «الأحدث»، فتُبنى قرارات على رقم
// عمره تسع سنوات بلا أي تحذير على الشاشة.
//
// ولهذا لا تُصدَّق ترتيبةُ التخزين بعد اليوم — تُفرَز عند القراءة.
//
// والمعرّف لا يصلح طابعاً زمنياً: معرّفات العمليات التاريخية مصطنعة
// (1.7e12 ≈ نوفمبر 2023)، فالسنة المالية 2017 و2025 تتساويان في العمر.
// نصّ التاريخ هو المصدر، والمعرّف احتياطٌ حين يتعذّر تحليله.
function valEntryStamp(entry) {
  const raw = String((entry && entry.date) || '')
    .split('،')[0]
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[^\d/\-.]/g, '');
  const m = raw.match(/(\d{1,4})[/\-.](\d{1,2})[/\-.](\d{1,4})/);
  if (m) {
    let y, mo, d;
    if (m[1].length === 4)      { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else if (m[3].length === 4) { d = +m[1]; mo = +m[2]; y = +m[3]; }
    if (y >= 2000 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      const t = new Date(y, mo - 1, d).getTime();
      if (isFinite(t)) return t;
    }
  }
  const id = +((entry || {}).id);
  return (Number.isFinite(id) && id > 0) ? id : null;
}

// نسخة مرتّبة بالأحدث أولاً. الصفوف التي تعذّر تأريخها تُدفَع إلى الذيل
// ولا تُقذَف إلى القمة، فلا يصير صفٌّ بلا تاريخ «آخر تقييم» للسهم.
function valHistNewestFirst(list) {
  if (!Array.isArray(list)) return [];
  return list.slice().sort((a, b) => {
    const ta = valEntryStamp(a), tb = valEntryStamp(b);
    if (ta == null && tb == null) return 0;
    if (ta == null) return 1;
    if (tb == null) return -1;
    return tb - ta;
  });
}

// ══════════════════════════════════════════════════════════════════════
// متوسط التكلفة المرجّح (WAC) — تعريفٌ واحد لكل الموقع  ·  م.2
// ----------------------------------------------------------------------
// كانت هذه الحلقة مكتوبة ست مرات (transactions · dashboard×2 · performance
// · dividends · decision-engine)، وكل إصلاح تاريخي طُبِّق على بعضها وفات
// بعضها — فتباعدت الصفحات وأعطت لنفس السهم متوسطاً مختلفاً. الباب الأول
// من الدستور يوجب أن يكون لكل مصطلح **تعريف واحد فقط**، وهذا هو.
//
// الترتيب بالتاريخ وحده لا يكفي: معاملتان في اليوم نفسه ترجعان من Postgres
// بترتيبٍ غير محدَّد. وإذا سبق البيعُ شراءَه في اليوم نفسه صار متوسط
// التكلفة صفراً وكامل عائد البيع ربحاً محقَّقاً (قياس فعلي: +599 بدل +98).
// القاعدة: التاريخ ← الاقتناء قبل التصرّف ← created_at ← id.
// ══════════════════════════════════════════════════════════════════════
const TX_ORDER = { buy: 0, grant: 0, sell: 1 };

function txSortForWAC(rows) {
  return [...(rows || [])].sort((a, b) =>
    String(a.date || '').localeCompare(String(b.date || '')) ||
    ((TX_ORDER[a.type] ?? 0) - (TX_ORDER[b.type] ?? 0)) ||
    String(a.created_at || '').localeCompare(String(b.created_at || '')) ||
    String(a.id || '').localeCompare(String(b.id || ''))
  );
}

// المشي الزمني على المعاملات. يُعيد الحالة بعد آخر صفّ مشمول.
//   opts.upTo — نصّ ISO: تُهمَل كل معاملة بعد هذا اليوم (شامل اليوم نفسه)
// المخرَج: { shares, cost, realized, avg }
//   cost = إجمالي المدفوع شاملاً العمولة والضريبة (لأن t.total يشملهما)
//   avg  = متوسط التكلفة كما تُعرّفه م.2
//
// ثلاث قواعد مثبتة هنا مرة واحدة بدل ست:
//   1. المنحة تكلفتها صفر وترفع العدد ⇒ إجمالي التكلفة ثابت والمتوسط ينخفض
//      تناسبياً (م.22 — منحة الرياض 1:3 ليست قصّ توزيع).
//   2. البيع لا يغيّر المتوسط — تُخصم التكلفة بمتوسطها لا بسعر البيع.
//   3. البيع الزائد يُقَصّ **كمّاً وعائداً معاً**. قصّ الكمّ وحده كان يسجّل
//      ربح أسهمٍ لا تُملَك.
function walkWAC(rows, opts) {
  const upTo = (opts && opts.upTo) ? String(opts.upTo) : null;
  let shares = 0, cost = 0, realized = 0;

  txSortForWAC(rows).forEach(t => {
    if (upTo && String(t.date || '') > upTo) return;
    const n = Math.abs(+t.shares) || 0;

    if (t.type === 'buy') {
      cost   += (+t.total) || 0;
      shares += n;
    } else if (t.type === 'grant') {
      shares += n;                                  // تكلفة صفر — م.22
    } else if (t.type === 'sell') {
      const sold  = Math.min(n, shares);            // لا يُباع ما لا يُملَك
      const ratio = n > 0 ? sold / n : 0;           // العائد يُقَصّ بنفس النسبة
      const avg   = shares > 0 ? cost / shares : 0;
      realized += ((+t.total) || 0) * ratio - avg * sold;
      cost      = Math.max(0, cost - avg * sold);
      shares    = Math.max(0, shares - sold);
    }
  });

  shares = Math.max(0, +shares.toFixed(6));
  return { shares, cost, realized, avg: shares > 0 ? cost / shares : 0 };
}

// عدد الأسهم المملوكة في تاريخ معيّن — مقام DPS في كل الصفحات.
// يمرّ عبر walkWAC عمداً كي يَقُصّ البيع الزائد **عند كل بيع** لا في
// النهاية فقط: «شراء 100 → بيع 150 → شراء 30» تساوي 30 سهماً لا صفراً.
function sharesAtDate(rows, dateStr) {
  return walkWAC(rows, { upTo: dateStr }).shares;
}

// ── إعادة حساب كاملة لسهم واحد من صفر بناءً على جميع معاملاته ─
// بعد كل إضافة أو تعديل أو أرشفة معاملة يُستدعى هذا لضمان دقة WAC
async function recomputeHoldingFromTx(userId, ticker) {
  // S-2: filter by user_id — defence in depth if RLS is ever misconfigured
  const { data: txAll, error: txErr } = await supabaseClient
    .from('transactions')
    .select('type, shares, price, total, name, date, created_at, id')
    .eq('user_id', userId)
    .eq('ticker', ticker)
    .eq('is_archived', false)
    .order('date', { ascending: true });

  // ⚠️ حارس وجودي: supabase-js **يَفي بالوعد عند الخطأ** ولا يرمي، فكان
  // فشل الشبكة أو RLS يُنتج `txAll = null` ⇒ `rows = []` ⇒ الأسهم صفر ⇒
  // الفرع أدناه **يحذف الحيازة من القاعدة**. أي أن انقطاعاً لحظياً كان
  // كفيلاً بمسح مركز كامل بلا أي رسالة. ولا يلتقطه `try/catch` حول النداء.
  // القاعدة: بيانٌ لم يصل ≠ بيانٌ صفر (م.20 و21).
  if (txErr || !Array.isArray(txAll)) {
    console.error('recomputeHoldingFromTx: فشل جلب المعاملات — أُلغيت إعادة الحساب', ticker, txErr);
    throw new Error(`تعذّر جلب معاملات ${ticker}: ${txErr?.message || 'لا استجابة'}`);
  }

  const rows = txAll;
  let stockName = '';
  rows.forEach(t => { if (!stockName && t.name) stockName = t.name; });

  // المشي الزمني موحَّد في utils.js — م.2
  const wac        = walkWAC(rows);
  const totalShares = wac.shares;
  const avgPrice    = wac.avg;

  const { data: existing } = await supabaseClient
    .from('holdings').select('id, current_price, sector')
    .eq('user_id', userId).eq('ticker', ticker).maybeSingle();
  const { data: registered } = await supabaseClient.from('user_stocks')
    .select('name,sector,market,asset_type,quote_symbol,quote_currency')
    .eq('user_id', userId).eq('ticker', ticker).maybeSingle();
  const known = typeof lookupTicker === 'function' ? lookupTicker(ticker) : null;
  const source = registered || known || {};
  const meta = assetMeta({ ticker, ...source });
  const assetFields = {
    sector: meta.sector || source.sector || existing?.sector || 'غير مصنف',
    market: meta.market, asset_type: meta.etf ? 'etf' : 'stock',
    quote_symbol: source.quote_symbol || (ticker === 'VWRA' ? 'VWRA.L' : ticker + '.SR'),
    quote_currency: source.quote_currency || (ticker === 'VWRA' ? 'USD' : 'SAR'),
  };

  if (totalShares <= 0) {
    // السهم بيع بالكامل — احذفه من المحفظة
    if (existing) await supabaseClient.from('holdings').delete().eq('id', existing.id);
  } else if (existing) {
    // حدّث الأسهم والمتوسط فقط — احتفظ بالسعر الحالي والقطاع والهدف
    await supabaseClient.from('holdings').update({
      shares:    +totalShares.toFixed(6),
      avg_price: +avgPrice.toFixed(4),
      ...assetFields,
    }).eq('id', existing.id);
  } else {
    // سهم جديد — أضفه
    // AUDIT-FIX 2026-08-21 (#35): كان القطاع يُكتب فارغاً دائماً من هذا المسار،
    // بينما مزامنة لوحة التحكم تكتبه من tickerdb. سهم بقطاع فارغ يسقط من مقام
    // سقف القطاع 25% (الدستور §4 الفلتر 4) فيظهر التركيز أقلّ مما هو — كسر سقف
    // صامت. نقرأ القطاع الرسمي هنا بنفس المصدر، وإن لم يوجد الرمز نكتب «أخرى»
    // (قطاع معلَن في OFFICIAL_SECTORS) بدل الفراغ حتى يبقى السهم داخل المقام.
    const _known = (typeof lookupTicker === 'function') ? lookupTicker(ticker) : null;
    await supabaseClient.from('holdings').insert([{
      user_id:      userId,
      ticker,
      name:         stockName || (_known && _known.name) || '',
      sector:       (_known && _known.sector) || 'أخرى',
      shares:       +totalShares.toFixed(6),
      avg_price:    +avgPrice.toFixed(4),
      current_price: +avgPrice.toFixed(4),
      ...assetFields,
    }]);
  }
}

// ══════════════════════════════════════════════════════════════════════
// الرموز المتّسخة (dirty tickers) — تعريف واحد لكل الموقع
// ----------------------------------------------------------------------
// إن أُغلقت الصفحة في منتصف إعادة حساب حيازة، يبقى الرمز معلَّماً هنا
// فتُستكمل إعادة الحسابات عند أول فتح لصفحة المعاملات. كانت هذه الدوال
// مكرّرة في `transactions.js` و`reconcile.js` بنسختين مختلفتين — وصفحة
// المطابقة لم تكن تملك `_unmarkDirtyTicker` أصلاً.
// ══════════════════════════════════════════════════════════════════════
const DIRTY_TICKERS_KEY = 'tharwa-dirty-tickers';

function _markDirtyTickers(userId, tickers) {
  try {
    if (!tickers || !tickers.length) return;   // لا تمسح المفتاح على قائمة فارغة
    const key  = `${DIRTY_TICKERS_KEY}:${userId}`;
    const prev = JSON.parse(localStorage.getItem(key) || '[]');
    localStorage.setItem(key, JSON.stringify([...new Set([...prev, ...tickers])]));
  } catch (_) {}
}

// أزل رمزاً واحداً — يُستدعى فقط بعد نجاح إعادة حسابه
function _unmarkDirtyTicker(userId, ticker) {
  try {
    const key  = `${DIRTY_TICKERS_KEY}:${userId}`;
    const rest = JSON.parse(localStorage.getItem(key) || '[]').filter(t => t !== ticker);
    if (rest.length) localStorage.setItem(key, JSON.stringify(rest));
    else localStorage.removeItem(key);
  } catch (_) {}
}

async function _flushDirtyTickers(userId) {
  try {
    const dirty = JSON.parse(localStorage.getItem(`${DIRTY_TICKERS_KEY}:${userId}`) || '[]');
    if (!dirty.length) return;
    // لا يُحذف المفتاح قبل إتمام العمل: كل رمز يُزال فور نجاح إعادة حسابه،
    // فإغلاق الصفحة في منتصف الحلقة لا يُضيّع الرموز المتبقية.
    for (const ticker of dirty) {
      await recomputeHoldingFromTx(userId, ticker);
      _unmarkDirtyTicker(userId, ticker);
    }
  } catch (_) {}
}

// ══════════════════════════════════════════════════════════════════════
// م.22 — إعادة بيان DPS عبر أسهم المنحة
// ----------------------------------------------------------------------
// سلسلة DPS تُبنى بقسمة مبلغ كل توزيعة على الأسهم المملوكة **وقتها**، ثم
// يُضرب مجموع آخر اثني عشر شهراً في أسهم **اليوم** لاشتقاق الدخل المتوقَّع.
// وبين الأمرين قد تقع منحة: فيصير البسط بأساس قديم والمقام بأساس جديد.
//
// سابقة الرياض 1:3 (أبريل 2026) حرفياً كما في م.22:
//   DPS قبل المنحة 1.40 على 1,000 سهم، وبعدها 1,333 سهماً
//   بلا إعادة بيان: 1.40 × 1,333 = 1,866 ر.س  ← تضخيم +33%
//   بإعادة البيان: 1.40 × (1000/1333) = 1.05 ⇒ 1.05 × 1,333 = 1,400 ر.س ✅
// والدستور ينصّ أن هذا **تخفيف لا قصّ**، فالدخل لم يتغيّر.
//
// `grantRows`: صفوف المنح [{date, shares}] · `sharesAtFn(dateStr)` تُعيد
// الأسهم المملوكة في ذلك اليوم **شاملةً** المنحة.
function grantRestateFactors(grantRows, sharesAtFn) {
  return (grantRows || [])
    .filter(g => g && g.date && +g.shares > 0)
    .map(g => {
      const after  = +sharesAtFn(g.date) || 0;      // شامل المنحة
      const before = after - (+g.shares || 0);
      return (before > 0.001 && after > before)
        ? { ts: (parseDateLocal(g.date) || new Date(g.date)).getTime(), f: before / after }
        : null;
    })
    .filter(Boolean);
}

// يضرب كل نقطة DPS بمعامل تراكمي لكل منحة وقعت **بعدها**. يعدّل المصفوفة
// في مكانها ويُعيد عدد النقاط التي أُعيد بيانها.
function applyGrantRestatement(dpsSeries, factors) {
  if (!factors || !factors.length || !Array.isArray(dpsSeries)) return 0;
  let touched = 0;
  dpsSeries.forEach(p => {
    const ts  = p.t != null ? p.t
              : (parseDateLocal(p.date) || new Date(p.date)).getTime();
    const cum = factors.filter(g => g.ts > ts).reduce((a, g) => a * g.f, 1);
    if (cum !== 1) { p.dps *= cum; p.restated = true; touched++; }
  });
  return touched;
}
