# M02 — Cloudflare authentication pilot (free tier)

## Status
- Implemented: a separate Workers-based access service in `cloudflare/m02-access-worker.mjs`.
- Provisioned: a Cloudflare D1 SQL database (`v6-portfolio-360-m02`, APAC location) for staff approval records, audit events, replay protection, and hashed sessions.
- Deployed Worker: `v6-portfolio-360-access`. URL: https://v6-portfolio-360-access.customercare-e45.workers.dev/
- Google Workspace OAuth Client ID is configured in Cloudflare; a live Super Admin sign-in has been verified by the account owner. OAuth Client Secrets are not used by this Google Identity Services callback flow.
- The Worker serves the existing **synthetic-data preview dashboard** on the same host after verified sign-in, using an internal service binding to `v6-portfolio-360`. This is an authentication integration test, not a production portfolio backend. Visiting `/admin` opens Super Admin employee management and audit logs; `/login` opens Google sign-in.
- The static preview is separately public on GitHub Pages and on the upstream Worker. The sign-in gate does **not** make the underlying synthetic demo confidential.
- The existing Python/FastAPI portfolio processing engine is **not** deployed/integrated with this access service yet. This is not a production-ready portfolio system.

## Google Workspace sign-in activation

The account owner must perform this setup in Google Cloud Console. The Cloudflare or GitHub connector cannot create an OAuth client in a Google Cloud project without delegated Google Cloud access.

1. Open https://console.cloud.google.com/auth/clients and use a Google Cloud project controlled by V6 Arthgyan.
2. If necessary, configure Google Auth Platform branding and audience. Select **Internal** if the Workspace organization and project permit it; otherwise restrict test users and complete any required consent configuration.
3. Create **OAuth 2.0 Client ID** with application type **Web application**, e.g. `V6 Portfolio 360 Staff Access`.
4. Under **Authorized JavaScript origins**, enter this exact origin, without a trailing slash:
   `https://v6-portfolio-360-access.customercare-e45.workers.dev`
5. The Google Identity Services callback used by this Worker is JavaScript based; it does not require an OAuth redirect URI for this sign-in flow.
6. The **OAuth Client ID** (ends in `.apps.googleusercontent.com`) has already been created and configured. Never commit or share Client Secrets; rotate any secret previously shown in screenshots.
7. The Cloudflare binding `GOOGLE_CLIENT_ID` has been configured. To replace the OAuth client in the future, update that binding and the authorized origin together.
8. The worker uses domain `vsix.co.in`; Super Admin is `customercare@vsix.co.in`. These are existing Worker bindings.
9. Open the Worker URL, use **Sign in with Google** from the Super Admin Workspace account, and confirm `/api/me` returns Admin on that browser session.

**Sign-in user permissions:** Admin is authorized by exact verified email and Google Workspace domain. Other employees can request access through verified Workspace sign-in but stay inactive until the Super Admin approves them.

## M02 acceptance checklist

- [x] Dedicated D1 database and API bindings created.
- [x] Worker uploaded to Cloudflare with domain/admin configuration.
- [x] Employee approval & deactivation service implemented.
- [x] Eight granular permissions, server-side access decisions, and admin-only audit API implemented.
- [x] Signed Google ID token checks (signature, aud, issuer, hd, exp, verified email) implemented.
- [x] 30-minute server-side idle expiry, logout, and session revocation implemented.
- [x] GitHub M02 security workflow passed on the dashboard integration commit.
- [x] Google OAuth Client ID configured by organization administrator.
- [x] Live Super Admin Google sign-in successful (user verified in browser, login event recorded).
- [x] Authenticated single-origin synthetic dashboard integration deployed with internal Worker service binding.
- [ ] The newly integrated dashboard is visually confirmed by the owner in the browser.
- [ ] Employee request → approval → sign-in → permission denial → deactivation tested in browser.
- [ ] Access security approved for confidential investor data.
- [ ] Portfolio engine integrated with this identity layer and an appropriate private data store.

## Security and scope

This standalone service contains only staff emails, permission records, session hashes, used-token hashes, and audit metadata. The integrated preview is **synthetic-only**, and all its edits remain local to the browser. It deliberately does not ingest or serve real investor portfolios. The GitHub repository is public and the existing demo contains fictional data; do not commit credentials or real investor files.

The login session uses a Secure, HttpOnly, SameSite=Strict cookie scoped to the access Worker hostname. It gates requests to the synthetic Next.js dashboard through a Worker service binding, but is **not** an authentication mechanism for the publicly reachable upstream demo or the private Python API. The actual Python backend must enforce compatible authorization before production use. Do not mark M02 as fully complete or enable live client imports until the integration and end-to-end acceptance checklist is finished.

Testing is performed using `node --test cloudflare/m02-access.test.mjs`, with synthetic signed Google tokens and an in-memory D1 mock. Cloudflare deployment and bindings need independent operational verification.

## Deployment tracking

The access Worker remains separately deployed from `v6-portfolio-360` but now **proxies its sample-only dashboard for authenticated users** using the `DEMO` service binding. The frontend contains an access-management link and a live idle-session heartbeat only on the access Worker host. Changes merged to GitHub `main` do **not** automatically deploy this access Worker yet; the Cloudflare build pipeline currently deploys the main frontend Worker. Set up a dedicated scoped deployment workflow before treating source updates as automatically published.

**Commercial constraint:** Free-tier only. Do not enable paid Cloudflare services or a container subscription without explicit approval.
