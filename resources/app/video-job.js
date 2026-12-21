// Video endpoints can echo reference images even for a failed job.
// Only query the original job. The reader never has a POST body or a way to resubmit.
(function (root) {
  'use strict';
  function wait(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(new DOMException('请求已取消', 'AbortError'));
      function finish() {
        signal?.removeEventListener('abort', cancel);
        resolve();
      }
      const timer = setTimeout(finish, ms);
      function cancel() {
        clearTimeout(timer);
        reject(new DOMException('请求已取消', 'AbortError'));
      }
      signal?.addEventListener('abort', cancel, {once:true});
    });
  }
  function usable(value) {
    if (typeof value !== 'string') return '';
    const s=value.trim();
    if (/^data:video\/(?:mp4|webm|quicktime);base64,[a-z0-9+/]+=*$/i.test(s)) return s;
    if (!/^https?:\/\/[^\s<>]+$/i.test(s)) return '';
    try {
      const u=new URL(s);
      if (u.username || u.password || /\.(?:png|webp|jpe?g|gif|bmp|avif|svg|html?)$/i.test(u.pathname)) return '';
      return s;
    } catch {return ''}
  }
  function inspect(reply) {
    let id='',video='',pending=false;
    function visit(value,depth) {
      if (!value || depth>7) return;
      if (typeof value==='string') { video ||= usable(value); return; }
      if (Array.isArray(value)) {visit(value[0],depth+1);return}
      if (typeof value!=='object') return;
      const status=String(value.status||value.state||'').toLowerCase().trim();
      if (value.error || /^(?:failed|fail|failure|error|expired|canceled|cancelled|rejected)$/.test(status)) {
        throw new Error(status==='expired'?'视频任务已过期，未重新提交。':'视频生成失败，请在原服务商查看任务记录。未重新提交。');
      }
      if (/^(?:pending|processing|running|queued|submitted|in_progress|generating|waiting|created)$/.test(status)) pending=true;
      const job=value.task_id||value.request_id||(/^(task_|video_|vid_)/.test(value.id)?value.id:'');
      if (job && /^[A-Za-z0-9_-][\w.:-]{0,255}$/.test(String(job))) id ||= String(job);
      video ||= usable(value.video_url)||usable(value.result_url);
      for(const key of ['video','videos','output','result','data','choices','message','content']) {
        visit(value[key],depth+1);
      }
      video ||= usable(value.url);
    }
    visit(reply,0);
    return {id,url:pending?'':video};
  }
  function problem(code) {
    return new Error('视频查询中断'+(code?'（HTTP '+code+'）':'')+'。请到原服务商确认任务进度，未重新提交。');
  }
  async function retrieve(url,headers,signal,read) {
    const end=Date.now()+30*60*1000;
    let failures=0;
    while(Date.now()<end) {
      signal?.throwIfAborted();
      const single=AbortSignal.timeout(25000);
      const combined=signal?AbortSignal.any([signal,single]):single;
      let response,raw;
      try {
        response=await read(url,{method:'GET',headers,signal:combined});
        raw=await response.text();
      } catch {
        signal?.throwIfAborted();
        if (++failures>3) throw problem();
        await wait(1000*2**(failures-1),signal);
        continue;
      }
      signal?.throwIfAborted();
      if (!response.ok) {
        if (![408,429,500,502,503,504].includes(response.status) || ++failures>3) throw problem(response.status);
        const delay=Number(response.headers?.get?.('Retry-After'))||0;
        if(delay>60) throw problem(response.status);
        await wait(Math.max(delay*1000,1000*2**(failures-1)),signal);
        continue;
      }
      let result;
      try { result=JSON.parse(raw) } catch {throw problem()}
      const video=inspect(result);
      if (video.url) return video.url;
      failures=0;
      await wait(5000,signal);
    }
    throw new Error('视频等待已超过 30 分钟。请去原服务商核对，未重新提交。');
  }
  async function resolve(data,endpoint,headers,signal,read) {
    const {id,url}=inspect(data);
    if(url) return url;
    if(!id) throw new Error('没有收到有效视频或任务编号。请核对原任务，未重新提交。');
    return retrieve(endpoint(id),headers,signal,read);
  }
  root.WandouVideoJob=Object.freeze({resolve,usable,wait});
})(globalThis);
