import assert from "node:assert/strict";
import test from "node:test";
import {
  buildTripExportModel,
  exportTripToCSV,
  exportTripToCSVSections,
  exportTripToJSON,
  formatCsvCell,
  formatCsvRow,
  sanitizeCsvFormula,
} from "../lib/trip-export.ts";

test("sanitizeCsvFormula neutralizes formula characters and protects against injection", () => {
  // Leading =, +, -, @
  assert.equal(sanitizeCsvFormula("=SUM(A1:B10)"), "'=SUM(A1:B10)");
  assert.equal(sanitizeCsvFormula("+1+2"), "'+1+2");
  assert.equal(sanitizeCsvFormula("-cmd|' /C calc'!A0"), "'-cmd|' /C calc'!A0");
  assert.equal(sanitizeCsvFormula("@evil.com"), "'@evil.com");

  // Leading whitespace before formula characters
  assert.equal(sanitizeCsvFormula("  =2+2"), "'  =2+2");
  assert.equal(sanitizeCsvFormula("\t+3+3"), "'\t+3+3");
  assert.equal(sanitizeCsvFormula("\r-4+4"), "'\r-4+4");

  // Already sanitized string should not be double escaped
  assert.equal(sanitizeCsvFormula("'=SUM(1,2)"), "'=SUM(1,2)");

  // Normal safe text strings remain untouched
  assert.equal(sanitizeCsvFormula("Voo para Santiago"), "Voo para Santiago");
  assert.equal(sanitizeCsvFormula("Rua Augusta, 100"), "Rua Augusta, 100");
  assert.equal(sanitizeCsvFormula("12345"), "12345");
  assert.equal(sanitizeCsvFormula(""), "");
});

test("CSV formula protection handles BOM, Unicode whitespace, and control/format prefixes", () => {
  const prefixes = [
    "\u0000", // NUL: not matched by JavaScript's \s
    "\u0001",
    "\u000b",
    "\u007f", // DEL
    "\u0085", // NEXT LINE: Unicode whitespace, not JavaScript's \s
    "\u009f", // C1 control
    "\u00a0", // no-break space
    "\u2003", // em space
    "\u200b", // zero-width space / format character
    "\ufeff", // BOM when embedded in a cell
    "\u0000\u2003\u0085", // mixed prefixes
  ];
  const starters = ["=", "+", "-", "@"];

  for (const prefix of prefixes) {
    for (const starter of starters) {
      const value = `${prefix}${starter}1+1`;
      assert.equal(
        sanitizeCsvFormula(value),
        `'${value}`,
        `should neutralize U+${prefix.codePointAt(0)?.toString(16).toUpperCase()} before ${starter}`,
      );
      // The protection remains in place with a non-comma CSV dialect and the
      // cell is quoted per the selected delimiter/RFC-style escaping rules.
      assert.equal(formatCsvCell(`${value};nota`, ";"), `"'${value};nota"`);
    }
  }
});

test("CSV keeps legitimate numeric cells numeric and leaves JSON text unchanged", () => {
  assert.equal(formatCsvCell(-123), "-123");
  assert.equal(formatCsvCell(0), "0");
  assert.equal(formatCsvCell("-123"), `"'-123"`);
  assert.equal(formatCsvCell("+123"), `"'+123"`);
  assert.equal(formatCsvRow(["=1+1", "texto", -123], ";"), `"'=1+1";texto;-123`);

  const formulaText = "\u0085=1+1";
  const parsed = JSON.parse(exportTripToJSON({ trip: { title: formulaText } }));
  assert.equal(parsed.trip.title, formulaText);
});

