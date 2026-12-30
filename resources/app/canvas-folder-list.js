function createCanvasFolderList() {
  const store = window.WandouFolders;
  if (!store || new URLSearchParams(location.search).get('studio') === 'annotation') return null;
  let rows=[], current, busy=false;
  async function load() {
    const requested=new URLSearchParams(location.search).get('project');
    rows=(await store.open(requested || currentFolderId)).projects;
    current=rows.find(r=>r.id===(requested || localStorage.getItem(homeActiveProjectStorageKey)));
    if (!current && requested) throw Error('这个项目文件夹已不存在，请从项目文件夹页重新打开');
    current ||= rows[0];
    if (!current) throw Error('项目文件夹清单为空');
    currentFolderId=current.folderId;
    activeProjectId=current.projectId;
    projects=[{...current,id:activeProjectId}];
    localStorage.setItem(homeActiveProjectStorageKey,current.id);
    // Old unqualified entry points must reopen the same document after another tab switches.
    if (!requested) {
      const url=new URL(location.href); url.searchParams.set('project',current.id); history.replaceState(null,'',url);
    }
  }
  function navigate(id) {
    const url=new URL(location.href); url.searchParams.set('project',id);
    localStorage.setItem(homeActiveProjectStorageKey,id); location.replace(url.href);
  }
  async function act(work) {
    if (busy) return;
    busy=true;
    try { await work(); } catch(e) { showToast(e.message || '项目文件夹操作失败','error',5000); }
    finally { busy=false; }
  }
  async function save() {
    if (typeof canvasHasActiveTasks==='function' && canvasHasActiveTasks()) throw Error('当前项目有进行中的任务，请完成后再切换');
    const result=await window.wandouSaveBeforeClose();
    if (!result?.success) throw Error(result?.error || '当前项目保存失败，请重试');
  }
  function apply(result) {
    rows=result.projects;
    const refreshed=rows.find(r=>r.id===current.id);
    if (refreshed) {
      current=refreshed; projects[0].name=current.name;
      updateCurrentFolderName();
    }
    render();
  }
  function render() {
    if (!projectList || !current) return;
    projectCountHint.textContent=''; newProjectButton.disabled=false;
    // Long desktop catalogs retain every native button and its keyboard order.
    // Reserve the normal 32px contents (+ padding and borders) while offscreen.
    const defer = rows.length > 40 ? ' style="content-visibility:auto;contain-intrinsic-height:auto 32px"' : '';
    projectList.innerHTML=rows.map(r=>
      '<div class="project-item '+(r.id===current.id?'active':'')+'" data-folder="'+r.id+'"'+defer+'>'+
      '<span class="project-badge">'+r.number+'</span><div class="project-name-row">'+
      '<button type="button" class="project-name-input" data-open title="打开项目文件夹">'+escapeHtml(r.name)+'</button>'+
      '<button type="button" class="project-edit-button" data-rename aria-label="重命名">✎</button>'+
      '<button type="button" class="project-delete-button" data-remove aria-label="删除项目">×</button></div></div>').join('');
  }
  projectList.addEventListener('click',event=>{
    const item=event.target.closest('[data-folder]'); if(!item) return;
    const row=rows.find(r=>r.id===item.dataset.folder);
    void act(async()=>{
      if(event.target.closest('[data-rename]')) {
        const name=await store.ask('重命名项目文件夹',row.name);
        if(name) apply(await store.call('rename',{id:row.id,name}));
      } else if(event.target.closest('[data-remove]')) {
        if(!confirm('从项目列表移除“'+row.name+'”？')) return;
        if(row.id===current.id) await save();
        const result=await store.call('delete',{id:row.id});
        if(row.id===current.id) navigate(result.projects[0].id); else apply(result);
      } else if(row.id!==current.id) { await save(); navigate(row.id); }
    });
  });
  store.events.addEventListener('message',()=>{if(current) void act(async()=>apply(await store.call('list')));});
  return {
    load,render, get current(){return current;},
    create:()=>act(async()=>{
      const name=await store.ask('新建项目文件夹','','留空按项目序号命名'); if(name===null)return;
      await save(); navigate((await store.call('create',{name})).id);
    }),
    importFile:file=>act(async()=>{
      if(!file)return;
      try {
        const payload=JSON.parse(await file.text());
        if(payload.format!=='wandou-node-project' || !Array.isArray(payload.canvas?.nodes) || !Array.isArray(payload.canvas?.links)) throw Error('项目文件格式无效');
        await save(); navigate((await store.call('import',{name:payload.project?.name || file.name.replace(/\.wandou-project\.json$/i,''),payload})).id);
      } finally { projectImportInput.value=''; }
    }),
    exportFile:async payload=>{
      const result=await store.call('export',{id:current.id,payload});
      showToast('已导出到 '+result.file,'success',6500);
    },
    exportCurrent:()=>act(async()=>{ await save(); await exportCurrentProject(); })
  };
}
