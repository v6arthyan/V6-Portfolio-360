import os, sqlite3, json, hmac, secrets, hashlib, io, csv
from datetime import date
from typing import Literal
from contextlib import closing
from cryptography.fernet import Fernet
from fastapi import FastAPI, Depends, HTTPException, UploadFile, Form, Response
from fastapi.security import HTTPBearer
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from google.oauth2.id_token import verify_oauth2_token
from google.auth.transport.requests import Request
from pydantic import BaseModel, Field
from engine import import_snapshot
import market
import valuation
import performance
import exposure
import health
import workspace

app = FastAPI(title="V6 Portfolio 360", redoc_url=None)
cipher = Fernet(os.environ["V6_KEY"])
index_key = os.environ["V6_INDEX_KEY"].encode()
domain = os.environ["V6_DOMAIN"].lower()
audience = os.environ["V6_CLIENT_ID"]
admin = os.environ["V6_ADMIN"].lower()
path = os.environ["V6_DB"]
if (
    len(index_key) < 32
    or not audience
    or not domain
    or not admin.endswith("@" + domain)
    or not os.path.isabs(path)
):
    raise RuntimeError("Check private deployment configuration")
os.umask(0o077)


def seal(obj):
    return cipher.encrypt(json.dumps(obj, default=str).encode())


def read(blob):
    return json.loads(cipher.decrypt(blob))


def digest(v):
    return hmac.new(index_key, v, hashlib.sha256).hexdigest()


with closing(sqlite3.connect(path)) as conn:
    conn.executescript("""
 CREATE TABLE IF NOT EXISTS staff(email TEXT PRIMARY KEY,role TEXT,branch TEXT,active INT);
 CREATE TABLE IF NOT EXISTS clients(id TEXT PRIMARY KEY,pan_hash TEXT UNIQUE,rm TEXT REFERENCES staff(email),data BLOB);
 CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY,client TEXT REFERENCES clients(id),fingerprint TEXT,status TEXT,version INTEGER,data BLOB,created TEXT DEFAULT CURRENT_TIMESTAMP,UNIQUE(client,fingerprint));
 CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY,actor TEXT,action TEXT,target TEXT,at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE IF NOT EXISTS research(isin TEXT PRIMARY KEY,data BLOB);
 """)
    conn.executescript(market.SCHEMA)
    conn.executescript(performance.SCHEMA)
    conn.executescript(exposure.SCHEMA)
    conn.executescript(health.SCHEMA)
    conn.executescript(workspace.SCHEMA)
    conn.execute("INSERT OR IGNORE INTO staff VALUES (?,'Admin','HQ',1)", (admin,))
    conn.commit()


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    return JSONResponse({"detail": "Invalid input"}, 422)


@app.middleware("http")
async def headers(request, call_next):
    if int(request.headers.get("content-length", "0") or 0) > 11000000:
        return Response(status_code=413)
    result = await call_next(request)
    result.headers["Cache-Control"] = "no-store"
    return result


def check(ok, status=403, msg="Forbidden"):
    if not ok:
        raise HTTPException(status, msg)


def identity(token=Depends(HTTPBearer())):
    try:
        claims = verify_oauth2_token(token.credentials, Request(), audience)
    except Exception:
        raise HTTPException(401, "Invalid Google identity")
    email = claims.get("email", "").lower()
    check(
        claims.get("email_verified") is True
        and claims.get("hd") == domain
        and email.endswith("@" + domain)
    )
    return email


def session(email=Depends(identity)):
    with closing(sqlite3.connect(path, timeout=10, check_same_thread=False)) as db, db:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("BEGIN IMMEDIATE")
        user = db.execute(
            "SELECT * FROM staff WHERE email=? AND active=1", (email,)
        ).fetchone()
        check(user)
        yield db, user


def log(ctx, action, target):
    db, u = ctx
    db.execute(
        "INSERT INTO events(actor,action,target) VALUES(?,?,?)",
        (u["email"], action, target),
    )


