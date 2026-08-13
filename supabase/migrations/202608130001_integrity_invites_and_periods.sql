-- Freeze profile emails, expire stale invites, keep lodging unique per booking,
-- and reject trip/city shrinks that would leave bookings or itinerary items outside.

create or replace function public.protect_profile_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.id := old.id;
  new.email := old.email;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists protect_profile_before_update on public.profiles;
create trigger protect_profile_before_update
before update on public.profiles
for each row execute procedure public.protect_profile_update();

revoke all on function public.protect_profile_update() from public;
revoke all on function public.protect_profile_update() from anon;
revoke all on function public.protect_profile_update() from authenticated;

create or replace function public.expire_stale_trip_invitations()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  expired_count integer;
begin
  update public.trip_invitations
  set status = 'expired', responded_at = now()
  where status = 'pending'
    and expires_at <= now();
  get diagnostics expired_count = row_count;
  return expired_count;
end;
$$;

revoke all on function public.expire_stale_trip_invitations() from public;
grant execute on function public.expire_stale_trip_invitations() to authenticated;

create or replace function public.invite_user_to_trip(
  requested_trip_id uuid,
  requested_email text,
  requested_role public.member_role
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  invited_profile_id uuid;
  invitation_id uuid;
begin
  perform public.expire_stale_trip_invitations();

  if requested_role not in ('editor', 'viewer') then
    raise exception 'Permissão de convite inválida';
  end if;

  if not exists (
    select 1 from public.trips
    where id = requested_trip_id and owner_id = auth.uid()
  ) then
    raise exception 'Somente o proprietário pode convidar viajantes';
  end if;

  select u.id
  into invited_profile_id
  from auth.users u
  where lower(u.email) = lower(trim(requested_email));

  if invited_profile_id is null then
    raise exception 'Usuário ainda não cadastrado';
  end if;

  if invited_profile_id = auth.uid() then
    raise exception 'Você já participa desta viagem';
  end if;

  if exists (
    select 1 from public.trip_members
    where trip_id = requested_trip_id and user_id = invited_profile_id
  ) then
    raise exception 'Usuário já participa desta viagem';
  end if;

  insert into public.trip_invitations (
    trip_id,
    invited_by,
    invited_user_id,
    invited_email,
    role
  )
  values (
    requested_trip_id,
    auth.uid(),
    invited_profile_id,
    lower(trim(requested_email)),
    requested_role
  )
  returning id into invitation_id;

  return invitation_id;
end;
$$;

revoke all on function public.invite_user_to_trip(uuid, text, public.member_role) from public;
grant execute on function public.invite_user_to_trip(uuid, text, public.member_role) to authenticated;

create or replace function public.accept_trip_invitation(requested_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.trip_invitations;
begin
  perform public.expire_stale_trip_invitations();

  select *
  into target
  from public.trip_invitations
  where id = requested_invitation_id
  for update;

  if target.id is null
    or target.invited_user_id <> auth.uid()
    or target.status <> 'pending'
  then
    raise exception 'Convite inválido ou expirado';
  end if;

  insert into public.trip_members (trip_id, user_id, role)
  values (target.trip_id, auth.uid(), target.role)
  on conflict (trip_id, user_id) do update set role = excluded.role;

  update public.trip_invitations
  set status = 'accepted', responded_at = now()
  where id = target.id;
end;
$$;

revoke all on function public.accept_trip_invitation(uuid) from public;
grant execute on function public.accept_trip_invitation(uuid) to authenticated;

create or replace function public.protect_trip_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.owner_id := old.owner_id;
  new.created_at := old.created_at;

  if exists (
    select 1
    from public.itinerary_stops stop
    where stop.trip_id = old.id
      and (stop.starts_on < new.starts_on or stop.ends_on > new.ends_on)
  ) then
    raise exception 'As etapas do roteiro devem permanecer dentro do período da viagem';
  end if;

  if exists (
    select 1
    from public.bookings booking
    where booking.trip_id = old.id
      and booking.starts_at is not null
      and (
        booking.starts_at::date < new.starts_on
        or coalesce(booking.ends_at::date, booking.starts_at::date) > new.ends_on
      )
  ) then
    raise exception 'As reservas devem permanecer dentro do período da viagem';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.validate_itinerary_stop()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  trip_start date;
  trip_end date;
  booking_trip_id uuid;
  booking_category public.booking_category;
begin
  select starts_on, ends_on
  into trip_start, trip_end
  from public.trips
  where id = new.trip_id;

  if trip_start is null then
    raise exception 'Viagem não encontrada';
  end if;

  if new.starts_on < trip_start or new.ends_on > trip_end then
    raise exception 'A etapa deve estar dentro do período da viagem';
  end if;

  if tg_op = 'UPDATE' and exists (
    select 1
    from public.itinerary_items item
    where item.stop_id = new.id
      and (
        (item.planned_on is not null and (item.planned_on < new.starts_on or item.planned_on > new.ends_on))
        or (item.ends_on is not null and (item.ends_on < new.starts_on or item.ends_on > new.ends_on))
      )
  ) then
    raise exception 'Os itens do roteiro devem permanecer dentro do período da cidade';
  end if;

  if new.source_booking_id is not null then
    select trip_id, category
    into booking_trip_id, booking_category
    from public.bookings
    where id = new.source_booking_id;

    if booking_trip_id is null
      or booking_trip_id <> new.trip_id
      or booking_category <> 'lodging'
    then
      raise exception 'A hospedagem de origem não pertence a esta viagem';
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.validate_booking_trip_period()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  trip_start date;
  trip_end date;
begin
  if new.starts_at is null then
    return new;
  end if;

  select starts_on, ends_on
  into trip_start, trip_end
  from public.trips
  where id = new.trip_id;

  if trip_start is null then
    raise exception 'Viagem não encontrada';
  end if;

  if new.starts_at::date < trip_start
    or new.starts_at::date > trip_end
    or coalesce(new.ends_at::date, new.starts_at::date) < trip_start
    or coalesce(new.ends_at::date, new.starts_at::date) > trip_end
  then
    raise exception 'A reserva deve estar dentro do período da viagem';
  end if;

  return new;
end;
$$;

drop trigger if exists validate_booking_trip_period_before_write on public.bookings;
create trigger validate_booking_trip_period_before_write
before insert or update on public.bookings
for each row execute procedure public.validate_booking_trip_period();

revoke all on function public.validate_booking_trip_period() from public;
revoke all on function public.validate_booking_trip_period() from anon;
revoke all on function public.validate_booking_trip_period() from authenticated;

delete from public.itinerary_items item
using public.itinerary_items kept
where item.source_booking_id is not null
  and item.source_booking_id = kept.source_booking_id
  and item.created_at > kept.created_at;

drop index if exists public.itinerary_items_one_source_booking;
create unique index itinerary_items_one_source_booking
on public.itinerary_items (source_booking_id)
where source_booking_id is not null;
