const assert = require('node:assert/strict');

(async () => {
  const { tradeQuote, closeQuote, dailyRows, chooseQuotes } = await import('../scripts/refresh-market.mjs');
  const { auditCache } = await import('../scripts/audit-market-cache.mjs');
  const now = Date.parse('2026-12-10T08:00:00Z');
  const officialTrade = { symbol:'1180', price:32, updated_at:'2026-12-10T07:50:00Z', auction:{price:999} };
  assert.deepEqual(tradeQuote(officialTrade,'1180',now), {
    ticker:'1180', source:'sahmk', kind:'trade', price:32, market_at:'2026-12-10T07:50:00.000Z', session_date:'2026-12-10',
  });
  for (const timestamp of ['2026-12-10T07:00:00Z','2026-12-10','2026-12-10T08:01:00Z',null])
    assert.equal(tradeQuote({ ...officialTrade, updated_at:timestamp },'1180',now), null);

  const close = { data:{ symbol:'1180', price:31, price_type:'daily_close', as_of:'2026-12-09' } };
  assert.equal(closeQuote(close,'1180',now).market_at, null);
  assert.equal(closeQuote({ data:{ ...close.data, as_of:'2026-12-10' } },'1180',now), null);
  const first = await chooseQuotes(['1180'],now,async () => { throw Error('HTTP 429'); },async () => close);
  assert.equal(first.attempts.get('sahmk').failed, 1);
  assert.equal(first.found[0].source,'q4');
  assert.equal(first.found[0].session_date,'2026-12-09');
  const failed = await chooseQuotes(['1180'],now,async () => ({ ...officialTrade, updated_at:null }),async () => ({ data:null }));
  assert.equal(failed.found.length, 0);

  const bars = [{ date:'2026-12-09', close:31, adjusted_close:28, is_final:true }];
  assert.equal(dailyRows(bars,'1180','sahmk','2026-12-01','2026-12-10')[0].capital_adjusted_close,28);
  assert.equal(dailyRows(bars,'1180','q4','2026-12-01','2026-12-10')[0].capital_adjusted_close,null);
  assert.throws(() => dailyRows([{ ...bars[0], partial:true }],'1180','q4','2026-12-01','2026-12-10'));
  assert.throws(() => dailyRows([...bars,...bars],'1180','q4','2026-12-01','2026-12-10'));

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
