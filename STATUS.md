# Status

## Built

- SQLite schema and migration `schema_migrations` version 1. One local file, no database server.
- Idempotent seed: 5 teams, 40 athletes, 40 plans (8 in each stage), 300 sessions over the last 12 weeks, 60 notes. Running it twice keeps those counts.
- HTTP API for athletes, teams, plans, sessions, and notes, including search, filters, and `POST /api/plans/:id/stage`.
- Chart and leaderboard endpoints computed in SQL. The browser only draws them.
- Pages: dashboard, athletes, athlete detail, plans kanban, leaderboard. Plain HTML, one CSS file, vanilla modules, inline SVG charts.
- API tests in `test/api.test.js` (`npm test`): CRUD, validation, seed idempotency, stage changes, chart totals, and leaderboard order checked against an independent count.

## Verified

- `npm test` — 10 tests, 0 failures, covering the API, seed, charts, and leaderboard.
- Seed invariants in `src/seed.js` (counts, example.com emails, 555-01 phones, five athletes not seen in 28 days, streak athletes present in each of the last 8 weeks).
- Pages return 200 and the dashboard, roster, athlete, plans, and leaderboard render with seed data. Checked at 1440px, and the dashboard at 390px.

## Not done

- The Playwright end-to-end suite is not in the repo yet. `npm run test:e2e` is the command it should use once `e2e/` and Playwright are added. The separate test pass fills the table below.

## Decisions

- Dates and "today" are UTC, so the API and SQLite agree on this machine.
- Active athletes are people with status `active` (36 in the seed). "Not seen in 4+ weeks" is everyone with no attended session in the last 28 days (5 in the seed), including inactive athletes.
- The sessions-this-week KPI counts every logged row. The sessions leaderboard counts attended rows only. Load ignores missed sessions.
- A session date cannot be in the future. The message is "Date cannot be in the future".
- Email must be a normal address such as `name@example.com`. The seed only uses example.com. The form does not reject other domains.
- Adding an athlete also creates a Prospect plan. Joined date defaults to today and is not a field on the form.
- Team create, edit, and delete are API-only. The athlete form picks an existing team. Plan create and delete are API-only. The board changes stage by drag or by the Stage menu.
- Chrome uses one green accent. The load chart uses four colours so the sports in a stack can be told apart.
- Omitted leaderboard metric defaults to streak. Omitted period is the last 12 weeks for streak and the current month for sessions, load, and most improved.
- `GET /leaderboard` without a query string is the page. With `metric`, `sport`, `team`, `teamId`, `period`, or `format=json` it is the JSON API. `/api/leaderboard` is always JSON.
- Ranks are unique. Ties break by name, then id.

## Test agent

Not run yet.
