import { expect, test } from "@playwright/test";
import {
  activeDays,
  athleteForCharts,
  athleteWeekly,
  attendanceTrend,
  emptyLeaderboardFilter,
  kpis,
  leaderboard,
  loadBySport,
  longDate,
  plansByStage,
  queryOne,
  weeklySessions,
} from "./sql.js";
import { expectClean, expectNoPageScroll, gb, parseUiNumber, shot, watchPage } from "./support.js";

const STAGES = ["Prospect", "Trial", "Active", "Paused", "Completed"];

async function marks(page, selector) {
  return page.locator(`${selector} svg [role="img"]`).evaluateAll((els) => els.map((el) => el.getAttribute("aria-label") || ""));
}

function tailNumber(label) {
  const match = String(label).replace(/,/g, "").match(/(-?\d+(?:\.\d+)?)%?\s*$/);
  if (!match) throw new Error(`No trailing number in chart label: ${label}`);
  return Number(match[1]);
}

async function expectChrome(page) {
  const footer = page.locator("footer.footer");
  await expect(footer).toContainText("Synthetic demo data");
  await expect(footer).toContainText("555-01");
  await expect(footer).toContainText("example.com");
  await expect(page.locator(".pill")).toHaveText("Synthetic data");
  await expect(page.locator(".sidebar")).toBeVisible();
  await expect(page.locator(".topbar")).toBeVisible();
  await expect(page.locator("main#main")).toBeVisible();
}

async function boardRows(page) {
  return page.locator("#board-rows tr").evaluateAll((rows) => rows.map((row) => {
    const cells = [...row.querySelectorAll("td")].map((cell) => cell.textContent.trim());
    return {
      rank: Number(cells[0]),
      name: cells[1],
      sport: cells[2],
      team: cells[3],
      value: cells[4],
      change: cells[5],
      top: row.classList.contains("top"),
    };
  }));
}

function expectLeaderboard(ui, expected) {
  expect(ui).toHaveLength(expected.rows.length);
  const top = ui.filter((row) => row.top);
  expect(top).toHaveLength(Math.min(3, ui.length));
  ui.forEach((row, index) => {
    const want = expected.rows[index];
    expect(row.rank, want.name).toBe(want.rank);
    expect(row.name).toBe(want.name);
    expect(parseUiNumber(row.value), `${want.name} value`).toBe(want.value);
    expect(parseUiNumber(row.change), `${want.name} change`).toBe(want.change);
    expect(row.top, `${want.name} highlight`).toBe(index < 3);
  });
}

