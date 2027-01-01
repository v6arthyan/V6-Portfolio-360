// Investwell Mint snapshot ingestion. No raw report or plaintext PAN persisted.
const E=new TextEncoder(), D=new TextDecoder(), MAX=500;
const HEAD=["SCHEME","FOLIO NO","PURCHASE NAV","PURCHASE VALUE","CURRENT NAV","CURRENT VALUE","DIVIDEND","GAIN","AVG HOLDING DAYS","ABSOLUTE RETURN (%)","CAGR (%)"];
const PAN=/\b[A-Z]{5}[0-9]{4}[A-Z]\b/g;
const clean=x=>String(x??"").replace(/\s+/g," ").trim();
const err=msg=>{throw new Error(msg)};
const check=(yes,msg)=>{if(!yes)err(msg)};
const validPan=s=>typeof s==="string"&&/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(s);
const label=s=>typeof s==="string"&&s.trim().length>=2&&s.trim().length<=160&&!(/[\x00-\x1f\x7f]/.test(s));
const dateOK=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s&&s>="1990-01-01"&&s<=new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Kolkata"});
const header=r=>HEAD.every((h,i)=>clean(r[i]).toUpperCase()===h);
// Monetary amounts in paise (rounded to nearest paise). No floating-point sums.
function number(s,field,optional=false){
 let v=clean(s).replaceAll(",","").replaceAll("₹","").replaceAll("%",""); if(!v&&optional)return null;
 if(/^\(.*\)$/.test(v))v="-"+v.slice(1,-1);
 check(/^[+-]?\d{1,12}(?:\.\d{1,10})?$/.test(v),"Invalid "+field);
 return v.replace(/^\+/,"");
}
function cents(s,field){const v=number(s,field),negative=v.startsWith("-"),[a,b=""]=v.replace(/^-/,"").split(".");const n=BigInt(a)*100n+BigInt((b+"00").slice(0,2))+(Number(b[2]||0)>=5?1n:0n);return negative?-n:n}
const fmt=n=>{const neg=n<0n; if(neg)n=-n; return (neg?"-":"")+n/100n+"."+String(n%100n).padStart(2,"0")};
const close=(a,b)=>a-b<=100n&&b-a<=100n;
// Extract an unambiguous investor identifier from statement text, not the filename.
export function statementIdentity(input,manualPan="",manualName=""){
 check(input&&["xlsx","pdf"].includes(input.format)&&typeof input.metadata==="string"&&input.metadata.length<=60000&&Array.isArray(input.rows)&&input.rows.length<=2000,"Invalid report data");
 const ids=[...new Set(input.metadata.match(PAN)||[])];
 check(ids.length===1,"Statement must contain exactly one readable PAN; use an individual investor statement");
 const pan=ids[0];
 check(!manualPan||manualPan===pan,"Entered PAN does not match the statement");
 const names=new Set();
 const nameCandidate=v=>{
   let n=clean(v).replace(/^(?:(?:client|investor|holder|applicant)(?:\s+name)?|name)\s*[:–-]\s*/i,"").replace(/\s*(?:\(|\[)?\s*(?:PAN(?:\s*(?:NO\.?|NUMBER))?\s*[:–-]?\s*)?[(:\[]?\s*$/i,"").trim();
   if(label(n)&&/^[\p{L}][\p{L} .,'’&-]*$/u.test(n)&&! /^(?:pan|portfolio|valuation|report|scheme|address|client|investor|holder|name|folio|as on|mobile|email|disclaimer)\b/i.test(n))names.add(n);
 };
 const lines=input.metadata.split(/\r?\n/);
 for(const line of lines){
   const explicit=line.match(/^(?:(?:client|investor|holder|applicant)\s+name|name)\s*[:–-]\s*(.+)$/i);
   if(explicit)nameCandidate(explicit[1].split(pan)[0]);
   if(line.includes(pan))nameCandidate(line.split(pan)[0].replace(/\bPAN\b.*$/i,""));
 }
 const unique=[...names].filter((n,i,a)=>a.findIndex(x=>x.toLowerCase()===n.toLowerCase())===i);
 const detected=unique.length===1?unique[0]:null;
 check(!manualName||label(manualName),"Enter a valid client name");
 return {pan,name:manualName?manualName.trim():detected,detectedName:detected};
}
export function reconcile(input,expectedPan){
 check(validPan(expectedPan),"Enter a valid PAN");
 check(input&&["xlsx","pdf"].includes(input.format)&&typeof input.metadata==="string"&&input.metadata.length<=60000&&Array.isArray(input.rows)&&input.rows.length<=2000,"Invalid report data");
 const ids=new Set(input.metadata.match(PAN)||[]);check(ids.size===1&&ids.has(expectedPan),"Report PAN does not match this client or report contains multiple PANs");
 const dates=[...input.metadata.matchAll(/Portfolio\s+Valuation\s+Report\s+as\s+on\s+(\d{2})[-/](\d{2})[-/](\d{4})/gi)].map(m=>m[3]+"-"+m[2]+"-"+m[1]);
 check(new Set(dates).size===1&&dateOK(dates[0]),"Missing or inconsistent valuation date");
 let category="",totals=null,positions=[],seen=new Set(),sums=[0n,0n,0n,0n];
 for(const r of input.rows){
  check(Array.isArray(r)&&r.length<=40&&r.every(c=>c==null||["string","number"].includes(typeof c)&&String(c).length<=500),"Invalid statement row");
  if(header(r)||!r.some(c=>clean(c)))continue;
  const name=clean(r[0]),folio=clean(r[1]),rest=r.slice(1,11).some(c=>clean(c));
  if(!name){check(!rest,"Unrecognised row");continue}
  const pans=name.match(PAN);if(pans){check(pans.every(p=>p===expectedPan)&&!rest,"Unrecognised investor row");continue}
  if(/total\s*:?$/i.test(name)&&!folio){
   if(/^grand total\s*:?$/i.test(name)){check(!totals,"Multiple grand totals");totals=[3,5,6,7].map(i=>cents(r[i],"grand total"))}
   continue;
  }
  check(!totals,"Unexpected data after grand total");
  if(!rest){category=name;continue}
  check(category&&folio&&folio.length<=100&&name.length<=220&&positions.length<MAX,"Incomplete holding or portfolio exceeds 500 holdings");
  const key=folio.toLowerCase()+"|"+name.toLowerCase();check(!seen.has(key),"Duplicate folio and scheme");seen.add(key);
  const [cost,value,dividend,gain]=[3,5,6,7].map(i=>cents(r[i],"valuation"));
  const purchaseNav=number(r[2],"purchase NAV"),nav=number(r[4],"current NAV"),days=number(r[8],"holding days");
  check(cost>=0n&&value>=0n&&dividend>=0n&&Number(nav)>0&&Number(purchaseNav)>=0&&Number(days)>=0&&close(value+dividend-cost,gain),"Holding values do not reconcile");
  const plan=/\bdirect\b/i.test(name)?"Direct":/\breg(?:ular)?\b/i.test(name)?"Regular":"Unknown";
  const option=/\bgrowth\b|\(G\)/i.test(name)?"Growth":/\bidcw\b|\bdividend\b/i.test(name)?"IDCW":"Unknown";
  positions.push({scheme:name,folio,category,plan,option,purchaseNav,nav,purchaseValue:fmt(cost),value:fmt(value),dividend:fmt(dividend),gain:fmt(gain),holdingDays:days,absolutePct:number(r[9],"absolute return",true),cagrPct:number(r[10],"CAGR",true)});
  [cost,value,dividend,gain].forEach((v,i)=>sums[i]+=v);
 }
 check(positions.length&&totals&&sums[1]>0n&&sums.every((n,i)=>close(n,totals[i])),"Grand total does not reconcile");
 if(input.snapshotValue!=null)check(close(cents(input.snapshotValue,"snapshot value"),sums[1]),"Snapshot total does not match holdings");
 const buckets={},planBuckets={},schemeBuckets={};
 const schemeName=s=>s.replace(/\s*(?:[-–]\s*)?(?:\(G\)|\bGrowth(?: Option)?|\bIDCW(?: Payout| Reinvestment)?|\bDividend(?: Payout| Reinvestment)?)\s*$/i,"").replace(/\s*(?:[-–]\s*)?\b(?:Direct|Regular|Reg)(?: Plan)?\s*$/i,"").trim().replace(/[-–]\s*$/,"").trim()||s;
 for(const p of positions){const v=cents(p.value,"value");p.weight=Number(v*1000000n/sums[1])/10000;for(const [b,k] of [[buckets,p.category],[planBuckets,p.plan],[schemeBuckets,schemeName(p.scheme)]]){const key=k;const old=Object.hasOwn(b,key)?b[key]:0n;Object.defineProperty(b,key,{value:old+v,writable:true,enumerable:true,configurable:true})}}
 const map=b=>Object.entries(b).map(([name,v])=>({name,value:fmt(v),weight:Number(v*1000000n/sums[1])/10000})).sort((a,b)=>Number(b.value)-Number(a.value));
 return {asOf:dates[0],format:input.format,positions,purchaseValue:fmt(sums[0]),total:fmt(sums[1]),dividend:fmt(sums[2]),gain:fmt(sums[3]),categories:map(buckets),plans:map(planBuckets),schemes:map(schemeBuckets),reportedLifetimeXirr:input.snapshotValue!=null?number(input.lifetimeXirr,"reported XIRR",true):null};
}
const b64=b=>{let s="";for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s)};
const un64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function keys(env){
 check(typeof env.PORTFOLIO_KEY==="string"&&/^[0-9a-f]{64}$/i.test(env.PORTFOLIO_KEY),"Storage key unavailable");
 const root=await crypto.subtle.importKey("raw",Uint8Array.from(env.PORTFOLIO_KEY.match(/../g),s=>parseInt(s,16)),"HKDF",false,["deriveKey"]);
 const k=(info,alg,uses)=>crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt:E.encode("V6 Mint live v1"),info:E.encode(info)},root,alg,false,uses);
 return {aes:await k("records",{name:"AES-GCM",length:256},["encrypt","decrypt"]),hmac:await k("identifiers",{name:"HMAC",hash:"SHA-256",length:256},["sign"])};
}
async function seal(k,id,data){const iv=crypto.getRandomValues(new Uint8Array(12));return b64(iv)+"."+b64(new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:E.encode(id)},k.aes,E.encode(JSON.stringify(data)))))}
async function open(k,id,raw){const [iv,body]=raw.split(".");return JSON.parse(D.decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:un64(iv),additionalData:E.encode(id)},k.aes,un64(body))))}
async function tag(k,text){return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",k.hmac,E.encode(text))),b=>b.toString(16).padStart(2,"0")).join("")}
const response=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...headers}});
const problem=(status,detail)=>response({detail},status);
const idOK=id=>typeof id==="string"&&/^[a-f0-9]{64}$/.test(id);
async function bounded(request){const reader=request.body?.getReader();if(!reader)err("Missing body");let chunks=[],n=0;try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>400000){await reader.cancel();err("Report exceeds size limit")}chunks.push(value)}}finally{reader.releaseLock()}const bytes=new Uint8Array(n);let i=0;for(const c of chunks){bytes.set(c,i);i+=c.length}return JSON.parse(D.decode(bytes))}
export async function mintLive(request,env,user,headers={}){
 const can=(...rights)=>rights.every(r=>user.permissions.includes(r));
 if(!can("view"))return problem(403,"Portfolio view permission required");
 if(!env.PORTFOLIO_KEY)return problem(503,"Portfolio storage unavailable");
 const u=new URL(request.url),k=await keys(env),db=env.DB;
 const audit=(action,target)=>db.prepare("INSERT INTO audit(actor,action,target) VALUES(?,?,?)").bind(user.email,"mint."+action,target);
 if(request.method==="GET"){
  const id=u.searchParams.get("client"),snapshot=u.searchParams.get("snapshot");
  if(id){
   if(!idOK(id)||snapshot&&!idOK(snapshot))return problem(400,"Invalid identifier");
   const client=await db.prepare("SELECT payload,revision FROM mint_clients WHERE id=? AND archived=0").bind(id).first();if(!client)return problem(404,"Client not found");
   const history=(await db.prepare("SELECT id,as_of,created_at FROM mint_snapshots WHERE client_id=? ORDER BY as_of DESC,created_at DESC,id DESC LIMIT 100").bind(id).all()).results;
   const active=snapshot||history[0]?.id, row=active?await db.prepare("SELECT payload FROM mint_snapshots WHERE id=? AND client_id=?").bind(active,id).first():null;
   if(active&&!row)return problem(404,"Statement not found");
   const c=await open(k,id,client.payload);
   return response({client:{id,name:c.name,panMasked:"******"+c.pan.slice(-4),revision:client.revision},history,active,report:row?await open(k,active,row.payload):null});
  }
  const rows=(await db.prepare("SELECT id,payload,revision FROM mint_clients WHERE archived=0 ORDER BY id LIMIT 1000").bind().all()).results;
  const clients=await Promise.all(rows.map(async r=>{const c=await open(k,r.id,r.payload);return {id:r.id,name:c.name,panMasked:"******"+c.pan.slice(-4),revision:r.revision,total:c.total,asOf:c.asOf,holdings:c.holdings}}));
  return response({clients});
 }
 if(request.method!=="POST")return problem(405,"Method not allowed");
 let p;try{p=await bounded(request)}catch{return problem(400,"Invalid or oversized report")}
 if(!p||!["import","rename","archive","download","validate"].includes(p.action))return problem(400,"Unknown operation");
 const right={import:"upload",validate:"upload",rename:"edit",archive:"delete",download:"download"}[p.action];
 if(!can(right)){await audit("denied",p.action).run();return problem(403,"Permission denied")}
 if(p.action==="validate"||p.action==="import"){
  let report,identity;try{identity=statementIdentity(p.report,p.pan||"",p.name||"");report=reconcile(p.report,identity.pan)}catch(e){return problem(422,e.message)}
  const id=await tag(k,"pan:"+identity.pan), existing=await db.prepare("SELECT payload,revision,archived FROM mint_clients WHERE id=?").bind(id).first();
  if(existing?.archived)return problem(409,"Client is archived; contact Super Admin");
  if(p.clientId&&p.clientId!==id)return problem(422,"Selected client PAN does not match statement");
  if(!existing&&!can("edit"))return problem(403,"Client edit permission required to create a new client");
  const old=existing?await open(k,id,existing.payload):null;
  const resolvedName=old?.name??identity.name;
  if(p.action==="validate")return response({report,identity:{pan:identity.pan,name:resolvedName,detectedName:identity.detectedName,clientId:existing?id:null,existing:!!existing}},200,headers);
  if(!label(resolvedName))return problem(422,"Client name not detected; enter it before saving");
  const snapshotId=await tag(k,"snapshot:"+id+":"+JSON.stringify({...report,format:undefined}));
  if(await db.prepare("SELECT id FROM mint_snapshots WHERE id=?").bind(snapshotId).first())return problem(409,"This statement is already imported");
  // Latest valuation summary is only updated by an equal/newer dated snapshot.
  const summary=!old||report.asOf>=old.asOf?{total:report.total,asOf:report.asOf,holdings:report.positions.length}:{total:old.total,asOf:old.asOf,holdings:old.holdings};
  const payload=await seal(k,id,{name:resolvedName,pan:identity.pan,...summary}),cipher=await seal(k,snapshotId,report);
  if(cipher.length>800000)return problem(422,"Statement is too large");
  // INSERT SELECT / conditional audit use optimistic revision; entire batch commits atomically.
  const rev=existing?.revision??0;
  const writes=existing?[db.prepare("UPDATE mint_clients SET payload=?,revision=revision+1 WHERE id=? AND revision=? AND archived=0").bind(payload,id,rev)]:[db.prepare("INSERT INTO mint_clients(id,payload,revision) VALUES(?,?,1)").bind(id,payload)];
  // A conflict must fail the whole transaction, not save a stale summary.
  writes.push(db.prepare("INSERT INTO mint_snapshots(id,client_id,as_of,payload) VALUES(?,(SELECT id FROM mint_clients WHERE id=? AND revision=? AND payload=? AND archived=0),?,?)").bind(snapshotId,id,rev+1,payload,report.asOf,cipher),audit("import",id));
  try{await db.batch(writes)}catch{return problem(409,"Import conflicted with another update; refresh and retry")}
  return response({id,snapshotId,report},201,headers);
 }
 if(!idOK(p.id))return problem(422,"Select a client");
 const row=await db.prepare("SELECT payload,revision FROM mint_clients WHERE id=? AND archived=0").bind(p.id).first();
 if(!row)return problem(404,"Client not found");
 if(p.action==="download"){
  if(!idOK(p.snapshot))return problem(422,"Select a statement");
  const s=await db.prepare("SELECT payload FROM mint_snapshots WHERE id=? AND client_id=?").bind(p.snapshot,p.id).first();if(!s)return problem(404,"Statement not found");
  await audit("download",p.id).run();return response({report:await open(k,p.snapshot,s.payload)},200,headers);
 }
 if(p.revision!==row.revision)return problem(409,"Client changed; refresh and retry");
 if(p.action==="rename"&&!label(p.name))return problem(422,"Enter client name");
 const old=await open(k,p.id,row.payload),cipher=await seal(k,p.id,{...old,name:p.action==="rename"?p.name.trim():old.name});
 const result=await db.batch([db.prepare("UPDATE mint_clients SET payload=?,revision=revision+1,archived=? WHERE id=? AND revision=? AND archived=0").bind(cipher,p.action==="archive"?1:0,p.id,row.revision),db.prepare("INSERT INTO audit(actor,action,target) SELECT ?,?,? FROM mint_clients WHERE id=? AND payload=?").bind(user.email,"mint."+p.action,p.id,p.id,cipher)]);
 if(result[0].meta.changes!==1)return problem(409,"Client changed; refresh and retry");
 return response({ok:true},200,headers);
}

