import { SPORTS, STAGES, WEEKDAYS, sportLabel } from "./constants.js";
import { addDays, isoDate, mondayOf, notSeenCutoff, shortLabel, utcToday, weekStartSql, windowFor } from "./dates.js";

function round1(value) {
  return Math.round(value * 10) / 10;
}

function weekRows(db, selectSql, params = []) {
  const start = windowFor("12w").start;
  return db.prepare(`
    WITH RECURSIVE weeks(week_start, n) AS (
      SELECT date(?), 1
      UNION ALL
      SELECT date(week_start, '+7 days'), n + 1 FROM weeks WHERE n < 12
    )
    ${selectSql}
  `).all(start, ...params);
}

const WEEK = weekStartSql("s.session_date");

export function weeklySessions(db) {
  const rows = weekRows(db, `
    SELECT w.week_start AS weekStart, COUNT(s.id) AS value
    FROM weeks w
    LEFT JOIN sessions s ON ${WEEK} = w.week_start
    GROUP BY w.week_start
    ORDER BY w.week_start
  `);
  const points = rows.map((row) => ({ weekStart: row.weekStart, label: shortLabel(row.weekStart), value: row.value }));
  const total = points.reduce((sum, point) => sum + point.value, 0);
  return { title: "Sessions per week", yLabel: "Sessions", total, empty: total === 0, points };
}

export function attendanceTrend(db) {
  const rows = weekRows(db, `
    SELECT w.week_start AS weekStart,
           COUNT(s.id) AS total,
           COALESCE(SUM(s.attended), 0) AS attended
    FROM weeks w
    LEFT JOIN sessions s ON ${WEEK} = w.week_start
    GROUP BY w.week_start
    ORDER BY w.week_start
  `);
  const points = rows.map((row) => ({
    weekStart: row.weekStart,
    label: shortLabel(row.weekStart),
    total: row.total,
    attended: row.attended,
    rate: row.total ? round1((row.attended / row.total) * 100) : 0,
  }));
  const attended = points.reduce((sum, point) => sum + point.attended, 0);
  const total = points.reduce((sum, point) => sum + point.total, 0);
  return {
    title: "Attendance rate",
    yLabel: "Attendance %",
    attended,
    total,
    rate: total ? round1((attended / total) * 100) : 0,
    empty: total === 0,
    points,
  };
}

export function plansByStage(db) {
  const counts = new Map(db.prepare("SELECT stage, COUNT(*) AS n FROM plans GROUP BY stage").all().map((row) => [row.stage, row.n]));
  const points = STAGES.map((stage) => ({ stage, label: stage, value: counts.get(stage) || 0 }));
  const total = points.reduce((sum, point) => sum + point.value, 0);
  return { title: "Plans per stage", xLabel: "Plans", total, empty: total === 0, points };
}

export function loadBySport(db) {
  const rows = weekRows(db, `
    SELECT w.week_start AS weekStart, s.sport AS sport,
           COALESCE(SUM(CASE WHEN s.attended = 1 THEN s.duration_min * s.intensity ELSE 0 END), 0) AS load
    FROM weeks w
    LEFT JOIN sessions s ON ${WEEK} = w.week_start
    GROUP BY w.week_start, s.sport
    ORDER BY w.week_start
  `);
  const weeks = [];
  const seen = new Set();
  const matrix = new Map();
  for (const row of rows) {
    if (!seen.has(row.weekStart)) {
      seen.add(row.weekStart);
      weeks.push({ weekStart: row.weekStart, label: shortLabel(row.weekStart) });
    }
    if (row.sport) matrix.set(`${row.weekStart}|${row.sport}`, row.load);
  }
  const series = SPORTS.map((sport) => ({
    sport,
    label: sportLabel(sport),
    values: weeks.map((week) => matrix.get(`${week.weekStart}|${sport}`) || 0),
  }));
  const total = series.reduce((sum, item) => sum + item.values.reduce((a, b) => a + b, 0), 0);
  return { title: "Training load by sport", yLabel: "Load (duration × intensity)", total, empty: total === 0, weeks, series };
}

