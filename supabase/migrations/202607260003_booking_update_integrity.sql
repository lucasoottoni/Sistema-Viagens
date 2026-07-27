create or replace function public.protect_booking_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists protect_booking_update on public.bookings;
create trigger protect_booking_update
before update on public.bookings
for each row execute function public.protect_booking_update();

alter table public.bookings
  drop constraint if exists bookings_non_negative_fees;

alter table public.bookings
  add constraint bookings_non_negative_fees check (fees_cents >= 0);
