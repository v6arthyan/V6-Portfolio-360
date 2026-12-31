"""M08: dated, scheme-level look-through of authorised AMC disclosures."""
import csv
import hashlib
import io
import json
from collections import defaultdict
from datetime import date, datetime, timezone
from decimal import Decimal as D, InvalidOperation
from itertools import combinations
import re
import market

SCHEMA = """
CREATE TABLE IF NOT EXISTS disclosure_batches(
 id INTEGER PRIMARY KEY, scheme_key TEXT NOT NULL, scheme TEXT NOT NULL,
 kind TEXT NOT NULL, amc TEXT NOT NULL, nav_batch INTEGER NOT NULL,
 code TEXT NOT NULL, reference_isin TEXT, day TEXT NOT NULL,
 source TEXT NOT NULL, sha TEXT NOT NULL, received TEXT NOT NULL, payload TEXT NOT NULL,
 UNIQUE(scheme_key,day,sha));
CREATE INDEX IF NOT EXISTS disclosure_lookup ON disclosure_batches(day,scheme_key);
"""
LIMIT=2_000_000
MAX_ROWS=1500
MAX_EXPANDED=12000
MAX_AGE=45
FIELDS=["asset","isin","name","sector","market_cap","side","weight_pct","child_batch"]
ASSETS={"equity","debt","cash","fund","other"}
CAPS={"Large","Mid","Small","Other","Unknown"}
ZERO=D(0)


def scheme_key(q):
    if not q.get("kind") or q.get("amc") in (None,"","Unknown") or not q.get("name"):
        return None
    return json.dumps([q["kind"],market.normalize(q["amc"]),market.base_name(q["name"])],separators=(",",":"))


def batch_list(db):
    return [dict(r) for r in db.execute("""SELECT id,scheme,kind,amc,code,reference_isin,day,source,received
        FROM disclosure_batches ORDER BY day DESC,id DESC LIMIT 500""")]


def get_batch(db,bid):
    row=db.execute("SELECT * FROM disclosure_batches WHERE id=?",(bid,)).fetchone()
    return dict(row) if row else None


def parse_rows(raw,kind):
    if not raw or len(raw)>LIMIT:raise ValueError("Invalid disclosure size")
    rows=[];seen=set()
    try:
        reader=csv.DictReader(io.StringIO(raw.decode("utf-8-sig")))
        if reader.fieldnames!=FIELDS:raise ValueError("Invalid CSV headers")
        for r in reader:
            if len(rows)>=MAX_ROWS or set(r)!=set(FIELDS) or any(v is None or len(v)>300 for v in r.values()):
                raise ValueError("Invalid disclosure row")
            r={k:v.strip() for k,v in r.items()}
            asset=r["asset"];isin=r["isin"].upper();name=r["name"];side=r["side"]
            cap=r["market_cap"] or "Unknown";sector=r["sector"] or "Unknown"
            weight=D(r["weight_pct"])
            if asset not in ASSETS or side not in {"long","short"} or not name or not weight.is_finite() or not D("0.000001")<=weight<=D(500):
                raise ValueError("Invalid exposure")
            if asset in {"equity","debt","fund"} and not re.fullmatch(r"[A-Z]{2}[A-Z0-9]{9}[0-9]",isin):
                raise ValueError("Security ISIN required")
            if asset=="equity" and cap not in CAPS:raise ValueError("Invalid cap bucket")
            if asset in {"cash","fund"} and side!="long":raise ValueError("Unsupported short fund/cash exposure")
            child=int(r["child_batch"]) if r["child_batch"] else None
            if child is not None and (asset!="fund" or child<=0):raise ValueError("Invalid linked fund batch")
            # Input must be aggregated by instrument and side; equity
            # derivatives use their underlying equity ISIN and economic weight.
            key=(asset,isin or market.normalize(name),side)
            if key in seen:raise ValueError("Duplicate instrument/side; aggregate first")
            seen.add(key)
            rows.append(dict(asset=asset,isin=isin,name=name,sector=sector if asset=="equity" else "",
                market_cap=cap if asset=="equity" else "",side=side,weight_pct=format(weight.normalize(),"f"),child_batch=child))
        gross=sum(D(r["weight_pct"]) for r in rows)
        if not rows or gross>D(500):raise ValueError("Invalid disclosure gross exposure")
        # Plain long-only portfolios should account for NAV; economic
        # derivative/short exposure is not required to net to 100.
        if kind=="MF" and all(r["side"]=="long" for r in rows) and abs(gross-D(100))>D(".5"):
            raise ValueError("Long-only MF disclosure does not reconcile to NAV")
    except (ValueError,TypeError,InvalidOperation,UnicodeError,csv.Error,OverflowError):
        raise ValueError("Invalid disclosure CSV or weights") from None
    return rows


