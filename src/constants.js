export const SPORTS = ["badminton", "swimming", "running", "strength"];
export const STAGES = ["Prospect", "Trial", "Active", "Paused", "Completed"];
export const METRICS = ["streak", "sessions", "load", "improved"];
export const PERIODS = ["month", "12w"];
export const STATUSES = ["active", "inactive"];

export const WEEKDAYS = [
  { dow: 1, short: "Mon", long: "Monday" },
  { dow: 2, short: "Tue", long: "Tuesday" },
  { dow: 3, short: "Wed", long: "Wednesday" },
  { dow: 4, short: "Thu", long: "Thursday" },
  { dow: 5, short: "Fri", long: "Friday" },
  { dow: 6, short: "Sat", long: "Saturday" },
  { dow: 0, short: "Sun", long: "Sunday" },
];

export const EXPECTED_COUNTS = {
  teams: 5,
  athletes: 40,
  plans: 40,
  sessions: 300,
  notes: 60,
  perSport: 10,
  perStage: 8,
  perTeam: 8,
  activeAthletes: 36,
  notSeenInFourWeeks: 5,
};

export function sportLabel(sport) {
  if (!sport || sport === "multi") return sport === "multi" ? "Multisport" : "";
  return sport.charAt(0).toUpperCase() + sport.slice(1);
}
