create extension if not exists pgcrypto;

create type public.trip_status as enum (
  'draft', 'planning', 'confirmed', 'completed', 'cancelled'
);
create type public.member_role as enum ('owner', 'editor', 'viewer');
create type public.invitation_status as enum ('pending', 'accepted', 'declined', 'revoked', 'expired');
create type public.booking_status as enum ('planned', 'reserved', 'paid', 'cancelled');
create type public.payment_kind as enum ('cash', 'miles');
create type public.booking_category as enum (
  'flight', 'lodging', 'car_rental', 'insurance', 'fuel', 'food',
  'activity', 'transport', 'toll', 'parking', 'connectivity',
  'baggage', 'visa', 'other'
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index profiles_email_lower_idx on public.profiles (lower(email));

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 120),
  destination text not null,
  description text,
  starts_on date not null,
  ends_on date not null,
  status public.trip_status not null default 'planning',
  budget_cents bigint check (budget_cents is null or budget_cents >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint trips_valid_period check (ends_on >= starts_on)
);

create table public.trip_members (
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.member_role not null,
  joined_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);

create table public.trip_invitations (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  invited_by uuid not null references public.profiles(id) on delete cascade,
  invited_user_id uuid references public.profiles(id) on delete cascade,
  invited_email text not null,
  role public.member_role not null check (role in ('editor', 'viewer')),
  status public.invitation_status not null default 'pending',
  expires_at timestamptz not null default (now() + interval '14 days'),
  responded_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index trip_invitations_one_pending_per_email
on public.trip_invitations (trip_id, lower(invited_email))
where status = 'pending';

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete restrict,
  category public.booking_category not null,
  title text not null check (char_length(title) between 2 and 160),
  provider text,
  confirmation_code text,
  starts_at timestamptz,
  ends_at timestamptz,
  status public.booking_status not null default 'planned',
  payment_kind public.payment_kind not null default 'cash',
  cash_amount_cents bigint,
  miles_amount bigint,
  mile_thousand_cost_cents integer,
  fees_cents bigint not null default 0,
  free_cancellation_until timestamptz,
  cancellation_policy text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bookings_valid_period check (
    ends_at is null or starts_at is null or ends_at >= starts_at
  ),
  constraint bookings_valid_payment check (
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
);

create table public.booking_attachments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  uploaded_by uuid not null references public.profiles(id) on delete restrict,
  storage_path text not null unique,
  file_name text not null,
  content_type text not null check (
    content_type in ('application/pdf', 'image/jpeg', 'image/png')
  ),
  size_bytes bigint not null check (size_bytes between 1 and 10485760),
  created_at timestamptz not null default now()
);

create index trips_owner_id_idx on public.trips(owner_id);
create index trip_members_user_id_idx on public.trip_members(user_id);
create index trip_invitations_user_status_idx on public.trip_invitations(invited_user_id, status);
create index bookings_trip_id_idx on public.bookings(trip_id);
create index bookings_cancel_deadline_idx on public.bookings(free_cancellation_until)
where status <> 'cancelled';

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, display_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data ->> 'avatar_url'
  );
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

create function public.handle_new_trip()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.trip_members (trip_id, user_id, role)
  values (new.id, new.owner_id, 'owner');
  return new;
end;
$$;

create trigger on_trip_created
after insert on public.trips
for each row execute procedure public.handle_new_trip();

alter table public.profiles enable row level security;
alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.trip_invitations enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_attachments enable row level security;

create function public.is_trip_member(requested_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trip_members
    where trip_id = requested_trip_id and user_id = auth.uid()
  );
$$;

create function public.can_edit_trip(requested_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trip_members
    where trip_id = requested_trip_id
      and user_id = auth.uid()
      and role in ('owner', 'editor')
  );
$$;

