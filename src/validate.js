import { METRICS, PERIODS, SPORTS, STAGES, STATUSES } from "./constants.js";
import { defaultPeriod, isoDate, parseIsoDate, utcToday } from "./dates.js";
import { HttpError, validationError } from "./errors.js";

function asObject(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "Validation failed", { body: "Expected a JSON object" });
  }
  return body;
}

function has(body, key) {
  return Object.prototype.hasOwnProperty.call(body, key);
}

function take(body, key) {
  return has(body, key) ? { present: true, raw: body[key] } : { present: false };
}

function listPhrase(items) {
  if (items.length === 1) return items[0];
  return `${items.slice(0, -1).join(", ")}, or ${items[items.length - 1]}`;
}

function text(raw, label, { required, max }) {
  if (raw == null || (typeof raw === "string" && raw.trim() === "")) {
    return required ? { error: `${label} is required` } : { value: null };
  }
  if (typeof raw !== "string") return { error: `${label} must be text` };
  const value = label === "Note" ? raw.trim() : raw.trim().replace(/\s+/g, " ");
  if (!value) return required ? { error: `${label} is required` } : { value: null };
  if (max && value.length > max) return { error: `${label} must be ${max} characters or fewer` };
  return { value };
}

function enumValue(raw, allowed, label) {
  if (typeof raw !== "string" || !raw.trim()) return { error: `${label} is required` };
  const match = allowed.find((item) => item.toLowerCase() === raw.trim().toLowerCase());
  if (!match) return { error: `${label} must be ${listPhrase(allowed)}` };
  return { value: match };
}

function wholeNumber(raw) {
  if (typeof raw === "string" && /^-?\d+$/.test(raw.trim())) return Number(raw.trim());
  if (typeof raw === "number" && Number.isInteger(raw)) return raw;
  return null;
}

function idValue(raw, label) {
  const value = wholeNumber(raw);
  if (value == null || value < 1) return { error: `${label} must be an id` };
  return { value };
}

function dateValue(raw, { required, label = "Date", allowFuture = false } = {}) {
  if (raw == null || raw === "") return required ? { error: `${label} is required` } : { value: null };
  if (typeof raw !== "string") return { error: `${label} must be YYYY-MM-DD` };
  const date = parseIsoDate(raw.trim());
  if (!date) return { error: `${label} must be YYYY-MM-DD` };
  if (!allowFuture && isoDate(date) > isoDate(utcToday())) return { error: `${label} cannot be in the future` };
  return { value: isoDate(date) };
}

function phoneValue(raw) {
  if (raw == null || raw === "") return { value: null };
  if (typeof raw !== "string") return { error: "Phone can only include digits, spaces, and + - ( )" };
  const value = raw.trim();
  if (!value) return { value: null };
  if (!/^[0-9+\-() ]{3,20}$/.test(value)) return { error: "Phone can only include digits, spaces, and + - ( )" };
  return { value };
}

function emailValue(raw, required) {
  if (raw == null || (typeof raw === "string" && raw.trim() === "")) {
    return required ? { error: "Email is required" } : { value: null };
  }
  if (typeof raw !== "string") return { error: "Enter a valid email address, such as name@example.com." };
  const value = raw.trim().toLowerCase();
  if (value.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    return { error: "Enter a valid email address, such as name@example.com." };
  }
  return { value };
}

function booleanValue(raw) {
  if (typeof raw === "boolean") return raw;
  if (raw === 0 || raw === "0" || raw === "false") return false;
  if (raw === 1 || raw === "1" || raw === "true") return true;
  return null;
}