def install(db,nav_batch,code,day,source,raw):
    if day>date.today() or day<date(1990,1,1) or len(source.strip())<5:raise ValueError("Invalid date/source")
    q=db.execute("""SELECT q.*,b.kind FROM nav_quotes q JOIN nav_batches b ON b.id=q.batch
      WHERE q.batch=? AND q.code=? AND q.day<=? ORDER BY q.day DESC LIMIT 1""",(nav_batch,code,day.isoformat())).fetchone()
    # A NAV master record may postdate a disclosure, particularly when
    # management has only a current master. Permit it for identity, not price.
    if not q:
        q=db.execute("""SELECT q.*,b.kind FROM nav_quotes q JOIN nav_batches b ON b.id=q.batch
          WHERE q.batch=? AND q.code=? ORDER BY q.day LIMIT 1""",(nav_batch,code)).fetchone()
    if not q:raise ValueError("Unknown AMFI code")
    q=dict(q);key=scheme_key(q)
    if not key:raise ValueError("Unconfirmed scheme identity")
    rows=parse_rows(raw,q["kind"])
    for r in rows:
        if r["child_batch"] is None:continue
        child=get_batch(db,r["child_batch"])
        if not child or child["day"]!=day.isoformat() or child["reference_isin"]!=r["isin"] or child["scheme_key"]==key:
            raise ValueError("FoF child requires same-date matching fund ISIN and distinct scheme")
    # Normalize content order and numeric formatting to deduplicate same data.
    canonical=json.dumps(sorted(rows,key=lambda r:(r["asset"],r["isin"],r["name"],r["side"])),sort_keys=True,separators=(",",":"))
    sha=hashlib.sha256(canonical.encode()).hexdigest()
    existing=db.execute("SELECT id FROM disclosure_batches WHERE scheme_key=? AND day=? AND sha=?",(key,day.isoformat(),sha)).fetchone()
    if existing:return existing[0]
    return db.execute("""INSERT INTO disclosure_batches(scheme_key,scheme,kind,amc,nav_batch,code,reference_isin,day,source,sha,received,payload)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?)""",(key,q["name"],q["kind"],q["amc"],nav_batch,code,q["isin"],day.isoformat(),source.strip(),sha,datetime.now(timezone.utc).isoformat(),canonical)).lastrowid


def expand(db,batch,path=(),depth=0,budget=None):
    """Replace long fund positions with linked same-date underlying holdings.
    Unlinked/cyclic paths remain visible as unresolved fund exposure."""
    if budget is None:budget=[MAX_EXPANDED]
    key=batch["scheme_key"]
    if key in path or depth>5:raise ValueError("Look-through depth or cycle")
    rows=[];used={batch["id"]}
    for r in json.loads(batch["payload"]):
        budget[0]-=1
        if budget[0]<0:raise ValueError("Look-through size limit")
        w=D(r["weight_pct"])
        if r["asset"]=="fund" and r["child_batch"]:
            child=get_batch(db,r["child_batch"])
            if child and child["scheme_key"] not in (*path,key) and depth<5 and child["day"]==batch["day"] and child["reference_isin"]==r["isin"]:
                nested,ids=expand(db,child,(*path,key),depth+1,budget)
                used.update(ids)
                rows.extend(dict(x,weight_pct=str(D(x["weight_pct"])*w/100)) for x in nested)
                continue
        rows.append(r)
    return rows,used


def number(d):return round(float(d),6)


def aggregate(rows):
    stocks=defaultdict(lambda:{"long":ZERO,"short":ZERO,"names":set(),"sectors":set(),"caps":set()})
    assets=defaultdict(lambda:{"long":ZERO,"short":ZERO})
    for r in rows:
        w=D(r["weight_pct"]);assets[r["asset"]][r["side"]]+=w
        if r["asset"]=="equity":
            x=stocks[r["isin"]];x[r["side"]]+=w;x["names"].add(r["name"]);x["sectors"].add(r["sector"]);x["caps"].add(r["market_cap"])
    return stocks,assets


def exposure_row(label,long,short,**extra):
    return dict(label=label,long_pct=number(long),short_pct=number(short),net_pct=number(long-short),gross_pct=number(long+short),**extra)


def classify(values):
    return next(iter(values)) if len(values)==1 else "Unknown / conflicting"


