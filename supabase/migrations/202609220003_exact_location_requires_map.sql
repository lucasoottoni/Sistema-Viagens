-- Uma localização marcada como verificada precisa ter um ponto de mapa para
-- abrir; sem isso ela deve permanecer aproximada ou não verificada.
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.itinerary_items'::regclass
      and conname = 'itinerary_items_exact_location_requires_map'
  ) then
    alter table public.itinerary_items
      add constraint itinerary_items_exact_location_requires_map
      check (location_precision <> 'exact' or char_length(trim(coalesce(map_url, ''))) > 0);
  end if;
end;
$$;
