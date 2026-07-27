"use client";

import { type ChangeEvent, FormEvent, type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { explainAppError, validateAttachmentInput, validateBookingInput, validateTripInput } from "@/lib/validation";
import { calculateMilesTotalCents, centsToInputValue, parseMoneyToCents } from "@/lib/money";
import { sortReservations, type ReservationSort } from "@/lib/reservation-sort";

type View = "dashboard" | "trips" | "bookings" | "invites";
type Modal = "trip" | "booking" | "invite" | null;
type OpenModal = (modal: Exclude<Modal, null>, tripId?: string, bookingId?: string) => void;
type FormDrafts = Record<string, Record<string, string>>;

const FORM_DRAFTS_KEY = "partiu:form-drafts";
const EMPTY_FORM_DRAFTS: FormDrafts = { trip: {}, "booking:new": {}, invite: {} };

function readFormDrafts(ownerId: string): FormDrafts {
  if (typeof window === "undefined") return EMPTY_FORM_DRAFTS;
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(`${FORM_DRAFTS_KEY}:${ownerId}`) || "{}");
    return {
      ...saved,
      trip: { ...(saved.trip || {}) },
      "booking:new": { ...(saved["booking:new"] || saved.booking || {}) },
      invite: { ...(saved.invite || {}) },
    };
  } catch {
    return EMPTY_FORM_DRAFTS;
  }
}

function persistFormDrafts(ownerId: string, drafts: FormDrafts) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(`${FORM_DRAFTS_KEY}:${ownerId}`, JSON.stringify(drafts));
  } catch {
    // O formulário continua funcional mesmo quando o navegador bloqueia o armazenamento da sessão.
  }
}

type Trip = {
  id: string;
  title: string;
  destination: string;
  dates: string;
  status: "Planejando" | "Confirmada" | "Concluída";
  total: number;
  accent: string;
  startsOn: string;
  endsOn: string;
  travelerCount: number;
  canEdit: boolean;
};

type TripDraft = {
  title: string;
  destination: string;
  startsOn: string;
  endsOn: string;
  budgetCents: number | null;
};

type BookingDraft = {
  tripId: string;
  category: string;
  title: string;
  startsAt: string | null;
  endsAt: string | null;
  paymentKind: "cash" | "miles";
  cashAmountCents: number | null;
  milesAmount: number | null;
  mileThousandCostCents: number | null;
  feesCents: number;
  status: string;
  freeCancellationUntil: string | null;
  file: File | null;
};

type InviteDraft = {
  tripId: string;
  email: string;
  role: "viewer" | "editor";
};

type BookingAttachment = {
  id: string;
  storagePath: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  createdAt: string;
};

type ReservationItem = {
  id: string;
  tripId: string;
  icon: string;
  kind: string;
  category: string;
  title: string;
  detail: string;
  value: string;
  paymentDetail: string;
  valueCents: number;
  startsOn: string;
  endsOn: string;
  paymentKind: "cash" | "miles";
  cashAmountCents: number | null;
  milesAmount: number;
  mileThousandCostCents: number | null;
  feesCents: number;
  status: string;
  statusKey: string;
  cancel: string;
  cancelAt: string | null;
  updatedAt: string;
  tone: string;
  canEdit: boolean;
  attachments: BookingAttachment[];
};

type InvitationItem = {
  id: string;
  tripTitle: string;
  destination: string;
  dates: string;
  email: string;
  role: "viewer" | "editor";
  status: string;
  direction: "received" | "sent";
};

const money = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 0,
});

const moneyWithCents = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const navItems: { id: View; label: string; icon: string }[] = [
  { id: "dashboard", label: "Visão geral", icon: "⌂" },
  { id: "trips", label: "Minhas viagens", icon: "◇" },
  { id: "bookings", label: "Reservas e custos", icon: "▤" },
  { id: "invites", label: "Convites", icon: "✦" },
];

const categoryMeta: Record<string, { label: string; color: string }> = {
  lodging: { label: "Hospedagem", color: "#183f36" },
  flight: { label: "Voos", color: "#f26b4e" },
  food: { label: "Alimentação", color: "#e0aa59" },
  activity: { label: "Passeios", color: "#789c8b" },
  car_rental: { label: "Aluguel de carro", color: "#7686a1" },
  insurance: { label: "Seguro", color: "#b48b50" },
  fuel: { label: "Combustível", color: "#9b6d57" },
  transport: { label: "Transporte", color: "#7686a1" },
  other: { label: "Outros", color: "#c9c3b8" },
};

const pageCopy: Record<View, { eyebrow: string; title: string; description: string }> = {
  dashboard: {
    eyebrow: "",
    title: "",
    description: "Sua próxima viagem está bem encaminhada.",
  },
  trips: {
    eyebrow: "Seu mapa de memórias",
    title: "Minhas viagens",
    description: "Planeje, acompanhe e relembre cada destino.",
  },
  bookings: {
    eyebrow: "Tudo em um só lugar",
    title: "Reservas e custos",
    description: "Comprovantes, prazos e valores sem surpresas.",
  },
  invites: {
    eyebrow: "Viajar junto é melhor",
    title: "Convites",
    description: "Acompanhe quem está planejando cada viagem com você.",
  },
};

function formatTripDates(startsOn: string, endsOn: string) {
  const format = new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  });
  const start = format.format(new Date(`${startsOn}T00:00:00Z`)).replace(".", "");
  const end = format.format(new Date(`${endsOn}T00:00:00Z`)).replace(".", "");
  return `${start}–${end}`;
}

function bookingToFormDraft(booking: ReservationItem) {
  return {
    tripId: booking.tripId,
    category: booking.category,
    title: booking.title,
    start: booking.startsOn,
    end: booking.endsOn,
    paymentType: booking.paymentKind,
    cashAmount: centsToInputValue(booking.cashAmountCents),
    miles: booking.milesAmount ? booking.milesAmount.toLocaleString("pt-BR") : "",
    mileCost: centsToInputValue(booking.mileThousandCostCents),
    fees: centsToInputValue(booking.feesCents),
    status: booking.statusKey,
    cancelUntil: booking.cancelAt?.slice(0, 10) || "",
  };
}

function AuthScreen() {
  const [mode, setMode] = useState<"login" | "signup" | "forgot">("login");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [messageTone, setMessageTone] = useState<"error" | "success" | "info">("info");
  const [pendingEmail, setPendingEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const form = new FormData(event.currentTarget);
    const submittedEmail = String(form.get("email") || "").trim();
    const submittedPassword = String(form.get("password") || "");
    const submittedFullName = String(form.get("fullName") || "").trim();

    if (mode === "forgot") {
      const { error } = await supabase.auth.resetPasswordForEmail(submittedEmail, {
        redirectTo: `${window.location.origin}/?recovery=1`,
      });
      setMessageTone(error ? "error" : "success");
      setMessage(error
        ? error.message
        : "Se existir uma conta com este e-mail, você receberá um link para definir uma nova senha.");
      setBusy(false);
      return;
    }

    const result = mode === "login"
      ? await supabase.auth.signInWithPassword({ email: submittedEmail, password: submittedPassword })
      : await supabase.auth.signUp({
          email: submittedEmail,
          password: submittedPassword,
          options: {
            data: { full_name: submittedFullName },
            emailRedirectTo: window.location.origin,
          },
        });

    if (result.error) {
      setMessageTone("error");
      setMessage(result.error.message);
    } else if (
      mode === "signup"
      && result.data.user
      && Array.isArray(result.data.user.identities)
      && result.data.user.identities.length === 0
    ) {
      setMessageTone("info");
      setMessage("Este e-mail já possui uma conta. Entre com Google ou use “Esqueci minha senha” para criar uma senha.");
    } else if (mode === "signup" && !result.data.session) {
      setPendingEmail(submittedEmail);
      setMessageTone("success");
      setMessage("Cadastro criado. Confira seu e-mail para confirmar a conta.");
    }
    setBusy(false);
  }

  async function resendConfirmation() {
    setBusy(true);
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: pendingEmail,
      options: { emailRedirectTo: window.location.origin },
    });
    setMessageTone(error ? "error" : "success");
    setMessage(error ? error.message : "E-mail de confirmação reenviado. Confira também a caixa de spam.");
    setBusy(false);
  }

  async function signInWithGoogle() {
    setBusy(true);
    setMessage("");
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin },
    });
    if (error) {
      setMessageTone("error");
      setMessage(error.message);
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-visual">
        <div className="auth-brand"><BrandMark /><span>Partiu</span></div>
        <div className="auth-visual-copy">
          <p className="eyebrow">CADA VIAGEM, BEM CUIDADA</p>
          <h1>O mundo chama.<br />A gente organiza.</h1>
          <p>Reúna reservas, custos, comprovantes e pessoas em um só roteiro.</p>
        </div>
        <div className="auth-route" aria-hidden="true"><span /><i /><b /></div>
      </section>
      <section className="auth-panel">
        <div className="auth-card">
          <p className="eyebrow">{mode === "login" ? "BEM-VINDO DE VOLTA" : mode === "signup" ? "SUA PRÓXIMA ROTA" : "RECUPERE SEU ACESSO"}</p>
          <h2>{mode === "login" ? "Entre na sua conta" : mode === "signup" ? "Crie sua conta" : "Defina uma nova senha"}</h2>
          <p className="auth-subtitle">
            {mode === "login"
              ? "Seus planos de viagem estão esperando."
              : mode === "signup"
                ? "Comece gratuitamente e convide quem viaja com você."
                : "Enviaremos um link seguro para o seu e-mail."}
          </p>
          {mode !== "forgot" && (
            <>
              <button className="google-button" onClick={signInWithGoogle} disabled={busy}>
                <span className="google-g">G</span> Continuar com Google
              </button>
              <div className="auth-divider"><span>ou use seu e-mail</span></div>
            </>
          )}
          <form onSubmit={submit}>
            {mode === "signup" && <label>Seu nome<input name="fullName" autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} required /></label>}
            <label>E-mail<input name="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
            {mode !== "forgot" && (
              <label>Senha<input name="password" type="password" minLength={6} autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
            )}
            {message && <p className={`auth-message ${messageTone}`}>{message}</p>}
            <button className="primary-button auth-submit" disabled={busy}>
              {busy ? "Só um instante…" : mode === "login" ? "Entrar" : mode === "signup" ? "Criar conta" : "Enviar link de recuperação"}
            </button>
          </form>
          {pendingEmail && mode === "signup" && (
            <button className="auth-link" onClick={resendConfirmation} disabled={busy}>Reenviar e-mail de confirmação</button>
          )}
          {mode === "login" && (
            <>
              <button className="auth-link" onClick={() => { setMode("forgot"); setMessage(""); }}>Esqueci minha senha</button>
              <button className="auth-switch" onClick={() => { setMode("signup"); setMessage(""); setPendingEmail(""); }}>
                Ainda não tem conta? Cadastre-se
              </button>
            </>
          )}
          {mode !== "login" && (
            <button className="auth-switch" onClick={() => { setMode("login"); setMessage(""); setPendingEmail(""); }}>
              Já tem conta? Entrar
            </button>
          )}
        </div>
      </section>
    </main>
  );
}

