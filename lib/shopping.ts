import {
  isShoppingCurrency,
  normalizeShoppingCurrency,
  type ShoppingCurrency,
} from "./money.ts";

export type ShoppingStatus = "idea" | "researching" | "ready" | "purchased" | "skipped";
export type ShoppingPriority = "low" | "medium" | "high" | "essential";
export type ShoppingSourceType = "online" | "physical";
export type { ShoppingCurrency };

export type ShoppingSource = {
  id: string;
  itemId: string;
  sourceType: ShoppingSourceType;
  isPreferred: boolean;
  storeName: string;
  productUrl: string;
  cityName: string;
  address: string;
  mapUrl: string;
  openingHours: string;
  observedPriceCents: number | null;
  currency: ShoppingCurrency;
  availability: string;
  visitOn: string;
  deliveryDestination: string;
  acceptsPackagesConfirmed: boolean | null;
  acceptanceFrom: string;
  deliverBy: string;
  estimatedDeliveryDays: number | null;
  bufferDays: number;
  purchaseBy: string;
  reminderOn: string;
  trackingCode: string;
  trackingUrl: string;
  notes: string;
};

export type ShoppingImage = {
  id: string;
  itemId: string;
  storagePath: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  isPrimary: boolean;
  position: number;
  signedUrl?: string;
};

export type ShoppingItem = {
  id: string;
  listId: string;
  title: string;
  description: string;
  category: string;
  status: ShoppingStatus;
  priority: ShoppingPriority;
  quantity: number;
  brand: string;
  model: string;
  size: string;
  color: string;
  sku: string;
  recipient: string;
  targetPriceCents: number | null;
  actualPriceCents: number | null;
  currency: ShoppingCurrency;
  practicalNotes: string;
  purchasedAt: string | null;
  position: number;
  updatedAt: string;
  sources: ShoppingSource[];
  images: ShoppingImage[];
};

export type ShoppingList = {
  id: string;
  tripId: string;
  title: string;
  notes: string;
  position: number;
  canEdit: boolean;
  items: ShoppingItem[];
};

export type ShoppingItemDraft = {
  listId: string;
  title: string;
  description: string;
  category: string;
  status: ShoppingStatus;
  priority: ShoppingPriority;
  quantity: number;
  brand: string;
  model: string;
  size: string;
  color: string;
  sku: string;
  recipient: string;
  targetPriceCents: number | null;
  actualPriceCents: number | null;
  currency: ShoppingCurrency;
  practicalNotes: string;
  /** Present when creating an item (first option). Omitted when editing item fields only. */
  source?: Omit<ShoppingSource, "id" | "itemId" | "purchaseBy">;
  imageFiles: File[];
  legibilityMode: boolean;
};

export const shoppingStatusMeta: Record<ShoppingStatus, { label: string; tone: string }> = {
  idea: { label: "Ideia", tone: "neutral" },
  researching: { label: "Pesquisando", tone: "blue" },
  ready: { label: "Pronto para comprar", tone: "gold" },
  purchased: { label: "Comprado", tone: "green" },
  skipped: { label: "Descartado", tone: "slate" },
};

export const shoppingPriorityMeta: Record<ShoppingPriority, { label: string; icon: string }> = {
  low: { label: "Baixa", icon: "○" },
  medium: { label: "Média", icon: "◇" },
  high: { label: "Alta", icon: "!" },
  essential: { label: "Essencial", icon: "★" },
};

export const shoppingCategories = [
  ["electronics", "Eletrônicos"],
  ["clothing", "Roupas"],
  ["beauty", "Beleza"],
  ["food", "Comidas e bebidas"],
  ["gifts", "Presentes"],
  ["home", "Casa"],
  ["sports", "Esporte"],
  ["collectibles", "Colecionáveis"],
  ["other", "Outros"],
] as const;

