// Saves every row about the owner's clothes to a file on this Mac, before a change to how data is stored.
// Photo files are not included, since they are never overwritten. The folder is ignored by git, because it is private.
// Usage: node scripts/save-tables.mjs real
import { mkdirSync, writeFileSync } from 'node:fs';
import pg from 'pg';
import { databaseUrl, target } from './lib.mjs';

const t = target();
const TABLES = ['items', 'photos', 'groupings', 'suggestions', 'ai_usage', 'outfits', 'outfit_items', 'trips', 'trip_outfits', 'trip_items', 'trip_packed', 'style', 'looks', 'wears', 'wear_items', 'wishes', 'wish_items', 'wear_photos', 'dislikes', 'dislike_items', 'ideas', 'idea_items'];
const db = new pg.Client({ connectionString: databaseUrl(t) });
await db.connect();
await db.query('begin transaction isolation level repeatable read read only');
const saved = {};
// A table that is about to be added is not there yet.
const { rows: here } = await db.query('select tablename from pg_tables where schemaname = $1', ['public']);
for (const table of TABLES.filter((t) => here.some((h) => h.tablename === t))) saved[table] = (await db.query(`select to_jsonb(x) as row from ${table} x`)).rows.map((r) => r.row);
await db.end();
mkdirSync('backups', { recursive: true });
const file = `backups/${t}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
writeFileSync(file, JSON.stringify(saved), { mode: 0o600 });
console.log(`Saved ${saved.items.length} items and ${saved.photos.length} photo records to ${file}`);