function PasswordRecoveryScreen({ onComplete }: { onComplete: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") || "");
    const confirmation = String(form.get("passwordConfirmation") || "");

    if (password !== confirmation) {
      setMessage("As senhas não coincidem.");
      setBusy(false);
      return;
    }

    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      setMessage(error.message);
    } else {
      window.history.replaceState({}, document.title, window.location.pathname);
      onComplete();
    }
    setBusy(false);
  }

  return (
    <main className="auth-page">
      <section className="auth-visual">
        <div className="auth-brand"><BrandMark /><span>Partiu</span></div>
        <div className="auth-visual-copy">
          <p className="eyebrow">ACESSO SEGURO</p>
          <h1>Uma nova senha.<br />A mesma próxima rota.</h1>
          <p>Escolha uma senha forte para continuar planejando suas viagens.</p>
        </div>
        <div className="auth-route" aria-hidden="true"><span /><i /><b /></div>
      </section>
      <section className="auth-panel">
        <div className="auth-card">
          <p className="eyebrow">RECUPERE SEU ACESSO</p>
          <h2>Crie uma nova senha</h2>
          <p className="auth-subtitle">Use pelo menos 6 caracteres.</p>
          <form onSubmit={updatePassword}>
            <label>Nova senha<input name="password" type="password" minLength={6} autoComplete="new-password" required /></label>
            <label>Confirme a nova senha<input name="passwordConfirmation" type="password" minLength={6} autoComplete="new-password" required /></label>
            {message && <p className="auth-message error">{message}</p>}
            <button className="primary-button auth-submit" disabled={busy}>
              {busy ? "Salvando…" : "Salvar nova senha"}
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}

function BrandMark() {
  return <div className="brand-mark" aria-hidden="true"><span /></div>;
}

function AvatarStack({ count }: { count: number }) {
  const additionalTravelers = Math.max(0, count - 1);
  return (
    <div className="avatar-stack" aria-label={`${count} ${count === 1 ? "viajante" : "viajantes"}`}>
      <span className="avatar avatar-lucas">EU</span>
      {additionalTravelers > 0 && <span className="avatar avatar-more">+{additionalTravelers}</span>}
    </div>
  );
}

function Sidebar({
  active,
  setActive,
  user,
  signOut,
}: {
  active: View;
  setActive: (view: View) => void;
  user: User;
  signOut: () => void;
}) {
  const displayName = user.user_metadata.full_name || user.email?.split("@")[0] || "Viajante";
  const initials = displayName.split(" ").slice(0, 2).map((part: string) => part[0]).join("").toUpperCase();
  return (
    <aside className="sidebar">
      <button className="brand" onClick={() => setActive("dashboard")} aria-label="Partiu, início">
        <BrandMark /><span>Partiu</span>
      </button>
      <nav aria-label="Navegação principal">
        <p className="nav-label">MENU</p>
        {navItems.map((item) => (
          <button
            key={item.id}
            className={`nav-item ${active === item.id ? "active" : ""}`}
            onClick={() => setActive(item.id)}
          >
            <span className="nav-icon">{item.icon}</span><span>{item.label}</span>
          </button>
        ))}
      </nav>
      <div className="sidebar-promo">
        <span className="promo-icon">↗</span>
        <strong>Um lugar para cada lembrança</strong>
        <p>Organize comprovantes e reservas antes mesmo de sair de casa.</p>
      </div>
      <button className="profile-card" onClick={signOut} title="Sair da conta">
        <span className="avatar avatar-lucas">{initials}</span>
        <span><strong>{displayName}</strong><small>Sair da conta</small></span>
        <span className="profile-more">↗</span>
      </button>
    </aside>
  );
}

function Header({ active, openModal, user }: { active: View; openModal: OpenModal; user: User }) {
  const copy = pageCopy[active];
  const displayName = String(user.user_metadata.full_name || user.email?.split("@")[0] || "Viajante").trim();
  const firstName = displayName.split(/\s+/)[0];
  const formattedToday = new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());
  const dashboardEyebrow = formattedToday.charAt(0).toUpperCase() + formattedToday.slice(1);
  const actionModal: Exclude<Modal, null> = active === "bookings" ? "booking" : active === "invites" ? "invite" : "trip";
  const actionLabel = active === "bookings" ? "Nova reserva" : active === "invites" ? "Convidar" : "Nova viagem";
  return (
    <header className="page-header">
      <div>
        <p className="eyebrow">{active === "dashboard" ? dashboardEyebrow : copy.eyebrow}</p>
        <h1>{active === "dashboard" ? `Olá, ${firstName}. Para onde vamos?` : copy.title}</h1>
        <p className="header-description">{copy.description}</p>
      </div>
      <div className="header-actions">
        <button className="icon-button" aria-label="Pesquisar" title="Em desenvolvimento" disabled>⌕</button>
        <button className="icon-button notification-button" aria-label="Notificações" title="Em desenvolvimento" disabled>♢<span /></button>
        <button className="primary-button" onClick={() => openModal(actionModal)}>
          <span>＋</span>{actionLabel}
        </button>
      </div>
    </header>
  );
}

