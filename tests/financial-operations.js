const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');
const root = path.resolve(process.env.THARWA_AUDIT_CHECKOUT || path.join(__dirname, '..'));
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const E = require(path.join(root, 'js/financial-engine.js'));
const asOf = '2026-12-11';
const holding = { ticker: '1010', shares: 100, avg_price: 10, current_price: 16, price_as_of: asOf };
const buy = { id: 'b', ticker: '1010', type: 'buy', date: '2025-12-01', shares: 100, price: 20,
  total: 2000, commission: 0, vat: 0 };
const proof = { verified: true, opening_positions_zero: true, source_url: 'broker:test',
  from: '2025-01-01', through: asOf };
const verified = { ticker: '1010', verification: 'verified', source_url: 'https://www.saudiexchange.sa/fixture',
  observed_on: asOf, source_updated_at: asOf + 'T01:00:00Z' };
const coverage = ['payments', 'actions', 'announcements'].map(kind =>
  ({ ...verified, kind, period_from: '2025-12-01', period_through: asOf }));
const payment = { ...verified, event_key: 'd1', kind: 'payment', status: 'paid', distribution_type: 'regular',
  dps: 1, announced_on: '2026-11-01', eligible_on: '2026-11-10', ex_on: '2026-11-11',
  paid_on: '2026-12-01', share_basis_on: '2026-11-01' };
const plan = { ...verified, kind: 'forward', status: 'estimate', dps: 1, share_basis_on: payment.share_basis_on,
  period_from: '2026-11-01', period_through: '2027-10-31' };
const input = { asOf, holdings: [holding], transactions: [buy], dividends: [], transactionCoverage: proof,
  companyDividends: [payment, plan], companyActions: [], coverage };
