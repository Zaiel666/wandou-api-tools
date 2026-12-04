import {imageMime} from './member-upstream.mjs';

const encoder=new TextEncoder();
const decoder=new TextDecoder();
const probePrompt='A single green pea on a plain white background, simple centered illustration.';
const probeTimeout=300;
const runningTimeout=360;
const encode=bytes=>btoa(String.fromCharCode(...bytes));
const decode=value=>Uint8Array.from(atob(value),character=>character.charCodeAt(0));
const bindingReady=env=>typeof env.MEMBER_WALLET_WRAP_KEY==='string' && /^[a-f0-9]{64}$/i.test(env.MEMBER_WALLET_WRAP_KEY);
const associatedData=(env,revision)=>encoder.encode(JSON.stringify(['wandou-ai:zay-key:v1',env.PUBLIC_ORIGIN,env.OWNER_EMAIL.toLowerCase(),revision]));

async function importKey(env) {
  if(!bindingReady(env))throw new Error('Credential store unavailable');
  const bytes=Uint8Array.from(env.MEMBER_WALLET_WRAP_KEY.match(/../g),hex=>parseInt(hex,16));
  return crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']);
}

async function seal(env,value,revision) {
  const nonce=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:associatedData(env,revision)},await importKey(env),encoder.encode(value));
  return {ciphertext:encode(new Uint8Array(encrypted)),iv:encode(nonce)};
}

async function unseal(env,row) {
  const opened=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(row.iv),additionalData:associatedData(env,row.revision)},await importKey(env),decode(row.ciphertext));
  return decoder.decode(opened);
}

export function createMemberCredential({q,fail,epoch,generateImage}) {
  const transportReady=env=>env.MEMBER_WALLET_ENABLED==='1' && typeof env.IMAGE_QUEUE?.send==='function' && bindingReady(env);

  async function save(env,submitted) {
    if(!bindingReady(env))throw fail(503,'服务器的密钥存储尚未就绪。');
    const value=typeof submitted==='string'?submitted.trim():'';
    if(!/^[!-~]{12,512}$/.test(value))throw fail(400,'请填写有效的 ZayAPI 密钥。');
    const revision=crypto.randomUUID();
    const sealed=await seal(env,value,revision);
    const [inserted]=await env.DB.batch([
      q(env,`INSERT INTO member_provider_key(id,revision,ciphertext,iv,updated,phase)
        SELECT 1,?,?,?,?,'idle'
        WHERE NOT EXISTS(SELECT id FROM member_image_jobs WHERE status IN ('queued','running'))
          AND NOT EXISTS(SELECT id FROM member_provider_key WHERE phase IN ('queued','running'))
        ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,ciphertext=excluded.ciphertext,iv=excluded.iv,
          updated=excluded.updated,phase='idle',probe_id=NULL,probe_queued=NULL,probe_started=NULL`,
      revision,sealed.ciphertext,sealed.iv,epoch()),
      q(env,'UPDATE member_wallet_settings SET enabled=0 WHERE id=1 AND EXISTS(SELECT id FROM member_provider_key WHERE revision=?)',revision)
    ]);
    if(inserted.meta.changes!==1)throw fail(409,'还有生图或验证任务在运行，请等任务结束后再更新密钥。');
  }

  async function send(env,id) {
    try { await env.IMAGE_QUEUE.send({kind:'verify-key',id}); } catch { /* The scheduled pass can deliver the unclaimed probe. */ }
  }

  async function verify(env,confirmed) {
    if(confirmed!==true)throw fail(400,'请先确认本次验证会向渠道实际提交 1 次生图。');
    if(!transportReady(env))throw fail(503,'生图队列尚未就绪。');
    const now=epoch();
    const id=crypto.randomUUID();
    const claimed=await q(env,`UPDATE member_provider_key SET phase='queued',probe_id=?,probe_queued=?,probe_started=NULL
      WHERE id=1 AND (phase='idle' OR (phase='failed' AND probe_queued<=?)) RETURNING probe_id`,id,now,now-60).first();
    if(!claimed)throw fail(409,'请先填写密钥，或等待已提交的验证结束。失败后可稍后重试。');
    await send(env,id);
  }

  async function consumeProbe(env,id) {
    const now=epoch();
    const row=await q(env,`UPDATE member_provider_key SET phase='running',probe_started=?
      WHERE id=1 AND phase='queued' AND probe_id=? AND probe_queued>? RETURNING revision,ciphertext,iv`,now,id,now-probeTimeout).first();
    if(!row)return;
    let phase='failed';
    try {
      if(!transportReady(env))throw new Error('Generation paused');
      imageMime(await generateImage(await unseal(env,row),probePrompt));
      phase='passed';
    } catch { /* The operator receives status only. Provider responses and credentials are private. */ }
    await q(env,"UPDATE member_provider_key SET phase=? WHERE phase='running' AND probe_id=?",phase,id).run();
  }

  async function maintainedProbe(env) {
    const now=epoch();
    await q(env,"UPDATE member_provider_key SET phase='failed' WHERE (phase='queued' AND probe_queued<=?) OR (phase='running' AND probe_started<=?)",
      now-probeTimeout,now-runningTimeout).run();
    if(!transportReady(env))return;
    const row=await q(env,"SELECT probe_id FROM member_provider_key WHERE phase='queued' AND probe_queued>?",now-probeTimeout).first();
    if(row)await send(env,row.probe_id);
  }

  async function verifiedKey(env) {
    const row=await q(env,"SELECT revision,ciphertext,iv FROM member_provider_key WHERE id=1 AND phase='passed'").first();
    if(!row)throw fail(503,'生图密钥还没有通过验证。');
    try { return await unseal(env,row); }
    catch { throw fail(503,'当前生图密钥无法使用，请重新填写并验证。'); }
  }

  return {save,verify,transportReady,storageReady:bindingReady,verifiedKey,consumeProbe,maintainedProbe};
}
