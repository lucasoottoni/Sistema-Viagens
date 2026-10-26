-- Keep an itinerary city stop wide enough for each linked accommodation stay.
-- The existing stop dates were read before this update, so compare against the
-- requested booking dates when extending them.
create or replace function public.import_lodging_items(
  requested_trip_id uuid,
  requested_items jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  source_booking uuid;
  booking_trip_id uuid;
  booking_category public.booking_category;
  requested_city text;
  requested_region text;
  requested_country text;
  requested_starts date;
  requested_ends date;
  target_stop_id uuid;
  stop_starts_on date;
  stop_ends_on date;
  item_position integer;
  imported_count integer := 0;
begin
  if auth.uid() is null or not public.can_edit_trip(requested_trip_id) then
    raise exception 'Você não pode editar esta viagem';
  end if;
  if jsonb_typeof(requested_items) <> 'array' then
    raise exception 'Os itens de hospedagem devem ser uma lista';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(requested_trip_id::text, 0));

  for item in select value from jsonb_array_elements(requested_items) loop
    source_booking := nullif(item->>'sourceBookingId', '')::uuid;
    if source_booking is null then
      continue;
    end if;

    requested_city := trim(coalesce(item->>'cityName', ''));
    requested_region := nullif(trim(item->>'region'), '');
    requested_country := nullif(trim(item->>'country'), '');
    requested_starts := nullif(item->>'startsOn', '')::date;
    requested_ends := nullif(item->>'endsOn', '')::date;
    if char_length(requested_city) < 2 or requested_starts is null or requested_ends is null then
      raise exception 'Informe cidade e período da hospedagem antes de importar';
    end if;
    if requested_ends < requested_starts then
      raise exception 'O fim da hospedagem não pode ser anterior ao início';
    end if;

    select booking.trip_id, booking.category
    into booking_trip_id, booking_category
    from public.bookings booking
    where booking.id = source_booking;
    if booking_trip_id is distinct from requested_trip_id
      or booking_category is distinct from 'lodging'::public.booking_category then
      raise exception 'A reserva de origem não é uma hospedagem desta viagem';
    end if;
    if exists (
      select 1 from public.itinerary_items imported
      where imported.source_booking_id = source_booking
    ) then
      continue;
    end if;

    target_stop_id := null;
    stop_starts_on := null;
    stop_ends_on := null;
    select stop.id, stop.starts_on, stop.ends_on
    into target_stop_id, stop_starts_on, stop_ends_on
    from public.itinerary_stops stop
    where stop.trip_id = requested_trip_id
      and lower(trim(stop.city_name)) = lower(requested_city)
      and stop.starts_on <= requested_ends + 1
      and stop.ends_on >= requested_starts - 1
    order by stop.starts_on, stop.position, stop.id
    limit 1
    for update;

    if target_stop_id is null then
      insert into public.itinerary_stops (
        trip_id, created_by, city_name, region, country,
        starts_on, ends_on, notes, source_booking_id, position
      )
      values (
        requested_trip_id,
        auth.uid(),
        requested_city,
        requested_region,
        requested_country,
        requested_starts,
        requested_ends,
        nullif(item->>'notes', ''),
        null,
        coalesce((select max(position) + 1 from public.itinerary_stops where trip_id = requested_trip_id), 0)
      )
      returning id into target_stop_id;
    elsif requested_starts < stop_starts_on or requested_ends > stop_ends_on then
      update public.itinerary_stops as existing_stop
      set starts_on = least(existing_stop.starts_on, requested_starts),
          ends_on = greatest(existing_stop.ends_on, requested_ends)
      where existing_stop.id = target_stop_id;
    end if;

    select coalesce(max(item_row.position) + 1, 0)
    into item_position
    from public.itinerary_items item_row
    where item_row.stop_id = target_stop_id;

    insert into public.itinerary_items (
      stop_id, created_by, source_booking_id, category, title,
      planned_on, planned_time, ends_on, ends_time, location_name,
      address, map_url, details, status, position
    )
    values (
      target_stop_id,
      auth.uid(),
      source_booking,
      'lodging',
      coalesce(nullif(trim(item->>'lodgingName'), ''), requested_city || ' · hospedagem'),
      requested_starts,
      coalesce(nullif(item->>'checkInTime', '')::time, '15:00'::time),
      requested_ends,
      coalesce(nullif(item->>'checkOutTime', '')::time, '11:00'::time),
      nullif(trim(item->>'lodgingType'), ''),
      nullif(trim(item->>'lodgingAddress'), ''),
      nullif(trim(item->>'lodgingMapUrl'), ''),
      nullif(item->>'notes', ''),
      'booked',
      item_position
    );
    imported_count := imported_count + 1;
  end loop;
  return imported_count;
end;
$$;

revoke all on function public.import_lodging_items(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.import_lodging_items(uuid, jsonb) to authenticated;
