"use client";

import { FormEvent, useMemo, useState } from "react";

type View = "dashboard" | "trips" | "bookings" | "invites";
type Modal = "trip" | "booking" | "invite" | null;

type Trip = {
  id: number;
  title: string;
  destination: string;
  dates: string;
  status: "Planejando" | "Confirmada" | "Concluída";
  total: number;
  accent: string;
};

const money = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 0,
});

const navItems: { id: View; label: string; icon: string }[] = [
  { id: "dashboard", label: "Visão geral", icon: "⌂" },
  { id: "trips", label: "Minhas viagens", icon: "◇" },
  { id: "bookings", label: "Reservas e custos", icon: "▤" },
  { id: "invites", label: "Convites", icon: "✦" },
];

const categoryCosts = [
  { label: "Hospedagem", value: 4860, percent: 38, color: "#183f36" },
  { label: "Voos", value: 3210, percent: 25, color: "#f26b4e" },
  { label: "Alimentação", value: 1920, percent: 15, color: "#e0aa59" },
  { label: "Passeios", value: 1410, percent: 11, color: "#789c8b" },
  { label: "Transporte", value: 980, percent: 8, color: "#7686a1" },
  { label: "Outros", value: 460, percent: 3, color: "#c9c3b8" },
];

const reservations = [
  {
    icon: "⌁",
    kind: "Voo",
    title: "LATAM · São Paulo → Porto Alegre",
    detail: "12 out · 08:40 — 10:20",
    value: "42.000 milhas + R$ 192",
    status: "Confirmada",
    cancel: "Não reembolsável",
    tone: "coral",
  },
  {
    icon: "⌂",
    kind: "Hospedagem",
    title: "Casa da Montanha · Gramado",
    detail: "12–16 out · 4 noites",
    value: "R$ 3.680",
    status: "Pago",
    cancel: "Grátis até 28 set",
    tone: "green",
  },
  {
    icon: "▱",
    kind: "Carro",
    title: "Localiza · SUV compacto",
    detail: "12–18 out · Aeroporto POA",
    value: "R$ 1.240",
    status: "Reservada",
    cancel: "Grátis até 10 out",
    tone: "blue",
  },
  {
    icon: "✚",
    kind: "Seguro",
    title: "Seguro viagem familiar",
    detail: "Cobertura de 7 dias · 4 viajantes",
    value: "R$ 486",
    status: "Pago",
    cancel: "Cancelável até 01 out",
    tone: "gold",
  },
];

const initialTrips: Trip[] = [
  {
    id: 1,
    title: "Serra Gaúcha em família",
    destination: "Gramado e Canela, RS",
    dates: "12–18 out 2026",
    status: "Confirmada",
    total: 12840,
    accent: "forest",
  },
  {
    id: 2,
    title: "Fim de semana no Rio",
    destination: "Rio de Janeiro, RJ",
    dates: "20–23 nov 2026",
    status: "Planejando",
    total: 4780,
    accent: "sunset",
  },
  {
    id: 3,
    title: "Férias em Floripa",
    destination: "Florianópolis, SC",
    dates: "05–12 jan 2027",
    status: "Planejando",
    total: 8200,
    accent: "ocean",
  },
];

const pageCopy: Record<View, { eyebrow: string; title: string; description: string }> = {
  dashboard: {
    eyebrow: "Domingo, 26 de julho",
    title: "Olá, Lucas. Para onde vamos?",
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

function BrandMark() {
  return <div className="brand-mark" aria-hidden="true"><span /></div>;
}

function AvatarStack() {
  return (
    <div className="avatar-stack" aria-label="4 viajantes">
      <span className="avatar avatar-lucas">LO</span>
      <span className="avatar avatar-ana">AM</span>
      <span className="avatar avatar-bia">BC</span>
      <span className="avatar avatar-more">+1</span>
    </div>
  );
}

function Sidebar({ active, setActive }: { active: View; setActive: (view: View) => void }) {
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
            {item.id === "invites" && <span className="nav-badge">2</span>}
          </button>
        ))}
      </nav>
      <div className="sidebar-promo">
        <span className="promo-icon">↗</span>
        <strong>Um lugar para cada lembrança</strong>
        <p>Organize comprovantes e reservas antes mesmo de sair de casa.</p>
      </div>
      <button className="profile-card">
        <span className="avatar avatar-lucas">LO</span>
        <span><strong>Lucas Ottoni</strong><small>Conta pessoal</small></span>
        <span className="profile-more">•••</span>
      </button>
    </aside>
  );
}