export function validateAthlete(body, { partial = false } = {}) {
  const src = asObject(body);
  const fields = {};
  const value = {};

  const name = take(src, "name");
  if (!name.present && !partial) fields.name = "Name is required";
  if (name.present) {
    const parsed = text(name.raw, "Name", { required: true, max: 80 });
    if (parsed.error) fields.name = parsed.error;
    else value.name = parsed.value;
  }

  const email = take(src, "email");
  if (!email.present && !partial) fields.email = "Email is required";
  if (email.present) {
    const parsed = emailValue(email.raw, true);
    if (parsed.error) fields.email = parsed.error;
    else value.email = parsed.value;
  }

  const phone = take(src, "phone");
  if (phone.present) {
    const parsed = phoneValue(phone.raw);
    if (parsed.error) fields.phone = parsed.error;
    else value.phone = parsed.value;
  } else if (!partial) value.phone = null;

  const sport = take(src, "sport");
  if (!sport.present && !partial) fields.sport = "Sport is required";
  if (sport.present) {
    const parsed = enumValue(sport.raw, SPORTS, "Sport");
    if (parsed.error) fields.sport = parsed.error;
    else value.sport = parsed.value;
  }

  const status = take(src, "status");
  if (status.present) {
    const parsed = enumValue(status.raw, STATUSES, "Status");
    if (parsed.error) fields.status = parsed.error;
    else value.status = parsed.value;
  } else if (!partial) value.status = "active";

  const team = take(src, "teamId");
  if (team.present) {
    if (team.raw == null || team.raw === "") value.teamId = null;
    else {
      const parsed = idValue(team.raw, "Team");
      if (parsed.error) fields.teamId = "Team must be an id";
      else value.teamId = parsed.value;
    }
  } else if (!partial) value.teamId = null;

  const joined = take(src, "joinedOn");
  if (joined.present) {
    const parsed = dateValue(joined.raw, { required: true, label: "Joined date" });
    if (parsed.error) fields.joinedOn = parsed.error;
    else value.joinedOn = parsed.value;
  }

  validationError(fields);
  return value;
}

export function validateTeam(body, { partial = false } = {}) {
  const src = asObject(body);
  const fields = {};
  const value = {};
  const name = take(src, "name");
  if (!name.present && !partial) fields.name = "Name is required";
  if (name.present) {
    const parsed = text(name.raw, "Name", { required: true, max: 80 });
    if (parsed.error) fields.name = parsed.error;
    else value.name = parsed.value;
  }
  const sport = take(src, "sport");
  if (sport.present) {
    if (sport.raw == null || sport.raw === "") value.sport = null;
    else {
      const parsed = enumValue(sport.raw, [...SPORTS, "multi"], "Sport");
      if (parsed.error) fields.sport = "Sport must be badminton, swimming, running, strength, or multi";
      else value.sport = parsed.value;
    }
  } else if (!partial) value.sport = null;
  validationError(fields);
  return value;
}

export function validatePlan(body, { partial = false } = {}) {
  const src = asObject(body);
  const fields = {};
  const value = {};
  const athlete = take(src, "athleteId");
  if (!athlete.present && !partial) fields.athleteId = "Athlete is required";
  if (athlete.present) {
    const parsed = idValue(athlete.raw, "Athlete");
    if (parsed.error) fields.athleteId = "Athlete is required";
    else value.athleteId = parsed.value;
  }
  const title = take(src, "title");
  if (!title.present && !partial) fields.title = "Title is required";
  if (title.present) {
    const parsed = text(title.raw, "Title", { required: true, max: 120 });
    if (parsed.error) fields.title = parsed.error;
    else value.title = parsed.value;
  }
  const stage = take(src, "stage");
  if (!stage.present && !partial) value.stage = "Prospect";
  if (stage.present) {
    const parsed = enumValue(stage.raw, STAGES, "Stage");
    if (parsed.error) fields.stage = parsed.error;
    else value.stage = parsed.value;
  }
  const goal = take(src, "goal");
  if (goal.present) {
    const parsed = text(goal.raw, "Goal", { required: false, max: 500 });
    if (parsed.error) fields.goal = parsed.error;
    else value.goal = parsed.value;
  }
  const started = take(src, "startedOn");
  if (started.present) {
    const parsed = dateValue(started.raw, { required: true, label: "Start date", allowFuture: true });
    if (parsed.error) fields.startedOn = parsed.error;
    else value.startedOn = parsed.value;
  }
  validationError(fields);
  return value;
}

