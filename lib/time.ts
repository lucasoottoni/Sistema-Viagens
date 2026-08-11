/** Pure time helpers shared by TimeField UI and unit tests. */

export function parseTimeValue(value: string): { hour: string; minute: string } | null {
  const match = String(value || "").trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return {
    hour: String(hour).padStart(2, "0"),
    minute: String(minute).padStart(2, "0"),
  };
}

export function formatTimeValue(hour: string, minute: string): string {
  return `${hour}:${minute}`;
}

export function nearestMinuteOption(minute: string): string {
  const n = Number(minute);
  if (!Number.isFinite(n)) return "00";
  const snapped = Math.round(n / 5) * 5;
  const clamped = Math.min(55, Math.max(0, snapped));
  return String(clamped).padStart(2, "0");
}
