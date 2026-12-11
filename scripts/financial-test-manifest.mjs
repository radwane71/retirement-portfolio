import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';

const git = args => {
  const result = spawnSync('git', args, { encoding: 'utf8' });
  if (result.status !== 0) throw Error(result.stderr);
  return result.stdout.trim();
};
if (git(['status', '--porcelain', '--untracked-files=no'])) throw Error('Commit tracked changes before running release tests');
const commit = git(['rev-parse', 'HEAD']);
const run = spawnSync(process.execPath, ['tests/run-all.js'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const summary = run.stdout?.match(/=== (\d+) test files: (?:(\d+) failed|all passed) ===/);
if (!summary) throw Error('Test run did not reach completion');
const assets = ['financial-integrity.html','js/financial-data.js','js/financial-engine.js','js/financial-integrity.js'].map(path =>
  ({ path, sha256: createHash('sha256').update(fs.readFileSync(path)).digest('hex') }));
if (git(['rev-parse', 'HEAD']) !== commit || git(['status', '--porcelain', '--untracked-files=no']))
  throw Error('Tree changed during test execution');
const failed = Number(summary[2] || 0);
const filename = process.argv[2] || 'data/financial-integrity-tests.json';
fs.writeFileSync(filename, JSON.stringify({ commit, date: new Date().toISOString(), passed: Number(summary[1]) - failed,
  failed, assets }, null, 2) + '\n');
console.log(`${commit}  ${summary[0]}`);
process.exitCode = failed ? 1 : 0;
