// Share the failure vocabulary across the two canvas generations. Never echo
// provider bodies, exception URLs or request credentials in these diagnostics.
globalThis.WandouImageNetwork = (() => {
  'use strict';
  const networkErrors = [
    [/ERR_(?:PROXY|TUNNEL|SOCKS)|proxy (?:connect|error|failed)|HTTP\s+407\b/i,'代理连接失败，请检查当前网络允许使用的代理设置。'],
    [/ERR_NAME_NOT_RESOLVED|DNS_PROBE|EAI_AGAIN|ENOTFOUND|getaddrinfo/i,'接口域名解析失败，请检查网络和服务地址。'],
    [/ERR_(?:CERT|SSL|TLS)|CERT_[A-Z_]+|certificate|TLS handshake/i,'安全连接或证书校验失败，请检查电脑时间和网络证书。'],
    [/ERR_INTERNET_DISCONNECTED|ENETUNREACH|EHOSTUNREACH|offline/i,'网络不可用，请先恢复网络连接。'],
    [/ECONNRESET|EPIPE|ERR_CONNECTION_(?:RESET|CLOSED|ABORTED)|ERR_NETWORK_CHANGED|socket hang up/i,'网络连接中断，请检查网络是否稳定。'],
    [/ECONNREFUSED|ERR_CONNECTION_REFUSED/i,'接口连接被拒绝，请核对服务地址和网络限制。'],
    [/ETIMEDOUT|TIMED_OUT|TIMEOUT|timed out|请求超时/i,'等待接口响应超时。'],
    [/未能确认接口直连/,'未能确认本机直连，未发送本次请求。请检查本地网络。'],
    [/Failed to fetch|NetworkError|fetch failed|ERR_FAILED|ERR_BLOCKED_BY_CLIENT|网络请求被浏览器拦截/i,'暂时无法连接接口，请检查网络和服务地址。']
  ];
  function transport(error) {
    const raw = String(error?.message || error || '');
    return networkErrors.find(([pattern])=>pattern.test(raw))?.[1] || '';
  }
  const accessRestriction = '渠道或网关限制了访问（HTTP 451），请向渠道核对服务可用范围。';
  function connectionCode(raw) {
    return String(raw).match(/\b(?:ERR_CONNECTION_(?:CLOSED|RESET|ABORTED)|ERR_NETWORK_CHANGED|ERR_TIMED_OUT|ECONNRESET|ETIMEDOUT|EPIPE)\b/i)?.[0]?.toUpperCase();
  }
  // Chromium sometimes reports only a TypeError before response headers arrive.
  // These hints are for result downloads only, never for model submissions.
  function downloadFailure(error) {
    const raw = String(error?.message || error || '');
    if (/\bHTTP\s+451\b/i.test(raw)) return {message:accessRestriction};
    const networkCode = connectionCode(raw);
    const retryMedia = Boolean(networkCode) || /^(?:Failed to fetch|NetworkError when attempting to fetch resource\.?|fetch failed)$/i.test(raw)
      || /socket hang up/i.test(raw);
    const message = retryMedia ? '图片下载连接中断，请检查网络后重试。' : transport(error);
    return {message, retryMedia, networkCode};
  }
  function describe(error) {
    const raw = String(error?.message || error || '');
    const status = raw.match(/\bHTTP\s+([45]\d\d)\b/i)?.[1];
    if (!status) {
      if (/返回不是可识别结果|返回内容不是可识别结果|图片任务查询返回不是 JSON/.test(raw))
        return '接口返回的内容无法识别，请核对接口地址和网络登录状态。';
      if (/^接口返回错误：/.test(raw) && /https?:\/\/|Bearer |sk-|token=|data:|[{}<>]/i.test(raw))
        return '接口返回错误，请在原渠道核对任务详情。';
      return transport(error);
    }
    const prefix = /图片任务查询失败/.test(raw) ? '图片任务查询失败，' :
      /图片结果下载失败/.test(raw) ? '图片结果下载失败，' : '';
    if (status==='407') return prefix+networkErrors[0][1];
    if (status==='401') return prefix+'API 密钥无效或已过期，请检查当前渠道的密钥。';
    if (status==='403') return prefix+'接口拒绝访问，请检查当前密钥的模型权限及渠道限制。';
    if (status==='429') return prefix+'服务商已限流（HTTP 429），请减少并发请求。';
    if (status==='451') return prefix+accessRestriction;
    if (status==='408'||status==='504') return prefix+'接口响应超时（HTTP '+status+'）。';
    if (status.startsWith('5')) return prefix+'接口或网关返回 HTTP '+status+'，暂时无法确认服务端处理结果。';
    return prefix+'接口拒绝了请求（HTTP '+status+'），请核实模型和参数。';
  }
  function technical(trace,error,startedAt) {
    const code = String(error?.message || error || '').match(/\bHTTP\s+(\d{3})\b/i)?.[1];
    const fields = [trace.stage || (trace.dispatched ? '等待响应' : '准备请求'),
      trace.channel || '绘图渠道', Math.max(0, Date.now()-startedAt)+' ms'];
    if (code) fields.push('HTTP '+code);
    else {
      const networkCode = connectionCode(error?.networkCode || error?.message || error);
      if (networkCode) fields.push(networkCode);
    }
    if (trace.requestId) fields.push('本地编号 '+trace.requestId);
    return fields.join(' · ');
  }
  function prepare(trace,profile) {
    if (!trace) return;
    trace.channel=profile.provider==='openai'?'官方绘图':profile.id==='channel2'?'渠道二':'渠道一';
    trace.requestId=globalThis.crypto?.randomUUID?.()?.slice(0,8);
  }
  return Object.freeze({describe,transport,prepare,technical,downloadFailure});
})();
