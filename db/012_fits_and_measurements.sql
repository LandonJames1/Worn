-- How an item fits the owner, and where it does not, such as "Shoulders, Sleeves".
alter table items add column if not exists fits text;
alter table items add column if not exists spots text;
-- Body measurements, for size charts.
alter table style add column if not exists chest text;
alter table style add column if not exists waist text;
alter table style add column if not exists hips text;
alter table style add column if not exists inseam text;
-- A photo of the owner in what they wore that day. The photo itself is in photos, without an item.
create table if not exists wear_photos (
  photo_id uuid primary key references photos(id) on delete cascade,
  wear_id uuid not null unique references wears(id) on delete cascade,
  created_at timestamptz not null default now()
);
