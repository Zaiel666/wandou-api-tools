'use strict';

window.createMemberCenter = function createMemberCenter(api, onSignedOut) {
  const $ = selector => document.querySelector(selector);
  const $$ = selector => [...document.querySelectorAll(selector)];
  const panels = new Map($$('[data-panel]').map(button => [button.dataset.panel, button.textContent.trim()]));
  const avatarInputs = $$('.header-account img, .sidebar-account .avatar img, .account-avatar img, #avatar-preview');
  const currentPanel = () => new URL(location.href).searchParams.get('panel');
  const formatDate = value => new Date(value).toLocaleString('zh-CN', {hour12:false});
  let user = null, sessionVersion = 0, pricing, pricingRequest;
  const memberImages=window.createMemberImages(api);

  function element(tag, caption, className) {
    const result = document.createElement(tag);
    result.textContent = caption;
    if (className) result.className = className;
    return result;
  }

  function showProfile(member) {
    $('#account-email').textContent = member.email;
    $('#profile-heading').textContent = member.displayName || '我的账户';
    $('#profile-email').textContent = member.email;
    $('#profile-created').textContent = '注册于 ' + formatDate(member.created);
    $('#binding-email').textContent = member.email;
    for (const image of avatarInputs) image.src = member.avatar || '/assets/logo.png';
  }

  function renderPrices() {
    if (!pricing) return;
    const search = $('#model-search').value.trim().toLowerCase();
    const provider = $('#model-provider').value;
    const rows = pricing.rows.filter(row => row[0].toLowerCase().includes(search) && (!provider || row[4] === provider));
    $('#model-count').textContent = rows.length + ' 个模型';
    const cards = rows.map(([model, kind, price, , vendor]) => {
      const card = element('article', '', 'card price-card');
      card.append(element('h2', model), element('p', vendor + ' · ' + kind, 'small muted'), element('p', price, 'price-lines'));
      return card;
    });
    $('#platform-prices').replaceChildren(...(cards.length ? cards : [element('p', '没有符合条件的模型。', 'muted')]));
  }

  async function loadPrices() {
    if (pricing || pricingRequest) return;
    const status = $('#model-source');
    status.textContent = '正在读取价格目录…';
    pricingRequest = api('/platform-prices');
    try {
      pricing = await pricingRequest;
      status.textContent = 'ZayAPI 历史价格快照 · ' + pricing.capturedAt.slice(0, 10) + ' · 实际价格以渠道为准';
      for (const vendor of [...new Set(pricing.rows.map(row => row[4]))].sort()) {
        $('#model-provider').append(new Option(vendor, vendor));
      }
      renderPrices();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      pricingRequest = null;
    }
  }

  function showError(error, status, version) {
    if (sessionVersion !== version) return;
    if (error.status === 401) onSignedOut();
    else status.textContent = error.message;
  }

  async function loadRecords(panel) {
    const version = sessionVersion;
    const target = panel === 'ledger' ? $('#ledger-status') : $('#history-status');
    target.textContent = '正在读取账户记录…';
    try {
      const data = await api('/history');
      if (sessionVersion !== version) return;
      const recordList=panel==='ledger'?$('#ledger-records'):$('#image-records');
      const records=panel==='ledger'?data.ledger:data.jobs;
      target.textContent=records.length?'可用算力 '+data.balance:(panel==='ledger'?'暂无充值记录。':'暂无账户消费记录。');
      recordList.replaceChildren(...records.map(record=>{
        if(panel==='ledger')return element('li',formatDate(record.created*1000)+' · 实收 ¥'+(record.paidCents/100).toFixed(2)+' · 到账 '+record.credits+' 算力');
        const status={queued:'等待生成',running:'生成中',succeeded:'已扣除 '+record.price+' 算力',failed:'生成失败 · 算力已退回'}[record.status];
        const item=element('li',formatDate(record.created*1000)+' · '+status);
        if(record.imageAvailable){
          const link=element('a','查看图片','secondary');
          link.href='/api/member/images/'+record.id+'/file';
          link.target='_blank';
          link.rel='noopener noreferrer';
          item.append(' ',link);
        }
        return item;
      }));
    } catch (error) {
      showError(error, target, version);
    }
  }

  function openPanel(requested, method = 'pushState', focus = true) {
    if (!user) return;
    const panel = panels.has(requested) ? requested : 'account';
    const title = $('#panel-title');
    title.textContent = panels.get(panel);
    document.title = title.textContent + ' · 豌豆 AI';
    for (const button of $$('[data-panel]')) button.setAttribute('aria-pressed', String(button.dataset.panel === panel));
    for (const view of $$('[data-view]')) view.hidden = view.dataset.view !== panel;
    const url = new URL('/account', location.href);
    url.searchParams.set('panel', panel);
    if (method && url.href !== location.href) history[method](null, '', url);
    if (focus) title.focus();
    if (panel === 'models') void loadPrices();
    if (panel === 'ledger' || panel === 'history') void loadRecords(panel);
    if (panel==='create') void memberImages.open();
    if (panel==='wallet') {
      void api('/member/wallet').then(state=>{
        if(user)$('#manual-recharge-status').textContent=state.available?'人工到账请联系管理员':'以下为套餐预览';
      }).catch(()=>{});
    }
  }

  async function loadSessions() {
    const sessionList = $('#device-list');
    const status = $('#device-message');
    const version = sessionVersion;
    status.textContent = '正在读取登录会话…';
    sessionList.replaceChildren();
    try {
      const {sessions} = await api('/account/sessions');
      if (sessionVersion !== version) return;
      for (const session of sessions) {
        const row = element('div', '', 'device-row');
        const summary = element('div', '');
        summary.append(element('strong', session.current ? '当前会话' : '其他会话'),
          element('small', session.created ? '登录于 ' + formatDate(session.created) : '旧会话 · 未记录登录时间'));
        row.append(summary);
        if (!session.current) {
          const remove = element('button', '移除会话', 'secondary');
          remove.type = 'button';
          remove.addEventListener('click', () => withControl(remove, status, async () => {
            await api('/account/sessions/revoke', {sessionId:session.id});
            if (sessionVersion !== version) return;
            await loadSessions();
            if (sessionVersion === version) status.textContent = '会话已移除。';
          }));
          row.append(remove);
        }
        sessionList.append(row);
      }
      status.textContent = '';
    } catch (error) {
      showError(error, status, version);
    }
  }

  function openProfile(tab) {
    for (const control of $$('[data-profile-tab]')) control.setAttribute('aria-pressed', String(control.dataset.profileTab === tab));
    for (const view of $$('[data-profile-view]')) view.hidden = view.dataset.profileView !== tab;
    if (tab === 'security') void loadSessions();
  }

  async function withControl(control, status, action) {
    const version = sessionVersion;
    control.disabled = true;
    status.textContent = '';
    try {
      await action(version);
    } catch (error) {
      showError(error, status, version);
    } finally {
      control.disabled = false;
    }
  }

  async function resizedAvatar(file) {
    if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      throw new Error('请选择 5 MB 以内的 JPG、PNG 或 WebP 图片。');
    }
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 128;
      const context = canvas.getContext('2d');
      const side = Math.min(bitmap.width, bitmap.height);
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, 128, 128);
      context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 128, 128);
      return canvas.toDataURL('image/jpeg', 0.85);
    } catch {
      throw new Error('无法读取这张图片，请换一张试试。');
    } finally {
      bitmap?.close();
    }
  }

  const avatarFile = $('#avatar-file');
  const avatarRemove = $('#avatar-remove');
  const avatarStatus = $('#avatar-message');
  const saveAvatar = file => withControl(avatarRemove, avatarStatus, async version => {
    avatarFile.disabled = true;
    try {
      const avatar = file ? await resizedAvatar(file) : '';
      if (sessionVersion !== version) return;
      const result = await api('/account/avatar', {avatar});
      if (sessionVersion !== version) return;
      for (const image of avatarInputs) image.src = result.user.avatar || '/assets/logo.png';
      avatarStatus.textContent = file ? '头像已保存。' : '已恢复默认头像。';
    } finally {
      avatarFile.disabled = false;
      avatarFile.value = '';
    }
  });

  avatarFile.addEventListener('change', () => { if (avatarFile.files[0]) void saveAvatar(avatarFile.files[0]); });
  avatarRemove.addEventListener('click', () => saveAvatar());
  $('#profile-form').addEventListener('submit', event => {
    event.preventDefault();
    const status = $('#profile-message');
    return withControl(event.submitter, status, async version => {
      const field = $('#display-name');
      const submitted = field.value;
      const result = await api('/account/profile', {displayName:submitted});
      if (sessionVersion !== version) return;
      $('#profile-heading').textContent = result.user.displayName || '我的账户';
      if (field.value === submitted) field.value = result.user.displayName;
      status.textContent = '资料已保存。';
    });
  });
  $('#password-form').addEventListener('submit', event => {
    event.preventDefault();
    const form = event.currentTarget;
    const status = $('#password-message');
    return withControl(event.submitter, status, async version => {
      const newPassword = $('#new-password').value;
      if (newPassword !== $('#new-password-confirm').value) throw new Error('两次输入的新密码不一致。');
      await api('/account/password', {currentPassword:$('#current-password').value, newPassword});
      if (sessionVersion !== version) return;
      form.reset();
      status.textContent = '密码已更新，其他会话已退出。';
      void loadSessions();
    });
  });
  $('#model-search').addEventListener('input', renderPrices);
  $('#model-provider').addEventListener('change', renderPrices);
  $('#header-account').addEventListener('click', () => openPanel('account'));
  for (const button of $$('[data-panel], [data-go-panel]')) {
    button.addEventListener('click', () => openPanel(button.dataset.panel || button.dataset.goPanel));
  }
  for (const button of $$('[data-profile-tab]')) button.addEventListener('click', () => openProfile(button.dataset.profileTab));
  window.addEventListener('popstate', () => openPanel(currentPanel(), null, false));

  return {
    show(member) {
      sessionVersion += 1;
      user = member;
      memberImages.reset();
      $('#ledger-records').replaceChildren();
      $('#image-records').replaceChildren();
      $('#workspace').hidden = !member;
      $('#header-account').hidden = !member;
      $('#mobile-logout').hidden = !member;
      $('#admin-link').hidden = Boolean(member);
      if (member) {
        showProfile(member);
        $('#display-name').value = member.displayName || '';
        openProfile('profile');
        openPanel(currentPanel(), 'replaceState', false);
        return;
      }
      $('#profile-form').reset();
      $('#password-form').reset();
      $('#device-list').replaceChildren();
      for (const field of $$('.form-message, #account-message, #account-email, #profile-email, #binding-email, #profile-created, #profile-heading, #ledger-status, #history-status')) field.textContent = '';
      for (const image of avatarInputs) image.src = '/assets/logo.png';
      document.title = '豌豆 AI · 账户中心';
    }
  };
};
