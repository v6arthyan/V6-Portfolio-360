import copy,sqlite3,unittest
import health as h

def snapshot():
    return {"total":"1000","as_of":"2024-01-01","positions":[{"value":"200","plan":"Direct"},{"value":"300","plan":"Regular"},{"value":"500","plan":"Regular"}],
      "valuation":{"scheme_groups":[{"name":"A","value":"500","identity":"AMFI","holdings":[0,1]},{"name":"B","value":"500","identity":"AMFI","holdings":[2]}]},
      "market":{"positions":[{"index":0,"code":"1","plan":"Direct","status":"matched"},{"index":1,"code":"2","plan":"Regular","status":"matched"},{"index":2,"code":"3","plan":"Regular","status":"matched"}]},
      "performance":{"as_of":"2024-01-01","groups":[{"name":"A","benchmark":{"name":"TRI A"},"plans":[{"code":"1","comparisons":{"3Y":{"excess_pp":1}}},{"code":"2","comparisons":{"3Y":{"excess_pp":-2}}}]},{"name":"B","benchmark":{"name":"TRI B"},"plans":[{"code":"3","comparisons":{"3Y":{"excess_pp":-4}}}]}]},
      "exposure":{"complete":True,"statement_date":"2024-01-01","coverage_pct":100,"top_5_long_pct":30,"pairs":[{"a":"A","b":"B","overlap_pct":20}],"assets":[{"label":"equity","net_pct":60}]}}

class HealthTests(unittest.TestCase):
    def setUp(self):
        self.policy={"id":1,"name":"Test policy","period":"3Y","rules":copy.deepcopy(h.DEFAULT)}
        self.risk={"min_equity_pct":50,"max_equity_pct":65,"source":"Synthetic agreed range"}
    def test_full_weighted_plan_and_component_scores(self):
        r=h.compute(snapshot(),self.policy,self.risk)
        by={x["key"]:x for x in r["components"]}
        self.assertEqual(by["scheme_concentration"]["score"],0)
        self.assertEqual(by["stock_concentration"]["score"],50)
        self.assertEqual(by["overlap"]["score"],100)
        self.assertEqual(by["performance"]["score"],35)
        self.assertEqual(r["schemes"][0]["score"],70)
        self.assertEqual(r["schemes"][1]["score"],0)
        self.assertEqual(by["risk_alignment"]["score"],100)
        self.assertEqual(r["available_weight"],100)
        self.assertEqual(r["score"],53.75)
    def test_missing_never_reweights(self):
        s=snapshot();s["exposure"]["complete"]=False;s["exposure"]["coverage_pct"]=50
        r=h.compute(s,self.policy,self.risk)
        self.assertIsNone(r["score"]);self.assertEqual(r["available_weight"],45)
        s=snapshot();s["performance"]["groups"][0]["plans"].pop()
        r=h.compute(s,self.policy,None)
        self.assertIsNone(r["score"]);self.assertEqual(r["available_weight"],55)
        self.assertEqual(next(c for c in r["components"] if c["key"]=="performance")["coverage_pct"],70)
        s=snapshot();s["performance"]["as_of"]="2024-01-02"
        self.assertIsNone(h.compute(s,self.policy,self.risk)["score"])
        s=snapshot();s["valuation"]["scheme_groups"][0]["identity"]="Statement name (provisional)"
        self.assertIsNone(h.compute(s,self.policy,self.risk)["score"])
        s=snapshot();s["exposure"]["pairs"]=[]
        self.assertIsNone(h.compute(s,self.policy,self.risk)["score"])
    def test_disable_and_policy_immutability(self):
        rules=copy.deepcopy(h.DEFAULT)
        for k in rules:rules[k]["weight"]=100 if k=="scheme_concentration" else 0
        db=sqlite3.connect(":memory:");db.row_factory=sqlite3.Row;db.executescript(h.SCHEMA)
        pid=h.create(db,"Synthetic only","1Y",rules,"admin")
        p=h.policy(db,pid)
        r=h.compute(snapshot(),p,None)
        self.assertEqual(r["score"],0)
        self.assertEqual(r["available_weight"],100)
        newer=copy.deepcopy(rules);newer["scheme_concentration"]["good"]=50;newer["scheme_concentration"]["watch"]=80
        h.create(db,"Other version","1Y",newer,"admin")
        self.assertEqual(h.policy(db,pid)["rules"],rules)
        self.assertEqual(h.compute(snapshot(),h.policies(db)[0],None)["score"],100)
        for bad in [dict(rules,scheme_concentration={"weight":99,"good":25,"watch":40}),dict(rules,scheme_concentration={"weight":100,"good":50,"watch":20}),dict(rules,scheme_concentration={"weight":100,"good":float("nan"),"watch":40})]:
            with self.assertRaises(ValueError):h.validate(bad,"1Y")
        with self.assertRaises(ValueError):h.compute(snapshot(),self.policy,{"min_equity_pct":70,"max_equity_pct":20,"source":"Invalid range"})

if __name__=="__main__":unittest.main()
