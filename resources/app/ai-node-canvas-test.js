/* Reuse production handlers; this layer only rearranges their existing elements. */
(() => {
  const originalRenderNode = renderNode;
  // Remember UI state only, so re-renders do not replay success/selection effects.
  // No listeners dispatch actions: the original controls remain authoritative.
  const motionState = new Map();
  const refinePulse = new Map();
  const decorateMotion = (element, node) => {
    element.querySelectorAll('.node-menu button,.prompt-corner-tools button,.node-select-trigger,[data-generate],.test-stepper button').forEach(button => button.classList.add('test-motion-button'));
    const key = node.id || element.dataset.id;
    const previous = key ? motionState.get(key) : null;
    const favorite = element.querySelector('.node-menu [data-favorite]');
    if (favorite) {
      favorite.setAttribute('aria-pressed', String(!!node.favorite));
      if (previous && previous.favorite !== !!node.favorite) favorite.classList.add('test-motion-toggled');
    }
    const count = Number(node.count || 1);
    const output = element.querySelector('.test-stepper output');
    if (output && previous && previous.count !== count) {
      output.classList.add(count > previous.count ? 'test-count-up' : 'test-count-down');
    }
    if (key) {
      for (const [selector, property] of [['[data-auto-split-toggle]', 'autoSplit'], ['[data-transparent-background-toggle]', 'transparentBackground']]) {
        if (previous && previous[property] !== !!node[property]) element.querySelector(selector)?.classList.add('test-switch-changed');
      }
      motionState.set(key, {favorite:!!node.favorite, count, autoSplit:!!node.autoSplit, transparentBackground:!!node.transparentBackground});
      // Bound memory even after many deleted nodes or project switches.
      if (motionState.size > 2000) motionState.delete(motionState.keys().next().value);
    }
    return element;
  };
  const icon = (name, color = '') => {
    const image = document.createElement('img');
    image.className = 'ui-icon' + (color ? ' ' + color : '');
    image.src = './assets/canvas-ui-icons/' + name + '.svg';
    image.alt = '';
    image.setAttribute('aria-hidden', 'true');
    image.draggable = false;
    return image;
  };
  const labelButton = (button, text, name, iconOnly = false) => {
    if (!button) return;
    button.replaceChildren(icon(name));
    const label = document.createElement('span');
    label.textContent = text;
    if (!iconOnly) button.append(label);
    button.title = text;
    button.setAttribute('aria-label', text);
  };
  // Adapted visual details from Lucian #002/#013; see third-party notice.
  // Keep the real button and its existing action handler, never a demo timer.
  const decorateGenerate = button => {
    if (!button || button.classList.contains('test-generate')) return;
    const label = document.createElement('span');
    label.className = 'test-generate-label';
    label.textContent = button.textContent.trim();
    const fill = document.createElement('span');
    fill.className = 'test-generate-fill';
    fill.setAttribute('aria-hidden', 'true');
    const orb = document.createElement('span');
    orb.className = 'test-generate-orb';
    orb.setAttribute('aria-hidden', 'true');
    orb.innerHTML = '<svg viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6"/></svg><svg viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6"/></svg>';
    button.replaceChildren(fill, label, orb);
    button.classList.add('test-generate');
    const reset = () => { label.style.translate = orb.style.translate = '0px 0px'; };
    button.addEventListener('pointermove', event => {
      if (button.disabled || button.classList.contains('generating') || event.pointerType !== 'mouse' || !window.matchMedia?.('(hover:hover) and (pointer:fine)').matches || window.matchMedia?.('(prefers-reduced-motion:reduce)').matches) { reset(); return; }
      const rect = button.getBoundingClientRect();
      const scale = rect.width / button.offsetWidth || 1;
      const dx = (event.clientX - rect.left - rect.width / 2) / scale;
      const dy = (event.clientY - rect.top - rect.height / 2) / scale;
      // Interior parallax only: the canvas button's hit target must stay still.
      label.style.translate = `${Math.max(-4, Math.min(4, dx * .05))}px ${Math.max(-2, Math.min(2, dy * .08))}px`;
      orb.style.translate = `${Math.max(-3, Math.min(3, dx * .1))}px ${Math.max(-2, Math.min(2, dy * .14))}px`;
    });
    button.addEventListener('pointerleave', reset);
    button.addEventListener('pointercancel', reset);
    const press = event => {
      if (button.disabled || button.classList.contains('generating') || (event.type === 'pointerdown' && event.button !== 0) || (event.type === 'keydown' && !['Enter', ' '].includes(event.key))) return;
      button.classList.add('test-generate-fired');
    };
    button.addEventListener('pointerdown', press);
    button.addEventListener('keydown', press);
    orb.addEventListener('animationend', () => button.classList.remove('test-generate-fired'));
  };
  const decorateSwitches = (element, node) => {
    for (const [selector, property, name] of [['[data-auto-split-toggle]', 'autoSplit', '自动拆分'], ['[data-transparent-background-toggle]', 'transparentBackground', '透明背景']]) {
      const button = element.querySelector(selector);
      if (!button) continue;
      button.classList.add('test-switch');
      button.setAttribute('role', 'switch');
      const enabled = !!node[property] && !(property === 'transparentBackground' && button.disabled);
      button.setAttribute('aria-checked', String(enabled));
      button.setAttribute('aria-label', name);
      const stateText = enabled ? '开启' : '未开启';
      button.title = button.disabled ? (property === 'autoSplit' ? '当前输出格式仅支持单次生成' : '当前模型不支持透明背景') : `${name}：${stateText}`;
      button.innerHTML = '<span class="test-switch-knob" aria-hidden="true"><svg viewBox="0 0 24 24"><path class="test-switch-off" d="M7.5 7.5l9 9M16.5 7.5l-9 9"/><path class="test-switch-on" d="M5.5 12.5l4.5 4.5 8.5-9"/></svg></span>';

    }
    const hint = element.querySelector('.auto-split-hint');
    if (hint) { hint.title = hint.textContent; hint.textContent = '拆分 1–99 张 · 独立提示词'; }
    const transparentLabel = element.querySelector('.transparent-background-row > label');
    if (transparentLabel) transparentLabel.textContent = '透明背景';
    if (node.type === 'generator') {
      const left = element.querySelector('.transparent-background-row');
      const right = element.querySelector('.auto-split-row');
      if (left && right && !element.querySelector('.test-generator-options')) {
        const group = document.createElement('div');
        group.className = 'test-generator-options';
        left.before(group);
        group.append(left, right);
      }
    }
  };
  const decorateMediaFrame = (element, node) => {
    const pendingMedia = node.type === 'result' && !!node.pending && !['audio','text'].includes(node.mediaType);
    element.classList.toggle('test-pending-media', pendingMedia || Boolean(node.receivingImageUrl));
    if (pendingMedia) {
      const loading = element.querySelector('.loading-state');
      if (loading) {
        loading.setAttribute('role','status');loading.setAttribute('aria-live','polite');
        loading.innerHTML='<span class="test-pea-loader" aria-hidden="true">' +
          '<svg class="pea-pixel-svg" viewBox="0 0 16 18" shape-rendering="crispEdges">' +
            '<g class="pea-sprout">' +
              '<rect x="7" y="1" width="2" height="1" fill="#6CC430"/>' +
              '<rect x="9" y="0" width="2" height="2" fill="#8CE248"/>' +
              '<rect x="7" y="2" width="2" height="2" fill="#6CC430"/>' +
            '</g>' +
            '<g class="pea-body">' +
              '<rect x="4" y="4" width="8" height="1" fill="#8CE248"/>' +
              '<rect x="3" y="5" width="10" height="7" fill="#9EEB5E"/>' +
              '<rect x="4" y="5" width="3" height="2" fill="#C9F799"/>' +
              '<rect x="4" y="12" width="8" height="1" fill="#8CE248"/>' +
              '<g class="pea-eyes">' +
                '<rect x="5" y="8" width="2" height="2" fill="#191B26"/>' +
                '<rect x="9" y="8" width="2" height="2" fill="#191B26"/>' +
                '<rect x="5" y="8" width="1" height="1" fill="#FFFFFF"/>' +
                '<rect x="9" y="8" width="1" height="1" fill="#FFFFFF"/>' +
              '</g>' +
              '<rect x="4" y="10" width="2" height="1" fill="#FF9BB3"/>' +
              '<rect x="10" y="10" width="2" height="1" fill="#FF9BB3"/>' +
              '<rect x="7" y="10" width="2" height="1" fill="#3B6E18"/>' +
              '<rect x="4" y="13" width="8" height="2" fill="#F4F6FA"/>' +
              '<rect x="5" y="15" width="2" height="2" fill="#9EEB5E"/>' +
              '<rect x="9" y="15" width="2" height="2" fill="#9EEB5E"/>' +
            '</g>' +
          '</svg>' +
          '<span class="pea-shadow"></span>' +
        '</span>';
      }
    }
    if (node.type === 'result' && !['video','audio','text'].includes(node.mediaType)) {
      element.classList.add('test-image-result');
    }
    if (node.type === 'image') {
      element.querySelectorAll('[data-remove-ref]').forEach(button => {
        button.title = '移除此参考图（保留节点）';
        button.setAttribute('aria-label', button.title);
      });
      element.querySelectorAll('[data-reference-upload-trigger]').forEach(button => {
        button.title = '添加参考图片';
        button.setAttribute('aria-label', button.title);
      });
    }
    const reference = node.type === 'image' && element.querySelector('.single-reference .thumb > img');
    const result = node.type === 'result' && element.querySelector('.preview > img');
    const image = reference || result;
    if (!image) return;
    element.classList.add('test-fitted-media');
    element.style.minHeight = '0px';
    // Remove the reference renderer's inline 100% height. Intrinsic image height
    // fits even very tall/wide files and previously saved square node frames.
    image.style.height = 'auto';
    image.style.borderRadius = '0';
    if (reference) {
      const ref = node.references?.[0];
      const width = Number(ref?.width || node.width), height = Number(ref?.height || node.height);
      image.style.aspectRatio = width > 0 && height > 0 ? 'auto ' + width + ' / ' + height : 'auto 1 / 1';
    }
    const sync = () => {
      if (reference && typeof positionReferenceCommentMarkers === 'function') positionReferenceCommentMarkers(reference.parentElement);
      if (typeof scheduleDrawLinks === 'function') scheduleDrawLinks();
    };
    image.addEventListener('load', sync);
    if (image.complete) sync();
  };
  const fitImageResize = (startWidth, startHeight, dx, dy, corner, ratio) => {
    const horizontal = corner.includes('w') ? -dx : dx;
    const vertical = (corner.includes('n') ? -dy : dy) * ratio;
    const change = Math.abs(horizontal) >= Math.abs(vertical) ? horizontal : vertical;
    const width = Math.max(160, Math.round(startWidth + change));
    return {width, height:(width - 2) / ratio + 2};
  };
  // Keep the original controls and listeners as the single source of truth.
  let activeResolutionPicker = null;
  let resolutionPickerId = 0;
  const closeResolutionPicker = () => {
    if (!activeResolutionPicker) return;
    activeResolutionPicker.classList.remove('open');
    activeResolutionPicker.querySelector('.node-select-trigger').setAttribute('aria-expanded', 'false');
    activeResolutionPicker = null;
  };
  document.addEventListener('pointerdown', event => {
    if (activeResolutionPicker && !activeResolutionPicker.contains(event.target)) closeResolutionPicker();
  }, true);
  const compactResolution = (row, selector, label, nativeSelect = null) => {
    if (!row) return;
    const options = [...(nativeSelect ? nativeSelect.options : row.querySelectorAll(selector))];
    const valueOf = option => nativeSelect ? option.value : option.getAttribute(selector.slice(1, -1));
    const isSelected = option => nativeSelect ? option.selected : option.classList.contains('active');
    const select = nativeSelect || document.createElement('select');
    select.setAttribute('aria-label', label);
    if (!nativeSelect) options.forEach(button => {
      const option = document.createElement('option');
      option.textContent = button.textContent;
      option.value = button.getAttribute(selector.slice(1, -1));
      option.selected = button.classList.contains('active');
      option.disabled = button.disabled;
      select.append(option);
    });
    select.disabled = select.disabled || options.length === 0 || options.every(button => button.disabled);
    // Retain the value adapter for original handlers, but never show an OS popup.
    select.hidden = true;
    select.tabIndex = -1;
    if (!nativeSelect) select.addEventListener('change', () => {
      const target = options.find(button => button.getAttribute(selector.slice(1, -1)) === select.value);
      if (target && !target.disabled) target.click();
    });
    const choices = nativeSelect ? null : row.querySelector('.choice-options');
    if (choices) (choices.parentElement === row ? choices : choices.parentElement).hidden = true;
    row.append(select);
    const picker = document.createElement('div');
    picker.className = 'node-select test-resolution-picker';
    if (nativeSelect?.dataset.imageOption) picker.dataset.imageOptionPicker = nativeSelect.dataset.imageOption;
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'node-select-trigger';
    trigger.setAttribute('aria-label', label);
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.disabled = select.disabled;
    const selected = options.find(isSelected) || options[0];
    const caption = document.createElement('span');
    caption.textContent = selected?.textContent || '无可用选项';
    trigger.append(caption, icon('chevron-down'));
    const menu = document.createElement('div');
    menu.className = 'node-select-menu test-resolution-menu';
    menu.id = 'test-resolution-' + (row.closest('.node')?.dataset.id || ++resolutionPickerId) + '-' + selector.replace(/[^a-z-]/g, '');
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-label', label);
    trigger.setAttribute('aria-controls', menu.id);
    options.forEach(original => {
      const choice = document.createElement('button');
      choice.type = 'button';
      choice.className = 'node-select-option';
      choice.setAttribute('role', 'option');
      choice.setAttribute('aria-selected', String(original === selected));
      choice.classList.toggle('active', original === selected);
      choice.disabled = original.disabled;
      choice.tabIndex = -1;
      choice.dataset.resolutionValue = valueOf(original);
      choice.textContent = original.textContent;
      choice.addEventListener('click', event => {
        event.stopPropagation();
        if (choice.disabled) return;
        closeResolutionPicker();
        caption.textContent = original.textContent;
        [...menu.children].forEach(item => {
          item.classList.toggle('active', item === choice);
          item.setAttribute('aria-selected', String(item === choice));
        });
        const selectedOption = [...select.options].find(option => option.value === choice.dataset.resolutionValue);
        if (selectedOption) selectedOption.selected = true;
        select.dispatchEvent(new window.Event('change', {bubbles:true}));
        // Real handlers may replace the node: focus its new trigger if so.
        (document.getElementById(menu.id)?.previousElementSibling || (picker.isConnected ? trigger : null))?.focus();
      });
      menu.append(choice);
    });
    const open = () => {
      closeResolutionPicker();
      if (typeof closeNodeSelects === 'function') closeNodeSelects();
      activeResolutionPicker = picker;
      picker.classList.add('open');
      trigger.setAttribute('aria-expanded', 'true');
      const rect = trigger.getBoundingClientRect?.();
      picker.classList.toggle('open-up', !!rect && window.innerHeight - rect.bottom < 150 && rect.top > window.innerHeight - rect.bottom);
      (menu.querySelector('[aria-selected=true]:not(:disabled)') || menu.querySelector('button:not(:disabled)'))?.focus();
    };
    trigger.addEventListener('click', event => {
      event.stopPropagation();
      if (!trigger.disabled) picker.classList.contains('open') ? closeResolutionPicker() : open();
    });
    picker.addEventListener('pointerdown', event => event.stopPropagation());
    menu.addEventListener('wheel', event => event.stopPropagation(), {passive:true});
    picker.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeResolutionPicker(); trigger.focus(); return; }
      if (event.key === 'Tab') { closeResolutionPicker(); return; }
      if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
      event.preventDefault();event.stopPropagation();
      if (!picker.classList.contains('open')) { if (!trigger.disabled) open(); return; }
      const enabled = [...menu.querySelectorAll('button:not(:disabled)')];
      const index = enabled.indexOf(event.target);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? enabled.length-1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + enabled.length) % enabled.length;
      enabled[next]?.focus();
    });
    picker.append(trigger, menu);
    row.append(picker);
    return select;
  };
