-- Keep accommodation facts alongside the itinerary stop that came from a booking.
-- These fields are intentionally nullable so manually created cities stay lightweight.

alter table public.itinerary_stops
  add column if not exists lodging_name text,
  add column if not exists lodging_type text,
  add column if not exists lodging_address text,
  add column if not exists lodging_map_url text,
  add column if not exists check_in_time time,
  add column if not exists check_out_time time;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'itinerary_stops_lodging_name_length'
      and conrelid = 'public.itinerary_stops'::regclass
  ) then
    alter table public.itinerary_stops
      add constraint itinerary_stops_lodging_name_length
      check (lodging_name is null or char_length(lodging_name) <= 200);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'itinerary_stops_lodging_type_length'
      and conrelid = 'public.itinerary_stops'::regclass
  ) then
    alter table public.itinerary_stops
      add constraint itinerary_stops_lodging_type_length
      check (lodging_type is null or char_length(lodging_type) <= 80);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'itinerary_stops_lodging_address_length'
      and conrelid = 'public.itinerary_stops'::regclass
  ) then
    alter table public.itinerary_stops
      add constraint itinerary_stops_lodging_address_length
      check (lodging_address is null or char_length(lodging_address) <= 500);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'itinerary_stops_lodging_map_url'
      and conrelid = 'public.itinerary_stops'::regclass
  ) then
    alter table public.itinerary_stops
      add constraint itinerary_stops_lodging_map_url
      check (lodging_map_url is null or lodging_map_url ~* '^https?://');
  end if;
end;
$$;

