const error=(message,status)=>new Response(JSON.stringify({error:message}),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});

export async function forward(request,env,clientIp,send=fetch) {
  if(!env.GATEWAY_SECRET||env.GATEWAY_SECRET.length<32)return error('访问入口正在配置，请稍后再试',503);
  let publicOrigin, upstream;
  try {
    const origins=[env.PUBLIC_SITE_URL,env.ACCOUNTS_WORKER_ORIGIN];
    [publicOrigin,upstream]=origins.map(origin=>{
      const parsed=new URL(origin);
      if(parsed.protocol!=='https:'||parsed.origin!==origin)throw new Error();
      return parsed.origin;
    });
    if(publicOrigin===upstream)throw new Error();
  }catch{return error('访问入口正在配置，请稍后再试',503);}
  const incoming=new URL(request.url);
  if(incoming.origin!==publicOrigin)return error('请从正式网址访问',403);
  if(!['GET','HEAD','POST','PUT','DELETE','PATCH','OPTIONS'].includes(request.method))return error('不支持此操作',405);
  if(!['GET','HEAD'].includes(request.method)&&(request.headers.get('origin')!==incoming.origin||request.headers.get('sec-fetch-site')==='cross-site'))return error('请从本站页面操作',403);
  if(typeof clientIp!=='string'||clientIp.length>64||!/^[a-fA-F0-9:.]+$/.test(clientIp))return error('无法确认访问连接，请稍后再试',503);
  const url=new URL(incoming);url.protocol='https:';url.host=new URL(upstream).host;
  const headers=new Headers();
  for(const name of ['accept','accept-language','content-type','cookie','origin','sec-fetch-site','x-wandou-client','user-agent','range']) {
    const value=request.headers.get(name);if(value!==null)headers.set(name,value);
  }
  // Netlify's trusted context.ip is used, never a visitor-supplied forwarding header.
  headers.set('x-hub-gateway-key',env.GATEWAY_SECRET);headers.set('x-hub-client-ip',clientIp);
  headers.set('accept-encoding','identity');
  const options={method:request.method,headers,redirect:'manual',signal:AbortSignal.timeout(55000)};
  if(!['GET','HEAD'].includes(request.method)){options.body=request.body;options.duplex='half';}
  try {
    const result=await send(url,options);
    const outgoing=new Headers(result.headers);outgoing.set('Cache-Control','no-store');
    outgoing.set('Netlify-CDN-Cache-Control','no-store');
    // Node fetch decodes upstream compression; stale length/encoding would corrupt the browser response.
    for(const name of ['content-encoding','content-length','transfer-encoding','connection'])outgoing.delete(name);
    outgoing.delete('x-hub-gateway-key');outgoing.delete('x-hub-client-ip');
    const location=outgoing.get('location');
    if(location){const target=new URL(location,upstream);if(target.origin===upstream)outgoing.set('location',publicOrigin+target.pathname+target.search+target.hash);}
    return new Response(result.body,{status:result.status,headers:outgoing});
  }catch{return error('小站连接暂时中断，请稍后重试',502);}
}
