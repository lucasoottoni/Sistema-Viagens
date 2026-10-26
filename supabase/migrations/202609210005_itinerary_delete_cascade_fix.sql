-- A reserva de origem usa ON DELETE SET NULL. Durante a exclusão em cascata da
-- viagem o Postgres pode atualizar o item depois de remover a cidade; essa
-- atualização interna não deve ser confundida com uma edição inválida do usuário.
create or replace function public.validate_itinerary_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  stop_start date;
  stop_end date;
  booking_trip_id uuid;
  booking_category public.booking_category;
begin
  select starts_on, ends_on
  into stop_start, stop_end
  from public.itinerary_stops
  where id = new.stop_id;

  if stop_start is null then
    if tg_op = 'UPDATE'
      and old.stop_id = new.stop_id
      and old.source_booking_id is not null
      and new.source_booking_id is null
    then
      return new;
    end if;
    raise exception 'Cidade do roteiro não encontrada';
  end if;

  if new.planned_on is not null
    and (new.planned_on < stop_start or new.planned_on > stop_end)
  then
    raise exception 'A data do item deve estar dentro do período da cidade';
  end if;
  if new.ends_on is not null
    and (new.ends_on < stop_start or new.ends_on > stop_end)
  then
    raise exception 'A data final do item deve estar dentro do período da cidade';
  end if;
  if new.ends_on is not null
    and new.planned_on is not null
    and new.ends_on < new.planned_on
  then
    raise exception 'A data final do item não pode ser anterior à data inicial';
  end if;

  if new.source_booking_id is not null then
    select booking.trip_id, booking.category
    into booking_trip_id, booking_category
    from public.bookings booking
    where booking.id = new.source_booking_id;
    if booking_trip_id is null
      or booking_trip_id <> (select trip_id from public.itinerary_stops where id = new.stop_id)
      or booking_category <> 'lodging'
    then
      raise exception 'A reserva de origem não é uma hospedagem desta viagem';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.validate_itinerary_item() from public, anon, authenticated;