test("trip CSV export retains adversarial-prefix protection with a custom delimiter", () => {
  const csv = exportTripToCSV(
    {
      trip: { title: "\u0000=1+1", destination: "\u0085+2;nota" },
      bookings: [{ id: "b1", title: "\u200b@cmd" }],
      itineraryStops: [{
        id: "s1",
        cityName: "Austin",
        items: [{ id: "i1", title: "\u009f-atividade" }],
      }],
      shoppingLists: [{
        id: "l1",
        title: "Lista",
        items: [{ id: "sh1", title: "\ufeff=produto" }],
      }],
    },
    { delimiter: ";" },
  );

  assert.ok(csv.includes(`"'\u0000=1+1"`));
  assert.ok(csv.includes(`"'\u0085+2;nota"`));
  assert.ok(csv.includes(`"'\u200b@cmd"`));
  assert.ok(csv.includes(`"'\u009f-atividade"`));
  // The model trims an embedded BOM before CSV formatting; its formula is still neutralized.
  assert.ok(csv.includes(`"'=produto"`));
});

test("formatCsvCell escapes quotes, commas, newlines and sanitizes formula injection", () => {
  // Plain cell
  assert.equal(formatCsvCell("Simples"), "Simples");

  // Numbers and booleans
  assert.equal(formatCsvCell(12345), "12345");
  assert.equal(formatCsvCell(0), "0");
  assert.equal(formatCsvCell(-50), "-50");
  assert.equal(formatCsvCell(true), "true");
  assert.equal(formatCsvCell(false), "false");

  // Null and undefined
  assert.equal(formatCsvCell(null), "");
  assert.equal(formatCsvCell(undefined), "");

  // Commas and quotes
  assert.equal(formatCsvCell("Santiago, Chile"), '"Santiago, Chile"');
  assert.equal(formatCsvCell('Hotel "Estrela"'), '"Hotel ""Estrela"""');
  assert.equal(formatCsvCell("Linha 1\nLinha 2"), '"Linha 1\nLinha 2"');

  // Formula injection cells are sanitized and quoted
  assert.equal(formatCsvCell("=1+1"), `"'=1+1"`);
  assert.equal(formatCsvCell("+SOMAR(A1)"), `\"'+SOMAR(A1)\"`);
  assert.equal(formatCsvCell("@alerta"), `\"'@alerta\"`);
});

test("formatCsvRow joins cells with custom delimiter", () => {
  assert.equal(
    formatCsvRow(["A", "B", "C,D"]),
    'A,B,"C,D"',
  );
  assert.equal(
    formatCsvRow(["A", "B", 100], ";"),
    "A;B;100",
  );
});

