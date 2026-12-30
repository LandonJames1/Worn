-- Outfits Claude suggested that the owner said are not for them, with why, if they said so.
-- pieces is how many it had, so one with a deleted piece is not mistaken for a smaller outfit.
create table if not exists dislikes (
  id uuid primary key,
  name text,
  reason text,
  pieces integer not null,
  created_at timestamptz not null default now()
);
create table if not exists dislike_items (
  dislike_id uuid not null references dislikes(id) on delete cascade,
  item_id uuid not null references items(id) on delete cascade,
  position integer not null,
  primary key (dislike_id, item_id)
);
create index if not exists dislike_items_item on dislike_items(item_id);
