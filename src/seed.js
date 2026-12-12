/**
 * Synthetic demo data only.
 * Names, 555-01xx phone numbers, and example.com emails are fictional.
 * Running this twice replaces the rows and leaves the same counts.
 */
import { EXPECTED_COUNTS, SPORTS, STAGES, sportLabel } from "./constants.js";
import { addDays, isoDate, mondayOf, notSeenCutoff, parseIsoDate, utcToday, weekStartSql, weeksWindow } from "./dates.js";

const FIRST = [
  "Avery", "Blake", "Cameron", "Drew", "Ellis", "Finley", "Gray", "Harper", "Indigo", "Jordan",
  "Kai", "Logan", "Marlow", "Noel", "Oakley", "Parker", "Quinn", "Reese", "Sawyer", "Tate",
];
const LAST = ["Hale", "Brooks"];

const TEAMS = [
  { id: 1, name: "Harbour Badminton Club", sport: "badminton" },
  { id: 2, name: "Lane Six Swim Club", sport: "swimming" },
  { id: 3, name: "Eastbank Runners", sport: "running" },
  { id: 4, name: "Foundry Strength Co", sport: "strength" },
  { id: 5, name: "Northside Multisport", sport: "multi" },
];

const TEAM_BY_SPORT = { badminton: 1, swimming: 2, running: 3, strength: 4 };

const DURATIONS = {
  badminton: [45, 60, 75, 90, 120],
  swimming: [30, 45, 60, 75, 90],
  running: [30, 40, 50, 60, 80],
  strength: [40, 45, 50, 60, 75],
};

const STAGE_TITLE = {
  Prospect: "intro plan",
  Trial: "trial block",
  Active: "in-season plan",
  Paused: "recovery hold",
  Completed: "finished block",
};

const STAGE_GOAL = {
  Prospect: "Learn the weekly rhythm and show up twice.",
  Trial: "Finish the trial block and pick a training time.",
  Active: "Hold the planned weekly load.",
  Paused: "Rest, then restart with two easy sessions.",
  Completed: "Block finished. Review before the next plan.",
};

const NOTE_TEMPLATES = [
  (name, sport) => `${name} looked steady in ${sport}. Repeat this warm-up next session.`,
  (name, sport) => `Cue for ${name}: smoother pacing in ${sport}, then a short cool-down.`,
  (name, sport) => `Left ${name} a note to keep ${sport} volume where it is this week.`,
  (name, sport) => `${name} asked about recovery. Keep the next ${sport} session easy.`,
  (name, sport) => `Technique focus for ${name} in ${sport}: quality over extra reps.`,
  (name, sport) => `${name} hit the planned intensity in ${sport}. Log the same next time.`,
  (name, sport) => `Missed work for ${name}: add a mobility block before ${sport}.`,
  (name, sport) => `${name} is on track. Hold the current ${sport} plan for two weeks.`,
  (name, sport) => `Check in with ${name} after ${sport}. Energy was good today.`,
  (name, sport) => `${name} should stop the set if form drops in ${sport}.`,
];

