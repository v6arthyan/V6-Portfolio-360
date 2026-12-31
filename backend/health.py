"""M09: internal, versioned review rubric, not an investment recommendation."""
import json
import math
from datetime import datetime, timezone
from decimal import Decimal as D

SCHEMA="""
CREATE TABLE IF NOT EXISTS health_policies(
 id INTEGER PRIMARY KEY, name TEXT NOT NULL, period TEXT NOT NULL,
 rules TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL
);
"""
LABELS={
    "scheme_concentration":"Largest scheme weight",
    "stock_concentration":"Top five long-stock exposure",
    "overlap":"Highest comparable long-stock overlap",
    "performance":"Benchmark-relative scheme performance",
    "risk_alignment":"Net equity deviation from agreed range",
}
# Editable examples, never active until management deliberately approves a policy.
DEFAULT={
    "scheme_concentration":{"weight":20,"good":25,"watch":40},
    "stock_concentration":{"weight":20,"good":25,"watch":40},
    "overlap":{"weight":15,"good":25,"watch":50},
    "performance":{"weight":25,"good":0,"watch":3},
    "risk_alignment":{"weight":20,"good":0,"watch":5},
}


def validate(rules,period):
    if period not in {"1Y","3Y","5Y"} or set(rules)!=set(LABELS):raise ValueError("Invalid scoring parameters")
    out={}
    for key,r in rules.items():
        if not isinstance(r,dict) or set(r)!={"weight","good","watch"}:raise ValueError("Invalid scoring rule")
        w,g,b=r["weight"],r["good"],r["watch"]
        if type(w)!=int or not 0<=w<=100 or any(type(x) not in (int,float) or not 0<=x<=500 or not math.isfinite(x) for x in (g,b)) or g>b:
            raise ValueError("Weights must be integers; thresholds must be finite, nonnegative and ordered")
        if key=="scheme_concentration" and b>100:raise ValueError("Scheme concentration threshold cannot exceed 100%")
        out[key]={"weight":w,"good":g,"watch":b}
    if sum(x["weight"] for x in out.values())!=100:raise ValueError("Enabled component weights must total 100")
    return out


def create(db,name,period,rules,actor):
    if not name.strip() or len(name)>120:raise ValueError("Invalid policy name")
    r=validate(rules,period)
    return db.execute("INSERT INTO health_policies(name,period,rules,created_by,created_at) VALUES(?,?,?,?,?)",
        (name.strip(),period,json.dumps(r),actor,datetime.now(timezone.utc).isoformat())).lastrowid


def policy(db,pid):
    r=db.execute("SELECT * FROM health_policies WHERE id=?",(pid,)).fetchone()
    if not r:return None
    item=dict(r);item["rules"]=json.loads(item["rules"])
    return item


def policies(db):
    return [policy(db,r["id"]) for r in db.execute("SELECT id FROM health_policies ORDER BY id DESC LIMIT 100")]


def grade(x,r):
    return 100 if x<=r["good"] else 50 if x<=r["watch"] else 0


def label(score):
    return "Within rule" if score==100 else "Monitor" if score==50 else "Review flag" if score==0 else "Mixed observations"


def rounded(x):return round(float(x),4)


def finite(x):
    return type(x) in (int,float) and math.isfinite(x)


