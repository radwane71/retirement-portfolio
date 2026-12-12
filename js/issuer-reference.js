/* Issuer evidence is a separate input for financial comparisons on existing pages. */
const IssuerReference = (() => {
  const day = date => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Riyadh' }).format(date);
  const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 });
  const labels = {
    revenue: 'الإيرادات', net_income: 'صافي الربح', operating_income: 'الربح التشغيلي',
    eps: 'ربحية السهم', assets: 'الأصول', liabilities: 'الخصوم', equity: 'حقوق الملكية',
    operating_cash_flow: 'التدفق التشغيلي', capital_expenditure: 'الإنفاق الرأسمالي',
    quarter: 'ربع مستقل', ytd: 'تراكمي', annual: 'سنة مالية', instant: 'رصيد في تاريخ محدد',
  };
  let loading;
  function load() {
    return loading ??= fetch('data/issuer-evidence.json?v=20261212-1').then(response => {
      if (!response.ok) throw new Error('تعذّر تحميل مراجع الشركات');
      return response.json();
    }).catch(error => {
      loading = null;
      throw error;
    });
  }
  const format = value => value == null ? '—' : number.format(value);
  function officialDps(data, ticker, asOf) {
    const spanEnd = new Date(asOf + 'T00:00:00Z');
    if (!Number.isFinite(+spanEnd)) return null;
    const spanStart = new Date(spanEnd);
    spanStart.setUTCFullYear(spanStart.getUTCFullYear() - 1);
    const from = spanStart.toISOString().slice(0, 10);
    const coverage = data.coverage.find(r => r.ticker === ticker && r.verification === 'verified' &&
      r.start <= from && r.through >= asOf);
    if (!coverage) return null;
    const seen = new Set();
    const payments = data.payments.filter(r => r.ticker === ticker && r.verification === 'verified' &&
      r.type === 'regular' && r.status === 'paid' && r.paid > from && r.paid <= asOf);
    if (!payments.length) return null;
    let dps = 0;
    for (const p of payments) {
      if (!p.id || seen.has(p.id) || !p.shareBasis || p.shareBasis > asOf ||
          !Number.isFinite(p.dps) || p.dps <= 0) return null;
      seen.add(p.id);
      let comparable = p.dps;
      for (const a of data.actions.filter(a => a.ticker === ticker && a.effective >= p.shareBasis && a.effective <= asOf)) {
        if (a.verification !== 'verified' || a.effective === p.shareBasis || !(a.oldShares > 0 && a.newShares > 0)) return null;
        comparable *= a.oldShares / a.newShares;
      }
      dps += comparable;
    }
    return { dps, from, through: asOf, source: coverage.source };
  }
  function portfolioEstimate(data, holdings, provider, asOf) {
    return holdings.filter(h => Number(h.shares) > 0).map(h => {
      const official = officialDps(data, h.ticker, asOf);
      if (official) return { ticker: h.ticker, dps: official.dps, amount: official.dps * h.shares,
        quality: 'إفصاح رسمي · توزيعات ١٢ شهراً', date: official.through, source: official.source };
      const row = provider?.bySymbol?.[h.ticker];
      const stamp = row?.dpsFetchedAt || (provider?.schemaVersion === 2 ? null : provider?.fetchedAt);
      const date = Number.isFinite(Date.parse(stamp)) ? day(new Date(stamp)) : null;
      if (row?.currency !== 'SAR' || !Number.isFinite(row.dps) || row.dps <= 0 || !date || date > asOf ||
          provider?.source !== 'yahoo:quoteSummary+chart') return { ticker: h.ticker };
      const age = (Date.parse(asOf) - Date.parse(date)) / 86400000;
      return { ticker: h.ticker, dps: row.dps, amount: row.dps * h.shares, date,
        quality: age > 7 ? 'Yahoo Finance · قراءة سابقة' : 'Yahoo Finance · تقدير مزود' };
    });
  }
  const el = (tag, value) => {
    const node = document.createElement(tag);
    if (value != null) node.textContent = value;
    return node;
  };
  function source(url, caption = 'المصدر') {
    try {
      if (new URL(url).protocol !== 'https:') return '—';
      const link = el('a', caption);
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      return link;
    } catch { return '—'; }
  }
  function table(columns, rows) {
    const wrap = el('div');
    wrap.style.overflowX = 'auto';
    const t = el('table');
    const head = t.createTHead().insertRow();
    columns.forEach(label => head.append(el('th', label)));
    const body = t.createTBody();
    rows.forEach(row => {
      const tr = body.insertRow();
      row.forEach(value => tr.insertCell().append(value ?? '—'));
    });
    wrap.append(t);
    return wrap;
  }
  async function account() {
    if (typeof supabaseClient === 'undefined') return { holdings: [], provider: null };
    const user = await supabaseClient.auth.getUser();
    if (!user.data?.user?.id) return { holdings: [], provider: null };
    const [holdings, provider] = await Promise.allSettled([
      supabaseClient.from('holdings').select('ticker,shares').eq('user_id', user.data.user.id),
      loadUserSetting('stock_fundamentals_v1'),
    ]);
    return { holdings: holdings.status === 'fulfilled' ? holdings.value.data || [] : [],
      provider: provider.status === 'fulfilled' ? provider.value : null };
  }
  function renderEvidence(root, data, holdings, provider) {
    const estimates = portfolioEstimate(data, holdings, provider, day(new Date()));
    const select = el('select');
    const note = el('label', 'الشركة ');
    note.append(select);
    const options = new Set([...holdings.map(h => h.ticker), ...Object.keys(data.statements),
      ...data.payments.map(p => p.ticker), ...data.actions.map(a => a.ticker)]);
    [...options].sort().forEach(ticker => {
      const opt = el('option', ticker);
      opt.value = ticker;
      select.append(opt);
    });
    if (options.has('2222')) select.value = '2222';
    const results = el('div');
    const show = () => {
      const ticker = select.value;
      results.replaceChildren();
      const paid = data.payments.filter(r => r.ticker === ticker);
      const actions = data.actions.filter(r => r.ticker === ticker);
      const rows = data.statements[ticker] || [];
      const estimate = estimates.find(r => r.ticker === ticker);
      if (estimate?.amount != null) results.append(el('p', `الدخل السنوي المرجعي للكمية الحالية ${format(estimate.amount)} ر.س · ${estimate.quality} · ${estimate.date}`));
      if (rows.length) results.append(el('h3', 'القوائم المراجعة'), table(
        ['البند', 'الفترة', 'من', 'حتى', 'القيمة', 'الوحدة', 'المصدر'],
        rows.map(r => [labels[r.field] || r.field, labels[r.window] || r.window, r.period_start, r.period_end,
          format(r.value), r.unit, source(r.source_url, 'القائمة · ص ' + r.page)])));
      if (paid.length) results.append(el('h3', 'إفصاحات التوزيعات'), table(
        ['المبلغ للسهم', 'الحالة', 'الإعلان', 'الأحقية', 'الدفع المعلن', 'المصدر'],
        paid.map(r => [format(r.dps), r.status === 'paid' ? 'مدفوع' : 'معلن', r.announced, r.eligible, r.paid, source(r.source)])));
      if (actions.length) results.append(el('h3', 'المنح والتجزئات'), table(
        ['النوع', 'السريان', 'الأسهم قبل', 'الأسهم بعد', 'المصدر'],
        actions.map(r => [r.type === 'bonus' ? 'منحة' : 'تجزئة', r.effective, String(r.oldShares), String(r.newShares), source(r.source)])));
      const market = provider?.source === 'yahoo:quoteSummary+chart' ? provider.bySymbol?.[ticker] : null;
      if (market?.currency === 'SAR') {
        const when = stamp => stamp || (provider.schemaVersion === 2 ? null : provider.fetchedAt);
        const fields = [
          ['eps', 'ربحية السهم', 'ر.س/سهم'], ['bvps', 'القيمة الدفترية للسهم', 'ر.س/سهم'],
          ['dps', 'DPS السنوي المنشور', 'ر.س/سهم'], ['fcfPerShare', 'التدفق النقدي الحر للسهم', 'ر.س/سهم'],
          ['fcfTotal', 'إجمالي التدفق النقدي الحر', 'ر.س'], ['netIncome', 'صافي الأرباح', 'ر.س'],
        ].filter(([key]) => Number.isFinite(market[key]));
        const events = Array.isArray(market.dividends) ? market.dividends.filter(r =>
          /^\d{4}-\d{2}-\d{2}$/.test(r.date) && Number.isFinite(r.amount)) : [];
        const splits = Array.isArray(market.splits) ? market.splits.filter(r =>
          /^\d{4}-\d{2}-\d{2}$/.test(r.date) && typeof r.ratio === 'string') : [];
        if (fields.length || events.length || splits.length) results.append(el('h3', 'بيانات Yahoo Finance المحفوظة'));
        if (fields.length) results.append(table(['البند', 'القيمة', 'الوحدة', 'آخر جلب'],
          fields.map(([key, label, unit]) => [label, format(market[key]), unit,
            when(key === 'dps' ? market.dpsFetchedAt : market.financialsFetchedAt)])));
        if (events.length) {
          const history = el('details');
          history.append(el('summary', `أحداث التوزيع من المزود (${events.length})`),
            el('p', 'مبلغ المزود للسهم حسب الأساس الذي أورده. تواريخ الأحداث منفصلة عن تاريخ جلب السجل.'),
            table(['تاريخ الحدث', 'المبلغ للسهم', 'آخر جلب'], events.map(r =>
              [r.date, format(r.amount), when(market.eventsFetchedAt)])));
          results.append(history);
        }
        if (splits.length) results.append(table(['إجراء رأس مال من المزود', 'النسبة كما وردت', 'آخر جلب'],
          splits.map(r => [r.date, r.ratio, when(market.eventsFetchedAt)])));
      }
      if (!rows.length && !paid.length && !actions.length && !market)
        results.append(el('p', 'تعرض هذه المساحة الإفصاحات التي جُمعت لهذا الرمز عند توفرها.'));
    };
    select.addEventListener('change', show);
    const covered = estimates.filter(r => r.amount != null);
    const groups = Map.groupBy ? Map.groupBy(covered, r => r.quality) : covered.reduce((map, r) => {
      map.set(r.quality, [...(map.get(r.quality) || []), r]);
      return map;
    }, new Map());
    root.replaceChildren(note);
    for (const [quality, entries] of groups) {
      const amount = entries.reduce((total, r) => total + r.amount, 0);
      root.append(el('p', `دخل سنوي مرجعي للحيازات المغطاة · ${quality} · ${format(amount)} ر.س · ${entries.length}/${estimates.length}`));
    }
    root.append(results);
    show();
  }
  function mount() {
    const anchor = document.querySelector('main');
    if (!anchor) return;
    const panel = el('details');
    panel.className = 'card';
    panel.style.marginBlock = '1rem';
    const summary = el('summary', 'بيانات الشركات ومراجع الحساب');
    const content = el('div');
    panel.append(summary, content);
    anchor.append(panel);
    let loaded = false;
    panel.addEventListener('toggle', async () => {
      if (!panel.open || loaded) return;
      loaded = true;
      content.replaceChildren(el('p', 'جاري تحميل مراجع الشركات…'));
      try {
        const [data, owner] = await Promise.all([load(), account().catch(() => ({ holdings: [], provider: null }))]);
        renderEvidence(content, data, owner.holdings, owner.provider);
      } catch {
        content.replaceChildren(el('p', 'تعذّر تحميل المراجع المالية. أغلق القسم وافتحه للمحاولة مجدداً.'));
        loaded = false;
      }
    });
  }
  if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', mount);
  return { load, portfolioEstimate, officialDps };
})();