async function assertDashboardNumbers(page) {
  const kpi = kpis();
  await expect(page.locator("#kpi-active")).toHaveText(gb(kpi.activeAthletes));
  await expect(page.locator("#kpi-sessions")).toHaveText(gb(kpi.sessionsThisWeek));
  await expect(page.locator("#kpi-attendance")).toHaveText(`${kpi.attendanceRate}%`);
  await expect(page.locator("#kpi-unseen")).toHaveText(gb(kpi.notSeenInFourWeeks));
  await expect(page.locator("#kpi-attendance-hint")).toContainText(`${gb(kpi.attended)} of ${gb(kpi.sessions)}`);

  const weekly = weeklySessions();
  const sessionLabels = await marks(page, "#sessions-chart");
  expect(sessionLabels).toHaveLength(weekly.points.length);
  sessionLabels.forEach((label, index) => {
    expect(label.startsWith(weekly.points[index].label)).toBeTruthy();
    expect(tailNumber(label)).toBe(weekly.points[index].value);
  });

  const stages = plansByStage();
  const stageLabels = await marks(page, "#stages-chart");
  expect(stageLabels).toHaveLength(stages.points.length);
  stageLabels.forEach((label, index) => {
    expect(label).toContain(stages.points[index].stage);
    expect(tailNumber(label)).toBe(stages.points[index].value);
  });

  const load = loadBySport();
  const loadLabels = await marks(page, "#load-chart");
  const segments = [];
  load.weeks.forEach((week, weekIndex) => {
    for (const series of load.series) {
      const value = series.values[weekIndex];
      if (value) segments.push({ label: week.label, sport: series.label, value });
    }
  });
  expect(loadLabels).toHaveLength(segments.length);
  loadLabels.forEach((label, index) => {
    expect(label).toContain(segments[index].label);
    expect(label).toContain(segments[index].sport);
    expect(tailNumber(label)).toBe(segments[index].value);
  });

  const days = activeDays();
  const dayLabels = await marks(page, "#days-chart");
  expect(dayLabels.map((label) => label.split(":")[0].trim())).toEqual(days.points.map((point) => point.label));
  dayLabels.forEach((label, index) => expect(tailNumber(label)).toBe(days.points[index].value));

  const streaks = leaderboard({ metric: "streak", period: "12w" }).rows.slice(0, 5);
  const top = await page.locator("#top5-list li").evaluateAll((rows) => rows.map((row) => ({
    rank: Number(row.querySelector(".rank")?.textContent.trim()),
    name: row.querySelector("a")?.textContent.trim(),
    value: row.textContent,
    change: row.querySelector("[class*='delta']")?.textContent.trim(),
  })));
  expect(top).toHaveLength(streaks.length);
  top.forEach((row, index) => {
    expect(row.rank).toBe(streaks[index].rank);
    expect(row.name).toBe(streaks[index].name);
    expect(row.value).toContain(`${gb(streaks[index].value)} wks`);
    expect(parseUiNumber(row.change)).toBe(streaks[index].change);
  });

  const attendance = attendanceTrend();
  const attendanceLabels = await marks(page, "#attendance-chart");
  expect(attendanceLabels, "attendance chart should plot each week").toHaveLength(attendance.points.length);
  attendanceLabels.forEach((label, index) => {
    const point = attendance.points[index];
    expect(label.startsWith(point.label)).toBeTruthy();
    expect(tailNumber(label), `${point.label} should show the one-decimal attendance rate ${point.rate}`).toBe(point.rate);
  });
}

