-- Não trate links de mapa como exatos por padrão. A origem e o grau de
-- confiança ficam explícitos para que um endereço vindo de comprovante possa
-- ser revisado antes da viagem.
alter table public.itinerary_items
  add column if not exists location_precision text not null default 'unverified',
  add column if not exists location_source text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.itinerary_items'::regclass
      and conname = 'itinerary_items_location_precision_valid'
  ) then
    alter table public.itinerary_items
      add constraint itinerary_items_location_precision_valid
      check (location_precision in ('exact', 'approximate', 'unverified'));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.itinerary_items'::regclass
      and conname = 'itinerary_items_location_source_length'
  ) then
    alter table public.itinerary_items
      add constraint itinerary_items_location_source_length
      check (location_source is null or char_length(location_source) <= 200);
  end if;

end;
$$;
