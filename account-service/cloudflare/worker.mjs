import {validPassword, hashPassword, verifyPassword} from './password.mjs';
import {qqMailReady, sendQQMail} from './qq-mail.mjs';
import {restoreGatewayRequest} from './gateway.mjs';
import verifiedPricing from './model-pricing.json' with {type:'json'};
import {createMemberBilling,memberBillingWrites} from './member-billing.mjs';

const encoder = new TextEncoder();
const random = () => crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '');
const hex = bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
const sha = async value => hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
const epoch = () => Math.floor(Date.now() / 1000);
const fail = (status, message, code) => Object.assign(new Error(message), {status, code});
const json = (status, body, headers = {}) => Response.json(body, {status, headers:{'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff', ...headers}});
const q = (env, sql, ...bindings) => env.DB.prepare(sql).bind(...bindings);
const ownerOf = env => email(env.OWNER_EMAIL);
const passwordSeed = env => env.PASSWORD_PEPPER;
const validSecret = value => typeof value === 'string' && value.length >= 32;
const cookie = (role, value = '', age = 0) => (role==='admin'?'__Host-wd_ai_admin':'__Host-wd_ai_session') + '=' + value + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + age;

function email(value) {
  const address = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (address.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(address)) throw fail(400,'请输入有效的邮箱地址。');
  return address;
}

async function payload(request, limit = 8192) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw fail(415,'此操作需要 JSON 数据。');
  const reader = request.body?.getReader();
  if (!reader) throw fail(400,'请求内容为空。');
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const {value,done}=await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw fail(413,'请求内容过长。');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk,offset);
    offset += chunk.byteLength;
  }
  try {
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch {
    throw fail(400,'请求格式不正确。');
  }
}

async function quota(env, key, limit, seconds) {
  const now = epoch();
  const bucket = key + ':' + Math.floor(now / seconds);
  const row = await q(env,'INSERT INTO rate_limits(key,count,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count',bucket,now+seconds).first();
  if (row.count > limit) throw fail(429,'操作太频繁，请稍后再试。');
}