def client(ctx, cid):
    db, u = ctx
    c = db.execute("SELECT * FROM clients WHERE id=?", (cid,)).fetchone()
    check(c and (u["role"] != "RM" or c["rm"] == u["email"]), 404, "Client unavailable")
    return c


def review(ctx, rid):
    row = ctx[0].execute("SELECT * FROM reviews WHERE id=?", (rid,)).fetchone()
    check(row, 404, "Review unavailable")
    client(ctx, row["client"])
    return row


class Staff(BaseModel):
    email: str = Field(pattern=r"^[a-z0-9._+-]+@[a-z0-9.-]+$")
    role: Literal["Admin", "Management", "RM"]
    branch: str = Field(min_length=1, max_length=80)
    active: bool = True


@app.put("/staff")
def employee(s: Staff, ctx=Depends(session)):
    db, u = ctx
    check(
        u["role"] == "Admin"
        and s.email != admin
        and s.email != u["email"]
        and s.email.endswith("@" + domain)
    )
    db.execute(
        "INSERT INTO staff VALUES(?,?,?,?) ON CONFLICT(email) DO UPDATE SET role=excluded.role,branch=excluded.branch,active=excluded.active",
        (s.email, s.role, s.branch, s.active),
    )
    log(ctx, "staff.update", s.email)
    return s


