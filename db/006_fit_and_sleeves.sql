alter table items add column if not exists fit text;
alter table items add column if not exists sleeves text;
alter table suggestions add column if not exists fit text;
alter table suggestions add column if not exists sleeves text;
alter table suggestions add column if not exists brand text;
alter table suggestions add column if not exists size text;
alter table suggestions add column if not exists material text;
-- What the photo was when Claude was asked. Answers from before this column existed are asked again, once.
alter table suggestions add column if not exists kind text;
