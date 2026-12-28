// Creates the one account. Usage: node scripts/create-account.mjs test
// Your password goes only to Neon. It is not shown, saved, or written to any file.
import { createInterface } from 'node:readline/promises';
import pg from 'pg';
import { SITE, authUrl, databaseUrl, neon, target } from './lib.mjs';

const t = target();

function askHidden(question) {
  return new Promise((resolve) => {
    process.stdout.write(question);
    const input = process.stdin;
    let value = '';
    input.setRawMode(true);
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

const db = new pg.Client({ connectionString: databaseUrl(t) });
await db.connect();
try {
  if ((await db.query('select 1 from app_owner')).rowCount) {
    throw new Error('An account already exists here. Nothing was changed.');
  }
  let { WORN_EMAIL: email, WORN_PASSWORD: password } = t === 'dev' || t === 'restore' ? process.env : {};
  if (!email) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    email = (await rl.question('Email: ')).trim();
    rl.close();
    password = await askHidden('Password (12 or more characters, nothing will show as you type): ');
    if (password.length < 12) throw new Error('Use at least 12 characters. Nothing was changed.');
    if ((await askHidden('Same password again: ')) !== password) throw new Error('Those did not match. Nothing was changed.');
  }
  const url = authUrl(t);
  let res;
  try {
    neon(t, ['neon-auth', 'config', 'email-password', 'update', '--no-disable-sign-up']);
    res = await fetch(`${url}/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: SITE },
      body: JSON.stringify({ email, password, name: 'Owner' }),
    });
  } finally {
    neon(t, ['neon-auth', 'config', 'email-password', 'update', '--disable-sign-up']);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Neon said: ${data.message ?? res.status}`);
  await db.query('insert into app_owner (user_id) values ($1)', [data.user.id]);
  console.log('Account created, and new sign-ups are blocked.');
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await db.end();
}