def compute(data,policy,risk_target=None):
    rules=validate(policy["rules"],policy["period"])
    total=D(data["total"])
    if total<=0 or not data.get("valuation"):raise ValueError("Positive reconciled valuation required")
    groups=data["valuation"]["scheme_groups"];positive=[(i,g) for i,g in enumerate(groups) if D(g["value"])>0]
    if not positive or sum(D(g["value"]) for _,g in positive)!=total:raise ValueError("Scheme values must reconcile to original statement")
    if risk_target is not None:
        lo,hi,source=risk_target["min_equity_pct"],risk_target["max_equity_pct"],risk_target["source"]
        if not finite(lo) or not finite(hi) or not -500<=lo<=hi<=500 or not source.strip():raise ValueError("Invalid agreed net equity range")
    components=[];scheme_rows=[];flags=[]
    def add(key,metric,reason,detail="",coverage=None,score=None,available=False):
        r=rules[key]
        if not r["weight"]:status="Disabled";score=None
        elif not available:status="Unavailable";score=None
        else:
            score=grade(metric,r) if score is None else score
            status=label(score)
        components.append(dict(key=key,label=LABELS[key],weight=r["weight"],good=r["good"],watch=r["watch"],
            metric=metric,score=score,status=status,reason=reason,detail=detail,coverage_pct=coverage))
        if r["weight"] and status not in ("Within rule","Disabled"):
            flags.append(dict(component=LABELS[key],status=status,observation=reason if status=="Unavailable" else detail))
    # Largest confirmed scheme; provisional names can conceal concentration.
    maxg=max(positive,key=lambda t:D(t[1]["value"]))[1]
    confirmed=sum(D(g["value"]) for _,g in positive if g["identity"]=="AMFI")
    max_pct=rounded(D(maxg["value"])/total*100)
    add("scheme_concentration",max_pct if confirmed==total else None,"All positive holdings require confirmed scheme identities",
        f"{maxg['name']} represents {max_pct:.2f}% of statement value",rounded(confirmed/total*100),available=confirmed==total)

    ex=data.get("exposure") or {}
    full=ex.get("complete") is True and ex.get("statement_date")==data["as_of"]
    ex_cov=ex.get("coverage_pct",0)
    top=ex.get("top_5_long_pct")
    add("stock_concentration",top if full and finite(top) else None,"Complete same-date look-through required",
        f"Top five long equity stocks represent {top:.2f}% of original statement value" if full and finite(top) else "",ex_cov,available=full and finite(top))
    pairs=ex.get("pairs",[])
    top_pair=max(pairs,key=lambda p:p["overlap_pct"]) if pairs else None
    overlap=top_pair["overlap_pct"] if top_pair and full else None
    add("overlap",overlap,"Complete look-through and at least two comparable equity-bearing schemes required",
        f"{top_pair['a']} / {top_pair['b']}: {overlap:.2f}% common long equity NAV weight" if overlap is not None else "",ex_cov,available=finite(overlap))

    # Weight plan diagnostics by statement value, not plan count, preserving
    # separate NAVs while presenting one row for each consolidated scheme.
    perf=data.get("performance") or {}
    pg=perf.get("groups",[])
    same_date=perf.get("as_of")==data["as_of"] and len(pg)==len(groups)
    matches={m["index"]:m for m in (data.get("market") or {}).get("positions",[])}
    perf_covered=D(0);weighted_points=D(0);weighted_shortfall=D(0)
    period=policy["period"]
    for gi,g in positive:
        value=D(g["value"])
        covered=D(0);points=D(0);shortfall=D(0);observations=[]
        group_perf=pg[gi] if same_date and pg[gi]["name"]==g["name"] else {}
        plan_rows={str(p["code"]):p for p in group_perf.get("plans",[]) if p.get("code")}
        for idx in g["holdings"]:
            holding=data["positions"][idx];v=D(holding["value"])
            if v<=0:continue
            match=matches.get(idx,{})
            p=plan_rows.get(str(match.get("code")),{})
            ret=p.get("comparisons",{}).get(period,{}).get("excess_pp")
            if not group_perf.get("benchmark") or match.get("status")!="matched" or not finite(ret):
                observations.append(dict(plan=match.get("plan",holding.get("plan","Unknown")),code=match.get("code"),excess_pp=None,status="Unavailable"))
                continue
            # Outperformance is not penalised; underperformance is measured
            # as positive percentage-point shortfall, not a return forecast.
            loss=max(0,-ret);s=grade(loss,rules["performance"])
            covered+=v;points+=v*D(s);shortfall+=v*D(str(loss))
            observations.append(dict(plan=match.get("plan",holding.get("plan","Unknown")),code=match.get("code"),excess_pp=ret,status=label(s)))
        score=rounded(points/value) if covered==value else None
        if not rules["performance"]["weight"]:status="Disabled";score=None
        else:status=label(score) if score is not None else "Unavailable"
        scheme_rows.append(dict(name=g["name"],weight_pct=rounded(value/total*100),score=score,status=status,
            coverage_pct=rounded(covered/value*100),benchmark=group_perf.get("benchmark",{}).get("name") if group_perf.get("benchmark") else None,plans=observations))
        perf_covered+=covered;weighted_points+=points;weighted_shortfall+=shortfall
    perf_full=perf_covered==total
    performance_score=rounded(weighted_points/total) if perf_full else None
    mean_shortfall=rounded(weighted_shortfall/total) if perf_full else None
    add("performance",mean_shortfall,"All positive holdings need same-statement-date selected-period Growth NAV and appropriate TRI comparisons",
        f"{period} plan-level rubric grades weighted by statement values; weighted annualised shortfall {mean_shortfall:.2f} pp" if perf_full else "",rounded(perf_covered/total*100),
        score=performance_score,available=perf_full)
    equity=next((x["net_pct"] for x in ex.get("assets",[]) if x["label"]=="equity"),0) if full else None
    drift=None
    if risk_target is not None and finite(equity):
        drift=rounded(max(lo-equity,equity-hi,0))
    add("risk_alignment",drift,"Complete look-through and an explicitly agreed net equity range required",
        f"Net equity {equity:.2f}%; agreed {lo:.2f}–{hi:.2f}%; outside range by {drift:.2f} pp" if drift is not None else "",ex_cov,available=drift is not None)
    covered_weight=sum(x["weight"] for x in components if x["score"] is not None)
    score=rounded(sum(D(str(x["score"]))*D(x["weight"]) for x in components if x["score"] is not None)/100) if covered_weight==100 else None
    return dict(method="M09.1",as_of=data["as_of"],policy=policy,risk_target=risk_target,score=score,
        available_weight=covered_weight,components=components,schemes=scheme_rows,flags=flags,
        notice="Internal diagnostic rubric only. 100/50/0 threshold grades; performance is value-weighted across held plans. Missing enabled components withhold the overall score, never rescale other weights. No buy/sell recommendation, risk forecast, suitability certification or regulatory rating.")
