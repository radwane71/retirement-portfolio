const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const context = vm.createContext({ module: { exports: {} }, console });
vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/constitution.js'), 'utf8'), context);

const vwra = vm.runInContext("assetMeta({ ticker: 'VWRA', sector: 'Financials' })", context);
assert.strictEqual(vwra.etf, true);
assert.strictEqual(vwra.foreign, true);
assert.strictEqual(vwra.sector, 'صناديق أسهم عالمية');
assert.strictEqual(vm.runInContext("sectorCapApplies({ ticker: 'VWRA' })", context), false);
assert.strictEqual(vm.runInContext("sectorCapApplies({ ticker: '2222' })", context), true);

const exposure = vm.runInContext("govExposure([{ ticker: 'VWRA', sector: 'صناديق أسهم عالمية', value: 30 }, { ticker: '2222', sector: 'الطاقة', value: 70 }])", context);
assert.strictEqual(exposure.pct, 70);
assert.deepStrictEqual(Array.from(exposure.unknown), []);

const db = fs.readFileSync(path.join(__dirname, '../js/tickerdb.js'), 'utf8');
vm.runInContext(db, context);
const quote = vm.runInContext("lookupTicker('VWRA')", context);
assert.strictEqual(quote.quote_symbol, 'VWRA.L');
assert.strictEqual(quote.quote_currency, 'USD');

const targets = fs.readFileSync(path.join(__dirname, '../js/targets.js'), 'utf8');
for (const name of ['tgAsset', 'tgSectorExempt', 'tgCapOf']) {
  const match = targets.match(new RegExp(`function ${name}\\([^]*?\\n}`));
  assert(match, `missing ${name}`);
  vm.runInContext(match[0], context);
}
vm.runInContext(`
  var userStocks = [{ ticker: 'VWRA', market: 'global', asset_type: 'etf', sector: 'صناديق أسهم عالمية' }];
  var holdings = [];
  var TG_CAP_UNKNOWN = 15;
  function tgCategoryOf() { return { known: false }; }
`, context);
assert.strictEqual(vm.runInContext("tgCapOf('VWRA')", context), 100);
assert.strictEqual(vm.runInContext("tgSectorExempt('صناديق أسهم عالمية')", context), true);
assert.strictEqual(vm.runInContext("tgSectorExempt('الطاقة')", context), false);
console.log('Global ETF classification, cap exemption and Saudi factor exposure passed');
