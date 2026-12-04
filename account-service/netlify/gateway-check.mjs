import assert from 'node:assert/strict';
import {forward} from './lib/forward.mjs';
const origin='https://accounts.example.test';
const upstream='https://account-worker.example.test';
const env={GATEWAY_SECRET:'generated-for-unit-test'.repeat(3),PUBLIC_SITE_URL:origin,ACCOUNTS_WORKER_ORIGIN:upstream};
const send=async (url,options)=>{
  assert.equal(url.origin,upstream);
  assert.equal(options.headers.get('x-wandou-client'),'account-lab');
  assert.equal(options.headers.get('x-hub-client-ip'),'192.0.2.7');
  assert.equal(options.headers.get('origin'),origin);
  assert.equal(options.headers.has('authorization'),false);
  return new Response('{}',{headers:{'Set-Cookie':'__Host-wd_ai_session=test; HttpOnly; Secure; Path=/'}});
};
const request=()=>new Request(origin+'/api/register-code',{method:'POST',
  headers:{Origin:origin,'X-Wandou-Client':'account-lab',Authorization:'drop-this','Content-Type':'application/json'},
  body:'{"email":"member@example.test","purpose":"register"}'});
const result=await forward(request(),env,'192.0.2.7',send);
assert.equal(result.status,200);
assert.equal(result.headers.get('Cache-Control'),'no-store');
assert.match(result.headers.get('Set-Cookie'),/HttpOnly; Secure/);
for(const invalid of [origin,'http://account-worker.example.test',upstream+'/path',upstream.replace('https://','https://test@')]){
  const blocked=await forward(request(),{...env,ACCOUNTS_WORKER_ORIGIN:invalid},'192.0.2.7',()=>assert.fail('Invalid origin reached upstream'));
  assert.equal(blocked.status,503);
}
console.log('Gateway forwards auth requests and preserves Secure cookies.');
