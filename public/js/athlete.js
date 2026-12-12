import { api, meta, teamOptions } from "./api.js";
import { areaChart, barChart } from "./charts.js";
import { SPORTS, STATUSES, formatDate, formatNumber, formatRate, sportLabel } from "./format.js";
import { initShell } from "./shell.js";
import { confirmAction, el, openForm, showBanner, toast } from "./ui.js";

initShell();

const athleteId = document.getElementById("main").dataset.athleteId;
let athlete = null;
let sessions = [];

function badge(text, kind) {
  const cls = kind === "active" ? "badge badge-active" : kind === "miss" ? "badge badge-miss" : "badge";
  return el("span", { class: cls }, text);
}

function payloadFrom(form) {
  return {
    name: form.name,
    email: form.email,
    phone: form.phone,
    sport: form.sport,
    status: form.status,
    teamId: form.teamId ? Number(form.teamId) : null,
  };
}

async function athleteFields(values) {
  return [
    { name: "name", label: "Name", type: "text", value: values.name || "" },
    { name: "email", label: "Email", type: "email", value: values.email || "", help: "Use an address such as name@example.com." },
    { name: "phone", label: "Phone", type: "tel", value: values.phone || "", help: "Optional. Digits, spaces, and + - ( )." },
    { name: "sport", label: "Sport", type: "select", value: values.sport || "badminton", options: SPORTS },
    { name: "teamId", label: "Team", type: "select", value: values.teamId == null ? "" : String(values.teamId), options: await teamOptions("No team") },
    { name: "status", label: "Status", type: "select", value: values.status || "active", options: STATUSES },
  ];
}

function renderProfile() {
  const profile = document.getElementById("profile");
  const pairs = [
    ["Email", athlete.email ? el("a", { href: `mailto:${athlete.email}` }, athlete.email) : "—"],
    ["Phone", athlete.phone || "—"],
    ["Sport", sportLabel(athlete.sport)],
    ["Team", athlete.teamName || "—"],
    ["Status", athlete.status === "active" ? "Active" : "Inactive"],
    ["Joined", formatDate(athlete.joinedOn)],
    ["Last seen", athlete.lastSeen ? formatDate(athlete.lastSeen) : "Not yet"],
  ];
  profile.replaceChildren();
  for (const [label, value] of pairs) {
    profile.append(el("dt", {}, label), el("dd", {}, value));
  }
  const plan = document.getElementById("plan-body");
  plan.className = "";
  if (!athlete.plan) {
    plan.replaceChildren(el("p", { class: "empty" }, "No plan yet."));
    return;
  }
  plan.replaceChildren(
    badge(athlete.plan.stage, athlete.plan.stage === "Active" ? "active" : ""),
    el("h3", { class: "plan-title" }, athlete.plan.title),
    el("p", { class: "plan-goal" }, "Change the stage on the plans board."),
  );
}

function renderSessions() {
  const body = document.getElementById("session-rows");
  const empty = document.getElementById("session-empty");
  const wrap = body.closest(".table-wrap");
  body.replaceChildren();
  if (!sessions.length) {
    empty.hidden = false;
    wrap.hidden = true;
    return;
  }
  empty.hidden = true;
  wrap.hidden = false;
  for (const session of sessions) {
    const edit = el("button", { type: "button", class: "btn btn-ghost btn-sm" }, "Edit");
    const remove = el("button", { type: "button", class: "btn btn-danger btn-sm" }, "Delete");
    edit.addEventListener("click", () => editSession(session));
    remove.addEventListener("click", () => deleteSession(session));
    body.append(el("tr", {}, [
      el("td", { "data-label": "Date" }, formatDate(session.sessionDate)),
      el("td", { "data-label": "Sport" }, sportLabel(session.sport)),
      el("td", { class: "num", "data-label": "Duration" }, `${session.durationMin} min`),
      el("td", { class: "num", "data-label": "Intensity" }, String(session.intensity)),
      el("td", { class: "num", "data-label": "Load" }, formatNumber(session.attended ? session.load : 0)),
      el("td", { "data-label": "Attended" }, session.attended ? badge("Yes", "active") : badge("No", "miss")),
      el("td", { "data-label": "Actions" }, el("div", { class: "actions" }, [edit, remove])),
    ]));
  }
}

