import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import worker from './m02-access-worker.mjs';

globalThis.crypto ??= webcrypto;
const RIGHTS = ['view','edit','upload','review','download','research','rate','delete'];

function mockDatabase() {
  const staff=new Map(),sessions=new Map(),tokens=new Set(),audit=[];
  const DB={async batch(statements){return Promise.all(statements.map(s=>s.run()));},prepare(sql) {
    const normalized=sql.replace(/\s+/g,' ').trim();
    let args=[];
    const statement={
      bind(...values){args=values;return this;},
      async run(){
        let changes=0;
        if(sql.startsWith('INSERT OR IGNORE INTO used_tokens')){
          if(!tokens.has(args[0])){tokens.add(args[0]);changes=1;}
        }else if(sql.startsWith('DELETE FROM used_tokens WHERE expires')){changes=0;
        }else if(sql.startsWith('INSERT OR IGNORE INTO staff')){
          if(!staff.has(args[0])){staff.set(args[0],{email:args[0],active:0,permissions:'[]'});changes=1;}
        }else if(sql.startsWith('INSERT INTO sessions')){
          sessions.set(args[0],{email:args[1],touched:args[2],created:args[3]});changes=1;
        }else if(sql.startsWith('INSERT INTO audit')){
          audit.push({actor:args[0],action:args[1],target:args[2],at:'2027-01-01T00:00:00'});changes=1;
        }else if(sql.startsWith('UPDATE sessions SET touched')){
          for(const s of sessions.values())if(s===sessions.get(args[1])){s.touched=args[0];changes=1;}
        }else if(sql.startsWith('DELETE FROM sessions WHERE key_hash')){
          changes=Number(sessions.delete(args[0]));
        }else if(sql.startsWith('DELETE FROM sessions WHERE email')){
          for(const [key,s] of sessions)if(s.email===args[0]){sessions.delete(key);changes++;}
        }else if(sql.startsWith('UPDATE staff SET')){
          const s=staff.get(args[2]);if(s){s.active=args[0];s.permissions=args[1];changes=1;}
        }else throw Error('Unhandled test SQL: '+normalized);
        return {meta:{changes}};
      },
      async first(){
        if(sql.startsWith('SELECT email,touched FROM sessions'))return sessions.get(args[0])||null;
        if(sql.startsWith('SELECT active,permissions FROM staff'))return staff.get(args[0])||null;
        if(sql.startsWith('SELECT active FROM staff'))return staff.get(args[0])||null;
        if(sql.startsWith('SELECT email,active,permissions FROM staff'))return staff.get(args[0])||null;
        throw Error('Unhandled test query: '+normalized);
      },
      async all(){
        if(sql.startsWith('SELECT email,active,permissions,requested_at')){
          return {results:[...staff.values()].filter(s=>s.email!==args[0]).map(s=>({...s,access_state:s.active?'approved':audit.some(a=>a.target===s.email&&a.action==='staff.deactivate')?'revoked':'pending'}))};
        }
        if(sql.startsWith('SELECT actor,action,target,occurred_at'))return {results:audit.slice().reverse()};
        throw Error('Unhandled test query: '+normalized);
      }
    };return statement;
  }};
  return {DB,staff,sessions,tokens,audit};
}
function request(path,{method='GET',cookie='',body,origin}={}){
  const url='https://v6-access.example.test'+path,headers={};
  if(cookie)headers.Cookie=cookie;
  if(method!=='GET'){
    headers.Origin=origin||'https://v6-access.example.test';
    headers['X-V6-Request']='1';
  }
  if(body!==undefined)headers['Content-Type']='application/json';
  return new Request(url,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
}
function cookie(response){return response.headers.get('Set-Cookie')?.split(';')[0]||'';}
function base64url(data){return Buffer.from(data).toString('base64url');}

test('M02 Cloudflare permissions, Google verification, audit, replay protection and timeout', async()=>{
  const savedFetch=globalThis.fetch;
  const rsa=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
  const jwk=await crypto.subtle.exportKey('jwk',rsa.publicKey);
  globalThis.fetch=async url=>{
    if(String(url)!=='https://www.googleapis.com/oauth2/v3/certs')throw Error('Unexpected outgoing request');
    return new Response(JSON.stringify({keys:[{...jwk,kid:'test-key',use:'sig'}]}),{status:200,headers:{'content-type':'application/json'}});
  };
  try{
    const store=mockDatabase();
    const env={...store,WORKSPACE_DOMAIN:'vsix.co.in',ADMIN_EMAIL:'customercare@vsix.co.in',GOOGLE_CLIENT_ID:'test.apps.googleusercontent.com'};
    async function signed(email,{hd='vsix.co.in',aud=env.GOOGLE_CLIENT_ID}={}){
      const now=Math.floor(Date.now()/1000);
      const head=base64url(JSON.stringify({alg:'RS256',kid:'test-key',typ:'JWT'}));
      const payload=base64url(JSON.stringify({iss:'https://accounts.google.com',aud,hd,email,email_verified:true,sub:'test-sub',jti:crypto.randomUUID(),iat:now,exp:now+3600}));
      const message=head+'.'+payload;
      const signature=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',rsa.privateKey,new TextEncoder().encode(message));
      return message+'.'+Buffer.from(signature).toString('base64url');
    }
    const proxied=[];
    env.DEMO={fetch:async req=>{
      const uri=new URL(req.url);
      proxied.push({path:uri.pathname,hasCookie:!!req.headers.get('Cookie')});
      if(uri.pathname.endsWith('.js'))return new Response('console.log("synthetic asset")',{headers:{'Content-Type':'application/javascript'}});
      return new Response('<!doctype html><html><body><main>SYNTHETIC_DASHBOARD</main></body></html>',{headers:{'Content-Type':'text/html'}});
    }};
    const handle=(path,options)=>worker.fetch(request(path,options),env);
    assert.equal((await handle('/')).status,200,'anonymous visitor sees Google sign-in portal');
    assert.equal((await handle('/dashboard')).status,303,'anonymous dashboard access redirects to login');
    assert.equal((await handle('/_next/static/demo.js')).status,303,'anonymous static assets require a session');
    assert.equal((await handle('/admin')).status,200,'staff portal page remains available');
    assert.equal(proxied.length,0,'unauthenticated visitors never reach the dashboard service');
    assert.equal((await handle('/api/me')).status,401,'unauthenticated denied');
    assert.equal((await handle('/api/staff')).status,401,'admin endpoint rejects unauthenticated');
    assert.equal((await handle('/api/login',{method:'POST',body:{credential:'bad'},origin:'https://evil.test'})).status,403,'CSRF origin blocked');
    assert.equal((await handle('/api/login',{method:'POST',body:{credential:await signed('customercare@vsix.co.in',{hd:'evil.test'})}})).status,401,'wrong Workspace denied');
    assert.equal((await handle('/api/login',{method:'POST',body:{credential:await signed('customercare@vsix.co.in',{aud:'other.apps.googleusercontent.com'})}})).status,401,'wrong client ID denied');
    const adminJWT=await signed('customercare@vsix.co.in');
    const adminLogin=await handle('/api/login',{method:'POST',body:{credential:adminJWT}});
    assert.equal(adminLogin.status,200,'admin OAuth sign-in');
    assert.match(cookie(adminLogin),/v6p360_session/);
    assert.match(adminLogin.headers.get('Set-Cookie'),/HttpOnly; SameSite=Strict/);
    const adminCookie=cookie(adminLogin);
    assert.equal((await handle('/api/login',{method:'POST',body:{credential:adminJWT}})).status,401,'Google ID token single use');
    const dashboard=await handle('/',{cookie:adminCookie});
    assert.equal(dashboard.status,200,'admin can load dashboard after Google sign-in');
    assert.match(await dashboard.text(),/SYNTHETIC_DASHBOARD/);
    assert.match(dashboard.headers.get('Cache-Control'),/private/,'never cache authenticated dashboard');
    assert.equal((await handle('/_next/static/app.js',{cookie:adminCookie})).status,200,'dashboard assets served through same origin');
    assert.equal((await handle('/dashboard/example',{cookie:adminCookie})).status,200);
    assert.ok(proxied.some(x=>x.path==='/example'));
    assert.ok(proxied.every(x=>!x.hasCookie),'never pass auth cookies to the sample service');
    const me=await(await handle('/api/me',{cookie:adminCookie})).json();
    assert.equal(me.role,'Admin');
    assert.deepEqual(me.permissions,RIGHTS);

    const employeeJWT=await signed('employee@vsix.co.in');
    const pending=await handle('/api/login',{method:'POST',body:{credential:employeeJWT}});
    assert.equal(pending.status,403,'employee must be approved');
    const staff=await(await handle('/api/staff',{cookie:adminCookie})).json();
    assert.equal(staff.length,1);assert.equal(staff[0].active,false);assert.equal(staff[0].access_state,'pending');
    assert.equal((await handle('/api/staff/employee%40vsix.co.in',{method:'PUT',cookie:adminCookie,body:{active:true,permissions:['edit']}})).status,422,'edit requires view');
    assert.equal((await handle('/api/staff/employee%40vsix.co.in',{method:'PUT',cookie:adminCookie,body:{active:true,permissions:['view']}})).status,200,'superadmin approval');
    assert.equal((await(await handle('/api/staff',{cookie:adminCookie})).json())[0].access_state,'approved');
    const employeeLogin=await handle('/api/login',{method:'POST',body:{credential:employeeJWT}});
    assert.equal(employeeLogin.status,200);
    const employeeCookie=cookie(employeeLogin);
    assert.equal((await handle('/',{cookie:employeeCookie})).status,200,'approved view-only employee can access preview');
    assert.equal((await handle('/api/check?right=view',{cookie:employeeCookie})).status,200);
    assert.equal((await handle('/api/check?right=delete',{cookie:employeeCookie})).status,403);
    assert.equal((await handle('/api/audit',{cookie:employeeCookie})).status,403,'audit admin only');
    assert.equal((await handle('/api/staff/employee%40vsix.co.in',{method:'PUT',cookie:employeeCookie,body:{active:true,permissions:RIGHTS}})).status,403,'employee cannot elevate');
    assert.equal((await handle('/api/staff/employee%40vsix.co.in',{method:'PUT',cookie:adminCookie,body:{active:false,permissions:['view']}})).status,200);
    assert.equal((await handle('/api/me',{cookie:employeeCookie})).status,401,'deactivated session revoked');
    assert.equal((await(await handle('/api/staff',{cookie:adminCookie})).json())[0].access_state,'revoked');
    assert.equal(proxied.every(x=>!x.hasCookie),true,'downstream never receives session cookie');
    const seen=proxied.length;
    await handle('/dashboard',{cookie:employeeCookie});
    assert.equal(proxied.length,seen,'deactivated employee cannot reach sample Worker');
    const entries=await(await handle('/api/audit',{cookie:adminCookie})).json();
    assert.ok(entries.some(x=>x.action==='staff.deactivate'));
    assert.ok(entries.some(x=>x.action==='login.pending'));
    assert.equal((await handle('/api/logout',{method:'POST',cookie:adminCookie,body:{}})).status,200);
    assert.equal((await handle('/api/me',{cookie:adminCookie})).status,401,'logout revoked session');
    const second=await handle('/api/login',{method:'POST',body:{credential:await signed('customercare@vsix.co.in')}});
    const cookie2=cookie(second);
    assert.equal(second.status,200);
    for(const record of store.sessions.values())record.touched=Math.floor(Date.now()/1000)-1900;
    assert.equal((await handle('/api/me',{cookie:cookie2})).status,401,'30-minute server timeout');
  }finally{globalThis.fetch=savedFetch;}
});