export function calculatePurchaseBy(
  deliverBy: string,
  estimatedDeliveryDays: number | null,
  bufferDays: number,
) {
  if (!deliverBy || estimatedDeliveryDays === null) return "";
  const date = new Date(`${deliverBy}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - estimatedDeliveryDays - bufferDays);
  return date.toISOString().slice(0, 10);
}

export function validateShoppingSourcePayload(
  source: Omit<ShoppingSource, "id" | "itemId" | "purchaseBy">,
) {
  if (!isShoppingCurrency(source.currency)) {
    return "Moeda inválida. Use Real (R$) ou Dólar (US$).";
  }
  const urls = [
    ["Link do produto", source.productUrl],
    ["Google Maps", source.mapUrl],
    ["Rastreamento", source.trackingUrl],
  ];
  for (const [label, value] of urls) {
    if (value && !/^https?:\/\//i.test(value)) return `${label}: use um endereço iniciado por http:// ou https://.`;
  }
  if (
    source.observedPriceCents !== null
    && (!Number.isSafeInteger(source.observedPriceCents) || source.observedPriceCents < 0)
  ) {
    return "Informe um preço observado válido e não negativo.";
  }
  if (
    source.estimatedDeliveryDays !== null
    && (!Number.isInteger(source.estimatedDeliveryDays)
      || source.estimatedDeliveryDays < 0
      || source.estimatedDeliveryDays > 365)
  ) {
    return "O prazo estimado deve ser um número inteiro entre 0 e 365 dias.";
  }
  if (!Number.isInteger(source.bufferDays) || source.bufferDays < 0 || source.bufferDays > 60) {
    return "A margem de segurança deve ser um número inteiro entre 0 e 60 dias.";
  }
  if (
    source.sourceType === "online"
    && source.acceptanceFrom
    && source.deliverBy
    && source.deliverBy < source.acceptanceFrom
  ) {
    return "A data limite de entrega não pode ser anterior ao início do recebimento.";
  }
  return null;
}

export function validateShoppingDraft(draft: ShoppingItemDraft, options?: { requireSource?: boolean }) {
  if (!draft.listId) return "Escolha uma lista.";
  if (draft.title.trim().length < 2) return "Informe um item com pelo menos 2 caracteres.";
  if (draft.title.trim().length > 180) return "O nome do item deve ter no máximo 180 caracteres.";
  if (!Number.isFinite(draft.quantity) || draft.quantity <= 0 || draft.quantity > 99_999_999.99) {
    return "Informe uma quantidade válida e maior que zero.";
  }
  if (draft.description.length > 4000) return "A descrição deve ter no máximo 4.000 caracteres.";
  if (draft.imageFiles.length > 5) return "Anexe no máximo 5 imagens por item.";
  for (const image of draft.imageFiles) {
    if (image.size <= 0) return `A imagem ${image.name || "selecionada"} está vazia.`;
    if (image.size > 20 * 1024 * 1024) return `A imagem ${image.name || "selecionada"} deve ter no máximo 20 MB.`;
    if (!image.type.startsWith("image/")) return `${image.name || "O arquivo selecionado"} não é uma imagem válida.`;
  }
  for (const price of [draft.targetPriceCents, draft.actualPriceCents]) {
    if (price !== null && (!Number.isSafeInteger(price) || price < 0)) {
      return "Informe preços válidos e não negativos para o item.";
    }
  }
  if (!isShoppingCurrency(draft.currency)) {
    return "Moeda do item inválida. Use Real (R$) ou Dólar (US$).";
  }
  const requireSource = options?.requireSource ?? true;
  if (requireSource && !draft.source) return "Informe ao menos uma opção de compra.";
  if (draft.source) {
    const sourceError = validateShoppingSourcePayload(draft.source);
    if (sourceError) return sourceError;
  }
  return null;
}

export function validateShoppingSourceCurrency(currency: string) {
  if (!isShoppingCurrency(currency)) {
    return "Moeda inválida. Use Real (R$) ou Dólar (US$).";
  }
  return null;
}

/** Normalize currency codes loaded from the database (legacy/unknown → BRL). */
export function coerceShoppingCurrency(value: string | null | undefined): ShoppingCurrency {
  return normalizeShoppingCurrency(value);
}