const cases = {
  'stored 1000 vs ledger 2000 exposes conflict, never reports 10%; resolved ledger gives 5%': () => {
    const r = E.calculate(input);
    assert.equal(r.metrics.forward.value, 100);
    assert.equal(r.metrics.forwardYoc.value, null);
    assert.equal(r.metrics.ttmYoc.status, 'unreconciled');
    assert.equal(r.rows[0].costCheck.difference, -1000);
    assert.equal(E.calculate({ ...input, holdings: [{ ...holding, avg_price: 20 }] }).metrics.forwardYoc.value, 5);
    const empty = E.calculate({ ...input, transactions: [] });
    assert.equal(empty.metrics.forwardYoc.value, null);
    assert.equal(empty.metrics.forwardYoc.status, 'incomplete');
  },
  'oversell blocks position cost and PnL and blocks apparent zero cash difference': () => {
    const sell = { ...buy, id: 's', type: 'sell', date: '2026-11-20', shares: 101, price: 10, total: 1010 };
    const transactions = [buy, sell];
    const book = E.ledger(transactions, asOf);
    assert.equal(book.oversells.length, 1);
    assert.equal(book.positions['1010'].cost, null);
    assert.equal(E.realizedPnl(book), null);
    const flows = [{ type: 'deposit', amount: 2000, date: '2025-12-11' }];
    const accounting = E.reconcile({ ...input, transactions, cash: 1010, openingCash: 0, cashflows: flows });
    assert.equal(accounting.cash.status, 'unreconciled');
    assert.equal(accounting.cash.implied, null);
    assert.equal(accounting.cash.difference, null);
    const r = E.portfolioXirr({ ...input, cashflows: flows, cash: 1010,
      opening: { date: '2025-12-11', cash: 0, investments: 0 },
      brokerVerified: true, accounting, solve: () => 30.5 });
    assert.equal(r.status, 'unreconciled');
  },
  'unique receipt clears the announced receivable; partial or duplicate receipts remain pending': () => {
    const announced = { ...payment, status: 'announced' };
    const receipt = { id: 'r1', ticker: '1010', date: '2026-12-01', amount: 100 };
    const calculate = (dividends, companyDividends = [announced]) =>
      E.calculate({ ...input, companyDividends, dividends });
    const paid = calculate([receipt]);
    assert.equal(paid.metrics.received.value, 100);
    assert.equal(paid.metrics.announced.value, 0);
    assert.equal(paid.entitlements.settled[0].receipt_id, 'r1');
    for (const r of [calculate([{ ...receipt, amount: 95 }]),
      calculate([receipt, { ...receipt, id: 'r2' }]), calculate([receipt], [announced, { ...announced, event_key: 'd2' }]),
      calculate(null), calculate([])]) {
      assert.equal(r.entitlements.receivables.length, 0);
      assert.equal(r.entitlements.settled.length, 0);
      assert.equal(r.entitlements.unresolved[0].reason, 'receipt-reconciliation-pending');
    }
  },
  'issuer sustainability is independent of the owner cap and valuation validity': () => {
    const review = { ...verified, period_through: '2026-09-30', sustainability: 'pass', valuation: 'verified',
      valuation_id: 'x', valuation_date: asOf, valuation_inputs: '{"eps":2}', valid_until: '2026-12-10' };
    const row = { ttmDps: 1, forwardDps: 1, price: { value: 16 }, changedOn: asOf };
    const context = { asOf, weightAllowed: true, deferredExit: false,
      valuation: { id: 'x', date: asOf, inputs: { eps: 2 } } };
    const expired = E.companyReview([review], '1010', asOf);
    assert.equal(E.sustainabilityStatus(expired, row), 'pass');
    assert.equal(E.mayAllocate(expired, row, context), false);
    assert.equal(E.mayAllocate({ ...expired, valid_until: asOf }, row, { ...context, weightAllowed: false }), false);
    assert.equal(E.sustainabilityStatus({ ...expired, valid_until: asOf }, row), 'pass');
  },
  'targets accept planned Jarir and SABIC Agri-Nutrients only once evidence and quotes are present': async () => {
    const tickers = ['4190', '2020'];
    const perTicker = list => tickers.flatMap(ticker => list.map(r => ({ ...r, ticker })));
    const valuation = { date: asOf, inputs: { eps: 2 } };
    const reviews = perTicker([{ ...verified, period_through: '2026-09-30', valid_until: asOf,
      sustainability: 'pass', valuation: 'verified', valuation_id: '1', valuation_date: asOf,
      valuation_inputs: E.valuationVersion(valuation.inputs) }]);
    const source = { company_dividends: { rows: perTicker([payment, plan]) }, company_actions: { rows: [] },
      company_financial_coverage: { rows: perTicker(coverage) }, company_financial_reviews: { rows: reviews } };
    const target = read('js/targets.js');
    const testTime = Date.parse(asOf + 'T12:00:00Z');
    const FixedDate = class extends Date {
      constructor(...args) { super(...(args.length ? args : [testTime])); }
      static now() { return testTime; }
    };
    const ctx = { FinancialEngine: E, Intl, Date: FixedDate, TG_VAL_STALE_DAYS: 180, holdings: [holding],
      userStocks: tickers.map(ticker => ({ ticker })), tgDeferredExits: {}, tgCapOf: () => 7,
      stockTargets: { 4190: 4, 2020: 4 }, valHistNewestFirst: rows => [...rows], valEntryStamp: () => testTime - 1000 };
    vm.createContext(ctx);
    vm.runInContext(read('js/financial-data.js') + '\n' +
      target.slice(target.indexOf('let targetDecisionData'), target.indexOf('async function loadAll()')) +
      '\nthis.FinancialData = FinancialData; this.run = (s,v,q) => { setTargetDecisionData(s,v,q); return targetDecisionData; };', ctx);
    const valuations = tickers.map(ticker => ({ ...valuation, id: 1, inputs: { eps: 2, ticker } }));
    reviews.forEach(r => { r.valuation_inputs = E.valuationVersion({ eps: 2, ticker: r.ticker }); });
    const quotes = await ctx.FinancialData.plannedQuotes({ functions: { invoke: async (name, request) => {
      assert.equal(name, 'update-prices');
      assert.equal(request.body.readOnly, true);
      return { data: { prices: { 4190: 12, 2020: 100 }, marketDates: { 4190: asOf, 2020: asOf } } };
    } } }, ctx.holdings, ctx.userStocks);
    for (const ticker of tickers) {
      const ready = ctx.run(source, valuations, quotes)[ticker];
      assert.equal(ready.allowed, true);
      assert.equal(ready.row.shares, 0);
      assert.equal(ready.row.forward, null);
      assert.equal(ctx.run(source, valuations, {})[ticker].allowed, false);
    }
  },
  'planned quote Edge handler keeps actual market day and makes no holdings read or write': async () => {
    let handle;
    const visited = [];
    const marketSeconds = Date.parse('2026-08-20T21:30:00Z') / 1000;
    const DateWithClock = class extends Date { static now() { return Date.parse(asOf); } };
    const ctx = {
      Deno: { env: { get: () => 'https://local.test' }, serve: fn => { handle = fn; } },
      Request, Response, Date: DateWithClock, console: { log() {} },
      fetch: async (request, options) => {
        const url = new URL(request);
        visited.push([url.pathname, options?.method]);
        if (url.pathname === '/auth/v1/user') return Response.json({ id: 'u' });
        if (url.hostname === 'fc.yahoo.com') return new Response('');
        if (url.pathname.endsWith('/getcrumb')) return new Response('test');
        if (url.pathname.endsWith('/quote')) {
          assert.equal(url.searchParams.get('symbols'), '4190.SR');
          return Response.json({ quoteResponse: { result: [{ symbol: '4190.SR', regularMarketPrice: 12,
            regularMarketTime: marketSeconds }] } });
        }
        throw Error('Unexpected request ' + url.pathname);
      },
    };
    vm.runInNewContext(stripTypeScriptTypes(read('supabase/functions/update-prices/index.ts')), ctx);
    const r = await handle(new Request('https://local.test', { method: 'POST',
      body: JSON.stringify({ tickers: ['4190'], readOnly: true }) }));
    const payload = await r.json();
    assert.equal(payload.updated, 0);
    assert.equal(payload.marketDates['4190'], '2026-08-21');
    assert.equal(payload.prices['4190'], 12);
    assert.equal(visited.some(([p]) => p.includes('holdings')), false);
  },
  'decision page Forward uses the issuer estimate and missing issuer coverage stays missing': () => {
    const source = read('js/decision-intel.js').replaceAll('\r\n', '\n');
    const start = source.indexOf('  const BUCKET_META');
    const end = source.indexOf('\n  }\n', source.indexOf('function computeIncome(')) + '\n  }\n'.length;
    const rows = [{ ticker: '1010', shares: 100, sustain: { reason: 'fixture' } }];
    const financial = E.calculate({ ...input, companyDividends: [payment, { ...plan, dps: 2 }],
      dividends: [{ ticker: '1010', date: '2026-06-01', amount: 100 }] });
    const ctx = { D: { dataQuality: {}, divByTicker: { '1010': [{ amount: 100 }] } }, financial };
    const computeIncome = vm.runInNewContext(source.slice(start, end) + '\ncomputeIncome', ctx);
    assert.equal(computeIncome(rows).total, 200);
    assert.equal(computeIncome(rows).rows[0].fwd.income, 200);
    ctx.financial = E.calculate({ ...input, companyDividends: [payment] });
    assert.equal(computeIncome(rows).total, null);
  },
};
(async () => {
  let failed = 0;
  for (const [label, check] of Object.entries(cases)) {
    try { await check(); console.log('PASS', label); }
    catch (error) { failed++; console.error('FAIL', label, error.message); }
  }
  console.log(`${Object.keys(cases).length - failed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})();
