import { expect, test } from "@playwright/test";
import {
  activeDays,
  addDays,
  athleteWeekly,
  attendanceTrend,
  kpis,
  leaderboard,
  loadBySport,
  plansByStage,
  queryOne,
  seedFacts,
  utcToday,
  weeklySessions,
} from "./sql.js";

async function read(response) {
  const text = await response.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text };
    }
  }
  return { status: response.status(), text, json, type: response.headers()["content-type"] || "" };
}

function assertCamel(value, path = "$") {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertCamel(item, `${path}[${index}]`));
    return;
  }
  for (const key of Object.keys(value)) {
    expect(key, `${path}.${key} should be camel case`).not.toMatch(/_/);
    assertCamel(value[key], `${path}.${key}`);
  }
}

function sameRanked(actual, expected) {
  expect(actual.map((row) => ({
    rank: row.rank,
    athleteId: row.athleteId,
    name: row.name,
    value: row.value,
    change: row.change,
    highlight: row.highlight,
  }))).toEqual(expected.rows.map((row) => ({
    rank: row.rank,
    athleteId: row.athleteId,
    name: row.name,
    value: row.value,
    change: row.change,
    highlight: row.highlight,
  })));
}

async function removeProbeData(request) {
  const listed = await read(await request.get("/api/athletes?q=e2e-"));
  for (const athlete of listed.json?.athletes || []) {
    await request.delete(`/api/athletes/${athlete.id}`);
  }
  const teams = await read(await request.get("/api/teams"));
  for (const team of teams.json?.teams || []) {
    if (String(team.name).startsWith("E2E ")) await request.delete(`/api/teams/${team.id}`);
  }
}

test.afterAll(async ({ request }) => {
  await removeProbeData(request);
});

test("GET / and GET /api/health return 200", async ({ request }) => {
  const page = await read(await request.get("/"));
  expect(page.status).toBe(200);
  expect(page.type).toContain("text/html");
  expect(page.text).toContain("Courtside");
  const health = await read(await request.get("/api/health"));
  expect(health.status).toBe(200);
  expect(health.type).toContain("application/json");
  expect(health.json).toEqual({ ok: true });
});

test("meta lists sports, stages, metrics, periods, and today", async ({ request }) => {
  const body = await read(await request.get("/api/meta"));
  expect(body.status).toBe(200);
  expect(body.json.today).toBe(utcToday());
  expect(body.json.sports).toEqual(["badminton", "swimming", "running", "strength"]);
  expect(body.json.stages).toEqual(["Prospect", "Trial", "Active", "Paused", "Completed"]);
  expect(body.json.metrics).toEqual(["streak", "sessions", "load", "improved"]);
  expect(body.json.periods).toEqual(["month", "12w"]);
  expect(body.json.statuses).toEqual(["active", "inactive"]);
});

test("seed counts, contact data, sessions, and plan stages", async () => {
  const facts = seedFacts();
  expect(facts).toMatchObject({
    teams: 5,
    athletes: 40,
    plans: 40,
    sessions: 300,
    notes: 60,
    badEmail: 0,
    badPhone: 0,
    futureSessions: 0,
    outsideWindow: 0,
    badIntensity: 0,
    badDuration: 0,
    badAttended: 0,
    badSport: 0,
  });
  expect(facts.missed).toBeGreaterThan(0);
  expect(facts.attendedSessions).toBeGreaterThan(0);
  expect(facts.sports.map((row) => row.sport).sort()).toEqual(["badminton", "running", "strength", "swimming"]);
  expect(facts.sessionSports.sort()).toEqual(["badminton", "running", "strength", "swimming"]);
  expect(facts.teamSports).toContain("multi");
  for (const stage of ["Prospect", "Trial", "Active", "Paused", "Completed"]) {
    expect(facts.stages.find((row) => row.stage === stage)?.n).toBe(8);
  }
});

test("dashboard KPIs match the database", async ({ request }) => {
  const body = await read(await request.get("/api/dashboard"));
  expect(body.status).toBe(200);
  assertCamel(body.json);
  const kpi = kpis();
  expect(body.json.kpis).toMatchObject({
    activeAthletes: kpi.activeAthletes,
    sessionsThisWeek: kpi.sessionsThisWeek,
    sessionsLastWeek: kpi.sessionsLastWeek,
    attendanceRate: kpi.attendanceRate,
    attended: kpi.attended,
    sessions: kpi.sessions,
    notSeenInFourWeeks: kpi.notSeenInFourWeeks,
  });
  expect(body.json.recentActivity.length).toBeGreaterThan(0);
  expect(body.json.recentActivity.length).toBeLessThanOrEqual(12);
  const streaks = leaderboard({ metric: "streak", period: "12w" }).rows.slice(0, 5);
  expect(body.json.top5.map((row) => [row.athleteId, row.value, row.change, row.rank])).toEqual(
    streaks.map((row) => [row.athleteId, row.value, row.change, row.rank]),
  );
});

