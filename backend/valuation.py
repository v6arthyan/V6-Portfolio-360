"""M06: statement-date holdings and reported-amount cash-flow accounting.
No tax estimates, invented lots, or guessed switch pairings.
"""
from collections import Counter, defaultdict, deque
from datetime import date
from decimal import Decimal as D
from market import base_name, normalize

ZERO=D(0)
UNIT_TOL=D(".001")
IN_TYPES={"PURCHASE","PURCHASE_SIP","SWITCH_IN","DIVIDEND_REINVEST"}
OUT_TYPES={"REDEMPTION","SWITCH_OUT"}
FEES={"STAMP_DUTY_TAX","STT_TAX","TDS_TAX"}
MONEY_TYPES=IN_TYPES|OUT_TYPES|{"DIVIDEND_PAYOUT"}|FEES
NEUTRAL={"MISC"}

def amount(x):
    n=D(str(x))
    if not n.is_finite() or abs(n)>=D("1e16"):raise ValueError("Invalid transaction value")
    return n

def fmt(x):
    return str(x.quantize(D(".01")))

def optional_total(items):
    return None if any(x is None for x in items) else fmt(sum((amount(x) for x in items),ZERO))

def xirr(flows):
    """Conventional one-sign-change cash flows only, annualized Actual/365."""
    series=defaultdict(D)
    for day,cash in flows:series[date.fromisoformat(day)]+=amount(cash)
    ordered=sorted((d,v) for d,v in series.items() if v)
    if len(ordered)<2 or ordered[0][1]>=0 or ordered[-1][1]<=0:return None
    if sum((a<0)!=(b<0) for (_,a),(_,b) in zip(ordered,ordered[1:]))!=1:return None
    def f(rate):return sum(float(v)*pow(1+rate,-(d-ordered[0][0]).days/365) for d,v in ordered)
    try:
        lo,hi=-.99,100
        if f(lo)<0 or f(hi)>0:return None
        for _ in range(100):
            m=(lo+hi)/2
            if f(m)>0:lo=m
            else:hi=m
        return round((lo+hi)/2*100,4)
    except OverflowError:return None

def months_between(first,last):
    y,m=map(int,first.split("-"));end=tuple(map(int,last.split("-")))
    result=[]
    while (y,m)<=end:
        result.append(f"{y:04}-{m:02}")
        y,m=(y+1,1) if m==12 else (y,m+1)
    return result