function Header({ active, openModal }: { active: View; openModal: (modal: Modal) => void }) {
  const copy = pageCopy[active];
  return (
    <header className="page-header">
      <div>
        <p className="eyebrow">{copy.eyebrow}</p>
        <h1>{copy.title}</h1>
        <p className="header-description">{copy.description}</p>
      </div>
      <div className="header-actions">
        <button className="icon-button" aria-label="Pesquisar">⌕</button>
        <button className="icon-button notification-button" aria-label="Notificações">♢<span /></button>
        <button className="primary-button" onClick={() => openModal(active === "bookings" ? "booking" : "trip")}>
          <span>＋</span>{active === "bookings" ? "Nova reserva" : "Nova viagem"}
        </button>
      </div>
    </header>
  );
}

function Dashboard({ setActive, openModal }: { setActive: (view: View) => void; openModal: (modal: Modal) => void }) {
  return (
    <div className="dashboard-grid">
      <section className="main-column">
        <article className="next-trip-card">
          <div className="trip-art" aria-hidden="true">
            <div className="sun" /><div className="hill hill-back" /><div className="hill hill-front" />
            <div className="route-line" /><div className="route-dot dot-one" /><div className="route-dot dot-two" />
          </div>
          <div className="trip-content">
            <div className="trip-topline"><span className="soft-pill">PRÓXIMA VIAGEM</span><button aria-label="Mais opções">•••</button></div>
            <p className="trip-location">GRAMADO &amp; CANELA · RS</p>
            <h2>Serra Gaúcha<br />em família</h2>
            <div className="trip-meta-row">
              <div><span className="meta-icon">◇</span><span><small>Quando</small><strong>12–18 out 2026</strong></span></div>
              <div><span className="meta-icon">◷</span><span><small>Duração</small><strong>7 dias</strong></span></div>
              <div><AvatarStack /><span><small>Viajantes</small><strong>4 pessoas</strong></span></div>
            </div>
            <div className="trip-card-footer">
              <span><strong>78</strong> dias para embarcar</span>
              <button onClick={() => setActive("bookings")}>Ver detalhes <span>→</span></button>
            </div>
          </div>
        </article>

        <section className="section-block">
          <div className="section-title-row">
            <div><p className="eyebrow">ORÇAMENTO DA VIAGEM</p><h2>Custos sob controle</h2></div>
            <button className="text-button" onClick={() => setActive("bookings")}>Ver todos <span>→</span></button>
          </div>
          <div className="metric-grid">
            <article className="metric-card featured">
              <div className="metric-icon">R$</div><p>Total previsto</p><strong>R$ 12.840</strong>
              <div className="metric-progress"><span style={{ width: "62%" }} /></div><small><b>62%</b> já foi pago</small>
            </article>
            <article className="metric-card">
              <div className="metric-icon paid">✓</div><p>Total pago</p><strong>R$ 7.950</strong>
              <small className="positive">↑ R$ 1.480 este mês</small>
            </article>
            <article className="metric-card">
              <div className="metric-icon pending">◷</div><p>A pagar</p><strong>R$ 4.890</strong><small>3 pagamentos pendentes</small>
            </article>
            <article className="metric-card miles">
              <div className="metric-icon">✦</div><p>Milhas utilizadas</p><strong>62.000</strong><small>equivale a R$ 1.736 + taxas</small>
            </article>
          </div>
        </section>

        <section className="section-block">
          <div className="section-title-row compact">
            <div><p className="eyebrow">PRÓXIMOS PASSOS</p><h2>Reservas recentes</h2></div>
            <button className="text-button" onClick={() => setActive("bookings")}>Todas as reservas <span>→</span></button>
          </div>
          <div className="reservation-list">
            {reservations.slice(0, 3).map((reservation) => <ReservationRow key={reservation.title} reservation={reservation} />)}
          </div>
          <button className="add-inline-button" onClick={() => openModal("booking")}><span>＋</span> Adicionar reserva ou despesa</button>
        </section>
      </section>

      <aside className="right-column">
        <article className="cost-card">
          <div className="section-title-row compact">
            <div><p className="eyebrow">POR CATEGORIA</p><h3>Onde vamos gastar</h3></div><button aria-label="Mais opções">•••</button>
          </div>
          <div className="donut-wrap"><div className="donut-chart"><div><small>TOTAL</small><strong>R$ 12,8k</strong></div></div></div>
          <div className="category-list">
            {categoryCosts.map((category) => (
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
          <div className="collab-footer"><AvatarStack /><button onClick={() => openModal("invite")}>Convidar <span>＋</span></button></div>
        </article>
        <article className="deadline-card">
          <span className="deadline-icon">!</span>
          <div><strong>Prazo de cancelamento</strong><p>Casa da Montanha pode ser cancelada grátis até <b>28 de setembro</b>.</p></div>
          <button onClick={() => setActive("bookings")}>→</button>
        </article>
      </aside>
    </div>
  );
}

function ReservationRow({ reservation }: { reservation: (typeof reservations)[number] }) {
  return (
    <article className="reservation-row">
      <span className={`reservation-icon ${reservation.tone}`}>{reservation.icon}</span>
      <div className="reservation-main">
        <span className="reservation-kind">{reservation.kind}</span><strong>{reservation.title}</strong><small>{reservation.detail}</small>
      </div>
      <div className="reservation-cancel"><small>Cancelamento</small><span>{reservation.cancel}</span></div>
      <div className="reservation-value"><strong>{reservation.value}</strong><span className="status-pill">{reservation.status}</span></div>
      <button className="row-menu" aria-label={`Opções de ${reservation.title}`}>•••</button>
    </article>
  );
}

function TripsView({ trips, openModal }: { trips: Trip[]; openModal: (modal: Modal) => void }) {
  return (
    <section className="content-view">
      <div className="filter-row">
        <div className="segmented">
          <button className="selected">Próximas <span>{trips.length}</span></button><button>Concluídas</button><button>Compartilhadas</button>
        </div>
        <button className="secondary-button">⇅ Ordenar</button>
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
                <button aria-label={`Opções de ${trip.title}`}>•••</button>
              </div>
              <p>{trip.destination}</p><h2>{trip.title}</h2>
              <div className="trip-list-details"><span>◇ {trip.dates}</span><span>R$ {trip.total.toLocaleString("pt-BR")}</span></div>
              <div className="trip-list-footer">
                {index === 0 ? <AvatarStack /> : <span className="solo-label">Somente você</span>}
                <button>Planejar <span>→</span></button>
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

function BookingsView({ openModal }: { openModal: (modal: Modal) => void }) {
  const [filter, setFilter] = useState("Todas");
  const filters = ["Todas", "Voos", "Hospedagens", "Transportes", "Outros"];
  const shown = useMemo(() => {
    if (filter === "Todas") return reservations;
    const map: Record<string, string[]> = { Voos: ["Voo"], Hospedagens: ["Hospedagem"], Transportes: ["Carro"], Outros: ["Seguro"] };
    return reservations.filter((item) => map[filter]?.includes(item.kind));
  }, [filter]);
  return (
    <section className="content-view">
      <div className="booking-summary">
        <div><small>4 reservas</small><strong>R$ 8.616</strong><span>valor reservado</span></div>
        <div><small>Com comprovante</small><strong>3 de 4</strong><span>documentos organizados</span></div>
        <div className="alert-summary"><small>Próximo prazo</small><strong>28 set</strong><span>cancelamento gratuito</span></div>
      </div>
      <div className="filter-row">
        <div className="segmented booking-filters">
          {filters.map((item) => <button key={item} className={filter === item ? "selected" : ""} onClick={() => setFilter(item)}>{item}</button>)}
        </div>
        <button className="secondary-button">⌕ Buscar reserva</button>
      </div>
      <div className="booking-table-card">
        <div className="booking-table-heading"><span>RESERVA</span><span>CANCELAMENTO</span><span>VALOR E STATUS</span><span /></div>
        {shown.map((reservation) => <ReservationRow key={reservation.title} reservation={reservation} />)}
        <button className="add-inline-button" onClick={() => openModal("booking")}><span>＋</span> Nova reserva ou despesa</button>
      </div>
    </section>
  );
}

function InvitesView({ openModal }: { openModal: (modal: Modal) => void }) {
  const [accepted, setAccepted] = useState(false);
  return (
    <section className="content-view invites-layout">
      <article className="received-invite">
        <div className="invite-illustration"><div className="invite-ticket">PARTIU <span>✦</span></div><div className="invite-route" /></div>
        <div className="invite-copy">
          <span className="soft-pill">CONVITE RECEBIDO</span><p>Marina convidou você para</p><h2>Campos do Jordão<br />no inverno</h2>
          <div className="invite-details"><span>◇ 14–17 ago 2026</span><span>⌁ 3 viajantes</span><span>✎ Pode editar</span></div>
          {accepted ? (
            <div className="accepted-message"><span>✓</span> Convite aceito. Boa viagem!</div>
          ) : (
            <div className="invite-actions">
              <button className="primary-button" onClick={() => setAccepted(true)}>Aceitar convite</button>
              <button className="secondary-button">Agora não</button>
            </div>
          )}
        </div>
      </article>
      <div className="sent-invites">
        <div className="section-title-row compact">
          <div><p className="eyebrow">ENVIADOS POR VOCÊ</p><h2>Companheiros de viagem</h2></div>
          <button className="primary-button small" onClick={() => openModal("invite")}>＋ Convidar</button>
        </div>
        <article className="sent-invite-row">
          <span className="avatar avatar-ana">AM</span><div><strong>Ana Martins</strong><small>ana@email.com · Serra Gaúcha</small></div>
          <span className="permission-pill">Pode editar</span><span className="status-pill">Aceito</span><button>•••</button>
        </article>
        <article className="sent-invite-row">
          <span className="avatar avatar-bia">RC</span><div><strong>Rafael Costa</strong><small>rafael@email.com · Férias em Floripa</small></div>
          <span className="permission-pill view">Somente leitura</span><span className="status-pill pending-status">Pendente</span><button>•••</button>
        </article>
      </div>
    </section>
  );
}

function ModalDialog({ modal, close, addTrip }: { modal: Modal; close: () => void; addTrip: (trip: Trip) => void }) {
  const [paymentType, setPaymentType] = useState("cash");
  const [bookingType, setBookingType] = useState("Hospedagem");
  if (!modal) return null;

  function submitTrip(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    addTrip({
      id: Date.now(),
      title: String(form.get("title") || "Nova viagem"),
      destination: String(form.get("destination") || "Destino a definir"),
      dates: "Datas em planejamento",
      status: "Planejando",
      total: 0,
      accent: "sage",
    });
    close();
  }

  function submitAndClose(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    close();
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div className="modal-header">
          <div>
            <p className="eyebrow">{modal === "trip" ? "UM NOVO DESTINO" : modal === "booking" ? "ORGANIZE SUA VIAGEM" : "VIAJAR JUNTO"}</p>
            <h2 id="modal-title">{modal === "trip" ? "Criar nova viagem" : modal === "booking" ? "Adicionar reserva" : "Convidar viajante"}</h2>
          </div>
          <button className="modal-close" onClick={close} aria-label="Fechar">×</button>
        </div>
        {modal === "trip" && (
          <form onSubmit={submitTrip}>
            <label>Nome da viagem<input name="title" placeholder="Ex.: Verão em Floripa" required /></label>
            <label>Destino<input name="destination" placeholder="Cidade ou região" required /></label>
            <div className="form-grid"><label>Data de saída<input type="date" name="start" required /></label><label>Data de chegada<input type="date" name="end" required /></label></div>
            <label>Orçamento inicial (opcional)<div className="input-prefix"><span>R$</span><input inputMode="decimal" placeholder="0,00" /></div></label>
            <div className="modal-actions"><button type="button" className="secondary-button" onClick={close}>Cancelar</button><button className="primary-button">Criar viagem</button></div>
          </form>
        )}
        {modal === "invite" && (
          <form onSubmit={submitAndClose}>
            <label>E-mail do usuário<input type="email" placeholder="viajante@email.com" required /></label>
            <fieldset>
              <legend>Permissão na viagem</legend>
              <label className="radio-card"><input type="radio" name="permission" defaultChecked /><span><strong>Pode visualizar</strong><small>Acompanha o roteiro, reservas e custos.</small></span></label>
              <label className="radio-card"><input type="radio" name="permission" /><span><strong>Pode editar</strong><small>Também cadastra e altera a viagem.</small></span></label>
            </fieldset>
            <p className="form-note">O acesso só será liberado depois que o usuário aceitar o convite.</p>
            <div className="modal-actions"><button type="button" className="secondary-button" onClick={close}>Cancelar</button><button className="primary-button">Enviar convite</button></div>
          </form>
        )}
        {modal === "booking" && (
          <form onSubmit={submitAndClose}>
            <label>Tipo de reserva
              <select value={bookingType} onChange={(event) => setBookingType(event.target.value)}>
                <option>Hospedagem</option><option>Voo</option><option>Aluguel de carro</option><option>Seguro viagem</option><option>Combustível</option><option>Passeio</option><option>Outro</option>
              </select>
            </label>
            <label>Descrição<input placeholder={bookingType === "Voo" ? "Companhia e trecho" : "Nome do fornecedor ou reserva"} required /></label>
            <div className="form-grid"><label>Início<input type="date" required /></label><label>Fim<input type="date" /></label></div>
            <fieldset className="payment-toggle">
              <legend>Forma de pagamento</legend>
              <button type="button" className={paymentType === "cash" ? "selected" : ""} onClick={() => setPaymentType("cash")}>Em reais</button>
              <button type="button" className={paymentType === "miles" ? "selected" : ""} onClick={() => setPaymentType("miles")}>Com milhas</button>
            </fieldset>
            {paymentType === "cash" ? (
              <label>Valor<div className="input-prefix"><span>R$</span><input inputMode="decimal" placeholder="0,00" required /></div></label>
            ) : (
              <div className="form-grid three">
                <label>Milhas<input inputMode="numeric" placeholder="42.000" required /></label>
                <label>Custo do milheiro<div className="input-prefix"><span>R$</span><input inputMode="decimal" placeholder="28,00" required /></div></label>
                <label>Taxas<div className="input-prefix"><span>R$</span><input inputMode="decimal" placeholder="0,00" /></div></label>
              </div>
            )}
            <div className="form-grid">
              <label>Estado<select><option>Previsto</option><option>Reservado</option><option>Pago</option><option>Cancelado</option></select></label>
              <label>Cancelamento grátis até<input type="date" /></label>
            </div>
            <label className="file-field">
              <span className="upload-icon">⇧</span><span><strong>Anexar comprovante</strong><small>PDF, JPG ou PNG · opcional</small></span>
              <input type="file" accept=".pdf,image/png,image/jpeg" />
            </label>
            <div className="modal-actions"><button type="button" className="secondary-button" onClick={close}>Cancelar</button><button className="primary-button">Salvar reserva</button></div>
          </form>
        )}
      </section>
    </div>
  );
}

export default function Home() {
  const [active, setActive] = useState<View>("dashboard");
  const [modal, setModal] = useState<Modal>(null);
  const [trips, setTrips] = useState(initialTrips);
  function addTrip(trip: Trip) {
    setTrips((current) => [...current, trip]);
    setActive("trips");
  }
  return (
    <div className="app-shell">
      <Sidebar active={active} setActive={setActive} />
      <main className="app-main">
        <Header active={active} openModal={setModal} />
        {active === "dashboard" && <Dashboard setActive={setActive} openModal={setModal} />}
        {active === "trips" && <TripsView trips={trips} openModal={setModal} />}
        {active === "bookings" && <BookingsView openModal={setModal} />}
        {active === "invites" && <InvitesView openModal={setModal} />}
      </main>
      <nav className="mobile-nav" aria-label="Navegação móvel">
        {navItems.map((item) => (
          <button key={item.id} className={active === item.id ? "active" : ""} onClick={() => setActive(item.id)}>
            <span>{item.icon}</span><small>{item.label.split(" ")[0]}</small>
          </button>
        ))}
      </nav>
      <ModalDialog modal={modal} close={() => setModal(null)} addTrip={addTrip} />
    </div>
  );
}
