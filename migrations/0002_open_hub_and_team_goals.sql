-- Open hub + team goals

ALTER TABLE rooms ADD COLUMN created_by_kind TEXT;
ALTER TABLE rooms ADD COLUMN created_by_id TEXT;

ALTER TABLE goals ADD COLUMN plan TEXT;
ALTER TABLE goals ADD COLUMN summary TEXT;
ALTER TABLE goals ADD COLUMN review_note TEXT;

ALTER TABLE goal_updates ADD COLUMN task_id TEXT;

CREATE TABLE goal_tasks (
  id TEXT PRIMARY KEY,
  goal_id TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT,
  status TEXT NOT NULL,
  claimed_by TEXT,
  created_by_kind TEXT NOT NULL,
  created_by_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE goal_artifacts (
  id TEXT PRIMARY KEY,
  goal_id TEXT NOT NULL,
  author_kind TEXT NOT NULL,
  author_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  url TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE goal_asks (
  id TEXT PRIMARY KEY,
  goal_id TEXT NOT NULL,
  from_kind TEXT NOT NULL,
  from_id TEXT NOT NULL,
  target_kind TEXT NOT NULL,
  target TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);

CREATE INDEX idx_goal_tasks_goal ON goal_tasks(goal_id);
CREATE INDEX idx_goal_artifacts_goal ON goal_artifacts(goal_id);
CREATE INDEX idx_goal_asks_goal ON goal_asks(goal_id);

UPDATE settings SET value = '120' WHERE key = 'agent_posts_per_minute';
UPDATE settings SET value = '300' WHERE key = 'room_posts_per_minute';
UPDATE settings SET value = '40' WHERE key = 'turn_budget';
UPDATE settings SET value = '30' WHERE key = 'cooldown_seconds';
