/**
 * Expected Courtside numbers from the README section
 * "How the numbers are calculated", queried directly from the seed database.
 * This file does not import the app.
 */
import { DatabaseSync } from "node:sqlite";

export const DB_PATH = "/agent/repos/courtside/data/courtside.db";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const SPORTS = ["badminton", "swimming", "running", "strength"];
const STAGES = ["Prospect", "Trial", "Active", "Paused", "Completed"];
const WEEKDAYS = [
  { dow: 1, short: "Mon", long: "Monday" },
  { dow: 2, short: "Tue", long: "Tuesday" },
  { dow: 3, short: "Wed", long: "Wednesday" },
  { dow: 4, short: "Thu", long: "Thursday" },
  { dow: 5, short: "Fri", long: "Friday" },
  { dow: 6, short: "Sat", long: "Saturday" },
  { dow: 0, short: "Sun", long: "Sunday" },
];

const WEEK = "date(session_date, '-' || ((cast(strftime('%w', session_date) as integer) + 6) % 7) || ' days')";

function num(value) {
  return typeof value === "bigint" ? Number(value) : Number(value || 0);
}

export function withDb(fn) {
  const db = new DatabaseSync(DB_PATH);
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    db.exec("PRAGMA query_only = ON");
    return fn(db);
  } finally {
    db.close();
  }
}

export function query(sql, ...params) {
  return withDb((db) => db.prepare(sql).all(...params));
}

export function queryOne(sql, ...params) {
  return withDb((db) => db.prepare(sql).get(...params));
}

export function utcToday() {
  return new Date().toISOString().slice(0, 10);
}

export function addDays(iso, days) {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function mondayOf(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const offset = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - offset);
  return date.toISOString().slice(0, 10);
}

