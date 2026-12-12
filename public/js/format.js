export const SPORTS = [
  { value: "badminton", label: "Badminton" },
  { value: "swimming", label: "Swimming" },
  { value: "running", label: "Running" },
  { value: "strength", label: "Strength" },
];

export const STAGES = ["Prospect", "Trial", "Active", "Paused", "Completed"];

export const STATUSES = [
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const numberFormat = new Intl.NumberFormat("en-GB");

export function sportLabel(sport) {
  return SPORTS.find((item) => item.value === sport)?.label || sport || "—";
}

export function formatDate(value) {
  if (!value) return "—";
  const [year, month, day] = String(value).slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return "—";
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

export function formatNumber(value) {
  return numberFormat.format(Number(value) || 0);
}

export function formatRate(value) {
  const rounded = Math.round(Number(value) * 10) / 10;
  return `${rounded}%`;
}

export function formatChange(value) {
  const number = Number(value) || 0;
  const text = numberFormat.format(Math.abs(number));
  if (number > 0) return { text: `+${text}`, className: "delta-up" };
  if (number < 0) return { text: `-${text}`, className: "delta-down" };
  return { text: "0", className: "delta-flat" };
}

export function todayIso() {
  const now = new Date();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const day = String(now.getUTCDate()).padStart(2, "0");
  return `${now.getUTCFullYear()}-${month}-${day}`;
}
