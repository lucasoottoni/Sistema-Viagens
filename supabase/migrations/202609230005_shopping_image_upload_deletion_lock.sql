-- Migration: 202609230005_shopping_image_upload_deletion_lock.sql
-- Harden shopping image uploads by verifying that a coherent metadata row exists
-- in public.shopping_item_images and locking the trip row FOR KEY SHARE to serialize
-- with trip deletion preparation (prepare_trip_deletion's FOR UPDATE lock).

create or replace function public.can_upload_shopping_image(object_path text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_trip_id uuid;
  target_item_id uuid;
  uploader_id uuid;
  trip_deletion_at timestamptz;
begin
  if auth.uid() is null then
    return false;
  end if;

  target_trip_id := nullif(split_part(object_path, '/', 1), '')::uuid;
  target_item_id := nullif(split_part(object_path, '/', 2), '')::uuid;
  uploader_id := nullif(split_part(object_path, '/', 3), '')::uuid;

  if target_trip_id is null or target_item_id is null or uploader_id is null then
    return false;
  end if;

  if uploader_id <> auth.uid() then
    return false;
  end if;

  -- Acquire FOR KEY SHARE on the trip row.
  -- This serializes with prepare_trip_deletion which acquires FOR UPDATE on the same trip.
  select deletion_requested_at
  into trip_deletion_at
  from public.trips
  where id = target_trip_id
  for key share;

  if not found or trip_deletion_at is not null then
    return false;
  end if;

  -- Verify the user has editor or owner role in the trip
  if not exists (
    select 1
    from public.trip_members
    where trip_id = target_trip_id
      and user_id = auth.uid()
      and role in ('owner', 'editor')
  ) then
    return false;
  end if;

  -- Verify coherent metadata exists: the shopping item image row must already be
  -- inserted with matching storage_path, item_id, and list belonging to the trip.
  return exists (
    select 1
    from public.shopping_item_images images
    join public.shopping_items items on items.id = images.item_id
    join public.shopping_lists lists on lists.id = items.list_id
    where images.storage_path = object_path
      and images.item_id = target_item_id
      and lists.trip_id = target_trip_id
  );
exception
  when others then
    return false;
end;
$$;

revoke all on function public.can_upload_shopping_image(text) from public, anon, authenticated;
grant execute on function public.can_upload_shopping_image(text) to authenticated;

drop policy if exists "editors upload shopping images" on storage.objects;
create policy "editors upload shopping images"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'shopping-images'
  and public.can_upload_shopping_image(name)
);