test.describe("laptop 1440", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("dashboard layout, KPIs, charts, and top 5", async ({ page }) => {
    const watch = watchPage(page);
    await page.goto("/");
    await expect(page.locator("#kpi-active")).not.toHaveText("…");
    await expect(page.locator("#sessions-chart svg")).toBeVisible();
    await shot(page, "dashboard-1440");
    await expectClean(watch);
    await expectNoPageScroll(page);
    await expectChrome(page);
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
    await expect(page.locator(".lede")).toContainText("Contacts");
    await expect(page.locator(".kpi")).toHaveCount(4);
    await expect(page.locator("#recent-body tr").first()).toBeVisible();
    await expect(page.locator("#recent-body")).toContainText(/Session|Note/);
    for (const [id, title, axis] of [
      ["#sessions-chart", "Sessions per week", /vertical axis is sessions/i],
      ["#attendance-chart", "Attendance rate", /vertical axis is percent/i],
      ["#stages-chart", "Plans per stage", /count/i],
      ["#load-chart", "Training load by sport", /duration × intensity/i],
      ["#days-chart", "Most active days", /vertical axis is sessions/i],
    ]) {
      await expect(page.locator(`${id} h2`)).toHaveText(title);
      await expect(page.locator(id)).toContainText(axis);
      expect(await page.locator(`${id} svg text`).count()).toBeGreaterThan(2);
      await expect(page.locator(`${id} .empty`)).toHaveCount(0);
    }
    const bar = page.locator("#sessions-chart svg [role='img']").first();
    await bar.hover();
    await expect(page.locator("#chart-tip")).toBeVisible();
    await expect(page.locator("#chart-tip")).toHaveText(await bar.getAttribute("aria-label"));
    await bar.focus();
    await expect(page.locator("#chart-tip")).toBeVisible();
    await assertDashboardNumbers(page);
  });

  test("athletes roster", async ({ page }) => {
    const watch = watchPage(page);
    await page.goto("/athletes");
    await expect(page.locator("#team option")).toHaveCount(6);
    const total = Number(queryOne("SELECT COUNT(*) AS n FROM athletes").n);
    await expect(page.locator("#result-count")).toHaveText(`${total} athletes`);
    await shot(page, "athletes-1440");
    await expectClean(watch);
    await expectNoPageScroll(page);
    await expectChrome(page);
    await expect(page.locator(".lede")).toContainText("Contacts");
    await expect(page.locator("#athlete-rows tr")).toHaveCount(total);
    await expect(page.locator("#add-athlete")).toBeVisible();
    await expect(page.locator("#athlete-empty")).toBeHidden();
  });

  test("athlete detail profile, plan, sessions, notes, and weekly charts", async ({ page }) => {
    const athlete = athleteForCharts();
    expect(athlete).toBeTruthy();
    const watch = watchPage(page);
    await page.goto(`/athletes/${athlete.id}`);
    await expect(page.locator("#athlete-name")).toHaveText(athlete.name);
    await expect(page.locator("#load-chart svg, #load-chart .empty").first()).toBeVisible();
    await shot(page, "athlete-detail-1440");
    await expectClean(watch);
    await expectNoPageScroll(page);
    await expectChrome(page);
    await expect(page.locator("#profile")).toContainText(athlete.email);
    await expect(page.locator("#profile")).toContainText(athlete.phone);
    expect(athlete.email.endsWith("@example.com")).toBeTruthy();
    expect(athlete.phone).toMatch(/^555-01\d{2}$/);
    await expect(page.getByRole("heading", { name: "Profile" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Current plan" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Weekly load" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Weekly attendance" })).toBeVisible();
    await expect(page.locator("#plan-body")).not.toHaveText(/Loading/);
    const sessions = Number(queryOne("SELECT COUNT(*) AS n FROM sessions WHERE athlete_id = ?", athlete.id).n);
    const notes = Number(queryOne("SELECT COUNT(*) AS n FROM notes WHERE athlete_id = ?", athlete.id).n);
    await expect(page.locator("#session-rows tr")).toHaveCount(sessions);
    await expect(page.locator(".note")).toHaveCount(notes);
    const weekly = athleteWeekly(athlete.id);
    const loads = await marks(page, "#load-chart");
    expect(loads).toHaveLength(weekly.points.length);
    loads.forEach((label, index) => expect(tailNumber(label)).toBe(weekly.points[index].load));
    const rates = await marks(page, "#attendance-chart");
    expect(rates).toHaveLength(weekly.points.length);
    rates.forEach((label, index) => {
      const point = weekly.points[index];
      expect(tailNumber(label), `${point.label} weekly attendance should be ${point.attendanceRate}`).toBe(point.attendanceRate);
    });
    await expect(page.locator("#load-chart")).toContainText(/duration × intensity/i);
    await expect(page.locator("#attendance-chart")).toContainText(/vertical axis is percent/i);
  });

  test("plans kanban", async ({ page }) => {
    const watch = watchPage(page);
    await page.goto("/plans");
    await expect(page.locator(".column")).toHaveCount(5);
    await shot(page, "plans-1440");
    await expectClean(watch);
    await expectNoPageScroll(page);
    await expectChrome(page);
    await expect(page.locator(".lede")).toContainText(/Drag a card|stage/i);
    for (const stage of STAGES) {
      const column = page.locator(`[data-stage="${stage}"]`);
      await expect(column.locator("h2")).toHaveText(stage);
      const count = Number(queryOne("SELECT COUNT(*) AS n FROM plans WHERE stage = ?", stage).n);
      await expect(column.locator(".badge")).toHaveText(String(count));
      await expect(column.locator(".plan-card")).toHaveCount(count);
    }
    const card = page.locator(".plan-card").first();
    await expect(card.locator("select")).toBeVisible();
    await expect(card.locator("a")).toHaveAttribute("href", /\/athletes\/\d+/);
    const before = await card.evaluate((el) => getComputedStyle(el).borderTopColor);
    await card.hover();
    const after = await card.evaluate((el) => getComputedStyle(el).borderTopColor);
    expect(after).not.toBe(before);
  });

  test("leaderboard streak table", async ({ page }) => {
    const watch = watchPage(page);
    await page.goto("/leaderboard");
    await expect(page.locator("#team option")).toHaveCount(6);
    await expect(page.locator("#board-rows tr").first()).toBeVisible();
    await shot(page, "leaderboard-1440");
    await expectClean(watch);
    await expectNoPageScroll(page);
    await expectChrome(page);
    await expect(page.locator("#tab-streak")).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#value-head")).toHaveText("Weeks");
    await expect(page.locator("#change-head")).toContainText(/previous/i);
    const expected = leaderboard({ metric: "streak", period: "12w" });
    await expect(page.locator("#period-help")).toContainText(longDate(expected.periodStart));
    await expect(page.locator("#period-help")).toContainText(longDate(expected.previousStart));
    expectLeaderboard(await boardRows(page), expected);
    await page.locator("#board-rows tr.top").first().hover();
    await expect(page.locator("#board-rows tr.top").first()).toBeVisible();
  });
});

test.describe("phone 390", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("dashboard", async ({ page }) => {
    const watch = watchPage(page);
    await page.goto("/");
    await expect(page.locator("#kpi-active")).not.toHaveText("…");
    await expect(page.locator("#sessions-chart svg")).toBeVisible();
    await shot(page, "dashboard-390");
    await expectClean(watch);
    await expectNoPageScroll(page);
    await expectChrome(page);
    await expect(page.locator("#menu-btn")).toBeVisible();
    const closed = await page.locator("#sidebar").boundingBox();
    expect(closed.x).toBeLessThan(0);
    await expect(page.locator(".kpi")).toHaveCount(4);
    await page.locator("#menu-btn").click();
    await expect(page.locator("#sidebar")).toHaveClass(/is-open/);
    const open = await page.locator("#sidebar").boundingBox();
    expect(open.x).toBeGreaterThanOrEqual(0);
    await shot(page, "dashboard-390-menu", false);
    await page.locator("#sidebar a[href='/athletes']").click();
    await expect(page).toHaveURL(/\/athletes/);
    await expect(page.locator("#sidebar")).not.toHaveClass(/is-open/);
    await page.goto("/");
    await expect(page.locator("#sessions-chart svg")).toBeVisible();
    await assertDashboardNumbers(page);
  });

  test("athletes", async ({ page }) => {
    const watch = watchPage(page);
    await page.goto("/athletes");
    await expect(page.locator("#result-count")).toContainText("athlete");
    await shot(page, "athletes-390");
    await expectClean(watch);
    await expectNoPageScroll(page);
    await expectChrome(page);
    await page.locator("#q").fill("zzzz-no-such-athlete");
    await expect(page.locator("#athlete-empty")).toBeVisible();
    await expectNoPageScroll(page);
  });

  test("athlete detail", async ({ page }) => {
    const athlete = athleteForCharts();
    const watch = watchPage(page);
    await page.goto(`/athletes/${athlete.id}`);
    await expect(page.locator("#athlete-name")).toHaveText(athlete.name);
    await shot(page, "athlete-detail-390");
    await expectClean(watch);
    await expectNoPageScroll(page);
    await expectChrome(page);
    await expect(page.locator("#profile")).toContainText(athlete.email);
    await expect(page.getByRole("heading", { name: "Sessions" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Notes" })).toBeVisible();
  });

  test("plans", async ({ page }) => {
    const watch = watchPage(page);
    await page.goto("/plans");
    await expect(page.locator(".column")).toHaveCount(5);
    await shot(page, "plans-390");
    await expectClean(watch);
    await expectNoPageScroll(page);
    await expectChrome(page);
    await expect(page.locator(".plan-card select").first()).toBeVisible();
  });

  test("leaderboard", async ({ page }) => {
    const watch = watchPage(page);
    await page.goto("/leaderboard");
    await expect(page.locator("#board-rows tr").first()).toBeVisible();
    await shot(page, "leaderboard-390");
    await expectClean(watch);
    await expectNoPageScroll(page);
    await expectChrome(page);
    await expect(page.getByRole("tab", { name: "Most improved" })).toBeVisible();
    const expected = leaderboard({ metric: "streak", period: "12w" });
    expectLeaderboard(await boardRows(page), expected);
  });
});

test("plain HTML, one token stylesheet, no React or CDN", async ({ page, request }) => {
  const watch = watchPage(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.locator("#kpi-active")).not.toHaveText("…");
  const sheets = await page.locator("link[rel='stylesheet']").evaluateAll((els) => els.map((el) => el.getAttribute("href")));
  expect(sheets).toEqual(["/css/app.css"]);
  const scripts = await page.locator("script").evaluateAll((els) => els.map((el) => ({
    src: el.getAttribute("src"),
    type: el.getAttribute("type"),
  })));
  expect(scripts.length).toBeGreaterThan(0);
  expect(scripts.every((script) => script.type === "module" && script.src.startsWith("/js/"))).toBeTruthy();
  expect(await page.evaluate(() => Boolean(window.React || window.ReactDOM))).toBeFalsy();
  const css = await (await request.get("/css/app.css")).text();
  expect(css).toContain("--bg:");
  expect(css).toContain("--ink:");
  expect(css).toContain("--accent:");
  expect(css).toContain("--space-1:");
  expect(css).not.toMatch(/unpkg|jsdelivr|cdnjs|fonts\.googleapis/i);
  const html = await page.content();
  expect(html).not.toMatch(/unpkg|jsdelivr|cdnjs|fonts\.googleapis|react-dom/i);
  await expectClean(watch);
});

test("desktop sidebar does not also show the mobile menu button", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.locator("#kpi-active")).not.toHaveText("…");
  const box = await page.locator("#sidebar").boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.width).toBeGreaterThan(200);
  await expect(page.locator("#menu-btn")).toBeHidden();
});

test("hover and keyboard focus are visible", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.locator("#kpi-active")).not.toHaveText("…");
  const link = page.locator("a.nav-link[href='/athletes']");
  const before = await link.evaluate((el) => getComputedStyle(el).backgroundColor);
  await link.hover();
  const after = await link.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(after).not.toBe(before);
  await page.keyboard.press("Tab");
  const focus = await page.evaluate(() => {
    const el = document.activeElement;
    const style = getComputedStyle(el);
    return {
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
    };
  });
  expect(focus.outlineStyle).not.toBe("none");
  expect(parseFloat(focus.outlineWidth)).toBeGreaterThan(0);
});

