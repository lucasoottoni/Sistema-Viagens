insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'booking-attachments',
  'booking-attachments',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create index if not exists booking_attachments_booking_id_idx
on public.booking_attachments (booking_id);

alter table public.booking_attachments
  drop constraint if exists booking_attachments_path_matches_booking;

alter table public.booking_attachments
  add constraint booking_attachments_path_matches_booking
  check (split_part(storage_path, '/', 1) = booking_id::text);

drop policy if exists "members download booking files" on storage.objects;
create policy "members download booking files"
on storage.objects for select to authenticated
using (
  bucket_id = 'booking-attachments'
  and exists (
    select 1
    from public.bookings
    where bookings.id::text = split_part(name, '/', 1)
      and public.is_trip_member(bookings.trip_id)
  )
);

drop policy if exists "editors upload booking files" on storage.objects;
create policy "editors upload booking files"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'booking-attachments'
  and split_part(name, '/', 2) = auth.uid()::text
  and exists (
    select 1
    from public.bookings
    where bookings.id::text = split_part(name, '/', 1)
      and public.can_edit_trip(bookings.trip_id)
  )
);

drop policy if exists "editors delete booking files" on storage.objects;
create policy "editors delete booking files"
on storage.objects for delete to authenticated
using (
  bucket_id = 'booking-attachments'
  and exists (
    select 1
    from public.bookings
    where bookings.id::text = split_part(name, '/', 1)
      and public.can_edit_trip(bookings.trip_id)
  )
);
