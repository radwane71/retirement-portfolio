const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const engine = require('../js/financial-engine');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const getFunction = (file, name, next) => {
  const source = read(file);
  return source.slice(source.indexOf('function ' + name + '('), source.indexOf(next));
};
const solver = vm.runInNewContext(getFunction('js/utils.js', 'computeXIRR', '// ── UI helpers') + '\ncomputeXIRR', { Date });
const approx = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, a + ' expected ' + b);
const evidence = { ticker: '1010', verification: 'verified', source_url: 'https://www.saudiexchange.sa/fixture',
  observed_on: '2026-12-11', source_updated_at: '2026-12-11T00:00:00Z' };
const asOf = '2026-12-11';
const holding = { ticker: '1010', shares: 200, avg_price: 5.30, current_price: 6, price_as_of: asOf,
  price_updated_at: '2026-12-11T03:00:00Z' };
const tx = (type, date, shares, total, price = total / shares) =>
  ({ ticker: '1010', type, date, shares, total, price, commission: 0, vat: 0 });
const transactions = [tx('buy', '2025-12-11', 100, 1000), tx('grant', '2026-04-15', 100, 0),
  tx('sell', '2026-11-03', 60, 360), tx('buy', '2026-11-04', 60, 360)];
const dividends = [{ date: '2025-03-01', amount: 100 }, { date: '2026-03-01', amount: 200 },
  { date: '2026-12-30', amount: 9000 }];
const mark = kind => ({ ...evidence, kind, period_from: '2022-12-01', period_through: asOf });
const payment = (dps, paid_on, share_basis_on, distribution_type = 'regular') =>
  ({ ...evidence, kind: 'payment', status: 'paid', dps, paid_on, share_basis_on, distribution_type });
const pending = { ...evidence, kind: 'payment', status: 'announced', dps: 1, announced_on: '2026-11-01',
  eligible_on: '2026-11-02', ex_on: '2026-11-03', paid_on: '2026-12-31', share_basis_on: '2026-11-02' };
const plan = { ...evidence, kind: 'forward', status: 'estimate', dps: 2, share_basis_on: '2026-11-01',
  period_from: '2026-11-01', period_through: '2027-10-31' };
const input = { asOf, holdings: [holding], transactions, dividends,
  transactionCoverage: { verified: true, opening_positions_zero: true, from: '2025-12-01', through: asOf,
    source_url: 'https://example.invalid/broker-fixture' },
  companyActions: [{ ...evidence, effective_date: '2026-04-15', old_shares: 1, new_shares: 2 }],
  companyDividends: [payment(1, '2025-07-01', '2025-06-01'),
    payment(2, '2026-03-01', '2026-02-25'), payment(1, '2026-10-01', '2026-09-01', 'special'), pending, plan],
  coverage: ['payments','actions','announcements'].map(mark) };

const { metrics } = engine.calculate(input);
assert.equal(metrics.received.value, 300); // actual excludes future personal amount
assert.equal(metrics.announced.value, 200); // 200 entitled; trades after entitlement do not affect it
assert.equal(metrics.ttm.value, 400); // (2 / 2 + 1 special) × 200
assert.equal(metrics.forward.value, 400); // 2 future annual DPS × 200
approx(metrics.dpsGrowth[1].value, 100); // 1 regular normalized vs 0.50; special excluded
assert.equal(metrics.personalGrowth.value, 100);
approx(metrics.forwardYield.value, 100 / 3);
approx(metrics.ttmYield.value, 100 / 3);
approx(metrics.forwardYoc.value, 400 / 1060 * 100);
approx(metrics.ttmYoc.value, 400 / 1060 * 100);
assert.equal(engine.calculate({ ...input, dividends: [] }).metrics.forward.value, 400);
assert.equal(engine.calculate({ ...input, companyActions: null }).metrics.ttm.value, null);
assert.equal(engine.calculate({ ...input, companyDividends: [] }).metrics.forward.value, null);
assert.equal(engine.calculate({ ...input, coverage: [] }).metrics.ttm.value, null);
assert.equal(engine.calculate({ ...input, companyDividends: [...input.companyDividends, plan] }).metrics.forward.value, null);
assert.equal(engine.calculate({ ...input, companyDividends: [{ ...plan, dps: 0 }] }).metrics.forward.value, 0);
const missing = engine.calculate({ ...input, holdings: [holding, { ...holding, ticker: '1150' }] }).metrics;
assert.deepEqual([missing.forward.value, missing.forward.subtotal, missing.forward.coverage], [null, 400, .5]);
assert.equal(engine.calculate({ ...input, holdings: [{ ...holding, current_price: 12 }] }).metrics.forward.value, 400);
approx(engine.calculate({ ...input, holdings: [{ ...holding, current_price: 12 }] }).metrics.forwardYield.value, 100 / 6);
assert.equal(engine.calculate({ ...input, companyDividends: [payment(1, '2026-03-01', '2026-05-01')] }).metrics.ttm.value, 200);

