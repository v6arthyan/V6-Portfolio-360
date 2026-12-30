"""Versioned public AMFI NAV data. No investor data leaves the server."""
from collections import defaultdict
from datetime import date, datetime, timezone, timedelta
from decimal import Decimal, InvalidOperation
import hashlib
import re
from urllib.request import Request, urlopen
from urllib.parse import urlparse

URLS = {
    "MF": "https://portal.amfiindia.com/spages/NAVAll.txt",
    "SIF": "https://portal.amfiindia.com/spages/SIF_NAVAll.txt",
}
BASE = ["scheme code", "isin div payout/ isin growth", "isin div reinvestment", "scheme name"]
TAIL = ["net asset value", "date"]
LIMIT = 10_000_000
SCHEMA = """
CREATE TABLE IF NOT EXISTS nav_batches(
 id INTEGER PRIMARY KEY, kind TEXT NOT NULL, sha TEXT NOT NULL, received TEXT NOT NULL,
 min_date TEXT NOT NULL, max_date TEXT NOT NULL, rows INTEGER NOT NULL,
 origin TEXT NOT NULL, UNIQUE(kind,sha)
);
CREATE TABLE IF NOT EXISTS nav_quotes(
 batch INTEGER NOT NULL REFERENCES nav_batches(id), code TEXT NOT NULL, day TEXT NOT NULL,
 amc TEXT NOT NULL, category TEXT NOT NULL, name TEXT NOT NULL, plan TEXT NOT NULL,
 option TEXT NOT NULL, isin TEXT, reinvest_isin TEXT, nav TEXT NOT NULL,
 PRIMARY KEY(batch,code,day)
);
CREATE INDEX IF NOT EXISTS quote_dates ON nav_quotes(batch,day);
CREATE TABLE IF NOT EXISTS nav_heads(kind TEXT PRIMARY KEY, batch INTEGER REFERENCES nav_batches(id));
"""

def normalize(s):
    return " ".join(re.findall(r"[a-z0-9]+",s.casefold()))

def plan(s):
    n=normalize(s)
    if re.search(r"\bdirect\b",n):return "Direct"
    if re.search(r"\b(reg|regular)\b",n):return "Regular"
    return "Unknown"

def option(s):
    n=normalize(s)
    if re.search(r"\b(idcw|dividend)\b|income distribution",n):return "IDCW"
    if re.search(r"\bgrowth\b|\bg\b$",n):return "Growth"
    return "Unknown"

def base_name(s):
    # Strip only conventional plan/option suffixes. Do not infer a plan.
    n=normalize(s)
    while True:
        m=re.sub(r"\s+(?:direct plan|regular plan|reg plan|direct|regular|reg|growth option|growth|idcw option|idcw|g|plan)$","",n)
        if m==n:return n
        n=m

def isin(s):
    s=s.strip().upper()
    if s in ("","-","NA","N/A"):return None
    if not re.fullmatch(r"[A-Z]{2}[A-Z0-9]{9}[0-9]",s):return None
    return s

def parse(raw,kind):
    if kind not in URLS or not raw or len(raw)>LIMIT:
        raise ValueError("Invalid feed")
    rows=[];seen=set();amc=category="";header=None
    for line in raw.decode("utf-8-sig").splitlines():
        line=line.strip()
        if not line:continue
        cells=[x.strip() for x in line.split(";")]
        if header is None:
            header=[x.casefold() for x in cells]
            if header not in (BASE+TAIL,BASE+["plan","option"]+TAIL):
                raise ValueError("Unknown AMFI header")
            continue
        if len(cells)==1:
            if re.match(r"^(?:Open|Close|Interval)\s",line,re.I) and "scheme" in line.casefold():
                category=line;amc="Unknown"
            else:amc=line
            continue
        if len(cells)!=len(header):raise ValueError("Malformed NAV row")
        code,first,second,name=cells[:4]
        if not re.fullmatch(r"\d+" if kind=="MF" else r"SIF-\d+",code) or not name or not amc or not category:
            raise ValueError("Invalid scheme record")
        # Explicit blank plan/option in new format remains unknown.
        p,o=(plan(cells[4]),option(cells[5])) if len(cells)==8 else (plan(name),option(name))
        try:
            n=Decimal(cells[-2]);day=datetime.strptime(cells[-1],"%d-%b-%Y").date()
        except (InvalidOperation,ValueError):raise ValueError("Invalid NAV or date") from None
        if not n.is_finite() or not 0<=n<Decimal("1e12") or not date(1990,1,1)<=day<=date.today():
            raise ValueError("Invalid NAV or date")
        key=(code,day.isoformat())
        if key in seen:raise ValueError("Duplicate NAV key")
        seen.add(key)
        rows.append((*key,amc,category,name,p,o,isin(first),isin(second),str(n)))
    if not rows:raise ValueError("Empty feed")
    return rows