function Dashboard({
  trips,
  reservations,
  viewTrip,
  openModal,
  previewAttachment,
  downloadAttachment,
}: {
  trips: Trip[];
  reservations: ReservationItem[];
  viewTrip: (tripId: string) => void;
  openModal: OpenModal;
  previewAttachment: (attachment: BookingAttachment) => Promise<void>;
  downloadAttachment: (attachment: BookingAttachment) => Promise<void>;
}) {
  const [renderedAt] = useState(() => Date.now());
  if (!trips.length) {
    return (
      <section className="empty-dashboard">
        <div className="empty-route" aria-hidden="true"><span /><i /><b /></div>
        <p className="eyebrow">A PRIMEIRA PARADA</p>
        <h2>Sua próxima história<br />começa por aqui.</h2>
        <p>Crie uma viagem para acompanhar datas, reservas, custos, milhas e comprovantes.</p>
        <button className="primary-button" onClick={() => openModal("trip")}><span>＋</span> Criar primeira viagem</button>
      </section>
    );
  }

  const nextTrip = trips[0];
  const tripReservations = reservations.filter((reservation) => reservation.tripId === nextTrip.id);
  const totalCents = tripReservations.reduce((sum, reservation) => sum + reservation.valueCents, 0);
  const paidCents = tripReservations.filter((reservation) => reservation.statusKey === "paid").reduce((sum, reservation) => sum + reservation.valueCents, 0);
  const pendingCents = Math.max(0, totalCents - paidCents);
  const milesUsed = tripReservations.reduce((sum, reservation) => sum + reservation.milesAmount, 0);
  const paidPercent = totalCents ? Math.round((paidCents / totalCents) * 100) : 0;
  const duration = Math.max(1, Math.round((new Date(nextTrip.endsOn).getTime() - new Date(nextTrip.startsOn).getTime()) / 86400000) + 1);
  const daysToGo = Math.max(0, Math.ceil((new Date(nextTrip.startsOn).getTime() - renderedAt) / 86400000));
  const categories = Object.entries(
    tripReservations.reduce<Record<string, number>>((totals, reservation) => {
      totals[reservation.category] = (totals[reservation.category] || 0) + reservation.valueCents;
      return totals;
    }, {}),
  )
    .map(([category, valueCents]) => ({
      label: categoryMeta[category]?.label || "Outros",
      color: categoryMeta[category]?.color || "#c9c3b8",
      value: valueCents / 100,
      percent: totalCents ? Math.round((valueCents / totalCents) * 100) : 0,
    }))
    .sort((a, b) => b.value - a.value);
  const nextDeadline = tripReservations
    .filter((reservation) => reservation.cancelAt && new Date(reservation.cancelAt) >= new Date())
    .sort((a, b) => String(a.cancelAt).localeCompare(String(b.cancelAt)))[0];

  return (
    <div className="dashboard-grid">
      <section className="main-column">
        <article className="next-trip-card">
          <div className="trip-art" aria-hidden="true">
            <div className="sun" /><div className="hill hill-back" /><div className="hill hill-front" />
            <div className="route-line" /><div className="route-dot dot-one" /><div className="route-dot dot-two" />
          </div>
          <div className="trip-content">
            <div className="trip-topline"><span className="soft-pill">PRÓXIMA VIAGEM</span><button aria-label="Mais opções" title="Em desenvolvimento" disabled>•••</button></div>
            <p className="trip-location">{nextTrip.destination.toUpperCase()}</p>
            <h2>{nextTrip.title}</h2>
            <div className="trip-meta-row">
              <div><span className="meta-icon">◇</span><span><small>Quando</small><strong>{nextTrip.dates}</strong></span></div>
              <div><span className="meta-icon">◷</span><span><small>Duração</small><strong>{duration} dias</strong></span></div>
              <div><span className="avatar avatar-lucas">EU</span><span><small>Viajantes</small><strong>{nextTrip.travelerCount === 1 ? "Somente você" : `${nextTrip.travelerCount} viajantes`}</strong></span></div>
            </div>
            <div className="trip-card-footer">
              <span><strong>{daysToGo}</strong> dias para embarcar</span>
              <button onClick={() => viewTrip(nextTrip.id)}>Ver detalhes <span>→</span></button>
            </div>
          </div>
        </article>

        <section className="section-block">
          <div className="section-title-row">
            <div><p className="eyebrow">ORÇAMENTO DA VIAGEM</p><h2>Custos sob controle</h2></div>
            <button className="text-button" onClick={() => viewTrip(nextTrip.id)}>Ver todos <span>→</span></button>
          </div>
          <div className="metric-grid">
            <article className="metric-card featured">
              <div className="metric-icon">R$</div><p>Total previsto</p><strong>{money.format(totalCents / 100)}</strong>
              <div className="metric-progress"><span style={{ width: `${paidPercent}%` }} /></div><small><b>{paidPercent}%</b> já foi pago</small>
            </article>
            <article className="metric-card">
              <div className="metric-icon paid">✓</div><p>Total pago</p><strong>{money.format(paidCents / 100)}</strong>
              <small className="positive">{tripReservations.filter((item) => item.statusKey === "paid").length} itens quitados</small>
            </article>
            <article className="metric-card">
              <div className="metric-icon pending">◷</div><p>A pagar</p><strong>{money.format(pendingCents / 100)}</strong><small>{tripReservations.filter((item) => item.statusKey !== "paid").length} itens pendentes</small>
            </article>
            <article className="metric-card miles">
              <div className="metric-icon">✦</div><p>Milhas utilizadas</p><strong>{milesUsed.toLocaleString("pt-BR")}</strong><small>valor equivalente incluído no total</small>
            </article>
          </div>
        </section>

        <section className="section-block">
          <div className="section-title-row compact">
            <div><p className="eyebrow">PRÓXIMOS PASSOS</p><h2>Reservas recentes</h2></div>
            <button className="text-button" onClick={() => viewTrip(nextTrip.id)}>Todas as reservas <span>→</span></button>
          </div>
          <div className="reservation-list">
            {tripReservations.slice(0, 3).map((reservation) => (
              <ReservationRow
                key={reservation.id}
                reservation={reservation}
                onEdit={() => openModal("booking", reservation.tripId, reservation.id)}
                onPreviewAttachment={previewAttachment}
                onDownloadAttachment={downloadAttachment}
              />
            ))}
            {!tripReservations.length && <p className="empty-inline">Nenhuma reserva cadastrada nesta viagem.</p>}
          </div>
          <button className="add-inline-button" onClick={() => openModal("booking", nextTrip.id)}><span>＋</span> Adicionar reserva ou despesa</button>
        </section>
      </section>

      <aside className="right-column">
        <article className="cost-card">
          <div className="section-title-row compact">
            <div><p className="eyebrow">POR CATEGORIA</p><h3>Onde vamos gastar</h3></div><button aria-label="Mais opções" title="Em desenvolvimento" disabled>•••</button>
          </div>
          <div className="donut-wrap"><div className="donut-chart"><div><small>TOTAL</small><strong>{money.format(totalCents / 100)}</strong></div></div></div>
          <div className="category-list">
            {categories.map((category) => (
              <div className="category-row" key={category.label}>
                <div className="category-heading">
                  <span><i style={{ background: category.color }} />{category.label}</span><strong>{money.format(category.value)}</strong>
                </div>
                <div className="bar-track"><span style={{ width: `${category.percent}%`, background: category.color }} /></div>
              </div>
            ))}
          </div>
        </article>
        <article className="collab-card">
          <div className="collab-decoration">✦</div><span className="mini-tag">PLANEJAMENTO COMPARTILHADO</span>
          <h3>Todo mundo<br />na mesma rota.</h3>
          <p>Convide quem viaja com você e escolha quem pode editar o planejamento.</p>
          <div className="collab-footer"><AvatarStack count={nextTrip.travelerCount} /><button onClick={() => openModal("invite", nextTrip.id)}>Convidar <span>＋</span></button></div>
        </article>
        {nextDeadline && (
          <article className="deadline-card">
            <span className="deadline-icon">!</span>
            <div><strong>Prazo de cancelamento</strong><p>{nextDeadline.title}: <b>{nextDeadline.cancel}</b>.</p></div>
            <button onClick={() => viewTrip(nextTrip.id)}>→</button>
          </article>
        )}
      </aside>
    </div>
  );
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;
}

function AttachmentThumbnail({ attachment }: { attachment: BookingAttachment }) {
  const [thumbnailUrl, setThumbnailUrl] = useState("");
  const isImage = attachment.contentType.startsWith("image/");

  useEffect(() => {
    if (!isImage) return;
    let active = true;
    void supabase.storage
      .from("booking-attachments")
      .createSignedUrl(attachment.storagePath, 300)
      .then(({ data }) => {
        if (active && data?.signedUrl) setThumbnailUrl(data.signedUrl);
      });
    return () => {
      active = false;
    };
  }, [attachment.storagePath, isImage]);

  return (
    <span
      className={`attachment-thumbnail ${isImage ? "image" : "pdf"}`}
      style={thumbnailUrl ? { backgroundImage: `url("${thumbnailUrl}")` } : undefined}
      aria-hidden="true"
    >
      {!thumbnailUrl && (isImage ? "IMG" : "PDF")}
    </span>
  );
}

function AttachmentCard({
  attachment,
  previewAttachment,
  downloadAttachment,
  removeAction,
}: {
  attachment: BookingAttachment;
  previewAttachment: (attachment: BookingAttachment) => Promise<void>;
  downloadAttachment: (attachment: BookingAttachment) => Promise<void>;
  removeAction?: ReactNode;
}) {
  return (
    <article className="attachment-card">
      <AttachmentThumbnail attachment={attachment} />
      <div className="attachment-copy">
        <strong title={attachment.fileName}>{attachment.fileName}</strong>
        <small>{formatFileSize(attachment.sizeBytes)} · {attachment.contentType === "application/pdf" ? "PDF" : "Imagem"}</small>
      </div>
      <div className="attachment-actions">
        <button
          type="button"
          aria-label={`Visualizar ${attachment.fileName}`}
          onClick={() => void previewAttachment(attachment)}
        >
          Visualizar
        </button>
        <button
          type="button"
          aria-label={`Baixar ${attachment.fileName}`}
          onClick={() => void downloadAttachment(attachment)}
        >
          Baixar
        </button>
        {removeAction}
      </div>
    </article>
  );
}