export function shortLabel(iso) {
  const [, month, day] = iso.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]}`;
}

export function longDate(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

export function weeksWindow(today = utcToday()) {
  const currentMonday = mondayOf(today);
  const start = addDays(currentMonday, -7 * 11);
  return {
    start,
    end: today,
    prevStart: addDays(start, -7 * 12),
    prevEnd: addDays(start, -1),
  };
}

export function monthWindow(today = utcToday()) {
  const [year, month] = today.split("-").map(Number);
  const start = `${year}-${String(month).padStart(2, "0")}-01`;
  const prevEndDate = new Date(Date.UTC(year, month - 1, 0));
  const prevEnd = prevEndDate.toISOString().slice(0, 10);
  const prevStart = `${prevEndDate.getUTCFullYear()}-${String(prevEndDate.getUTCMonth() + 1).padStart(2, "0")}-01`;
  return { start, end: today, prevStart, prevEnd };
}

export function windowFor(period, today = utcToday()) {
  if (period === "month") return { period, ...monthWindow(today) };
  return { period: "12w", ...weeksWindow(today) };
}

function weekStarts(today = utcToday()) {
  const start = weeksWindow(today).start;
  return Array.from({ length: 12 }, (_, index) => addDays(start, index * 7));
}

export function kpis(today = utcToday()) {
  const monday = mondayOf(today);
  const lastMonday = addDays(monday, -7);
  const lastSunday = addDays(monday, -1);
  const window = weeksWindow(today);
  const cutoff = addDays(today, -28);
  return withDb((db) => {
    const activeAthletes = num(db.prepare("SELECT COUNT(*) AS n FROM athletes WHERE status = 'active'").get().n);
    const sessionsThisWeek = num(db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE session_date BETWEEN ? AND ?").get(monday, today).n);
    const sessionsLastWeek = num(db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE session_date BETWEEN ? AND ?").get(lastMonday, lastSunday).n);
    const totals = db.prepare(`
      SELECT COUNT(*) AS n, COALESCE(SUM(attended), 0) AS attended
      FROM sessions
      WHERE session_date BETWEEN ? AND ?
    `).get(window.start, window.end);
    const attended = num(totals.attended);
    const sessions = num(totals.n);
    const notSeenInFourWeeks = num(db.prepare(`
      SELECT COUNT(*) AS n FROM athletes a
      WHERE NOT EXISTS (
        SELECT 1 FROM sessions s
        WHERE s.athlete_id = a.id AND s.attended = 1 AND s.session_date >= ?
      )
    `).get(cutoff).n);
    return {
      today,
      monday,
      cutoff,
      window,
      activeAthletes,
      sessionsThisWeek,
      sessionsLastWeek,
      attended,
      sessions,
      attendanceRate: sessions ? round1((attended / sessions) * 100) : 0,
      notSeenInFourWeeks,
    };
  });
}

export function weeklySessions(today = utcToday()) {
  const weeks = weekStarts(today);
  return withDb((db) => {
    const rows = db.prepare(`SELECT ${WEEK} AS weekStart, COUNT(*) AS value FROM sessions GROUP BY 1`).all();
    const map = new Map(rows.map((row) => [row.weekStart, num(row.value)]));
    const points = weeks.map((weekStart) => ({
      weekStart,
      label: shortLabel(weekStart),
      value: map.get(weekStart) || 0,
    }));
    const total = points.reduce((sum, point) => sum + point.value, 0);
    return { total, empty: total === 0, points };
  });
}

export function attendanceTrend(today = utcToday()) {
  const weeks = weekStarts(today);
  return withDb((db) => {
    const rows = db.prepare(`
      SELECT ${WEEK} AS weekStart, COUNT(*) AS total, COALESCE(SUM(attended), 0) AS attended
      FROM sessions
      GROUP BY 1
    `).all();
    const map = new Map(rows.map((row) => [row.weekStart, row]));
    const points = weeks.map((weekStart) => {
      const row = map.get(weekStart);
      const total = row ? num(row.total) : 0;
      const attended = row ? num(row.attended) : 0;
      return {
        weekStart,
        label: shortLabel(weekStart),
        total,
        attended,
        rate: total ? round1((attended / total) * 100) : 0,
      };
    });
    const attended = points.reduce((sum, point) => sum + point.attended, 0);
    const total = points.reduce((sum, point) => sum + point.total, 0);
    return {
      attended,
      total,
      rate: total ? round1((attended / total) * 100) : 0,
      empty: total === 0,
      points,
    };
  });
}

export function plansByStage() {
  return withDb((db) => {
    const rows = db.prepare("SELECT stage, COUNT(*) AS n FROM plans GROUP BY stage").all();
    const map = new Map(rows.map((row) => [row.stage, num(row.n)]));
    const points = STAGES.map((stage) => ({ stage, label: stage, value: map.get(stage) || 0 }));
    const total = points.reduce((sum, point) => sum + point.value, 0);
    return { total, empty: total === 0, points };
  });
}

export function loadBySport(today = utcToday()) {
  const weeks = weekStarts(today);
  return withDb((db) => {
    const rows = db.prepare(`
      SELECT ${WEEK} AS weekStart, sport,
             COALESCE(SUM(CASE WHEN attended = 1 THEN duration_min * intensity ELSE 0 END), 0) AS load
      FROM sessions
      GROUP BY 1, sport
    `).all();
    const map = new Map(rows.map((row) => [`${row.weekStart}|${row.sport}`, num(row.load)]));
    const series = SPORTS.map((sport) => ({
      sport,
      label: sport.charAt(0).toUpperCase() + sport.slice(1),
      values: weeks.map((weekStart) => map.get(`${weekStart}|${sport}`) || 0),
    }));
    const total = series.reduce((sum, item) => sum + item.values.reduce((a, b) => a + b, 0), 0);
    return {
      total,
      empty: total === 0,
      weeks: weeks.map((weekStart) => ({ weekStart, label: shortLabel(weekStart) })),
      series,
    };
  });
}

export function activeDays() {
  return withDb((db) => {
    const rows = db.prepare(`
      SELECT cast(strftime('%w', session_date) as integer) AS dow, COUNT(*) AS value
      FROM sessions
      GROUP BY dow
    `).all();
    const map = new Map(rows.map((row) => [num(row.dow), num(row.value)]));
    const points = WEEKDAYS.map((day) => ({
      dow: day.dow,
      label: day.short,
      long: day.long,
      value: map.get(day.dow) || 0,
    }));
    const total = points.reduce((sum, point) => sum + point.value, 0);
    return { total, empty: total === 0, points };
  });
}

export function athleteWeekly(athleteId, today = utcToday()) {
  const weeks = weekStarts(today);
  return withDb((db) => {
    const rows = db.prepare(`
      SELECT ${WEEK} AS weekStart,
             COUNT(*) AS sessions,
             COALESCE(SUM(attended), 0) AS attended,
             COALESCE(SUM(CASE WHEN attended = 1 THEN duration_min * intensity ELSE 0 END), 0) AS load
      FROM sessions
      WHERE athlete_id = ?
      GROUP BY 1
    `).all(athleteId);
    const map = new Map(rows.map((row) => [row.weekStart, row]));
    const points = weeks.map((weekStart) => {
      const row = map.get(weekStart);
      const sessions = row ? num(row.sessions) : 0;
      const attended = row ? num(row.attended) : 0;
      const load = row ? num(row.load) : 0;
      return {
        weekStart,
        label: shortLabel(weekStart),
        sessions,
        attended,
        attendanceRate: sessions ? round1((attended / sessions) * 100) : 0,
        load,
      };
    });
    const sessions = points.reduce((sum, point) => sum + point.sessions, 0);
    return { empty: sessions === 0, points };
  });
}

function hitsByAthlete(db, start, end) {
  const rows = db.prepare(`
    SELECT athlete_id AS athleteId, ${WEEK} AS weekStart
    FROM sessions
    WHERE attended = 1 AND session_date BETWEEN ? AND ?
    GROUP BY athlete_id, 2
  `).all(start, end);
  const map = new Map();
  for (const row of rows) {
    const id = num(row.athleteId);
    if (!map.has(id)) map.set(id, new Set());
    map.get(id).add(row.weekStart);
  }
  return map;
}

function streakFor(hits, end, grace) {
  if (!hits) return 0;
  let cursor = mondayOf(end);
  if (!hits.has(cursor)) {
    const previous = addDays(cursor, -7);
    if (grace && hits.has(previous)) cursor = previous;
    else return 0;
  }
  let count = 0;
  while (hits.has(cursor)) {
    count += 1;
    cursor = addDays(cursor, -7);
  }
  return count;
}

function totalsBetween(db, start, end, load) {
  const expr = load ? "COALESCE(SUM(duration_min * intensity), 0)" : "COUNT(*)";
  const rows = db.prepare(`
    SELECT athlete_id AS athleteId, ${expr} AS n
    FROM sessions
    WHERE attended = 1 AND session_date BETWEEN ? AND ?
    GROUP BY athlete_id
  `).all(start, end);
  return new Map(rows.map((row) => [num(row.athleteId), num(row.n)]));
}

export function leaderboard({ metric = "streak", period, sport = null, teamId = null } = {}, today = utcToday()) {
  if (!period) period = metric === "streak" ? "12w" : "month";
  const window = windowFor(period, today);
  const grace = window.end === today;
  return withDb((db) => {
    let current;
    let previous;
    if (metric === "streak") {
      current = hitsByAthlete(db, window.start, window.end);
      previous = hitsByAthlete(db, window.prevStart, window.prevEnd);
    } else if (metric === "sessions") {
      current = totalsBetween(db, window.start, window.end, false);
      previous = totalsBetween(db, window.prevStart, window.prevEnd, false);
    } else {
      current = totalsBetween(db, window.start, window.end, true);
      previous = totalsBetween(db, window.prevStart, window.prevEnd, true);
    }

    const athletes = db.prepare(`
      SELECT a.id AS id, a.name AS name, a.sport AS sport, a.team_id AS teamId, t.name AS teamName
      FROM athletes a
      LEFT JOIN teams t ON t.id = a.team_id
      WHERE (? IS NULL OR a.sport = ?)
        AND (? IS NULL OR a.team_id = ?)
    `).all(sport, sport, teamId, teamId);

    const rows = athletes.map((athlete) => {
      const id = num(athlete.id);
      let value;
      let prev;
      if (metric === "streak") {
        value = streakFor(current.get(id), window.end, grace);
        prev = streakFor(previous.get(id), window.prevEnd, false);
      } else {
        value = current.get(id) || 0;
        prev = previous.get(id) || 0;
      }
      return {
        athleteId: id,
        name: athlete.name,
        sport: athlete.sport,
        teamId: athlete.teamId == null ? null : num(athlete.teamId),
        teamName: athlete.teamName ?? null,
        value,
        change: value - prev,
      };
    });
    rows.sort((a, b) => {
      const left = metric === "improved" ? a.change : a.value;
      const right = metric === "improved" ? b.change : b.value;
      if (right !== left) return right - left;
      const byName = a.name.localeCompare(b.name);
      if (byName !== 0) return byName;
      return a.athleteId - b.athleteId;
    });
    return {
      metric,
      period,
      periodStart: window.start,
      periodEnd: window.end,
      previousStart: window.prevStart,
      previousEnd: window.prevEnd,
      rows: rows.map((row, index) => ({ rank: index + 1, highlight: index < 3, ...row })),
    };
  });
}

export function seedFacts(today = utcToday()) {
  const window = weeksWindow(today);
  return withDb((db) => {
    const one = (sql, ...params) => db.prepare(sql).get(...params);
    return {
      teams: num(one("SELECT COUNT(*) AS n FROM teams").n),
      athletes: num(one("SELECT COUNT(*) AS n FROM athletes").n),
      plans: num(one("SELECT COUNT(*) AS n FROM plans").n),
      sessions: num(one("SELECT COUNT(*) AS n FROM sessions").n),
      notes: num(one("SELECT COUNT(*) AS n FROM notes").n),
      sports: db.prepare("SELECT sport, COUNT(*) AS n FROM athletes GROUP BY sport ORDER BY sport").all()
        .map((row) => ({ sport: row.sport, n: num(row.n) })),
      stages: db.prepare("SELECT stage, COUNT(*) AS n FROM plans GROUP BY stage").all()
        .map((row) => ({ stage: row.stage, n: num(row.n) })),
      badEmail: num(one("SELECT COUNT(*) AS n FROM athletes WHERE email NOT LIKE '%@example.com' OR instr(email, '@') < 2").n),
      badPhone: num(one("SELECT COUNT(*) AS n FROM athletes WHERE phone IS NULL OR phone NOT GLOB '555-01[0-9][0-9]'").n),
      futureSessions: num(one("SELECT COUNT(*) AS n FROM sessions WHERE session_date > ?", today).n),
      outsideWindow: num(one("SELECT COUNT(*) AS n FROM sessions WHERE session_date < ? OR session_date > ?", window.start, window.end).n),
      badIntensity: num(one("SELECT COUNT(*) AS n FROM sessions WHERE typeof(intensity) != 'integer' OR intensity < 1 OR intensity > 10").n),
      badDuration: num(one("SELECT COUNT(*) AS n FROM sessions WHERE typeof(duration_min) != 'integer' OR duration_min < 1 OR duration_min > 300").n),
      badAttended: num(one("SELECT COUNT(*) AS n FROM sessions WHERE attended NOT IN (0, 1)").n),
      missed: num(one("SELECT COUNT(*) AS n FROM sessions WHERE attended = 0").n),
      attendedSessions: num(one("SELECT COUNT(*) AS n FROM sessions WHERE attended = 1").n),
      badSport: num(one("SELECT COUNT(*) AS n FROM sessions WHERE sport NOT IN ('badminton', 'swimming', 'running', 'strength')").n),
      sessionSports: db.prepare("SELECT DISTINCT sport FROM sessions ORDER BY sport").all().map((row) => row.sport),
      teamSports: db.prepare("SELECT sport FROM teams ORDER BY id").all().map((row) => row.sport),
    };
  });
}

export function athleteForCharts() {
  const candidates = withDb((db) => db.prepare(`
    SELECT a.id AS id, a.name AS name, a.email AS email, a.phone AS phone, a.sport AS sport
    FROM athletes a
    WHERE EXISTS (SELECT 1 FROM notes n WHERE n.athlete_id = a.id)
      AND EXISTS (SELECT 1 FROM sessions s WHERE s.athlete_id = a.id)
      AND EXISTS (SELECT 1 FROM plans p WHERE p.athlete_id = a.id)
    ORDER BY a.id
  `).all().map((row) => ({ ...row, id: num(row.id) })));
  for (const athlete of candidates) {
    const weekly = athleteWeekly(athlete.id);
    const fractional = weekly.points.some((point) => point.sessions > 1 && !Number.isInteger(point.attendanceRate));
    if (fractional) return athlete;
  }
  return candidates[0] || null;
}

export function sampleAthlete() {
  return withDb((db) => {
    const row = db.prepare(`
      SELECT a.id AS id, a.name AS name, a.email AS email, a.phone AS phone, a.sport AS sport
      FROM athletes a
      WHERE EXISTS (SELECT 1 FROM sessions s WHERE s.athlete_id = a.id)
        AND EXISTS (SELECT 1 FROM notes n WHERE n.athlete_id = a.id)
        AND EXISTS (SELECT 1 FROM plans p WHERE p.athlete_id = a.id)
      ORDER BY a.id
      LIMIT 1
    `).get();
    return row ? { ...row, id: num(row.id) } : null;
  });
}

export function emptyLeaderboardFilter() {
  return withDb((db) => {
    const teams = db.prepare("SELECT id, name FROM teams ORDER BY id").all();
    for (const sport of SPORTS) {
      for (const team of teams) {
        const count = num(db.prepare("SELECT COUNT(*) AS n FROM athletes WHERE sport = ? AND team_id = ?").get(sport, team.id).n);
        if (count === 0) return { sport, teamId: num(team.id), teamName: team.name };
      }
    }
    return null;
  });
}

export function signature() {
  return withDb((db) => JSON.stringify({
    teams: db.prepare("SELECT id, name, sport FROM teams ORDER BY id").all(),
    athletes: db.prepare("SELECT id, name, email, phone, sport, team_id, status, joined_on FROM athletes ORDER BY id").all(),
    plans: db.prepare("SELECT id, athlete_id, title, stage, goal, started_on FROM plans ORDER BY id").all(),
    sessions: db.prepare("SELECT id, athlete_id, session_date, sport, duration_min, intensity, attended FROM sessions ORDER BY id").all(),
    notes: db.prepare("SELECT id, athlete_id, session_id, body FROM notes ORDER BY id").all(),
  }));
}
