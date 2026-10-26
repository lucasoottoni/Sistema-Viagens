-- Optional planning estimates. They enrich the agenda without changing the
-- meaning of the existing date/time fields and remain nullable for old items.
alter table public.itinerary_items
  add column if not exists duration_minutes integer,
  add column if not exists travel_minutes integer,
  add column if not exists priority text not null default 'normal';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.itinerary_items'::regclass
      and conname = 'itinerary_items_duration_minutes_valid'
  ) then
    alter table public.itinerary_items
      add constraint itinerary_items_duration_minutes_valid
      check (duration_minutes is null or duration_minutes between 5 and 1440);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.itinerary_items'::regclass
      and conname = 'itinerary_items_travel_minutes_valid'
  ) then
    alter table public.itinerary_items
      add constraint itinerary_items_travel_minutes_valid
      check (travel_minutes is null or travel_minutes between 0 and 720);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.itinerary_items'::regclass
      and conname = 'itinerary_items_priority_valid'
  ) then
    alter table public.itinerary_items
      add constraint itinerary_items_priority_valid
      check (priority in ('low', 'normal', 'high'));
  end if;
end;
$$;
