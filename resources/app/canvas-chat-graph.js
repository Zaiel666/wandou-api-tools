(() => {
  'use strict';
  if (window.wdInsertChatGroup) return;

  // Keep graph data, undo and media persistence in the host's own canvas.
  let current = null, installed = false, epoch = 0, offIds = new Set(), offGroups = new Set();
  const pending = new Map();
  const ownId = id => typeof id === 'string' && /^wd-turn-[a-f0-9-]+$/.test(id);
  const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const owner = n => n?.wdChat && ownId(n.wdChat.groupId) ? n.wdChat : null;
  function project() {
    try {
      if (document.body?.dataset.canvasReady !== 'true' || !activeProjectId || canvasProjectTransition || canvasRecoveryBlocked) return null;
      return {projectId:activeProjectId, folderId:currentFolderId, key:projectCanvasStorageKey()};
    } catch { return null; }
  }
  window.wdActiveProject = project;
  const visible = n => {
    const data = owner(n);
    return !data || (current?.key === data.key && current.threadId === data.threadId && data.key === projectCanvasStorageKey());
  };
  const matching = turn => nodes.filter(n => visible(n) && owner(n)?.turnId === turn);
  // chatGroupId is the live frame. turnId and threadId always refer to the source message.
  const groups = id => nodes.filter(n => n.chatGroupId === id && owner(n) && visible(n));
  const frameId = n => ownId(n.chatGroupId) && owner(n) ? n.chatGroupId : null;
  const byNode = id => canvas.querySelector('.node[data-id="'+CSS.escape(id)+'"]');
  const size = n => {
    const el = byNode(n.id);
    return {width:el?.offsetWidth || estimatedNodeWidth(n), height:el?.offsetHeight || estimatedNodeHeight(n)};
  };
  function filtered(element, hide) {
    if (!element || element.hasAttribute('data-wd-off') === hide) return;
    element.toggleAttribute('data-wd-off', hide);
    if (element instanceof HTMLElement) element.inert = hide;
  }
  function updateCounts() {
    const frames=canvas.querySelectorAll('.wd-canvas-group[data-group-id^="wd-turn-"]');
    if (!frames.length) return;
    const counts=new Map(),tints=new Map();
    for(const n of nodes)if(frameId(n)&&/^#[0-9a-f]{6}$/i.test(owner(n)?.tint))tints.set(n.chatGroupId,owner(n).tint);
    for(const n of nodes) if(n.type==='result' && frameId(n) && visible(n))
      counts.set(n.chatGroupId,(counts.get(n.chatGroupId)||0)+1);
    for (const el of frames) {
      const count=el.querySelector('[data-group-count]'),label=(counts.get(el.dataset.groupId)||0)+' 张图';
      const tint=tints.get(el.dataset.groupId)||'';
      if(el.style.getPropertyValue('--wd-tint')!==tint)el.style.setProperty('--wd-tint',tint);
      const head=el.querySelector('.wd-canvas-group-head');
      if(head&&!head.title)head.title='拖动移动整组 · 右键更换底色';
      if(count && count.textContent!==label)count.textContent=label;
    }
  }
  function refresh() {
    const off = new Set(), hiddenGroups = new Set();
    for (const n of nodes) {
      const data=owner(n);
      if (!data) continue;
      if (!visible(n)) { off.add(n.id); if(frameId(n))hiddenGroups.add(n.chatGroupId); }
    }
    offIds=off;
    offGroups=hiddenGroups;
    for (const el of canvas.querySelectorAll('.node[data-id]')) filtered(el, off.has(el.dataset.id));
    for (const el of canvas.querySelectorAll('.wd-canvas-group[data-group-id]')) {
      const id = el.dataset.groupId;
      if (!ownId(id)) continue;
      filtered(el,hiddenGroups.has(id));
    }
    for (const [key, entry] of linkElements) filtered(entry.group,key.split(':').some(id=>off.has(id)));
    if (off.has(selectedNodeId)) selectedNodeId=null;
    if (off.has(linkingFrom)||off.has(linkingTo)) {linkingFrom=null;linkingTo=null;updatePendingPort();}
    if (boxSelectedIds.some(id=>off.has(id))) clearBoxSelection();
    if (off.has(activeLightbox?.nodeId)) closeLightbox();
  }

  const turnGap=64, frameGap=112;
  function cluster(list,key) {
    const out=new Map();
    for (const n of list) {
      const id=key(n);
      if (!out.has(id)) out.set(id,[]);
      out.get(id).push(n);
    }
    return [...out.values()];
  }
  function box(list) {
    const b={left:Infinity,top:Infinity,right:-Infinity,bottom:-Infinity};
    for(const n of list){
      const {width,height}=size(n);
      b.left=Math.min(b.left,n.x);b.top=Math.min(b.top,n.y);
      b.right=Math.max(b.right,n.x+width);b.bottom=Math.max(b.bottom,n.y+height);
    }
    return b;
  }
  function put(list) {
    for (const n of list) {
      const el=byNode(n.id);
      if (el) {el.style.left=n.x+'px';el.style.top=n.y+'px';}
    }
  }
  // Each turn owns its reference stack, generator and result stack. Reflow only
  // the supplied cards: inserting a turn must not undo earlier manual placement.
  function arrange(list, origin) {
    const sizes=new Map(list.map(n=>[n,size(n)]));
    let y=origin.y;
    for (const turn of cluster(list,n=>owner(n)?.rootTurn||owner(n)?.turnId||n.id)) {
      const cols=[turn.filter(n=>n.type==='image'),turn.filter(n=>n.type!=='image'&&n.type!=='result'),
        ...cluster(turn.filter(n=>n.type==='result'),n=>owner(n)?.turnId||n.id)];
      const heights=cols.map(col=>col.reduce((h,n,i)=>h+sizes.get(n).height+(i?24:0),0));
      const rowHeight=Math.max(...heights);
      let x=origin.x;
      for(let i=0;i<cols.length;i++){
        if(!cols[i].length)continue;
        let top=y+(rowHeight-heights[i])/2,width=0;
        for(const n of cols[i]){
          n.x=Math.round(x);n.y=Math.round(top);
          const s=sizes.get(n);top+=s.height+24;width=Math.max(width,s.width);
        }
        x+=width+76;
      }
      y+=rowHeight+turnGap;
    }
  }
  // If growth would cover a neighbouring frame, translate the expanding frame
  // by the smallest safe horizontal offset. Keep all relative positions intact.
  function avoidOverlap(list) {
    const group=new Set(list), a=box(list), excluded=[];
    const others=nodes.filter(n=>visible(n)&&!group.has(n)&&n.type!=='selection');
    for(const cells of cluster(others,n=>n.chatGroupId||n)){
      const b=box(cells);
      if(b.bottom+frameGap<=a.top||a.bottom+frameGap<=b.top)continue;
      excluded.push([b.left-frameGap-a.right,b.right+frameGap-a.left]);
    }
    let lo=0,hi=0;
    for(const [l,r] of excluded.sort((a,b)=>a[0]-b[0])) if(l<hi&&r>hi)hi=r;
    if(!hi)return;
    for(const [l,r] of excluded.sort((a,b)=>b[1]-a[1])) if(l<lo&&r>lo)lo=l;
    const delta=-lo<=hi?Math.floor(lo):Math.ceil(hi);
    for(const n of list)n.x+=delta;
  }
  function syncFrame(list) {
    put(list);
    syncChatGroups();
    scheduleDrawLinks();
    refresh();
  }

  function setupTint(){
    const menu=document.createElement('div');
    menu.id='wdTint';menu.hidden=true;menu.role='group';menu.ariaLabel='系列底色';
    const colors=[['默认',''],['竹青','#6fa445'],['湖蓝','#418bd1'],['紫藤','#9368cf'],['杏橙','#dc8a31'],['玫瑰','#d56084']];
    document.body.append(menu);
    const close=()=>{menu.hidden=true;menu.replaceChildren()};
    window.addEventListener('wd-project-leaving',close);
    window.addEventListener('blur',close);
    document.addEventListener('pointerdown',e=>{if(!menu.hidden&&!menu.contains(e.target))close()},true);
    window.addEventListener('keydown',e=>{if(!menu.hidden&&e.key==='Escape'){e.stopImmediatePropagation();close()}},true);
    window.addEventListener('contextmenu',e=>{
      if(e.target.closest('.node,button,input,textarea,[contenteditable],#wdDock,#assistantPanel')||!e.target.closest('.canvas-wrap'))return;
      const el=e.target.closest('.wd-canvas-group')||[...canvas.querySelectorAll('.wd-canvas-group[data-group-id^="wd-turn-"]:not([data-wd-off])')].reverse().find(f=>{
        const r=f.getBoundingClientRect();
        return e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom;
      });
      const id=el?.dataset.groupId;
      if(!ownId(id)||!groups(id).length)return;
      e.preventDefault();e.stopImmediatePropagation();close();
      const old=el.style.getPropertyValue('--wd-tint');
      const title=document.createElement('strong');title.textContent='系列底色';menu.append(title);
      for(const [name,color] of colors){
        const b=document.createElement('button');b.type='button';b.title=b.ariaLabel=name;
        b.setAttribute('aria-pressed',String(old===color));b.style.setProperty('--sample',color||'var(--ui-muted)');
        b.onclick=()=>{
          const list=groups(id);close();
          if(!list.length||color===old)return;
          pushHistory();
          for(const n of list)owner(n).tint=color;
          updateCounts();scheduleCanvasSave();
        };
        menu.append(b);
      }
      menu.hidden=false;
      menu.style.left=Math.max(6,Math.min(innerWidth-menu.offsetWidth-8,e.clientX))+'px';
      menu.style.top=Math.max(6,Math.min(innerHeight-menu.offsetHeight-8,e.clientY))+'px';
      menu.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
    },true);
  }
  function install() {
    if (installed) return;
    const style=document.createElement('style');
    style.textContent=[
      '[data-wd-off],[data-wd-off] *{visibility:hidden!important;pointer-events:none!important}',
      '.canvas .wd-canvas-group[data-group-id^="wd-turn-"]{z-index:auto;pointer-events:none;background:color-mix(in srgb,var(--ui-text) 7%,transparent);border:1.5px solid var(--ui-line);box-shadow:0 6px 18px #00000009}',
      '.canvas .wd-canvas-group[data-group-id^="wd-turn-"] .wd-canvas-group-head{position:relative;z-index:2;pointer-events:auto}',
      'body .wd-canvas-group[data-group-id^="wd-turn-"] :is(.wd-canvas-group-title,.wd-canvas-group-btn,.wd-canvas-group-count){color:var(--ui-text)}',
      '.dark-theme .canvas .wd-canvas-group[data-group-id^="wd-turn-"]{background:color-mix(in srgb,var(--ui-bg) 70%,black);border-color:var(--frame)}'
    ].join('\n');
    document.head.append(style);
    setupTint();
    const members=chatGroupMembers,grid=arrangeChatGroupGrid,all=selectAllCanvasNodes;
    // Geometry-based host actions must not select, snap to, or move an invisible conversation.
    const candidates=selectedCandidateIds,port=getPortCenter,layout=arrangeWorkflowSelection;
    const fit=fitCanvasToContent,commit=commitGroupDragFeedback,sync=syncChatGroups;
    selectedCandidateIds = state => {
      const ids=candidates(state);
      if (offIds.size) for (const id of ids) if (offIds.has(id)) ids.delete(id);
      return ids;
    };
    getPortCenter = (id,side) => offIds.has(id)?null:port(id,side);
    arrangeWorkflowSelection = list => {
      const selected=list.filter(visible);
      if(!selected.length)return;
      const framed=selected.filter(frameId);
      if(!framed.length)return layout(selected);
      const origin=box(selected),other=selected.filter(n=>!frameId(n));
      if(other.length)layout(other);
      let x=other.length?box(other).right+frameGap:origin.left;
      for(const group of cluster(framed,frameId)) {
        arrange(group,{x,y:origin.top});
        x=box(group).right+frameGap;
      }
    };
    fitCanvasToContent = shrink => {
      if (!offIds.size) return fit(shrink);
      if (focus(nodes.filter(n=>visible(n)&&n.type!=='selection'),shrink)) scheduleCanvasSave();
    };
    // Native group membership changes happen before native auto-arrangement.
    // Keep the original message reference, even if the result moves to a different frame.
    commitGroupDragFeedback = n => {
      const hover=activeGroupHover;
      if(hover && n && hover.nodeId===n.id) {
        if(!visible(n)||offGroups.has(hover.groupId)) activeGroupHover=null;
        else if(hover.mode==='enter' && ownId(hover.groupId)){
          const target=groups(hover.groupId)[0], data=owner(target);
          if(!data||n.type!=='result'||!project()||current?.key!==data.key||current.threadId!==data.threadId){
            activeGroupHover=null;
          }else{
            const old=owner(n);
            n.wdChat={...(old||{key:data.key,threadId:data.threadId,turnId:'manual-'+crypto.randomUUID(),manual:true}),
              groupId:hover.groupId,tint:data.tint||''};
          }
        }
      }
      const result=commit(n);
      if(n && owner(n)?.manual && !ownId(n.chatGroupId))delete n.wdChat;
      if(hover) {refresh();updateCounts();}
      return result;
    };
    chatGroupMembers = id => ownId(id) ? groups(id) : members(id).filter(visible);
    syncChatGroups = (...args) => { const result=sync(...args);updateCounts();return result; };
    arrangeChatGroupGrid = (id,...args) => {
      if (!ownId(id)) return grid(id,...args);
      const list=groups(id);
      if(!list.length)return;
      const start=box(list);
      arrange(list,{x:start.left,y:start.top});
      avoidOverlap(list);
      syncFrame(list);
      scheduleCanvasSave();
    };
    let recorded=null;
    // A frame drag and an individual card drag both need a history boundary
    // before the host changes the first coordinate. A plain click adds none.
    window.addEventListener('pointermove',event=>{
      const drag=groupDragState||dragState;
      if(!drag||drag===recorded)return;
      if(event.clientX===drag.startX&&event.clientY===drag.startY)return;
      recorded=drag;
      if(groupDragState){
        if(ownId(drag.groupId))pushHistory();
      }else{
        const target=nodes.find(n=>n.id===drag.id);
        const included=drag.childPositions?.length?new Set(drag.childPositions.map(item=>item.id)):null;
        if(owner(target)||(target?.type==='result'&&nodes.some(frameId))||(included&&nodes.some(n=>included.has(n.id)&&owner(n))))pushHistory();
      }
    },{capture:true,passive:true});
    selectAllCanvasNodes = () => {
      if (!nodes.some(n=>!visible(n))) return all();
      clearBoxSelection();
      boxSelectedIds=nodes.filter(n=>visible(n)&&n.type!=='selection').map(n=>n.id);
      if (!boxSelectedIds.length) return showToast('当前会话没有可选节点');
      selectionFrameMode='all'; selectedNodeId=null;updateSelection();updateGroupSelectionFrame();
    };
    let queued=false;
    const observer = new MutationObserver(()=>{
      if(queued || (!offIds.size && !offGroups.size && !nodes.some(owner)))return;
      queued=true;
      queueMicrotask(()=>{queued=false;refresh()});
    });
    observer.observe(canvas,{childList:true});
    observer.observe(lines,{childList:true});
    installed=true;
  }

  function available() {
    const rect=canvasWrap.getBoundingClientRect();
    const area=canvasFitViewport();
    let left=area.left,top=area.top,right=left+area.width,bottom=top+area.height;
    const dock=document.getElementById('wdDock')?.getBoundingClientRect();
    if (dock?.width && dock.height && dock.bottom>rect.top+top && dock.right>rect.left+left && dock.left<rect.left+right) {
      bottom=Math.min(bottom,dock.top-rect.top-18);
    }
    if (right-left<70 || bottom-top<80) return null;
    return {x:(left+right)/2,y:(top+bottom)/2,width:right-left,height:bottom-top};
  }
  function focus(list,shrink=false) {
    const a=available();
    if (!a || !list.length) return false;
    const elements=list.length>24?new Map([...canvas.querySelectorAll('.node[data-id]')].map(el=>[el.dataset.id,el])):null;
    const boxes=list.map(n=>{
      if (!elements) return {x:n.x,y:n.y,...size(n)};
      const el=elements.get(n.id);
      return {x:n.x,y:n.y,width:el?.offsetWidth||estimatedNodeWidth(n),height:el?.offsetHeight||estimatedNodeHeight(n)};
    });
    const x=Math.min(...boxes.map(n=>n.x))-32, y=Math.min(...boxes.map(n=>n.y))-70;
    const width=Math.max(...boxes.map(n=>n.x+n.width))+32-x;
    const height=Math.max(...boxes.map(n=>n.y+n.height))+32-y;
    const zoom=Math.max(.12,Math.min(1,a.width/width,a.height/height));
    if (shrink && zoom>=view.zoom) return false;
    view.zoom=zoom;
    view.x=a.x-(x+width/2)*view.zoom;
    view.y=a.y-(y+height/2)*view.zoom;
    applyCanvasTransform();syncChatGroups();scheduleDrawLinks();refresh();
    return true;
  }

  window.wdShowThread = threadId => {
    const p=project();
    if (!p) return false;
    install();
    const id=String(threadId??'');
    if (current?.key!==p.key || current.threadId!==id) {
      epoch++;
      if(ownId(groupDragState?.groupId)){groupDragState=null;document.body.classList.remove('no-select');}
      if(ownId(activeGroupHover?.groupId))activeGroupHover=null;
      current={key:p.key,threadId:id};
      if (pendingLinkCreate && nodes.some(n=>n.id===pendingLinkCreate.from&&!visible(n))) pendingLinkCreate=null;
      clearBoxSelection();
    }
    syncChatGroups();refresh();updateSelection();scheduleDrawLinks();
    return true;
  };
  // Compare a redraw with the preceding take without shrinking the whole series.
  function compareTake(list) {
    const first=owner(list[0]);
    if(!first?.rootTurn||!frameId(list[0]))return list;
    const family=groups(frameId(list[0])).filter(n=>owner(n)?.turnId===first.rootTurn||owner(n)?.rootTurn===first.rootTurn);
    const takes=cluster(family,n=>owner(n).turnId),index=takes.findIndex(row=>owner(row[0]).turnId===first.turnId);
    return index>0?takes[index-1].concat(list):list;
  }
  window.wdLocateChatGroup = turnId => {
    const p=project();
    if (!p || current?.key!==p.key || !turnId) return false;
    const list=matching(String(turnId));
    if (!focus(compareTake(list))) return false;
    scheduleCanvasSave();
    return true;
  };

  async function photo(url) {
    if(typeof url!=='string'||!/^data:image\/(?:png|jpe?g|webp|gif|avif|bmp|svg\+xml)[;,]/i.test(url))
      throw Error('需要可读取的本地图片');
    const image = new Image();
    image.src=url;
    try { await image.decode(); } catch { throw Error('图片解码失败，未添加到画布'); }
    const width=image.naturalWidth,height=image.naturalHeight;
    if (!width||!height) throw Error('图片无法显示，未添加到画布');
    const previewUrl=await createPreviewImageUrl(url,320,true).catch(()=>url);
    return {url,previewUrl:previewUrl||url,width,height,mediaType:'image'};
  }
  function receipt(list,saved) {
    const {groupId,threadId,turnId}=owner(list[0]);
    return {id:groupId,groupId,turnId,threadId,nodeIds:list.map(n=>n.id),resultIds:list.filter(n=>n.type==='result').map(n=>n.id),saved};
  }
  async function insert(info,p,version) {
    const {threadId,turnId,prompt,refs,outputs,seriesId,seriesNo}=info;
    const valid=()=>version===epoch && project()?.key===p.key && current?.threadId===threadId && !isApplyingHistory;
    const existing=matching(turnId);
    if (existing.length) {
      focus(existing);
      const saved=await saveCanvasState();
      return valid()?receipt(existing,!!saved):null;
    }
    const [inputs,images]=await Promise.all([Promise.all(refs.map(photo)),Promise.all(outputs.map(photo))]);
    if (!valid()) return null;
    const a=available();
    if (!a) throw Error('画布空间不足，请收起侧栏后再试');
    const groupId='wd-turn-'+(seriesId||crypto.randomUUID());
    if(nodes.some(n=>n.chatGroupId===groupId && (!visible(n)||!owner(n))))return null;
    const previous=groups(groupId), bounds=box(previous);
    let x=previous.length ? bounds.left : (a.x-view.x)/view.zoom-480;
    let y=previous.length ? bounds.bottom+turnGap : (a.y-view.y)/view.zoom-240;
    if(!previous.length){
      const present=nodes.filter(n=>visible(n)&&n.type!=='selection');
      if(present.length)x=Math.max(x,box(present).right+frameGap);
      if(seriesId){
        const framed=present.filter(frameId);
        if(framed.length) {
          y=box(framed).top;
          // Leave room for a later reference column even if a series starts as text only.
          for(const sibling of cluster(framed,frameId))x=Math.max(x,box(sibling).left+1240);
        }
      }
    }
    const title=previous.find(n=>n.chatGroupTitle)?.chatGroupTitle ||
      (seriesId&&seriesNo?'系列 '+seriesNo:'对话创作');
    const source=info.rootTurn&&previous.find(n=>n.type==='generator'&&owner(n).turnId===info.rootTurn&&n.prompt===prompt);
    if(source){
      const row=previous.filter(n=>(owner(n).rootTurn||owner(n).turnId)===info.rootTurn);
      const edge=box(row);
      x=edge.right+76;y=edge.top;
      // Never cover manually moved siblings, including a taller second take.
      if(previous.some(n=>!row.includes(n)&&n.x+size(n).width>x-24))x=bounds.right+76;
    }
    const tag={groupId,threadId,turnId,key:p.key,tint:owner(previous[0])?.tint||'',rootTurn:source?info.rootTurn:undefined};
    const list=[];
    const add=(type,extra)=>{
      const n=createNode(type,x,y,{_deferRender:true,chatGroupId:groupId,chatGroupTitle:title,wdChat:{...tag},...extra});
      list.push(n);return n;
    };
    pushHistory();
    const ref=!source&&inputs.length?add('image',{references:inputs,frameWidth:280}):null;
    const generator=source||add('generator',{prompt,count:images.length,resolution:info.resolution,model:info.model,frameWidth:340});
    if(ref)links.push({from:ref.id,to:generator.id});
    for(const image of images){
      const {url,previewUrl,width,height}=image;
      const result=add('result',{prompt,width,height,mediaUrl:url,fullUrl:url,sourceUrl:url,previewUrl,
        references:[{...image}],model:info.model,resolution:info.resolution,memberOriginal:true,
        frameWidth:Math.max(168,Math.min(320,300*width/height)),pending:false,status:'',title:''});
      links.push({from:generator.id,to:result.id});
    }
    // No asynchronous work between the final identity check and the one graph commit.
    view.x=a.x-(x+450)*view.zoom;view.y=a.y-(y+240)*view.zoom;
    render({skipSave:true});
    arrange(list,{x,y});
    const frame=previous.concat(list);
    if(previous.length)avoidOverlap(frame);
    syncFrame(frame);
    focus(compareTake(list));
    const saved=await saveCanvasState();
    return valid()?receipt(list,!!saved):null;
  }
  window.wdInsertChatGroup = async (options={}) => {
    const p=project();
    const threadId=String(options.threadId??''),turnId=String(options.turnId??'');
    if (!p||!threadId||!turnId||p.projectId!==options.projectId||
        (options.folderId!=null && options.folderId!==p.folderId)||
        (options.projectKey!=null && options.projectKey!==p.key))return null;
    if (!current && !window.wdShowThread(threadId)) return null;
    if (current.key!==p.key || current.threadId!==threadId || isApplyingHistory) return null;
    if (options.seriesId!==undefined && (typeof options.seriesId!=='string'||!uuidV4.test(options.seriesId)))
      throw Error('系列编号无效，未添加到画布。');
    const seriesId=options.seriesId?.toLowerCase();
    const seriesNo=Number.isSafeInteger(options.seriesNo)&&options.seriesNo>0?options.seriesNo:undefined;
    const {refs=[],outputs=[]}=options;
    if(!Array.isArray(refs)||!Array.isArray(outputs)||![1,2].includes(outputs.length))
      throw Error('请选择生成一张或两张图片');
    const key=JSON.stringify([p.key,threadId,turnId,epoch]);
    if(pending.has(key))return pending.get(key);
    const task=insert({threadId,turnId,model:options.model,resolution:options.resolution,rootTurn:uuidV4.test(options.rootTurn)?options.rootTurn:null,prompt:String(options.prompt||''),refs,outputs,seriesId,seriesNo},p,epoch);
    pending.set(key,task);
    try{return await task;}finally{pending.delete(key);}
  };
})();
;
(() => {
  'use strict';
  let toolbar, row, layoutFrame = 0, previous = '', pending;
  const bounds = el => el?.getBoundingClientRect();
  const visible = el => {
    if (!el || el.hidden || el.getAttribute('aria-hidden') === 'true') return null;
    const b = bounds(el);
    return b.width && b.height && getComputedStyle(el).visibility !== 'hidden' ? b : null;
  };
  const px = n => Math.round(n) + 'px';
  function place() {
    layoutFrame = 0;
    const stage = bounds(document.querySelector('.canvas-wrap'));
    if (!stage?.width || !toolbar?.isConnected) return;
    const inset = stage.width < 370 ? 8 : 16;
    const left = stage.left + inset, y = stage.top + 16;
    const dock = visible(document.querySelector('#wdDock'));
    let right = Math.min(innerWidth,stage.right)-inset;
    for (const node of document.querySelectorAll('#assistantPanel,#assistantRailButton,[data-wd-right-panel],.topbar-actions > button')) {
      const box = visible(node);
      if (box && box.top < y+42 && box.bottom > y && box.left > left) right = Math.min(right,box.left-10);
    }
    const width = Math.max(0,right-left);
    const h = row.offsetHeight, w = row.offsetWidth;
    const key = [stage.left,stage.right,width,y,right,w,h,dock?.left,dock?.top,dock?.width].map(Math.round).join(',');
    if (key === previous) return;
    previous = key;
    row.classList.toggle('wd-tools-tight',width < 490);
    row.classList.toggle('wd-tools-narrow',width < 434);
    row.classList.toggle('wd-tools-icons',width < 360);
    row.style.setProperty('--wd-tools-top',px(y));
    row.style.setProperty('--wd-tools-right',px(innerWidth-right));
    row.style.setProperty('--wd-tools-width',px(width));
    // Legacy viewport, selection and ratio menus use the nav's top edge as the lower boundary.
    // Its one-pixel, non-interactive box follows the real composer; the row has its own fixed position.
    toolbar.style.setProperty('--wd-dock-top',px(dock?.top ?? stage.bottom));
    toolbar.style.setProperty('--wd-dock-left',px(dock?.left ?? left));
    toolbar.style.setProperty('--wd-dock-width',px(dock?.width ?? 0));
    document.querySelector('.topbar')?.style.setProperty('--wd-top-space',px(w+Math.max(0,stage.right-right-inset)));
    window.dispatchEvent(new CustomEvent('wd-tools-layout'));
  }
  function schedule() {
    if (!layoutFrame) layoutFrame = requestAnimationFrame(place);
  }
  window.wdToolsRect = () => null; // No bottom tools need clearance from the composer.
  window.wdTopToolsRect = () => row?.isConnected ? bounds(row) : null;
  window.wdSplitTools = function wdSplitTools() {
    if (toolbar?.isConnected) {schedule();return true;}
    const bar = document.querySelector('nav.test-canvas-toolbar');
    const strip = bar?.querySelector('.canvas-scroll-tools');
    const buttons = ['select','select-all','pan'].map(id => strip?.querySelector('[data-tool="'+id+'"]'));
    if (!strip || !buttons.every(Boolean)) {
      if (!pending) {
        pending = new MutationObserver(() => {
          if (document.querySelector('.test-canvas-toolbar .canvas-scroll-tools')) wdSplitTools();
        });
        pending.observe(document.documentElement,{childList:true,subtree:true});
      }
      return false;
    }
    pending?.disconnect();
    pending = null;
    toolbar = bar;
    // Keep the original nav as their common ancestor for its action and selection handlers.
    row = document.createElement('div');
    row.className = 'wd-split-tools';
    const selection = document.createElement('div');
    selection.className = 'wd-selection-tools';
    selection.setAttribute('role','group');
    selection.setAttribute('aria-label','选择与平移');
    selection.append(...buttons);
    strip.prepend(selection);
    strip.append(bar.querySelector('[data-tool="undo"]'),bar.querySelector('[data-tool="redo"]'));
    const fit = strip.querySelector('[data-tool="fit"]');
    const text = document.createElement('span');
    text.className = 'wd-fit-label';
    text.append(...fit.childNodes);
    fit.append(text);
    fit.setAttribute('aria-label',text.textContent);
    fit.title = text.textContent;
    fit.insertAdjacentHTML('afterbegin','<svg class="wd-fit-glyph" aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/></svg>');
    row.append(strip);
    bar.prepend(row);
    bar.classList.add('wd-toolbar-anchor');
    document.body.classList.add('wd-tools-top');
    const size = new ResizeObserver(schedule);
    const attrs = new MutationObserver(schedule);
    const watch = document.querySelectorAll('.canvas-wrap,.sidebar,.topbar-actions,#assistantPanel,#assistantRailButton,[data-wd-right-panel],#wdDock');
    for (const el of watch) {
      size.observe(el);
      attrs.observe(el,{attributes:true,attributeFilter:['style','hidden','aria-hidden','class']});
    }
    size.observe(row);
    for (const el of document.querySelectorAll('body,.app')) attrs.observe(el,{attributes:true,attributeFilter:['class']});
    window.addEventListener('resize',schedule);
    window.visualViewport?.addEventListener('resize',schedule);
    document.addEventListener('transitionend',e=>{
      if (e.target.matches?.('.app,.sidebar,.canvas-wrap,.topbar,#assistantPanel,#assistantRailButton,[data-wd-right-panel]')) schedule();
    });
    place();
    return true;
  };
})();
;
(() => {
  'use strict';
  // Native reference thumbnails already open the full-resolution paint editor.
  // Only add the missing single tap on rendered results and compact overview cards.
  const key = Symbol.for('wd.dock.image-open');
  if (window[key]) return;
  window[key] = true;
  let gesture, lastTap;
  const modifier=e=>e.altKey||e.ctrlKey||e.metaKey||e.shiftKey;
  const blocked='button,input,textarea,select,label,a,video,audio,.port,.node-menu,[data-resize-handle],[data-wd-off]';
  function target(e) {
    const t=e.target;
    if (!(t instanceof Element) || t.closest(blocked)) return null;
    const card=t.closest('.canvas .node[data-id]');
    if (!card) return null;
    if (card.classList.contains('viewport-placeholder')) {
      return card.querySelector('.viewport-node-preview') ? card : null;
    }
    return t.matches('.node.result [data-preview] > img') ? card : null;
  }
  function open(g) {
    if (g.moved || g.project!==projectCanvasStorageKey() || canvasProjectTransition ||
        lightbox.classList.contains('open') || document.querySelector('dialog[open]')) return;
    const card=canvas.querySelector('.node[data-id="'+CSS.escape(g.node.id)+'"]');
    if (!card || card.hasAttribute('data-wd-off') || !nodes.includes(g.node)) return;
    const n=g.node;
    if (n.pending || n.mediaType && n.mediaType!=='image') return;
    if (n.type==='image') {
      const ref=n.references?.[0];
      if(ref?.url) openLightbox(ref.url,{mode:'paint',nodeId:n.id,refIndex:0});
      return;
    }
    const ref=n.references?.[0]?.url;
    const src=n.fullUrl || (n.mediaUrl!==n.previewUrl && n.mediaUrl) || ref || n.sourceUrl || n.mediaUrl || n.previewUrl;
    if(src)openLightbox(src,{mode:'image',nodeId:n.id,downloadSrc:src});
  }
  window.addEventListener('pointerdown',e=>{
    gesture=null;
    if (e.button!==0 || !e.isPrimary || modifier(e)) return;
    const card=target(e);
    if (!card || canvasWrap.classList.contains('test-pan-mode') || portDragState) return;
    const node=nodes.find(n=>n.id===card.dataset.id);
    if (!node || !['image','result'].includes(node.type) || node.pending) return;
    if (boxSelectedIds.length>1 && boxSelectedIds.includes(node.id)) return;
    gesture={node,project:projectCanvasStorageKey(),id:e.pointerId,x:e.clientX,y:e.clientY,
      compact:card.classList.contains('viewport-placeholder')};
  },true);
  function track(e) {
    const g=gesture;
    if (g && e.pointerId===g.id && (modifier(e) || Math.hypot(e.clientX-g.x,e.clientY-g.y)>=6))g.moved=true;
  }
  window.addEventListener('pointermove',track,{capture:true,passive:true});
  window.addEventListener('pointerup',e=>{
    const g=gesture;
    if (!g || g.id!==e.pointerId) return;
    track(e);
    g.released=true;
    // Overview activation replaces the pointer-down DOM node before click.
    // Wait for native drag/selection handlers and skip if click already handled it.
    if (g.compact) requestAnimationFrame(()=>{
      if (gesture!==g) return;
      gesture=null;
      open(g);
    });
  },true);
  // A fast second press lands on the newly opened backdrop. Only swallow it
  // at the previous image tap point, never on a preview control.
  const repeated=e=>lastTap && e.timeStamp-lastTap.time<480 &&
    Math.hypot(e.clientX-lastTap.x,e.clientY-lastTap.y)<6 && lightbox.classList.contains('open');
  window.addEventListener('click',e=>{
    const g=gesture;
    gesture=null;
    if (e.target===lightbox && repeated(e)) { e.stopPropagation(); return; }
    if (g || e.target.closest?.('.canvas .node.image [data-ref-index]'))
      lastTap={time:e.timeStamp,x:e.clientX,y:e.clientY};
    if (!g?.released || g.moved || modifier(e) || e.button!==0 || e.target.closest?.(blocked)) return;
    if (!g.compact && e.target.closest?.('.node')?.dataset.id!==g.node.id) return;
    open(g);
  },true);
  window.addEventListener('dblclick',e=>{
    if (target(e) || (repeated(e) && e.target===lightboxImage)) e.stopPropagation();
  },true);
  const cancel=()=>{gesture=null};
  window.addEventListener('pointercancel',cancel,true);
  window.addEventListener('blur',cancel);
  document.addEventListener('visibilitychange',cancel);
})();
