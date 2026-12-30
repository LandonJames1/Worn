-- Each time an outfit was worn. The pieces are copied, so changing or deleting the outfit later does not change what was worn.
create table if not exists wears (
  id uuid primary key,
  outfit_id uuid references outfits(id) on delete set null,
  name text,
  worn_on date not null,
  rating text check (rating in ('loved', 'fine', 'no')),
  created_at timestamptz not null default now(),
  unique (outfit_id, worn_on)
);
create table if not exists wear_items (
  wear_id uuid not null references wears(id) on delete cascade,
  item_id uuid not null references items(id) on delete cascade,
  position integer not null,
  primary key (wear_id, item_id)
);
create index if not exists wear_items_item on wear_items(item_id);
-- Things to buy that the owner wants to remember. products are links to what was found in stores, never the photos themselves.
create table if not exists wishes (
  id uuid primary key,
  name text not null,
  note text not null default '',
  search text not null,
  products jsonb,
  created_at timestamptz not null default now()
);
create table if not exists wish_items (
  wish_id uuid not null references wishes(id) on delete cascade,
  item_id uuid not null references items(id) on delete cascade,
  position integer not null,
  primary key (wish_id, item_id)
);
