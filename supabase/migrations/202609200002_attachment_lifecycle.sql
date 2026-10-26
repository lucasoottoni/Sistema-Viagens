-- Persist attachment workflow state so interrupted Storage/Postgres operations
-- can be retried without losing the metadata needed for authorization/cleanup.
alter table public.booking_attachments
  add column lifecycle_status text not null default 'ready'
  check (lifecycle_status in ('pending_upload', 'ready', 'failed', 'pending_delete'));

create index booking_attachments_lifecycle_idx
  on public.booking_attachments (booking_id, lifecycle_status);

create function public.transition_booking_attachment(
  requested_attachment_id uuid,
  requested_status text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_trip_id uuid;
  target_path text;
  current_status text;
begin
  if auth.uid() is null
    or requested_status is null
    or requested_status not in ('pending_upload', 'ready', 'failed', 'pending_delete')
  then
    raise exception 'Transição de comprovante inválida' using errcode = '42501';
  end if;

  select bookings.trip_id, attachments.storage_path, attachments.lifecycle_status
  into target_trip_id, target_path, current_status
  from public.booking_attachments as attachments
  join public.bookings as bookings on bookings.id = attachments.booking_id
  where attachments.id = requested_attachment_id
  for update of attachments;

  if not found or not public.can_edit_trip(target_trip_id) then
    raise exception 'Você não tem permissão para alterar este comprovante' using errcode = '42501';
  end if;

  if current_status = requested_status then
    return current_status;
  end if;

  if not (
    (current_status = 'pending_upload' and requested_status in ('ready', 'failed', 'pending_delete'))
    or (current_status = 'failed' and requested_status in ('pending_upload', 'pending_delete'))
    or (current_status = 'ready' and requested_status = 'pending_delete')
  ) then
    raise exception 'Transição de comprovante inválida' using errcode = 'P0001';
  end if;

  if requested_status = 'ready' and not exists (
    select 1 from storage.objects
    where bucket_id = 'booking-attachments'
      and name = target_path
  ) then
    raise exception 'O arquivo ainda não está disponível no Storage' using errcode = 'P0001';
  end if;

  update public.booking_attachments
  set lifecycle_status = requested_status
  where id = requested_attachment_id;

  return requested_status;
end;
$$;

revoke all on function public.transition_booking_attachment(uuid, text) from public, anon, authenticated;
grant execute on function public.transition_booking_attachment(uuid, text) to authenticated;

-- A signed URL is issued only for a ready row tied to this exact object.
drop policy if exists "members download booking files" on storage.objects;
create policy "members download booking files"
on storage.objects for select to authenticated
using (
  bucket_id = 'booking-attachments'
  and exists (
    select 1
    from public.booking_attachments as attachments
    join public.bookings as bookings on bookings.id = attachments.booking_id
    where attachments.storage_path = name
      and attachments.lifecycle_status = 'ready'
      and public.is_trip_member(bookings.trip_id)
  )
);

-- New clients create the authorization row before uploading. Keep the former
-- upload-then-insert sequence temporarily compatible during the migration-first
-- rollout; objects without metadata remain unreadable and can be reconciled.
drop policy if exists "editors upload booking files" on storage.objects;
create policy "editors upload booking files"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'booking-attachments'
  and split_part(name, '/', 2) = auth.uid()::text
  and exists (
    select 1 from public.bookings as bookings
    where bookings.id::text = split_part(name, '/', 1)
      and public.can_edit_trip(bookings.trip_id)
      and (
        exists (
          select 1 from public.booking_attachments as attachments
          where attachments.storage_path = name
            and attachments.booking_id = bookings.id
            and attachments.uploaded_by = auth.uid()
            and attachments.lifecycle_status in ('pending_upload', 'failed')
        )
        or not exists (
          select 1 from public.booking_attachments as attachments
          where attachments.storage_path = name
        )
      )
  )
);
