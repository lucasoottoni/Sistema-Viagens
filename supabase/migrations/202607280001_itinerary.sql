create type public.itinerary_item_category as enum (
  'restaurant',
  'shop',
  'attraction',
  'activity',
  'nightlife',
  'transport',
  'other'
);

create type public.itinerary_item_status as enum (
  'idea',
  'planned',
  'booked',
  'done'
);

create table public.itinerary_stops (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete restrict,
  city_name text not null check (char_length(trim(city_name)) between 2 and 120),
  region text check (region is null or char_length(region) <= 120),
  country text check (country is null or char_length(country) <= 120),
  starts_on date not null,
  ends_on date not null,
  notes text check (notes is null or char_length(notes) <= 2000),
  source_booking_id uuid references public.bookings(id) on delete set null,
  position integer not null default 0 check (position >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint itinerary_stops_valid_period check (ends_on >= starts_on)
);

create unique index itinerary_stops_one_source_booking
on public.itinerary_stops (trip_id, source_booking_id)
where source_booking_id is not null;

create index itinerary_stops_trip_order_idx
on public.itinerary_stops (trip_id, starts_on, position);

create table public.itinerary_items (
  id uuid primary key default gen_random_uuid(),
  stop_id uuid not null references public.itinerary_stops(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete restrict,
  category public.itinerary_item_category not null default 'attraction',
  title text not null check (char_length(trim(title)) between 2 and 160),
  planned_on date,
  planned_time time,
  location_name text check (location_name is null or char_length(location_name) <= 160),
  address text check (address is null or char_length(address) <= 500),
  map_url text check (map_url is null or char_length(map_url) <= 2000),
  external_url text check (external_url is null or char_length(external_url) <= 2000),
  details text check (details is null or char_length(details) <= 4000),
  status public.itinerary_item_status not null default 'idea',
  position integer not null default 0 check (position >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint itinerary_items_time_requires_date check (
    planned_time is null or planned_on is not null
  ),
  constraint itinerary_items_valid_map_url check (
    map_url is null or map_url ~* '^https?://'
  ),
  constraint itinerary_items_valid_external_url check (
    external_url is null or external_url ~* '^https?://'
  )
);

create index itinerary_items_stop_order_idx
on public.itinerary_items (stop_id, planned_on, planned_time, position);

create function public.validate_itinerary_stop()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  trip_start date;
  trip_end date;
  booking_trip_id uuid;
  booking_category public.booking_category;
begin
  select starts_on, ends_on
  into trip_start, trip_end
  from public.trips
  where id = new.trip_id;

  if trip_start is null then
    raise exception 'Viagem não encontrada';
  end if;

  if new.starts_on < trip_start or new.ends_on > trip_end then
    raise exception 'A etapa deve estar dentro do período da viagem';
  end if;

  if new.source_booking_id is not null then
    select trip_id, category
    into booking_trip_id, booking_category
    from public.bookings
    where id = new.source_booking_id;

    if booking_trip_id is null
      or booking_trip_id <> new.trip_id
      or booking_category <> 'lodging'
    then
      raise exception 'A hospedagem de origem não pertence a esta viagem';
    end if;
  end if;

  return new;
end;
$$;

create trigger validate_itinerary_stop_before_write
before insert or update on public.itinerary_stops
for each row execute procedure public.validate_itinerary_stop();

create function public.protect_itinerary_stop_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.trip_id := old.trip_id;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end;
$$;

create trigger protect_itinerary_stop_before_update
before update on public.itinerary_stops
for each row execute procedure public.protect_itinerary_stop_update();

create function public.validate_itinerary_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  stop_start date;
  stop_end date;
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

  return new;
end;
$$;

create trigger validate_itinerary_item_before_write
before insert or update on public.itinerary_items
for each row execute procedure public.validate_itinerary_item();

create function public.protect_itinerary_item_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end;
$$;

create trigger protect_itinerary_item_before_update
before update on public.itinerary_items
for each row execute procedure public.protect_itinerary_item_update();

create function public.itinerary_stop_trip_id(requested_stop_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select trip_id
  from public.itinerary_stops
  where id = requested_stop_id;
$$;

alter table public.itinerary_stops enable row level security;
alter table public.itinerary_items enable row level security;

create policy "members read itinerary stops"
on public.itinerary_stops for select to authenticated
using (public.is_trip_member(trip_id));

create policy "editors create itinerary stops"
on public.itinerary_stops for insert to authenticated
with check (
  created_by = auth.uid()
  and public.can_edit_trip(trip_id)
);

create policy "editors update itinerary stops"
on public.itinerary_stops for update to authenticated
using (public.can_edit_trip(trip_id))
with check (public.can_edit_trip(trip_id));

create policy "editors delete itinerary stops"
on public.itinerary_stops for delete to authenticated
using (public.can_edit_trip(trip_id));

create policy "members read itinerary items"
on public.itinerary_items for select to authenticated
using (
  public.is_trip_member(public.itinerary_stop_trip_id(stop_id))
);

create policy "editors create itinerary items"
on public.itinerary_items for insert to authenticated
with check (
  created_by = auth.uid()
  and public.can_edit_trip(public.itinerary_stop_trip_id(stop_id))
);

create policy "editors update itinerary items"
on public.itinerary_items for update to authenticated
using (
  public.can_edit_trip(public.itinerary_stop_trip_id(stop_id))
)
with check (
  public.can_edit_trip(public.itinerary_stop_trip_id(stop_id))
);

create policy "editors delete itinerary items"
on public.itinerary_items for delete to authenticated
using (
  public.can_edit_trip(public.itinerary_stop_trip_id(stop_id))
);

revoke all on public.itinerary_stops from anon;
revoke all on public.itinerary_items from anon;
grant select, insert, update, delete on public.itinerary_stops to authenticated;
grant select, insert, update, delete on public.itinerary_items to authenticated;

revoke all on function public.validate_itinerary_stop() from public;
revoke all on function public.protect_itinerary_stop_update() from public;
revoke all on function public.validate_itinerary_item() from public;
revoke all on function public.protect_itinerary_item_update() from public;
revoke all on function public.itinerary_stop_trip_id(uuid) from public;
grant execute on function public.itinerary_stop_trip_id(uuid) to authenticated;
