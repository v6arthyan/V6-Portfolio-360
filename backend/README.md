# Private review service — integration build

Keep the GitHub Pages demo disconnected. Do not enter real data until format validation, security review and backup/restore testing pass. This version targets one private host and serialises writes and reads. SQLite is a staging choice. Client identity, holdings, notes and action payloads use Fernet encryption. Employee emails, branch, record IDs, status, timestamps and audit metadata are visible to the database operator. PAN and raw import hashes use keyed HMAC. Keys must stay outside Git and the database backup.

## Local test

From backend on Python 3.12 run:

    python -m venv .venv
    .venv/bin/python -m pip install -r requirements.txt
    .venv/bin/python -m unittest -v

Tests use temporary keys, synthetic records and mocked Google claims. No service credentials needed.

## Private integration only

- Create a Google Web OAuth client with the exact internal HTTPS origin. Supply V6_CLIENT_ID and the matching NEXT_PUBLIC_GOOGLE_CLIENT_ID at frontend build time. V6_DOMAIN must match the Workspace hosted domain and email suffix. V6_ADMIN is the bootstrap administrator email.
- Set V6_DB to an absolute path on a private encrypted volume outside the checkout in a mode 0700 directory. Provision V6_KEY with Fernet.generate_key() and V6_INDEX_KEY with an independent secrets.token_hex(32). Keep both stable in a secret manager.
- Run .venv/bin/uvicorn api:app --host 127.0.0.1 --port 8000 --no-access-log from backend. Reverse proxy /api/ to that listener stripping /api. Require TLS, Workspace access at ingress, a hard 10 MB request limit, timeouts and rate limits. Never log request bodies or authorization headers. Isolate document parsing with memory and CPU limits before using untrusted files.
- Build Next from root with npm ci and npm run build, leaving GITHUB_PAGES unset. Serve / on the same restricted employee-only origin. The normal production root is the authenticated workspace; /internal is a legacy route. Sample mode is reserved for the GitHub Pages static export or explicit local development. Never deploy server secrets as NEXT_PUBLIC variables.
- Set V6_DOMAIN to vsix.co.in and V6_ADMIN to the designated primary Workspace email in the deployment environment. Back up the DB first. Legacy employees require fresh approval. POST /login exchanges a Google ID token once for an in-memory bearer session. The API expires sessions after 30 minutes of inactivity. Use Employee access to load requests, grant permissions and inspect the latest 500 events. Revocation invalidates all sessions. Archive hides client history without erasing the database. Legacy assignment columns remain unused for migration compatibility.
- Use / to register a synthetic client, upload a statement, check holdings, save notes, finalise and update actions. Employees with view access can read all clients. The review record retains the statement snapshot. Files and passwords are not stored in the database. Multipart temporary files require a private ephemeral filesystem.

## Validation scope

Mint CSV (UTF-8) or a single-sheet XLSX requires this provisional header contract:

    pan,folio,isin,scheme,plan,option,units,nav,value,date,profile
    ABCDE1234F,001,INF000000001,Sample,Direct,Growth,10,20,200,2024-01-01,Moderate

Use ISO dates, text folios, positive NAV, Direct or Regular and Growth or IDCW. Profile is optional. The Mint label is unverified until an actual redacted layout is validated. CAS uses casparser for password-protected RTA statements. Ambiguous plans, warning-bearing statements, duplicate positions, mismatched PAN and reconciliation differences over INR 1 per line block import. Only conventional supported CAS cash flows qualify for holding XIRR. Results need independent reference checks. No profile score or investment suggestion is fabricated.

Pending: vendor fixtures, authoritative plan mapping and public market data, portfolio returns and benchmark analytics, SIF look-through, scoring, recommendations, tax and exit-load logic, full reports, reminders, retention, operations and production hardening. The SQLite session currently holds a lock during import. Move parsing to isolated workers before multi-user rollout.

## Mint Portfolio Valuation Report as on date

The folio-level worksheet headed SCHEME / FOLIO NO / PURCHASE NAV / PURCHASE VALUE /
CURRENT NAV / CURRENT VALUE / DIVIDEND / GAIN / AVG HOLDING DAYS /
ABSOLUTE RETURN (%) / CAGR (%) is supported. A separate scheme-summary sheet is
ignored to avoid double counting. Investor PAN must be printed and match the client.
Reported grand totals for purchase value, current value, dividends and gains must reconcile.
The derived snapshot preserves reported CAGR and absolute returns separately from XIRR.
It does not infer units, risk profile or ISINs from this file. Ambiguous plans and options
remain Unknown. CAS retains its actual ISIN and statement units and can carry Unknown
plan/option labels until scheme mapping is available.

