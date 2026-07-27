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
  return Number.isFinite(amount) ? Math.round(amount * 100) : null;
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
