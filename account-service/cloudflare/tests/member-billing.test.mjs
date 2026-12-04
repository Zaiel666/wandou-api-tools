import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {createWorker} from '../worker.mjs';
import {hashPassword} from '../password.mjs';
import {createDatabase} from './sqlite.mjs';
import {requestZayImage} from '../member-upstream.mjs';

const origin='https://accounts.example.test';
const password='Synthetic-Administrator-Password';
const owner='owner@example.test';
const pepper='p'.repeat(48);
const sample=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64'));
const rawTokens={admin:'a'.repeat(64),member:'b'.repeat(64),other:'c'.repeat(64)};
const email={admin:owner,member:'member@example.test',other:'other@example.test'};
const routes={credit:'/api/admin/wallet/credit',settings:'/api/admin/wallet/settings',images:'/api/member/images'};

async function fixture(t,overrides={}) {
  const DB=createDatabase(':memory:');
  t.after(()=>DB.close());
  for(const file of ['0001_registration.sql','0002_member_profile.sql','0003_member_wallet.sql','0004_member_credential.sql']) {
    DB.raw.exec(fs.readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
  }
  const secretHash=await hashPassword(password,pepper);
  const end=Math.floor(Date.now()/1000)+3600;
  for(const identity of Object.keys(email)){
    DB.raw.prepare('INSERT INTO users(id,email,password_hash,role,email_verified_at,created) VALUES (?,?,?,?,?,?)')
      .run(identity,email[identity],secretHash,identity==='admin'?'admin':'user',1,new Date().toISOString());
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(rawTokens[identity]));
    DB.raw.prepare('INSERT INTO sessions VALUES (?,?,?,?,?)').run(Buffer.from(digest).toString('hex'),identity,end,crypto.randomUUID().replaceAll('-',''),end-3600);
  }
  const messages=[], calls=[];
  const env={DB,PUBLIC_ORIGIN:origin,OWNER_EMAIL:owner,PASSWORD_PEPPER:pepper,OTP_SECRET:'t'.repeat(48),
    MEMBER_WALLET_ENABLED:'1',MEMBER_WALLET_WRAP_KEY:'12'.repeat(32),IMAGE_QUEUE:{send:async message=>messages.push(message)},...overrides};
  const worker=createWorker({mailConfigured:()=>true,generateImage:async (_env,prompt)=>{
    calls.push(prompt);
    if(prompt==='fail')throw Error('Fixture generation failed');
    return sample;
  }});
  async function fetchRoute(user,route,data,originHeader=origin){
    const headers={'Origin':originHeader,'Content-Type':'application/json','X-Wandou-Client':'account-lab','CF-Connecting-IP':'192.0.2.10'};
    if(user)headers.Cookie=(user==='admin'?'__Host-wd_ai_admin=':'__Host-wd_ai_session=')+rawTokens[user];
    const response=await worker.fetch(new Request(origin+route,{method:data?'POST':'GET',headers,body:data?JSON.stringify(data):undefined}),env);
    const result=response.headers.get('content-type').startsWith('image/')?new Uint8Array(await response.arrayBuffer()):await response.json();
    return {status:response.status,data:result};
  }
  async function open(price=30,dailyLimit=10){
    assert.equal((await fetchRoute('admin','/api/admin/wallet/provider-key',{key:'local-only-test-value',password})).status,200);
    assert.equal((await fetchRoute('admin','/api/admin/wallet/verify-key',{confirmCharge:true,password})).status,202);
    await deliver();
    calls.length=0;
    assert.equal((await fetchRoute('admin',routes.settings,{price,dailyLimit,enabled:true,password})).status,200);
  }
  async function credit(overrides={}){
    return fetchRoute('admin',routes.credit,{email:email.member,accountId:'member',paidCents:990,reference:'tx-123456',password,...overrides});
  }
  async function deliver(ids=messages.splice(0)){
    const actions=[];
    await worker.queue({messages:ids.map(body=>({body,ack:()=>actions.push('ack'),retry:()=>actions.push('retry')}))},env);
    return actions;
  }
  return {env,DB,messages,calls,fetchRoute,open,credit,deliver,worker};
}

