# Mint portfolio backend

Authenticated endpoint: `/api/mint`. The signed-in app starts on the actual portfolio dashboard, which is initially empty. The earlier demonstration workflow remains under Review tools and is not used for live calculations.

## Supported imports
- Investwell Mint folio-level Portfolio Valuation Report as on date, XLSX.
- Text-based PDF valuation report and valuation-summary table, including protected PDFs when the correct password is entered. Scans, ambiguous layouts, missing folios, multi-investor reports and unmatched totals are rejected. PDF extraction is tested using synthetic documents matching both known layouts; verify an anonymised current vendor export before relying on it.
- Browser extracts the file locally; the backend receives structured statement rows and independently validates PAN, date, duplicate folios, row and grand totals. Import is a two-step validate/confirm workflow. No file/password is stored. Values are reconciled as of the report's date, not today's NAV.
- No guessed units, ISIN, XIRR, cash flows, risk metrics or recommendations. Scheme grouping strips explicit trailing plan and option labels; unmatched names need scheme-master mapping, and original per-plan NAVs are retained.

## Storage and permissions
Apply `mint-live.sql` as an additive D1 migration. Reuse the configured PORTFOLIO_KEY secret; HKDF separates encryption and identifier keys. AES-GCM encrypts each record with record-bound associated data. Database identifiers are keyed HMACs and dates are indexed. File contents (as supplied by an authorised employee), not authenticity of the source, are checked. Client creation requires edit+upload; existing imports require upload; reads require view, rename requires edit, archive requires delete, CSV requires download. All changes and downloads are audited. Duplicate snapshots and stale edits are rejected. Archives retain history; no deletion or automatic restoration.

## Before business-critical use
Test an anonymised export from the current Mint version, document secure key recovery and perform a verified restore drill. Establish retention and archival policy; review staff permissions. The original Python modules for CAS, market revaluation, benchmarks, overlap, scoring and recommendations are not yet wired to live holdings. Do not infer missing data or use synthetic analytics on live clients. Current limits: 8 MB input, 500 holdings per report, 100 history entries displayed, 1,000 active client listings. No paid services required.
