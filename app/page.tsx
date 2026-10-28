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
import { supabase, supabaseReadOnlyMode } from "@/lib/supabase";
import { authErrorMessage } from "@/lib/auth-errors";
import { clearSessionFormDraftsForOwner } from "@/lib/session-form-draft";
import { startAuthSession } from "@/features/auth/session";
import { BrandMark } from "@/components/brand-mark";
import { ModalDialog } from "@/components/modal-dialog";
import { AuthScreen, PasswordRecoveryScreen } from "@/features/auth/screens";
import { explainAppError, validateAttachmentInput, validateBookingInput, validateTripInput } from "@/lib/validation";
import { calculateMilesTotalCents, centsToInputValue, parseMoneyToCents } from "@/lib/money";
import {
  calculateBookingEquivalentCents,
  type BookingCostStatus,
  type BookingPaymentStatus,
} from "@/lib/booking-finance";
import { DateField } from "@/lib/date-field";
import { DateRangeField } from "@/lib/date-range-field";
import { SelectField } from "@/lib/select-field";
import { toDateOnly } from "@/lib/dates";
import { fetchTripInvitations } from "@/features/collaboration/data";
import {
  createTripInvitation,
  respondToTripInvitation,
  revokeTripInvitation,
} from "@/features/collaboration/mutations";
import { InviteForm } from "@/features/collaboration/invite-form";
import { VersionedDraftNotice } from "@/features/forms/versioned-draft-notice";
import { InvitesView, type InvitationItem } from "@/features/collaboration/view";
import {
  deleteBookingWithAttachments,
  removeBookingAttachment as removePersistedBookingAttachment,
  saveBookingAttachment as persistBookingAttachment,
  saveBookingRecord as persistBookingRecord,
} from "@/features/bookings/mutations";
import { createBookingAttachmentSignedUrl } from "@/features/bookings/data";
import { ReservationCategoryIcon } from "@/features/bookings/row";
import { BookingsView } from "@/features/bookings/view";
import { BookingForm } from "@/features/bookings/booking-form";
import {
  AttachmentCard,
  AttachmentPreviewDialog,
  formatFileSize,
  ImageFallbackIcon,
  PdfDocumentIcon,
} from "@/features/bookings/attachments";
import {
  mapBookingRowToReservationItem,
  summarizeReservations,
  type BookingAttachment,
  type ReservationItem,
} from "@/features/bookings/model";
import { fetchItineraryStops } from "@/features/itinerary/data";
import {
  deleteItineraryItem as removeItineraryItem,
  deleteItineraryStop as removeItineraryStop,
  importLodgingItems as persistLodgingItems,
  saveItineraryItem as persistItineraryItem,
  saveItineraryStop as persistItineraryStop,
} from "@/features/itinerary/mutations";
import {
  createShoppingImageUrlMap,
  fetchShoppingLists,
} from "@/features/shopping/data";
import {
  createShoppingList as persistShoppingList,
  deleteShoppingItem as removeShoppingItem,
  deleteShoppingSource as removeShoppingSource,
  markShoppingItemPurchased as persistShoppingItemPurchased,
  saveShoppingSource as persistShoppingSource,
  saveShoppingItem as persistShoppingItem,
} from "@/features/shopping/mutations";
import {
  fetchTripsWithBookings,
} from "@/features/trips/data";
import { TripsView } from "@/features/trips/view";
import { TripForm } from "@/features/trips/trip-form";
import { Dashboard } from "@/features/trips/dashboard";
import { ConfirmDeleteTripDialog } from "@/features/trips/confirm-delete-dialog";
import { TripDeletionRecoveryNotice } from "@/features/trips/deletion-recovery-notice";
import type { Trip, TripDraft, TripStatus } from "@/features/trips/model";
import {
  deleteTripWithPrivateFiles,
  resumePendingTripDeletions,
  saveTripRecord as persistTripRecord,
} from "@/features/trips/mutations";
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
import {
  parseNavigationLocation,
  serializeNavigationLocation,
  type NavigationItineraryCategory,
  type NavigationView,
} from "@/lib/navigation";
import {
  abortTripDataRequests,
  beginTripDataRequest,
  isTripDataRequestCurrent,
  mergeTripDataForTrips,
  normalizeTripIds,
  shouldLoadTripData,
  type TripDataAbortControllers,
  type TripDataScope,
  type TripDataResource,
} from "@/lib/trip-data-scope";
import {
  coerceShoppingCurrency,
  type ShoppingItem,
  type ShoppingItemDraft,
  type ShoppingList,
  type ShoppingSource,
} from "@/lib/shopping";
import {
  getVersionedFormDraftChanges,
  resolveVersionedFormDraft,
  staleVersionedFormDraftKey,
} from "@/lib/versioned-form-draft";

type View = NavigationView;
type Modal = "trip" | "booking" | "invite" | null;
type OpenModal = (modal: Exclude<Modal, null>, tripId?: string, bookingId?: string) => void;
type FormDrafts = Record<string, Record<string, string>>;

const FORM_DRAFT_FIELD_LABELS: Record<string, string> = {
  title: "Nome / título",
  destination: "Destino",
  description: "Descrição",
  start: "Data inicial",
  end: "Data final",
  status: "Status",
  budget: "Orçamento",
  category: "Categoria",
  paymentType: "Forma de pagamento",
  costStatus: "Estado do custo",
  cashAmount: "Valor em dinheiro",
  miles: "Milhas",
  mileCost: "Custo do milheiro",
  fees: "Taxas",
  paymentStatus: "Pagamento",
  refundAmount: "Reembolso",
  disbursedAmount: "Valor desembolsado",
  cancelUntil: "Cancelamento gratuito até",
  externalUrl: "Link externo",
  externalUrlLabel: "Rótulo do link",
  confirmationCode: "Código de confirmação",
  cancellationPolicy: "Política de cancelamento",
  notes: "Observações",
};

const FORM_DRAFTS_KEY = "partiu:form-drafts";
const FORM_DRAFTS_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const EMPTY_FORM_DRAFTS: FormDrafts = { trip: {}, "booking:new": {}, invite: {} };
const LOCAL_SUPABASE_READ_ONLY_MESSAGE = "Esta sessão local usa um Supabase hospedado em modo somente leitura. Para testar gravações, use uma base local ou de homologação.";

function createClientRequestId() {
  if (typeof globalThis.crypto?.randomUUID === "function") return globalThis.crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16);
    return (character === "x" ? random : (random & 0x3) | 0x8).toString(16);
  });
}

function readFormDrafts(ownerId: string): FormDrafts {
  if (typeof window === "undefined") return EMPTY_FORM_DRAFTS;
  try {
    const key = `${FORM_DRAFTS_KEY}:${ownerId}`;
    const parsed = JSON.parse(window.sessionStorage.getItem(key) || "{}");
    if (
      typeof parsed?.savedAt === "number"
      && Date.now() - parsed.savedAt > FORM_DRAFTS_TTL_MS
    ) {
      window.sessionStorage.removeItem(key);
      return EMPTY_FORM_DRAFTS;
    }
    const saved = parsed && typeof parsed === "object" && "value" in parsed
      ? parsed.value
      : parsed;
    if (!saved || typeof saved !== "object") return EMPTY_FORM_DRAFTS;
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
    window.sessionStorage.setItem(
      `${FORM_DRAFTS_KEY}:${ownerId}`,
      JSON.stringify({ savedAt: Date.now(), value: drafts }),
    );
  } catch {
    // O formulário continua funcional mesmo quando o navegador bloqueia o armazenamento da sessão.
  }
}