Mint PDF import reads text-based, ruled folio tables with these same headers and a
single grand total. It supports a PDF password. Unknown layouts, scanned pages, incomplete
tables and mismatching totals are rejected. Synthetic PDF tests pass; a real Mint PDF
export is still needed for vendor-specific PDF layout verification.

The text-based Mint **Portfolio Valuation Summary** PDF layout is also supported.
It has a summary page with an as-on date and investment snapshot, followed by a
folio-level valuation table with bracketed folio identifiers, absolute return
before holding days, and a separate SIP Summary. The SIP table is excluded from
valuation totals. When the investment snapshot is present, its current value
must agree with the detailed grand total within INR 1 (rounding tolerance).
Lifetime XIRR from that page is retained as a vendor-reported portfolio metric,
separate from computed holding XIRR. Actual sample PDF and Excel formats were
validated locally with matching folio sets and matching purchase value, market
value, dividends and gain within INR 1. Only fictional fixtures are stored in Git.
Scanned or unsupported layouts remain unsupported.

## M05 — AMFI scheme and NAV master

Official free public feeds:
- Mutual funds: https://portal.amfiindia.com/spages/NAVAll.txt
- Specialized Investment Funds: https://portal.amfiindia.com/spages/SIF_NAVAll.txt
- Historical downloads: https://www.amfiindia.com/net-asset-value/nav-download and
  https://www.amfiindia.com/sif/latest-nav/nav-download

Use Management or Admin's **AMFI market data** controls in /internal to refresh
each feed or upload historical AMFI text downloads. The live download targets
are fixed; no client information is sent. Store the data privately and follow
the source's applicable usage terms. No paid fallback is used.

Latest batches must pass header, code, date, NAV, duplicate-key, row-count and
regression checks. Zero NAV records are retained as unavailable pricing; legacy
invalid/missing ISINs and missing classifications stay unresolved. Explicit
plan/option fields are used where supplied. Historical imports do not replace
the latest pointer. Source URL is fixed by product type, and received date,
NAV date range, origin and immutable batch IDs are retained. Failed updates do
not overwrite the current valid batch. Use a private scheduler after NAV
publication to invoke `python refresh_nav.py` with the same V6_DB setting.
This command is implemented; scheduling depends on production hosting.

Match scope: one selected immutable batch per product, quotes on or before the
requested date, ISIN preferred; exact normalized name plus known plan and
option only if unique. Do not substitute regular/direct NAVs. Mappings
with ambiguous names, missing labels or conflicting identifiers require
management confirmation within the individual review. A valid management
resolution records the reason and approver. No global alias is inferred.
Confirmed mappings and quotes are saved as part of the draft snapshot;
finalised review cannot be remapped. Source histories are preserved, but full
effective-dated rename/merger and benchmark metadata are still pending.

Matching exposes coverage and price date. Quotes older than seven calendar
days are marked stale; historical provider dates may be older. Any indicative
value uses only original statement units and selected plan/option NAV, with
no assumed later transactions. Mint snapshot units are not inferred. No
market revaluation overwrites the imported market value. Benchmark, AMC
holdings, category peer returns and holdings-derived data remain unavailable
until their source modules are implemented.

Validated live feeds locally (29-Dec-2026 NAV batch): 14,573 MF and 169 SIF
records, including legacy zero and missing identifier records. Automated tests
use only fictional source rows. Data and client files are not in Git.

## M06 — Holdings, valuation and cash flow engine

M06 preserves the original statement NAV and valuation per folio and plan.
It creates consolidated exposure groups from matched AMFI scheme/AMC/product
identities; unmatched statement-name groups are clearly provisional. It never
averages Direct and Regular prices. Selected NAV revaluation is indicative
on original units and is visible as a portfolio total only with full pricing
coverage. Mint valuation summaries do not supply exact units or transaction
lots, so their purchase value, gain, CAGR and reported lifetime XIRR remain
source fields rather than calculated FIFO or XIRR.

