import io
import unittest
import openpyxl
from reportlab.platypus import SimpleDocTemplate,Table,TableStyle
from reportlab.lib.colors import black
from engine import import_snapshot
from mint_valuation import HEADERS

PAN="ABCDE1234F"
metadata="Portfolio Valuation Report as on 01-01-2024"
data=[
 [HEADERS[0],*HEADERS[1:], "COMMENTS"],
 ["Sample Investor ("+PAN+")"],
 ["Equity"],
 ["Example Direct (G)","0001",10,100,12,120,0,20,365,20,20,""],
 ["Equity Total",None,None,100,None,120,0,20,365,20,20],
 ["Grand Total",None,None,100,None,120,0,20,365,20,20],
]
def xlsx(rows):
 book=openpyxl.Workbook(); sheet=book.active
 sheet.append([metadata]);sheet.append(["Client: Sample Investor"])
 for row in rows:sheet.append(row)
 summary=book.create_sheet("Summary");summary.append(["SCHEME","PURCHASE NAV"])
 buf=io.BytesIO();book.save(buf);return buf.getvalue()
def pdf(rows):
 buf=io.BytesIO()
 # A deliberately synthetic ruled table, with full-width report title and investor PAN.
 full=[[metadata]+[""]*11]+[list(row)+[""]*(12-len(row)) for row in rows]
 table=Table(full,colWidths=[170,65,85,85,85,85,55,50,90,105,70,50])
 table.setStyle(TableStyle([("GRID",(0,0),(-1,-1),0.5,black),("FONTNAME",(0,0),(-1,-1),"Helvetica"),("FONTSIZE",(0,0),(-1,-1),7),("SPAN",(0,0),(-1,0)),("SPAN",(0,2),(-1,2)),("SPAN",(0,3),(-1,3))]))
 SimpleDocTemplate(buf,pagesize=(1120,500),leftMargin=10,rightMargin=10).build([table]);return buf.getvalue()
class MintValuation(unittest.TestCase):
 def test_excel(self):
  result=import_snapshot(xlsx(data),"Mint","",PAN)
  self.assertEqual(result["total"],"120")
  self.assertEqual(result["purchase_value"],"100")
  self.assertEqual(result["positions"][0]["folio"],"0001")
  self.assertIsNone(result["positions"][0]["isin"])
  self.assertIsNone(result["positions"][0]["units"])
  self.assertIsNone(result["positions"][0]["xirr_pct"])
 def test_reject(self):
  with self.assertRaises(ValueError):import_snapshot(xlsx(data),"Mint","","AAAAA0000A")
  with self.assertRaises(ValueError):import_snapshot(xlsx(data[:-1]),"Mint","",PAN)
  with self.assertRaises(ValueError):import_snapshot(xlsx(data[:4]+[data[3]]+data[4:]),"Mint","",PAN)
 def test_pdf(self):
  result=import_snapshot(pdf(data),"Mint","",PAN)
  self.assertEqual(result["total"],"120")
  self.assertEqual(result["positions"][0]["reported_cagr_pct"],"20")

def summary_pdf(*, mismatch=False, missing_folio=False):
    """Fictional two-page report exercising the vendor's summary layout."""
    from reportlab.platypus import PageBreak, Spacer
    from mint_valuation import SUMMARY_HEADERS
    buf=io.BytesIO()
    def grid(rows,widths,spans=()):
        t=Table(rows,colWidths=widths)
        t.setStyle(TableStyle([("GRID",(0,0),(-1,-1),0.5,black),
            ("FONTSIZE",(0,0),(-1,-1),8),*spans]))
        return t
    title=grid([["Portfolio Valuation Summary"],["As on 01-01-2024"],["Synthetic investor ("+PAN+")"]],[300])
    overview=grid([["Investment snapshot since 01-01-2023",""],
        ["Investment (A)","100"],["Current Value (G)","125" if mismatch else "120"],
        ["Lifetime XIRR","18.25 %"]],[200,100])
    h=SUMMARY_HEADERS.copy()
    h[1]="Avg. Purchase\nNAV"
    h[7]="Abs Ret\n(%)"
    h[8]="Avg\nHolding\nDays"
    rows=[h,["Synthetic investor ("+PAN+")"]+[""]*9,
          ["Equity"]+[""]*9,
          ["Example Direct (G)" if missing_folio else "Example Direct (G)\n[0001]",10,100,12,120,0,20,20,365,20],
          ["Equity Total :","",100,"",120,0,20,20,365,20],
          ["Grand Total :","",100,"",120,0,20,20,365,20],
          ["SIP Summary\nScheme Folio"]+[""]*9]
    detail=grid(rows,[180,85,100,90,100,65,60,75,75,80],
        [("SPAN",(0,1),(-1,1)),("SPAN",(0,2),(-1,2)),("SPAN",(0,6),(-1,6))])
    SimpleDocTemplate(buf,pagesize=(1150,590),leftMargin=10,rightMargin=10).build([title,Spacer(1,20),overview,PageBreak(),detail])
    return buf.getvalue()

class MintSummaryPDF(unittest.TestCase):
    def test_real_layout_shape(self):
        a=import_snapshot(summary_pdf(),"Mint","",PAN)
        self.assertEqual(a["positions"][0]["folio"],"0001")
        self.assertEqual(a["positions"][0]["holding_days"],"365")
        self.assertEqual(a["positions"][0]["reported_absolute_pct"],"20")
        self.assertEqual(a["reported_lifetime_xirr_pct"],"18.25")
        self.assertIsNone(a["positions"][0]["xirr_pct"])
        b=import_snapshot(xlsx(data),"Mint","",PAN)
        self.assertEqual(a["total"],b["total"])
    def test_reject_inconsistent_pdf(self):
        for raw,pan in [(summary_pdf(mismatch=True),PAN),
                        (summary_pdf(missing_folio=True),PAN),
                        (summary_pdf(),"AAAAA0000A")]:
            with self.assertRaises(ValueError):
                import_snapshot(raw,"Mint","",pan)
