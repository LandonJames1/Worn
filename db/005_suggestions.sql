-- What Claude suggested for a photo. Kept apart from the item's own details until the owner accepts it.
-- answered_at is empty while an answer is on its way.
create table if not exists suggestions (
  photo_id uuid primary key references photos(id) on delete cascade,
  type text, color text, pattern text,
  asked_at timestamptz not null default now(),
  answered_at timestamptz
);
-- What each request cost, so the app can show it and stop at the monthly limit.
create table if not exists ai_usage (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  purpose text not null,
  model text not null,
  input_tokens integer not null,
  output_tokens integer not null,
  dollars double precision not null
);
create index if not exists ai_usage_at on ai_usage(at);