type BookingDraft = {
  tripId: string;
  category: string;
  title: string;
  startsAt: string | null;
  endsAt: string | null;
  paymentKind: "cash" | "miles";
  costStatus: BookingCostStatus;
  cashAmountCents: number | null;
  milesAmount: number | null;
  mileThousandCostCents: number | null;
  feesCents: number;
  paymentStatus: BookingPaymentStatus;
  refundedAmountCents: number | null;
  disbursedAmountCents: number | null;
  status: string;
  freeCancellationUntil: string | null;
  externalUrl: string | null;
  externalUrlLabel: string | null;
  confirmationCode: string | null;
  cancellationPolicy: string | null;
  notes: string | null;
  file: File | null;
};

type InviteDraft = {
  tripId: string;
  email: string;
  role: "viewer" | "editor";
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

const BOOKING_STATUS_OPTIONS = [
  { value: "planned", label: "Previsto" },
  { value: "reserved", label: "Reservado" },
  { value: "paid", label: "Pago" },
  { value: "cancelled", label: "Cancelado" },
] as const;

const BOOKING_PAYMENT_STATUS_OPTIONS: { value: BookingPaymentStatus; label: string }[] = [
  { value: "unknown", label: "Não informado" },
  { value: "pending", label: "Pendente" },
  { value: "paid", label: "Pago" },
];

const BOOKING_COST_STATUS_OPTIONS: { value: BookingCostStatus; label: string }[] = [
  { value: "known", label: "Valor já informado" },
  { value: "unknown", label: "Ainda não sei o valor" },
];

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
    costStatus: booking.costStatus,
    cashAmount: centsToInputValue(booking.cashAmountCents),
    miles: booking.milesAmount ? booking.milesAmount.toLocaleString("pt-BR") : "",
    mileCost: centsToInputValue(booking.mileThousandCostCents),
    fees: centsToInputValue(booking.feesCents),
    paymentStatus: booking.paymentStatus,
    refundAmount: centsToInputValue(booking.refundedAmountCents),
    disbursedAmount: centsToInputValue(booking.disbursedAmountCents),
    status: booking.statusKey,
    cancelUntil: booking.cancelAt?.slice(0, 10) || "",
    externalUrl: booking.externalUrl || "",
    externalUrlLabel: booking.externalUrlLabel || "",
    confirmationCode: booking.confirmationCode || "",
    cancellationPolicy: booking.cancellationPolicy || "",
    notes: booking.notes || "",
  };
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

