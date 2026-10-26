-- Record the cash actually paid when it differs from the economic cost of the
-- reservation (especially for mileage redemptions). Null means it was not
-- informed; it must never be silently inferred from a paid status.
alter table public.bookings
  add column if not exists disbursed_amount_cents bigint;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.bookings'::regclass
      and conname = 'bookings_disbursed_amount_valid'
  ) then
    alter table public.bookings
      add constraint bookings_disbursed_amount_valid
      check (disbursed_amount_cents is null or disbursed_amount_cents >= 0);
  end if;
end;
$$;
