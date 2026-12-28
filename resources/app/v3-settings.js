(function () {
  'use strict';
  function init() {
    const modal = document.querySelector('[data-api-modal]');
    const form = modal?.querySelector('[data-api-form]');
    if (!form || modal.classList.contains('wd-settings')) return;
    const find = selector => form.querySelector(selector);
    const header = find('.api-dialog-header');
    const close = find('[data-api-close]');
    const storage = find('.project-storage-entry');
    const fields = [...form.querySelectorAll('.api-field, .api-note, .api-dialog-actions')];
    if (!header || !close || !storage || !fields.length) return;

    const symbol = name => '<span aria-hidden="true" class="wd-glyph">' + name + '</span>';
    const shell = window.wandouShell;
    const opener = document.querySelector('[data-api-open]');
    opener?.setAttribute('aria-label', '设置与版本中心');
    opener?.setAttribute('title', '设置与版本中心');
    modal.classList.add('wd-settings');
    form.setAttribute('aria-labelledby', 'wd-settings-title');
    const title = document.createElement('h2');
    title.id = 'wd-settings-title';
    title.innerHTML = symbol('tune') + '设置与版本中心';
    close.innerHTML = symbol('close');
    close.setAttribute('aria-label', '关闭设置与版本中心');
    header.replaceChildren(title, close);
    const scroll = document.createElement('div');
    scroll.className = 'wd-settings-content';
    scroll.tabIndex = 0;
    scroll.setAttribute('role', 'region');
    scroll.setAttribute('aria-label', '版本、目录和密钥');
    scroll.innerHTML = `
      <section class="wd-version">
        <div class="wd-about">
          <img src="./stitch/logo.png" width="64" height="64" alt="">
          <div>
            <h3>豌豆工作站 <span class="wd-build"></span></h3>
            <p>节点画布、图片与视频创作。项目和素材保存在本机，生成时需连接模型服务。</p>
          </div>
        </div>
        <div class="wd-release-meta">
          <div><span>发布渠道</span><strong>正式版</strong></div>
          <div><span>更新日期</span><strong>尚未发布</strong></div>
          <a class="wd-release-link" href="https://github.com/Zaiel666/wandou-api-tools/releases" target="_blank" rel="noopener noreferrer">
            <span>正式版手动下载</span><strong>GitHub 主页 ${symbol('open_in_new')}</strong>
          </a>
        </div>
      </section>
      <section class="wd-update">
        <div><strong>检查更新</strong><p class="wd-update-result" role="status">更新前自动备份项目和设置。</p></div>
        <button type="button" class="secondary wd-update-state">${symbol('system_update_alt')} 检查更新</button>
        <p class="wd-link-status" role="status" hidden></p>
      </section>
      <section class="wd-output">
        <label for="settings-output-path">生图默认存储位置</label>
        <div><input id="settings-output-path" readonly spellcheck="false" placeholder="尚未选择下载目录">
          <button type="button" class="secondary wd-change-location">更改目录</button>
        </div>
        <p class="wd-save-status" role="status">仅用于手动下载。项目和原图仍保存在原位置。</p>
      </section>
      <section class="wd-update wd-autosave">
        <div><label for="settings-autosave-minutes">项目自动保存间隔</label>
          <p role="status">持续编辑时按此间隔保存，停止编辑后会更快保存。</p>
        </div>
        <select id="settings-autosave-minutes">
          <option value="1">1 分钟</option><option value="3">3 分钟</option><option value="5">5 分钟</option>
        </select>
      </section>
      <section class="wd-keys">
        <div class="wd-member-only-banner" style="padding:12px 14px;border-radius:12px;border:1px solid color-mix(in srgb,var(--pea,#c9eb76) 35%,var(--ui-line,#2e303c));background:color-mix(in srgb,var(--pea,#c9eb76) 8%,var(--ui-soft,#191b26));display:flex;align-items:center;gap:10px;font-size:13px;line-height:1.5;">
          ${symbol('verified_user')}
          <div><strong style="display:block;font-size:13px;">会员云端通道（v3.1 纯会员版）</strong><span style="opacity:.78;font-size:12px;">已全面取消手动填写 API 密钥，登录会员即可直接使用全部绘图与工具节点。</span></div>
        </div>
        <button type="button" id="api-accordion-btn" hidden aria-expanded="false" aria-controls="api-accordion-panel"></button>
        <div id="api-accordion-panel" hidden></div>
      </section>`;
    form.append(scroll);
    const interval = find('#settings-autosave-minutes');
    const intervalTip = find('.wd-autosave p');
    const normalTip = intervalTip.textContent;
    const autosave = window.WandouSavePipeline;
    interval.value = String(autosave.getMinutes());
    interval.addEventListener('change', () => {
      try {
        interval.value = String(autosave.setMinutes(interval.value));
        intervalTip.textContent = normalTip;
      } catch {
        interval.value = String(autosave.getMinutes());
        intervalTip.textContent = '保存设置失败，请检查本机存储空间后重试。';
      }
    });
    window.addEventListener('storage', () => { interval.value = String(autosave.getMinutes()); });

    const accordion = find('#api-accordion-btn');
    const panel = find('#api-accordion-panel');
    panel.append(...fields);
    find('[type="submit"]').innerHTML = symbol('save') + '保存';
    const feedback = find('[data-api-feedback]') || document.createElement('p');
    feedback.dataset.apiFeedback = '';
    feedback.className = 'api-feedback';
    feedback.setAttribute('role', 'alert');
    feedback.hidden = !feedback.textContent;
    panel.append(feedback);
    // Retain the original storage panel and its existing migration checks.
    scroll.append(storage);
    if(shell?.projectVersions) window.mountProjectVersions({modal,form,scroll,close,title});
    const apiNote = find('.api-note');
    if (apiNote) apiNote.hidden = true;
    const version = find('.wd-build');
    // A browser preview has no Electron version. Only display the release family advertised by the homepage.
    const fallback = document.querySelector('[data-release-welcome]')?.dataset.version
      || document.querySelector('.ticker-track')?.textContent.match(/豌豆工作站\s+(\d+\.\d+(?:\.\d+)?)/)?.[1];
    function showVersion(value) {
      version.textContent = value ? 'v' + String(value).replace(/^v/i,'') : '正式版';
    }
    showVersion(fallback);
    const update = find('.wd-update-state');
    const status = find('.wd-update-result');
    async function checkUpdate() {
      if (update.disabled) return;
      update.disabled = true;
      status.textContent = '正在检查更新…';
      try {
        const info = await shell.checkForUpdates();
        const source = info?.source === 'local' ? '本机内测清单' : '3.0 更新通道';
        if (info?.state === 'current') status.textContent = source + '未发现新版本。';
        else if(info?.installable) {
          status.textContent='发现新版本 v'+info.latestVersion;
          await shell.requestStudioUpdate(info.latestVersion);
        } else if(info?.state==='available') status.textContent='检测到新版 v'+info.latestVersion;
        else status.textContent = info?.error || '尚未配置更新通道。';
      } catch {
        status.textContent = '未能检查更新，请稍后重试。';
      } finally { update.disabled = false; }
    }
    if (typeof shell?.checkForUpdates === 'function') update.addEventListener('click', ()=>{
      if(!window.wandouWorkspace)return checkUpdate();
      close.click();window.wandouWorkspace.go('d20');
    });
    else {
      update.disabled = true;
      status.textContent = '请在桌面客户端检查更新。';
    }
    const github = find('.wd-release-link');
    if (typeof shell?.openExternal === 'function') {
      github.addEventListener('click', async event => {
        event.preventDefault();
        const msg = find('.wd-link-status');
        msg.hidden = true;
        try {
          if (await shell.openExternal(github.href)) return;
        } catch { /* show a copyable address */ }
        msg.textContent = '未能打开浏览器，请复制地址访问 ' + github.href;
        msg.hidden = false;
      });
    }

    const output = find('#settings-output-path');
    const choose = find('.wd-change-location');
    const note = find('.wd-save-status');
    const outputAvailable = typeof shell?.chooseSaveDirectory === 'function' && typeof shell?.getSaveDirectory === 'function';
    const defaultHint = note.textContent;
    if (!outputAvailable) {
      output.placeholder = '请在桌面客户端设置';
      choose.hidden = true;
      note.textContent = '保存位置请在桌面客户端中设置。';
    }
    if (!window.WandouStorageSettings || !['getProjectStorageInfo', 'chooseProjectStorageDirectory', 'requestProjectStorageMigration'].every(name => typeof shell?.[name] === 'function')) {
      storage.querySelector('p').textContent = '目录管理与迁移仅在桌面客户端提供。';
      storage.querySelector('button').hidden = true;
    }
    let revision = 0;
    function renderOutput(directory) {
      output.value = directory || '';
      output.title = output.value;
    }
    async function loadOutput() {
      const current = ++revision;
      renderOutput('');
      note.textContent = defaultHint;
      try {
        const saved = await shell.getSaveDirectory();
        if (current === revision) renderOutput(saved?.directory);
      } catch {
        if (current === revision) note.textContent = '暂时无法读取目录，请重新打开设置。';
      }
    }
    choose.addEventListener('click', async () => {
      if (!outputAvailable || choose.disabled) return;
      choose.disabled = true;
      const current = ++revision;
      try {
        const chosen = await shell.chooseSaveDirectory();
        if (current !== revision) return;
        if (chosen?.canceled) { await loadOutput(); return; }
        if (!chosen?.directory) throw new Error();
        renderOutput(chosen.directory);
        note.textContent = '目录已保存。已打开的画布请保存并重新打开以刷新设置。';
      } catch {
        if (current === revision) note.textContent = '无法确认保存结果，请重新打开设置核对。';
      } finally { choose.disabled = false; }
    });

    function expand(open) {
      panel.hidden = !open;
      accordion.setAttribute('aria-expanded', String(open));
      if (open) {
        accordion.scrollIntoView({block:'start'});
      } else {
        // Hiding a revealed field must not leave the secret visible on re-opening.
        panel.querySelectorAll('[data-api-key-visibility][aria-pressed="true"]').forEach(button => button.click());
      }
    }
    accordion.addEventListener('click', () => expand(panel.hidden));
    form.addEventListener('invalid', event => {
      if (panel.contains(event.target)) expand(true);
    }, true);
    new MutationObserver(() => {
      if (!modal.hidden && !feedback.hidden) {
        expand(true);
        feedback.scrollIntoView({block:'nearest'});
      }
    }).observe(feedback, {attributes:true,attributeFilter:['hidden'],childList:true});
    new MutationObserver(() => {
      if (modal.hidden) {
        revision++;
        expand(false);
        return;
      }
      scroll.scrollTop = 0;
      close.focus({preventScroll:true});
      if (!feedback.hidden) expand(true);
      if (outputAvailable) void loadOutput();
      void checkUpdate();
      if (typeof shell?.getClientConfig === 'function') {
        Promise.resolve().then(() => shell.getClientConfig()).then(config => showVersion(config?.version || fallback)).catch(() => {});
      }
    }).observe(modal, {attributes:true,attributeFilter:['hidden']});
  }
  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded', init, {once:true});
  else init();
})();
