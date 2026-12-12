const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function utcToday() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

export function parseIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return date;
}

export function addDays(date, days) {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

export function mondayOf(date) {
  const next = new Date(date.getTime());
  const offset = (next.getUTCDay() + 6) % 7;
  next.setUTCDate(next.getUTCDate() - offset);
  return next;
}

export function weekStartSql(column) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)?$/.test(column)) {
    throw new Error(`Unsafe column ${column}`);
  }
  return `date(${column}, '-' || ((cast(strftime('%w', ${column}) as integer) + 6) % 7) || ' days')`;
}

export function notSeenCutoff(today = utcToday()) {
  return isoDate(addDays(today, -28));
}

export function monthWindow(today) {
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const prevEnd = addDays(start, -1);
  const prevStart = new Date(Date.UTC(prevEnd.getUTCFullYear(), prevEnd.getUTCMonth(), 1));
  return {
    start: isoDate(start),
    end: isoDate(today),
    prevStart: isoDate(prevStart),
    prevEnd: isoDate(prevEnd),
  };
}

export function weeksWindow(today, weeks = 12) {
  const currentMonday = mondayOf(today);
  const start = addDays(currentMonday, -7 * (weeks - 1));
  return {
    start: isoDate(start),
    end: isoDate(today),
    prevStart: isoDate(addDays(start, -7 * weeks)),
    prevEnd: isoDate(addDays(start, -1)),
  };
}

export function windowFor(period, today = utcToday()) {
  if (period === "month") return { period, ...monthWindow(today) };
  if (period === "12w") return { period, ...weeksWindow(today, 12) };
  return null;
}

export function shortLabel(iso) {
  const date = parseIsoDate(iso);
  if (!date) return iso;
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

export function defaultPeriod(metric) {
  return metric === "streak" ? "12w" : "month";
}