// Research classifications are independent of training data and shared across employees.
export async function schemeResearch(request,env,user,headers={}){
 if(!user.permissions.includes("research"))return problem(403,"Research permission required");
 if(request.method==="GET"){
  const rows=(await env.DB.prepare("SELECT scheme_key,status FROM scheme_research").bind().all()).results;
  return response({ratings:rows},200,headers);
 }
 if(request.method!=="POST")return problem(405,"Method not allowed");
 if(!user.permissions.includes("rate"))return problem(403,"Rating permission required");
 let p;try{p=await bounded(request)}catch{return problem(400,"Invalid request")}
 if(typeof p?.key!=="string"||p.key.length<5||p.key.length>600||!["Approved","Watchlist","Restricted","Not reviewed"].includes(p.status)||/\bdirect\s+plan\b/i.test(p.key))return problem(422,"Invalid scheme classification");
 await env.DB.batch([env.DB.prepare("INSERT INTO scheme_research(scheme_key,status) VALUES(?,?) ON CONFLICT(scheme_key) DO UPDATE SET status=excluded.status,updated_at=CURRENT_TIMESTAMP").bind(p.key,p.status),env.DB.prepare("INSERT INTO audit(actor,action,target) VALUES(?,?,?)").bind(user.email,"research.rate",p.key+" · "+p.status)]);
 return response({ok:true},200,headers);
}