test("exportTripToJSON exports complete trip data with calculated equivalents and BRL/USD segregation", () => {
  const tripData = {
    trip: {
      id: "trip-patagonia",
      title: "Expedição Patagônia 2026",
      destination: "El Calafate & Torres del Paine",
      description: "Roteiro de trilhas e glaciares",
      startsOn: "2026-11-01",
      endsOn: "2026-11-15",
      status: "planejada",
      budgetCents: 1500000, // R$ 15.000,00
    },
    bookings: [
      {
        id: "b-flight-1",
        category: "flight",
        title: "Voo São Paulo -> Buenos Aires -> El Calafate",
        provider: "Aerolíneas Argentinas",
        startsAt: "2026-11-01T08:00:00Z",
        endsAt: "2026-11-01T16:00:00Z",
        status: "paid",
        paymentKind: "cash",
        costStatus: "known",
        cashAmountCents: 320000,
        feesCents: 15000,
        paymentStatus: "paid",
        confirmationCode: "AR12345",
      },
      {
        id: "b-miles-1",
        category: "flight",
        title: "Voo de retorno El Calafate -> Buenos Aires",
        provider: "LATAM",
        startsAt: "2026-11-15T10:00:00Z",
        endsAt: "2026-11-15T18:00:00Z",
        status: "reserved",
        paymentKind: "miles",
        milesAmount: 45000,
        mileThousandCostCents: 2200, // R$ 22,00 / milheiro -> 45 * 22 = 990 reais = 99000 cents
        feesCents: 18500, // R$ 185,00
        paymentStatus: "pending",
        confirmationCode: "LA98765",
      },
      {
        id: "b-hotel-1",
        category: "lodging",
        title: "Hotel Glaciar de Los Andes",
        provider: "Booking.com",
        startsAt: "2026-11-01T14:00:00Z",
        endsAt: "2026-11-07T11:00:00Z",
        status: "cancelled",
        paymentKind: "cash",
        cashAmountCents: 200000, // R$ 2.000,00
        refundedAmountCents: 180000, // R$ 1.800,00 refunded
        disbursedAmountCents: 200000,
        freeCancellationUntil: "2026-10-25",
        cancellationPolicy: "Cancelamento gratuito até 25 de outubro",
      },
    ],
    itineraryStops: [
      {
        id: "stop-calafate",
        cityName: "El Calafate",
        region: "Santa Cruz",
        country: "Argentina",
        startsOn: "2026-11-01",
        endsOn: "2026-11-07",
        notes: "Base para o Perito Moreno",
        position: 1,
        items: [
          {
            id: "act-perito-moreno",
            stopId: "stop-calafate",
            category: "attraction",
            title: "Passeio Glaciar Perito Moreno",
            plannedOn: "2026-11-02",
            plannedTime: "09:00",
            endsOn: "2026-11-02",
            endsTime: "17:00",
            locationName: "Parque Nacional Los Glaciares",
            address: "Ruta Provincial 11, Santa Cruz",
            mapUrl: "https://maps.google.com/?q=Perito+Moreno",
            locationPrecision: "exact",
            status: "booked",
            priority: "high",
            durationMinutes: 480,
            travelMinutes: 90,
            details: "Mini-trekking sobre o gelo e passarelas",
          },
        ],
      },
    ],
    shoppingLists: [
      {
        id: "list-gear",
        title: "Equipamentos de Frio e Trilha",
        notes: "Comprar antes da viagem",
        position: 1,
        items: [
          {
            id: "shop-brl-1",
            listId: "list-gear",
            title: "Bota de Trekking Impermeável",
            category: "Calçados",
            status: "purchased",
            priority: "essential",
            quantity: 1,
            currency: "BRL",
            targetPriceCents: 80000, // R$ 800,00
            actualPriceCents: 75000, // R$ 750,00
            brand: "Salomon",
            model: "Quest 4 Gore-Tex",
            size: "42",
            purchasedAt: "2026-09-15",
          },
          {
            id: "shop-brl-2",
            listId: "list-gear",
            title: "Meias térmicas de lã merino",
            category: "Vestuário",
            status: "ready",
            priority: "high",
            quantity: 3,
            currency: "BRL",
            targetPriceCents: 15000, // R$ 150,00
            actualPriceCents: null,
          },
          {
            id: "shop-usd-1",
            listId: "list-gear",
            title: "Jaqueta Anorak Hardshell",
            category: "Vestuário",
            status: "purchased",
            priority: "essential",
            quantity: 1,
            currency: "USD",
            targetPriceCents: 30000, // US$ 300,00
            actualPriceCents: 28000, // US$ 280,00
            brand: "Arc'teryx",
            model: "Beta AR",
            size: "L",
            color: "Preto",
          },
          {
            id: "shop-usd-2",
            listId: "list-gear",
            title: "Mochila Cargueira 50L",
            category: "Mochilas",
            status: "idea",
            priority: "medium",
            quantity: 1,
            currency: "USD",
            targetPriceCents: 20000, // US$ 200,00
            actualPriceCents: null,
            brand: "Osprey",
          },
        ],
      },
    ],
  };

  const jsonString = exportTripToJSON(tripData);
  assert.ok(typeof jsonString === "string");
  const parsed = JSON.parse(jsonString);

  // Check version and trip metadata
  assert.equal(parsed.exportVersion, "1.0");
  assert.equal(parsed.trip.id, "trip-patagonia");
  assert.equal(parsed.trip.title, "Expedição Patagônia 2026");
  assert.equal(parsed.trip.destination, "El Calafate & Torres del Paine");
  assert.equal(parsed.trip.startsOn, "2026-11-01");
  assert.equal(parsed.trip.endsOn, "2026-11-15");
  assert.equal(parsed.trip.budgetCents, 1500000);
  assert.match(parsed.trip.formattedBudget, /R\$\s*15\.000,00/);

  // Check Bookings normalization and calculation
  assert.equal(parsed.bookings.length, 3);

  // Cash booking (paid)
  const bCash = parsed.bookings.find((b) => b.id === "b-flight-1");
  assert.equal(bCash.paymentKind, "cash");
  assert.equal(bCash.calculatedEquivalentCents, 320000 + 15000); // cash + fees = 335000
  assert.match(bCash.formattedEquivalent, /R\$\s*3\.350,00/);
  assert.equal(bCash.paymentStatus, "paid");
  assert.equal(bCash.paymentStatusLabel, "Pago");
  assert.equal(bCash.confirmationCode, "AR12345");

  // Miles booking (reserved)
  const bMiles = parsed.bookings.find((b) => b.id === "b-miles-1");
  assert.equal(bMiles.paymentKind, "miles");
  assert.equal(bMiles.milesAmount, 45000);
  assert.match(bMiles.formattedMiles, /45\.000/);
  // miles cost: 45 * 2200 cents = 99000 cents + 18500 fees = 117500 cents
  assert.equal(bMiles.calculatedEquivalentCents, 117500);
  assert.match(bMiles.formattedEquivalent, /R\$\s*1\.175,00/);
  assert.equal(bMiles.paymentStatus, "pending");

  // Cancelled booking with refund
  const bCancelled = parsed.bookings.find((b) => b.id === "b-hotel-1");
  assert.equal(bCancelled.status, "cancelled");
  assert.equal(bCancelled.calculatedEquivalentCents, 200000);
  assert.equal(bCancelled.refundedAmountCents, 180000);
  assert.equal(bCancelled.retainedCostCents, 20000); // 200000 - 180000 = 20000
  assert.match(bCancelled.formattedRetainedCost, /R\$\s*200,00/);

  // Check Financial Summary
  assert.ok(parsed.financialSummary);
  // Total mapped cost = active known (335000 + 117500 = 452500) + cancelled retained (20000) = 472500 cents
  assert.equal(parsed.financialSummary.bookings.totalMappedCostCents, 472500);
  assert.match(parsed.financialSummary.bookings.formattedTotalMappedCost, /R\$\s*4\.725,00/);
  // Remaining budget: 1500000 - 472500 = 1027500 cents
  assert.equal(parsed.financialSummary.budget.remainingCents, 1027500);
  assert.match(parsed.financialSummary.budget.formattedRemaining, /R\$\s*10\.275,00/);
  assert.equal(parsed.financialSummary.budget.isOverBudget, false);

  // Check Shopping Totals BRL and USD Segregation
  const shopSummary = parsed.financialSummary.shopping;
  assert.ok(shopSummary.BRL);
  assert.ok(shopSummary.USD);

  // BRL: 1 item purchased (actual 75000), 1 pending (target 15000) -> planned total 80000 + 15000 = 95000
  assert.equal(shopSummary.BRL.currency, "BRL");
  assert.equal(shopSummary.BRL.plannedCents, 95000);
  assert.match(shopSummary.BRL.formattedPlanned, /R\$\s*950,00/);
  assert.equal(shopSummary.BRL.purchasedCents, 75000);
  assert.match(shopSummary.BRL.formattedPurchased, /R\$\s*750,00/);
  assert.equal(shopSummary.BRL.actualPurchasedCents, 75000);
  assert.equal(shopSummary.BRL.pendingCents, 15000);

  // USD: 1 item purchased (actual 28000), 1 idea/pending (target 20000) -> planned total 30000 + 20000 = 50000
  assert.equal(shopSummary.USD.currency, "USD");
  assert.equal(shopSummary.USD.plannedCents, 50000);
  assert.match(shopSummary.USD.formattedPlanned, /US\$\s*500,00/);
  assert.equal(shopSummary.USD.purchasedCents, 28000);
  assert.match(shopSummary.USD.formattedPurchased, /US\$\s*280,00/);
  assert.equal(shopSummary.USD.actualPurchasedCents, 28000);
  assert.equal(shopSummary.USD.pendingCents, 20000);

  // Check Itinerary
  assert.equal(parsed.itinerary.length, 1);
  const stop = parsed.itinerary[0];
  assert.equal(stop.cityName, "El Calafate");
  assert.equal(stop.items.length, 1);
  assert.equal(stop.items[0].title, "Passeio Glaciar Perito Moreno");
  assert.equal(stop.items[0].locationPrecision, "exact");
  assert.equal(stop.items[0].durationMinutes, 480);
});