def compute(db,data,day,selected=None):
    if not data.get("market") or not data.get("valuation"):raise ValueError("Match holdings first")
    selected=selected or {}
    holding_date=date.fromisoformat(data["as_of"])
    if not 0<=(holding_date-day).days<=MAX_AGE:raise ValueError("Choose disclosure date on or within 45 days before statement")
    total=D(data["total"])
    if total<=0:raise ValueError("Positive portfolio value required")
    groups=data["valuation"]["scheme_groups"]
    matches={m["index"]:m for m in data["market"]["positions"]}
    positive=[(i,g) for i,g in enumerate(groups) if D(g["value"])>0]
    if len(positive)>100:raise ValueError("Maximum 100 positive scheme groups per review")
    if set(selected)-{str(i) for i,_ in positive}:raise ValueError("Invalid selected disclosure group")
    output=[];vectors=[];combined=[];coverage=ZERO;stock_sources=defaultdict(set);sif=[];used=set();budget=[60000]
    for i,g in positive:
        value=D(g["value"]);weight=value/total
        entry=dict(index=i,name=g["name"],weight_pct=number(weight*100),status="Unavailable",batch=None)
        holding_keys={scheme_key(matches.get(j,{})) for j in g["holdings"] if D(data["positions"][j]["value"])>0}
        if len(holding_keys)!=1 or None in holding_keys:
            entry["reason"]="Unconfirmed scheme identity"
        else:
            key=next(iter(holding_keys))
            candidates=[dict(r) for r in db.execute("SELECT * FROM disclosure_batches WHERE scheme_key=? AND day=? ORDER BY id",(key,day.isoformat()))]
            entry["choices"]=[{k:b[k] for k in ("id","source")} for b in candidates]
            chosen=selected.get(str(i))
            if chosen is not None and not any(b["id"]==chosen for b in candidates):raise ValueError("Disclosure selection does not match scheme/date")
            batch=next((b for b in candidates if b["id"]==chosen),None) if chosen is not None else candidates[0] if len(candidates)==1 else None
            if not batch:entry["reason"]="Conflicting disclosures; select source" if candidates else "No disclosure for selected date"
            else:
                rows,ids=expand(db,batch,budget=budget)
                stock,asset=aggregate(rows)
                unresolved=asset["fund"]["long"]
                entry.update(status="Partial" if unresolved else "Covered",batch=batch["id"],source=batch["source"],lookthrough_batches=sorted(ids),
                    unresolved_fund_pct=number(unresolved),equity=exposure_row("Equity",asset["equity"]["long"],asset["equity"]["short"]))
                if unresolved:entry["reason"]="Underlying fund disclosure missing or unresolved"
                else:coverage+=value
                used.update(ids)
                vectors.append((i,g["name"],stock,not bool(unresolved)))
                combined.extend(dict(row,weight_pct=str(D(row["weight_pct"])*weight)) for row in rows)
                for isin,x in stock.items():
                    if x["long"] or x["short"]:stock_sources[isin].add(i)
                if batch["kind"]=="SIF":
                    sif.append(dict(scheme=g["name"],portfolio_weight_pct=number(weight*100),**exposure_row("Equity",asset["equity"]["long"],asset["equity"]["short"])))
        output.append(entry)
    stock,assets=aggregate(combined)
    stocks=[];sectors=defaultdict(lambda:[ZERO,ZERO]);caps=defaultdict(lambda:[ZERO,ZERO])
    for isin,x in stock.items():
        sector=classify(x["sectors"]);cap=classify(x["caps"])
        for b,k in ((sectors,sector),(caps,cap)):
            b[k][0]+=x["long"];b[k][1]+=x["short"]
        stocks.append(exposure_row(classify(x["names"]) if len(x["names"])==1 else isin,x["long"],x["short"],isin=isin,sector=sector,market_cap=cap,scheme_count=len(stock_sources[isin])))
    stocks.sort(key=lambda r:-r["gross_pct"])
    pairs=[]
    for (i,a,x,complete_x),(j,b,y,complete_y) in combinations(vectors,2):
        if not complete_x or not complete_y or not any(r["long"]>0 for r in x.values()) or not any(r["long"]>0 for r in y.values()):continue
        common={k for k in x.keys() & y.keys() if x[k]["long"]>0 and y[k]["long"]>0}
        overlap=sum((min(x[k]["long"],y[k]["long"]) for k in common),ZERO)
        # Overlap is unnormalised common long equity % of each scheme NAV.
        # Leveraged equity exposure can cause it to exceed 100%.
        pairs.append(dict(a=a,b=b,shared_stocks=len(common),overlap_pct=number(overlap)))
    pairs.sort(key=lambda r:-r["overlap_pct"])
    full=coverage==total
    return dict(method="M08.1",statement_date=data["as_of"],disclosure_date=day.isoformat(),
        covered_value=str(coverage),portfolio_value=str(total),coverage_pct=number(coverage/total*100),complete=full,groups=output,batches=sorted(used),
        stocks=stocks[:100],stock_count=len(stocks),duplicate_stock_count=sum(s["scheme_count"]>1 for s in stocks),
        top_5_long_pct=number(sum(D(str(r["long_pct"])) for r in sorted(stocks,key=lambda r:-r["long_pct"])[:5])),
        sectors=[exposure_row(k,*v) for k,v in sorted(sectors.items(),key=lambda x:-sum(x[1]))],
        market_caps=[exposure_row(k,*v) for k,v in sorted(caps.items(),key=lambda x:-sum(x[1]))],
        assets=[exposure_row(k,v["long"],v["short"]) for k,v in sorted(assets.items()) if v["long"] or v["short"]],
        pairs=pairs[:100],pair_count=len(pairs),sif=sif,
        notice="Look-through weights use original statement values; disclosures share one date. Exposures are % of original portfolio NAV, not rescaled for missing schemes. Pair overlap is sum of minimum common long equity weights (% of each scheme NAV), not equity-normalised. Shorts are shown separately; gross=long+short and net=long−short. Data is management-attested, not independently verified.")
