import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import worker from "../cloudflare/m02-access-worker.mjs";

const db = new DatabaseSync(":memory:");
db.exec(`CREATE TABLE staff(email TEXT PRIMARY KEY,active INTEGER NOT NULL DEFAULT 0,permissions TEXT NOT NULL DEFAULT '[]',requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE sessions(key_hash TEXT PRIMARY KEY,email TEXT NOT NULL,touched INTEGER NOT NULL,created INTEGER NOT NULL);
CREATE TABLE used_tokens(token_hash TEXT PRIMARY KEY,expires INTEGER NOT NULL);
CREATE TABLE audit(id INTEGER PRIMARY KEY AUTOINCREMENT,actor TEXT NOT NULL,action TEXT NOT NULL,target TEXT NOT NULL,occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE portfolio_pilot(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,payload TEXT NOT NULL,last_operation TEXT NOT NULL);`);
db.exec(readFileSync(new URL("../cloudflare/mint-live.sql",import.meta.url),"utf8"));
const DB = {
  prepare(sql) { return { bind(...args) { return {
    async first(){return db.prepare(sql).get(...args) || null;},
    async all(){return {results:db.prepare(sql).all(...args)};},
    async run(){return {meta:db.prepare(sql).run(...args)};}
  }; } }; },
  async batch(statements) {db.exec("BEGIN");try{const results=[];for(const s of statements)results.push(await s.run());db.exec("COMMIT");return results;}catch(e){db.exec("ROLLBACK");throw e;}}
};
const {privateKey,publicKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const jwk={...publicKey.export({format:"jwk"}),kid:"test-key",use:"sig"};
const originalFetch=globalThis.fetch;
globalThis.fetch=async url=>{assert.equal(url,"https://www.googleapis.com/oauth2/v3/certs");return Response.json({keys:[jwk]});};
const env={DB,PORTFOLIO_KEY:"12".repeat(32),ADMIN_EMAIL:"admin@example.test",WORKSPACE_DOMAIN:"example.test",GOOGLE_CLIENT_ID:"fixture-client",DEMO:{async fetch(req){assert.equal(req.headers.get("Cookie"),null);return new Response("fixture-dashboard");}}};
const origin="https://workspace.example.test";
let nonce=0;
const now=()=>Math.floor(Date.now()/1000);
const encode=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
function credential(email,extra={}) {
  const data=encode({alg:"RS256",kid:"test-key"})+"."+encode({iss:"https://accounts.google.com",aud:env.GOOGLE_CLIENT_ID,hd:env.WORKSPACE_DOMAIN,email,email_verified:true,sub:"test",iat:now(),exp:now()+3600,jti:String(++nonce),...extra});
  return data+"."+sign("RSA-SHA256",Buffer.from(data),privateKey).toString("base64url");
}
async function req(path,{method="GET",cookie,body,csrf=true}={}){
 const headers=new Headers();if(cookie)headers.set("Cookie",cookie);if(method!=="GET"&&csrf){headers.set("Origin",origin);headers.set("X-V6-Request","1");}if(body!==undefined)headers.set("Content-Type","application/json");
 return worker.fetch(new Request(origin+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)}),env);
}
async function login(token){return req("/api/login",{method:"POST",body:{credential:token}});}
const cookieOf=r=>r.headers.get("set-cookie").split(";")[0];
const check=(r,n)=>assert.equal(r.status,n);
try{
 check(await req("/api/me"),401);
 check(await req("/_next/a.js"),303);
 check(await login(credential("outside@other.test",{hd:"other.test"})),401);
 const adminToken=credential(env.ADMIN_EMAIL);
 const adminResponse=await login(adminToken);check(adminResponse,200);
 const admin=cookieOf(adminResponse);
 assert.match(adminResponse.headers.get("set-cookie"),/Secure; HttpOnly; SameSite=Strict/);
 assert.equal(db.prepare("SELECT count(*) AS n FROM staff").get().n,0);
 check(await login(adminToken),401);
 assert.equal(await (await req("/",{cookie:admin})).text(),"fixture-dashboard");
 const email="employee@example.test";
 check(await login(credential(email)),403);
 const list=await (await req("/api/staff",{cookie:admin})).json();assert.equal(list.length,1);assert.equal(list[0].active,false);assert.equal(list[0].access_state,"pending");
 const staffpath="/api/staff/"+encodeURIComponent(email);
 const update=(active,permissions)=>req(staffpath,{method:"PUT",cookie:admin,body:{active,permissions}});
 check(await update(true,["upload"]),422);
 check(await update(true,[]),422);
 check(await update(true,["view"]),200);
 assert.equal((await (await req("/api/staff",{cookie:admin})).json())[0].access_state,"approved");
 const employeeResponse=await login(credential(email));check(employeeResponse,200);
 const employee=cookieOf(employeeResponse);
 check(await req("/api/check?right=view",{cookie:employee}),200);
 for(const right of ["edit","upload","review","download","research","rate","delete"])check(await req("/api/check?right="+right,{cookie:employee}),403);
 check(await req("/api/staff",{cookie:employee}),403);
 check(await req("/api/portfolio"),401);
 const getPortfolio=async cookie=>{const response=await req("/api/portfolio",{cookie});check(response,200);return response.json()};
 const op=(cookie,body,csrf=true)=>req("/api/portfolio",{method:"POST",cookie,body,csrf});
 let pilot=await getPortfolio(admin);assert.equal(pilot.clients.length,6);
 const row=pilot.clients[0];
 const oldRevision=pilot.revision;
 for(const action of ["create","rename","archive","upload","review","download","rate","template","defaults"])check(await op(employee,{revision:oldRevision,action,id:row.id}),403);
 check(await op(admin,{revision:oldRevision,action:"create"},false),403);
 let result=await op(admin,{revision:oldRevision,action:"create"});check(result,200);pilot=await result.json();assert.equal(pilot.clients.length,7);
 check(await op(admin,{revision:oldRevision,action:"create"}),409);
 const added=pilot.clients.at(-1);
 check(await op(admin,{revision:pilot.revision,action:"rename",id:added.id,label:"Real client name"}),422);
 result=await op(admin,{revision:pilot.revision,action:"rename",id:added.id,label:"Demo Investor 07 QA"});check(result,200);pilot=await result.json();
 result=await op(admin,{revision:pilot.revision,action:"review",id:added.id,patch:{notes:"fictional pilot check",status:"Draft"}});check(result,200);pilot=await result.json();
 assert.equal((await getPortfolio(employee)).clients.at(-1).review.notes,"fictional pilot check");
 assert.ok(!db.prepare("SELECT payload FROM portfolio_pilot").get().payload.includes("fictional pilot check"));
 result=await op(admin,{revision:pilot.revision,action:"review",id:added.id,patch:{status:"Final"}});check(result,200);pilot=await result.json();
 check(await op(admin,{revision:pilot.revision,action:"review",id:added.id,patch:{notes:"changed final"}}),409);
 check(await op(admin,{revision:pilot.revision,action:"upload",id:added.id,format:"pdf",hash:"invalid"}),422);
 result=await op(admin,{revision:pilot.revision,action:"upload",id:added.id,format:"pdf",hash:"77b4c010006e999b2b8582d414cb703abcfbe1b95ca22427828a7bb254893944"});check(result,200);pilot=await result.json();
 assert.equal(pilot.clients.at(-1).priorReviews,1);
 result=await op(admin,{revision:pilot.revision,action:"archive",id:added.id});check(result,200);pilot=await result.json();assert.equal(pilot.clients.length,6);
 assert.ok(db.prepare("SELECT count(*) AS n FROM audit WHERE action='portfolio.archive'").get().n===1);

 // Live Mint: authenticated upload, independent reconciliation, encrypted storage, no duplicates.
 const mint=(cookie,body,csrf=true)=>req("/api/mint",{method:"POST",cookie,body,csrf});
 const report={format:"xlsx",metadata:"Portfolio Valuation Report as on 01-01-2024\nSynthetic investor (ABCDE1234F)",rows:[
 ["Equity"],["Test Fund Direct (G)","0001","10","100","12","120","0","20","365","20","20"],
 ["Test Fund Regular (G)","0002","10","200","11","220","0","20","365","10","10"],
 ["Grand Total","","","300","","340","0","40"]]};
 const job={action:"import",name:"Synthetic Investor QA",pan:"ABCDE1234F",report};
 check(await req("/api/mint"),401);
 check(await mint(employee,job),403);
 check(await mint(admin,job,false),403);
 check(await mint(admin,{...job,pan:"AAAAA0000A"}),422);
 check(await mint(admin,{...job,report:{...report,rows:report.rows.slice(0,-1)}}),422);
 const preview=await mint(admin,{...job,action:"validate"});check(preview,200);
 const reconciled=(await preview.json()).report;assert.equal(reconciled.total,"340.00");assert.equal(reconciled.schemes.length,1);
 assert.equal(db.prepare("SELECT count(*) AS n FROM mint_clients").get().n,0);
 const auto=await mint(admin,{action:"validate",report});check(auto,200);
 const autoIdentity=(await auto.json()).identity;assert.equal(autoIdentity.pan,"ABCDE1234F");assert.equal(autoIdentity.name,"Synthetic investor");assert.equal(autoIdentity.existing,false);
 check(await mint(admin,{action:"validate",report:{...report,metadata:report.metadata+"\nSecond investor (ZZZZZ9999Z)"}}),422);
 check(await mint(admin,{action:"validate",report:{...report,metadata:report.metadata.replace("ABCDE1234F","")}}),422);
 const imported=await mint(admin,{action:"import",report});check(imported,201);
 const saved=await imported.json(),cid=saved.id;
 check(await mint(admin,{...job,clientId:cid}),409);
 const matched=await mint(admin,{action:"validate",report});check(matched,200);assert.equal((await matched.json()).identity.clientId,cid);
 check(await mint(admin,{action:"validate",report,clientId:"a".repeat(64)}),422);
 const rating={key:"mf | test amc | equity | test fund",status:"Approved"};
 check(await req("/api/research"),401);
 check(await req("/api/research",{cookie:employee}),403);
 check(await req("/api/research",{method:"POST",cookie:admin,body:rating,csrf:false}),403);
 check(await req("/api/research",{method:"POST",cookie:admin,body:rating}),200);
 const ratingData=await (await req("/api/research",{cookie:admin})).json();assert.deepEqual(ratingData.ratings,[{scheme_key:rating.key,status:"Approved"}]);
 const listing=await (await req("/api/mint",{cookie:employee})).json();assert.equal(listing.clients.length,1);
 assert.equal(listing.clients[0].panMasked,"******234F");
 const details=await (await req("/api/mint?client="+cid,{cookie:employee})).json();assert.equal(details.report.positions.length,2);assert.equal(details.report.total,"340.00");
 assert.ok(!db.prepare("SELECT payload FROM mint_clients").get().payload.includes("ABCDE1234F"));
 assert.ok(!db.prepare("SELECT payload FROM mint_snapshots").get().payload.includes("Test Fund"));
 check(await mint(employee,{action:"download",id:cid,snapshot:saved.snapshotId}),403);
 check(await mint(admin,{action:"download",id:cid,snapshot:saved.snapshotId}),200);
 check(await mint(admin,{action:"rename",id:cid,revision:1,name:"Synthetic Investor Updated"}),200);
 check(await mint(admin,{action:"rename",id:cid,revision:1,name:"Stale Update"}),409);
 const nextReport={...report,metadata:report.metadata.replace("01-01-2024","02-01-2024")};
 check(await mint(admin,{action:"import",report:nextReport}),201);
 const history=await (await req("/api/mint?client="+cid,{cookie:admin})).json();assert.equal(history.history.length,2);
 check(await mint(admin,{action:"archive",id:cid,revision:3}),200);
 assert.equal((await (await req("/api/mint",{cookie:admin})).json()).clients.length,0);
 check(await req("/api/staff",{cookie:admin}),200);
 check(await req("/api/logout",{method:"POST",cookie:employee,csrf:false}),403);
 const key=createHash("sha256").update(employee.split("=")[1]).digest("hex");
 const earlier=now()-100;
 db.prepare("UPDATE sessions SET touched=? WHERE key_hash=?").run(earlier,key);
 check(await req("/api/me",{cookie:employee}),200);
 assert.equal(db.prepare("SELECT touched FROM sessions WHERE key_hash=?").get(key).touched,earlier,"idle poll must not extend session");
 check(await req("/api/heartbeat",{method:"POST",cookie:employee}),200);
 assert.ok(db.prepare("SELECT touched FROM sessions WHERE key_hash=?").get(key).touched>earlier);
 check(await update(true,["view","review"]),200);
 check(await req("/api/me",{cookie:employee}),401);
 const renewed=cookieOf(await login(credential(email)));
 check(await req("/api/check?right=review",{cookie:renewed}),200);
 check(await update(false,["view","review"]),200);
 assert.equal((await (await req("/api/staff",{cookie:admin})).json())[0].access_state,"revoked");
 check(await req("/api/me",{cookie:renewed}),401);
 check(await login(credential(email)),403);
 check(await update(true,["research"]),200);
 assert.equal((await (await req("/api/staff",{cookie:admin})).json())[0].access_state,"approved");
 const research=cookieOf(await login(credential(email)));
 assert.equal(await (await req("/",{cookie:research})).text(),"fixture-dashboard");
 check(await req("/api/check?right=view",{cookie:research}),403);
 check(await req("/api/check?right=research",{cookie:research}),200);
 const researchState=await getPortfolio(research);assert.equal(researchState.clients.length,0);assert.equal(researchState.ratings.length,5);assert.equal(researchState.prefs,null);
 check(await op(research,{revision:researchState.revision,action:"rate",index:0,rating:"Approved"}),403);

 db.prepare("UPDATE sessions SET touched=? WHERE email=?").run(now()-1801,email);
 check(await req("/api/me",{cookie:research}),401);
 assert.ok(db.prepare("SELECT count(*) AS n FROM audit WHERE action='permission.denied'").get().n>=8);
 assert.ok(db.prepare("SELECT count(*) AS n FROM audit WHERE action='session.timeout'").get().n===1);
 check(await req("/api/logout",{method:"POST",cookie:admin}),200);
 check(await req("/api/me",{cookie:admin}),401);
 console.log("M02 integration: signed tokens, domain, replay, approval, eight permissions, CSRF, renewal, inactivity, revocation, encrypted portfolio persistence, permissions, stale revisions, audit and research-only access passed");
}finally{globalThis.fetch=originalFetch;db.close();}

