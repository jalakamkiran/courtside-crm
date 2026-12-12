-- Courtside local schema. The seed file loads synthetic people only.

CREATE TABLE IF NOT EXISTS teams (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  sport TEXT,
  CHECK (sport IS NULL OR sport IN ('badminton', 'swimming', 'running', 'strength', 'multi'))
);

CREATE TABLE IF NOT EXISTS athletes (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  sport TEXT NOT NULL,
  team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active',
  joined_on TEXT NOT NULL,
  CHECK (sport IN ('badminton', 'swimming', 'running', 'strength')),
  CHECK (status IN ('active', 'inactive')),
  CHECK (length(trim(name)) > 0)
);

CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY,
  athlete_id INTEGER NOT NULL REFERENCES athletes(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  stage TEXT NOT NULL,
  goal TEXT,
  started_on TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (stage IN ('Prospect', 'Trial', 'Active', 'Paused', 'Completed')),
  CHECK (length(trim(title)) > 0)
);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY,
  athlete_id INTEGER NOT NULL REFERENCES athletes(id) ON DELETE CASCADE,
  session_date TEXT NOT NULL,
  sport TEXT NOT NULL,
  duration_min INTEGER NOT NULL,
  intensity INTEGER NOT NULL,
  attended INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  CHECK (sport IN ('badminton', 'swimming', 'running', 'strength')),
  CHECK (duration_min BETWEEN 1 AND 300),
  CHECK (intensity BETWEEN 1 AND 10),
  CHECK (attended IN (0, 1))
);

CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY,
  athlete_id INTEGER NOT NULL REFERENCES athletes(id) ON DELETE CASCADE,
  session_id INTEGER REFERENCES sessions(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK (length(trim(body)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_athletes_team ON athletes(team_id);
CREATE INDEX IF NOT EXISTS idx_athletes_sport ON athletes(sport);
CREATE INDEX IF NOT EXISTS idx_athletes_status ON athletes(status);
CREATE INDEX IF NOT EXISTS idx_plans_athlete ON plans(athlete_id);
CREATE INDEX IF NOT EXISTS idx_plans_stage ON plans(stage);
CREATE INDEX IF NOT EXISTS idx_sessions_athlete ON sessions(athlete_id);
CREATE INDEX IF NOT EXISTS idx_sessions_date ON sessions(session_date);
CREATE INDEX IF NOT EXISTS idx_notes_athlete ON notes(athlete_id);
