// Deferred, user-initiated diagnostic. Only query the public model-list route
// via the desktop bridge. No model invocation, credential lookup or web fallback.
(() => {
  'use strict';
  const button = document.getElementById('v3-connect');
  const result = document.getElementById('v3-network-result');
  if (!button || !result) return;
  const label = button.textContent;
  result.setAttribute('role', 'status');
  let current = null, sequence = 0;

  function describe(status) {
    if (!Number.isInteger(status) || status < 100 || status > 599) return '未收到有效的接口状态，请稍后再试。';
    const code = '（HTTP ' + status + '）。';
    if (status === 401 || status === 403)
      return '接口有响应' + code + '本次未携带密钥，未验证密钥或生成权限。';
    if (status >= 200 && status < 300)
      return '模型列表地址有响应' + code + '未验证密钥，也未测试生图或视频。';
    if (status >= 300 && status < 400) return '地址发生重定向' + code + '已停止检查，未转发请求。';
    if (status === 407) return '代理要求身份验证' + code + '请检查代理配置。';
    if (status === 429) return '服务限流' + code + '请稍后再试。';
    if (status === 451) return '服务或网关限制了访问' + code + '请联系渠道核实，切换代理无法保证解决。';
    if (status >= 500) return '服务或网关返回错误' + code + '请稍后重试。';
    return '请求未获正常响应' + code + '未验证密钥或模型权限。';
  }

  function describeError(error) {
    const raw = String(error?.message || error || '');
    if (/直连/.test(raw)) return '未能确认本机直连，本次没有发出请求。请检查网络后重试。';
    if (/重定向|redirect/i.test(raw)) return '地址发生重定向，已停止检查，未转发请求。';
    if (/PROXY|TUNNEL|SOCKS/i.test(raw)) return '代理连接失败，请检查当前网络允许使用的代理设置。';
    if (/NAME_NOT_RESOLVED|DNS_|EAI_AGAIN|ENOTFOUND|getaddrinfo/i.test(raw)) return '无法解析服务域名，请检查网络或域名解析设置。';
    if (/ERR_(?:CERT|SSL|TLS)|CERT_|certificate/i.test(raw)) return '安全连接或证书校验失败，请检查电脑时间和网络证书。';
    if (/TIMED?_?OUT|ETIMEDOUT|timed out/i.test(raw)) return '接口响应超时，请稍后重试。';
    if (/ECONNRESET|ERR_CONNECTION_|ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED/i.test(raw)) return '网络连接中断，请检查本机网络，恢复后再检查连接。';
    return '暂时无法判断连接情况，请检查网络或稍后再试。';
  }

  function finish(job, message) {
    if (current !== job) return; // A late answer cannot replace a newer check.
    clearTimeout(job.timer);
    current = null;
    button.textContent = label;
    result.textContent = message;
  }

  function cancel(job, message) {
    if (!job || current !== job) return;
    finish(job, message);
    try { job.api.cancel(job.id); } catch { /* The IPC bridge may be closing. */ }
  }

  window.addEventListener('pagehide', () => cancel(current, '已取消检查。'));
  button.addEventListener('click', async event => {
    event.preventDefault();
    if (current) return cancel(current, '已取消检查。');
    const api = window.wandouDesktopApi;
    if (typeof api?.fetch !== 'function' || typeof api.cancel !== 'function') {
      result.textContent = '请在桌面版中检查连接。当前页面未发送请求。';
      return;
    }
    const job = { api, id:'v3-connect-' + Date.now() + '-' + (++sequence) };
    current = job;
    button.textContent = '取消检查';
    result.textContent = '正在检查模型列表地址，最长等待 8 秒。不会提交生成任务。';
    job.timer = setTimeout(() => cancel(job, '检查超时，8 秒内未收到响应。请检查网络或代理设置。'), 8000);
    try {
      const response = await api.fetch('https://www.zayapi.top/v1/models', {method:'GET'}, job.id);
      finish(job, describe(response?.status));
    } catch (error) {
      finish(job, describeError(error));
    }
  });
})();
