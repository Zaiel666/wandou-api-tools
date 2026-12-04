import {imageMime,maxImageBytes,model,requestZayImage} from './member-upstream.mjs';
import {createMemberCredential} from './member-credential.mjs';

const day = 86400;
const lifetime = 7 * day;
const queuedTimeout = 300;
const runningTimeout = 360;
const chunkSize = 512 * 1024;
const capacity = 280 * 1024 * 1024;
const jobPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const balanceSql = '(SELECT COALESCE(SUM(credits),0) FROM member_wallet_entries WHERE user_id=?)';
const publicJob = (row,now) => ({
  id:row.id, price:row.price, status:row.status,
  created:row.created, finished:row.finished, imageAvailable:row.status==='succeeded'&&row.image_expires>now
});
const ownedJobSql = 'SELECT * FROM member_image_jobs WHERE user_id=? AND id=?';
const paidPlans = new Map([[990,200],[5900,1192],[19900,4020],[69900,14121],[99900,19980]]);
export const memberBillingWrites = new Set(['/api/admin/wallet/lookup','/api/admin/wallet/credit','/api/admin/wallet/settings',
  '/api/admin/wallet/provider-key','/api/admin/wallet/verify-key','/api/member/images']);

function creditsForPurchase(value,custom) {
  if (!Number.isSafeInteger(value)) return 0;
  if (!custom) return paidPlans.get(value) || 0;
  return value>=5900&&value<=99900&&value%100===0 ? value/5 : 0;
}

