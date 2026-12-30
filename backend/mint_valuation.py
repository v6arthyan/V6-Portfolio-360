"""Investwell Mint Portfolio Valuation Report as on date, folio-level layout."""
import io
import re
from datetime import date, datetime
from decimal import Decimal as D

import pdfplumber

HEADERS = [
    "SCHEME", "FOLIO NO", "PURCHASE NAV", "PURCHASE VALUE", "CURRENT NAV",
    "CURRENT VALUE", "DIVIDEND", "GAIN", "AVG HOLDING DAYS",
    "ABSOLUTE RETURN (%)", "CAGR (%)",
]
PAN = re.compile(r"\b[A-Z]{5}[0-9]{4}[A-Z]\b")
AS_OF = re.compile(r"Portfolio\s+Valuation\s+Report\s+as\s+on\s+(\d{2}[-/]\d{2}[-/]\d{4})", re.I)

def clean(v):
    return " ".join(str(v or "").split()) if v != 0 else "0"

def is_header(row):
    return [clean(v).upper() for v in row[:11]] == HEADERS

def signed(v):
    s = clean(v).replace(",", "").replace("₹", "").replace("%", "")
    if s.startswith("(") and s.endswith(")"):
        s = "-" + s[1:-1]
    n = D(s)
    if not n.is_finite() or abs(n) >= D("1e16"):
        raise ValueError("Invalid report number")
    return n

def plan_option(name):
    plan = "Direct" if re.search(r"\bdirect\b",name,re.I) else "Regular" if re.search(r"\breg(?:ular)?\b",name,re.I) else "Unknown"
    option = "Growth" if re.search(r"\bgrowth\b|\(G\)",name,re.I) else "IDCW" if re.search(r"\bidcw\b|\bdividend\b",name,re.I) else "Unknown"
    return plan, option

def data_from_rows(rows, metadata, expected_pan):
    matches = {datetime.strptime(m.replace("/","-"), "%d-%m-%Y").date() for m in AS_OF.findall(metadata)}
    if len(matches) != 1 or not date(1990,1,1) <= next(iter(matches)) <= date.today():
        raise ValueError("Missing or inconsistent valuation date")
    # Investor identifier must be printed in report, never inferred from selected client.
    if set(PAN.findall(metadata)) != {expected_pan}:
        raise ValueError("Missing PAN or multiple investors")
    current_category = None
    positions, totals, seen = [], [], set()
    for row in rows:
        if not any(v is not None and clean(v) for v in row) or is_header(row):
            continue
        cells = list(row) + [None] * max(0, 11-len(row))
        name, folio = map(clean,cells[:2])
        if not name:
            if any(clean(v) for v in cells[1:]):
                raise ValueError("Unrecognised row")
            continue
        if PAN.search(name):
            if set(PAN.findall(name)) != {expected_pan} or any(clean(v) for v in cells[1:]):
                raise ValueError("Unrecognised investor row")
            continue
        if name.lower().endswith("total") and not folio:
            if name.lower() == "grand total":
                totals.append(tuple(signed(cells[i]) for i in (3,5,6,7)))
            continue
        if not any(clean(v) for v in cells[1:]):
            current_category = name
            continue
        if not folio or not current_category or len(positions)>=5000:
            raise ValueError("Incomplete folio row")
        key = (folio, name.casefold())
        if key in seen:
            raise ValueError("Duplicate holding")
        seen.add(key)
        cost, nav, value, dividend, gain = (signed(cells[i]) for i in (3,4,5,6,7))
        purchase_nav, days = signed(cells[2]), signed(cells[8])
        if min(cost,value,dividend,purchase_nav,days)<0 or nav<=0 or abs(value+dividend-cost-gain)>D("1"):
            raise ValueError("Inconsistent valuation")
        plan,option=plan_option(name)
        positions.append(dict(scheme=name,folio=folio,isin=None,plan=plan,option=option,
            units=None,nav=str(nav),value=str(value),purchase_nav=str(purchase_nav),
            purchase_value=str(cost),dividend=str(dividend),gain=str(gain),
            holding_days=str(days),reported_absolute_pct=str(signed(cells[9])) if clean(cells[9]) else None,
            reported_cagr_pct=str(signed(cells[10])) if clean(cells[10]) else None,
            category=current_category,xirr_pct=None,flows=None))
    sums = tuple(sum((D(p[k]) for p in positions),D(0)) for k in ("purchase_value","value","dividend","gain"))
    if len(totals)!=1 or not positions or sums[1]<=0 or any(abs(a-b)>D("1") for a,b in zip(sums,totals[0])):
        raise ValueError("Missing or mismatched grand total")
    by_plan,by_category={},{}
    for p in positions:
        p["weight_pct"]=round(float(D(p["value"])/sums[1]*100),4)
        for key,bucket in (("plan",by_plan),("category",by_category)):
            bucket[p[key]]=bucket.get(p[key],D(0))+D(p["value"])
    return dict(as_of=next(iter(matches)).isoformat(),profile=None,positions=positions,
        total=str(sums[1]),purchase_value=str(sums[0]),dividend=str(sums[2]),gain=str(sums[3]),
        by_plan={k:str(v) for k,v in by_plan.items()},by_category={k:str(v) for k,v in by_category.items()},
        health_score=None,validation="reported_totals_reconciled",
        warnings=["Snapshot only. Exact units, ISINs and cash flows are absent. Reported CAGR is not XIRR.",
                  "Unlabelled plans and options require scheme master confirmation."])