// Use the original model, ratio, resolution and count actions. Only their presentation changes.
const drawingIcons=["<rect x=\"2\" y=\"2\" width=\"8\" height=\"2\"></rect><rect x=\"2\" y=\"5\" width=\"8\" height=\"2\" opacity=\"0.75\"></rect><rect x=\"2\" y=\"8\" width=\"8\" height=\"2\" opacity=\"0.5\"></rect>","<rect x=\"2\" y=\"1\" width=\"8\" height=\"10\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"></rect><rect x=\"4\" y=\"3\" width=\"4\" height=\"2\"></rect><rect x=\"4\" y=\"6\" width=\"4\" height=\"1.5\"></rect>","<rect x=\"5\" y=\"1\" width=\"2\" height=\"2\"></rect><rect x=\"5\" y=\"9\" width=\"2\" height=\"2\"></rect><rect x=\"1\" y=\"5\" width=\"2\" height=\"2\"></rect><rect x=\"9\" y=\"5\" width=\"2\" height=\"2\"></rect><rect x=\"4\" y=\"4\" width=\"4\" height=\"4\"></rect>"]
const drawingNames={
 'gemini-nano-banana-3':['Banana','Nano Banana 3'],
 'gpt-image-2.6-flare':['Image','GPT Image 2.6 Flare'],
 'gpt-image-2.6-sunburst':['Image','GPT Image 2.6 Sunburst'],
 'seedream-5.5':['Seedream','Seedream 5.5']
}
function labelDrawingModel(host,model){
 const trigger=host.querySelector('[data-node-select-toggle]')
 function label(button,id,short){
  const name=button.querySelector('.model-value-label > span:last-child')
  if(!name)return
  const value=drawingNames[id]||[name.textContent,name.textContent]
  if(name.textContent!==value[short?0:1])name.textContent=value[short?0:1]
  button.title=value[1]
  button.setAttribute('aria-label',(short?'模型，当前选择':'')+value[1])
 }
 label(trigger,model,true)
 for(const option of host.querySelectorAll('[data-node-model]'))label(option,option.dataset.nodeModel,false)
}
function installDrawingControls(element,node,settings,ratio,resolution,count,stepper){
 const model=element.querySelector('[data-canvas-picker]')
 if(!model)return
 const row=model.closest('.form-row')
 row.querySelector(':scope > label')?.remove()
 settings.prepend(row)
 settings.dataset.wdParams=''
 row.dataset.param='model';ratio.dataset.param='ratio';resolution.dataset.param='resolution';count.dataset.param='quantity'
 settings.setAttribute('role','group')
 settings.setAttribute('aria-label','绘图参数')
 labelDrawingModel(model,node.model)

 for(const source of [ratio,resolution,count]){
  source.dataset.wdSource=''
  source.inert=true
 }
 for(const select of element.querySelectorAll('select[data-image-option]')){
  const original=select.closest('.form-row')
  original.dataset.wdSource=''
  original.inert=true
 }
 const png=element.querySelector('[data-image-format=png]')
 if(png)png.textContent='图片'
 const trigger=document.createElement('button')
 trigger.type='button'
 trigger.dataset.wdSummary=''
 trigger.setAttribute('aria-haspopup','dialog')
 trigger.setAttribute('aria-expanded','false')
 trigger.setAttribute('aria-controls','wdDrawingPanel')
 settings.append(trigger)
 element.querySelector('.prompt-field-wrap').append(settings)
 window.wdEnhancePromptRow?.(element)
 captionDrawingSettings(element,node)
 trigger.addEventListener('click',e=>{
  e.stopPropagation()
  if(parameterPopup?.button===trigger)dismissDrawingMenu(true)
  else openDrawingPanel(element,node,trigger)
 })
 trigger.addEventListener('keydown',e=>{
  if(!['ArrowDown','ArrowUp'].includes(e.key))return
  e.preventDefault();e.stopPropagation();trigger.click()
 })
 for(const b of element.querySelectorAll('.test-switch')){
  b.addEventListener('click',e=>{
   if(e.detail!==0)return
   queueMicrotask(()=>drawingCard(node)?.querySelector('[aria-label="'+b.getAttribute('aria-label')+'"]')?.focus({preventScroll:true}))
  },true)
 }
 const tools=element.querySelectorAll('.prompt-corner-tools > .prompt-corner-button')
 tools.forEach((b,i)=>{
  if(i>=drawingIcons.length)return
  const original=b.querySelector('svg,img.ui-icon')
  if(original){
   const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
   original.replaceWith(svg)
   svg.setAttribute('aria-hidden','true')
   svg.setAttribute('viewBox','0 0 12 12')
   svg.setAttribute('class','wd-tool-glyph')
   svg.setAttribute('shape-rendering','crispEdges')
   svg.innerHTML=drawingIcons[i]
  }
  if(b.hasAttribute('data-prompt-refine-open')){
   b.classList.replace('test-refine-button','wd-polish')
   const label=b.querySelector('.test-refine-label')
   if(label)label.textContent='AI 润色'
  }
 })

 const button=model.querySelector('[data-node-select-toggle]')
 const menu=model.querySelector('.node-select-menu')
 menu.classList.add('wd-parameter-menu')
 menu.setAttribute('popover','manual')
 menu.id='wd-'+node.id+'-model'
 button.setAttribute('aria-controls',menu.id)
 // Native click listeners are installed first and own selection and history.
 button.addEventListener('click',()=>{
  labelDrawingModel(model,node.model)
  if(!model.classList.contains('open')){dismissDrawingMenu();return}
  if(parameterPopup)dismissDrawingMenu()
  parameterPopup={model,menu,button,node}
  placeDrawingMenu()
  const selected=menu.querySelector('[aria-selected=true]')
  if(selected&&menu.scrollHeight>menu.clientHeight)menu.scrollTop=Math.max(0,selected.offsetTop-menu.clientHeight/2)
 })
 model.addEventListener('keydown',event=>{
  if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return
  event.preventDefault();event.stopPropagation()
  if(!model.classList.contains('open'))button.click()
  moveDrawingFocus(menu,event.key)
 })
 menu.addEventListener('click',e=>{
  if(!e.target.closest('[data-node-model]'))return
  if(parameterPopup?.model===model)queueMicrotask(()=>{
   if(parameterPopup?.model===model)dismissDrawingMenu(true)
   requestAnimationFrame(()=>{
    if(document.activeElement===document.body)drawingCard(node)?.querySelector('[data-canvas-picker] [data-node-select-toggle]')?.focus({preventScroll:true})
   })
  })
 },true)
}
function drawingCard(node){
 return canvas.querySelector('.node[data-id="'+CSS.escape(node.id)+'"]')
}
function drawingAspect(value,span,scale=18){
 const ratio=String(value).match(/^(\d+):(\d+)/)
 const label=ratio?ratio[0]:value==='自定义尺寸'?'自定义':'自适应'
 const icon=document.createElement('i')
 icon.setAttribute('aria-hidden','true')
 if(!ratio)icon.className='auto'
 let w=Number(ratio?.[1])||1,h=Number(ratio?.[2])||1
 icon.style.width=Math.max(4,Math.round(scale*w/Math.max(w,h)))+'px'
 icon.style.height=Math.max(4,Math.round(scale*h/Math.max(w,h)))+'px'
 span.append(icon)
 return label
}
function captionDrawingSettings(element,node){
 const button=element.querySelector('[data-wd-summary]')
 const details=[]
 button.replaceChildren()
 const add=(s,description)=>{
  const span=document.createElement('span')
  span.textContent=s
  button.append(span)
  details.push(description)
 }
 if(!element.querySelector('.image-ratio-row').hidden){
  const label=drawingAspect(node.ratio,button,13)
  add(label,label==='自定义'?'自定义 '+(node.customWidth||1920)+' × '+(node.customHeight||1080)+' 像素':label==='自适应'?label:node.ratio)
 }
 if(!element.querySelector('.resolution-row').hidden)add(node.resolution,'分辨率 '+node.resolution)
 if(node.autoSplit)add('自动','自动拆分')
 else add((node.count||1)+' 张','生成 '+(node.count||1)+' 张')
 button.append(icon('chevron-down'))
 button.title='绘图参数 · '+details.join(' · ')
 button.setAttribute('aria-label',button.title)
}
function moveDrawingFocus(group,key){
 const buttons=[...group.querySelectorAll('button:not(:disabled)')]
 if(!buttons.length)return
 const i=buttons.indexOf(document.activeElement)
 const step=key==='ArrowLeft'?-1:key==='ArrowRight'?1:(key==='ArrowUp'?-1:1)*(Number(group.dataset.columns)||1)
 const index=key==='Home'?0:key==='End'?buttons.length-1:i<0?
  Math.max(0,buttons.findIndex(o=>o.matches('[aria-selected=true],[aria-pressed=true]'))):
  (i+step+buttons.length)%buttons.length
 buttons[index].focus({preventScroll:true})
 const list=buttons[index].closest('.wd-parameter-menu, #wdDrawingPanel')
 if(list){const item=buttons[index].getBoundingClientRect(),bounds=list.getBoundingClientRect();list.scrollTop+=item.top<bounds.top?item.top-bounds.top:Math.max(0,item.bottom-bounds.bottom)}
}
let parameterPopup
function dismissDrawingMenu(restore=false){
 const state=parameterPopup
 if(!state)return
 const {model,menu,button,node}=state
 if(menu.contains(document.activeElement)&&document.activeElement.dataset.dimension){
  document.activeElement.dispatchEvent(new Event('change',{bubbles:true}))
 }
 parameterPopup=null
 if(menu.matches(':popover-open'))menu.hidePopover()
 if(model)model.classList.remove('open')
 else menu.remove()
 button.setAttribute('aria-expanded','false')
 const target=drawingCard(node)?.querySelector(model?'[data-canvas-picker] [data-node-select-toggle]':'[data-wd-summary]')
 target?.setAttribute('aria-expanded','false')
 if(restore)target?.focus({preventScroll:true})
}
function placeDrawingMenu(){
 if(!parameterPopup)return
 const {model,menu,button}=parameterPopup
 if(!button.isConnected||(model&&!model.classList.contains('open'))){dismissDrawingMenu();return}
 // A node redraw can replace the trigger. Keep the original anchor until resize or close.
 const box=parameterPopup.anchor??=button.getBoundingClientRect()
 const canvasBox=canvasWrap.getBoundingClientRect()
 const panel=document.querySelector('.app.assistant-open #assistantPanel')?.getBoundingClientRect()
 const minX=canvasBox.left+8, maxX=panel?.left-10||innerWidth-10
 const dock=document.querySelector('#wdDock:not([hidden])')?.getBoundingClientRect()
 const topbar=document.querySelector('.wd-split-tools')?.getBoundingClientRect()
 const modelLeft=button.closest('.prompt-field-wrap').getBoundingClientRect().left
 const rightSpace=Math.floor(maxX-box.right-8),leftSpace=Math.floor(modelLeft-minX-8)
 const width=Math.min(innerWidth-20,model?252:Math.max(rightSpace,leftSpace)>=366?Math.min(418,Math.max(rightSpace,leftSpace)):418)
 let x=Math.max(10,Math.min((maxX-minX>=width?maxX:innerWidth-10)-width,Math.max(minX,model?box.left:box.left+(box.width-width)/2)))
 const side=!model&&(rightSpace>=width?box.right+8:leftSpace>=width?modelLeft-width-8:0)
 if(side)x=side
 const floor=dock&&x+width>dock.left&&x<dock.right&&dock.top>150?dock.top-7:innerHeight-8
 const ceiling=topbar&&x+width>topbar.left&&topbar.bottom<floor-160?topbar.bottom+7:Math.max(8,canvasBox.top+6)
 const above=box.top-ceiling-5,below=floor-box.bottom-5
 const up=below<(model?176:475)&&above>below
 const floating=side||(!model&&Math.max(above,below)<140)
 const limit=Math.max(86,Math.floor(floating?floor-ceiling:up?above:below))
 Object.assign(menu.style,{position:'fixed',inset:'auto',margin:'0',width:width+'px',maxWidth:width+'px',maxHeight:limit+'px',left:Math.round(x)+'px',top:'0px',overflowY:'auto'})
 if(!menu.matches(':popover-open'))menu.showPopover()
 const y=floating?Math.max(ceiling,Math.min(floor-menu.offsetHeight,box.top-menu.offsetHeight/2)):up?box.top-5-menu.offsetHeight:box.bottom+5
 menu.style.top=Math.round(Math.max(6,Math.min(innerHeight-menu.offsetHeight-6,y)))+'px'
}

