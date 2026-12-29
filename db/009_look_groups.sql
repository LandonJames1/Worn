-- The groups a photo of an outfit they like is in, such as "Summer outfits". A group exists as long as a photo is in it.
alter table looks add column if not exists groups text[] not null default '{}';