def workbook(book,pan):
    candidates=[]
    for sheet in book:
        if sheet.max_row>10000 or sheet.max_column>40:
            raise ValueError("Workbook too large")
        rows=list(sheet.values)
        for idx,row in enumerate(rows[:20]):
            if is_header(row):
                candidates.append((rows[idx+1:], "\n".join(clean(c) for r in rows for c in r[:1])))
                break
    if len(candidates)!=1:
        raise ValueError("Expected exactly one folio-level valuation sheet")
    return data_from_rows(*candidates[0],pan)

def pdf(raw,password,pan):
    rows, summary, all_text, tables = [], [], [], []
    with pdfplumber.open(io.BytesIO(raw),password=password or None) as doc:
        if len(doc.pages)>100:raise ValueError("Too many pages")
        for page in doc.pages:
            text=page.extract_text() or ""
            if not text.strip():raise ValueError("Scanned or empty page")
            all_text.append(text)
            for table in page.extract_tables():
                tables.append(table)
                for i,r in enumerate(table):
                    if is_header(r):
                        rows.extend(table[i+1:])
                        break
                    if is_summary_header(r):
                        summary.extend(table[i+1:])
                        break
    metadata="\n".join(all_text)
    if summary:
        if rows or not SUMMARY_TITLE.search(metadata):
            raise ValueError("Ambiguous report layout")
        dates=set(SUMMARY_DATE.findall(metadata))
        if len(dates)!=1:
            raise ValueError("Missing or inconsistent summary valuation date")
        metadata += "\nPortfolio Valuation Report as on "+next(iter(dates))
        result=data_from_rows(summary_rows(summary),metadata,pan)
        return reported_snapshot(tables,result)
    return data_from_rows(rows,metadata,pan)


SUMMARY_HEADERS = [
    "SCHEME", "AVG. PURCHASE NAV", "PURCHASE VALUE", "CURRENT NAV",
    "CURRENT VALUE", "DIVIDEND", "GAIN", "ABS RET (%)",
    "AVG HOLDING DAYS", "CAGR (%)",
]
SUMMARY_TITLE = re.compile(r"\bPortfolio\s+Valuation\s+Summary\b", re.I)
SUMMARY_DATE = re.compile(r"(?im)^\s*As\s+on\s+(\d{2}[-/]\d{2}[-/]\d{4})\s*$")

def is_summary_header(row):
    return [clean(v).upper() for v in row] == SUMMARY_HEADERS

def summary_rows(rows):
    """Normalize Mint's PDF-specific columns to the common folio layout."""
    result=[]
    ended=False
    for row in rows:
        if not any(clean(v) for v in row) or is_summary_header(row):
            continue
        if len(row)!=10:
            raise ValueError("Unexpected valuation column count")
        name=clean(row[0])
        empty=not any(clean(v) for v in row[1:])
        # The vendor sometimes embeds the SIP heading and footer in a merged
        # cell at the end of the valuation table.
        if ended:
            if empty and name.casefold().startswith(("sip summary", "disclaimer")):
                continue
            raise ValueError("Unexpected row after grand total")
        if empty:
            result.append([name])
            continue
        if name.rstrip(": ").casefold().endswith("total"):
            name=name.rstrip(": ")
            folio=None
            ended=name.casefold()=="grand total"
        else:
            match=re.fullmatch(r"(.+?)\s*\[([0-9][0-9/\- ]*)\]",name)
            if not match:
                raise ValueError("Missing folio in summary")
            name,folio=match.groups()
            folio=folio.strip()
        # The PDF lists absolute return before holding days.
        result.append([name,folio,*row[1:7],row[8],row[7],row[9]])
    return result

def reported_snapshot(tables, result):
    """Capture the vendor-reported lifetime XIRR separately from calculations."""
    snapshots=[]
    for table in tables:
        if len(table)>1 and len(table[0])==2 and clean(table[0][0]).casefold().startswith("investment snapshot since"):
            snapshots.append(table)
    if len(snapshots)>1:
        raise ValueError("Multiple investment snapshots")
    if not snapshots:
        return result
    values={clean(r[0]):r[1] for r in snapshots[0][1:] if len(r)==2}
    value=values.get("Current Value (G)")
    if value is None or abs(signed(value)-D(result["total"]))>D("1"):
        raise ValueError("Snapshot does not match valuation total")
    rate=values.get("Lifetime XIRR")
    if rate is not None and clean(rate) not in ("","-","N/A"):
        result["reported_lifetime_xirr_pct"]=str(signed(rate))
        result["reported_return_source"]="Mint Portfolio Valuation Summary"
    return result
