const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');

if (!vm.SourceTextModule) {
  const child = spawnSync(process.execPath, ['--experimental-vm-modules', __filename], { stdio: 'inherit' });
  process.exit(child.status ?? 1);
}

const source = file => fs.readFileSync(path.join(__dirname, '..', 'js', file), 'utf8');
const longNote = 'ملاحظة\n' + 'X'.repeat(600) + 'END_OF_VALUATION';
const owner = 'fixture-user';
const tx = (id, date, type, price) => ({ id, date, type, price, total: price * 10,
  shares: 10, ticker: '2222', name: 'Fixture', is_archived: false });
const tables = {
  holdings: [{ id: 1, ticker: '2222', sector: 'الطاقة', shares: 10, avg_price: 30, current_price: 35 }],
  transactions: [tx(1, '2023-01-02', 'buy', 10), tx(2, '2023-01-04', 'sell', 15), tx(3, '2023-01-05', 'buy', 30)],
  dividends: [{ id: 1, ticker: '2222', date: '2023-01-06', amount: 5, year: 2023, month: 1, is_archived: false },
    { id: 2, ticker: '2222', date: '2021-01-01', amount: 3, is_archived: true, notes: 'ARCHIVED_FIXTURE' }],
  cashflow_entries: [{ id: 1, date: '2022-12-30', type: 'deposit', amount: 400, is_archived: false }],
  stock_targets: [{ id: 1, ticker: '2222', target_pct: 100 },
    { id: 2, ticker: '4344', target_pct: 3 }],
  sector_targets: [{ id: 1, sector: 'الطاقة', target_pct: 100 }],
  review_log_attachments: [{ id: 1, filename: 'fixture.txt', content: 'data:text/plain;base64,' + 'eA=='.repeat(300) }],
  user_settings: Object.entries({
    price_history_v1: { bySymbol: { '2222': { p: [['2023-01-02', 10], ['2023-01-03', 11.123456789],
      ['2023-01-04', 15], ['2023-01-05', 30], ['2023-01-06', 31]] } } },
    valuation_history_v1: [{ date: '2022-12-30', inputs: { ticker: '2222', notes: 'ملاحظة', extraInput: longNote },
      results: { fairValueAvg: 20 } }],
    forecast_plans_v1: [{ id: 1, baseYear: 2023, schemaVersion: 3, notes: 'SAVED_PLAN_FIXTURE',
      inp: { startValue: 350, horizonYears: 1, goalAmount: 1000, goalType: 'portfolio_value', reinvest: true },
      scenario: { capRate: 0.05, divRate: 0.04 }, requiredPMT: 75, path: [{ y: 1, value: 1000 }] }],
    decision_engine_v1: {
      '2222': { assetType: 'normal', note: 'CURRENT_DECISION_FIXTURE' },
      '4344': { assetType: 'reit', note: 'HISTORICAL_DECISION_FIXTURE' },
    },
  }).map(([key, value]) => ({ key, value: JSON.stringify(value), updated_at: '2023-01-10' })),
  support_tickets: Array.from({ length: 1002 }, (_, i) => ({ id: i + 1, notes: 'SUPPORT_FIXTURE_' + (i + 1) })),
};

function makeElement() {
  return { style: {}, classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
    addEventListener() {}, removeEventListener() {}, appendChild() {}, removeChild() {}, click() {},
    querySelector() { return null; }, setAttribute() {} };
}

