alter table suggestions add column if not exists name text;
-- Which wording of the question was answered. When the question improves, items that could benefit are asked once more.
alter table suggestions add column if not exists version integer not null default 1;
