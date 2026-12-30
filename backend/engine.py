"""Statement-date calculations. All amounts are INR."""

import csv, io, re, zipfile
from datetime import date, datetime
from decimal import Decimal as D
from collections import defaultdict
import casparser, openpyxl
import mint_valuation


def require(ok, message):
    if not ok:
        raise ValueError(message)


def number(x):
    n = D(str(x).replace(",", ""))
    require(n.is_finite() and 0 <= n < D("1e16"), "Invalid amount")
    return n


def xirr(flows):
    # Only report a unique conventional root. Withhold nonconventional series.
    net = defaultdict(D)
    for day, amount in flows:
        net[date.fromisoformat(str(day))] += D(amount)
    series = sorted((d, v) for d, v in net.items() if v)
    if not series or series[0][1] >= 0 or series[-1][1] <= 0:
        return None
    if any(a > 0 and b < 0 for (_, a), (_, b) in zip(series, series[1:])):
        return None

    def npv(r):
        return sum(
            float(v) / (1 + r) ** ((d - series[0][0]).days / 365) for d, v in series
        )

    lo, hi = -0.99, 100
    if npv(lo) < 0 or npv(hi) > 0:
        return None
    for _ in range(90):
        mid = (lo + hi) / 2
        if npv(mid) > 0:
            lo = mid
        else:
            hi = mid
    return round(mid * 100, 4)


def mint(raw):
    if raw.startswith(b"PK"):
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            require(
                sum(i.file_size for i in z.infolist()) < 20000000, "Workbook too large"
            )
        book = openpyxl.load_workbook(
            io.BytesIO(raw), read_only=True, data_only=True, keep_links=False
        )
        require(len(book.worksheets) == 1, "Provide one holdings sheet")
        rows = book.active.iter_rows(values_only=True)
    else:
        rows = csv.reader(io.StringIO(raw.decode("utf-8-sig")))
    headers = [str(k).strip().lower() for k in next(rows)]
    require(
        len(set(headers)) == len(headers)
        and {
            "pan",
            "folio",
            "isin",
            "scheme",
            "plan",
            "option",
            "units",
            "nav",
            "value",
            "date",
        }
        <= set(headers),
        "Unrecognised Mint headers",
    )
    for row in rows:
        if not any(row):
            continue
        require(len(row) == len(headers), "Incomplete row")
        yield dict(
            zip(
                headers,
                [
                    v.date().isoformat()
                    if isinstance(v, datetime)
                    else str(v).strip()
                    if v is not None
                    else ""
                    for v in row
                ],
            )
        )


def import_snapshot(raw, source, password, pan):
    if source == "CAS":
        return analyse(cas(raw,password),pan,allow_unknown=True)
    if raw.startswith(b"%PDF-"):
        return mint_valuation.pdf(raw,password,pan)
    if raw.startswith(b"PK"):
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            require(sum(i.file_size for i in z.infolist()) < 20000000,"Workbook too large")
        with_book=openpyxl.load_workbook(io.BytesIO(raw),read_only=True,data_only=True,keep_links=False)
        try:
            for sheet in with_book:
                if any(mint_valuation.is_header(r) for r in sheet.iter_rows(max_row=20,max_col=11,values_only=True)):
                    return mint_valuation.workbook(with_book,pan)
        finally:
            with_book.close()
    return analyse(mint(raw),pan)