Detailed CAS imports now persist transaction dates, types, reported amounts,
units, NAV and balances inside encrypted review records. Unit balance and
closing-lot checks govern FIFO gain coverage. The engine retains remaining
lot quantities and reported-amount cost. FIFO realised gain covers supported
redemptions and switch-outs; unrealised gain uses statement-date values.
RTA-reported cost is kept independently and a difference over INR 1 prompts
verification. Separately reported stamp duty, STT and TDS are listed without
adding them again to cash flows. Charges and tax-cost rules need verification
before tax reporting. Transfers/mergers/segregations and other unsupported
events, nonzero openings, invalid dates/signs or balance differences withhold
FIFO totals. No tax calculation is provided in this module.

Unique equal-amount, same-day switch-in/out pairs between different holdings
are internal transfers for the supplied statement. Missing or ambiguous
switch counterparts or incomplete ledgers suppress portfolio external flow
series, net contributions and calculated XIRR. Holding-level XIRR includes
switch cash flows and uses reported transaction amounts; dividends reinvested
or bonus units are not external cash. XIRR uses Actual/365 and only conventional
single-sign-change cash flows within the supported root range. It may be
unavailable for other histories. The scope is the supplied statement, not an
assertion of completeness across an investor's entire financial history.
Recorded SIP months and gaps describe only observed transaction history;
they do not establish that a scheduled SIP was missed.

Existing reviews lack the newly captured detailed transaction ledgers.
Import a new CAS export to calculate the new ledger metrics (identical raw files remain duplicate-protected); historical
finalised reviews are not modified. Private UI displays scheme exposure,
coverage, gains, reported cost differences, charges, FIFO lots and SIP history.
Review calculations are stored with a method version. Automated tests use only
synthetic transaction values. Sample CAS validation: all 24 supplied holdings
reconciled, and the engine correctly withheld portfolio XIRR with 53 unmatched
switch-ins. M07 will add benchmark and risk metrics; capital gains tax and
exit loads are separate future modules.

## M07 — Historical scheme performance and risk

Import authorised AMFI historical text exports with the existing /market/history
endpoint (one file per request; multiple immutable batches may be supplied over
time). Then match the statement holdings and select the analysis date. M07 uses
the exact matched AMFI code, product, Growth option, plan, ISIN and AMC.
Overlapping identical quotes are merged, conflicting observations block that
plan. No IDCW performance is inferred without distribution-adjusted history.
No look-ahead, stale endpoints beyond seven days or Direct/Regular substitution.

Management can upload an authorised INR total-return benchmark index CSV
(header `date,level`, ISO dates, positive levels; one index per file) at
/performance/benchmarks. Source name/reference and a TRI
attestation are required; no index prices or coefficients are invented.
A reviewer can select a benchmark batch for each consolidated scheme, or leave
it unassigned. Excess return is the difference in percentage points over the
same observed dates; it is not regression alpha. Benchmark selection is manual,
not an automatically verified official scheme benchmark.

The engine computes 1/3/6-month absolute and 1/3/5-year annualised NAV returns
(actual days, 365.25 basis). 36-month annualised sample volatility uses monthly
returns and sqrt(12); drawdown is measured on the same monthly sampled values,
not intramonth peaks. Rolling 1-year CAGR uses 25 overlapping monthly windows
within the 36-month span, with min/median/max and positive-window share. If
required observations are missing, the relevant values are null. NAV returns
are distinct from the investor's transaction-based XIRR.

Draft review calculation saves source batch IDs and calculated output under
method M07.1 with optimistic versioning and audit event. Re-matching changes
invalidate the calculation, and finalised review snapshots cannot be
recalculated. The private screen offers selectable columns for the employee. The
public Pages preview has only a one-date verified NAV reference and intentionally
shows unavailable historical analytics until authorised data is loaded in the
private service. Benchmark mappings, market histories and real client files
must not be committed to the public repository.

## M08 — Portfolio overlap and look-through exposure

Management imports authorised, normalized monthly AMC holdings or strategy
disclosures in CSV via `POST /exposure/disclosures`. Supply an existing
AMFI identity batch and scheme/strategy code, the disclosure date, source,
and complete economic exposure attestation. The reference NAV batch identifies
the scheme only; it is not used to price the underlying securities. Direct and
Regular variants share the underlying scheme identity.

