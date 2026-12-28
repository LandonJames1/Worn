create table if not exists outfits (
  id uuid primary key,
  name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists outfit_items (
  outfit_id uuid not null references outfits(id) on delete cascade,
  item_id uuid not null references items(id) on delete cascade,
  position integer not null,
  primary key (outfit_id, item_id)
);
create index if not exists outfit_items_item on outfit_items(item_id);
create table if not exists trips (
  id uuid primary key,
  destination text not null,
  start_date date, end_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists trip_outfits (
  trip_id uuid not null references trips(id) on delete cascade,
  outfit_id uuid not null references outfits(id) on delete cascade,
  position integer not null,
  primary key (trip_id, outfit_id)
);
create table if not exists trip_items (
  trip_id uuid not null references trips(id) on delete cascade,
  item_id uuid not null references items(id) on delete cascade,
  position integer not null,
  primary key (trip_id, item_id)
);
create table if not exists trip_packed (
  trip_id uuid not null references trips(id) on delete cascade,
  item_id uuid not null references items(id) on delete cascade,
  primary key (trip_id, item_id)
);