// The panel lives outside the transformed canvas. The node may be replaced after
// each edit. Always dispatch to the live original control of this exact node.
function openDrawingPanel(element,node,button){
 dismissDrawingMenu()
 closeResolutionPicker()
 closeNodeSelects()
 const menu=document.createElement('section')
 menu.id='wdDrawingPanel'
 menu.className='wd-drawing-panel'
 menu.setAttribute('role','dialog')
 menu.setAttribute('aria-label','绘图参数')
 menu.setAttribute('popover','manual')
 const state=parameterPopup={node,menu,button,project:activeProjectId}
 button.setAttribute('aria-expanded','true')
 const card=()=>{
  const c=drawingCard(node)
  return c&&activeProjectId===state.project&&nodes.includes(node)&&c.querySelector('[data-wd-summary]')?c:null
 }
 const sources={
  ratio:'[data-node-ratio]',resolution:'[data-resolution]',quantity:'[data-count]',
  imageQuality:'select[data-image-option=imageQuality]',imageComplexity:'select[data-image-option=imageComplexity]'
 }
 function group(key,label,columns){
  const original=element.querySelector(sources[key])
  if(!original||original.closest('.form-row')?.hidden)return
  const heading=document.createElement('h4')
  const locked=key==='quantity'&&node.autoSplit
  heading.textContent=locked?'生成数量 · 自动拆分已开启':label
  const list=document.createElement('div')
  list.className='wd-drawing-grid'
  list.setAttribute('role','group')
  list.setAttribute('aria-label',label)
  list.dataset.group=key
  list.dataset.columns=columns
  list.style.setProperty('--cols',String(columns))
  const options=original.options?[...original.options].reverse():element.querySelectorAll(sources[key])
  for(const o of options){
   const choice=document.createElement('button')
   choice.type='button'
   choice.disabled=!!(original.options&&original.disabled)||o.disabled
   choice.title=original.title||o.title
   const value=o.dataset.nodeRatio||o.dataset.resolution||o.dataset.count||o.value
   choice.dataset.value=value
   if(key==='ratio'){
    const frame=document.createElement('span')
    const short=drawingAspect(value,frame)
    const text=document.createElement('strong')
    const caption=document.createElement('small')
    text.textContent=short
    caption.textContent=value==='自定义尺寸'?'宽 × 高':short==='自适应'?'智能匹配':value.slice(short.length).trim()
    choice.append(frame,text,caption)
    choice.title=value
   }else choice.textContent=o.textContent.trim()
   list.append(choice)
  }
  menu.append(heading,list)
  if(key==='ratio'){
   const dimensions=document.createElement('div')
   dimensions.className='wd-drawing-size'
   dimensions.hidden=true
   menu.append(dimensions)
  }
 }
 group('ratio','选择比例',6)
 group('resolution','分辨率',element.querySelectorAll(sources.resolution).length)
 group('imageQuality','模型质量',3)
 group('imageComplexity','模型复杂度',3)
 group('quantity','生成数量',9)
 const close=document.createElement('button')
 close.type='button'
 close.className='wd-drawing-close'
 close.setAttribute('aria-label','关闭绘图参数')
 close.textContent='×'
 menu.prepend(close)
 close.addEventListener('click',()=>dismissDrawingMenu(true))
 function update(){
  const current=card()
  if(!current){dismissDrawingMenu();return}
  state.button=current.querySelector('[data-wd-summary]')
  state.button.setAttribute('aria-expanded','true')
  for(const list of menu.querySelectorAll('[data-group]')){
   const key=list.dataset.group
   const selected=key==='quantity'?(node.autoSplit?'':String(node.count||1)):node[key]||current.querySelector(sources[key]).value
   for(const b of list.children){
    b.setAttribute('aria-pressed',String(b.dataset.value===selected))
    b.tabIndex=b.dataset.value===selected?0:-1
   }
  }
  const dimensions=menu.querySelector('.wd-drawing-size')
  if(dimensions){
   dimensions.hidden=!current.querySelector('[data-custom-size-fields]')
   if(!dimensions.hidden&&!dimensions.childElementCount){
    for(const source of current.querySelectorAll('[data-custom-size]')){
     const label=document.createElement('label')
     const field=source.cloneNode()
     field.dataset.dimension=field.dataset.customSize
     delete field.dataset.customSize
     label.append(field.dataset.dimension==='width'?'宽':'高',field,'px')
     dimensions.append(label)
    }
   }
  }
  placeDrawingMenu()
 }
 function commit(field){
  const current=card()
  const original=current?.querySelector('[data-custom-size="'+field.dataset.dimension+'"]')
  if(!original)return
  if(original.value!==field.value){
   original.value=field.value
   original.dispatchEvent(new Event('change',{bubbles:true}))
   field.value=original.value
   captionDrawingSettings(current,node)
  }
 }
 menu.addEventListener('change',e=>{if(e.target.dataset.dimension)commit(e.target)})
 menu.addEventListener('click',e=>{
  e.stopPropagation()
  const choice=e.target.closest('[data-value]')
  if(!choice||choice.disabled||choice.getAttribute('aria-pressed')==='true')return
  const c=card()
  if(!c){dismissDrawingMenu();return}
  const key=choice.parentElement.dataset.group
  const value=choice.dataset.value
  const source=c.querySelector(sources[key])
  if(source?.options&&!source.disabled){
   source.value=value
   source.dispatchEvent(new Event('change',{bubbles:true}))
  }else{
   const target=[...c.querySelectorAll(sources[key])].find(o=>(o.dataset.nodeRatio||o.dataset.resolution||o.dataset.count)===value)
   if(target&&!target.disabled)target.click()
  }
  update()
  if(key==='ratio'&&node.ratio==='自定义尺寸'){
   const field=menu.querySelector('[data-dimension=width]')
   field?.focus();field?.select()
  }
 })
 menu.addEventListener('keydown',e=>{
  e.stopPropagation()
  if(e.key==='Enter'&&e.target.dataset.dimension){e.preventDefault();commit(e.target);return}
  const group=e.target.closest('[data-group]')
  if(group&&['ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
   e.preventDefault();moveDrawingFocus(group,e.key)
  }
  if(e.key==='Tab'){
   e.preventDefault()
   const stops=[...menu.querySelectorAll('button[tabindex="0"]:not(:disabled),input,.wd-drawing-close')].filter(el=>el.offsetWidth)
   const index=stops.findIndex(el=>el===e.target||el.closest('[data-group]')===group&&group)
   const next=stops[index+(e.shiftKey?-1:1)]
   if(next)next.focus()
   else dismissDrawingMenu(true)
  }
 })
 menu.addEventListener('wheel',e=>e.stopPropagation(),{passive:true})
 document.body.append(menu)
 update()
 const first=menu.querySelector('[aria-pressed=true]:not(:disabled)')||close
 first.focus({preventScroll:true})
}
document.addEventListener('pointerdown',e=>{
 const s=parameterPopup
 if(!s||s.menu.contains(e.target)||s.button.contains(e.target))return
 dismissDrawingMenu()
},true)
document.addEventListener('keydown',e=>{
 const s=parameterPopup
 if(!s)return
 if(e.key==='Escape'){
  e.preventDefault();e.stopPropagation()
  dismissDrawingMenu(true)
 }else if(s.model&&e.key==='Tab')dismissDrawingMenu(true)
},true)
window.addEventListener('wd-project-leaving',()=>dismissDrawingMenu())
window.addEventListener('resize',()=>{
 if(parameterPopup)parameterPopup.anchor=null
 placeDrawingMenu()
})
document.addEventListener('wheel',e=>{
 if(parameterPopup&&!parameterPopup.menu.contains(e.target))dismissDrawingMenu()
},{capture:true,passive:true})

  const decorateStyle = element => {
    const model = element.querySelector('[data-style-model]')?.closest('.form-row');
    const strength = element.querySelector('[data-style-strength]')?.closest('.form-row');
    const ratio = element.querySelector('[data-style-output]')?.closest('.form-row');
    const resolution = element.querySelector('.resolution-row');
    if (model && strength && ratio && resolution) {
      const settings = document.createElement('div');
      settings.className = 'test-style-settings';
      model.before(settings);
      settings.append(model, strength, ratio, resolution);
      strength.querySelector('label').textContent = '风格强度';
      ratio.querySelector('label').textContent = '比例尺寸';
      resolution.querySelector('label').textContent = '分辨率';
      strength.querySelectorAll('[data-style-strength]').forEach(button => {
        const fullText = button.textContent;
        button.textContent = ({subtle:'轻度',standard:'标准',strong:'强烈'})[button.dataset.styleStrength] || fullText;
        button.title = fullText;
      });
      compactResolution(resolution, '[data-style-resolution]', '风格迁移分辨率');
    }
    const prompt = element.querySelector('[data-style-prompt]');
    if (prompt) {
      prompt.closest('.field').classList.add('test-style-prompt');
      const label = document.createElement('label');
      label.textContent = '提示词';
      prompt.id = 'style-prompt-' + element.dataset.id;
      label.htmlFor = prompt.id;
      prompt.before(label);
    }
  };
  const decorateNode = (element, node) => {
    if (element.dataset.testDecorated) return element;
    element.dataset.testDecorated = 'true';
    // Reuse the canvas picker, while keeping the existing option validation,
    // history and save handlers on the original select authoritative.
    element.querySelectorAll('select[data-image-option]').forEach(select => {
      compactResolution(select.closest('.form-row'), '[data-image-option="' + select.dataset.imageOption + '"]', select.getAttribute('aria-label'), select);
    });
    element.querySelectorAll('.vector-choice select').forEach(select => {
      const selector = select.hasAttribute('data-vector-method') ? '[data-vector-method]' : '[data-vector-file]';
      compactResolution(select.parentElement, selector, select.getAttribute('aria-label'), select);
    });
    decorateSwitches(element, node);
    decorateMediaFrame(element, node);
    labelButton(element.querySelector('.node-menu [data-duplicate]'), '复制节点', 'copy', true);
    labelButton(element.querySelector('.node-menu [data-delete]'), '删除节点', 'trash', true);
    // The library already has a full-size, labelled button in the prompt toolbar.
    if (node.type === 'generator') element.querySelector('.node-menu [data-prompt-library]')?.remove();
    if (node.type === 'result') {
      const menu = element.querySelector('.node-menu');
      menu.querySelector('[data-favorite]')?.remove();
      menu.querySelector('[data-duplicate]')?.remove();
      const remove = menu.querySelector('[data-delete]');
      remove?.setAttribute('aria-label', '删除结果');
      for (const selector of ['[data-favorite]', '[data-regenerate]', '[data-download]']) {
        const button = element.querySelector('.preview ' + selector);
        if (button) menu.insertBefore(button, remove);
      }
      for (const [attribute, name, label] of [['favorite','star',node.favorite ? '取消收藏' : '收藏结果'],['regenerate','refresh','重新生成'],['download','download','下载图片'],['delete','trash','删除结果']]) {
        labelButton(menu.querySelector('[data-' + attribute + ']'), label, name, true);
      }
      if (node.directorPreview) {
        const old = menu.querySelector('[data-regenerate]');
        if (old) {
          const local = old.cloneNode(true);
          local.title = '打开导演台重新预演'; local.setAttribute('aria-label', local.title);
          local.addEventListener('click', () => {
            const source = nodes.find(item => item.type === 'director' && links.some(link => link.from === item.id && link.to === node.id));
            if (source) window.WandouDirector.open(source);
            else showToast('原导演台节点已移除，请新建导演台。');
          });
          old.replaceWith(local);
        }
        const download = menu.querySelector('[data-download]');
        if (download) {download.title = '下载本地预演'; download.setAttribute('aria-label', download.title);}
      }
    }
    if (node.type === 'style') decorateStyle(element);
    decorateGenerate(element.querySelector('[data-generate]'));
    if (node.type !== 'generator') return element;
    const addReference = element.querySelector('.generator-reference-field .add-thumb');
    if (addReference) {
      const caption = document.createElement('span');
      caption.textContent = '添加参考图';
      addReference.append(caption);
    }
    const tools = element.querySelector('.prompt-corner-tools');
    const skill = element.querySelector('[data-skill-row-toggle]');
    const skillRow = skill?.closest('.form-row');
    const skillName = skill?.textContent.trim() || '默认绘图规则';
    const popover = element.querySelector('[data-generator-skill-popover]');
    if (popover) tools.append(popover);
    skillRow?.remove();
    const creative = element.querySelector('[data-creative-style-control]');
    const creativeRow = creative?.closest('.form-row');
    const creativeName = creative?.querySelector('[data-creative-style-toggle] span')?.textContent.trim() || '无选择';
    if (creative && popover) {
      const toggle = creative.querySelector('[data-creative-style-toggle]');
      labelButton(toggle, '风格预设', 'bulb');
      toggle.title = '选择或取消绘图风格';
      toggle.append(icon('chevron-down'));
      popover.querySelector('.generator-skill-head').after(creative);
      creative.querySelector('[data-creative-style-search]').placeholder = '搜索风格预设…';
      creativeRow?.remove();
    }
    labelButton(tools.querySelector('[data-skill-picker-toggle]'), 'Skill', 'stack-2');
    labelButton(tools.querySelector('[data-prompt-library]'), '提示词库', 'clipboard-text');
    const refineButton = tools.querySelector('[data-prompt-refine-open]');
    labelButton(refineButton, 'AI 润色', 'sparkles');
    if (refineButton) {
      refineButton.classList.add('test-refine-button');
      if (!refineButton.querySelector('.wd-refine-text')) {
        const textNodes = [...refineButton.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim());
        const txt = textNodes.map(n => n.textContent.trim()).join(' ');
        if (txt) {
          textNodes.forEach(n => n.remove());
          const span = document.createElement('span');
          span.className = 'wd-refine-text';
          span.textContent = txt;
          refineButton.append(span);
        }
      }
      const sparkle = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      sparkle.classList.add('ui-icon', 'test-refine-icon');
      sparkle.setAttribute('viewBox', '0 0 24 24');
      sparkle.setAttribute('aria-hidden', 'true');
      sparkle.setAttribute('focusable', 'false');
      const sparklePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      sparklePath.setAttribute('d', 'M16 18a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2zm0 -12a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2zm-7 12a6 6 0 0 1 6 -6a6 6 0 0 1 -6 -6a6 6 0 0 1 -6 6a6 6 0 0 1 6 6z');
      sparkle.append(sparklePath);
      refineButton.querySelector('.ui-icon')?.replaceWith(sparkle);
      refineButton.title = '先写好提示词，再点 AI 润色';
      refineButton.dataset.tooltip = refineButton.title;
      const label = refineButton.querySelector('span');
      label.className = 'test-refine-label';
      label.replaceChildren(...[...'AI 润色'].map((letter, index) => {
        const glyph = document.createElement('span');
        glyph.className = 'test-refine-letter';
        glyph.textContent = letter === ' ' ? '\u00a0' : letter;
        glyph.style.setProperty('--letter-order', String(index));
        return glyph;
      }));
      if (Date.now() - (refinePulse.get(node.id) || 0) < 1400) refineButton.classList.add('test-refine-activated');
      refineButton.addEventListener('click', event => {
        if (!String(node.prompt || '').trim()) {
          event.preventDefault();
          event.stopImmediatePropagation();
          showToast('请先输入提示词，再点 AI 润色');
          element.querySelector('[data-field="prompt"]')?.focus();
          return;
        }
        refinePulse.set(node.id, Date.now());
        refineButton.classList.add('test-refine-activated');
        setTimeout(() => {
          if (refinePulse.get(node.id) && Date.now() - refinePulse.get(node.id) >= 1350) {
            refinePulse.delete(node.id);
            document.querySelector(`.node[data-id="${node.id}"] [data-prompt-refine-open]`)?.classList.remove('test-refine-activated');
          }
        }, 1450);
      }, { capture:true });
    }
    const summary = document.createElement('p');
    summary.className = 'test-skill-summary';
    if (node.skillId) summary.textContent = skillName;
    if (creativeName !== '无选择') {
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'test-active-style';
      clear.textContent = '风格：' + creativeName + ' ×';
      clear.title = '取消风格预设：' + creativeName;
      clear.setAttribute('aria-label', clear.title);
      clear.addEventListener('click', () => {
        pushHistory();
        node.creativeStyle = '';
        node.status = '已切换为自由创作。';
        render();
      });
      summary.append(clear);
    }
    if (node.skillId || creativeName !== '无选择') tools.after(summary);
    const prompt = element.querySelector('[data-field="prompt"]');
    if (prompt) {
      const counter = document.createElement('span');
      counter.className = 'test-character-count';
      // No invented 1000-character limit: the original editor supports long prompts.
      const annotationLength = Array.from(element.querySelectorAll('.annotated-prompt .generator-annotation-text'))
        .reduce((total, item) => total + item.textContent.length, 0);
      const sync = () => counter.textContent = (prompt.value.length + annotationLength) + ' 字';
      prompt.after(counter);
      prompt.addEventListener('input', sync);
      sync();
    }

    const ratio = element.querySelector('.ratio-menu')?.closest('.form-row');
    element.querySelectorAll('.ratio-menu .node-select-option').forEach(option => {
      if (/^(1:1|16:9|9:16|4:3|3:4)(?:\s|$)/.test(option.textContent.trim()) && !option.querySelector('.test-common-ratio')) {
        const badge = document.createElement('span');badge.className = 'test-common-ratio';badge.textContent = '（常用）';(option.querySelector('span') || option).append(badge);
      }
    });
    const resolution = element.querySelector('.resolution-row');
    const count = element.querySelector('.generator-count-row');
    if (ratio && resolution && count) {
      const settings = document.createElement('div');
      settings.className = 'test-compact-settings';
      ratio.before(settings);
      settings.append(ratio, resolution, count);
      for (const row of [ratio, resolution, count]) row.querySelector(':scope > label')?.remove();
      const ratioButton = ratio.querySelector('[data-node-select-toggle]');
      ratioButton.setAttribute('aria-label', '比例：' + node.ratio);
      ratioButton.title = '比例';
      compactResolution(resolution, '[data-resolution]', '生成分辨率');
      const stepper = document.createElement('div');
      stepper.className = 'test-stepper';
      stepper.innerHTML = '<button type="button" aria-label="减少生成数量"></button><output aria-label="生成数量"></output><button type="button" aria-label="增加生成数量"></button>';
      stepper.querySelector('output').textContent = node.count || 1;
      const buttons = stepper.querySelectorAll('button');
      buttons.forEach((button, index) => {
        button.append(icon(index ? 'plus' : 'minus'));
        const next = Number(node.count || 1) + (index ? 1 : -1);
        const target = count.querySelector(`[data-count="${next}"]`);
        button.disabled = !!node.autoSplit || !target || target.disabled;
        button.addEventListener('click', () => { if (!button.disabled) target?.click(); });
      });
      count.querySelector('.count-options').hidden = true;
      count.append(stepper);
      installDrawingControls(element,node,settings,ratio,resolution,count,stepper);
    }
    return element;
  };
  renderNode = function (node, ...args) {
    return decorateMotion(decorateNode(originalRenderNode(node, ...args), node), node);
  };
  // DOM-only regressions use the same decorators as the live test page.
  const installLauncherMotion = (button, star = false) => {
    if (!button || button.dataset.launcherMotion) return;
    const glyph = button.querySelector('.ui-icon,svg');
    if (!glyph) return;
    button.dataset.launcherMotion = 'true';
    const wrapper = document.createElement('span');
    wrapper.className = 'test-launcher-motion-glyph';
    wrapper.setAttribute('aria-hidden', 'true');
    glyph.before(wrapper);wrapper.append(glyph);
    let running;
    const play = pressed => {
      running?.cancel();
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || !wrapper.animate) return;
      const direction = button.id === 'collapseSidebarButton' || (button.id === 'assistantRailButton' && button.getAttribute('aria-expanded') !== 'true') ? -1 : 1;
      const frames = star ? [
        {transform:'rotate(0deg) scale(1)'},
        {transform:`rotate(${pressed ? -24 : 24}deg) scale(${pressed ? .8 : 1.28})`,offset:.4},
        {transform:'rotate(0deg) scale(1)'}
      ] : [
        {transform:'translateX(0)',opacity:1},
        {transform:`translateX(${direction * 10}px)`,opacity:0,offset:.4},
        {transform:`translateX(${-direction * 8}px)`,opacity:0,offset:.41},
        {transform:'translateX(0)',opacity:1}
      ];
      running = wrapper.animate(frames,{duration:pressed ? 360 : 560,easing:'cubic-bezier(.2,.8,.2,1)',iterations:1});
    };
    button.addEventListener('pointerenter',event=>{if(event.pointerType !== 'touch') play(false);});
    button.addEventListener('focus',()=>play(false));
    button.addEventListener('pointerdown',event=>{if(event.button === 0) play(true);});
    button.addEventListener('keydown',event=>{if(!event.repeat && ['Enter',' '].includes(event.key)) play(true);});
    button.addEventListener('pointercancel',()=>running?.cancel());
  };
  window.WandouCanvasTestUI = {decorateNode, compactResolution, decorateMotion, fitImageResize, installLauncherMotion};

  const boot = () => {
    if(document.body.dataset.canvasReady!=='true'){
      const ready = new MutationObserver(()=>{
        if(document.body.dataset.canvasReady!=='true')return;
        ready.disconnect();
        let settled=false;
        const finish=()=>{
          if(settled)return;
          settled=true;
          clearTimeout(timer);
          cancelAnimationFrame(frame);
          boot();
        };
        const frame=requestAnimationFrame(finish);
        const timer=setTimeout(finish,80);
      });
      ready.observe(document.body,{attributes:true,attributeFilter:['data-canvas-ready']});
      return;
    }
    ['expandSidebarButton','collapseSidebarButton','assistantRailButton','assistantToggleButton'].forEach(id => installLauncherMotion(document.getElementById(id), id === 'assistantToggleButton'));
    document.querySelector('.brand h1').innerHTML = '豌豆工作站<span class="brand-subtitle">绘图节点画布</span>';
    const badge = document.createElement('span');
    badge.className = 'test-version-badge';
    const production = typeof canvasStoragePrefix !== 'undefined' && !canvasStoragePrefix;
    badge.textContent = production ? '节点画布' : '测试版 · 独立数据';
    badge.title = production ? '当前正式版本' : '测试项目与正式版隔离；API 设置需要在测试页单独配置。';
    if (production) {
      const version = window.wandouShell?.getClientConfig
        ? window.wandouShell.getClientConfig().then(config => config.version)
        : fetch('./VERSION.txt').then(response => response.ok ? response.text() : '');
      Promise.resolve(version).then(value => {
        const match = String(value || '').trim().match(/^v?(\d+\.\d+\.\d+(?:[-+][\w.-]+)?)$/);
        if (match) { badge.textContent = match[1] + ' · 节点画布'; badge.title = '当前正式版本：' + match[1]; }
      }).catch(() => {});
    }
    document.querySelector('.sidebar').append(badge);
    // Use the same artwork as the always-visible sidebar control.
    document.querySelectorAll('[data-menu-node]').forEach(button => {
      const source = document.querySelector('.sidebar [data-add-node="' + button.dataset.menuNode + '"] img');
      if (!source) return;
      const text = button.textContent.trim();
      const image = source.cloneNode(false);
      image.className = 'ui-icon';
      const label = document.createElement('span');
      label.textContent = text;
      button.replaceChildren(image, label);
      button.title = text;
      button.setAttribute('aria-label', text);
      button.classList.add('test-create-menu-item');
    });
    document.querySelector('#newProjectButton').prepend(icon('plus'));
    for (const [id, name, label] of [
      ['lightboxContextCopy','copy','复制图片'],
      ['lightboxContextDownload','download','下载图片'],
      ['lightboxContextPrompt','clipboard-text','查看关键词'],
      ['lightboxContextRegenerate','refresh','重新生成']
    ]) {
      const button = document.getElementById(id);
      if (!button) continue;
      button.classList.add('test-frame-button');
      delete button.dataset.wdAction;
      labelButton(button, label, name);
    }
    document.querySelectorAll('.assistant-title-mark,.assistant-orb').forEach(mark => {
      mark.replaceChildren(icon('sparkles', 'green'));
    });
    document.querySelectorAll('.assistant-starters button').forEach((button, index) => {
      const text = document.createElement('div');
      while (button.firstChild) text.append(button.firstChild);
      button.append(icon(['bulb','sitemap','compass','sparkles'][index]), text);
    });
    labelButton(document.querySelector('#assistantAttachButton'), '上传图片', 'paperclip', true);
    labelButton(document.querySelector('#assistantSendButton'), '发送', 'send', true);
    labelButton(document.querySelector('#assistantClearButton'), '新对话（当前对话将存入历史记录）', 'plus', true);
    document.querySelector('#assistantClearButton').dataset.tooltip = '新对话 · 自动保存历史';
    // A paint-contained canvas creates a containing block even for fixed children.
    // Move the existing bar out so it stays at the viewport's upper-right corner.
    document.body.append(document.querySelector('.topbar'));
    document.querySelector('#clearButton').hidden = true;
    document.querySelector('#autoLayoutButton').hidden = true;
    document.querySelector('#openGalleryButton').closest('.tool-group').querySelector('h2').textContent = '资源与工具';
    projectHub.classList.add('open');
    projectHubButton.setAttribute('aria-expanded', 'true');
    // Keep project collection open until the user explicitly collapses it.
    projectHubPinned = true;
    document.querySelectorAll('.assistant-select-field').forEach(field => {
      const label = field.querySelector(':scope > span');
      const trigger = field.querySelector('.assistant-picker-trigger');
      if (label && trigger) trigger.prepend(label);
    });
    const chatView = document.getElementById('assistantChatView');
    const chatScroll = document.createElement('div');
    chatScroll.className = 'test-assistant-scroll';
    chatView.prepend(chatScroll);
    chatView.querySelectorAll('.assistant-intro,.assistant-starters,.assistant-messages').forEach(part => chatScroll.append(part));
    const toolbar = document.createElement('nav');
    toolbar.className = 'test-canvas-toolbar';
    toolbar.setAttribute('aria-label', '画布工具');
    toolbar.innerHTML = '<button type="button" data-tool="select" aria-label="选择节点" title="选择节点" aria-pressed="true">↖</button><button type="button" data-tool="select-all" aria-label="整体选中" title="整体选中画布节点">□</button><button type="button" data-tool="pan" aria-label="平移画布" title="平移画布" aria-pressed="false">✋</button><i></i><button type="button" data-tool="minus" aria-label="缩小">−</button><output data-test-zoom>100%</output><button type="button" data-tool="plus" aria-label="放大">+</button><i></i><button type="button" data-tool="fit">适应画布</button><button type="button" data-tool="arrange">自动排列</button><i></i><button type="button" data-tool="undo" aria-label="撤销" title="撤销">↶</button><button type="button" data-tool="redo" aria-label="重做" title="重做">↷</button>';
    const toolIcons = {select:'pointer','select-all':'select-all',pan:'hand-stop',minus:'minus',plus:'plus',arrange:'layout-grid',undo:'arrow-back-up',redo:'arrow-forward-up'};
    for (const [tool, name] of Object.entries(toolIcons)) {
      const button = toolbar.querySelector('[data-tool="' + tool + '"]');
      labelButton(button, button.getAttribute('aria-label') || button.textContent, name, tool !== 'arrange');
    }
    const scrollTools = document.createElement('div');
    scrollTools.className = 'canvas-scroll-tools';
    const undo = toolbar.querySelector('[data-tool="undo"]');
    while (toolbar.firstChild !== undo) scrollTools.append(toolbar.firstChild);
    undo.title = '撤回上一步（Ctrl+Z）';
    undo.setAttribute('aria-keyshortcuts','Control+Z');
    toolbar.prepend(scrollTools);
    toolbar.append(document.getElementById('assistantToggleButton'));
    document.body.append(toolbar);

    const halo = document.createElement('div');
    halo.className = 'canvas-pointer-halo';
    halo.setAttribute('aria-hidden','true');
    halo.hidden = true;
    document.body.append(halo);
    const hideHalo = () => {
      halo.hidden = true;
    };
    canvasWrap.addEventListener('pointermove', event => {
      if (event.pointerType !== 'mouse' || event.target.closest('.topbar, .context-menu, .node.generator .transparent-background-row, .node.generator .auto-split-row, .node.generator .test-switch')) { hideHalo(); return; }
      halo.style.transform = 'translate3d('+event.clientX+'px,'+event.clientY+'px,0)';
      halo.hidden = false;
    }, {passive:true});
    canvasWrap.addEventListener('pointerleave',hideHalo);
    canvasWrap.addEventListener('pointercancel',hideHalo);
    window.addEventListener('blur',hideHalo);
    document.addEventListener('visibilitychange',hideHalo);
    // Use the actual assistant geometry (it can be resized or floated), not a
    // hard-coded chat width. Keep every action reachable by horizontal scroll.
    const app = document.querySelector('.app');
    let toolbarFrame = 0;
    const positionToolbar = () => {
      toolbarFrame = 0;
      const wrap = canvasWrap.getBoundingClientRect();
      const panel = assistantPanel.getBoundingClientRect();
      const bottom = innerHeight - (innerWidth <= 900 ? 10 : 18);
      const panelOverlaps = app.classList.contains('assistant-open') && panel.top < bottom && panel.bottom > bottom - 64;
      const left = Math.max(8, wrap.left + 10);
      const edge = Math.min(innerWidth - 10, wrap.right - 10);
      const right = panelOverlaps && panel.left - left >= 225 ? Math.min(edge,panel.left - 10) : edge;
      toolbar.style.left = `${(left + right) / 2}px`;
      toolbar.style.maxWidth = `${right - left}px`;
      toolbar.style.transform = 'translateX(-50%)';
    };
    const scheduleToolbar = () => { if (!toolbarFrame) toolbarFrame = requestAnimationFrame(positionToolbar); };
    const toolbarLayout = new ResizeObserver(scheduleToolbar);
    toolbarLayout.observe(canvasWrap); toolbarLayout.observe(assistantPanel);
    new MutationObserver(scheduleToolbar).observe(app, {attributes:true, attributeFilter:['class']});
    new MutationObserver(scheduleToolbar).observe(assistantPanel, {attributes:true, attributeFilter:['style']});
    assistantPanel.addEventListener('transitionend', scheduleToolbar);
    window.addEventListener('resize', scheduleToolbar);
    scheduleToolbar();
    document.querySelectorAll('.sidebar [data-add-node],#newProjectButton,.project-transfer-actions button,.topbar-actions button,.assistant-launcher,.assistant-close,.assistant-starters button,.assistant-picker-trigger,.assistant-tool-button,#assistantSendButton,.test-canvas-toolbar button').forEach(button => button.classList.add('test-motion-button'));
    let mode = 'select';
    toolbar.addEventListener('click', event => {
      const action = event.target.closest('[data-tool]')?.dataset.tool;
      if (!action) return;
      if (action === 'select-all') {
        if (typeof selectAllCanvasNodes === 'function') selectAllCanvasNodes();
      } else if (action === 'select' || action === 'pan') {
        mode = action;
        toolbar.querySelector('[data-tool="select"]').setAttribute('aria-pressed', mode === 'select');
        toolbar.querySelector('[data-tool="pan"]').setAttribute('aria-pressed', mode === 'pan');
        canvasWrap.classList.toggle('test-pan-mode', mode === 'pan');
      } else if (action === 'fit') fitCanvasToContent(false);
      else if (action === 'arrange') autoLayout();
      else if (action === 'undo') undoCanvas();
      else if (action === 'redo') redoCanvas();
      else {
        const rect = canvasWrap.getBoundingClientRect();
        const x = rect.width / 2, y = rect.height / 2;
        const zoom = Math.max(.15, Math.min(2, view.zoom * (action === 'plus' ? 1.15 : 1 / 1.15)));
        view.x = x - (x - view.x) * zoom / view.zoom;
        view.y = y - (y - view.y) * zoom / view.zoom;
        view.zoom = zoom;
        applyCanvasTransform();
        scheduleCanvasSave();
      }
    });
    canvasWrap.addEventListener('pointerdown', event => {
      if (mode !== 'pan' || event.button !== 0 || event.target.closest('.topbar,button,input,textarea,select,summary,.generator-annotation-list,.canvas-wire')) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      panState = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, viewX: view.x, viewY: view.y };
      canvasWrap.classList.add('is-panning');
      document.body.classList.add('no-select');
      canvasWrap.setPointerCapture(event.pointerId);
    }, true);
    const syncZoom = () => {
      const output=toolbar.querySelector('[data-test-zoom]'),text=Math.round(view.zoom*100)+'%';
      if(output.textContent===text)return;
      if(output.firstChild?.nodeType===3)output.firstChild.data=text;
      else output.textContent=text;
    };
    new MutationObserver(syncZoom).observe(document.getElementById('zoomValue'), { childList: true, subtree: true, characterData: true });
    syncZoom();
    // The decorator is installed before asynchronous restoration normally finishes.
    // Only a node actually mounted before its decorator needs replacement.
    const stale = canvas.querySelectorAll('.node:not([data-test-decorated="true"]):not([data-viewport-skipped="true"])');
    if(stale.length){
      stale.forEach(node=>{releaseMountedNode(node);node.remove()});
      render({skipSave:true,preserveInteraction:true});
    }
    window.WandouCanvasViewport?.refresh();
    if (!canvasTestStorage.getItem('test-layout-initialized')) {
      requestAnimationFrame(() => { fitCanvasToContent(false); canvasTestStorage.setItem('test-layout-initialized', '1'); });
    }
    document.body.dataset.testReady = 'true';
  };
  if (!canvasStoragePrefix || (!window.wandouShell && !window.chrome?.webview)) boot();
})();

