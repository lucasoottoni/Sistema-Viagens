-- Keep the previously deployed client able to decline invitations while the
-- frontend rollout catches up. A BEFORE trigger makes every identity/role field
-- immutable, and RLS permits invitees to transition only pending -> declined.

create or replace function public.protect_trip_invitation_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.id := old.id;
  new.trip_id := old.trip_id;
  new.invited_by := old.invited_by;
  new.invited_user_id := old.invited_user_id;
  new.invited_email := old.invited_email;
  new.role := old.role;
  new.expires_at := old.expires_at;
  new.created_at := old.created_at;

  if old.status <> 'pending' then
    raise exception 'Convite já respondido';
  end if;

  if new.status not in ('accepted', 'declined', 'revoked', 'expired') then
    raise exception 'Transição de convite inválida';
  end if;

  if new.status = 'expired' and old.expires_at > now() then
    raise exception 'Convite ainda não expirou';
  end if;

  new.responded_at := now();
  return new;
end;
$$;

drop trigger if exists protect_trip_invitation_before_update on public.trip_invitations;
create trigger protect_trip_invitation_before_update
before update on public.trip_invitations
for each row execute procedure public.protect_trip_invitation_update();

revoke all on function public.protect_trip_invitation_update() from public, anon, authenticated;

create policy "invitees decline invitations"
on public.trip_invitations for update to authenticated
using (invited_user_id = auth.uid() and status = 'pending')
with check (invited_user_id = auth.uid() and status = 'declined');

grant update on public.trip_invitations to authenticated;
