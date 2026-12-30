import unittest
from valuation import compute, ledger, xirr

def tx(day,kind,cash,units,balance=None):
    return {"date":day,"type":kind,"amount":cash,"units":units,"nav":None,"balance":balance}

def position(name,plan,units,value,transactions=None,opening="0"):
    p=dict(scheme=name,plan=plan,option="Growth",units=units,value=value,isin=None)
    if transactions is not None:p.update(transactions=transactions,opening_units=opening)
    return p

def snapshot(*positions):
    from decimal import Decimal
    return dict(as_of="2024-01-01",total=str(sum(Decimal(p["value"]) for p in positions)),positions=list(positions))

class ValuationTests(unittest.TestCase):
    def test_direct_regular_grouping_and_fifo(self):
        direct=position("Demo Fund Direct (G)","Direct","100","2500",[
            tx("2023-01-01","PURCHASE","1000","100","100"),
            tx("2023-02-01","PURCHASE","600","50","150"),
            tx("2023-07-01","REDEMPTION","-750","-50","100")])
        regular=position("Demo Fund Regular Growth","Regular","200","4000",[
            tx("2023-01-01","PURCHASE","3000","200","200")])
        a=compute(snapshot(direct,regular))
        self.assertEqual(len(a["scheme_groups"]),1)
        self.assertEqual(a["scheme_groups"][0]["value"],"6500.00")
        self.assertEqual(a["scheme_groups"][0]["plans"],{"Direct":"2500.00","Regular":"4000.00"})
        self.assertEqual(a["holdings"][0]["remaining_cost"],"1100.00")
        self.assertEqual(a["realised_gain"],"250.00")
        self.assertEqual(a["unrealised_gain"],"2400.00")
        self.assertEqual(a["net_external_contributions"],"3850.00")
    def test_pair_switches_and_exclude_from_external(self):
        a=position("One Direct Growth","Direct","50","800",[
            tx("2023-01-01","PURCHASE","1000","100"),tx("2023-06-01","SWITCH_OUT","-500","-50")])
        b=position("Two Regular Growth","Regular","50","700",[
            tx("2023-06-01","SWITCH_IN","500","50")])
        r=compute(snapshot(a,b))
        self.assertEqual(r["matched_switch_pairs"],1)
        self.assertEqual(r["net_external_contributions"],"1000.00")
        self.assertEqual(r["portfolio_xirr_pct"],50)
        other=compute(snapshot(b))
        self.assertEqual(other["unmatched_switch_entries"],1)
        self.assertIsNone(other["net_external_contributions"])
        self.assertIsNone(other["portfolio_xirr_pct"])
    def test_missing_history_and_gap(self):
        a=position("A Direct Growth","Direct","10","150",[
            tx("2023-01-01","PURCHASE_SIP","50","5"),tx("2023-03-01","PURCHASE_SIP","50","5")])
        b=position("B Regular Growth","Regular",None,"300")
        r=compute(snapshot(a,b))
        self.assertIsNone(r["fifo_remaining_cost"])
        self.assertEqual(r["sip"]["months_without_recorded_sip"],["2023-02"])
        self.assertIsNone(r["portfolio_xirr_pct"])
        c=dict(a,opening_units="5")
        self.assertIsNone(ledger(c,"2024-01-01")["remaining_cost"])
    def test_reinvest_bonus_charges_and_reported_cost(self):
        a=position("Fund Direct Growth","Direct","17","170",[
            tx("2023-01-01","PURCHASE","100","10"),
            tx("2023-01-01","STAMP_DUTY_TAX",".05",None),
            tx("2023-02-01","DIVIDEND_REINVEST","50","5"),
            tx("2023-03-01","BONUS","0","2"),
            tx("2023-05-01","DIVIDEND_PAYOUT","10",None)])
        a["reported_cost"]="149"
        r=compute(snapshot(a))
        self.assertEqual(r["fifo_remaining_cost"],"150.00")
        self.assertEqual(r["net_external_contributions"],"90.00")
        self.assertEqual(r["cash_distributions"],"10.00")
        self.assertEqual(r["reported_charges"],{"STAMP_DUTY_TAX":"0.05"})
        self.assertEqual(r["holdings"][0]["cost_difference"],"1.00")
        self.assertFalse(r["holdings"][0]["cost_review_required"])
    def test_mismatch_and_nonconventional(self):
        a=position("Fund","Unknown","10","120",[tx("2023-01-01","PURCHASE","100","9","10")])
        self.assertEqual(ledger(a,"2024-01-01")["status"],"partial")
        self.assertIsNone(xirr([("2023-01-01","-100"),("2023-03-01","50"),("2023-04-01","-100"),("2024-01-01","200")]))
    def test_nav_coverage(self):
        a=position("Fund Direct Growth","Direct","100","2000")
        b=position("Fund Regular Growth","Regular","200","3000")
        s=snapshot(a,b)
        s["market"]={"target":"2024-01-02","positions":[
           {"index":0,"kind":"MF","amc":"Demo AMC","name":"Fund","plan":"Direct","indicative_value":"2500.00"},
           {"index":1,"kind":"MF","amc":"Demo AMC","name":"Fund","plan":"Regular","indicative_value":"4000.00"}]}
        r=compute(s)
        self.assertEqual(r["indicative_valuation"]["portfolio_value"],"6500.00")
        self.assertEqual(len(r["scheme_groups"]),1)
        s["market"]["positions"][1]["indicative_value"]=None
        self.assertIsNone(compute(s)["indicative_valuation"]["portfolio_value"])