/* Window heavy node contents, retaining tiny geometry shells for the existing
   marquee/connection/drag code. No project objects or saved fields are culled. */
(() => {
  const geometry = new WeakMap();
  const fullRenderNode = renderNode, baseStabilize = stabilizeMountedNode;
  let frame=0, measure=false, stopped=false, lastView=null, renderContext=null;
  const FULL_CONTENT_BUDGET=96, OVERVIEW_IMAGE_BUDGET=96, MIN_CONTENT_WIDTH=112, MIN_CONTENT_HEIGHT=56;
  const overviewPreviews=new WeakMap();
  const elements=new WeakMap();
  let lastVisible=new Set();
  let lastWireView=null, deferredWireRefresh=false;
  let totals={nodes:0,skipped:0,links:0,skippedLinks:0,mountedContents:0};
  const intersects=(a,b)=>a.right>=b.left&&a.left<=b.right&&a.bottom>=b.top&&a.top<=b.bottom;
  // v2 uses the base .node width for keyword editors; the legacy placement
  // helper still reports 460px. Match the actual CSS before the first mount.
  const layoutWidth=node=>Number(node.frameWidth)||(node.type==='keyword'?400:nodeWidth(node));
  const virtualPhoto=node=>nodes.length>=350 && (node.type==='image'||node.type==='result') && (!node.mediaType||node.mediaType==='image');
  function worldSize(node){
    const saved=geometry.get(node);
    if(saved)return saved;
    const width=layoutWidth(node),ref=node.type==='image'&&node.references?.length===1?node.references[0]:node;
    const height=ref?.width>0&&ref?.height>0?width*ref.height/ref.width:Number(node.frameHeight)||360;
    return {width,height};
  }
  function context(withBudget=false){
    const ctx={viewport:{left:-280,top:-280,right:canvasWrap.clientWidth+280,bottom:canvasWrap.clientHeight+280},active:document.activeElement?.closest('.node')?.dataset.id};
    if(withBudget&&nodes.length>=80){
      const centerX=(ctx.viewport.left+ctx.viewport.right)/2,centerY=(ctx.viewport.top+ctx.viewport.bottom)/2;
      const candidates=[],visible=[];
      ctx.nearby=new Set();
      for(const node of nodes){
        if(pinned(node,ctx)){ctx.nearby.add(node);continue;}
        const size=worldSize(node);
        if(outside(node,size,ctx))continue;
        ctx.nearby.add(node);
        const dx=(node.x+size.width/2)*view.zoom+view.x-centerX,dy=(node.y+size.height/2)*view.zoom+view.y-centerY;
        const left=node.x*view.zoom+view.x,top=node.y*view.zoom+view.y;
        const onScreen=left<ctx.viewport.right-280&&top<ctx.viewport.bottom-280&&left+size.width*view.zoom>0&&top+size.height*view.zoom>0;
        const candidate={id:node.id,distance:dx*dx+dy*dy,onScreen};if(node.type==='image'||node.type==='result')visible.push(candidate);if(!tooSmall(size))candidates.push(candidate);
      }
      candidates.sort((a,b)=>a.distance-b.distance);ctx.fullContentIds=new Set(candidates.slice(0,FULL_CONTENT_BUDGET).map(item=>item.id));
      visible.sort((a,b)=>a.distance-b.distance);
      ctx.previewIds=new Set(visible.filter(item=>!ctx.fullContentIds.has(item.id))
        .filter((item,index)=>item.onScreen||index<OVERVIEW_IMAGE_BUDGET).map(item=>item.id));
    }
    return ctx;
  }
  function pinned(node,ctx){
    return node.pending||node.receivingImageUrl||node.regenerating||node.autoSplitAnalyzing||node.promptRefineOpen||node.promptRefineLoading||node.id===ctx.active||node.id===selectedNodeId||node.id===dragState?.id||node.id===resizeState?.id||node.id===activePromptLibraryNodeId
      || imageGenerationJobs.has(node.id)||imageRegenerationJobs.has(node.id)||localResolutionJobs.has(node.id)
      || !['image','result','generator','keyword'].includes(node.type);
  }
  function metrics(node,key){
    const saved=geometry.get(node);
    if(saved?.key===key)return saved;
    // Successful still-image results have a CSS aspect-ratio and no status row.
    // Their exact geometry is available without building/decoding their DOM.
    if(node.type==='result'&&!node.pending&&!['video','audio','text'].includes(node.mediaType)&&node.mediaUrl&&node.width>0&&node.height>0&&!visibleResultStatus(node.status,node)&&!node.regenerating){
      const width=layoutWidth(node);return {key,width,height:width*node.height/node.width};
    }
    // A newly loaded editor has no measured DOM yet. Keep its offscreen/overview
    // shell lightweight instead of constructing hundreds of textareas merely
    // to measure them. Visible, selected and focused editors mount normally;
    // their real geometry replaces this runtime-only estimate before use.
    if(['image','result','generator','keyword'].includes(node.type)){
      const width=layoutWidth(node),prompt=Math.max(80,Math.min(600,Number(node.promptHeight)||140));
      const estimate=node.type==='image'?width:node.type==='result'?260:node.type==='keyword'?prompt+300:prompt+510;
      return {key,width,height:Math.max(Number(node.frameHeight)||0,estimate),estimated:true};
    }
    return null;
  }
  function outside(node,size,ctx){
    const left=node.x*view.zoom+view.x,top=node.y*view.zoom+view.y;
    if((node.type==='generator'||node.type==='keyword')&&(left>ctx.viewport.right-168||top>ctx.viewport.bottom-168))return true;
    return !intersects({left,top,right:left+size.width*view.zoom,bottom:top+size.height*view.zoom},ctx.viewport);
  }
  function tooSmall(size){return size.width*view.zoom<MIN_CONTENT_WIDTH||size.height*view.zoom<MIN_CONTENT_HEIGHT;}
  function skipReason(node,size,ctx){
    if(nodes.length<16||pinned(node,ctx))return '';
    if(outside(node,size,ctx))return 'outside';
    if(nodes.length<80)return '';
    if(tooSmall(size))return 'detail';
    return ctx.fullContentIds&&!ctx.fullContentIds.has(node.id)?'budget':'';
  }
  function visibleLinks(items,metricCache,nodeById){
    if(nodes.length<80)return items;
    const viewport=context().viewport;
    return items.filter(link=>{
      const from=nodeById?.get(link.from),to=nodeById?.get(link.to);
      const a=metricCache?.get(link.from)||(from&&worldSize(from)),b=metricCache?.get(link.to)||(to&&worldSize(to));if(!a||!b)return true;
      const x1=((from?.x??a.x)+a.width)*view.zoom+view.x,x2=(to?.x??b.x)*view.zoom+view.x;
      const y1=((from?.y??a.y)+a.height/2)*view.zoom+view.y,y2=((to?.y??b.y)+b.height/2)*view.zoom+view.y,pad=240*view.zoom;
      return intersects({left:Math.min(x1,x2)-pad,right:Math.max(x1,x2)+pad,top:Math.min(y1,y2),bottom:Math.max(y1,y2)},viewport);
    });
  }
  function shell(node,key,size,reason='outside',previewRequested=false){
    const element=document.createElement('section');
    element.className=`node ${node.type} viewport-placeholder${selectedNodeId===node.id?' selected':''}${selectionFrameMode==='marquee'&&boxSelectedIds.includes(node.id)?' box-selected':''}`;
    element.dataset.id=node.id;element.dataset.renderKey=key;element.dataset.viewportSkipped='true';element.dataset.viewportReason=reason;
    element.dataset.viewportPreviewRequested=String(previewRequested);
    element.setAttribute('aria-label',(node.title||'画布节点')+(reason==='outside'?'，移入视口后显示':'，简化预览，单击显示完整控件'));
    Object.assign(element.style,{left:`${node.x}px`,top:`${node.y}px`,width:`${size.width}px`,height:`${size.height}px`});
    if(reason!=='outside'||nodes.length<350)element.innerHTML='<div class="port in" data-port="in"></div><div class="port out" data-port="out"></div>';
    const ref=node.type==='image'?node.references?.find(item=>item?.url):null;
    const sources=previewRequested && (!node.mediaType||node.mediaType==='image') ? WandouMediaUrls.displaySources(ref || node) : [];
    const source=sources[0];
    if(source){
      let cached=overviewPreviews.get(node);
      if(!cached||cached.source!==source){
        cached={source,value:window.WandouCanvasPreview?.smallStaticPreview(source)||''};
        overviewPreviews.set(node,cached);
      }
      const image=document.createElement('img');image.className='viewport-node-preview';image.alt='';image.decoding='async';element.prepend(image);
      if(cached.value)image.src=cached.value;
      else queueMicrotask(()=>{if(image.isConnected)window.WandouCanvasPreview?.setOverview(image,sources,ref?.previewUrl || (node.previewUrl!==node.fullUrl && node.previewUrl!==node.mediaUrl?node.previewUrl:null));});
    }else if(reason!=='outside'){
      const symbol=document.createElement('span');symbol.className='viewport-node-symbol';symbol.setAttribute('aria-hidden','true');symbol.textContent=['image','result'].includes(node.type)?'▧':'✦';element.prepend(symbol);
    }
    // A fast jump can expose a shell for a few frames. Clicking it synchronously
    // restores its real controls and begins ordinary selection/dragging.
    element.addEventListener('pointerdown',event=>{
      if(event.button!==0)return;
      const current=nodes.find(item=>item.id===element.dataset.id);
      if(!current||!element.isConnected)return;
      restore(element,current);activePasteNodeId=current.id;
      if(event.target.dataset.port)beginPortDrag(event,current.id,event.target.dataset.port);
      else startDrag(event,current.id);
    });
    elements.set(node,element);geometry.set(node,size);return element;
  }
  function movingPhoto(node,ctx){
    return virtualPhoto(node)&&!pinned(node,ctx)&&(ctx.fullContentIds?.has(node.id)||ctx.previewIds?.has(node.id))
      && (!node.mediaType||node.mediaType==='image') && (node.type==='result'||node.references?.length===1);
  }
  function bindRetained(node,element){
    if(elements.get(node)===element)return;
    elements.set(node,element);
    if(element.dataset.viewportSkipped==='true'){
      geometry.set(node,{key:element.dataset.renderKey,width:parseFloat(element.style.width),height:parseFloat(element.style.height)});
    }
  }
  function restore(element,node){
    const replacement=fullRenderNode(node,nodeRenderKey(node));
    window.WandouCanvasPreview?.prepare(replacement);releaseMountedNode(element);
    element.replaceWith(replacement);elements.set(node,replacement);geometry.delete(node);baseStabilize(replacement,node);return replacement;
  }
  renderNode=function(node,key=nodeRenderKey(node)){
    const ctx=renderContext||context(true),size=metrics(node,key),reason=size?skipReason(node,size,ctx):'';
    if(reason)return shell(node,key,size,reason,Boolean(ctx.previewIds?.has(node.id)));
    const element=fullRenderNode(node,key);geometry.delete(node);elements.set(node,element);return element;
  };
  stabilizeMountedNode=function(element,node){if(element.dataset.viewportSkipped!=='true')baseStabilize(element,node);};
  function flush(){
    frame=0;if(stopped||!canvas.isConnected)return;
    const interacting=canvasWrap.matches('.is-zooming,.is-panning');
    const readSizes=measure,viewChanged=!lastView||view.x!==lastView.x||view.y!==lastView.y||view.zoom!==lastView.zoom;
    measure=false;lastView={...view};
    const ctx=context(true),large=nodes.length>=350,byId=new Map(nodes.map(node=>[node.id,node]));
    const changes=[],mounted=new Map(),lineChanges=[],newPortRoots=[];
    // One batched read phase. Offscreen shells have no images/listeners to keep.
    const considered=large ? new Set(ctx.nearby) : null;
    if(large)for(const previous of lastVisible){const current=byId.get(previous.id);if(current)considered.add(current);}
    const visibleNow=new Set(ctx.nearby);
    let restored=0,updated=0,remaining=false,changed=false;
    if(large){
      for(const node of ctx.nearby){
        if(!virtualPhoto(node)||elements.get(node)?.isConnected)continue;
        if((interacting?updated>=4:restored>=12)&&!pinned(node,ctx)){remaining=true;continue;}
        const key=nodeRenderKey(node),size=worldSize(node);
        const reason=(interacting && movingPhoto(node,ctx))?'moving':skipReason(node,size,ctx);
        const element=reason?shell(node,key,size,reason,reason==='moving'||Boolean(ctx.previewIds?.has(node.id))):fullRenderNode(node,key);
        elements.set(node,element);window.WandouCanvasPreview?.prepare(element);
        canvas.append(element);stabilizeMountedNode(element,node);newPortRoots.push(element);
        if(!reason)geometry.delete(node);
        updated++;restored++;changed=true;
      }
    }
    const inspected=large ? Array.from(considered,node=>elements.get(node)).filter(element=>element?.isConnected) : canvas.querySelectorAll('.node');
    for(const element of inspected){
      const node=byId.get(element.dataset.id);if(!node)continue;
      const key=element.dataset.renderKey,isShell=element.dataset.viewportSkipped==='true';
      let size=geometry.get(node);
      if(!isShell&&(readSizes||!size||size.key!==key)){
        size={key,width:element.offsetWidth,height:element.offsetHeight};geometry.set(node,size);
      }
      if(!size)size={key,width:element.offsetWidth,height:element.offsetHeight};
      mounted.set(node.id,size);
      const moving=interacting&&isShell&&movingPhoto(node,ctx)&&!outside(node,size,ctx);
      const reason=moving?'moving':skipReason(node,size,ctx),hide=Boolean(reason);
      const previewRequested=moving||Boolean(ctx.previewIds?.has(node.id));
      if(hide!==isShell||(hide&&(element.dataset.viewportReason!==reason||element.dataset.viewportPreviewRequested!==String(previewRequested))))changes.push({element,node,size,hide,reason,previewRequested});
    }
    for(const path of lines.querySelectorAll('.line-path:not(.temp-line)')){
      const from=byId.get(path.dataset.from),to=byId.get(path.dataset.to),a=mounted.get(path.dataset.from),b=mounted.get(path.dataset.to);
      let hide=false;
      if(nodes.length>=80&&from&&to&&a&&b){
        const x1=(from.x+a.width)*view.zoom+view.x,x2=to.x*view.zoom+view.x,y1=(from.y+a.height/2)*view.zoom+view.y,y2=(to.y+b.height/2)*view.zoom+view.y,pad=240*view.zoom;
        hide=!intersects({left:Math.min(x1,x2)-pad,right:Math.max(x1,x2)+pad,top:Math.min(y1,y2),bottom:Math.max(y1,y2)},ctx.viewport);
      }
      lineChanges.push({group:path.parentElement, path, hide});
    }
    let removed=0;
    for(const {element,node,size,hide,reason,previewRequested} of changes){
      if(hide && element.dataset.viewportSkipped==='true' && reason!=='outside'
        && element.dataset.viewportReason!=='outside'
        && element.dataset.viewportPreviewRequested===String(previewRequested)){
        // The same overview image and ports remain valid after the gesture ends.
        element.dataset.viewportReason=reason;continue;
      }
      // Keep entering nodes visible during a continuous pan/zoom, but bound
      // both teardown and restoration work instead of rebuilding a whole band.
      if(reason==='outside' && virtualPhoto(node) && removed<16){
        geometry.set(node,size);releaseMountedNode(element);element.remove();elements.delete(node);changed=true;removed++;continue;
      }
      if(updated>=(interacting?4:16)&&!pinned(node,ctx)){remaining=true;visibleNow.add(node);continue;}
      if(hide){
        if(reason==='outside'&&virtualPhoto(node)){
          geometry.set(node,size);releaseMountedNode(element);element.remove();elements.delete(node);changed=true;updated++;continue;
        }
        const replacement=shell(node,element.dataset.renderKey,size,reason,previewRequested);
        releaseMountedNode(element);element.replaceWith(replacement);newPortRoots.push(replacement);changed=true;updated++;
      }else if(restored<12||pinned(node,ctx)){
        newPortRoots.push(restore(element,node));restored++;changed=true;updated++;
      }else {remaining=true;visibleNow.add(node);}
    }
    for (const {group, path, hide} of lineChanges) {
      const visibility = hide ? 'hidden' : '';
      if (group.style.visibility !== visibility) group.style.visibility = visibility;
      if (path.style.visibility !== visibility) path.style.visibility = visibility;
    }
    if(newPortRoots.length)updatePendingPort(newPortRoots);
    if(changed)scheduleGroupSelectionFrame();
    if(changed||viewChanged||deferredWireRefresh){
      // Wires share the canvas transform. The padded viewport already holds
      // nearby paths while a gesture moves within the current screen region.
      const reuse=large && interacting && lastWireView
        && Math.abs(view.x-lastWireView.x)<90 && Math.abs(view.y-lastWireView.y)<90
        && Math.abs(view.zoom/lastWireView.zoom-1)<.10;
      deferredWireRefresh=Boolean(reuse);
      if(!reuse){lastWireView={...view};scheduleDrawLinks();}
    }
    lastVisible=visibleNow;
    const full=large ? Array.from(considered).filter(node=>{const el=elements.get(node);return el?.isConnected&&!el.dataset.viewportSkipped;}).length : mounted.size-canvas.querySelectorAll('.viewport-placeholder').length;
    totals={nodes:nodes.length,skipped:nodes.length-full,mountedContents:full,fullContentBudget:FULL_CONTENT_BUDGET,overviewImageBudget:OVERVIEW_IMAGE_BUDGET,overviewImages:canvas.querySelectorAll('.viewport-node-preview').length,detailShells:canvas.querySelectorAll('[data-viewport-reason="detail"]').length,budgetShells:canvas.querySelectorAll('[data-viewport-reason="budget"]').length,links:links.length,mountedLinks:lineChanges.length,skippedLinks:links.length-lineChanges.filter(x=>!x.hide).length};
    if(remaining)schedule(false,true);
  }
  function schedule(readSizes=false,force=false){
    if(!readSizes&&!force&&lastView&&Math.abs(view.x-lastView.x)<80&&Math.abs(view.y-lastView.y)<80&&Math.abs(view.zoom-lastView.zoom)<.04)return;
    measure=measure||readSizes;if(!frame&&!stopped)frame=requestAnimationFrame(flush);
  }
  const originalRender=render;
  render=function(...args){const previous=renderContext;renderContext=context(true);try{return originalRender.apply(this,args);}finally{renderContext=previous;schedule(true);}};
  const originalRefresh=refreshRenderedNode;
  refreshRenderedNode=function(...args){const result=originalRefresh.apply(this,args);schedule(true);return result;};
  const originalTransform=applyCanvasTransform;
  applyCanvasTransform=function(...args){const result=originalTransform.apply(this,args);schedule();return result;};
  const originalSelection=updateSelection;
  updateSelection=function(...args){const result=originalSelection.apply(this,args);schedule(false,true);return result;};
  const originalLinks=drawLinks;
  drawLinks=function(...args){const result=originalLinks.apply(this,args);schedule(false,true);return result;};
  new MutationObserver(()=>{if(nodes.length>=350&&!canvasWrap.matches('.is-zooming,.is-panning'))schedule(false,true);}).observe(canvasWrap,{attributes:true,attributeFilter:['class']});
  new ResizeObserver(()=>schedule(true)).observe(canvasWrap);
  canvas.addEventListener('focusin',()=>schedule(false,true));canvas.addEventListener('focusout',()=>schedule(false,true));
  canvas.addEventListener('load',()=>schedule(true),true);window.addEventListener('pointerup',()=>schedule(true),true);
  window.addEventListener('pagehide',()=>{stopped=true;cancelAnimationFrame(frame);});
  window.WandouCanvasViewport=Object.freeze({stats:()=>({...totals}),visibleLinks,bindRetained,worldSize,omit:node=>virtualPhoto(node)&&renderContext&&!renderContext.nearby.has(node),elementFor:node=>elements.get(node),refresh:()=>schedule(true)});
  if(deferredLargeCanvasRender){const options=deferredLargeCanvasRender;deferredLargeCanvasRender=null;render(options);}
  schedule(true);
})();

