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
    get('provider-summary').textContent = FinancialData.providerIncomeSummary(result.providerIncome);
    const quality = FinancialData.qualityLabel;
    const fetched = (stamp, age) => stamp && (age == null ? stamp : `${stamp} · العمر ${age} يوم`);
    table('provider-income', ['الرمز', 'دخل Forward الموثق', 'DPS المزود', 'تقدير المزود السنوي',
      'جودة التقدير', 'جلب DPS', 'جلب الأحداث', 'جلب الأساسيات', 'مجموع أحداث المزود المرصودة × الأسهم',
      'جودة مجموع الأحداث'], result.providerIncome.entries.map(r =>
      [r.ticker, amount(r.approved), r.dps, amount(r.estimate), quality[r.quality],
        fetched(r.dpsFetchedAt,r.dpsAge), fetched(r.eventsFetchedAt,r.eventsAge),
        fetched(r.financialsFetchedAt,r.financialsAge), amount(r.chartSubtotal), quality[r.chartQuality]]));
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
      .filter(([, r]) => r && 'rows' in r)
      .map(([key, r]) => [key, r.rows?.length, r.rows?.map(x => x.source_updated_at || x.updated_at ||
        x.created_at || x.date).filter(Boolean).sort().at(-1),
        r.rows?.map(x => x.observed_on).filter(Boolean).sort().at(-1), r.error || 'مقروء']));
    const feed = await Promise.resolve(supabaseClient.rpc?.('company_feed_health')).catch(() => null);
    if (feed?.data?.length) table('feed-health', ['المصدر', 'آخر محاولة', 'آخر نجاح', 'آخر تغيير', 'الحالة'],
      feed.data.map(r => [r.feed, r.last_checked_at, r.last_success_at, r.last_change_at,
        r.failed ? 'فشل آخر اتصال · آخر بيانات محفوظة' : 'تم الاتصال']));
    else get('feed-health').textContent = 'لا توجد نتائج اتصال متاحة لهذه البيئة';
    const refresh = get('refresh-market');
    refresh.addEventListener('click', async () => {
      refresh.disabled = true;
      try {
        const response = await supabaseClient.rpc('request_market_refresh');
        if (response.error) throw response.error;
        get('market-message').textContent = response.data
          ? 'أُضيف الطلب إلى قائمة التحديث على الخادم.'
          : 'هناك طلب جارٍ أو أُرسل طلب خلال آخر 15 دقيقة.';
      } catch (_) {
        get('market-message').textContent = 'تعذّر إرسال الطلب في هذه البيئة.';
      } finally { refresh.disabled = false; }
    });
    try {
      const [runs, conflicts, dividendConflicts, historical] = await Promise.all([
        supabaseClient.rpc('market_refresh_health'), supabaseClient.rpc('market_price_conflicts'),
        supabaseClient.rpc('market_dividend_conflicts'),
        FinancialData.marketPriceHistory(supabaseClient, data.transactions, null, issuer),
      ]);
      if (runs.error) throw runs.error;
      const fields = { ok:'نجاح', partial:'جزئي', failed:'فشل', unconfigured:'غير مهيأة' };
      table('market-status', ['المهمة', 'المصدر', 'الحالة', 'آخر نجاح', 'آخر فشل', 'سجلات أضيفت أو حُدثت',
        'التغطية', 'أحدث جلسة في آخر جلب ناجح', 'عمر آخر جلسة بالأيام', 'سبب الفشل أو تفاصيل الجلب'],
      (runs.data || []).map(r => [r.task, r.source, fields[r.state], r.last_success, r.last_failure, r.changed,
        r.expected ? (100 * r.covered / r.expected).toFixed(1) + '%' : '—', r.latest_session,
        r.latest_session ? (Date.parse(input.asOf) - Date.parse(r.latest_session)) / 86400000 : null, r.detail]));
      const coverage = historical?.marketCoverage;
      if (coverage) {
        get('market-history').textContent = 'تغطية الإغلاقات المحفوظة بالخادم حتى ' + coverage.through +
          ' · ' + coverage.covered + '/' + coverage.expected;
        if (Object.keys(coverage.gaps).length) {
          const caption = document.createElement('p');
          caption.textContent = get('market-history').textContent;
          table('market-history', ['الرمز', 'جلسات مفقودة', 'أول جلسة مفقودة', 'آخر جلسة مفقودة'],
            Object.entries(coverage.gaps).map(([ticker, d]) => [ticker, d.count, d.first, d.last]));
          get('market-history').prepend(caption);
        }
      }
      if (conflicts.data?.length) table('market-conflicts', ['الرمز', 'الجلسة', 'إغلاق Q4', 'إغلاق SAHMK'],
        conflicts.data.map(r => [r.ticker, r.session_date, amount(r.q4_close), amount(r.sahmk_close)]));
      if (dividendConflicts.data?.length) table('market-dividend-conflicts',
        ['الرمز', 'تاريخ الدفع', 'توزيع السهم المراجع', 'توزيع السهم الوارد من Q4'],
        dividendConflicts.data.map(r => [r.ticker, r.paid_on, Number(r.reviewed_dps).toFixed(4), Number(r.vendor_dps).toFixed(4)]));
    } catch (_) {
      get('market-status').textContent = 'سجل جلب الأسعار غير متاح في هذه البيئة.';
    }
    if (user.app_metadata?.is_admin === true) {
      const settings = await supabaseClient.from('market_refresh_settings').select('task,interval_minutes');
      if (!settings.error && settings.data?.length) {
        const form = get('market-intervals');
        const taskLabels = { quotes:'الأسعار', closes:'الإغلاقات', announcements:'التوزيعات والإعلانات',
          actions:'إجراءات رأس المال', fundamentals:'الأساسيات', reconcile:'المقارنة' };
        for (const row of settings.data) {
          const label = document.createElement('label');
          label.textContent = taskLabels[row.task] || row.task;
          const input = document.createElement(row.task === 'quotes' ? 'select' : 'input');
          input.name = row.task;
          if (row.task === 'quotes') {
            input.add(new Option('أربع مرات في جلسة التداول', '90'));
            input.add(new Option('مرة بعد الإغلاق', '1440'));
          } else Object.assign(input, { type:'number', min:'5', max:'525600', required:true });
          input.value = String(row.interval_minutes);
          label.append(input);
          get('market-fields').append(label);
        }
        form.hidden = false;
        form.addEventListener('submit', async event => {
          event.preventDefault();
          try {
            const response = await supabaseClient.rpc('set_market_refresh_intervals',
              { p_intervals:Object.fromEntries(new FormData(form)) });
            if (response.error) throw response.error;
            get('market-message').textContent = 'حُفظت فترات التحديث.';
          } catch (_) { get('market-message').textContent = 'تعذّر حفظ الفترات.'; }
        });
      }
    }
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