async function otpDigest(env, id, code) {
  const key = await crypto.subtle.importKey('raw',encoder.encode(env.OTP_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return hex(await crypto.subtle.sign('HMAC',key,encoder.encode(id+':'+code)));
}

function sixDigits() {
  const buffer = new Uint32Array(1);
  do {crypto.getRandomValues(buffer);} while (buffer[0] >= 4294000000);
  return String(buffer[0] % 1000000).padStart(6,'0');
}

async function issue(env, address, purpose, deliver) {
  await quota(env,'mail:' + await sha(address),4,600);
  await quota(env,'mail:all',15,600);
  const now = epoch();
  const id = random();
  const code = sixDigits();
  const digest = await otpDigest(env,id,code);
  const changed = await q(env,
    'INSERT INTO verification_codes(email,purpose,id,digest,ready,attempts,retry_at,expires_at) VALUES(?,?,?,?,0,0,?,?) ON CONFLICT(email,purpose) DO UPDATE SET id=excluded.id,digest=excluded.digest,ready=0,attempts=0,retry_at=excluded.retry_at,expires_at=excluded.expires_at WHERE verification_codes.retry_at<=?',
    address,purpose,id,digest,now+60,now+300,now).run();
  if (changed.meta.changes !== 1) throw fail(429,'验证码已申请，请稍后再发送。');
  try {
    await deliver(env,address,code,purpose,id);
  } catch {
    throw fail(503,'邮件暂时无法发送，请稍后重试。');
  }
  const ready=await q(env,'UPDATE verification_codes SET ready=1,expires_at=? WHERE id=? AND expires_at>?',epoch()+300,id,epoch()).run();
  if (ready.meta.changes !== 1) throw fail(503,'发信结果无法确认，请重新获取验证码。');
  return {expiresInSeconds:300,retryInSeconds:60};
}

async function verifiedCode(env,address,purpose,input) {
  const now=epoch();
  const attempt = await q(env,'UPDATE verification_codes SET attempts=attempts+1 WHERE email=? AND purpose=? AND ready=1 AND expires_at>? AND attempts<5 RETURNING id,digest',address,purpose,now).first();
  if (!attempt) throw fail(400,'验证码已失效，请重新获取。');
  const actual=typeof input==='string' && /^\d{6}$/.test(input) ? await otpDigest(env,attempt.id,input) : '';
  let mismatch = actual.length ^ attempt.digest.length;
  for(let i=0;i<attempt.digest.length;i++) mismatch |= (actual.charCodeAt(i)||0) ^ attempt.digest.charCodeAt(i);
  if(mismatch) throw fail(400,'验证码不正确。');
  return attempt.id;
}

function publicUser(row) {
  if (!row) return null;
  return {id:row.id,email:row.email,role:row.role,created:row.created,emailVerified:true,balanceCents:0,reservedCents:0,availableCents:0,rechargedCents:0,spentCents:0,displayName:row.display_name||'',avatar:row.avatar||'',bindings:{wechat:null,qq:null,phone:null}};
}

async function session(env,user) {
  const raw = random();
  const now = epoch();
  const result=await q(env,'INSERT INTO sessions(token_hash,user_id,expires_at,session_id,created_at) SELECT ?,?,?,?,? FROM users WHERE id=? AND password_hash=?',await sha(raw),user.id,now+86400,crypto.randomUUID().replaceAll('-',''),now,user.id,user.password_hash).run();
  if(result.meta.changes!==1)throw fail(409,'账户登录状态已变化，请重新登录。');
  return json(200,{user:publicUser(user)},{'Set-Cookie':cookie(user.role,raw,86400)});
}

function sessionToken(request,role) {
  const pattern=role==='admin'?/(?:^|;\s*)__Host-wd_ai_admin=([a-f0-9]{64})(?:;|$)/:/(?:^|;\s*)__Host-wd_ai_session=([a-f0-9]{64})(?:;|$)/;
  return request.headers.get('cookie')?.match(pattern)?.[1];
}

async function current(env,request,role='user') {
  const token=sessionToken(request,role);
  if (!token) return null;
  const tokenHash=await sha(token);
  const sql='SELECT u.*,s.session_id FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token_hash=? AND s.expires_at>? AND u.role=?';
  const row=await q(env,sql,tokenHash,epoch(),role).first();
  if(!row||row.session_id)return row;
  // A session opened by the previous Worker during deployment can still lack an ID.
  await q(env,'UPDATE sessions SET session_id=? WHERE token_hash=? AND session_id IS NULL',crypto.randomUUID().replaceAll('-',''),tokenHash).run();
  return q(env,sql,tokenHash,epoch(),role).first();
}

async function requireMember(env,request) {
  const user=await current(env,request);
  if(!user)throw fail(401,'请先登录账户。');
  return user;
}

async function requireAdmin(env,request) {
  const admin=await current(env,request,'admin');
  if(!admin||admin.email!==ownerOf(env))throw fail(401,'请从管理入口登录。');
  return admin;
}

async function checkAdminPassword(env,user,password) {
  if(!await verifyPassword(password,user.password_hash,passwordSeed(env)))throw fail(400,'当前管理员密码不正确。');
}

function validateAvatar(value) {
  if(value==='')return value;
  if(typeof value!=='string'||value.length>56000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw fail(400,'头像需要为 128 × 128 的 JPEG 图片。');
  }
  try {
    const bytes=atob(value.slice('data:image/jpeg;base64,'.length));
    if(bytes.startsWith('\xff\xd8\xff')&&bytes.endsWith('\xff\xd9'))return value;
  } catch {}
  throw fail(400,'无法读取头像图片。');
}

async function memberWrite(env,request,route) {
  const user=await requireMember(env,request);
  await quota(env,'profile:'+user.id,30,600);
  const data=await payload(request,route==='/api/account/avatar'?57000:8192);
  if(route==='/api/account/profile') {
    if(typeof data.displayName!=='string'||Array.from(data.displayName.trim()).length>40||/[\u0000-\u001f\u007f]/.test(data.displayName)) {
      throw fail(400,'昵称最多 40 个字符。');
    }
    await q(env,'UPDATE users SET display_name=? WHERE id=?',data.displayName.trim(),user.id).run();
  } else if(route==='/api/account/avatar') {
    await q(env,'UPDATE users SET avatar=? WHERE id=?',validateAvatar(data.avatar),user.id).run();
  } else if(route==='/api/account/sessions/revoke') {
    if(typeof data.sessionId!=='string'||!/^[a-f0-9]{32}$/.test(data.sessionId)||data.sessionId===user.session_id) {
      throw fail(400,'请选择要移除的另一条登录会话。');
    }
    const result=await q(env,'DELETE FROM sessions WHERE user_id=? AND session_id=?',user.id,data.sessionId).run();
    if(result.meta.changes!==1)throw fail(404,'登录会话已不存在。');
    return json(200,{ok:true});
  } else {
    if(!validPassword(data.newPassword)||data.newPassword===data.currentPassword)throw fail(400,'请设置不同的新密码，长度为 12–128 位。');
    if(!await verifyPassword(data.currentPassword,user.password_hash,passwordSeed(env)))throw fail(400,'当前密码不正确。');
    const next=await hashPassword(data.newPassword,passwordSeed(env));
    const results=await env.DB.batch([
      q(env,'UPDATE users SET password_hash=? WHERE id=? AND password_hash=? AND EXISTS (SELECT 1 FROM sessions WHERE user_id=? AND session_id=? AND expires_at>?)',next,user.id,user.password_hash,user.id,user.session_id,epoch()),
      q(env,'DELETE FROM sessions WHERE user_id=? AND session_id<>? AND EXISTS (SELECT 1 FROM users WHERE id=? AND password_hash=?)',user.id,user.session_id,user.id,next)
    ]);
    if(results[0].meta.changes!==1)throw fail(409,'账户登录状态已变化，请刷新后重试。');
    return json(200,{ok:true});
  }
  return json(200,{user:publicUser(await requireMember(env,request))});
}

async function newAccount(env,address,password,code,role,purpose) {
  if (!code) throw fail(400,'请先获取并填写邮箱验证码。','EMAIL_CODE_REQUIRED');
  const codeId=await verifiedCode(env,address,purpose,code);
  const hash=await hashPassword(password,passwordSeed(env));
  const id=crypto.randomUUID(),date=new Date().toISOString(),now=epoch();
  const results=await env.DB.batch([
    q(env,'INSERT INTO users(id,email,password_hash,role,email_verified_at,created) SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM verification_codes WHERE id=? AND ready=1 AND expires_at>?) ON CONFLICT(email) DO NOTHING',id,address,hash,role,now,date,codeId,now),
    q(env,'DELETE FROM verification_codes WHERE id=? AND EXISTS (SELECT 1 FROM users WHERE id=?)',codeId,id)
  ]);
  if (results[0].meta.changes!==1) {
    if(await q(env,'SELECT id FROM users WHERE email=?',address).first()) throw fail(409,'此邮箱已经注册，请直接登录。');
    throw fail(400,'验证码已失效，请重新获取。');
  }
  return session(env,{id,email:address,role,created:date,password_hash:hash});
}

function settingsReady(env) {
  if(!env.DB || !validSecret(env.PASSWORD_PEPPER) || !validSecret(env.OTP_SECRET) || !env.PUBLIC_ORIGIN) return false;
  try {ownerOf(env);const url=new URL(env.PUBLIC_ORIGIN);return url.protocol==='https:'&&url.origin===env.PUBLIC_ORIGIN;} catch{return false;}
}

export async function defaultDelivery(env,to,code,purpose,key) {
  const {connect} = await import('cloudflare:sockets');
  const action = {'register':'注册账户','admin-setup':'设置管理员密码','admin-login':'管理员登录'}[purpose];
  await sendQQMail({...env,SITE_NAME:'豌豆 AI'},{
    to,key,subject:'豌豆 AI 邮箱验证码',
    text:'你正在'+action+'。验证码：'+code+'。5 分钟内有效。如果不是你本人操作，请忽略此邮件。'
  },connect);
}

export function createWorker({deliver=defaultDelivery, mailConfigured=qqMailReady, generateImage}={}) {
  const billing=createMemberBilling({q,json,fail,epoch,requireMember,requireAdmin,payload,quota,checkAdminPassword,normalizeEmail:email,hashText:sha,generateImage});
  return {
    async fetch(incoming,env) {
      try {
        if(!settingsReady(env) || !mailConfigured(env)) throw fail(503,'账户服务尚未开放。');
        const request=await restoreGatewayRequest(incoming,env);
        const url=new URL(request.url);
        const gateway = incoming.headers.has('x-hub-gateway-key') && url.origin===env.GATEWAY_ORIGIN;
        if(url.origin!==env.PUBLIC_ORIGIN && !gateway) throw fail(403,'请从正式账户网址访问。');
        const route=url.pathname;
        if(request.method==='GET'){
          if(route==='/api/me') return json(200,{user:publicUser(await current(env,request)),mode:'production',emailVerificationRequired:true});
          if(route==='/api/health') return json(200,{accountService:'wandou-ai',registration:'email-code'});
          if(route==='/api/platform-prices')return json(200,verifiedPricing);
          const memberResponse=await billing.get(env,request,route);
          if(memberResponse)return memberResponse;
          if(route==='/api/account/sessions'){
            const user=await requireMember(env,request);
            const {results}=await q(env,'SELECT session_id,created_at,expires_at FROM sessions WHERE user_id=? AND expires_at>? ORDER BY expires_at DESC',user.id,epoch()).all();
            return json(200,{sessions:results.map(row=>({id:row.session_id,current:row.session_id===user.session_id,created:row.created_at?new Date(row.created_at*1000).toISOString():null}))});
          }
          if(route==='/api/admin/session'){
            const user=await current(env,request,'admin');
            return json(200,{user:publicUser(user)});
          }
          if(['/', '/login','/register','/account','/admin'].includes(route)){
            const file=new URL(route==='/admin'?'/admin.html':'/index.html',url.origin);
            const page=await env.ASSETS.fetch(new Request(file,request));
            const headers=new Headers(page.headers);
            headers.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
            headers.set('Cache-Control','no-store');
            headers.set('Referrer-Policy','no-referrer');
            return new Response(page.body,{status:page.status,headers});
          }
          if(/^\/(?:assets\/|[a-z0-9-]+\.(?:css|js)$)/.test(route)) return env.ASSETS.fetch(request);
          throw fail(404,'此接口尚未开放。');
        }
        if(request.method!=='POST') throw fail(405,'不支持此操作。');
        if(request.headers.get('origin')!==url.origin || request.headers.get('sec-fetch-site')==='cross-site' || request.headers.get('x-wandou-client')!=='account-lab') throw fail(403,'请从本站页面操作。');
        if(memberBillingWrites.has(route))return await billing.post(env,request,route);
        if(['/api/account/profile','/api/account/avatar','/api/account/password','/api/account/sessions/revoke'].includes(route))return await memberWrite(env,request,route);
        if(!['/api/register-code','/api/register','/api/login','/api/logout','/api/admin/session/logout','/api/admin-auth/begin','/api/admin-auth/verify'].includes(route)) throw fail(404,'此接口尚未开放。');
        if (route==='/api/logout' || route==='/api/admin/session/logout') {
          const role=route==='/api/logout'?'user':'admin';
          const token=sessionToken(request,role);
          if(token)await q(env,'DELETE FROM sessions WHERE token_hash=?',await sha(token)).run();
          return json(200,{ok:true},{'Set-Cookie':cookie(role)});
        }
        const ip=request.headers.get('cf-connecting-ip')||'unavailable';
        await quota(env,'auth:ip:'+ip,30,600);
        const data=await payload(request);
        const admin=route.startsWith('/api/admin-auth/');
        const address=admin?ownerOf(env):email(data.email);
        if(admin && email(data.email)!==address) throw fail(401,'邮箱或密码不正确。');
        if(!admin && address===ownerOf(env)) throw fail(403,'请从独立管理入口登录。');
        if(env.REGISTRATION_TEST_EMAIL && (route==='/api/register-code'||route==='/api/register') && address!==email(env.REGISTRATION_TEST_EMAIL)) throw fail(403,'账户服务正在联调，暂未开放注册。');
        await quota(env,'auth:mail:'+await sha(address),15,600);
        if(route==='/api/register-code'){
          if(data.purpose!=='register') throw fail(400,'此账户请使用邮箱和密码登录。');
          if(!(await q(env,'SELECT id FROM users WHERE email=?',address).first())) return json(200,await issue(env,address,'register',deliver));
          return json(200,{expiresInSeconds:300,retryInSeconds:60});
        }
        if(!validPassword(data.password)) throw fail(400,'密码需为 12—128 位。');
        if(route==='/api/register') return await newAccount(env,address,data.password,data.code,'user','register');
        const user=await q(env,'SELECT * FROM users WHERE email=?',address).first();
        if(route==='/api/login'){
          if(!await verifyPassword(data.password,user?.password_hash,passwordSeed(env)) || user?.role!=='user') throw fail(401,'邮箱或密码不正确。');
          return await session(env,user);
        }
        if(data.mode!=='login' && data.mode!=='setup') throw fail(400,'请选择登录或首次设置密码。');
        if(data.mode==='setup' && user) throw fail(409,'管理员已经设置，请直接登录。');
        if(data.mode==='login' && (!await verifyPassword(data.password,user?.password_hash,passwordSeed(env)) || user?.role!=='admin')) throw fail(401,'邮箱或密码不正确。');
        const purpose=data.mode==='setup'?'admin-setup':'admin-login';
        if(route==='/api/admin-auth/begin') return json(200,await issue(env,address,purpose,deliver));
        if(data.mode==='setup')return await newAccount(env,address,data.password,data.code,'admin',purpose);
        const codeId=await verifiedCode(env,address,purpose,data.code);
        const result=await q(env,'DELETE FROM verification_codes WHERE id=? AND ready=1 AND expires_at>?',codeId,epoch()).run();
        if(result.meta.changes!==1)throw fail(400,'验证码已失效，请重新获取。');
        return await session(env,user);
      } catch (error) {
        return json(error.status||500,{error:error.status?error.message:'账户服务暂时不可用。',...(error.code&&error.status?{code:error.code}:{})});
      }
    },
    async queue(batch,env){ await billing.queue(batch,env); },
    async scheduled(event,env) {
      if(event.cron==='*/2 * * * *'){await billing.maintain(env);return;}
      const now=epoch();
      await env.DB.batch([
        q(env,'DELETE FROM sessions WHERE expires_at<=?',now),
        q(env,'DELETE FROM verification_codes WHERE expires_at<=?',now),
        q(env,'DELETE FROM rate_limits WHERE expires_at<=?',now)
      ]);
    }
  };
}
export default createWorker();