function AttachmentPreviewDialog({
  attachment,
  signedUrl,
  close,
  download,
}: {
  attachment: BookingAttachment;
  signedUrl: string;
  close: () => void;
  download: (attachment: BookingAttachment) => Promise<void>;
}) {
  const isImage = attachment.contentType.startsWith("image/");
  return (
    <div className="attachment-preview-backdrop" role="presentation">
      <section className="attachment-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="attachment-preview-title">
        <header>
          <div>
            <small>COMPROVANTE</small>
            <h2 id="attachment-preview-title">{attachment.fileName}</h2>
          </div>
          <button type="button" onClick={close} aria-label="Fechar comprovante">×</button>
        </header>
        <div className={`attachment-preview-content ${isImage ? "image" : "pdf"}`}>
          {isImage
            ? <div style={{ backgroundImage: `url("${signedUrl}")` }} role="img" aria-label={`Pré-visualização de ${attachment.fileName}`} />
            : <iframe src={signedUrl} title={`Pré-visualização de ${attachment.fileName}`} />}
        </div>
        <footer>
          <span>{formatFileSize(attachment.sizeBytes)}</span>
          <button type="button" className="primary-button" onClick={() => void download(attachment)}>Baixar arquivo</button>
        </footer>
      </section>
    </div>
  );
}

function ReservationRow({
  reservation,
  onEdit,
  onPreviewAttachment,
  onDownloadAttachment,
}: {
  reservation: ReservationItem;
  onEdit: () => void;
  onPreviewAttachment: (attachment: BookingAttachment) => Promise<void>;
  onDownloadAttachment: (attachment: BookingAttachment) => Promise<void>;
}) {
  return (
    <article className="reservation-row">
      <span className={`reservation-icon ${reservation.tone}`}>{reservation.icon}</span>
      <div className="reservation-main">
        <span className="reservation-kind">{reservation.kind}</span><strong>{reservation.title}</strong><small>{reservation.detail}</small>
        {reservation.attachments.length > 0 && (
          <div className="reservation-attachments" aria-label={`Comprovantes de ${reservation.title}`}>
            {reservation.attachments.map((attachment) => (
              <AttachmentCard
                key={attachment.id}
                attachment={attachment}
                previewAttachment={onPreviewAttachment}
                downloadAttachment={onDownloadAttachment}
              />
            ))}
          </div>
        )}
      </div>
      <div className="reservation-cancel"><small>Cancelamento</small><span>{reservation.cancel}</span></div>
      <div className="reservation-value">
        <strong>{reservation.value}</strong>
        {reservation.paymentDetail && <small>{reservation.paymentDetail}</small>}
        <span className="status-pill">{reservation.status}</span>
      </div>
      {reservation.canEdit
        ? <button className="row-menu" aria-label={`Editar ${reservation.title}`} onClick={onEdit}>Editar</button>
        : <span className="row-menu-placeholder" aria-hidden="true" />}
    </article>
  );
}

function TripsView({ trips, openModal, viewTrip }: { trips: Trip[]; openModal: OpenModal; viewTrip: (tripId: string) => void }) {
  return (
    <section className="content-view">
      <div className="filter-row">
        <div className="segmented">
          <button className="selected" aria-current="page" disabled>Próximas <span>{trips.length}</span></button><button title="Em desenvolvimento" disabled>Concluídas</button><button title="Em desenvolvimento" disabled>Compartilhadas</button>
        </div>
        <button className="secondary-button" title="Em desenvolvimento" disabled>⇅ Ordenar</button>
      </div>
      <div className="trip-list-grid">
        {trips.map((trip, index) => (
          <article className={`trip-list-card ${trip.accent}`} key={trip.id}>
            <div className="trip-list-visual">
              <div className="abstract-sun" /><div className="abstract-land one" /><div className="abstract-land two" />
              <span className="trip-number">0{index + 1}</span>
            </div>
            <div className="trip-list-content">
              <div className="trip-list-top">
                <span className={`status-pill ${trip.status === "Planejando" ? "planning" : ""}`}>{trip.status}</span>
                <button aria-label={`Opções de ${trip.title}`} title="Em desenvolvimento" disabled>•••</button>
              </div>
              <p>{trip.destination}</p>
              <h2><button className="trip-title-button" onClick={() => viewTrip(trip.id)}>{trip.title}</button></h2>
              <div className="trip-list-details"><span>◇ {trip.dates}</span><span>R$ {trip.total.toLocaleString("pt-BR")}</span></div>
              <div className="trip-list-footer">
                {trip.travelerCount > 1 ? <AvatarStack count={trip.travelerCount} /> : <span className="solo-label">Somente você</span>}
                <button onClick={() => viewTrip(trip.id)}>Ver reservas <span>→</span></button>
              </div>
            </div>
          </article>
        ))}
        <button className="new-trip-card" onClick={() => openModal("trip")}>
          <span>＋</span><strong>Planejar nova viagem</strong><small>O próximo destino começa aqui</small>
        </button>
      </div>
    </section>
  );
}

function BookingsView({
  openModal,
  reservations,
  trips,
  selectedTripId,
  setSelectedTripId,
  previewAttachment,
  downloadAttachment,
}: {
  openModal: OpenModal;
  reservations: ReservationItem[];
  trips: Trip[];
  selectedTripId: string;
  setSelectedTripId: (tripId: string) => void;
  previewAttachment: (attachment: BookingAttachment) => Promise<void>;
  downloadAttachment: (attachment: BookingAttachment) => Promise<void>;
}) {
  const [filter, setFilter] = useState("Todas");
  const [sort, setSort] = useState<ReservationSort>("date_asc");
  const filters = ["Todas", "Voos", "Hospedagens", "Transportes", "Outros"];
  const tripReservations = useMemo(
    () => selectedTripId ? reservations.filter((reservation) => reservation.tripId === selectedTripId) : reservations,
    [reservations, selectedTripId],
  );
  const shown = useMemo(() => {
    const map: Record<string, string[]> = {
      Voos: ["flight"],
      Hospedagens: ["lodging"],
      Transportes: ["car_rental", "transport", "fuel", "toll", "parking"],
      Outros: ["insurance", "food", "activity", "connectivity", "baggage", "visa", "other"],
    };
    const filtered = filter === "Todas"
      ? tripReservations
      : tripReservations.filter((item) => map[filter]?.includes(item.category));
    return sortReservations(filtered, sort);
  }, [filter, sort, tripReservations]);
  const total = tripReservations.reduce((sum, reservation) => sum + reservation.valueCents, 0);
  const paid = tripReservations.filter((reservation) => reservation.statusKey === "paid").length;
  const nextDeadline = tripReservations
    .filter((reservation) => reservation.cancelAt && new Date(reservation.cancelAt) >= new Date())
    .sort((a, b) => String(a.cancelAt).localeCompare(String(b.cancelAt)))[0];
  return (
    <section className="content-view">
      <div className="booking-trip-filter">
        <label>
          <span>VIAGEM</span>
          <select aria-label="Filtrar por viagem" value={selectedTripId} onChange={(event) => setSelectedTripId(event.target.value)}>
            <option value="">Todas as viagens</option>
            {trips.map((trip) => <option key={trip.id} value={trip.id}>{trip.title}</option>)}
          </select>
        </label>
        {selectedTripId && <button className="text-button" onClick={() => setSelectedTripId("")}>Ver todas</button>}
      </div>
      <div className="booking-summary">
        <div><small>{tripReservations.length} reservas</small><strong>{money.format(total / 100)}</strong><span>valor mapeado</span></div>
        <div><small>Pagamentos</small><strong>{paid} de {tripReservations.length}</strong><span>itens quitados</span></div>
        <div className="alert-summary"><small>Próximo prazo</small><strong>{nextDeadline?.cancel || "Sem prazo"}</strong><span>cancelamento gratuito</span></div>
      </div>
      <div className="filter-row">
        <div className="segmented booking-filters">
          {filters.map((item) => <button key={item} className={filter === item ? "selected" : ""} onClick={() => setFilter(item)}>{item}</button>)}
        </div>
        <div className="booking-view-options">
          <label className="booking-sort-control">
            <span>ORDENAR POR</span>
            <select
              aria-label="Ordenar reservas"
              value={sort}
              onChange={(event) => setSort(event.target.value as ReservationSort)}
            >
              <option value="date_asc">Data — cronológica</option>
              <option value="date_desc">Data — inversa</option>
              <option value="type">Tipo</option>
              <option value="value_desc">Maior valor</option>
              <option value="value_asc">Menor valor</option>
            </select>
          </label>
          <button className="secondary-button" title="Em desenvolvimento" disabled>⌕ Buscar reserva</button>
        </div>
      </div>
      <div className="booking-table-card">
        <div className="booking-table-heading"><span>RESERVA</span><span>CANCELAMENTO</span><span>VALOR E STATUS</span><span /></div>
        {shown.map((reservation) => (
          <ReservationRow
            key={reservation.id}
            reservation={reservation}
            onEdit={() => openModal("booking", reservation.tripId, reservation.id)}
            onPreviewAttachment={previewAttachment}
            onDownloadAttachment={downloadAttachment}
          />
        ))}
        {!shown.length && <p className="empty-inline">Nenhuma reserva encontrada.</p>}
        <button className="add-inline-button" onClick={() => openModal("booking", selectedTripId || undefined)}><span>＋</span> Nova reserva ou despesa</button>
      </div>
    </section>
  );
}

