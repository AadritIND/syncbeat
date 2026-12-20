import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const SQLITE_SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  username_lower TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  avatar TEXT NOT NULL DEFAULT '',
  token_hash TEXT NOT NULL UNIQUE,
  last_seen INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  stats_json TEXT NOT NULL DEFAULT '',
  stats_updated_at INTEGER NOT NULL DEFAULT 0,
  now_playing TEXT NOT NULL DEFAULT '',
  now_playing_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS friendships (
  user_id TEXT NOT NULL,
  friend_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, friend_id)
);

CREATE TABLE IF NOT EXISTS friend_requests (
  id TEXT PRIMARY KEY,
  from_id TEXT NOT NULL,
  to_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(from_id, to_id)
);

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS group_members (
  group_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (group_id, user_id)
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  scope_id TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'text',
  body TEXT NOT NULL DEFAULT '',
  track TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_scope ON messages (scope, scope_id, created_at);
`;

const POSTGRES_SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  username_lower TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  avatar TEXT NOT NULL DEFAULT '',
  token_hash TEXT NOT NULL UNIQUE,
  last_seen BIGINT NOT NULL,
  created_at BIGINT NOT NULL,
  stats_json TEXT NOT NULL DEFAULT '',
  stats_updated_at BIGINT NOT NULL DEFAULT 0,
  now_playing TEXT NOT NULL DEFAULT '',
  now_playing_at BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS friendships (
  user_id TEXT NOT NULL,
  friend_id TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, friend_id)
);

CREATE TABLE IF NOT EXISTS friend_requests (
  id TEXT PRIMARY KEY,
  from_id TEXT NOT NULL,
  to_id TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  UNIQUE(from_id, to_id)
);

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS group_members (
  group_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  joined_at BIGINT NOT NULL,
  PRIMARY KEY (group_id, user_id)
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  scope_id TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'text',
  body TEXT NOT NULL DEFAULT '',
  track TEXT NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_scope ON messages (scope, scope_id, created_at);
`;

async function openSqlite() {
  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import('node:sqlite'));
  } catch {
    throw new Error('Local storage needs Node.js 22.5 or newer (node:sqlite). Use Node 24, or set DATABASE_URL to a Postgres database.');
  }
  const dataDir = process.env.FRIENDS_DATA_DIR || path.join(here, '..', 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const file = process.env.FRIENDS_DB_FILE || path.join(dataDir, 'friends.sqlite');
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA journal_mode = WAL;');
  raw.exec(SQLITE_SCHEMA);

  return {
    kind: 'sqlite',
    async exec(sql) {
      raw.exec(sql);
    },
    async get(sql, params = []) {
      return raw.prepare(sql).get(...params) || null;
    },
    async all(sql, params = []) {
      return raw.prepare(sql).all(...params);
    },
    async run(sql, params = []) {
      const result = raw.prepare(sql).run(...params);
      return { changes: Number(result.changes) || 0 };
    },
  };
}

async function openPostgres() {
  const { default: pg } = await import('pg');
  const connectionString = process.env.DATABASE_URL;
  const needsSsl = !/localhost|127\.0\.0\.1/.test(connectionString);
  const pool = new pg.Pool({
    connectionString,
    ssl: needsSsl && process.env.PGSSL !== 'disable' ? { rejectUnauthorized: false } : false,
    max: 5,
  });

  function convert(sql) {
    let index = 0;
    return sql.replace(/\?/g, () => `$${++index}`);
  }

  const db = {
    kind: 'postgres',
    async exec(sql) {
      await pool.query(sql);
    },
    async get(sql, params = []) {
      const result = await pool.query(convert(sql), params);
      return result.rows[0] || null;
    },
    async all(sql, params = []) {
      const result = await pool.query(convert(sql), params);
      return result.rows;
    },
    async run(sql, params = []) {
      const result = await pool.query(convert(sql), params);
      return { changes: Number(result.rowCount) || 0 };
    },
  };

  await db.exec(POSTGRES_SCHEMA);
  return db;
}

export async function openDatabase() {
  if (process.env.DATABASE_URL) return openPostgres();
  return openSqlite();
}
