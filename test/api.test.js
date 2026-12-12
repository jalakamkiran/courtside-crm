import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { EXPECTED_COUNTS, SPORTS, STAGES } from "../src/constants.js";
import { addDays, isoDate, mondayOf, notSeenCutoff, parseIsoDate, utcToday, windowFor } from "../src/dates.js";
import { seed } from "../src/seed.js";
import { startServer } from "../src/server.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "courtside-test-"));
const dbPath = path.join(dir, "courtside.db");
let server;
let base;

function rowsOf(statement) {
  return statement.all().map((row) => ({ ...row }));
}

function sessions() {
  return rowsOf(server.db.prepare(`
    SELECT athlete_id AS athleteId, session_date AS sessionDate, sport,
           duration_min AS durationMin, intensity, attended
    FROM sessions
  `)).map((row) => ({ ...row, attended: row.attended === 1 }));
}

function athletes() {
  return rowsOf(server.db.prepare("SELECT id, name, sport, team_id AS teamId, status FROM athletes"));
}

function weekOf(iso) {
  return isoDate(mondayOf(parseIsoDate(iso)));
}

function inRange(iso, start, end) {
  return iso >= start && iso <= end;
}

function attendedCount(list, athleteId, start, end) {
  return list.filter((row) => row.athleteId === athleteId && row.attended && inRange(row.sessionDate, start, end)).length;
}

function loadSum(list, athleteId, start, end) {
  return list
    .filter((row) => row.athleteId === athleteId && row.attended && inRange(row.sessionDate, start, end))
    .reduce((sum, row) => sum + row.durationMin * row.intensity, 0);
}

function streakFor(list, athleteId, start, end, grace) {
  const weeks = new Set(
    list
      .filter((row) => row.athleteId === athleteId && row.attended && inRange(row.sessionDate, start, end))
      .map((row) => weekOf(row.sessionDate)),
  );
  let cursor = weekOf(end);
  if (!weeks.has(cursor)) {
    const previous = isoDate(addDays(parseIsoDate(cursor), -7));
    if (!(grace && weeks.has(previous))) return 0;
    cursor = previous;
  }
  let streak = 0;
  while (weeks.has(cursor)) {
    streak += 1;
    cursor = isoDate(addDays(parseIsoDate(cursor), -7));
  }
  return streak;
}

function ranked(list, metric, period) {
  const window = windowFor(period);
  const grace = window.end === isoDate(utcToday());
  const rows = athletes().map((athlete) => {
    const value = metric === "streak"
      ? streakFor(list, athlete.id, window.start, window.end, grace)
      : metric === "sessions"
        ? attendedCount(list, athlete.id, window.start, window.end)
        : loadSum(list, athlete.id, window.start, window.end);
    const previous = metric === "streak"
      ? streakFor(list, athlete.id, window.prevStart, window.prevEnd, false)
      : metric === "sessions"
        ? attendedCount(list, athlete.id, window.prevStart, window.prevEnd)
        : loadSum(list, athlete.id, window.prevStart, window.prevEnd);
    return { athleteId: athlete.id, name: athlete.name, value, change: value - previous };
  });
  rows.sort((a, b) => {
    const left = metric === "improved" ? a.change : a.value;
    const right = metric === "improved" ? b.change : b.value;
    if (right !== left) return right - left;
    const byName = a.name.localeCompare(b.name);
    if (byName !== 0) return byName;
    return a.athleteId - b.athleteId;
  });
  return rows;
}