test("weekly sessions chart matches SQL", async ({ request }) => {
  const body = await read(await request.get("/api/charts/weekly-sessions"));
  const expected = weeklySessions();
  expect(body.status).toBe(200);
  expect(body.json.title).toMatch(/sessions per week/i);
  expect(body.json.yLabel).toBeTruthy();
  expect(body.json.points).toHaveLength(12);
  expect(body.json.total).toBe(expected.total);
  expect(body.json.empty).toBe(false);
  expect(body.json.points.map((point) => [point.weekStart, point.label, point.value])).toEqual(
    expected.points.map((point) => [point.weekStart, point.label, point.value]),
  );
});

test("attendance trend matches SQL, including one decimal and overall rate", async ({ request }) => {
  const body = await read(await request.get("/api/charts/attendance-trend"));
  const expected = attendanceTrend();
  expect(body.status).toBe(200);
  expect(body.json.points).toHaveLength(12);
  expect(body.json.attended).toBe(expected.attended);
  expect(body.json.total).toBe(expected.total);
  expect(body.json.rate).toBe(expected.rate);
  expect(body.json.points.map((point) => [point.weekStart, point.attended, point.total, point.rate])).toEqual(
    expected.points.map((point) => [point.weekStart, point.attended, point.total, point.rate]),
  );
  const average = Math.round((expected.points.reduce((sum, point) => sum + point.rate, 0) / expected.points.length) * 10) / 10;
  if (average !== expected.rate) expect(body.json.rate).not.toBe(average);
});

test("plans per stage includes every stage", async ({ request }) => {
  const body = await read(await request.get("/api/charts/plans-by-stage"));
  const expected = plansByStage();
  expect(body.status).toBe(200);
  expect(body.json.points.map((point) => [point.stage, point.value])).toEqual(
    expected.points.map((point) => [point.stage, point.value]),
  );
  expect(body.json.total).toBe(expected.total);
});

test("training load by sport ignores missed sessions", async ({ request }) => {
  const body = await read(await request.get("/api/charts/load-by-sport"));
  const expected = loadBySport();
  const missed = Number(queryOne("SELECT COALESCE(SUM(duration_min * intensity), 0) AS n FROM sessions WHERE attended = 0").n);
  expect(missed).toBeGreaterThan(0);
  expect(body.status).toBe(200);
  expect(body.json.total).toBe(expected.total);
  expect(body.json.total).not.toBe(expected.total + missed);
  expect(body.json.series.map((series) => [series.sport, series.values])).toEqual(
    expected.series.map((series) => [series.sport, series.values]),
  );
  expect(body.json.weeks.map((week) => week.weekStart)).toEqual(expected.weeks.map((week) => week.weekStart));
});

test("most active days run Monday through Sunday", async ({ request }) => {
  const body = await read(await request.get("/api/charts/active-days"));
  const expected = activeDays();
  expect(body.status).toBe(200);
  expect(body.json.points.map((point) => [point.label, point.long, point.value])).toEqual(
    expected.points.map((point) => [point.label, point.long, point.value]),
  );
  expect(body.json.total).toBe(expected.total);
});

test("athlete weekly chart matches SQL and unknown athletes are 404", async ({ request }) => {
  const athlete = queryOne("SELECT id FROM athletes ORDER BY id LIMIT 1");
  const body = await read(await request.get(`/api/charts/athletes/${athlete.id}/weekly`));
  const expected = athleteWeekly(Number(athlete.id));
  expect(body.status).toBe(200);
  expect(body.json.points.map((point) => [point.weekStart, point.sessions, point.attended, point.load, point.attendanceRate])).toEqual(
    expected.points.map((point) => [point.weekStart, point.sessions, point.attended, point.load, point.attendanceRate]),
  );
  const missing = await read(await request.get("/api/charts/athletes/999999/weekly"));
  expect(missing.status).toBe(404);
  expect(missing.json.error).toMatch(/not found/i);
});