class Investor(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    pan: str = Field(pattern=r"^[A-Z]{5}[0-9]{4}[A-Z]$")
    rm: str


def rm_exists(db, email):
    check(
        db.execute(
            "SELECT 1 FROM staff WHERE role='RM' AND active=1 AND email=?", (email,)
        ).fetchone(),
        422,
        "Inactive RM",
    )


@app.post("/clients", status_code=201)
def create(c: Investor, ctx=Depends(session)):
    db, u = ctx
    check(u["role"] != "RM" or c.rm == u["email"])
    rm_exists(db, c.rm)
    cid = secrets.token_hex(12)
    try:
        db.execute(
            "INSERT INTO clients VALUES(?,?,?,?)",
            (cid, digest(c.pan.encode()), c.rm, seal(c.model_dump())),
        )
    except sqlite3.IntegrityError:
        raise HTTPException(409, "Client already registered")
    log(ctx, "client.create", cid)
    return {"id": cid}


@app.put("/clients/{cid}/assignment")
def assign(cid: str, rm: str, ctx=Depends(session)):
    db, u = ctx
    check(u["role"] != "RM")
    client(ctx, cid)
    rm_exists(db, rm)
    db.execute("UPDATE clients SET rm=? WHERE id=?", (rm, cid))
    log(ctx, "assign:" + rm, cid)
    return {"rm": rm}


class InvestorEdit(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    rm: str | None = None


@app.patch("/clients/{cid}")
def edit_client(cid: str, payload: InvestorEdit, ctx=Depends(session)):
    db, user = ctx
    row = client(ctx, cid)
    name = payload.name.strip()
    check(bool(name), 422, "Name required")
    rm = payload.rm if payload.rm is not None else row["rm"]
    check(user["role"] != "RM" or rm == row["rm"])
    if rm != row["rm"]:
        rm_exists(db, rm)
    info = read(row["data"])
    info["name"], info["rm"] = name, rm
    db.execute("UPDATE clients SET rm=?, data=? WHERE id=?", (rm, seal(info), cid))
    log(ctx, "client.update", cid)
    return {"id": cid}


@app.get("/dashboard")
def dashboard(branch: str | None = None, ctx=Depends(session)):
    db, u = ctx
    rows = []
    for c in db.execute(
        "SELECT c.*,s.branch FROM clients c JOIN staff s ON c.rm=s.email WHERE (?!='RM' OR c.rm=?) AND (? IS NULL OR s.branch=?)",
        (u["role"], u["email"], branch, branch),
    ):
        info = read(c["data"])
        latest = db.execute(
            "SELECT * FROM reviews WHERE client=? ORDER BY rowid DESC LIMIT 1",
            (c["id"],),
        ).fetchone()
        data = read(latest["data"]) if latest else {}
        due = data.get("next_review")
        rows.append(
            dict(
                id=c["id"],
                name=info["name"],
                pan="******" + info["pan"][-4:],
                branch=c["branch"],
                rm=c["rm"],
                review=latest["id"] if latest else None,
                status=latest["status"] if latest else None,
                total=data.get("total"),
                as_of=data.get("as_of"),
                next_review=due,
                due=bool(due and due <= date.today().isoformat()),
            )
        )
    log(ctx, "dashboard.read", "scope")
    return dict(role=u["role"], clients=rows)


def workspace_pref(db,owner,fallback):
    row=db.execute("SELECT data FROM workspace_preferences WHERE owner=?",(owner,)).fetchone()
    return read(row[0]) if row else fallback

def save_workspace_pref(db,owner,data):
    db.execute("INSERT INTO workspace_preferences(owner,data) VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET data=excluded.data",(owner,seal(data)))

@app.get("/workspace/preferences")
def preferences(ctx=Depends(session)):
    db,u=ctx
    return {"templates":workspace_pref(db,u["email"],[]),"defaults":workspace_pref(db,"@defaults",workspace.defaults())}

@app.put("/workspace/templates")
def template_save(p:workspace.Template,ctx=Depends(session)):
    db,u=ctx
    items=workspace_pref(db,u["email"],[])
    items=[t for t in items if t["name"]!=p.name]+[p.model_dump()]
    check(len(items)<=30,422,"Maximum 30 saved templates")
    save_workspace_pref(db,u["email"],items)
    log(ctx,"workspace.template","personal")
    return {"templates":items}

@app.delete("/workspace/templates")
def template_remove(name:str,ctx=Depends(session)):
    db,u=ctx
    items=[t for t in workspace_pref(db,u["email"],[]) if t["name"]!=name]
    save_workspace_pref(db,u["email"],items)
    log(ctx,"workspace.template.remove","personal")
    return {"templates":items}

@app.put("/workspace/defaults")
def default_save(p:workspace.Selection,ctx=Depends(session)):
    db,u=ctx
    check(u["role"] in ("Admin","Management"))
    save_workspace_pref(db,"@defaults",p.model_dump())
    log(ctx,"workspace.defaults","management")
    return {"defaults":p.model_dump()}

@app.patch("/reviews/{rid}/workspace")
def workspace_save(rid:str,p:workspace.Progress,ctx=Depends(session)):
    row=review(ctx,rid)
    check(row["status"]=="draft",409,"Final review is read-only")
    data=read(row["data"])
    previous=data.get("workspace") or workspace.fresh()
    check(p.revision==previous["revision"],409,"Workspace changed on another device. Reopen the review.")
    updated=p.model_dump()
    updated["revision"]+=1
    # The server, not an RM checkbox, determines whether an input changed.
    updated["input_changed"]=previous["input_changed"]
    data["workspace"]=updated
    ctx[0].execute("UPDATE reviews SET data=? WHERE id=?",(seal(data),rid))
    log(ctx,"workspace.save",rid)
    return updated

@app.post("/clients/{cid}/imports")
def upload(
    cid: str,
    source: Literal["CAS", "Mint"],
    file: UploadFile,
    password: str = Form(""),
    ctx=Depends(session),
):
    db, u = ctx
    pan = read(client(ctx, cid)["data"])["pan"]
    raw = file.file.read(10000001)
    check(0 < len(raw) <= 10000000, 413, "Invalid size")
    try:
        data = import_snapshot(raw, source, password, pan)
    except Exception:
        raise HTTPException(
            422,
            "Cannot reconcile statement. Check layout, password, PAN, duplicates, units, values and dates.",
        )
    rid = secrets.token_hex(12)
    previous=db.execute("SELECT data FROM reviews WHERE client=? ORDER BY rowid DESC LIMIT 1",(cid,)).fetchone()
    prior=read(previous[0]).get("workspace") if previous else None
    selection={k:prior[k] for k in ("analysis","report_sections")} if prior else workspace_pref(db,"@defaults",workspace.defaults())
    data.update(source=source, notes="", actions=[],workspace=workspace.fresh(selection,changed=bool(previous)))
    try:
        data["valuation"]=valuation.compute(data)
    except (ValueError,ArithmeticError):
        raise HTTPException(422,"Transaction valuation could not be reconciled") from None
    if source=="CAS":
        for pos,ledger in zip(data["positions"],data["valuation"]["holdings"]):
            if "transactions" in pos:
                pos["xirr_pct"]=ledger["holding_xirr_pct"]
    try:
        db.execute(
            "INSERT INTO reviews(id,client,fingerprint,status,version,data) VALUES(?,?,?,'draft',1,?)",
            (rid, cid, digest(raw), seal(data)),
        )
    except sqlite3.IntegrityError:
        raise HTTPException(409, "Duplicate statement")
    log(ctx, "import." + source, rid)
    return dict(id=rid, version=1, **data)


@app.get("/clients/{cid}/history")
def history(cid: str, ctx=Depends(session)):
    client(ctx, cid)
    log(ctx, "history.read", cid)
    return [
        dict(row)
        for row in ctx[0].execute(
            "SELECT id,created,status,version FROM reviews WHERE client=? ORDER BY rowid DESC",
            (cid,),
        )
    ]


@app.get("/reviews/{rid}")
def report(rid: str, ctx=Depends(session)):
    row = review(ctx, rid)
    log(ctx, "report.read", rid)
    data=read(row["data"])
    # Existing reviews predate captured transaction ledgers. Do not manufacture
    # FIFO lots or write changes into their final snapshots.
    if "valuation" not in data:
        data["valuation"]=valuation.compute(data)
    data.setdefault("workspace", workspace.fresh())
    return dict(id=rid,version=row["version"],status=row["status"],**data)


class Action(BaseModel):
    task: str = Field(min_length=1, max_length=300)
    status: Literal["pending", "implemented", "declined"] = "pending"


class Edit(BaseModel):
    version: int
    notes: str = Field(max_length=4000)
    actions: list[Action] = Field(max_length=100)
    next_review: date | None = None
    final: bool = False


@app.put("/reviews/{rid}")
def edit(rid: str, p: Edit, ctx=Depends(session)):
    row = review(ctx, rid)
    check(
        row["version"] == p.version and row["status"] == "draft",
        409,
        "Stale or final review",
    )
    data = read(row["data"])
    data.update(p.model_dump(mode="json", exclude={"version", "final"}))
    if p.final:
        data["finalised_by"] = ctx[1]["email"]
    status = "final" if p.final else "draft"
    ctx[0].execute(
        "UPDATE reviews SET data=?,status=?,version=version+1 WHERE id=?",
        (seal(data), status, rid),
    )
    log(ctx, status, rid)
    return {"version": p.version + 1, "status": status}


@app.patch("/reviews/{rid}/actions/{index}")
def follow(
    rid: str,
    index: int,
    version: int,
    status: Literal["pending", "implemented", "declined"],
    ctx=Depends(session),
):
    row = review(ctx, rid)
    data = read(row["data"])
    check(
        row["status"] == "final"
        and version == row["version"]
        and 0 <= index < len(data["actions"]),
        409,
        "Check action or version",
    )
    data["actions"][index]["status"] = status
    ctx[0].execute(
        "UPDATE reviews SET data=?,version=version+1 WHERE id=?", (seal(data), rid)
    )
    log(ctx, f"action.{index}.{status}", rid)
    return {"version": version + 1}


@app.get("/reviews/{rid}/holdings.csv")
def export(rid: str, ctx=Depends(session)):
    row = review(ctx, rid)
    check(row["status"] == "final", 409, "Finalise first")
    buf = io.StringIO()
    fields = [
        "isin",
        "scheme",
        "plan",
        "option",
        "units",
        "nav",
        "value",
        "weight_pct",
        "xirr_pct",
        "category", "purchase_value", "dividend", "gain", "reported_cagr_pct",
    ]
    out = csv.writer(buf)
    out.writerow(fields)
    for p in read(row["data"])["positions"]:
        out.writerow(
            [
                "'" + str(p.get(k))
                if isinstance(p.get(k), str)
                and p.get(k).lstrip().startswith(("=", "+", "-", "@"))
                else p.get(k)
                for k in fields
            ]
        )
    log(ctx, "export", rid)
    return Response(
        buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=holdings.csv"},
    )


class Rating(BaseModel):
    isin: str = Field(pattern="^[A-Z]{2}[A-Z0-9]{9}[0-9]$")
    status: Literal["Approved", "Watchlist", "Restricted"]
    rank: int = Field(ge=1, le=100)
    rationale: str = Field(min_length=1, max_length=500)


@app.put("/research")
def rate(p: Rating, ctx=Depends(session)):
    check(ctx[1]["role"] != "RM")
    ctx[0].execute(
        "INSERT OR REPLACE INTO research VALUES(?,?)", (p.isin, seal(p.model_dump()))
    )
    log(ctx, "research." + p.status, p.isin)
    return p


@app.get("/research")
def research(ctx=Depends(session)):
    return sorted(
        [read(r[0]) for r in ctx[0].execute("SELECT data FROM research")],
        key=lambda x: x["rank"],
    )


@app.get("/audit")
def audit(ctx=Depends(session)):
    check(ctx[1]["role"] != "RM")
    return [
        dict(r)
        for r in ctx[0].execute("SELECT * FROM events ORDER BY seq DESC LIMIT 500")
    ]


@app.get("/market/status")
def market_status(ctx=Depends(session)):
    return {"sources":market.status(ctx[0]),"can_refresh":ctx[1]["role"] in ("Admin","Management")}

@app.post("/market/refresh")
def refresh_market(kind: Literal["MF","SIF"],email=Depends(identity)):
    # Do not hold a database write lock during the public download.
    with closing(sqlite3.connect(path)) as db:
        check(db.execute("SELECT 1 FROM staff WHERE email=? AND active=1 AND role IN ('Admin','Management')",(email,)).fetchone())
    try:
        raw=market.fetch(kind)
    except Exception:
        raise HTTPException(502,"AMFI download failed; previous validated data retained") from None
    with closing(sqlite3.connect(path,timeout=10)) as db,db:
        db.row_factory=sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("BEGIN IMMEDIATE")
        staff=db.execute("SELECT * FROM staff WHERE email=? AND active=1 AND role IN ('Admin','Management')",(email,)).fetchone()
        check(staff)
        try:bid=market.install(db,kind,raw)
        except ValueError:
            raise HTTPException(422,"AMFI validation failed; previous validated data retained") from None
        log((db,staff),"market.refresh",str(bid))
        return {"batch":bid,"sources":market.status(db)}


@app.post("/market/history")
def upload_nav_history(kind:Literal["MF","SIF"],file:UploadFile,ctx=Depends(session)):
    check(ctx[1]["role"] in ("Admin","Management"))
    try:bid=market.install(ctx[0],kind,file.file.read(market.LIMIT+1),origin="AMFI text upload",historical=True)
    except ValueError:raise HTTPException(422,"Unsupported or invalid AMFI text export") from None
    log(ctx,"market.history",str(bid))
    return {"batch":bid}

@app.get("/market/batches")
def market_batches(ctx=Depends(session)):
    return [dict(r) for r in ctx[0].execute("SELECT id,kind,received,min_date,max_date,rows,origin FROM nav_batches ORDER BY id DESC LIMIT 200")]

class MarketSelection(BaseModel):
    version:int
    target:date
    batches:list[int]=Field(min_length=1,max_length=2)

@app.post("/reviews/{rid}/market")
def market_review(rid:str,selection:MarketSelection,ctx=Depends(session)):
    row=review(ctx,rid)
    check(row["version"]==selection.version and row["status"]=="draft",409,"Stale or final review")
    db=ctx[0]
    check(selection.target<=date.today(),422,"Future NAV date")
    batches=list(dict.fromkeys(selection.batches))
    records=[db.execute("SELECT kind FROM nav_batches WHERE id=?",(b,)).fetchone() for b in batches]
    check(all(records) and len({r["kind"] for r in records})==len(records),422,"Select one batch per product")
    target=selection.target.isoformat()
    data=read(row["data"])
    check(target>=data["as_of"],422,"NAV date cannot precede holdings snapshot")
    positions=market.match_positions(data["positions"],market.quotes(db,batches,target),target)
    result={"target":target,"holding_date":data["as_of"],"batches":batches,"positions":positions,
            "matched":sum(p["status"]=="matched" for p in positions),"total_positions":len(positions),
            "benchmark":None,"notice":"Indicative valuation uses unchanged statement units. No transactions after statement date are assumed."}
    data["market"]=result
    data.pop("performance",None)
    data.pop("exposure",None)
    data.pop("health",None)
    data["valuation"]=valuation.compute(data)
    db.execute("UPDATE reviews SET data=?,version=version+1 WHERE id=?",(seal(data),rid))
    log(ctx,"market.match",rid)
    return {"market":result,"valuation":data["valuation"],"version":selection.version+1}

@app.get("/market/master")
def market_master(ctx=Depends(session)):
    db, _ = ctx
    sources = market.status(db)
    rows = [dict(r) for r in db.execute("""
        SELECT b.kind,q.code,q.day,q.amc,q.category,q.name,q.plan,q.option,q.isin,q.reinvest_isin,q.nav
        FROM nav_heads h JOIN nav_batches b ON b.id=h.batch
        JOIN nav_quotes q ON q.batch=b.id
        WHERE q.day=(SELECT max(x.day) FROM nav_quotes x WHERE x.batch=q.batch AND x.code=q.code)
        ORDER BY q.name,q.plan,q.code
    """)]
    return {"rows":rows,"sources":[{"kind":r["kind"],"count":sum(x["kind"]==r["kind"] for x in rows),"day":r["max_date"]} for r in sources],
            "missing":[k for k in ("MF","SIF") if k not in {r["kind"] for r in sources}]}


@app.get("/market/search")
def search_market(batch:int,q:str,ctx=Depends(session)):
    check(2<=len(q.strip())<=120,422,"Enter 2–120 characters")
    query="%"+q.strip().replace("\\","\\\\").replace("%","\\%").replace("_","\\_")+"%"
    rows=ctx[0].execute("""SELECT q.code,q.name,q.plan,q.option,q.day,q.isin,q.reinvest_isin
      FROM nav_quotes q WHERE q.batch=? AND (q.name LIKE ? ESCAPE '\\' OR q.isin=? OR q.reinvest_isin=? OR q.code=?)
      AND q.day=(SELECT max(x.day) FROM nav_quotes x WHERE x.batch=q.batch AND x.code=q.code)
      ORDER BY q.name,q.plan,q.option,q.code LIMIT 40""",(batch,query,q,q,q))
    return [dict(r) for r in rows]

class MarketResolution(BaseModel):
    version:int
    index:int=Field(ge=0)
    batch:int
    code:str=Field(min_length=1,max_length=30)
    reason:str=Field(min_length=5,max_length=300)

@app.post("/reviews/{rid}/market/resolve")
def resolve_market(rid:str,p:MarketResolution,ctx=Depends(session)):
    check(ctx[1]["role"] in ("Admin","Management"))
    row=review(ctx,rid)
    check(row["version"]==p.version and row["status"]=="draft",409,"Stale or final review")
    data=read(row["data"]); result=data.get("market")
    check(result and p.index<len(data["positions"]) and p.batch in result["batches"],422,"Select an unresolved holding and existing batch")
    check(result["positions"][p.index]["status"] in ("ambiguous","unmatched"),422,"Only unresolved holdings can be mapped")
    position=data["positions"][p.index]
    quotes=[q for q in market.quotes(ctx[0],[p.batch],result["target"]) if q["code"]==p.code]
    check(len(quotes)==1,422,"No quote for selected code on requested date")
    quote=quotes[0]
    check(all(position.get(k) in (None,"","Unknown",quote[k]) for k in ("plan","option")) and quote["plan"]!="Unknown" and quote["option"]!="Unknown",422,"Conflicting or unknown plan/option")
    check(not position.get("isin") or position["isin"] in (quote["isin"],quote["reinvest_isin"]),422,"ISIN conflict")
    # The resolution is limited to this review and the selected immutable batch.
    mapped=dict(position,isin=quote["isin"] or quote["reinvest_isin"],scheme=quote["name"],plan=quote["plan"],option=quote["option"])
    match=market.match_positions([mapped],[quote],result["target"])[0]
    match.update(index=p.index,scheme=position["scheme"],method="management_confirmed",reason=p.reason,confirmed_by=ctx[1]["email"])
    result["positions"][p.index]=match
    result["matched"]=sum(m["status"]=="matched" for m in result["positions"])
    data.pop("performance",None)
    data.pop("exposure",None)
    data.pop("health",None)
    data["valuation"]=valuation.compute(data)
    db=ctx[0]
    db.execute("UPDATE reviews SET data=?,version=version+1 WHERE id=?",(seal(data),rid))
    log(ctx,"market.resolve",rid)
    return {"market":result,"valuation":data["valuation"],"version":p.version+1}

@app.get("/performance/benchmarks")
def benchmark_list(ctx=Depends(session)):
    return performance.benchmarks(ctx[0])

@app.post("/performance/benchmarks")
def benchmark_upload(file:UploadFile,name:str=Form(min_length=1,max_length=150),source:str=Form(min_length=5,max_length=500),
                     total_return_attested:Literal["yes"]=Form(),ctx=Depends(session)):
    check(ctx[1]["role"] in ("Admin","Management"))
    try:bid=performance.import_benchmark(ctx[0],name,source,file.file.read(performance.LIMIT+1))
    except ValueError:raise HTTPException(422,"Invalid benchmark CSV: use date,level and positive INR total-return index levels") from None
    log(ctx,"benchmark.import",str(bid))
    return {"batch":bid}

class PerformanceSelection(BaseModel):
    version:int
    benchmarks:dict[str,int]=Field(default_factory=dict,max_length=500)

@app.post("/reviews/{rid}/performance")
def calculate_performance(rid:str,p:PerformanceSelection,ctx=Depends(session)):
    row=review(ctx,rid)
    check(row["version"]==p.version and row["status"]=="draft",409,"Stale or final review")
    data=read(row["data"])
    check(data.get("market") and data.get("valuation"),422,"Match holdings to the NAV master first")
    groups=data["valuation"]["scheme_groups"]
    check(all(k in {str(i) for i in range(len(groups))} and ctx[0].execute("SELECT 1 FROM benchmark_batches WHERE id=?",(v,)).fetchone()
              for k,v in p.benchmarks.items()),422,"Choose existing benchmark batches and scheme groups")
    result=performance.compute(ctx[0],data,p.benchmarks)
    data["performance"]=result
    data.pop("health",None)
    ctx[0].execute("UPDATE reviews SET data=?,version=version+1 WHERE id=?",(seal(data),rid))
    log(ctx,"performance.calculate",rid)
    return {"performance":result,"version":p.version+1}

@app.get("/exposure/disclosures")
def disclosures(ctx=Depends(session)):
    return exposure.batch_list(ctx[0])

@app.post("/exposure/disclosures")
def upload_disclosure(file:UploadFile,nav_batch:int=Form(),code:str=Form(min_length=1,max_length=30),
                      day:date=Form(),source:str=Form(min_length=5,max_length=500),
                      exposure_attested:Literal["yes"]=Form(),ctx=Depends(session)):
    check(ctx[1]["role"] in ("Admin","Management"))
    try:bid=exposure.install(ctx[0],nav_batch,code,day,source,file.file.read(exposure.LIMIT+1))
    except ValueError as e:raise HTTPException(422,str(e)) from None
    log(ctx,"disclosure.import",str(bid))
    return {"batch":bid}

class ExposureSelection(BaseModel):
    version:int
    day:date
    disclosures:dict[str,int]=Field(default_factory=dict,max_length=100)

@app.post("/reviews/{rid}/exposure")
def calculate_exposure(rid:str,p:ExposureSelection,ctx=Depends(session)):
    row=review(ctx,rid)
    check(row["version"]==p.version and row["status"]=="draft",409,"Stale or final review")
    data=read(row["data"])
    try:result=exposure.compute(ctx[0],data,p.day,p.disclosures)
    except ValueError as e:raise HTTPException(422,str(e)) from None
    data["exposure"]=result
    data.pop("health",None)
    ctx[0].execute("UPDATE reviews SET data=?,version=version+1 WHERE id=?",(seal(data),rid))
    log(ctx,"exposure.calculate",rid)
    return {"exposure":result,"version":p.version+1}

@app.get("/health/policies")
def health_policies(ctx=Depends(session)):
    return {"policies":health.policies(ctx[0]),"examples":health.DEFAULT,"can_publish":ctx[1]["role"] in ("Admin","Management")}

class HealthPolicy(BaseModel):
    name:str=Field(min_length=1,max_length=120)
    period:Literal["1Y","3Y","5Y"]
    rules:dict
    approved:Literal[True]

@app.post("/health/policies")
def create_health_policy(p:HealthPolicy,ctx=Depends(session)):
    check(ctx[1]["role"] in ("Admin","Management"))
    try:pid=health.create(ctx[0],p.name,p.period,p.rules,ctx[1]["email"])
    except ValueError as e:raise HTTPException(422,str(e)) from None
    log(ctx,"health.policy.publish",str(pid))
    return health.policy(ctx[0],pid)

class RiskTarget(BaseModel):
    min_equity_pct:float=Field(ge=-500,le=500)
    max_equity_pct:float=Field(ge=-500,le=500)
    source:str=Field(min_length=5,max_length=500)

class HealthSelection(BaseModel):
    version:int
    policy_id:int
    risk_target:RiskTarget|None=None

@app.post("/reviews/{rid}/health")
def calculate_health(rid:str,p:HealthSelection,ctx=Depends(session)):
    row=review(ctx,rid)
    check(row["version"]==p.version and row["status"]=="draft",409,"Stale or final review")
    selected=health.policy(ctx[0],p.policy_id)
    check(selected is not None,422,"Select a published scoring policy")
    data=read(row["data"])
    if not data.get("valuation"):data["valuation"]=valuation.compute(data)
    try:result=health.compute(data,selected,p.risk_target.model_dump() if p.risk_target else None)
    except ValueError as e:raise HTTPException(422,str(e)) from None
    data["health"]=result
    ctx[0].execute("UPDATE reviews SET data=?,version=version+1 WHERE id=?",(seal(data),rid))
    log(ctx,"health.calculate",rid)
    return {"health":result,"version":p.version+1}
