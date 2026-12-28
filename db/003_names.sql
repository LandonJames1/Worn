-- An optional name for each item, such as "Dad's old jacket". Existing items stay blank.
alter table items add column if not exists name text;