const partial = engine.ledger(transactions.slice(0, 3), asOf).positions['1010'];
assert.deepEqual(partial, { shares: 140, cost: 700, realized: 60 });
assert.deepEqual(engine.ledger([tx('buy','2025-12-11',100,1010,10), tx('sell','2026-12-10',100,1190,12)], asOf)
  .positions['1010'], { shares: 0, cost: 0, realized: 180 });
const example = { asOf, solve: solver, holdings: [holding], cash: 100,
  opening: { date: '2025-12-11', cash: 0, investments: 0 },
  cashflows: [{ type: 'deposit', date: '2025-12-11', amount: 1000 }], transactions, dividends };
approx(engine.portfolioXirr(example).value, 30); // 365 days, (1200 + 100) / 1000 − 1
assert.equal(engine.portfolioXirr({ ...example, cash: null }).value, null);
assert.equal(engine.portfolioXirr({ ...example, holdings: [{ ...holding, price_as_of: '2026-11-01' }] }).value, null);
const cash = engine.reconcile({ ...example, openingCash: 0 }).cash;
assert.deepEqual({ implied: cash.implied, difference: cash.difference }, { implied: 300, difference: -200 });

const fair = vm.runInNewContext([
  getFunction('stock-valuation.html', 'calculate_dcf', '// ═══ إحصاء'),
  read('stock-valuation.html').slice(read('stock-valuation.html').indexOf('function calculateGraham('),
    read('stock-valuation.html').indexOf('function calculate_book_value(')),
  '({ dcf: calculate_dcf, gordon: calculate_gordon, graham: calculateGraham })',
].join('\n'));
approx(fair.dcf(10, 0, 0, .10, 20, 'fcff').equityValue, 80); // perpetuity 100 − 20
approx(fair.dcf(10, 0, 0, .10, 20, 'fcfe').equityValue, 100);
approx(fair.gordon(2, .02, .10), 25.5);
assert.equal(fair.gordon(2, .10, .10), null);
assert.equal(fair.graham(-1, 0, 4.4), null);
assert.equal(engine.mayAllocate({ sustainability: 'fail', valuation: 'verified' }, { ttmDps: 1 }), false);
assert.equal(engine.mayAllocate({ sustainability: 'pass', valuation: 'verified' }, { ttmDps: null }), false);
assert.equal(engine.mayAllocate({ sustainability: 'pass', valuation: 'verified' }, { ttmDps: 0 }), false);
assert.equal(engine.safetyMargin(100, 80), 20);
assert.equal(engine.safetyMargin(100, 120), -20);
assert.equal(engine.safetyMargin(100, null), null);
const ratios = engine.riskRatios(.08, [.1, -.1], 2, .03);
approx(ratios.volatility, .2);
approx(ratios.downside, .1);
approx(ratios.sharpe, .25);
approx(ratios.sortino, .8);
const months = [{ date: '2026-08-31', idx: 100 }, { date: '2026-09-30', idx: 110 },
  { date: '2026-10-31', idx: 99 }, { date: '2026-11-04', idx: 100 }];
const monthly = engine.monthlyReturns(months, '2026-11-15');
approx(monthly[0], .1);
approx(monthly[1], -.1);
assert.equal(engine.monthlyReturns([months[0], months[2]], '2026-11-15'), null);
approx(engine.monthlyRisk(monthly, 0).volatility, Math.sqrt(.24));

(async () => {
  const { stageSql } = await import('../scripts/stage-company-financials.mjs');
  assert.throws(() => stageSql({ transactions: [] }));
  assert.throws(() => stageSql({ company_financial_coverage: [] }, { automated: true }));
  assert.throws(() => stageSql({ company_actions: [{ ...evidence, source_url: 'https://example.com/invalid' }] }));
  const { collectEvidence } = await import('../scripts/check-company-financial-sources.mjs');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'tharwa-evidence-test-'));
  const url = 'https://www.saudiexchange.sa/fixture';
  const mock = async () => new Response('<html>fixture</html>', { headers: { 'content-type': 'text/html' } });
  const [first] = await collectEvidence([url, url], temp, mock);
  const [repeated] = await collectEvidence([url], temp, mock);
  assert.equal(first.status, 'awaiting_review');
  assert.equal(first.changed, true);
  assert.equal(repeated.digest, first.digest);
  assert.equal(repeated.changed, false);
  await assert.rejects(collectEvidence(['https://example.com/unapproved'], temp, mock));
  console.log('Financial engine: manual values, source separation, reconciliation, decision gate and ingest checks passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
