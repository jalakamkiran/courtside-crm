import { api, teamOptions } from "./api.js";
import { formatChange, formatDate, formatNumber, sportLabel } from "./format.js";
import { initShell } from "./shell.js";
import { el } from "./ui.js";

initShell();

const DEFAULT_PERIOD = { streak: "12w", sessions: "month", load: "month", improved: "month" };
const HELP = {
  streak: "Consecutive weeks with at least one attended session, counting back from this week. If this week has no session yet, last week still counts.",
  sessions: "Attended sessions in the selected period. Missed sessions are not counted.",
  load: "Training load is duration in minutes times intensity, for attended sessions only.",
  improved: "Ranked by the change in load versus the previous period. The value column is this period's load.",
};

let metric = "streak";
let periodTouched = false;
const sportInput = document.getElementById("sport");
const teamInput = document.getElementById("team");
const periodInput = document.getElementById("period");

function setMetric(next) {
  metric = next;
  if (!periodTouched) periodInput.value = DEFAULT_PERIOD[next];
  for (const tab of document.querySelectorAll(".tab")) {
    const on = tab.dataset.metric === next;
    tab.classList.toggle("is-active", on);
    tab.setAttribute("aria-selected", on ? "true" : "false");
  }
  load();
}

async function load() {
  const help = document.getElementById("metric-help");
  const periodHelp = document.getElementById("period-help");
  help.textContent = HELP[metric];
  periodHelp.textContent = "Loading…";
  const params = new URLSearchParams({ metric, period: periodInput.value });
  if (sportInput.value) params.set("sport", sportInput.value);
  if (teamInput.value) params.set("teamId", teamInput.value);
  try {
    const data = await api(`/api/leaderboard?${params.toString()}`);
    document.getElementById("value-head").textContent = data.valueLabel;
    document.getElementById("change-head").textContent = data.changeLabel;
    periodHelp.textContent = `Comparing ${formatDate(data.periodStart)} – ${formatDate(data.periodEnd)} with ${formatDate(data.previousStart)} – ${formatDate(data.previousEnd)}.`;
    render(data.rows);
  } catch (error) {
    periodHelp.textContent = error.fields?.sport || error.fields?.teamId || error.fields?.period || error.message || "Could not load the leaderboard.";
    render([]);
  }
}

function render(rows) {
  const body = document.getElementById("board-rows");
  const empty = document.getElementById("board-empty");
  const wrap = body.closest(".table-wrap");
  body.replaceChildren();
  if (!rows.length) {
    empty.hidden = false;
    wrap.hidden = true;
    return;
  }
  empty.hidden = true;
  wrap.hidden = false;
  for (const row of rows) {
    const change = formatChange(row.change);
    const valueLabel = document.getElementById("value-head").textContent;
    const changeLabel = document.getElementById("change-head").textContent;
    body.append(el("tr", { class: row.highlight ? "top" : "" }, [
      el("td", { "data-label": "Rank" }, el("span", { class: "rank" }, String(row.rank))),
      el("td", { "data-label": "Athlete" }, el("a", { href: `/athletes/${row.athleteId}` }, row.name)),
      el("td", { "data-label": "Sport" }, sportLabel(row.sport)),
      el("td", { "data-label": "Team" }, row.teamName || "—"),
      el("td", { class: "num", "data-label": valueLabel }, formatNumber(row.value)),
      el("td", { class: change.className, "data-label": changeLabel }, change.text),
    ]));
  }
}

for (const tab of document.querySelectorAll(".tab")) {
  tab.addEventListener("click", () => setMetric(tab.dataset.metric));
}
sportInput.addEventListener("change", load);
teamInput.addEventListener("change", load);
periodInput.addEventListener("change", () => {
  periodTouched = true;
  load();
});

teamOptions("All teams").then((options) => {
  teamInput.replaceChildren();
  for (const option of options) teamInput.append(el("option", { value: option.value }, option.label));
  load();
}).catch(() => load());