export function activeDays(db) {
  const rows = db.prepare(`
    SELECT cast(strftime('%w', session_date) as integer) AS dow, COUNT(*) AS value
    FROM sessions
    GROUP BY dow
  `).all();
  const counts = new Map(rows.map((row) => [Number(row.dow), row.value]));
  const points = WEEKDAYS.map((day) => ({
    dow: day.dow,
    label: day.short,
    long: day.long,
    value: counts.get(day.dow) || 0,
  }));
  const total = points.reduce((sum, point) => sum + point.value, 0);
  return { title: "Most active days", yLabel: "Sessions", total, empty: total === 0, points };
}

export function athleteWeekly(db, athleteId) {
  const rows = weekRows(db, `
    SELECT w.week_start AS weekStart,
           COUNT(s.id) AS sessions,
           COALESCE(SUM(s.attended), 0) AS attended,
           COALESCE(SUM(CASE WHEN s.attended = 1 THEN s.duration_min * s.intensity ELSE 0 END), 0) AS load
    FROM weeks w
    LEFT JOIN sessions s ON s.athlete_id = ? AND ${WEEK} = w.week_start
    GROUP BY w.week_start
    ORDER BY w.week_start
  `, [athleteId]);
  const points = rows.map((row) => ({
    weekStart: row.weekStart,
    label: shortLabel(row.weekStart),
    sessions: row.sessions,
    attended: row.attended,
    attendanceRate: row.sessions ? round1((row.attended / row.sessions) * 100) : 0,
    load: row.load,
  }));
  const sessions = points.reduce((sum, point) => sum + point.sessions, 0);
  return { title: "Weekly load and attendance", athleteId, empty: sessions === 0, points };
}

function countMap(db, sql, start, end) {
  return new Map(db.prepare(sql).all(start, end).map((row) => [row.athleteId, row.n]));
}

function attendedMap(db, start, end) {
  return countMap(db, `
    SELECT athlete_id AS athleteId, COUNT(*) AS n
    FROM sessions
    WHERE attended = 1 AND session_date BETWEEN ? AND ?
    GROUP BY athlete_id
  `, start, end);
}

function loadMap(db, start, end) {
  return countMap(db, `
    SELECT athlete_id AS athleteId, COALESCE(SUM(duration_min * intensity), 0) AS n
    FROM sessions
    WHERE attended = 1 AND session_date BETWEEN ? AND ?
    GROUP BY athlete_id
  `, start, end);
}

function streakMap(db, start, end, grace) {
  const rows = db.prepare(`
    WITH RECURSIVE
    bounds AS (
      SELECT date(?, '-' || ((cast(strftime('%w', ?) as integer) + 6) % 7) || ' days') AS anchor_monday
    ),
    week_hits AS (
      SELECT athlete_id,
             date(session_date, '-' || ((cast(strftime('%w', session_date) as integer) + 6) % 7) || ' days') AS week_start
      FROM sessions
      WHERE attended = 1 AND session_date BETWEEN ? AND ?
      GROUP BY athlete_id, week_start
    ),
    start_weeks AS (
      SELECT a.id AS athlete_id,
        CASE
          WHEN EXISTS (
            SELECT 1 FROM week_hits w, bounds b
            WHERE w.athlete_id = a.id AND w.week_start = b.anchor_monday
          ) THEN (SELECT anchor_monday FROM bounds)
          WHEN ? = 1 AND EXISTS (
            SELECT 1 FROM week_hits w, bounds b
            WHERE w.athlete_id = a.id AND w.week_start = date(b.anchor_monday, '-7 days')
          ) THEN date((SELECT anchor_monday FROM bounds), '-7 days')
          ELSE NULL
        END AS week_start
      FROM athletes a
    ),
    chain AS (
      SELECT athlete_id, week_start, 1 AS n FROM start_weeks WHERE week_start IS NOT NULL
      UNION ALL
      SELECT c.athlete_id, date(c.week_start, '-7 days'), c.n + 1
      FROM chain c
      JOIN week_hits w ON w.athlete_id = c.athlete_id AND w.week_start = date(c.week_start, '-7 days')
    )
    SELECT athlete_id AS athleteId, MAX(n) AS streak
    FROM chain
    GROUP BY athlete_id
  `).all(end, end, start, end, grace ? 1 : 0);
  return new Map(rows.map((row) => [row.athleteId, row.streak]));
}

const VALUE_LABELS = {
  streak: "Weeks",
  sessions: "Attended sessions",
  load: "Load",
  improved: "Load",
};

