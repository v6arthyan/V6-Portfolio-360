-- Additive migration; existing employee and training records are untouched.
CREATE TABLE IF NOT EXISTS mint_clients (
 id TEXT PRIMARY KEY,
 payload TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 0,
 archived INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS mint_snapshots (
 id TEXT PRIMARY KEY,
 client_id TEXT NOT NULL REFERENCES mint_clients(id),
 as_of TEXT NOT NULL,
 payload TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(client_id, as_of, id)
);
CREATE INDEX IF NOT EXISTS mint_snapshots_client_date ON mint_snapshots(client_id,as_of DESC,created_at DESC);