create function public.accept_trip_invitation(requested_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.trip_invitations;
begin
  select *
  into target
  from public.trip_invitations
  where id = requested_invitation_id
  for update;

  if target.id is null
    or target.invited_user_id <> auth.uid()
    or target.status <> 'pending'
    or target.expires_at <= now()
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

create function public.invite_user_to_trip(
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

create policy "users update own profile"
on public.profiles for update to authenticated
using (id = auth.uid()) with check (id = auth.uid());

create policy "members read trips"
on public.trips for select to authenticated
using (public.is_trip_member(id));

create policy "users create owned trips"
on public.trips for insert to authenticated
with check (owner_id = auth.uid());

create policy "editors update trips"
on public.trips for update to authenticated
using (public.can_edit_trip(id)) with check (public.can_edit_trip(id));

create policy "owners delete trips"
on public.trips for delete to authenticated
using (owner_id = auth.uid());

create policy "members read memberships"
on public.trip_members for select to authenticated
using (public.is_trip_member(trip_id));

create policy "owners manage memberships"
on public.trip_members for all to authenticated
using (
  exists (
    select 1 from public.trips
    where trips.id = trip_members.trip_id and trips.owner_id = auth.uid()
  )
)
with check (
  exists (
    select 1 from public.trips
    where trips.id = trip_members.trip_id and trips.owner_id = auth.uid()
  )
);

create policy "relevant users read invitations"
on public.trip_invitations for select to authenticated
using (invited_by = auth.uid() or invited_user_id = auth.uid());

create policy "invitees respond to invitations"
on public.trip_invitations for update to authenticated
using (invited_user_id = auth.uid() and status = 'pending')
with check (invited_user_id = auth.uid() and status in ('accepted', 'declined'));

create policy "members read bookings"
on public.bookings for select to authenticated
using (public.is_trip_member(trip_id));

create policy "editors create bookings"
on public.bookings for insert to authenticated
with check (created_by = auth.uid() and public.can_edit_trip(trip_id));

create policy "editors update bookings"
on public.bookings for update to authenticated
using (public.can_edit_trip(trip_id)) with check (public.can_edit_trip(trip_id));

create policy "editors delete bookings"
on public.bookings for delete to authenticated
using (public.can_edit_trip(trip_id));

create policy "members read attachments"
on public.booking_attachments for select to authenticated
using (
  exists (
    select 1 from public.bookings
    where bookings.id = booking_attachments.booking_id
      and public.is_trip_member(bookings.trip_id)
  )
);

create policy "editors manage attachments"
on public.booking_attachments for all to authenticated
using (
  exists (
    select 1 from public.bookings
    where bookings.id = booking_attachments.booking_id
      and public.can_edit_trip(bookings.trip_id)
  )
)
with check (
  uploaded_by = auth.uid()
  and exists (
    select 1 from public.bookings
    where bookings.id = booking_attachments.booking_id
      and public.can_edit_trip(bookings.trip_id)
  )
);

grant usage on schema public to authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.trips to authenticated;
grant select, update, delete on public.trip_members to authenticated;
grant select, update on public.trip_invitations to authenticated;
grant select, insert, update, delete on public.bookings to authenticated;
grant select, insert, delete on public.booking_attachments to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'booking-attachments',
  'booking-attachments',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do nothing;

create policy "members download booking files"
on storage.objects for select to authenticated
using (
  bucket_id = 'booking-attachments'
  and exists (
    select 1
    from public.bookings
    where bookings.id = ((storage.foldername(name))[1])::uuid
      and public.is_trip_member(bookings.trip_id)
  )
);

create policy "editors upload booking files"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'booking-attachments'
  and exists (
    select 1
    from public.bookings
    where bookings.id = ((storage.foldername(name))[1])::uuid
      and public.can_edit_trip(bookings.trip_id)
  )
);

create policy "editors delete booking files"
on storage.objects for delete to authenticated
using (
  bucket_id = 'booking-attachments'
  and exists (
    select 1
    from public.bookings
    where bookings.id = ((storage.foldername(name))[1])::uuid
      and public.can_edit_trip(bookings.trip_id)
  )
);