export async function compressShoppingImage(file: File, legibilityMode = false) {
  if (!file.type.startsWith("image/")) throw new Error(`${file.name} não é uma imagem válida.`);
  if (file.size <= 0) throw new Error(`${file.name} está vazia.`);
  if (file.size > 20 * 1024 * 1024) throw new Error(`${file.name} deve ter no máximo 20 MB.`);

  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const maxDimension = legibilityMode ? 2000 : 1600;
    const initialScale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    let width = Math.max(1, Math.round(bitmap.width * initialScale));
    let height = Math.max(1, Math.round(bitmap.height * initialScale));
    let quality = legibilityMode ? 0.86 : 0.8;
    const targetBytes = legibilityMode ? 700 * 1024 : 450 * 1024;
    let blob: Blob | null = null;

    for (let attempt = 0; attempt < 6; attempt += 1) {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) throw new Error("Seu navegador não conseguiu processar a imagem.");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
      context.drawImage(bitmap, 0, 0, width, height);
      blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
      if (!blob) throw new Error("Não foi possível converter a imagem para WebP.");
      if (blob.size <= targetBytes || width <= 900) break;
      quality = Math.max(0.68, quality - 0.05);
      width = Math.round(width * 0.88);
      height = Math.round(height * 0.88);
    }

    if (!blob) throw new Error("Não foi possível processar a imagem.");
    const baseName = file.name.replace(/\.[^.]+$/, "").replace(/[^a-z0-9_-]+/gi, "-") || "item";
    return {
      file: new File([blob], `${baseName}.webp`, { type: "image/webp" }),
      width,
      height,
    };
  } finally {
    bitmap.close();
  }
}

export type ShoppingCurrencyTotals = {
  currency: ShoppingCurrency;
  plannedCents: number | null;
  purchasedCents: number | null;
  actualPurchasedCents: number | null;
  pendingCents: number | null;
  itemCount: number;
  plannedCount: number;
  purchasedCount: number;
  pendingCount: number;
  missingPlannedCount: number;
  missingPurchasedCount: number;
  hasOverflow: boolean;
};

export type ShoppingTotalsSummary = {
  BRL: ShoppingCurrencyTotals;
  USD: ShoppingCurrencyTotals;
  hasOverflow: boolean;
};

export type ShoppingItemCostInput = {
  currency?: string | null;
  status?: ShoppingStatus | string | null;
  targetPriceCents?: number | null;
  actualPriceCents?: number | null;
};

function flattenShoppingItems(
  input: Iterable<ShoppingItemCostInput | ShoppingList> | Array<ShoppingItemCostInput | ShoppingList>,
): ShoppingItemCostInput[] {
  const items: ShoppingItemCostInput[] = [];
  for (const entry of input) {
    if (entry && typeof entry === "object" && "items" in entry && Array.isArray((entry as ShoppingList).items)) {
      items.push(...(entry as ShoppingList).items);
    } else if (entry) {
      items.push(entry as ShoppingItemCostInput);
    }
  }
  return items;
}

function emptyCurrencyTotals(currency: ShoppingCurrency): ShoppingCurrencyTotals {
  return {
    currency,
    plannedCents: 0,
    purchasedCents: 0,
    actualPurchasedCents: 0,
    pendingCents: 0,
    itemCount: 0,
    plannedCount: 0,
    purchasedCount: 0,
    pendingCount: 0,
    missingPlannedCount: 0,
    missingPurchasedCount: 0,
    hasOverflow: false,
  };
}

/**
 * Calculates planned and purchased shopping totals strictly segregated between
 * BRL and USD. Currencies are never converted or summed together.
 * Detects missing costs and overflow safely without converting unknown values to zero.
 */
