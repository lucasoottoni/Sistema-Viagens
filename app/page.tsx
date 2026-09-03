"use client";

import { type ChangeEvent, FormEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import {
  Compass,
  LayoutDashboard,
  Receipt,
  Route,
  ShoppingBag,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { supabase } from "@/lib/supabase";

async function consumeOAuthSessionFromUrl() {
  if (typeof window === "undefined" || !window.location.hash.includes("access_token=")) {
    return null;
  }

  const params = new URLSearchParams(window.location.hash.slice(1));
  const accessToken = params.get("access_token");
  const refreshToken = params.get("refresh_token");

  if (!accessToken || !refreshToken) return null;

  try {
    const { data, error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });

    if (error) throw error;
    return data.session;
  } finally {
    // Never leave OAuth credentials in the address bar/history, even when the
    // callback is expired or malformed.
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${window.location.search}`,
    );
  }
}
import { explainAppError, validateAttachmentInput, validateBookingInput, validateTripInput } from "@/lib/validation";
import { calculateMilesTotalCents, centsToInputValue, parseMoneyToCents } from "@/lib/money";
import { sortReservations, type ReservationSort } from "@/lib/reservation-sort";
import { DateField } from "@/lib/date-field";
import { DateRangeField } from "@/lib/date-range-field";
import { SelectField } from "@/lib/select-field";
import { formatBookingPeriod, toDateOnly, todayDateOnly } from "@/lib/dates";
import { ItineraryDialog, ItineraryView, type ItineraryDialogState } from "@/app/itinerary";
import {
  compareItineraryItems,
  compareItineraryStops,
  type ItineraryItem,
  type ItineraryItemDraft,
  type ItineraryStop,
  type ItineraryStopDraft,
} from "@/lib/itinerary";
import { ShoppingDialog, ShoppingView, type ShoppingDialogState } from "@/app/shopping";
import { useDialogFocus } from "@/lib/use-dialog-focus";
import {
  compressShoppingImage,
  coerceShoppingCurrency,
  type ShoppingItem,
  type ShoppingItemDraft,
  type ShoppingList,
  type ShoppingSource,
} from "@/lib/shopping";

type View = "dashboard" | "trips" | "bookings" | "itinerary" | "shopping" | "invites";
type Modal = "trip" | "booking" | "invite" | null;
type OpenModal = (modal: Exclude<Modal, null>, tripId?: string, bookingId?: string) => void;
type FormDrafts = Record<string, Record<string, string>>;
type TripStatus = "draft" | "planning" | "confirmed" | "completed" | "cancelled";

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
  description: string;
  dates: string;
  status: "Rascunho" | "Planejando" | "Confirmada" | "Concluída" | "Cancelada";
  statusKey: TripStatus;
  budgetCents: number | null;
  total: number;
  accent: string;
  startsOn: string;
  endsOn: string;
  updatedAt: string;
  travelerCount: number;
  canEdit: boolean;
  isOwner: boolean;
};

type TripDraft = {
  title: string;
  destination: string;
  description: string;
  startsOn: string;
  endsOn: string;
  status: TripStatus;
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
  externalUrl: string | null;
  externalUrlLabel: string | null;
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
  tripTitle: string;
  periodSummary: string;
  durationLabel: string | null;
  checkInLabel: string | null;
  checkOutLabel: string | null;
  externalUrl: string | null;
  externalUrlLabel: string | null;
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

type TripMemberRow = {
  user_id: string;
  role: "owner" | "editor" | "viewer";
};

type BookingAttachmentRow = {
  id: string;
  storage_path: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
  created_at: string;
};

type BookingRow = {
  id: string;
  category: string;
  title: string;
  provider: string | null;
  starts_at: string | null;
  ends_at: string | null;
  status: string;
  payment_kind: "cash" | "miles";
  cash_amount_cents: number | null;
  miles_amount: number | null;
  mile_thousand_cost_cents: number | null;
  fees_cents: number | null;
  free_cancellation_until: string | null;
  external_url?: string | null;
  updated_at: string;
  booking_attachments: BookingAttachmentRow[];
};

type TripRow = {
  id: string;
  owner_id: string;
  title: string;
  destination: string;
  description: string | null;
  starts_on: string;
  ends_on: string;
  status: string;
  budget_cents: number | null;
  updated_at: string;
  trip_members: TripMemberRow[];
  bookings: BookingRow[];
};

type InvitationTripRow = {
  title: string;
  destination: string;
  starts_on: string;
  ends_on: string;
};

type InvitationRow = {
  id: string;
  invited_email: string;
  role: "viewer" | "editor";
  status: string;
  invited_by: string;
  invited_user_id: string;
  trips: InvitationTripRow | InvitationTripRow[] | null;
};

type ShoppingImageRow = {
  id: string;
  item_id: string;
  storage_path: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  is_primary: boolean;
  position: number;
};

type ShoppingSourceRow = {
  id: string;
  item_id: string;
  source_type: ShoppingSource["sourceType"];
  is_preferred: boolean;
  store_name: string | null;
  product_url: string | null;
  city_name: string | null;
  address: string | null;
  map_url: string | null;
  opening_hours: string | null;
  observed_price_cents: number | null;
  currency: string;
  availability: string | null;
  visit_on: string | null;
  delivery_destination: string | null;
  accepts_packages_confirmed: boolean | null;
  acceptance_from: string | null;
  deliver_by: string | null;
  estimated_delivery_days: number | null;
  buffer_days: number;
  purchase_by: string | null;
  reminder_on: string | null;
  tracking_code: string | null;
  tracking_url: string | null;
  notes: string | null;
};

type ShoppingItemRow = {
  id: string;
  list_id: string;
  title: string;
  description: string | null;
  category: string;
  status: ShoppingItem["status"];
  priority: ShoppingItem["priority"];
  quantity: number;
  brand: string | null;
  model: string | null;
  size: string | null;
  color: string | null;
  sku: string | null;
  recipient: string | null;
  target_price_cents: number | null;
  actual_price_cents: number | null;
  currency: string;
  practical_notes: string | null;
  purchased_at: string | null;
  position: number;
  updated_at: string;
  shopping_item_sources: ShoppingSourceRow[];
  shopping_item_images: ShoppingImageRow[];
};

type ShoppingListRow = {
  id: string;
  trip_id: string;
  title: string;
  notes: string | null;
  position: number;
  shopping_items: ShoppingItemRow[];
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

interface NavItem {
  id: View;
  label: string;
  icon: LucideIcon;
}

const navItems: NavItem[] = [
  { id: "dashboard", label: "Visão geral", icon: LayoutDashboard },
  { id: "trips", label: "Minhas viagens", icon: Compass },
  { id: "bookings", label: "Reservas e custos", icon: Receipt },
  { id: "itinerary", label: "Roteiro", icon: Route },
  { id: "shopping", label: "Lista de compras", icon: ShoppingBag },
  { id: "invites", label: "Convites", icon: Sparkles },
];

const categoryMeta: Record<string, { label: string; color: string }> = {
  lodging: { label: "Hospedagem", color: "#0f766e" },
  flight: { label: "Voos", color: "#3b82f6" },
  food: { label: "Alimentação", color: "#ea580c" },
  activity: { label: "Passeios", color: "#059669" },
  car_rental: { label: "Aluguel de carro", color: "#6366f1" },
  insurance: { label: "Seguro", color: "#7c3aed" },
  fuel: { label: "Combustível", color: "#d97706" },
  transport: { label: "Transporte", color: "#0284c7" },
  toll: { label: "Pedágio", color: "#64748b" },
  parking: { label: "Estacionamento", color: "#475569" },
  connectivity: { label: "Conectividade", color: "#0ea5e9" },
  baggage: { label: "Bagagem", color: "#a16207" },
  visa: { label: "Visto", color: "#be123c" },
  other: { label: "Outros", color: "#94a3b8" },
};

function buildCategoryConicGradient(segments: { color: string; valueCents: number }[], totalCents: number) {
  if (!totalCents || !segments.length) return "#e8e2d8 0 100%";
  let cursor = 0;
  const stops: string[] = [];
  for (const segment of segments) {
    const start = (cursor / totalCents) * 100;
    cursor += segment.valueCents;
    const end = (cursor / totalCents) * 100;
    stops.push(`${segment.color} ${start}% ${end}%`);
  }
  if (cursor < totalCents) stops.push(`#e8e2d8 ${(cursor / totalCents) * 100}% 100%`);
  return stops.join(", ");
}

const BOOKING_CATEGORY_OPTIONS = [
  { value: "flight", label: "Voo" },
  { value: "lodging", label: "Hospedagem" },
  { value: "car_rental", label: "Carro" },
  { value: "insurance", label: "Seguro" },
  { value: "fuel", label: "Combustível" },
  { value: "food", label: "Alimentação" },
  { value: "activity", label: "Passeio" },
  { value: "transport", label: "Transporte" },
  { value: "toll", label: "Pedágio" },
  { value: "parking", label: "Estacionamento" },
  { value: "connectivity", label: "Internet / chip" },
  { value: "baggage", label: "Bagagem" },
  { value: "visa", label: "Visto" },
  { value: "other", label: "Outro" },
] as const;

const TRIP_STATUS_OPTIONS: { value: TripStatus; label: Trip["status"]; description: string }[] = [
  { value: "draft", label: "Rascunho", description: "Ainda definindo datas e detalhes" },
  { value: "planning", label: "Planejando", description: "Montando reservas e roteiro" },
  { value: "confirmed", label: "Confirmada", description: "Viagem pronta para acontecer" },
  { value: "completed", label: "Concluída", description: "Viagem já realizada" },
  { value: "cancelled", label: "Cancelada", description: "Viagem que não será realizada" },
];

function tripStatusLabel(status: string): Trip["status"] {
  return TRIP_STATUS_OPTIONS.find((option) => option.value === status)?.label || "Planejando";
}

function tripStatusTone(status: TripStatus) {
  if (status === "draft") return "draft";
  if (status === "planning") return "planning";
  if (status === "confirmed") return "confirmed";
  if (status === "completed") return "completed";
  return "cancelled";
}

const BOOKING_STATUS_OPTIONS = [
  { value: "planned", label: "Previsto" },
  { value: "reserved", label: "Reservado" },
  { value: "paid", label: "Pago" },
  { value: "cancelled", label: "Cancelado" },
] as const;

const pageCopy: Record<View, { eyebrow: string; title: string; description: string }> = {
  dashboard: {
    eyebrow: "Visão da viagem",
    title: "Visão geral",
    description: "Resumo, custos e próximos passos da viagem selecionada.",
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
  itinerary: {
    eyebrow: "Cada parada, no seu tempo",
    title: "Roteiro",
    description: "Cidades, atividades e ideias organizadas dia a dia.",
  },
  shopping: {
    eyebrow: "Desejos bem planejados",
    title: "Lista de compras",
    description: "Produtos, lojas e prazos de entrega à mão durante a viagem.",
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

function tripToFormDraft(trip: Trip) {
  return {
    title: trip.title,
    destination: trip.destination,
    description: trip.description,
    start: trip.startsOn,
    end: trip.endsOn,
    status: trip.statusKey,
    budget: centsToInputValue(trip.budgetCents),
  };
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
    externalUrl: booking.externalUrl || "",
    externalUrlLabel: booking.externalUrlLabel || "",
  };
}

function linkHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url.replace(/^https?:\/\//, "").split("/")[0] || "link";
  }
}

function LinkIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M10 13a5 5 0 0 0 7.07 0l1.41-1.41a5 5 0 0 0-7.07-7.07L10 5.93" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M14 11a5 5 0 0 0-7.07 0L5.5 12.43a5 5 0 0 0 7.07 7.07L14 18.07" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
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
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              className={`nav-item ${active === item.id ? "active" : ""}`}
              onClick={() => setActive(item.id)}
            >
              <span className="nav-icon">
                <Icon size={18} strokeWidth={1.8} />
              </span>
              <span>{item.label}</span>
            </button>
          );
        })}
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

function Header({
  active,
  openModal,
  openItinerary,
  openShopping,
  user,
  overviewTrip,
}: {
  active: View;
  openModal: OpenModal;
  openItinerary?: () => void;
  openShopping?: () => void;
  user: User;
  overviewTrip?: Trip | null;
}) {
  const copy = pageCopy[active];
  const displayName = String(user.user_metadata.full_name || user.email?.split("@")[0] || "Viajante").trim();
  const firstName = displayName.split(/\s+/)[0];
  const actionModal: Exclude<Modal, null> = active === "bookings" ? "booking" : active === "invites" ? "invite" : active === "dashboard" ? "booking" : "trip";
  const actionLabel = active === "itinerary"
    ? "Nova cidade"
    : active === "shopping"
      ? "Novo item"
    : active === "bookings" || active === "dashboard"
    ? "Nova reserva"
    : active === "invites"
      ? "Convidar"
      : "Nova viagem";
  const dashboardTitle = overviewTrip ? overviewTrip.title : `Olá, ${firstName}`;
  const dashboardDescription = overviewTrip
    ? `${overviewTrip.destination} · ${overviewTrip.dates} — resumo exclusivo desta viagem.`
    : copy.description;
  return (
    <header className="page-header">
      <div>
        <p className="eyebrow">{active === "dashboard" ? (overviewTrip ? "Visão da viagem" : copy.eyebrow) : copy.eyebrow}</p>
        <h1>{active === "dashboard" ? dashboardTitle : copy.title}</h1>
        <p className="header-description">{active === "dashboard" ? dashboardDescription : copy.description}</p>
      </div>
      <div className="header-actions">
        <button className="icon-button" aria-label="Pesquisar" title="Em desenvolvimento" disabled>⌕</button>
        <button className="icon-button notification-button" aria-label="Notificações" title="Em desenvolvimento" disabled>♢<span /></button>
        <button
          className="primary-button"
          onClick={() => {
            if (active === "itinerary") openItinerary?.();
            else if (active === "shopping") openShopping?.();
            else openModal(actionModal, active === "dashboard" ? overviewTrip?.id : undefined);
          }}
          disabled={(active === "itinerary" && !openItinerary) || (active === "shopping" && !openShopping)}
        >
          <span>＋</span>{actionLabel}
        </button>
      </div>
    </header>
  );
}

