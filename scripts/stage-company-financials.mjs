import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const keys = {
  company_dividends: ['ticker', 'event_key', 'official_announcement_id', 'kind', 'status', 'distribution_type', 'dps', 'announced_on',
    'eligible_on', 'ex_on', 'paid_on', 'share_basis_on', 'period_from', 'period_through'],
  company_actions: ['ticker', 'event_key', 'action_type', 'effective_date', 'old_shares', 'new_shares'],
  company_financial_coverage: ['ticker', 'kind', 'period_from', 'period_through'],
  company_financial_reviews: ['ticker', 'period_from', 'period_through', 'valid_until', 'sustainability', 'valuation',
    'valuation_id', 'valuation_date', 'valuation_inputs'],
};
const evidence = ['source_url', 'observed_on', 'source_updated_at'];
const allowedSource = v => {
  const url = new URL(v);
  return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    ['www.saudiexchange.sa', 'saudiexchange.sa', 'www.edaa.sa', 'edaa.sa'].includes(url.hostname);
};
const literal = v => v === null ? 'NULL' : "'" + String(v).replaceAll("'", "''") + "'";

export function stageSql(input, { automated = false } = {}) {
  if (!input || Array.isArray(input) || Object.keys(input).some(key => !Object.hasOwn(keys, key)))
    throw Error('Unknown financial table or invalid input');
  const statements = ['BEGIN;', 'SET LOCAL standard_conforming_strings = on;'];
  for (const [table, rows] of Object.entries(input)) {
    if (!Array.isArray(rows)) throw Error('Expected rows in ' + table);
    if (automated && !['company_dividends', 'company_actions'].includes(table))
      throw Error('Coverage and financial reviews require manual evidence');
    const columns = [...keys[table], ...evidence];
    for (const row of rows) {
      if (!row || !/^\d{4}$/.test(row.ticker) || !allowedSource(row.source_url) ||
        !/^\d{4}-\d\d-\d\d$/.test(row.observed_on) || !Number.isFinite(Date.parse(row.source_updated_at)))
        throw Error('Missing or unapproved company evidence');
      if (automated && row.kind === 'forward') throw Error('Forward policies require review');
      if (Object.keys(row).some(k => !columns.includes(k))) throw Error('Unexpected field in ' + table);
      const values = columns.map(key => {
        const value = row[key] ?? (key === 'official_announcement_id' && row.kind === 'payment'
          ? new URL(row.source_url).searchParams.get('anId') : null);
        const optional = ['eligible_on', 'ex_on', 'paid_on', 'valuation_id', 'valuation_date', 'valuation_inputs'];
        if (row.kind === 'forward') optional.push('official_announcement_id');
        if (value === null && !optional.includes(key))
          throw Error('Missing field ' + key);
        if (value !== null && !['string', 'number'].includes(typeof value)) throw Error('Invalid ' + key);
        return literal(value);
      });
      // Exact repeats are harmless. A changed payload causes the entire batch to
      // fail, including any batch attempting to overwrite a reviewed event.
      const anchor = table === 'company_financial_coverage' ? ['ticker', 'kind', 'period_from', 'period_through']
        : table === 'company_financial_reviews' ? ['ticker', 'period_through'] : ['ticker', 'event_key'];
      const comparison = keys[table].filter(k => !anchor.includes(k)).map(k =>
        `existing.${k} IS NOT DISTINCT FROM proposed.${k}`).join(' AND ');
      // The ON CONFLICT branch performs no update on exact replay. Changed
      // economics deliberately violate the verification CHECK and roll back.
      statements.push(`INSERT INTO public.${table} AS existing (${columns.join(', ')}, verification)` +
        ` VALUES (${values.join(', ')}, 'pending') ON CONFLICT (${anchor.join(', ')}) DO UPDATE` +
        ` SET verification = 'changed_record_requires_review' WHERE NOT (${comparison
          ? comparison.replaceAll('proposed.', 'excluded.') : 'true'});`);
    }
  }
  return statements.concat('COMMIT;', '').join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , mode, source] = process.argv;
  if (!source || !['--file', '--feed'].includes(mode))
    throw Error('Usage: node scripts/stage-company-financials.mjs --file reviewed-source.json | --feed https://…');
  let raw;
  if (mode === '--file') {
    raw = await fs.readFile(source, 'utf8');
  } else {
    const endpoint = new URL(source);
    if (!allowedSource(endpoint)) throw Error('The feed must use an approved HTTPS origin');
    const res = await fetch(endpoint, { signal: AbortSignal.timeout(15000), redirect: 'error' });
    if (!res.ok || !res.headers.get('content-type')?.includes('application/json'))
      throw Error('No supported JSON feed returned from the approved endpoint');
    raw = await res.text();
  }
  process.stdout.write(stageSql(JSON.parse(raw), { automated: mode === '--feed' }));
}
