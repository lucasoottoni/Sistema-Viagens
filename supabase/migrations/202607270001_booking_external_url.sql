-- Link externo da reserva (anúncio de hotel, Airbnb, locadora, etc.)
alter table public.bookings
  add column if not exists external_url text;

alter table public.bookings
  drop constraint if exists bookings_external_url_format;

alter table public.bookings
  add constraint bookings_external_url_format
  check (
    external_url is null
    or (
      char_length(external_url) between 8 and 2000
      and external_url ~* '^https?://'
    )
  );

comment on column public.bookings.external_url is
  'URL pública do anúncio/hotel/fornecedor (http/https).';