def fetch(kind):
    req=Request(URLS[kind],headers={"User-Agent":"V6-Portfolio-360 NAV refresh/1.0"})
    with urlopen(req,timeout=25) as r:
        if r.geturl()!=URLS[kind] or urlparse(r.geturl()).scheme!="https":
            raise ValueError("Unexpected feed URL")
        data=r.read(LIMIT+1)
    if len(data)>LIMIT:raise ValueError("Feed exceeds limit")
    return data

def install(db,kind,raw,origin="download",historical=False):
    rows=parse(raw,kind)
    days=[r[1] for r in rows]
    max_date=max(days);min_date=min(days)
    current=db.execute("SELECT b.id,b.max_date,b.rows FROM nav_heads h JOIN nav_batches b ON h.batch=b.id WHERE h.kind=?",(kind,)).fetchone()
    # Protect the latest dataset against stale or truncated downloads. Historical
    # uploads never change the latest pointer.
    min_rows=1000 if kind=="MF" else 20
    if not historical and (len(rows)<min_rows or (current and (max_date<current[1] or len(rows)<current[2]*0.75))):
        raise ValueError("Incomplete or stale latest feed")
    sha=hashlib.sha256(raw).hexdigest()
    existing=db.execute("SELECT id FROM nav_batches WHERE kind=? AND sha=?",(kind,sha)).fetchone()
    if existing:bid=existing[0]
    else:
        bid=db.execute("INSERT INTO nav_batches(kind,sha,received,min_date,max_date,rows,origin) VALUES(?,?,?,?,?,?,?)",
            (kind,sha,datetime.now(timezone.utc).isoformat(),min_date,max_date,len(rows),origin)).lastrowid
        db.executemany("INSERT INTO nav_quotes(batch,code,day,amc,category,name,plan,option,isin,reinvest_isin,nav) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
            [(bid,*r) for r in rows])
    if not historical:
        db.execute("INSERT INTO nav_heads VALUES(?,?) ON CONFLICT(kind) DO UPDATE SET batch=excluded.batch",(kind,bid))
    return bid

def status(db):
    return [dict(r) for r in db.execute("""SELECT b.id,b.kind,b.received,b.min_date,b.max_date,b.rows,b.origin
        FROM nav_heads h JOIN nav_batches b ON h.batch=b.id ORDER BY b.kind""")]

def quotes(db,batches,target):
    # Latest observation per code in each explicitly chosen immutable batch,
    # never later than the selected review date.
    result=[]
    for bid in batches:
        result.extend(dict(r) for r in db.execute("""SELECT q.*,b.kind FROM nav_quotes q JOIN nav_batches b ON q.batch=b.id
        WHERE q.batch=? AND q.day<=? AND q.day=(SELECT max(x.day) FROM nav_quotes x WHERE x.batch=q.batch AND x.code=q.code AND x.day<=?)""",(bid,target,target)))
    return result

def match_positions(positions,rows,target):
    by_isin=defaultdict(list);by_name=defaultdict(list)
    for q in rows:
        for i in {q["isin"],q["reinvest_isin"]}-{None}:by_isin[i].append(q)
        if q["plan"]!="Unknown" and q["option"]!="Unknown":
            by_name[(base_name(q["name"]),q["plan"],q["option"])].append(q)
    results=[]
    for index,p in enumerate(positions):
        identifier=p.get("isin")
        if identifier:
            candidates=by_isin.get(identifier,[])
        elif p.get("plan") in ("Regular","Direct") and p.get("option") in ("Growth","IDCW"):
            candidates=by_name.get((base_name(p["scheme"]),p["plan"],p["option"]),[])
        else:candidates=[]
        # An exact ISIN must not conflict with an explicitly supplied plan/option.
        valid=[q for q in candidates if all(p.get(k) in (None,"","Unknown",q[k]) or q[k]=="Unknown" for k in ("plan","option"))]
        if len(valid)!=1:
            results.append(dict(index=index,scheme=p["scheme"],status="ambiguous" if candidates else "unmatched",candidate_count=len(candidates)))
            continue
        q=valid[0]
        age=(date.fromisoformat(target)-date.fromisoformat(q["day"])).days
        # Keep original valuation; value only real units with sufficiently recent
        # NAV, no invented units from snapshots and no silent stale valuation.
        valuation=None
        if p.get("units") is not None and age<=7 and Decimal(q["nav"])>0:
            units=Decimal(str(p["units"]))
            if units.is_finite() and units>=0:
                valuation=str((units*Decimal(q["nav"])).quantize(Decimal(".01")))
        results.append(dict(index=index,scheme=p["scheme"],status="unavailable" if Decimal(q["nav"])==0 else "stale" if age>7 else "matched",
            method="ISIN" if identifier else "exact_name_plan_option",batch=q["batch"],kind=q["kind"],code=q["code"],name=q["name"],
            amc=q["amc"],category=q["category"],plan=q["plan"],option=q["option"],nav=q["nav"] if Decimal(q["nav"])>0 else None,nav_date=q["day"],
            nav_age_days=age,statement_value=p["value"],indicative_value=valuation))
    return results
