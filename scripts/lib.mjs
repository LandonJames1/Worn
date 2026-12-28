import { execFileSync } from 'node:child_process';

export const PROJECT = 'still-pond-37646087';
// real = main. test = the owner's phone testing. dev = automated tests. restore = where tests restore backups.
export const BRANCHES = { real: 'main', test: 'test', dev: 'dev', restore: 'restore-check' };
export const SITE = 'https://landonjames1.github.io';

export function target() {
  const t = process.argv[2];
  if (!Object.hasOwn(BRANCHES, t)) {
    console.error('Say which one: real, test, dev, or restore');
    process.exit(1);
  }
  return t;
}

export function neon(t, args, opts = {}) {
  return execFileSync('npx', ['-y', 'neon@latest', ...args, '--project-id', PROJECT, '--branch', BRANCHES[t]], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    ...opts,
  });
}

export const authUrl = (t) => JSON.parse(neon(t, ['neon-auth', 'status', '-o', 'json'])).base_url;
export const apiUrl = (t) => JSON.parse(neon(t, ['functions', 'get', 'api', '-o', 'json'])).invocation_url.replace(/\/$/, '');
export const databaseUrl = (t) => execFileSync(
  'npx', ['-y', 'neon@latest', 'connection-string', BRANCHES[t], '--project-id', PROJECT],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim().replace('sslmode=require', 'sslmode=verify-full');
