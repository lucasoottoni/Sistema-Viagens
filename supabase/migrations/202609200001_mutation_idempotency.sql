-- Preserve retry keys for trip/booking creates whose HTTP response may be lost.
-- Existing rows remain null and are unaffected by the partial unique indexes.

alter table public.trips
  add column client_request_id uuid;

create unique index trips_owner_client_request_id_key
  on public.trips (owner_id, client_request_id)
  where client_request_id is not null;

alter table public.bookings
  add column client_request_id uuid;

create unique index bookings_creator_client_request_id_key
  on public.bookings (created_by, client_request_id)
  where client_request_id is not null;

alter table public.booking_attachments
  add column client_request_id uuid;

create unique index booking_attachments_booking_client_request_id_key
  on public.booking_attachments (booking_id, client_request_id)
  where client_request_id is not null;

-- Request identifiers are insert-only metadata: a normal update must not be able
-- to move a committed operation to another retry key.
create function public.protect_client_request_id_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.client_request_id := old.client_request_id;
  return new;
end;
$$;

create trigger protect_trip_client_request_id
before update on public.trips
for each row execute function public.protect_client_request_id_update();

create trigger protect_booking_client_request_id
before update on public.bookings
for each row execute function public.protect_client_request_id_update();

revoke all on function public.protect_client_request_id_update() from public, anon, authenticated;
