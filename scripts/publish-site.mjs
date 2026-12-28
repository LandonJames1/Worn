// Builds the app and publishes it to the gh-pages branch. Usage: node scripts/publish-site.mjs test
// test goes to /Worn/test/, real goes to /Worn/. Publishing one leaves the other alone.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apiUrl, target } from './lib.mjs';

const t = target();
if (t === 'dev' || t === 'restore') throw new Error(`${t} is only for automated tests`);
execFileSync('npx', ['vite', 'build', '--logLevel', 'warn'], {
  stdio: 'inherit', env: { ...process.env, WORN_TARGET: t, VITE_API_URL: apiUrl(t) },
});

const git = (args, cwd = '.') => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const remote = git(['remote', 'get-url', 'origin']);
const dir = mkdtempSync(join(tmpdir(), 'worn-site-'));
try {
  if (git(['ls-remote', '--heads', 'origin', 'gh-pages'])) git(['clone', '-q', '--depth', '1', '--branch', 'gh-pages', remote, dir]);
  else {
    git(['init', '-q', '-b', 'gh-pages'], dir);
    git(['remote', 'add', 'origin', remote], dir);
  }
  for (const k of ['user.name', 'user.email']) git(['config', k, git(['config', k])], dir);
  if (t === 'test') {
    rmSync(join(dir, 'test'), { recursive: true, force: true });
    cpSync('dist', join(dir, 'test'), { recursive: true });
  } else {
    for (const f of readdirSync(dir)) if (!['.git', 'test'].includes(f)) rmSync(join(dir, f), { recursive: true });
    cpSync('dist', dir, { recursive: true });
  }
  writeFileSync(join(dir, '.nojekyll'), '');
  if (!existsSync(join(dir, 'index.html'))) {
    writeFileSync(join(dir, 'index.html'), '<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Worn</title><p>Not ready yet.</p>');
  }
  git(['add', '-A'], dir);
  if (git(['status', '--porcelain'], dir)) {
    git(['commit', '-q', '-m', `Publish ${t} app`], dir);
    git(['push', '-q', 'origin', 'gh-pages'], dir);
    console.log('Published');
  } else console.log('Already up to date');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
