"""Run on private host after NAV publication. Exits nonzero if a feed fails."""
import os
import sqlite3
from contextlib import closing
from market import URLS, SCHEMA, fetch, install

def main():
    os.umask(0o077)
    path=os.environ["V6_DB"]
    if not os.path.isabs(path):
        raise RuntimeError("V6_DB must be an absolute path outside the checkout")
    failures=0
    for kind in URLS:
        try:
            raw=fetch(kind)
            with closing(sqlite3.connect(path,timeout=30)) as db,db:
                db.execute("PRAGMA foreign_keys=ON")
                db.executescript(SCHEMA)
                db.execute("BEGIN IMMEDIATE")
                batch=install(db,kind,raw)
            print(f"{kind}: validated batch {batch}")
        except Exception:
            failures+=1
            print(f"{kind}: refresh failed; existing validated batch retained")
    return int(bool(failures))

if __name__=="__main__":
    raise SystemExit(main())
