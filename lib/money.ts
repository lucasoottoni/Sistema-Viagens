/** Currencies supported in shopping lists (native storage, no FX). */
export const SHOPPING_CURRENCIES = ["BRL", "USD"] as const;
export type ShoppingCurrency = (typeof SHOPPING_CURRENCIES)[number];

export const shoppingCurrencyMeta: Record<
  ShoppingCurrency,
  { code: ShoppingCurrency; label: string; shortLabel: string; symbol: string }
> = {
  BRL: { code: "BRL", label: "Real (R$)", shortLabel: "R$", symbol: "R$" },
  USD: { code: "USD", label: "Dólar (US$)", shortLabel: "US$", symbol: "US$" },
};

export function isShoppingCurrency(value: string): value is ShoppingCurrency {
  return (SHOPPING_CURRENCIES as readonly string[]).includes(value);
}

export function normalizeShoppingCurrency(value: string | null | undefined): ShoppingCurrency {
  const code = String(value || "BRL").trim().toUpperCase();
  return isShoppingCurrency(code) ? code : "BRL";
}

const moneyFormatters = new Map<string, Intl.NumberFormat>();

function moneyFormatter(currency: ShoppingCurrency) {
  const key = currency;
  let formatter = moneyFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency,
      currencyDisplay: "symbol",
    });
    moneyFormatters.set(key, formatter);
  }
  return formatter;
}

/** Format minor units (cents) in the given shopping currency. */
export function formatMoneyCents(
  cents: number | null | undefined,
  currency: string | null | undefined = "BRL",
) {
  if (cents === null || cents === undefined) return "—";
  return moneyFormatter(normalizeShoppingCurrency(currency)).format(cents / 100);
}

export function parseMoneyToCents(input: FormDataEntryValue | string | null) {
  const raw = String(input || "")
    .trim()
    .replace(/\s/g, "")
    .replace(/[^\d,.-]/g, "");
  if (!raw || raw === "-") return null;

  const negative = raw.startsWith("-");
  const unsigned = raw.replace(/-/g, "");
  const lastComma = unsigned.lastIndexOf(",");
  const lastDot = unsigned.lastIndexOf(".");
  const separatorIndex = Math.max(lastComma, lastDot);
  let normalized: string;

  if (separatorIndex === -1) {
    normalized = unsigned;
  } else {
    const fraction = unsigned.slice(separatorIndex + 1).replace(/\D/g, "");
    const integer = unsigned.slice(0, separatorIndex).replace(/\D/g, "");
    const isDecimal = fraction.length > 0 && fraction.length <= 2;

    normalized = isDecimal
      ? `${integer || "0"}.${fraction}`
      : unsigned.replace(/\D/g, "");
  }

  const amount = Number(`${negative ? "-" : ""}${normalized}`);
  if (!Number.isFinite(amount)) return null;
  const cents = Math.round(amount * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

export function calculateMilesTotalCents(
  milesAmount: number | null | undefined,
  mileThousandCostCents: number | null | undefined,
  feesCents = 0,
) {
  const milesValue = milesAmount && mileThousandCostCents
    ? Math.round((milesAmount / 1000) * mileThousandCostCents)
    : 0;
  return milesValue + (feesCents || 0);
}

export function centsToInputValue(cents: number | null | undefined) {
  if (cents === null || cents === undefined) return "";
  return (cents / 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
