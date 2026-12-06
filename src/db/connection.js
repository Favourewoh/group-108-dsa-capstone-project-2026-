import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');
const DEFAULT_DB_PATH = path.resolve(__dirname, '../../data/ticketing.db');

function ensureColumn(db, table, column, ddl) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((col) => col.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl};`);
  }
}

export function openDatabase(dbPath = process.env.DATABASE_PATH || DEFAULT_DB_PATH) {
  const resolvedPath = dbPath === ':memory:' ? ':memory:' : path.resolve(dbPath);

  if (resolvedPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const db = new DatabaseSync(resolvedPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');

  const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf8');
  db.exec(schemaSql);

  ensureColumn(db, 'users', 'password_hash', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'bookings', 'expired_at', 'TEXT');
  ensureColumn(db, 'bookings', 'refunded_at', 'TEXT');
  ensureColumn(db, 'bookings', 'refund_cents', 'INTEGER');
  ensureColumn(db, 'events', 'starts_at', 'TEXT');
  // Backfill starts_at for older DB rows.
  db.exec(`UPDATE events SET starts_at = date WHERE starts_at IS NULL OR trim(starts_at) = '';`);

  // Ensure waitlist table/indexes exist for older DBs (schema.sql already includes them).
  db.exec(`
CREATE TABLE IF NOT EXISTS waitlist_entries (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  tier_id TEXT NOT NULL REFERENCES ticket_tiers(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('waiting', 'offered', 'accepted', 'expired', 'cancelled')),
  created_at TEXT NOT NULL,
  offered_at TEXT,
  expires_at TEXT,
  accepted_at TEXT,
  booking_id TEXT REFERENCES bookings(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_bookings_status_created_at ON bookings(status, created_at);
CREATE INDEX IF NOT EXISTS idx_waitlist_tier_status_created ON waitlist_entries(tier_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_waitlist_user_tier_status ON waitlist_entries(user_id, tier_id, status);
`);

  return db;
}
