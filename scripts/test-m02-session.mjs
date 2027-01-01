import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import worker from "../cloudflare/m02-access-worker.mjs";

const db = new DatabaseSync(":memory:");
db.exec(`CREATE TABLE staff(email TEXT PRIMARY KEY,active INTEGER NOT NULL DEFAULT 0,permissions TEXT NOT NULL DEFAULT '[]',requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE sessions(key_hash TEXT PRIMARY KEY,email TEXT NOT NULL,touched INTEGER NOT NULL,created INTEGER NOT NULL);
CREATE TABLE used_tokens(token_hash TEXT PRIMARY KEY,expires INTEGER NOT NULL);
CREATE TABLE audit(id INTEGER PRIMARY KEY AUTOINCREMENT,actor TEXT NOT NULL,action TEXT NOT NULL,target TEXT NOT NULL,occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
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
const env={DB,ADMIN_EMAIL:"admin@example.test",WORKSPACE_DOMAIN:"example.test",GOOGLE_CLIENT_ID:"fixture-client",DEMO:{async fetch(req){assert.equal(req.headers.get("Cookie"),null);return new Response("fixture-dashboard");}}};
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
 const list=await (await req("/api/staff",{cookie:admin})).json();assert.equal(list.length,1);assert.equal(list[0].active,false);
 const staffpath="/api/staff/"+encodeURIComponent(email);
 const update=(active,permissions)=>req(staffpath,{method:"PUT",cookie:admin,body:{active,permissions}});
 check(await update(true,["upload"]),422);
 check(await update(true,["view"]),200);
 const employeeResponse=await login(credential(email));check(employeeResponse,200);
 const employee=cookieOf(employeeResponse);
 check(await req("/api/check?right=view",{cookie:employee}),200);
 for(const right of ["edit","upload","review","download","research","rate","delete"])check(await req("/api/check?right="+right,{cookie:employee}),403);
 check(await req("/api/staff",{cookie:employee}),403);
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
 check(await req("/api/me",{cookie:renewed}),401);
 check(await login(credential(email)),403);
 check(await update(true,["research"]),200);
 const research=cookieOf(await login(credential(email)));
 assert.equal(await (await req("/",{cookie:research})).text(),"fixture-dashboard");
 check(await req("/api/check?right=view",{cookie:research}),403);
 check(await req("/api/check?right=research",{cookie:research}),200);
 db.prepare("UPDATE sessions SET touched=? WHERE email=?").run(now()-1801,email);
 check(await req("/api/me",{cookie:research}),401);
 assert.ok(db.prepare("SELECT count(*) AS n FROM audit WHERE action='permission.denied'").get().n>=8);
 assert.ok(db.prepare("SELECT count(*) AS n FROM audit WHERE action='session.timeout'").get().n===1);
 check(await req("/api/logout",{method:"POST",cookie:admin}),200);
 check(await req("/api/me",{cookie:admin}),401);
 console.log("M02 integration: signed tokens, domain, replay, approval, eight permissions, CSRF, renewal, inactivity, revocation, audit and research-only access passed");
}finally{globalThis.fetch=originalFetch;db.close();}
