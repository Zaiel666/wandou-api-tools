(() => {
 'use strict'
 const isDrawing=n=>n?.type==='generator'&&!n.annotationStudio
 const cap=n=>/seedream|豆包/iu.test(n.model)?0:6
 const room=n=>Math.max(0,cap(n)-generatorReferenceItems(n).length)
 const explain=n=>cap(n)?'最多 6 张参考图，含连线图片。':'豆包当前只支持文生图，请切换模型或移除参考图。'
 const notice=(n,free)=>showToast(explain(n)+(free?'本次最多再添加 '+free+' 张。':''))
 function check(n){
  if(generatorReferenceItems(n).length>cap(n)){notice(n,0);return false}
  return true
 }
 function decorate(el,n){
  if(!isDrawing(n))return
  const status=el.querySelector('[data-generator-status]')
  if(status&&!n.memberOrderNeedsReview)status.hidden=true
  const label=el.querySelector('.generator-reference-field .add-thumb'),references=generatorReferenceItems(n)
  if(label){
   label.title=label.ariaLabel='添加参考图 · '+explain(n)
   label.tabIndex=0;label.role='button'
   label.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();label.click()}}
   if(!room(n))label.onclick=e=>{e.preventDefault();notice(n,0)}
   const amount=document.createElement('small')
   amount.className='wd-ref-total';amount.textContent=cap(n)?references.length+'/6':'文生图'
   label.append(amount)
  }
  const button=el.querySelector('button[data-generate]')
  if(!button)return
  const stop=el.querySelector('[data-stop-task]')
  if(stop){
   const footer=stop.parentElement
   stop.title=stop.ariaLabel='停止生成'
   stop.innerHTML='<span class="wd-stop-square" aria-hidden="true"></span>'
   stop.className='wd-red-stop'
   button.after(stop)
   if(footer.classList.contains('canvas-task-actions')&&!footer.querySelector('button'))footer.remove()
  }
 }
 window.wdGenerator={room,notice,check,isDrawing,decorate}
})()
;(() => {
  'use strict'
  const uploading=new WeakMap()
  const fields=['outpaintDirection','outpaintAmount','outpaintCustomInsets','outpaintRatioPreset','outpaintScale']
  const settings=node=>Object.fromEntries(fields.map(k=>[k,node[k]]))
  const read=node=>outpaintInsets(node.outpaintDirection,node.outpaintAmount,node.outpaintCustomInsets)
  const directions=[['horizontal','左右'],['vertical','上下'],['all','四周'],['left','向左'],['right','向右'],['top','向上'],['bottom','向下']]
  const sides=['left','right','top','bottom']
  const near=(a,b)=>Math.abs(a-b)<1e-6
  function sense(s){
    const active=sides.filter(k=>s[k]>.000001)
    if(active.length===1)return active[0]
    if(!near(s.left,s.right)||!near(s.top,s.bottom))return ''
    if(active.length===4&&near(s.left,s.top))return 'all'
    return active.length===2?(s.left?'horizontal':'vertical'):''
  }
  function direct(node,key,factor){
    const d=key==='top'||key==='bottom'?'vertical':sides.includes(key)?'horizontal':key
    const amount=Math.round((factor-1)*100)
    const insets=sides.includes(key)?{left:0,right:0,top:0,bottom:0,[key]:factor-1}:outpaintInsets(d,amount)
    Object.assign(node,{outpaintDirection:d,outpaintAmount:amount,outpaintScale:factor,outpaintRatioPreset:'',outpaintCustomInsets:insets})
  }
  function scale(node,ref,factor,insets){
    if(node.outpaintRatioPreset){
      node.outpaintCustomInsets=outpaintRatioInsets(ref,node.outpaintRatioPreset,factor,insets)
    }else{
      // Absolute multiplier of the original image; never compound the previous scale.
      const total=Math.max(insets.left+insets.right,insets.top+insets.bottom)
      if(!total)return direct(node,node.outpaintDirection,factor)
      node.outpaintCustomInsets=Object.fromEntries(sides.map(k=>[k,(factor-1)*insets[k]/total]))
    }
    node.outpaintScale=factor
    node.outpaintAmount=Math.round((factor-1)*100)
  }
  const project=()=>document.body.dataset.ps==='true'?'ps':(!canvasProjectTransition&&!canvasRecoveryBlocked&&activeProjectId)
  function sourceCheck(node,reference){
    const candidates=()=>[node,...getInputMediaList(node.id)]
    const owner=candidates().find(n=>n.references?.some(r=>r.url===reference.url)||[n.mediaUrl,n.fullUrl].includes(reference.url))
    const original=owner?.references?.find(r=>r.url===reference.url)
    // The storage pipeline may replace a data URL with an equivalent runtime blob.
    return ()=>{
      const current=outpaintSourceReference(node)
      if(!current||owner&&!candidates().includes(owner))return false
      if(current.url===reference.url)return true
      return Boolean(original&&owner.references?.includes(original)&&original.url===current.url)
    }
  }
  function editor(dialog,owner,node,reference,repaint,projectId){
    const validSource=sourceCheck(owner,reference)
    const find=selector=>dialog.querySelector(selector)
    const head=find('.outpaint-editor-head'), tools=find('.outpaint-editor-tools'), complete=find('[data-outpaint-close]')
    head.insertAdjacentHTML('beforeend','<span>原图 '+reference.width+' × '+reference.height+' px</span>')
    const group=document.createElement('div')
    group.className='wd-op-directions'
    group.setAttribute('role','group');group.setAttribute('aria-label','扩展方向')
    for(const [key,label] of directions){
      const btn=document.createElement('button')
      btn.type='button';btn.textContent=label;btn.dataset.outpaintDirection=key
      btn.onclick=()=>{
        const factor=[1.25,1.5,2].includes(node.outpaintScale)?node.outpaintScale:1.5
        direct(node,key,factor)
        repaint()
      }
      group.append(btn)
    }
    const heading=text=>{const title=document.createElement('strong');title.textContent=text;return title}
    const scales=find('.outpaint-scales'), ratios=find('.outpaint-ratios')
    scales.querySelector('span').remove()
    scales.setAttribute('aria-label','扩展倍率'); scales.title='基于原图尺寸调整，重复点击不会累加'
    const readout=document.createElement('div')
    readout.className='wd-op-measure'
    const hint=document.createElement('div')
    hint.className='wd-op-hint'
    hint.textContent='拖动原图调整位置，拖动边框调整范围'
    const summary=document.createElement('div')
    summary.className='wd-op-summary'
    summary.setAttribute('role','status')
    summary.append(hint,readout)
    const actions=document.createElement('div')
    actions.className='wd-op-actions'
    const cancel=document.createElement('button')
    cancel.type='button';cancel.textContent='取消';cancel.dataset.opCancel=''
    cancel.onclick=()=>dialog.close()
    actions.append(cancel,complete)
    tools.replaceChildren(heading('扩展方向'),group,heading('扩展倍率'),scales,heading('画布比例'),ratios,heading('输出尺寸'),find('.outpaint-dimensions'),actions)
    tools.before(summary)
    const onLeave=()=>dialog.close()
    window.addEventListener('wd-project-leaving',onLeave)
    return {
      update(frame,insets){
        const selected=node.outpaintRatioPreset?'':sense(insets)
        for(const btn of group.children)btn.setAttribute('aria-pressed',String(btn.dataset.outpaintDirection===selected))
        const extra=[frame.x,frame.targetWidth-frame.x-frame.originalWidth,frame.y,frame.targetHeight-frame.y-frame.originalHeight]
        const changed=frame.originalWidth!==reference.width||frame.originalHeight!==reference.height
        readout.textContent=['左','右','上','下'].map((label,i)=>label+' '+extra[i]).join('  ·  ')+' px'
        hint.textContent=changed?'超过 6144 px，原图将等比缩至 '+frame.originalWidth+' × '+frame.originalHeight+' px':'拖动原图调整位置，拖动边框调整范围'
      },
      commit(){
        if(projectId!==activeProjectId||!nodes.includes(owner)||!project()||!validSource()){
          showToast('原图或项目已变化，请重新打开扩图','error')
          return true
        }
        if(JSON.stringify(settings(owner))!==JSON.stringify(settings(node))){
          pushHistory()
          Object.assign(owner,settings(node))
          render()
        }
        return true
      },
      dispose(){window.removeEventListener('wd-project-leaving',onLeave)}
    }
  }
  function card(root,node,source,frame){
    if(!source){
      const empty=root.querySelector('.outpaint-empty-preview')
      empty.setAttribute('role','button');empty.tabIndex=0;empty.setAttribute('aria-label','上传需要扩展的图片')
      // The native card captures the pointer for node drags. Keep empty-area clicks on the file chooser.
      empty.addEventListener('pointerdown',e=>e.stopPropagation())
      const trigger=()=>root.querySelector('[data-outpaint-upload]').click()
      empty.addEventListener('click',e=>{if(!e.target.closest('label,input'))trigger()})
      empty.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();trigger()}})
    }else{
      const label=directions.find(([key])=>key===sense(read(node)))?.[1]
      const caption=root.querySelector('.outpaint-frame-caption')
      if(label&&!node.outpaintRatioPreset)caption.textContent=label+'扩展 · '+frame.targetWidth+' × '+frame.targetHeight+' px'
      if(source.width&&source.height&&(frame.originalWidth!==source.width||frame.originalHeight!==source.height)){
        caption.textContent+=' · 原图等比缩至 '+frame.originalWidth+' × '+frame.originalHeight+' px'
      }
    }
  }
  function refresh(node){
    const el=canvas.querySelector('.node.outpaint[data-id="'+CSS.escape(node.id)+'"] [data-generate]')
    if(el){window.WandouCanvasPricing?.repaint?.();if(uploading.has(node))el.disabled=true}
  }
  async function replace(node,files){
    const key=project()
    if(!key||!nodes.includes(node)||imageGenerationJobs.has(node.id))return
    const claim={}
    uploading.set(node,claim)
    const current=()=>key===project()&&nodes.includes(node)&&uploading.get(node)===claim
    const draft={type:'outpaint'}
    refresh(node)
    try{
      const ok=await replaceFilesInNode(draft,files)
      if(!current())return
      if(!ok)return showToast('无法读取图片，请选择其他图片。','error')
      pushHistory()
      Object.assign(node,draft,{outpaintSourceUrl:'',outpaintCustomInsets:null,outpaintRatioPreset:'',outpaintScale:1.5,
        outpaintDirection:'horizontal',outpaintAmount:50,status:''})
      render()
    }catch{
      if(current())showToast('读取失败，已保留原图，请重试。','error')
    }finally{
      if(uploading.get(node)===claim){uploading.delete(node);if(nodes.includes(node))refresh(node)}
    }
  }

  window.wdOutpaint={replace,editor,card,scale,uploading}
})()
