-- Photos with a transparent background also store the cutout shape. Older photos leave these blank.
alter table photos add column if not exists mask_key text unique;
alter table photos add column if not exists thumb_mask_key text unique;
alter table photos add column if not exists mask_bytes integer not null default 0;
alter table photos add column if not exists thumb_mask_bytes integer not null default 0;

-- Remembers each "Same item" so it can be undone exactly.
create table if not exists groupings (
  id uuid primary key,
  keep_id uuid not null references items(id) on delete cascade,
  filled jsonb not null default '{}',
  members jsonb not null,
  created_at timestamptz not null default now()
);
