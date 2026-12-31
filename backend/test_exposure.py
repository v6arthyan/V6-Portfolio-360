import sqlite3, unittest
from datetime import date
from decimal import Decimal
import market, exposure as e
from test_market import feed

DAY=date(2024,1,1)
HEADER=",".join(e.FIELDS)+"\n"
A="INE000000001";B="INE000000002";C="INE000000003"
def equity(isin,name,weight,side="long",sector="Finance",cap="Large"):
    return f"equity,{isin},{name},{sector},{cap},{side},{weight},\n"
def cash(weight):return f"cash,,Cash,,,long,{weight},\n"
def fund(isin,weight,child=None):return f"fund,{isin},Underlying,,,long,{weight},{child or ''}\n"
def raw(*rows):return (HEADER+"".join(rows)).encode()

class ExposureTests(unittest.TestCase):
    def setUp(self):
        self.db=sqlite3.connect(":memory:");self.db.row_factory=sqlite3.Row
        self.db.executescript(market.SCHEMA+e.SCHEMA)
        self.nav=market.install(self.db,"SIF",feed())
        self.quotes=market.quotes(self.db,[self.nav],DAY.isoformat())
    def install(self,code,*rows,day=DAY):
        return e.install(self.db,self.nav,code,day,"Synthetic disclosure",raw(*rows))
    def review(self):
        # Two plan holdings of the SAME scheme; one distinct scheme.
        positions=[dict(value="200"),dict(value="300"),dict(value="500")]
        matches=[dict(self.quotes[i],index=i,kind="SIF") for i in range(3)]
        return {"as_of":"2024-01-05","total":"1000","positions":positions,"market":{"positions":matches},
          "valuation":{"scheme_groups":[dict(name="Demo Fund 0",value="500",holdings=[0,1]),dict(name="Demo Fund 1",value="500",holdings=[2])]}}
    def test_overlap_and_short(self):
        a=self.install("SIF-1",equity(A,"Stock A",60),equity(B,"Stock B",30),equity(C,"Stock C",10,"short"),cash(20))
        self.install("SIF-3",equity(A,"Stock A",20),equity(B,"Stock B",50),cash(30))
        r=e.compute(self.db,self.review(),DAY)
        self.assertTrue(r["complete"])
        self.assertEqual(r["coverage_pct"],100)
        self.assertEqual(r["groups"][0]["batch"],a)
        self.assertEqual(r["pair_count"],1)
        self.assertEqual(r["pairs"][0]["overlap_pct"],50)
        stocks={s["isin"]:s for s in r["stocks"]}
        self.assertEqual(stocks[A]["long_pct"],40)
        self.assertEqual(stocks[A]["scheme_count"],2)
        self.assertEqual(stocks[C]["short_pct"],5)
        self.assertEqual(stocks[C]["net_pct"],-5)
        self.assertEqual(r["sif"][0]["gross_pct"],100)
        # full denominator remains 1000 even if second disclosure is missing
        self.db.execute("DELETE FROM disclosure_batches WHERE id!=?",(a,))
        r=e.compute(self.db,self.review(),DAY)
        self.assertEqual(r["coverage_pct"],50)
        self.assertEqual(r["pairs"],[])
        self.assertEqual(r["stocks"][0]["long_pct"],30)
    def test_child_and_partial(self):
        child=self.install("SIF-5",equity(A,"Stock A",80),cash(20))
        self.install("SIF-1",fund("INF000000004",50,child),equity(B,"Stock B",50))
        self.install("SIF-3",equity(A,"Stock A",100))
        r=e.compute(self.db,self.review(),DAY)
        self.assertEqual(r["pairs"][0]["overlap_pct"],40)
        self.assertIn(child,r["batches"])
        self.assertEqual(next(s for s in r["stocks"] if s["isin"]==A)["long_pct"],70)
        conflict=self.install("SIF-1",fund("INF000000004",50),equity(B,"Stock B",50))
        r=e.compute(self.db,self.review(),DAY)
        self.assertEqual(r["groups"][0]["status"],"Unavailable")
        r=e.compute(self.db,self.review(),DAY,{"0":conflict})
        self.assertEqual(r["groups"][0]["status"],"Partial")
        self.assertEqual(r["coverage_pct"],50)
        self.assertEqual(r["pairs"],[])
        self.assertEqual(next(a for a in r["assets"] if a["label"]=="fund")["long_pct"],25)
        with self.assertRaises(ValueError):self.install("SIF-1",fund("INF000000005",100,child))
        with self.assertRaises(ValueError):e.compute(self.db,self.review(),DAY,{"1":conflict})
    def test_import_validation_and_dates(self):
        a=self.install("SIF-1",equity(A,"Stock A",50),cash(50))
        self.assertEqual(a,self.install("SIF-2",cash(50),equity(A,"Stock A",50)))
        for payload in [raw(equity(A,"Stock A",50),equity(A,"Stock A",50)),raw(equity("BAD","Stock A",100)),raw(cash(-1)),raw(equity(A,"Stock A","NaN")),raw(fund("INF000000004",100,999))]:
            with self.assertRaises(ValueError):e.install(self.db,self.nav,"SIF-1",DAY,"Synthetic disclosure",payload)
        with self.assertRaises(ValueError):e.parse_rows(raw(cash(50)),"MF")
        with self.assertRaises(ValueError):e.compute(self.db,self.review(),date(2024,1,6))
        with self.assertRaises(ValueError):e.compute(self.db,self.review(),date(2023,11,1))
        self.assertEqual(e.compute(self.db,self.review(),date(2024,1,2))["coverage_pct"],0)

if __name__=="__main__":unittest.main()
