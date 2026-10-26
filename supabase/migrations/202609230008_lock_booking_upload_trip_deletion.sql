-- Serialize private booking-file uploads with trip deletion and reject
-- unregistered objects. New clients persist a pending attachment row first.
create or replace function public.can_upload_booking_attachment(object_path text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_booking_id uuid;
  target_uploader_id uuid;
  target_trip_id uuid;
  trip_deletion_requested_at timestamptz;
begin
  if auth.uid() is null
    or object_path is null
    or object_path = ''
    or split_part(object_path, '/', 3) = ''
    or split_part(object_path, '/', 4) <> ''
  then
    return false;
  end if;

  begin
    target_booking_id := split_part(object_path, '/', 1)::uuid;
    target_uploader_id := split_part(object_path, '/', 2)::uuid;
  exception
    when invalid_text_representation then
      return false;
  end;

  if target_uploader_id <> auth.uid() then
    return false;
  end if;

  -- Lock the authorization row while Storage validates it. Deleting metadata
  -- or transitioning the attachment to pending_delete must wait for this
  -- upload transaction to finish.
  select bookings.trip_id
  into target_trip_id
  from public.booking_attachments as attachments
  join public.bookings as bookings on bookings.id = attachments.booking_id
  where attachments.storage_path = object_path
    and attachments.booking_id = target_booking_id
    and attachments.uploaded_by = auth.uid()
    and attachments.lifecycle_status in ('pending_upload', 'failed')
  for share of attachments;

  if not found then
    return false;
  end if;

  -- This row lock is the serialization point shared with
  -- prepare_trip_deletion(), which takes FOR UPDATE before capturing paths.
  select trips.deletion_requested_at
  into trip_deletion_requested_at
  from public.trips as trips
  where trips.id = target_trip_id
  for key share;

  if not found or trip_deletion_requested_at is not null then
    return false;
  end if;

  return public.can_edit_trip(target_trip_id);
end;
$$;

revoke all on function public.can_upload_booking_attachment(text) from public, anon, authenticated;
grant execute on function public.can_upload_booking_attachment(text) to authenticated;

drop policy if exists "editors upload booking files" on storage.objects;
create policy "editors upload booking files"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'booking-attachments'
  and public.can_upload_booking_attachment(name)
);
