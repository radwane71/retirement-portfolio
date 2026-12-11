const FinancialData = (() => {
  const issuerTables = ['company_dividends', 'company_actions', 'company_financial_coverage', 'company_financial_reviews'];
  const names = {
    received: 'التوزيعات المستلمة فعلياً', announced: 'التوزيعات المعلنة المستحقة وغير المدفوعة',
    ttm: 'دخل توزيعات آخر 12 شهراً (TTM)', forward: 'الدخل المتوقع السنوي (Forward)',
    ttmYield: 'عائد التوزيع السوقي TTM', forwardYield: 'عائد التوزيع السوقي Forward',
    ttmYoc: 'عائد التوزيع على التكلفة TTM', forwardYoc: 'عائد التوزيع على التكلفة Forward',
    personalGrowth: 'نمو الدخل التوزيعي الشخصي (من بداية السنة)',
    xirr: 'XIRR لكامل محفظة الأسهم والنقد',
  };
  const statusLabel = { calculated: 'محسوب', incomplete: 'غير مكتمل', provisional: 'مؤقت',
    unreconciled: 'غير مطابق محاسبياً', approved: 'معتمد' };
  const qualityLabel = { official: 'موثق رسمياً', provider: 'بيانات مزود مالي', estimated: 'تقديري',
    conflicting: 'متعارض', stale: 'قديم', missing: 'مفقود' };
  const dayMs = 86400000;
  const iso = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
  const day = () => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  let issuerLoad;
  async function read(client, table, authId) {
    const rows = [];
    const keys = table === 'company_financial_coverage' ? ['ticker', 'kind', 'period_from', 'period_through']
      : table === 'company_financial_reviews' ? ['ticker', 'period_through']
      : issuerTables.includes(table) ? ['ticker', 'event_key'] : ['id'];
    try {
      for (let offset = 0; ; offset += 500) {
        let q = client.from(table).select('*');
        if (authId) q = q.eq('user_id', authId);
        for (const key of keys) q = q.order(key);
        const r = await q.range(offset, offset + 499);
        if (r.error || !Array.isArray(r.data)) return { rows: null, error: r.error?.message || 'مصدر غير متاح' };
        rows.push(...r.data);
        if (r.data.length < 500) return { rows, error: null };
      }
    } catch (error) { return { rows: null, error: error.message }; }
  }
  function fromSources(holdings, source = {}, input = {}) {
    const asOf = input.asOf || day();
    const result = FinancialEngine.calculate({ holdings, ...input, asOf,
      companyDividends: source.company_dividends?.rows,
      companyActions: source.company_actions?.rows, coverage: source.company_financial_coverage?.rows });
    return { ...result, providerIncome: providerIncome(result.rows, source.providerFundamentals, asOf) };
  }
  async function issuer(client) {
    const provider = async () => {
      try {
        const { data } = await client.auth.getUser();
        if (!data?.user?.id) return null;
        const r = await client.from('user_settings').select('value').eq('user_id', data.user.id)
          .eq('key', 'stock_fundamentals_v1').maybeSingle();
        return r.error ? null : typeof r.data?.value === 'string' ? JSON.parse(r.data.value) : r.data?.value;
      } catch (_) { return null; }
    };
    return issuerLoad ??= Promise.all([...issuerTables.map(async t => [t, await read(client, t)]),
      provider().then(cache => ['providerFundamentals', cache])]).then(Object.fromEntries).finally(() => { issuerLoad = null; });
  }
  const financialFields = ['eps','bvps','divYield','payoutRatio','roe','netIncome','fcfTotal',
    'fcfPerShare','sharesOutstanding','currentPrice','netIncomeByYear'];
  const hasFinancials = row => financialFields.some(key => Number.isFinite(row[key]) ||
    (Array.isArray(row[key]) && row[key].length > 0));
  const hasEvents = row => Array.isArray(row.dividends) && Array.isArray(row.splits);
  function providerTimestamps(row, fetchedAt, migrated = false) {
    function stamp(key, present) {
      if (!present) return null;
      // Legacy rows were written as one batch. Stamp them before a later batch
      // changes the cache-level date, including rows absent from that batch.
      const value = Object.hasOwn(row, key) ? row[key] : migrated ? null : fetchedAt;
      return Number.isFinite(Date.parse(value)) ? value : null;
    }
    return { dpsFetchedAt: stamp('dpsFetchedAt', Number.isFinite(row.dps)),
      eventsFetchedAt: stamp('eventsFetchedAt', hasEvents(row)),
      financialsFetchedAt: stamp('financialsFetchedAt', hasFinancials(row)) };
  }
  function mergeProviderCache(previous, next) {
    if (!Number.isFinite(Date.parse(next?.fetchedAt)) || !next.bySymbol) return null;
    const bySymbol = Object.fromEntries(Object.entries(previous?.bySymbol || {}).filter(([, old]) => old)
      .map(([ticker, old]) => [ticker, { ...old, ...providerTimestamps(old, previous.fetchedAt, previous.schemaVersion === 2) }]));
    let successes = 0;
    for (const [ticker, fresh] of Object.entries(next.bySymbol)) {
      if (!fresh) continue;
      const old = bySymbol[ticker] || {};
      const on = { ...old, errors: fresh.errors };
      const mayUpdate = at => !at || Date.parse(next.fetchedAt) > Date.parse(at);
      const summary = !fresh.errors?.financials && !fresh.errors?.fatal;
      const financial = summary && hasFinancials(fresh) && mayUpdate(old.financialsFetchedAt);
      const dps = summary && Number.isFinite(fresh.dps) && mayUpdate(old.dpsFetchedAt);
      const events = !fresh.errors?.dividends && !fresh.errors?.fatal && hasEvents(fresh) && mayUpdate(old.eventsFetchedAt);
      if (financial || dps || events) {
        successes++;
        on.currency = fresh.currency ?? old.currency;
      }
      if (financial) {
        for (const key of financialFields) on[key] = fresh[key] ?? null;
        on.financialsFetchedAt = next.fetchedAt;
      }
      if (dps) Object.assign(on, { dps: fresh.dps, dpsFetchedAt: next.fetchedAt });
      if (events) Object.assign(on, { dividends: fresh.dividends, splits: fresh.splits, eventsFetchedAt: next.fetchedAt });
      bySymbol[ticker] = { ...on, ...providerTimestamps(on, null) };
    }
    if (!successes) return null;
    const fetchedAt = [previous?.fetchedAt, next.fetchedAt].filter(at => Number.isFinite(Date.parse(at)))
      .sort((a,b) => Date.parse(a) - Date.parse(b)).at(-1);
    return { ...next, fetchedAt, schemaVersion: 2, bySymbol };
  }
  function providerIncome(rows, cache, asOf) {
    const time = Date.parse(cache?.fetchedAt);
    const observed = Number.isFinite(time) ? new Date(time + 3 * 3600000).toISOString().slice(0, 10) : null;
    const usableCache = /^yahoo:quoteSummary\+chart$/.test(cache?.source || '') && observed && observed <= asOf;
    const age = stamp => {
      const t = Date.parse(stamp);
      if (!Number.isFinite(t)) return null;
      const observedDay = new Date(t + 3 * 3600000).toISOString().slice(0, 10);
      return observedDay > asOf ? null : (Date.parse(asOf) - Date.parse(observedDay)) / dayMs;
    };
    const isStale = days => days === null || days > 7;
    const prior = new Date(asOf);
    prior.setUTCFullYear(prior.getUTCFullYear() - 1);
    const from = prior.toISOString().slice(0, 10);
    const entries = rows.filter(r => r.shares > 0).map(r => {
      const vendor = usableCache ? cache.bySymbol?.[r.ticker] : null;
      const dps = vendor?.currency === 'SAR' && Number.isFinite(vendor.dps) && vendor.dps > 0 ? vendor.dps : null;
      const stamps = providerTimestamps(vendor || {}, cache?.fetchedAt, cache?.schemaVersion === 2);
      const dpsAge = age(stamps.dpsFetchedAt), eventsAge = age(stamps.eventsFetchedAt);
      const events = vendor?.currency === 'SAR' && Array.isArray(vendor.dividends) ?
        vendor.dividends.filter(d => iso(d.date) && d.date > from && d.date <= asOf &&
          Number.isFinite(d.amount) && d.amount > 0) : [];
      const chartDps = events.length ? events.reduce((sum, e) => sum + e.amount, 0) : null;
      const conflict = dps !== null && ((r.forwardDps != null && Math.abs(dps - r.forwardDps) > 0.01) ||
        (vendor.dividends?.length > 0 && chartDps === null));
      return { ticker: r.ticker, approved: r.forward, approvedQuality: r.forward == null ? 'missing' : 'official',
        dps, ...stamps, dpsAge, eventsAge, financialsAge: age(stamps.financialsFetchedAt),
        estimate: dps === null ? null : r.shares * dps,
        quality: dps === null ? 'missing' : conflict ? 'conflicting' : isStale(dpsAge) ? 'stale' : 'provider',
        chartDps, chartSubtotal: chartDps === null ? null : r.shares * chartDps,
        chartQuality: chartDps === null ? 'missing' :
          isStale(eventsAge) ? 'stale' : 'estimated' };
    });
    const usable = entries.filter(r => r.quality === 'provider');
    const old = entries.filter(r => r.quality === 'stale');
    return { entries, source: usableCache ? cache.source : null, fetchedAt: usableCache ? cache.fetchedAt : null,
      covered: usable.length, expected: entries.length,
      subtotal: usable.length ? usable.reduce((sum, r) => sum + r.estimate, 0) : null,
      staleCovered: old.length, staleSubtotal: old.length ? old.reduce((sum, r) => sum + r.estimate, 0) : null };
  }
  function providerIncomeSummary(m) {
    if (!m?.expected) return '';
    const formatted = m.subtotal === null ? 'غير متاح' : m.subtotal.toFixed(2) + ' ر.س';
    const source = m.source ? ' · Yahoo Finance · آخر دفعة جلب ' + m.fetchedAt.slice(0, 10) : '';
    return 'تقدير الدخل السنوي من DPS المزود للحيازات المغطاة: ' + formatted +
      ' · التغطية ' + m.covered + '/' + m.expected + source +
      (m.staleCovered ? ' · تقديرات قديمة ' + m.staleSubtotal.toFixed(2) + ' ر.س (' + m.staleCovered + '/' + m.expected + ')' : '');
  }
  async function portfolioTable(client, table, { includeArchived = false } = {}) {
    try {
      const auth = await client.auth.getUser();
      const uid = auth.data?.user?.id;
      if (!uid) return { data: null, error: { message: 'جلسة المستخدم غير متاحة' } };
      const result = await read(client, table, uid);
      return { data: includeArchived ? result.rows : result.rows?.filter(r => !r.is_archived),
        error: result.error && { message: result.error } };
    } catch (error) { return { data: null, error }; }
  }
  function view(result) {
    const esc = v => String(v ?? '—').replace(/[&<>"']/g, c =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const rows = Object.entries(result.metrics).flatMap(([key, m]) => ['dpsGrowth', 'fixedHoldingsGrowth'].includes(key)
      ? Object.entries(m).map(([y, v]) => [key === 'dpsGrowth'
        ? `متوسط نمو DPS المرجّح بالقيمة الحالية (${y} سنة)`
        : `نمو دخل التوزيعات لحيازات ثابتة (${y} سنة)`, v, '%'])
      : [[names[key], m, ['received', 'announced', 'ttm', 'forward'].includes(key) ? ' ر.س' : '%']]);
    return '<table><thead><tr><th>المؤشر</th><th>القيمة</th><th>الحالة</th><th>التغطية</th><th>المصدر</th><th>الفترة</th></tr></thead><tbody>' +
      rows.map(([label, m, unit]) => '<tr>' + [label, m.value == null ? 'غير مكتمل' : m.value.toFixed(2) + unit,
        statusLabel[m.status] || 'غير مكتمل', (100 * m.coverage).toFixed(1) + '%', m.source, `${m.from || '—'} → ${m.through || '—'}`]
        .map(v => '<td>' + esc(v) + '</td>').join('') + '</tr>').join('') + '</tbody></table>' +
      (result.providerIncome?.expected ? '<p>' + esc(providerIncomeSummary(result.providerIncome)) + '</p>' : '');
  }
  function forwardView(result) {
    return { total: result.metrics.forward.value, stale: [],
      breakdown: result.rows.filter(r => r.forward != null).map(r => ({
        ...r, projected: r.forward, dps: r.forwardDps, currentShares: r.shares, isStale: false,
        freq: 1, freqLabel: 'تقدير سنوي موثق',
      })) };
  }
  async function portfolioEvidence(client) {
    const response = await portfolioTable(client, 'portfolio_audit_evidence');
    return response.data?.length === 1 ? response.data[0] : null;
  }
  function returnMetric(input, proof) {
    const asOf = input.asOf || day();
    const openingVerified = proof?.verified === true && proof.source_url && proof.through >= asOf;
    const opening = openingVerified && {
      date: proof.from, cash: proof.opening_cash,
      investments: proof.opening_positions_zero === true ? 0 : proof.opening_investment_value,
    };
    const verified = openingVerified &&
      proof.opening_positions_zero === true && (input.transactions || []).every(t => t.is_archived || t.date >= proof.from) &&
      (input.cashflows || []).every(t => t.is_archived || t.date >= proof.from);
    const accounting = FinancialEngine.reconcile({ ...input, asOf, openingCash: verified ? proof.opening_cash : null });
    const result = FinancialEngine.portfolioXirr({ ...input, asOf, opening, accounting, brokerVerified: !!verified });
    const alternative = verified && accounting.cash.implied != null && accounting.cash.difference != null &&
      Math.abs(accounting.cash.difference) > 0.01
      ? FinancialEngine.portfolioXirr({ ...input, asOf, opening, cash: accounting.cash.implied }) : null;
    return { ...result, accounting, cashSensitivity: alternative ? { impliedCash: accounting.cash.implied,
      alternativeXirr: alternative.value, effect: result.value == null || alternative.value == null
        ? null : alternative.value - result.value } : null };
  }
  function decisionInputs(holdings, sources, decisions = {}, planned = [], asOf = day()) {
    const { rows, plannedRows } = fromSources(holdings, sources, { planned, asOf });
    const entries = [...rows, ...plannedRows].map(row => {
      const review = FinancialEngine.companyReview(sources?.company_financial_reviews?.rows, row.ticker, asOf);
      const context = { ...decisions[row.ticker], asOf };
      return [row.ticker, { review, row, sustainability: FinancialEngine.sustainabilityStatus(review, row),
        valuationApproved: FinancialEngine.valuationApproved(review, row, context),
        allowed: FinancialEngine.mayAllocate(review, row, context) }];
    });
    return Object.fromEntries(entries);
  }
  async function plannedQuotes(client, holdings, stocks) {
    const held = new Set(holdings.map(h => h.ticker));
    const tickers = [...new Set(stocks.filter(h => !held.has(h.ticker)).map(h => h.ticker))];
    if (!tickers.length) return {};
    try {
      const { data, error } = await client.functions.invoke('update-prices', { body: { tickers, readOnly: true } });
      return error ? {} : Object.fromEntries(tickers.map(ticker => [ticker, {
        current_price: data?.prices?.[ticker], price_as_of: data?.marketDates?.[ticker],
      }]));
    } catch (_) { return {}; }
  }
  function mergeMarketHistory(start, legacy, response, source) {
    const calendar = response?.calendar;
    if (!calendar || !iso(calendar.from) || !iso(calendar.through) || !iso(calendar.lastSession) ||
        calendar.lastSession > calendar.through || !Array.isArray(calendar.closed)) return legacy;
    const closed = new Set(calendar.closed);
    const isSession = d => iso(d) && d >= calendar.from && d <= calendar.lastSession &&
      new Date(d).getUTCDay() < 5 && !closed.has(d);
    const range = from => {
      const days = [];
      for (let t = Date.parse(from); t <= Date.parse(calendar.lastSession); t += dayMs) {
        const d = new Date(t).toISOString().slice(0, 10);
        if (isSession(d)) days.push(d);
      }
      return days;
    };
    const points = (series, from) => {
      const out = new Map(), ambiguous = new Set();
      for (const [d, p] of series?.p || []) {
        if (!isSession(d) || d < from || !Number.isFinite(p) || p <= 0 || ambiguous.has(d)) continue;
        if (out.has(d) && out.get(d) !== p) {
          out.delete(d);
          ambiguous.add(d);
        } else out.set(d, p);
      }
      return out;
    };
    const bySymbol = { ...legacy?.bySymbol }, gaps = {};
    let covered = 0;
    for (const [ticker, from] of start) {
      const expected = from < calendar.from ? [] : range(from);
      const old = legacy?.bySymbol?.[ticker];
      const cached = points(old, from);
      const candidates = response.series?.[ticker] || [];
      let best = null;
      for (const next of candidates) {
        if (next.basis !== 'as_traded') continue;
        const incoming = points(next, from);
        if (!incoming.size) continue;
        const first = [...incoming.keys()].sort()[0];
        const overlap = [...incoming].filter(([d]) => cached.has(d));
        const samePrices = overlap.every(([d, p]) => Math.abs(p - cached.get(d)) <= 0.011);
        // Use the Yahoo Close cache only where verified action coverage excludes
        // changes to the share basis and an overlap independently agrees.
        const coveredActions = source.company_financial_coverage?.rows?.some(r => r.ticker === ticker &&
          r.kind === 'actions' && r.verification === 'verified' && r.period_from <= from &&
          r.period_through >= calendar.lastSession && r.source_url);
        const noActions = coveredActions && Array.isArray(source.company_actions?.rows) &&
          !source.company_actions.rows.some(r => r.ticker === ticker && r.effective_date >= from &&
            r.effective_date <= calendar.lastSession && r.status !== 'cancelled');
        const oldBasis = old?.basis || legacy?.basis;
        const canJoin = samePrices && (oldBasis === 'as_traded' ||
          ((!oldBasis || oldBasis === 'provider_close') && noActions && overlap.length >= 3));
        const joined = new Map(canJoin ? [...cached].filter(([d]) => d < first) : []);
        for (const [d, p] of incoming) joined.set(d, p);
        const missing = expected.filter(d => !joined.has(d));
        if (!best || missing.length < best.missing.length) best = { joined, missing, source: next.source };
      }
      if (best && expected.length >= 2 && !best.missing.length) {
        const p = [...best.joined].sort(([a], [b]) => a.localeCompare(b));
        bySymbol[ticker] = { p, last: calendar.lastSession, basis: 'as_traded', source: best.source };
        covered++;
      } else {
        const missing = best?.missing ?? expected;
        gaps[ticker] = { count: expected.length ? missing.length : null, first: missing[0] ?? null,
          last: missing.at(-1) ?? null };
      }
    }
    return { ...legacy, bySymbol, marketCoverage: { covered, expected: start.size, gaps, through: calendar.lastSession } };
  }
  async function marketPriceHistory(client, transactions, legacy, sources) {
    const start = new Map();
    for (const trade of transactions || []) {
      if (!trade.is_archived && trade.ticker && iso(trade.date) &&
          (!start.has(trade.ticker) || trade.date < start.get(trade.ticker))) start.set(trade.ticker, trade.date);
    }
    if (!start.size) return legacy;
    try {
      const response = await client.rpc('market_raw_history', { p_tickers: [...start.keys()],
        p_from: [...start.values()].sort()[0] });
      if (response.error || !response.data) return legacy;
      return mergeMarketHistory(start, legacy, response.data, sources || await issuer(client));
    } catch (_) { return legacy; }
  }
  return { day, names, statusLabel, read, issuer, portfolioTable, portfolioEvidence, fromSources, view,
    forwardView, decisionInputs, returnMetric, plannedQuotes, marketPriceHistory, qualityLabel, providerIncomeSummary,
    mergeProviderCache, providerTimestamps };
})();
