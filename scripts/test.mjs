// Runs every automated check against the dev and restore branches. Never touches the owner's closet.
// Usage: node scripts/test.mjs [types|search|api|build|phone|backup]   With no name, runs them all.
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import pg from 'pg';
import { apiUrl, authUrl, databaseUrl } from './lib.mjs';

const [dev, restore] = [apiUrl('dev'), apiUrl('restore')];
const env = {
  ...process.env, ...parseEnv(readFileSync('.env.dev', 'utf8')),
  WORN_TARGET: 'dev', VITE_API_URL: restore, WORN_DEV_URL: dev, WORN_RESTORE_URL: restore, WORN_AUTH_URL: authUrl('dev'),
};
const parts = {
  types: ['tsc', '--noEmit'],
  search: ['vitest', 'run', '--root', '.', 'tests/filter.test.ts', 'tests/zip.test.ts', 'tests/plans.test.ts', 'tests/shop.test.ts', 'tests/figure.test.ts'],
  api: ['vitest', 'run', '--root', '.', 'tests/api.test.ts'],
  build: ['vite', 'build', '--logLevel', 'warn'],
  phone: ['playwright', 'test', 'app.e2e.ts', ...process.argv.slice(3)],
  backup: ['playwright', 'test', 'backup.e2e.ts'],
};
const run = (name) => new Promise((resolve) => {
  const started = Date.now();
  // The API tests use dev and the phone tests use restore, so they can run at the same time.
  execFile('npx', parts[name], { env: name === 'api' ? { ...env, VITE_API_URL: dev } : env, maxBuffer: 20e6 }, (error, stdout, stderr) => {
    console.log(`\n=== ${name}: ${error ? 'FAILED' : 'passed'} in ${((Date.now() - started) / 1000).toFixed(1)}s\n${stdout}${stderr}`);
    resolve(!error);
  });
});

const only = process.argv[2];
if (!only || ['api', 'phone', 'backup'].includes(only)) {
  // Some tests enter wrong passwords on purpose. Forget those from earlier runs, so repeated runs are not locked out.
  await Promise.all(['dev', 'restore'].map(async (t) => {
    const db = new pg.Client({ connectionString: databaseUrl(t) });
    await db.connect();
    const { rowCount } = await db.query('delete from sign_in_failures');
    // Made-up costs add up over many runs and would reach the monthly stop. Details left by a run that failed would confuse the next.
    await db.query('delete from ai_usage');
    await db.query('update style set height = null, weight = null, build = null, tops = null, bottoms = null, shoes = null, chest = null, waist = null, hips = null, inseam = null, preferences = null');
    await db.end();
    console.log(`Cleared ${rowCount} wrong passwords from earlier test runs on ${t}`);
  }));
}
let ok;
if (only) ok = await run(only);
else {
  // These do not affect each other, except that the phone tests need the build.
  ok = (await Promise.all([...['types', 'search', 'api'].map(run), run('build').then((built) => built && run('phone'))])).every(Boolean);
  // This one uses both areas, so it waits until they are free.
  if (ok) ok = await run('backup');
}
process.exit(ok ? 0 : 1);
