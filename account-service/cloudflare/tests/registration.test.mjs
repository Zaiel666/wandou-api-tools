import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {createWorker} from '../worker.mjs';
import {createDatabase} from './sqlite.mjs';

const origin = 'https://accounts.example.test';
const adminEmail = 'admin@example.test';
const member = 'member@example.test';
const password = 'Synthetic-Account-Password';

function fixture(t, override={}) {
  const DB=createDatabase(':memory:');
  DB.raw.exec(fs.readFileSync(new URL('../migrations/0001_registration.sql',import.meta.url),'utf8'));
  DB.raw.exec(fs.readFileSync(new URL('../migrations/0002_member_profile.sql',import.meta.url),'utf8'));
  DB.raw.exec(fs.readFileSync(new URL('../migrations/0003_member_wallet.sql',import.meta.url),'utf8'));
  DB.raw.exec(fs.readFileSync(new URL('../migrations/0004_member_credential.sql',import.meta.url),'utf8'));
  const sent=[];
  const env={DB,PASSWORD_PEPPER:'a'.repeat(42),OTP_SECRET:'b'.repeat(42),OWNER_EMAIL:adminEmail,PUBLIC_ORIGIN:origin,ASSETS:{fetch:request=>new Response(new URL(request.url).pathname)},...override};
  const worker=createWorker({mailConfigured:()=>true,deliver:async (_env,to,code,purpose)=>sent.push({to,code,purpose})});
  t.after(()=>DB.close());
  async function request(route, body, overrides={}) {
    const response=await worker.fetch(new Request(origin+route,{
      method:body?'POST':'GET',
      headers:{'Origin':origin,'Content-Type':'application/json','X-Wandou-Client':'account-lab','CF-Connecting-IP':'192.0.2.3',...overrides},
      body:body?JSON.stringify(body):undefined
    }),env);
    const cookie=response.headers.get('set-cookie');
    const data=response.headers.get('content-type')?.includes('json')?await response.json():await response.text();
    return {status:response.status,data,cookie,session:cookie?.split(';')[0]};
  }
  return {request,sent,DB,env,worker};
}

test('required secrets fail closed and hostile origins do not send mail',async t=>{
  const {request,sent,env}=fixture(t);
  const input={email:member,purpose:'register'};
  assert.equal((await request('/api/register-code',input,{Origin:'https://other.example.test'})).status,403);
  assert.equal((await request('/api/register-code',input,{'x-hub-gateway-key':'unauthorized'})).status,403);
  assert.equal(sent.length,0);
  env.PASSWORD_PEPPER='';
  assert.equal((await request('/api/health')).status,503);
});

test('verified signup uses durable codes exactly once and isolates a persistent customer session',async t=>{
  const {request,sent,DB}=fixture(t);
  const base={email:member,password};
  assert.equal((await request('/register')).data,'/index.html');
  const absent=await request('/api/register',base);
  assert.equal(absent.data.code,'EMAIL_CODE_REQUIRED');
  assert.equal(absent.cookie,null);
  assert.equal((await request('/api/register-code',{email:member,purpose:'register'})).status,200);
  assert.equal(sent[0].to,member);
  assert.equal((await request('/api/register-code',{email:member,purpose:'register'})).status,429);
  const {code} = sent[0];
  assert.equal((await request('/api/register',{...base,code:code==='000000'?'000001':'000000'})).status,400);
  assert.equal((await request('/api/register',{...base,email:'other@example.test',code})).status,400);
  const concurrent=await Promise.all([request('/api/register',{...base,code}),request('/api/register',{...base,code})]);
  const approved=concurrent.filter(entry=>entry.status===200);
  assert.equal(approved.length,1);
  const registered=approved[0];
  assert.equal(registered.data.user.emailVerified,true);
  assert.match(registered.cookie,/^__Host-wd_ai_session=[a-f0-9]+; Path=\/; HttpOnly; Secure; SameSite=Strict/);
  assert.equal(DB.raw.prepare('SELECT COUNT(*) AS n FROM users').get().n,1);
  assert.equal(DB.raw.prepare('SELECT COUNT(*) AS n FROM verification_codes').get().n,0);
  assert.equal((await request('/api/me',null,{Cookie:registered.session})).data.user.id,registered.data.user.id);
  assert.equal((await request('/api/admin/session',null,{Cookie:registered.session})).data.user,null);
  assert.equal((await request('/api/sandbox/topup',{}, {Cookie:registered.session})).status,404);
  assert.equal((await request('/api/logout',{},{Cookie:registered.session})).status,200);
  assert.equal((await request('/api/me',null,{Cookie:registered.session})).data.user,null);
  assert.equal((await request('/api/login',{...base,password:'Wrong-Test-Password'})).status,401);
  assert.equal((await request('/api/login',base)).data.user.id,registered.data.user.id);
});

