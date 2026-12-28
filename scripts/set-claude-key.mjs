// Saves your Claude key in Neon. Usage: node scripts/set-claude-key.mjs test
// The key goes only to Anthropic, to check it, and to Neon. It is not shown, saved, or written to any file here.
import { execFileSync } from 'node:child_process';
import { askHidden, target } from './lib.mjs';

const t = target();
if (t !== 'test' && t !== 'real') {
  console.error('Automated tests use made-up answers and never need a key.');
  process.exit(1);
}
const key = (await askHidden('Paste your Claude key and press Return (nothing will show): ')).trim();
if (!/^sk-ant-[\w-]+$/.test(key)) {
  console.error('That does not look like a Claude key. It should start with sk-ant-. Nothing was changed.');
  process.exit(1);
}
// Looking up a model is free.
const res = await fetch('https://api.anthropic.com/v1/models/claude-haiku-5-5', { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' } })
  .catch(() => null);
if (!res?.ok) {
  console.error(res?.status === 401 ? 'Claude did not accept that key. Nothing was changed.' : `The key could not be checked (${res?.status ?? 'no connection'}). Nothing was changed.`);
  process.exit(1);
}
console.log('Claude accepted the key. Saving it in Neon…');
try {
  execFileSync('node', ['scripts/deploy-api.mjs', t], { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, WORN_CLAUDE_KEY: key } });
} catch {
  console.error('Saving the key did not finish. Run this again.');
  process.exit(1);
}
console.log('Done. Close the app and open it again.');
