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
                403,
            )

    def test_returns(self):
        self.assertEqual(
            xirr([("2023-01-01", Decimal(-100)), ("2024-01-01", Decimal(110))]), 10
        )
        self.assertIsNone(xirr([]))

    def test_flow(self):
        def login(name):
            api.app.dependency_overrides[api.identity] = lambda: name + "@example.test"

        self.addCleanup(api.app.dependency_overrides.clear)
        login("admin")
        for name in ["a", "b"]:
            self.assertEqual(
                client.put(
                    "/staff",
                    json=dict(
                        email=name + "@example.test", branch="Lucknow", role="RM"
                    ),
                ).status_code,
                200,
            )
        login("a")
        body = dict(pan="ABCDE1234F", name="Sample Client", rm="a@example.test")
        cid = client.post("/clients", json=body).json()["id"]
        self.assertEqual(client.post("/clients", json=body).status_code, 409)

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
        self.assertEqual(upload(fixture).status_code, 409)
        url = "/reviews/" + result["id"]
        login("b")
        self.assertEqual(client.get(url).status_code, 404)
        self.assertFalse(client.get("/dashboard").json()["clients"])
        self.assertEqual(client.get("/audit").status_code, 403)
        login("a")
        edit = dict(
            version=1, notes="reviewed", actions=[dict(task="Call")], final=True
        )
        self.assertEqual(client.put(url, json=edit).status_code, 200)
        self.assertEqual(client.put(url, json=edit).status_code, 409)
        self.assertEqual(
            client.patch(url + "/actions/0?version=2&status=implemented").status_code,
            200,
        )
        self.assertIn("Test Fund", client.get(url + "/holdings.csv").text)
        self.assertNotIn(b"ABCDE1234F", Path(api.path).read_bytes())
