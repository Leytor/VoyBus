// Migración aditiva; no modifica schema.sql ni las tablas de Martín.
function upgrade(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS account_profiles (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    alias TEXT COLLATE NOCASE UNIQUE, avatar TEXT, privacy_accepted_at TEXT,
    language TEXT NOT NULL DEFAULT 'es', theme TEXT NOT NULL DEFAULT 'system',
    notification_types TEXT NOT NULL DEFAULT '{"trip":true,"incidents":true,"favorites":true}',
    share_activity INTEGER NOT NULL DEFAULT 0 CHECK(share_activity IN(0,1)),
    totp_secret TEXT, totp_pending TEXT, totp_enabled INTEGER NOT NULL DEFAULT 0,
    totp_last_step INTEGER NOT NULL DEFAULT -1
  );
  CREATE TABLE IF NOT EXISTS account_tokens (
    token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL, value TEXT, expires_at TEXT NOT NULL, used_at TEXT, attempts INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_account_tokens_user ON account_tokens(user_id,purpose);
  CREATE TABLE IF NOT EXISTS account_email_codes (
    token_hash TEXT PRIMARY KEY REFERENCES account_tokens(token_hash) ON DELETE CASCADE,
    code_hash TEXT NOT NULL, expires_at TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5)
  );
  CREATE TABLE IF NOT EXISTS account_attempts (key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, until_ms INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS favorite_lines (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    line_id INTEGER NOT NULL REFERENCES lines(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    PRIMARY KEY(user_id,line_id)
  );`);
}
module.exports={upgrade};
