(() => {
  'use strict';
  const host = parent.wandouWorkspace, shell = parent.wandouShell, catalog = parent.WandouSkills;
  const $ = id => document.getElementById(id);
  const notify = text => host.notify(text);
  const modal = $('skill-detail-modal'), list = $('installed-skills-list');
  const template = $('installed-skill-row').content.firstElementChild;
  const searches = [...document.querySelectorAll('#skill-search,#main-skill-search')];
  const tabs = [...document.querySelectorAll('[data-skill-tab]')];
  const [active,inactive] = tabs.map(b=>b.className);
  let installed = [], current, tab = 'all', query = '', opener, revision = 0, busy = false;
  const translate=skill=>catalog?.translate?.(skill)||{title:skill.name,explanation:skill.description||''};
  const scenes={
    'canvas-design':'海报、图片、插画、小红书封面','algorithmic-art':'生成艺术、图案、图片',
    'brand-guidelines':'品牌配色、图片、汇报材料','theme-factory':'主题配色、PPT、汇报材料',
    'slack-gif-creator':'GIF 动图、图片','frontend-design':'前端与网页设计',
    'doc-coauthoring':'协作文档、汇报材料','internal-comms':'汇报材料与团队沟通',
    docx:'Word 文档、汇报材料',pptx:'PPT 演示、汇报材料',pdf:'PDF 文档',xlsx:'Excel 表格',
    'mcp-builder':'工具集成','web-artifacts-builder':'交互式网页','webapp-testing':'网页测试',
    'skill-creator':'编写和改进 Skill','claude-api':'Claude 接口开发'
  };
  let online=[], syncedAt=0,onlineSource='',loading=false,leaving=false;
  const amount=s=>Number.isSafeInteger(s.installs)?s.installs.toLocaleString('zh-CN')+' 次安装':'暂无安装量';
  const already=s=>installed.some(item=>item.name.toLowerCase()===s.name);
  const status=s=>already(s)?'本地同名':s.canImport?'可导入':'仅原文';
  const changed=()=>{if(!leaving)parent.dispatchEvent(new parent.Event('wandou-skills-changed'))};
  const matches=(skill,terms)=>{
    const {title,explanation}=translate(skill);
    const text=[skill.name,title,explanation,scenes[skill.name],status(skill),'anthropic'].join(' ').toLowerCase();
    return terms.every(term=>text.includes(term));
  };
  function onlineCard(kind,skill,i){
    const el=$('online-row-'+kind).content.firstElementChild.cloneNode(true);
    const field=key=>el.querySelector('[data-online="'+key+'"]');
    const {title,explanation}=translate(skill);
    el.dataset.remote=skill.name;
    field('title').textContent=field('title').title=title;
    field('slug').textContent=skill.name;
    field('category').textContent=scenes[skill.name];
    field('publisher').textContent='Anthropic';
    field('count').textContent=amount(skill);
    if(kind==='cloud'){
      field('description').textContent=explanation;
      field('status').textContent=status(skill);
    }else{
      const badge=field('rank');
      if(i>0)badge.className=badge.dataset.secondary;
      badge.textContent=String(i+1);
    }
    const download=field('download');
    if(!skill.canImport||already(skill)){
      download.disabled=true;
      download.textContent=status(skill);
      download.title=already(skill)?'本机有同名规则，不覆盖原件':'该项未开放单独导入，请查看原文';
    }else download.title='只下载官方 SKILL.md 与许可文件，配套脚本和工具不安装';
    return el;
  }
  function renderOnline(terms){
    const ranked=online.filter(skill=>Number.isSafeInteger(skill.installs)).sort((a,b)=>b.installs-a.installs);
    const rows=online.filter(skill=>matches(skill,terms));
    const hits=ranked.filter(skill=>rows.includes(skill)).slice(0,4);
    $('online-total').textContent=String(online.length);
    $('online-downloadable').textContent=String(online.filter(s=>s.canImport).length);
    const stamp=syncedAt?new Date(syncedAt).toLocaleDateString('zh-CN'):'';
    const source=onlineSource==='live'?'已同步':onlineSource==='cache'?'缓存':'内置索引';
    $('online-note-cloud').textContent=online.length?'Anthropic · '+rows.length+' 项':loading?'正在读取…':'请从桌面客户端打开';
    $('online-note-rank').textContent=ranked.length?'skills.sh · '+source+' '+stamp:loading?'正在同步…':'暂时无法读取安装量';
    if(tab==='installed')return 0;
    if(tab!=='rank')$('online-list-cloud').replaceChildren(...rows.map(s=>onlineCard('cloud',s)));
    if(tab!=='cloud')$('online-list-rank').replaceChildren(...hits.map(s=>onlineCard('rank',s,ranked.indexOf(s))));
    return tab==='rank'?hits.length:rows.length;
  }
  async function synchronize(force=false){
    if(loading||leaving)return;
    loading=true;
    try{
      for(const refresh of [false,true]){
        const data=await shell?.onlineSkillCatalog?.(refresh);
        if(leaving||!Array.isArray(data?.entries))return;
        online=data.entries;
        syncedAt=data.savedAt;onlineSource=data.source;
        if(!force&&data.source==='cache'&&syncedAt>0&&Date.now()-syncedAt<86400000)return;
        if(!refresh)filter();
      }
    }catch{ /* Retain local entries after a service or network error. */ }
    finally{loading=false;if(!leaving)filter()}
  }
  $('left-col-sections').onclick=async e=>{
    const button=e.target.closest('button[data-online]');
    if(!button||button.disabled)return;
    const skill=online.find(s=>s.name===button.closest('[data-remote]').dataset.remote);
    if(!skill)return;
    if(button.dataset.online==='title')return detail({...skill,sourceURL:skill.source},button);
    if(button.dataset.online==='source')return action(()=>shell.onlineSkillAction('source',skill.name));
    if(button.dataset.online!=='download'||!skill.canImport||already(skill)||busy)return;
    button.disabled=true;
    try{
      const result=await action(()=>shell.onlineSkillAction('install',skill.name));
      if(!result||leaving)return;
      changed();
      await refresh();
      if(!leaving)notify(already(skill)?'已导入 '+translate(skill).title+' 的规则':'列表暂未读到新规则，请重新打开 Skill 管理');
    }finally{if(button.isConnected)button.disabled=false}
  };

  function filter() {
    const terms = query.trim().toLowerCase().split(/\s+/);
    const local = tab==='all' || tab==='installed';
    const searched = Boolean(query.trim());
    tabs.forEach(btn=>{
      const selected = btn.dataset.skillTab===tab;
      btn.className = selected ? active : inactive;
      btn.setAttribute('aria-pressed',String(selected));
    });
    let count = 0;
    for (const row of list.children) {
      row.hidden = !terms.every(term=>row.dataset.name.includes(term));
      if (!row.hidden && local) count++;
    }
    $('section-installed').hidden = !local;
    count+=renderOnline(terms);
    $('left-col-sections').hidden = tab==='installed';
    $('section-rank').hidden = tab==='cloud';
    $('section-cloud').hidden = tab==='rank';
    $('empty-search-state').classList.toggle('hidden', !searched || count>0);
    $('clear-search-btn').classList.toggle('hidden',!searched);
    $('search-result-badge').classList.toggle('hidden',!searched);
    $('search-result-badge').textContent = '匹配 '+count+' 个插件';
  }
  function search(text) {
    query = text;
    for (const input of searches) if (input.value!==text) input.value = text;
    filter();
  }
  function render() {
    const rows = installed.map(skill=>{
      const row = template.cloneNode(true);
      const source = skill.builtin ? '内置' : skill.canDelete ? '个人' : '只读';
      const label = skill.directoryName || skill.name;
      const {title,explanation}=translate(skill);
      row.dataset.name = [title,explanation,skill.name,label,skill.description,source,'已安装'].join(' ').toLowerCase();
      row.dataset.skillId = skill.id;
      const field = key => row.querySelector('[data-field="'+key+'"]');
      field('name').textContent = field('name').title = title;
      field('directory').textContent = title!==skill.name ? skill.name : label;
      field('description').textContent = field('description').title = explanation || skill.description || '';
      field('source').textContent = source;
      const remove = row.querySelector('[data-skill-action="remove"]');
      if (!skill.canDelete || skill.builtin) {
        remove.disabled = true;
        remove.textContent = '只读';
        remove.title = '仅可卸载在当前正式版中导入的副本';
      }
      return row;
    });
    list.replaceChildren(...rows);
    $('top-installed-count').textContent = String(installed.length);
    $('full-installed-count').textContent = installed.length+' 个';
    filter();
  }
  async function refresh() {
    const id = ++revision;
    try {
      const result = catalog ? await catalog.list({force:true}) : await shell.listSkills({force:true});
      if (id!==revision||leaving) return;
      if (!Array.isArray(result)) throw Error();
      installed = result;
      render();
    } catch { if(id===revision&&!leaving)notify('本地 Skill 列表读取失败，请重新打开页面'); }
  }
  async function action(fn) {
    if (busy) return;
    if (!fn) return notify('请从豌豆桌面端打开此功能');
    busy = true;
    try {
      const res = await fn();
      if (!res?.success && !res?.canceled) notify(res?.error || '本地操作未完成，请重试');
      return res?.success ? res : null;
    } catch { notify('本地操作未完成，请重试'); }
    finally { busy = false; }
  }
  $('skill-import').onclick = async () => {
    const result = await action(shell?.importSkill && (()=>shell.importSkill()));
    if (!result) return;
    changed();
    tab = 'installed';
    search('');
    await refresh();
    if (installed.some(s=>s.id===result.skill.id)) notify(result.warning || (result.updated?'已更新 ':'已导入 ')+result.skill.name);
    else notify('目录已更改，列表尚未读取到该 Skill，请重新打开页面');
  };
  $('skill-folder').onclick = () => action(shell?.openSkillDirectory && (()=>shell.openSkillDirectory()));
  async function remove(skill) {
    if (skill.builtin || !skill.canDelete || busy) return;
    if (!confirm('确认将正式版的「'+skill.name+'」移至回收站？原始导入文件夹会保留。')) return;
    const result = await action(shell?.deleteSkill && (()=>shell.deleteSkill(skill.id)));
    if (!result) return;
    if (catalog?.getSelected()?.id===skill.id) catalog.setSelected(null);
    changed();
    await refresh();
    notify('Skill 副本已移至回收站');
  }
  async function source() {
    const skill = current, target = $('skill-source');
    if (!skill) return;
    if(skill.sourceURL)return action(()=>shell.onlineSkillAction('source',skill.name));
    if (!target.hidden) { target.hidden = true; return; }
    try {
      const res = catalog ? await catalog.read(skill.id) : await shell.readSkill(skill.id);
      if (current!==skill||leaving) return;
      if (!res?.success || !res.instructions) return notify('未能读取原文，请刷新列表后重试');
      target.textContent = res.instructions;
      target.hidden = false;
    } catch { if(current===skill&&!leaving)notify('本地原文读取失败'); }
  }
  function detail(skill,button,readNow) {
    // One identity per opening, even when reopening the same installed entry.
    current = {...skill};
    const section=button.closest('[id^="online-list-"]')||list;
    opener=()=>{
      const selector=button.dataset.online
        ? '[data-remote="'+CSS.escape(skill.name)+'"] [data-online="title"]'
        : '[data-skill-id="'+CSS.escape(skill.id)+'"] [data-skill-action="'+button.dataset.skillAction+'"]';
      const target=button.isConnected?button:section.querySelector(selector);
      (target?.getClientRects().length?target:$('main-skill-search')).focus({preventScroll:true});
    };
    const {title,explanation}=translate(skill);
    $('detail-title').textContent = title;
    $('detail-ver').textContent = skill.sourceURL?status(skill):skill.builtin?'内置':skill.canDelete?'本地':'只读';
    $('detail-en').textContent = skill.name;
    $('detail-scene').textContent = (explanation||skill.description||scenes[skill.name]||'未提供说明')+
      (skill.sourceURL?(skill.canImport?' 仅导入官方文字规则和许可，须另配相应工具或素材。':' 当前仅展示原文及中文用途。'):'');
    $('detail-trans').textContent = skill.sourceURL?'Anthropic 官方仓库':skill.builtin?'内置':skill.canDelete?'应用目录':'本机只读';
    $('detail-stats').textContent = skill.sourceURL?'skills.sh · '+amount(skill):'暂无数据';
    $('detail-url').previousElementSibling.textContent=skill.sourceURL?'官方原文：':'本地原文：';
    $('detail-url').textContent = skill.sourceURL||(skill.builtin?'内置规则':(skill.directoryName || skill.name)+'/SKILL.md');
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
    modal.firstElementChild.scrollTop=0;
    modal.parentElement.querySelector(':scope > .flex-1')?.setAttribute('inert','');
    modal.querySelector('button').focus();
    if (readNow) source();
  }
  function close() {
    modal.classList.add('hidden');
    modal.style.display = '';
    modal.parentElement.querySelector(':scope > .flex-1')?.removeAttribute('inert');
    $('skill-source').textContent = '';
    $('skill-source').hidden = true;
    current = null;
    opener?.();
    opener=null;
  }
  $('detail-url').onclick = e => { e.preventDefault(); e.stopPropagation(); source(); };
  modal.onclick = e => { if (e.target===modal || e.target.closest('button')) close(); };
  modal.onkeydown = e => {
    if (e.key==='Escape') { e.stopPropagation(); close(); }
    if (e.key!=='Tab') return;
    const [first,last] = modal.querySelectorAll('button');
    if (e.shiftKey && e.target===first) { e.preventDefault(); last.focus(); }
    if (!e.shiftKey && e.target===last) { e.preventDefault(); first.focus(); }
  };
  list.onclick = e => {
    const button = e.target.closest('[data-skill-action]');
    if (!button || button.disabled) return;
    const skill = installed.find(s=>s.id===button.closest('.skill-item').dataset.skillId);
    if (!skill) return;
    if (button.dataset.skillAction==='remove') remove(skill);
    else detail(skill,button,button.dataset.skillAction==='source');
  };
  list.onkeydown = e => {
    if (e.target.dataset.skillAction==='detail' && ['Enter',' '].includes(e.key)) { e.preventDefault(); e.target.click(); }
  };
  tabs.forEach(button=>button.onclick=()=>{
    tab = button.dataset.skillTab;
    filter();
    if (tab==='installed') refresh();
    else if(tab==='cloud'||tab==='rank')synchronize(true);
  });
  searches.forEach(input=>{
    input.oninput = () => search(input.value);
    input.onkeydown = e => { if (e.key==='Escape') search(''); };
  });
  document.querySelectorAll('[data-skill-clear]').forEach(button=>button.onclick=()=>{
    if (button.closest('#empty-search-state')) tab='all';
    search('');
    $('main-skill-search').focus();
  });
  document.querySelectorAll('[data-skill-query]').forEach(button=>button.onclick=()=>search(button.dataset.skillQuery));
  document.addEventListener('keydown', e=>{
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase()==='k' && !current) {
      e.preventDefault();
      const target = $('skill-search') || $('main-skill-search');
      target.focus();
      target.select();
    }
  });
  addEventListener('pagehide',()=>{leaving=true;revision++});
  refresh();synchronize();
})();