function EntityModalDialog({
  modal,
  close,
  initialTripId,
  expectedUpdatedAt,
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
  expectedUpdatedAt: string;
  editingBooking: ReservationItem | null;
  draftOwnerId: string;
  trips: Trip[];
  saveTrip: (trip: TripDraft, tripId?: string, updatedAt?: string, clientRequestId?: string) => Promise<void>;
  saveBooking: (
    booking: BookingDraft,
    bookingId?: string,
    updatedAt?: string,
    clientRequestId?: string,
    attachmentRequestId?: string,
  ) => Promise<void>;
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
  const [versionedRecordSnapshot] = useState<FormDrafts[string]>(() => (
    editingBooking
      ? bookingToFormDraft(editingBooking)
      : editingTrip
        ? tripToFormDraft(editingTrip)
        : {}
  ));
  const [formDrafts, setFormDrafts] = useState<FormDrafts>(() => {
    const savedDrafts = readFormDrafts(draftOwnerId);
    const savedDraft = savedDrafts[draftKey] || {};
    const sourceDraft = versionedRecordSnapshot;
    const isVersionedEdit = Boolean(editingBooking || editingTrip);
    const versionedResolution = isVersionedEdit
      ? resolveVersionedFormDraft(sourceDraft, savedDraft, expectedUpdatedAt)
      : null;
    const seededDraft = versionedResolution?.draft || (Object.keys(sourceDraft).length
      ? { ...sourceDraft, ...savedDraft }
      : savedDraft);
    if ((modal === "trip" && !editingTrip) || (modal === "booking" && !editingBooking)) {
      seededDraft.__createRequestId ||= createClientRequestId();
    }

    const preserveConflictingDraft = (drafts: FormDrafts) => {
      if (versionedResolution?.staleDraft) {
        const staleKey = staleVersionedFormDraftKey(draftKey, versionedResolution.staleDraft);
        drafts[staleKey] ||= versionedResolution.staleDraft;
      }
      drafts[draftKey] = seededDraft;
      return drafts;
    };

    if (!initialTripId || (modal !== "booking" && modal !== "invite")) {
      const restoredDrafts = preserveConflictingDraft({ ...savedDrafts });
      persistFormDrafts(draftOwnerId, restoredDrafts);
      return restoredDrafts;
    }
    const restoredDrafts = preserveConflictingDraft({ ...savedDrafts });
    restoredDrafts[draftKey] = { ...seededDraft, tripId: initialTripId };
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
  const currentDraft = formDrafts[draftKey] || {};
  const staleDraftPrefix = `${draftKey}:stale:`;
  const staleDraftEntries = Object.entries(formDrafts).filter(([key]) => key.startsWith(staleDraftPrefix));
  const staleDraftChanges = staleDraftEntries.flatMap(([, staleDraft]) => (
    getVersionedFormDraftChanges(versionedRecordSnapshot, staleDraft).map((change) => ({
      ...change,
      field: FORM_DRAFT_FIELD_LABELS[change.field] || change.field,
    }))
  ));
  const hasStaleDraft = staleDraftEntries.length > 0;
  const bookingType = currentDraft.category || editingBooking?.category || "flight";
  const paymentType = currentDraft.paymentType || editingBooking?.paymentKind || "cash";
  const costStatus = (currentDraft.costStatus || editingBooking?.costStatus || "known") as BookingCostStatus;
  const previewMilesCents = currentDraft.miles && currentDraft.mileCost
    ? calculateMilesTotalCents(
      Number(currentDraft.miles.replace(/\D/g, "")),
      parseMoneyToCents(currentDraft.mileCost),
      parseMoneyToCents(currentDraft.fees) ?? 0,
    )
    : null;
  const clearDraft = useCallback(() => {
    setFormDrafts((current) => {
      const next = { ...current };
      delete next[draftKey];
      Object.keys(next).forEach((key) => {
        if (key.startsWith(`${draftKey}:stale:`)) delete next[key];
      });
      persistFormDrafts(draftOwnerId, next);
      return next;
    });
  }, [draftKey, draftOwnerId]);

  function acknowledgeStaleDrafts() {
    setFormDrafts((current) => {
      const next = { ...current };
      Object.keys(next).forEach((key) => {
        if (key.startsWith(staleDraftPrefix)) delete next[key];
      });
      persistFormDrafts(draftOwnerId, next);
      return next;
    });
  }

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
    updateDraft("__attachmentRequestId", "");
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
    const matchingPendingAttachment = file && editingBooking?.attachments.find((attachment) => (
      (attachment.lifecycleStatus === "pending_upload" || attachment.lifecycleStatus === "failed")
      && attachment.uploadedBy === draftOwnerId
      && attachment.fileName === file.name.slice(0, 240)
      && attachment.contentType === file.type
      && attachment.sizeBytes === file.size
      && attachment.clientRequestId
    ));
    const sameSelectedFile = file && selectedFile
      && selectedFile.name === file.name
      && selectedFile.type === file.type
      && selectedFile.size === file.size;
    const retryRequestId = matchingPendingAttachment?.clientRequestId
      || (sameSelectedFile ? currentDraft.__attachmentRequestId : "");
    updateDraft("__attachmentRequestId", file ? retryRequestId || createClientRequestId() : "");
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
    if (attachment.lifecycleStatus !== "pending_delete" && confirmRemoveAttachmentId !== attachment.id) {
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
      await saveTrip(trip, editingTrip?.id, expectedUpdatedAt || undefined, currentDraft.__createRequestId);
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
    const bookingCostStatus = String(form.get("costStatus") || currentDraft.costStatus || costStatus) as BookingCostStatus;
    const cashRaw = String(form.get("cashAmount") || "").trim();
    const mileCostRaw = String(form.get("mileCost") || "").trim();
    const feesRaw = String(form.get("fees") || "").trim();
    const milesAmount = bookingCostStatus === "known" && paymentType === "miles"
      ? Number(String(form.get("miles") || "").replace(/\D/g, ""))
      : null;
    const cashAmountCents = bookingCostStatus === "known" && paymentType === "cash" ? parseMoneyToCents(cashRaw) : null;
    const mileThousandCostCents = bookingCostStatus === "known" && paymentType === "miles" ? parseMoneyToCents(mileCostRaw) : null;
    const feesCents = bookingCostStatus === "known" ? parseMoneyToCents(feesRaw) : 0;
    const paymentStatus = String(form.get("paymentStatus") || currentDraft.paymentStatus || "unknown") as BookingPaymentStatus;
    const refundRaw = String(form.get("refundAmount") || "").trim();
    const refundedAmountCents = refundRaw ? parseMoneyToCents(refundRaw) : null;
    const disbursedRaw = String(form.get("disbursedAmount") || "").trim();
    const disbursedAmountCents = disbursedRaw ? parseMoneyToCents(disbursedRaw) : null;
    const startsOn = String(form.get("start") || "");
    const endsOn = String(form.get("end") || "");
    const externalUrl = String(form.get("externalUrl") || currentDraft.externalUrl || "").trim();
    const externalUrlLabel = String(form.get("externalUrlLabel") || currentDraft.externalUrlLabel || "").trim().slice(0, 80);
    const confirmationCode = String(form.get("confirmationCode") || currentDraft.confirmationCode || "").trim().slice(0, 120);
    const cancellationPolicy = String(form.get("cancellationPolicy") || currentDraft.cancellationPolicy || "").trim().slice(0, 1000);
    const notes = String(form.get("notes") || currentDraft.notes || "").trim().slice(0, 2000);
    const attachment = selectedFile;
    const booking = {
      tripId: String(form.get("tripId") || ""),
      category: String(form.get("category")),
      title: String(form.get("title") || "").trim(),
      startsAt: startsOn ? `${startsOn}T12:00:00` : null,
      endsAt: endsOn ? `${endsOn}T12:00:00` : null,
      paymentKind: paymentType as "cash" | "miles",
      costStatus: bookingCostStatus,
      cashAmountCents,
      milesAmount,
      mileThousandCostCents,
      feesCents: feesCents || 0,
      paymentStatus,
      refundedAmountCents,
      disbursedAmountCents,
      status: String(form.get("status")),
      freeCancellationUntil: form.get("cancelUntil") ? `${String(form.get("cancelUntil"))}T23:59:59` : null,
      externalUrl: externalUrl || null,
      externalUrlLabel: externalUrlLabel || null,
      confirmationCode: confirmationCode || null,
      cancellationPolicy: cancellationPolicy || null,
      notes: notes || null,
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
      costStatus: booking.costStatus,
      cashRaw,
      cashAmountCents,
      milesAmount,
      mileCostRaw,
      mileThousandCostCents,
      feesRaw,
      feesCents,
      paymentStatus,
      refundedRaw: refundRaw,
      refundedAmountCents,
      disbursedRaw,
      disbursedAmountCents,
      totalValueCents: calculateBookingEquivalentCents(
        booking.costStatus,
        booking.paymentKind,
        cashAmountCents,
        milesAmount,
        mileThousandCostCents,
        feesCents || 0,
      ),
      externalUrl,
      externalUrlLabel,
      confirmationCode,
      cancellationPolicy,
      notes,
      attachment,
    });
    if (validationError) {
      setError(validationError);
      setBusy(false);
      return;
    }
    try {
      await saveBooking(
        booking,
        editingBooking?.id,
        expectedUpdatedAt || undefined,
        currentDraft.__createRequestId,
        currentDraft.__attachmentRequestId,
      );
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

  const eyebrow = modal === "trip"
    ? editingTrip
      ? "AJUSTE O PLANEJAMENTO"
      : "UM NOVO DESTINO"
    : modal === "booking"
      ? "ORGANIZE SUA VIAGEM"
      : "VIAJAR JUNTO";

  const title = modal === "trip"
    ? editingTrip
      ? "Editar viagem"
      : "Criar nova viagem"
    : modal === "booking"
      ? editingBooking
        ? "Editar reserva"
        : "Adicionar reserva"
      : "Convidar viajante";

  return (
    <ModalDialog
      eyebrow={eyebrow}
      title={title}
      onClose={() => closeDialog()}
      cardClassName={modal === "booking" ? "modal-card-booking" : undefined}
      busy={busy}
    >
      {(modal === "trip" || modal === "invite") && (
        <div className="modal-body">
        {modal === "trip" && (
          /* TripForm renders <VersionedDraftNotice /> and disabled={busy || hasStaleDraft} */
          <TripForm
            draft={currentDraft}
            onDraftChange={updateDraft}
            onSubmit={submitTrip}
            onCancel={() => closeDialog(true)}
            busy={busy}
            error={error}
            isEditing={Boolean(editingTrip)}
            editingTrip={editingTrip}
            hasStaleDraft={hasStaleDraft}
            staleDraftChanges={staleDraftChanges}
            onAcknowledgeStaleDraft={acknowledgeStaleDrafts}
          />
        )}
        {modal === "invite" && (
          <InviteForm
            trips={trips}
            draft={currentDraft}
            onDraftChange={updateDraft}
            onSubmit={submitInvite}
            onCancel={() => closeDialog(true)}
            busy={busy}
            error={error}
          />
        )}
        </div>
        )}
        {modal === "booking" && (
          /* BookingForm renders <VersionedDraftNotice /> and disabled={busy || !trips.length || hasStaleDraft} */
          <BookingForm
            trips={trips}
            initialTripId={initialTripId}
            draft={currentDraft}
            editingBooking={editingBooking}
            onDraftChange={updateDraft}
            onSubmit={submitBooking}
            onCancel={() => closeDialog(true)}
            busy={busy}
            error={error}
            hasStaleDraft={hasStaleDraft}
            staleDraftChanges={staleDraftChanges}
            onAcknowledgeStaleDraft={acknowledgeStaleDrafts}
            selectedFile={selectedFile}
            selectedFilePreview={selectedFilePreview}
            fileInputKey={fileInputKey}
            onSelectFile={selectFile}
            onClearSelectedFile={clearSelectedFile}
            confirmRemoveAttachmentId={confirmRemoveAttachmentId}
            removingAttachmentId={removingAttachmentId}
            onConfirmAndRemoveAttachment={(attachment) => void confirmAndRemoveAttachment(attachment)}
            onKeepAttachment={() => setConfirmRemoveAttachmentId("")}
            previewAttachment={previewAttachment}
            downloadAttachment={downloadAttachment}
            confirmDeleteBooking={confirmDeleteBooking}
            onStartDeleteBooking={() => {
              setError("");
              setConfirmDeleteBooking(true);
            }}
            onPerformDeleteBooking={() => void performDeleteBooking()}
            onCancelDeleteBooking={() => setConfirmDeleteBooking(false)}
            createSignedUrl={(storagePath, options) =>
              createBookingAttachmentSignedUrl(supabase, storagePath, options)
            }
          />
        )}
    </ModalDialog>
  );
}

export default function Home() {
  const [showReadOnlyNotice] = useState(supabaseReadOnlyMode);
  const [active, setActive] = useState<View>("dashboard");
  const [itineraryMode, setItineraryMode] = useState<"cities" | "days">("cities");
  const [itineraryCategory, setItineraryCategory] = useState<NavigationItineraryCategory>("all");
  const [itineraryDate, setItineraryDate] = useState("");
  const [itineraryOrder, setItineraryOrder] = useState<"asc" | "desc">("asc");
  const [modal, setModal] = useState<Modal>(null);
  const [modalTripId, setModalTripId] = useState("");
  const [modalBookingId, setModalBookingId] = useState("");
  const [modalExpectedUpdatedAt, setModalExpectedUpdatedAt] = useState("");
  const [selectedTripId, setSelectedTripId] = useState("");
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [authInitError, setAuthInitError] = useState("");
  const [authRetryCount, setAuthRetryCount] = useState(0);
  const [isRecoveringPassword, setIsRecoveringPassword] = useState(false);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [reservationItems, setReservationItems] = useState<ReservationItem[]>([]);
  const [itineraryStops, setItineraryStops] = useState<ItineraryStop[]>([]);
  const [itineraryDialog, setItineraryDialog] = useState<ItineraryDialogState | null>(null);
  const [shoppingLists, setShoppingLists] = useState<ShoppingList[]>([]);
  const [shoppingDialog, setShoppingDialog] = useState<ShoppingDialogState | null>(null);
  const [invitations, setInvitations] = useState<InvitationItem[]>([]);
  const [busyInvitationId, setBusyInvitationId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [tripDeletionRecovery, setTripDeletionRecovery] = useState("");
  const [tripDeletionRecoveryBusy, setTripDeletionRecoveryBusy] = useState(false);
  const [attachmentPreview, setAttachmentPreview] = useState<{ attachment: BookingAttachment; signedUrl: string } | null>(null);
  const [tripToDelete, setTripToDelete] = useState<Trip | null>(null);
  const [deleteTripBusy, setDeleteTripBusy] = useState(false);
  const [deleteTripError, setDeleteTripError] = useState("");
  const [navigationReady, setNavigationReady] = useState(false);

  const navigationHistoryModeRef = useRef<"replace" | "push">("replace");
  const navigationKeyRef = useRef("");

  useEffect(() => {
    const initial = parseNavigationLocation(window.location);
    const initialKey = `${initial.view}:${initial.tripId}:${initial.itineraryMode}:${initial.itineraryCategory}:${initial.itineraryDate}:${initial.itineraryOrder}`;
    navigationKeyRef.current = initialKey;
    let mounted = true;
    queueMicrotask(() => {
      if (!mounted) return;
      setActive(initial.view);
      setSelectedTripId(initial.tripId);
      setItineraryMode(initial.itineraryMode);
      setItineraryCategory(initial.itineraryCategory);
      setItineraryDate(initial.itineraryDate);
      setItineraryOrder(initial.itineraryOrder);
      setNavigationReady(true);
    });

    const onPopState = () => {
      const next = parseNavigationLocation(window.location);
      navigationKeyRef.current = `${next.view}:${next.tripId}:${next.itineraryMode}:${next.itineraryCategory}:${next.itineraryDate}:${next.itineraryOrder}`;
      navigationHistoryModeRef.current = "replace";
      setActive(next.view);
      setSelectedTripId(next.tripId);
      setItineraryMode(next.itineraryMode);
      setItineraryCategory(next.itineraryCategory);
      setItineraryDate(next.itineraryDate);
      setItineraryOrder(next.itineraryOrder);
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      mounted = false;
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  useEffect(() => {
    if (!navigationReady) return;
    const next = {
      view: active,
      tripId: selectedTripId,
      itineraryMode,
      itineraryCategory,
      itineraryDate,
      itineraryOrder,
    };
    const nextKey = `${next.view}:${next.tripId}:${next.itineraryMode}:${next.itineraryCategory}:${next.itineraryDate}:${next.itineraryOrder}`;
    if (nextKey === navigationKeyRef.current) return;
    const historyMode = navigationHistoryModeRef.current;
    const nextUrl = serializeNavigationLocation(window.location, next);
    if (historyMode === "push") {
      window.history.pushState({ partiuNavigation: true }, "", nextUrl);
    } else {
      window.history.replaceState({ partiuNavigation: true }, "", nextUrl);
    }
    navigationKeyRef.current = nextKey;
    navigationHistoryModeRef.current = "replace";
  }, [active, itineraryCategory, itineraryDate, itineraryMode, itineraryOrder, navigationReady, selectedTripId]);

  const sessionRef = useRef<Session | null | undefined>(undefined);
  const loadedUserIdRef = useRef("");
  const dataLoadRequestRef = useRef(0);
  const dataAbortControllersRef = useRef<TripDataAbortControllers>({});
  const dataLoadSequenceRef = useRef<Record<TripDataResource, number>>({
    core: 0,
    itinerary: 0,
    shopping: 0,
    invitations: 0,
  });
  const bookingVersionOverridesRef = useRef(new Map<string, string>());
  const tripPermissionsRef = useRef(new Map<string, boolean>());

  const loadTrips = useCallback(async (
    currentUserId: string,
    scope: TripDataScope = "all",
    requestedTripIds?: string[],
  ): Promise<boolean> => {
    const sessionEpoch = dataLoadRequestRef.current;
    const tripIds = normalizeTripIds(requestedTripIds);
    const request = beginTripDataRequest(scope, dataLoadSequenceRef.current);
    const requestedResources = request.resources;
    abortTripDataRequests(scope, dataAbortControllersRef.current);
    const requestControllers = new Map<TripDataResource, AbortController>();
    request.resources.forEach((resource) => {
      const controller = new AbortController();
      dataAbortControllersRef.current[resource] = controller;
      requestControllers.set(resource, controller);
    });
    const requestSignal = (resource: TripDataResource) => requestControllers.get(resource)?.signal;
    const isCurrentSession = () => (
      sessionEpoch === dataLoadRequestRef.current
      && sessionRef.current?.user.id === currentUserId
    );
    const isCurrentRequest = (resource: TripDataResource) => (
      isCurrentSession()
      && isTripDataRequestCurrent(request, resource, dataLoadSequenceRef.current)
    );

    let activeResource: TripDataResource = requestedResources[0];
    try {
    let refreshError = false;

    if (shouldLoadTripData(scope, "core")) {
    activeResource = "core";
    const { data, error } = await fetchTripsWithBookings(supabase, tripIds, requestSignal("core"));

    if (!isCurrentRequest("core")) return false;
    if (error) {
      setNotice(explainAppError(error, "Não foi possível atualizar as viagens. Os dados que já estavam na tela foram mantidos."));
      return false;
    }

    const tripRows = data || [];

    const accents = ["forest", "sunset", "ocean", "sage"];
    const reservationItemsByTrip = new Map<string, ReservationItem[]>();
    for (const trip of tripRows) {
      reservationItemsByTrip.set(
        trip.id,
        (trip.bookings || []).map((booking) => mapBookingRowToReservationItem(
          trip,
          booking,
          currentUserId,
          supabaseReadOnlyMode,
        )),
      );
    }
    const refreshedReservationItems = tripRows.flatMap((trip) => reservationItemsByTrip.get(trip.id) || []);
    setReservationItems((previous) => mergeTripDataForTrips(
      previous,
      refreshedReservationItems,
      tripIds,
      (reservation) => reservation.tripId,
    ));
    const refreshedTrips = tripRows.map((trip, index) => {
      const tripFinancialSummary = summarizeReservations(reservationItemsByTrip.get(trip.id) || []);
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
        total: Math.round(tripFinancialSummary.totalMappedCostCents / 100),
        accent: accents[index % accents.length],
        startsOn: trip.starts_on,
        endsOn: trip.ends_on,
        updatedAt: trip.updated_at,
        travelerCount: Math.max(1, trip.trip_members?.length || 0),
        canEdit: !supabaseReadOnlyMode && (trip.owner_id === currentUserId || trip.trip_members?.some((member) => member.user_id === currentUserId && (member.role === "owner" || member.role === "editor"))),
        isOwner: trip.owner_id === currentUserId,
      };
    });
    setTrips((previous) => {
      const previousById = new Map(previous.map((trip) => [trip.id, trip]));
      const refreshedWithStableAccent = refreshedTrips.map((trip) => ({
        ...trip,
        accent: previousById.get(trip.id)?.accent || trip.accent,
      }));
      return mergeTripDataForTrips(
        previous,
        refreshedWithStableAccent,
        tripIds,
        (trip) => trip.id,
      ).sort((first, second) => first.startsOn.localeCompare(second.startsOn));
    });

    const refreshedTripPermissions = new Map(
      tripRows.map((trip) => [
        trip.id,
        !supabaseReadOnlyMode && (trip.owner_id === currentUserId
          || trip.trip_members?.some((member) => member.user_id === currentUserId && (member.role === "owner" || member.role === "editor"))
        || false),
      ]),
    );
    if (tripIds) {
      const refreshedTripIds = new Set(tripIds);
      const unrelatedPermissions = [...tripPermissionsRef.current]
        .filter(([tripId]) => !refreshedTripIds.has(tripId));
      tripPermissionsRef.current = new Map([...unrelatedPermissions, ...refreshedTripPermissions]);
    } else {
      tripPermissionsRef.current = refreshedTripPermissions;
    }
    }
    const tripPermissions = tripPermissionsRef.current;

    if (shouldLoadTripData(scope, "itinerary")) {
    activeResource = "itinerary";
    const itineraryRequest = await fetchItineraryStops(supabase, tripIds, requestSignal("itinerary"));

    if (!isCurrentSession()) return false;
    if (isCurrentRequest("itinerary") && itineraryRequest.error) {
      const missingItinerarySchema = itineraryRequest.error.code === "42P01"
        || /itinerary_stops|schema cache/i.test(itineraryRequest.error.message || "");
      if (missingItinerarySchema) {
        setItineraryStops((previous) => tripIds
          ? mergeTripDataForTrips(previous, [], tripIds, (stop) => stop.tripId)
          : []);
      } else {
        refreshError = true;
        setNotice(explainAppError(itineraryRequest.error, "Não foi possível atualizar o roteiro. O último conteúdo carregado foi mantido."));
      }
    } else if (isCurrentRequest("itinerary")) {
      const refreshedStops = (itineraryRequest.data || []).map((stop) => ({
        id: stop.id,
        tripId: stop.trip_id,
        cityName: stop.city_name,
        region: stop.region || "",
        country: stop.country || "",
        startsOn: stop.starts_on,
        endsOn: stop.ends_on,
        notes: stop.notes || "",
        sourceBookingId: stop.source_booking_id || null,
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
          locationPrecision: (item.location_precision === "exact" || item.location_precision === "approximate" ? item.location_precision : "unverified") as ItineraryItem["locationPrecision"],
          locationSource: item.location_source || "",
          externalUrl: item.external_url || "",
          details: item.details || "",
          status: item.status as ItineraryItem["status"],
          durationMinutes: item.duration_minutes == null || !Number.isFinite(Number(item.duration_minutes)) ? null : Number(item.duration_minutes),
          travelMinutes: item.travel_minutes == null || !Number.isFinite(Number(item.travel_minutes)) ? null : Number(item.travel_minutes),
          priority: (item.priority || "normal") as ItineraryItem["priority"],
          position: item.position || 0,
          updatedAt: item.updated_at,
          tags: (item.itinerary_item_tags || []).flatMap((link) => link.itinerary_tags ? [link.itinerary_tags] : []),
        })).sort(compareItineraryItems),
      })).sort(compareItineraryStops);
      setItineraryStops((previous) => mergeTripDataForTrips(
        previous,
        refreshedStops,
        tripIds,
        (stop) => stop.tripId,
      ).sort(compareItineraryStops));
    }
    }

    if (shouldLoadTripData(scope, "shopping")) {
    activeResource = "shopping";
    const shoppingRequest = await fetchShoppingLists(supabase, tripIds, requestSignal("shopping"));

    if (!isCurrentSession()) return false;
    if (isCurrentRequest("shopping") && shoppingRequest.error) {
      const missingShoppingSchema = shoppingRequest.error.code === "42P01"
        || /shopping_lists|schema cache/i.test(shoppingRequest.error.message);
      if (missingShoppingSchema) {
        setShoppingLists((previous) => tripIds
          ? mergeTripDataForTrips(previous, [], tripIds, (list) => list.tripId)
          : []);
      } else {
        refreshError = true;
        setNotice(explainAppError(shoppingRequest.error, "Não foi possível atualizar as compras. O último conteúdo carregado foi mantido."));
      }
    } else if (isCurrentRequest("shopping")) {
      const shoppingRows = shoppingRequest.data || [];
      const imageRows = shoppingRows.flatMap((list) =>
        list.shopping_items.flatMap((item) => item.shopping_item_images || []));
      const signedImageUrls = await createShoppingImageUrlMap(
        supabase,
        imageRows,
        requestSignal("shopping"),
      );

      if (!isCurrentSession()) return false;
      if (isCurrentRequest("shopping")) {
      const refreshedLists = shoppingRows.map((list) => ({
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
      }));
      setShoppingLists((previous) => mergeTripDataForTrips(
        previous,
        refreshedLists,
        tripIds,
        (list) => list.tripId,
      ));
      }
    }
    }

    if (!shouldLoadTripData(scope, "invitations")) return !refreshError;

    activeResource = "invitations";
    const [{ data: invitationData, error: invitationError }, { data: authData }] = await fetchTripInvitations(
      supabase,
      requestSignal("invitations"),
    );
    if (!isCurrentRequest("invitations")) return false;
    if (invitationError) {
      refreshError = true;
      setNotice(explainAppError(invitationError, "Não foi possível atualizar os convites. O último conteúdo carregado foi mantido."));
    } else {
      const invitationRows = invitationData || [];
      setInvitations(invitationRows.map((invitation) => {
        const invitationTrip = Array.isArray(invitation.trips) ? invitation.trips[0] : invitation.trips;
        const isOwner = invitationTrip?.owner_id === authData.user?.id;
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
          isOwner,
        };
      }));
    }
    return !refreshError;
    } catch (error) {
      if (!isCurrentRequest(activeResource)) return false;
      setNotice(explainAppError(error, "Não foi possível atualizar os dados. O último conteúdo carregado foi mantido."));
      return false;
    } finally {
      request.resources.forEach((resource) => {
        if (dataAbortControllersRef.current[resource] === requestControllers.get(resource)) {
          delete dataAbortControllersRef.current[resource];
        }
      });
    }
  }, []);

  async function retryPendingTripDeletionCleanup() {
    const currentUserId = session?.user.id;
    if (!currentUserId || showReadOnlyNotice || tripDeletionRecoveryBusy) return;

    setTripDeletionRecoveryBusy(true);
    try {
      const cleanup = await resumePendingTripDeletions(supabase, currentUserId);
      if (sessionRef.current?.user.id !== currentUserId) return;
      if (cleanup.deletedTripIds.length) await loadTrips(currentUserId);
      if (sessionRef.current?.user.id !== currentUserId) return;

      if (cleanup.pendingTripIds.length) {
        setNotice("");
        setTripDeletionRecovery("A limpeza ainda está pendente. Os arquivos e os dados para retomá-la foram preservados; use a opção para tentar a limpeza novamente.");
      } else {
        setTripDeletionRecovery("");
        setNotice(cleanup.completedTripIds.length
          ? "A exclusão interrompida e a limpeza dos arquivos foram concluídas com segurança."
          : "Nenhuma limpeza de exclusão ficou pendente.");
      }
    } catch (error) {
      if (sessionRef.current?.user.id === currentUserId) {
        setNotice("");
        setTripDeletionRecovery(explainAppError(error, "Não foi possível retomar a limpeza. Os arquivos e os dados para retomá-la foram preservados; use a opção para tentar a limpeza novamente."));
      }
    } finally {
      setTripDeletionRecoveryBusy(false);
    }
  }

  useEffect(() => {
    const clearPrivateData = (clearPreviousUserDrafts = false) => {
      const previousUserId = loadedUserIdRef.current;
      if (clearPreviousUserDrafts && previousUserId) {
        clearSessionFormDraftsForOwner(previousUserId);
        try {
          window.sessionStorage.removeItem(`${FORM_DRAFTS_KEY}:${previousUserId}`);
        } catch {
          // Storage cleanup is best effort; it must never block signing out.
        }
      }
      dataLoadRequestRef.current += 1;
      abortTripDataRequests("all", dataAbortControllersRef.current);
      loadedUserIdRef.current = "";
      bookingVersionOverridesRef.current.clear();
      tripPermissionsRef.current.clear();
      setTrips([]);
      setReservationItems([]);
      setItineraryStops([]);
      setShoppingLists([]);
      setInvitations([]);
      setAttachmentPreview(null);
      setModal(null);
      setModalTripId("");
      setModalBookingId("");
      setModalExpectedUpdatedAt("");
      setItineraryDialog(null);
      setShoppingDialog(null);
      setTripToDelete(null);
      setDeleteTripBusy(false);
      setDeleteTripError("");
      setTripDeletionRecovery("");
      setTripDeletionRecoveryBusy(false);
      setNotice("");
    };
    const applySession = (nextSession: Session | null) => {
      sessionRef.current = nextSession;
      setSession(nextSession);
      setAuthInitError("");
      if (!nextSession) {
        clearPrivateData(true);
        return;
      }
      if (loadedUserIdRef.current !== nextSession.user.id) {
        clearPrivateData(loadedUserIdRef.current !== "");
        loadedUserIdRef.current = nextSession.user.id;
        const currentUserId = nextSession.user.id;
        void loadTrips(currentUserId).then(async (loaded) => {
          if (!loaded || sessionRef.current?.user.id !== currentUserId) return;
          try {
            const cleanup = await resumePendingTripDeletions(supabase, currentUserId);
            if (sessionRef.current?.user.id !== currentUserId) return;
            if (cleanup.deletedTripIds.length) await loadTrips(currentUserId);
            if (cleanup.pendingTripIds.length) {
              setTripDeletionRecovery(showReadOnlyNotice
                ? "A limpeza de arquivos de uma viagem excluída continua pendente. Esta sessão está em modo somente leitura; tente novamente em um ambiente autorizado para gravação."
                : "A limpeza de arquivos de uma viagem excluída continua pendente. Você pode tentar novamente agora.");
            } else if (cleanup.completedTripIds.length) {
              setTripDeletionRecovery("");
              setNotice("Uma exclusão interrompida foi concluída com segurança.");
            }
          } catch (error) {
            if (sessionRef.current?.user.id === currentUserId) {
              setTripDeletionRecovery(explainAppError(error, showReadOnlyNotice
                ? "Não foi possível conferir as limpezas interrompidas. Esta sessão está em modo somente leitura; tente novamente em um ambiente autorizado para gravação."
                : "Não foi possível conferir as limpezas interrompidas. Os dados para retomá-las foram preservados; você pode verificar e tentar novamente."));
            }
          }
        });
      }
    };

    queueMicrotask(() => {
      if (!sessionRef.current) {
        setIsRecoveringPassword(new URLSearchParams(window.location.search).get("recovery") === "1");
      }
    });
    return startAuthSession(supabase, {
      onSession: applySession,
      onPasswordRecovery: () => setIsRecoveringPassword(true),
      onTokenRefresh: (nextSession) => {
        sessionRef.current = nextSession;
        setSession(nextSession);
      },
      onBootstrapError: (error) => {
        if (sessionRef.current) {
          setSession(sessionRef.current);
          return;
        }
        sessionRef.current = undefined;
        setSession(undefined);
        setAuthInitError(authErrorMessage(error, "Não foi possível verificar sua sessão. Tente novamente."));
      },
    });
  }, [authRetryCount, loadTrips]);

  async function saveTrip(trip: TripDraft, tripId?: string, updatedAt?: string, clientRequestId?: string) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");

    if (tripId) {
      const existing = trips.find((candidate) => candidate.id === tripId);
      if (!existing?.canEdit) throw new Error("Você não tem permissão para editar esta viagem.");
      if (!updatedAt) throw new Error("Não foi possível conferir a versão desta viagem. Feche e abra a edição novamente.");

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
    }

    const savedTrip = await persistTripRecord(
      supabase,
      trip,
      session.user.id,
      tripId,
      updatedAt,
      tripId ? undefined : clientRequestId || createClientRequestId(),
    );

    const refreshed = await loadTrips(session.user.id, "core", [savedTrip.id]);
    if (tripId) setSelectedTripId(tripId);
    setActive("trips");
    setNotice(!refreshed
      ? "Viagem salva, mas não foi possível atualizar a lista agora. O cadastro foi preservado; atualize a página antes de repetir."
      : tripId
        ? trip.status === "completed" || trip.status === "cancelled"
          ? "Alterações salvas. A viagem agora aparece em Encerradas."
          : "Alterações da viagem salvas."
        : "Viagem criada. Vamos começar o planejamento!");
  }

  async function saveItineraryStop(draft: ItineraryStopDraft, stopId?: string, updatedAt?: string) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    await persistItineraryStop(supabase, draft, session.user.id, stopId, updatedAt);
    const refreshed = await loadTrips(session.user.id, "itinerary", [draft.tripId]);
    setSelectedTripId(draft.tripId);
    setActive("itinerary");
    if (refreshed) setNotice(stopId ? "Cidade atualizada no roteiro." : "Cidade adicionada ao roteiro.");
  }

  async function saveItineraryItem(draft: ItineraryItemDraft, itemId?: string, updatedAt?: string) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const stop = itineraryStops.find((candidate) => candidate.id === draft.stopId);
    if (!stop) throw new Error("A cidade deste item não foi encontrada.");
    await persistItineraryItem(supabase, draft, session.user.id, itemId, updatedAt);
    const refreshed = await loadTrips(session.user.id, "itinerary", [stop.tripId]);
    setSelectedTripId(stop.tripId);
    setActive("itinerary");
    if (refreshed) setNotice(itemId ? "Atividade atualizada no roteiro." : "Atividade adicionada ao roteiro.");
  }

  async function importItineraryStops(drafts: ItineraryStopDraft[]) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    if (!drafts.length) return;
    const importedCount = await persistLodgingItems(supabase, drafts, session.user.id, itineraryStops);
    const refreshed = await loadTrips(session.user.id, "itinerary", [...new Set(drafts.map((draft) => draft.tripId))]);
    setSelectedTripId(drafts[0].tripId);
    setActive("itinerary");
    if (refreshed) {
      setNotice(
        importedCount === 0
          ? "Essas hospedagens já estavam no roteiro."
          : `${importedCount} ${importedCount === 1 ? "hospedagem importada" : "hospedagens importadas"} para o roteiro.`,
      );
    }
  }

  async function deleteItineraryStop(stop: ItineraryStop) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    await removeItineraryStop(supabase, stop.id);
    const refreshed = await loadTrips(session.user.id, "itinerary", [stop.tripId]);
    if (refreshed) setNotice(`Cidade "${stop.cityName}" removida do roteiro.`);
  }

  async function deleteItineraryItem(item: ItineraryItem) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const stop = itineraryStops.find((candidate) => candidate.id === item.stopId);
    await removeItineraryItem(supabase, item.id);
    const refreshed = await loadTrips(session.user.id, "itinerary", stop ? [stop.tripId] : undefined);
    if (refreshed) setNotice(`"${item.title}" removido do roteiro.`);
    if (stop) setSelectedTripId(stop.tripId);
  }

  async function saveShoppingList(tripId: string, title: string, notes: string) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    await persistShoppingList(supabase, tripId, session.user.id, title, notes);
    await loadTrips(session.user.id, "shopping", [tripId]);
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
    const tripId = shoppingLists.find((list) => list.items.some((candidate) => candidate.id === item.id))?.tripId;
    await persistShoppingSource(supabase, item.id, source, editingSource);
    await loadTrips(session.user.id, "shopping", tripId ? [tripId] : undefined);
    setNotice(editingSource ? "Opção de compra atualizada." : "Nova opção de compra adicionada.");
  }

  async function saveShoppingItem(draft: ShoppingItemDraft, editingItem?: ShoppingItem) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const list = shoppingLists.find((candidate) => candidate.id === draft.listId);
    if (!list) throw new Error("A lista escolhida não foi encontrada.");
    await persistShoppingItem(supabase, session.user.id, list.tripId, draft, editingItem);
    const refreshed = await loadTrips(session.user.id, "shopping", [list.tripId]);
    setSelectedTripId(list.tripId);
    setActive("shopping");
    if (refreshed) setNotice(editingItem ? "Item de compra atualizado." : "Item adicionado à lista.");
  }

  async function markShoppingItemPurchased(item: ShoppingItem) {
    if (!session) {
      setNotice("Sua sessão expirou. Entre novamente.");
      return;
    }
    const tripId = shoppingLists.find((list) => list.items.some((candidate) => candidate.id === item.id))?.tripId;
    try {
      await persistShoppingItemPurchased(supabase, item.id, item.updatedAt);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Não foi possível concluir a compra.");
      return;
    }
    await loadTrips(session.user.id, "shopping", tripId ? [tripId] : undefined);
    setNotice("Compra marcada como concluída. Se quiser, registre o valor em Reservas e custos.");
  }

  async function deleteShoppingItem(item: ShoppingItem) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const tripId = shoppingLists.find((list) => list.items.some((candidate) => candidate.id === item.id))?.tripId;
    await removeShoppingItem(supabase, item);
    setShoppingLists((prev) => prev.map((list) => ({
      ...list,
      items: list.items.filter((candidate) => candidate.id !== item.id),
    })));
    const refreshed = await loadTrips(session.user.id, "shopping", tripId ? [tripId] : undefined);
    if (refreshed) setNotice(`Item "${item.title}" excluído da lista.`);
  }

  async function deleteShoppingSource(source: ShoppingSource) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const tripId = shoppingLists.find((list) => list.items.some((item) => item.id === source.itemId))?.tripId;
    await removeShoppingSource(supabase, source.id);
    await loadTrips(session.user.id, "shopping", tripId ? [tripId] : undefined);
    setNotice("Opção de compra removida.");
  }

  async function saveBooking(
    booking: BookingDraft,
    bookingId?: string,
    updatedAt?: string,
    clientRequestId?: string,
    attachmentRequestId?: string,
  ) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const bookingTrip = trips.find((trip) => trip.id === booking.tripId);
    if (!bookingTrip) throw new Error("Selecione a viagem desta reserva.");
    if (!bookingTrip.canEdit) throw new Error("Você não tem permissão para editar esta viagem.");
    const bookingStart = toDateOnly(booking.startsAt);
    const bookingEnd = toDateOnly(booking.endsAt) || bookingStart;
    if (bookingStart && (bookingStart < bookingTrip.startsOn || bookingEnd > bookingTrip.endsOn)) {
      throw new Error("O período da reserva deve estar dentro das datas da viagem.");
    }
    const expectedVersion = bookingId
      ? bookingVersionOverridesRef.current.get(bookingId) || updatedAt
      : undefined;
    const saved = await persistBookingRecord(
      supabase,
      booking,
      session.user.id,
      bookingId,
      expectedVersion,
      clientRequestId,
    );
    const savedBookingId = saved.id;
    if (bookingId && saved.updatedAt) bookingVersionOverridesRef.current.set(bookingId, saved.updatedAt);

    if (booking.file) {
      const attachmentResult = await persistBookingAttachment(supabase, {
        bookingId: savedBookingId,
        userId: session.user.id,
        file: booking.file,
        clientRequestId: attachmentRequestId,
      });
      if (attachmentResult.status === "pending") {
        await loadTrips(session.user.id, "core", [booking.tripId]);
        throw new Error(attachmentResult.message);
      }
    }

    const refreshed = await loadTrips(session.user.id, "core", [booking.tripId]);
    if (bookingId && refreshed) bookingVersionOverridesRef.current.delete(bookingId);
    setSelectedTripId(booking.tripId);
    setActive("bookings");
    setNotice(!refreshed
      ? "Reserva salva, mas a tela não conseguiu atualizar agora. Os dados foram preservados; atualize a página antes de repetir."
      : bookingId ? "Alterações da reserva salvas." : "Reserva salva com segurança.");
  }

  async function previewAttachment(attachment: BookingAttachment) {
    try {
      const signedUrl = await createBookingAttachmentSignedUrl(supabase, attachment.storagePath, { expiresIn: 300 });
      setAttachmentPreview({ attachment, signedUrl });
    } catch (error) {
      setNotice(explainAppError(error, "Não foi possível abrir o comprovante."));
    }
  }

  async function downloadAttachment(attachment: BookingAttachment) {
    try {
      const signedUrl = await createBookingAttachmentSignedUrl(supabase, attachment.storagePath, {
        expiresIn: 60,
        downloadFileName: attachment.fileName,
      });
      const anchor = document.createElement("a");
      anchor.href = signedUrl;
      anchor.download = attachment.fileName;
      anchor.rel = "noopener";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch (error) {
      setNotice(explainAppError(error, "Não foi possível baixar o comprovante."));
    }
  }

  async function removeAttachment(attachment: BookingAttachment) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const affectedTripId = reservationItems.find((reservation) => (
      reservation.attachments.some((candidate) => candidate.id === attachment.id)
    ))?.tripId;
    try {
      await removePersistedBookingAttachment(supabase, attachment);
    } catch {
      await loadTrips(session.user.id, "core", affectedTripId ? [affectedTripId] : undefined);
      throw new Error("A remoção ficou pendente e pode ser retomada pela edição da reserva. O vínculo foi mantido para permitir nova tentativa.");
    }

    if (attachmentPreview?.attachment.id === attachment.id) setAttachmentPreview(null);
    await loadTrips(session.user.id, "core", affectedTripId ? [affectedTripId] : undefined);
    setNotice("Comprovante removido.");
  }

  async function deleteBooking(booking: ReservationItem) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    if (!booking.canEdit) throw new Error("Você não tem permissão para excluir esta reserva.");

    try {
      await deleteBookingWithAttachments(supabase, booking);
    } catch (cause) {
      await loadTrips(session.user.id, "core", [booking.tripId]);
      throw cause;
    }

    if (
      attachmentPreview
      && booking.attachments.some((attachment) => attachment.id === attachmentPreview.attachment.id)
    ) {
      setAttachmentPreview(null);
    }

    setReservationItems((prev) => prev.filter((item) => item.id !== booking.id));
    await loadTrips(session.user.id, "core", [booking.tripId]);
    setActive("bookings");
    setNotice(`Reserva "${booking.title}" excluída.`);
  }

  async function sendInvite(invite: InviteDraft) {
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    await createTripInvitation(supabase, invite);
    await loadTrips(session.user.id, "invitations");
    setActive("invites");
    setNotice("Convite enviado. O acesso será liberado após a aceitação.");
  }

  async function respondToInvitation(id: string, response: "accepted" | "declined") {
    if (supabaseReadOnlyMode) {
      setNotice(LOCAL_SUPABASE_READ_ONLY_MESSAGE);
      return;
    }
    if (!session) {
      setNotice("Sua sessão expirou. Entre novamente.");
      return;
    }
    try {
      await respondToTripInvitation(supabase, id, response);
    } catch (cause) {
      setNotice(explainAppError(cause, "Não foi possível responder ao convite."));
      return;
    }
    await loadTrips(session.user.id, response === "accepted" ? "all" : "invitations");
    setNotice(response === "accepted" ? "Convite aceito. Boa viagem!" : "Convite recusado.");
  }

  async function revokeInvitation(id: string) {
    if (supabaseReadOnlyMode) {
      setNotice(LOCAL_SUPABASE_READ_ONLY_MESSAGE);
      return;
    }
    if (!session) {
      setNotice("Sua sessão expirou. Entre novamente.");
      return;
    }
    const targetInvite = invitations.find((invitation) => invitation.id === id);
    if (!targetInvite || targetInvite.direction !== "sent" || targetInvite.status !== "pending" || targetInvite.isOwner !== true) {
      setNotice("Apenas o proprietário pode revogar um convite pendente.");
      return;
    }
    setBusyInvitationId(id);
    try {
      await revokeTripInvitation(supabase, id);
      await loadTrips(session.user.id, "invitations");
      setNotice("Convite revogado com sucesso.");
    } catch (cause) {
      setNotice(explainAppError(cause, "Não foi possível revogar o convite."));
    } finally {
      setBusyInvitationId(null);
    }
  }

  function openModal(nextModal: Exclude<Modal, null>, tripId?: string, bookingId?: string) {
    if (supabaseReadOnlyMode) {
      setNotice(LOCAL_SUPABASE_READ_ONLY_MESSAGE);
      return;
    }
    setModalTripId(tripId || "");
    setModalBookingId(bookingId || "");
    const trip = tripId ? trips.find((candidate) => candidate.id === tripId) : null;
    const booking = bookingId ? reservationItems.find((candidate) => candidate.id === bookingId) : null;
    const expectedVersion = nextModal === "booking" && bookingId
      ? bookingVersionOverridesRef.current.get(bookingId) || booking?.updatedAt || ""
      : nextModal === "trip" && tripId
        ? trip?.updatedAt || ""
        : "";
    setModalExpectedUpdatedAt(expectedVersion);
    setModal(nextModal);
  }

  function closeModal() {
    setModal(null);
    setModalTripId("");
    setModalBookingId("");
    setModalExpectedUpdatedAt("");
    document.body.style.overflow = "";
    document.documentElement.style.overflow = "";
  }

  useEffect(() => {
    if (modal || itineraryDialog || shoppingDialog) return;
    document.body.style.overflow = "";
    document.documentElement.style.overflow = "";
  }, [itineraryDialog, modal, shoppingDialog]);

  function viewTrip(tripId: string) {
    navigationHistoryModeRef.current = "push";
    setSelectedTripId(tripId);
    setActive("bookings");
  }

  function navigateFromMenu(view: View) {
    navigationHistoryModeRef.current = "push";
    if (view === "bookings") setSelectedTripId("");
    setActive(view);
  }

  if (session === undefined) {
    return (
      <main className="auth-loading" aria-live="polite">
        <BrandMark />
        {authInitError ? (
          <div className="auth-init-error" role="alert">
            <p>{authInitError}</p>
            <button
              type="button"
              className="auth-init-retry"
              onClick={() => setAuthRetryCount((count) => count + 1)}
            >
              Tentar novamente
            </button>
            <button
              type="button"
              className="auth-init-login"
              onClick={() => {
                sessionRef.current = null;
                setAuthInitError("");
                setSession(null);
              }}
            >
              Ir para a tela de acesso
            </button>
          </div>
        ) : (
          <span>Preparando sua próxima rota…</span>
        )}
      </main>
    );
  }
  if (session && isRecoveringPassword) {
    return <PasswordRecoveryScreen onComplete={() => setIsRecoveringPassword(false)} />;
  }
  if (!session) return <AuthScreen />;

  return (
    <div className="app-shell">
      <Sidebar active={active} setActive={navigateFromMenu} user={session.user} signOut={() => void supabase.auth.signOut()} />
      <main className="app-main">
        {showReadOnlyNotice && (
          <div className="supabase-read-only-banner" role="status">
            <strong>Visualização local · somente leitura</strong>
            <span>Esta sessão consulta o Supabase hospedado. As gravações estão bloqueadas para proteger os dados de produção.</span>
          </div>
        )}
        {tripDeletionRecovery && (
          <TripDeletionRecoveryNotice
            message={tripDeletionRecovery}
            busy={tripDeletionRecoveryBusy}
            disabled={showReadOnlyNotice}
            onRetry={() => void retryPendingTripDeletionCleanup()}
            onDismiss={() => setTripDeletionRecovery("")}
          />
        )}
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
            renderAttachmentCard={(attachment) => (
              <AttachmentCard
                key={attachment.id}
                attachment={attachment}
                previewAttachment={previewAttachment}
                downloadAttachment={downloadAttachment}
                createSignedUrl={(storagePath, options) =>
                  createBookingAttachmentSignedUrl(supabase, storagePath, options)
                }
              />
            )}
            onEditTrip={(trip) => openModal("trip", trip.id)}
            onRequestDeleteTrip={(trip) => {
              if (supabaseReadOnlyMode) {
                setNotice(LOCAL_SUPABASE_READ_ONLY_MESSAGE);
                return;
              }
              setDeleteTripError("");
              setTripToDelete(trip);
            }}
          />
        )}
        {active === "trips" && (
          <TripsView
            trips={trips}
            createTrip={() => openModal("trip")}
            editTrip={(tripId) => openModal("trip", tripId)}
            viewTrip={viewTrip}
            readOnly={showReadOnlyNotice}
            onRequestDeleteTrip={(trip) => {
              if (supabaseReadOnlyMode) {
                setNotice(LOCAL_SUPABASE_READ_ONLY_MESSAGE);
                return;
              }
              setDeleteTripError("");
              setTripToDelete(trip);
            }}
          />
        )}
        {active === "bookings" && (
          <BookingsView
            openModal={openModal}
            reservations={reservationItems}
            trips={trips}
            selectedTripId={selectedTripId}
            setSelectedTripId={setSelectedTripId}
            renderAttachmentCard={(attachment) => (
              <AttachmentCard
                key={attachment.id}
                attachment={attachment}
                previewAttachment={previewAttachment}
                downloadAttachment={downloadAttachment}
                createSignedUrl={(storagePath, options) =>
                  createBookingAttachmentSignedUrl(supabase, storagePath, options)
                }
              />
            )}
          />
        )}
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
            agendaMode={itineraryMode}
            setAgendaMode={setItineraryMode}
            agendaCategory={itineraryCategory}
            setAgendaCategory={setItineraryCategory}
            agendaDate={itineraryDate}
            setAgendaDate={setItineraryDate}
            agendaOrder={itineraryOrder}
            setAgendaOrder={setItineraryOrder}
            openDialog={setItineraryDialog}
            tagUserId={session.user.id}
            onTagsChanged={async (tripId) => { await loadTrips(session.user.id, "itinerary", [tripId]); }}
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
        {active === "invites" && (
          <InvitesView
            openInvite={() => openModal("invite")}
            invitations={invitations}
            respond={respondToInvitation}
            revoke={revokeInvitation}
            busyInvitationId={busyInvitationId}
          />
        )}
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
        <EntityModalDialog
          key={`${modal}:${modalTripId}:${modalBookingId}`}
          modal={modal}
          close={closeModal}
          initialTripId={modalTripId}
          expectedUpdatedAt={modalExpectedUpdatedAt}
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
          draftOwnerId={session.user.id}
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
          draftOwnerId={session.user.id}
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
              const deletion = await deleteTripWithPrivateFiles(supabase, tripToDelete.id);

              const deletedId = tripToDelete.id;
              const deletedTitle = tripToDelete.title;
              setTrips((prev) => prev.filter((t) => t.id !== deletedId));
              setReservationItems((prev) => prev.filter((r) => r.tripId !== deletedId));
              setItineraryStops((prev) => prev.filter((stop) => stop.tripId !== deletedId));
              setShoppingLists((prev) => prev.filter((list) => list.tripId !== deletedId));
              if (selectedTripId === deletedId) {
                setSelectedTripId("");
              }
              setNotice(deletion.cleanupPending ? "" : `Viagem "${deletedTitle}" excluída com sucesso.`);
              setTripDeletionRecovery(deletion.cleanupPending
                ? "A viagem foi excluída, mas a limpeza dos arquivos continua pendente. Você pode tentar novamente agora."
                : "");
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
