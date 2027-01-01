export type MintInput={format:"xlsx"|"pdf";metadata:string;rows:(string|number|null)[][];snapshotValue?:string;lifetimeXirr?:string};
const header=["SCHEME","FOLIO NO","PURCHASE NAV","PURCHASE VALUE","CURRENT NAV","CURRENT VALUE","DIVIDEND","GAIN","AVG HOLDING DAYS","ABSOLUTE RETURN (%)","CAGR (%)"];
const norm=(v:unknown)=>String(v??"").replace(/\s+/g," ").trim();
export function workbookInput(sheets:{data:unknown[][]}[]):MintInput{
 const matches=sheets.flatMap(({data})=>{
  if(data.length>10000||data.some(r=>r.length>40))throw Error("Workbook exceeds supported dimensions");
  const n=data.slice(0,20).findIndex(r=>header.every((h,i)=>norm(r[i]).toUpperCase()===h));
  if(n<0)return [];
  return [{metadata:data.map((r,i)=>{const line=r.map(norm).filter(Boolean).join(" ");return i<=n||/\b[A-Z]{5}[0-9]{4}[A-Z]\b/.test(line)||/^\s*(?:client|investor|holder|name)\s*(?:name)?\s*:/i.test(line)?line:norm(r[0])}).join("\n"),rows:data.slice(n+1).map(r=>r.map(c=>c==null?null:norm(c)))}];
 });
 if(matches.length!==1)throw Error("Expected one Mint folio-level Portfolio Valuation Report worksheet");
 return {format:"xlsx",...matches[0]};
}
type PdfItem={str:string;transform:number[];width:number};
type Line={y:number;items:PdfItem[];text:string};
export function pdfLines(items:PdfItem[]):Line[]{
 const lines:Line[]=[];
 for(const i of items){if(!i.str.trim())continue;const y=i.transform[5];let line=lines.find(l=>Math.abs(l.y-y)<2);if(!line){line={y,items:[],text:""};lines.push(line)}line.items.push(i)}
 return lines.sort((a,b)=>b.y-a.y).map(l=>({...l,items:l.items.sort((a,b)=>a.transform[4]-b.transform[4]),text:norm(l.items.map(i=>i.str).join(" "))}));
}
const numeric=/^\(?[+-]?\d[\d,]*(?:\.\d+)?%?\)?$/;
function splitNumeric(text:string):{prefix:string;values:string[]}{
 const words=text.replace(/(\d)\s+%/g,"$1%").split(/\s+/);const values:string[]=[];
 while(words.length&&numeric.test(words[words.length-1]))values.unshift(words.pop()!);
 return {prefix:words.join(" "),values};
}
export function pdfInput(pages:Line[][]):MintInput {
 const metadata=pages.flatMap(p=>p.map(l=>l.text)).join("\n");
 const summary=/Portfolio\s+Valuation\s+Summary/i.test(metadata);
 let meta=metadata;
 if(summary){const dates=[...metadata.matchAll(/^\s*As on\s+(\d{2}[-/]\d{2}[-/]\d{4})\s*$/gim)].map(m=>m[1]);
 if(new Set(dates).size!==1)throw Error("Missing or inconsistent PDF valuation date");
 meta+="\nPortfolio Valuation Report as on "+dates[0]}
 const rows:string[][]=[];let active=false,ended=false,pending:string[]|null=null,previousName="",headerLines=0,found=false;
 let snapshotValue:string|undefined,lifetimeXirr:string|undefined;
 for(const page of pages){
 for(let lineIndex=0;lineIndex<page.length;lineIndex++){
  const line=page[lineIndex],t=line.text;
  if(/Current Value\s*\(G\)/i.test(t)){const p=splitNumeric(t);if(p.values.length===1)snapshotValue=p.values[0]}
  if(/Lifetime XIRR/i.test(t)){const p=splitNumeric(t);if(p.values.length===1)lifetimeXirr=p.values[0]}
  if(ended)continue;
  if(/\bSCHEME\b/i.test(t)&&(/\bNAV\b|\bPURCHASE\b|\bFOLIO\b/i.test(t))){active=true;found=true;headerLines=3;continue}
  if(!active)continue;
  if(headerLines>0){
   headerLines--;
   if(/^(?:NAV|\(?%\)?|DAYS|HOLDING|VALUE|CAGR|GAIN|RETURN|ABS|AVG|PURCHASE|CURRENT|DIVIDEND)(?:\s+(?:NAV|\(?%\)?|DAYS|HOLDING|VALUE|CAGR|GAIN|RETURN|ABS|AVG|PURCHASE|CURRENT|DIVIDEND))*$/i.test(t))continue
  }
  if(/Portfolio Valuation|^As on\s+\d|^Page\s+\d+|^Generated on|^Disclaimer/i.test(t))continue;
  if(/\b[A-Z]{5}\d{4}[A-Z]\b/.test(t)){rows.push([t]);continue}
  if(pending){
   const m=t.match(/^(.*?)\[([0-9][0-9/\- ]*)\]$/);
   if(!m)throw Error("PDF folio not found on expected continuation line");
   pending[0]=norm(pending[0]+" "+m[1]);pending[1]=m[2].trim();rows.push(pending);pending=null;continue;
  }
  const {prefix,values}=splitNumeric(t);
  if(/total\s*:?$/i.test(prefix)){
   if(values.length!==7&&values.length!==4)throw Error("Unrecognised PDF total columns");
   const v=values;rows.push([prefix.replace(/:\s*$/,""),"","",v[0],"",v[1],v[2],v[3],"","",""]);
   if(/^grand total/i.test(prefix))ended=true;
   previousName="";continue
  }
  if(values.length===9){
   let name=norm(previousName+" "+prefix),folio="";previousName="";
   if(summary){const m=name.match(/^(.*?)\s*\[([0-9][0-9/\- ]*)\]$/);if(m){name=m[1];folio=m[2].trim()}}
   else{const m=name.match(/^(.*?)\s+([0-9][0-9/\-]*)$/);if(m){name=m[1];folio=m[2]}}
   const v=values;const row=summary?[name,folio,...v.slice(0,6),v[7],v[6],v[8]]:[name,folio,...v];
   if(!folio&&summary){pending=row;continue}
   if(!folio)throw Error("Missing folio in PDF holding");
   rows.push(row);continue
  }
  // Folio is numeric in the conventional layout, so it can be captured as the tenth trailing number.
  if(!summary&&values.length===10){rows.push([norm(previousName+" "+prefix),values[0],...values.slice(1)]);previousName="";continue}
  if(values.length)throw Error("Unrecognised PDF row; use Mint Excel if this layout differs");
  const next=splitNumeric(page[lineIndex+1]?.text??"");
  if((next.values.length===9||next.values.length===10)&&(!next.prefix||/^\[[0-9/\- ]+\]$/.test(next.prefix)))previousName=norm(previousName+" "+t);
  else if(!rows.length||rows.at(-1)!.length===1||/total\s*:?$/i.test(rows.at(-1)![0]))rows.push([t]);
  else previousName=norm(previousName+" "+t);
 }
 }
 if(!found||!ended||pending||previousName)throw Error("Incomplete PDF valuation table");
 return {format:"pdf",metadata:meta,rows,snapshotValue,lifetimeXirr};
}
export async function readMint(file:File,password?:string):Promise<MintInput>{
 if(file.size>8*1024*1024)throw Error("File must be smaller than 8 MB");
 if(/\.xlsx$/i.test(file.name)){
  const {default:read}=await import("read-excel-file/browser");
  return workbookInput(await read(file,{parseNumber:s=>s}));
 }
 if(!/\.pdf$/i.test(file.name))throw Error("Select an XLSX or PDF file");
 const pdfjs=await import("pdfjs-dist");
 pdfjs.GlobalWorkerOptions.workerSrc=new URL("pdfjs-dist/build/pdf.worker.min.mjs",import.meta.url).toString();
 const task=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),password, useSystemFonts:false, disableFontFace:true, useWorkerFetch:false});
 try{
  const doc=await task.promise;if(doc.numPages>100)throw Error("PDF exceeds 100 pages");
  const pages:Line[][]=[];
  for(let n=1;n<=doc.numPages;n++){const page=await doc.getPage(n),content=await page.getTextContent();const lines=pdfLines(content.items.filter((i):i is PdfItem & typeof i=>"str" in i));if(!lines.length)throw Error("Scanned PDFs are not supported");pages.push(lines)}
  return pdfInput(pages);
 }finally{await task.destroy()}
}
