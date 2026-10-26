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
  if (!Number.isSafeInteger(cents)) return "—";

  const absoluteCents = Math.abs(cents);
  const wholeUnits = Math.floor(absoluteCents / 100);
  const fractionalCents = absoluteCents % 100;
  // Use a tiny negative amount for values between -1 and 0 so Intl keeps the
  // currency's negative pattern; replace only its fraction with exact cents.
  const valueToFormat = cents < 0 ? -(wholeUnits || 0.01) : wholeUnits;
  return moneyFormatter(normalizeShoppingCurrency(currency))
    .formatToParts(valueToFormat)
    .map((part) => part.type === "fraction"
      ? String(fractionalCents).padStart(2, "0")
      : part.value)
    .join("");
}

export function parseMoneyToCents(input: FormDataEntryValue | string | null) {
  const raw = String(input || "")
    .trim()
    .replace(/\s/g, "")
    .replace(/[^\d,.-]/g, "");
  if (!raw || !/\d/.test(raw)) return null;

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
  const fees = feesCents ?? 0;
  if (
    !Number.isSafeInteger(milesAmount)
    || !Number.isSafeInteger(mileThousandCostCents)
    || !Number.isSafeInteger(fees)
    || (milesAmount as number) < 0
    || (mileThousandCostCents as number) < 0
    || fees < 0
  ) return null;

  // Split whole thousands from the remainder so every multiplication stays
  // inside the safe-integer range. Round a nonnegative half-cent up.
  const miles = milesAmount as number;
  const cost = mileThousandCostCents as number;
  const safeLimitBeforeFees = Number.MAX_SAFE_INTEGER - fees;
  const wholeThousands = Math.floor(miles / 1000);
  if (cost > 0 && wholeThousands > Math.floor(safeLimitBeforeFees / cost)) return null;

  const wholeCost = wholeThousands * cost;
  const remainderCost = Math.round(((miles % 1000) * cost) / 1000);
  if (remainderCost > safeLimitBeforeFees - wholeCost) return null;
  return wholeCost + remainderCost + fees;
}

export function centsToInputValue(cents: number | null | undefined) {
  if (cents === null || cents === undefined) return "";
  if (!Number.isSafeInteger(cents)) return "";

  const absoluteCents = Math.abs(cents);
  const wholeUnits = Math.floor(absoluteCents / 100);
  const fractionalCents = String(absoluteCents % 100).padStart(2, "0");
  const sign = cents < 0 ? "-" : "";
  return `${sign}${wholeUnits.toLocaleString("pt-BR")},${fractionalCents}`;
}