export function createMemberBilling({q,json,fail,epoch,requireMember,requireAdmin,payload,quota,checkAdminPassword,normalizeEmail,hashText,generateImage=requestZayImage}) {
  const credentials=createMemberCredential({q,fail,epoch,generateImage});
  const settings = env => q(env,`SELECT s.image_price,s.daily_limit,s.enabled,COALESCE(k.phase,'missing') AS keyPhase
    FROM member_wallet_settings s LEFT JOIN member_provider_key k ON k.id=1 WHERE s.id=1`).first();
  const balance = async (env,id) => (await q(env,'SELECT '+balanceSql+' AS credits',id).first()).credits;
  const ready = (env,row) => Boolean(credentials.transportReady(env)&&row?.keyPhase==='passed'&&row.enabled&&row.image_price>0&&row.daily_limit>0);

  async function appStatus(env,user) {
    const value=await settings(env);
    return {model,price:value.image_price,available:ready(env,value),balance:await balance(env,user.id)};
  }

  async function history(env,user) {
    const {results:ledger}=await q(env,"SELECT id,credits,paid_cents AS paidCents,created FROM member_wallet_entries WHERE user_id=? AND kind='credit' ORDER BY id DESC LIMIT 50",user.id).all();
    const {results:jobs}=await q(env,'SELECT * FROM member_image_jobs WHERE user_id=? ORDER BY created DESC LIMIT 25',user.id).all();
    return {paymentsAvailable:false,usageIntegrationAvailable:ready(env,await settings(env)),ledger,balance:await balance(env,user.id),jobs:jobs.map(row=>publicJob(row,epoch()))};
  }

  async function ownerRead(env,target) {
    return {account:{id:target.id,email:target.email,displayName:target.display_name,balance:await balance(env,target.id)}};
  }

  async function resolveTarget(env,value) {
    const target=await q(env,"SELECT id,email,display_name FROM users WHERE role='user' AND email=? AND email_verified_at>0",normalizeEmail(value)).first();
    if (!target) throw fail(404,'未找到已验证的普通账户。');
    return target;
  }

  async function adminWrite(env,request,route) {
    const administrator=await requireAdmin(env,request);
    await quota(env,'wallet-admin:'+administrator.id,20,600);
    const data=await payload(request);
    if(route==='/api/admin/wallet/lookup') return json(200,await ownerRead(env,await resolveTarget(env,data.email)));
    await checkAdminPassword(env,administrator,data.password);
    if(route==='/api/admin/wallet/provider-key'){
      await credentials.save(env,data.key);
      return json(200,{saved:true});
    }
    if(route==='/api/admin/wallet/verify-key'){
      await credentials.verify(env,data.confirmCharge);
      return json(202,{queued:true});
    }
    if(route==='/api/admin/wallet/settings') {
      if(typeof data.enabled!=='boolean'||!Number.isInteger(data.price)||data.price<1||data.price>10000||
        !Number.isInteger(data.dailyLimit)||data.dailyLimit<1||data.dailyLimit>10)throw fail(400,'请填写每张 1–10,000 算力和每日 1–10 张的额度。');
      if(data.enabled){
        if(!credentials.transportReady(env))throw fail(503,'生图服务尚未配置，暂不能开启。');
        await credentials.verifiedKey(env);
      }
      const update=await q(env,`UPDATE member_wallet_settings SET image_price=?,daily_limit=?,enabled=? WHERE id=1
        AND (?=0 OR EXISTS(SELECT id FROM member_provider_key WHERE id=1 AND phase='passed'))`,data.price,data.dailyLimit,Number(data.enabled),Number(data.enabled)).run();
      if(update.meta.changes!==1)throw fail(409,'密钥状态刚刚更新，请刷新后再试。');
      return json(200,{updated:true});
    }
    const target=await resolveTarget(env,data.email);
    if(data.accountId!==target.id)throw fail(409,'请先核对这次入账的账户。');
    const credits=creditsForPurchase(data.paidCents,data.custom===true);
    if(!credits)throw fail(400,'请选择有效的充值档位或自定义金额。');
    const reference=typeof data.reference==='string'?data.reference.trim().toLowerCase():'';
    if(!/^[a-z0-9][a-z0-9./:_-]{5,79}$/.test(reference))throw fail(400,'请填写 6–80 位的实际收款交易号。');
    const existing=await q(env,"SELECT id,user_id,credits,paid_cents FROM member_wallet_entries WHERE kind='credit' AND reference=?",reference).first();
    if(existing){
      if(existing.user_id!==target.id||existing.credits!==credits||existing.paid_cents!==data.paidCents)throw fail(409,'这笔交易号已用于其他入账。');
      return json(200,{...await ownerRead(env,target),entryId:existing.id,credits,duplicate:true});
    }
    if(!ready(env,await settings(env)))throw fail(503,'生图服务暂未开放；请在可以提供服务后再确认充值。');
    await credentials.verifiedKey(env);
    const entry=await q(env,`INSERT INTO member_wallet_entries(user_id,kind,reference,credits,paid_cents,administrator_id,created)
      SELECT ?,'credit',?,?,?,?,? WHERE EXISTS(SELECT id FROM member_wallet_settings WHERE id=1 AND enabled=1)
      ON CONFLICT(kind,reference) DO NOTHING RETURNING id`,target.id,reference,credits,data.paidCents,administrator.id,epoch()).first();
    if(!entry){
      const prior=await q(env,"SELECT id,user_id,credits,paid_cents FROM member_wallet_entries WHERE kind='credit' AND reference=?",reference).first();
      if(!prior)throw fail(503,'生图服务已暂停，请在恢复服务后再确认充值。');
      if(prior.user_id!==target.id||prior.credits!==credits||prior.paid_cents!==data.paidCents)throw fail(409,'这笔交易号已用于其他入账。');
      return json(200,{...await ownerRead(env,target),entryId:prior.id,credits,duplicate:true});
    }
    return json(201,{...await ownerRead(env,target),entryId:entry.id,credits,duplicate:false});
  }

  async function enqueue(env,id) {
    try { await env.IMAGE_QUEUE.send({id}); } catch { /* Scheduled recovery resubmits only unclaimed jobs. */ }
  }

  async function createJob(env,request) {
    const user=await requireMember(env,request);
    await quota(env,'member-image:'+user.id,20,600);
    const data=await payload(request);
    const now=epoch();
    const requestId=typeof data.requestId==='string'?data.requestId:'';
    const prompt=typeof data.prompt==='string'?data.prompt.trim():'';
    if(!jobPattern.test(requestId)||!prompt||prompt.length>1000)throw fail(400,'请填写 1–1000 字的生图提示词。');
    const promptHash=await hashText(prompt);
    const byRequest='SELECT * FROM member_image_jobs WHERE user_id=? AND request_id=?';
    let job=await q(env,byRequest,user.id,requestId).first();
    if(job){
      if(job.prompt_hash!==promptHash||job.price!==data.price)throw fail(409,'此请求编号已用于另一个任务。');
      if(job.status==='queued'&&now-job.created<queuedTimeout&&credentials.transportReady(env))await enqueue(env,job.id);
      return json(200,{job:publicJob(job,now),balance:await balance(env,user.id)});
    }
    const config=await settings(env);
    if(!ready(env,config))throw fail(503,'账户生图暂未开放。');
    if(data.price!==config.image_price)throw fail(409,'生图价格已更新，请刷新后重新确认。');
    // The INSERT and reserve trigger run as one statement, including the balance check.
    job=await q(env,`INSERT INTO member_image_jobs(id,user_id,request_id,prompt,prompt_hash,price,status,created)
      SELECT ?,?,?,?,?,?, 'queued',?
      WHERE ${balanceSql}>=?
        AND NOT EXISTS(SELECT id FROM member_image_jobs WHERE user_id=? AND status IN ('queued','running'))
        AND (SELECT COUNT(*) FROM member_image_jobs WHERE created>?) < ?
        AND EXISTS(SELECT id FROM member_wallet_settings WHERE id=1 AND enabled=1 AND image_price=? AND daily_limit=?)
      ON CONFLICT(user_id,request_id) DO NOTHING RETURNING *`,
    crypto.randomUUID(),user.id,requestId,prompt,promptHash,config.image_price,now,user.id,config.image_price,user.id,now-day,config.daily_limit,config.image_price,config.daily_limit).first();
    const created=Boolean(job);
    job ||= await q(env,byRequest,user.id,requestId).first();
    if(!job){
      if(await balance(env,user.id)<config.image_price)throw fail(409,'算力不足，请联系管理员充值。');
      if(await q(env,"SELECT id FROM member_image_jobs WHERE user_id=? AND status IN ('queued','running')",user.id).first())throw fail(409,'已有生图任务在运行，请等当前任务完成。');
      throw fail(429,'生图暂时不可用，可能已达到今天的生成上限。');
    }
    if(job.prompt_hash!==promptHash||job.price!==data.price)throw fail(409,'此请求编号已用于另一个任务。');
    if(job.status==='queued')await enqueue(env,job.id);
    return json(created?202:200,{job:publicJob(job,now),balance:await balance(env,user.id)});
  }

  async function getJob(env,request,route) {
    const user=await requireMember(env,request);
    const [,id,action]=route.match(/^\/api\/member\/images\/([a-f0-9-]+)(?:\/(file|download))?$/);
    if(!jobPattern.test(id))throw fail(404,'找不到该任务。');
    const job=await q(env,ownedJobSql,user.id,id).first();
    if(!job)throw fail(404,'找不到该任务。');
    const now=epoch();
    if(!action)return json(200,{job:publicJob(job,now),balance:await balance(env,user.id)});
    if(job.status!=='succeeded'||job.image_expires<=now)throw fail(404,'图片已到期或尚未生成。');
    const {results}=await q(env,'SELECT bytes FROM member_image_chunks WHERE job_id=? ORDER BY part',id).all();
    const parts=results.map(({bytes})=>bytes instanceof ArrayBuffer?new Uint8Array(bytes):Uint8Array.from(bytes));
    if(parts.reduce((size,part)=>size+part.length,0)!==job.image_bytes)throw fail(404,'图片已到期或暂不可用。');
    const ext={ 'image/png':'png','image/jpeg':'jpg','image/webp':'webp' }[job.image_type];
    if(!ext)throw fail(404,'图片格式暂不可用。');
    return new Response(new Blob(parts),{headers:{
      'Content-Type':job.image_type,'Content-Length':String(job.image_bytes),
      'Content-Disposition':`${action==='download'?'attachment':'inline'}; filename="wandou-${id}.${ext}"`,
      'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'
    }});
  }

  async function failJob(env,id) {
    await q(env,"UPDATE member_image_jobs SET status='failed',prompt='',finished=? WHERE id=? AND status='running'",epoch(),id).run();
  }

  async function consumeJob(env,id) {
    const now=epoch();
    // Queue delivery can repeat. A claimed job never resubmits an upstream request.
    const job=await q(env,"UPDATE member_image_jobs SET status='running',started=? WHERE id=? AND status='queued' AND created>? RETURNING *",now,id,now-queuedTimeout).first();
    if(!job)return;
    try {
      if(!ready(env,await settings(env)))throw new Error('Generation disabled');
      const bytes=await generateImage(await credentials.verifiedKey(env),job.prompt);
      if(!(bytes instanceof Uint8Array)||bytes.length>maxImageBytes)throw new Error('Invalid result');
      const mime=imageMime(bytes);
      const done=epoch();
      const writeImage=q(env,`UPDATE member_image_jobs SET status='succeeded',prompt='',finished=?,image_type=?,image_bytes=?,image_expires=?
        WHERE id=? AND status='running' AND started=?
          AND (SELECT COALESCE(SUM(image_bytes),0) FROM member_image_jobs WHERE image_expires>?) <= ?`,
      done,mime,bytes.length,done+lifetime,id,now,done,capacity-bytes.length);
      const writes=[writeImage];
      for(let offset=0;offset<bytes.length;offset+=chunkSize){
        const part=bytes.slice(offset,offset+chunkSize);
        writes.push(q(env,"INSERT INTO member_image_chunks(job_id,part,bytes) SELECT ?,?,? WHERE EXISTS (SELECT id FROM member_image_jobs WHERE id=? AND status='succeeded' AND started=?)",id,offset/chunkSize,part.buffer,id,now));
      }
      const [saved]=await env.DB.batch(writes);
      if(saved.meta.changes!==1)throw new Error('Job no longer active or storage is full');
    } catch {
      await failJob(env,id);
    }
  }

  async function maintain(env) {
    await credentials.maintainedProbe(env);
    const now=epoch();
    await env.DB.batch([
      q(env,"UPDATE member_image_jobs SET status='failed',prompt='',finished=? WHERE status='queued' AND created<=?",now,now-queuedTimeout),
      q(env,"UPDATE member_image_jobs SET status='failed',prompt='',finished=? WHERE status='running' AND started<=?",now,now-runningTimeout),
      q(env,'DELETE FROM member_image_chunks WHERE job_id IN (SELECT id FROM member_image_jobs WHERE image_expires<=? ORDER BY image_expires,id LIMIT 25)',now),
      q(env,'UPDATE member_image_jobs SET image_expires=NULL WHERE id IN (SELECT id FROM member_image_jobs WHERE image_expires<=? ORDER BY image_expires,id LIMIT 25)',now)
    ]);
    if(!ready(env,await settings(env)))return;
    const {results}=await q(env,"SELECT id FROM member_image_jobs WHERE status='queued' AND created>? LIMIT 10",now-queuedTimeout).all();
    for(const {id} of results) await enqueue(env,id);
  }

  return {
    async get(env,request,route) {
      if(route==='/api/history')return json(200,await history(env,await requireMember(env,request)));
      if(route==='/api/member/wallet')return json(200,await appStatus(env,await requireMember(env,request)));
      if(/^\/api\/member\/images\/[a-f0-9-]+(?:\/(?:file|download))?$/.test(route))return await getJob(env,request,route);
      if(route==='/api/admin/wallet'){
        await requireAdmin(env,request);
        const value=await settings(env);
        return json(200,{model,price:value.image_price,dailyLimit:value.daily_limit,enabled:!!value.enabled,
          available:ready(env,value),transportReady:credentials.transportReady(env),keyStorageReady:credentials.storageReady(env),keyPhase:value.keyPhase});
      }
    },
    async post(env,request,route) {
      if(route==='/api/member/images')return await createJob(env,request);
      return await adminWrite(env,request,route);
    },
    async queue(batch,env) {
      for (const message of batch.messages) {
        if(typeof message.body?.id!=='string'||!jobPattern.test(message.body.id)){message.ack();continue;}
        try {
          if(message.body.kind==='verify-key')await credentials.consumeProbe(env,message.body.id);
          else if(message.body.kind===undefined)await consumeJob(env,message.body.id);
          message.ack();
        }
        catch { message.retry({delaySeconds:20}); }
      }
    },
    maintain
  };
}
