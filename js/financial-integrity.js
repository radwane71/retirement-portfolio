/* All personal sources are scoped to the authenticated user. */
(async function financialIntegrityPage() {
  const user = await requireAuth();
  if (!user) return;
  const get = id => document.getElementById('integrity-' + id);
  const keys = ['holdings', 'transactions', 'dividends', 'cashflow_entries', 'portfolio_cash', 'portfolio_audit_evidence'];
  const amount = value => value == null ? 'غير متاح' : Number(value).toFixed(2);
  function table(id, headings, rows) {
    const element = document.createElement('table');
    const insert = (target, values, tag) => {
      const row = target.insertRow();
      values.forEach(v => {
        const cell = document.createElement(tag);
        cell.textContent = v ?? '—';
        row.append(cell);
      });
    };
    insert(element.createTHead(), headings, 'th');
    const body = element.createTBody();
    rows.forEach(row => insert(body, row, 'td'));
    get(id).replaceChildren(element);
  }
  document.getElementById('financial-integrity').hidden = false;
  try {
    const [issuer, personal] = await Promise.all([
      FinancialData.issuer(supabaseClient),
      Promise.all(keys.map(async key => [key, await FinancialData.read(supabaseClient, key, user.id)])).then(Object.fromEntries),
    ]);
    const data = Object.fromEntries(keys.map(key => [key, personal[key].rows]));
    const cash = data.portfolio_cash?.length === 1 ? data.portfolio_cash[0].amount : null;
    const input = { holdings: data.holdings, transactions: data.transactions, dividends: data.dividends,
      cashflows: data.cashflow_entries, cash, asOf: FinancialData.day(), solve: computeXIRR };
    const proof = data.portfolio_audit_evidence?.length === 1 ? data.portfolio_audit_evidence[0] : null;
    const result = FinancialData.fromSources(data.holdings, issuer, { ...input, transactionCoverage: proof });
    const xirr = FinancialData.returnMetric(input, proof);
    const check = xirr.accounting;
    get('metrics').innerHTML = FinancialData.view({ metrics: { ...result.metrics, xirr } });
    const decisions = FinancialData.decisionInputs(data.holdings, issuer);
    table('companies', ['الرمز', 'دخل TTM', 'دفعات موثقة في النافذة، ر.س لكل سهم وقت الدفع', 'دخل الدفعات القابلة للمقارنة',
      'آخر اطلاع على الدفعات', 'دخل Forward',
      'تاريخ سعر السوق', 'الاستدامة', 'القيمة العادلة'], result.rows.map(r => {
      const decision = decisions[r.ticker];
      const label = { incomplete: 'غير مكتمل', pass: 'اجتاز', watch: 'مراقبة', fail: 'لم يجتز' };
      const review = decision?.review;
      const observed = r.observedTtm;
      return [r.ticker, amount(r.ttm), observed ? observed.rawDps.toFixed(4) + ' · ' + observed.count : '—',
        observed?.comparableIncome == null ? '—' : amount(observed.comparableIncome) + ' · ' + observed.comparableCount,
        observed?.lastObservedOn, amount(r.forward), r.price.marketDay || 'غير موثق',
        label[decision?.sustainability], review?.valuation === 'verified'
          ? (review.valid_until >= input.asOf ? 'دليل تقييم مسجل' : 'انتهت صلاحية التقييم') : 'غير مكتمل'];
    }));
    const entitlementRows = [
      ...result.entitlements.receivables.map(d => [d, 'مستحق مثبت']),
      ...result.entitlements.future.map(d => [d, 'أحقية مستقبلية']),
      ...result.entitlements.settled.map(d => [d, 'مطابق لدفعة مستلمة']),
      ...result.entitlements.unresolved.map(d => [d, d.reason === 'receipt-reconciliation-pending' ? 'مطابقة الدفعة معلّقة' : 'أحقية غير مكتملة']),
    ];
    table('announced', ['الرمز', 'الحالة', 'التوزيع للسهم', 'أحقية المستثمر', 'الدفع', 'المصدر'],
      entitlementRows.map(([d, state]) => [d.ticker, state, amount(d.dps), amount(d.amount), d.paid_on, d.source_url]));
    get('cash').textContent = FinancialData.statusLabel[check.cash.status] + ' · النقد المسجل ' + amount(check.cash.recorded) +
      (check.cash.assumedZeroOpening ? ' · النقد المستنتج بافتراض رصيد افتتاحي صفر ' : ' · النقد المستنتج ') +
      amount(check.cash.implied) + ' · الفرق ' + amount(check.cash.difference) +
      (xirr.cashSensitivity ? ' · XIRR بالنقد المستنتج ' + amount(xirr.cashSensitivity.alternativeXirr) + '%' : '') +
      (xirr.npvResidual != null ? ' · متبقي NPV ' + amount(xirr.npvResidual) : '');
    const holdingDiffs = check.holdingDiffs;
    const costs = new Map(result.rows.map(r => [r.ticker, r.costCheck]));
    if (holdingDiffs?.length) table('holdings', ['الرمز', 'فرق الأسهم', 'التكلفة المسجلة', 'التكلفة حسب الدفتر', 'فرق التكلفة'], holdingDiffs.map(r =>
      [r.ticker, r.shares, amount(costs.get(r.ticker)?.recorded), amount(costs.get(r.ticker)?.ledger), amount(r.cost)]));
    else get('holdings').textContent = holdingDiffs ? 'الحيازات مطابقة لدفتر التطبيق' : 'مطابقة الحيازات غير متاحة';
    const transactions = check.transactionMismatches;
    get('transactions-status').textContent = transactions ? transactions.length + ' اختلافاً · ' +
      check.oversells.length + ' عملية بيع تتجاوز الرصيد · ' + check.orderAmbiguities.length +
      ' مجموعة معاملات بلا ترتيب تنفيذ مثبت' : 'الفحص غير متاح';
    if (transactions) table('transactions', ['التاريخ', 'الرمز', 'النوع', 'الإجمالي المسجل', 'الإجمالي حسب الحقول', 'الفرق'],
      transactions.map(r => [r.date, r.ticker, r.type, amount(r.total), amount(r.expected), amount(r.difference)]));
    table('sources', ['المصدر', 'الصفوف', 'آخر تحديث معروف', 'آخر اطلاع', 'الحالة'], Object.entries({ ...personal, ...issuer })
      .map(([key, r]) => [key, r.rows?.length, r.rows?.map(x => x.source_updated_at || x.updated_at ||
        x.created_at || x.date).filter(Boolean).sort().at(-1),
        r.rows?.map(x => x.observed_on).filter(Boolean).sort().at(-1), r.error || 'مقروء']));
    const feed = await supabaseClient.rpc?.('company_feed_health').catch(() => null);
    if (feed?.data?.length) table('feed-health', ['المصدر', 'آخر محاولة', 'آخر نجاح', 'آخر تغيير', 'الحالة'],
      feed.data.map(r => [r.feed, r.last_checked_at, r.last_success_at, r.last_change_at,
        r.failed ? 'فشل آخر اتصال · آخر بيانات محفوظة' : 'تم الاتصال']));
    else get('feed-health').textContent = 'لا توجد نتائج اتصال متاحة لهذه البيئة';
    get('conflicts').textContent = 'خط الأساس 11 ديسمبر 2026 · التصدير 10,878.01 واللوحة 10,689.07. ' +
      'الرياض 153.04 والإنماء 35.90 ريال. جدوى ريت 4342 ظهر في نطاق سعر التجميع مع تقييم سابق يشير إلى ضعف التغطية. ' +
      'هذه نتائج المقارنة المحفوظة لخط الأساس. مصدر الحساب مشترك في هذا الإصدار.';
    get('status').textContent = 'تاريخ القياس ' + input.asOf;
    try {
      const testResponse = await fetch('data/financial-integrity-tests.json', { cache: 'no-store' });
      if (!testResponse.ok) throw Error();
      const tests = await testResponse.json();
      if (!/^[0-9a-f]{40}$/.test(tests.commit) || !tests.assets?.length || !globalThis.crypto?.subtle) throw Error();
      for (const asset of tests.assets) {
        if (!/^(?:js\/financial-(?:data|engine|integrity)\.js|financial-integrity\.html)$/.test(asset.path)) throw Error();
        const response = await fetch(asset.path, { cache: 'no-store' });
        if (!response.ok) throw Error();
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await response.arrayBuffer())))
          .map(n => n.toString(16).padStart(2, '0')).join('');
        if (hash !== asset.sha256) throw Error();
      }
      get('tests').textContent = `${tests.commit.slice(0, 12)} · ${tests.date} · ${tests.passed} ناجح · ${tests.failed} فاشل`;
    } catch {
      get('tests').textContent = 'نتائج الاختبارات غير مرفقة بهذا الإصدار';
    }
  } catch {
    get('status').textContent = 'تعذّر حساب سلامة البيانات';
  }
})();