function renderNotes(notes) {
  const list = document.getElementById("note-list");
  const empty = document.getElementById("note-empty");
  list.replaceChildren();
  if (!notes.length) {
    empty.hidden = false;
    return;
  }
  empty.hidden = true;
  for (const note of notes) {
    const linked = sessions.find((session) => session.id === note.sessionId);
    const edit = el("button", { type: "button", class: "btn btn-ghost btn-sm" }, "Edit");
    const remove = el("button", { type: "button", class: "btn btn-danger btn-sm" }, "Delete");
    edit.addEventListener("click", () => editNote(note));
    remove.addEventListener("click", () => deleteNote(note));
    list.append(el("li", { class: "note" }, [
      el("div", { class: "note-top" }, [
        el("span", { class: "hint" }, `${formatDate(note.createdAt)} · ${linked ? `Linked to ${formatDate(linked.sessionDate)}` : "Not linked to a session"}`),
        el("div", { class: "actions" }, [edit, remove]),
      ]),
      el("p", {}, note.body),
    ]));
  }
}

function renderCharts(weekly) {
  barChart(document.getElementById("load-chart"), {
    title: "Weekly load",
    yLabel: "Load",
    empty: weekly.empty,
    emptyText: "No sessions in this range yet.",
    subtitle: "Attended sessions · vertical axis is duration × intensity",
    points: weekly.points.map((point) => ({ ...point, value: point.load })),
    format: (value) => formatNumber(Math.round(value)),
  });
  areaChart(document.getElementById("attendance-chart"), {
    title: "Weekly attendance",
    yLabel: "Attendance %",
    empty: weekly.empty,
    max: 100,
    emptyText: "No sessions in this range yet.",
    subtitle: "Share of logged sessions attended · vertical axis is percent",
    points: weekly.points.map((point) => ({ ...point, value: point.attendanceRate })),
    format: formatRate,
  });
}

async function load() {
  showBanner("page-error", "");
  try {
    const [person, sessionData, noteData, weekly] = await Promise.all([
      api(`/api/athletes/${athleteId}`),
      api(`/api/sessions?athleteId=${athleteId}`),
      api(`/api/notes?athleteId=${athleteId}`),
      api(`/api/charts/athletes/${athleteId}/weekly`),
    ]);
    athlete = person;
    sessions = sessionData.sessions;
    document.getElementById("athlete-name").textContent = athlete.name;
    document.getElementById("athlete-sub").textContent = `${sportLabel(athlete.sport)} · ${athlete.teamName || "No team"}`;
    document.getElementById("edit-athlete").hidden = false;
    document.getElementById("delete-athlete").hidden = false;
    document.title = `${athlete.name} · Courtside`;
    renderProfile();
    renderSessions();
    renderNotes(noteData.notes);
    renderCharts(weekly);
  } catch (error) {
    document.getElementById("athlete-name").textContent = "Athlete not found";
    document.getElementById("athlete-sub").textContent = "";
    showBanner("page-error", error.status === 404 ? "That athlete is not on the roster." : "Could not load this athlete.");
    document.getElementById("profile").replaceChildren();
    document.getElementById("plan-body").textContent = "";
    for (const id of ["load-chart", "attendance-chart"]) {
      document.getElementById(id).replaceChildren(el("p", { class: "empty" }, "Nothing to chart."));
    }
  }
}

async function sessionFields(values = {}) {
  const info = await meta();
  return [
    { name: "sessionDate", label: "Date", type: "date", value: values.sessionDate || info.today, max: info.today },
    { name: "sport", label: "Sport", type: "select", value: values.sport || athlete.sport, options: SPORTS },
    { name: "durationMin", label: "Duration (minutes)", type: "number", value: values.durationMin ?? 60, min: 1, max: 300 },
    { name: "intensity", label: "Intensity (1–10)", type: "number", value: values.intensity ?? 6, min: 1, max: 10 },
    { name: "attended", label: "Attended", type: "checkbox", value: values.attended ?? true, help: "Uncheck if they missed the session." },
  ];
}

