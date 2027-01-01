# M02 — Cloudflare authentication pilot (free tier)

## Status
- Implemented: a separate Workers-based access service in `cloudflare/m02-access-worker.mjs`.
- Provisioned: a Cloudflare D1 SQL database (`v6-portfolio-360-m02`, APAC location) for staff approval records, audit events, replay protection, and hashed sessions.
- Deployed Worker: `v6-portfolio-360-access`. URL: https://v6-portfolio-360-access.customercare-e45.workers.dev/
- Google sign-in is intentionally **disabled** until `GOOGLE_CLIENT_ID` is supplied. The current Worker has no secrets or investor portfolio records.
- The existing Python/FastAPI portfolio processing engine is **not** deployed/integrated with this access service yet. This is not a production-ready portfolio system.

## Google Workspace sign-in activation

The account owner must perform this setup in Google Cloud Console. The Cloudflare or GitHub connector cannot create an OAuth client in a Google Cloud project without delegated Google Cloud access.

1. Open https://console.cloud.google.com/auth/clients and use a Google Cloud project controlled by V6 Arthgyan.
2. If necessary, configure Google Auth Platform branding and audience. Select **Internal** if the Workspace organization and project permit it; otherwise restrict test users and complete any required consent configuration.
3. Create **OAuth 2.0 Client ID** with application type **Web application**, e.g. `V6 Portfolio 360 Staff Access`.
4. Under **Authorized JavaScript origins**, enter this exact origin, without a trailing slash:
   `https://v6-portfolio-360-access.customercare-e45.workers.dev`
5. The Google Identity Services callback used by this Worker is JavaScript based; it does not require an OAuth redirect URI for this sign-in flow.
6. Copy only the **OAuth Client ID** (ends in `.apps.googleusercontent.com`). Never copy or share the Client Secret.
7. In Cloudflare Dashboard → Workers & Pages → `v6-portfolio-360-access` → Settings → Variables and Secrets, add a **Text** variable named `GOOGLE_CLIENT_ID` containing the OAuth Client ID, then deploy the settings.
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
- [ ] Green GitHub M02 security workflow on latest commit.
- [ ] Google OAuth Client ID configured by organization administrator.
- [ ] Live Super Admin Google sign-in successful.
- [ ] Employee request → approval → sign-in → permission denial → deactivation tested in browser.
- [ ] Access security approved for confidential investor data.
- [ ] Portfolio engine integrated with this identity layer and an appropriate private data store.

## Security and scope

This standalone service contains only staff emails, permission records, session hashes, used-token hashes, and audit metadata. It deliberately does not ingest or serve real investor portfolios. The GitHub repository is public and the existing demo contains fictional data; do not commit credentials or real investor files.

The login session uses a Secure, HttpOnly, SameSite=Strict cookie scoped to this **separate** Worker hostname. It is **not** an authentication session for the current static portfolio demo or the private Python API. Do not mark M02 as fully complete or enable live client imports until the integration and end-to-end acceptance checklist is finished.

Testing is performed using `node --test cloudflare/m02-access.test.mjs`, with synthetic signed Google tokens and an in-memory D1 mock. Cloudflare deployment and bindings need independent operational verification.

## Deployment tracking

The access Worker is deployed separately from the `v6-portfolio-360` sample-data frontend, to avoid accidentally overwriting the public demo. Changes merged to GitHub `main` do **not** automatically deploy this access Worker yet; the Cloudflare build pipeline currently deploys the main frontend Worker. Set up a dedicated scoped deployment workflow before treating source updates as automatically published.

**Commercial constraint:** Free-tier only. Do not enable paid Cloudflare services or a container subscription without explicit approval.
