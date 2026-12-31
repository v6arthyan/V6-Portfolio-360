"""M07: historical plan-NAV and explicitly selected total-return benchmark analytics.
No proxy data, extrapolation, or investor return estimates.
"""
from bisect import bisect_right
from calendar import monthrange
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation
import csv, hashlib, io, math, statistics

SCHEMA = """
CREATE INDEX IF NOT EXISTS nav_code_day ON nav_quotes(code,day);
CREATE TABLE IF NOT EXISTS benchmark_batches(
 id INTEGER PRIMARY KEY, name TEXT NOT NULL, source TEXT NOT NULL, sha TEXT NOT NULL,
 min_date TEXT NOT NULL, max_date TEXT NOT NULL, rows INTEGER NOT NULL,
 received TEXT NOT NULL, UNIQUE(name,source,sha));
CREATE TABLE IF NOT EXISTS benchmark_quotes(
 batch INTEGER NOT NULL REFERENCES benchmark_batches(id), day TEXT NOT NULL,
 level TEXT NOT NULL, PRIMARY KEY(batch,day));
"""
PERIODS = {"1M":1,"3M":3,"6M":6,"1Y":12,"3Y":36,"5Y":60}
LIMIT = 2_000_000
METHOD = "M07.1"


def import_benchmark(db, name, source, raw):
    # Management attests these are licensed INR total-return index levels.
    # No automatic download or price-index substitution.
    if not raw or len(raw)>LIMIT or not name.strip() or not source.strip():
        raise ValueError("Missing or oversized benchmark data")
    try:
        reader=csv.DictReader(io.StringIO(raw.decode("utf-8-sig")))
        if reader.fieldnames != ["date","level"]: raise ValueError("CSV must contain date,level")
        rows={}
        for row in reader:
            if set(row)!={"date","level"}: raise ValueError("Invalid CSV row")
            day=date.fromisoformat(row["date"])
            n=Decimal(row["level"])
            if not date(1990,1,1)<=day<=date.today() or not n.is_finite() or not Decimal("0.00000001")<=n<Decimal("1e12") or day in rows:
                raise ValueError("Invalid date, value or duplicate")
            rows[day]=str(n)
        if len(rows)<2: raise ValueError("Need at least two observations")
    except (ValueError, TypeError, InvalidOperation, UnicodeError, csv.Error, OverflowError):
        raise ValueError("Invalid benchmark CSV") from None
    name,source=name.strip(),source.strip()
    sha=hashlib.sha256(raw).hexdigest()
    old=db.execute("SELECT id FROM benchmark_batches WHERE name=? AND source=? AND sha=?",(name,source,sha)).fetchone()
    if old:return old[0]
    bid=db.execute("INSERT INTO benchmark_batches(name,source,sha,min_date,max_date,rows,received) VALUES(?,?,?,?,?,?,?)",
                   (name,source,sha,min(rows).isoformat(),max(rows).isoformat(),len(rows),datetime.now(timezone.utc).isoformat())).lastrowid
    db.executemany("INSERT INTO benchmark_quotes VALUES(?,?,?)",[(bid,d.isoformat(),v) for d,v in rows.items()])
    return bid


def benchmarks(db):
    return [dict(r) for r in db.execute("SELECT * FROM benchmark_batches ORDER BY id DESC LIMIT 200")]


def months_back(day,n):
    y,m=divmod(day.year*12+day.month-1-n,12)
    return date(y,m+1,min(day.day,monthrange(y,m+1)[1]))


def point(series,day):
    # Prior observation only; no interpolation or forward look. Seven calendar
    # days permits weekends & holidays, excludes stale observations.
    dates,values=series
    i=bisect_right(dates,day)-1
    return (dates[i],values[i]) if i>=0 and (day-dates[i]).days<=7 else None


def ret(a,b,annual=False):
    if not a or not b or b[0]<=a[0]:return None
    ratio=b[1]/a[1]
    if annual:ratio=ratio**(365.25/(b[0]-a[0]).days)
    return round((ratio-1)*100,2)


def monthly(series,end,n):
    pts=[point(series,months_back(end,i)) for i in range(n,-1,-1)]
    if any(p is None for p in pts) or len({p[0] for p in pts})!=len(pts):return None
    return pts


