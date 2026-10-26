-- Persist an owner-scoped manifest before cascading a trip delete. Storage
-- cleanup can then be retried even after the trip metadata has been removed.
alter table public.trips
  add column deletion_requested_at timestamptz;

create table public.trip_deletion_jobs (
  trip_id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  booking_attachment_paths text[] not null default '{}',
  shopping_image_paths text[] not null default '{}',
  status text not null default 'prepared'
    check (status in ('prepared', 'database_deleted')),
  created_at timestamptz not null default now()
);

alter table public.trip_deletion_jobs enable row level security;
revoke all on public.trip_deletion_jobs from public, anon, authenticated;
grant select on public.trip_deletion_jobs to authenticated;

create policy "owners read their trip deletion jobs"
on public.trip_deletion_jobs for select to authenticated
using (owner_id = auth.uid());

create or replace function public.can_edit_trip(requested_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.trip_members members
    join public.trips trips on trips.id = members.trip_id
    where members.trip_id = requested_trip_id
      and members.user_id = auth.uid()
      and members.role in ('owner', 'editor')
      and trips.deletion_requested_at is null
  );
$$;

create function public.assert_trip_mutation_allowed(requested_trip_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_deletion_at timestamptz;
begin
  select deletion_requested_at
  into requested_deletion_at
  from public.trips
  where id = requested_trip_id
  for key share;

  if not found then
    raise exception 'A viagem não está mais disponível' using errcode = '55000';
  end if;
  if requested_deletion_at is not null then
    raise exception 'A viagem está sendo excluída; novas alterações foram bloqueadas' using errcode = '55000';
  end if;
end;
$$;

create function public.protect_trip_children_during_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_trip_id uuid;
  new_trip_id uuid;
begin
  if tg_table_name in ('bookings', 'itinerary_stops', 'shopping_lists', 'trip_members', 'trip_invitations') then
    if tg_op = 'UPDATE' then old_trip_id := old.trip_id; end if;
    new_trip_id := new.trip_id;
  elsif tg_table_name = 'booking_attachments' then
    if tg_op = 'UPDATE' then
      select trip_id into old_trip_id from public.bookings where id = old.booking_id;
    end if;
    select trip_id into new_trip_id from public.bookings where id = new.booking_id;
  elsif tg_table_name = 'itinerary_items' then
    if tg_op = 'UPDATE' then
      select trip_id into old_trip_id from public.itinerary_stops where id = old.stop_id;
    end if;
    select trip_id into new_trip_id from public.itinerary_stops where id = new.stop_id;
  elsif tg_table_name = 'shopping_items' then
    if tg_op = 'UPDATE' then
      select trip_id into old_trip_id from public.shopping_lists where id = old.list_id;
    end if;
    select trip_id into new_trip_id from public.shopping_lists where id = new.list_id;
  elsif tg_table_name in ('shopping_item_sources', 'shopping_item_images') then
    if tg_op = 'UPDATE' then
      select lists.trip_id into old_trip_id
      from public.shopping_items items
      join public.shopping_lists lists on lists.id = items.list_id
      where items.id = old.item_id;
    end if;
    select lists.trip_id into new_trip_id
    from public.shopping_items items
    join public.shopping_lists lists on lists.id = items.list_id
    where items.id = new.item_id;
  end if;

  if old_trip_id is not null then
    perform public.assert_trip_mutation_allowed(old_trip_id);
  end if;
  if new_trip_id is not null and new_trip_id is distinct from old_trip_id then
    perform public.assert_trip_mutation_allowed(new_trip_id);
  elsif new_trip_id is not null and tg_op = 'INSERT' then
    perform public.assert_trip_mutation_allowed(new_trip_id);
  end if;

  return new;
end;
$$;

revoke all on function public.assert_trip_mutation_allowed(uuid) from public, anon, authenticated;
revoke all on function public.protect_trip_children_during_delete() from public, anon, authenticated;

create trigger protect_trip_deletion_bookings
before insert or update on public.bookings
for each row execute function public.protect_trip_children_during_delete();
create trigger protect_trip_deletion_attachments
before insert or update on public.booking_attachments
for each row execute function public.protect_trip_children_during_delete();
create trigger protect_trip_deletion_stops
before insert or update on public.itinerary_stops
for each row execute function public.protect_trip_children_during_delete();
create trigger protect_trip_deletion_itinerary_items
before insert or update on public.itinerary_items
for each row execute function public.protect_trip_children_during_delete();
create trigger protect_trip_deletion_shopping_lists
before insert or update on public.shopping_lists
for each row execute function public.protect_trip_children_during_delete();
create trigger protect_trip_deletion_shopping_items
before insert or update on public.shopping_items
for each row execute function public.protect_trip_children_during_delete();
create trigger protect_trip_deletion_shopping_sources
before insert or update on public.shopping_item_sources
for each row execute function public.protect_trip_children_during_delete();
create trigger protect_trip_deletion_shopping_images
before insert or update on public.shopping_item_images
for each row execute function public.protect_trip_children_during_delete();
create trigger protect_trip_deletion_members
before insert or update on public.trip_members
for each row execute function public.protect_trip_children_during_delete();
create trigger protect_trip_deletion_invitations
before insert or update on public.trip_invitations
for each row execute function public.protect_trip_children_during_delete();

create function public.prepare_trip_deletion(requested_trip_id uuid)
returns setof public.trip_deletion_jobs
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_owner_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Autenticação necessária' using errcode = '42501';
  end if;

  select owner_id
  into target_owner_id
  from public.trips
  where id = requested_trip_id
  for update;

  if not found then
    if exists (
      select 1 from public.trip_deletion_jobs
      where trip_id = requested_trip_id and owner_id = auth.uid()
    ) then
      return query
      select * from public.trip_deletion_jobs
      where trip_id = requested_trip_id and owner_id = auth.uid();
      return;
    end if;
    raise exception 'Viagem inexistente ou sem permissão para exclusão' using errcode = '42501';
  end if;

  if target_owner_id <> auth.uid() then
    raise exception 'Somente o proprietário pode excluir a viagem' using errcode = '42501';
  end if;

  update public.trips
  set deletion_requested_at = coalesce(deletion_requested_at, now())
  where id = requested_trip_id;

  if not exists (
    select 1 from public.trip_deletion_jobs
    where trip_id = requested_trip_id and owner_id = auth.uid()
  ) then
    insert into public.trip_deletion_jobs (
      trip_id,
      owner_id,
      booking_attachment_paths,
      shopping_image_paths
    )
    values (
      requested_trip_id,
      auth.uid(),
      coalesce((
        select array_agg(paths.storage_path order by paths.storage_path)
        from (
          select distinct attachments.storage_path
          from public.booking_attachments attachments
          join public.bookings bookings on bookings.id = attachments.booking_id
          where bookings.trip_id = requested_trip_id
        ) paths
      ), '{}'::text[]),
      coalesce((
        select array_agg(paths.storage_path order by paths.storage_path)
        from (
          select distinct images.storage_path
          from public.shopping_item_images images
          join public.shopping_items items on items.id = images.item_id
          join public.shopping_lists lists on lists.id = items.list_id
          where lists.trip_id = requested_trip_id
        ) paths
      ), '{}'::text[])
    );
  end if;

  return query
  select * from public.trip_deletion_jobs
  where trip_id = requested_trip_id and owner_id = auth.uid();
end;
$$;

create function public.delete_trip_with_prepared_cleanup(requested_trip_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  job_status text;
  target_owner_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Autenticação necessária' using errcode = '42501';
  end if;

  select owner_id, status
  into target_owner_id, job_status
  from public.trip_deletion_jobs
  where trip_id = requested_trip_id
  for update;

  if not found or target_owner_id <> auth.uid() then
    raise exception 'Manifesto de exclusão inválido' using errcode = '42501';
  end if;

  if job_status = 'database_deleted' then
    return requested_trip_id;
  end if;

  delete from public.trips
  where id = requested_trip_id and owner_id = auth.uid();

  if exists (select 1 from public.trips where id = requested_trip_id) then
    raise exception 'Não foi possível excluir a viagem';
  end if;

  update public.trip_deletion_jobs
  set status = 'database_deleted'
  where trip_id = requested_trip_id and owner_id = auth.uid();

  return requested_trip_id;
end;
$$;

create function public.finish_trip_deletion_cleanup(requested_trip_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  job_status text;
begin
  if auth.uid() is null then
    raise exception 'Autenticação necessária' using errcode = '42501';
  end if;

  select status into job_status
  from public.trip_deletion_jobs
  where trip_id = requested_trip_id and owner_id = auth.uid()
  for update;

  if not found then
    return true;
  end if;
  if job_status <> 'database_deleted' then
    raise exception 'A viagem ainda não foi excluída; o manifesto foi preservado';
  end if;

  delete from public.trip_deletion_jobs
  where trip_id = requested_trip_id and owner_id = auth.uid();
  return true;
end;
$$;

revoke all on function public.prepare_trip_deletion(uuid) from public, anon, authenticated;
revoke all on function public.delete_trip_with_prepared_cleanup(uuid) from public, anon, authenticated;
revoke all on function public.finish_trip_deletion_cleanup(uuid) from public, anon, authenticated;
grant execute on function public.prepare_trip_deletion(uuid) to authenticated;
grant execute on function public.delete_trip_with_prepared_cleanup(uuid) to authenticated;
grant execute on function public.finish_trip_deletion_cleanup(uuid) to authenticated;

-- Force clients through the manifest-backed RPC so direct DELETE cannot orphan
-- private objects. Service-role maintenance remains unaffected.
drop policy if exists "owners delete trips" on public.trips;
revoke delete on public.trips from public, anon, authenticated;

drop policy if exists "editors delete booking files" on storage.objects;
create policy "editors delete booking files"
on storage.objects for delete to authenticated
using (
  bucket_id = 'booking-attachments'
  and (
    exists (
      select 1 from public.booking_attachments attachments
      join public.bookings bookings on bookings.id = attachments.booking_id
      where attachments.storage_path = name
        and public.can_edit_trip(bookings.trip_id)
    )
    or exists (
      select 1 from public.trip_deletion_jobs jobs
      where jobs.owner_id = auth.uid()
        and jobs.status = 'database_deleted'
        and name = any(jobs.booking_attachment_paths)
    )
  )
);

drop policy if exists "editors delete shopping images" on storage.objects;
create policy "editors delete shopping images"
on storage.objects for delete to authenticated
using (
  bucket_id = 'shopping-images'
  and (
    public.can_edit_trip(public.shopping_item_trip_id_from_text(split_part(name, '/', 2)))
    or exists (
      select 1 from public.trip_deletion_jobs jobs
      where jobs.owner_id = auth.uid()
        and jobs.status = 'database_deleted'
        and name = any(jobs.shopping_image_paths)
    )
  )
);
