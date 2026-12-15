export const TRACE_LEDGER_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS observability_traces (
  trace_key      TEXT PRIMARY KEY,
  title          TEXT,
  repo_slug      TEXT,
  worktree_path  TEXT,
  branch         TEXT,
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS observability_pr_links (
  pr_key           TEXT PRIMARY KEY,
  trace_key        TEXT NOT NULL,
  pr_number        INTEGER NOT NULL,
  provider         TEXT NOT NULL,
  repo_slug        TEXT,
  url              TEXT,
  title            TEXT,
  head_branch      TEXT,
  head_sha         TEXT,
  merge_commit_sha TEXT,
  state            TEXT,
  updated_at       INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_obs_pr_trace ON observability_pr_links(trace_key);
CREATE INDEX IF NOT EXISTS idx_obs_pr_number ON observability_pr_links(pr_number);
CREATE INDEX IF NOT EXISTS idx_obs_pr_head_sha ON observability_pr_links(head_sha);
CREATE INDEX IF NOT EXISTS idx_obs_pr_merge_sha ON observability_pr_links(merge_commit_sha);

CREATE TABLE IF NOT EXISTS observability_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  trace_key   TEXT NOT NULL,
  pr_key      TEXT,
  run_id      TEXT,
  task_id     TEXT,
  session_id  TEXT,
  agent       TEXT,
  model       TEXT,
  kind        TEXT NOT NULL,
  at          INTEGER NOT NULL,
  summary     TEXT NOT NULL,
  payload     TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_obs_events_trace_at ON observability_events(trace_key, at ASC, id ASC);
CREATE INDEX IF NOT EXISTS idx_obs_events_pr ON observability_events(pr_key, at ASC);
CREATE INDEX IF NOT EXISTS idx_obs_events_run ON observability_events(run_id, at ASC);
CREATE INDEX IF NOT EXISTS idx_obs_events_session ON observability_events(session_id);
CREATE INDEX IF NOT EXISTS idx_obs_events_kind_at ON observability_events(kind, at DESC);
`