Header (one disclosure per file):
```csv
asset,isin,name,sector,market_cap,side,weight_pct,child_batch
```
Use asset equity/debt/cash/fund/other, ISIN for equity/debt/fund,
sector and cap classification (Large/Mid/Small/Other/Unknown) for equity,
side long/short and positive economic exposure as % of scheme NAV.
Aggregate duplicates by instrument and side; equity derivative rows must use
the underlying stock ISIN and signed economic exposure represented by side.
Collateral, cash and economic derivative positions must not be double counted.
A conventional long-only MF disclosure must reconcile to 100% within 0.5
percentage points. Short/derivative overlays and SIF may exceed 100% gross;
input gross above 500% is rejected as a safety limit, not a regulatory limit.
Management attests data completeness and source; the system does not certify it.
Native AMC PDF/XLSX parsing and automated disclosure downloads are not included.

For FoF holdings, `child_batch` optionally refers to an already imported
underlying disclosure with the same date and reference ISIN. Look-through
replaces the fund row with scaled underlying exposures (no double counting),
up to five levels; unresolved paths retain the fund allocation and mark
coverage partial. Use the matching plan ISIN when linking a child. All rows
are immutable, identical normalized disclosures deduplicate at scheme/date
level; conflicting versions require explicit reviewer choice.

Select a single disclosure date on or within 45 days before the original
statement date; statement values weight the calculation, not later indicative
NAV. This freshness window is a product default, not a regulatory assertion.
Missing, conflicting or unresolved data remains unavailable. Portfolio-wide
exposures shown are known amounts divided by the entire statement value;
partial coverage is never rebased to 100%. Sector and cap conflicts are
unclassified. Stock-level exposure is aggregated by ISIN; long/short are
separate nonnegative magnitudes, gross is their sum, net is their difference.
Pairwise overlap sums the minimum common long-stock weights as % scheme NAV
(no equity normalization), comparing complete expanded equity-bearing schemes
at the same date. It may exceed 100% with leveraged exposure. Concentration
reports top five known long stock exposure and common securities. SIF table
shows equity long, short, net and gross % of individual strategy NAV, not a
regulatory compliance check. The output lists all input disclosure batch IDs
and coverage; detailed UI caps stock/pair lists at 100 entries (counts remain
complete), and the engine caps reviews at 100 positive schemes and 60,000
expanded rows. Draft results save with optimistic versioning and audit;
re-matching invalidates exposure; finalised snapshots remain fixed.

The public preview defaults to the simulated Super Admin role. No authentication
change is made to private routes. The public M08 view shows actual named scheme
references but no fabricated holdings or overlap figures.

## M09 — Portfolio health diagnostic

Authenticated management/admin creates immutable internal scoring policy versions
at `POST /health/policies`; employees can read published versions but not create
them. No policy is automatically activated: example thresholds are editable
development defaults, not investment recommendations, regulatory limits or
industry standards. Approval is required to publish. Each enabled dimension
has an integer weight (all weights total 100) and ordered good/monitor
thresholds. A zero weight explicitly disables the dimension.

- Largest consolidated scheme share (original statement value, complete
  confirmed identities required).
- Top five long stock concentration (original statement weight, complete M08
  look-through).
- Highest comparable pair overlap (M08 common long-stock NAV weight; at least
  two complete equity-bearing schemes needed).
- 1/3/5-year benchmark performance (chosen by policy, same statement date).
  Grade each positive holding with the actual held plan's annualised Growth NAV
  excess against the selected TRI; grade shortfall max(0, -excess pp).
  Aggregate by original statement values at scheme and portfolio levels.
  Different plan NAVs are never averaged or substituted.
- Net equity alignment (M08 net equity % of original statement value compared
  against the client's explicitly documented agreed range). Grade distance
  outside the band in percentage points. No band is inferred from age, profile,
  statement, or holdings. This is a narrow exposure-alignment check, not full
  risk profiling or suitability certification.

For each lower-is-better metric, score 100 at/below good threshold,
50 at/below monitor threshold, and 0 above monitor. Portfolio score is the
weighted sum divided by 100. Missing any enabled component withholds the
overall score; missing data is never graded zero or reweighted. Available
policy weight is separately reported; performance partial coverage is measured
by statement values. No comparable overlap pairs means that component is
unavailable; management can explicitly disable it in an appropriate policy.
A reviewer can select an approved policy and optional documented equity range
via `POST /reviews/{rid}/health` with the draft version. The saved diagnostic
records the exact policy version, thresholds, component status/coverage,
plan-specific benchmark comparisons, and factual review flags. Re-matching
NAVs or recalculating performance/exposure invalidates the diagnostic.
Finalised review results cannot be recalculated; new policy versions do not
modify old records. Review flags are not automated trade recommendations.
The public preview exposes only a sample statement concentration observation
and editable example rubric; no overall score is generated.
