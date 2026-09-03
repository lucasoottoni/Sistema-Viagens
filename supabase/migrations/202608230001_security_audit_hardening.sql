-- Security audit hardening:
-- 1. remove privileges that the browser roles never need;
-- 2. make invitation responses RPC-only so invitees cannot rewrite their role;
-- 3. keep future public-schema objects private by default.

revoke all privileges on all tables in schema public from anon;
revoke all privileges on all sequences in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;
revoke execute on all functions in schema public from public, anon;

alter default privileges in schema public revoke all privileges on tables from anon;
alter default privileges in schema public revoke all privileges on sequences from anon;
alter default privileges in schema public revoke execute on functions from public, anon;
alter default privileges in schema public revoke truncate, references, trigger on tables from authenticated;

-- Keep identifiers and parent relationships immutable. The UI never moves these
-- records between trips/stops/lists; allowing it through the REST API can break
-- attachment paths and imported lodging references.
create or replace function public.protect_booking_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.id := old.id;
  new.trip_id := old.trip_id;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.protect_itinerary_stop_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.id := old.id;
  new.trip_id := old.trip_id;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.protect_itinerary_item_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.id := old.id;
  new.stop_id := old.stop_id;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.protect_shopping_list_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.id := old.id;
  new.trip_id := old.trip_id;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  return new;
end;
$$;

create or replace function public.protect_shopping_item_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.id := old.id;
  new.list_id := old.list_id;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  return new;
end;
$$;

create or replace function public.protect_shopping_source_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.id := old.id;
  new.item_id := old.item_id;
  new.created_at := old.created_at;
  return new;
end;
$$;

-- Image metadata is immutable. Replacing an image is a delete + insert operation.
revoke update on public.shopping_item_images from authenticated;

-- Mirror the browser's length validation in PostgreSQL so direct API calls cannot
-- store oversized values that degrade every collaborator's UI.
alter table public.profiles
  add constraint profiles_email_length check (char_length(email) between 3 and 320),
  add constraint profiles_display_name_length check (display_name is null or char_length(display_name) <= 160),
  add constraint profiles_avatar_url_length check (avatar_url is null or char_length(avatar_url) <= 2000);

alter table public.trips
  add constraint trips_title_trimmed check (char_length(trim(title)) between 2 and 120),
  add constraint trips_destination_length check (char_length(trim(destination)) between 2 and 180),
  add constraint trips_description_length check (description is null or char_length(description) <= 2000);

alter table public.trip_invitations
  add constraint trip_invitations_email_length check (char_length(invited_email) between 3 and 320);

alter table public.bookings
  add constraint bookings_title_trimmed check (char_length(trim(title)) between 2 and 160),
  add constraint bookings_provider_length check (provider is null or char_length(provider) <= 160),
  add constraint bookings_confirmation_code_length check (confirmation_code is null or char_length(confirmation_code) <= 200),
  add constraint bookings_cancellation_policy_length check (cancellation_policy is null or char_length(cancellation_policy) <= 4000),
  add constraint bookings_notes_length check (notes is null or char_length(notes) <= 8000);

alter table public.booking_attachments
  add constraint booking_attachments_file_name_length check (char_length(file_name) between 1 and 255),
  add constraint booking_attachments_storage_path_length check (char_length(storage_path) between 3 and 1000);

create or replace function public.decline_trip_invitation(requested_invitation_id uuid)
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

  update public.trip_invitations
  set status = 'declined', responded_at = now()
  where id = target.id;
end;
$$;

revoke all on function public.decline_trip_invitation(uuid) from public, anon;
grant execute on function public.decline_trip_invitation(uuid) to authenticated;

-- Invitation state changes now happen only in the audited accept/decline functions.
drop policy if exists "invitees respond to invitations" on public.trip_invitations;
revoke update on public.trip_invitations from authenticated;
grant select on public.trip_invitations to authenticated;

-- Reassert the intentionally callable application functions after the global revoke.
grant execute on function public.is_trip_member(uuid) to authenticated;
grant execute on function public.can_edit_trip(uuid) to authenticated;
grant execute on function public.expire_stale_trip_invitations() to authenticated;
grant execute on function public.invite_user_to_trip(uuid, text, public.member_role) to authenticated;
grant execute on function public.accept_trip_invitation(uuid) to authenticated;
grant execute on function public.itinerary_stop_trip_id(uuid) to authenticated;
grant execute on function public.shopping_list_trip_id(uuid) to authenticated;
grant execute on function public.shopping_item_trip_id(uuid) to authenticated;
grant execute on function public.shopping_item_from_source(uuid) to authenticated;
grant execute on function public.shopping_item_trip_id_from_text(text) to authenticated;
