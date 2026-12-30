"""Build public preview from a handful of official scheme identifiers and entirely synthetic records.
Run from repository root: python scripts/generate_demo.py /path/NAVAll.txt /path/SIF_NAVAll.txt.
Never use real investor statements or portfolio files.
"""
import sys,json
from pathlib import Path
from decimal import Decimal as D
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'backend'))
from market import parse
from valuation import compute
codes=['118955','101762','108466','128628','115934','SIF-192']
rows={}
for kind,p in zip(['MF','SIF'],sys.argv[1:]):
 for r in parse(Path(p).read_bytes(),kind):
  if r[0] in codes:
   rows[r[0]]=(kind,r)
assert set(rows)==set(codes)
funds=[]
for i,c in enumerate(codes):
 kind,r=rows[c]
 code,day,amc,category,name,plan,option,isin,_,nav=r
 assert day=='2026-12-29' and option=='Growth'
 funds.append(dict(code=code,day=day,amc=amc,category=category,name=name,plan=plan,option=option,isin=isin,nav=nav,kind=kind,
    product=['Equity funds','Equity funds','Equity funds','Debt funds','Gold funds','Hybrid SIF'][i]))
clients=[]
for i,capital in enumerate([90,120,100,125,150,180]):
 w=[18+i,14,22-i,20,10,16]
 assert sum(w)==100
 holdings=[]
 for j,(f,weight) in enumerate(zip(funds,w)):
  nav=D(f['nav'])
  u=(D(capital*100000)*D(weight)/100/nav).quantize(D('.001'))
  v=(u*nav).quantize(D('.01'))
  # Synthetic acquisition price is intentionally not claimed to be a historical NAV.
  lot1=(u*D('.6')).quantize(D('.001'));lot2=u-lot1
  cost1=(lot1*nav*D('.98')).quantize(D('.01'));cost2=(lot2*nav*D('.99')).quantize(D('.01'))
  transactions=[
    dict(date='2026-11-10',type='PURCHASE',amount=str(cost1),units=str(lot1),nav=None,balance=str(lot1)),
    dict(date='2026-12-10',type='PURCHASE_SIP' if j in (0,1,2) else 'PURCHASE',amount=str(cost2),units=str(lot2),nav=None,balance=str(u))]
  holdings.append(dict(scheme=f['name'],isin=f['isin'],plan=f['plan'],option=f['option'],units=str(u),nav=f['nav'],value=str(v),opening_units='0',transactions=transactions))
 total=sum(D(p['value']) for p in holdings)
 market=dict(target='2026-12-29',positions=[dict(index=j,kind=f['kind'],amc=f['amc'],name=f['name'],plan=f['plan'],option=f['option'],indicative_value=p['value']) for j,(f,p) in enumerate(zip(funds,holdings))])
 valuation=compute(dict(as_of='2026-12-29',total=str(total),positions=holdings,market=market))
 # Publish only selected illustrative output; no synthetic historic NAV or return
 # is attributed to actual schemes. Retain lots for preview comparison.
 clients.append(dict(id=i,name=f'Demo Investor {i+1:02}',value=float(total/100000),branch='Lucknow' if i<3 else 'Gorakhpur',rm='RM 01' if i<3 else 'RM 02',
    date=['2026-12-26','2027-01-09','2026-12-30','2027-01-12','2026-12-24','2027-01-05'][i],
    weights=w,holdings=[dict(units=p['units'],value=p['value'],cost=l['remaining_cost'],gain=l['unrealised_gain'],lots=l['fifo_lots']) for p,l in zip(holdings,valuation['holdings'])],
    valuation={k:valuation[k] for k in ('scheme_groups','fifo_remaining_cost','realised_gain','unrealised_gain','net_external_contributions','sip','ledger_coverage')}))
out={'asOf':'2026-12-29','funds':funds,'clients':clients}
(Path(__file__).resolve().parents[1]/'app'/'demo-data.json').write_text(json.dumps(out,indent=2)+'\n')
