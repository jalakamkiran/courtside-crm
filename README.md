# Courtside CRM

Courtside is a local CRM for an independent sports coach. The usual CRM words map like this:

| CRM term | Courtside |
| --- | --- |
| Contacts | Athletes |
| Companies | Teams / clubs |
| Deals / pipeline | Training plans in stages: Prospect, Trial, Active, Paused, Completed |
| Activities | Sessions and coach notes |

The roster, sessions, notes, and plans are synthetic. Names are fictional, phones use the 555-01 exchange, and emails use example.com. The footer says so too.

## Screenshots

Laptop width is 1440px. Phone width is 390px.

### Dashboard

![Dashboard at 1440px, with KPIs, weekly sessions, attendance, plans by stage, and training load](docs/screenshots/dashboard-1440.png)

### Athletes

![Athlete roster at 1440px, with search, filters, and the contact table](docs/screenshots/athletes-1440.png)

### Athlete detail

![Athlete detail at 1440px, with profile, current plan, weekly charts, and sessions](docs/screenshots/athlete-detail-1440.png)

### Plans

![Plans kanban at 1440px, one column for each stage](docs/screenshots/plans-1440.png)

### Leaderboard

![Leaderboard at 1440px, ranked by attendance streak](docs/screenshots/leaderboard-1440.png)

### Mobile

![Dashboard at 390px](docs/screenshots/dashboard-390.png)

![Athlete roster at 390px, with each athlete stacked as a card](docs/screenshots/athletes-390.png)

![Plans at 390px, with stages stacked instead of side by side](docs/screenshots/plans-390.png)

## Requirements

Node.js 22.13 or newer. The app uses the built-in SQLite module, so there is no database server and no runtime dependency to install for the CRM itself.

## Run

From this directory:

```bash
npm install
npm start
```

That creates `data/courtside.db` if needed, loads the synthetic roster when the database is empty, and serves the app at http://localhost:3000.

Stop it with Ctrl+C in that terminal. If it is running in the background:

```bash
kill $(lsof -t -i:3000)
```

Start it again with `npm start` from this directory.

Optional environment variables:

- `PORT` — HTTP port. Default `3000`.
- `DB_PATH` — SQLite file. Default `data/courtside.db`.
- `SEED=0` — start without inserting the roster into an empty database.

## Reseed

```bash
npm run seed
```

The seed wipes athletes, teams, plans, sessions, and notes, then inserts the same synthetic set. Running it twice leaves the same counts: 5 teams, 40 athletes, 40 plans, 300 sessions, and 60 notes. Dates are UTC calendar dates relative to the day you seed.

## Tests

API, validation, seed, stage changes, charts, and the leaderboard:

```bash
npm test
```

Browser tests use Playwright. After the suite is in the repo:

```bash
npm install
npx playwright install chromium
npm run test:e2e
```

`npm run test:e2e` runs `playwright test`. Put the specs in `e2e/` and point `playwright.config.js` at the app started with `npm start` (reseed first with `npm run seed`).

## Pages

- `/` — dashboard: active athletes, sessions this week, attendance rate, athletes not seen in 4+ weeks, charts, top 5 streaks, recent activity
- `/athletes` — searchable roster. Filters: `q`, `sport`, `teamId`, `status`, `notSeen=1`
- `/athletes/:id` — profile, current plan, weekly charts, sessions, notes
- `/plans` — kanban. Drag a card, or change the Stage menu on the card
- `/leaderboard` — streak, sessions, load, and most improved, with sport, team, and period filters

Forms for athletes, sessions, and notes show the API's field errors under the fields. Empty lists and charts say so in the page.

## API

JSON in and out. Camel case. Lists are wrapped (`{ "athletes": [] }`). One record is the object itself. `DELETE` returns 204. Validation errors are 400:

```json
{ "error": "Validation failed", "fields": { "intensity": "Intensity must be a whole number from 1 to 10" } }
```