function InvitesView({
  openModal,
  invitations,
  respond,
}: {
  openModal: OpenModal;
  invitations: InvitationItem[];
  respond: (id: string, response: "accepted" | "declined") => Promise<void>;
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
          <button className="primary-button small" onClick={() => openModal("invite")}>＋ Convidar</button>
        </div>
        {sent.map((invitation) => (
          <article className="sent-invite-row" key={invitation.id}>
            <span className="avatar avatar-ana">{invitation.email.slice(0, 2).toUpperCase()}</span>
            <div><strong>{invitation.email}</strong><small>{invitation.tripTitle}</small></div>
            <span className={`permission-pill ${invitation.role === "viewer" ? "view" : ""}`}>{invitation.role === "editor" ? "Pode editar" : "Somente leitura"}</span>
            <span className={`status-pill ${invitation.status === "pending" ? "pending-status" : ""}`}>{invitation.status === "accepted" ? "Aceito" : invitation.status === "declined" ? "Recusado" : "Pendente"}</span>
            <button title="Em desenvolvimento" disabled>•••</button>
          </article>
        ))}
        {!sent.length && <p className="empty-inline">Você ainda não enviou convites.</p>}
      </div>
    </section>
  );
}

function ModalDialog({
  modal,
  close,
  initialTripId,
  editingBooking,
  draftOwnerId,
  trips,
  addTrip,
  saveBooking,
  sendInvite,
  previewAttachment,
  downloadAttachment,
  removeAttachment,
}: {
  modal: Modal;
  close: () => void;
  initialTripId: string;
  editingBooking: ReservationItem | null;
  draftOwnerId: string;
  trips: Trip[];
  addTrip: (trip: TripDraft) => Promise<void>;
  saveBooking: (booking: BookingDraft, bookingId?: string) => Promise<void>;
  sendInvite: (invite: InviteDraft) => Promise<void>;
  previewAttachment: (attachment: BookingAttachment) => Promise<void>;
  downloadAttachment: (attachment: BookingAttachment) => Promise<void>;
  removeAttachment: (attachment: BookingAttachment) => Promise<void>;
}) {
  const draftKey = modal === "booking"
    ? `booking:${editingBooking ? `edit:${editingBooking.id}` : "new"}`
    : modal || "trip";
  const [formDrafts, setFormDrafts] = useState<FormDrafts>(() => {
    const savedDrafts = readFormDrafts(draftOwnerId);
    const savedDraft = savedDrafts[draftKey] || {};
    const seededDraft = editingBooking && !Object.keys(savedDraft).length
      ? bookingToFormDraft(editingBooking)
      : savedDraft;
    if (!initialTripId || (modal !== "booking" && modal !== "invite")) {
      const restoredDrafts = { ...savedDrafts, [draftKey]: seededDraft };
      persistFormDrafts(draftOwnerId, restoredDrafts);
      return restoredDrafts;
    }
    const restoredDrafts = {
      ...savedDrafts,
      [draftKey]: { ...seededDraft, tripId: initialTripId },
    };
    persistFormDrafts(draftOwnerId, restoredDrafts);
    return restoredDrafts;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedFilePreview, setSelectedFilePreview] = useState("");
  const [fileInputKey, setFileInputKey] = useState(0);
  const [confirmRemoveAttachmentId, setConfirmRemoveAttachmentId] = useState("");
  const [removingAttachmentId, setRemovingAttachmentId] = useState("");
  const currentDraft = formDrafts[draftKey] || {};
  const paymentType = currentDraft.paymentType || "cash";
  const bookingType = currentDraft.category || "lodging";
  const tripStart = modal === "trip" ? currentDraft.start || "" : "";
  const bookingStart = modal === "booking" ? currentDraft.start || "" : "";

  if (!modal) return null;

  function updateDraft(field: string, value: string) {
    setFormDrafts((current) => {
      const next = { ...current, [draftKey]: { ...(current[draftKey] || {}), [field]: value } };
      persistFormDrafts(draftOwnerId, next);
      return next;
    });
  }

  function clearDraft() {
    setFormDrafts((current) => {
      const next = { ...current, [draftKey]: {} };
      persistFormDrafts(draftOwnerId, next);
      return next;
    });
  }

  function closeDialog(discardDraft = false) {
    if (selectedFile && !discardDraft) {
      setError("Salve ou remova o comprovante selecionado antes de fechar.");
      return;
    }
    if (discardDraft) clearDraft();
    setSelectedFile(null);
    setSelectedFilePreview("");
    setBusy(false);
    setError("");
    close();
  }

  function finishDialog() {
    clearDraft();
    setSelectedFile(null);
    setSelectedFilePreview("");
    setBusy(false);
    setError("");
    close();
  }

  function clearSelectedFile() {
    setSelectedFile(null);
    setSelectedFilePreview("");
    setFileInputKey((current) => current + 1);
  }

  function selectAttachmentFile(file: File | null) {
    const fileError = validateAttachmentInput(file);
    if (fileError) {
      setError(fileError);
      clearSelectedFile();
      return;
    }
    setError("");
    setSelectedFile(file);
    setSelectedFilePreview("");
    if (file?.type.startsWith("image/")) {
      const reader = new FileReader();
      reader.onload = () => setSelectedFilePreview(typeof reader.result === "string" ? reader.result : "");
      reader.readAsDataURL(file);
    }
  }

  function selectFile(event: ChangeEvent<HTMLInputElement>) {
    selectAttachmentFile(event.target.files?.[0] || null);
  }

  async function confirmAndRemoveAttachment(attachment: BookingAttachment) {
    if (confirmRemoveAttachmentId !== attachment.id) {
      setConfirmRemoveAttachmentId(attachment.id);
      return;
    }
    setRemovingAttachmentId(attachment.id);
    setError("");
    try {
      await removeAttachment(attachment);
      setConfirmRemoveAttachmentId("");
    } catch (cause) {
      setError(explainAppError(cause, "Não foi possível remover o comprovante."));
    } finally {
      setRemovingAttachmentId("");
    }
  }

  async function submitTrip(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const budgetRaw = String(form.get("budget") || "").trim();
    const trip = {
      title: String(form.get("title") || "").trim(),
      destination: String(form.get("destination") || "").trim(),
      startsOn: String(form.get("start") || ""),
      endsOn: String(form.get("end") || ""),
      budgetCents: parseMoneyToCents(budgetRaw),
    };
    const validationError = validateTripInput({ ...trip, budgetRaw });
    if (validationError) {
      setError(validationError);
      setBusy(false);
      return;
    }
    try {
      await addTrip(trip);
      finishDialog();
    } catch (cause) {
      setError(explainAppError(cause, "Não foi possível criar a viagem."));
    } finally {
      setBusy(false);
    }
  }

  async function submitInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      await sendInvite({
        tripId: String(form.get("tripId")),
        email: String(form.get("email")).trim().toLowerCase(),
        role: String(form.get("permission")) as "viewer" | "editor",
      });
      finishDialog();
    } catch (cause) {
      setError(explainAppError(cause, "Não foi possível enviar o convite."));
    } finally {
      setBusy(false);
    }
  }

  async function submitBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const cashRaw = String(form.get("cashAmount") || "").trim();
    const mileCostRaw = String(form.get("mileCost") || "").trim();
    const feesRaw = String(form.get("fees") || "").trim();
    const milesAmount = paymentType === "miles"
      ? Number(String(form.get("miles") || "").replace(/\D/g, ""))
      : null;
    const cashAmountCents = paymentType === "cash" ? parseMoneyToCents(cashRaw) : null;
    const mileThousandCostCents = paymentType === "miles" ? parseMoneyToCents(mileCostRaw) : null;
    const feesCents = parseMoneyToCents(feesRaw);
    const startsOn = String(form.get("start") || "");
    const endsOn = String(form.get("end") || "");
    const attachment = selectedFile;
    const booking = {
      tripId: String(form.get("tripId") || ""),
      category: String(form.get("category")),
      title: String(form.get("title") || "").trim(),
      startsAt: startsOn ? `${startsOn}T12:00:00` : null,
      endsAt: endsOn ? `${endsOn}T12:00:00` : null,
      paymentKind: paymentType as "cash" | "miles",
      cashAmountCents,
      milesAmount,
      mileThousandCostCents,
      feesCents: feesCents || 0,
      status: String(form.get("status")),
      freeCancellationUntil: form.get("cancelUntil") ? `${String(form.get("cancelUntil"))}T23:59:59` : null,
      file: attachment,
    };
    const validationError = validateBookingInput({
      tripId: booking.tripId,
      title: booking.title,
      startsOn,
      endsOn,
      paymentKind: booking.paymentKind,
      cashRaw,
      cashAmountCents,
      milesAmount,
      mileCostRaw,
      mileThousandCostCents,
      feesRaw,
      feesCents,
      attachment,
    });
    if (validationError) {
      setError(validationError);
      setBusy(false);
      return;
    }
    try {
      await saveBooking(booking, editingBooking?.id);
      finishDialog();
    } catch (cause) {
      setError(explainAppError(cause, "Não foi possível salvar a reserva."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div className="modal-header">
          <div>
            <p className="eyebrow">{modal === "trip" ? "UM NOVO DESTINO" : modal === "booking" ? "ORGANIZE SUA VIAGEM" : "VIAJAR JUNTO"}</p>
            <h2 id="modal-title">{modal === "trip" ? "Criar nova viagem" : modal === "booking" ? editingBooking ? "Editar reserva" : "Adicionar reserva" : "Convidar viajante"}</h2>
          </div>
          <button className="modal-close" onClick={() => closeDialog()} aria-label="Fechar">×</button>
        </div>
        {modal === "trip" && (
          <form onSubmit={submitTrip} noValidate>
            <label>Nome da viagem<input name="title" placeholder="Ex.: Verão em Floripa" minLength={2} maxLength={120} value={currentDraft.title || ""} onChange={(event) => updateDraft("title", event.target.value)} required /></label>
            <label>Destino<input name="destination" placeholder="Cidade ou região" minLength={2} value={currentDraft.destination || ""} onChange={(event) => updateDraft("destination", event.target.value)} required /></label>
            <div className="form-grid"><label>Data de saída<input type="date" name="start" value={currentDraft.start || ""} onChange={(event) => updateDraft("start", event.target.value)} required /></label><label>Data de chegada<input type="date" name="end" min={tripStart || undefined} value={currentDraft.end || ""} onChange={(event) => updateDraft("end", event.target.value)} required /></label></div>
            <label>Orçamento inicial (opcional)<div className="input-prefix"><span>R$</span><input name="budget" inputMode="decimal" placeholder="0,00" value={currentDraft.budget || ""} onChange={(event) => updateDraft("budget", event.target.value)} /></div></label>
            {error && <p className="form-error">{error}</p>}
            <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => closeDialog(true)}>Cancelar</button><button className="primary-button" disabled={busy}>{busy ? "Criando…" : "Criar viagem"}</button></div>
          </form>
        )}
        {modal === "invite" && (
          <form onSubmit={submitInvite}>
            <label>Viagem<select name="tripId" required value={currentDraft.tripId || ""} onChange={(event) => updateDraft("tripId", event.target.value)}><option value="" disabled>Selecione a viagem</option>{trips.map((trip) => <option key={trip.id} value={trip.id}>{trip.title}</option>)}</select></label>
            <label>E-mail do usuário<input name="email" type="email" placeholder="viajante@email.com" value={currentDraft.email || ""} onChange={(event) => updateDraft("email", event.target.value)} required /></label>
            <fieldset>
              <legend>Permissão na viagem</legend>
              <label className="radio-card"><input type="radio" name="permission" value="viewer" checked={(currentDraft.permission || "viewer") === "viewer"} onChange={(event) => updateDraft("permission", event.target.value)} /><span><strong>Pode visualizar</strong><small>Acompanha o roteiro, reservas e custos.</small></span></label>
              <label className="radio-card"><input type="radio" name="permission" value="editor" checked={currentDraft.permission === "editor"} onChange={(event) => updateDraft("permission", event.target.value)} /><span><strong>Pode editar</strong><small>Também cadastra e altera a viagem.</small></span></label>
            </fieldset>
            <p className="form-note">O acesso só será liberado depois que o usuário aceitar o convite.</p>
            {error && <p className="form-error">{error}</p>}
            <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => closeDialog(true)}>Cancelar</button><button className="primary-button" disabled={busy || !trips.length}>{busy ? "Enviando…" : "Enviar convite"}</button></div>
          </form>
        )}
        {modal === "booking" && (
          <form onSubmit={submitBooking} noValidate>
            <label>Viagem<select name={editingBooking ? undefined : "tripId"} required value={currentDraft.tripId || ""} disabled={Boolean(editingBooking)} onChange={(event) => updateDraft("tripId", event.target.value)}><option value="" disabled>Selecione a viagem</option>{trips.map((trip) => <option key={trip.id} value={trip.id}>{trip.title}</option>)}</select></label>
            {editingBooking && <input type="hidden" name="tripId" value={currentDraft.tripId || ""} />}
            <label>Tipo de reserva
              <select name="category" value={bookingType} onChange={(event) => updateDraft("category", event.target.value)}>
                <option value="lodging">Hospedagem</option><option value="flight">Voo</option><option value="car_rental">Aluguel de carro</option><option value="insurance">Seguro viagem</option><option value="fuel">Combustível</option><option value="activity">Passeio</option><option value="other">Outro</option>
              </select>
            </label>
            <label>Descrição<input name="title" minLength={2} maxLength={160} placeholder={bookingType === "flight" ? "Companhia e trecho" : "Nome do fornecedor ou reserva"} value={currentDraft.title || ""} onChange={(event) => updateDraft("title", event.target.value)} required /></label>
            <div className="form-grid"><label>Início<input name="start" type="date" value={currentDraft.start || ""} onChange={(event) => updateDraft("start", event.target.value)} required /></label><label>Fim<input name="end" type="date" min={bookingStart || undefined} value={currentDraft.end || ""} onChange={(event) => updateDraft("end", event.target.value)} /></label></div>
            <fieldset className="payment-toggle">
              <legend>Forma de pagamento</legend>
              <button type="button" className={paymentType === "cash" ? "selected" : ""} onClick={() => updateDraft("paymentType", "cash")}>Em reais</button>
              <button type="button" className={paymentType === "miles" ? "selected" : ""} onClick={() => updateDraft("paymentType", "miles")}>Com milhas</button>
            </fieldset>
            {paymentType === "cash" ? (
              <label>Valor<div className="input-prefix"><span>R$</span><input name="cashAmount" inputMode="decimal" placeholder="0,00" value={currentDraft.cashAmount || ""} onChange={(event) => updateDraft("cashAmount", event.target.value)} required /></div></label>
            ) : (
              <div className="form-grid three">
                <label>Milhas<input name="miles" inputMode="numeric" placeholder="42.000" value={currentDraft.miles || ""} onChange={(event) => updateDraft("miles", event.target.value)} required /></label>
                <label>Custo do milheiro<div className="input-prefix"><span>R$</span><input name="mileCost" inputMode="decimal" placeholder="28,00" value={currentDraft.mileCost || ""} onChange={(event) => updateDraft("mileCost", event.target.value)} required /></div></label>
                <label>Taxas<div className="input-prefix"><span>R$</span><input name="fees" inputMode="decimal" placeholder="0,00" value={currentDraft.fees || ""} onChange={(event) => updateDraft("fees", event.target.value)} /></div></label>
              </div>
            )}
            {paymentType === "miles" && currentDraft.miles && currentDraft.mileCost && (
              <div className="cost-preview">
                <small>VALOR EQUIVALENTE</small>
                <strong>{moneyWithCents.format(calculateMilesTotalCents(
                  Number(currentDraft.miles.replace(/\D/g, "")),
                  parseMoneyToCents(currentDraft.mileCost),
                  parseMoneyToCents(currentDraft.fees) || 0,
                ) / 100)}</strong>
                <span>{currentDraft.miles} milhas × {moneyWithCents.format((parseMoneyToCents(currentDraft.mileCost) || 0) / 100)}/milheiro{currentDraft.fees ? ` + ${moneyWithCents.format((parseMoneyToCents(currentDraft.fees) || 0) / 100)} em taxas` : ""}</span>
              </div>
            )}
            <div className="form-grid">
              <label>Estado<select name="status" value={currentDraft.status || "planned"} onChange={(event) => updateDraft("status", event.target.value)}><option value="planned">Previsto</option><option value="reserved">Reservado</option><option value="paid">Pago</option><option value="cancelled">Cancelado</option></select></label>
              <label>Cancelamento grátis até<input name="cancelUntil" type="date" value={currentDraft.cancelUntil || ""} onChange={(event) => updateDraft("cancelUntil", event.target.value)} /></label>
            </div>
            {editingBooking && editingBooking.attachments.length > 0 && (
              <section className="existing-attachments" aria-label="Comprovantes salvos">
                <div className="attachment-section-heading">
                  <span>COMPROVANTES SALVOS</span>
                  <small>{editingBooking.attachments.length} {editingBooking.attachments.length === 1 ? "arquivo" : "arquivos"}</small>
                </div>
                {editingBooking.attachments.map((attachment) => (
                  <AttachmentCard
                    key={attachment.id}
                    attachment={attachment}
                    previewAttachment={previewAttachment}
                    downloadAttachment={downloadAttachment}
                    removeAction={
                      <button
                        type="button"
                        className={confirmRemoveAttachmentId === attachment.id ? "confirm-remove" : "remove-attachment"}
                        disabled={Boolean(removingAttachmentId)}
                        onClick={() => void confirmAndRemoveAttachment(attachment)}
                      >
                        {removingAttachmentId === attachment.id
                          ? "Removendo…"
                          : confirmRemoveAttachmentId === attachment.id
                            ? "Confirmar remoção"
                            : "Remover"}
                      </button>
                    }
                  />
                ))}
                {confirmRemoveAttachmentId && (
                  <button type="button" className="keep-attachment" onClick={() => setConfirmRemoveAttachmentId("")}>Manter arquivo</button>
                )}
              </section>
            )}
            <div className="attachment-picker">
              <label className="file-field">
                <span className="upload-icon">⇧</span>
                <span>
                  <strong>{selectedFile ? "Trocar comprovante" : "Selecionar comprovante"}</strong>
                  <small>PDF, JPG ou PNG · até 10 MB</small>
                </span>
                <input
                  key={fileInputKey}
                  name="attachment"
                  type="file"
                  accept=".pdf,image/png,image/jpeg"
                  onChange={selectFile}
                />
              </label>
              {selectedFile && (
                <article className="selected-file" aria-live="polite">
                  <span
                    className={`attachment-thumbnail ${selectedFile.type.startsWith("image/") ? "image" : "pdf"}`}
                    style={selectedFilePreview ? { backgroundImage: `url("${selectedFilePreview}")` } : undefined}
                    aria-hidden="true"
                  >
                    {!selectedFilePreview && (selectedFile.type === "application/pdf" ? "PDF" : "IMG")}
                  </span>
                  <div>
                    <strong>{selectedFile.name}</strong>
                    <small>{formatFileSize(selectedFile.size)} · Pronto para enviar ao salvar</small>
                  </div>
                  <button type="button" onClick={clearSelectedFile}>Remover seleção</button>
                </article>
              )}
            </div>
            {error && <p className="form-error">{error}</p>}
            <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => closeDialog(true)}>Cancelar</button><button className="primary-button" disabled={busy || !trips.length}>{busy ? selectedFile ? "Enviando comprovante…" : "Salvando…" : editingBooking ? "Salvar alterações" : "Salvar reserva"}</button></div>
          </form>
        )}
      </section>
    </div>
  );
}

