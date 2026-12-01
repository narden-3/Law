import Database from 'better-sqlite3'
import 'dotenv/config'

export const db = new Database(process.env.DB_FILE || './kanon.db')
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

db.exec(`
CREATE TABLE IF NOT EXISTS offices (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','pending')),
  plan TEXT NOT NULL DEFAULT 'basic', commission_rate REAL NOT NULL DEFAULT 10,
  subscription_until TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, office_id INTEGER REFERENCES offices(id) ON DELETE CASCADE,
  name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','owner','lawyer','agent')),
  phone TEXT, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS lawyer_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  office_id INTEGER NOT NULL REFERENCES offices(id) ON DELETE CASCADE,
  specialty TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', bio TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '', price_office INTEGER NOT NULL DEFAULT 0, price_online INTEGER NOT NULL DEFAULT 0,
  is_public INTEGER NOT NULL DEFAULT 1, slot_minutes INTEGER NOT NULL DEFAULT 30
);
CREATE TABLE IF NOT EXISTS availability (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6), start TEXT NOT NULL, "end" TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY, office_id INTEGER NOT NULL REFERENCES offices(id) ON DELETE CASCADE,
  name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS cases (
  id INTEGER PRIMARY KEY, office_id INTEGER NOT NULL REFERENCES offices(id) ON DELETE CASCADE,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE, lawyer_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT NOT NULL, case_number TEXT NOT NULL DEFAULT '', court TEXT NOT NULL DEFAULT '', type TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','pending','won','lost','closed')),
  fee_total INTEGER NOT NULL DEFAULT 0, next_step TEXT NOT NULL DEFAULT '', next_step_date TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS case_events (
  id INTEGER PRIMARY KEY, office_id INTEGER NOT NULL REFERENCES offices(id) ON DELETE CASCADE,
  case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE, kind TEXT NOT NULL DEFAULT 'update',
  body TEXT NOT NULL, event_date TEXT NOT NULL, created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY, office_id INTEGER NOT NULL REFERENCES offices(id) ON DELETE CASCADE,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE, case_id INTEGER REFERENCES cases(id) ON DELETE SET NULL,
  kind TEXT NOT NULL DEFAULT 'other' CHECK (kind IN ('poa','contract','case_paper','other')),
  title TEXT NOT NULL, stored_name TEXT NOT NULL, original_name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL,
  uploaded_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY, office_id INTEGER NOT NULL REFERENCES offices(id) ON DELETE CASCADE,
  client_id INTEGER REFERENCES clients(id) ON DELETE CASCADE, case_id INTEGER REFERENCES cases(id) ON DELETE CASCADE,
  author_id INTEGER NOT NULL REFERENCES users(id), body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, office_id INTEGER NOT NULL REFERENCES offices(id) ON DELETE CASCADE,
  lawyer_id INTEGER NOT NULL REFERENCES users(id), client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
  client_name TEXT NOT NULL, client_phone TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('office','online')),
  starts_at TEXT NOT NULL, duration INTEGER NOT NULL DEFAULT 30,
  status TEXT NOT NULL DEFAULT 'pending_payment' CHECK (status IN ('pending_payment','confirmed','completed','cancelled','no_show')),
  price INTEGER NOT NULL DEFAULT 0, zoom_url TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'web',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_slot ON appointments(lawyer_id, starts_at) WHERE status <> 'cancelled';
CREATE INDEX IF NOT EXISTS ix_appt_office ON appointments(office_id, starts_at);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY, office_id INTEGER NOT NULL REFERENCES offices(id) ON DELETE CASCADE,
  client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL, case_id INTEGER REFERENCES cases(id) ON DELETE SET NULL,
  appointment_id INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('consultation','case_fee','subscription')),
  amount INTEGER NOT NULL CHECK (amount > 0), commission INTEGER NOT NULL DEFAULT 0, method TEXT NOT NULL DEFAULT 'cash',
  status TEXT NOT NULL DEFAULT 'paid' CHECK (status IN ('pending','paid','refunded')), created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY, office_id INTEGER NOT NULL REFERENCES offices(id) ON DELETE CASCADE,
  lawyer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, appointment_id INTEGER NOT NULL UNIQUE REFERENCES appointments(id) ON DELETE CASCADE,
  author TEXT NOT NULL, rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5), comment TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS complaints (
  id INTEGER PRIMARY KEY, office_id INTEGER REFERENCES offices(id) ON DELETE SET NULL, lawyer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL, phone TEXT NOT NULL, body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_review','resolved')), resolution TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`)

/** Egypt local time as "YYYY-MM-DDTHH:MM:SS" (all appointment times are stored as local wall-clock strings). */
export const nowLocal = () => new Date().toLocaleString('sv-SE', { timeZone: 'Africa/Cairo' }).replace(' ', 'T')

/** Release slots held by unpaid web bookings after 15 minutes. */
export const expirePending = () =>
  db.prepare(`UPDATE appointments SET status='cancelled' WHERE status='pending_payment' AND created_at < datetime('now','-15 minutes')`).run()

export function slotsFor(lawyerId, date) {
  expirePending()
  const wd = new Date(date + 'T00:00:00Z').getUTCDay()
  const prof = db.prepare('SELECT slot_minutes FROM lawyer_profiles WHERE user_id=?').get(lawyerId)
  if (!prof) return []
  const taken = new Set(db.prepare(`SELECT starts_at FROM appointments WHERE lawyer_id=? AND starts_at LIKE ? AND status<>'cancelled'`).all(lawyerId, date + '%').map(r => r.starts_at))
  const now = nowLocal(), out = []
  for (const w of db.prepare('SELECT start, "end" AS e FROM availability WHERE user_id=? AND weekday=? ORDER BY start').all(lawyerId, wd)) {
    const toMin = t => +t.slice(0, 2) * 60 + +t.slice(3, 5)
    for (let m = toMin(w.start); m + prof.slot_minutes <= toMin(w.e); m += prof.slot_minutes) {
      const s = `${date}T${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`
      if (s > now && !taken.has(s)) out.push(s)
    }
  }
  return out
}