test('credits are owner-only, password confirmed, uniquely referenced and visible to the correct member',async t=>{
  const {fetchRoute,open,credit,DB}=await fixture(t);
  assert.equal((await fetchRoute('member','/api/admin/wallet')).status,401);
  assert.equal((await fetchRoute('member',routes.credit,{email:email.member})).status,401);
  assert.equal((await fetchRoute('admin',routes.settings,{price:30,dailyLimit:3,enabled:true,password},'https://outside.example.test')).status,403);
  assert.equal((await credit()).status,503);
  await open();
  assert.equal((await credit({accountId:'other'})).status,409);
  assert.equal((await credit({password:'Wrong-Synthetic-Password'})).status,400);
  assert.equal((await credit({paidCents:989})).status,400);
  const first=await Promise.all([credit(),credit({reference:'TX-123456'})]);
  assert.deepEqual(first.map(result=>result.status).sort(),[200,201]);
  assert.equal(first[0].data.entryId,first[1].data.entryId);
  assert.equal((await credit({email:email.other,accountId:'other'})).status,409);
  assert.equal((await fetchRoute('member','/api/member/wallet')).data.balance,200);
  assert.equal((await fetchRoute('other','/api/member/wallet')).data.balance,0);
  const history=(await fetchRoute('member','/api/history')).data;
  assert.equal(history.ledger[0].paidCents,990);
  assert.equal(history.ledger[0].credits,200);
  assert.equal('reference' in history.ledger[0],false);
  assert.equal(DB.raw.prepare("SELECT administrator_id FROM member_wallet_entries WHERE kind='credit'").get().administrator_id,'admin');
});

test('owner writes keys without readback, verified keys only can unlock the member lane, and rotation pauses it',async t=>{
  const {fetchRoute,credit,DB,deliver,calls,messages,env}=await fixture(t);
  const key='recharge-test-provider-secret';
  const save='/api/admin/wallet/provider-key',verify='/api/admin/wallet/verify-key';
  const config={price:30,dailyLimit:3,enabled:true,password};
  assert.equal((await fetchRoute('member',save,{key,password})).status,401);
  assert.equal((await fetchRoute('admin',save,{key,password},'https://outside.example.test')).status,403);
  assert.equal((await fetchRoute('admin',save,{key,password:'Wrong-Demo-Password'})).status,400);
  assert.equal((await fetchRoute('admin',routes.settings,config)).status,503);
  assert.deepEqual((await fetchRoute('admin',save,{key,password})).data,{saved:true});
  const stored=DB.raw.prepare('SELECT * FROM member_provider_key').get();
  assert.equal(stored.phase,'idle');
  assert.equal(JSON.stringify(stored).includes(key),false);
  assert.equal(JSON.stringify(await fetchRoute('admin','/api/admin/wallet')).includes(stored.ciphertext),false);
  assert.equal(messages.length,0);
  assert.equal(calls.length,0);
  assert.equal((await credit()).status,503);
  assert.equal((await fetchRoute('admin',verify,{password,confirmCharge:false})).status,400);
  assert.equal((await fetchRoute('admin',verify,{password,confirmCharge:true})).status,202);
  assert.equal((await fetchRoute('admin',verify,{password,confirmCharge:true})).status,409);
  const messagesSaved=messages.splice(0);
  await Promise.all([deliver(messagesSaved),deliver(messagesSaved)]);
  assert.equal(calls.length,1);
  assert.equal((await fetchRoute('admin','/api/admin/wallet')).data.keyPhase,'passed');
  assert.equal((await fetchRoute('admin',routes.settings,config)).status,200);
  env.MEMBER_WALLET_WRAP_KEY='ff'.repeat(32);
  assert.equal((await credit()).status,503);
  env.MEMBER_WALLET_WRAP_KEY='12'.repeat(32);
  assert.equal((await credit()).status,201);
  assert.equal((await fetchRoute('admin',save,{key:'another-local-test-key',password})).status,200);
  assert.equal((await fetchRoute('admin','/api/admin/wallet')).data.enabled,false);
  assert.equal((await fetchRoute('admin','/api/admin/wallet')).data.keyPhase,'idle');
  assert.equal((await fetchRoute('admin',routes.settings,config)).status,503);
  assert.equal((await fetchRoute('member','/api/member/wallet')).data.balance,200);
});

