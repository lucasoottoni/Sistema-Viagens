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