export function calculateShoppingTotals(
  itemsOrLists: Iterable<ShoppingItemCostInput | ShoppingList> | Array<ShoppingItemCostInput | ShoppingList>,
): ShoppingTotalsSummary;
export function calculateShoppingTotals(
  itemsOrLists: Iterable<ShoppingItemCostInput | ShoppingList> | Array<ShoppingItemCostInput | ShoppingList>,
  currency: ShoppingCurrency,
): ShoppingCurrencyTotals;
export function calculateShoppingTotals(
  itemsOrLists: Iterable<ShoppingItemCostInput | ShoppingList> | Array<ShoppingItemCostInput | ShoppingList>,
  targetCurrency?: ShoppingCurrency,
): ShoppingTotalsSummary | ShoppingCurrencyTotals {
  const items = flattenShoppingItems(itemsOrLists);
  const summary: ShoppingTotalsSummary = {
    BRL: emptyCurrencyTotals("BRL"),
    USD: emptyCurrencyTotals("USD"),
    hasOverflow: false,
  };

  for (const item of items) {
    const currency = coerceShoppingCurrency(item.currency);
    const totals = summary[currency];
    const status = item.status || "idea";

    // Discarded/skipped items do not participate in planned or purchased totals
    if (status === "skipped") continue;

    totals.itemCount += 1;

    // Planned cost calculation
    if (item.targetPriceCents === null || item.targetPriceCents === undefined) {
      totals.missingPlannedCount += 1;
    } else if (typeof item.targetPriceCents !== "number" || !Number.isSafeInteger(item.targetPriceCents) || item.targetPriceCents < 0) {
      totals.hasOverflow = true;
      totals.plannedCents = null;
    } else {
      totals.plannedCount += 1;
      if (totals.plannedCents !== null) {
        if (totals.plannedCents > Number.MAX_SAFE_INTEGER - item.targetPriceCents) {
          totals.hasOverflow = true;
          totals.plannedCents = null;
        } else {
          totals.plannedCents += item.targetPriceCents;
        }
      }
    }

    // Purchased cost calculation
    if (status === "purchased") {
      const hasActual = item.actualPriceCents !== null && item.actualPriceCents !== undefined;
      const hasTarget = item.targetPriceCents !== null && item.targetPriceCents !== undefined;

      if (!hasActual && !hasTarget) {
        totals.missingPurchasedCount += 1;
      } else {
        totals.purchasedCount += 1;
      }

      // Strictly actual price paid
      if (hasActual) {
        if (typeof item.actualPriceCents !== "number" || !Number.isSafeInteger(item.actualPriceCents) || item.actualPriceCents < 0) {
          totals.hasOverflow = true;
          totals.actualPurchasedCents = null;
        } else if (totals.actualPurchasedCents !== null) {
          if (totals.actualPurchasedCents > Number.MAX_SAFE_INTEGER - item.actualPriceCents) {
            totals.hasOverflow = true;
            totals.actualPurchasedCents = null;
          } else {
            totals.actualPurchasedCents += item.actualPriceCents;
          }
        }
      }

      // Effective purchased price (actual price paid, fallback to target price if omitted)
      const effectivePurchased = hasActual ? item.actualPriceCents : item.targetPriceCents;
      if (effectivePurchased !== null && effectivePurchased !== undefined) {
        if (typeof effectivePurchased !== "number" || !Number.isSafeInteger(effectivePurchased) || effectivePurchased < 0) {
          totals.hasOverflow = true;
          totals.purchasedCents = null;
        } else if (totals.purchasedCents !== null) {
          if (totals.purchasedCents > Number.MAX_SAFE_INTEGER - effectivePurchased) {
            totals.hasOverflow = true;
            totals.purchasedCents = null;
          } else {
            totals.purchasedCents += effectivePurchased;
          }
        }
      }
    } else {
      // Pending (not yet purchased)
      if (item.targetPriceCents !== null && item.targetPriceCents !== undefined) {
        if (typeof item.targetPriceCents !== "number" || !Number.isSafeInteger(item.targetPriceCents) || item.targetPriceCents < 0) {
          totals.hasOverflow = true;
          totals.pendingCents = null;
        } else if (totals.pendingCents !== null) {
          if (totals.pendingCents > Number.MAX_SAFE_INTEGER - item.targetPriceCents) {
            totals.hasOverflow = true;
            totals.pendingCents = null;
          } else {
            totals.pendingCents += item.targetPriceCents;
          }
        }
        totals.pendingCount += 1;
      }
    }
  }

  summary.hasOverflow = summary.BRL.hasOverflow || summary.USD.hasOverflow;
  if (targetCurrency) {
    return summary[targetCurrency];
  }
  return summary;
}

export const summarizeShoppingTotals = calculateShoppingTotals;