def ledger(position, as_of):
    """Reconcile a single folio/ISIN. Use reported transaction amounts as
    acquisition/proceeds, retaining separately reported charges without adding
    them to cash flows, as duplicate fee inclusion cannot be inferred.
    """
    tx=position.get("transactions")
    if tx is None:
        return {"status":"unavailable","reasons":["No detailed transaction ledger"],"remaining_cost":None,
          "realised_gain":None,"unrealised_gain":None,"distributions":None,"external_flows":None,
          "switches":[],"sip_months":{},"charges":None,"fifo_lots":None,"holding_xirr_pct":None}
    reasons=[];lots=deque();balance=amount(position["opening_units"])
    if balance!=0:reasons.append("Opening balance is nonzero; original lots absent")
    closing=amount(position["units"]);value=amount(position["value"])
    realised=ZERO;distributed=ZERO;fees=defaultdict(D);sip=defaultdict(D)
    purchases=ZERO;redemptions=ZERO;switch_in=ZERO;switch_out=ZERO;reinvest=ZERO
    external=[];holding_flows=[];switches=[]
    prior=None
    for t in tx:
        typ=t["type"];day=date.fromisoformat(t["date"]);cash=amount(t["amount"]) if t["amount"] is not None else None
        u=amount(t["units"]) if t["units"] is not None else ZERO
        if day>date.fromisoformat(as_of) or (prior and day<prior):
            reasons.append("Transaction date order or cutoff mismatch")
        prior=day
        if typ in IN_TYPES:
            if cash is None or cash<=0 or u<=0:
                reasons.append("Invalid purchase or reinvestment")
            else:
                lots.append([day.isoformat(),u,cash])
                if typ in ("PURCHASE","PURCHASE_SIP"):
                    purchases+=cash; external.append((day.isoformat(),-cash));holding_flows.append((day.isoformat(),-cash))
                    if typ=="PURCHASE_SIP":sip[day.isoformat()[:7]]+=cash
                elif typ=="SWITCH_IN":
                    switch_in+=cash;switches.append((day.isoformat(),"in",cash));holding_flows.append((day.isoformat(),-cash))
                else:reinvest+=cash
        elif typ in OUT_TYPES:
            if cash is None or cash>=0 or u>=0:
                reasons.append("Invalid redemption or switch out")
            else:
                proceeds=-cash;need=-u;cost=ZERO
                while need>0 and lots:
                    lot=lots[0];take=min(need,lot[1])
                    part=lot[2]*take/lot[1]
                    cost+=part;lot[1]-=take;lot[2]-=part;need-=take
                    if lot[1]==0:lots.popleft()
                if need>UNIT_TOL:reasons.append("Redemption exceeds known lots")
                realised+=proceeds-cost
                if typ=="REDEMPTION":
                    redemptions+=proceeds;external.append((day.isoformat(),proceeds))
                else:
                    switch_out+=proceeds;switches.append((day.isoformat(),"out",proceeds))
                holding_flows.append((day.isoformat(),proceeds))
        elif typ=="DIVIDEND_PAYOUT":
            if cash is None or cash==0 or u!=0:reasons.append("Invalid distribution entry")
            else:
                distributed+=abs(cash);external.append((day.isoformat(),abs(cash)));holding_flows.append((day.isoformat(),abs(cash)))
        elif typ=="BONUS":
            if u<=0 or cash not in (None,ZERO):reasons.append("Unsupported bonus entry")
            else:lots.append([day.isoformat(),u,ZERO])
        elif typ in FEES:
            if u!=0 or cash is None:reasons.append("Unsupported charge entry")
            else:fees[typ]+=abs(cash)
        elif typ in NEUTRAL and cash in (None,ZERO) and u==0:
            pass
        else:reasons.append("Unsupported transaction: "+typ)
        balance+=u
        if balance < -UNIT_TOL or (t.get("balance") is not None and abs(balance-amount(t["balance"]))>UNIT_TOL):
            reasons.append("Transaction unit balance mismatch")
    if abs(balance-closing)>UNIT_TOL:reasons.append("Closing units mismatch")
    if abs(sum((l[1] for l in lots),ZERO)-closing)>UNIT_TOL:
        reasons.append("Remaining lot units mismatch")
    complete=not reasons and bool(tx)
    remaining=sum((l[2] for l in lots),ZERO)
    reported_cost=position.get("reported_cost")
    cost_difference=remaining-amount(reported_cost) if complete and reported_cost is not None else None
    return dict(status="reconciled" if complete else "partial",reasons=sorted(set(reasons)),
        reported_cost=reported_cost,
        cost_difference=fmt(cost_difference) if cost_difference is not None else None,
        cost_review_required=cost_difference is not None and abs(cost_difference)>D(1),
        remaining_cost=fmt(remaining) if complete else None,
        realised_gain=fmt(realised) if complete else None,
        unrealised_gain=fmt(value-remaining) if complete else None,
        distributions=fmt(distributed) if complete else None,
        purchases=fmt(purchases),redemptions=fmt(redemptions),switch_in=fmt(switch_in),switch_out=fmt(switch_out),
        reinvested_dividend=fmt(reinvest),charges={k:fmt(v) for k,v in fees.items()},
        external_flows=[(d,str(v)) for d,v in external] if complete else None,
        switches=[(d,k,str(v)) for d,k,v in switches] if complete else [],
        sip_months={k:fmt(v) for k,v in sorted(sip.items())},
        fifo_lots=[{"date":d,"units":str(u),"cost":fmt(c)} for d,u,c in lots] if complete else None,
        holding_xirr_pct=xirr(holding_flows+[(as_of,value)]) if complete else None)