for (const metric of ["streak", "sessions", "load", "improved"]) {
  for (const period of ["month", "12w"]) {
    test(`leaderboard ${metric} over ${period} matches SQL`, async ({ request }) => {
      const body = await read(await request.get(`/api/leaderboard?metric=${metric}&period=${period}`));
      const expected = leaderboard({ metric, period });
      expect(body.status).toBe(200);
      expect(body.json.metric).toBe(metric);
      expect(body.json.period).toBe(period);
      expect(body.json.periodStart).toBe(expected.periodStart);
      expect(body.json.periodEnd).toBe(expected.periodEnd);
      expect(body.json.previousStart).toBe(expected.previousStart);
      expect(body.json.previousEnd).toBe(expected.previousEnd);
      expect(body.json.sort).toBe(metric === "improved" ? "change" : "value");
      sameRanked(body.json.rows, expected);
      expect(body.json.rows.filter((row) => row.highlight).map((row) => row.rank)).toEqual(
        body.json.rows.slice(0, 3).map((row) => row.rank),
      );
    });
  }
}

test("leaderboard defaults, aliases, filters, and HTML versus JSON", async ({ request }) => {
  const streak = await read(await request.get("/api/leaderboard"));
  expect(streak.json.metric).toBe("streak");
  expect(streak.json.period).toBe("12w");
  sameRanked(streak.json.rows, leaderboard({ metric: "streak", period: "12w" }));

  const sessions = await read(await request.get("/api/leaderboard?metric=sessions"));
  expect(sessions.json.period).toBe("month");
  sameRanked(sessions.json.rows, leaderboard({ metric: "sessions", period: "month" }));

  const team = queryOne("SELECT id FROM teams ORDER BY id LIMIT 1");
  const byAlias = await read(await request.get(`/api/leaderboard?metric=load&team=${team.id}`));
  const byId = await read(await request.get(`/api/leaderboard?metric=load&teamId=${team.id}`));
  expect(byAlias.json.rows).toEqual(byId.json.rows);
  sameRanked(byId.json.rows, leaderboard({ metric: "load", period: "month", teamId: Number(team.id) }));

  const html = await read(await request.get("/leaderboard"));
  expect(html.status).toBe(200);
  expect(html.type).toContain("text/html");
  expect(html.text).toContain("<h1>Leaderboard</h1>");

  const json = await read(await request.get("/leaderboard?metric=improved&period=month"));
  expect(json.type).toContain("application/json");
  sameRanked(json.json.rows, leaderboard({ metric: "improved", period: "month" }));

  const format = await read(await request.get("/leaderboard?format=json"));
  expect(format.type).toContain("application/json");
  expect(format.json.metric).toBe("streak");

  const accepted = await read(await request.get("/leaderboard", { headers: { accept: "application/json" } }));
  expect(accepted.type).toContain("application/json");
});

test("athlete search and filters match SQL", async ({ request }) => {
  const all = await read(await request.get("/api/athletes"));
  expect(all.status).toBe(200);
  expect(all.json.athletes).toHaveLength(40);
  assertCamel(all.json.athletes[0]);
  for (const athlete of all.json.athletes) {
    expect(athlete.email).toMatch(/@example\.com$/);
    expect(athlete.phone).toMatch(/^555-01\d{2}$/);
  }

  const sample = all.json.athletes[0];
  const found = await read(await request.get(`/api/athletes?q=${encodeURIComponent(sample.name.slice(0, 4).toLowerCase())}`));
  const like = `%${sample.name.slice(0, 4).toLowerCase()}%`;
  const sqlCount = Number(queryOne(
    "SELECT COUNT(*) AS n FROM athletes WHERE lower(name) LIKE ? OR lower(email) LIKE ?",
    like,
    like,
  ).n);
  expect(found.json.athletes.length).toBe(sqlCount);
  expect(found.json.athletes.every((athlete) => `${athlete.name} ${athlete.email}`.toLowerCase().includes(sample.name.slice(0, 4).toLowerCase()))).toBeTruthy();

  const swimming = await read(await request.get("/api/athletes?sport=swimming&status=active"));
  expect(swimming.json.athletes.every((athlete) => athlete.sport === "swimming" && athlete.status === "active")).toBeTruthy();

  const team = queryOne("SELECT id FROM teams ORDER BY id LIMIT 1");
  const byTeam = await read(await request.get(`/api/athletes?team=${team.id}`));
  const byTeamId = await read(await request.get(`/api/athletes?teamId=${team.id}`));
  expect(byTeam.json.athletes.map((athlete) => athlete.id)).toEqual(byTeamId.json.athletes.map((athlete) => athlete.id));

  const unseen = await read(await request.get("/api/athletes?notSeen=1"));
  expect(unseen.json.athletes).toHaveLength(kpis().notSeenInFourWeeks);

  const nobody = await read(await request.get("/api/athletes?q=zzzz-no-such-athlete"));
  expect(nobody.json.athletes).toEqual([]);
});

