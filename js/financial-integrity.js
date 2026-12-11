/* All personal sources are scoped to the authenticated user. */
(async function financialIntegrityPage() {
  const user = await requireAuth();
  if (!user) return;
  const get = id => document.getElementById('integrity-' + id);
  const keys = ['holdings', 'transactions', 'dividends', 'cashflow_entries', 'portfolio_cash'];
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
    const result = FinancialData.fromSources(data.holdings, issuer, input);
    const xirr = FinancialEngine.portfolioXirr(input);
    const check = FinancialEngine.reconcile(input);
    get('metrics').innerHTML = FinancialData.view({ metrics: { ...result.metrics, xirr } });
    const decisions = FinancialData.decisionInputs(data.holdings, issuer);
    table('companies', ['الرمز', 'دخل TTM', 'دخل Forward', 'المعلنة المستحقة', 'الاستدامة', 'القيمة العادلة'], result.rows.map(r => {
      const review = decisions[r.ticker]?.review;
      const label = { incomplete: 'غير مكتمل', pass: 'اجتاز', watch: 'مراقبة', fail: 'لم يجتز', verified: 'موثق' };
      return [r.ticker, amount(r.ttm), amount(r.forward), amount(r.announced),
        label[review?.sustainability], label[review?.valuation]];
    }));
    table('announced', ['الرمز', 'التوزيع للسهم', 'الإعلان', 'الأحقية', 'دون أحقية', 'الدفع', 'المصدر'],
      result.rows.flatMap(r => r.announcedEvents.map(d => [r.ticker, amount(d.dps), d.announced_on,
        d.eligible_on, d.ex_on, d.paid_on, d.source_url])));
    get('cash').textContent = 'النقد المسجل ' + amount(check.cash.recorded) +
      ' · النقد المستنتج بافتراض رصيد افتتاحي صفر ' + amount(check.cash.implied) +
      ' · الفرق ' + amount(check.cash.difference) + ' · المطابقة مع الوسيط معلقة';
    const holdingDiffs = check.holdingDiffs;
    if (holdingDiffs?.length) table('holdings', ['الرمز', 'فرق الأسهم', 'فرق التكلفة'], holdingDiffs.map(r =>
      [r.ticker, r.shares, amount(r.cost)]));
    else get('holdings').textContent = holdingDiffs ? 'الحيازات مطابقة لدفتر التطبيق' : 'مطابقة الحيازات غير متاحة';
    const transactions = check.transactionMismatches;
    get('transactions-status').textContent = transactions ? transactions.length + ' اختلافاً · ' +
      check.oversells.length + ' عملية بيع تتجاوز الرصيد المعاد بناؤه' : 'الفحص غير متاح';
    if (transactions) table('transactions', ['التاريخ', 'الرمز', 'النوع', 'الإجمالي المسجل', 'الإجمالي حسب الحقول', 'الفرق'],
      transactions.map(r => [r.date, r.ticker, r.type, amount(r.total), amount(r.expected), amount(r.difference)]));
    table('sources', ['المصدر', 'الصفوف', 'آخر تحديث في السجل', 'الحالة'], Object.entries({ ...personal, ...issuer })
      .map(([key, r]) => [key, r.rows?.length, r.rows?.map(x => x.source_updated_at || x.updated_at ||
        x.created_at || x.date).filter(Boolean).sort().at(-1), r.error || 'مقروء']));
    get('conflicts').textContent = 'خط الأساس 11 ديسمبر 2026 · التصدير 10,878.01 واللوحة 10,689.07. ' +
      'الرياض 153.04 والإنماء 35.90 ريال. جدوى ريت 4342 ظهر في نطاق سعر التجميع مع تقييم سابق يشير إلى ضعف التغطية. ' +
      'هذه نتائج المقارنة المحفوظة لخط الأساس. مصدر الحساب مشترك في هذا الإصدار.';
    get('status').textContent = 'تاريخ القياس ' + input.asOf;
    try {
      const testResponse = await fetch('data/financial-integrity-tests.json', { cache: 'no-store' });
      if (!testResponse.ok) throw Error();
      const tests = await testResponse.json();
      get('tests').textContent = `${tests.date} · ${tests.passed} ناجح · ${tests.failed} فاشل · ${tests.scope}`;
    } catch {
      get('tests').textContent = 'نتائج الاختبارات غير مرفقة بهذا الإصدار';
    }
  } catch {
    get('status').textContent = 'تعذّر حساب سلامة البيانات';
  }
})();
