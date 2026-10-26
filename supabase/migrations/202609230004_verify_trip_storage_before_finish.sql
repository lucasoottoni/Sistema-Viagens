-- A successful Storage remove() response can be empty when an object is
-- hidden by SELECT policy. Do not discard the recovery manifest until the
-- database confirms that neither private bucket still contains its objects.
create or replace function public.finish_trip_deletion_cleanup(requested_trip_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  deletion_job public.trip_deletion_jobs%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Autenticação necessária' using errcode = '42501';
  end if;

  select * into deletion_job
  from public.trip_deletion_jobs
  where trip_id = requested_trip_id and owner_id = auth.uid()
  for update;

  if not found then
    return true;
  end if;
  if deletion_job.status <> 'database_deleted' then
    raise exception 'A viagem ainda não foi excluída; o manifesto foi preservado';
  end if;
  if exists (
    select 1 from storage.objects
    where bucket_id = 'booking-attachments'
      and name = any(deletion_job.booking_attachment_paths)
  ) or exists (
    select 1 from storage.objects
    where bucket_id = 'shopping-images'
      and name = any(deletion_job.shopping_image_paths)
  ) then
    raise exception 'Ainda existem arquivos privados; o manifesto foi preservado para nova tentativa';
  end if;

  delete from public.trip_deletion_jobs
  where trip_id = requested_trip_id and owner_id = auth.uid();
  return true;
end;
$$;
