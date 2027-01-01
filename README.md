# V6 Portfolio 360

Internal portfolio-review development project for V6 Arthgyan LLP. Next.js App Router, React, TypeScript, Mantine, Lucide; private Python FastAPI service. Use Node 24 and npm.

## Sample-data build

https://v6arthyan.github.io/V6-Portfolio-360/

The sample-data build includes CAS PDF, Investwell Mint Excel/PDF, scheme matching, plan-level NAVs, consolidated scheme exposure, illustrative FIFO and SIP ledger, allocation scenario and report selection. Clients, holdings and costs are synthetic. Six plan-level records across five real schemes use the pinned AMFI MF/SIF NAV snapshot of 29 December 2026. Direct and Regular plans retain their respective NAVs. Research classifications are scheme-level examples, not V6 approvals.

Official data references: [AMFI MF NAV](https://www.amfiindia.com/net-asset-value/nav-download) and [AMFI SIF NAV](https://www.amfiindia.com/sif/latest-nav/nav-download). This is not a live NAV feed. Performance & risk displays selectable metrics; historical NAV and benchmark inputs are not included in the sample-data build. Overlap & exposure requires dated authorised AMC disclosures. Health score requires approved scoring policy and complete enabled inputs. Investor XIRR is not presented as a calculated fact in the demo. The sample-data build opens in simulated Super Admin view; authenticated staff permissions are unaffected.

## Local frontend

```sh
npm ci
npm run typecheck
V6_SAMPLE_MODE=true npm run dev
```

Open http://localhost:3000. For production-mode testing run `npm run build` followed by `npm start`. For the Pages export use `GITHUB_PAGES=true npm run build`.

## In-house deployment

See [backend/README.md](backend/README.md) for private deployment instructions. M04 statement ingestion, M05 market data, M06 holdings/ledger engine, M07 historical scheme performance / risk, M08 look-through overlap / exposure and M09 policy-based health diagnostic are implemented in the backend. The application has a single entry point at /. In a normal production build, it opens the authenticated employee workspace; the GitHub Pages build contains sample data only and cannot ingest real statements. The /internal route is retained for legacy bookmarks. The role picker is a view simulation, not authentication. Do not commit or enter real investor data or credentials into the sample-data build. Google Workspace access, the API reverse proxy and production hosting must be configured before operational use. GitHub Pages is publicly reachable and must never host real investor data.

To regenerate the sample fixture from pinned official text feeds, run `python scripts/generate_demo.py /path/NAVAll.txt /path/SIF_NAVAll.txt` from the repository root with backend dependencies installed. The generator uses no client statement files.

## M01 guided review workspace

Open a client or start a new review with statement selection and validation. The workflow has twelve navigable sections; the analysis selector contains 19 review options grouped by portfolio, performance, exposure and decision support. The analysis selections and report inclusion are independent. Unselected analysis sections are hidden from the workflow, and unavailable data/results are identified rather than invented. Personal templates and management defaults are persisted by the authenticated service. Draft workflow stage, visited sections, selection, report inclusion and notes persist on the server; workflow updates use a separate revision check to reject changes from a stale device. A revised imported statement creates a new immutable snapshot and marks prior analysis as not carried forward. Sample records and templates remain browser-local only.

Run `npm run test:workspace` and `npm run typecheck`. The backend API tests exercise saved review state, stale revisions, personal template scope, management defaults and revised imports. Analytics, report formats, auth provisioning and production deployment remain governed by their respective modules. Cross-device acceptance requires deployment of the authenticated service.
