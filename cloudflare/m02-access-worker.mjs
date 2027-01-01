import {mintLive,schemeResearch} from "./mint-live.mjs";
import {portfolio} from "./m02-portfolio.mjs";
// V6 Portfolio 360 | M02 access service
// Standalone, Google Workspace authenticated, D1-backed, no portfolio data.
const RIGHTS = ["view","edit","upload","review","download","research","rate","delete"];
const COOKIE = "v6p360_session";
const TTL = 30 * 60;

const PAGE = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>V6 Portfolio 360 | Staff Access</title><style>[hidden]{display:none!important}body{font:15px system-ui,Segoe UI,sans-serif;background:#f5f7fb;color:#142e53;margin:0}header{background:#122d50;color:white;padding:24px 6vw;border-bottom:4px solid #f47f20}header b{font-size:24px}main{max-width:1050px;margin:32px auto;padding:0 18px}section{background:white;border:1px solid #dae1eb;border-radius:12px;padding:24px;margin-bottom:18px}h2{margin:0 0 16px;font-size:19px}p{line-height:1.6}.muted{color:#63758b}.orange{color:#bd580e}.tag{background:#e8eef5;padding:5px 10px;border-radius:18px;font-size:13px}button{padding:9px 15px;border:0;border-radius:7px;background:#122d50;color:#fff;cursor:pointer;margin:4px 6px 4px 0}button:hover{background:#234a78}button.danger{background:#9e3740}button:disabled{opacity:.5;cursor:not-allowed}label{display:inline-flex;gap:5px;align-items:center;margin:7px 14px 7px 0}input[type=checkbox]{accent-color:#e87521}table{width:100%;border-collapse:collapse;font-size:13px}td,th{padding:9px;border-bottom:1px solid #e5e9f0;text-align:left}th{color:#65758b}.staff{border-top:1px solid #e8edf3;padding:15px 0}.staff-group{margin-top:22px;border:1px solid #dbe3ed;border-radius:9px;padding:16px}.staff-heading{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 12px;font-size:16px}.staff-row{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}.staff-name{overflow-wrap:anywhere}.permission-list{display:flex;flex-wrap:wrap;gap:5px;margin-top:9px}.permission-chip{font-size:12px;background:#eef3f8;border-radius:5px;padding:4px 8px;color:#142e53}.tag.approved{background:#e5f4ed;color:#146944}.tag.pending{background:#fff2d8;color:#8b5200}.tag.revoked{background:#fbe9eb;color:#9e3740}.editor{background:#f5f7fa;border:1px solid #dbe3ed;border-radius:8px;padding:14px;margin-top:12px}.editor h4{margin:0 0 8px}.secondary{background:white;color:#122d50;border:1px solid #122d50}.secondary:hover{background:#edf1f7}#staff-message{font-weight:600;min-height:0}.staff-actions{display:flex;flex-wrap:wrap;gap:5px}button.primary{background:#b84c00;color:#fff}button.primary:hover{background:#963e00}.staff:first-child{border-top:0}#status{font-weight:600;min-height:22px}.error{color:#a52632}.success{color:#146944}footer{text-align:center;color:#66748a;padding:22px 0;font-size:12px}</style></head><body><header><b>V6 Portfolio 360</b><div>Employee Access &amp; Permissions</div></header><main><section><h2>Secure Workspace Access</h2><div id="status">Checking sign-in…</div><div id="google-signin"></div><div id="account"></div><a id="dashboard-link" href="/" hidden style="display:inline-block;padding:9px 15px;border-radius:7px;background:#ea7725;color:white;text-decoration:none;margin:7px 6px 7px 0">Open Portfolio Dashboard</a><button id="logout" hidden>Sign out</button></section><section id="admin" hidden><h2>Super Admin — Employee Access Management</h2><p class="muted">Manage requests, current permissions and revoked access. Permission changes terminate existing employee sessions.</p><div id="staff-message" role="status" aria-live="polite"></div><div id="staff"></div></section><section id="audit-panel" hidden><h2>Activity Log</h2><div id="audit"></div></section><section id="employee" hidden><h2>Your Access</h2><div id="rights"></div><p class="muted">Upload and review statements in the portfolio dashboard according to your assigned permissions.</p></section></main><footer>V6 ARTHGYAN LLP · Internal access only</footer><script src="https://accounts.google.com/gsi/client" async defer></script><script src="/app.js" defer></script></body></html>';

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
   try{status('Verifying your Workspace identity...');await call('login','POST',{credential:r.credential});await loadMe();if(current?.permissions.some(p=>p==="view"||p==="research"))location.assign("/");}
   catch(e){status(e.message,'error');}
  }});
  window.google.accounts.id.renderButton($('google-signin'),{theme:'outline',size:'large',text:'signin_with',width:260});
 }
 await installGoogle();
 try{await loadMe();}catch(e){if(e.message==='Sign-in required')status('Sign in using your V6 Google Workspace account.');else status(e.message,'error');}
}
async function loadMe(){
 const me=await call('me');current=me;
 $('google-signin').hidden=true;$('logout').hidden=false;$('dashboard-link').hidden=!me.permissions.some(p=>p==='view'||p==='research');
 $('account').textContent=me.email+' · '+(me.role==='Admin'?'Super Admin':'Employee');
 status('Authenticated session · 30-minute inactivity expiry','success');
 if(me.role==='Admin'){$('admin').hidden=false;$('audit-panel').hidden=false;await Promise.all([loadStaff(),loadAudit()]);}
 else{$('employee').hidden=false;$('rights').textContent=me.permissions.length?me.permissions.join(' · '):'No permissions granted yet.';}
}
function staffMessage(text,cls=''){const el=$('staff-message');el.textContent=text;el.className=cls;}
let staffBusy=false;
async function loadStaff(){
 const data=await call('staff');const root=$('staff');root.replaceChildren();
 const groups=[['pending','Pending requests','Awaiting approval','No pending requests.'],['approved','Access granted','Approved','No employees have been granted access.'],['revoked','Access revoked','Revoked','No revoked employees.']];
 const button=(text,cls='')=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.className=cls;return b;};
 const labels={view:'View',edit:'Edit',upload:'Upload',review:'Review',download:'Download',research:'Research',rate:'Rate',delete:'Delete'};
 for(const [key,title,badgeText,empty] of groups){
  const block=document.createElement('div');block.className='staff-group';const heading=document.createElement('h3');heading.className='staff-heading';const matching=data.filter(p=>p.access_state===key);heading.textContent=title;
  const count=document.createElement('span');count.className='tag '+key;count.textContent=String(matching.length);heading.append(count);block.append(heading);
  if(!matching.length){const p=document.createElement('p');p.className='muted';p.textContent=empty;block.append(p);}
  for(const person of matching){
   const section=document.createElement('div');section.className='staff';
   const row=document.createElement('div');row.className='staff-row';
   const identity=document.createElement('div');identity.className='staff-name';const name=document.createElement('strong');name.textContent=person.email;identity.append(name);
   const badge=document.createElement('span');badge.className='tag '+key;badge.style.marginLeft='8px';badge.textContent=badgeText;identity.append(badge);
   if(key==='approved'){const list=document.createElement('div');list.className='permission-list';for(const right of person.permissions){const chip=document.createElement('span');chip.className='permission-chip';chip.textContent=labels[right]||right;list.append(chip);}if(!person.permissions.length)list.textContent='No workspace permissions assigned';identity.append(list);}
   row.append(identity);const actions=document.createElement('div');actions.className='staff-actions';row.append(actions);section.append(row);
   const editor=document.createElement('div');editor.className='editor';editor.hidden=true;section.append(editor);
   const edit=button(key==='approved'?'Edit Access':key==='revoked'?'Restore Access':'Grant Access',key==='approved'?'secondary':'primary');actions.append(edit);
   const update=async(active,permissions)=>{
    if(staffBusy)return;staffBusy=true;root.querySelectorAll('button,input').forEach(el=>el.disabled=true);staffMessage('');
    try{await call('staff/'+encodeURIComponent(person.email),'PUT',{active,permissions});await Promise.all([loadStaff(),loadAudit()]);staffMessage(active?(key==='approved'?'Access updated. Employee must sign in again.': 'Access granted. Employee can now sign in.'):'Access revoked. Existing sessions terminated.','success');}
    catch(e){staffMessage(e.message,'error');}
    finally{staffBusy=false;root.querySelectorAll('button,input').forEach(el=>el.disabled=false);}
   };
   edit.addEventListener('click',()=>{
    if(staffBusy)return;
    root.querySelectorAll('.editor').forEach(el=>{el.hidden=true;el.replaceChildren();});
    editor.hidden=false;const title=document.createElement('h4');title.textContent=key==='approved'?'Edit permissions':key==='revoked'?'Choose permissions to restore':'Choose permissions to grant';editor.append(title);
    const group=document.createElement('div');
    for(const right of RIGHTS){const label=document.createElement('label');const input=document.createElement('input');input.type='checkbox';input.value=right;input.checked=key!=='pending'&&person.permissions.includes(right);label.append(input,document.createTextNode(labels[right]));group.append(label);}
    editor.append(group);const note=document.createElement('p');note.className='muted';note.textContent='View is required for portfolio actions; Research is required for Rate. Saving permissions signs the employee out of existing sessions.';editor.append(note);
    const save=button(key==='approved'?'Save Changes':key==='revoked'?'Restore Access':'Approve & Grant Access','primary');
    save.addEventListener('click',()=>{const permissions=Array.from(group.querySelectorAll('input:checked')).map(x=>x.value);if(!permissions.includes('view')&&!permissions.includes('research')){staffMessage('Select at least View or Research to grant workspace access.','error');return;}void update(true,permissions);});
    const cancel=button('Cancel','secondary');cancel.addEventListener('click',()=>{editor.hidden=true;editor.replaceChildren();staffMessage('');});editor.append(save,cancel);group.querySelector('input')?.focus();
   });
   if(key==='approved'){const revoke=button('Revoke Access','danger');revoke.addEventListener('click',()=>{if(!staffBusy&&confirm('Revoke access for '+person.email+'? All existing sessions will be terminated.'))void update(false,person.permissions);});actions.append(revoke);}
   block.append(section);
  }
  root.append(block);
 }
}
async function loadAudit(){
 const people=await call('staff');
 const root=$('audit');const previous=$('audit-user')?.value||'';
 const select=document.createElement('select');select.id='audit-user';select.setAttribute('aria-label','Select employee');
 select.add(new Option('Select employee',''));
 for(const email of new Set([current.email,...people.map(p=>p.email)]))select.add(new Option(email,email));
 select.value=previous;
 const label=document.createElement('label');label.textContent='Select employee: ';label.append(select);
 const output=document.createElement('div');root.replaceChildren(label,output);
 async function render(){
  const email=select.value;output.replaceChildren();if(!email)return;
  try{
   const entries=await call('audit?employee='+encodeURIComponent(email));if(select.value!==email)return;
   const table=document.createElement('table');const head=document.createElement('thead');
   head.innerHTML='<tr><th>Time (IST)</th><th>Employee</th><th>Action</th><th>Target</th></tr>';table.append(head);
   const body=document.createElement('tbody');
   const labels={'login.success':'Signed in','login.pending':'Access requested','session.timeout':'Session expired','staff.deactivate':'Access revoked','portfolio.rate':'Portfolio rated'};
   for(const e of entries){const tr=document.createElement('tr');const date=new Date(e.at.replace(' ','T')+'Z');const action=e.action.startsWith('staff.approve_or_update')?e.action.replace('staff.approve_or_update','Access granted or updated'):labels[e.action]||e.action.replaceAll('.',' ').replaceAll('_',' ');for(const val of [Number.isNaN(date.getTime())?e.at:date.toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}),e.actor,action,e.target]){const td=document.createElement('td');td.textContent=val;tr.append(td);}body.append(tr);}
   table.append(body);if(entries.length)output.replaceChildren(table);else output.textContent='No activity for this employee.';
  }catch(e){if(select.value===email)output.textContent=e.message;}
 }
 select.addEventListener('change',render);await render();
}
$('logout').addEventListener('click',async()=>{try{await call('logout','POST',{});}finally{location.reload();}});
setInterval(async()=>{
 if(!current)return;
 if(Date.now()-lastAction>=1800000){try{await call('logout','POST',{});}catch{}location.reload();return;}
 try{if(Date.now()-lastAction<90000)await call('heartbeat','POST',{});else await call('me');}catch{location.reload();}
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
async function auth(request,env,{touch=false}={}){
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
 if(touch)await env.DB.prepare("UPDATE sessions SET touched=? WHERE key_hash=?").bind(now,hash).run();
 return {email,role:admin?"Admin":"Employee",permissions:perms,token};
}
function validPermissions(perms){
 return Array.isArray(perms)&&perms.every(p=>RIGHTS.includes(p))&&new Set(perms).size===perms.length&&
 (!perms.some(p=>["edit","upload","review","download","delete"].includes(p))||perms.includes("view"))&&
 (!perms.includes("rate")||perms.includes("research"));
}
function portal(){return new Response(PAGE,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; script-src 'self' https://accounts.google.com; style-src 'self' 'unsafe-inline' https://accounts.google.com; frame-src https://accounts.google.com; connect-src 'self' https://accounts.google.com; img-src 'self' data: https://*.googleusercontent.com; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'","X-Frame-Options":"DENY","X-Content-Type-Options":"nosniff"}});}
async function serveDashboard(request,env,who){
 if(!who.permissions.some(p=>p==="view"||p==="research"))return portal();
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
 responseHeaders.set("X-Robots-Tag","noindex, nofollow");
 return new Response(result.body,{status:result.status,headers:responseHeaders});
}
export default {
 async fetch(request,env){
  try{
   const u=new URL(request.url),path=u.pathname,method=request.method;
   if(path==="/login"||path==="/admin")return portal();
   if(path==="/"){const viewer=await auth(request,env);return viewer?serveDashboard(request,env,viewer):portal();}
   if(path==="/app.js")return new Response(CLIENT,{headers:{"Content-Type":"application/javascript; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
   if(path==="/health")return json({service:"M02 access",status:"ready",googleConfigured:!!env.GOOGLE_CLIENT_ID,mintPortfolio:!!env.PORTFOLIO_KEY,portfolioPilot:!!env.PORTFOLIO_KEY});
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
    const isAdmin=claims.email===env.ADMIN_EMAIL.toLowerCase();
    if(!isAdmin)await env.DB.prepare("INSERT OR IGNORE INTO staff(email,active,permissions) VALUES(?,0,'[]')").bind(claims.email).run();
    const staff=isAdmin?{active:1}:await env.DB.prepare("SELECT active FROM staff WHERE email=?").bind(claims.email).first();
    if(!staff?.active){await audit(env.DB,claims.email,"login.pending","approval");return problem(403,"Super Admin approval required. Ask the administrator to approve your Workspace account.");
    }
    await env.DB.prepare("DELETE FROM used_tokens WHERE expires<=?").bind(now).run();
    const hash=await sha256(credential);
    const used=await env.DB.prepare("INSERT OR IGNORE INTO used_tokens(token_hash,expires) VALUES(?,?)").bind(hash,claims.expiry).run();
    if(used.meta?.changes!==1)return problem(401,"Google credential already used; sign in again");
    const token=crypto.randomUUID()+"."+crypto.randomUUID();
    await env.DB.prepare("INSERT INTO sessions(key_hash,email,touched,created) VALUES(?,?,?,?)").bind(await sha256(token),claims.email,now,now).run();
    await audit(env.DB,claims.email,"login.success","self");
    return json({ok:true},200,{"Set-Cookie":setCookie(token)});
   }
   const touch=method!=="GET"&&path!=="/api/logout";
   const user=await auth(request,env,{touch});
   if(!user)return problem(401,"Sign-in required");
   const sessionHeaders=touch?{"Set-Cookie":setCookie(user.token)}:{};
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
    if(!user.permissions.includes(right)){await audit(env.DB,user.email,"permission.denied",right);return problem(403,"Permission denied");}
    return json({allowed:true},200,sessionHeaders);
   }
   if(path==="/api/research")return await schemeResearch(request,env,user,sessionHeaders);
   if(path==="/api/mint")return await mintLive(request,env,user,sessionHeaders);
   if(path==="/api/portfolio")return await portfolio(request,env,user,sessionHeaders);
   if(user.role!=="Admin"){await audit(env.DB,user.email,"permission.denied","staff administration");return problem(403,"Super Admin only");}
   if(path==="/api/staff"&&method==="GET"){
    const r=await env.DB.prepare("SELECT email,active,permissions,requested_at,updated_at,CASE WHEN active=1 THEN 'approved' WHEN EXISTS (SELECT 1 FROM audit WHERE target=staff.email AND action='staff.deactivate') OR updated_at<>requested_at THEN 'revoked' ELSE 'pending' END AS access_state FROM staff WHERE email<>? ORDER BY email ASC").bind(env.ADMIN_EMAIL.toLowerCase()).all();
    return json(r.results.map(s=>({...s,active:!!s.active,permissions:JSON.parse(s.permissions||"[]")})),200,sessionHeaders);
   }
   if(path==="/api/audit"&&method==="GET"){
    const employee=new URL(request.url).searchParams.get("employee");
    const r=employee?await env.DB.prepare("SELECT actor,action,target,occurred_at AS at FROM audit WHERE actor=? OR (target=? AND action LIKE 'staff.%') ORDER BY id DESC LIMIT 150").bind(employee,employee).all():await env.DB.prepare("SELECT actor,action,target,occurred_at AS at FROM audit ORDER BY id DESC LIMIT 150").all();
    return json(r.results,200,sessionHeaders);
   }
   if(path.startsWith("/api/staff/")&&method==="PUT"){
    const email=decodeURIComponent(path.slice("/api/staff/".length)).toLowerCase();
    if(email===env.ADMIN_EMAIL.toLowerCase()||!email.endsWith("@"+env.WORKSPACE_DOMAIN)||
       !/^[a-z0-9._+-]+@[a-z0-9.-]+$/.test(email))return problem(400,"Invalid employee");
    let body;try{body=await request.json()}catch{return problem(400,"Invalid input")}
    if(typeof body?.active!=="boolean"||!validPermissions(body.permissions)||(body.active&&!body.permissions.some(p=>p==="view"||p==="research")))return problem(422,"Invalid permission combination");
    const exists=await env.DB.prepare("SELECT email,active,permissions FROM staff WHERE email=?").bind(email).first();
    if(!exists)return problem(404,"Employee must request access with verified Google sign-in first");
    await env.DB.batch([
      env.DB.prepare("UPDATE staff SET active=?,permissions=?,updated_at=CURRENT_TIMESTAMP WHERE email=?").bind(body.active?1:0,JSON.stringify(body.permissions),email),
      env.DB.prepare("DELETE FROM sessions WHERE email=?").bind(email),
      env.DB.prepare("INSERT INTO audit(actor,action,target) VALUES(?,?,?)").bind(user.email,body.active?"staff.approve_or_update ["+body.permissions.join(", ")+"]":"staff.deactivate",email)
    ]);
    return json({email,active:body.active,permissions:body.permissions},200,sessionHeaders);
   }
   return problem(404,"Not found");
  }catch(e){console.error("M02 handler error",{message:String(e?.message||e)});return problem(500,"Service temporarily unavailable")}
 }
};

