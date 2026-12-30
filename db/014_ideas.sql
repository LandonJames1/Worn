-- Outfits with pieces the owner does not own yet. unowned describes those pieces. Once the last one is filled in, it moves to outfits.
create table if not exists ideas (
  id uuid primary key,
  name text not null,
  note text not null default '',
  unowned jsonb not null,
  created_at timestamptz not null default now()
);
create table if not exists idea_items (
  idea_id uuid not null references ideas(id) on delete cascade,
  item_id uuid not null references items(id) on delete cascade,
  position integer not null,
  primary key (idea_id, item_id)
);
create index if not exists idea_items_item on idea_items(item_id);
-- An outfit that was turned down can also have such pieces.
alter table dislikes add column if not exists unowned jsonb not null default '[]';
