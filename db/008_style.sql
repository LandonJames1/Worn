-- What the owner says about themselves, for the chat. There is only ever one row.
create table if not exists style (
  only_one boolean primary key default true check (only_one),
  height text, weight text, build text, tops text, bottoms text, shoes text, preferences text,
  updated_at timestamptz not null default now()
);
-- Photos of outfits the owner likes. The photo itself is in photos, without an item.
create table if not exists looks (
  photo_id uuid primary key references photos(id) on delete cascade,
  note text,
  created_at timestamptz not null default now()
);
