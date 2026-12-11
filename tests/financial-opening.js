const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const E = require(process.env.THARWA_AUDIT_ENGINE
  ? path.resolve(process.env.THARWA_AUDIT_ENGINE) : '../js/financial-engine.js');
const utils = fs.readFileSync(path.join(__dirname, '../js/utils.js'), 'utf8');
const solve = vm.runInNewContext(utils.slice(utils.indexOf('function computeXIRR('), utils.indexOf('// ── UI helpers')) +
  '\ncomputeXIRR', { Date });
const from = '2025-12-11', asOf = '2026-12-11';
const deposit = (date, amount) => ({ type: 'deposit', date, amount });
const opening = { date: from, cash: 100, investments: 0 };
const proof = { opening: 100, difference: 0, assumedZeroOpening: false };
const accounting = { cash: proof, holdingDiffs: [], transactionMismatches: [], oversells: [], orderAmbiguities: [] };
const sample = { opening, cash: 200, cashflows: [deposit(from, 100)], holdings: [], asOf, solve, accounting, brokerVerified: true };
const near = (value, expected) => {
  assert.notEqual(value, null);
  assert.ok(Math.abs(value - expected) < 1e-6, `${value} vs ${expected}`);
};
const withOpeningCash = cash => ({ ...accounting, cash: { ...proof, opening: cash } });
const cases = {
  'opening 100 and deposit 100 produce 0%, with an independently evaluated residual': () => {
    const r = E.portfolioXirr(sample);
    near(r.value, 0);
    assert.equal(r.status, 'approved');
    assert.ok(Math.abs(r.npvResidual) <= r.npvTolerance);
  },
  'opening zero keeps the deposit once': () => {
    const r = E.portfolioXirr({ ...sample, opening: { ...opening, cash: 0 }, cash: 110, accounting: withOpeningCash(0) });
    near(r.value, 10);
    assert.equal(r.status, 'approved');
  },
  'unknown cash, investment value or start date leaves XIRR incomplete': () => {
    for (const field of ['cash', 'investments', 'date']) {
      const r = E.portfolioXirr({ ...sample, opening: { ...opening, [field]: null } });
      assert.equal(r.value, null);
      assert.equal(r.status, 'incomplete');
    }
  },
  'the snapshot includes earlier deposits and precedes movements on the start date': () => {
    const r = E.portfolioXirr({ ...sample, cashflows: [deposit('2025-11-11', 100), deposit(from, 100)] });
    near(r.value, 0);
  },
  'opening investments can drive XIRR without a new deposit, with matching kept provisional': () => {
    const r = E.portfolioXirr({ ...sample, opening: { date: from, cash: 20, investments: 80 },
      cashflows: [], cash: 22, holdings: [{ shares: 1, current_price: 88, price_as_of: asOf }], brokerVerified: false });
    near(r.value, 10);
    assert.equal(r.status, 'provisional');
  },
  'partial evidence never becomes the portfolio TTM, and short coverage suffices for TTM alone': () => {
    const proof = { ticker: '2222', observed_on: asOf, source_url: 'https://www.aramco.com/example',
      source_updated_at: null, verification: 'verified' };
    const dps = ['2026-03-31','2026-06-09','2026-08-27','2026-11-25'].map(paid_on =>
      ({ ...proof, kind: 'payment', status: 'paid', dps: 0.3393, share_basis_on: from, paid_on }));
    const data = { asOf, holdings: [{ ticker: '2222', shares: 1002 }, { ticker: '1010', shares: 1113 }],
      companyDividends: dps, companyActions: [] };
    const partial = E.calculate(data);
    assert.equal(partial.metrics.ttm.value, null);
    near(partial.rows[0].observedTtm.rawDps, 1.3572);
    assert.equal(partial.rows[0].observedTtm.comparableIncome, null);
    const marks = ['actions','payments'].map(kind => ({ ...proof, kind, period_from: from, period_through: asOf }));
    const reviewed = E.calculate({ ...data, coverage: marks });
    assert.equal(reviewed.metrics.ttm.coverage, 0.5);
    assert.equal(reviewed.metrics.ttm.value, null);
    near(reviewed.metrics.ttm.subtotal, 1359.9144);
    assert.equal(reviewed.metrics.dpsGrowth[5].value, null);
    assert.equal(reviewed.metrics.dpsGrowth[10].value, null);
  },
};
let failed = 0;
for (const [name, check] of Object.entries(cases)) {
  try { check(); console.log('PASS', name); }
  catch (error) { failed++; console.error('FAIL', name, error.message); }
}
console.log(`${Object.keys(cases).length - failed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