test("dashboard loading state does not shift the KPI row", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.continue();
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#sessions-chart .state")).toHaveText("Loading…");
  await expect(page.locator("#kpi-active")).toHaveText("…");
  const before = await page.locator(".kpi-grid").boundingBox();
  await expect(page.locator("#kpi-active")).not.toHaveText("…");
  await expect(page.locator("#sessions-chart svg")).toBeVisible();
  const after = await page.locator(".kpi-grid").boundingBox();
  expect(Math.abs(before.y - after.y)).toBeLessThanOrEqual(4);
  expect(Math.abs(before.height - after.height)).toBeLessThanOrEqual(4);
});

test("KPI links open the matching athlete filters", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.locator("#kpi-active")).not.toHaveText("…");
  await page.locator("a.kpi[href='/athletes?status=active']").click();
  await expect(page).toHaveURL(/status=active/);
  await expect(page.locator("#status")).toHaveValue("active");
  const active = Number(queryOne("SELECT COUNT(*) AS n FROM athletes WHERE status = 'active'").n);
  await expect(page.locator("#result-count")).toHaveText(`${active} athlete${active === 1 ? "" : "s"}`);
  await page.goto("/");
  await expect(page.locator("#kpi-unseen")).not.toHaveText("…");
  await page.locator("a.kpi[href='/athletes?notSeen=1']").click();
  await expect(page.locator("#not-seen")).toBeChecked();
  await expect(page.locator("#result-count")).toHaveText(`${kpis().notSeenInFourWeeks} athletes`);
});

