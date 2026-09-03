-- Membership changes are performed by audited security-definer functions:
-- handle_new_trip creates the owner row and accept_trip_invitation adds the
-- invited user. The browser has no membership-management UI, so direct writes
-- would only allow bypassing invitation acceptance or corrupting the owner row.

revoke insert, update, delete on public.trip_members from authenticated;
grant select on public.trip_members to authenticated;
