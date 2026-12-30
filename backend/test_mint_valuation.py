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