function sessionPayload(form) {
  return {
    athleteId: Number(athleteId),
    sessionDate: form.sessionDate,
    sport: form.sport,
    durationMin: form.durationMin,
    intensity: form.intensity,
    attended: form.attended,
  };
}

async function editSession(session) {
  const saved = await openForm({
    title: "Edit session",
    fields: await sessionFields(session),
    onSubmit: (form) => api(`/api/sessions/${session.id}`, { method: "PATCH", body: sessionPayload(form) }),
  });
  if (!saved) return;
  toast("Session saved");
  await load();
}

async function deleteSession(session) {
  const yes = await confirmAction({
    title: "Delete this session?",
    body: `${formatDate(session.sessionDate)} · ${sportLabel(session.sport)}`,
    confirmLabel: "Delete session",
  });
  if (!yes) return;
  await api(`/api/sessions/${session.id}`, { method: "DELETE" });
  toast("Session deleted");
  await load();
}

function noteFields(values = {}) {
  const options = [{ value: "", label: "Not linked" }, ...sessions.map((session) => ({
    value: String(session.id),
    label: `${formatDate(session.sessionDate)} · ${sportLabel(session.sport)}`,
  }))];
  return [
    { name: "body", label: "Note", type: "textarea", value: values.body || "" },
    { name: "sessionId", label: "Linked session", type: "select", value: values.sessionId == null ? "" : String(values.sessionId), options },
  ];
}

function notePayload(form) {
  return {
    athleteId: Number(athleteId),
    body: form.body,
    sessionId: form.sessionId ? Number(form.sessionId) : null,
  };
}

async function editNote(note) {
  const saved = await openForm({
    title: "Edit note",
    fields: noteFields(note),
    onSubmit: (form) => api(`/api/notes/${note.id}`, { method: "PATCH", body: notePayload(form) }),
  });
  if (!saved) return;
  toast("Note saved");
  await load();
}

async function deleteNote(note) {
  const yes = await confirmAction({
    title: "Delete this note?",
    body: "The note will be removed from this athlete.",
    confirmLabel: "Delete note",
  });
  if (!yes) return;
  await api(`/api/notes/${note.id}`, { method: "DELETE" });
  toast("Note deleted");
  await load();
}

document.getElementById("edit-athlete").addEventListener("click", async () => {
  if (!athlete) return;
  const saved = await openForm({
    title: `Edit ${athlete.name}`,
    fields: await athleteFields(athlete),
    onSubmit: (form) => api(`/api/athletes/${athlete.id}`, { method: "PATCH", body: payloadFrom(form) }),
  });
  if (!saved) return;
  toast("Athlete saved");
  await load();
});

document.getElementById("delete-athlete").addEventListener("click", async () => {
  if (!athlete) return;
  const yes = await confirmAction({
    title: `Delete ${athlete.name}?`,
    body: "Their sessions, notes and plans will be removed.",
    confirmLabel: "Delete athlete",
  });
  if (!yes) return;
  await api(`/api/athletes/${athlete.id}`, { method: "DELETE" });
  location.href = "/athletes";
});

document.getElementById("add-session").addEventListener("click", async () => {
  if (!athlete) return;
  const saved = await openForm({
    title: "Log session",
    submitLabel: "Log session",
    fields: await sessionFields(),
    onSubmit: (form) => api("/api/sessions", { method: "POST", body: sessionPayload(form) }),
  });
  if (!saved) return;
  toast("Session logged");
  await load();
});

document.getElementById("add-note").addEventListener("click", async () => {
  if (!athlete) return;
  const saved = await openForm({
    title: "Add note",
    submitLabel: "Add note",
    fields: noteFields(),
    onSubmit: (form) => api("/api/notes", { method: "POST", body: notePayload(form) }),
  });
  if (!saved) return;
  toast("Note added");
  await load();
});

if (!athleteId) {
  showBanner("page-error", "That athlete is not on the roster.");
} else {
  load();
}
