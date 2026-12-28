create table if not exists app_owner (
  only_one boolean primary key default true check (only_one),
  user_id text not null
);
create table if not exists sessions (
  token_hash text primary key,
  user_id text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create table if not exists sign_in_failures (
  id bigint generated always as identity primary key,
  ip text not null,
  at timestamptz not null default now()
);
create table if not exists items (
  id uuid primary key,
  type text, color text, pattern text, brand text, size text, material text,
  main_photo_id uuid,
  merged_into uuid references items(id),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists photos (
  id uuid primary key,
  item_id uuid references items(id),
  kind text not null default 'garment' check (kind in ('garment','label')),
  full_key text not null unique,
  thumb_key text not null unique,
  full_bytes integer not null default 0,
  thumb_bytes integer not null default 0,
  width integer, height integer,
  replaces_photo_id uuid references photos(id),
  uploaded_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists photos_item on photos(item_id);
do $$ begin
  alter table items add constraint items_main_photo foreign key (main_photo_id) references photos(id);
exception when duplicate_object then null; end $$;
