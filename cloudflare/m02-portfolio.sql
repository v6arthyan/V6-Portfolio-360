-- Additive migration; retains all employee/session records and audit history.
CREATE TABLE IF NOT EXISTS portfolio_pilot (
  id INTEGER PRIMARY KEY CHECK(id=1),
  revision INTEGER NOT NULL,
  payload TEXT NOT NULL,
  last_operation TEXT NOT NULL
);
