'use strict';
window.mountProjectVersions = function({modal,form,scroll,close,title}) {
  const entry=document.createElement('section');
  entry.className='wd-update';
  entry.innerHTML='<div><strong>备份与恢复</strong><p>按画布项目保留最近 5 份手动备份。</p></div>'+
    '<button type="button" class="secondary" data-versions-open>备份与恢复</button>';
  scroll.querySelector('.wd-autosave').after(entry);
  const opener=entry.querySelector('button');
  const view=document.createElement('div');
  view.className='wd-settings-content wd-versions';
  view.hidden=true;
  view.setAttribute('role','region');
  view.setAttribute('aria-label','备份与恢复');
  view.innerHTML=[
    '<section class="wd-autosave wd-update">',
    '<button type="button" class="secondary" data-back>返回设置</button>',
    '<label for="wd-version-project">画布项目</label><select id="wd-version-project"></select>',
    '<button type="button" class="secondary" data-refresh>刷新</button>',
    '<div class="wd-versions-intro"><p>每个项目保留最近 5 份手动备份。空位显示近期自动保存。</p>',
    '<p>备份保存在本机项目目录。恢复时新建副本，原项目不变。</p></div>',
    '<button type="button" class="primary" data-create>立即备份</button>',
    '<div class="wd-version-notice"><p role="status"></p><p role="alert"></p></div>',
    '<button type="button" class="secondary" data-version-copy hidden>打开恢复副本</button>',
    '</section><section class="wd-version-list" aria-label="最近版本" hidden></section>'
  ].join('');
  form.append(view);
  const find=sel=>view.querySelector(sel);
  const project=find('select'), list=find('.wd-version-list'), status=find('[role="status"]');
  const alert=find('[role="alert"]'), copy=find('[data-version-copy]'), create=find('[data-create]');
  const back=find('[data-back]'), refresh=find('[data-refresh]');
  const normalTitle=title.innerHTML;
  let busy=false, restored=null, cancel=null;
  const stamp=at=>new Date(at).toLocaleString('zh-CN',{hour12:false});
  function showVersions(items) {
    list.replaceChildren();
    list.hidden=!items.length;
    for(const item of items) {
      const row=document.createElement('div'), label=document.createElement('div');
      const tag=document.createElement('strong'), note=document.createElement('p');
      row.className='wd-update';
      tag.textContent=(item.kind==='manual'?'手动备份':'自动保存')+' · '+item.nodes+' 个节点';
      note.textContent=stamp(item.at);
      label.append(tag,note);
      const restore=document.createElement('button');
      restore.type='button'; restore.className='secondary';restore.textContent='恢复为副本';
      restore.dataset.restore=item.kind;
      restore.setAttribute('aria-label','将 '+note.textContent+' 恢复为副本');
      restore.onclick=()=>{
        if(busy)return;
        cancel?.();
        const no=document.createElement('button'), yes=document.createElement('button');
        no.type=yes.type='button';no.className='secondary';yes.className='primary';
        no.textContent='取消';yes.textContent='确认恢复';yes.dataset.confirm='';
        restore.hidden=true;
        row.append(no,yes);
        cancel=()=>{no.remove();yes.remove();restore.hidden=false;cancel=null;restore.focus({preventScroll:true});};
        no.onclick=cancel;yes.onclick=()=>run('restore',item.token);
        no.focus();
      };
      row.append(label,restore);
      list.append(row);
    }
  }
  function lock(value) {
    busy=value;
    view.setAttribute('aria-busy',String(value));
    for(const el of [project,refresh,create,...list.querySelectorAll('button')]) el.disabled=value;
    if(!value && !project.value) create.disabled=true;
  }
  async function run(op,token) {
    if(busy)return;
    cancel?.();lock(true);
    status.textContent=op==='create'?'正在保存画布并核对本地素材…':op==='restore'?'正在核对备份并新建副本…':'正在读取版本…';
    alert.textContent='';restored=null;copy.hidden=true;
    if(op==='list'||op==='refresh')showVersions([]);
    view.scrollTop=0;
    try {
      if(op==='refresh') {
        const picked=project.value || localStorage.getItem('aiCanvasActiveProjectV1');
        const {projects}=await window.WandouFolders.open(picked);
        project.replaceChildren(...projects.map(row=>new Option(row.name,row.id)));
        if(projects.some(row=>row.id===picked))project.value=picked;
        op='list';
      }
      if(!project.value)throw Error('请先建立一个画布项目。');
      const result=await window.wandouShell.projectVersions({op,id:project.value,token});
      if(!result?.success)throw Error(result?.error||'无法读取项目，请刷新重试。');
      if(op==='restore') {
        restored=result.restored;
        status.textContent='已新建「'+restored.name+'」，原项目保留。';
        copy.hidden=false;
        project.add(new Option(restored.name,restored.id));
        const events=window.WandouFolders.events;
        events.postMessage('changed');
        events.dispatchEvent(new MessageEvent('message',{data:'changed'}));
        window.wandouWorkspace?.refreshProjects?.();
        copy.focus({preventScroll:true});
      } else {
        showVersions(result.versions);
        alert.textContent=result.warning;
        status.textContent=op==='create' ?
          (result.unchanged?'项目内容没有变化，已核对最近备份。':'已备份到所选项目的「备份与恢复」目录。') :
          (result.versions.length?'':'暂无记录，请先打开画布并保存。');
      }
    } catch(e) {
      alert.textContent=e.message||'操作未完成，请刷新重试。';
      status.textContent='';
    } finally {lock(false);}
  }
  function leave() {
    if(view.hidden) return;
    cancel?.();view.hidden=true;scroll.hidden=false;
    title.innerHTML=normalTitle;
    if(!modal.hidden) opener.focus();
  }
  opener.onclick=()=>{
    scroll.hidden=true;view.hidden=false;
    title.textContent='备份与恢复';back.focus();view.scrollTop=0;
    if(!busy)run('refresh');
  };
  back.onclick=leave;
  refresh.onclick=()=>run('refresh');
  project.onchange=()=>run('list');
  create.onclick=()=>run('create');
  copy.onclick=()=>{
    if(!restored)return;
    const {id,name}=restored;
    try {
      localStorage.setItem('aiCanvasActiveProjectV1',id);
      localStorage.setItem('aiCanvasProjectHubSelected',id);
    } catch {}
    close.click();
    window.wandouWorkspace.open('./ai-node-canvas-v2.html?project='+encodeURIComponent(id),name);
  };
  window.addEventListener('keydown',event=>{
    if(view.hidden||modal.hidden||event.isComposing)return;
    if(event.key==='Escape'){
      event.stopImmediatePropagation();event.preventDefault();
      if(cancel)cancel();else leave();
    } else if(event.key==='Enter'&&event.target===project) event.preventDefault();
  },true);
  new MutationObserver(()=>{if(modal.hidden)leave();}).observe(modal,{attributes:true,attributeFilter:['hidden']});
};