test("exportTripToCSV generates complete multi-section CSV with proper headers and escaping", () => {
  const tripData = {
    trip: {
      id: "trip-rio",
      title: "Fim de Semana no Rio",
      destination: "Rio de Janeiro, RJ",
      description: "Praias, gastronomia e descanso",
      startsOn: "2026-10-10",
      endsOn: "2026-10-12",
      status: "confirmada",
      budgetCents: 300000,
    },
    bookings: [
      {
        id: "b-rio-hotel",
        category: "lodging",
        title: 'Copacabana Palace, "Suíte Frente Mar"',
        provider: "Belmond",
        startsAt: "2026-10-10",
        endsAt: "2026-10-12",
        status: "paid",
        paymentKind: "cash",
        cashAmountCents: 250000,
        paymentStatus: "paid",
        notes: "Check-in antecipado solicitado, andar alto.",
      },
    ],
    itineraryStops: [
      {
        id: "stop-rio",
        cityName: "Rio de Janeiro",
        region: "RJ",
        country: "Brasil",
        startsOn: "2026-10-10",
        endsOn: "2026-10-12",
        items: [
          {
            id: "act-cristo",
            title: "Visita ao Cristo Redentor",
            plannedOn: "2026-10-11",
            plannedTime: "10:00",
            locationName: "Corcovado",
            address: "Parque Nacional da Tijuca, Rio de Janeiro",
            status: "planned",
            priority: "high",
          },
        ],
      },
    ],
    shoppingLists: [
      {
        id: "list-rio",
        title: "Lembrancinhas",
        items: [
          {
            id: "item-biscoito",
            title: "Biscoito Globo e Mate",
            category: "Comida",
            status: "purchased",
            currency: "BRL",
            targetPriceCents: 3000,
            actualPriceCents: 2500,
          },
        ],
      },
    ],
  };

  const csv = exportTripToCSV(tripData);
  assert.ok(typeof csv === "string");

  // Verify sections presence
  assert.match(csv, /# RESUMO DA VIAGEM/);
  assert.match(csv, /# RESERVAS/);
  assert.match(csv, /# ROTEIRO/);
  assert.match(csv, /# COMPRAS - TOTAIS POR MOEDA/);
  assert.match(csv, /# COMPRAS - ITENS/);

  // Verify trip summary content
  assert.match(csv, /Fim de Semana no Rio/);
  assert.match(csv, /"Rio de Janeiro, RJ"/);
  assert.match(csv, /R\$\s*3\.000,00/);

  // Verify quoted and escaped strings (double quotes within quotes)
  assert.match(csv, /"Copacabana Palace, ""Suíte Frente Mar"""/);
  assert.match(csv, /"Check-in antecipado solicitado, andar alto\."/);

  // Verify individual sections export
  const sections = exportTripToCSVSections(tripData);
  assert.match(sections.summary, /Campo,Valor/);
  assert.match(sections.bookings, /ID,Categoria,Nome Categoria,Título/);
  assert.match(sections.itinerary, /ID Parada,Cidade,Região/);
  assert.match(sections.shopping, /# COMPRAS - TOTAIS POR MOEDA/);

  // Verify section selector
  const bookingsOnly = exportTripToCSV(tripData, { section: "bookings" });
  assert.match(bookingsOnly, /Copacabana Palace/);
  assert.doesNotMatch(bookingsOnly, /# RESUMO DA VIAGEM/);
  assert.doesNotMatch(bookingsOnly, /# ROTEIRO/);

  // Verify custom delimiter (e.g. semicolon ';')
  const semiCsv = exportTripToCSV(tripData, { delimiter: ";" });
  assert.match(semiCsv, /Campo;Valor/);
  assert.match(semiCsv, /ID da Viagem;trip-rio/);

  // Verify BOM support
  const bomCsv = exportTripToCSV(tripData, { bom: true });
  assert.ok(bomCsv.startsWith("\uFEFF# RESUMO DA VIAGEM"));
});

test("exportTripToCSV sanitizes formula injection across all fields", () => {
  const maliciousTrip = {
    trip: {
      id: "trip-injection",
      title: "=CMD|' /C calc'!A0",
      destination: "@google.com",
      description: "+SOMAR(A1:B10)",
      status: "-danger",
    },
    bookings: [
      {
        id: "b-1",
        title: "=SUM(1,2)",
        provider: "+5511999999999",
        confirmationCode: "@HACKED",
        notes: "- executar script malicioso",
        cancellationPolicy: "=IMPORTXML()",
      },
    ],
    itineraryStops: [
      {
        id: "stop-1",
        cityName: "=HYPERLINK()",
        notes: "+observacao",
        items: [
          {
            id: "item-1",
            title: "@alvo",
            locationName: "=calc",
            address: "-avenida principal",
            details: "+detalhes perigosos",
          },
        ],
      },
    ],
    shoppingLists: [
      {
        id: "list-1",
        title: "=SOMA(1+1)",
        items: [
          {
            id: "s-1",
            title: "+Iphone 16",
            brand: "@Apple",
            model: "=Pro Max",
            description: "-comprar urgente",
            practicalNotes: "@loja fisica",
          },
        ],
      },
    ],
  };

  const csv = exportTripToCSV(maliciousTrip);

  // None of the malicious formulas should be unescaped
  // Every one of them must be prefixed with a single quote (')
  assert.match(csv, /"'=CMD\|' \/C calc'!A0"/);
  assert.match(csv, /"'@google\.com"/);
  assert.match(csv, /"'\+SOMAR\(A1:B10\)"/);
  assert.match(csv, /"'-danger"/);
  assert.match(csv, /"'=SUM\(1,2\)"/);
  assert.match(csv, /"'\+5511999999999"/);
  assert.match(csv, /"'@HACKED"/);
  assert.match(csv, /"'- executar script malicioso"/);
  assert.match(csv, /"'=IMPORTXML\(\)"/);
  assert.match(csv, /"'=HYPERLINK\(\)"/);
  assert.match(csv, /"'\+observacao"/);
  assert.match(csv, /"'@alvo"/);
  assert.match(csv, /"'=calc"/);
  assert.match(csv, /"'-avenida principal"/);
  assert.match(csv, /"'\+detalhes perigosos"/);
  assert.match(csv, /"'=SOMA\(1\+1\)"/);
  assert.match(csv, /"'\+Iphone 16"/);
  assert.match(csv, /"'@Apple"/);
  assert.match(csv, /"'=Pro Max"/);
  assert.match(csv, /"'-comprar urgente"/);
  assert.match(csv, /"'@loja fisica"/);
});

test("handles empty and partial trip data gracefully without throwing", () => {
  // 1. Completely empty object
  const emptyResult = buildTripExportModel({});
  assert.equal(emptyResult.trip.id, "");
  assert.equal(emptyResult.trip.title, "Viagem sem título");
  assert.equal(emptyResult.trip.budgetCents, null);
  assert.equal(emptyResult.trip.formattedBudget, "—");
  assert.equal(emptyResult.bookings.length, 0);
  assert.equal(emptyResult.itinerary.length, 0);
  assert.equal(emptyResult.shoppingLists.length, 0);
  assert.equal(emptyResult.financialSummary.budget.mappedCostCents, 0);
  assert.equal(emptyResult.financialSummary.shopping.BRL.itemCount, 0);
  assert.equal(emptyResult.financialSummary.shopping.USD.itemCount, 0);

  const emptyJson = exportTripToJSON({});
  assert.ok(emptyJson.includes('"exportVersion": "1.0"'));

  const emptyCsv = exportTripToCSV({});
  assert.match(emptyCsv, /# RESUMO DA VIAGEM/);
  assert.match(emptyCsv, /# RESERVAS/);
  assert.match(emptyCsv, /# ROTEIRO/);
  assert.match(emptyCsv, /# COMPRAS - TOTAIS POR MOEDA/);

  // 2. Partial data with missing/null properties
  const partialData = {
    trip: {
      id: "trip-minimal",
      title: "Viagem Curta",
      startsOn: null,
      endsOn: undefined,
      budgetCents: -100, // Invalid budget should normalize to null
    },
    bookings: [
      {
        id: "b-unknown",
        title: "Hospedagem a confirmar",
        category: "lodging",
        costStatus: "unknown",
        paymentKind: "cash",
        cashAmountCents: null,
        status: "planned",
      },
      {
        id: "b-invalid-miles",
        title: "Voo com milhas incompletas",
        category: "flight",
        paymentKind: "miles",
        milesAmount: null,
        mileThousandCostCents: null,
      },
    ],
    itineraryStops: [
      {
        id: "stop-no-items",
        cityName: "Curitiba",
        items: [],
      },
    ],
    shoppingLists: [
      {
        id: "list-no-items",
        title: "Lista Vazia",
        items: [],
      },
      {
        id: "list-partial-items",
        title: "Itens sem preço",
        items: [
          {
            id: "s-noprice",
            title: "Item de pesquisa",
            targetPriceCents: null,
            actualPriceCents: null,
            status: "idea",
            currency: "BRL",
          },
        ],
      },
    ],
  };

  const model = buildTripExportModel(partialData);
  assert.equal(model.trip.budgetCents, null);
  assert.equal(model.bookings[0].calculatedEquivalentCents, null);
  assert.equal(model.bookings[0].formattedEquivalent, "—");
  assert.equal(model.bookings[1].calculatedEquivalentCents, null);

  // Itinerary stop without items is preserved in stop list
  assert.equal(model.itinerary.length, 1);
  assert.equal(model.itinerary[0].cityName, "Curitiba");

  // Shopping item without price tracks in missing count
  const brlTotals = model.financialSummary.shopping.BRL;
  assert.equal(brlTotals.itemCount, 1);
  assert.equal(brlTotals.missingPlannedCount, 1);
  assert.equal(brlTotals.plannedCents, 0);

  // CSV generation works without errors
  const partialCsv = exportTripToCSV(partialData);
  assert.match(partialCsv, /Curitiba/);
  assert.match(partialCsv, /Hospedagem a confirmar/);
  assert.match(partialCsv, /Item de pesquisa/);
});

test("exportTripToJSON supports pretty false for compact output", () => {
  const trip = { id: "t1", title: "Compact Trip" };
  const compact = exportTripToJSON(trip, { pretty: false });
  assert.doesNotMatch(compact, /\n\s\s"/);
  assert.equal(JSON.parse(compact).trip.title, "Compact Trip");

  const pretty = exportTripToJSON(trip, { pretty: true });
  assert.match(pretty, /\n  "trip": {/);
});

test("exportTripToCSV individual sections output only their specific table", () => {
  const data = {
    trip: { id: "t1", title: "Trip" },
    itineraryStops: [
      {
        id: "s1",
        cityName: "Florianópolis",
        items: [{ id: "i1", title: "Praia da Joaquina" }],
      },
    ],
    shoppingLists: [
      {
        id: "l1",
        title: "Praia",
        items: [{ id: "sh1", title: "Protetor Solar", currency: "BRL", targetPriceCents: 5000 }],
      },
    ],
  };

  const itineraryOnly = exportTripToCSV(data, { section: "itinerary" });
  assert.match(itineraryOnly, /ID Parada,Cidade,Região/);
  assert.match(itineraryOnly, /Florianópolis/);
  assert.match(itineraryOnly, /Praia da Joaquina/);
  assert.doesNotMatch(itineraryOnly, /# RESUMO DA VIAGEM/);
  assert.doesNotMatch(itineraryOnly, /# COMPRAS/);

  const shoppingOnly = exportTripToCSV(data, { section: "shopping" });
  assert.match(shoppingOnly, /# COMPRAS - TOTAIS POR MOEDA/);
  assert.match(shoppingOnly, /# COMPRAS - ITENS/);
  assert.match(shoppingOnly, /Protetor Solar/);
  assert.doesNotMatch(shoppingOnly, /# ROTEIRO/);
  assert.doesNotMatch(shoppingOnly, /Florianópolis/);

  const summaryOnly = exportTripToCSV(data, { section: "summary" });
  assert.match(summaryOnly, /Campo,Valor/);
  assert.match(summaryOnly, /Título,Trip/);
  assert.doesNotMatch(summaryOnly, /Praia da Joaquina/);
});

test("shopping totals ignore skipped items and maintain segregation", () => {
  const data = {
    trip: { id: "t1", title: "Skipped test" },
    shoppingItems: [
      {
        id: "s-brl-active",
        title: "Item Ativo BRL",
        status: "ready",
        currency: "BRL",
        targetPriceCents: 10000,
      },
      {
        id: "s-brl-skipped",
        title: "Item Descartado BRL",
        status: "skipped",
        currency: "BRL",
        targetPriceCents: 50000,
      },
      {
        id: "s-usd-active",
        title: "Item Ativo USD",
        status: "purchased",
        currency: "USD",
        targetPriceCents: 2000,
        actualPriceCents: 1800,
      },
      {
        id: "s-usd-skipped",
        title: "Item Descartado USD",
        status: "skipped",
        currency: "USD",
        targetPriceCents: 99000,
        actualPriceCents: 99000,
      },
    ],
  };

  const model = buildTripExportModel(data);
  // BRL: only the active item counts (10000), skipped item (50000) is excluded
  assert.equal(model.financialSummary.shopping.BRL.plannedCents, 10000);
  assert.equal(model.financialSummary.shopping.BRL.itemCount, 1);

  // USD: only the active item counts (1800 purchased, 2000 planned), skipped item is excluded
  assert.equal(model.financialSummary.shopping.USD.plannedCents, 2000);
  assert.equal(model.financialSummary.shopping.USD.purchasedCents, 1800);
  assert.equal(model.financialSummary.shopping.USD.itemCount, 1);
});

test("handles cancelled bookings awaiting refund vs resolved refunds", () => {
  const data = {
    trip: { id: "t1", title: "Refunds", budgetCents: 100000 },
    bookings: [
      {
        id: "b1",
        title: "Reserva cancelada sem reembolso definido",
        status: "cancelled",
        paymentKind: "cash",
        costStatus: "known",
        cashAmountCents: 30000,
        refundedAmountCents: null,
      },
      {
        id: "b2",
        title: "Reserva cancelada com reembolso total",
        status: "cancelled",
        paymentKind: "cash",
        costStatus: "known",
        cashAmountCents: 40000,
        refundedAmountCents: 40000,
      },
    ],
  };

  const model = buildTripExportModel(data);
  const fin = model.financialSummary.bookings;

  // b1 has unknown refund -> awaiting refund count 1, exposure 30000, retained cost 0
  assert.equal(fin.cancelledAwaitingRefundCount, 1);
  assert.equal(fin.cancelledAwaitingRefundCents, 30000);

  // b2 has total refund -> retained cost is 0 (40000 - 40000)
  assert.equal(fin.cancelledRetainedCostCents, 0);
  assert.equal(fin.refundedValueCents, 40000);
  assert.equal(fin.refundedCount, 1);
});