test("validation errors are 400 with field messages", async ({ request }) => {
  const empty = await read(await request.post("/api/athletes", { data: {} }));
  expect(empty.status).toBe(400);
  expect(empty.json.error).toBe("Validation failed");
  expect(empty.json.fields.name).toMatch(/name is required/i);
  expect(empty.json.fields.email).toMatch(/email is required/i);
  expect(empty.json.fields.sport).toMatch(/sport is required/i);

  const invalid = await read(await request.post("/api/athletes", { data: {
    name: "A".repeat(81),
    email: "not-an-email",
    phone: "ab",
    sport: "tennis",
    status: "archived",
  } }));
  expect(invalid.status).toBe(400);
  expect(invalid.json.fields.name).toMatch(/80/);
  expect(invalid.json.fields.email).toMatch(/example\.com/i);
  expect(invalid.json.fields.phone).toBeTruthy();
  expect(invalid.json.fields.sport).toMatch(/badminton/i);
  expect(invalid.json.fields.status).toMatch(/active/i);

  const today = utcToday();
  const session = await read(await request.post("/api/sessions", { data: {
    athleteId: 1,
    sessionDate: addDays(today, 1),
    sport: "running",
    durationMin: 0,
    intensity: 11,
    attended: "sometimes",
  } }));
  expect(session.status).toBe(400);
  expect(session.json.error).toBe("Validation failed");
  expect(session.json.fields.sessionDate).toMatch(/future/i);
  expect(session.json.fields.durationMin).toBe("Duration must be a whole number from 1 to 300");
  expect(session.json.fields.intensity).toBe("Intensity must be a whole number from 1 to 10");
  expect(session.json.fields.attended).toMatch(/true or false/i);

  const badDate = await read(await request.post("/api/sessions", { data: {
    athleteId: 1,
    sessionDate: "12/12/2026",
    sport: "running",
    durationMin: 30,
    intensity: 5,
    attended: true,
  } }));
  expect(badDate.status).toBe(400);
  expect(badDate.json.fields.sessionDate).toMatch(/YYYY-MM-DD/);

  const plan = await read(await request.post("/api/plans", { data: { athleteId: 1, title: "T".repeat(121), goal: "G".repeat(501), stage: "Won" } }));
  expect(plan.status).toBe(400);
  expect(plan.json.fields.title).toMatch(/120/);
  expect(plan.json.fields.goal).toMatch(/500/);
  expect(plan.json.fields.stage).toMatch(/Prospect/);

  const note = await read(await request.post("/api/notes", { data: { athleteId: 1, body: "N".repeat(2001) } }));
  expect(note.status).toBe(400);
  expect(note.json.fields.body).toMatch(/2000/);

  const owned = queryOne("SELECT id, athlete_id FROM sessions ORDER BY id LIMIT 1");
  const other = queryOne("SELECT id FROM athletes WHERE id != ? ORDER BY id LIMIT 1", owned.athlete_id);
  const crossed = await read(await request.post("/api/notes", { data: { athleteId: other.id, body: "Wrong session", sessionId: owned.id } }));
  expect(crossed.status).toBe(400);
  expect(crossed.json.fields.sessionId).toMatch(/belong/i);

  const badMetric = await read(await request.get("/api/leaderboard?metric=goals"));
  expect(badMetric.status).toBe(400);
  expect(badMetric.json.fields.metric).toBeTruthy();
  const badSport = await read(await request.get("/api/athletes?sport=tennis"));
  expect(badSport.status).toBe(400);
  const badRange = await read(await request.get("/api/sessions?from=2026-12-12&to=2026-01-01"));
  expect(badRange.status).toBe(400);
  const badTeam = await read(await request.get("/api/athletes?teamId=999999"));
  expect(badTeam.status).toBe(400);

  const junkResponse = await fetch("http://localhost:3000/api/sessions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{",
  });
  const junk = { status: junkResponse.status, json: await junkResponse.json() };
  expect(junk.status).toBe(400);
  expect(junk.json.error).toMatch(/invalid json/i);
});

