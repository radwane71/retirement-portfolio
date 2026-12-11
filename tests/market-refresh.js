const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

(async () => {
  const { tradeQuote, closeQuote, dailyRows, chooseQuotes, pacedFreeQuotes, refreshState } = await import('../scripts/refresh-market.mjs');
  const { auditCache } = await import('../scripts/audit-market-cache.mjs');
  const now = Date.parse('2026-12-10T08:00:00Z');
  const calendar = { from:'2025-01-01', through:'2027-12-31', lastSession:'2026-12-09', closed:['2026-09-23'] };
  const officialTrade = { symbol:'1180', price:32, updated_at:'2026-12-10T07:50:00Z', auction:{price:999} };
  assert.deepEqual(tradeQuote(officialTrade,'1180',now,calendar), {
    ticker:'1180', source:'sahmk', kind:'trade', price:32, market_at:'2026-12-10T07:50:00.000Z', session_date:'2026-12-10',
  });
  for (const timestamp of ['2026-12-10T07:00:00Z','2026-12-10','2026-12-10T08:01:00Z',null])
    assert.equal(tradeQuote({ ...officialTrade, updated_at:timestamp },'1180',now,calendar), null);
  for (const stamp of ['2026-12-10T06:59:00Z','2026-12-10T12:05:00Z','2026-12-10T12:21:00Z','2026-09-23T08:00:00Z'])
    assert.equal(tradeQuote({ ...officialTrade, updated_at:stamp },'1180',Date.parse(stamp) + 60000,calendar), null);

  const close = { data:{ symbol:'1180', price:31, price_type:'daily_close', as_of:'2026-12-09' } };
  assert.equal(closeQuote(close,'1180',now,calendar).market_at, null);
  assert.equal(closeQuote({ data:{ ...close.data, as_of:'2026-12-10' } },'1180',now,calendar), null);
  assert.equal(closeQuote({ data:{ ...close.data, as_of:'2026-12-08' } },'1180',now,calendar), null);
  const first = await chooseQuotes(['1180'],now,async () => { throw Error('HTTP 429'); },async () => close,calendar);
  assert.equal(first.attempts.get('sahmk').failed, 1);
  assert.deepEqual(first.attempts.get('sahmk').errors, ['HTTP 429']);
  assert.equal(first.found[0].source,'q4');
  assert.equal(first.found[0].session_date,'2026-12-09');
  const failed = await chooseQuotes(['1180'],now,async () => ({ ...officialTrade, updated_at:null }),async () => ({ data:null }),calendar);
  assert.equal(failed.found.length, 0);
  assert.equal(refreshState('unconfigured',0,19),'unconfigured');
  assert.equal(refreshState('sahmk',0,19),'failed');
  assert.equal(refreshState('aramco',1,19),'partial');
  assert.equal(refreshState('q4',19,19),'ok');
  const calls = [], delays = [];
  const free = pacedFreeQuotes(async ticker => {
    calls.push(ticker);
    if (ticker === '2222') throw Error('HTTP 429');
    return officialTrade;
  }, async ms => delays.push(ms));
  const attempts = await Promise.allSettled(['1180','2222','1010'].map(free));
  assert.deepEqual(calls,['1180','2222']);
  assert.deepEqual(delays,[7000]);
  assert.deepEqual(attempts.map(a => a.status),['fulfilled','rejected','rejected']);
  const observedLater = await chooseQuotes(['1180'],now,async () =>
    ({ ...officialTrade, updated_at:'2026-12-10T08:01:00Z' }),null,calendar,() => now + 120000);
  assert.equal(observedLater.found.length,1);

  const bars = [{ date:'2026-12-09', close:31, adjusted_close:28, is_final:true }];
  assert.equal(dailyRows(bars,'1180','sahmk','2026-12-01',calendar)[0].capital_adjusted_close,28);
  assert.equal(dailyRows(bars,'1180','q4','2026-12-01',calendar)[0].capital_adjusted_close,null);
  for (const edit of [{ partial:true },{ is_final:undefined },{ date:'2026-12-10' },{ date:'2026-09-23' }])
    assert.throws(() => dailyRows([{ ...bars[0], ...edit }],'1180','q4','2026-09-01',calendar));
  assert.throws(() => dailyRows([...bars,...bars],'1180','q4','2026-12-01',calendar));

  const paths = ['../js/financial-engine.js', '../js/financial-data.js'];
  const context = vm.createContext({});
  for (const file of paths) vm.runInContext(readFileSync(require.resolve(file),'utf8'),context);
  const financial = vm.runInContext('FinancialData',context);
  const ticker = '1180';
  const before = [['2026-09-20',30],['2026-09-21',31],['2026-09-22',32]];
  const recent = [['2026-09-22',32],['2026-09-24',33],['2026-09-27',34]];
  const trades = [{ ticker, date:'2026-09-20' }];
  const old = { bySymbol:{ [ticker]:{ basis:'as_traded', p:before } } };
  let series = { basis:'as_traded', source:'q4', p:recent };
  const client = { rpc:async () => ({ data:{ calendar:{ ...calendar,lastSession:'2026-09-27' }, series:{ [ticker]:[series] } } }) };
  const loadHistory = legacy => financial.marketPriceHistory(client,trades,legacy,{});
  const stitched = await loadHistory(old);
  assert.equal(stitched.marketCoverage.covered,1);
  assert.equal(stitched.bySymbol[ticker].p.length,5);
  assert.equal(stitched.bySymbol[ticker].p[4][0],'2026-09-27');
  for (const points of [[recent[0],recent[2]], [['2026-09-22',99],...recent.slice(1)]]) {
    series = { ...series,p:points };
    const result = await loadHistory(old);
    assert.equal(result.marketCoverage.covered,0);
    assert.equal(result.bySymbol[ticker],old.bySymbol[ticker]);
  }
  series = { ...series, p:recent };
  const adjusted = await loadHistory({ bySymbol:{ [ticker]:{ basis:'total_return', p:before } } });
  assert.equal(adjusted.marketCoverage.covered,0);

  const cache = { source:'yahoo:quoteSummary+chart',fetchedAt:'2026-12-06T10:00:00Z',
    bySymbol:{ '1180':{ currency:'SAR',dps:1.25,dividends:[] }, '2222':{ currency:'SAR',dps:0,dividends:[] } } };
  const estimate = asOf => financial.fromSources([{ ticker:'1180',shares:40 },{ ticker:'2222',shares:100 }],
    { providerFundamentals:cache },{ asOf, dividends:[{ ticker:'2222',amount:500 }] });
  const fresh = estimate('2026-12-11');
  assert.equal(fresh.metrics.forward.value,null);
  assert.equal(fresh.providerIncome.subtotal,50);
  assert.equal(fresh.providerIncome.covered,1);
  assert.equal(fresh.providerIncome.entries.find(r => r.ticker === '2222').estimate,null);
  assert.equal(fresh.providerIncome.entries.find(r => r.ticker === '1180').chartSubtotal,null);
  assert.equal(estimate('2026-12-15').providerIncome.subtotal,null);
  const merged = financial.mergeProviderCache(cache, { source:cache.source,fetchedAt:'2026-12-10T10:00:00Z',
    bySymbol:{ '1180':{ eps:3,dps:null,dividends:null,errors:{dividends:'HTTP 429'} },
      '2222':{ errors:{financials:'HTTP 429',dividends:'HTTP 429'} } } });
  assert.equal(merged.bySymbol['1180'].dps,1.25);
  assert.equal(merged.bySymbol['1180'].dpsFetchedAt,cache.fetchedAt);
  assert.equal(merged.bySymbol['1180'].eps,3);
  assert.equal(merged.bySymbol['2222'].dpsFetchedAt,cache.fetchedAt);
  const failedCache = financial.mergeProviderCache(cache,{ ...merged,
    bySymbol:{ '1180':{ errors:{fatal:'HTTP 429'} } } });
  assert.equal(failedCache,null);
  const dec1 = '2026-12-01T09:00:00Z', dec11 = '2026-12-11T09:00:00Z';
  const legacy = { source:cache.source, fetchedAt:dec1,
    bySymbol:{ '1180':{ currency:'SAR', eps:2, dps:1.25, dividends:[{ date:'2026-11-01', amount:.5 }], splits:[] },
      '2222':{ currency:'SAR', eps:4, dps:1, dividends:[{ date:'2026-10-01', amount:.25 }], splits:[] } } };
  const partial = financial.mergeProviderCache(legacy,{ source:cache.source, fetchedAt:dec11,
    bySymbol:{ '2222':{ currency:'SAR', eps:5, errors:{ dividends:'HTTP 401' } } } });
  assert.equal(partial.bySymbol['1180'].dpsFetchedAt,dec1);
  assert.equal(partial.bySymbol['1180'].financialsFetchedAt,dec1);
  assert.equal(partial.bySymbol['1180'].eventsFetchedAt,dec1);
  assert.equal(partial.bySymbol['2222'].financialsFetchedAt,dec11);
  assert.equal(partial.bySymbol['2222'].eventsFetchedAt,dec1);
  assert.equal(partial.bySymbol['2222'].dpsFetchedAt,dec1);
  const result = financial.fromSources([{ ticker:'1180',shares:40 }],
    { providerFundamentals:partial },{ asOf:'2026-12-11' }).providerIncome;
  assert.equal(result.entries[0].quality,'stale');
  assert.equal(result.entries[0].dpsAge,10);
  assert.equal(result.subtotal,null);
  assert.equal(result.staleSubtotal,50);
  const onlyDps = financial.mergeProviderCache(partial,{ source:cache.source, fetchedAt:dec11,
    bySymbol:{ '2222':{ dps:1.2 } } });
  assert.equal(onlyDps.bySymbol['2222'].dpsFetchedAt,dec11);
  assert.equal(onlyDps.bySymbol['2222'].eventsFetchedAt,dec1);
  assert.equal(onlyDps.bySymbol['1180'].dpsFetchedAt,dec1);

  const backup = { holdings:[{ ticker:'1010',price_updated_at:'2026-12-11T00:00:00Z' }],
    user_settings:[{ key:'stock_fundamentals_v1',value:{ bySymbol:{ '1010':{ dps:1.05,
      dividends:[{ date:'2026-04-06', amount:.4125 }],splits:[{ date:'2026-04-06', ratio:'4:3' }] } } } }] };
  const audited = auditCache(backup,'2026-12-11');
  const row = audited.symbols['1010'].dividendCandidates[0];
  assert.equal(row.reportedDps,.4125);
  assert.equal(row.paidOn,null);
  assert.equal(row.shareBasis,'unverified');
  assert.equal(audited.holdingsFetchTimestamps,1);
  assert.equal(audited.datedMarketPrices,0);
  console.log('Market: dated quotes, fallback, failed feeds, price bases, and cache import guards passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