export function validateStage(body) {
  const src = asObject(body);
  const fields = {};
  const stage = take(src, "stage");
  let value = null;
  if (!stage.present) fields.stage = "Stage is required";
  else {
    const parsed = enumValue(stage.raw, STAGES, "Stage");
    if (parsed.error) fields.stage = parsed.error;
    else value = parsed.value;
  }
  validationError(fields);
  return value;
}

export function validateSession(body, { partial = false } = {}) {
  const src = asObject(body);
  const fields = {};
  const value = {};
  const athlete = take(src, "athleteId");
  if (!athlete.present && !partial) fields.athleteId = "Athlete is required";
  if (athlete.present) {
    const parsed = idValue(athlete.raw, "Athlete");
    if (parsed.error) fields.athleteId = "Athlete is required";
    else value.athleteId = parsed.value;
  }
  const date = take(src, "sessionDate");
  if (!date.present && !partial) fields.sessionDate = "Date is required";
  if (date.present) {
    const parsed = dateValue(date.raw, { required: true });
    if (parsed.error) fields.sessionDate = parsed.error;
    else value.sessionDate = parsed.value;
  }
  const sport = take(src, "sport");
  if (!sport.present && !partial) fields.sport = "Sport is required";
  if (sport.present) {
    const parsed = enumValue(sport.raw, SPORTS, "Sport");
    if (parsed.error) fields.sport = parsed.error;
    else value.sport = parsed.value;
  }
  const duration = take(src, "durationMin");
  if (!duration.present && !partial) fields.durationMin = "Duration must be a whole number from 1 to 300";
  if (duration.present) {
    const parsed = wholeNumber(duration.raw);
    if (parsed == null || parsed < 1 || parsed > 300) fields.durationMin = "Duration must be a whole number from 1 to 300";
    else value.durationMin = parsed;
  }
  const intensity = take(src, "intensity");
  if (!intensity.present && !partial) fields.intensity = "Intensity must be a whole number from 1 to 10";
  if (intensity.present) {
    const parsed = wholeNumber(intensity.raw);
    if (parsed == null || parsed < 1 || parsed > 10) fields.intensity = "Intensity must be a whole number from 1 to 10";
    else value.intensity = parsed;
  }
  const attended = take(src, "attended");
  if (!attended.present && !partial) fields.attended = "Attended must be true or false";
  if (attended.present) {
    const parsed = booleanValue(attended.raw);
    if (parsed == null) fields.attended = "Attended must be true or false";
    else value.attended = parsed;
  }
  validationError(fields);
  return value;
}

export function validateNote(body, { partial = false } = {}) {
  const src = asObject(body);
  const fields = {};
  const value = {};
  const athlete = take(src, "athleteId");
  if (!athlete.present && !partial) fields.athleteId = "Athlete is required";
  if (athlete.present) {
    const parsed = idValue(athlete.raw, "Athlete");
    if (parsed.error) fields.athleteId = "Athlete is required";
    else value.athleteId = parsed.value;
  }
  const bodyField = take(src, "body");
  if (!bodyField.present && !partial) fields.body = "Note is required";
  if (bodyField.present) {
    const parsed = text(bodyField.raw, "Note", { required: true, max: 2000 });
    if (parsed.error) fields.body = parsed.error;
    else value.body = parsed.value;
  }
  const session = take(src, "sessionId");
  if (session.present) {
    if (session.raw == null || session.raw === "") value.sessionId = null;
    else {
      const parsed = idValue(session.raw, "Session");
      if (parsed.error) fields.sessionId = "Session not found";
      else value.sessionId = parsed.value;
    }
  }
  validationError(fields);
  return value;
}

function optionalQueryId(raw, label) {
  if (raw == null || raw === "") return { value: null };
  const parsed = idValue(raw, label);
  if (parsed.error) return { error: `${label} must be an id` };
  return parsed;
}