test("unknown resources, missing pages, and wrong methods", async ({ request }) => {
  const athlete = await read(await request.get("/api/athletes/999999"));
  expect(athlete.status).toBe(404);
  expect(athlete.json.error).toMatch(/not found/i);
  const team = await read(await request.get("/api/teams/999999"));
  expect(team.status).toBe(404);
  const plan = await read(await request.get("/api/plans/999999"));
  expect(plan.status).toBe(404);
  const session = await read(await request.get("/api/sessions/999999"));
  expect(session.status).toBe(404);
  const note = await read(await request.get("/api/notes/999999"));
  expect(note.status).toBe(404);
  const route = await read(await request.get("/api/does-not-exist"));
  expect(route.status).toBe(404);
  const page = await read(await request.get("/not-a-page"));
  expect(page.status).toBe(404);
  expect(page.type).toContain("text/html");
  const method = await read(await request.post("/api/health", { data: {} }));
  expect(method.status).toBe(405);
});

test("athlete CRUD creates a Prospect plan and delete removes the children", async ({ request }) => {
  const email = `e2e-athlete-${Date.now()}@example.com`;
  let id;
  try {
    const created = await read(await request.post("/api/athletes", { data: {
      name: "E2E Athlete",
      email,
      phone: "555-0148",
      sport: "running",
      status: "active",
    } }));
    expect(created.status).toBe(201);
    expect(created.json.email).toBe(email);
    expect(created.json.plan.stage).toBe("Prospect");
    expect(created.json.plan.title).toBe("Running intro plan");
    id = created.json.id;
    assertCamel(created.json);

    const duplicate = await read(await request.post("/api/athletes", { data: {
      name: "E2E Duplicate",
      email,
      sport: "running",
    } }));
    expect(duplicate.status).toBe(409);
    expect(duplicate.json.fields.email).toBeTruthy();

    const patched = await read(await request.patch(`/api/athletes/${id}`, { data: { name: "E2E Athlete Edited", phone: "555-0149" } }));
    expect(patched.status).toBe(200);
    expect(patched.json.name).toBe("E2E Athlete Edited");
    expect(patched.json.phone).toBe("555-0149");

    const fetched = await read(await request.get(`/api/athletes/${id}`));
    expect(fetched.json).toMatchObject({ id, name: "E2E Athlete Edited", sport: "running" });
    const plans = await read(await request.get(`/api/plans?athleteId=${id}`));
    expect(plans.json.plans).toHaveLength(1);

    const removed = await request.delete(`/api/athletes/${id}`);
    expect(removed.status()).toBe(204);
    expect(await removed.text()).toBe("");
    id = null;
    expect((await read(await request.get(`/api/athletes/${created.json.id}`))).status).toBe(404);
    expect((await read(await request.get(`/api/plans?athleteId=${created.json.id}`))).json.plans).toEqual([]);
  } finally {
    if (id) await request.delete(`/api/athletes/${id}`);
  }
});

test("team CRUD and delete leaves the athlete in place", async ({ request }) => {
  let teamId;
  let athleteId;
  try {
    const created = await read(await request.post("/api/teams", { data: { name: "E2E Club", sport: "multi" } }));
    expect(created.status).toBe(201);
    expect(created.json).toMatchObject({ name: "E2E Club", sport: "multi" });
    teamId = created.json.id;

    const duplicate = await read(await request.post("/api/teams", { data: { name: "e2e club", sport: "running" } }));
    expect(duplicate.status).toBe(409);

    const patched = await read(await request.patch(`/api/teams/${teamId}`, { data: { name: "E2E Club West" } }));
    expect(patched.json.name).toBe("E2E Club West");

    const athlete = await read(await request.post("/api/athletes", { data: {
      name: "E2E Teammate",
      email: `e2e-team-${Date.now()}@example.com`,
      sport: "strength",
      teamId,
      phone: "555-0147",
    } }));
    athleteId = athlete.json.id;
    expect(athlete.json.teamId).toBe(teamId);

    const removed = await request.delete(`/api/teams/${teamId}`);
    expect(removed.status()).toBe(204);
    teamId = null;
    const still = await read(await request.get(`/api/athletes/${athleteId}`));
    expect(still.status).toBe(200);
    expect(still.json.teamId).toBeNull();
  } finally {
    if (athleteId) await request.delete(`/api/athletes/${athleteId}`);
    if (teamId) await request.delete(`/api/teams/${teamId}`);
  }
});

