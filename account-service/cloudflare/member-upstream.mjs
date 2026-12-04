export const model = 'gemini-nano-banana-2.1';
export const maxImageBytes = 4 * 1024 * 1024;
const upstream = 'https://www.zayapi.top/v1/images/generations';
const maxResponseBytes = Math.ceil(maxImageBytes * 4 / 3) + 16 * 1024;

async function responseText(response) {
  if (!response.body) throw new Error('Missing provider response');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  const parts = [];
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxResponseBytes) {
        await reader.cancel();
        throw new Error('Provider response exceeds limit');
      }
      parts.push(decoder.decode(value,{stream:true}));
    }
    return parts.join('') + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

export function imageMime(bytes) {
  const header = Uint8Array.from([137,80,78,71,13,10,26,10]);
  if (bytes.length < 16 || bytes.length > maxImageBytes) throw new Error('Invalid image size');
  if (header.every((value,index)=>bytes[index]===value)) return 'image/png';
  if (bytes[0]===255 && bytes[1]===216 && bytes[2]===255) return 'image/jpeg';
  if (String.fromCharCode(...bytes.subarray(0,4))==='RIFF' && String.fromCharCode(...bytes.subarray(8,12))==='WEBP') return 'image/webp';
  throw new Error('Invalid image format');
}

export async function requestZayImage(key,prompt) {
  const response = await fetch(upstream,{
    method:'POST',
    redirect:'manual',
    signal:AbortSignal.timeout(180_000),
    headers:{'Authorization':'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify({model,prompt,size:'1024x1024',n:1,response_format:'b64_json'})
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('Provider returned '+response.status);
  }
  const result=JSON.parse(await responseText(response));
  const base64=result?.data?.[0]?.b64_json;
  if(typeof base64!=='string'||base64.length>maxResponseBytes)throw new Error('Missing image bytes');
  return Uint8Array.from(atob(base64),unit=>unit.charCodeAt(0));
}
