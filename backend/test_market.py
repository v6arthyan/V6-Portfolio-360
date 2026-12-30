import sqlite3
import unittest
from unittest.mock import patch
from datetime import date
import market

HEADER="Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Plan;Option;Net Asset Value;Date\n"
def feed(day="01-Jan-2024",nav="25",n=20):
    return (HEADER+"Open Ended Schemes(Equity)\nFictional SIF\n"+
        "\n".join(f"SIF-{i+1};INF00000{i:04};-;Demo Fund {i//2};{'Direct' if i%2==0 else 'Regular'} Plan;Growth;{nav if i%2==0 else '20'};{day}" for i in range(n))).encode()

class MarketTests(unittest.TestCase):
    def setUp(self):
        self.db=sqlite3.connect(":memory:")
        self.db.row_factory=sqlite3.Row
        self.db.executescript(market.SCHEMA)
    def tearDown(self):self.db.close()
    def test_batch_validation_and_reproducibility(self):
        a=market.install(self.db,"SIF",feed())
        self.assertEqual(market.install(self.db,"SIF",feed()),a)
        with self.assertRaises(ValueError):
            market.install(self.db,"SIF",feed(n=1))
        with self.assertRaises(ValueError):
            market.install(self.db,"SIF",feed(day="31-Dec-2023"))
        self.assertEqual(market.status(self.db)[0]["id"],a)
        b=market.install(self.db,"SIF",feed(nav="26",day="02-Jan-2024"))
        self.assertNotEqual(a,b)
        self.assertEqual(market.quotes(self.db,[a],"2024-01-01")[0]["nav"],"25")
        self.assertEqual(market.quotes(self.db,[b],"2024-01-01"),[])
        c=market.install(self.db,"SIF",feed(day="31-Dec-2023",n=2),historical=True)
        self.assertEqual(market.status(self.db)[0]["id"],b)
        self.assertEqual(len(market.quotes(self.db,[c],"2024-01-01")),2)
    def test_plan_specific_matching(self):
        bid=market.install(self.db,"SIF",feed())
        quotes=market.quotes(self.db,[bid],"2024-01-01")
        direct=dict(scheme="Demo Fund 0 Direct (G)",plan="Direct",option="Growth",isin="INF000000000",units="100",value="2200")
        regular=dict(scheme="Demo Fund 0 Reg (G)",plan="Regular",option="Growth",units="200",value="3900")
        mint=dict(regular,units=None)
        mismatch=dict(direct,plan="Regular")
        unknown=dict(regular,scheme="Demo Fund 0",plan="Unknown")
        r=market.match_positions([direct,regular,mint,mismatch,unknown],quotes,"2024-01-01")
        self.assertEqual([p["status"] for p in r],["matched","matched","matched","ambiguous","unmatched"])
        self.assertEqual([r[0]["indicative_value"],r[1]["indicative_value"]],["2500.00","4000.00"])
        self.assertIsNone(r[2]["indicative_value"])
        self.assertEqual(market.match_positions([direct],quotes,"2024-02-01")[0]["status"],"stale")
        self.assertIsNone(market.match_positions([direct],quotes,"2024-02-01")[0]["indicative_value"])
    def test_zero_nav_and_legacy_feed(self):
        bid=market.install(self.db,"SIF",feed(nav="0"))
        q=market.quotes(self.db,[bid],"2024-01-01")
        r=market.match_positions([dict(scheme="Demo",isin="INF000000000",units="100",value="100")],q,"2024-01-01")[0]
        self.assertEqual(r["status"],"unavailable")
        self.assertIsNone(r["indicative_value"])
        legacy=(HEADER.replace("Plan;Option;","")+"Open Ended Schemes(Equity)\nFictional MF\n123;INF000000000;-;Demo Direct Growth;10;01-Jan-2024\n").encode()
        self.assertEqual(market.parse(legacy,"MF")[0][5:7],("Direct","Growth"))
    def test_duplicate_keys(self):
        raw=feed()
        with self.assertRaises(ValueError):market.parse(raw+b"\n"+raw.splitlines()[-1],"SIF")