test("plan CRUD and lowercase stage change", async ({ request }) => {
  const athlete = await read(await request.post("/api/athletes", { data: {
    name: "E2E Planner",
    email: `e2e-plan-${Date.now()}@example.com`,
    sport: "badminton",
    phone: "555-0146",
  } }));
  const athleteId = athlete.json.id;
  let extraId;
  try {
    const created = await read(await request.post("/api/plans", { data: {
      athleteId,
      title: "E2E trial block",
      stage: "trial",
      goal: "Finish the trial",
    } }));
    expect(created.status).toBe(201);
    expect(created.json.stage).toBe("Trial");
    extraId = created.json.id;
    const staged = await read(await request.post(`/api/plans/${extraId}/stage`, { data: { stage: "active" } }));
    expect(staged.status).toBe(200);
    expect(staged.json.stage).toBe("Active");
    const patched = await read(await request.patch(`/api/plans/${extraId}`, { data: { goal: "Updated goal" } }));
    expect(patched.json.goal).toBe("Updated goal");
    const one = await read(await request.get(`/api/plans/${extraId}`));
    expect(one.json.id).toBe(extraId);
    const filtered = await read(await request.get(`/api/plans?athleteId=${athleteId}&stage=Active`));
    expect(filtered.json.plans.some((plan) => plan.id === extraId)).toBeTruthy();
    const removed = await request.delete(`/api/plans/${extraId}`);
    expect(removed.status()).toBe(204);
    extraId = null;
    expect((await read(await request.get(`/api/plans/${created.json.id}`))).status).toBe(404);
  } finally {
    if (extraId) await request.delete(`/api/plans/${extraId}`);
    await request.delete(`/api/athletes/${athleteId}`);
  }
});

test("session and note CRUD, including delete clearing the note link", async ({ request }) => {
  const athlete = await read(await request.post("/api/athletes", { data: {
    name: "E2E Logger",
    email: `e2e-log-${Date.now()}@example.com`,
    sport: "swimming",
    phone: "555-0145",
  } }));
  const athleteId = athlete.json.id;
  try {
    const today = utcToday();
    const created = await read(await request.post("/api/sessions", { data: {
      athleteId,
      sessionDate: today,
      sport: "swimming",
      durationMin: 45,
      intensity: 6,
      attended: false,
    } }));
    expect(created.status).toBe(201);
    expect(created.json.attended).toBe(false);
    expect(created.json.load).toBe(45 * 6);
    const sessionId = created.json.id;
    const patched = await read(await request.patch(`/api/sessions/${sessionId}`, { data: { attended: true, intensity: 8 } }));
    expect(patched.json.attended).toBe(true);
    expect(patched.json.intensity).toBe(8);
    const listed = await read(await request.get(`/api/sessions?athleteId=${athleteId}&sport=swimming&from=${today}&to=${today}`));
    expect(listed.json.sessions.map((session) => session.id)).toContain(sessionId);

    const note = await read(await request.post("/api/notes", { data: { athleteId, body: "E2E linked note", sessionId } }));
    expect(note.status).toBe(201);
    expect(note.json.sessionId).toBe(sessionId);
    const edited = await read(await request.patch(`/api/notes/${note.json.id}`, { data: { body: "E2E linked note edited" } }));
    expect(edited.json.body).toBe("E2E linked note edited");
    const notes = await read(await request.get(`/api/notes?athleteId=${athleteId}`));
    expect(notes.json.notes.map((item) => item.id)).toContain(note.json.id);

    const removedSession = await request.delete(`/api/sessions/${sessionId}`);
    expect(removedSession.status()).toBe(204);
    expect((await read(await request.get(`/api/sessions/${sessionId}`))).status).toBe(404);
    const kept = await read(await request.get(`/api/notes/${note.json.id}`));
    expect(kept.status).toBe(200);
    expect(kept.json.sessionId).toBeNull();
    expect(kept.json.body).toBe("E2E linked note edited");

    const removedNote = await request.delete(`/api/notes/${note.json.id}`);
    expect(removedNote.status()).toBe(204);
    expect((await read(await request.get(`/api/notes/${note.json.id}`))).status).toBe(404);
  } finally {
    await request.delete(`/api/athletes/${athleteId}`);
  }
});
