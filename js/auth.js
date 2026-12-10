async function requireAuth() {
  const { data: { session } } = await supabaseClient.auth.getSession();
  if (!session) { window.location.href = 'index.html'; return null; }

  if (!await requirePortfolioPin()) return null;

  const user = session.user;
  window._currentUserId = user.id;   // used by userLsKey() in utils.js

  // ── حالة الحساب: الحظر والتعليق كانا بلا أثر ────────────────────
  // زرّ «حظر» في لوحة الإدارة يكتب user_profiles.status، ولم يكن أيّ
  // موضع في التطبيق يقرأ هذا الحقل — فالمحظور يحتفظ بالوصول الكامل
  // لكل صفحة. نقرأه هنا مع last_seen في نداء واحد.
  // ملاحظة: هذه بوابة واجهة. الحظر الحقيقي يحتاج تعطيل الحساب من
  // Admin API أو إسناد السياسات إلى status — انظر ملف التحصين
  // supabase/migrations/2026-08-26_security_hardening.sql
  const { data: prof } = await supabaseClient
    .from('user_profiles').select('status').eq('id', user.id).maybeSingle();
  // صفٌّ غائب ⇒ لا حكم (م.21: البيان الغائب لا يُحاكَم)
  if (prof && prof.status && prof.status !== 'active') {
    await supabaseClient.auth.signOut();
    window.location.href = 'index.html';
    return null;
  }

  // تحديث آخر ظهور
  supabaseClient.from('user_profiles')
    .update({ last_seen: new Date().toISOString() })
    .eq('id', user.id)
    .then(() => {});

  // إظهار رابط لوحة الإدارة للمدير فقط
  // AUDIT-FIX: read admin flag from app_metadata (server-set) not user_metadata (user-writable)
  if (user.app_metadata?.is_admin) {
    const adminLink = document.getElementById('nav-admin');
    if (adminLink) adminLink.style.display = '';
  }

  // فحص وضع الصيانة — await لمنع تحميل الصفحة قبل التحقق
  const { data: maintData } = await supabaseClient
    .from('site_config').select('value').eq('key', 'maintenance_mode').maybeSingle();
  if (maintData?.value === 'true' && !user.app_metadata?.is_admin) {
    window.location.href = 'maintenance.html';
    return null;
  }

  return user;
}

async function logout() {
  await supabaseClient.auth.signOut();
  window.location.href = 'index.html';
}

async function portfolioPin(action, fields = {}) {
  try {
    const { data, error } = await supabaseClient.rpc('portfolio_pin', { action, ...fields });
    return error ? 'unavailable' : data;
  } catch {
    return 'unavailable';
  }
}

const pinMessages = {
  incorrect: 'رمز PIN غير صحيح.',
  locked: 'توقفت المحاولات لمدة 15 دقيقة. حاول بعدها.',
  format: 'أدخل أربعة أرقام.',
  unavailable: 'تعذّر الاتصال بخدمة التحقق. حاول مرة أخرى.',
  reset_unavailable: 'الرمز الأصلي يحتاج إلى إعداد على الخادم.',
  denied: 'انتهت الجلسة. سجّل الدخول مرة أخرى.'
};

function normalizePin(value) {
  return value.trim().replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15));
}

const pinNavigationKey = 'portfolio-pin-next-page';

function consumePinNavigation() {
  try {
    const target = sessionStorage.getItem(pinNavigationKey);
    sessionStorage.removeItem(pinNavigationKey);
    return target === window.location.pathname;
  } catch {
    return false;
  }
}

function rememberPinNavigation() {
  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 ||
        event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.('a[href]');
    if (!link || link.hasAttribute('download') ||
        (link.target && link.target !== '_self')) return;
    const target = new URL(link.href);
    if (target.origin !== window.location.origin ||
        target.pathname === window.location.pathname ||
        target.pathname.endsWith('/index.html') ||
        !target.pathname.endsWith('.html')) return;

    // Pass verification only if this same-tab link actually leaves the page.
    const pass = () => {
      try { sessionStorage.setItem(pinNavigationKey, target.pathname); } catch {}
    };
    window.addEventListener('pagehide', pass, { once: true });
    setTimeout(() => window.removeEventListener('pagehide', pass), 1500);
  });
}

