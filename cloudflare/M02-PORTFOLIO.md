# Connected pilot review workspace

The GitHub Pages and direct static Worker entry points redirect to the
authenticated access origin. The existing access Worker serves the dashboard
assets through a service binding; the browser makes same-origin cookie-authenticated
requests to GET/POST /api/portfolio. The static origin never receives the session
cookie. No account or client record is written to localStorage in the connected
workspace.

The additive migration is m02-portfolio.sql. The singleton pilot workspace holds
only fixture references and training review edits. AES-256-GCM encryption uses a
random nonce per write, with the key kept in the PORTFOLIO_KEY Worker secret
(64 hex characters, generate and retain securely outside Git). Preserve the key
on redeploy; changing it without migration makes the existing encrypted state
unreadable. The revision and operation UUID are visible to the database operator.
Permissions are enforced at the endpoint for every operation. Updates use an
optimistic revision check; D1 batches the state update and audit entry. Archive
retains the encrypted client; previous reviews are retained on fixture replacement.
Research-only employees receive no client data. No real investor PII is permitted.

Node 24 tests: node --test cloudflare/m02-access.test.mjs and
node scripts/test-m02-session.mjs. Tests use an in-memory SQLite emulator and
synthetic signed OAuth tokens. Real employee login must be tested separately.

This is a connected training pilot, NOT a deployment of the existing Python
FastAPI/Mint/CAS ingestion engine. No actual statement uploads or live client
PII, NAV refresh, or real analytics are enabled. A production backend must
migrate the parser/analytics and client data contracts to a supported runtime,
implement retention and tested backups/key recovery, and pass vendor-format
validation and security checks before enabling real client data.