def cas(raw, password):
    doc = casparser.read_cas_pdf(io.BytesIO(raw), password)
    require(not getattr(doc, "parse_warnings", []), "CAS has parser warnings")
    for f in doc.folios:
        for s in f.schemes:
            v = s.valuation
            name = s.scheme.lower()
            plan = (
                "Direct" if "direct" in name else "Regular" if re.search(r"\breg(?:ular)?\b",name) else "Unknown"
            )
            option = (
                "Growth"
                if "growth" in name or "(g)" in name
                else "IDCW"
                if "idcw" in name or "dividend" in name
                else "Unknown"
            )
            flows = [] if s.open == 0 and s.transactions else None
            if s.transactions:
                require(
                    abs(s.close - s.close_calculated) <= D(".001"),
                    "Unit balance mismatch",
                )
            for t in s.transactions:
                if flows is None:
                    break
                typ = t.type.value
                if typ in ("BONUS", "DIVIDEND_REINVEST"):
                    continue
                if (
                    typ
                    not in ("PURCHASE", "PURCHASE_SIP", "REDEMPTION", "DIVIDEND_PAYOUT")
                    or not t.amount
                ):
                    flows = None
                    break
                flows.append(
                    (
                        str(t.date),
                        abs(t.amount) * (-1 if typ.startswith("PURCHASE") else 1),
                    )
                )
            transactions = [
                {"date": str(t.date), "type": t.type.value,
                 "amount": str(t.amount) if t.amount is not None else None,
                 "units": str(t.units) if t.units is not None else None,
                 "nav": str(t.nav) if t.nav is not None else None,
                 "balance": str(t.balance) if t.balance is not None else None}
                for t in s.transactions
            ]
            yield dict(
                transactions=transactions,
                opening_units=str(s.open),
                reported_cost=str(v.cost) if v.cost is not None else None,
                pan=f.PAN,
                folio=f.folio,
                isin=s.isin,
                scheme=s.scheme,
                plan=plan,
                option=option,
                units=s.close,
                nav=v.nav,
                value=v.value,
                date=str(v.date),
                flows=flows,
            )


def analyse(rows, pan, *, allow_unknown=False):
    seen = set()
    positions = []
    dates = set()
    profiles = set()
    total = D(0)
    grouped = defaultdict(D)
    for r in rows:
        require(len(seen) < 5000, "Too many holdings")
        require(r["pan"] == pan, "Statement PAN mismatch or missing")
        require(
            r["folio"]
            and r["scheme"]
            and re.fullmatch("[A-Z]{2}[A-Z0-9]{9}[0-9]", r["isin"] or ""),
            "Missing scheme, folio or ISIN",
        )
        key = (r["folio"], r["isin"])
        require(key not in seen, "Duplicate holding")
        seen.add(key)
        day = date.fromisoformat(r["date"])
        require(date(1990, 1, 1) <= day <= date.today(), "Invalid statement date")
        dates.add(str(day))
        if r.get("profile"):
            profiles.add(r["profile"])
        u, n, v = map(number, (r["units"], r["nav"], r["value"]))
        require(n > 0 and abs(u * n - v) <= D("1"), "Units × NAV does not match value")
        require(
            (r["plan"] in ("Regular", "Direct") or allow_unknown and r["plan"]=="Unknown") and (r["option"] in ("Growth", "IDCW") or allow_unknown and r["option"]=="Unknown"),
            "Unresolved plan or option",
        )
        total += v
        grouped[r["plan"]] += v
        flows = r.get("flows")
        rate = (
            xirr(flows + [(str(day), v)])
            if flows and all(date.fromisoformat(d) <= day for d, _ in flows)
            else None
        )
        positions.append(
            dict(
                isin=r["isin"],
                folio=r["folio"],
                scheme=r["scheme"],
                plan=r["plan"],
                option=r["option"],
                units=str(u),
                nav=str(n),
                value=str(v),
                xirr_pct=rate,
                flows=flows,
                **({k:r[k] for k in ("transactions","opening_units","reported_cost")} if "transactions" in r else {}),
            )
        )
    require(
        len(dates) == 1 and total > 0 and len(profiles) <= 1,
        "Empty or inconsistent snapshot",
    )
    for p in positions:
        p["weight_pct"] = round(float(D(p["value"]) / total * 100), 4)
    return dict(
        as_of=dates.pop(),
        profile=next(iter(profiles), None),
        positions=positions,
        total=str(total),
        by_plan={k: str(v) for k, v in grouped.items()},
        health_score=None,
        warnings=["Unlabelled plans or options require ISIN mapping before scheme comparisons."] if any(p["plan"]=="Unknown" or p["option"]=="Unknown" for p in positions) else [],
    )
