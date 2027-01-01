import os, tempfile, unittest, secrets
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from unittest.mock import patch
from decimal import Decimal
from pathlib import Path

tmp = tempfile.TemporaryDirectory()
os.environ.update(
    V6_KEY=Fernet.generate_key().decode(),
    V6_INDEX_KEY=secrets.token_hex(32),
    V6_ADMIN="admin@example.test",
    V6_DOMAIN="example.test",
    V6_CLIENT_ID="testing",
    V6_DB=tmp.name + "/db",
)
import api
from engine import xirr

client = TestClient(api.app)
fixture = b"pan,folio,isin,scheme,plan,option,units,nav,value,date,profile\nABCDE1234F,001,INF000000001,Test Fund,Direct,Growth,10,20,200,2024-01-01,Moderate\n"


class Flow(unittest.TestCase):
    def test_auth(self):
        self.assertEqual(client.get("/dashboard").status_code, 401)
        with patch(
            "api.verify_oauth2_token",
            return_value=dict(
                hd="other.test", email_verified=True, email="admin@example.test"
            ),
        ):
            self.assertEqual(
                client.get(
                    "/dashboard", headers={"Authorization": "Bearer sample"}
                ).status_code,
                401,
            )

    def test_returns(self):
        self.assertEqual(
            xirr([("2023-01-01", Decimal(-100)), ("2024-01-01", Decimal(110))]), 10
        )
        self.assertIsNone(xirr([]))

    def test_flow(self):
        def login(name):
            with patch("api.verify_oauth2_token",return_value=dict(hd="example.test",email_verified=True,email=name+"@example.test")):
                response=client.post("/login",headers={"Authorization":"Bearer "+secrets.token_hex(20)})
                client.headers["Authorization"]="Bearer "+response.json()["token"]
        self.addCleanup(client.headers.pop,"Authorization")
        login("admin")
        for name in ["a", "b"]:
            self.assertEqual(
                client.put(
                    "/staff",
                    json=dict(
                        email=name + "@example.test", permissions=list(api.RIGHTS) if name=="a" else []
                    ),
                ).status_code,
                200,
            )
        login("a")
        body = dict(pan="ABCDE1234F", name="Sample Client")
        cid = client.post("/clients", json=body).json()["id"]
        self.assertEqual(client.post("/clients", json=body).status_code, 409)
        self.assertEqual(client.patch("/clients/"+cid,json={"name":"Updated sample"}).status_code,200)
        self.assertEqual(client.get("/dashboard").json()["clients"][0]["name"],"Updated sample")
        self.assertEqual(client.patch("/clients/"+cid,json={"name":"No transfer","rm":"b@example.test"}).status_code,422)
        login("b")
        self.assertEqual(client.patch("/clients/"+cid,json={"name":"Unauthorized"}).status_code,403)
        login("a")


        def upload(raw):
            return client.post(
                "/clients/" + cid + "/imports?source=Mint",
                files={"file": ("test.csv", raw)},
            )

        for raw in [
            fixture.replace(b"1234", b"1235"),
            fixture.replace(b"200,", b"500,"),
            fixture + fixture.splitlines(True)[1],
        ]:
            self.assertEqual(upload(raw).status_code, 422)
        result = upload(fixture).json()
        self.assertEqual(result["total"], "200")
        self.assertEqual(result["valuation"]["scheme_groups"][0]["value"],"200.00")
        self.assertIsNone(result["valuation"]["portfolio_xirr_pct"])
        self.assertEqual(upload(fixture).status_code, 409)
        url = "/reviews/" + result["id"]
        # M01: persist exact workflow progress, selections and independent report inclusion.
        ws=result["workspace"]
        self.assertEqual(len(ws["analysis"]),19)
        ws.update(stage="Performance & risk",visited=["Overview","Analysis selection","Performance & risk"],
                  analysis=[v for v in ws["analysis"] if v!="overlap"],report_sections=["Summary","Holdings"])
        self.assertEqual(client.patch(url+"/workspace",json=ws).status_code,200)
        saved=client.get(url).json()["workspace"]
        self.assertEqual(saved["stage"],"Performance & risk")
        self.assertNotIn("overlap",saved["analysis"])
        self.assertEqual(saved["report_sections"],["Summary","Holdings"])
        self.assertEqual(client.patch(url+"/workspace",json=ws).status_code,409)
        template={"name":"Standard review","analysis":saved["analysis"],"report_sections":saved["report_sections"]}
        self.assertEqual(client.put("/workspace/templates",json=template).status_code,200)
        self.assertEqual(client.get("/workspace/preferences").json()["templates"],[template])
        self.assertEqual(client.put("/workspace/defaults",json=template).status_code,403)
        self.assertEqual(client.put("/workspace/templates",json={**template,"analysis":["made-up"]}).status_code,422)
        login("b")
        self.assertEqual(client.get(url).status_code,403)
        self.assertEqual(client.patch(url+"/workspace",json=saved).status_code,403)
        self.assertEqual(client.get("/workspace/preferences").json()["templates"],[])
        login("admin")
        self.assertEqual(client.put("/workspace/defaults",json={"analysis":["valuation"],"report_sections":["Summary"]}).status_code,200)
        login("b")
        self.assertEqual(client.get("/workspace/preferences").json()["defaults"]["analysis"],["valuation"])
        self.assertEqual(client.get("/dashboard").status_code,403)
        self.assertEqual(client.get("/audit").status_code, 403)
        login("admin")
        from test_market import feed
        with patch("market.fetch",return_value=feed()):
            self.assertEqual(client.post("/market/refresh?kind=SIF").status_code,200)
        master=client.get("/market/master").json()
        self.assertEqual(len(master["rows"]),20)
        self.assertEqual(master["sources"][0]["count"],20)
        self.assertEqual(master["rows"][0]["amc"],"Fictional SIF")
        self.assertIn("MF",master["missing"])
        a=client.post("/market/history?kind=SIF",files={"file":("nav.txt",feed())})
        self.assertEqual(a.status_code,200)
        batch=a.json()["batch"]
        self.assertTrue(client.get("/market/search",params={"batch":batch,"q":"Demo Fund"}).json())
        login("b")
        self.assertEqual(client.post(url+"/market",json={"version":1,"target":"2024-01-01","batches":[batch]}).status_code,403)
        login("a")
        self.assertEqual(client.post("/market/history?kind=SIF",files={"file":("nav.txt",feed())}).status_code,403)
        a=client.post(url+"/market",json={"version":1,"target":"2024-01-01","batches":[batch]})
        self.assertEqual(a.status_code,200)
        self.assertEqual(a.json()["market"]["matched"],0)
        self.assertIsNone(a.json()["valuation"]["indicative_valuation"]["portfolio_value"])
        self.assertEqual(client.post(url+"/market/resolve",json={"version":2,"index":0,"batch":batch,"code":"SIF-1","reason":"Fictional mapping"}).status_code,403)
        login("admin")
        self.assertEqual(client.post(url+"/market/resolve",json={"version":2,"index":0,"batch":batch,"code":"SIF-1","reason":"Fictional mapping"}).status_code,422)
        login("a")
        edit = dict(
            version=2, notes="reviewed", actions=[dict(task="Call")], final=True
        )
        self.assertEqual(client.put(url, json=edit).status_code, 200)
        self.assertEqual(client.patch(url+"/workspace",json=saved).status_code,409)
        self.assertEqual(client.put(url, json=edit).status_code, 409)
        self.assertEqual(
            client.patch(url + "/actions/0?version=3&status=implemented").status_code,
            200,
        )
        self.assertIn("Test Fund", client.get(url + "/holdings.csv").text)
        # A Mint summary has no ISIN. Only management can confirm a compatible
        # plan and option, with an audit reason and immutable batch.
        from test_mint_valuation import xlsx, data
        summary=client.post("/clients/"+cid+"/imports?source=Mint",files={"file":("snapshot.xlsx",xlsx(data))})
        self.assertTrue(summary.json()["workspace"]["input_changed"])
        self.assertNotIn("overlap",summary.json()["workspace"]["analysis"])
        self.assertEqual(summary.status_code,200)
        su="/reviews/"+summary.json()["id"]
        self.assertEqual(client.post(su+"/market",json={"version":1,"target":"2024-01-01","batches":[batch]}).status_code,200)
        login("admin")
        confirmed=client.post(su+"/market/resolve",json={"version":2,"index":0,"batch":batch,"code":"SIF-1","reason":"Synthetic source confirmation"})
        self.assertEqual(confirmed.status_code,200)
        self.assertEqual(confirmed.json()["valuation"]["scheme_groups"][0]["identity"],"AMFI")
        match=confirmed.json()["market"]["positions"][0]
        self.assertEqual(match["method"],"management_confirmed")
        self.assertIsNone(match["indicative_value"])
        raw=b"date,level\n2023-01-01,100\n2024-01-01,110\n"
        params={"name":"Synthetic TRI","source":"Synthetic test","total_return_attested":"yes"}
        br=client.post("/performance/benchmarks",data=params,files={"file":("tri.csv",raw)})
        self.assertEqual(br.status_code,200)
        bid=br.json()["batch"]
        login("b")
        self.assertEqual(client.post(su+"/performance",json={"version":3}).status_code,403)
        login("a")
        self.assertEqual(client.post("/performance/benchmarks",data=params,files={"file":("tri.csv",raw)}).status_code,403)
        self.assertEqual(client.post(su+"/performance",json={"version":99}).status_code,409)
        self.assertEqual(client.post(su+"/performance",json={"version":3,"benchmarks":{"999":bid}}).status_code,422)
        perf=client.post(su+"/performance",json={"version":3,"benchmarks":{"0":bid}})
        self.assertEqual(perf.status_code,200)
        self.assertEqual(perf.json()["version"],4)
        self.assertEqual(client.get(su).json()["performance"]["groups"][0]["benchmark"]["id"],bid)
        self.assertEqual(client.post(url+"/performance",json={"version":4}).status_code,409)
        self.assertEqual(client.post(su+"/market",json={"version":4,"target":"2024-01-01","batches":[batch]}).status_code,200)
        self.assertNotIn("performance",client.get(su).json())
        login("a")
        from test_exposure import raw, equity, cash, A
        params={"nav_batch":str(batch),"code":"SIF-1","day":"2024-01-01","source":"Synthetic disclosure","exposure_attested":"yes"}
        disclosure=raw(equity(A,"Synthetic stock",80),cash(20))
        self.assertEqual(client.post("/exposure/disclosures",data=params,files={"file":("disclosure.csv",disclosure)}).status_code,403)
        login("admin")
        dr=client.post("/exposure/disclosures",data=params,files={"file":("disclosure.csv",disclosure)})
        self.assertEqual(dr.status_code,200)
        login("b")
        self.assertEqual(client.post(su+"/exposure",json={"version":5,"day":"2024-01-01"}).status_code,403)
        login("a")
        self.assertEqual(client.post(su+"/exposure",json={"version":999,"day":"2024-01-01"}).status_code,409)
        self.assertEqual(client.post(su+"/exposure",json={"version":5,"day":"2024-01-02"}).status_code,422)
        # The previous market refresh removed the manual resolution; the
        # unavailable group should not acquire a disclosure by name guessing.
        er=client.post(su+"/exposure",json={"version":5,"day":"2024-01-01"})
        self.assertEqual(er.status_code,200)
        self.assertEqual(er.json()["exposure"]["coverage_pct"],0)
        self.assertEqual(client.get(su).json()["exposure"]["method"],"M08.1")
        self.assertEqual(client.post(url+"/exposure",json={"version":4,"day":"2024-01-01"}).status_code,409)
        self.assertEqual(client.post(su+"/market",json={"version":6,"target":"2024-01-01","batches":[batch]}).status_code,200)
        self.assertNotIn("exposure",client.get(su).json())
        login("admin")
        self.assertEqual(client.post(su+"/market/resolve",json={"version":7,"index":0,"batch":batch,"code":"SIF-1","reason":"Synthetic source confirmation"}).status_code,200)
        login("a")
        covered=client.post(su+"/exposure",json={"version":8,"day":"2024-01-01"})
        self.assertEqual(covered.status_code,200)
        self.assertEqual(covered.json()["exposure"]["coverage_pct"],100)
        self.assertEqual(covered.json()["exposure"]["stocks"][0]["long_pct"],80)
        login("a")
        from health import DEFAULT
        import copy
        rules=copy.deepcopy(DEFAULT)
        # A single enabled metric demonstrates deliberate policy configuration.
        for k in rules:rules[k]["weight"]=100 if k=="scheme_concentration" else 0
        hp={"name":"Synthetic diagnostic policy","period":"3Y","rules":rules,"approved":True}
        self.assertEqual(client.post("/health/policies",json=hp).status_code,403)
        login("admin")
        self.assertEqual(client.post("/health/policies",json=dict(hp,approved=False)).status_code,422)
        policy=client.post("/health/policies",json=hp)
        self.assertEqual(policy.status_code,200)
        pid=policy.json()["id"]
        login("b")
        self.assertEqual(client.post(su+"/health",json={"version":9,"policy_id":pid}).status_code,403)
        login("a")
        self.assertEqual(client.post(su+"/health",json={"version":999,"policy_id":pid}).status_code,409)
        result=client.post(su+"/health",json={"version":9,"policy_id":pid})
        self.assertEqual(result.status_code,200)
        self.assertEqual(result.json()["health"]["score"],0)
        self.assertEqual(result.json()["health"]["available_weight"],100)
        self.assertEqual(client.get(su).json()["health"]["policy"]["id"],pid)
        self.assertEqual(client.post(url+"/health",json={"version":4,"policy_id":pid}).status_code,409)
        self.assertEqual(client.post(su+"/exposure",json={"version":10,"day":"2024-01-01"}).status_code,200)
        self.assertNotIn("health",client.get(su).json())
        login("a")
        self.assertNotIn(b"ABCDE1234F", Path(api.path).read_bytes())

    def test_session_controls(self):
        def exchange(email, domain="example.test"):
            with patch("api.verify_oauth2_token",return_value=dict(hd=domain,email_verified=True,email=email)):
                return client.post("/login",headers={"Authorization":"Bearer "+secrets.token_hex(24)})
        def auth(email):
            return {"Authorization":"Bearer "+exchange(email).json()["token"]}
        email="pending@example.test"
        self.assertEqual(exchange(email,"other.test").status_code,403)
        self.assertEqual(exchange(email).status_code,403)
        root=auth(api.admin)
        self.assertIn(email,[r["email"] for r in client.get("/staff",headers=root).json()])
        body=dict(email=email,permissions=["view"])
        self.assertEqual(client.put("/staff",headers=root,json=body).status_code,200)
        h=auth(email)
        self.assertEqual(client.get("/dashboard",headers=h).status_code,200)
        self.assertEqual(client.get("/audit",headers=h).status_code,403)
        self.assertEqual(client.post("/clients/export",headers=h,json={}).status_code,403)
        self.assertEqual(client.put("/staff",headers=h,json=body).status_code,403)
        with api.sqlite3.connect(api.path) as db:
            db.execute("UPDATE sessions SET touched=touched-1800 WHERE email=?",(email,))
        self.assertEqual(client.get("/me",headers=h).status_code,401)
        h=auth(email)
        self.assertEqual(client.post("/logout",headers=h).status_code,200)
        self.assertEqual(client.get("/me",headers=h).status_code,401)
        h=auth(email)
        self.assertEqual(client.put("/staff",headers=root,json=dict(body,active=False)).status_code,200)
        self.assertEqual(client.get("/me",headers=h).status_code,401)
        self.assertEqual(exchange(email).status_code,403)
        events={e["action"] for e in client.get("/audit",headers=root).json()}
        self.assertTrue({"timeout","logout","login","login.denied","denied"} <= events)