async function request(urlPath, { method = "GET", body, raw } = {}) {
  const response = await fetch(base + urlPath, {
    method,
    headers: { Accept: "application/json", ...(body != null || raw != null ? { "Content-Type": "application/json" } : {}) },
    body: raw != null ? raw : body == null ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null, text, headers: response.headers };
}

before(async () => {
  server = await startServer({ dbPath, port: 0, seedIfEmpty: true });
  base = server.url;
});

after(async () => {
  if (server) await server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  seed(server.db);
});

describe("seed", () => {
  test("loads the synthetic roster and stays idempotent", () => {
    const counts = server.db.prepare(`
      SELECT
        (SELECT COUNT(*) FROM teams) AS teams,
        (SELECT COUNT(*) FROM athletes) AS athletes,
        (SELECT COUNT(*) FROM plans) AS plans,
        (SELECT COUNT(*) FROM sessions) AS sessions,
        (SELECT COUNT(*) FROM notes) AS notes
    `).get();
    assert.equal(counts.teams, EXPECTED_COUNTS.teams);
    assert.equal(counts.athletes, EXPECTED_COUNTS.athletes);
    assert.equal(counts.plans, EXPECTED_COUNTS.plans);
    assert.equal(counts.sessions, EXPECTED_COUNTS.sessions);
    assert.equal(counts.notes, EXPECTED_COUNTS.notes);

    const beforeSeed = server.db.prepare("SELECT SUM(duration_min * intensity) AS load, SUM(attended) AS attended FROM sessions").get();
    const emails = server.db.prepare("SELECT GROUP_CONCAT(email, ',') AS emails FROM (SELECT email FROM athletes ORDER BY id)").get().emails;
    seed(server.db);
    const afterSeed = server.db.prepare("SELECT COUNT(*) AS sessions, SUM(duration_min * intensity) AS load, SUM(attended) AS attended FROM sessions").get();
    const emailsAgain = server.db.prepare("SELECT GROUP_CONCAT(email, ',') AS emails FROM (SELECT email FROM athletes ORDER BY id)").get().emails;
    assert.equal(afterSeed.sessions, EXPECTED_COUNTS.sessions);
    assert.equal(afterSeed.load, beforeSeed.load);
    assert.equal(afterSeed.attended, beforeSeed.attended);
    assert.equal(emailsAgain, emails);
    assert.equal(server.db.prepare("SELECT COUNT(*) AS n FROM athletes WHERE email NOT LIKE '%@example.com'").get().n, 0);
    for (const stage of STAGES) {
      assert.equal(server.db.prepare("SELECT COUNT(*) AS n FROM plans WHERE stage = ?").get(stage).n, EXPECTED_COUNTS.perStage);
    }
    for (const sport of SPORTS) {
      assert.equal(server.db.prepare("SELECT COUNT(*) AS n FROM athletes WHERE sport = ?").get(sport).n, EXPECTED_COUNTS.perSport);
    }
  });
});

describe("pages and health", () => {
  test("serves the dashboard and a health check", async () => {
    const health = await request("/api/health");
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);
    const home = await fetch(base + "/");
    const html = await home.text();
    assert.equal(home.status, 200);
    assert.match(home.headers.get("content-type"), /text\/html/);
    assert.match(html, /Courtside/);
    assert.equal(html.includes("{{"), false);
    assert.equal((await request("/api/does-not-exist")).status, 404);
    assert.equal((await request("/api/health", { method: "POST", body: {} })).status, 405);
    assert.equal((await request("/favicon.ico")).status, 204);
  });
});

