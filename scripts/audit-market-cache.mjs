import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const day = /^(\d{4})-\d\d-\d\d$/;
export function auditCache(backup, asOf) {
  const settings = key => {
    const v = backup.user_settings?.find(row => row.key === key)?.value;
    return typeof v === 'string' ? JSON.parse(v) : v;
  };
  const cached = settings('stock_fundamentals_v1');
  const history = settings('price_history_v1');
  const cashSymbols = backup.holdings.map(h => h.ticker);
  const symbols = Object.fromEntries(cashSymbols.map(ticker => {
    const stock = cached?.bySymbol?.[ticker];
    const prices = history?.bySymbol?.[ticker]?.p;
    // Chart event dates and amounts have no declaration, payment, or basis evidence in this cache.
    const dividendCandidates = (stock?.dividends || []).map(row => ({
      providerEventDate: row.date, reportedDps: row.amount, dateRole: 'unverified',
      shareBasis: 'unverified', publishedOn: null, eligibleOn: null, paidOn: null,
      verification: 'pending',
    }));
    const actions = (stock?.splits || []).map(row => ({
      providerEventDate: row.date, reportedRatio: row.ratio, verification: 'pending',
    }));
    const unique = new Set(dividendCandidates.map(row => row.providerEventDate + '/' + row.reportedDps));
    const chartWindow = new Date(asOf + 'T00:00:00Z');
    chartWindow.setUTCFullYear(chartWindow.getUTCFullYear() - 1);
    const inWindow = dividendCandidates.filter(row => day.test(row.providerEventDate) &&
      row.providerEventDate > chartWindow.toISOString().slice(0,10) && row.providerEventDate <= asOf);
    const chartSubtotal = inWindow.length && inWindow.every(r => Number.isFinite(r.reportedDps))
      ? inWindow.reduce((total, row) => total + row.reportedDps, 0) : null;
    return [ticker, {
      quoteSummaryDps: stock?.dps ?? null, chartSubtotal, dividendCandidates, actions,
      duplicateEvents: dividendCandidates.length - unique.size,
      historicalPrice: { count: prices?.length ?? 0, lastSession: prices?.at(-1)?.[0] ?? null },
      fundamentals: stock ? Object.fromEntries(Object.entries(stock).filter(([key]) => !['dividends','splits'].includes(key))) : null,
    }];
  }));
  return { asOf, source: cached?.source ?? null, observedAt: cached?.fetchedAt ?? null,
    observedDividends: Object.values(symbols).reduce((n, x) => n + x.dividendCandidates.length, 0),
    observedActions: Object.values(symbols).reduce((n, x) => n + x.actions.length, 0),
    datedMarketPrices: backup.holdings.filter(h => day.test(h.price_as_of)).length,
    holdingsFetchTimestamps: backup.holdings.filter(h => !!h.price_updated_at).length, symbols };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , input, asOf, output] = process.argv;
  if (!input || !day.test(asOf) || !output) throw Error('Usage: audit-market-cache.mjs backup.json YYYY-MM-DD output.json');
  const result = auditCache(JSON.parse((await readFile(input, 'utf8')).replace(/^\uFEFF/, '')), asOf);
  await writeFile(output, JSON.stringify(result, null, 2) + '\n');
}