def metrics(series,target,benchmark=None):
    end=point(series,target)
    returns={};comparisons={}
    for key,num in PERIODS.items():
        start=point(series,months_back(target,num))
        value=ret(start,end,num>=12)
        returns[key]={"value":value,"start":start[0].isoformat() if value is not None else None,"end":end[0].isoformat() if value is not None else None}
        # Compare only identical observation dates, using exact intersection
        # rather than a benchmark observed on a different date.
        if value is not None and benchmark:
            bd,bv=benchmark
            bm=dict(zip(bd,bv))
            if start[0] in bm and end[0] in bm:
                bret=ret((start[0],bm[start[0]]),(end[0],bm[end[0]]),num>=12)
                comparisons[key]={"benchmark":bret,"excess_pp":round(value-bret,2)}
    pts=monthly(series,target,36)
    risk={"volatility_pct":None,"monthly_max_drawdown_pct":None,"rolling_1y":None}
    if pts:
        values=[v for _,v in pts]
        changes=[b/a-1 for a,b in zip(values,values[1:])]
        risk["volatility_pct"]=round(statistics.stdev(changes)*math.sqrt(12)*100,2)
        peak=values[0];dd=0
        for v in values:
            peak=max(peak,v);dd=min(dd,v/peak-1)
        risk["monthly_max_drawdown_pct"]=round(dd*100,2)
        rr=[ret(pts[i-12],pts[i],True) for i in range(12,len(pts))]
        risk["rolling_1y"]={"count":len(rr),"min":min(rr),"median":round(statistics.median(rr),2),"max":max(rr),"positive_pct":round(sum(v>0 for v in rr)/len(rr)*100,2)}
    return {"returns":returns,"comparisons":comparisons,"risk":risk,
            "observation_count":len(series[0]),"first_date":series[0][0].isoformat() if series[0] else None,
            "last_date":series[0][-1].isoformat() if series[0] else None}


def nav_series(db,match,target):
    # Anchor to the exact previously matched quote. History is restricted to
    # same kind/code/plan/option and exact ISIN; reject conflicting duplicates.
    anchor=db.execute("SELECT * FROM nav_quotes WHERE batch=? AND code=? AND day=?",(match["batch"],match["code"],match["nav_date"])).fetchone()
    if not anchor or not anchor["isin"] or anchor["option"]!="Growth" or anchor["plan"] not in ("Direct","Regular"):
        return None,[],"Growth plan with verified ISIN required"
    # Limit history to the five-year window plus one month for boundary dates.
    rows=db.execute("""SELECT q.day,q.nav,q.batch,q.isin,q.plan,q.option,q.amc
      FROM nav_quotes q JOIN nav_batches b ON b.id=q.batch
      WHERE b.kind=? AND q.code=? AND q.day BETWEEN ? AND ?
      ORDER BY q.day""",(match["kind"],match["code"],months_back(target,61).isoformat(),target.isoformat()))
    by_day={};batches=set()
    for r in rows:
        if (r["isin"],r["plan"],r["option"],r["amc"])!=(anchor["isin"],anchor["plan"],anchor["option"],anchor["amc"]):
            continue
        n=Decimal(r["nav"])
        if n<Decimal("0.00000001"):continue
        day=date.fromisoformat(r["day"])
        if day in by_day and by_day[day]!=n:return None,[],"Conflicting historical NAV observations"
        by_day[day]=n;batches.add(r["batch"])
    days=sorted(d for d in by_day if d<=target)
    return (days,[float(by_day[d]) for d in days]),sorted(batches),None


def compute(db,data,mapping):
    market=data["market"];target=date.fromisoformat(market["target"])
    groups=data["valuation"]["scheme_groups"]
    result=[]
    for gi,g in enumerate(groups):
        selected=mapping.get(str(gi))
        bench=None; metadata=None
        if selected:
            metadata=dict(db.execute("SELECT * FROM benchmark_batches WHERE id=?",(selected,)).fetchone())
            rows=list(db.execute("SELECT day,level FROM benchmark_quotes WHERE batch=? AND day<=? ORDER BY day",(selected,target.isoformat())))
            bench=([date.fromisoformat(r["day"]) for r in rows],[float(r["level"]) for r in rows])
        plans=[]; seen=set()
        for i in g["holdings"]:
            m=market["positions"][i]
            if m.get("code"):
                key=(m.get("kind"),m["code"])
                if key in seen:continue
                seen.add(key)
            p={"scheme":m.get("name",m["scheme"]),"plan":m.get("plan",data["positions"][i].get("plan")),"code":m.get("code"),"option":m.get("option"),"batches":[]}
            if m["status"]!="matched":
                p["reason"]="Resolve or refresh NAV matching first"
            else:
                series,batches,reason=nav_series(db,m,target)
                p["batches"]=batches
                if series is not None:
                    p.update(metrics(series,target,bench))
                    if not any(r["value"] is not None for r in p["returns"].values()):
                        p["reason"]="Insufficient dated NAV history"
                else:p["reason"]=reason
            plans.append(p)
        result.append({"name":g["name"],"weight_pct":g["weight_pct"],"benchmark":metadata,"plans":plans})
    return {"method":METHOD,"as_of":target.isoformat(),"groups":result,
            "notice":"Growth NAV returns, not investor XIRR. 1–6 months absolute; 1–5 years annualised. 36-month risk uses monthly observations; rolling 1-year uses 25 overlapping windows. IDCW and missing or conflicting data are withheld. Benchmarks are reviewer-selected INR total-return series imported by management; comparisons require matching observation dates."}
