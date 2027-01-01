// D1-backed authenticated portfolio pilot. Only fictional fixture holdings are
// accepted. The existing Python parser/analytics are not replaced by this service.
const ANALYSES=["valuation","cashflows","sip","xirr","returns","benchmark","category","risk","rolling","allocation","amc","stock","sector","overlap","sif","health","research","shortlist","rebalance"];
const SECTIONS=["Summary","Holdings","Valuation","Scenario","Performance & risk","Overlap & exposure","Health score"];
const STAGES=["Overview","Statement","Analysis selection","Holdings","Valuation & SIP","Performance & risk","Overlap & exposure","Health score","Alternatives","Rebalance model","Report","Follow-up"];
const DATES=["2026-12-26","2027-01-09","2026-12-30","2027-01-12","2026-12-24","2027-01-05"];
const HASHES={xlsx:"5bf718d0898ad0d1e6c57705cea15844e452199d4b385219277033d922cd62a0",pdf:"77b4c010006e999b2b8582d414cb703abcfbe1b95ca22427828a7bb254893944"};
const RATINGS=["Not reviewed","Approved","Watchlist","Restricted"];
const PERMISSIONS={create:["view","edit"],rename:["view","edit"],archive:["view","delete"],upload:["view","upload"],review:["view","review"],download:["view","download"],rate:["research","rate"],template:["view","review"],remove_template:["view","review"],defaults:["view","review"]};
const enc=new TextEncoder(), dec=new TextDecoder();
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...headers}});
const fail=(status,detail)=>json({detail},status);
const selection=()=>({analysis:[...ANALYSES],report_sections:[...SECTIONS]});
const fresh=(date,source="CAS PDF",defaults=selection())=>({date,source,status:"Due",shift:0,notes:"",done:false,parts:[...defaults.report_sections],workspace:{revision:0,stage:"Overview",analysis:[...defaults.analysis],report_sections:[...defaults.report_sections],visited:["Overview"],input_changed:false}});
const initial=()=>({nextId:6,clients:DATES.map((date,id)=>({id,fixture:id,label:"Demo Investor "+String(id+1).padStart(2,"0"),archived:false,review:fresh(date),history:[]})),ratings:Array(5).fill("Not reviewed"),defaults:selection(),templates:{}});
const base64=b=>btoa(String.fromCharCode(...b));
function b64large(b){let s="";for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s)}
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function key(env){const hex=env.PORTFOLIO_KEY;if(typeof hex!=="string"||!/^[0-9a-f]{64}$/i.test(hex))throw Error("Portfolio key unavailable");return crypto.subtle.importKey("raw",Uint8Array.from(hex.match(/../g),v=>parseInt(v,16)),{name:"AES-GCM"},false,["encrypt","decrypt"])}
async function seal(env,state){const iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:enc.encode("V6-portfolio-pilot-v1")},await key(env),enc.encode(JSON.stringify(state)));return base64(iv)+"."+b64large(new Uint8Array(cipher))}
async function open(env,payload){const [iv,body]=payload.split(".");return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(iv),additionalData:enc.encode("V6-portfolio-pilot-v1")},await key(env),unb64(body))))}
const has=(user,rights)=>rights.every(r=>user.permissions.includes(r));
const subset=(v,allowed)=>Array.isArray(v)&&v.length<=allowed.length&&new Set(v).size===v.length&&v.every(x=>allowed.includes(x));
const validSelection=v=>v&&subset(v.analysis,ANALYSES)&&subset(v.report_sections,SECTIONS);
const day=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const label=v=>typeof v==="string"&&/^Demo Investor [0-9]{2,4}(?: [A-Z]{1,6})?$/.test(v);
const plain=(o)=>o&&typeof o==="object"&&!Array.isArray(o);
const keys=(o,allowed)=>plain(o)&&Object.keys(o).every(k=>allowed.includes(k));
const publicState=(state,revision,user)=>({revision,clients:has(user,["view"])?state.clients.filter(c=>!c.archived).map(({history,archived,...c})=>({...c,priorReviews:history.length})):[],ratings:has(user,["research"])?state.ratings:[],prefs:has(user,["view"])?{defaults:state.defaults,templates:state.templates[user.email]??[]}:null,pilot:true});
async function load(env){let row=await env.DB.prepare("SELECT revision,payload FROM portfolio_pilot WHERE id=1").bind().first();if(!row){await env.DB.prepare("INSERT OR IGNORE INTO portfolio_pilot(id,revision,payload,last_operation) VALUES(1,0,?, 'seed')").bind(await seal(env,initial())).run();row=await env.DB.prepare("SELECT revision,payload FROM portfolio_pilot WHERE id=1").bind().first()}return {revision:row.revision,state:await open(env,row.payload)}}
function validWorkspace(w,previous){return keys(w,["revision","stage","analysis","report_sections","visited","input_changed"])&&Number.isInteger(w.revision)&&w.revision===previous.revision&&STAGES.includes(w.stage)&&validSelection(w)&&subset(w.visited,STAGES)&&typeof w.input_changed==="boolean"}
async function readJson(request){const declared=Number(request.headers.get("Content-Length")||0);if(declared>16000)throw Error("Request too large");const raw=await request.text();if(raw.length>16000)throw Error("Request too large");return JSON.parse(raw)}
export async function portfolio(request,env,user,sessionHeaders={}){
 if(!user.permissions.some(p=>p==="view"||p==="research"))return fail(403,"Portfolio access required");
 if(!env.PORTFOLIO_KEY)return fail(503,"Portfolio storage is not configured");
 const method=request.method;
 if(method!=="GET"&&method!=="POST")return fail(405,"Method not allowed");
 if(method==="GET"){const {state,revision}=await load(env);return json(publicState(state,revision,user))}
 let p;try{p=await readJson(request)}catch{return fail(400,"Invalid input")}
 if(!plain(p)||!Object.hasOwn(PERMISSIONS,p.action))return fail(400,"Unknown portfolio operation");
 if(!has(user,PERMISSIONS[p.action])||(p.action==="defaults"&&user.role!=="Admin")){
  await env.DB.prepare("INSERT INTO audit(actor,action,target) VALUES(?,?,?)").bind(user.email,"portfolio.denied",p.action).run();
  return fail(403,"Permission denied");
 }
 const {state,revision}=await load(env);
 if(!Number.isSafeInteger(p.revision)||p.revision!==revision)return fail(409,"Portfolio changed on another device. Refresh and try again.");
 const c=Number.isSafeInteger(p.id)?state.clients.find(x=>x.id===p.id&&!x.archived):undefined;
 let target="workspace"; const bad=()=>fail(422,"Invalid portfolio input");
 if(["rename","archive","upload","review"].includes(p.action)&&!c)return fail(404,"Portfolio not found");
 if(c)target=String(c.id);
 switch(p.action){
  case "create":{
   if(state.clients.length>=100)return fail(422,"Pilot client limit reached");
   const id=state.nextId++;
   state.clients.push({id,fixture:0,label:"Demo Investor "+String(id+1).padStart(2,"0"),archived:false,review:fresh(DATES[0],"CAS PDF",state.defaults),history:[]});target=String(id);break;
  }
  case "rename":if(!label(p.label))return fail(422,"Use a fictional label, for example Demo Investor 07 QA.");c.label=p.label;break;
  case "archive":c.archived=true;break;
  case "upload":{
   if(!Object.hasOwn(HASHES,p.format)||p.hash!==HASHES[p.format])return fail(422,"Only the provided fictional training statement is accepted");
   if(c.history.length>=30)return fail(422,"Pilot review history limit reached");
   c.history.push({fixture:c.fixture,review:c.review,saved_at:new Date().toISOString()});
   c.fixture=0;c.review=fresh(c.review.date,p.format==="xlsx"?"Investwell Mint Excel":"Investwell Mint PDF",state.defaults);
   c.review.status="Draft";c.review.workspace={...c.review.workspace,stage:"Statement",visited:["Statement"],input_changed:true};break;
  }
  case "review":{
   const patch=p.patch;if(!keys(patch,["date","status","shift","notes","done","parts","workspace"]))return bad();
   if(c.review.status==="Final"&&Object.keys(patch).some(k=>!["date","done"].includes(k)))return fail(409,"Final review is read-only");
   if("date"in patch&&!day(patch.date)||"shift"in patch&&(!Number.isFinite(patch.shift)||patch.shift<0||patch.shift>30)||"notes"in patch&&(typeof patch.notes!=="string"||patch.notes.length>2000)||"done"in patch&&typeof patch.done!=="boolean"||"status"in patch&&!["Draft","Final"].includes(patch.status)||"parts"in patch&&!subset(patch.parts,SECTIONS))return bad();
   if("workspace"in patch){if(!validWorkspace(patch.workspace,c.review.workspace))return bad();patch.workspace={...patch.workspace,revision:c.review.workspace.revision+1,input_changed:c.review.workspace.input_changed}}
   if("parts"in patch&&(!patch.workspace||JSON.stringify(patch.parts)!==JSON.stringify(patch.workspace.report_sections)))return bad();
   if(patch.status==="Final"&&!(patch.parts??c.review.parts).length)return fail(422,"Select at least one report section");
   c.review={...c.review,...patch};break;
  }
  case "rate":if(!Number.isInteger(p.index)||p.index<0||p.index>=state.ratings.length||!RATINGS.includes(p.rating))return bad();state.ratings[p.index]=p.rating;target=String(p.index);break;
  case "template":{
   const t=p.template;if(!keys(t,["name","analysis","report_sections"])||!validSelection(t)||typeof t.name!=="string"||!t.name.trim()||t.name.length>60)return bad();
   const items=(state.templates[user.email]??[]).filter(x=>x.name!==t.name);if(items.length>=30)return bad();state.templates[user.email]=[...items,t];target="personal";break;
  }
  case "remove_template":if(typeof p.name!=="string"||p.name.length>60)return bad();state.templates[user.email]=(state.templates[user.email]??[]).filter(x=>x.name!==p.name);target="personal";break;
  case "defaults":if(!validSelection(p.defaults))return bad();state.defaults={analysis:p.defaults.analysis,report_sections:p.defaults.report_sections};target="management";break;
  case "download":{
   if(!["clients","holdings","report","training"].includes(p.kind)||(["holdings","report"].includes(p.kind)&&!c))return bad();
   await env.DB.prepare("INSERT INTO audit(actor,action,target) VALUES(?,?,?)").bind(user.email,"portfolio.download."+p.kind,c?String(c.id):"all").run();
   return json(publicState(state,revision,user),200,sessionHeaders);
  }
 }
 const operation=crypto.randomUUID();
 const payload=await seal(env,state);if(payload.length>550000)return fail(422,"Pilot storage limit reached");
 const results=await env.DB.batch([
  env.DB.prepare("UPDATE portfolio_pilot SET revision=revision+1,payload=?,last_operation=? WHERE id=1 AND revision=?").bind(payload,operation,revision),
  env.DB.prepare("INSERT INTO audit(actor,action,target) SELECT ?,?,? FROM portfolio_pilot WHERE id=1 AND last_operation=?").bind(user.email,"portfolio."+p.action,target,operation)
 ]);
 if(results[0].meta.changes!==1)return fail(409,"Portfolio changed on another device. Refresh and try again.");
 return json(publicState(state,revision+1,user),200,sessionHeaders);
}
