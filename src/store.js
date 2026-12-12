import { sportLabel } from "./constants.js";
import { isoDate, notSeenCutoff, utcToday } from "./dates.js";
import { HttpError } from "./errors.js";

const ATHLETE_SELECT = `
  SELECT a.id, a.name, a.email, a.phone, a.sport, a.team_id, a.status, a.joined_on,
         t.name AS team_name,
         p.id AS plan_id, p.title AS plan_title, p.stage AS plan_stage,
         (SELECT MAX(s.session_date) FROM sessions s WHERE s.athlete_id = a.id AND s.attended = 1) AS last_seen
  FROM athletes a
  LEFT JOIN teams t ON t.id = a.team_id
  LEFT JOIN plans p ON p.id = (
    SELECT p2.id FROM plans p2
    WHERE p2.athlete_id = a.id
    ORDER BY CASE p2.stage
      WHEN 'Active' THEN 0
      WHEN 'Trial' THEN 1
      WHEN 'Paused' THEN 2
      WHEN 'Prospect' THEN 3
      ELSE 4
    END, p2.updated_at DESC, p2.id DESC
    LIMIT 1
  )
`;

function likeContains(raw) {
  return `%${raw.trim().toLowerCase().replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

function athleteFrom(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    sport: row.sport,
    teamId: row.team_id,
    teamName: row.team_name ?? null,
    status: row.status,
    joinedOn: row.joined_on,
    lastSeen: row.last_seen ?? null,
    plan: row.plan_id ? { id: row.plan_id, title: row.plan_title, stage: row.plan_stage } : null,
  };
}

function teamFrom(row) {
  if (!row) return null;
  return { id: row.id, name: row.name, sport: row.sport, athleteCount: row.athlete_count };
}

function planFrom(row) {
  if (!row) return null;
  return {
    id: row.id,
    athleteId: row.athlete_id,
    athleteName: row.athlete_name,
    sport: row.sport,
    teamId: row.team_id,
    teamName: row.team_name ?? null,
    title: row.title,
    stage: row.stage,
    goal: row.goal,
    startedOn: row.started_on,
    updatedAt: row.updated_at,
  };
}

function sessionFrom(row) {
  if (!row) return null;
  return {
    id: row.id,
    athleteId: row.athlete_id,
    athleteName: row.athlete_name,
    sessionDate: row.session_date,
    sport: row.sport,
    durationMin: row.duration_min,
    intensity: row.intensity,
    attended: row.attended === 1,
    load: row.duration_min * row.intensity,
    createdAt: row.created_at,
  };
}

function noteFrom(row) {
  if (!row) return null;
  return {
    id: row.id,
    athleteId: row.athlete_id,
    athleteName: row.athlete_name,
    sessionId: row.session_id,
    body: row.body,
    createdAt: row.created_at,
  };
}

export function assertTeam(db, teamId) {
  if (teamId == null) return;
  const team = db.prepare("SELECT id FROM teams WHERE id = ?").get(teamId);
  if (!team) throw new HttpError(400, "Validation failed", { teamId: "Team not found" });
}

function assertAthlete(db, athleteId) {
  const athlete = db.prepare("SELECT id FROM athletes WHERE id = ?").get(athleteId);
  if (!athlete) throw new HttpError(400, "Validation failed", { athleteId: "Athlete not found" });
}

function assertUniqueEmail(db, email, exceptId = null) {
  const row = db.prepare("SELECT id FROM athletes WHERE email = ? AND id != ?").get(email, exceptId ?? -1);
  if (row) throw new HttpError(409, "Email already in use", { email: "An athlete with this email already exists" });
}

function assertUniqueTeamName(db, name, exceptId = null) {
  const row = db.prepare("SELECT id FROM teams WHERE lower(name) = lower(?) AND id != ?").get(name, exceptId ?? -1);
  if (row) throw new HttpError(409, "Team name already in use", { name: "A team with this name already exists" });
}

function assertSessionLink(db, sessionId, athleteId) {
  if (sessionId == null) return;
  const session = db.prepare("SELECT id, athlete_id FROM sessions WHERE id = ?").get(sessionId);
  if (!session) throw new HttpError(400, "Validation failed", { sessionId: "Session not found" });
  if (session.athlete_id !== athleteId) {
    throw new HttpError(400, "Validation failed", { sessionId: "Session does not belong to this athlete" });
  }
}

function write(fn) {
  try {
    return fn();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (/FOREIGN KEY/i.test(error.message || "")) throw new HttpError(400, "Related record not found");
    if (/UNIQUE/i.test(error.message || "")) throw new HttpError(409, "That value is already in use");
    throw error;
  }
}

export function listTeams(db) {
  return db.prepare(`
    SELECT t.id, t.name, t.sport, COUNT(a.id) AS athlete_count
    FROM teams t
    LEFT JOIN athletes a ON a.team_id = t.id
    GROUP BY t.id
    ORDER BY t.name COLLATE NOCASE, t.id
  `).all().map(teamFrom);
}

export function getTeam(db, id) {
  return teamFrom(db.prepare(`
    SELECT t.id, t.name, t.sport, COUNT(a.id) AS athlete_count
    FROM teams t
    LEFT JOIN athletes a ON a.team_id = t.id
    WHERE t.id = ?
    GROUP BY t.id
  `).get(id));
}

export function createTeam(db, value) {
  assertUniqueTeamName(db, value.name);
  const id = Number(write(() => db.prepare("INSERT INTO teams (name, sport) VALUES (?, ?)").run(value.name, value.sport)).lastInsertRowid);
  return getTeam(db, id);
}

export function updateTeam(db, id, value) {
  const current = db.prepare("SELECT id, name, sport FROM teams WHERE id = ?").get(id);
  if (!current) return null;
  const name = value.name ?? current.name;
  const sport = Object.prototype.hasOwnProperty.call(value, "sport") ? value.sport : current.sport;
  if (name !== current.name) assertUniqueTeamName(db, name, id);
  write(() => db.prepare("UPDATE teams SET name = ?, sport = ? WHERE id = ?").run(name, sport, id));
  return getTeam(db, id);
}

export function deleteTeam(db, id) {
  const result = db.prepare("DELETE FROM teams WHERE id = ?").run(id);
  return result.changes > 0;
}

export function listAthletes(db, filters) {
  if (filters.teamId != null) assertTeam(db, filters.teamId);
  const where = [];
  const params = [];
  if (filters.q) {
    const like = likeContains(filters.q);
    where.push("(lower(a.name) LIKE ? ESCAPE '\\' OR lower(a.email) LIKE ? ESCAPE '\\')");
    params.push(like, like);
  }
  if (filters.sport) {
    where.push("a.sport = ?");
    params.push(filters.sport);
  }
  if (filters.status) {
    where.push("a.status = ?");
    params.push(filters.status);
  }
  if (filters.teamId != null) {
    where.push("a.team_id = ?");
    params.push(filters.teamId);
  }
  if (filters.notSeen) {
    where.push(`NOT EXISTS (
      SELECT 1 FROM sessions s
      WHERE s.athlete_id = a.id AND s.attended = 1 AND s.session_date >= ?
    )`);
    params.push(notSeenCutoff());
  }
  const sql = `${ATHLETE_SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY a.name COLLATE NOCASE, a.id`;
  return db.prepare(sql).all(...params).map(athleteFrom);
}

export function getAthlete(db, id) {
  return athleteFrom(db.prepare(`${ATHLETE_SELECT} WHERE a.id = ?`).get(id));
}

export function createAthlete(db, value) {
  assertUniqueEmail(db, value.email);
  assertTeam(db, value.teamId);
  const joinedOn = value.joinedOn || isoDate(utcToday());
  const now = new Date().toISOString();
  db.exec("BEGIN");
  try {
    const id = Number(db.prepare(`
      INSERT INTO athletes (name, email, phone, sport, team_id, status, joined_on)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(value.name, value.email, value.phone, value.sport, value.teamId, value.status, joinedOn).lastInsertRowid);
    db.prepare(`
      INSERT INTO plans (athlete_id, title, stage, goal, started_on, updated_at)
      VALUES (?, ?, 'Prospect', ?, ?, ?)
    `).run(id, `${sportLabel(value.sport)} intro plan`, "Learn the weekly rhythm and show up twice.", joinedOn, now);
    db.exec("COMMIT");
    return getAthlete(db, id);
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function updateAthlete(db, id, value) {
  const current = db.prepare("SELECT * FROM athletes WHERE id = ?").get(id);
  if (!current) return null;
  const next = {
    name: value.name ?? current.name,
    email: value.email ?? current.email,
    phone: Object.prototype.hasOwnProperty.call(value, "phone") ? value.phone : current.phone,
    sport: value.sport ?? current.sport,
    teamId: Object.prototype.hasOwnProperty.call(value, "teamId") ? value.teamId : current.team_id,
    status: value.status ?? current.status,
    joinedOn: value.joinedOn ?? current.joined_on,
  };
  if (next.email !== current.email) assertUniqueEmail(db, next.email, id);
  assertTeam(db, next.teamId);
  write(() => db.prepare(`
    UPDATE athletes
    SET name = ?, email = ?, phone = ?, sport = ?, team_id = ?, status = ?, joined_on = ?
    WHERE id = ?
  `).run(next.name, next.email, next.phone, next.sport, next.teamId, next.status, next.joinedOn, id));
  return getAthlete(db, id);
}

export function deleteAthlete(db, id) {
  const result = db.prepare("DELETE FROM athletes WHERE id = ?").run(id);
  return result.changes > 0;
}

const PLAN_SELECT = `
  SELECT p.id, p.athlete_id, p.title, p.stage, p.goal, p.started_on, p.updated_at,
         a.name AS athlete_name, a.sport, a.team_id, t.name AS team_name
  FROM plans p
  JOIN athletes a ON a.id = p.athlete_id
  LEFT JOIN teams t ON t.id = a.team_id
`;

export function listPlans(db, filters = {}) {
  const where = [];
  const params = [];
  if (filters.athleteId != null) {
    where.push("p.athlete_id = ?");
    params.push(filters.athleteId);
  }
  if (filters.stage) {
    where.push("p.stage = ?");
    params.push(filters.stage);
  }
  const sql = `${PLAN_SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY p.updated_at DESC, a.name COLLATE NOCASE, p.id`;
  return db.prepare(sql).all(...params).map(planFrom);
}

export function getPlan(db, id) {
  return planFrom(db.prepare(`${PLAN_SELECT} WHERE p.id = ?`).get(id));
}

export function createPlan(db, value) {
  assertAthlete(db, value.athleteId);
  const startedOn = value.startedOn || isoDate(utcToday());
  const id = Number(write(() => db.prepare(`
    INSERT INTO plans (athlete_id, title, stage, goal, started_on, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(value.athleteId, value.title, value.stage, value.goal ?? null, startedOn, new Date().toISOString())).lastInsertRowid);
  return getPlan(db, id);
}

export function updatePlan(db, id, value) {
  const current = db.prepare("SELECT * FROM plans WHERE id = ?").get(id);
  if (!current) return null;
  const next = {
    athleteId: value.athleteId ?? current.athlete_id,
    title: value.title ?? current.title,
    stage: value.stage ?? current.stage,
    goal: Object.prototype.hasOwnProperty.call(value, "goal") ? value.goal : current.goal,
    startedOn: value.startedOn ?? current.started_on,
  };
  assertAthlete(db, next.athleteId);
  write(() => db.prepare(`
    UPDATE plans
    SET athlete_id = ?, title = ?, stage = ?, goal = ?, started_on = ?, updated_at = ?
    WHERE id = ?
  `).run(next.athleteId, next.title, next.stage, next.goal, next.startedOn, new Date().toISOString(), id));
  return getPlan(db, id);
}

export function changePlanStage(db, id, stage) {
  const current = db.prepare("SELECT id FROM plans WHERE id = ?").get(id);
  if (!current) return null;
  db.prepare("UPDATE plans SET stage = ?, updated_at = ? WHERE id = ?").run(stage, new Date().toISOString(), id);
  return getPlan(db, id);
}

export function deletePlan(db, id) {
  const result = db.prepare("DELETE FROM plans WHERE id = ?").run(id);
  return result.changes > 0;
}

const SESSION_SELECT = `
  SELECT s.id, s.athlete_id, s.session_date, s.sport, s.duration_min, s.intensity, s.attended, s.created_at,
         a.name AS athlete_name
  FROM sessions s
  JOIN athletes a ON a.id = s.athlete_id
`;

export function listSessions(db, filters = {}) {
  const where = [];
  const params = [];
  if (filters.athleteId != null) {
    where.push("s.athlete_id = ?");
    params.push(filters.athleteId);
  }
  if (filters.sport) {
    where.push("s.sport = ?");
    params.push(filters.sport);
  }
  if (filters.from) {
    where.push("s.session_date >= ?");
    params.push(filters.from);
  }
  if (filters.to) {
    where.push("s.session_date <= ?");
    params.push(filters.to);
  }
  const sql = `${SESSION_SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY s.session_date DESC, s.id DESC`;
  return db.prepare(sql).all(...params).map(sessionFrom);
}

export function getSession(db, id) {
  return sessionFrom(db.prepare(`${SESSION_SELECT} WHERE s.id = ?`).get(id));
}

export function createSession(db, value) {
  assertAthlete(db, value.athleteId);
  const id = Number(write(() => db.prepare(`
    INSERT INTO sessions (athlete_id, session_date, sport, duration_min, intensity, attended, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    value.athleteId,
    value.sessionDate,
    value.sport,
    value.durationMin,
    value.intensity,
    value.attended ? 1 : 0,
    new Date().toISOString(),
  )).lastInsertRowid);
  return getSession(db, id);
}

export function updateSession(db, id, value) {
  const current = db.prepare("SELECT * FROM sessions WHERE id = ?").get(id);
  if (!current) return null;
  const next = {
    athleteId: value.athleteId ?? current.athlete_id,
    sessionDate: value.sessionDate ?? current.session_date,
    sport: value.sport ?? current.sport,
    durationMin: value.durationMin ?? current.duration_min,
    intensity: value.intensity ?? current.intensity,
    attended: Object.prototype.hasOwnProperty.call(value, "attended") ? value.attended : current.attended === 1,
  };
  assertAthlete(db, next.athleteId);
  write(() => db.prepare(`
    UPDATE sessions
    SET athlete_id = ?, session_date = ?, sport = ?, duration_min = ?, intensity = ?, attended = ?
    WHERE id = ?
  `).run(next.athleteId, next.sessionDate, next.sport, next.durationMin, next.intensity, next.attended ? 1 : 0, id));
  return getSession(db, id);
}

export function deleteSession(db, id) {
  const result = db.prepare("DELETE FROM sessions WHERE id = ?").run(id);
  return result.changes > 0;
}

const NOTE_SELECT = `
  SELECT n.id, n.athlete_id, n.session_id, n.body, n.created_at, a.name AS athlete_name
  FROM notes n
  JOIN athletes a ON a.id = n.athlete_id
`;

export function listNotes(db, filters = {}) {
  const params = [];
  let where = "";
  if (filters.athleteId != null) {
    where = "WHERE n.athlete_id = ?";
    params.push(filters.athleteId);
  }
  return db.prepare(`${NOTE_SELECT} ${where} ORDER BY n.created_at DESC, n.id DESC`).all(...params).map(noteFrom);
}

export function getNote(db, id) {
  return noteFrom(db.prepare(`${NOTE_SELECT} WHERE n.id = ?`).get(id));
}

export function createNote(db, value) {
  assertAthlete(db, value.athleteId);
  assertSessionLink(db, value.sessionId ?? null, value.athleteId);
  const id = Number(write(() => db.prepare(`
    INSERT INTO notes (athlete_id, session_id, body, created_at)
    VALUES (?, ?, ?, ?)
  `).run(value.athleteId, value.sessionId ?? null, value.body, new Date().toISOString())).lastInsertRowid);
  return getNote(db, id);
}

export function updateNote(db, id, value) {
  const current = db.prepare("SELECT * FROM notes WHERE id = ?").get(id);
  if (!current) return null;
  const next = {
    athleteId: value.athleteId ?? current.athlete_id,
    sessionId: Object.prototype.hasOwnProperty.call(value, "sessionId") ? value.sessionId : current.session_id,
    body: value.body ?? current.body,
  };
  assertAthlete(db, next.athleteId);
  assertSessionLink(db, next.sessionId, next.athleteId);
  write(() => db.prepare("UPDATE notes SET athlete_id = ?, session_id = ?, body = ? WHERE id = ?").run(next.athleteId, next.sessionId, next.body, id));
  return getNote(db, id);
}

export function deleteNote(db, id) {
  const result = db.prepare("DELETE FROM notes WHERE id = ?").run(id);
  return result.changes > 0;
}