;(()=>{const style=document.createElement("style");style.textContent="/* Don't tint switches through the pointer highlight. Keep enabled and disabled tracks neutral. */\nbody.v3-canvas .canvas-pointer-halo[hidden]{display:none!important}\nbody.v3-canvas .node.generator button.test-switch:is([data-auto-split-toggle],[data-transparent-background-toggle]){\n  background:#858585!important;opacity:1!important\n}\nbody.v3-canvas .node.generator button.test-switch:is([data-auto-split-toggle],[data-transparent-background-toggle])[aria-checked=true]{background:var(--pea)!important}\nbody.v3-canvas .node.generator button.test-switch:is([data-auto-split-toggle],[data-transparent-background-toggle])::before{display:none!important}\nbody.v3-canvas .node.generator button.test-switch:disabled .test-switch-knob{outline:1px dashed var(--ui-muted);outline-offset:-2px}\n/* Only suppress the burst of simultaneous palette transitions during a theme change. */\nhtml.wd-theme-swap body.v3-canvas *,html.wd-theme-swap body.v3-canvas *::before,html.wd-theme-swap body.v3-canvas *::after{transition:none!important}\n";document.head.append(style)})();
(()=>{
 let frame=0
 const flag='wd-theme-swap'
 function done(){
  document.documentElement.classList.remove(flag)
  frame=0
 }
 window.addEventListener('wandou-theme-change',()=>{
  document.documentElement.classList.add(flag)
  if(frame)cancelAnimationFrame(frame)
  frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(done)})
 })
 window.addEventListener('pagehide',()=>{cancelAnimationFrame(frame);done()})
})()
