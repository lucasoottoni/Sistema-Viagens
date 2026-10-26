-- Keep the operational reservation lifecycle separate from the financial
-- lifecycle. A cancelled reservation is not automatically a refunded one.
alter table public.bookings
  add column if not exists payment_status text not null default 'unknown',
  add column if not exists refunded_amount_cents bigint;

-- Backfill the only reliable legacy signal. Existing cancelled rows stay
-- unknown because cancellation alone does not prove a refund was received.
update public.bookings
set payment_status = case
  when status = 'paid' then 'paid'
  when status in ('planned', 'reserved') then 'pending'
  else 'unknown'
end
where payment_status = 'unknown';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.bookings'::regclass
      and conname = 'bookings_payment_status_valid'
  ) then
    alter table public.bookings
      add constraint bookings_payment_status_valid
      check (payment_status in ('unknown', 'pending', 'paid'));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.bookings'::regclass
      and conname = 'bookings_refunded_amount_valid'
  ) then
    alter table public.bookings
      add constraint bookings_refunded_amount_valid
      check (refunded_amount_cents is null or refunded_amount_cents >= 0);
  end if;
end;
$$;

create index if not exists bookings_payment_status_idx
  on public.bookings (trip_id, payment_status)
  where status <> 'cancelled';
