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
    return FinancialEngine.calculate({ holdings, asOf: day(), ...input,
      companyDividends: source.company_dividends?.rows,
      companyActions: source.company_actions?.rows, coverage: source.company_financial_coverage?.rows });
  }
  async function issuer(client) {
    return issuerLoad ??= Promise.all(issuerTables.map(async t => [t, await read(client, t)]))
      .then(Object.fromEntries).finally(() => { issuerLoad = null; });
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
        .map(v => '<td>' + esc(v) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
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
  async function marketPriceHistory(client, transactions, legacy) {
    const start = new Map();
    for (const trade of transactions || []) {
      if (!trade.is_archived && trade.ticker && trade.date &&
          (!start.has(trade.ticker) || trade.date < start.get(trade.ticker))) start.set(trade.ticker, trade.date);
    }
    if (!start.size) return legacy;
    try {
      const response = await client.rpc('market_raw_history', { p_tickers: [...start.keys()],
        p_from: [...start.values()].sort()[0] });
      const daily = response.data;
      if (response.error || !daily || ![...start].every(([t, from]) =>
        daily[t]?.basis === 'as_traded' && daily[t].p.length >= 2 && daily[t].p[0][0] <= from &&
        (!legacy?.bySymbol?.[t]?.last || daily[t].last >= legacy.bySymbol[t].last))) return legacy;
      return { bySymbol: daily, basis: 'as_traded' };
    } catch (_) { return legacy; }
  }
  return { day, names, statusLabel, read, issuer, portfolioTable, portfolioEvidence, fromSources, view,
    forwardView, decisionInputs, returnMetric, plannedQuotes, marketPriceHistory };
})();
