// Usage: node scripts/deploy-api.mjs test
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import pg from 'pg';
import { S3Client, PutBucketCorsCommand } from '@aws-sdk/client-s3';
import { databaseUrl, neon, target, apiUrl, SITE } from './lib.mjs';

const t = target();
const db = new pg.Client({ connectionString: databaseUrl(t) });
await db.connect();
for (const f of readdirSync('db').filter((f) => f.endsWith('.sql')).sort()) await db.query(readFileSync(`db/${f}`, 'utf8'));
await db.end();
console.log('Database tables ready');
neon(t, ['deploy', '--no-env-pull', '--update-existing'], { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, WORN_TARGET: t } });
console.log('API:', apiUrl(t));

// Only the app's address may use the photo bucket from a browser.
const dir = mkdtempSync(join(tmpdir(), 'worn-'));
try {
  const file = join(dir, 'env');
  neon(t, ['env', 'pull', '--file', file], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, WORN_TARGET: t } });
  const env = parseEnv(readFileSync(file, 'utf8'));
  const s3 = new S3Client({
    region: env.AWS_REGION,
    endpoint: env.AWS_ENDPOINT_URL_S3,
    forcePathStyle: true,
    credentials: { accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY },
  });
  // The restore branch inherits its bucket from dev, and Neon does not allow this setting on an inherited one.
  if (t !== 'restore') await s3.send(new PutBucketCorsCommand({
    Bucket: 'photos',
    CORSConfiguration: {
      CORSRules: [{
        AllowedOrigins: t === 'dev' || t === 'restore' ? [SITE, 'http://localhost:4173'] : [SITE],
        AllowedMethods: ['GET', 'PUT'],
        AllowedHeaders: ['content-type'],
        MaxAgeSeconds: 3600,
      }],
    },
  }));
  console.log(t === 'restore' ? 'Photo storage inherited from dev, not limited to the app' : 'Photo storage limited to the app');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
