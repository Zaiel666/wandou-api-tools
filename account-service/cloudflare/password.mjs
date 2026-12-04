const enc=new TextEncoder();
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
const unhex=value=>Uint8Array.from(value.match(/../g),s=>parseInt(s,16));
export const validPassword=value=>typeof value==='string'&&value.length>=12&&value.length<=128;
async function derive(password,salt,pepper){
  const key=await crypto.subtle.importKey('raw',enc.encode(pepper),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const material=await crypto.subtle.sign('HMAC',key,enc.encode(password));
  const base=await crypto.subtle.importKey('raw',material,'PBKDF2',false,['deriveBits']);
  // Workers WebCrypto supports up to 100,000 PBKDF2 iterations per call.
  return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:unhex(salt),iterations:100000,hash:'SHA-256'},base,256));
}
export async function hashPassword(password,pepper){
  if(!validPassword(password))throw new Error('密码需要 12–128 个字符');
  const salt=hex(crypto.getRandomValues(new Uint8Array(16)));
  return `pbkdf2-sha256-hmac-v1$${salt}$${await derive(password,salt,pepper)}`;
}
export async function verifyPassword(password,stored,pepper){
  if(!validPassword(password))return false;
  const match=typeof stored==='string'&&stored.match(/^pbkdf2-sha256-hmac-v1\$([a-f0-9]{32})\$([a-f0-9]{64})$/);
  const actual=await derive(password,match?match[1]:'0'.repeat(32),pepper);
  const expected=match?match[2]:'0'.repeat(64);
  let difference=0;for(let i=0;i<actual.length;i++)difference|=actual.charCodeAt(i)^expected.charCodeAt(i);
  return !!match&&difference===0;
}
