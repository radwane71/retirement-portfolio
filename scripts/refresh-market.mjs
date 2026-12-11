import { readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';

const dayMs = 86400000;
const validDay = value => typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const local = t => new Date(t + 3 * 3600000).toISOString();
const validPrice = p => typeof p === 'number' && Number.isFinite(p) && p > 0 && p <= 1000000;
const venueDay = (d, calendar) => validDay(d) && d >= calendar.from && d <= calendar.through &&
  new Date(d).getUTCDay() < 5 && !calendar.closed.includes(d);
const get = async (url, options = {}) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'error', ...options });
  if (!r.ok) throw Error('HTTP ' + r.status);
  return r.status === 204 ? null : r.json();
};

export function tradeQuote(data, ticker, now, calendar) {
  const timestamp = /(?:Z|[+-]\d\d:\d\d)$/.test(data?.updated_at || '') ? Date.parse(data.updated_at) : NaN;
  if (data?.symbol !== ticker || !validPrice(data.price) || !Number.isFinite(timestamp) || timestamp > now ||
    now - timestamp > 45 * 60000) return null;
  const stamp = local(timestamp);
  const session = stamp.slice(0, 10), minute = stamp.slice(11, 16);
  if (!venueDay(session, calendar) || session !== local(now).slice(0, 10) ||
      !((minute >= '10:00' && minute <= '15:00') || (minute >= '15:10' && minute <= '15:20'))) return null;
  return { ticker, source: 'sahmk', kind: 'trade', price: data.price,
    market_at: new Date(timestamp).toISOString(), session_date: session };
}
export function closeQuote(payload, ticker, now, calendar) {
  const data = payload?.data;
  const stamp = local(now);
  if (data?.symbol !== ticker || data?.price_type !== 'daily_close' || (data?.session && data.session !== 'closed') ||
      !validPrice(data.price) || !venueDay(data.as_of, calendar) || data.as_of !== calendar.lastSession ||
      Date.parse(stamp.slice(0,10)) - Date.parse(data.as_of) > 7 * dayMs ||
      (data.as_of === stamp.slice(0,10) && stamp.slice(11,16) < '15:20')) return null;
  return { ticker, source: 'q4', kind: 'close', price: data.price, market_at: null, session_date: data.as_of };
}
export async function chooseQuotes(symbols, now, primary, fallback, calendar) {
  const found = [], attempts = new Map();
  for (const [source, adapter, normalize] of [['sahmk',primary,tradeQuote],['q4',fallback,closeQuote]]) {
    if (!adapter) continue;
    const missing = symbols.filter(t => !found.some(row => row.ticker === t));
    if (!missing.length) continue;
    const settled = await Promise.allSettled(missing.map(t => adapter(t)));
    const accepted = [];
    settled.forEach((response, i) => {
      const row = response.status === 'fulfilled' && normalize(response.value, missing[i], now, calendar);
      if (row) accepted.push(row);
    });
    found.push(...accepted);
    const errors = [...new Set(settled.filter(r => r.status === 'rejected').map(r => errorStatus(r.reason)))];
    if (accepted.length < missing.length && settled.some(r => r.status === 'fulfilled'))
      errors.push('Missing, stale or invalid quote');
    attempts.set(source, { rows: accepted, expected: missing.length, errors,
      failed: settled.filter(r => r.status === 'rejected').length });
  }
  return { found, attempts };
}
export function dailyRows(rows, ticker, source, from, calendar) {
  if (!Array.isArray(rows)) throw Error('Missing dated prices');
  const seen = new Set();
  return rows.map(row => {
    if (!venueDay(row.date, calendar) || row.date < from || row.date > calendar.lastSession || !validPrice(row.close) ||
        row.is_final !== true || row.partial === true || seen.has(row.date)) throw Error('Unconfirmed, invalid or duplicate session');
    seen.add(row.date);
    return { ticker, source, session_date: row.date, raw_close: row.close, final_verified: true,
      capital_adjusted_close: source === 'sahmk' && validPrice(row.adjusted_close) ? row.adjusted_close : null };
  });
}

