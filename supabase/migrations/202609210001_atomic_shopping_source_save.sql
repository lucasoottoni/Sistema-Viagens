create or replace function public.save_shopping_item_source(
  p_item_id uuid,
  p_source_id uuid,
  p_source_payload jsonb
)
returns public.shopping_item_sources
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_trip_id uuid;
  wants_preferred boolean;
  saved_source public.shopping_item_sources;
begin
  if p_item_id is null or p_source_payload is null or jsonb_typeof(p_source_payload) <> 'object' then
    raise exception 'Invalid shopping source payload' using errcode = '22023';
  end if;

  target_trip_id := public.shopping_item_trip_id(p_item_id);
  if target_trip_id is null or not public.can_edit_trip(target_trip_id) then
    raise exception 'Shopping item is not editable by the current user' using errcode = '42501';
  end if;

  -- Serialize edits to sources for one item. The unique partial index then
  -- remains valid even when two editors choose a preferred source together.
  perform 1
  from public.shopping_items
  where id = p_item_id
  for update;
  if not found then
    raise exception 'Shopping item not found' using errcode = 'P0002';
  end if;

  wants_preferred := coalesce((p_source_payload ->> 'is_preferred')::boolean, false);
  if wants_preferred then
    update public.shopping_item_sources
    set is_preferred = false
    where item_id = p_item_id
      and is_preferred
      and (p_source_id is null or id <> p_source_id);
  end if;

  if p_source_id is null then
    insert into public.shopping_item_sources (
      item_id,
      source_type,
      is_preferred,
      store_name,
      product_url,
      city_name,
      address,
      map_url,
      opening_hours,
      observed_price_cents,
      currency,
      availability,
      visit_on,
      delivery_destination,
      accepts_packages_confirmed,
      acceptance_from,
      deliver_by,
      estimated_delivery_days,
      buffer_days,
      reminder_on,
      tracking_code,
      tracking_url,
      notes
    ) values (
      p_item_id,
      (p_source_payload ->> 'source_type')::public.shopping_source_type,
      wants_preferred,
      p_source_payload ->> 'store_name',
      p_source_payload ->> 'product_url',
      p_source_payload ->> 'city_name',
      p_source_payload ->> 'address',
      p_source_payload ->> 'map_url',
      p_source_payload ->> 'opening_hours',
      nullif(p_source_payload ->> 'observed_price_cents', '')::bigint,
      coalesce(nullif(p_source_payload ->> 'currency', ''), 'BRL')::char(3),
      p_source_payload ->> 'availability',
      nullif(p_source_payload ->> 'visit_on', '')::date,
      p_source_payload ->> 'delivery_destination',
      nullif(p_source_payload ->> 'accepts_packages_confirmed', '')::boolean,
      nullif(p_source_payload ->> 'acceptance_from', '')::date,
      nullif(p_source_payload ->> 'deliver_by', '')::date,
      nullif(p_source_payload ->> 'estimated_delivery_days', '')::integer,
      coalesce(nullif(p_source_payload ->> 'buffer_days', '')::integer, 2),
      nullif(p_source_payload ->> 'reminder_on', '')::date,
      p_source_payload ->> 'tracking_code',
      p_source_payload ->> 'tracking_url',
      p_source_payload ->> 'notes'
    )
    returning * into saved_source;
  else
    update public.shopping_item_sources
    set source_type = (p_source_payload ->> 'source_type')::public.shopping_source_type,
        is_preferred = wants_preferred,
        store_name = p_source_payload ->> 'store_name',
        product_url = p_source_payload ->> 'product_url',
        city_name = p_source_payload ->> 'city_name',
        address = p_source_payload ->> 'address',
        map_url = p_source_payload ->> 'map_url',
        opening_hours = p_source_payload ->> 'opening_hours',
        observed_price_cents = nullif(p_source_payload ->> 'observed_price_cents', '')::bigint,
        currency = coalesce(nullif(p_source_payload ->> 'currency', ''), 'BRL')::char(3),
        availability = p_source_payload ->> 'availability',
        visit_on = nullif(p_source_payload ->> 'visit_on', '')::date,
        delivery_destination = p_source_payload ->> 'delivery_destination',
        accepts_packages_confirmed = nullif(p_source_payload ->> 'accepts_packages_confirmed', '')::boolean,
        acceptance_from = nullif(p_source_payload ->> 'acceptance_from', '')::date,
        deliver_by = nullif(p_source_payload ->> 'deliver_by', '')::date,
        estimated_delivery_days = nullif(p_source_payload ->> 'estimated_delivery_days', '')::integer,
        buffer_days = coalesce(nullif(p_source_payload ->> 'buffer_days', '')::integer, 2),
        reminder_on = nullif(p_source_payload ->> 'reminder_on', '')::date,
        tracking_code = p_source_payload ->> 'tracking_code',
        tracking_url = p_source_payload ->> 'tracking_url',
        notes = p_source_payload ->> 'notes'
    where id = p_source_id
      and item_id = p_item_id
    returning * into saved_source;

    if not found then
      raise exception 'Shopping source not found for this item' using errcode = 'P0002';
    end if;
  end if;

  return saved_source;
end;
$$;

revoke all on function public.save_shopping_item_source(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_shopping_item_source(uuid, uuid, jsonb) to authenticated;
