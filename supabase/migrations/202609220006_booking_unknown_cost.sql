-- A reservation may exist before its amount is known. Keep the absence of a
-- cost explicit instead of encoding it as zero in the financial dashboard.
alter table public.bookings
  add column if not exists cost_status text not null default 'known';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.bookings'::regclass
      and conname = 'bookings_cost_status_valid'
  ) then
    alter table public.bookings
      add constraint bookings_cost_status_valid
      check (cost_status in ('known', 'unknown'));
  end if;
end;
$$;

-- Replace the original payment invariant with one that accepts an explicit
-- unknown-cost row while retaining the strict legacy invariant when known.
alter table public.bookings
  drop constraint if exists bookings_valid_payment;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.bookings'::regclass
      and conname = 'bookings_valid_payment'
  ) then
    alter table public.bookings
      add constraint bookings_valid_payment
      check (
        (
          cost_status = 'known'
          and (
            (
              payment_kind = 'cash'
              and cash_amount_cents is not null
              and cash_amount_cents >= 0
              and miles_amount is null
              and mile_thousand_cost_cents is null
            )
            or
            (
              payment_kind = 'miles'
              and miles_amount is not null
              and miles_amount > 0
              and mile_thousand_cost_cents is not null
              and mile_thousand_cost_cents >= 0
              and cash_amount_cents is null
            )
          )
        )
        or
        (
          cost_status = 'unknown'
          and (
            (
              payment_kind = 'cash'
              and cash_amount_cents is null
              and miles_amount is null
              and mile_thousand_cost_cents is null
            )
            or
            (
              payment_kind = 'miles'
              and cash_amount_cents is null
              and (miles_amount is null or miles_amount > 0)
              and (mile_thousand_cost_cents is null or mile_thousand_cost_cents >= 0)
            )
          )
        )
      );
  end if;
end;
$$;
