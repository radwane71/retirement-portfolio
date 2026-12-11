const assert = require('node:assert/strict');
const path = require('node:path');
const E = require(process.env.THARWA_AUDIT_ENGINE
  ? path.resolve(process.env.THARWA_AUDIT_ENGINE) : '../js/financial-engine.js');

const today = '2026-12-11';
const holding = { ticker: '1010', name: 'fixture', shares: 100, current_price: 20,
  avg_price: 10, price_as_of: today, price_updated_at: today + 'T18:00:00Z' };
const trade = (type, date, price, at) => ({
  ticker: '1010', type, date, shares: 100, price, commission: 0, vat: 0,
  total: price * 100, executed_at: at, execution_order_source: at ? 'broker-confirmation' : null,
});
const buy = trade('buy', '2026-11-05', 10);
const sold = trade('sell', '2026-12-10', 12, '2026-12-10T09:00:00+03:00');
const bought = trade('buy', '2026-12-10', 20, '2026-12-10T13:00:00+03:00');
const verified = { ticker: '1010', verification: 'verified', observed_on: today,
  source_updated_at: today + 'T06:00:00Z', source_url: 'https://www.saudiexchange.sa/fixture' };
const marks = ['actions', 'announcements', 'payments'].map(kind => ({ ...verified, kind,
  period_from: '2025-12-01', period_through: today }));
const event = { ...verified, kind: 'payment', status: 'announced',
  announced_on: '2026-11-01', eligible_on: '2026-12-09', ex_on: '2026-12-10',
  paid_on: '2026-12-20', share_basis_on: '2026-11-01', dps: 1 };
const proof = { verified: true, opening_positions_zero: true, from: '2025-01-01',
  through: today, source_url: 'https://example.invalid/broker-fixture' };
const input = { asOf: today, holdings: [], transactions: [buy, sold], transactionCoverage: proof,
  companyDividends: [event], companyActions: [], coverage: marks, dividends: [] };
const valuation = { id: 'a', date: '2026-12-11', inputs: { b: 1, a: 0 } };
const review = { sustainability: 'pass', valuation: 'verified', valuation_id: 'a', valuation_date: '2026-12-11',
  valuation_inputs: '{"a":0,"b":1}', observed_on: today, valid_until: '2026-12-31' };
const row = { ttmDps: 1, forwardDps: 1, price: { value: 20 }, changedOn: '2026-11-30' };
const context = { asOf: today, valuation, weightAllowed: true, deferredExit: false };
const cases = {
  'sale before repurchase yields 200 realized, cost 2000': () => assert.deepEqual(
    E.ledger([buy, bought, sold], today).positions['1010'], { shares: 100, cost: 2000, realized: 200 }),
  'broker sequence orders same-day rows': () => {
    const rows = [bought, sold].map((x, i) => ({ ...x, executed_at: null, broker_sequence: 8 - i }));
    assert.equal(E.ledger([buy, ...rows], today).positions['1010'].cost, 2000);
  },
  'unverified same-day order produces unknown cost': () => {
    const rows = [bought, sold].map(x => ({ ...x, execution_order_source: null }));
    assert.equal(E.ledger([buy, ...rows], today).positions['1010'].cost, null);
  },
  'closed position still owed 100': () => assert.equal(E.calculate(input).metrics.announced.value, 100),
  'missing transaction coverage leaves receivable unknown': () => assert.equal(
    E.calculate({ ...input, holdings: [holding], transactions: [], transactionCoverage: null }).metrics.announced.value, null),
  'future entitlement is separate': () => {
    const future = { ...event, eligible_on: '2026-12-15', ex_on: '2026-12-16' };
    const r = E.calculate({ ...input, companyDividends: [future] }).entitlements;
    assert.equal(r.future.length, 1);
    assert.equal(r.receivables.length, 0);
  },
  'same-day split ambiguity holds receivable': () => assert.equal(E.calculate({ ...input,
    companyActions: [{ ...verified, effective_date: '2026-12-09', old_shares: 1, new_shares: 2 }],
  }).metrics.announced.value, null),
  'quotes distinguish stale, undated, future, and exact seven-day boundary': () => {
    for (const date of ['2026-12-03', null, '2026-12-12'])
      assert.equal(E.quote({ ...holding, price_as_of: date }, today).value, null);
    assert.equal(E.quote({ ...holding, price_as_of: '2026-12-04' }, today).value, 20);
  },
  'stale quote blocks both denominator and portfolio weights': () => {
    const holdings = [{ ...holding, price_as_of: '2026-12-03' }];
    assert.equal(E.calculate({ ...input, holdings }).metrics.ttmYield.value, null);
    assert.equal(E.marketWeights(holdings, today), null);
  },
  'verified review is necessary and binds current valuation and owner gates': () => {
    assert.equal(E.mayAllocate(review, row, context), true);
    assert.equal(E.mayAllocate(review, { ...row, ttmDps: 0, forwardDps: null }, context), false);
    assert.equal(E.mayAllocate(review, { ...row, changedOn: '2026-12-12' }, context), false);
    assert.equal(E.mayAllocate({ ...review, valid_until: '2026-12-10' }, row, context), false);
    assert.equal(E.mayAllocate({ ...review, sustainability: 'fail' }, row, context), false);
    assert.equal(E.mayAllocate(review, { ...row, price: { value: null } }, context), false);
    assert.equal(E.mayAllocate(review, row, { ...context, weightAllowed: false }), false);
    assert.equal(E.mayAllocate(review, row, { ...context, deferredExit: true }), false);
    assert.equal(E.mayAllocate(review, row, { ...context, valuation: { ...valuation, inputs: { a: 1 } } }), false);
    assert.equal(E.mayAllocate(E.companyReview(null, '1010', today), row, context), false);
  },
  'XIRR rejects a fabricated solver root and exposes a cash mismatch': () => {
    const sample = { asOf: today, holdings: [{ ...holding, current_price: 11 }], cash: 0,
      opening: { date: '2025-12-11', cash: 0, investments: 0 },
      cashflows: [{ date: '2025-12-11', type: 'deposit', amount: 1000 }] };
    assert.equal(E.portfolioXirr({ ...sample, solve: () => 0 }).value, null);
    const r = E.portfolioXirr({ ...sample, solve: () => 10, accounting: { cash: { difference: 100 } } });
    assert.equal(r.value, 10);
    assert.equal(r.status, 'unreconciled');
    assert.ok(Math.abs(r.npvResidual) < 0.001);
  },
};
let failures = 0;
for (const [name, test] of Object.entries(cases)) {
  try { test(); console.log('PASS', name); }
  catch (error) { failures++; console.log('FAIL', name, String(error.message).replaceAll('\n', ' ')); }
}
console.log(`${Object.keys(cases).length - failures} passed, ${failures} failed`);
if (failures) process.exitCode = 1;