test('public signups cannot create an administrator and the owner must prove mailbox access',async t=>{
  const {request,sent}=fixture(t);
  const base={email:adminEmail,password,mode:'setup'};
  assert.equal((await request('/api/register-code',{email:adminEmail,purpose:'register'})).status,403);
  assert.equal((await request('/api/admin-auth/begin',{...base,email:member})).status,401);
  assert.equal((await request('/api/admin-auth/begin',base)).status,200);
  const {code,purpose}=sent[0];
  assert.equal(purpose,'admin-setup');
  const admin=await request('/api/admin-auth/verify',{...base,code});
  assert.equal(admin.data.user.role,'admin');
  assert.match(admin.cookie,/^__Host-wd_ai_admin=/);
  assert.equal((await request('/api/me',null,{Cookie:admin.session})).data.user,null);
  assert.equal((await request('/api/history',null,{Cookie:admin.session})).status,401);
  assert.equal((await request('/api/account/profile',{displayName:'test'},{Cookie:admin.session})).status,401);
  assert.equal((await request('/api/admin/session',null,{Cookie:admin.session})).data.user.role,'admin');
  assert.equal((await request('/api/admin-auth/verify',{...base,code})).status,409);
  assert.equal((await request('/api/admin-auth/begin',{...base,mode:'login',password:'Wrong-Test-Password'})).status,401);
  assert.equal((await request('/api/admin-auth/begin',{...base,mode:'login'})).status,200);
  assert.equal((await request('/api/admin-auth/verify',{...base,mode:'login',code:sent[1].code})).status,200);
  assert.equal((await request('/api/admin-auth/verify',{...base,mode:'login',code:sent[1].code})).status,400);
});

test('member pages and the pricing snapshot are served without enabling payment',async t=>{
  const {request}=fixture(t);
  assert.equal((await request('/account')).data,'/index.html');
  assert.equal((await request('/admin')).data,'/admin.html');
  assert.equal((await request('/admin.html')).status,404);
  const catalog=await request('/api/platform-prices');
  assert.equal(catalog.status,200);
  assert.equal(catalog.data.source,'https://www.zayapi.top/pricing');
  assert.ok(catalog.data.rows.length>10);
  assert.equal((await request('/api/history')).status,401);
  assert.equal((await request('/api/account/sessions')).status,401);
});

