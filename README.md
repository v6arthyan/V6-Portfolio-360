# V6 Portfolio 360

Internal portfolio-review development project for V6 Arthgyan LLP. Next.js App Router, React, TypeScript, Mantine, Lucide; private Python FastAPI service. Use Node 24 and npm.

## Public preview

https://v6arthyan.github.io/V6-Portfolio-360/

The public preview includes CAS PDF, Investwell Mint Excel/PDF, scheme matching, plan-level NAVs, consolidated scheme exposure, illustrative FIFO and SIP ledger, allocation scenario and report selection. Clients, holdings and costs are synthetic. Six plan-level records across five real schemes use the pinned AMFI MF/SIF NAV snapshot of 29 December 2026. Direct and Regular plans retain their respective NAVs. Research classifications are scheme-level examples, not V6 approvals.

Official data references: [AMFI MF NAV](https://www.amfiindia.com/net-asset-value/nav-download) and [AMFI SIF NAV](https://www.amfiindia.com/sif/latest-nav/nav-download). This is not a live NAV feed. Performance & risk displays selectable metrics; historical NAV and benchmark inputs are not included in the public preview. Overlap & exposure requires dated authorised AMC disclosures. Health score requires approved scoring policy and complete enabled inputs. Investor XIRR is not presented as a calculated fact in the demo. Public preview opens in simulated Super Admin view; private access permissions are unaffected.

## Local frontend

```sh
npm ci
npm run typecheck
npm run dev
```

Open http://localhost:3000. For production-mode testing run `npm run build` followed by `npm start`. For the Pages export use `GITHUB_PAGES=true npm run build`.

## Private workspace

See [backend/README.md](backend/README.md) for private deployment instructions. M04 statement ingestion, M05 market data, M06 holdings/ledger engine, M07 historical scheme performance / risk, M08 look-through overlap / exposure and M09 policy-based health diagnostic are implemented in the backend. Real statements require a configured private service; the public demo does not ingest them. The role picker is a view simulation, not authentication. Do not commit or enter real investor data or credentials into the public preview. Google Workspace access and production hosting must be configured separately.

To regenerate the public fixture from pinned official text feeds, run `python scripts/generate_demo.py /path/NAVAll.txt /path/SIF_NAVAll.txt` from the repository root with backend dependencies installed. The generator uses no client statement files.