export default function Home() {
  const [active, setActive] = useState<View>("dashboard");
  const [modal, setModal] = useState<Modal>(null);
  const [modalTripId, setModalTripId] = useState("");
  const [modalBookingId, setModalBookingId] = useState("");
  const [selectedTripId, setSelectedTripId] = useState("");
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [isRecoveringPassword, setIsRecoveringPassword] = useState(false);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [reservationItems, setReservationItems] = useState<ReservationItem[]>([]);
  const [invitations, setInvitations] = useState<InvitationItem[]>([]);
  const [notice, setNotice] = useState("");
  const [attachmentPreview, setAttachmentPreview] = useState<{ attachment: BookingAttachment; signedUrl: string } | null>(null);

  const loadTrips = useCallback(async (currentUserId: string) => {
    const { data, error } = await supabase
      .from("trips")
      .select("id,owner_id,title,destination,starts_on,ends_on,status,trip_members(user_id,role),bookings(id,category,title,starts_at,ends_at,status,payment_kind,cash_amount_cents,miles_amount,mile_thousand_cost_cents,fees_cents,free_cancellation_until,updated_at,booking_attachments(id,storage_path,file_name,content_type,size_bytes,created_at))")
      .order("starts_on", { ascending: true });

    if (error) {
      setNotice(error.message);
      return;
    }

    const accents = ["forest", "sunset", "ocean", "sage"];
    const statusLabels: Record<string, string> = {
      planned: "Previsto",
      reserved: "Reservado",
      paid: "Pago",
      cancelled: "Cancelado",
    };
    const categoryIcons: Record<string, { icon: string; tone: string }> = {
      flight: { icon: "⌁", tone: "coral" },
      lodging: { icon: "⌂", tone: "green" },
      car_rental: { icon: "▱", tone: "blue" },
      insurance: { icon: "✚", tone: "gold" },
      fuel: { icon: "◈", tone: "gold" },
    };
    setReservationItems((data || []).flatMap((trip) => (trip.bookings || []).map((booking) => {
      const valueCents = booking.payment_kind === "miles"
        ? calculateMilesTotalCents(booking.miles_amount, booking.mile_thousand_cost_cents, booking.fees_cents || 0)
        : (booking.cash_amount_cents || 0) + (booking.fees_cents || 0);
      const startsAt = booking.starts_at
        ? new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" }).format(new Date(booking.starts_at)).replace(".", "")
        : "Sem data";
      const cancelAt = booking.free_cancellation_until;
      const cancel = cancelAt
        ? `Grátis até ${new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" }).format(new Date(cancelAt)).replace(".", "")}`
        : "Política não informada";
      const category = categoryMeta[booking.category] || categoryMeta.other;
      const visual = categoryIcons[booking.category] || { icon: "◇", tone: "blue" };
      const membership = trip.trip_members?.find((member) => member.user_id === currentUserId);
      const canEdit = trip.owner_id === currentUserId || membership?.role === "owner" || membership?.role === "editor";
      const milesDetail = `${(booking.miles_amount || 0).toLocaleString("pt-BR")} milhas × ${moneyWithCents.format((booking.mile_thousand_cost_cents || 0) / 100)}/milheiro`;
      return {
        id: booking.id,
        tripId: trip.id,
        icon: visual.icon,
        kind: category.label,
        category: booking.category,
        title: booking.title,
        detail: `${startsAt} · ${trip.title}`,
        value: money.format(valueCents / 100),
        paymentDetail: booking.payment_kind === "miles"
          ? `${milesDetail}${booking.fees_cents ? ` + ${money.format(booking.fees_cents / 100)} em taxas` : ""}`
          : "",
        valueCents,
        startsOn: booking.starts_at?.slice(0, 10) || "",
        endsOn: booking.ends_at?.slice(0, 10) || "",
        paymentKind: booking.payment_kind as "cash" | "miles",
        cashAmountCents: booking.cash_amount_cents,
        milesAmount: booking.miles_amount || 0,
        mileThousandCostCents: booking.mile_thousand_cost_cents,
        feesCents: booking.fees_cents || 0,
        status: statusLabels[booking.status] || booking.status,
        statusKey: booking.status,
        cancel,
        cancelAt,
        updatedAt: booking.updated_at,
        tone: visual.tone,
        canEdit,
        attachments: (booking.booking_attachments || [])
          .map((attachment) => ({
            id: attachment.id,
            storagePath: attachment.storage_path,
            fileName: attachment.file_name,
            contentType: attachment.content_type,
            sizeBytes: attachment.size_bytes,
            createdAt: attachment.created_at,
          }))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      };
    })));
    setTrips((data || []).map((trip, index) => {
      const totalCents = (trip.bookings || []).reduce((sum, booking) => {
        const bookingTotal = booking.payment_kind === "miles"
          ? calculateMilesTotalCents(booking.miles_amount, booking.mile_thousand_cost_cents, booking.fees_cents || 0)
          : (booking.cash_amount_cents || 0) + (booking.fees_cents || 0);
        return sum + bookingTotal;
      }, 0);
      const statusMap: Record<string, Trip["status"]> = {
        completed: "Concluída",
        confirmed: "Confirmada",
        planning: "Planejando",
        draft: "Planejando",
        cancelled: "Concluída",
      };
      return {
        id: trip.id,
        title: trip.title,
        destination: trip.destination,
        dates: formatTripDates(trip.starts_on, trip.ends_on),
        status: statusMap[trip.status] || "Planejando",
        total: Math.round(totalCents / 100),
        accent: accents[index % accents.length],
        startsOn: trip.starts_on,
        endsOn: trip.ends_on,
        travelerCount: Math.max(1, trip.trip_members?.length || 0),
        canEdit: trip.owner_id === currentUserId || trip.trip_members?.some((member) => member.user_id === currentUserId && (member.role === "owner" || member.role === "editor")),
      };
    }));

    const [{ data: invitationData, error: invitationError }, { data: authData }] = await Promise.all([
      supabase
        .from("trip_invitations")
        .select("id,invited_email,role,status,invited_by,invited_user_id,trips(title,destination,starts_on,ends_on)")
        .order("created_at", { ascending: false }),
      supabase.auth.getUser(),
    ]);
    if (invitationError) {
      setNotice(invitationError.message);
    } else {
      setInvitations((invitationData || []).map((invitation) => ({
        id: invitation.id,
        tripTitle: invitation.trips?.title || "Viagem compartilhada",
        destination: invitation.trips?.destination || "Destino a definir",
        dates: invitation.trips ? formatTripDates(invitation.trips.starts_on, invitation.trips.ends_on) : "Datas a definir",
        email: invitation.invited_email,
        role: invitation.role as "viewer" | "editor",
        status: invitation.status,
        direction: invitation.invited_by === authData.user?.id ? "sent" : "received",
      })));
    }
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setIsRecoveringPassword(new URLSearchParams(window.location.search).get("recovery") === "1");
      setSession(data.session);
      if (data.session) void loadTrips(data.session.user.id);
    });
    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === "PASSWORD_RECOVERY") setIsRecoveringPassword(true);
      setSession(nextSession);
      if (nextSession) void loadTrips(nextSession.user.id);
      else {
        setTrips([]);
        setReservationItems([]);
        setInvitations([]);
      }
    });
    return () => data.subscription.unsubscribe();
  }, [loadTrips]);

  async function addTrip(trip: TripDraft) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const { error } = await supabase.from("trips").insert({
      owner_id: session.user.id,
      title: trip.title,
      destination: trip.destination,
      starts_on: trip.startsOn,
      ends_on: trip.endsOn,
      budget_cents: trip.budgetCents,
      status: "planning",
    });
    if (error) throw error;
    await loadTrips(session.user.id);
    setActive("trips");
  }

  async function saveBooking(booking: BookingDraft, bookingId?: string) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const payload = {
      trip_id: booking.tripId,
      category: booking.category,
      title: booking.title,
      starts_at: booking.startsAt,
      ends_at: booking.endsAt,
      status: booking.status,
      payment_kind: booking.paymentKind,
      cash_amount_cents: booking.cashAmountCents,
      miles_amount: booking.milesAmount,
      mile_thousand_cost_cents: booking.mileThousandCostCents,
      fees_cents: booking.feesCents,
      free_cancellation_until: booking.freeCancellationUntil,
    };
    let savedBookingId = bookingId || "";
    if (!bookingId) {
      const creation = await supabase
        .from("bookings")
        .insert({ ...payload, created_by: session.user.id })
        .select("id")
        .single();
      if (creation.error) throw creation.error;
      savedBookingId = creation.data.id;
    }

    let uploadedAttachment: { id: string; storagePath: string } | null = null;
    if (booking.file) {
      const extensionByType: Record<string, string> = {
        "application/pdf": "pdf",
        "image/jpeg": "jpg",
        "image/png": "png",
      };
      const extension = extensionByType[booking.file.type] || "bin";
      const storagePath = `${savedBookingId}/${session.user.id}/${crypto.randomUUID()}.${extension}`;
      const upload = await supabase.storage.from("booking-attachments").upload(storagePath, booking.file, {
        cacheControl: "3600",
        contentType: booking.file.type,
        upsert: false,
      });
      if (upload.error) {
        if (!bookingId) await supabase.from("bookings").delete().eq("id", savedBookingId);
        throw upload.error;
      }
      const attachment = await supabase
        .from("booking_attachments")
        .insert({
          booking_id: savedBookingId,
          uploaded_by: session.user.id,
          storage_path: storagePath,
          file_name: booking.file.name.slice(0, 240),
          content_type: booking.file.type,
          size_bytes: booking.file.size,
        })
        .select("id")
        .single();
      if (attachment.error) {
        await supabase.storage.from("booking-attachments").remove([storagePath]);
        if (!bookingId) await supabase.from("bookings").delete().eq("id", savedBookingId);
        throw attachment.error;
      }
      uploadedAttachment = { id: attachment.data.id, storagePath };
    }

    if (bookingId) {
      const original = reservationItems.find((reservation) => reservation.id === bookingId);
      const update = await supabase
        .from("bookings")
        .update(payload)
        .eq("id", bookingId)
        .eq("updated_at", original?.updatedAt || "")
        .select("id")
        .single();
      if (update.error) {
        if (uploadedAttachment) {
          await supabase.storage.from("booking-attachments").remove([uploadedAttachment.storagePath]);
          await supabase.from("booking_attachments").delete().eq("id", uploadedAttachment.id);
        }
        throw update.error;
      }
    }
    await loadTrips(session.user.id);
    setSelectedTripId(booking.tripId);
    setActive("bookings");
    setNotice(bookingId ? "Alterações da reserva salvas." : "Reserva salva com segurança.");
  }

  async function previewAttachment(attachment: BookingAttachment) {
    const { data, error } = await supabase.storage
      .from("booking-attachments")
      .createSignedUrl(attachment.storagePath, 300);
    if (error) {
      setNotice(explainAppError(error, "Não foi possível abrir o comprovante."));
      return;
    }
    setAttachmentPreview({ attachment, signedUrl: data.signedUrl });
  }

  async function downloadAttachment(attachment: BookingAttachment) {
    const { data, error } = await supabase.storage
      .from("booking-attachments")
      .createSignedUrl(attachment.storagePath, 60, { download: attachment.fileName });
    if (error) {
      setNotice(explainAppError(error, "Não foi possível baixar o comprovante."));
      return;
    }
    const anchor = document.createElement("a");
    anchor.href = data.signedUrl;
    anchor.download = attachment.fileName;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }

  async function removeAttachment(attachment: BookingAttachment) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const storageRemoval = await supabase.storage.from("booking-attachments").remove([attachment.storagePath]);
    if (storageRemoval.error) throw storageRemoval.error;
    const metadataRemoval = await supabase.from("booking_attachments").delete().eq("id", attachment.id);
    if (metadataRemoval.error) throw metadataRemoval.error;
    if (attachmentPreview?.attachment.id === attachment.id) setAttachmentPreview(null);
    await loadTrips(session.user.id);
    setNotice("Comprovante removido.");
  }

  async function sendInvite(invite: InviteDraft) {
    const { error } = await supabase.rpc("invite_user_to_trip", {
      requested_trip_id: invite.tripId,
      requested_email: invite.email,
      requested_role: invite.role,
    });
    if (error) throw error;
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    await loadTrips(session.user.id);
    setActive("invites");
    setNotice("Convite enviado. O acesso será liberado após a aceitação.");
  }

  async function respondToInvitation(id: string, response: "accepted" | "declined") {
    if (response === "accepted") {
      const { error } = await supabase.rpc("accept_trip_invitation", { requested_invitation_id: id });
      if (error) {
        setNotice(error.message);
        return;
      }
    } else {
      const { error } = await supabase
        .from("trip_invitations")
        .update({ status: "declined", responded_at: new Date().toISOString() })
        .eq("id", id);
      if (error) {
        setNotice(error.message);
        return;
      }
    }
    if (!session) {
      setNotice("Sua sessão expirou. Entre novamente.");
      return;
    }
    await loadTrips(session.user.id);
    setNotice(response === "accepted" ? "Convite aceito. Boa viagem!" : "Convite recusado.");
  }

  function openModal(nextModal: Exclude<Modal, null>, tripId?: string, bookingId?: string) {
    setModalTripId(tripId || "");
    setModalBookingId(bookingId || "");
    setModal(nextModal);
  }

  function closeModal() {
    setModal(null);
    setModalTripId("");
    setModalBookingId("");
  }

  function viewTrip(tripId: string) {
    setSelectedTripId(tripId);
    setActive("bookings");
  }

  function navigateFromMenu(view: View) {
    if (view === "bookings") setSelectedTripId("");
    setActive(view);
  }

  if (session === undefined) {
    return <main className="auth-loading"><BrandMark /><span>Preparando sua próxima rota…</span></main>;
  }
  if (session && isRecoveringPassword) {
    return <PasswordRecoveryScreen onComplete={() => setIsRecoveringPassword(false)} />;
  }
  if (!session) return <AuthScreen />;

  return (
    <div className="app-shell">
      <Sidebar active={active} setActive={navigateFromMenu} user={session.user} signOut={() => void supabase.auth.signOut()} />
      <main className="app-main">
        {notice && <button className="notice-toast" onClick={() => setNotice("")}>{notice}<span>×</span></button>}
        <Header active={active} openModal={openModal} user={session.user} />
        {active === "dashboard" && <Dashboard trips={trips} reservations={reservationItems} viewTrip={viewTrip} openModal={openModal} previewAttachment={previewAttachment} downloadAttachment={downloadAttachment} />}
        {active === "trips" && <TripsView trips={trips} openModal={openModal} viewTrip={viewTrip} />}
        {active === "bookings" && <BookingsView openModal={openModal} reservations={reservationItems} trips={trips} selectedTripId={selectedTripId} setSelectedTripId={setSelectedTripId} previewAttachment={previewAttachment} downloadAttachment={downloadAttachment} />}
        {active === "invites" && <InvitesView openModal={openModal} invitations={invitations} respond={respondToInvitation} />}
      </main>
      <nav className="mobile-nav" aria-label="Navegação móvel">
        {navItems.map((item) => (
          <button key={item.id} className={active === item.id ? "active" : ""} onClick={() => navigateFromMenu(item.id)}>
            <span>{item.icon}</span><small>{item.label.split(" ")[0]}</small>
          </button>
        ))}
      </nav>
      <ModalDialog
        key={`${modal || "closed"}:${modalTripId}:${modalBookingId}`}
        modal={modal}
        close={closeModal}
        initialTripId={modalTripId}
        editingBooking={reservationItems.find((reservation) => reservation.id === modalBookingId) || null}
        draftOwnerId={session.user.id}
        trips={trips}
        addTrip={addTrip}
        saveBooking={saveBooking}
        sendInvite={sendInvite}
        previewAttachment={previewAttachment}
        downloadAttachment={downloadAttachment}
        removeAttachment={removeAttachment}
      />
      {attachmentPreview && (
        <AttachmentPreviewDialog
          attachment={attachmentPreview.attachment}
          signedUrl={attachmentPreview.signedUrl}
          close={() => setAttachmentPreview(null)}
          download={downloadAttachment}
        />
      )}
    </div>
  );
}