function Dashboard({
  trips,
  reservations,
  selectedTripId,
  setSelectedTripId,
  viewTrip,
  openModal,
  previewAttachment,
  downloadAttachment,
  onEditTrip,
  onRequestDeleteTrip,
}: {
  trips: Trip[];
  reservations: ReservationItem[];
  selectedTripId: string;
  setSelectedTripId: (tripId: string) => void;
  viewTrip: (tripId: string) => void;
  openModal: OpenModal;
  previewAttachment: (attachment: BookingAttachment) => Promise<void>;
  downloadAttachment: (attachment: BookingAttachment) => Promise<void>;
  onEditTrip: (trip: Trip) => void;
  onRequestDeleteTrip?: (trip: Trip) => void;
}) {
  const [renderedAt] = useState(() => Date.now());

  useEffect(() => {
    if (!trips.length) return;
    const stillExists = trips.some((trip) => trip.id === selectedTripId);
    if (!selectedTripId || !stillExists) {
      setSelectedTripId(trips[0].id);
    }
  }, [trips, selectedTripId, setSelectedTripId]);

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

  const activeTrip = trips.find((trip) => trip.id === selectedTripId) || trips[0];
  const tripReservations = reservations.filter((reservation) => reservation.tripId === activeTrip.id);
  const budgetReservations = tripReservations.filter((reservation) => reservation.statusKey !== "cancelled");
  const totalCents = budgetReservations.reduce((sum, reservation) => sum + reservation.valueCents, 0);
  const paidCents = budgetReservations
    .filter((reservation) => reservation.statusKey === "paid")
    .reduce((sum, reservation) => sum + reservation.valueCents, 0);
  const pendingCents = Math.max(0, totalCents - paidCents);
  const milesUsed = budgetReservations.reduce((sum, reservation) => sum + reservation.milesAmount, 0);
  const paidPercent = totalCents ? Math.round((paidCents / totalCents) * 100) : 0;
  const duration = Math.max(
    1,
    Math.round((new Date(`${activeTrip.endsOn}T12:00:00`).getTime() - new Date(`${activeTrip.startsOn}T12:00:00`).getTime()) / 86400000) + 1,
  );
  const daysToGo = Math.ceil((new Date(`${activeTrip.startsOn}T12:00:00`).getTime() - renderedAt) / 86400000);
  const categories = Object.entries(
    budgetReservations.reduce<Record<string, number>>((totals, reservation) => {
      totals[reservation.category] = (totals[reservation.category] || 0) + reservation.valueCents;
      return totals;
    }, {}),
  )
    .map(([category, valueCents]) => ({
      key: category,
      label: categoryMeta[category]?.label || "Outros",
      color: categoryMeta[category]?.color || "#94a3b8",
      valueCents,
      value: valueCents / 100,
      percent: totalCents ? Math.round((valueCents / totalCents) * 100) : 0,
    }))
    .sort((a, b) => b.valueCents - a.valueCents);
  const donutGradient = buildCategoryConicGradient(categories, totalCents);
  const nextDeadline = tripReservations
    .filter((reservation) => reservation.cancelAt && toDateOnly(reservation.cancelAt) >= todayDateOnly())
    .sort((a, b) => String(a.cancelAt).localeCompare(String(b.cancelAt)))[0];
  const upcomingReservations = sortReservations(tripReservations, "date_asc").slice(0, 4);
  const countdownLabel = daysToGo > 0
    ? `${daysToGo} dias para embarcar`
    : daysToGo === 0
      ? "Embarque é hoje"
      : `Viagem em andamento ou concluída`;

  const paidCount = tripReservations.filter((item) => item.statusKey === "paid").length;
  const pendingCount = tripReservations.filter((item) => item.statusKey !== "paid" && item.statusKey !== "cancelled").length;
  const paidLabel = paidCount === 1 ? "1 item quitado" : `${paidCount} itens quitados`;
  const pendingLabel = pendingCount === 1 ? "1 item pendente" : `${pendingCount} itens pendentes`;

  return (
    <div className="dashboard-grid">
      <section className="main-column">
        <div className="dashboard-trip-switcher">
          <div className="switcher-header">
            <div className="switcher-title-group">
              <span className="switcher-label">VIAGEM EM FOCO</span>
              <h3 className="switcher-title">Qual viagem deseja visualizar?</h3>
            </div>
            <div className="switcher-header-actions">
              {trips.length > 3 && (
                <div className="switcher-scroll-btns" aria-label="Navegar entre viagens">
                  <button
                    type="button"
                    aria-label="Viagens anteriores"
                    onClick={() => {
                      const container = document.getElementById("switcher-cards-container");
                      if (container) container.scrollBy({ left: -260, behavior: "smooth" });
                    }}
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    aria-label="Próximas viagens"
                    onClick={() => {
                      const container = document.getElementById("switcher-cards-container");
                      if (container) container.scrollBy({ left: 260, behavior: "smooth" });
                    }}
                  >
                    ›
                  </button>
                </div>
              )}
              <span className="switcher-count-badge">{trips.length} {trips.length === 1 ? "viagem" : "viagens"}</span>
            </div>
          </div>

          <div className="switcher-cards-row" id="switcher-cards-container">
            {trips.map((trip) => {
              const isSelected = activeTrip.id === trip.id;
              return (
                <button
                  key={trip.id}
                  type="button"
                  className={`switcher-trip-card ${isSelected ? "active" : ""}`}
                  onClick={() => setSelectedTripId(trip.id)}
                >
                  <div className="switcher-card-top">
                    <span className="switcher-dest-tag">{trip.destination}</span>
                    <span className={`switcher-status-pill ${tripStatusTone(trip.statusKey)}`}>
                      {trip.status === "Planejando" ? "Planejamento" : trip.status}
                    </span>
                  </div>
                  <strong className="switcher-card-name">{trip.title}</strong>
                  <div className="switcher-card-bottom">
                    <span className="switcher-card-dates">◷ {trip.dates}</span>
                    {isSelected ? <span className="switcher-active-check">✓ Em foco</span> : <span className="switcher-select-cta">Selecionar →</span>}
                  </div>
                </button>
              );
            })}
          </div>
          <p className="overview-trip-note">Todos os indicadores e métricas abaixo referem-se a <strong>{activeTrip.title}</strong>.</p>
        </div>

        <article className="next-trip-card">
          <div className="trip-art" aria-hidden="true">
            <div className="sun" /><div className="hill hill-back" /><div className="hill hill-front" />
            <div className="route-line" /><div className="route-dot dot-one" /><div className="route-dot dot-two" />
          </div>
          <div className="trip-content">
            <div className="trip-topline">
              <span className="soft-pill">{activeTrip.status === "Planejando" ? "EM PLANEJAMENTO" : activeTrip.status.toUpperCase()}</span>
              <div className="trip-card-actions">
                {activeTrip.canEdit && (
                  <button
                    type="button"
                    className="trip-action-menu-btn edit"
                    aria-label={`Editar ${activeTrip.title}`}
                    title="Editar viagem"
                    onClick={() => onEditTrip(activeTrip)}
                  >
                    ✎
                  </button>
                )}
                {onRequestDeleteTrip && activeTrip.isOwner && (
                  <button
                    type="button"
                    className="trip-action-menu-btn danger"
                    aria-label={`Excluir ${activeTrip.title}`}
                    title="Excluir viagem"
                    onClick={() => onRequestDeleteTrip(activeTrip)}
                  >
                    🗑️
                  </button>
                )}
              </div>
            </div>
            <p className="trip-location">{activeTrip.destination.toUpperCase()}</p>
            <h2>{activeTrip.title}</h2>
            <div className="trip-meta-row">
              <div><span className="meta-icon">◇</span><span><small>Quando</small><strong>{activeTrip.dates}</strong></span></div>
              <div><span className="meta-icon">◷</span><span><small>Duração</small><strong>{duration} dias</strong></span></div>
              <div><span className="avatar avatar-lucas">EU</span><span><small>Viajantes</small><strong>{activeTrip.travelerCount === 1 ? "Somente você" : `${activeTrip.travelerCount} viajantes`}</strong></span></div>
            </div>
            <div className="trip-card-footer">
              <span><strong>{tripReservations.length}</strong> reservas · {countdownLabel}</span>
              <button onClick={() => viewTrip(activeTrip.id)}>Ver reservas <span>→</span></button>
            </div>
          </div>
        </article>

        <section className="section-block">
          <div className="section-title-row">
            <div><p className="eyebrow">ORÇAMENTO DESTA VIAGEM</p><h2>Custos sob controle</h2></div>
            <button className="text-button" onClick={() => viewTrip(activeTrip.id)}>Ver todos <span>→</span></button>
          </div>
          <div className="metric-grid">
            <article className="metric-card featured">
              <div className="metric-card-header">
                <div className="metric-icon">R$</div>
                <p>Total mapeado</p>
              </div>
              <strong>{money.format(totalCents / 100)}</strong>
              <div className="metric-progress"><span style={{ width: `${paidPercent}%` }} /></div>
              <small><b>{paidPercent}%</b> já foi pago</small>
            </article>
            <article className="metric-card">
              <div className="metric-card-header">
                <div className="metric-icon paid">✓</div>
                <p>Total pago</p>
              </div>
              <strong>{money.format(paidCents / 100)}</strong>
              <small className="positive">{paidLabel}</small>
            </article>
            <article className="metric-card">
              <div className="metric-card-header">
                <div className="metric-icon pending">◷</div>
                <p>A pagar</p>
              </div>
              <strong>{money.format(pendingCents / 100)}</strong>
              <small className={pendingCount > 0 ? "warning" : ""}>{pendingLabel}</small>
            </article>
            <article className="metric-card miles">
              <div className="metric-card-header">
                <div className="metric-icon">✦</div>
                <p>Milhas utilizadas</p>
              </div>
              <strong>{milesUsed.toLocaleString("pt-BR")}</strong>
              <small>Valor equivalente incluído no total</small>
            </article>
          </div>
        </section>

        <section className="section-block">
          <div className="section-title-row compact">
            <div><p className="eyebrow">DESTA VIAGEM</p><h2>Próximas reservas</h2></div>
            <button className="text-button" onClick={() => viewTrip(activeTrip.id)}>Todas as reservas <span>→</span></button>
          </div>
          <div className="reservation-list">
            {upcomingReservations.map((reservation) => (
              <ReservationRow
                key={reservation.id}
                reservation={reservation}
                onEdit={() => openModal("booking", reservation.tripId, reservation.id)}
                onPreviewAttachment={previewAttachment}
                onDownloadAttachment={downloadAttachment}
              />
            ))}
            {!upcomingReservations.length && <p className="empty-inline">Nenhuma reserva cadastrada nesta viagem.</p>}
          </div>
          <button className="add-inline-button" onClick={() => openModal("booking", activeTrip.id)}><span>＋</span> Adicionar reserva ou despesa</button>
        </section>
      </section>

      <aside className="right-column">
        <article className="cost-card">
          <div className="section-title-row compact">
            <div><p className="eyebrow">POR CATEGORIA</p><h3>Onde vamos gastar</h3></div>
          </div>
          <div className="donut-wrap">
            <div
              className={`donut-chart ${categories.length ? "" : "is-empty"}`}
              style={categories.length ? { background: `conic-gradient(${donutGradient})` } : undefined}
            >
              <div>
                <small>TOTAL</small>
                <strong>{money.format(totalCents / 100)}</strong>
              </div>
            </div>
          </div>
          <div className="category-list">
            {categories.map((category) => (
              <div className="category-row" key={category.key}>
                <div className="category-heading">
                  <span><i style={{ background: category.color }} />{category.label}</span>
                  <strong>{money.format(category.value)} <em>{category.percent}%</em></strong>
                </div>
                <div className="bar-track"><span style={{ width: `${category.percent}%`, background: category.color }} /></div>
              </div>
            ))}
            {!categories.length && (
              <p className="empty-inline category-empty">Cadastre reservas nesta viagem para ver a divisão por categoria.</p>
            )}
          </div>
        </article>
        <article className="collab-card">
          <div className="collab-decoration">✦</div><span className="mini-tag">PLANEJAMENTO COMPARTILHADO</span>
          <h3>Todo mundo<br />na mesma rota.</h3>
          <p>Convide quem viaja com você nesta viagem e escolha quem pode editar o planejamento.</p>
          <div className="collab-footer"><AvatarStack count={activeTrip.travelerCount} /><button onClick={() => openModal("invite", activeTrip.id)}>Convidar <span>＋</span></button></div>
        </article>
        {nextDeadline && (
          <article className="deadline-card">
            <span className="deadline-icon">!</span>
            <div><strong>Prazo de cancelamento</strong><p>{nextDeadline.title}: <b>{nextDeadline.cancel}</b>.</p></div>
            <button
              aria-label={`Ver reservas e prazo de cancelamento de ${nextDeadline.title}`}
              onClick={() => viewTrip(activeTrip.id)}
            >→</button>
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

const svgIconProps = {
  width: 18,
  height: 18,
  viewBox: "0 0 24 24",
  fill: "none",
  "aria-hidden": true as const,
};

function PdfDocumentIcon() {
  return (
    <svg {...svgIconProps}>
      <path d="M7 3.5h7.2L19 8.3V20a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 20V5A1.5 1.5 0 0 1 7.5 3.5H7z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" fill="none" />
      <path d="M14 3.5V9h5" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" fill="none" />
      <path d="M9 13.5h6M9 16.5h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function ImageFallbackIcon() {
  return (
    <svg {...svgIconProps}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" stroke="currentColor" strokeWidth="1.8" fill="none" />
      <circle cx="8.5" cy="9.5" r="1.3" fill="currentColor" />
      <path d="M5.5 16.5 9.2 12.8 12.5 16l2.8-2.8 3.2 3.3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}

function ReservationCategoryIcon({ category }: { category: string }) {
  const props = { ...svgIconProps, width: 20, height: 20 };
  switch (category) {
    case "flight":
      return (
        <svg {...props}>
          <path
            d="M21 15.5l-7.5-4.8V4a1.8 1.8 0 0 0-3.6 0v6.7L2.4 15.5v2l7.5-2.2V19.5l-2.2 1.5v1.5l4.3-1.2 4.3 1.2v-1.5l-2.2-1.5v-4.2l7.5 2.2v-2z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <circle cx="12" cy="4" r="1.2" fill="currentColor" />
        </svg>
      );
    case "lodging":
      return (
        <svg {...props}>
          <path
            d="M3.5 10.5L12 3.5l8.5 7v9a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5v-9z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <path d="M9.5 21v-5.5a1.5 1.5 0 0 1 1.5-1.5h2a1.5 1.5 0 0 1 1.5 1.5V21" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" fill="none" />
          <rect x="10.5" y="7.5" width="3" height="3" rx="0.5" fill="currentColor" />
        </svg>
      );
    case "car_rental":
    case "transport":
      return (
        <svg {...props}>
          <path
            d="M4.5 15.5h15l-1.3-4.5a2 2 0 0 0-1.9-1.5H7.7a2 2 0 0 0-1.9 1.5L4.5 15.5z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
            fill="none"
          />
          <path d="M6.5 11l.9-2.7A1.5 1.5 0 0 1 8.8 7.2h6.4a1.5 1.5 0 0 1 1.4 1.1l.9 2.7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" />
          <circle cx="7.5" cy="16" r="1.6" fill="currentColor" />
          <circle cx="16.5" cy="16" r="1.6" fill="currentColor" />
          <path d="M3 15.5h18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case "fuel":
      return (
        <svg {...props}>
          <rect x="5.5" y="4.5" width="8" height="15" rx="1.5" stroke="currentColor" strokeWidth="1.8" fill="none" />
          <path d="M4 19.5h11" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M13.5 10h1.5a1.5 1.5 0 0 1 1.5 1.5v3.5a1.2 1.2 0 0 0 2.4 0v-4.5l-2.4-2.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <rect x="7.5" y="7" width="4" height="3" rx="0.5" fill="currentColor" />
        </svg>
      );
    case "insurance":
      return (
        <svg {...props}>
          <path
            d="M12 3.5L19.2 6.5v5.5c0 4.5-3 7.8-7.2 9.3-4.2-1.5-7.2-4.8-7.2-9.3V6.5L12 3.5z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
            fill="none"
          />
          <path d="M9.2 11.8l2 2 3.8-3.8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "activity":
      return (
        <svg {...props}>
          <rect x="3.5" y="5" width="17" height="14" rx="2" stroke="currentColor" strokeWidth="1.8" fill="none" />
          <path d="M3.5 10h17" stroke="currentColor" strokeWidth="1.8" strokeDasharray="2 2" />
          <polygon points="12,11.5 12.8,13.2 14.7,13.5 13.3,14.8 13.6,16.7 12,15.8 10.4,16.7 10.7,14.8 9.3,13.5 11.2,13.2" fill="currentColor" />
        </svg>
      );
    case "food":
      return (
        <svg {...props}>
          <path d="M6 3v6a2 2 0 0 0 2 2v8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" />
          <path d="M9 3v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M16 3v14M16 3c2.5 0 3.5 2 3.5 5.5S17 11 16 11" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </svg>
      );
    default:
      return (
        <svg {...props}>
          <rect x="4" y="4" width="16" height="16" rx="3" stroke="currentColor" strokeWidth="1.8" fill="none" />
          <path d="M9.5 16V8h3.8a2.4 2.4 0 0 1 0 4.8H9.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <circle cx="12.5" cy="10.4" r="1.1" fill="currentColor" />
        </svg>
      );
  }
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

  if (isImage && thumbnailUrl) {
    return (
      <span className="file-chip-icon image has-preview" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={thumbnailUrl} alt="" />
      </span>
    );
  }

  return (
    <span className={`file-chip-icon ${isImage ? "image" : "pdf"}`} aria-hidden="true">
      {isImage ? <ImageFallbackIcon /> : <PdfDocumentIcon />}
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
  const kindLabel = attachment.contentType === "application/pdf" ? "PDF" : "Imagem";
  return (
    <article className="file-chip">
      <AttachmentThumbnail attachment={attachment} />
      <div className="file-chip-body">
        <strong title={attachment.fileName}>{attachment.fileName}</strong>
        <span>{formatFileSize(attachment.sizeBytes)} · {kindLabel}</span>
      </div>
      <div className="file-chip-actions">
        <button
          type="button"
          aria-label={`Visualizar ${attachment.fileName}`}
          onClick={() => void previewAttachment(attachment)}
        >
          Ver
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
  const dialogRef = useRef<HTMLElement>(null);
  useDialogFocus(dialogRef, attachment.id);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [close]);

  return (
    <div className="attachment-preview-backdrop" role="presentation">
      <section ref={dialogRef} tabIndex={-1} className="attachment-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="attachment-preview-title">
        <header>
          <div>
            <small>COMPROVANTE</small>
            <h2 id="attachment-preview-title">{attachment.fileName}</h2>
          </div>
          <button type="button" data-dialog-initial-focus onClick={close} aria-label="Fechar comprovante">×</button>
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
  const categoryClass = `cat-${reservation.category || "other"}`;
  const statusClass = `status-${reservation.statusKey || "planned"}`;
  const hasLinksOrFiles = Boolean(reservation.externalUrl) || reservation.attachments.length > 0;
  return (
    <article className={`reservation-card ${categoryClass}`}>
      <div className="reservation-card-main">
        <div className="reservation-card-identity">
          <span className="reservation-icon-badge" aria-hidden="true">
            <ReservationCategoryIcon category={reservation.category} />
          </span>
          <div className="reservation-card-copy">
            <div className="reservation-card-tags">
              <span className="category-chip">{reservation.kind}</span>
              <span className={`status-pill ${statusClass}`}>{reservation.status}</span>
            </div>
            <h3>{reservation.title}</h3>
            <p className="reservation-card-detail">{reservation.tripTitle}</p>
            <div className="reservation-card-meta">
              {reservation.checkInLabel ? (
                <>
                  <span className="meta-pill period-pill">{reservation.checkInLabel}</span>
                  {reservation.checkOutLabel && <span className="meta-pill period-pill">{reservation.checkOutLabel}</span>}
                </>
              ) : (
                <span className="meta-pill period-pill">{reservation.periodSummary}</span>
              )}
              {reservation.durationLabel && <span className="meta-pill duration-pill">{reservation.durationLabel}</span>}
              <span className="meta-pill cancel-pill">{reservation.cancel}</span>
            </div>
          </div>
        </div>
        <div className="reservation-card-value">
          <strong>{reservation.value}</strong>
          {reservation.paymentDetail && <small>{reservation.paymentDetail}</small>}
          {reservation.canEdit
            ? <button type="button" className="row-menu" aria-label={`Editar ${reservation.title}`} onClick={onEdit}>Editar</button>
            : null}
        </div>
      </div>
      {hasLinksOrFiles && (
        <div className="reservation-attachments" aria-label={`Links e comprovantes de ${reservation.title}`}>
          {reservation.externalUrl && (
            <a
              className="file-chip link-chip"
              href={reservation.externalUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={reservation.externalUrl}
            >
              <span className="file-chip-icon link" aria-hidden="true"><LinkIcon /></span>
              <div className="file-chip-body">
                <strong>{reservation.externalUrlLabel || "Anúncio / fornecedor"}</strong>
                <span className="link-chip-url">{linkHostname(reservation.externalUrl)}</span>
              </div>
              <div className="file-chip-actions">
                <span className="link-chip-cta">Abrir ↗</span>
              </div>
            </a>
          )}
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
    </article>
  );
}

function TripsView({
  trips,
  openModal,
  viewTrip,
  onRequestDeleteTrip,
}: {
  trips: Trip[];
  openModal: OpenModal;
  viewTrip: (tripId: string) => void;
  onRequestDeleteTrip: (trip: Trip) => void;
}) {
  const [filter, setFilter] = useState<"upcoming" | "finished" | "shared">("upcoming");
  const upcoming = trips.filter((trip) => trip.statusKey !== "completed" && trip.statusKey !== "cancelled");
  const finished = trips.filter((trip) => trip.statusKey === "completed" || trip.statusKey === "cancelled");
  const shared = trips.filter((trip) => !trip.isOwner);
  const visibleTrips = filter === "finished" ? finished : filter === "shared" ? shared : upcoming;

  return (
    <section className="content-view">
      <div className="filter-row">
        <div className="segmented">
          <button type="button" className={filter === "upcoming" ? "selected" : ""} aria-pressed={filter === "upcoming"} onClick={() => setFilter("upcoming")}>Próximas <span>{upcoming.length}</span></button>
          <button type="button" className={filter === "finished" ? "selected" : ""} aria-pressed={filter === "finished"} onClick={() => setFilter("finished")}>Encerradas <span>{finished.length}</span></button>
          <button type="button" className={filter === "shared" ? "selected" : ""} aria-pressed={filter === "shared"} onClick={() => setFilter("shared")}>Compartilhadas <span>{shared.length}</span></button>
        </div>
        <span className="trip-filter-summary">{visibleTrips.length} {visibleTrips.length === 1 ? "viagem" : "viagens"}</span>
      </div>
      <div className="trip-list-grid">
        {visibleTrips.map((trip, index) => (
          <article
            className={`trip-list-card ${trip.accent}`}
            key={trip.id}
            onClick={() => viewTrip(trip.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                viewTrip(trip.id);
              }
            }}
          >
            <div className="trip-list-visual">
              <div className="abstract-sun" /><div className="abstract-land one" /><div className="abstract-land two" />
              <span className="trip-number">{String(index + 1).padStart(2, "0")}</span>
            </div>
            <div className="trip-list-content">
              <div className="trip-list-top">
                <span className={`status-pill trip-status-${tripStatusTone(trip.statusKey)}`}>{trip.status}</span>
                <div className="trip-card-actions">
                  {trip.canEdit && (
                    <button
                      type="button"
                      className="trip-action-menu-btn edit"
                      aria-label={`Editar ${trip.title}`}
                      title="Editar viagem"
                      onClick={(event) => {
                        event.stopPropagation();
                        openModal("trip", trip.id);
                      }}
                    >
                      ✎
                    </button>
                  )}
                  {trip.isOwner && (
                    <button
                      type="button"
                      className="trip-action-menu-btn danger"
                      aria-label={`Excluir ${trip.title}`}
                      title="Excluir viagem"
                      onClick={(event) => {
                        event.stopPropagation();
                        onRequestDeleteTrip(trip);
                      }}
                    >
                      🗑️
                    </button>
                  )}
                </div>
              </div>
              <p>{trip.destination}</p>
              <h2><span className="trip-title-text">{trip.title}</span></h2>
              <div className="trip-list-details"><span>◇ {trip.dates}</span><span>R$ {trip.total.toLocaleString("pt-BR")}</span></div>
              <div className="trip-list-footer">
                {trip.travelerCount > 1 ? <AvatarStack count={trip.travelerCount} /> : <span className="solo-label">Somente você</span>}
                <span className="trip-view-cta">Ver reservas <span>→</span></span>
              </div>
            </div>
          </article>
        ))}
        {!visibleTrips.length && (
          <div className="trip-filter-empty">
            <strong>Nenhuma viagem nesta visão</strong>
            <p>{filter === "shared" ? "Viagens aceitas por convite aparecerão aqui." : filter === "finished" ? "Viagens concluídas ou canceladas aparecerão aqui." : "Crie uma viagem ou altere seu status para começar."}</p>
          </div>
        )}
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
  const [paymentFilter, setPaymentFilter] = useState<"all" | "pending" | "paid">("all");
  const [sort, setSort] = useState<ReservationSort>("date_asc");
  const filters = ["Todas", "Voos", "Hospedagens", "Transportes", "Outros"];
  const tripReservationCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of reservations) {
      counts[r.tripId] = (counts[r.tripId] || 0) + 1;
    }
    return counts;
  }, [reservations]);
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
    let filtered = filter === "Todas"
      ? tripReservations
      : tripReservations.filter((item) => map[filter]?.includes(item.category));

    if (paymentFilter === "pending") {
      filtered = filtered.filter((item) => item.statusKey !== "paid" && item.statusKey !== "cancelled");
    } else if (paymentFilter === "paid") {
      filtered = filtered.filter((item) => item.statusKey === "paid");
    }

    return sortReservations(filtered, sort);
  }, [filter, paymentFilter, sort, tripReservations]);
  const financialStats = useMemo(() => {
    let totalValueCents = 0;
    let paidValueCents = 0;
    let pendingValueCents = 0;
    let paidCount = 0;
    let pendingCount = 0;
    let totalMiles = 0;
    let milesFeesCents = 0;
    const categoryTotals: Record<string, { valueCents: number; count: number }> = {};

    for (const item of tripReservations) {
      if (item.statusKey === "cancelled") continue;

      totalValueCents += item.valueCents || 0;

      if (item.statusKey === "paid") {
        paidValueCents += item.valueCents || 0;
        paidCount += 1;
      } else {
        pendingValueCents += item.valueCents || 0;
        pendingCount += 1;
      }

      if (item.paymentKind === "miles" || (item.milesAmount && item.milesAmount > 0)) {
        totalMiles += item.milesAmount || 0;
        milesFeesCents += item.feesCents || 0;
      }

      const cat = item.category || "other";
      if (!categoryTotals[cat]) {
        categoryTotals[cat] = { valueCents: 0, count: 0 };
      }
      categoryTotals[cat].valueCents += item.valueCents || 0;
      categoryTotals[cat].count += 1;
    }

    const paidPercentage = totalValueCents > 0 ? Math.round((paidValueCents / totalValueCents) * 100) : 0;

    const categoryBreakdown = Object.entries(categoryTotals)
      .map(([catKey, data]) => {
        const meta = categoryMeta[catKey] || { label: "Outros", color: "#94a3b8" };
        const percentage = totalValueCents > 0 ? (data.valueCents / totalValueCents) * 100 : 0;
        return {
          key: catKey,
          label: meta.label,
          color: meta.color,
          valueCents: data.valueCents,
          count: data.count,
          percentage,
        };
      })
      .filter((cat) => cat.valueCents > 0)
      .sort((a, b) => b.valueCents - a.valueCents);

    return {
      totalValueCents,
      paidValueCents,
      pendingValueCents,
      paidCount,
      pendingCount,
      paidPercentage,
      totalMiles,
      milesFeesCents,
      categoryBreakdown,
    };
  }, [tripReservations]);

  const nextDeadline = tripReservations
    .filter((reservation) => reservation.cancelAt && toDateOnly(reservation.cancelAt) >= todayDateOnly())
    .sort((a, b) => String(a.cancelAt).localeCompare(String(b.cancelAt)))[0];

  return (
    <section className="content-view">
      <div className="trip-selector-pills-bar" role="tablist" aria-label="Seletor de viagem">
        <button
          type="button"
          role="tab"
          aria-selected={selectedTripId === ""}
          className={`trip-chip ${selectedTripId === "" ? "active" : ""}`}
          onClick={() => setSelectedTripId("")}
        >
          <span className="trip-chip-icon" aria-hidden="true">✦</span>
          <div className="trip-chip-content">
            <span className="trip-chip-title">Todas as viagens</span>
            <small className="trip-chip-meta">{trips.length} {trips.length === 1 ? "viagem" : "viagens"}</small>
          </div>
          <span className="trip-chip-badge">{reservations.length}</span>
        </button>
        {trips.map((trip) => {
          const isSelected = selectedTripId === trip.id;
          const count = tripReservationCounts[trip.id] || 0;
          return (
            <button
              key={trip.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              className={`trip-chip ${isSelected ? "active" : ""}`}
              onClick={() => setSelectedTripId(trip.id)}
            >
              <div className="trip-chip-content">
                <span className="trip-chip-title">{trip.title}</span>
                <small className="trip-chip-meta truncate">
                  {trip.destination} · {trip.dates}
                </small>
              </div>
              <span className="trip-chip-badge">{count}</span>
            </button>
          );
        })}
      </div>

      <div className="financial-dashboard-panel">
        <div className="financial-kpi-grid">
          {/* 1. Total Mapeado */}
          <button
            type="button"
            className={`financial-kpi-card interactive ${paymentFilter === "all" ? "" : "is-inactive-dim"}`}
            onClick={() => setPaymentFilter("all")}
            title="Exibir todas as reservas"
            aria-pressed={paymentFilter === "all"}
          >
            <div className="kpi-header">
              <span className="kpi-label">Total Mapeado</span>
              <span className="kpi-badge neutral">{tripReservations.length} {tripReservations.length === 1 ? "reserva" : "reservas"}</span>
            </div>
            <div className="kpi-value">{money.format(financialStats.totalValueCents / 100)}</div>
            <div className="kpi-footer">
              <span className="kpi-subtext">{paymentFilter !== "all" ? "Clique para ver todas" : "Custo total orçado"}</span>
            </div>
          </button>

          {/* 2. Total Já Pago */}
          <button
            type="button"
            className={`financial-kpi-card paid-card interactive ${paymentFilter === "paid" ? "is-active" : ""}`}
            onClick={() => setPaymentFilter((prev) => (prev === "paid" ? "all" : "paid"))}
            title={paymentFilter === "paid" ? "Remover filtro de quitadas" : "Filtrar reservas quitadas"}
            aria-pressed={paymentFilter === "paid"}
          >
            <div className="kpi-header">
              <span className="kpi-label">Já Pago</span>
              <span className={`kpi-badge success ${paymentFilter === "paid" ? "active-badge" : ""}`}>
                {paymentFilter === "paid" ? "● Filtro Ativo" : `${financialStats.paidPercentage}% quitado`}
              </span>
            </div>
            <div className="kpi-value">{money.format(financialStats.paidValueCents / 100)}</div>
            <div className="kpi-progress-bar">
              <div className="kpi-progress-fill" style={{ width: `${financialStats.paidPercentage}%` }} />
            </div>
            <div className="kpi-footer">
              <span className="kpi-subtext">
                {paymentFilter === "paid"
                  ? "Clique para remover filtro"
                  : `${financialStats.paidCount} de ${tripReservations.length} itens quitados`}
              </span>
            </div>
          </button>

          {/* 3. Total Ainda a Pagar */}
          <button
            type="button"
            className={`financial-kpi-card pending-card interactive ${paymentFilter === "pending" ? "is-active" : ""}`}
            onClick={() => {
              if (financialStats.pendingCount > 0) {
                setPaymentFilter((prev) => (prev === "pending" ? "all" : "pending"));
              }
            }}
            disabled={financialStats.pendingCount === 0}
            title={
              financialStats.pendingCount === 0
                ? "Nenhuma despesa pendente"
                : paymentFilter === "pending"
                  ? "Remover filtro de pendentes"
                  : "Filtrar reservas pendentes a liquidar"
            }
            aria-pressed={paymentFilter === "pending"}
          >
            <div className="kpi-header">
              <span className="kpi-label">Ainda a Pagar</span>
              {financialStats.pendingCount > 0 ? (
                <span className={`kpi-badge warning ${paymentFilter === "pending" ? "active-badge" : ""}`}>
                  {paymentFilter === "pending" ? "● Filtro Ativo" : `${financialStats.pendingCount} ${financialStats.pendingCount === 1 ? "pendente" : "pendentes"}`}
                </span>
              ) : (
                <span className="kpi-badge success">100% pago</span>
              )}
            </div>
            <div className="kpi-value">{money.format(financialStats.pendingValueCents / 100)}</div>
            <div className="kpi-footer">
              <span className="kpi-subtext">
                {financialStats.pendingCount === 0
                  ? "Tudo quitado nesta viagem"
                  : paymentFilter === "pending"
                    ? "Clique para remover filtro"
                    : "Clique para ver pendências ↓"}
              </span>
            </div>
          </button>

          {/* 4. Milhas Utilizadas ou Próximo Prazo */}
          {financialStats.totalMiles > 0 ? (
            <div className="financial-kpi-card miles-card">
              <div className="kpi-header">
                <span className="kpi-label">Milhas Utilizadas</span>
                <span className="kpi-badge miles">✦ Pontos</span>
              </div>
              <div className="kpi-value">{financialStats.totalMiles.toLocaleString("pt-BR")} <small className="kpi-unit">pts</small></div>
              <div className="kpi-footer">
                <span className="kpi-subtext">Taxas: {money.format(financialStats.milesFeesCents / 100)}</span>
              </div>
            </div>
          ) : (
            <div className={`financial-kpi-card ${nextDeadline ? "alert-card" : "neutral-card"}`}>
              <div className="kpi-header">
                <span className="kpi-label">Próximo Prazo</span>
                <span className={`kpi-badge ${nextDeadline ? "alert" : "neutral"}`}>
                  {nextDeadline ? "Atenção" : "Em dia"}
                </span>
              </div>
              <div className="kpi-value-small">{nextDeadline?.cancel || "Sem prazos"}</div>
              <div className="kpi-footer">
                <span className="kpi-subtext truncate">
                  {nextDeadline ? `${nextDeadline.title}` : "Nenhum cancelamento próximo"}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* CAMADA 2: BREAKDOWN POR CATEGORIA */}
        {financialStats.categoryBreakdown.length > 0 && (
          <div className="category-breakdown-panel">
            <div className="breakdown-header">
              <span className="breakdown-title">Distribuição do Orçamento por Categoria</span>
              <span className="breakdown-subtitle">{financialStats.categoryBreakdown.length} {financialStats.categoryBreakdown.length === 1 ? "categoria ativa" : "categorias ativas"}</span>
            </div>

            {/* Barra segmentada contínua */}
            <div className="stacked-category-bar">
              {financialStats.categoryBreakdown.map((cat) => (
                <div
                  key={cat.key}
                  className="stacked-bar-segment"
                  style={{ width: `${cat.percentage}%`, backgroundColor: cat.color }}
                  title={`${cat.label}: ${money.format(cat.valueCents / 100)} (${cat.percentage.toFixed(1)}%)`}
                />
              ))}
            </div>

            {/* Grid de Pills com cores e valores */}
            <div className="category-pills-list">
              {financialStats.categoryBreakdown.map((cat) => {
                const filterGroup =
                  cat.key === "flight"
                    ? "Voos"
                    : cat.key === "lodging"
                      ? "Hospedagens"
                      : ["car_rental", "transport", "fuel", "toll", "parking"].includes(cat.key)
                        ? "Transportes"
                        : "Outros";
                const isFiltered = filter === filterGroup;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    className={`category-pill-item ${isFiltered ? "active" : ""}`}
                    onClick={() => setFilter(filter === filterGroup ? "Todas" : filterGroup)}
                    title={`Filtrar por ${cat.label}`}
                  >
                    <span className="pill-dot" style={{ backgroundColor: cat.color }} />
                    <span className="pill-name">{cat.label}</span>
                    <span className="pill-amount">{money.format(cat.valueCents / 100)}</span>
                    <span className="pill-percentage">{cat.percentage.toFixed(0)}%</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* CAMADA 3: SMART ALERT (quando houver milhas E próximo prazo) */}
        {financialStats.totalMiles > 0 && nextDeadline && (
          <div className="financial-alert-banner">
            <div className="alert-icon">⚡</div>
            <div className="alert-body">
              <strong>Próximo Prazo de Cancelamento Gratuito: {nextDeadline.cancel}</strong>
              <p>{nextDeadline.title} — Atenção para prazos de alteração sem custo.</p>
            </div>
          </div>
        )}
      </div>
      <div className="filter-row">
        <div className="segmented booking-filters">
          {filters.map((item) => <button key={item} type="button" className={filter === item ? "selected" : ""} onClick={() => setFilter(item)}>{item}</button>)}
        </div>
        <div className="booking-view-options">
          <label className="booking-sort-control">
            <span>Ordenar por</span>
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
          <button type="button" className="secondary-button" title="Em desenvolvimento" disabled>⌕ Buscar reserva</button>
        </div>
      </div>

      {paymentFilter !== "all" && (
        <div className={`active-payment-filter-banner ${paymentFilter}`}>
          <div className="active-filter-copy">
            <span className="active-filter-icon">{paymentFilter === "pending" ? "⚡" : "✓"}</span>
            <span>
              <strong>
                {paymentFilter === "pending" ? "Exibindo itens ainda a pagar" : "Exibindo itens quitados"}
              </strong>
              {" — "}
              {shown.length} {shown.length === 1 ? "reserva encontrada" : "reservas encontradas"} ({money.format((paymentFilter === "pending" ? financialStats.pendingValueCents : financialStats.paidValueCents) / 100)})
            </span>
          </div>
          <button
            type="button"
            className="active-filter-clear-btn"
            onClick={() => setPaymentFilter("all")}
            title="Mostrar todas as reservas"
          >
            Mostrar todas as reservas ✕
          </button>
        </div>
      )}

      <div className="booking-list">
        {shown.map((reservation) => (
          <ReservationRow
            key={reservation.id}
            reservation={reservation}
            onEdit={() => openModal("booking", reservation.tripId, reservation.id)}
            onPreviewAttachment={previewAttachment}
            onDownloadAttachment={downloadAttachment}
          />
        ))}
        {!shown.length && (
          <div className="booking-empty-filtered">
            <p>
              {paymentFilter === "pending"
                ? "Nenhuma reserva pendente nesta categoria."
                : paymentFilter === "paid"
                  ? "Nenhuma reserva paga nesta categoria."
                  : "Nenhuma reserva cadastrada nesta viagem."}
            </p>
            {(paymentFilter !== "all" || filter !== "Todas") && (
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  setFilter("Todas");
                  setPaymentFilter("all");
                }}
              >
                Limpar todos os filtros
              </button>
            )}
          </div>
        )}
        <button type="button" className="add-booking-cta" onClick={() => openModal("booking", selectedTripId || undefined)}>
          <span>＋</span>
          <div>
            <strong>Nova reserva ou despesa</strong>
            <small>Voo, hospedagem, carro, seguro e mais</small>
          </div>
        </button>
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
            <button aria-label="Mais opções de convite (em desenvolvimento)" title="Em desenvolvimento" disabled>•••</button>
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
  saveTrip,
  saveBooking,
  deleteBooking,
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
  saveTrip: (trip: TripDraft, tripId?: string, updatedAt?: string) => Promise<void>;
  saveBooking: (booking: BookingDraft, bookingId?: string) => Promise<void>;
  deleteBooking: (booking: ReservationItem) => Promise<void>;
  sendInvite: (invite: InviteDraft) => Promise<void>;
  previewAttachment: (attachment: BookingAttachment) => Promise<void>;
  downloadAttachment: (attachment: BookingAttachment) => Promise<void>;
  removeAttachment: (attachment: BookingAttachment) => Promise<void>;
}) {
  const editingTrip = modal === "trip" && initialTripId
    ? trips.find((trip) => trip.id === initialTripId) || null
    : null;
  const draftKey = modal === "booking"
    ? editingBooking
      ? `booking:edit:${editingBooking.id}`
      : initialTripId
        ? `booking:new:${initialTripId}`
        : "booking:new"
    : modal === "trip"
      ? editingTrip ? `trip:edit:${editingTrip.id}` : "trip"
      : modal || "trip";
  const [formDrafts, setFormDrafts] = useState<FormDrafts>(() => {
    const savedDrafts = readFormDrafts(draftOwnerId);
    const savedDraft = savedDrafts[draftKey] || {};
    const sourceDraft = editingBooking
      ? bookingToFormDraft(editingBooking)
      : editingTrip
        ? tripToFormDraft(editingTrip)
        : {};
    const seededDraft = Object.keys(sourceDraft).length
      ? { ...sourceDraft, ...savedDraft }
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
  const [confirmDeleteBooking, setConfirmDeleteBooking] = useState(false);
  const dialogRef = useRef<HTMLElement>(null);
  useDialogFocus(dialogRef, modal || false);
  const currentDraft = formDrafts[draftKey] || {};
  const bookingType = currentDraft.category || editingBooking?.category || "flight";
  const paymentType = currentDraft.paymentType || editingBooking?.paymentKind || "cash";
  const clearDraft = useCallback(() => {
    setFormDrafts((current) => {
      const next = { ...current, [draftKey]: {} };
      persistFormDrafts(draftOwnerId, next);
      return next;
    });
  }, [draftKey, draftOwnerId]);

  const closeDialog = useCallback((discardDraft = false) => {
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
  }, [clearDraft, close, selectedFile]);

  useEffect(() => {
    if (!modal) return;
    const previousBody = document.body.style.overflow;
    const previousHtml = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        closeDialog();
      }
    }
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = previousBody || "";
      document.documentElement.style.overflow = previousHtml || "";
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [busy, closeDialog, modal]);

  if (!modal) return null;

  function updateDraft(field: string, value: string) {
    if (confirmDeleteBooking) setConfirmDeleteBooking(false);
    setFormDrafts((current) => {
      const next = { ...current, [draftKey]: { ...(current[draftKey] || {}), [field]: value } };
      persistFormDrafts(draftOwnerId, next);
      return next;
    });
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
      description: String(form.get("description") || "").trim(),
      startsOn: String(form.get("start") || ""),
      endsOn: String(form.get("end") || ""),
      status: String(form.get("status") || "planning") as TripStatus,
      budgetCents: parseMoneyToCents(budgetRaw),
    };
    const validationError = validateTripInput({ ...trip, budgetRaw });
    if (validationError) {
      setError(validationError);
      setBusy(false);
      return;
    }
    try {
      await saveTrip(trip, editingTrip?.id, editingTrip?.updatedAt);
      finishDialog();
    } catch (cause) {
      setError(explainAppError(cause, editingTrip ? "Não foi possível atualizar a viagem." : "Não foi possível criar a viagem."));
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

  async function performDeleteBooking() {
    if (!editingBooking) return;
    setBusy(true);
    setError("");
    try {
      await deleteBooking(editingBooking);
      finishDialog();
    } catch (cause) {
      setError(explainAppError(cause, "Não foi possível excluir a reserva."));
      setConfirmDeleteBooking(false);
    } finally {
      setBusy(false);
    }
  }

  async function submitBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirmDeleteBooking) return;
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
    const externalUrl = String(form.get("externalUrl") || currentDraft.externalUrl || "").trim();
    const externalUrlLabel = String(form.get("externalUrlLabel") || currentDraft.externalUrlLabel || "").trim().slice(0, 80);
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
      externalUrl: externalUrl || null,
      externalUrlLabel: externalUrlLabel || null,
      file: attachment,
    };
    const selectedTrip = trips.find((trip) => trip.id === booking.tripId);
    const validationError = validateBookingInput({
      tripId: booking.tripId,
      title: booking.title,
      startsOn,
      endsOn,
      tripStartsOn: selectedTrip?.startsOn,
      tripEndsOn: selectedTrip?.endsOn,
      paymentKind: booking.paymentKind,
      cashRaw,
      cashAmountCents,
      milesAmount,
      mileCostRaw,
      mileThousandCostCents,
      feesRaw,
      feesCents,
      externalUrl,
      externalUrlLabel,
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

  const tripSelectOptions = [
    { value: "", label: "Selecione a viagem" },
    ...trips.map((trip) => ({
      value: trip.id,
      label: trip.title,
      description: trip.destination,
    })),
  ];

  return (
    <div className="modal-backdrop" role="presentation">
      <section
        ref={dialogRef}
        tabIndex={-1}
        className={`modal-card ${modal === "booking" ? "modal-card-booking" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
      >
        <div className="modal-header">
          <div>
            <p className="eyebrow">{modal === "trip" ? editingTrip ? "AJUSTE O PLANEJAMENTO" : "UM NOVO DESTINO" : modal === "booking" ? "ORGANIZE SUA VIAGEM" : "VIAJAR JUNTO"}</p>
            <h2 id="modal-title">{modal === "trip" ? editingTrip ? "Editar viagem" : "Criar nova viagem" : modal === "booking" ? editingBooking ? "Editar reserva" : "Adicionar reserva" : "Convidar viajante"}</h2>
          </div>
          <button type="button" className="modal-close" onClick={() => closeDialog()} aria-label="Fechar">×</button>
        </div>
        {(modal === "trip" || modal === "invite") && (
        <div className="modal-body">
        {modal === "trip" && (
          <form className="app-form" onSubmit={submitTrip} noValidate>
            <label className="field">
              <span className="field-label">Nome da viagem</span>
              <input data-dialog-initial-focus className="field-control" name="title" placeholder="Ex.: Verão em Floripa" minLength={2} maxLength={120} value={currentDraft.title || ""} onChange={(event) => updateDraft("title", event.target.value)} required />
            </label>
            <label className="field">
              <span className="field-label">Destino</span>
              <input className="field-control" name="destination" placeholder="Cidade ou região" minLength={2} maxLength={180} value={currentDraft.destination || ""} onChange={(event) => updateDraft("destination", event.target.value)} required />
            </label>
            <label className="field">
              <span className="field-label">Descrição (opcional)</span>
              <textarea className="field-control trip-description-field" name="description" placeholder="Objetivo da viagem, observações gerais ou contexto para os viajantes" maxLength={2000} value={currentDraft.description || ""} onChange={(event) => updateDraft("description", event.target.value)} />
            </label>
            <div className="field">
              <span className="field-label">Período da viagem</span>
              <DateRangeField
                startName="start"
                endName="end"
                startValue={currentDraft.start || ""}
                endValue={currentDraft.end || ""}
                onChange={({ start, end }) => {
                  updateDraft("start", start);
                  updateDraft("end", end);
                }}
                startRequired
                endRequired
                allowSameDay
                startLabel="Saída"
                endLabel="Chegada"
                aria-label="Período da viagem"
              />
            </div>
            <label className="field">
              <span className="field-label">Orçamento inicial (opcional)</span>
              <div className="input-prefix"><span>R$</span><input name="budget" inputMode="decimal" placeholder="0,00" value={currentDraft.budget || ""} onChange={(event) => updateDraft("budget", event.target.value)} /></div>
            </label>
            <div className="field">
              <span className="field-label">Status da viagem</span>
              <SelectField
                name="status"
                required
                aria-label="Status da viagem"
                value={currentDraft.status || "planning"}
                onChange={(next) => updateDraft("status", next)}
                options={TRIP_STATUS_OPTIONS}
              />
            </div>
            {error && <p className="form-error">{error}</p>}
            <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => closeDialog(true)}>Cancelar</button><button className="primary-button" disabled={busy}>{busy ? "Salvando…" : editingTrip ? "Salvar alterações" : "Criar viagem"}</button></div>
          </form>
        )}
        {modal === "invite" && (
          <form className="app-form" onSubmit={submitInvite}>
            <div className="field">
              <span className="field-label">Viagem</span>
              <SelectField
                name="tripId"
                required
                aria-label="Viagem"
                value={currentDraft.tripId || ""}
                onChange={(next) => updateDraft("tripId", next)}
                options={tripSelectOptions}
                placeholder="Selecione a viagem"
              />
            </div>
            <label className="field">
              <span className="field-label">E-mail do usuário</span>
              <input data-dialog-initial-focus className="field-control" name="email" type="email" placeholder="viajante@email.com" value={currentDraft.email || ""} onChange={(event) => updateDraft("email", event.target.value)} required />
            </label>
            <fieldset className="permission-fieldset">
              <legend className="field-label">Permissão na viagem</legend>
              <div className="permission-tile-grid">
                <label className={`permission-tile ${(currentDraft.permission || "viewer") === "viewer" ? "selected" : ""}`}>
                  <input
                    type="radio"
                    name="permission"
                    value="viewer"
                    checked={(currentDraft.permission || "viewer") === "viewer"}
                    onChange={(event) => updateDraft("permission", event.target.value)}
                    className="sr-only"
                  />
                  <div className="permission-tile-header">
                    <div className="permission-tile-icon viewer" aria-hidden="true">👁</div>
                    <div className="permission-tile-badge">{(currentDraft.permission || "viewer") === "viewer" ? "✓" : ""}</div>
                  </div>
                  <div className="permission-tile-body">
                    <strong>Pode visualizar</strong>
                    <small>Acompanha o roteiro, reservas e custos da viagem.</small>
                  </div>
                </label>
                <label className={`permission-tile ${currentDraft.permission === "editor" ? "selected" : ""}`}>
                  <input
                    type="radio"
                    name="permission"
                    value="editor"
                    checked={currentDraft.permission === "editor"}
                    onChange={(event) => updateDraft("permission", event.target.value)}
                    className="sr-only"
                  />
                  <div className="permission-tile-header">
                    <div className="permission-tile-icon editor" aria-hidden="true">✏</div>
                    <div className="permission-tile-badge">{currentDraft.permission === "editor" ? "✓" : ""}</div>
                  </div>
                  <div className="permission-tile-body">
                    <strong>Pode editar</strong>
                    <small>Cadastra e altera roteiros, reservas e viajantes.</small>
                  </div>
                </label>
              </div>
            </fieldset>
            <p className="form-note">O acesso só será liberado depois que o usuário aceitar o convite.</p>
            {error && <p className="form-error">{error}</p>}
            <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => closeDialog(true)}>Cancelar</button><button className="primary-button" disabled={busy || !trips.length}>{busy ? "Enviando…" : "Enviar convite"}</button></div>
          </form>
        )}
        </div>
        )}
        {modal === "booking" && (
          <form className="app-form booking-form modal-form-shell" onSubmit={submitBooking} noValidate>
            <div className="modal-body">
            <section className="form-section">
              <header className="form-section-header">
                <h3>Contexto</h3>
                <p>A qual viagem esta reserva pertence</p>
              </header>
              <div className="field">
                <span className="field-label">Viagem</span>
                <SelectField
                  name={editingBooking ? undefined : "tripId"}
                  required
                  aria-label="Viagem da reserva"
                  value={currentDraft.tripId || ""}
                  disabled={Boolean(editingBooking)}
                  onChange={(next) => updateDraft("tripId", next)}
                  options={tripSelectOptions}
                  placeholder="Selecione a viagem"
                />
              </div>
              {editingBooking && <input type="hidden" name="tripId" value={currentDraft.tripId || ""} />}
            </section>

            <section className="form-section">
              <header className="form-section-header">
                <h3>Tipo da reserva</h3>
                <p>Escolha o que melhor descreve o item</p>
              </header>
              <input type="hidden" name="category" value={bookingType} />
              <div className="category-tiles" role="group" aria-label="Tipo de reserva">
                {BOOKING_CATEGORY_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={`category-tile cat-${option.value} ${bookingType === option.value ? "selected" : ""}`}
                    aria-pressed={bookingType === option.value}
                    onClick={() => updateDraft("category", option.value)}
                  >
                    <span className="category-tile-icon" aria-hidden="true">
                      <ReservationCategoryIcon category={option.value} />
                    </span>
                    <span>{option.label}</span>
                  </button>
                ))}
              </div>
              <label className="field">
                <span className="field-label">Descrição</span>
                <input
                  data-dialog-initial-focus
                  className="field-control"
                  name="title"
                  minLength={2}
                  maxLength={160}
                  placeholder={bookingType === "flight" ? "Companhia e trecho" : "Nome do fornecedor ou reserva"}
                  value={currentDraft.title || ""}
                  onChange={(event) => updateDraft("title", event.target.value)}
                  required
                />
              </label>
            </section>

            <section className="form-section">
              <header className="form-section-header">
                <h3>Período</h3>
                <p>
                  {bookingType === "lodging"
                    ? "Escolha check-in e check-out no mesmo calendário"
                    : bookingType === "car_rental"
                      ? "Escolha retirada e devolução no mesmo calendário"
                      : "Selecione início e fim no mesmo calendário"}
                </p>
              </header>
              <div className="field">
                <span className="field-label">
                  {bookingType === "lodging" ? "Check-in e check-out" : bookingType === "car_rental" ? "Retirada e devolução" : "Início e fim"}
                </span>
                <DateRangeField
                  startName="start"
                  endName="end"
                  startValue={currentDraft.start || ""}
                  endValue={currentDraft.end || ""}
                  onChange={({ start, end }) => {
                    updateDraft("start", start);
                    updateDraft("end", end);
                  }}
                  startRequired
                  allowSameDay={bookingType !== "lodging"}
                  min={trips.find((trip) => trip.id === (currentDraft.tripId || initialTripId))?.startsOn}
                  max={trips.find((trip) => trip.id === (currentDraft.tripId || initialTripId))?.endsOn}
                  startLabel={bookingType === "lodging" ? "Check-in" : bookingType === "car_rental" ? "Retirada" : "Início"}
                  endLabel={bookingType === "lodging" ? "Check-out" : bookingType === "car_rental" ? "Devolução" : "Fim"}
                  categoryHint={bookingType}
                  aria-label="Período da reserva"
                />
              </div>
            </section>

            <section className="form-section">
              <header className="form-section-header">
                <h3>Pagamento</h3>
                <p>Valor em reais ou equivalente em milhas</p>
              </header>
              <fieldset className="payment-toggle">
                <legend className="field-label">Forma de pagamento</legend>
                <button type="button" className={paymentType === "cash" ? "selected" : ""} onClick={() => updateDraft("paymentType", "cash")}>Em reais</button>
                <button type="button" className={paymentType === "miles" ? "selected" : ""} onClick={() => updateDraft("paymentType", "miles")}>Com milhas</button>
              </fieldset>
              {paymentType === "cash" ? (
                <label className="field">
                  <span className="field-label">Valor</span>
                  <div className="input-prefix"><span>R$</span><input name="cashAmount" inputMode="decimal" placeholder="0,00" value={currentDraft.cashAmount || ""} onChange={(event) => updateDraft("cashAmount", event.target.value)} required /></div>
                </label>
              ) : (
                <div className="form-grid three">
                  <label className="field">
                    <span className="field-label">Milhas</span>
                    <input className="field-control" name="miles" inputMode="numeric" placeholder="42.000" value={currentDraft.miles || ""} onChange={(event) => updateDraft("miles", event.target.value)} required />
                  </label>
                  <label className="field">
                    <span className="field-label">Custo do milheiro</span>
                    <div className="input-prefix"><span>R$</span><input name="mileCost" inputMode="decimal" placeholder="28,00" value={currentDraft.mileCost || ""} onChange={(event) => updateDraft("mileCost", event.target.value)} required /></div>
                  </label>
                  <label className="field">
                    <span className="field-label">Taxas</span>
                    <div className="input-prefix"><span>R$</span><input name="fees" inputMode="decimal" placeholder="0,00" value={currentDraft.fees || ""} onChange={(event) => updateDraft("fees", event.target.value)} /></div>
                  </label>
                </div>
              )}
              {paymentType === "miles" && currentDraft.miles && currentDraft.mileCost && (
                <div className="cost-preview">
                  <small>Valor equivalente</small>
                  <strong>{moneyWithCents.format(calculateMilesTotalCents(
                    Number(currentDraft.miles.replace(/\D/g, "")),
                    parseMoneyToCents(currentDraft.mileCost),
                    parseMoneyToCents(currentDraft.fees) || 0,
                  ) / 100)}</strong>
                  <span>{currentDraft.miles} milhas × {moneyWithCents.format((parseMoneyToCents(currentDraft.mileCost) || 0) / 100)}/milheiro{currentDraft.fees ? ` + ${moneyWithCents.format((parseMoneyToCents(currentDraft.fees) || 0) / 100)} em taxas` : ""}</span>
                </div>
              )}
              <div className="form-grid">
                <label className="field">
                  <span className="field-label">Estado</span>
                  <select className="field-control" name="status" value={currentDraft.status || "planned"} onChange={(event) => updateDraft("status", event.target.value)}>
                    {BOOKING_STATUS_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Cancelamento grátis até</span>
                  <DateField
                    name="cancelUntil"
                    value={currentDraft.cancelUntil || ""}
                    onChange={(next) => updateDraft("cancelUntil", next)}
                    aria-label="Cancelamento grátis até"
                  />
                </label>
              </div>
            </section>

            <section className="form-section">
              <header className="form-section-header">
                <h3>Link e comprovante</h3>
                <p>Anúncio do hotel/Airbnb, locadora ou PDF/imagem</p>
              </header>
              <div className="form-grid">
                <label className="field">
                  <span className="field-label">Nome do link (alias)</span>
                  <input
                    className="field-control"
                    name="externalUrlLabel"
                    maxLength={80}
                    placeholder="Ex.: Airbnb Alpine, Hotel Plaza…"
                    value={currentDraft.externalUrlLabel || ""}
                    onChange={(event) => updateDraft("externalUrlLabel", event.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">URL do anúncio</span>
                  <input
                    className="field-control"
                    name="externalUrl"
                    type="url"
                    inputMode="url"
                    placeholder="https://www.airbnb.com.br/rooms/…"
                    value={currentDraft.externalUrl || ""}
                    onChange={(event) => updateDraft("externalUrl", event.target.value)}
                  />
                </label>
              </div>
              <small className="field-help">O alias aparece na lista; a URL completa só abre ao clicar.</small>
              {editingBooking && editingBooking.attachments.length > 0 && (
                <div className="existing-attachments" aria-label="Comprovantes salvos">
                  <div className="attachment-section-heading">
                    <span>Comprovantes salvos</span>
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
                </div>
              )}
              <div className="attachment-picker">
                <label className="file-field">
                  <span className="upload-icon" aria-hidden="true">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                      <path d="M12 16V5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                      <path d="m8 9 4-4 4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M5 19h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                    </svg>
                  </span>
                  <span>
                    <strong>{selectedFile ? "Trocar comprovante" : "Selecionar comprovante"}</strong>
                    <small>Arraste mentalmente: clique para escolher o arquivo</small>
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
                  <article className="file-chip selected-file-chip" aria-live="polite">
                    <span className={`file-chip-icon ${selectedFile.type.startsWith("image/") ? "image" : "pdf"} has-preview`} aria-hidden="true">
                      {selectedFilePreview
                        ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={selectedFilePreview} alt="" />
                        )
                        : selectedFile.type === "application/pdf" ? <PdfDocumentIcon /> : <ImageFallbackIcon />}
                    </span>
                    <div className="file-chip-body">
                      <strong>{selectedFile.name}</strong>
                      <span>{formatFileSize(selectedFile.size)} · Pronto para enviar ao salvar</span>
                    </div>
                    <div className="file-chip-actions">
                      <button type="button" className="remove-attachment" onClick={clearSelectedFile}>Remover</button>
                    </div>
                  </article>
                )}
              </div>
            </section>

            {error && <p className="form-error">{error}</p>}
            </div>
            <div className={`booking-modal-footer${confirmDeleteBooking ? " is-confirming-delete" : ""}`}>
              {confirmDeleteBooking && editingBooking && (
                <div className="delete-impact-box booking-delete-impact" role="alert">
                  <span className="impact-icon" aria-hidden="true">⚠️</span>
                  <div>
                    <strong>Excluir “{editingBooking.title}”?</strong>
                    <p>
                      {editingBooking.attachments.length > 0
                        ? `A reserva${editingBooking.attachments.length === 1 ? " e o comprovante" : ` e os ${editingBooking.attachments.length} comprovantes`} serão removidos permanentemente. Os totais da viagem serão atualizados.`
                        : "A reserva será removida permanentemente e os totais da viagem serão atualizados."}
                    </p>
                  </div>
                </div>
              )}
              <div className="modal-actions booking-modal-actions">
                {editingBooking && (
                  <button
                    type="button"
                    className={confirmDeleteBooking ? "danger-button" : "secondary-button danger-outline-button"}
                    disabled={busy}
                    onClick={() => {
                      if (confirmDeleteBooking) void performDeleteBooking();
                      else {
                        setError("");
                        setConfirmDeleteBooking(true);
                      }
                    }}
                  >
                    {busy && confirmDeleteBooking
                      ? "Excluindo…"
                      : confirmDeleteBooking
                        ? "Sim, excluir"
                        : "Excluir reserva"}
                  </button>
                )}
                <span className="modal-actions-spacer" />
                {confirmDeleteBooking ? (
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={busy}
                    onClick={() => setConfirmDeleteBooking(false)}
                  >
                    Manter reserva
                  </button>
                ) : (
                  <>
                    <button type="button" className="secondary-button" onClick={() => closeDialog(true)}>Cancelar</button>
                    <button className="primary-button" disabled={busy || !trips.length}>
                      {busy ? selectedFile ? "Enviando comprovante…" : "Salvando…" : editingBooking ? "Salvar alterações" : "Salvar reserva"}
                    </button>
                  </>
                )}
              </div>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}

function ConfirmDeleteTripDialog({
  trip,
  reservationCount,
  onClose,
  onConfirm,
  busy,
  error,
}: {
  trip: Trip;
  reservationCount: number;
  onClose: () => void;
  onConfirm: () => void;
  busy: boolean;
  error?: string;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  useDialogFocus(dialogRef, trip.id);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onClose]);

  return (
    <div className="modal-backdrop" role="presentation">
      <section
        ref={dialogRef}
        tabIndex={-1}
        className="modal-card modal-card-danger"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-trip-title"
      >
        <div className="modal-header">
          <div>
            <p className="eyebrow danger-eyebrow">AÇÃO DESTRUTIVA</p>
            <h2 id="delete-trip-title">Excluir viagem?</h2>
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Fechar">×</button>
        </div>
        <div className="modal-body">
          <p className="delete-warning-text">
            Tem certeza que deseja excluir permanentemente a viagem <strong>{trip.title}</strong> ({trip.destination})?
          </p>
          <div className="delete-impact-box">
            <span className="impact-icon" aria-hidden="true">⚠️</span>
            <div>
              <strong>Esta ação é irreversível.</strong>
              <p>
                {reservationCount > 0
                  ? `Todas as ${reservationCount} ${reservationCount === 1 ? "reserva" : "reservas"}, comprovantes e convites desta viagem serão removidos.`
                  : "Todos os dados e convites desta viagem serão permanentemente removidos."}
              </p>
            </div>
          </div>
          {error && <p className="form-error">{error}</p>}
          <div className="modal-actions">
            <button type="button" data-dialog-initial-focus className="secondary-button" onClick={onClose} disabled={busy}>
              Cancelar
            </button>
            <button type="button" className="danger-button" onClick={onConfirm} disabled={busy}>
              {busy ? "Excluindo…" : "Sim, excluir viagem"}
            </button>
          </div>
        </div>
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
  const [itineraryStops, setItineraryStops] = useState<ItineraryStop[]>([]);
  const [itineraryDialog, setItineraryDialog] = useState<ItineraryDialogState | null>(null);
  const [shoppingLists, setShoppingLists] = useState<ShoppingList[]>([]);
  const [shoppingDialog, setShoppingDialog] = useState<ShoppingDialogState | null>(null);
  const [invitations, setInvitations] = useState<InvitationItem[]>([]);
  const [notice, setNotice] = useState("");
  const [attachmentPreview, setAttachmentPreview] = useState<{ attachment: BookingAttachment; signedUrl: string } | null>(null);
  const [tripToDelete, setTripToDelete] = useState<Trip | null>(null);
  const [deleteTripBusy, setDeleteTripBusy] = useState(false);
  const [deleteTripError, setDeleteTripError] = useState("");

  const loadTrips = useCallback(async (currentUserId: string) => {
    const bookingsSelect =
      "id,category,title,provider,starts_at,ends_at,status,payment_kind,cash_amount_cents,miles_amount,mile_thousand_cost_cents,fees_cents,free_cancellation_until,external_url,updated_at,booking_attachments(id,storage_path,file_name,content_type,size_bytes,created_at)";
    const bookingsSelectLegacy =
      "id,category,title,provider,starts_at,ends_at,status,payment_kind,cash_amount_cents,miles_amount,mile_thousand_cost_cents,fees_cents,free_cancellation_until,updated_at,booking_attachments(id,storage_path,file_name,content_type,size_bytes,created_at)";
    const tripSelect = (bookingsFields: string) =>
      `id,owner_id,title,destination,description,starts_on,ends_on,status,budget_cents,updated_at,trip_members(user_id,role),bookings(${bookingsFields})`;

    let { data, error } = await supabase
      .from("trips")
      .select(tripSelect(bookingsSelect))
      .order("starts_on", { ascending: true });

    // Before migration 202607270001 is applied, external_url is unknown.
    if (error && /external_url/i.test(error.message)) {
      ({ data, error } = await supabase
        .from("trips")
        .select(tripSelect(bookingsSelectLegacy))
        .order("starts_on", { ascending: true }));
    }

    if (error) {
      setNotice(error.message);
      return;
    }

    // Supabase cannot infer nested relations from a dynamically composed select.
    // Keep the runtime query flexible while type-checking the shape we consume below.
    const tripRows = (data || []) as unknown as TripRow[];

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
    setReservationItems(tripRows.flatMap((trip) => (trip.bookings || []).map((booking) => {
      const valueCents = booking.payment_kind === "miles"
        ? calculateMilesTotalCents(booking.miles_amount, booking.mile_thousand_cost_cents, booking.fees_cents || 0)
        : (booking.cash_amount_cents || 0) + (booking.fees_cents || 0);
      const startsOn = toDateOnly(booking.starts_at);
      const endsOn = toDateOnly(booking.ends_at);
      const period = formatBookingPeriod(booking.category, startsOn, endsOn, trip.title);
      const cancelAt = booking.free_cancellation_until;
      const cancel = cancelAt
        ? `Grátis até ${new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", timeZone: "UTC" }).format(new Date(toDateOnly(cancelAt) ? `${toDateOnly(cancelAt)}T12:00:00Z` : cancelAt)).replace(".", "")}`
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
        detail: period.detailLine,
        tripTitle: trip.title,
        periodSummary: period.summary,
        durationLabel: period.durationLabel,
        checkInLabel: period.checkInLabel,
        checkOutLabel: period.checkOutLabel,
        externalUrl: ("external_url" in booking ? booking.external_url : null) || null,
        externalUrlLabel: booking.provider || null,
        value: money.format(valueCents / 100),
        paymentDetail: booking.payment_kind === "miles"
          ? `${milesDetail}${booking.fees_cents ? ` + ${money.format(booking.fees_cents / 100)} em taxas` : ""}`
          : "",
        valueCents,
        startsOn,
        endsOn,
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
    setTrips(tripRows.map((trip, index) => {
      const totalCents = (trip.bookings || []).reduce((sum, booking) => {
        if (booking.status === "cancelled") return sum;
        const bookingTotal = booking.payment_kind === "miles"
          ? calculateMilesTotalCents(booking.miles_amount, booking.mile_thousand_cost_cents, booking.fees_cents || 0)
          : (booking.cash_amount_cents || 0) + (booking.fees_cents || 0);
        return sum + bookingTotal;
      }, 0);
      const statusKey = (TRIP_STATUS_OPTIONS.some((option) => option.value === trip.status)
        ? trip.status
        : "planning") as TripStatus;
      return {
        id: trip.id,
        title: trip.title,
        destination: trip.destination,
        description: trip.description || "",
        dates: formatTripDates(trip.starts_on, trip.ends_on),
        status: tripStatusLabel(statusKey),
        statusKey,
        budgetCents: trip.budget_cents,
        total: Math.round(totalCents / 100),
        accent: accents[index % accents.length],
        startsOn: trip.starts_on,
        endsOn: trip.ends_on,
        updatedAt: trip.updated_at,
        travelerCount: Math.max(1, trip.trip_members?.length || 0),
        canEdit: trip.owner_id === currentUserId || trip.trip_members?.some((member) => member.user_id === currentUserId && (member.role === "owner" || member.role === "editor")),
        isOwner: trip.owner_id === currentUserId,
      };
    }));

    const tripPermissions = new Map(
      tripRows.map((trip) => [
        trip.id,
        trip.owner_id === currentUserId
          || trip.trip_members?.some((member) => member.user_id === currentUserId && (member.role === "owner" || member.role === "editor"))
          || false,
      ]),
    );

    const itineraryRequest = await supabase
      .from("itinerary_stops")
      .select("id,trip_id,city_name,region,country,starts_on,ends_on,notes,source_booking_id,position,updated_at,itinerary_items(id,stop_id,source_booking_id,category,title,planned_on,planned_time,ends_on,ends_time,location_name,address,map_url,external_url,details,status,position,updated_at)")
      .order("starts_on", { ascending: true })
      .order("position", { ascending: true });

    if (itineraryRequest.error) {
      const missingItinerarySchema = itineraryRequest.error.code === "42P01"
        || /itinerary_stops|schema cache/i.test(itineraryRequest.error.message);
      setItineraryStops([]);
      if (!missingItinerarySchema) setNotice(itineraryRequest.error.message);
    } else {
      setItineraryStops((itineraryRequest.data || []).map((stop) => ({
        id: stop.id,
        tripId: stop.trip_id,
        cityName: stop.city_name,
        region: stop.region || "",
        country: stop.country || "",
        startsOn: stop.starts_on,
        endsOn: stop.ends_on,
        notes: stop.notes || "",
        sourceBookingId: stop.source_booking_id,
        position: stop.position || 0,
        updatedAt: stop.updated_at,
        canEdit: tripPermissions.get(stop.trip_id) || false,
        items: (stop.itinerary_items || []).map((item) => ({
          id: item.id,
          stopId: item.stop_id,
          sourceBookingId: item.source_booking_id || null,
          category: item.category as ItineraryItem["category"],
          title: item.title,
          plannedOn: item.planned_on || "",
          plannedTime: item.planned_time || "",
          endsOn: item.ends_on || "",
          endsTime: item.ends_time || "",
          locationName: item.location_name || "",
          address: item.address || "",
          mapUrl: item.map_url || "",
          externalUrl: item.external_url || "",
          details: item.details || "",
          status: item.status as ItineraryItem["status"],
          position: item.position || 0,
          updatedAt: item.updated_at,
        })).sort(compareItineraryItems),
      })).sort(compareItineraryStops));
    }

    const shoppingRequest = await supabase
      .from("shopping_lists")
      .select("id,trip_id,title,notes,position,shopping_items(id,list_id,title,description,category,status,priority,quantity,brand,model,size,color,sku,recipient,target_price_cents,actual_price_cents,currency,practical_notes,purchased_at,position,updated_at,shopping_item_sources(id,item_id,source_type,is_preferred,store_name,product_url,city_name,address,map_url,opening_hours,observed_price_cents,currency,availability,visit_on,delivery_destination,accepts_packages_confirmed,acceptance_from,deliver_by,estimated_delivery_days,buffer_days,purchase_by,reminder_on,tracking_code,tracking_url,notes),shopping_item_images(id,item_id,storage_path,file_name,content_type,size_bytes,width,height,is_primary,position))")
      .order("position", { ascending: true });

    if (shoppingRequest.error) {
      const missingShoppingSchema = shoppingRequest.error.code === "42P01"
        || /shopping_lists|schema cache/i.test(shoppingRequest.error.message);
      setShoppingLists([]);
      if (!missingShoppingSchema) setNotice(shoppingRequest.error.message);
    } else {
      const shoppingRows = (shoppingRequest.data || []) as unknown as ShoppingListRow[];
      const imageRows = shoppingRows.flatMap((list) =>
        list.shopping_items.flatMap((item) => item.shopping_item_images || []));
      const signedImageUrls = new Map<string, string>();
      await Promise.all(imageRows.map(async (image) => {
        const { data: signed } = await supabase.storage
          .from("shopping-images")
          .createSignedUrl(image.storage_path, 3600);
        if (signed?.signedUrl) signedImageUrls.set(image.id, signed.signedUrl);
      }));

      setShoppingLists(shoppingRows.map((list) => ({
        id: list.id,
        tripId: list.trip_id,
        title: list.title,
        notes: list.notes || "",
        position: list.position || 0,
        canEdit: tripPermissions.get(list.trip_id) || false,
        items: (list.shopping_items || []).map((item) => ({
          id: item.id,
          listId: item.list_id,
          title: item.title,
          description: item.description || "",
          category: item.category,
          status: item.status,
          priority: item.priority,
          quantity: Number(item.quantity),
          brand: item.brand || "",
          model: item.model || "",
          size: item.size || "",
          color: item.color || "",
          sku: item.sku || "",
          recipient: item.recipient || "",
          targetPriceCents: item.target_price_cents,
          actualPriceCents: item.actual_price_cents,
          currency: coerceShoppingCurrency(item.currency),
          practicalNotes: item.practical_notes || "",
          purchasedAt: item.purchased_at,
          position: item.position || 0,
          updatedAt: item.updated_at,
          sources: (item.shopping_item_sources || []).map((source) => ({
            id: source.id,
            itemId: source.item_id,
            sourceType: source.source_type,
            isPreferred: source.is_preferred,
            storeName: source.store_name || "",
            productUrl: source.product_url || "",
            cityName: source.city_name || "",
            address: source.address || "",
            mapUrl: source.map_url || "",
            openingHours: source.opening_hours || "",
            observedPriceCents: source.observed_price_cents,
            currency: coerceShoppingCurrency(source.currency),
            availability: source.availability || "",
            visitOn: source.visit_on || "",
            deliveryDestination: source.delivery_destination || "",
            acceptsPackagesConfirmed: source.accepts_packages_confirmed,
            acceptanceFrom: source.acceptance_from || "",
            deliverBy: source.deliver_by || "",
            estimatedDeliveryDays: source.estimated_delivery_days,
            bufferDays: source.buffer_days,
            purchaseBy: source.purchase_by || "",
            reminderOn: source.reminder_on || "",
            trackingCode: source.tracking_code || "",
            trackingUrl: source.tracking_url || "",
            notes: source.notes || "",
          })),
          images: (item.shopping_item_images || []).map((image) => ({
            id: image.id,
            itemId: image.item_id,
            storagePath: image.storage_path,
            fileName: image.file_name,
            contentType: image.content_type,
            sizeBytes: image.size_bytes,
            width: image.width,
            height: image.height,
            isPrimary: image.is_primary,
            position: image.position,
            signedUrl: signedImageUrls.get(image.id),
          })),
        })),
      })));
    }

    await supabase.rpc("expire_stale_trip_invitations");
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
      const invitationRows = (invitationData || []) as unknown as InvitationRow[];
      setInvitations(invitationRows.map((invitation) => {
        const invitationTrip = Array.isArray(invitation.trips) ? invitation.trips[0] : invitation.trips;
        return {
          id: invitation.id,
          tripTitle: invitationTrip?.title || "Viagem compartilhada",
          destination: invitationTrip?.destination || "Destino a definir",
          dates: invitationTrip
            ? formatTripDates(invitationTrip.starts_on, invitationTrip.ends_on)
            : "Datas a definir",
          email: invitation.invited_email,
          role: invitation.role,
          status: invitation.status,
          direction: invitation.invited_by === authData.user?.id ? "sent" : "received",
        };
      }));
    }
  }, []);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === "PASSWORD_RECOVERY") setIsRecoveringPassword(true);
      setSession(nextSession);
      if (nextSession) void loadTrips(nextSession.user.id);
      else {
        setTrips([]);
        setReservationItems([]);
        setItineraryStops([]);
        setShoppingLists([]);
        setInvitations([]);
      }
    });

    void (async () => {
      setIsRecoveringPassword(new URLSearchParams(window.location.search).get("recovery") === "1");

      try {
        const callbackSession = await consumeOAuthSessionFromUrl();
        const nextSession = callbackSession ?? (await supabase.auth.getSession()).data.session;
        setSession(nextSession);
        if (nextSession) void loadTrips(nextSession.user.id);
      } catch (error) {
        console.error("Não foi possível concluir a autenticação OAuth local.", error);
        setSession(null);
      }
    })();

    return () => data.subscription.unsubscribe();
  }, [loadTrips]);

  async function saveTrip(trip: TripDraft, tripId?: string, updatedAt?: string) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const payload = {
      title: trip.title,
      destination: trip.destination,
      description: trip.description || null,
      starts_on: trip.startsOn,
      ends_on: trip.endsOn,
      budget_cents: trip.budgetCents,
      status: trip.status,
    };

    if (tripId) {
      const existing = trips.find((candidate) => candidate.id === tripId);
      if (!existing?.canEdit) throw new Error("Você não tem permissão para editar esta viagem.");

      const reservationConflict = reservationItems.find((reservation) => {
        if (reservation.tripId !== tripId || !reservation.startsOn) return false;
        const reservationEnd = reservation.endsOn || reservation.startsOn;
        return reservation.startsOn < trip.startsOn || reservationEnd > trip.endsOn;
      });
      if (reservationConflict) {
        throw new Error(`Ajuste primeiro a reserva “${reservationConflict.title}”, pois suas datas ficariam fora do novo período da viagem.`);
      }

      const stopConflict = itineraryStops.find((stop) => (
        stop.tripId === tripId && (stop.startsOn < trip.startsOn || stop.endsOn > trip.endsOn)
      ));
      if (stopConflict) {
        throw new Error(`Ajuste primeiro a etapa “${stopConflict.cityName}”, pois suas datas ficariam fora do novo período da viagem.`);
      }

      const update = await supabase
        .from("trips")
        .update(payload)
        .eq("id", tripId)
        .eq("updated_at", updatedAt || "")
        .select("id")
        .single();
      if (update.error) throw update.error;
    } else {
      const creation = await supabase.from("trips").insert({
        ...payload,
        owner_id: session.user.id,
      });
      if (creation.error) throw creation.error;
    }

    await loadTrips(session.user.id);
    if (tripId) setSelectedTripId(tripId);
    setActive("trips");
    setNotice(
      tripId
        ? trip.status === "completed" || trip.status === "cancelled"
          ? "Alterações salvas. A viagem agora aparece em Encerradas."
          : "Alterações da viagem salvas."
        : "Viagem criada. Vamos começar o planejamento!",
    );
  }

  async function saveItineraryStop(draft: ItineraryStopDraft, stopId?: string, updatedAt?: string) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const payload = {
      trip_id: draft.tripId,
      city_name: draft.cityName,
      region: draft.region || null,
      country: draft.country || null,
      starts_on: draft.startsOn,
      ends_on: draft.endsOn,
      notes: draft.notes || null,
      source_booking_id: draft.sourceBookingId || null,
      position: draft.position || 0,
    };

    if (stopId) {
      const update = await supabase
        .from("itinerary_stops")
        .update(payload)
        .eq("id", stopId)
        .eq("updated_at", updatedAt || "")
        .select("id")
        .single();
      if (update.error) throw update.error;
    } else {
      const creation = await supabase
        .from("itinerary_stops")
        .insert({ ...payload, created_by: session.user.id });
      if (creation.error) throw creation.error;
    }

    await loadTrips(session.user.id);
    setSelectedTripId(draft.tripId);
    setActive("itinerary");
    setNotice(stopId ? "Cidade atualizada no roteiro." : "Cidade adicionada ao roteiro.");
  }

  async function saveItineraryItem(draft: ItineraryItemDraft, itemId?: string, updatedAt?: string) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const stop = itineraryStops.find((candidate) => candidate.id === draft.stopId);
    if (!stop) throw new Error("A cidade deste item não foi encontrada.");
    const payload = {
      stop_id: draft.stopId,
      category: draft.category,
      title: draft.title,
      planned_on: draft.plannedOn || null,
      planned_time: draft.plannedOn && draft.plannedTime ? draft.plannedTime : null,
      ends_on: draft.endsOn || null,
      ends_time: draft.endsOn && draft.endsTime ? draft.endsTime : null,
      source_booking_id: draft.sourceBookingId || null,
      location_name: draft.locationName || null,
      address: draft.address || null,
      map_url: draft.mapUrl || null,
      external_url: draft.externalUrl || null,
      details: draft.details || null,
      status: draft.status,
      position: draft.position || 0,
    };

    if (itemId) {
      const update = await supabase
        .from("itinerary_items")
        .update(payload)
        .eq("id", itemId)
        .eq("updated_at", updatedAt || "")
        .select("id")
        .single();
      if (update.error) throw update.error;
    } else {
      const creation = await supabase
        .from("itinerary_items")
        .insert({ ...payload, created_by: session.user.id });
      if (creation.error) throw creation.error;
    }

    await loadTrips(session.user.id);
    setSelectedTripId(stop.tripId);
    setActive("itinerary");
    setNotice(itemId ? "Atividade atualizada no roteiro." : "Atividade adicionada ao roteiro.");
  }

  async function importItineraryStops(drafts: ItineraryStopDraft[]) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    if (!drafts.length) return;
    const normalizeCity = (value: string) => value.trim().toLocaleLowerCase("pt-BR");
    const dateDistance = (left: string, right: string) => {
      const leftMs = Date.parse(`${left}T12:00:00Z`);
      const rightMs = Date.parse(`${right}T12:00:00Z`);
      return Math.abs(leftMs - rightMs) / 86400000;
    };
    const linkedBookings = await supabase
      .from("itinerary_items")
      .select("source_booking_id")
      .not("source_booking_id", "is", null);
    if (linkedBookings.error) throw linkedBookings.error;
    const importedBookingIds = new Set(
      (linkedBookings.data || [])
        .map((row) => row.source_booking_id)
        .filter((id): id is string => Boolean(id)),
    );
    const localStops = itineraryStops.map((stop) => ({ ...stop, items: [...stop.items] }));
    let importedCount = 0;

    for (const draft of drafts) {
      if (!draft.sourceBookingId || importedBookingIds.has(draft.sourceBookingId)) continue;
      if (!draft.startsOn || !draft.endsOn) {
        throw new Error(`Informe o período da hospedagem “${draft.lodgingName || draft.cityName}” antes de importar.`);
      }
      const city = normalizeCity(draft.cityName);
      const existing = localStops.find((stop) => (
        stop.tripId === draft.tripId
        && normalizeCity(stop.cityName) === city
        && stop.startsOn <= draft.endsOn
        && stop.endsOn >= draft.startsOn
      )) || localStops.find((stop) => (
        stop.tripId === draft.tripId
        && normalizeCity(stop.cityName) === city
        && (dateDistance(stop.endsOn, draft.startsOn) <= 1 || dateDistance(stop.startsOn, draft.endsOn) <= 1)
      ));

      let stopId = existing?.id || "";
      let stopStartsOn = existing?.startsOn || draft.startsOn;
      let stopEndsOn = existing?.endsOn || draft.endsOn;
      if (existing) {
        stopStartsOn = stopStartsOn < draft.startsOn ? stopStartsOn : draft.startsOn;
        stopEndsOn = stopEndsOn > draft.endsOn ? stopEndsOn : draft.endsOn;
        if (stopStartsOn !== existing.startsOn || stopEndsOn !== existing.endsOn) {
          const update = await supabase
            .from("itinerary_stops")
            .update({ starts_on: stopStartsOn, ends_on: stopEndsOn })
            .eq("id", existing.id)
            .eq("updated_at", existing.updatedAt)
            .select("id,updated_at")
            .single();
          if (update.error) throw update.error;
          existing.startsOn = stopStartsOn;
          existing.endsOn = stopEndsOn;
          existing.updatedAt = update.data.updated_at;
        }
      } else {
        const creation = await supabase
          .from("itinerary_stops")
          .insert({
            trip_id: draft.tripId,
            created_by: session.user.id,
            city_name: draft.cityName,
            region: draft.region || null,
            country: draft.country || null,
            starts_on: draft.startsOn,
            ends_on: draft.endsOn,
            notes: draft.notes || null,
            source_booking_id: null,
            position: draft.position || localStops.filter((stop) => stop.tripId === draft.tripId).length,
          })
          .select("id,trip_id,city_name,region,country,starts_on,ends_on,notes,source_booking_id,position,updated_at")
          .single();
        if (creation.error) throw creation.error;
        stopId = creation.data.id;
        const createdStop: ItineraryStop = {
          id: creation.data.id,
          tripId: creation.data.trip_id,
          cityName: creation.data.city_name,
          region: creation.data.region || "",
          country: creation.data.country || "",
          startsOn: creation.data.starts_on,
          endsOn: creation.data.ends_on,
          notes: creation.data.notes || "",
          sourceBookingId: null,
          position: creation.data.position || 0,
          updatedAt: creation.data.updated_at,
          canEdit: true,
          items: [],
        };
        localStops.push(createdStop);
      }

      const stopForItem = localStops.find((stop) => stop.id === stopId);
      const item = await supabase.from("itinerary_items").insert({
        stop_id: stopId,
        created_by: session.user.id,
        source_booking_id: draft.sourceBookingId,
        category: "lodging",
        title: draft.lodgingName || `${draft.cityName} · hospedagem`,
        planned_on: draft.startsOn,
        planned_time: draft.checkInTime || "15:00",
        ends_on: draft.endsOn,
        ends_time: draft.checkOutTime || "11:00",
        location_name: draft.lodgingType || null,
        address: draft.lodgingAddress || null,
        map_url: draft.lodgingMapUrl || null,
        details: draft.notes || null,
        status: "booked",
        position: stopForItem?.items.length || 0,
      });
      if (item.error) throw item.error;
      importedBookingIds.add(draft.sourceBookingId);
      importedCount += 1;
      if (stopForItem) stopForItem.items.push({
        id: crypto.randomUUID(),
        stopId,
        category: "lodging",
        title: draft.lodgingName || `${draft.cityName} · hospedagem`,
        plannedOn: draft.startsOn,
        plannedTime: draft.checkInTime || "15:00",
        endsOn: draft.endsOn,
        endsTime: draft.checkOutTime || "11:00",
        sourceBookingId: draft.sourceBookingId,
        locationName: draft.lodgingType || "",
        address: draft.lodgingAddress || "",
        mapUrl: draft.lodgingMapUrl || "",
        externalUrl: "",
        details: draft.notes || "",
        status: "booked",
        position: stopForItem.items.length,
        updatedAt: new Date().toISOString(),
      });
    }

    await loadTrips(session.user.id);
    setSelectedTripId(drafts[0].tripId);
    setActive("itinerary");
    setNotice(
      importedCount === 0
        ? "Essas hospedagens já estavam no roteiro."
        : `${importedCount} ${importedCount === 1 ? "hospedagem importada" : "hospedagens importadas"} para o roteiro.`,
    );
  }

  async function deleteItineraryStop(stop: ItineraryStop) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const removal = await supabase.from("itinerary_stops").delete().eq("id", stop.id);
    if (removal.error) throw removal.error;
    await loadTrips(session.user.id);
    setNotice(`Cidade "${stop.cityName}" removida do roteiro.`);
  }

  async function deleteItineraryItem(item: ItineraryItem) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const stop = itineraryStops.find((candidate) => candidate.id === item.stopId);
    const removal = await supabase.from("itinerary_items").delete().eq("id", item.id);
    if (removal.error) throw removal.error;
    await loadTrips(session.user.id);
    setNotice(`"${item.title}" removido do roteiro.`);
    if (stop) setSelectedTripId(stop.tripId);
  }

  function shoppingSourcePayload(source: Omit<ShoppingSource, "id" | "itemId" | "purchaseBy">) {
    return {
      source_type: source.sourceType,
      is_preferred: source.isPreferred,
      store_name: source.storeName || null,
      product_url: source.productUrl || null,
      city_name: source.cityName || null,
      address: source.address || null,
      map_url: source.mapUrl || null,
      opening_hours: source.openingHours || null,
      observed_price_cents: source.observedPriceCents,
      currency: coerceShoppingCurrency(source.currency),
      availability: source.availability || null,
      visit_on: source.visitOn || null,
      delivery_destination: source.deliveryDestination || null,
      accepts_packages_confirmed: source.acceptsPackagesConfirmed,
      acceptance_from: source.acceptanceFrom || null,
      deliver_by: source.deliverBy || null,
      estimated_delivery_days: source.estimatedDeliveryDays,
      buffer_days: source.bufferDays,
      reminder_on: source.reminderOn || null,
      tracking_code: source.trackingCode || null,
      tracking_url: source.trackingUrl || null,
      notes: source.notes || null,
    };
  }

  async function saveShoppingList(tripId: string, title: string, notes: string) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    if (title.length < 2) throw new Error("Informe um nome com pelo menos 2 caracteres.");
    const { error } = await supabase.from("shopping_lists").insert({
      trip_id: tripId,
      created_by: session.user.id,
      title,
      notes: notes || null,
    });
    if (error) throw error;
    await loadTrips(session.user.id);
    setSelectedTripId(tripId);
    setActive("shopping");
    setNotice(`Lista "${title}" criada.`);
  }

  async function saveShoppingSource(
    item: ShoppingItem,
    source: Omit<ShoppingSource, "id" | "itemId" | "purchaseBy">,
    editingSource?: ShoppingSource,
  ) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    if (source.isPreferred) {
      let resetQuery = supabase
        .from("shopping_item_sources")
        .update({ is_preferred: false })
        .eq("item_id", item.id);
      if (editingSource) resetQuery = resetQuery.neq("id", editingSource.id);
      const reset = await resetQuery;
      if (reset.error) throw reset.error;
    }
    if (editingSource) {
      const { error } = await supabase
        .from("shopping_item_sources")
        .update(shoppingSourcePayload(source))
        .eq("id", editingSource.id);
      if (error) throw error;
      await loadTrips(session.user.id);
      setNotice("Opção de compra atualizada.");
      return;
    }
    const { error } = await supabase.from("shopping_item_sources").insert({
      item_id: item.id,
      ...shoppingSourcePayload(source),
    });
    if (error) throw error;
    await loadTrips(session.user.id);
    setNotice("Nova opção de compra adicionada.");
  }

  async function saveShoppingItem(draft: ShoppingItemDraft, editingItem?: ShoppingItem) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const list = shoppingLists.find((candidate) => candidate.id === draft.listId);
    if (!list) throw new Error("A lista escolhida não foi encontrada.");
    const purchasedAt = draft.status === "purchased"
      ? editingItem?.purchasedAt || new Date().toISOString()
      : null;
    const itemPayload = {
      list_id: draft.listId,
      title: draft.title,
      description: draft.description || null,
      category: draft.category,
      status: draft.status,
      priority: draft.priority,
      quantity: draft.quantity,
      brand: draft.brand || null,
      model: draft.model || null,
      size: draft.size || null,
      color: draft.color || null,
      sku: draft.sku || null,
      recipient: draft.recipient || null,
      target_price_cents: draft.targetPriceCents,
      actual_price_cents: draft.actualPriceCents,
      currency: coerceShoppingCurrency(draft.currency),
      practical_notes: draft.practicalNotes || null,
      purchased_at: purchasedAt,
    };

    const existingImageCount = editingItem?.images.length || 0;
    if (existingImageCount + draft.imageFiles.length > 5) {
      throw new Error(`Este item já tem ${existingImageCount} imagem(ns). O limite total é 5.`);
    }

    // Decode and compress every image before changing persisted item fields. A
    // malformed or oversized source therefore cannot leave a partially saved edit.
    const processedImages = [];
    for (const imageFile of draft.imageFiles) {
      processedImages.push(await compressShoppingImage(imageFile, draft.legibilityMode));
    }

    let itemId = editingItem?.id || "";
    let createdItem = false;
    const uploadedPaths: string[] = [];
    const insertedImageIds: string[] = [];
    try {
      if (!editingItem) {
        const creation = await supabase
          .from("shopping_items")
          .insert({ ...itemPayload, created_by: session.user.id })
          .select("id")
          .single();
        if (creation.error) throw creation.error;
        itemId = creation.data.id;
        createdItem = true;
      }

      // A new item may include its first purchase option. Existing options are
      // edited independently and are never overwritten here.
      if (!editingItem && draft.source) {
        const sourcePayload = { item_id: itemId, ...shoppingSourcePayload(draft.source) };
        const sourceResult = await supabase.from("shopping_item_sources").insert(sourcePayload);
        if (sourceResult.error) throw sourceResult.error;
      }

      for (let index = 0; index < processedImages.length; index += 1) {
        const processed = processedImages[index];
        const path = `${list.tripId}/${itemId}/${session.user.id}/${crypto.randomUUID()}.webp`;
        const upload = await supabase.storage.from("shopping-images").upload(path, processed.file, {
          contentType: "image/webp",
          upsert: false,
        });
        if (upload.error) throw upload.error;
        uploadedPaths.push(path);
        const imageInsert = await supabase
          .from("shopping_item_images")
          .insert({
            item_id: itemId,
            storage_path: path,
            file_name: processed.file.name,
            content_type: processed.file.type,
            size_bytes: processed.file.size,
            width: processed.width,
            height: processed.height,
            is_primary: existingImageCount === 0 && index === 0,
            position: existingImageCount + index,
          })
          .select("id")
          .single();
        if (imageInsert.error) throw imageInsert.error;
        insertedImageIds.push(imageInsert.data.id);
      }

      // For edits, update fields only after every new image is safely stored. An
      // optimistic-lock conflict can then remove those uploads without changing
      // the original item.
      if (editingItem) {
        const update = await supabase
          .from("shopping_items")
          .update(itemPayload)
          .eq("id", editingItem.id)
          .eq("updated_at", editingItem.updatedAt)
          .select("id")
          .single();
        if (update.error) throw update.error;
      }
    } catch (error) {
      if (uploadedPaths.length) {
        const storageRollback = await supabase.storage.from("shopping-images").remove(uploadedPaths);
        if (storageRollback.error) {
          throw new Error(
            "O salvamento falhou e os arquivos enviados não puderam ser desfeitos. "
            + "O item foi preservado para permitir uma nova tentativa com segurança.",
          );
        }
      }

      if (createdItem) {
        const itemRollback = await supabase.from("shopping_items").delete().eq("id", itemId);
        if (itemRollback.error) {
          throw new Error("O salvamento falhou e o item parcial não pôde ser desfeito. Recarregue a lista antes de tentar novamente.");
        }
      } else if (insertedImageIds.length) {
        const metadataRollback = await supabase.from("shopping_item_images").delete().in("id", insertedImageIds);
        if (metadataRollback.error) {
          throw new Error("O salvamento falhou e os metadados das novas imagens não puderam ser desfeitos. Recarregue a lista antes de tentar novamente.");
        }
      }
      throw error;
    }

    await loadTrips(session.user.id);
    setSelectedTripId(list.tripId);
    setActive("shopping");
    setNotice(editingItem ? "Item de compra atualizado." : "Item adicionado à lista.");
  }

  async function markShoppingItemPurchased(item: ShoppingItem) {
    if (!session) {
      setNotice("Sua sessão expirou. Entre novamente.");
      return;
    }
    const { error } = await supabase
      .from("shopping_items")
      .update({ status: "purchased", purchased_at: new Date().toISOString() })
      .eq("id", item.id)
      .eq("updated_at", item.updatedAt);
    if (error) {
      setNotice(error.message);
      return;
    }
    await loadTrips(session.user.id);
    setNotice("Compra marcada como concluída. Se quiser, registre o valor em Reservas e custos.");
  }

  async function deleteShoppingItem(item: ShoppingItem) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const paths = item.images.map((image) => image.storagePath).filter(Boolean);
    if (paths.length) {
      const storageRemoval = await supabase.storage.from("shopping-images").remove(paths);
      if (storageRemoval.error) {
        throw new Error("Não foi possível remover as imagens deste item. Nada foi excluído; tente novamente.");
      }
    }
    // Storage authorization depends on the item still existing, so files must be
    // removed before the database cascade removes their authorization metadata.
    const removal = await supabase.from("shopping_items").delete().eq("id", item.id);
    if (removal.error) throw removal.error;
    setShoppingLists((prev) => prev.map((list) => ({
      ...list,
      items: list.items.filter((candidate) => candidate.id !== item.id),
    })));
    await loadTrips(session.user.id);
    setNotice(`Item "${item.title}" excluído da lista.`);
  }

  async function deleteShoppingSource(source: ShoppingSource) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const removal = await supabase.from("shopping_item_sources").delete().eq("id", source.id);
    if (removal.error) throw removal.error;
    await loadTrips(session.user.id);
    setNotice("Opção de compra removida.");
  }

  async function saveBooking(booking: BookingDraft, bookingId?: string) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const bookingTrip = trips.find((trip) => trip.id === booking.tripId);
    if (!bookingTrip) throw new Error("Selecione a viagem desta reserva.");
    if (!bookingTrip.canEdit) throw new Error("Você não tem permissão para editar esta viagem.");
    const bookingStart = toDateOnly(booking.startsAt);
    const bookingEnd = toDateOnly(booking.endsAt) || bookingStart;
    if (bookingStart && (bookingStart < bookingTrip.startsOn || bookingEnd > bookingTrip.endsOn)) {
      throw new Error("O período da reserva deve estar dentro das datas da viagem.");
    }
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
      external_url: booking.externalUrl,
      provider: booking.externalUrlLabel,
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

  async function deleteBooking(booking: ReservationItem) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    if (!booking.canEdit) throw new Error("Você não tem permissão para excluir esta reserva.");

    const storagePaths = booking.attachments.map((attachment) => attachment.storagePath).filter(Boolean);
    if (storagePaths.length) {
      const storageRemoval = await supabase.storage.from("booking-attachments").remove(storagePaths);
      if (storageRemoval.error) {
        throw new Error("Não foi possível remover os comprovantes. A reserva não foi excluída; tente novamente.");
      }
    }

    // Storage authorization depends on the booking row, so delete its files first.
    const removal = await supabase.from("bookings").delete().eq("id", booking.id);
    if (removal.error) throw removal.error;

    if (
      attachmentPreview
      && booking.attachments.some((attachment) => attachment.id === attachmentPreview.attachment.id)
    ) {
      setAttachmentPreview(null);
    }

    setReservationItems((prev) => prev.filter((item) => item.id !== booking.id));
    await loadTrips(session.user.id);
    setActive("bookings");
    setNotice(`Reserva "${booking.title}" excluída.`);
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
      const { error } = await supabase.rpc("decline_trip_invitation", { requested_invitation_id: id });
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
    document.body.style.overflow = "";
    document.documentElement.style.overflow = "";
  }

  useEffect(() => {
    if (modal || itineraryDialog || shoppingDialog) return;
    document.body.style.overflow = "";
    document.documentElement.style.overflow = "";
  }, [itineraryDialog, modal, shoppingDialog]);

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
        <Header
          active={active}
          openModal={openModal}
          openItinerary={(() => {
            if (active !== "itinerary") return undefined;
            const trip = trips.find((candidate) => candidate.id === selectedTripId) || trips[0];
            if (!trip?.canEdit) return undefined;
            return () => setItineraryDialog({ kind: "stop", trip });
          })()}
          openShopping={(() => {
            if (active !== "shopping") return undefined;
            const trip = trips.find((candidate) => candidate.id === selectedTripId) || trips[0];
            const list = shoppingLists.find((candidate) => candidate.tripId === trip?.id);
            if (!trip?.canEdit || !list) return undefined;
            return () => setShoppingDialog({ kind: "item", trip, list });
          })()}
          user={session.user}
          overviewTrip={active === "dashboard" ? (trips.find((trip) => trip.id === selectedTripId) || trips[0] || null) : null}
        />
        {active === "dashboard" && (
          <Dashboard
            trips={trips}
            reservations={reservationItems}
            selectedTripId={selectedTripId}
            setSelectedTripId={setSelectedTripId}
            viewTrip={viewTrip}
            openModal={openModal}
            previewAttachment={previewAttachment}
            downloadAttachment={downloadAttachment}
            onEditTrip={(trip) => openModal("trip", trip.id)}
            onRequestDeleteTrip={(trip) => {
              setDeleteTripError("");
              setTripToDelete(trip);
            }}
          />
        )}
        {active === "trips" && (
          <TripsView
            trips={trips}
            openModal={openModal}
            viewTrip={viewTrip}
            onRequestDeleteTrip={(trip) => {
              setDeleteTripError("");
              setTripToDelete(trip);
            }}
          />
        )}
        {active === "bookings" && <BookingsView openModal={openModal} reservations={reservationItems} trips={trips} selectedTripId={selectedTripId} setSelectedTripId={setSelectedTripId} previewAttachment={previewAttachment} downloadAttachment={downloadAttachment} />}
        {active === "itinerary" && (
          <ItineraryView
            trips={trips}
            stops={itineraryStops}
            lodgings={reservationItems
              .filter((reservation) => reservation.category === "lodging")
              .map((reservation) => {
                const provider = reservation.externalUrlLabel || "Hospedagem";
                const providerLower = provider.toLocaleLowerCase("pt-BR");
                const lodgingType = providerLower.includes("airbnb")
                  ? "Airbnb"
                  : providerLower.includes("booking")
                    ? "Apartamento / Booking.com"
                    : "Hotel";
                const mapQuery = encodeURIComponent(`${reservation.title}, ${reservation.tripTitle}`);
                return {
                  id: reservation.id,
                  tripId: reservation.tripId,
                  title: reservation.title,
                  startsOn: reservation.startsOn,
                  endsOn: reservation.endsOn,
                  provider,
                  lodgingName: reservation.title,
                  lodgingType,
                  lodgingAddress: "",
                  lodgingMapUrl: `https://www.google.com/maps/search/?api=1&query=${mapQuery}`,
                  checkInTime: "15:00",
                  checkOutTime: "11:00",
                  attachmentName: reservation.attachments[0]?.fileName || "",
                };
              })}
            selectedTripId={selectedTripId}
            setSelectedTripId={setSelectedTripId}
            openDialog={setItineraryDialog}
          />
        )}
        {active === "shopping" && (
          <ShoppingView
            trips={trips}
            lists={shoppingLists}
            selectedTripId={selectedTripId}
            setSelectedTripId={setSelectedTripId}
            openDialog={setShoppingDialog}
            markPurchased={(item) => void markShoppingItemPurchased(item)}
            registerCost={(tripId) => openModal("booking", tripId)}
          />
        )}
        {active === "invites" && <InvitesView openModal={openModal} invitations={invitations} respond={respondToInvitation} />}
      </main>
      <nav className="mobile-nav" aria-label="Navegação móvel">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              className={active === item.id ? "active" : ""}
              onClick={() => navigateFromMenu(item.id)}
            >
              <span>
                <Icon size={18} strokeWidth={1.8} />
              </span>
              <small>{item.label.split(" ")[0]}</small>
            </button>
          );
        })}
      </nav>
      {modal && (
        <ModalDialog
          key={`${modal}:${modalTripId}:${modalBookingId}`}
          modal={modal}
          close={closeModal}
          initialTripId={modalTripId}
          editingBooking={reservationItems.find((reservation) => reservation.id === modalBookingId) || null}
          draftOwnerId={session.user.id}
          trips={trips}
          saveTrip={saveTrip}
          saveBooking={saveBooking}
          deleteBooking={deleteBooking}
          sendInvite={sendInvite}
          previewAttachment={previewAttachment}
          downloadAttachment={downloadAttachment}
          removeAttachment={removeAttachment}
        />
      )}
      {itineraryDialog && (
        <ItineraryDialog
          key={`${itineraryDialog.kind}:${
            itineraryDialog.kind === "stop"
              ? itineraryDialog.stop?.id || itineraryDialog.trip.id
              : itineraryDialog.kind === "item"
                ? itineraryDialog.item?.id || `${itineraryDialog.stop.id}:${itineraryDialog.defaultPlannedOn || ""}`
                : itineraryDialog.trip.id
          }`}
          dialog={itineraryDialog}
          close={() => setItineraryDialog(null)}
          saveStop={saveItineraryStop}
          saveItem={saveItineraryItem}
          importStops={importItineraryStops}
          deleteStop={deleteItineraryStop}
          deleteItem={deleteItineraryItem}
        />
      )}
      {shoppingDialog && (
        <ShoppingDialog
          key={`${shoppingDialog.kind}:${
            shoppingDialog.kind === "list"
              ? shoppingDialog.trip.id
              : shoppingDialog.kind === "source"
                ? `${shoppingDialog.item.id}:${shoppingDialog.source?.id || "new"}`
                : shoppingDialog.item?.id || `new:${shoppingDialog.list.id}`
          }`}
          dialog={shoppingDialog}
          trips={trips}
          lists={shoppingLists}
          close={() => setShoppingDialog(null)}
          openDialog={setShoppingDialog}
          saveList={saveShoppingList}
          saveItem={saveShoppingItem}
          saveSource={saveShoppingSource}
          deleteItem={deleteShoppingItem}
          deleteSource={deleteShoppingSource}
        />
      )}
      {attachmentPreview && (
        <AttachmentPreviewDialog
          attachment={attachmentPreview.attachment}
          signedUrl={attachmentPreview.signedUrl}
          close={() => setAttachmentPreview(null)}
          download={downloadAttachment}
        />
      )}
      {tripToDelete && (
        <ConfirmDeleteTripDialog
          trip={tripToDelete}
          reservationCount={reservationItems.filter((r) => r.tripId === tripToDelete.id).length}
          onClose={() => {
            if (!deleteTripBusy) {
              setTripToDelete(null);
              setDeleteTripError("");
            }
          }}
          onConfirm={async () => {
            if (!tripToDelete) return;
            setDeleteTripBusy(true);
            setDeleteTripError("");
            try {
              const bookingPaths = reservationItems
                .filter((reservation) => reservation.tripId === tripToDelete.id)
                .flatMap((reservation) => reservation.attachments.map((attachment) => attachment.storagePath))
                .filter(Boolean);
              const shoppingPaths = shoppingLists
                .filter((list) => list.tripId === tripToDelete.id)
                .flatMap((list) => list.items.flatMap((item) => item.images.map((image) => image.storagePath)))
                .filter(Boolean);

              if (bookingPaths.length) {
                const storageRemoval = await supabase.storage.from("booking-attachments").remove(bookingPaths);
                if (storageRemoval.error) {
                  throw new Error("Não foi possível remover os comprovantes da viagem. Nada foi excluído; tente novamente.");
                }
              }
              if (shoppingPaths.length) {
                const storageRemoval = await supabase.storage.from("shopping-images").remove(shoppingPaths);
                if (storageRemoval.error) {
                  throw new Error("Não foi possível remover as imagens de compras. A viagem não foi excluída; tente novamente.");
                }
              }

              // Both Storage policies consult records that the trip cascade removes.
              // Clean the private objects while those authorization rows still exist.
              const { error } = await supabase.from("trips").delete().eq("id", tripToDelete.id);
              if (error) throw error;

              const deletedId = tripToDelete.id;
              const deletedTitle = tripToDelete.title;
              setTrips((prev) => prev.filter((t) => t.id !== deletedId));
              setReservationItems((prev) => prev.filter((r) => r.tripId !== deletedId));
              setItineraryStops((prev) => prev.filter((stop) => stop.tripId !== deletedId));
              setShoppingLists((prev) => prev.filter((list) => list.tripId !== deletedId));
              if (selectedTripId === deletedId) {
                setSelectedTripId("");
              }
              setNotice(`Viagem "${deletedTitle}" excluída com sucesso.`);
              setTripToDelete(null);
            } catch (err) {
              setDeleteTripError(explainAppError(err));
            } finally {
              setDeleteTripBusy(false);
            }
          }}
          busy={deleteTripBusy}
          error={deleteTripError}
        />
      )}
    </div>
  );
}
