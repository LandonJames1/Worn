// Runs every automated check against the dev branch. Never touches the real or test data.
// Usage: node scripts/test.mjs [types|search|api|build|phone]   With no name, runs them all.
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import pg from 'pg';
import { apiUrl, authUrl, databaseUrl } from './lib.mjs';

const env = {
  ...process.env, ...parseEnv(readFileSync('.env.dev', 'utf8')),
  WORN_TARGET: 'dev', VITE_API_URL: apiUrl('dev'), WORN_RESTORE_URL: apiUrl('restore'), WORN_AUTH_URL: authUrl('dev'),
};
const parts = {
  types: ['tsc', '--noEmit'],
  search: ['vitest', 'run', '--root', '.', 'tests/filter.test.ts', 'tests/zip.test.ts', 'tests/plans.test.ts'],
  api: ['vitest', 'run', '--root', '.', 'tests/api.test.ts'],
  build: ['vite', 'build', '--logLevel', 'warn'],
  phone: ['playwright', 'test', ...process.argv.slice(3)],
};
const run = (name) => new Promise((resolve) => {
  const started = Date.now();
  execFile('npx', parts[name], { env, maxBuffer: 20e6 }, (error, stdout, stderr) => {
    console.log(`\n=== ${name}: ${error ? 'FAILED' : 'passed'} in ${((Date.now() - started) / 1000).toFixed(1)}s\n${stdout}${stderr}`);
    resolve(!error);
  });
});

const only = process.argv[2];
if (!only || only === 'api' || only === 'phone') {
  // Some tests enter wrong passwords on purpose. Forget those from earlier runs, so repeated runs are not locked out.
  const db = new pg.Client({ connectionString: databaseUrl('dev') });
  await db.connect();
  const { rowCount } = await db.query('delete from sign_in_failures');
  await db.end();
  console.log(`Cleared ${rowCount} wrong passwords from earlier test runs on dev`);
}
let ok;
if (only) ok = await run(only);
else {
  // These do not affect each other. The phone test counts items the API test adds, and needs the build.
  ok = (await Promise.all(['types', 'search', 'api', 'build'].map(run))).every(Boolean);
  if (ok) ok = await run('phone');
}
process.exit(ok ? 0 : 1);