Unknown resources are 404. Duplicate email or team name is 409.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/health` | `{ "ok": true }` |
| GET | `/api/meta` | Sports, stages, metrics, periods, and today's UTC date |
| GET | `/api/dashboard` | KPIs, recent activity, top 5 streaks |
| GET | `/api/teams` | |
| POST | `/api/teams` | `{ name, sport? }` sport is a sport, `multi`, or null |
| GET | `/api/teams/:id` | |
| PATCH | `/api/teams/:id` | |
| DELETE | `/api/teams/:id` | Athletes on that team keep their rows and lose the team |
| GET | `/api/athletes?q=&sport=&teamId=&status=&notSeen=1` | `team` is accepted as an alias of `teamId` |
| POST | `/api/athletes` | Also creates a Prospect plan |
| GET | `/api/athletes/:id` | |
| PATCH | `/api/athletes/:id` | |
| DELETE | `/api/athletes/:id` | Deletes their plans, sessions, and notes |
| GET | `/api/plans?athleteId=&stage=` | |
| POST | `/api/plans` | Stage defaults to Prospect |
| GET | `/api/plans/:id` | |
| PATCH | `/api/plans/:id` | |
| DELETE | `/api/plans/:id` | |
| POST | `/api/plans/:id/stage` | `{ "stage": "Active" }` |
| GET | `/api/sessions?athleteId=&sport=&from=&to=` | |
| POST | `/api/sessions` | |
| GET | `/api/sessions/:id` | |
| PATCH | `/api/sessions/:id` | |
| DELETE | `/api/sessions/:id` | Linked notes keep the note and clear the session |
| GET | `/api/notes?athleteId=` | |
| POST | `/api/notes` | |
| GET | `/api/notes/:id` | |
| PATCH | `/api/notes/:id` | |
| DELETE | `/api/notes/:id` | |
| GET | `/api/charts/weekly-sessions` | 12 week buckets |
| GET | `/api/charts/attendance-trend` | Rate per week, plus overall attended and total |
| GET | `/api/charts/plans-by-stage` | All five stages |
| GET | `/api/charts/load-by-sport` | Stacked attended load |
| GET | `/api/charts/active-days` | Monday–Sunday |
| GET | `/api/charts/athletes/:id/weekly` | That athlete's load and attendance |
| GET | `/api/leaderboard?metric=&sport=&team=&period=` | Also `teamId`. Alias: `GET /leaderboard` with any of those query keys |

`metric` is `streak` (default), `sessions`, `load`, or `improved`. `period` is `month` or `12w`. If `period` is omitted, streak uses `12w` and the other metrics use `month`.

Opening `/leaderboard` in a browser with no query string returns the HTML page. Adding `metric`, `sport`, `team`, `teamId`, `period`, or `format=json` returns the JSON API.

### Validation

- Name is required, at most 80 characters. Title at most 120. Goal at most 500. Note at most 2000.
- Email is required and must look like `name@example.com`.
- Phone is optional. If set, 3–20 characters using digits, spaces, and `+ - ( )`.
- Sport is `badminton`, `swimming`, `running`, or `strength`. Team sport may also be `multi`.
- Status is `active` or `inactive`.
- Session date is `YYYY-MM-DD` and cannot be in the future. Duration is a whole number from 1 to 300. Intensity is a whole number from 1 to 10. Attended is true or false.
- Stage is `Prospect`, `Trial`, `Active`, `Paused`, or `Completed`. Lower case is accepted and stored in that canonical form.
- A note's session, when set, must belong to the same athlete.

## How the numbers are calculated

All of these are UTC. Week starts are Mondays:

```sql
date(session_date, '-' || ((cast(strftime('%w', session_date) as integer) + 6) % 7) || ' days')
```

`today` is the UTC date. The last 12 weeks run from the Monday of the current week, back 11 more Mondays, through today.

- **Active athletes:** `athletes.status = 'active'`.
- **Sessions this week:** session rows with `session_date` from this Monday through today. Last week is the previous Monday through Sunday. This counts logged sessions, including ones marked missed.
- **Attendance rate:** attended sessions divided by all sessions, over the seeded window, one decimal percent. The attendance chart is that rate per week. Overall rate is attended / total, not the average of the weekly rates.
- **Not seen in 4+ weeks:** no attended session on or after today minus 28 days.
- **Training load:** `duration_min * intensity` for sessions with `attended = 1`. Missed sessions add 0. The load chart stacks that by the session's sport.
- **Plans per stage:** count of plan rows. The seed has 8 in each stage.
- **Most active days:** count of session rows by weekday.
- **Streak:** consecutive weeks with at least one attended session, walking backward. The anchor is the Monday of the period end. If that week has no attended session and the period ends today, start at the previous week instead, so an unfinished week does not wipe a streak. Earlier weeks count only while each previous week also has an attended session inside the period.
- **Sessions leaderboard:** count of attended sessions in the period. Change is that count minus the previous period.
- **Load leaderboard:** attended load in the period. Change is versus the previous period.
- **Most improved:** same load numbers, ranked by the change (this period minus the previous one) rather than by the load itself. The value column is still this period's load.
- **Previous period:** the previous calendar month, or the 12 weeks before the current 12-week window.
- **Rank:** unique, highest value first (or highest change for most improved). Ties break by name A–Z, then id. Ranks 1–3 are highlighted.

Creating an athlete also creates a Prospect plan titled like "Running intro plan", so they show up on the board. Deleting an athlete removes that plan.
