import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { METRICS, PERIODS, SPORTS, STAGES, STATUSES } from "./constants.js";
import { isoDate, utcToday } from "./dates.js";
import { openDatabase } from "./db.js";
import { HttpError } from "./errors.js";
import * as metrics from "./metrics.js";
import { seed } from "./seed.js";
import * as store from "./store.js";
import {
  validateAthlete,
  validateAthleteQuery,
  validateLeaderboardQuery,
  validateNote,
  validateNoteQuery,
  validatePlan,
  validatePlanQuery,
  validateSession,
  validateSessionQuery,
  validateStage,
  validateTeam,
} from "./validate.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC_DIR = path.join(ROOT, "public");

function sendJson(res, status, body) {
  if (res.headersSent) return;
  if (status === 204) {
    res.writeHead(204, { "Cache-Control": "no-store" });
    res.end();
    return;
  }
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function sendHtml(res, status, html) {
  const payload = Buffer.from(html);
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Length": payload.length,
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let failed = false;
    req.on("data", (chunk) => {
      if (failed) return;
      size += chunk.length;
      if (size > 1_000_000) {
        failed = true;
        reject(new HttpError(413, "Request body is too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (failed) return;
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpError(400, "Invalid JSON"));
      }
    });
    req.on("error", (error) => {
      if (!failed) reject(error);
    });
  });
}

function resourceId(raw) {
  if (!/^\d+$/.test(String(raw || ""))) return null;
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id < 1) return null;
  return id;
}

function queryObject(url) {
  const query = {};
  for (const [key, value] of url.searchParams.entries()) query[key] = value;
  return query;
}

function leaderboardWantsJson(req, url) {
  if (url.searchParams.get("format") === "json") return true;
  const accept = req.headers.accept || "";
  if (accept.includes("application/json") && !accept.includes("text/html")) return true;
  for (const key of ["metric", "sport", "team", "teamId", "period"]) {
    if (url.searchParams.has(key)) return true;
  }
  return false;
}