function mulberry32(seed) {
  let state = seed >>> 0;
  return function rand() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomDate(rng, start, end) {
  const days = Math.round((end.getTime() - start.getTime()) / 86400000);
  if (days < 0) throw new Error("Seed date range is reversed");
  return addDays(start, Math.floor(rng() * (days + 1)));
}

function sessionTarget(id) {
  if (id <= 5) return 4;
  if (id <= 15) return 12;
  if (id <= 25) return 7;
  return 6;
}

function buildAthletes() {
  const athletes = [];
  for (let index = 0; index < 40; index += 1) {
    const id = index + 1;
    const first = FIRST[index % FIRST.length];
    const last = LAST[Math.floor(index / FIRST.length)];
    const sport = SPORTS[index % SPORTS.length];
    athletes.push({
      id,
      name: `${first} ${last}`,
      email: `${first}.${last}@example.com`.toLowerCase(),
      phone: `555-${String(100 + id).padStart(4, "0")}`,
      sport,
      teamId: null,
      status: id <= 4 ? "inactive" : "active",
      joinedOn: isoDate(addDays(parseIsoDate("2024-02-01"), index * 13)),
    });
  }

  for (const sport of SPORTS) {
    const group = athletes.filter((athlete) => athlete.sport === sport);
    group.forEach((athlete, index) => {
      athlete.teamId = index < 8 ? TEAM_BY_SPORT[sport] : 5;
    });
  }
  return athletes;
}

function buildSessions(athletes, rng, today) {
  const monday = mondayOf(today);
  const windowStart = addDays(monday, -7 * 11);
  const lapsedEnd = addDays(today, -29);
  const recentStart = addDays(today, -21);
  if (lapsedEnd.getTime() < windowStart.getTime()) {
    throw new Error("Seed window is shorter than 29 days");
  }

  const sessions = [];
  function push(athlete, date, attended) {
    const choices = DURATIONS[athlete.sport];
    sessions.push({
      id: sessions.length + 1,
      athleteId: athlete.id,
      sessionDate: isoDate(date),
      sport: athlete.sport,
      durationMin: choices[Math.floor(rng() * choices.length)],
      intensity: 1 + Math.floor(rng() * 10),
      attended: attended ? 1 : 0,
      createdAt: `${isoDate(date)}T18:00:00Z`,
    });
  }

  for (const athlete of athletes) {
    const target = sessionTarget(athlete.id);
    if (athlete.id <= 5) {
      for (let i = 0; i < target; i += 1) {
        push(athlete, randomDate(rng, windowStart, lapsedEnd), rng() < 0.75);
      }
      continue;
    }
    if (athlete.id <= 15) {
      for (let week = 0; week < 8; week += 1) {
        const weekStart = addDays(monday, -7 * week);
        const cap = addDays(weekStart, 6);
        push(athlete, randomDate(rng, weekStart, cap > today ? today : cap), true);
      }
      for (let i = 0; i < target - 8; i += 1) {
        push(athlete, randomDate(rng, windowStart, today), rng() < 0.85);
      }
      continue;
    }
    push(athlete, randomDate(rng, recentStart, today), true);
    for (let i = 0; i < target - 1; i += 1) {
      push(athlete, randomDate(rng, windowStart, today), rng() < 0.8);
    }
  }

  if (sessions.length !== EXPECTED_COUNTS.sessions) {
    throw new Error(`Expected ${EXPECTED_COUNTS.sessions} sessions, built ${sessions.length}`);
  }
  return sessions;
}

function buildNotes(athletes, sessions, rng, today) {
  const monday = mondayOf(today);
  const windowStart = addDays(monday, -7 * 11);
  const byAthlete = new Map();
  for (const session of sessions) {
    const list = byAthlete.get(session.athleteId) || [];
    list.push(session);
    byAthlete.set(session.athleteId, list);
  }

  const notes = [];
  for (let i = 0; i < EXPECTED_COUNTS.notes; i += 1) {
    const athlete = athletes[i % athletes.length];
    const sport = sportLabel(athlete.sport);
    const body = NOTE_TEMPLATES[i % NOTE_TEMPLATES.length](athlete.name, sport);
    const list = byAthlete.get(athlete.id) || [];
    let sessionId = null;
    let createdAt;
    if (list.length && rng() < 0.7) {
      const session = list[Math.floor(rng() * list.length)];
      sessionId = session.id;
      createdAt = `${session.sessionDate}T16:30:00Z`;
    } else {
      createdAt = `${isoDate(randomDate(rng, windowStart, today))}T16:30:00Z`;
    }
    notes.push({
      id: i + 1,
      athleteId: athlete.id,
      sessionId,
      body,
      createdAt,
    });
  }
  return notes;
}

function buildPlans(athletes) {
  return athletes.map((athlete) => {
    const stage = STAGES[(athlete.id - 1) % STAGES.length];
    return {
      id: athlete.id,
      athleteId: athlete.id,
      title: `${sportLabel(athlete.sport)} ${STAGE_TITLE[stage]}`,
      stage,
      goal: STAGE_GOAL[stage],
      startedOn: athlete.joinedOn,
      updatedAt: `${athlete.joinedOn}T12:00:00Z`,
    };
  });
}

function assertSeed(db, today) {
  const counts = {
    teams: db.prepare("SELECT COUNT(*) AS n FROM teams").get().n,
    athletes: db.prepare("SELECT COUNT(*) AS n FROM athletes").get().n,
    plans: db.prepare("SELECT COUNT(*) AS n FROM plans").get().n,
    sessions: db.prepare("SELECT COUNT(*) AS n FROM sessions").get().n,
    notes: db.prepare("SELECT COUNT(*) AS n FROM notes").get().n,
  };
  for (const key of ["teams", "athletes", "plans", "sessions", "notes"]) {
    if (counts[key] !== EXPECTED_COUNTS[key]) {
      throw new Error(`Expected ${EXPECTED_COUNTS[key]} ${key}, found ${counts[key]}`);
    }
  }

  const sports = db.prepare("SELECT sport, COUNT(*) AS n FROM athletes GROUP BY sport").all();
  if (sports.length !== SPORTS.length || sports.some((row) => row.n !== EXPECTED_COUNTS.perSport)) {
    throw new Error(`Expected ${EXPECTED_COUNTS.perSport} athletes per sport`);
  }
  const stages = db.prepare("SELECT stage, COUNT(*) AS n FROM plans GROUP BY stage").all();
  if (stages.length !== STAGES.length || stages.some((row) => row.n !== EXPECTED_COUNTS.perStage)) {
    throw new Error(`Expected ${EXPECTED_COUNTS.perStage} plans per stage`);
  }
  const teams = db.prepare("SELECT team_id, COUNT(*) AS n FROM athletes GROUP BY team_id").all();
  if (teams.length !== 5 || teams.some((row) => row.n !== EXPECTED_COUNTS.perTeam)) {
    throw new Error(`Expected ${EXPECTED_COUNTS.perTeam} athletes per team`);
  }

  const active = db.prepare("SELECT COUNT(*) AS n FROM athletes WHERE status = 'active'").get().n;
  if (active !== EXPECTED_COUNTS.activeAthletes) {
    throw new Error(`Expected ${EXPECTED_COUNTS.activeAthletes} active athletes, found ${active}`);
  }

  const cutoff = notSeenCutoff(today);
  const notSeen = db.prepare(`
    SELECT COUNT(*) AS n FROM athletes a
    WHERE NOT EXISTS (
      SELECT 1 FROM sessions s
      WHERE s.athlete_id = a.id AND s.attended = 1 AND s.session_date >= ?
    )
  `).get(cutoff).n;
  if (notSeen !== EXPECTED_COUNTS.notSeenInFourWeeks) {
    throw new Error(`Expected ${EXPECTED_COUNTS.notSeenInFourWeeks} athletes not seen since ${cutoff}, found ${notSeen}`);
  }

  const window = weeksWindow(today, 12);
  const outside = db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE session_date < ? OR session_date > ?").get(window.start, window.end).n;
  if (outside !== 0) throw new Error("Sessions fall outside the 12-week window");

  const badEmail = db.prepare("SELECT COUNT(*) AS n FROM athletes WHERE email NOT LIKE '%@example.com'").get().n;
  if (badEmail !== 0) throw new Error("Seed emails must use example.com");
  const badPhone = db.prepare("SELECT COUNT(*) AS n FROM athletes WHERE phone NOT LIKE '555-01__'").get().n;
  if (badPhone !== 0) throw new Error("Seed phones must use the 555-01 exchange");

  const weekSql = weekStartSql("session_date");
  const weeks = db.prepare(`SELECT session_date, ${weekSql} AS week_start FROM sessions`).all();
  const drifted = weeks.filter((row) => row.week_start !== isoDate(mondayOf(parseIsoDate(row.session_date))));
  if (drifted.length) throw new Error(`Week start mismatch for ${drifted[0].session_date}`);

  const orphanNotes = db.prepare(`
    SELECT COUNT(*) AS n FROM notes n
    JOIN sessions s ON s.id = n.session_id
    WHERE s.athlete_id != n.athlete_id
  `).get().n;
  if (orphanNotes !== 0) throw new Error("A note points at another athlete's session");

  const streakStart = isoDate(addDays(mondayOf(today), -7 * 7));
  const shortStreak = db.prepare(`
    SELECT athlete_id, COUNT(DISTINCT ${weekSql}) AS n
    FROM sessions
    WHERE attended = 1 AND athlete_id BETWEEN 6 AND 15 AND session_date >= ?
    GROUP BY athlete_id
    HAVING n < 8
  `).all(streakStart);
  if (shortStreak.length) throw new Error(`Streak athletes missing weeks: ${shortStreak.map((row) => row.athlete_id).join(",")}`);

  return counts;
}

export function seed(db, today = utcToday()) {
  const rng = mulberry32(0xc0a7c1de);
  const athletes = buildAthletes();
  const sessions = buildSessions(athletes, rng, today);
  const notes = buildNotes(athletes, sessions, rng, today);
  const plans = buildPlans(athletes);

  const insertTeam = db.prepare("INSERT INTO teams (id, name, sport) VALUES (?, ?, ?)");
  const insertAthlete = db.prepare(`
    INSERT INTO athletes (id, name, email, phone, sport, team_id, status, joined_on)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertPlan = db.prepare(`
    INSERT INTO plans (id, athlete_id, title, stage, goal, started_on, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertSession = db.prepare(`
    INSERT INTO sessions (id, athlete_id, session_date, sport, duration_min, intensity, attended, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertNote = db.prepare(`
    INSERT INTO notes (id, athlete_id, session_id, body, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec("DELETE FROM notes; DELETE FROM sessions; DELETE FROM plans; DELETE FROM athletes; DELETE FROM teams;");
    for (const team of TEAMS) insertTeam.run(team.id, team.name, team.sport);
    for (const athlete of athletes) {
      insertAthlete.run(athlete.id, athlete.name, athlete.email, athlete.phone, athlete.sport, athlete.teamId, athlete.status, athlete.joinedOn);
    }
    for (const plan of plans) {
      insertPlan.run(plan.id, plan.athleteId, plan.title, plan.stage, plan.goal, plan.startedOn, plan.updatedAt);
    }
    for (const session of sessions) {
      insertSession.run(
        session.id,
        session.athleteId,
        session.sessionDate,
        session.sport,
        session.durationMin,
        session.intensity,
        session.attended,
        session.createdAt,
      );
    }
    for (const note of notes) insertNote.run(note.id, note.athleteId, note.sessionId, note.body, note.createdAt);
    const counts = assertSeed(db, today);
    db.exec("COMMIT");
    return { synthetic: true, ...counts };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
