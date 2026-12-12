import { api } from "./api.js";
import { areaChart, barChart, horizontalBarChart, stackedBarChart } from "./charts.js";
import { formatChange, formatDate, formatNumber, formatRate } from "./format.js";
import { initShell } from "./shell.js";
import { el, showBanner } from "./ui.js";

initShell();

function fail(container, title) {
  container.replaceChildren(el("h2", {}, title), el("p", { class: "empty" }, "Could not load this chart."));
  container.setAttribute("aria-busy", "false");
}

function renderTop(rows) {
  const list = document.getElementById("top5-list");
  list.replaceChildren();
  if (!rows.length) {
    list.append(el("li", { class: "state" }, "No streaks yet."));
    return;
  }
  for (const row of rows) {
    const change = formatChange(row.change);
    list.append(el("li", {}, [
      el("span", { class: "rank" }, String(row.rank)),
      el("a", { href: `/athletes/${row.athleteId}` }, row.name),
      el("span", { class: "num" }, `${formatNumber(row.value)} wks`),
      el("span", { class: change.className }, change.text),
    ]));
  }
}

function renderRecent(rows) {
  const body = document.getElementById("recent-body");
  const empty = document.getElementById("recent-empty");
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
    body.append(el("tr", {}, [
      el("td", { "data-label": "When" }, formatDate(row.at)),
      el("td", { "data-label": "Athlete" }, el("a", { href: `/athletes/${row.athleteId}` }, row.athleteName)),
      el("td", { "data-label": "Type" }, row.type === "note" ? "Note" : "Session"),
      el("td", { "data-label": "Detail" }, row.summary),
    ]));
  }
}

async function load() {
  const jobs = [
    ["dash", api("/api/dashboard")],
    ["weekly", api("/api/charts/weekly-sessions")],
    ["attendance", api("/api/charts/attendance-trend")],
    ["stages", api("/api/charts/plans-by-stage")],
    ["load", api("/api/charts/load-by-sport")],
    ["days", api("/api/charts/active-days")],
  ];
  const result = Object.fromEntries(await Promise.all(jobs.map(async ([key, promise]) => {
    try {
      return [key, { ok: true, data: await promise }];
    } catch (error) {
      return [key, { ok: false, error }];
    }
  })));

  if (!result.dash.ok) {
    showBanner("page-error", "Could not load the dashboard. Refresh to try again.");
    return;
  }
  showBanner("page-error", "");
  const kpis = result.dash.data.kpis;
  document.getElementById("kpi-active").textContent = formatNumber(kpis.activeAthletes);
  document.getElementById("kpi-sessions").textContent = formatNumber(kpis.sessionsThisWeek);
  const weekChange = formatChange(kpis.sessionsThisWeek - kpis.sessionsLastWeek);
  const sessionsHint = document.getElementById("kpi-sessions-hint");
  sessionsHint.textContent = `${weekChange.text} vs last week · logged sessions`;
  sessionsHint.className = `kpi-hint ${weekChange.className}`;
  document.getElementById("kpi-attendance").textContent = `${kpis.attendanceRate}%`;
  document.getElementById("kpi-attendance-hint").textContent = `${formatNumber(kpis.attended)} of ${formatNumber(kpis.sessions)} last 12 weeks`;
  document.getElementById("kpi-unseen").textContent = formatNumber(kpis.notSeenInFourWeeks);

  const sessionsCard = document.getElementById("sessions-chart");
  if (result.weekly.ok) {
    barChart(sessionsCard, {
      ...result.weekly.data,
      subtitle: `${formatNumber(result.weekly.data.total)} logged sessions · vertical axis is sessions`,
      format: (value) => formatNumber(Math.round(value)),
    });
  } else fail(sessionsCard, "Sessions per week");

  const attendanceCard = document.getElementById("attendance-chart");
  if (result.attendance.ok) {
    const data = result.attendance.data;
    areaChart(attendanceCard, {
      title: data.title,
      yLabel: "Attendance %",
      empty: data.empty,
      max: 100,
      subtitle: `Overall ${data.rate}% (${formatNumber(data.attended)} of ${formatNumber(data.total)}) · vertical axis is percent`,
      points: data.points.map((point) => ({ ...point, value: point.rate })),
      format: formatRate,
    });
  } else fail(attendanceCard, "Attendance rate");

  const stagesCard = document.getElementById("stages-chart");
  if (result.stages.ok) {
    horizontalBarChart(stagesCard, {
      ...result.stages.data,
      subtitle: `${formatNumber(result.stages.data.total)} plans · bar length is the count`,
    });
  } else fail(stagesCard, "Plans per stage");

  const loadCard = document.getElementById("load-chart");
  if (result.load.ok) {
    stackedBarChart(loadCard, {
      ...result.load.data,
      subtitle: `Attended load ${formatNumber(result.load.data.total)} · vertical axis is duration × intensity`,
    });
  } else fail(loadCard, "Training load by sport");

  const daysCard = document.getElementById("days-chart");
  if (result.days.ok) {
    barChart(daysCard, {
      ...result.days.data,
      subtitle: `${formatNumber(result.days.data.total)} sessions · vertical axis is sessions`,
      format: (value) => formatNumber(Math.round(value)),
    });
  } else fail(daysCard, "Most active days");

  renderTop(result.dash.data.top5);
  renderRecent(result.dash.data.recentActivity);
}

load();
