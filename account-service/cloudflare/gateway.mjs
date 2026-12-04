const encode=new TextEncoder();
const denied=()=>Object.assign(new Error('访问入口验证失败'),{status:403});

// Only the configured server-side gateway may supply the public origin and client IP.
export async function restoreGatewayRequest(request,env) {
  const supplied=request.headers.get('x-hub-gateway-key');
  if(!supplied)return request;
  if(!env.GATEWAY_SECRET||env.GATEWAY_SECRET.length<32||supplied.length>256)throw denied();
  const [actual,expected]=await Promise.all([supplied,env.GATEWAY_SECRET].map(value=>crypto.subtle.digest('SHA-256',encode.encode(value))));
  const a=new Uint8Array(actual),b=new Uint8Array(expected);let mismatch=0;
  for(let i=0;i<a.length;i++)mismatch|=a[i]^b[i];
  if(mismatch)throw denied();
  const origin=new URL(env.GATEWAY_ORIGIN);
  if(origin.protocol!=='https:'||origin.origin!==env.GATEWAY_ORIGIN)throw denied();
  const url=new URL(request.url);url.protocol=origin.protocol;url.host=origin.host;
  const ip=request.headers.get('x-hub-client-ip');
  if(!ip||ip.length>64||!/^[a-fA-F0-9:.]+$/.test(ip))throw denied();
  const headers=new Headers(request.headers);
  headers.set('cf-connecting-ip',ip);
  headers.delete('x-hub-gateway-key');headers.delete('x-hub-client-ip');
  return new Request(url,new Request(request,{headers}));
}