async function requirePortfolioPin() {
  const continuing = consumePinNavigation();
  const status = await portfolioPin('status');
  if (status === 'ok' && continuing) {
    rememberPinNavigation();
    return true;
  }

  const dialog = document.createElement('dialog');
  dialog.className = 'portfolio-pin-dialog';
  dialog.setAttribute('aria-labelledby', 'portfolio-pin-title');
  dialog.innerHTML = `
    <h2 id="portfolio-pin-title">التحقق برمز PIN</h2>
    <p data-pin-help></p>
    <form>
      <label>رمز PIN
        <input class="form-input" type="password" name="pin" inputmode="numeric" maxlength="4" autocomplete="off" required>
      </label>
      <label data-confirm-label hidden>تأكيد الرمز
        <input class="form-input" type="password" name="confirmation" inputmode="numeric" maxlength="4" autocomplete="off">
      </label>
      <p role="status" aria-live="polite"></p>
      <button class="btn btn-primary" type="submit">تحقق</button>
      <button class="btn btn-secondary" type="button" data-reset>إعادة ضبط PIN</button>
      <button class="btn btn-secondary" type="button" data-logout>تسجيل الخروج</button>
    </form>`;
  document.body.append(dialog);
  dialog.addEventListener('cancel', event => event.preventDefault());
  const form = dialog.querySelector('form');
  const pin = form.elements.pin;
  const confirmation = form.elements.confirmation;
  const message = dialog.querySelector('[role="status"]');
  const reset = dialog.querySelector('[data-reset]');
  const submit = form.querySelector('[type="submit"]');

  let mode;
  function setMode(next) {
    mode = next;
    const setup = mode === 'setup';
    const ready = setup || mode === 'verify';
    dialog.querySelector('[data-pin-help]').textContent = setup
      ? 'اختر رمز PIN من أربعة أرقام.' : 'أدخل رمز PIN لفتح الموقع.';
    dialog.querySelector('[data-confirm-label]').hidden = !setup;
    confirmation.required = setup;
    pin.hidden = !ready;
    pin.required = ready;
    reset.hidden = mode !== 'verify';
    submit.textContent = setup ? 'حفظ وفتح الموقع' : ready ? 'تحقق' : 'إعادة المحاولة';
  }
  setMode(status === 'ok' ? 'verify' : status);
  message.textContent = pinMessages[status] || '';
  dialog.showModal();
  dialog.querySelector('[data-logout]').addEventListener('click', logout);

  return new Promise(resolve => {
    function busy(value) {
      submit.disabled = value;
      reset.disabled = value;
    }
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (submit.disabled) return;
      const code = normalizePin(pin.value);
      if (mode === 'setup' && code !== normalizePin(confirmation.value)) {
        message.textContent = 'الرمزان غير متطابقين.';
        return;
      }
      busy(true);
      const submittingPin = ['setup', 'verify'].includes(mode);
      const result = submittingPin
        ? await portfolioPin(mode, { pin: code }) : await portfolioPin('status');
      busy(false);
      if (result === 'ok' && submittingPin) {
        rememberPinNavigation();
        dialog.remove();
        resolve(true);
        return;
      }
      if (result === 'ok') setMode('verify');
      if (result === 'setup' || result === 'verify') setMode(result);
      message.textContent = pinMessages[result] || '';
      form.reset();
      pin.focus();
    });
    function submitCompletePin(event) {
      if (event.isComposing || submit.disabled || !/^[0-9]{4}$/.test(normalizePin(pin.value))) return;
      const ready = mode === 'verify' ||
        (mode === 'setup' && /^[0-9]{4}$/.test(normalizePin(confirmation.value)));
      if (ready) form.requestSubmit();
    }
    pin.addEventListener('input', submitCompletePin);
    confirmation.addEventListener('input', submitCompletePin);

    reset.addEventListener('click', async () => {
      if (reset.disabled || !window.confirm('إرجاع PIN إلى الرمز الأصلي؟')) return;
      busy(true);
      const result = await portfolioPin('reset');
      busy(false);
      form.reset();
      message.textContent = result === 'reset'
        ? 'تمت إعادة الضبط. أدخل الرمز الأصلي للتحقق.' : pinMessages[result] || '';
      pin.focus();
    });
  });
}

window.addEventListener?.('pageshow', event => {
  if (event.persisted) window.location.reload();
});