test('reserve and fulfill a real data path exactly once, then release the failed job reservation',async t=>{
  const {open,credit,fetchRoute,deliver,messages,calls,DB}=await fixture(t);
  await open();
  await credit();
  const submit={requestId:crypto.randomUUID(),price:30,prompt:'A green pea'};
  assert.equal((await fetchRoute('other',routes.images,submit)).status,409);
  assert.equal((await fetchRoute('member',routes.images,{...submit,price:1})).status,409);
  const [created,duplicate]=await Promise.all([fetchRoute('member',routes.images,submit),fetchRoute('member',routes.images,submit)]);
  assert.equal(created.data.job.id,duplicate.data.job.id);
  const id=created.data.job.id;
  assert.equal(created.data.balance,170);
  assert.equal((await fetchRoute('member',routes.images,{...submit,prompt:'Different prompt'})).status,409);
  assert.equal((await fetchRoute('member',routes.images,{...submit,requestId:crypto.randomUUID()})).status,409);
  const envelopes=messages.splice(0);
  assert.ok(envelopes.length>=1);
  await Promise.all([deliver(envelopes),deliver([{id}])]);
  assert.deepEqual(calls,['A green pea']);
  const image=await fetchRoute('member',routes.images+'/'+id+'/file');
  assert.equal(image.status,200);
  assert.deepEqual(image.data,sample);
  assert.equal((await fetchRoute('other',routes.images+'/'+id+'/file')).status,404);
  assert.equal((await fetchRoute('admin',routes.images+'/'+id+'/file')).status,401);
  assert.equal((await fetchRoute('member','/api/history')).data.jobs[0].status,'succeeded');
  const after=(await fetchRoute('member',routes.images,submit)).data;
  assert.equal(after.job.id,id);
  assert.equal(after.balance,170);
  assert.equal(DB.raw.prepare('SELECT prompt FROM member_image_jobs WHERE id=?').get(id).prompt,'');
  const failure=await fetchRoute('member',routes.images,{...submit,requestId:crypto.randomUUID(),prompt:'fail'});
  assert.equal(failure.data.balance,140);
  await deliver();
  const failed=await fetchRoute('member',routes.images+'/'+failure.data.job.id);
  assert.equal(failed.data.job.status,'failed');
  assert.equal(failed.data.balance,170);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) AS n FROM member_wallet_entries WHERE kind='release'").get().n,1);
});

test('the actual Zay transport uses the fixed HTTPS endpoint and no redirects, reads only bounded image data',async t=>{
  const calls=[];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    calls.push({url,options});
    if(calls.length===1)return Response.json({data:[{b64_json:Buffer.from(sample).toString('base64')}]});
    if(calls.length===2)return new Response('redirected',{status:302,headers:{Location:'https://outside.example.test/'}});
    return new Response(new Uint8Array(6*1024*1024));
  });
  const key='test-transport-secret';
  assert.deepEqual(await requestZayImage(key,'sample prompt'),sample);
  await assert.rejects(()=>requestZayImage(key,'redirect test'),/Provider returned 302/);
  await assert.rejects(()=>requestZayImage(key,'size limit test'),/exceeds limit/);
  assert.equal(calls.length,3);
  for(const {url,options} of calls){
    assert.equal(url,'https://www.zayapi.top/v1/images/generations');
    assert.equal(options.redirect,'manual');
    assert.equal(options.headers.Authorization,'Bearer test-transport-secret');
    const input=JSON.parse(options.body);
    assert.equal(input.model,'gemini-nano-banana-2.1');
    assert.equal(input.size,'1024x1024');
    assert.equal(input.n,1);
  }
});

test('queued or orphaned work releases funds without sending another provider request',async t=>{
  const {open,credit,fetchRoute,DB,worker,env,calls,deliver}=await fixture(t);
  await open(30,2);
  await credit();
  const submit={requestId:crypto.randomUUID(),price:30,prompt:'Late task'};
  const entry=await fetchRoute('member',routes.images,submit);
  DB.raw.prepare('UPDATE member_image_jobs SET created=0 WHERE id=?').run(entry.data.job.id);
  await worker.scheduled({cron:'*/2 * * * *'},env);
  await deliver();
  assert.equal(calls.length,0);
  assert.equal((await fetchRoute('member','/api/member/wallet')).data.balance,200);
  const orphan=await fetchRoute('member',routes.images,{...submit,requestId:crypto.randomUUID()});
  DB.raw.prepare("UPDATE member_image_jobs SET status='running',started=0 WHERE id=?").run(orphan.data.job.id);
  await worker.scheduled({cron:'*/2 * * * *'},env);
  await worker.scheduled({cron:'*/2 * * * *'},env);
  await deliver();
  assert.equal(calls.length,0);
  assert.equal((await fetchRoute('member','/api/member/wallet')).data.balance,200);
});
