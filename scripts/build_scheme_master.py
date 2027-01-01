"""Publish only public AMFI market reference data during the GitHub Pages build."""
import json
import os
import re
import sys
from pathlib import Path
root = Path(__file__).resolve().parents[1]
if os.getenv("GITHUB_PAGES") != "true" and os.getenv("CLOUDFLARE_DEMO") != "true":
    sys.exit(0)
sys.path.insert(0, str(root / "backend"))
from market import parse, fetch
rows, sources, missing = [], [], []
fields = ("code","day","amc","category","name","plan","option","isin","reinvest_isin","nav")
for kind in ("MF","SIF"):
    try:
        data = parse(fetch(kind),kind)
        if len(data) < (1000 if kind=="MF" else 20):
            raise ValueError("Incomplete feed")
        latest = {}
        for r in data:
            if r[5] != "Regular" or re.search(r"\bdirect\b", r[4], re.I):
                continue
            if r[0] not in latest or r[1]>latest[r[0]][1]:
                latest[r[0]]=r
        rows.extend(dict(zip(fields,r),kind=kind) for r in latest.values())
        sources.append(dict(kind=kind,count=len(latest),day=max(r[1] for r in latest.values())))
        print(f"{kind}: {len(latest)} official plans")
    except Exception as exc:
        print(f"{kind}: full feed unavailable ({type(exc).__name__}); UI will show reference plans")
        missing.append(kind)
out=root/"public"/"market-master.json"
out.parent.mkdir(exist_ok=True)
out.write_text(json.dumps(dict(rows=rows,sources=sources,missing=missing),ensure_ascii=False,separators=(",",":")),encoding="utf-8")
