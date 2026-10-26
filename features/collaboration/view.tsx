export type InvitationItem = {
  id: string;
  tripTitle: string;
  destination: string;
  dates: string;
  email: string;
  role: "viewer" | "editor";
  status: string;
  direction: "received" | "sent";
  isOwner: boolean;
};

function invitationStatusPresentation(status: string) {
  switch (status) {
    case "pending":
      return { label: "Pendente", className: "pending-status" };
    case "accepted":
      return { label: "Aceito", className: "" };
    case "declined":
      return { label: "Recusado", className: "" };
    case "revoked":
      return { label: "Revogado", className: "revoked-status" };
    case "expired":
      return { label: "Expirado", className: "expired-status" };
    default:
      return { label: "Status desconhecido", className: "" };
  }
}

export function InvitesView({
  openInvite,
  invitations,
  respond,
  revoke,
  busyInvitationId,
}: {
  openInvite: () => void;
  invitations: InvitationItem[];
  respond: (id: string, response: "accepted" | "declined") => Promise<void>;
  revoke?: (id: string) => Promise<void>;
  busyInvitationId?: string | null;
}) {
  const received = invitations.filter((invitation) => invitation.direction === "received" && invitation.status === "pending");
  const sent = invitations.filter((invitation) => invitation.direction === "sent");
  return (
    <section className="content-view invites-layout">
      {received.map((invitation) => (
        <article className="received-invite" key={invitation.id}>
          <div className="invite-illustration"><div className="invite-ticket">PARTIU <span>✦</span></div><div className="invite-route" /></div>
          <div className="invite-copy">
            <span className="soft-pill">CONVITE RECEBIDO</span><p>Você foi convidado para</p><h2>{invitation.tripTitle}</h2>
            <div className="invite-details"><span>◇ {invitation.dates}</span><span>⌖ {invitation.destination}</span><span>✎ {invitation.role === "editor" ? "Pode editar" : "Pode visualizar"}</span></div>
            <div className="invite-actions">
              <button className="primary-button" onClick={() => void respond(invitation.id, "accepted")}>Aceitar convite</button>
              <button className="secondary-button" onClick={() => void respond(invitation.id, "declined")}>Recusar</button>
            </div>
          </div>
        </article>
      ))}
      {!received.length && (
        <article className="received-invite empty-invite">
          <div className="invite-copy"><span className="soft-pill">TUDO CERTO</span><h2>Nenhum convite pendente</h2><p>Quando alguém compartilhar uma viagem com você, ela aparecerá aqui.</p></div>
        </article>
      )}
      <div className="sent-invites">
        <div className="section-title-row compact">
          <div><p className="eyebrow">ENVIADOS POR VOCÊ</p><h2>Companheiros de viagem</h2></div>
          <button className="primary-button small" onClick={openInvite}>＋ Convidar</button>
        </div>
        {sent.map((invitation) => {
          const status = invitationStatusPresentation(invitation.status);
          const isPending = invitation.status === "pending";
          const canRevoke = isPending && invitation.isOwner && Boolean(revoke);
          const isBusy = busyInvitationId === invitation.id;
          return (
            <article className="sent-invite-row" key={invitation.id}>
              <span className="avatar avatar-ana">{invitation.email.slice(0, 2).toUpperCase()}</span>
              <div><strong>{invitation.email}</strong><small>{invitation.tripTitle}</small></div>
              <span className={`permission-pill ${invitation.role === "viewer" ? "view" : ""}`}>{invitation.role === "editor" ? "Pode editar" : "Somente leitura"}</span>
              <span className={`status-pill ${status.className}`}>{status.label}</span>
              {canRevoke ? (
                <button
                  type="button"
                  className="text-button"
                  aria-label="Revogar convite"
                  title="Revogar convite"
                  disabled={isBusy}
                  onClick={() => {
                    if (revoke && !isBusy) {
                      void revoke(invitation.id);
                    }
                  }}
                >
                  {isBusy ? "Revogando…" : "Revogar convite"}
                </button>
              ) : (
                <button aria-label="Mais opções de convite (em desenvolvimento)" title="Em desenvolvimento" disabled>•••</button>
              )}
            </article>
          );
        })}
        {!sent.length && <p className="empty-inline">Você ainda não enviou convites.</p>}
      </div>
    </section>
  );
}
