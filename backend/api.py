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
    data.update(source=source, notes="", actions=[])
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
    return dict(
        id=rid, version=row["version"], status=row["status"], **read(row["data"])
    )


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
