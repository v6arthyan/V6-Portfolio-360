// V6 Portfolio 360 | M02 access service
// Standalone, Google Workspace authenticated, D1-backed, no portfolio data.
const RIGHTS = ["view","edit","upload","review","download","research","rate","delete"];
const COOKIE = "v6p360_session";
const TTL = 30 * 60;

const PAGE = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>V6 Portfolio 360 | Staff Access</title><style>body{font:15px system-ui,Segoe UI,sans-serif;background:#f5f7fb;color:#142e53;margin:0}header{background:#122d50;color:white;padding:24px 6vw;border-bottom:4px solid #f47f20}header b{font-size:24px}main{max-width:1050px;margin:32px auto;padding:0 18px}section{background:white;border:1px solid #dae1eb;border-radius:12px;padding:24px;margin-bottom:18px}h2{margin:0 0 16px;font-size:19px}p{line-height:1.6}.muted{color:#63758b}.orange{color:#bd580e}.tag{background:#e8eef5;padding:5px 10px;border-radius:18px;font-size:13px}button{padding:9px 15px;border:0;border-radius:7px;background:#122d50;color:#fff;cursor:pointer;margin:4px 6px 4px 0}button:hover{background:#234a78}button.danger{background:#9e3740}button:disabled{opacity:.5;cursor:not-allowed}label{display:inline-flex;gap:5px;align-items:center;margin:7px 14px 7px 0}input[type=checkbox]{accent-color:#e87521}table{width:100%;border-collapse:collapse;font-size:13px}td,th{padding:9px;border-bottom:1px solid #e5e9f0;text-align:left}th{color:#65758b}.staff{border-top:1px solid #e8edf3;padding:15px 0}.staff:first-child{border-top:0}#status{font-weight:600;min-height:22px}.error{color:#a52632}.success{color:#146944}footer{text-align:center;color:#66748a;padding:22px 0;font-size:12px}</style></head><body><header><b>V6 Portfolio 360</b><div>Employee Access &amp; Permissions</div></header><main><section><h2>Secure Workspace Access</h2><div id="status">Checking configuration...</div><div id="google-signin"></div><div id="account"></div><a id="dashboard-link" href="/" hidden style="display:inline-block;padding:9px 15px;border-radius:7px;background:#ea7725;color:white;text-decoration:none;margin:7px 6px 7px 0">Open Portfolio Dashboard</a><button id="logout" hidden>Sign out</button></section><section id="admin" hidden><h2>Super Admin — Employee Approval</h2><p class="muted">Only verified Google Workspace employees can request access. Grant permissions individually; deactivation terminates existing sessions.</p><div id="staff"></div></section><section id="audit-panel" hidden><h2>Activity Log</h2><div id="audit"></div></section><section id="employee" hidden><h2>Your Access</h2><div id="rights"></div><p class="muted">Portfolio processing is separate and remains disabled until the private portfolio service is deployed.</p></section></main><footer>V6 ARTHGYAN LLP · Internal access only · No real portfolio data stored in this service</footer><script src="https://accounts.google.com/gsi/client" async defer></script><script src="/app.js" defer></script></body></html>';

const CLIENT = String.raw`'use strict';
const $ = id => document.getElementById(id);
const RIGHTS=['view','edit','upload','review','download','research','rate','delete'];
const escapeHTML=s=>String(s).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
let current=null,lastAction=Date.now();
['keydown','pointerdown','scroll','input'].forEach(event=>addEventListener(event,()=>{lastAction=Date.now()},{passive:true}));
async function call(path,method='GET',payload){
 const headers={'X-V6-Request':'1'};if(payload!==undefined)headers['Content-Type']='application/json';
 const response=await fetch('/api/'+path,{method,credentials:'same-origin',headers,body:payload===undefined?undefined:JSON.stringify(payload),cache:'no-store'});
 const value=await response.json().catch(()=>({}));
 if(!response.ok)throw Error(value.detail||'Request failed ('+response.status+')');
 return value;
}
function status(text,cls=''){ $('status').textContent=text;$('status').className=cls; }
async function start(){
 const config=await call('config');
 if(!config.googleConfigured){status('Google Workspace sign-in is awaiting OAuth Client ID configuration.','orange');return;}
 async function installGoogle(){
  if(!window.google?.accounts?.id){setTimeout(installGoogle,150);return;}
  window.google.accounts.id.initialize({client_id:config.clientId,callback:async r=>{
   try{status('Verifying your Workspace identity...');await call('login','POST',{credential:r.credential});await loadMe();if(current?.permissions.includes("view"))location.assign("/");}
   catch(e){status(e.message,'error');}
  }});
  window.google.accounts.id.renderButton($('google-signin'),{theme:'outline',size:'large',text:'signin_with',width:260});
 }
 await installGoogle();
 try{await loadMe();}catch(e){if(e.message!=='Sign-in required')status(e.message,'error');}
}
async function loadMe(){
 const me=await call('me');current=me;
 $('google-signin').hidden=true;$('logout').hidden=false;$('dashboard-link').hidden=!me.permissions.includes('view');
 $('account').textContent=me.email+' · '+(me.role==='Admin'?'Super Admin':'Employee');
 status('Authenticated session · 30-minute inactivity expiry','success');
 if(me.role==='Admin'){$('admin').hidden=false;$('audit-panel').hidden=false;await Promise.all([loadStaff(),loadAudit()]);}
 else{$('employee').hidden=false;$('rights').textContent=me.permissions.length?me.permissions.join(' · '):'No permissions granted yet.';}
}
async function loadStaff(){
 const data=await call('staff');const root=$('staff');root.replaceChildren();
 if(!data.length){root.textContent='No employee requests yet.';return;}
 for(const person of data){
  const section=document.createElement('div');section.className='staff';
  const name=document.createElement('strong');name.textContent=person.email;section.append(name);
  const badge=document.createElement('span');badge.className='tag';badge.style.marginLeft='10px';badge.textContent=person.active?'Approved':'Pending / Inactive';section.append(badge);
  const group=document.createElement('div');
  for(const right of RIGHTS){const label=document.createElement('label');const input=document.createElement('input');input.type='checkbox';input.value=right;input.checked=person.permissions.includes(right);label.append(input,document.createTextNode(right));group.append(label);}
  section.append(group);
  const save=document.createElement('button');save.textContent='Save & approve';save.addEventListener('click',async()=>{
   try{const permissions=Array.from(group.querySelectorAll('input:checked')).map(x=>x.value);
    await call('staff/'+encodeURIComponent(person.email),'PUT',{active:true,permissions});status('Employee approval and permissions saved.','success');await Promise.all([loadStaff(),loadAudit()]);}
   catch(e){status(e.message,'error');}
  });
  const deactivate=document.createElement('button');deactivate.className='danger';deactivate.textContent='Deactivate';
  deactivate.addEventListener('click',async()=>{if(!confirm('Deactivate '+person.email+' and terminate their sessions?'))return;
   try{await call('staff/'+encodeURIComponent(person.email),'PUT',{active:false,permissions:person.permissions});status('Employee deactivated.','success');await Promise.all([loadStaff(),loadAudit()]);}
   catch(e){status(e.message,'error');}
  });
  section.append(save,deactivate);root.append(section);
 }
}
async function loadAudit(){
 const entries=await call('audit');const table=document.createElement('table');const head=document.createElement('thead');
 head.innerHTML='<tr><th>Time (UTC)</th><th>Employee</th><th>Action</th><th>Target</th></tr>';table.append(head);
 const body=document.createElement('tbody');
 for(const e of entries){const tr=document.createElement('tr');for(const val of [e.at,e.actor,e.action,e.target]){const td=document.createElement('td');td.textContent=val;tr.append(td);}body.append(tr);}
 table.append(body);$('audit').replaceChildren(table);
}
$('logout').addEventListener('click',async()=>{try{await call('logout','POST',{});}finally{location.reload();}});
setInterval(async()=>{
 if(!current)return;
 if(Date.now()-lastAction>=1800000){try{await call('logout','POST',{});}catch{}location.reload();return;}
 if(Date.now()-lastAction<90000){try{await call('heartbeat','POST',{});}catch{location.reload();}}
},60000);
start().catch(e=>status(e.message,'error'));`;

function json(data,status=200,headers={}){return new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...headers}})}
function problem(status,detail){return json({detail},status)}
function parseCookie(cookie){return (cookie||"").split(";").map(s=>s.trim()).find(s=>s.startsWith(COOKIE+"="))?.slice(COOKIE.length+1)||""}
function setCookie(token){return COOKIE+"="+token+"; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age="+TTL}
function clearCookie(){return COOKIE+"=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0"}
async function sha256(s){const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s));return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,"0")).join("")}
function b64url(s){s=s.replace(/-/g,"+").replace(/_/g,"/");return Uint8Array.from(atob(s.padEnd(Math.ceil(s.length/4)*4,"=")),c=>c.charCodeAt(0))}
async function verifyGoogle(credential,clientId,domain){
 if(typeof credential!=="string"||credential.length>15000)throw Error("Invalid Google credential");
 const parts=credential.split(".");if(parts.length!==3)throw Error("Invalid Google credential");
 const header=JSON.parse(new TextDecoder().decode(b64url(parts[0])));
 const payload=JSON.parse(new TextDecoder().decode(b64url(parts[1])));
 if(header.alg!=="RS256"||typeof header.kid!=="string")throw Error("Invalid Google signature algorithm");
 const now=Math.floor(Date.now()/1000);
 if(!["accounts.google.com","https://accounts.google.com"].includes(payload.iss)||payload.aud!==clientId||
    payload.hd!==domain||payload.email_verified!==true||typeof payload.email!=="string"||
    !payload.email.toLowerCase().endsWith("@"+domain)||!payload.sub||!Number.isInteger(payload.exp)||
    payload.exp<=now||!Number.isInteger(payload.iat)||payload.iat>now+60||payload.exp-payload.iat>7200)
    throw Error("Google Workspace identity not allowed");
 const response=await fetch("https://www.googleapis.com/oauth2/v3/certs");
 if(!response.ok)throw Error("Google signing keys unavailable");
 const keys=await response.json();const jwk=keys.keys?.find(k=>k.kid===header.kid&&k.kty==="RSA"&&k.use==="sig");
 if(!jwk)throw Error("Unrecognized Google signing key");
 const key=await crypto.subtle.importKey("jwk",jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
 const good=await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,b64url(parts[2]),new TextEncoder().encode(parts[0]+"."+parts[1]));
 if(!good)throw Error("Invalid Google signature");
 return {email:payload.email.toLowerCase(),expiry:payload.exp};
}
async function audit(db,actor,action,target){await db.prepare("INSERT INTO audit(actor,action,target) VALUES(?,?,?)").bind(actor,action,target).run()}
async function auth(request,env){
 const token=parseCookie(request.headers.get("Cookie"));
 if(!token)return null;
 const hash=await sha256(token),now=Math.floor(Date.now()/1000);
 const entry=await env.DB.prepare("SELECT email,touched FROM sessions WHERE key_hash=?").bind(hash).first();
 if(!entry)return null;
 if(entry.touched<=now-TTL){
   await env.DB.prepare("DELETE FROM sessions WHERE key_hash=?").bind(hash).run();
   await audit(env.DB,entry.email,"session.timeout","self");
   return null;
 }
 const email=entry.email.toLowerCase(),admin=email===env.ADMIN_EMAIL.toLowerCase();
 let perms=RIGHTS;
 if(!admin){
   const staff=await env.DB.prepare("SELECT active,permissions FROM staff WHERE email=?").bind(email).first();
   if(!staff||!staff.active)return null;
   perms=JSON.parse(staff.permissions||"[]");
 }
 await env.DB.prepare("UPDATE sessions SET touched=? WHERE key_hash=?").bind(now,hash).run();
 return {email,role:admin?"Admin":"Employee",permissions:perms,token};
}
function validPermissions(perms){
 return Array.isArray(perms)&&perms.every(p=>RIGHTS.includes(p))&&new Set(perms).size===perms.length&&
 (!perms.some(p=>["edit","upload","review","download","delete"].includes(p))||perms.includes("view"))&&
 (!perms.includes("rate")||perms.includes("research"));
}
const DASHBOARD_PULSE = `'use strict';
let lastUserAction = Date.now();
for (const ev of ['pointerdown','keydown','input','scroll']) addEventListener(ev,() => { lastUserAction=Date.now(); },{passive:true});
setInterval(async () => {
  if(Date.now()-lastUserAction>=30*60*1000){location.replace('/login');return;}
  if(Date.now()-lastUserAction<90*1000){
    try {
      const response=await fetch('/api/heartbeat',{method:'POST',credentials:'same-origin',headers:{'X-V6-Request':'1'},cache:'no-store'});
      if(!response.ok)location.replace('/login');
    } catch {location.replace('/login');}
  }
},60*1000);`;
function portal(){return new Response(PAGE,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; script-src 'self' https://accounts.google.com; style-src 'self' 'unsafe-inline' https://accounts.google.com; frame-src https://accounts.google.com; connect-src 'self' https://accounts.google.com; img-src 'self' data: https://*.googleusercontent.com; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'","X-Frame-Options":"DENY","X-Content-Type-Options":"nosniff"}});}
async function serveDashboard(request,env,who){
 if(!who.permissions.includes("view"))return portal();
 if(!env.DEMO?.fetch)return problem(503,"Sample dashboard service is not configured");
 const source = new URL(request.url);
 source.pathname = source.pathname.replace(/^\/dashboard(?=\/|$)/,"") || "/";
 const headers = new Headers(request.headers);
 headers.delete("Cookie");
 headers.delete("Authorization");
 const result = await env.DEMO.fetch(new Request(source,{method:request.method,headers}));
 const responseHeaders = new Headers(result.headers);
 responseHeaders.set("Cache-Control","private, no-store");
 responseHeaders.set("X-Frame-Options","DENY");
 responseHeaders.set("X-Content-Type-Options","nosniff");
 responseHeaders.set("Vary","Cookie");
 if(result.headers.get("Content-Type")?.includes("text/html")){
  const size=Number(result.headers.get("Content-Length")||0);
  if(size>1048576)return problem(502,"Unexpected dashboard response");
  const html=await result.text();
  if(html.length>1048576)return problem(502,"Unexpected dashboard response");
  const bar = '<aside style="position:relative;z-index:9999;display:flex;gap:14px;align-items:center;justify-content:space-between;flex-wrap:wrap;background:#142d51;color:white;padding:9px 22px;border-bottom:3px solid #f47f20;font:13px system-ui,sans-serif"><span><strong>V6 Portfolio 360</strong> · SAMPLE-DATA PREVIEW · No real investor records</span><a href="/admin" style="color:white;text-decoration:underline">Staff access &amp; sign out</a></aside><script src="/access-heartbeat.js" defer></script>';
  responseHeaders.delete("Content-Length");
  responseHeaders.delete("Content-Encoding");
  responseHeaders.delete("ETag");
  return new Response(html.replace(/<body([^>]*)>/i, "<body$1>"+bar),{status:result.status,headers:responseHeaders});
 }
 return new Response(result.body,{status:result.status,headers:responseHeaders});
}
export default {
 async fetch(request,env){
  try{
   const u=new URL(request.url),path=u.pathname,method=request.method;
   if(path==="/login"||path==="/admin")return portal();
   if(path==="/access-heartbeat.js")return new Response(DASHBOARD_PULSE,{headers:{"Content-Type":"application/javascript; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
   if(path==="/"){const viewer=await auth(request,env);return viewer?serveDashboard(request,env,viewer):portal();}
   if(path==="/app.js")return new Response(CLIENT,{headers:{"Content-Type":"application/javascript; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
   if(path==="/health")return json({service:"M02 access",status:"ready",googleConfigured:!!env.GOOGLE_CLIENT_ID,privatePortfolios:false});
   if(!path.startsWith("/api/")){
    if(method!=="GET"&&method!=="HEAD")return problem(405,"Read-only preview");
    const viewer=await auth(request,env);
    if(!viewer)return new Response(null,{status:303,headers:{"Location":"/login","Cache-Control":"no-store"}});
    return serveDashboard(request,env,viewer);
   }
   if(method!=="GET"){
    if(!["POST","PUT"].includes(method)||request.headers.get("Origin")!==u.origin||
      request.headers.get("X-V6-Request")!=="1"||
      (method==="PUT"||path==="/api/login")&&!request.headers.get("Content-Type")?.startsWith("application/json"))
      return problem(403,"Forbidden request");
   }
   if(path==="/api/config"&&method==="GET")return json({googleConfigured:!!env.GOOGLE_CLIENT_ID,clientId:env.GOOGLE_CLIENT_ID||null});
   if(path==="/api/login"&&method==="POST"){
    if(!env.GOOGLE_CLIENT_ID)return problem(503,"Google Workspace OAuth Client ID is not configured");
    let credential;
    try{({credential}=await request.json())}catch{return problem(400,"Invalid request")}
    let claims;
    try{claims=await verifyGoogle(credential,env.GOOGLE_CLIENT_ID,env.WORKSPACE_DOMAIN)}catch{return problem(401,"Google Workspace identity verification failed")}
    const now=Math.floor(Date.now()/1000);
    await env.DB.prepare("INSERT OR IGNORE INTO staff(email,active,permissions) VALUES(?,0,'[]')").bind(claims.email).run();
    const isAdmin=claims.email===env.ADMIN_EMAIL.toLowerCase();
    const staff=isAdmin?{active:1}:await env.DB.prepare("SELECT active FROM staff WHERE email=?").bind(claims.email).first();
    if(!staff?.active){await audit(env.DB,claims.email,"login.pending","approval");return problem(403,"Super Admin approval required. Ask the administrator to approve your Workspace account.");
    }
    const hash=await sha256(credential);
    const used=await env.DB.prepare("INSERT OR IGNORE INTO used_tokens(token_hash,expires) VALUES(?,?)").bind(hash,claims.expiry).run();
    if(used.meta?.changes!==1)return problem(401,"Google credential already used; sign in again");
    const token=crypto.randomUUID()+"."+crypto.randomUUID();
    await env.DB.prepare("INSERT INTO sessions(key_hash,email,touched,created) VALUES(?,?,?,?)").bind(await sha256(token),claims.email,now,now).run();
    await audit(env.DB,claims.email,"login.success","self");
    return json({ok:true},200,{"Set-Cookie":setCookie(token)});
   }
   const user=await auth(request,env);
   if(!user)return problem(401,"Sign-in required");
   const sessionHeaders={"Set-Cookie":setCookie(user.token)};
   if(path==="/api/me"&&method==="GET")return json({email:user.email,role:user.role,permissions:user.permissions},200,sessionHeaders);
   if(path==="/api/heartbeat"&&method==="POST")return json({ok:true},200,sessionHeaders);
   if(path==="/api/logout"&&method==="POST"){
    await env.DB.prepare("DELETE FROM sessions WHERE key_hash=?").bind(await sha256(user.token)).run();
    await audit(env.DB,user.email,"logout","self");
    return json({ok:true},200,{"Set-Cookie":clearCookie()});
   }
   if(path==="/api/check"&&method==="GET"){
    const right=u.searchParams.get("right");
    if(!RIGHTS.includes(right))return problem(400,"Unknown permission");
    if(!user.permissions.includes(right))return problem(403,"Permission denied");
    return json({allowed:true},200,sessionHeaders);
   }
   if(user.role!=="Admin")return problem(403,"Super Admin only");
   if(path==="/api/staff"&&method==="GET"){
    const r=await env.DB.prepare("SELECT email,active,permissions,requested_at,updated_at FROM staff WHERE email<>? ORDER BY active ASC,requested_at DESC").bind(env.ADMIN_EMAIL.toLowerCase()).all();
    return json(r.results.map(s=>({...s,active:!!s.active,permissions:JSON.parse(s.permissions||"[]")})),200,sessionHeaders);
   }
   if(path==="/api/audit"&&method==="GET"){
    const r=await env.DB.prepare("SELECT actor,action,target,occurred_at AS at FROM audit ORDER BY id DESC LIMIT 150").all();
    return json(r.results,200,sessionHeaders);
   }
   if(path.startsWith("/api/staff/")&&method==="PUT"){
    const email=decodeURIComponent(path.slice("/api/staff/".length)).toLowerCase();
    if(email===env.ADMIN_EMAIL.toLowerCase()||!email.endsWith("@"+env.WORKSPACE_DOMAIN)||
       !/^[a-z0-9._+-]+@[a-z0-9.-]+$/.test(email))return problem(400,"Invalid employee");
    let body;try{body=await request.json()}catch{return problem(400,"Invalid input")}
    if(typeof body?.active!=="boolean"||!validPermissions(body.permissions))return problem(422,"Invalid permission combination");
    const exists=await env.DB.prepare("SELECT email,active,permissions FROM staff WHERE email=?").bind(email).first();
    if(!exists)return problem(404,"Employee must request access with verified Google sign-in first");
    await env.DB.prepare("UPDATE staff SET active=?,permissions=?,updated_at=CURRENT_TIMESTAMP WHERE email=?").bind(body.active?1:0,JSON.stringify(body.permissions),email).run();
    await env.DB.prepare("DELETE FROM sessions WHERE email=?").bind(email).run();
    await audit(env.DB,user.email,body.active?"staff.approve_or_update":"staff.deactivate",email);
    return json({email,active:body.active,permissions:body.permissions},200,sessionHeaders);
   }
   return problem(404,"Not found");
  }catch(e){console.error("M02 handler error",{message:String(e?.message||e)});return problem(500,"Service temporarily unavailable")}
 }
};
