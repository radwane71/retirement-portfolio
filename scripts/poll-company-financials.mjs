import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const aramcoUrl = 'https://www.aramco.com/en/investors/shareholder-information/dividends-schedule';
const codes = ['1010','1150','1180','2010','2222','2270','2284','2310','3030','3040',
  '4001','4002','4164','4321','4333','4342','5110','7010','7202'];
const clean = value => value.replace(/<[^>]*>/g, '').replace(/&nbsp;|[\u064b-\u065f\u00a0]/g, ' ').trim();
const englishDate = value => {
  if (!/^[A-Z][a-z]+ \d{1,2}, \d{4}$/.test(value)) throw Error('Issuer date format changed');
  return new Date(value + ' UTC').toISOString().slice(0, 10);
};
export function aramcoRows(html) {
  const tables = [...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)]
    .filter(([, table]) => table.includes('Eligibility date') && table.includes('Pay date'));
  if (tables.length !== 1) throw Error('Expected one issuer distribution table');
  const rows = [...tables[0][1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].slice(1);
  const parsed = rows.map(([, row]) => {
    const [period, amount, type, eligibility, payment, extra] =
      [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(([, cell]) => clean(cell));
    if (!period || !/^\d+\.\d+$/.test(amount) || !['Ordinary', 'Performance-linked'].includes(type) || extra !== undefined)
      throw Error('Issuer distribution row format changed');
    const eligibilityDate = englishDate(eligibility);
    return { id: period + '/' + type + (type === 'Ordinary' ? '' : '/' + eligibilityDate), period, type,
      dps: Number(amount), eligible_on: eligibilityDate,
      paid_on: englishDate(payment), published_on: null, source_updated_at: null };
  }).sort((a, b) => a.id.localeCompare(b.id));
  if (!parsed.length || new Set(parsed.map(r => r.id)).size !== parsed.length)
    throw Error('Empty or ambiguous issuer schedule');
  return parsed;
}

const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const bodyFor = payload => JSON.stringify(canonical(payload));
const digest = payload => createHash('sha256').update(bodyFor(payload)).digest('hex');
const request = (url, options = {}) => fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20000), ...options });

async function q4Pages(path, query, apiKey, cursorPagination = false) {
  const rows = [], sources = new Map();
  let cursor = null;
  for (let page = 1; page <= 50; page++) {
    await new Promise(resolve => setTimeout(resolve, 1500));
    const params = new URLSearchParams(query);
    if (!cursorPagination) params.set('page', String(page));
    else if (cursor) params.set('cursor', cursor);
    const resp = await request(`https://api.q4.sa/v1/${path}?${params}`, { headers: { 'X-API-Key': apiKey } });
    if (!resp.ok) throw Error('HTTP ' + resp.status);
    const json = await resp.json();
    const next = json.pagination?.next_cursor;
    const more = cursorPagination ? typeof next === 'string' && next.length > 0 : json.pagination?.has_more;
    if (!Array.isArray(json.data) || (cursorPagination ? next !== null && typeof next !== 'string'
      : typeof more !== 'boolean') || (more && (!json.data.length || (cursorPagination && next === cursor))))
      throw Error('Invalid Q4 page');
    rows.push(...json.data);
    for (const source of json.sources || []) sources.set(source.id, source);
    if (!more) {
      const stable = items => items
        .map(item => [bodyFor(item), item]).sort(([a], [b]) => a.localeCompare(b)).map(([, item]) => item);
      return { rows: stable(rows), sources: stable([...sources.values()]) };
    }
    cursor = next;
  }
  throw Error('Q4 pagination cap reached');
}

async function main() {
  const [output, ...args] = process.argv.slice(2);
  if (!output) throw Error('Usage: node scripts/poll-company-financials.mjs audit.json [--aramco-file file]');
  const imported = args[0] === '--aramco-file' ? args[1] : null;
  const apiKey = process.env.Q4_API_KEY;
  const kinds = process.env.COMPANY_FEED_KIND?.split(',') || ['dividends','corporate-actions','announcements'];
  const wanted = process.env.COMPANY_FEED_SYMBOLS?.split(',') || codes;
  if (kinds.some(t => !['dividends','corporate-actions','announcements','financials'].includes(t)) ||
      wanted.some(t => !/^\d{4}$/.test(t))) throw Error('Invalid issuer poll configuration');
  const devUrl = process.env.COMPANY_FEED_DEV_URL;
  const devKey = process.env.COMPANY_FEED_DEV_KEY;
  if (Boolean(devUrl) !== Boolean(devKey)) throw Error('Incomplete development database configuration');
  if (imported && devUrl) throw Error('Recorded responses cannot be published by the live collector');
  if (devUrl && !/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(devUrl))
    throw Error('Expected a Supabase development project URL');
  const audit = [];
  const collect = async (feed, read) => {
    let result;
    try {
      const payload = await read();
      result = { feed, digest: digest(payload), payload, error: null };
    } catch (error) {
      result = { feed, digest: null, payload: null, error: error.message };
    }
    audit.push(result);
    if (devUrl) {
      try {
        const res = await request(new URL('/rest/v1/rpc/record_company_feed_poll', devUrl), {
          method: 'POST', headers: { apikey: devKey, 'content-type': 'application/json',
            ...(!devKey.startsWith('sb_secret_') && { Authorization: 'Bearer ' + devKey }) },
          body: JSON.stringify({ p_feed: feed, p_digest: result.digest, p_payload: result.payload, p_error: result.error }),
        });
        if (!res.ok) throw Error('HTTP ' + res.status);
        result.database = await res.json();
      } catch (error) { result.databaseError = error.message; }
    }
  };
  if (wanted.includes('2222') && kinds.includes('dividends')) {
    await collect('aramco:2222:dividends', async () => {
      if (imported) return aramcoRows(await readFile(imported, 'utf8'));
      const reply = await request(aramcoUrl);
      if (!reply.ok) throw Error('HTTP ' + reply.status);
      return aramcoRows(await reply.text());
    });
  }
  if (apiKey) {
    for (const code of wanted) {
      for (const type of kinds) {
        const announcement = type === 'announcements';
        const path = announcement ? 'announcements' : `companies/${code}/${type}`;
        const params = announcement ? { symbols: code, from: '2025-12-11', limit: '500' } : {};
        await collect(`q4:${code}:${type}`, () => q4Pages(path, params, apiKey, announcement));
      }
    }
  }
  await writeFile(output, JSON.stringify({
    observed_at: new Date().toISOString(), recorded_response: Boolean(imported), q4_configured: !!apiKey, audit,
  }, null, 2) + '\n');
  if (audit.some(r => r.error || r.databaseError)) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
