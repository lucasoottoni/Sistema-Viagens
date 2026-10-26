-- Revogação segura e idempotente de convites pendentes pelo proprietário da viagem.

create or replace function public.revoke_trip_invitation(requested_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.trip_invitations;
  is_trip_owner boolean;
begin
  perform public.expire_stale_trip_invitations();

  select *
  into target
  from public.trip_invitations
  where id = requested_invitation_id
  for update;

  if target.id is null then
    raise exception 'Convite não encontrado';
  end if;

  select exists (
    select 1
    from public.trips
    where id = target.trip_id
      and owner_id = auth.uid()
  )
  into is_trip_owner;

  if not is_trip_owner then
    raise exception 'Somente o proprietário da viagem pode revogar convites';
  end if;

  -- Chamada repetida pelo proprietário após revogação é idempotente
  if target.status = 'revoked' then
    return;
  end if;

  -- Apenas convites pendentes e não expirados podem ser revogados
  if target.status <> 'pending' or target.expires_at <= now() then
    raise exception 'Não é possível revogar um convite com status %', target.status;
  end if;

  update public.trip_invitations
  set status = 'revoked',
      responded_at = now()
  where id = target.id;
end;
$$;

revoke all on function public.revoke_trip_invitation(uuid) from public, anon;
grant execute on function public.revoke_trip_invitation(uuid) to authenticated;