describe("athletes", () => {
  test("searches and filters the roster", async () => {
    const swimming = await request("/api/athletes?sport=swimming");
    assert.equal(swimming.status, 200);
    assert.equal(swimming.json.athletes.length, 10);
    assert.ok(swimming.json.athletes.every((athlete) => athlete.sport === "swimming"));
    const sample = swimming.json.athletes[0];
    const found = await request(`/api/athletes?q=${encodeURIComponent(sample.name)}`);
    assert.ok(found.json.athletes.some((athlete) => athlete.id === sample.id));
    const none = await request("/api/athletes?q=zzzz-not-a-person");
    assert.deepEqual(none.json.athletes, []);
    const active = await request("/api/athletes?status=active");
    assert.equal(active.json.athletes.length, EXPECTED_COUNTS.activeAthletes);
    const unseen = await request("/api/athletes?notSeen=1");
    const seen = new Set(sessions().filter((row) => row.attended && row.sessionDate >= notSeenCutoff()).map((row) => row.athleteId));
    assert.equal(unseen.json.athletes.length, athletes().filter((athlete) => !seen.has(athlete.id)).length);
    assert.equal((await request("/api/athletes?sport=tennis")).status, 400);
    assert.equal((await request("/api/athletes?teamId=9999")).status, 400);
  });

  test("creates, updates, and deletes an athlete", async () => {
    const bad = await request("/api/athletes", { method: "POST", body: { name: " ", email: "not-an-email", sport: "tennis", phone: "abc" } });
    assert.equal(bad.status, 400);
    assert.match(bad.json.fields.name, /required/i);
    assert.match(bad.json.fields.email, /example\.com/i);
    assert.match(bad.json.fields.sport, /badminton/i);
    assert.match(bad.json.fields.phone, /digits/i);

    const created = await request("/api/athletes", {
      method: "POST",
      body: { name: "Test Quill", email: "test.quill@example.com", sport: "running", phone: "555-0199", teamId: 3 },
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.plan.stage, "Prospect");
    assert.equal(created.json.teamName, "Eastbank Runners");
    const id = created.json.id;

    const duplicate = await request("/api/athletes", {
      method: "POST",
      body: { name: "Other Quill", email: "test.quill@example.com", sport: "running" },
    });
    assert.equal(duplicate.status, 409);

    const patched = await request(`/api/athletes/${id}`, { method: "PATCH", body: { status: "inactive" } });
    assert.equal(patched.status, 200);
    assert.equal(patched.json.status, "inactive");
    assert.equal(patched.json.email, "test.quill@example.com");

    const removed = await request(`/api/athletes/${id}`, { method: "DELETE" });
    assert.equal(removed.status, 204);
    assert.equal((await request(`/api/athletes/${id}`)).status, 404);
    assert.equal(server.db.prepare("SELECT COUNT(*) AS n FROM plans WHERE athlete_id = ?").get(id).n, 0);
    assert.equal((await request("/api/athletes/nope")).status, 404);
  });
});

describe("teams, sessions, and notes", () => {
  test("validates and stores sessions and notes", async () => {
    const athlete = athletes()[0];
    const tomorrow = isoDate(addDays(utcToday(), 1));
    const future = await request("/api/sessions", {
      method: "POST",
      body: { athleteId: athlete.id, sessionDate: tomorrow, sport: "running", durationMin: 30, intensity: 5, attended: true },
    });
    assert.equal(future.status, 400);
    assert.match(future.json.fields.sessionDate, /future/i);

    const intensity = await request("/api/sessions", {
      method: "POST",
      body: { athleteId: athlete.id, sessionDate: "2026-12-01", sport: "running", durationMin: 30, intensity: 11, attended: true },
    });
    assert.equal(intensity.status, 400);
    assert.match(intensity.json.fields.intensity, /1 to 10/);

    const missing = await request("/api/sessions", { method: "POST", body: {} });
    assert.equal(missing.status, 400);
    assert.ok(missing.json.fields.athleteId);
    assert.ok(missing.json.fields.durationMin);

    const created = await request("/api/sessions", {
      method: "POST",
      body: { athleteId: athlete.id, sessionDate: "2026-12-01", sport: "strength", durationMin: 45, intensity: 8, attended: false },
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.attended, false);
    assert.equal(created.json.load, 360);

    const updated = await request(`/api/sessions/${created.json.id}`, { method: "PATCH", body: { attended: true } });
    assert.equal(updated.json.attended, true);
    assert.equal(updated.json.durationMin, 45);

    const emptyNote = await request("/api/notes", { method: "POST", body: { athleteId: athlete.id, body: "   " } });
    assert.equal(emptyNote.status, 400);
    assert.match(emptyNote.json.fields.body, /required/i);

    const other = athletes().find((item) => item.id !== athlete.id);
    const foreign = await request("/api/notes", {
      method: "POST",
      body: { athleteId: other.id, body: "Wrong session.", sessionId: created.json.id },
    });
    assert.equal(foreign.status, 400);
    assert.match(foreign.json.fields.sessionId, /belong/i);

    const note = await request("/api/notes", {
      method: "POST",
      body: { athleteId: athlete.id, body: "Keep the next session easy.", sessionId: created.json.id },
    });
    assert.equal(note.status, 201);
    assert.equal(note.json.sessionId, created.json.id);

    assert.equal((await request(`/api/sessions/${created.json.id}`, { method: "DELETE" })).status, 204);
    assert.equal((await request(`/api/notes/${note.json.id}`)).json.sessionId, null);
    const edited = await request(`/api/notes/${note.json.id}`, { method: "PATCH", body: { body: "Updated cue." } });
    assert.equal(edited.json.body, "Updated cue.");
    assert.equal((await request(`/api/notes/${note.json.id}`, { method: "DELETE" })).status, 204);
    assert.equal((await request(`/api/notes/${note.json.id}`)).status, 404);
    assert.equal((await request("/api/sessions/999999")).status, 404);
  });

  test("creates and deletes a team without removing athletes", async () => {
    const created = await request("/api/teams", { method: "POST", body: { name: "Spare Squad", sport: "multi" } });
    assert.equal(created.status, 201);
    const renamed = await request(`/api/teams/${created.json.id}`, { method: "PATCH", body: { name: "Spare Squad West" } });
    assert.equal(renamed.json.name, "Spare Squad West");
    const duplicate = await request("/api/teams", { method: "POST", body: { name: "spare squad west" } });
    assert.equal(duplicate.status, 409);
    const athlete = athletes()[0];
    await request(`/api/athletes/${athlete.id}`, { method: "PATCH", body: { teamId: created.json.id } });
    assert.equal((await request(`/api/teams/${created.json.id}`, { method: "DELETE" })).status, 204);
    assert.equal((await request(`/api/athletes/${athlete.id}`)).json.teamId, null);
    assert.equal((await request("/api/teams/nope")).status, 404);
  });
});

describe("plans", () => {
  test("moves a plan through every stage", async () => {
    const plan = (await request("/api/plans?stage=Prospect")).json.plans[0];
    for (const stage of STAGES) {
      const moved = await request(`/api/plans/${plan.id}/stage`, { method: "POST", body: { stage } });
      assert.equal(moved.status, 200);
      assert.equal(moved.json.stage, stage);
      assert.equal(server.db.prepare("SELECT stage FROM plans WHERE id = ?").get(plan.id).stage, stage);
    }
    const bad = await request(`/api/plans/${plan.id}/stage`, { method: "POST", body: { stage: "Bench" } });
    assert.equal(bad.status, 400);
    assert.match(bad.json.fields.stage, /Prospect/);
    assert.equal((await request("/api/plans/999999/stage", { method: "POST", body: { stage: "Active" } })).status, 404);

    const created = await request("/api/plans", {
      method: "POST",
      body: { athleteId: plan.athleteId, title: "Extra block", stage: "trial" },
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.stage, "Trial");
    assert.equal((await request(`/api/plans/${created.json.id}`, { method: "DELETE" })).status, 204);
  });
});

describe("charts and dashboard", () => {
  test("matches direct counts on the seed", async () => {
    const list = sessions();
    const weekly = await request("/api/charts/weekly-sessions");
    const window = windowFor("12w");
    const weeks = Array.from({ length: 12 }, (_, index) => isoDate(addDays(parseIsoDate(window.start), index * 7)));
    assert.deepEqual(weekly.json.points.map((point) => point.weekStart), weeks);
    assert.deepEqual(
      weekly.json.points.map((point) => point.value),
      weeks.map((week) => list.filter((row) => weekOf(row.sessionDate) === week).length),
    );
    assert.equal(weekly.json.points.reduce((sum, point) => sum + point.value, 0), 300);

    const attendance = await request("/api/charts/attendance-trend");
    attendance.json.points.forEach((point) => {
      const rows = list.filter((row) => weekOf(row.sessionDate) === point.weekStart);
      const attended = rows.filter((row) => row.attended).length;
      assert.equal(point.total, rows.length);
      assert.equal(point.attended, attended);
      assert.equal(point.rate, rows.length ? Math.round((attended / rows.length) * 1000) / 10 : 0);
    });

    const stages = await request("/api/charts/plans-by-stage");
    for (const point of stages.json.points) {
      assert.equal(point.value, server.db.prepare("SELECT COUNT(*) AS n FROM plans WHERE stage = ?").get(point.stage).n);
    }
    assert.equal(stages.json.total, 40);

    const load = await request("/api/charts/load-by-sport");
    for (const series of load.json.series) {
      series.values.forEach((value, index) => {
        const week = load.json.weeks[index].weekStart;
        const expected = list
          .filter((row) => row.attended && row.sport === series.sport && weekOf(row.sessionDate) === week)
          .reduce((sum, row) => sum + row.durationMin * row.intensity, 0);
        assert.equal(value, expected);
      });
    }

    const days = await request("/api/charts/active-days");
    const byDow = new Map();
    for (const row of list) {
      const dow = parseIsoDate(row.sessionDate).getUTCDay();
      byDow.set(dow, (byDow.get(dow) || 0) + 1);
    }
    for (const point of days.json.points) assert.equal(point.value, byDow.get(point.dow) || 0);
    assert.equal(days.json.total, 300);

    const dash = await request("/api/dashboard");
    const today = isoDate(utcToday());
    const monday = isoDate(mondayOf(utcToday()));
    const lastMonday = isoDate(addDays(parseIsoDate(monday), -7));
    const lastSunday = isoDate(addDays(parseIsoDate(monday), -1));
    assert.equal(dash.json.kpis.activeAthletes, athletes().filter((athlete) => athlete.status === "active").length);
    assert.equal(dash.json.kpis.sessionsThisWeek, list.filter((row) => inRange(row.sessionDate, monday, today)).length);
    assert.equal(dash.json.kpis.sessionsLastWeek, list.filter((row) => inRange(row.sessionDate, lastMonday, lastSunday)).length);
    assert.equal(dash.json.kpis.sessionsThisWeek, weekly.json.points.at(-1).value);
    assert.equal(dash.json.kpis.attended, list.filter((row) => row.attended).length);
    assert.equal(dash.json.kpis.notSeenInFourWeeks, (await request("/api/athletes?notSeen=1")).json.athletes.length);
    assert.equal(dash.json.recentActivity.length, 12);
    assert.equal(dash.json.top5.length, 5);

    const athlete = athletes().find((item) => item.id === 8);
    const chart = await request(`/api/charts/athletes/${athlete.id}/weekly`);
    const mine = list.filter((row) => row.athleteId === athlete.id);
    assert.equal(chart.json.points.reduce((sum, point) => sum + point.sessions, 0), mine.length);
    assert.equal((await request("/api/charts/athletes/999999/weekly")).status, 404);
  });
});

describe("leaderboard", () => {
  test("ranks athletes the same way as an independent count", async () => {
    const list = sessions();
    for (const metric of ["streak", "sessions", "load", "improved"]) {
      const period = metric === "streak" ? "12w" : "month";
      const response = await request(`/api/leaderboard?metric=${metric}&period=${period}`);
      assert.equal(response.status, 200);
      const expected = ranked(list, metric, period);
      assert.deepEqual(response.json.rows.map((row) => row.athleteId), expected.map((row) => row.athleteId));
      response.json.rows.forEach((row, index) => {
        assert.equal(row.rank, index + 1);
        assert.equal(row.value, expected[index].value);
        assert.equal(row.change, expected[index].change);
        assert.equal(row.highlight, index < 3);
      });
    }

    const alias = await request("/leaderboard?metric=sessions&period=month");
    assert.equal(alias.status, 200);
    assert.equal(alias.json.metric, "sessions");
    const team = await request("/api/leaderboard?metric=load&sport=badminton&team=1");
    assert.ok(team.json.rows.length > 0);
    assert.ok(team.json.rows.every((row) => row.sport === "badminton" && row.teamId === 1));
    assert.equal((await request("/api/leaderboard?metric=goals")).status, 400);
    assert.equal((await request("/api/leaderboard?period=year")).status, 400);
    const defaults = await request("/api/leaderboard");
    assert.equal(defaults.json.metric, "streak");
    assert.equal(defaults.json.period, "12w");
    assert.deepEqual(
      (await request("/api/dashboard")).json.top5.map((row) => row.athleteId),
      defaults.json.rows.slice(0, 5).map((row) => row.athleteId),
    );
  });
});

describe("invalid input", () => {
  test("rejects malformed JSON", async () => {
    const response = await request("/api/athletes", { method: "POST", raw: "{nope" });
    assert.equal(response.status, 400);
    assert.equal(response.json.error, "Invalid JSON");
  });
});
