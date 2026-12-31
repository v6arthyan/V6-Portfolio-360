import sqlite3, unittest
from datetime import date
import market, performance as p

class PerformanceTests(unittest.TestCase):
    def setUp(self):
        self.db=sqlite3.connect(":memory:")
        self.db.row_factory=sqlite3.Row
        self.db.executescript(market.SCHEMA+p.SCHEMA)

    def test_metrics(self):
        end=date(2024,12,31)
        dates=[p.months_back(end,i) for i in range(60,-1,-1)]
        series=(dates,[100*1.01**i for i in range(61)])
        benchmark=(dates,[100*1.005**i for i in range(61)])
        r=p.metrics(series,end,benchmark)
        self.assertAlmostEqual(r["returns"]["1M"]["value"],1)
        self.assertAlmostEqual(r["returns"]["3M"]["value"],3.03)
        self.assertAlmostEqual(r["returns"]["1Y"]["value"],12.68,places=1)
        self.assertAlmostEqual(r["comparisons"]["1M"]["benchmark"],.5)
        self.assertEqual(r["risk"]["volatility_pct"],0)
        self.assertEqual(r["risk"]["monthly_max_drawdown_pct"],0)
        self.assertEqual(r["risk"]["rolling_1y"]["count"],25)
        bad=(dates[:-1],benchmark[1][:-1])
        self.assertFalse(p.metrics(series,end,bad)["comparisons"])
        self.assertIsNone(p.metrics(([end],[100]),end)["returns"]["1Y"]["value"])
        self.assertIsNone(p.metrics((dates[::2],series[1][::2]),end)["risk"]["volatility_pct"])
        drop=(dates[-37:],[100]*35+[80,90])
        self.assertEqual(p.metrics(drop,end)["risk"]["monthly_max_drawdown_pct"],-20)
        self.assertIsNone(p.metrics(([date(2024,12,20),date(2024,11,30)],[110,100]),end)["returns"]["1M"]["value"])

    def test_benchmark_ingestion(self):
        csv=b"date,level\n2023-01-01,100\n2024-01-01,110\n"
        a=p.import_benchmark(self.db,"Test TRI","Synthetic test",csv)
        self.assertEqual(a,p.import_benchmark(self.db,"Test TRI","Synthetic test",csv))
        self.assertEqual(p.benchmarks(self.db)[0]["rows"],2)
        for raw in [b"date,level\n2023-01-01,0\n",b"date,level\n2023-01-01,100\n2023-01-01,101\n",b"date,level\n2023-01-01,NaN\n2024-01-01,100\n",b"foo,bar\na,b\n"]:
            with self.assertRaises(ValueError):p.import_benchmark(self.db,"Test","Synthetic test",raw)

    def test_history_cannot_substitute_or_silently_override(self):
        db=self.db
        for bid in (1,2,3):
            db.execute("INSERT INTO nav_batches VALUES(?,?,?,?,?,?,?,?)",(bid,"MF",str(bid),"2024-01-01","2023-01-01","2024-01-01",2,"test"))
        def add(batch,code,day,nav,plan="Direct",isin="INF000000001"):
            db.execute("INSERT INTO nav_quotes VALUES(?,?,?,?,?,?,?,?,?,?,?)",(batch,code,day,"Test AMC","Equity","Test Fund",plan,"Growth",isin,None,nav))
        add(1,"100","2024-01-01","110")
        add(2,"100","2023-01-01","100")
        add(2,"101","2023-01-01","50","Regular","INF000000002")
        add(3,"100","2023-01-01","75","Regular","INF000000002")
        match=dict(batch=1,kind="MF",code="100",nav_date="2024-01-01")
        series,batches,reason=p.nav_series(db,match,date(2024,1,1))
        self.assertIsNone(reason)
        self.assertEqual(batches,[1,2])
        self.assertAlmostEqual(p.metrics(series,date(2024,1,1))["returns"]["1Y"]["value"],10,places=1)
        add(3,"100","2023-02-01","100")
        add(1,"100","2023-02-01","99")
        self.assertEqual(p.nav_series(db,match,date(2024,1,1))[2],"Conflicting historical NAV observations")
        # Exact current quote is Growth; an IDCW anchor cannot be measured.
        db.execute("UPDATE nav_quotes SET option='IDCW' WHERE batch=1 AND day='2024-01-01'")
        self.assertIsNone(p.nav_series(db,match,date(2024,1,1))[0])
