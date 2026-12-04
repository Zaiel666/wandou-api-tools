const encoder=new TextEncoder();
const mailboxPattern=/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const qqMailbox=value=>typeof value==='string'&&mailboxPattern.test(value)&&/@(?:qq|foxmail)\.com$/i.test(value);
export const qqMailReady=env=>qqMailbox(env.QQ_MAIL_USER)&&typeof env.QQ_MAIL_AUTH_CODE==='string'&&/^[A-Za-z0-9]{12,128}$/.test(env.QQ_MAIL_AUTH_CODE);
const base64=value=>{const bytes=encoder.encode(value);let binary='';for(const byte of bytes)binary+=String.fromCharCode(byte);return btoa(binary);};
// Fold RFC 2047 encoded words without splitting a UTF-8 character.
function header(value) {
  if(typeof value!=='string'||/[\r\n]/.test(value)||value.length>240)throw new Error('邮件标题或名称格式不正确');
  const words=[];let chunk='';
  for(const char of value){if(encoder.encode(chunk+char).length>42){words.push(chunk);chunk='';}chunk+=char;}
  if(chunk)words.push(chunk);
  return words.map(word=>`=?UTF-8?B?${base64(word)}?=`).join('\r\n ');
}

// connect is Cloudflare's TLS socket factory in production; tests inject a local fake.
export async function sendQQMail(env,{to,subject,text,key,html,attachments=[]},connect,{timeoutMs=15000}={}) {
  if(!qqMailReady(env))throw new Error('QQ 邮箱发信尚未配置');
  if(typeof to!=='string'||to.length>254||!mailboxPattern.test(to))throw new Error('收件邮箱格式不正确');
  if(typeof text!=='string'||text.length>200000)throw new Error('邮件内容过长或格式不正确');
  const name=header(env.SITE_NAME||'豌豆同伴'),encodedSubject=header(subject);
  const digest=await crypto.subtle.digest('SHA-256',encoder.encode(String(key||crypto.randomUUID())));
  const messageId=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')+'@'+env.QQ_MAIL_USER.split('@')[1];
  const message=[`From: ${name} <${env.QQ_MAIL_USER}>`,`To: <${to}>`,`Subject: ${encodedSubject}`,`Date: ${new Date().toUTCString()}`,`Message-ID: <${messageId}>`,'MIME-Version: 1.0',mimeBody({text,html,attachments})].join('\r\n');
  let socket,reader,writer,timer,buffer='';const decoder=new TextDecoder();
  const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('QQ 邮箱连接超时，发送结果需在邮箱中核实')),timeoutMs);});
  async function reply(expected) {
    let size=0,code=null;
    for(;;){
      let end=buffer.indexOf('\r\n');
      while(end<0){const part=await reader.read();if(part.done)throw new Error('QQ 邮箱连接已断开，发送结果待核实');buffer+=decoder.decode(part.value,{stream:true});if(buffer.length>16384)throw new Error('邮件服务器响应异常');end=buffer.indexOf('\r\n');}
      const line=buffer.slice(0,end);buffer=buffer.slice(end+2);size+=line.length;
      const match=line.match(/^(\d{3})([- ])(.*)$/);
      if(!match||size>32768||(code!==null&&code!==Number(match[1])))throw new Error('邮件服务器响应异常');
      code=Number(match[1]);
      if(match[2]===' '){if(!expected.includes(code))throw new Error(`QQ 邮箱未接受本次操作（${code}），请检查授权或发信限制`);return;}
    }
  }
  async function write(value){await writer.write(encoder.encode(value+'\r\n'));}
  async function exchange(){
    // Fixed destination and implicit TLS: credentials are never sent over cleartext SMTP.
    socket=connect({hostname:'smtp.qq.com',port:465},{secureTransport:'on'});
    socket.closed?.catch(()=>{});
    reader=socket.readable.getReader();writer=socket.writable.getWriter();
    reader.closed.catch(()=>{});writer.closed.catch(()=>{});
    if(socket.opened)await socket.opened;
    await reply([220]);await write('EHLO companion-hub.local');await reply([250]);
    await write('AUTH LOGIN');await reply([334]);
    await write(base64(env.QQ_MAIL_USER));await reply([334]);
    await write(base64(env.QQ_MAIL_AUTH_CODE));await reply([235]);
    await write(`MAIL FROM:<${env.QQ_MAIL_USER}>`);await reply([250]);
    await write(`RCPT TO:<${to}>`);await reply([250,251]);
    await write('DATA');await reply([354]);await write(message+'\r\n.');await reply([250]);
    // The server's final 250 means accepted, even if closing the connection fails.
    return 'smtp:'+messageId;
  }
  try{return await Promise.race([exchange(),timeout]);}
  finally{clearTimeout(timer);if(reader)void reader.cancel().catch(()=>{});if(writer)void writer.abort().catch(()=>{});if(socket)void socket.close().catch(()=>{});}
}

export function mimeBody({text,html,attachments=[]}){
  const fold=value=>(value.match(/.{1,76}/g)||[]).join('\r\n');
  const part=(type,value)=>`Content-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${fold(base64(value))}`;
  if(!html&&!attachments.length)return part('text/plain',text);
  if(typeof html!=='string'||html.length>300000||attachments.length>10)throw new Error('图片邮件内容过大');
  const alternative='alt_'+crypto.randomUUID(),related='rel_'+crypto.randomUUID();
  let body=`Content-Type: multipart/alternative; boundary="${alternative}"\r\n\r\n--${alternative}\r\n${part('text/plain',text)}\r\n--${alternative}\r\n${part('text/html',html)}\r\n--${alternative}--`;
  if(!attachments.length)return body;
  let size=0;const parts=[];
  for(const a of attachments){
    if(!/^image-[a-f0-9-]{36}$/.test(a.cid)||!['image/png','image/jpeg','image/webp'].includes(a.mime)||typeof a.data!=='string'||!/^[A-Za-z0-9+/]*={0,2}$/.test(a.data))throw new Error('邮件图片格式不正确');
    size+=a.data.length;if(size>4000000)throw new Error('图片邮件内容过大');
    const extension=a.mime.split('/')[1];parts.push(`Content-Type: ${a.mime}\r\nContent-Transfer-Encoding: base64\r\nContent-ID: <${a.cid}>\r\nContent-Disposition: inline; filename="${a.cid}.${extension}"\r\n\r\n${fold(a.data)}`);
  }
  return `Content-Type: multipart/related; boundary="${related}"\r\n\r\n--${related}\r\n${body}\r\n${parts.map(p=>`--${related}\r\n${p}\r\n`).join('')}--${related}--`;
}
