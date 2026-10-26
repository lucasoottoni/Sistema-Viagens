-- Storage.remove() resolves the object through SELECT policies before applying
-- DELETE. Let only trip editors resolve an attachment while it is pending
-- deletion; viewers and other members lose access immediately. This is the
-- same access editors had before requesting deletion and is needed to resume
-- cleanup after a partial failure.
drop policy if exists "members download booking files" on storage.objects;
create policy "members download booking files"
on storage.objects for select to authenticated
using (
  bucket_id = 'booking-attachments'
  and (
    exists (
      select 1
      from public.booking_attachments as attachments
      join public.bookings as bookings on bookings.id = attachments.booking_id
      where attachments.storage_path = name
        and attachments.lifecycle_status = 'ready'
        and public.is_trip_member(bookings.trip_id)
    )
    or exists (
      select 1
      from public.booking_attachments as attachments
      join public.bookings as bookings on bookings.id = attachments.booking_id
      where attachments.storage_path = name
        and attachments.lifecycle_status = 'pending_delete'
        and public.can_edit_trip(bookings.trip_id)
    )
    or exists (
      select 1 from public.trip_deletion_jobs as jobs
      where jobs.owner_id = auth.uid()
        and jobs.status = 'database_deleted'
        and name = any(jobs.booking_attachment_paths)
    )
  )
);