test("top 5 card links to the leaderboard", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.locator("#top5-list a").first()).toBeVisible();
  await page.locator("#top5-card a[href='/leaderboard']").click();
  await expect(page).toHaveURL(/\/leaderboard$/);
  await expect(page.getByRole("heading", { name: "Leaderboard" })).toBeVisible();
});

test("athlete search", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const athlete = athleteForCharts();
  await page.goto("/athletes");
  await expect(page.locator("#result-count")).toContainText("athletes");
  await page.locator("#q").fill(athlete.name.toLowerCase());
  await expect(page.locator("#athlete-rows")).toContainText(athlete.name);
  await expect(page.locator("#result-count")).toHaveText("1 athlete");
  await page.locator("#athlete-rows a").click();
  await expect(page).toHaveURL(new RegExp(`/athletes/${athlete.id}$`));
});

test("sport, team, status, and not-seen filters", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/athletes");
  await expect(page.locator("#team option")).toHaveCount(6);
  await page.locator("#sport").selectOption("swimming");
  const swimming = Number(queryOne("SELECT COUNT(*) AS n FROM athletes WHERE sport = 'swimming'").n);
  await expect(page.locator("#result-count")).toHaveText(`${swimming} athletes`);
  await expect(page.locator("#athlete-rows")).toContainText("Swimming");
  const team = queryOne("SELECT id, name FROM teams ORDER BY name LIMIT 1");
  await page.locator("#sport").selectOption("");
  await page.locator("#team").selectOption(String(team.id));
  const onTeam = Number(queryOne("SELECT COUNT(*) AS n FROM athletes WHERE team_id = ?", team.id).n);
  await expect(page.locator("#result-count")).toHaveText(`${onTeam} athletes`);
  await expect(page.locator("#athlete-rows")).toContainText(team.name);
  await page.locator("#team").selectOption("");
  await page.locator("#status").selectOption("inactive");
  const inactive = Number(queryOne("SELECT COUNT(*) AS n FROM athletes WHERE status = 'inactive'").n);
  await expect(page.locator("#result-count")).toHaveText(`${inactive} athletes`);
  await expect(page.locator("#athlete-rows")).toContainText("Inactive");
  await page.locator("#status").selectOption("");
  await page.locator("#not-seen").check();
  await expect(page.locator("#result-count")).toHaveText(`${kpis().notSeenInFourWeeks} athletes`);
});