export function leaderboard(db, { metric, period, sport = null, teamId = null }) {
  const today = utcToday();
  const window = windowFor(period, today);
  const grace = window.end === isoDate(today);
  let current;
  let previous;
  if (metric === "streak") {
    current = streakMap(db, window.start, window.end, grace);
    previous = streakMap(db, window.prevStart, window.prevEnd, false);
  } else if (metric === "sessions") {
    current = attendedMap(db, window.start, window.end);
    previous = attendedMap(db, window.prevStart, window.prevEnd);
  } else {
    current = loadMap(db, window.start, window.end);
    previous = loadMap(db, window.prevStart, window.prevEnd);
  }

  const athletes = db.prepare(`
    SELECT a.id, a.name, a.sport, a.team_id, t.name AS team_name
    FROM athletes a
    LEFT JOIN teams t ON t.id = a.team_id
    WHERE (? IS NULL OR a.sport = ?)
      AND (? IS NULL OR a.team_id = ?)
    ORDER BY a.id
  `).all(sport, sport, teamId, teamId);

  const rows = athletes.map((athlete) => {
    const value = current.get(athlete.id) || 0;
    const prev = previous.get(athlete.id) || 0;
    return {
      athleteId: athlete.id,
      name: athlete.name,
      sport: athlete.sport,
      teamId: athlete.team_id,
      teamName: athlete.team_name ?? null,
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
    valueLabel: VALUE_LABELS[metric],
    changeLabel: "Vs previous period",
    sort: metric === "improved" ? "change" : "value",
    rows: rows.map((row, index) => ({ rank: index + 1, highlight: index < 3, ...row })),
  };
}

export function dashboard(db) {
  const today = utcToday();
  const monday = mondayOf(today);
  const thisMonday = isoDate(monday);
  const todayIso = isoDate(today);
  const lastMonday = isoDate(addDays(monday, -7));
  const lastSunday = isoDate(addDays(monday, -1));
  const activeAthletes = db.prepare("SELECT COUNT(*) AS n FROM athletes WHERE status = 'active'").get().n;
  const sessionsThisWeek = db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE session_date BETWEEN ? AND ?").get(thisMonday, todayIso).n;
  const sessionsLastWeek = db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE session_date BETWEEN ? AND ?").get(lastMonday, lastSunday).n;
  const totals = db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(attended), 0) AS attended FROM sessions").get();
  const notSeenInFourWeeks = db.prepare(`
    SELECT COUNT(*) AS n FROM athletes a
    WHERE NOT EXISTS (
      SELECT 1 FROM sessions s
      WHERE s.athlete_id = a.id AND s.attended = 1 AND s.session_date >= ?
    )
  `).get(notSeenCutoff(today)).n;

  return {
    kpis: {
      activeAthletes,
      sessionsThisWeek,
      sessionsLastWeek,
      attendanceRate: totals.n ? round1((totals.attended / totals.n) * 100) : 0,
      attended: totals.attended,
      sessions: totals.n,
      notSeenInFourWeeks,
    },
    recentActivity: recentActivity(db),
    top5: leaderboard(db, { metric: "streak", period: "12w" }).rows.slice(0, 5),
  };
}

function recentActivity(db) {
  const rows = db.prepare(`
    SELECT kind, id, athlete_id AS athleteId, athlete_name AS athleteName, at, sport, duration_min AS durationMin,
           intensity, attended, body
    FROM (
      SELECT 'session' AS kind, s.id AS id, s.athlete_id AS athlete_id, a.name AS athlete_name,
             s.session_date || 'T18:00:00Z' AS at, s.sport AS sport, s.duration_min AS duration_min,
             s.intensity AS intensity, s.attended AS attended, NULL AS body
      FROM sessions s
      JOIN athletes a ON a.id = s.athlete_id
      UNION ALL
      SELECT 'note', n.id, n.athlete_id, a.name, n.created_at, NULL, NULL, NULL, NULL, n.body
      FROM notes n
      JOIN athletes a ON a.id = n.athlete_id
    )
    ORDER BY at DESC, kind ASC, id DESC
    LIMIT 12
  `).all();
  return rows.map((row) => ({
    type: row.kind,
    id: row.id,
    athleteId: row.athleteId,
    athleteName: row.athleteName,
    at: row.at,
    summary: row.kind === "note"
      ? trimText(row.body, 120)
      : `${sportLabel(row.sport)} · ${row.durationMin} min · intensity ${row.intensity} · ${row.attended ? "attended" : "missed"}`,
  }));
}

function trimText(value, max) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}