async function exportWithFailure(failure) {
  const elements = new Map(), downloads = [];
  const supabaseClient = {
    auth: { getUser: async () => ({ data: { user: { id: owner } } }) },
    from(table) {
      let ownsRows = table.startsWith('company_'); // common issuer data
      return {
        select() { return this; },
        eq(_, id) { ownsRows = id === owner; return this; },
        order() { return this; },
        async range(from, to) {
          assert.ok(ownsRows, 'owner filter on ' + table);
          if (table === failure) return { error: { message: 'fixture read failed' } };
          return { data: (tables[table] || []).slice(from, to + 1), error: null };
        },
      };
    },
  };
  const ctx = vm.createContext({
    console, Blob, TextDecoder, Uint8Array, atob, supabaseClient,
    fetch: async () => ({ ok: true, text: async () => 'CONSTITUTION_FIXTURE' }),
    URL: { createObjectURL(blob) { downloads.push(blob); return 'blob:fixture'; }, revokeObjectURL() {} },
    setTimeout(fn) { fn(); return 1; }, clearTimeout() {},
    location: { pathname: '/retirement-portfolio/settings.html' }, navigator: {},
    matchMedia: () => ({ matches: false }),
    localStorage: { getItem() { return null; }, setItem() { throw Error('unexpected write'); }, removeItem() {} },
    document: { documentElement: makeElement(), body: makeElement(), addEventListener() {},
      querySelector() { return null; }, querySelectorAll() { return []; }, createElement: makeElement,
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, makeElement());
        return elements.get(id);
      } },
  });
  ctx.window = ctx;
  for (const name of ['utils.js', 'constitution.js', 'constitution-data.js', 'tadawul-data.js',
    'financial-engine.js', 'financial-data.js']) {
    vm.runInContext(source(name), ctx, { filename: name });
  }
  new vm.Script(source('settings.js').replace(/^init\(\);$/m, ''), {
    filename: 'settings.js',
    async importModuleDynamically(specifier) {
      const file = specifier.split('?')[0];
      const module = new vm.SourceTextModule(source(file), { context: ctx, identifier: file });
      await module.link(() => { throw new Error('Unexpected static import'); });
      await module.evaluate();
      return module;
    },
  }).runInContext(ctx);
  vm.runInContext("showToast = () => {}; detectUnlistedTables = async () => ({ ok: true, unlisted: [], missing: [], seen: 20 });", ctx);
  await vm.runInContext('exportMonthlyReviewMD()', ctx);
  return { downloads, text: downloads.length ? await downloads[0].text() : '',
    status: elements.get('md-export-status').textContent };
}

(async () => {
  const normal = await exportWithFailure();
  assert.equal(normal.downloads.length, 1, normal.status);
  assert.ok(!normal.text.includes('| stock_targets | قيمة غير محفوظة'), 'stock targets come from their table');
  const sources = normal.text.split('<a id="missing-sources"></a>').at(-1);
  assert.ok(!sources.includes('القراءات المؤكِّدة (م.43)'), 'empty readings ledger is not a failed source');
  assert.ok(normal.text.includes('CURRENT_DECISION_FIXTURE'), 'current decision input remains in the active section');
  assert.ok(normal.text.includes('4344 | سجل قديم — ليس حيازة حالية ولا هدفاً'),
    'stale decision input is labelled historical instead of looking active');
  assert.ok(normal.text.includes('HISTORICAL_DECISION_FIXTURE'),
    'historical decision input is preserved in the raw settings appendix');
  assert.ok(normal.text.includes('مجموع أهداف الأسهم 100.00%'),
    'current target total excludes orphan historical target rows');
  assert.ok(!normal.text.includes('مجموع أهداف الأسهم = **103.00%**'),
    'orphan historical target does not create a false 103% warning');
  assert.ok(normal.text.includes('4344 (3.00%)'),
    'orphan target is disclosed as historical instead of deleted');
  for (const expected of ['العائد لكل سنة', 'التسعير عند الدخول', 'التسلسل الشهري',
    'نمو توزيع السهم من بيانات الشركات الموثقة', 'خطط الوصول إلى الأهداف', 'SAVED_PLAN_FIXTURE',
    'إعادة التوازن وتوزيع الضخ الشهري', 'محاكاة مونت كارلو من مدخلات الخطة', 'إسقاط المحفظة الحالي',
    'CONSTITUTION_FIXTURE', 'تصنيف البيع بإجمالي العائد كما في سجل المعاملات',
    '+50.00 ر.س', 'END_OF_VALUATION', 'ARCHIVED_FIXTURE', '11.123456789', 'SUPPORT_FIXTURE_1002',
    tables.review_log_attachments[0].content]) assert.ok(normal.text.includes(expected), expected);
  const optional = await exportWithFailure('support_tickets');
  assert.equal(optional.downloads.length, 1, optional.status);
  assert.ok(/support_tickets \| — \| [^\n]*fixture read failed/.test(optional.text), 'optional failure disclosed');
  const core = await exportWithFailure('transactions');
  assert.equal(core.downloads.length, 0);
  assert.match(core.status, /transactions/);
  console.log('PASS one complete download, shared computations, full data, pagination and failed sources');
})().catch(error => { console.error(error); process.exitCode = 1; });
