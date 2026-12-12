const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const js = fs.readFileSync('js/issuer-reference.js', 'utf8');
const engine = vm.runInNewContext(js + '\nIssuerReference;', { Intl });
const evidence = JSON.parse(fs.readFileSync('data/issuer-evidence.json', 'utf8'));
assert.equal(Object.values(evidence.statements).flat().length, 125);
assert.equal(evidence.payments.length, 6);
assert.equal(evidence.actions.length, 3);
const aramco = engine.officialDps(evidence, '2222', '2026-12-11');
assert.ok(Math.abs(aramco.dps - 1.3572) < 1e-10);
assert.equal(engine.officialDps(evidence, '2222', '2026-12-12'), null);
assert.equal(engine.officialDps(evidence, '1150', '2026-12-11'), null);
const dup = { ...evidence, payments: [...evidence.payments, evidence.payments[0]] };
assert.equal(engine.officialDps(dup, '2222', '2026-12-11'), null);
const moved = { ...evidence, actions: [...evidence.actions, {
  ticker: '2222', effective: '2026-09-01', oldShares: 1, newShares: 2, verification: 'verified',
}] };
assert.ok(Math.abs(engine.officialDps(moved, '2222', '2026-12-11').dps - 0.84825) < 1e-10);
const holdings = [{ticker:'2222',shares:100}, {ticker:'1180',shares:20}, {ticker:'7010',shares:10}];
const provider = {source:'yahoo:quoteSummary+chart',schemaVersion:2,fetchedAt:'2026-12-11',
  bySymbol:{2222:{currency:'SAR',dps:4,dpsFetchedAt:'2026-12-01'},
    1180:{currency:'SAR',dps:2.5,dpsFetchedAt:'2026-12-01'},7010:{currency:'SAR',dps:6}}};
const result = engine.portfolioEstimate(evidence, holdings, provider, '2026-12-11');
assert.ok(Math.abs(result[0].amount - 135.72) < 1e-10);
assert.equal(result[1].amount, 50);
assert.match(result[1].quality, /قراءة سابقة/);
assert.equal(result[2].amount, undefined);
for (const page of ['dashboard','dividends','forecast','decision-engine','performance','stock-valuation','targets','watchlist','settings']) {
  assert.equal((fs.readFileSync(page + '.html', 'utf8').match(/js\/issuer-reference\.js/g) || []).length, 1, page);
}
assert.match(fs.readFileSync('js/settings.js','utf8'), /await IssuerReference\.load\(\)/);
console.log('Issuer reference evidence, comparable DPS, coverage, fallback and page wiring passed.');