def compute(snapshot):
    positions=snapshot["positions"];as_of=snapshot["as_of"];total=amount(snapshot["total"])
    market_data=snapshot.get("market") or {}
    matches={p["index"]:p for p in market_data.get("positions",[])}
    groups={};ledgers=[];sip=defaultdict(D);switch_pairs=defaultdict(lambda:{"in":[],"out":[]})
    for i,p in enumerate(positions):
        value=amount(p["value"]);q=matches.get(i,{})
        # Use a confirmed master scheme identity, stripping only conventional
        # plan/option suffixes in the original name for provisional grouping.
        if q.get("name") and q.get("amc") not in ("Unknown",None,""):
            key=("master",q["kind"],normalize(q["amc"]),base_name(q["name"]))
            label=q["name"];identity="AMFI"
        else:
            key=("statement",base_name(p["scheme"]))
            label=base_name(p["scheme"]).title() or p["scheme"];identity="Statement name (provisional)"
        g=groups.setdefault(key,dict(name=label,identity=identity,value=ZERO,plans=defaultdict(D),holdings=[]))
        g["value"]+=value;g["plans"][q.get("plan") if q.get("plan") in ("Direct","Regular") else p.get("plan","Unknown")]+=value
        g["holdings"].append(i)
        l=ledger(p,as_of);ledgers.append(l)
        for m,v in l["sip_months"].items():sip[m]+=amount(v)
        for d,kind,v in l["switches"]:switch_pairs[(d,amount(v))][kind].append(i)
    # Merge confirmed Direct/Regular variants only within identical master
    # names and AMC/product. Never use a blended NAV.
    grouped=[]
    for g in groups.values():
        v=g["value"]
        grouped.append(dict(name=g["name"],identity=g["identity"],value=fmt(v),
          weight_pct=round(float(v/total*100),4) if total else 0,
          plans={k:fmt(x) for k,x in g["plans"].items()},holdings=g["holdings"]))
    matched_switches=0;unmatched=0
    for v in switch_pairs.values():
        if len(v["in"])==len(v["out"])==1 and v["in"][0]!=v["out"][0]:
            matched_switches+=1
        else:unmatched+=len(v["in"])+len(v["out"])
    complete=all(l["external_flows"] is not None for l in ledgers)
    external=[(d,c) for l in ledgers for d,c in (l["external_flows"] or [])]
    # This scope is the imported CAS, including any closed holdings it contains.
    # We cannot assert that transactions outside the supplied report are absent.
    flow_ok=complete and unmatched==0
    flows=defaultdict(D)
    if flow_ok:
        for d,v in external:flows[d]+=amount(v)
    ledger_value=sum((amount(p["value"]) for p,l in zip(positions,ledgers) if l["status"]=="reconciled"),ZERO)
    months=sorted(sip)
    gaps=[m for m in months_between(months[0],months[-1]) if m not in sip] if months else []
    fee_totals=defaultdict(D)
    for l in ledgers:
        for kind,value in (l["charges"] or {}).items():
            fee_totals[kind]+=amount(value)
    out=dict(method_version="M06-v1",as_of=as_of,statement_value=fmt(total),scheme_groups=sorted(grouped,key=lambda g:amount(g["value"]),reverse=True),
      holdings=ledgers,ledger_coverage={"reconciled":sum(l["status"]=="reconciled" for l in ledgers),"total":len(positions),"value":fmt(ledger_value)},
      cost_review_count=sum(bool(l.get("cost_review_required")) for l in ledgers),
      reported_charges={k:fmt(v) for k,v in fee_totals.items()},
      recorded_purchases=optional_total([l.get("purchases") if l["status"]=="reconciled" else None for l in ledgers]),
      recorded_redemptions=optional_total([l.get("redemptions") if l["status"]=="reconciled" else None for l in ledgers]),
      recorded_switch_in=optional_total([l.get("switch_in") if l["status"]=="reconciled" else None for l in ledgers]),
      recorded_switch_out=optional_total([l.get("switch_out") if l["status"]=="reconciled" else None for l in ledgers]),
      fifo_remaining_cost=optional_total([l["remaining_cost"] for l in ledgers]),
      realised_gain=optional_total([l["realised_gain"] for l in ledgers]),
      unrealised_gain=optional_total([l["unrealised_gain"] for l in ledgers]),
      cash_distributions=optional_total([l["distributions"] for l in ledgers]),
      net_external_contributions=fmt(-sum(flows.values(),ZERO)) if flow_ok else None,
      portfolio_xirr_pct=xirr([(d,str(v)) for d,v in flows.items()]+[(as_of,str(total))]) if flow_ok else None,
      external_flow_series=[{"date":d,"amount":fmt(v)} for d,v in sorted(flows.items())] if flow_ok else None,
      matched_switch_pairs=matched_switches,unmatched_switch_entries=unmatched if complete else None,
      sip={"months":[{"month":m,"amount":fmt(sip[m])} for m in months],"total":fmt(sum(sip.values(),ZERO)) if months else None,"months_without_recorded_sip":gaps,"coverage":"full supplied ledgers" if complete else "partial supplied ledgers"},
      notes=["Scope: supplied statement holdings and transactions only. FIFO gains and reported-amount XIRR exclude separate charge adjustments. These are accounting illustrations; tax calculations require independently verified cost basis.",
             "Equal amount, same-day unique switch pairs are treated as internal; missing or ambiguous counterparts suppress portfolio external flows and XIRR.",
             "SIP gaps are months with no recorded SIP, not proof of missed instalments."])
    if snapshot.get("purchase_value") is not None:
        out["reported_snapshot"]={"purchase_value":snapshot["purchase_value"],"gain":snapshot.get("gain"),"dividend":snapshot.get("dividend"),"lifetime_xirr_pct":snapshot.get("reported_lifetime_xirr_pct")}
    if market_data:
        values=[amount(m["indicative_value"]) for m in matches.values() if m.get("indicative_value") is not None]
        out["indicative_valuation"]={"as_of":market_data["target"],"covered_positions":len(values),"total_positions":len(positions),
          "covered_value":fmt(sum(values,ZERO)) if values else None,"portfolio_value":fmt(sum(values,ZERO)) if len(values)==len(positions) else None,
          "notice":"Indicative value on original statement units, only where a sufficiently recent plan/option NAV is available; excludes later transactions."}
    return out
