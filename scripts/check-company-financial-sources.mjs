import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function approvedEvidenceUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.port || url.username || url.password ||
    !['www.saudiexchange.sa', 'saudiexchange.sa', 'www.edaa.sa', 'edaa.sa'].includes(url.hostname))
    throw Error('Unapproved evidence URL');
  return url.href;
}

export async function collectEvidence(urls, destination, fetchSource = fetch) {
  await fs.mkdir(destination, { recursive: true });
  const results = [];
  for (const href of [...new Set(urls.map(approvedEvidenceUrl))]) {
    try {
      const response = await fetchSource(href, { redirect: 'error', signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw Error('HTTP ' + response.status);
      const kind = response.headers.get('content-type')?.split(';')[0];
      const ext = { 'text/html': 'html', 'application/pdf': 'pdf', 'application/json': 'json' }[kind];
      if (!ext) throw Error('Unsupported response type');
      const reader = response.body.getReader();
      let size = 0;
      const chunks = [];
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.length;
        if (size > 8 * 1024 * 1024) { await reader.cancel(); throw Error('Evidence exceeds 8 MiB'); }
        chunks.push(Buffer.from(chunk.value));
      }
      const bytes = Buffer.concat(chunks);
      if (!bytes.length) throw Error('Empty source');
      const digest = createHash('sha256').update(bytes).digest('hex');
      const filename = digest + '.' + ext;
      let changed = true;
      try { await fs.writeFile(path.join(destination, filename), bytes, { flag: 'wx' }); }
      catch (error) { if (error.code !== 'EEXIST') throw error; changed = false; }
      results.push({ href, filename, digest, changed, status: 'awaiting_review',
        observed_at: new Date().toISOString(), last_modified: response.headers.get('last-modified') });
    } catch (error) {
      results.push({ href, status: 'unavailable', observed_at: new Date().toISOString(), error: error.message });
    }
  }
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , config, destination] = process.argv;
  if (!config || !destination) throw Error('Usage: node scripts/check-company-financial-sources.mjs urls.json evidence-dir');
  const results = await collectEvidence(JSON.parse(await fs.readFile(config, 'utf8')), destination);
  const runFile = 'run-' + new Date().toISOString().replaceAll(':', '-') + '.json';
  await fs.writeFile(path.join(destination, runFile), JSON.stringify(results, null, 2), { flag: 'wx' });
  console.log(JSON.stringify({ report: runFile, sources: results.length, available: results.filter(r => r.digest).length }));
  if (results.some(r => r.status === 'unavailable')) process.exitCode = 1;
}