function serveStatic(res, pathname) {
  if (!pathname.startsWith("/css/") && !pathname.startsWith("/js/")) return false;
  const file = path.normalize(path.join(PUBLIC_DIR, pathname.slice(1)));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return false;
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return false;
  const type = file.endsWith(".css") ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8";
  res.writeHead(200, {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  fs.createReadStream(file).pipe(res);
  return true;
}

function missing(res, label) {
  sendJson(res, 404, { error: `${label} not found` });
}

const routes = [];
function add(method, template, handler) {
  const keys = [];
  const pattern = template.replace(/:([A-Za-z]+)/g, (_, key) => {
    keys.push(key);
    return "([^/]+)";
  });
  routes.push({ method, keys, re: new RegExp(`^${pattern}$`), handler });
}

add("GET", "/api/health", async ({ res }) => {
  sendJson(res, 200, { ok: true });
});

add("GET", "/api/meta", async ({ res }) => {
  sendJson(res, 200, {
    synthetic: true,
    today: isoDate(utcToday()),
    sports: SPORTS,
    stages: STAGES,
    metrics: METRICS,
    periods: PERIODS,
    statuses: STATUSES,
  });
});

add("GET", "/api/dashboard", async ({ res, db }) => {
  sendJson(res, 200, metrics.dashboard(db));
});

add("GET", "/api/teams", async ({ res, db }) => {
  sendJson(res, 200, { teams: store.listTeams(db) });
});

add("POST", "/api/teams", async ({ res, db, body }) => {
  sendJson(res, 201, store.createTeam(db, validateTeam(body)));
});

add("GET", "/api/teams/:id", async ({ res, db, params }) => {
  const id = resourceId(params.id);
  const team = id && store.getTeam(db, id);
  if (!team) return missing(res, "Team");
  sendJson(res, 200, team);
});

add("PATCH", "/api/teams/:id", async ({ res, db, params, body }) => {
  const id = resourceId(params.id);
  if (!id) return missing(res, "Team");
  const team = store.updateTeam(db, id, validateTeam(body, { partial: true }));
  if (!team) return missing(res, "Team");
  sendJson(res, 200, team);
});

add("DELETE", "/api/teams/:id", async ({ res, db, params }) => {
  const id = resourceId(params.id);
  if (!id || !store.deleteTeam(db, id)) return missing(res, "Team");
  sendJson(res, 204);
});

add("GET", "/api/athletes", async ({ res, db, query }) => {
  sendJson(res, 200, { athletes: store.listAthletes(db, validateAthleteQuery(query)) });
});

add("POST", "/api/athletes", async ({ res, db, body }) => {
  sendJson(res, 201, store.createAthlete(db, validateAthlete(body)));
});

add("GET", "/api/athletes/:id", async ({ res, db, params }) => {
  const id = resourceId(params.id);
  const athlete = id && store.getAthlete(db, id);
  if (!athlete) return missing(res, "Athlete");
  sendJson(res, 200, athlete);
});

add("PATCH", "/api/athletes/:id", async ({ res, db, params, body }) => {
  const id = resourceId(params.id);
  if (!id) return missing(res, "Athlete");
  const athlete = store.updateAthlete(db, id, validateAthlete(body, { partial: true }));
  if (!athlete) return missing(res, "Athlete");
  sendJson(res, 200, athlete);
});

add("DELETE", "/api/athletes/:id", async ({ res, db, params }) => {
  const id = resourceId(params.id);
  if (!id || !store.deleteAthlete(db, id)) return missing(res, "Athlete");
  sendJson(res, 204);
});

add("GET", "/api/plans", async ({ res, db, query }) => {
  sendJson(res, 200, { plans: store.listPlans(db, validatePlanQuery(query)) });
});

add("POST", "/api/plans", async ({ res, db, body }) => {
  sendJson(res, 201, store.createPlan(db, validatePlan(body)));
});

add("POST", "/api/plans/:id/stage", async ({ res, db, params, body }) => {
  const id = resourceId(params.id);
  if (!id) return missing(res, "Plan");
  const plan = store.changePlanStage(db, id, validateStage(body));
  if (!plan) return missing(res, "Plan");
  sendJson(res, 200, plan);
});

add("GET", "/api/plans/:id", async ({ res, db, params }) => {
  const id = resourceId(params.id);
  const plan = id && store.getPlan(db, id);
  if (!plan) return missing(res, "Plan");
  sendJson(res, 200, plan);
});

add("PATCH", "/api/plans/:id", async ({ res, db, params, body }) => {
  const id = resourceId(params.id);
  if (!id) return missing(res, "Plan");
  const plan = store.updatePlan(db, id, validatePlan(body, { partial: true }));
  if (!plan) return missing(res, "Plan");
  sendJson(res, 200, plan);
});

add("DELETE", "/api/plans/:id", async ({ res, db, params }) => {
  const id = resourceId(params.id);
  if (!id || !store.deletePlan(db, id)) return missing(res, "Plan");
  sendJson(res, 204);
});

add("GET", "/api/sessions", async ({ res, db, query }) => {
  sendJson(res, 200, { sessions: store.listSessions(db, validateSessionQuery(query)) });
});

add("POST", "/api/sessions", async ({ res, db, body }) => {
  sendJson(res, 201, store.createSession(db, validateSession(body)));
});

add("GET", "/api/sessions/:id", async ({ res, db, params }) => {
  const id = resourceId(params.id);
  const session = id && store.getSession(db, id);
  if (!session) return missing(res, "Session");
  sendJson(res, 200, session);
});

add("PATCH", "/api/sessions/:id", async ({ res, db, params, body }) => {
  const id = resourceId(params.id);
  if (!id) return missing(res, "Session");
  const session = store.updateSession(db, id, validateSession(body, { partial: true }));
  if (!session) return missing(res, "Session");
  sendJson(res, 200, session);
});

add("DELETE", "/api/sessions/:id", async ({ res, db, params }) => {
  const id = resourceId(params.id);
  if (!id || !store.deleteSession(db, id)) return missing(res, "Session");
  sendJson(res, 204);
});

add("GET", "/api/notes", async ({ res, db, query }) => {
  sendJson(res, 200, { notes: store.listNotes(db, validateNoteQuery(query)) });
});

add("POST", "/api/notes", async ({ res, db, body }) => {
  sendJson(res, 201, store.createNote(db, validateNote(body)));
});

add("GET", "/api/notes/:id", async ({ res, db, params }) => {
  const id = resourceId(params.id);
  const note = id && store.getNote(db, id);
  if (!note) return missing(res, "Note");
  sendJson(res, 200, note);
});

add("PATCH", "/api/notes/:id", async ({ res, db, params, body }) => {
  const id = resourceId(params.id);
  if (!id) return missing(res, "Note");
  const note = store.updateNote(db, id, validateNote(body, { partial: true }));
  if (!note) return missing(res, "Note");
  sendJson(res, 200, note);
});

add("DELETE", "/api/notes/:id", async ({ res, db, params }) => {
  const id = resourceId(params.id);
  if (!id || !store.deleteNote(db, id)) return missing(res, "Note");
  sendJson(res, 204);
});

add("GET", "/api/charts/weekly-sessions", async ({ res, db }) => {
  sendJson(res, 200, metrics.weeklySessions(db));
});

add("GET", "/api/charts/attendance-trend", async ({ res, db }) => {
  sendJson(res, 200, metrics.attendanceTrend(db));
});

add("GET", "/api/charts/plans-by-stage", async ({ res, db }) => {
  sendJson(res, 200, metrics.plansByStage(db));
});

add("GET", "/api/charts/load-by-sport", async ({ res, db }) => {
  sendJson(res, 200, metrics.loadBySport(db));
});

add("GET", "/api/charts/active-days", async ({ res, db }) => {
  sendJson(res, 200, metrics.activeDays(db));
});

add("GET", "/api/charts/athletes/:id/weekly", async ({ res, db, params }) => {
  const id = resourceId(params.id);
  if (!id || !store.getAthlete(db, id)) return missing(res, "Athlete");
  sendJson(res, 200, metrics.athleteWeekly(db, id));
});

async function leaderboardHandler({ res, db, query }) {
  const filters = validateLeaderboardQuery(query);
  if (filters.teamId != null) store.assertTeam(db, filters.teamId);
  sendJson(res, 200, metrics.leaderboard(db, filters));
}

add("GET", "/api/leaderboard", leaderboardHandler);

function notFoundHtml() {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Not found · Courtside</title></head><body><h1>Page not found</h1><p><a href="/">Back to Courtside</a></p></body></html>`;
}

export async function handleRequest(req, res, db) {
  let url;
  try {
    url = new URL(req.url, "http://localhost");
  } catch {
    sendJson(res, 400, { error: "Invalid URL" });
    return;
  }
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    sendJson(res, 400, { error: "Invalid URL" });
    return;
  }
  if (pathname.length > 1 && pathname.endsWith("/")) pathname = pathname.slice(0, -1);

  if (req.method === "GET" && pathname === "/favicon.ico") {
    res.writeHead(204, { "Cache-Control": "no-store" });
    res.end();
    return;
  }
  if (req.method === "GET" && serveStatic(res, pathname)) return;

  if (pathname === "/leaderboard" && req.method === "GET" && leaderboardWantsJson(req, url)) {
    try {
      await leaderboardHandler({ req, res, db, params: {}, query: queryObject(url), body: {} });
    } catch (error) {
      sendError(res, error);
    }
    return;
  }

  if (req.method === "GET" && serveDocument(res, pathname)) return;

  const matched = routes.filter((item) => item.re.test(pathname));
  const found = matched.find((item) => item.method === req.method);
  if (!found) {
    if (matched.length) {
      sendJson(res, 405, { error: "Method not allowed" });
      return;
    }
    if (pathname.startsWith("/api")) {
      sendJson(res, 404, { error: "Not found" });
      return;
    }
    sendHtml(res, 404, notFoundHtml());
    return;
  }

  const match = pathname.match(found.re);
  const params = {};
  found.keys.forEach((key, index) => {
    params[key] = match[index + 1];
  });
  try {
    let body = {};
    if (req.method === "POST" || req.method === "PATCH" || req.method === "PUT") body = await readBody(req);
    await found.handler({ req, res, db, params, query: queryObject(url), body });
  } catch (error) {
    sendError(res, error);
  }
}

function sendError(res, error) {
  if (res.headersSent) {
    console.error(error);
    return;
  }
  if (error instanceof HttpError) {
    const payload = { error: error.message };
    if (error.fields) payload.fields = error.fields;
    sendJson(res, error.status, payload);
    return;
  }
  console.error(error);
  sendJson(res, 500, { error: "Internal server error" });
}

function serveDocument(res, pathname) {
  if (pathname === "/") {
    sendHtml(res, 200, "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>Courtside</title></head><body><h1>Courtside</h1></body></html>");
    return true;
  }
  return false;
}

export function startServer({ dbPath, port = 0, seedIfEmpty = true } = {}) {
  const resolved = dbPath || path.join(ROOT, "data", "courtside.db");
  const db = openDatabase(resolved);
  if (seedIfEmpty && db.prepare("SELECT COUNT(*) AS n FROM athletes").get().n === 0) seed(db);
  const server = http.createServer((req, res) => {
    handleRequest(req, res, db).catch((error) => sendError(res, error));
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, () => {
      const address = server.address();
      const bound = typeof address === "object" && address ? address.port : port;
      resolve({
        url: `http://127.0.0.1:${bound}`,
        port: bound,
        db,
        close() {
          return new Promise((done, fail) => {
            server.close((error) => {
              try {
                db.close();
              } catch (closeError) {
                if (!error) error = closeError;
              }
              if (error) fail(error);
              else done();
            });
          });
        },
      });
    });
  });
}

export { ROOT };
