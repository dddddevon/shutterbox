/**
 * Database: SQLite through Node's built-in node:sqlite module (no native add-ons to install).
 * Every query in the app uses prepared statements with bound parameters: user input is never
 * concatenated into SQL, which rules out SQL injection.
 *
 * For one server this is plenty (SQLite handles thousands of writes per second). To scale out
 * to several servers, move to PostgreSQL: the schema below maps 1:1.
 */
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { env } from "../env.js";

const SCHEMA = /* sql */ `
CREATE TABLE IF NOT EXISTS users (
  id                TEXT PRIMARY KEY,
  email             TEXT,
  email_lower       TEXT UNIQUE,          -- only set for password accounts (login lookup)
  password_hash     TEXT,
  handle            TEXT NOT NULL UNIQUE,
  profile_json      TEXT NOT NULL,        -- non-sensitive profile fields
  sensitive_enc     TEXT,                 -- encrypted: conditions, anthropometry, birth year...
  totp_secret_enc   TEXT,
  totp_pending_enc  TEXT,
  totp_last_counter INTEGER,
  recovery_json     TEXT NOT NULL DEFAULT '[]', -- SHA-256 hashes of unused recovery codes
  data_version      INTEGER NOT NULL DEFAULT 0, -- bumps on every log change (twin cache key)
  failed_logins     INTEGER NOT NULL DEFAULT 0,
  locked_until      INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS identities (
  provider   TEXT NOT NULL,
  subject    TEXT NOT NULL,                 -- the provider's stable user id ("sub")
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email      TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (provider, subject)
);
CREATE INDEX IF NOT EXISTS identities_user ON identities(user_id);

CREATE TABLE IF NOT EXISTS sessions (
  id            TEXT PRIMARY KEY,           -- public id (safe to show in the UI)
  token_hash    TEXT NOT NULL UNIQUE,       -- SHA-256 of the cookie secret; the secret is never stored
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mfa_ok        INTEGER NOT NULL DEFAULT 0,
  step_up_until INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL,
  last_seen_at  INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  user_agent    TEXT,
  ip_prefix     TEXT
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS oidc_tx (
  state_hash    TEXT PRIMARY KEY,
  provider      TEXT NOT NULL,
  nonce         TEXT NOT NULL,
  code_verifier TEXT NOT NULL,
  next_path     TEXT NOT NULL,
  browser_hash  TEXT NOT NULL,              -- binds the login to the browser that started it
  link_user_id  TEXT,                       -- set when a signed-in user links a new provider
  created_at    INTEGER NOT NULL
);

-- All health logs share one table. The payload is encrypted; only the date is plain (for ranges).
CREATE TABLE IF NOT EXISTS logs (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('workout','meal','sleep','wellness','bodyweight','injury')),
  date       TEXT NOT NULL,
  data_enc   TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS logs_user_kind_date ON logs(user_id, kind, date);
CREATE UNIQUE INDEX IF NOT EXISTS logs_one_per_day ON logs(user_id, kind, date)
  WHERE kind IN ('sleep','wellness','bodyweight');

CREATE TABLE IF NOT EXISTS form_analyses (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date        TEXT NOT NULL,
  lift        TEXT NOT NULL,
  data_enc    TEXT NOT NULL,
  narrative_enc TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS form_user ON form_analyses(user_id, created_at);

CREATE TABLE IF NOT EXISTS media (
  id         TEXT PRIMARY KEY,
  owner_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('image','video')),
  mime       TEXT NOT NULL,
  bytes      INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS media_owner ON media(owner_id);

CREATE TABLE IF NOT EXISTS posts (
  id         TEXT PRIMARY KEY,
  author_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  caption    TEXT NOT NULL,
  media_id   TEXT REFERENCES media(id) ON DELETE SET NULL,
  chart_json TEXT,
  pr_json    TEXT,
  visibility TEXT NOT NULL CHECK (visibility IN ('private','followers','public')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS posts_author ON posts(author_id, created_at);
CREATE INDEX IF NOT EXISTS posts_created ON posts(created_at);

CREATE TABLE IF NOT EXISTS likes (
  post_id    TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE IF NOT EXISTS comments (
  id         TEXT PRIMARY KEY,
  post_id    TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  author_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS comments_post ON comments(post_id, created_at);

CREATE TABLE IF NOT EXISTS follows (
  follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status      TEXT NOT NULL CHECK (status IN ('pending','accepted')),
  created_at  TEXT NOT NULL,
  PRIMARY KEY (follower_id, followee_id)
);
CREATE INDEX IF NOT EXISTS follows_followee ON follows(followee_id, status);

CREATE TABLE IF NOT EXISTS twin_params (
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lift         TEXT NOT NULL,
  data_version INTEGER NOT NULL,
  params_json  TEXT NOT NULL,
  PRIMARY KEY (user_id, lift)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id   TEXT,
  event     TEXT NOT NULL,
  ip_prefix TEXT,
  at        TEXT NOT NULL,
  detail    TEXT
);
CREATE INDEX IF NOT EXISTS audit_user ON audit_log(user_id, at);

CREATE TABLE IF NOT EXISTS ai_usage (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day     TEXT NOT NULL,
  count   INTEGER NOT NULL,
  PRIMARY KEY (user_id, day)
);
`;

export function openDb(file = path.join(env.DATA_DIR, env.NODE_ENV === "test" ? ":memory:" : "twinlift.db")): DatabaseSync {
  const db = new DatabaseSync(file.endsWith(":memory:") ? ":memory:" : file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;");
  db.exec(SCHEMA);
  return db;
}

export const db = openDb();

/** Run several statements atomically. */
export function tx<T>(fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export const nowIso = () => new Date().toISOString();
