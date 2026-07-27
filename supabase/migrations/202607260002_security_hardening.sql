-- Security hardening for projects that received the first schema revision.
-- This migration is intentionally idempotent so it can be safely reapplied.

alter table public.profiles
drop constraint if exists profiles_email_key;

create unique index if not exists profiles_email_lower_idx
on public.profiles (lower(email));

create or replace function public.handle_new_trip()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.trip_members (trip_id, user_id, role)
  values (new.id, new.owner_id, 'owner')
  on conflict (trip_id, user_id) do update set role = 'owner';
  return new;
end;
$$;

drop trigger if exists on_trip_created on public.trips;

create trigger on_trip_created
after insert on public.trips
for each row execute procedure public.handle_new_trip();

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
  if requested_role not in ('editor', 'viewer') then
    raise exception 'Permissão de convite inválida';
  end if;

  if not exists (
    select 1 from public.trips
    where id = requested_trip_id and owner_id = auth.uid()
  ) then
    raise exception 'Somente o proprietário pode convidar viajantes';
  end if;

  select id
  into invited_profile_id
  from public.profiles
  where lower(email) = lower(trim(requested_email));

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

revoke all on function public.handle_new_user() from public;
revoke all on function public.handle_new_trip() from public;
revoke all on function public.is_trip_member(uuid) from public;
revoke all on function public.can_edit_trip(uuid) from public;
revoke all on function public.accept_trip_invitation(uuid) from public;
revoke all on function public.invite_user_to_trip(uuid, text, public.member_role) from public;

grant execute on function public.is_trip_member(uuid) to authenticated;
grant execute on function public.can_edit_trip(uuid) to authenticated;
grant execute on function public.accept_trip_invitation(uuid) to authenticated;
grant execute on function public.invite_user_to_trip(uuid, text, public.member_role) to authenticated;

drop policy if exists "profiles readable by authenticated users" on public.profiles;
drop policy if exists "users read own and fellow traveler profiles" on public.profiles;

create policy "users read own and fellow traveler profiles"
on public.profiles for select to authenticated
using (
  id = auth.uid()
  or exists (
    select 1
    from public.trip_members target_member
    where target_member.user_id = profiles.id
      and public.is_trip_member(target_member.trip_id)
  )
);

drop policy if exists "owners create invitations" on public.trip_invitations;

grant usage on schema public to authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.trips to authenticated;
grant select, update, delete on public.trip_members to authenticated;
grant select, update on public.trip_invitations to authenticated;
grant select, insert, update, delete on public.bookings to authenticated;
grant select, insert, delete on public.booking_attachments to authenticated;
