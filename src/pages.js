import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC_DIR = path.join(ROOT, "public");

const PAGES = {
  "/": { file: "dashboard", title: "Dashboard", crumb: "Dashboard", script: "/js/dashboard.js", nav: "dashboard" },
  "/athletes": { file: "athletes", title: "Athletes", crumb: "Athletes", script: "/js/athletes.js", nav: "athletes" },
  "/plans": { file: "plans", title: "Plans", crumb: "Plans", script: "/js/plans.js", nav: "plans" },
  "/leaderboard": { file: "leaderboard", title: "Leaderboard", crumb: "Leaderboard", script: "/js/leaderboard.js", nav: "leaderboard" },
};

function layout() {
  return fs.readFileSync(path.join(PUBLIC_DIR, "layout.html"), "utf8");
}

function fill(template, page, content) {
  const nav = { dashboard: "", athletes: "", plans: "", leaderboard: "" };
  const current = { dashboard: "", athletes: "", plans: "", leaderboard: "" };
  if (page.nav) {
    nav[page.nav] = " is-active";
    current[page.nav] = " aria-current=\"page\"";
  }
  return template
    .replaceAll("{{content}}", content)
    .replaceAll("{{title}}", page.title)
    .replaceAll("{{crumb}}", page.crumb)
    .replaceAll("{{script}}", page.script)
    .replaceAll("{{athleteId}}", page.athleteId || "")
    .replaceAll("{{navDashboard}}", nav.dashboard)
    .replaceAll("{{navAthletes}}", nav.athletes)
    .replaceAll("{{navPlans}}", nav.plans)
    .replaceAll("{{navLeaderboard}}", nav.leaderboard)
    .replaceAll("{{curDashboard}}", current.dashboard)
    .replaceAll("{{curAthletes}}", current.athletes)
    .replaceAll("{{curPlans}}", current.plans)
    .replaceAll("{{curLeaderboard}}", current.leaderboard);
}

export function renderPage(pathname) {
  let page = PAGES[pathname];
  const athlete = pathname.match(/^\/athletes\/(\d+)$/);
  if (!page && athlete) {
    page = {
      file: "athlete",
      title: "Athlete",
      crumb: "Athlete",
      script: "/js/athlete.js",
      nav: "athletes",
      athleteId: athlete[1],
    };
  }
  if (!page) return null;
  const content = fs.readFileSync(path.join(PUBLIC_DIR, "pages", `${page.file}.html`), "utf8");
  return fill(layout(), page, content);
}

export function renderNotFound() {
  const content = `<div class="stack"><div class="page-head"><div><h1>Page not found</h1><p class="lede">That page is not part of Courtside.</p></div></div><p><a href="/">Back to the dashboard</a></p></div>`;
  return fill(layout(), { title: "Not found", crumb: "Not found", script: "/js/boot.js", nav: "" }, content);
}
