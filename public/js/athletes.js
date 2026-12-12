import { api, teamOptions } from "./api.js";
import { SPORTS, STATUSES, formatDate, sportLabel } from "./format.js";
import { initShell } from "./shell.js";
import { confirmAction, el, openForm, toast } from "./ui.js";

initShell();

const filters = document.getElementById("filters");
const qInput = document.getElementById("q");
const sportInput = document.getElementById("sport");
const teamInput = document.getElementById("team");
const statusInput = document.getElementById("status");
const notSeenInput = document.getElementById("not-seen");
let requestId = 0;
let rows = [];

function badge(text, active) {
  return el("span", { class: active ? "badge badge-active" : "badge" }, text);
}

function applyUrl() {
  const params = new URLSearchParams(location.search);
  qInput.value = params.get("q") || "";
  sportInput.value = params.get("sport") || "";
  teamInput.value = params.get("teamId") || "";
  statusInput.value = params.get("status") || "";
  notSeenInput.checked = params.get("notSeen") === "1";
}

function syncUrl() {
  const params = new URLSearchParams();
  if (qInput.value.trim()) params.set("q", qInput.value.trim());
  if (sportInput.value) params.set("sport", sportInput.value);
  if (teamInput.value) params.set("teamId", teamInput.value);
  if (statusInput.value) params.set("status", statusInput.value);
  if (notSeenInput.checked) params.set("notSeen", "1");
  const next = params.toString();
  history.replaceState(null, "", next ? `/athletes?${next}` : "/athletes");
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

async function athleteFields(values = {}) {
  return [
    { name: "name", label: "Name", type: "text", value: values.name || "" },
    { name: "email", label: "Email", type: "email", value: values.email || "", help: "Use an address such as name@example.com." },
    { name: "phone", label: "Phone", type: "tel", value: values.phone || "", help: "Optional. Digits, spaces, and + - ( )." },
    { name: "sport", label: "Sport", type: "select", value: values.sport || "badminton", options: SPORTS },
    { name: "teamId", label: "Team", type: "select", value: values.teamId == null ? "" : String(values.teamId), options: await teamOptions("No team") },
    { name: "status", label: "Status", type: "select", value: values.status || "active", options: STATUSES },
  ];
}

async function load() {
  const id = ++requestId;
  syncUrl();
  const params = new URLSearchParams();
  if (qInput.value.trim()) params.set("q", qInput.value.trim());
  if (sportInput.value) params.set("sport", sportInput.value);
  if (teamInput.value) params.set("teamId", teamInput.value);
  if (statusInput.value) params.set("status", statusInput.value);
  if (notSeenInput.checked) params.set("notSeen", "1");
  const count = document.getElementById("result-count");
  count.textContent = "Loading…";
  try {
    const data = await api(`/api/athletes?${params.toString()}`);
    if (id !== requestId) return;
    rows = data.athletes;
    render(rows);
  } catch (error) {
    if (id !== requestId) return;
    count.textContent = error.message || "Could not load athletes.";
    document.getElementById("athlete-rows").replaceChildren(el("tr", {}, el("td", { colspan: "7", class: "state" }, "Could not load athletes.")));
  }
}

function render(athletes) {
  const body = document.getElementById("athlete-rows");
  const empty = document.getElementById("athlete-empty");
  const wrap = body.closest(".table-wrap");
  const count = document.getElementById("result-count");
  body.replaceChildren();
  count.textContent = `${athletes.length} athlete${athletes.length === 1 ? "" : "s"}`;
  if (!athletes.length) {
    empty.hidden = false;
    wrap.hidden = true;
    return;
  }
  empty.hidden = true;
  wrap.hidden = false;
  for (const athlete of athletes) {
    const edit = el("button", { type: "button", class: "btn btn-ghost btn-sm" }, "Edit");
    const remove = el("button", { type: "button", class: "btn btn-danger btn-sm" }, "Delete");
    edit.addEventListener("click", () => editAthlete(athlete));
    remove.addEventListener("click", () => deleteAthlete(athlete));
    body.append(el("tr", {}, [
      el("td", { "data-label": "Name" }, el("a", { href: `/athletes/${athlete.id}` }, athlete.name)),
      el("td", { "data-label": "Sport" }, sportLabel(athlete.sport)),
      el("td", { "data-label": "Team" }, athlete.teamName || "—"),
      el("td", { "data-label": "Status" }, badge(athlete.status === "active" ? "Active" : "Inactive", athlete.status === "active")),
      el("td", { "data-label": "Last seen" }, athlete.lastSeen ? formatDate(athlete.lastSeen) : "Not yet"),
      el("td", { "data-label": "Plan" }, athlete.plan ? badge(athlete.plan.stage, athlete.plan.stage === "Active") : "—"),
      el("td", { "data-label": "Actions" }, el("div", { class: "actions" }, [edit, remove])),
    ]));
  }
}

async function editAthlete(athlete) {
  const saved = await openForm({
    title: `Edit ${athlete.name}`,
    fields: await athleteFields(athlete),
    onSubmit: (form) => api(`/api/athletes/${athlete.id}`, { method: "PATCH", body: payloadFrom(form) }),
  });
  if (!saved) return;
  toast("Athlete saved");
  await load();
}

async function deleteAthlete(athlete) {
  const yes = await confirmAction({
    title: `Delete ${athlete.name}?`,
    body: "Their sessions, notes and plans will be removed.",
    confirmLabel: "Delete athlete",
  });
  if (!yes) return;
  await api(`/api/athletes/${athlete.id}`, { method: "DELETE" });
  toast("Athlete deleted");
  await load();
}

document.getElementById("add-athlete").addEventListener("click", async () => {
  const saved = await openForm({
    title: "Add athlete",
    submitLabel: "Add athlete",
    fields: await athleteFields(),
    onSubmit: (form) => api("/api/athletes", { method: "POST", body: payloadFrom(form) }),
  });
  if (!saved) return;
  toast("Athlete added");
  await load();
});

filters.addEventListener("submit", (event) => event.preventDefault());
let timer;
qInput.addEventListener("input", () => {
  clearTimeout(timer);
  timer = setTimeout(load, 200);
});
for (const input of [sportInput, teamInput, statusInput, notSeenInput]) input.addEventListener("change", load);
window.addEventListener("popstate", () => {
  applyUrl();
  load();
});

teamOptions("All teams").then((options) => {
  const current = new URLSearchParams(location.search).get("teamId") || "";
  teamInput.replaceChildren();
  for (const option of options) teamInput.append(el("option", { value: option.value }, option.label));
  applyUrl();
  if (current) teamInput.value = current;
  load();
}).catch(() => {
  applyUrl();
  load();
});