const errorStatus = error => /^HTTP [1-5]\d\d$/.test(error?.message) ? error.message :
  error?.name === 'TimeoutError' ? 'Timeout' : 'Invalid response or connection failed';

async function main() {
  const url = process.env.COMPANY_FEED_DEV_URL;
  const secret = process.env.COMPANY_FEED_DEV_KEY;
  if (!url && !secret) { console.log('No development database configured'); return; }
  if (!secret || !/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(url || ''))
    throw Error('Incomplete development project configuration');
  const headers = { apikey: secret, Authorization: 'Bearer ' + secret, 'content-type': 'application/json' };
  const db = (path, method = 'GET', payload, prefer) => get(new URL('/rest/v1/' + path, url), {
    method, headers: { ...headers, ...(prefer ? { Prefer: prefer } : {}) }, body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const rpc = (name, args = {}) => db('rpc/' + name, 'POST', args);
  const tasks = await rpc('claim_market_refresh');
  if (!tasks.length) return;
  const q4 = process.env.Q4_API_KEY && (path => get('https://api.q4.sa/v1/' + path,
    { headers: { 'X-API-Key': process.env.Q4_API_KEY } }));
  const sahmk = process.env.SAHMK_API_KEY && (path => get('https://api.sahmk.sa/api/v1/' + path,
    { headers: { 'X-API-Key': process.env.SAHMK_API_KEY } }));
  const success = new Set();
  try {
    const symbols = await rpc('market_symbols');
    if (!symbols.length) return;
    const calendar = await rpc('market_calendar');
    if (!calendar?.lastSession) throw Error('Verified market calendar unavailable');
    let failed = false;
    const log = async (task, source, covered, expected, changed, latest, detail) => {
      const state = covered === expected ? 'ok' : covered ? 'partial' : 'failed';
      if (state !== 'ok') failed = true;
      await db('market_refresh_results', 'POST', { task, source, covered, expected, changed,
        latest_session: latest ?? null, detail: detail ?? null, state }, 'return=minimal');
    };
    const now = Date.now(), through = calendar.lastSession;
    if (tasks.includes('quotes')) {
      const bulk = (path, adapter, field, limit) => {
        const pages = new Map();
        return async ticker => {
          const index = Math.floor(symbols.indexOf(ticker) / limit);
          if (!pages.has(index)) pages.set(index, adapter(path + symbols.slice(index * limit, (index + 1) * limit).join(',')));
          const payload = await pages.get(index);
          const row = payload[field]?.find(r => r.symbol === ticker);
          return field === 'data' ? { data: row } : row;
        };
      };
      const { attempts } = await chooseQuotes(symbols, now, sahmk && bulk('quotes/?symbols=',sahmk,'quotes',50),
        q4 && bulk('quotes?symbols=',q4,'data',20), calendar);
      if (!attempts.size) await log('quotes','unconfigured',0,symbols.length,0,null,'No permitted automated quote provider configured');
      let total = 0;
      for (const [source, attempt] of attempts) {
        const changed = attempt.rows.length ? await rpc('apply_market_quotes', { p_rows: attempt.rows }) : 0;
        total += attempt.rows.length;
        await log('quotes',source,attempt.rows.length,attempt.expected,changed,
          attempt.rows.map(row => row.session_date).sort().at(-1), attempt.errors.join(' · ') || null);
      }
      if (!attempts.size || (total === symbols.length && (!sahmk ||
          [...attempts.values()].flatMap(r => r.rows).every(r => r.kind === 'trade'))))
        success.add('quotes');
    }
    if (tasks.includes('closes') || tasks.includes('reconcile')) {
      const task = tasks.includes('closes') ? 'closes' : 'reconcile';
      const closed = new Set();
      for (const [source, adapter] of [['q4',q4],['sahmk',sahmk]]) {
        if (!adapter) continue;
        let covered = 0, changed = 0, last = null;
        const errors = new Set();
        for (const ticker of symbols) {
          try {
            // Include the existing account period when old share basis cannot be established.
            const from = calendar.from;
            const query = `from=${from}&to=${through}&limit=2000`;
            const response = source === 'q4'
              ? await adapter(`prices/${ticker}/history?${query}`)
              : await adapter(`historical/${ticker}/?adjustment=none&interval=1d&${query}`);
            if (source === 'sahmk' && response.adjustment !== 'none') throw Error('Unverified price basis');
            if (response.pagination?.has_more || response.has_more) throw Error('History exceeds current approved window');
            const rows = dailyRows(source === 'q4' ? response.data : response.data ?? response.candles,
              ticker, source, from, calendar);
            if (!rows.length) continue;
            const written = await rpc('store_market_closes', { p_rows: rows });
            changed += written.history + written.holdings;
            const latest = rows.map(row => row.session_date).sort().at(-1);
            if (latest === through) {
              covered++;
              closed.add(ticker);
            } else errors.add('Latest final session unavailable');
            if (!last || latest > last) last = latest;
          } catch (error) {
            errors.add(error?.message === 'Unconfirmed, invalid or duplicate session' ? error.message : errorStatus(error));
          }
          await new Promise(resolve => setTimeout(resolve, 1500));
        }
        await log(task,source,covered,symbols.length,changed,last,[...errors].join(' · ') || null);
      }
      if (closed.size === symbols.length || (!q4 && !sahmk)) success.add('closes');
      if (!q4 && !sahmk) await log(task,'unconfigured',0,symbols.length,0,null,'No permitted historical provider configured');
    }
    const categories = [['announcements','announcements,dividends'],['actions','corporate-actions'],['fundamentals','financials']];
    for (const [task, kind] of categories.filter(([t]) => tasks.includes(t))) {
      const out = `market-${task}-${process.pid}.json`;
      const execution = await promisify(execFile)(process.execPath, ['scripts/poll-company-financials.mjs',out], {
        env: { ...process.env, COMPANY_FEED_KIND: kind, COMPANY_FEED_SYMBOLS: symbols.join(',') }, timeout: 150000,
      }).catch(() => null);
      const file = await readFile(out,'utf8').then(JSON.parse).catch(() => null);
      const successes = file?.audit?.filter(r => r.feed.startsWith('q4:') && !r.error && !r.databaseError) || [];
      const problems = [...new Set(file?.audit?.filter(r => r.feed.startsWith('q4:'))
        .map(r => r.error || r.databaseError).filter(Boolean).map(message => errorStatus({ message })) || [])];
      const expected = symbols.length * kind.split(',').length;
      await log(task,q4 ? 'q4' : 'unconfigured',successes.length,expected,
        successes.filter(r => r.database?.changed).length,null,
        (q4 ? problems.join(' · ') || (!execution && !file ? 'Issuer collector timed out or did not start' : null)
          : 'Licensed issuer feed not configured'));
      if (successes.length === expected) success.add(task);
      const issuer = file?.audit?.find(r => r.feed === 'aramco:2222:dividends');
      if (issuer) await log(task,'aramco',!issuer.error && !issuer.databaseError && Array.isArray(issuer.payload) ? 1 : 0,
        symbols.length,issuer.database?.changed ? 1 : 0,null,issuer.error || issuer.databaseError || 'Official coverage: 2222');
      if (!q4 && (task !== 'announcements' || (issuer?.payload?.length && !issuer.databaseError))) success.add(task);
    }
    if (tasks.includes('reconcile')) {
      const [prices, dividends] = await Promise.all([rpc('market_price_conflicts'),rpc('market_dividend_conflicts')]);
      const runs = await rpc('market_refresh_health');
      const compared = runs.filter(r => r.task === 'closes' || r.task === 'reconcile')
        .filter(r => ['q4','sahmk'].includes(r.source));
      const covered = new Set(compared.map(r => r.source)).size === 2
        ? Math.min(symbols.length,...compared.map(r => r.covered)) : 0;
      await log('reconcile','source-comparison',covered,symbols.length,0,null,
        `${prices.length} price and ${dividends.length} payment differences shown`);
      if (covered === symbols.length || !q4 || !sahmk) success.add('reconcile');
    }
    if (failed) process.exitCode = 1;
  } finally {
    for (const task of tasks) await db('market_refresh_settings?task=eq.' + task, 'PATCH',
      { lease_until: null, retry_at: success.has(task) ? null : new Date(Date.now() + 5 * 60000).toISOString() },
      'return=minimal');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
