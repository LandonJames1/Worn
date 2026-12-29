-- A photo can show the piece worn open, for outfit pictures. Existing photos are not changed.
alter table photos drop constraint if exists photos_kind_check;
alter table photos add constraint photos_kind_check check (kind in ('garment','label','open'));
