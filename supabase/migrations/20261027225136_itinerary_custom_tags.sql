-- Tags are scoped to a trip so collaborators share the same labels and
-- renaming a label cannot unexpectedly change a different trip.
create table public.itinerary_tags (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  name text not null check (char_length(name) <= 80 and char_length(btrim(regexp_replace(name, '\s+', ' ', 'g'))) between 1 and 80),
  created_by uuid not null references public.profiles(id),
  unique (id, trip_id)
);

create unique index itinerary_tags_trip_normalized_name_idx
  on public.itinerary_tags (trip_id, lower(btrim(regexp_replace(name, '\s+', ' ', 'g'))));

create table public.itinerary_item_tags (
  trip_id uuid not null,
  item_id uuid not null references public.itinerary_items(id) on delete cascade,
  tag_id uuid not null,
  primary key (item_id, tag_id),
  foreign key (tag_id, trip_id) references public.itinerary_tags(id, trip_id) on delete cascade
);
create index itinerary_item_tags_trip_tag_idx on public.itinerary_item_tags (trip_id, tag_id);

alter table public.itinerary_tags enable row level security;
alter table public.itinerary_item_tags enable row level security;
revoke all on public.itinerary_tags, public.itinerary_item_tags from public, anon, authenticated;
grant select, insert, delete on public.itinerary_tags to authenticated;
grant update (name) on public.itinerary_tags to authenticated;
grant select, insert, delete on public.itinerary_item_tags to authenticated;

create policy "members read itinerary tags" on public.itinerary_tags for select to authenticated
  using (public.is_trip_member(trip_id));
create policy "editors create itinerary tags" on public.itinerary_tags for insert to authenticated
  with check (created_by = (select auth.uid()) and public.can_edit_trip(trip_id));
create policy "editors rename itinerary tags" on public.itinerary_tags for update to authenticated
  using (public.can_edit_trip(trip_id)) with check (public.can_edit_trip(trip_id));
create policy "editors delete itinerary tags" on public.itinerary_tags for delete to authenticated
  using (public.can_edit_trip(trip_id));

create policy "members read itinerary item tags" on public.itinerary_item_tags for select to authenticated
  using (public.is_trip_member(trip_id));
create policy "editors attach itinerary tags" on public.itinerary_item_tags for insert to authenticated
  with check (public.can_edit_trip(trip_id) and exists (
    select 1 from public.itinerary_items i join public.itinerary_stops s on s.id = i.stop_id
    where i.id = item_id and s.trip_id = itinerary_item_tags.trip_id
  ));
create policy "editors detach itinerary tags" on public.itinerary_item_tags for delete to authenticated
  using (public.can_edit_trip(trip_id));

-- Replace an item's associations in one transaction, subject to the policies above.
create function public.set_itinerary_item_tags(requested_trip_id uuid, requested_item_id uuid, requested_tag_ids uuid[])
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not public.can_edit_trip(requested_trip_id) or not exists (
    select 1 from public.itinerary_items i join public.itinerary_stops s on s.id = i.stop_id
    where i.id = requested_item_id and s.trip_id = requested_trip_id
  ) then raise exception 'Sem permissão para editar este lugar'; end if;
  if exists (select 1 from unnest(coalesce(requested_tag_ids, '{}'::uuid[])) t(id)
    where not exists (select 1 from public.itinerary_tags where id = t.id and trip_id = requested_trip_id))
  then raise exception 'Tag não pertence à viagem'; end if;
  delete from public.itinerary_item_tags where item_id = requested_item_id and trip_id = requested_trip_id;
  insert into public.itinerary_item_tags (trip_id, item_id, tag_id)
    select requested_trip_id, requested_item_id, t.id
    from (select distinct unnest(coalesce(requested_tag_ids, '{}'::uuid[])) as id) t;
end;
$$;
revoke all on function public.set_itinerary_item_tags(uuid, uuid, uuid[]) from public, anon;
grant execute on function public.set_itinerary_item_tags(uuid, uuid, uuid[]) to authenticated;

-- Saving the item and its tags together avoids leaving a half-saved edit.
create function public.save_itinerary_item_with_tags(
  requested_trip_id uuid, requested_item_id uuid, expected_updated_at timestamptz,
  item_data jsonb, requested_tag_ids uuid[]
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  item public.itinerary_items := jsonb_populate_record(null::public.itinerary_items, item_data);
  saved_id uuid;
begin
  if not public.can_edit_trip(requested_trip_id) or not exists (
    select 1 from public.itinerary_stops where id = item.stop_id and trip_id = requested_trip_id
  ) then raise exception 'Sem permissão para editar este lugar'; end if;
  if requested_item_id is null then
    insert into public.itinerary_items (stop_id, created_by, category, title, planned_on, planned_time,
      ends_on, ends_time, source_booking_id, location_name, address, map_url, location_precision,
      location_source, external_url, details, status, duration_minutes, travel_minutes, priority, position)
    values (item.stop_id, auth.uid(), item.category, item.title, item.planned_on, item.planned_time,
      item.ends_on, item.ends_time, item.source_booking_id, item.location_name, item.address, item.map_url,
      item.location_precision, item.location_source, item.external_url, item.details, item.status,
      item.duration_minutes, item.travel_minutes, item.priority, item.position) returning id into saved_id;
  else
    update public.itinerary_items set stop_id = item.stop_id, category = item.category, title = item.title,
      planned_on = item.planned_on, planned_time = item.planned_time, ends_on = item.ends_on,
      ends_time = item.ends_time, source_booking_id = item.source_booking_id, location_name = item.location_name,
      address = item.address, map_url = item.map_url, location_precision = item.location_precision,
      location_source = item.location_source, external_url = item.external_url, details = item.details,
      status = item.status, duration_minutes = item.duration_minutes, travel_minutes = item.travel_minutes,
      priority = item.priority, position = item.position
    where id = requested_item_id and stop_id = item.stop_id and updated_at = expected_updated_at
    returning id into saved_id;
    if saved_id is null then raise exception 'A atividade foi alterada. Atualize a tela e tente novamente.'; end if;
  end if;
  perform public.set_itinerary_item_tags(requested_trip_id, saved_id, requested_tag_ids);
  return saved_id;
end;
$$;
revoke all on function public.save_itinerary_item_with_tags(uuid, uuid, timestamptz, jsonb, uuid[]) from public, anon;
grant execute on function public.save_itinerary_item_with_tags(uuid, uuid, timestamptz, jsonb, uuid[]) to authenticated;