export function validateAthleteQuery(query) {
  const fields = {};
  const value = {};
  if (query.q != null && String(query.q).trim() !== "") {
    const q = String(query.q).trim();
    if (q.length > 80) fields.q = "Search must be 80 characters or fewer";
    else value.q = q;
  }
  if (query.sport != null && query.sport !== "") {
    const parsed = enumValue(query.sport, SPORTS, "Sport");
    if (parsed.error) fields.sport = parsed.error;
    else value.sport = parsed.value;
  }
  if (query.status != null && query.status !== "") {
    const parsed = enumValue(query.status, STATUSES, "Status");
    if (parsed.error) fields.status = parsed.error;
    else value.status = parsed.value;
  }
  const teamRaw = query.teamId ?? query.team;
  if (teamRaw != null && teamRaw !== "") {
    const parsed = optionalQueryId(teamRaw, "Team");
    if (parsed.error) fields.teamId = parsed.error;
    else value.teamId = parsed.value;
  }
  if (["1", "true", "yes"].includes(String(query.notSeen || "").toLowerCase())) value.notSeen = true;
  validationError(fields);
  return value;
}

export function validateSessionQuery(query) {
  const fields = {};
  const value = {};
  if (query.athleteId != null && query.athleteId !== "") {
    const parsed = optionalQueryId(query.athleteId, "Athlete");
    if (parsed.error) fields.athleteId = parsed.error;
    else value.athleteId = parsed.value;
  }
  if (query.sport != null && query.sport !== "") {
    const parsed = enumValue(query.sport, SPORTS, "Sport");
    if (parsed.error) fields.sport = parsed.error;
    else value.sport = parsed.value;
  }
  for (const key of ["from", "to"]) {
    if (query[key] != null && query[key] !== "") {
      const parsed = dateValue(query[key], { required: true, label: key === "from" ? "From" : "To", allowFuture: true });
      if (parsed.error) fields[key] = parsed.error;
      else value[key] = parsed.value;
    }
  }
  if (value.from && value.to && value.from > value.to) fields.from = "From must be on or before to";
  validationError(fields);
  return value;
}

export function validateNoteQuery(query) {
  const fields = {};
  const value = {};
  if (query.athleteId != null && query.athleteId !== "") {
    const parsed = optionalQueryId(query.athleteId, "Athlete");
    if (parsed.error) fields.athleteId = parsed.error;
    else value.athleteId = parsed.value;
  }
  validationError(fields);
  return value;
}

export function validatePlanQuery(query) {
  const fields = {};
  const value = {};
  if (query.athleteId != null && query.athleteId !== "") {
    const parsed = optionalQueryId(query.athleteId, "Athlete");
    if (parsed.error) fields.athleteId = parsed.error;
    else value.athleteId = parsed.value;
  }
  if (query.stage != null && query.stage !== "") {
    const parsed = enumValue(query.stage, STAGES, "Stage");
    if (parsed.error) fields.stage = parsed.error;
    else value.stage = parsed.value;
  }
  validationError(fields);
  return value;
}

export function validateLeaderboardQuery(query) {
  const fields = {};
  let metric = "streak";
  if (query.metric != null && query.metric !== "") {
    const parsed = enumValue(query.metric, METRICS, "Metric");
    if (parsed.error) fields.metric = parsed.error;
    else metric = parsed.value;
  }
  let period = defaultPeriod(metric);
  if (query.period != null && query.period !== "") {
    const parsed = enumValue(query.period, PERIODS, "Period");
    if (parsed.error) fields.period = parsed.error;
    else period = parsed.value;
  }
  let sport = null;
  if (query.sport != null && query.sport !== "") {
    const parsed = enumValue(query.sport, SPORTS, "Sport");
    if (parsed.error) fields.sport = parsed.error;
    else sport = parsed.value;
  }
  let teamId = null;
  const teamRaw = query.teamId ?? query.team;
  if (teamRaw != null && teamRaw !== "") {
    const parsed = optionalQueryId(teamRaw, "Team");
    if (parsed.error) fields.teamId = parsed.error;
    else teamId = parsed.value;
  }
  validationError(fields);
  return { metric, period, sport, teamId };
}
