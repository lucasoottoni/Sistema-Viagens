-- Preserve trip ownership and keep itinerary dates consistent when a trip is edited.

create or replace function public.protect_trip_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.owner_id := old.owner_id;
  new.created_at := old.created_at;

  if exists (
    select 1
    from public.itinerary_stops stop
    where stop.trip_id = old.id
      and (stop.starts_on < new.starts_on or stop.ends_on > new.ends_on)
  ) then
    raise exception 'As etapas do roteiro devem permanecer dentro do período da viagem';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists protect_trip_before_update on public.trips;
create trigger protect_trip_before_update
before update on public.trips
for each row execute procedure public.protect_trip_update();

revoke all on function public.protect_trip_update() from public;
revoke all on function public.protect_trip_update() from anon;
revoke all on function public.protect_trip_update() from authenticated;
