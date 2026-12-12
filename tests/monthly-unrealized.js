const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const FixedDate = class extends Date {
  constructor(...args) { super(...(args.length ? args : ['2026-04-15T12:00:00Z'])); }
};
const sandbox = vm.createContext({
  Date: FixedDate, location: { pathname: '/settings.html' }, window: {},
  localStorage: { getItem: () => null },
  document: { readyState: 'loading', documentElement: { style: {} }, addEventListener() {} },
});
for (const file of ['js/utils.js', 'js/performance.js']) {
  vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: file });
}

const run = code => vm.runInContext(code, sandbox);
run(`
  _tx = [
    {ticker:'1110', date:'2026-01-02', type:'buy', shares:100, total:1000},
    {ticker:'1110', date:'2026-02-12', type:'sell', shares:40, total:680},
    {ticker:'2220', date:'2026-03-31', type:'buy', shares:10, total:100},
  ];
  _snapshots = [
    {date:'2026-02-20', total_value:800000, snapshot_json:{auto_stocks:540}},
    {date:'2026-03-29', total_value:800000},
  ];
  _holdings = [{ticker:'1110', shares:60, current_price:12},{ticker:'2220',shares:10,current_price:11}];
  _cf = [{date:'2026-01-01', type:'deposit', amount:1500}];
  _divs = [{date:'2026-01-28', amount:50}];
  _priceHist = { bySymbol: {
    1110: {p:[['2026-01-29',12],['2026-03-30',8]]},
    2220: {p:[['2026-03-30',10]]},
  } };
`);
const rows = run('buildMonthlyData()');
assert.equal(rows.length, 4);
assert.equal(rows[0].unrealized.amount, 200);
assert.equal(rows[0].unrealized.pct, 20);
assert.equal(rows[0].divs, 50);
assert.equal(rows[0].cumulativeCapital, 1500);
assert.equal(rows[1].unrealized.amount, -60);
assert.equal(rows[1].unrealized.pct, -10);
assert.equal(rows[1].unrealized.date, '2026-02-20');
assert.equal(rows[2].unrealized, null);
assert.equal(rows[3].unrealized.amount, 130);
assert.ok(Math.abs(rows[3].unrealized.pct - 18.5714285714) < 1e-9);
assert.equal(rows[3].unrealized.date, '2026-04-15');
assert.equal(run('timelineSignedPercent(2.5)'), '+2.50%');
assert.equal(run('timelineSignedPercent(-2.5)'), '-2.50%');

run("_tx.push({ticker:'1110', date:'2026-03-01',type:'grant',shares:30,total:0});");
assert.equal(run('buildMonthlyData()')[0].unrealized, null, 'ambiguous pre-grant price basis is not used');
console.log('Monthly unrealized P&L: historical gains/losses, WAC after partial sale, missing quotes, grants and current month passed.');