test('profile edits, sessions and records are isolated by authenticated member',async t=>{
  const {request,sent}=fixture(t);
  async function signup(address) {
    await request('/api/register-code',{email:address,purpose:'register'});
    const entry=await request('/api/register',{email:address,password,code:sent.at(-1).code});
    assert.equal(entry.status,200);
    return {Cookie:entry.session};
  }
  const a=await signup(member);
  const b=await signup('other@example.test');
  const second=await request('/api/login',{email:member,password});
  assert.equal(second.status,200);
  const one=await request('/api/account/profile',{displayName:'创作者',userId:(await request('/api/me',null,b)).data.user.id},a);
  assert.equal(one.data.user.displayName,'创作者');
  assert.equal((await request('/api/me',null,b)).data.user.displayName,'');
  assert.equal((await request('/api/account/profile',{displayName:'forbidden'},{...a,Origin:'https://outside.example.test'})).status,403);
  assert.equal((await request('/api/account/avatar',{avatar:'data:image/svg+xml;base64,AAAA'},a)).status,400);
  assert.equal((await request('/api/account/avatar',{avatar:'data:image/jpeg;base64,AAAA'},a)).status,400);
  const sessions=(await request('/api/account/sessions',null,a)).data.sessions;
  assert.equal(sessions.length,2);
  assert.equal(sessions.filter(session=>session.current).length,1);
  assert.match(sessions[0].id,/^[a-f0-9]{32}$/);
  assert.deepEqual(Object.keys(sessions[0]).sort(),['created','current','id']);
  const other=sessions.find(session=>!session.current);
  assert.equal((await request('/api/account/sessions/revoke',{sessionId:other.id},b)).status,404);
  assert.equal((await request('/api/account/sessions/revoke',{sessionId:sessions.find(session=>session.current).id},a)).status,400);
  assert.equal((await request('/api/account/sessions/revoke',{sessionId:other.id},a)).status,200);
  assert.equal((await request('/api/me',null,{Cookie:second.session})).data.user,null);
  assert.deepEqual((await request('/api/history',null,a)).data,{ledger:[],jobs:[],paymentsAvailable:false,usageIntegrationAvailable:false,balance:0});
  const third=await request('/api/login',{email:member,password});
  const newPassword='A-Different-Local-Test-Password';
  assert.equal((await request('/api/account/password',{currentPassword:'Invalid-Local-Password',newPassword},a)).status,400);
  assert.equal((await request('/api/account/password',{currentPassword:password,newPassword},a)).status,200);
  assert.equal((await request('/api/me',null,{Cookie:third.session})).data.user,null);
  assert.equal((await request('/api/me',null,a)).data.user.email,member);
  assert.equal((await request('/api/login',{email:member,password})).status,401);
  assert.equal((await request('/api/login',{email:member,password:newPassword})).status,200);
});

test('the schema migration preserves a verified member and its original session',async t=>{
  const DB=createDatabase(':memory:');
  t.after(()=>DB.close());
  const {hashPassword}=await import('../password.mjs');
  const pepper='a'.repeat(42);
  const raw='d'.repeat(64);
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
  const hash=Buffer.from(digest).toString('hex');
  DB.raw.exec(fs.readFileSync(new URL('../migrations/0001_registration.sql',import.meta.url),'utf8'));
  DB.raw.prepare("INSERT INTO users VALUES (?,?,?,?,?,?)").run('original-user',member,await hashPassword(password,pepper),'user',1,'2026-12-04T00:00:00Z');
  DB.raw.prepare("INSERT INTO sessions VALUES (?,?,?)").run(hash,'original-user',Math.floor(Date.now()/1000)+3600);
  DB.raw.exec(fs.readFileSync(new URL('../migrations/0002_member_profile.sql',import.meta.url),'utf8'));
  const worker=createWorker({mailConfigured:()=>true});
  const env={DB,PASSWORD_PEPPER:pepper,OTP_SECRET:'b'.repeat(42),OWNER_EMAIL:adminEmail,PUBLIC_ORIGIN:origin,REGISTRATION_TEST_EMAIL:'unrelated@example.test'};
  const get=route=>worker.fetch(new Request(origin+route,{headers:{Cookie:'__Host-wd_ai_session='+raw}}),env);
  const memberInfo=(await (await get('/api/me')).json()).user;
  assert.equal(memberInfo.id,'original-user');
  assert.equal(memberInfo.email,member);
  assert.equal(memberInfo.displayName,'');
  const {sessions}=await (await get('/api/account/sessions')).json();
  assert.equal(sessions[0].current,true);
  assert.equal(sessions[0].created,null);
  DB.raw.prepare('UPDATE sessions SET session_id=NULL WHERE token_hash=?').run(hash);
  const duringDeploy=await (await get('/api/account/sessions')).json();
  assert.match(duringDeploy.sessions[0].id,/^[a-f0-9]{32}$/);
  assert.equal(duringDeploy.sessions[0].current,true);
  const login=await worker.fetch(new Request(origin+'/api/login',{method:'POST',headers:{Origin:origin,'X-Wandou-Client':'account-lab','Content-Type':'application/json'},body:JSON.stringify({email:member,password})}),env);
  assert.equal(login.status,200);
});
