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

// Asks for something secret. Nothing shows as you type or paste.
export function askHidden(question) {
  return new Promise((resolve) => {
    const input = process.stdin;
    let value = '';
    // Hide typing before asking, so not even a fast paste can show.
    input.setRawMode(true);
    process.stdout.write(question);
    input.setEncoding('utf8');
    input.resume();
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\u0003') { input.setRawMode(false); console.log(); process.exit(1); }
        if (ch === '\r' || ch === '\n') {
          input.off('data', onData);
          input.setRawMode(false);
          input.pause();
          console.log();
          return resolve(value);
        }
        if (ch === '\u007f') value = value.slice(0, -1);
        else if (ch >= ' ') value += ch;
      }
    };
    input.on('data', onData);
  });
}
