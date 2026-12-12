# Status

## Built

- SQLite schema and migration `schema_migrations` version 1. One local file, no database server.
- Idempotent seed: 5 teams, 40 athletes, 40 plans (8 in each stage), 300 sessions over the last 12 weeks, 60 notes. Running it twice keeps those counts.
- HTTP API for athletes, teams, plans, sessions, and notes, including search, filters, and `POST /api/plans/:id/stage`.
- Chart and leaderboard endpoints computed in SQL. The browser only draws them.
- Pages: dashboard, athletes, athlete detail, plans kanban, leaderboard. Plain HTML, one CSS file, vanilla modules, inline SVG charts.
- API tests in `test/api.test.js` (`npm test`).
- Playwright tests in `e2e/` (`npm run test:e2e`): pages at 1440px and 390px, forms, API, charts, leaderboard, and the seed.

## Verified

- `npm test` — 10 tests, 0 failures.
- `npm run test:e2e` — 56 tests, 0 failures.
- The separate test pass re-ran that suite and looked at every page at 1440px and 390px. Visual defects: none.

## Not done

Nothing required was skipped or left half-built.

## Decisions

- Dates and "today" are UTC, so the API and SQLite agree on this machine.
- Active athletes are people with status `active` (36 in the seed). "Not seen in 4+ weeks" is everyone with no attended session in the last 28 days (5 in the seed), including inactive athletes.
- The sessions-this-week KPI counts every logged row. The sessions leaderboard counts attended rows only. Load ignores missed sessions. The session list shows 0 load when a session was missed.
- A session date cannot be in the future. The message is "Date cannot be in the future".
- Email must be a normal address such as `name@example.com`. The seed only uses example.com. The form does not reject other domains.
- Adding an athlete also creates a Prospect plan. Joined date defaults to today and is not a field on the form.
- Team create, edit, and delete are API-only. The athlete form picks an existing team. Plan create and delete are API-only. The board changes stage by drag or by the Stage menu.
- Chrome uses one green accent. The load chart uses four colours so the sports in a stack can be told apart.
- Omitted leaderboard metric defaults to streak. Omitted period is the last 12 weeks for streak and the current month for sessions, load, and most improved.
- `GET /leaderboard` without a query string is the page. With `metric`, `sport`, `team`, `teamId`, `period`, or `format=json` it is the JSON API. `/api/leaderboard` is always JSON.
- Ranks are unique. Ties break by name, then id.
- On a phone, tables become stacked rows and the plans board stacks one stage under the next, so nothing is sliced off the edge.

## Test agent

Final run: `npm run test:e2e` exit 0. 56 passed, 0 failed. Visual defects: none.

| Feature | Result |
| --- | --- |
| Synthetic footer, `@example.com` emails, `555-01` phones | Pass |
| Seed counts and idempotent reseed | Pass |
| CRM wording (athletes, teams, plan stages, sessions, notes) | Pass |
| API CRUD, search, filters, stage change, 4xx errors | Pass |
| Chart and leaderboard JSON against SQL | Pass |
| Plain HTML, one CSS file, vanilla JS, no React or CDN | Pass |
| Dashboard KPIs, charts, top 5, activity feed | Pass |
| Attendance and weekly attendance labels keep one decimal | Pass |
| Athletes list, search, and filters | Pass |
| Athlete detail: profile, plan, sessions, notes, charts | Pass |
| Athletes and athlete detail at 390px, no page scroll, fields readable | Pass |
| Plans kanban at 1440px, and stacked stages at 390px | Pass |
| Leaderboard metrics, sport, team, period, top 3, dashboard top 5 | Pass |
| Create, edit, and delete forms with inline validation | Pass |
| Empty search, empty charts, empty session and note lists | Pass |
| Loading, hover, focus, KPI row stays put | Pass |
| Laptop header hides the menu button while the sidebar is open | Pass |
| Missed session load in the session list is 0 | Pass |
