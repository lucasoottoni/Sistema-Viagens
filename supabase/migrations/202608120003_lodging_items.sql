-- Hospedagens pertencem à cidade como itens do roteiro, não como cidades próprias.
-- A categoria 'lodging' é criada na migration imediatamente anterior porque o Postgres
-- exige um commit entre ALTER TYPE ... ADD VALUE e o primeiro uso do novo enum.

alter table public.itinerary_items
  add column if not exists source_booking_id uuid references public.bookings(id) on delete set null,
  add column if not exists ends_on date,
  add column if not exists ends_time time;

create unique index if not exists itinerary_items_one_source_booking
on public.itinerary_items (stop_id, source_booking_id)
where source_booking_id is not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'itinerary_items_valid_end_period'
      and conrelid = 'public.itinerary_items'::regclass
  ) then
    alter table public.itinerary_items
      add constraint itinerary_items_valid_end_period
      check (ends_on is null or (planned_on is not null and ends_on >= planned_on));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'itinerary_items_end_time_requires_date'
      and conrelid = 'public.itinerary_items'::regclass
  ) then
    alter table public.itinerary_items
      add constraint itinerary_items_end_time_requires_date
      check (ends_time is null or ends_on is not null);
  end if;
end;
$$;

create or replace function public.validate_itinerary_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  stop_start date;
  stop_end date;
  booking_trip_id uuid;
  booking_category public.booking_category;
begin
  select starts_on, ends_on
  into stop_start, stop_end
  from public.itinerary_stops
  where id = new.stop_id;

  if stop_start is null then
    raise exception 'Cidade do roteiro não encontrada';
  end if;

  if new.planned_on is not null
    and (new.planned_on < stop_start or new.planned_on > stop_end)
  then
    raise exception 'A data do item deve estar dentro do período da cidade';
  end if;

  if new.ends_on is not null
    and (new.ends_on < stop_start or new.ends_on > stop_end)
  then
    raise exception 'A data final do item deve estar dentro do período da cidade';
  end if;

  if new.ends_on is not null
    and new.planned_on is not null
    and new.ends_on < new.planned_on
  then
    raise exception 'A data final do item não pode ser anterior à data inicial';
  end if;

  if new.source_booking_id is not null then
    select trip_id, category
    into booking_trip_id, booking_category
    from public.bookings
    where id = new.source_booking_id;

    if booking_trip_id is null
      or booking_trip_id <> (select trip_id from public.itinerary_stops where id = new.stop_id)
      or booking_category <> 'lodging'
    then
      raise exception 'A reserva de origem não é uma hospedagem desta viagem';
    end if;
  end if;

  return new;
end;
$$;

-- Convert the existing imported lodging stops into one lodging item each.
insert into public.itinerary_items (
  stop_id,
  created_by,
  source_booking_id,
  category,
  title,
  planned_on,
  planned_time,
  ends_on,
  ends_time,
  location_name,
  address,
  map_url,
  details,
  status,
  position
)
select
  stop.id,
  stop.created_by,
  stop.source_booking_id,
  'lodging',
  coalesce(nullif(trim(stop.lodging_name), ''), stop.city_name || ' · hospedagem'),
  stop.starts_on,
  stop.check_in_time,
  stop.ends_on,
  stop.check_out_time,
  stop.lodging_type,
  stop.lodging_address,
  stop.lodging_map_url,
  'Check-in às ' || coalesce(to_char(stop.check_in_time, 'HH24:MI'), '15:00')
    || ' · check-out às ' || coalesce(to_char(stop.check_out_time, 'HH24:MI'), '11:00'),
  'booked',
  0
from public.itinerary_stops stop
where stop.source_booking_id is not null
  and not exists (
    select 1 from public.itinerary_items item
    where item.source_booking_id = stop.source_booking_id
  );

update public.itinerary_stops
set
  source_booking_id = null,
  lodging_name = null,
  lodging_type = null,
  lodging_address = null,
  lodging_map_url = null,
  check_in_time = null,
  check_out_time = null;

revoke all on function public.validate_itinerary_item() from public;