test("search with no match shows an empty state", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/athletes");
  await expect(page.locator("#result-count")).toContainText("athletes");
  await page.locator("#q").fill("zzzz-no-such-athlete");
  await expect(page.locator("#athlete-empty")).toBeVisible();
  await expect(page.locator("#athlete-empty")).toContainText("No athletes match");
  await expect(page.locator("#result-count")).toHaveText("0 athletes");
  await shot(page, "athletes-empty-search-1440");
});

for (const metric of ["sessions", "load", "improved"]) {
  test(`leaderboard metric ${metric}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/leaderboard");
    await expect(page.locator("#board-rows tr").first()).toBeVisible();
    await page.getByRole("tab", { name: metric === "improved" ? "Most improved" : metric === "sessions" ? "Sessions" : "Load" }).click();
    const period = "month";
    await expect(page.locator("#period")).toHaveValue(period);
    const expected = leaderboard({ metric, period });
    await expect(page.locator("#period-help")).toContainText(longDate(expected.periodStart));
    await expect(page.locator("#board-rows tr")).toHaveCount(expected.rows.length);
    expectLeaderboard(await boardRows(page), expected);
  });
}

test("leaderboard sport and team filters", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/leaderboard");
  await expect(page.locator("#team option")).toHaveCount(6);
  await page.locator("#sport").selectOption("running");
  const running = leaderboard({ metric: "streak", period: "12w", sport: "running" });
  await expect(page.locator("#board-rows tr")).toHaveCount(running.rows.length);
  expectLeaderboard(await boardRows(page), running);
  for (const row of await boardRows(page)) expect(row.sport).toBe("Running");
  const team = queryOne("SELECT id, name FROM teams WHERE sport = 'running' LIMIT 1");
  await page.locator("#sport").selectOption("");
  await page.locator("#team").selectOption(String(team.id));
  const filtered = leaderboard({ metric: "streak", period: "12w", teamId: Number(team.id) });
  await expect(page.locator("#board-rows tr")).toHaveCount(filtered.rows.length);
  expectLeaderboard(await boardRows(page), filtered);
  for (const row of await boardRows(page)) expect(row.team).toBe(team.name);
});

test("leaderboard period switch and empty filter", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const empty = emptyLeaderboardFilter();
  expect(empty).toBeTruthy();
  await page.goto("/leaderboard");
  await expect(page.locator("#team option")).toHaveCount(6);
  await page.locator("#period").selectOption("month");
  const month = leaderboard({ metric: "streak", period: "month" });
  await expect(page.locator("#period-help")).toContainText(longDate(month.periodStart));
  expectLeaderboard(await boardRows(page), month);
  await page.locator("#sport").selectOption(empty.sport);
  await page.locator("#team").selectOption(String(empty.teamId));
  await expect(page.locator("#board-empty")).toBeVisible();
  await expect(page.locator("#board-empty")).toContainText("No athletes match");
  await shot(page, "leaderboard-empty-1440");
});
