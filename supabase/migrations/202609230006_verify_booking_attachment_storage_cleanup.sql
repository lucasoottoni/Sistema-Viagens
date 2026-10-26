-- Storage.remove() may return an empty successful result when RLS silently
-- filters an object. Keep attachment metadata until Postgres confirms that
-- each object is actually absent.
create function public.verify_booking_attachment_storage_cleared(
  requested_attachment_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_trip_id uuid;
  target_storage_path text;
  target_lifecycle_status text;
begin
  if auth.uid() is null then
    raise exception 'Autenticação necessária' using errcode = '42501';
  end if;

  select bookings.trip_id, attachments.storage_path, attachments.lifecycle_status
  into target_trip_id, target_storage_path, target_lifecycle_status
  from public.booking_attachments as attachments
  join public.bookings as bookings on bookings.id = attachments.booking_id
  where attachments.id = requested_attachment_id;

  if not found or not public.can_edit_trip(target_trip_id) then
    raise exception 'Você não tem permissão para verificar este comprovante' using errcode = '42501';
  end if;

  if target_lifecycle_status <> 'pending_delete' then
    raise exception 'O comprovante ainda não está marcado para remoção' using errcode = '42501';
  end if;

  return not exists (
    select 1
    from storage.objects
    where bucket_id = 'booking-attachments'
      and name = target_storage_path
  );
end;
$$;

revoke all on function public.verify_booking_attachment_storage_cleared(uuid)
  from public, anon, authenticated;
grant execute on function public.verify_booking_attachment_storage_cleared(uuid)
  to authenticated;
