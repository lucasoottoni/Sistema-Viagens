-- Supabase Storage performs an object lookup while processing remove(). After
-- the trip cascades, the normal membership policies can no longer resolve its
-- booking/list metadata. Keep the object visible only to its manifest owner so
-- the authorized cleanup request can resolve and delete it before the manifest
-- is finalized.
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
      select 1 from public.trip_deletion_jobs as jobs
      where jobs.owner_id = auth.uid()
        and jobs.status = 'database_deleted'
        and name = any(jobs.booking_attachment_paths)
    )
  )
);

drop policy if exists "members download shopping images" on storage.objects;
create policy "members download shopping images"
on storage.objects for select to authenticated
using (
  bucket_id = 'shopping-images'
  and (
    public.is_trip_member(
      public.shopping_item_trip_id_from_text(split_part(name, '/', 2))
    )
    or exists (
      select 1 from public.trip_deletion_jobs as jobs
      where jobs.owner_id = auth.uid()
        and jobs.status = 'database_deleted'
        and name = any(jobs.shopping_image_paths)
    )
  )
);
