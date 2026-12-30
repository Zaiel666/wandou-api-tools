// D15 and D15A decorate the existing controls. No prototype click handlers,
// sample account, example filenames, image results or remote assets are loaded.
(() => {
  'use strict';
  if (['ps','annotation'].includes(new URLSearchParams(location.search).get('studio'))) return;
  // Exact 12-unit artwork from the D15 "创建节点" section.
  const pixels = {
    image: '<svg class="stitch-pixel" aria-hidden="true" style="color:#0C1E3E" viewBox="0 0 12 12" shape-rendering="crispEdges" fill="currentColor"><rect x="1" y="2" width="10" height="8" fill="none" stroke="currentColor" stroke-width="1.5"></rect><rect x="3" y="4" width="2" height="2"></rect><rect x="2" y="7" width="3" height="2"></rect><rect x="5" y="6" width="5" height="3"></rect></svg>',
    sketch: '<svg class="stitch-pixel" aria-hidden="true" style="color:#236E12" viewBox="0 0 12 12" shape-rendering="crispEdges" fill="currentColor"><rect x="2" y="2" width="8" height="6" fill="none" stroke="currentColor" stroke-width="1.5"></rect><rect x="3" y="8" width="2" height="3"></rect><rect x="7" y="8" width="2" height="3"></rect><rect x="4" y="4" width="4" height="2"></rect></svg>',
    generator: '<svg class="stitch-pixel" aria-hidden="true" style="color:#236E12" viewBox="0 0 12 12" shape-rendering="crispEdges" fill="currentColor"><rect x="5" y="1" width="2" height="2"></rect><rect x="5" y="9" width="2" height="2"></rect><rect x="1" y="5" width="2" height="2"></rect><rect x="9" y="5" width="2" height="2"></rect><rect x="3" y="3" width="6" height="6" opacity="0.35"></rect><rect x="5" y="5" width="2" height="2"></rect></svg>',
    video: '<svg class="stitch-pixel" aria-hidden="true" style="color:#5F5B7A" viewBox="0 0 12 12" shape-rendering="crispEdges" fill="currentColor"><rect x="1" y="2" width="10" height="8" fill="none" stroke="currentColor" stroke-width="1.5"></rect><rect x="4" y="4" width="2" height="4"></rect><rect x="6" y="5" width="2" height="2"></rect></svg>',
    batch: '<svg class="stitch-pixel" aria-hidden="true" style="color:#451A03" viewBox="0 0 12 12" shape-rendering="crispEdges" fill="currentColor"><rect x="1" y="1" width="4" height="4"></rect><rect x="7" y="1" width="4" height="4" opacity="0.5"></rect><rect x="1" y="7" width="4" height="4" opacity="0.5"></rect><rect x="7" y="7" width="4" height="4"></rect></svg>',
    keyword: '<svg class="stitch-pixel" aria-hidden="true" style="color:#454839" viewBox="0 0 12 12" shape-rendering="crispEdges" fill="currentColor"><rect x="2" y="1" width="8" height="10" fill="none" stroke="currentColor" stroke-width="1.5"></rect><rect x="4" y="3" width="4" height="1.5"></rect><rect x="4" y="5.5" width="4" height="1.5"></rect><rect x="4" y="8" width="2.5" height="1.5"></rect></svg>',
    png: '<svg class="stitch-pixel" aria-hidden="true" style="color:#052E16" viewBox="0 0 12 12" shape-rendering="crispEdges" fill="currentColor"><rect x="2" y="2" width="4" height="4"></rect><rect x="6" y="6" width="4" height="4"></rect><rect x="6" y="2" width="4" height="4" opacity="0.25"></rect><rect x="2" y="6" width="4" height="4" opacity="0.25"></rect></svg>',
    outpaint: '<svg class="stitch-pixel" aria-hidden="true" style="color:#236E12" viewBox="0 0 12 12" shape-rendering="crispEdges" fill="currentColor"><rect x="1" y="1" width="3" height="1.5"></rect><rect x="1" y="1" width="1.5" height="3"></rect><rect x="8" y="1" width="3" height="1.5"></rect><rect x="9.5" y="1" width="1.5" height="3"></rect><rect x="1" y="9.5" width="3" height="1.5"></rect><rect x="1" y="8" width="1.5" height="3"></rect><rect x="8" y="9.5" width="3" height="1.5"></rect><rect x="9.5" y="8" width="1.5" height="3"></rect><rect x="4" y="4" width="4" height="4" opacity="0.6"></rect></svg>',
    style: '<svg class="stitch-pixel" aria-hidden="true" style="color:#5F5B7A" viewBox="0 0 12 12" shape-rendering="crispEdges" fill="currentColor"><rect x="2" y="2" width="3" height="3"></rect><rect x="7" y="2" width="3" height="3" opacity="0.6"></rect><rect x="2" y="7" width="3" height="3" opacity="0.4"></rect><rect x="5" y="5" width="5" height="5"></rect></svg>',
    psd: '<svg class="stitch-pixel" aria-hidden="true" style="color:#0C1E3E" viewBox="0 0 12 12" shape-rendering="crispEdges" fill="currentColor"><rect x="2" y="2" width="8" height="2"></rect><rect x="2" y="5" width="8" height="2" opacity="0.7"></rect><rect x="2" y="8" width="8" height="2" opacity="0.45"></rect></svg>',
    svg: '<svg class="stitch-pixel" aria-hidden="true" style="color:#451A03" viewBox="0 0 12 12" shape-rendering="crispEdges" fill="currentColor"><rect x="1" y="1" width="3" height="3"></rect><rect x="8" y="8" width="3" height="3"></rect><rect x="4" y="4" width="2" height="2"></rect><rect x="6" y="6" width="2" height="2"></rect></svg>',
    gif: '<svg class="stitch-pixel" aria-hidden="true" style="color:#052E16" viewBox="0 0 12 12" shape-rendering="crispEdges" fill="currentColor"><rect x="1" y="3" width="6" height="6" fill="none" stroke="currentColor" stroke-width="1.5"></rect><rect x="8" y="4" width="3" height="4" opacity="0.6"></rect><rect x="3" y="5" width="2" height="2"></rect></svg>',
    audio: '<svg class="stitch-pixel" aria-hidden="true" style="color:#0C1E3E" viewBox="0 0 12 12" shape-rendering="crispEdges" fill="currentColor"><rect x="1" y="5" width="2" height="3"></rect><rect x="4" y="2" width="2" height="8"></rect><rect x="7" y="4" width="2" height="5"></rect><rect x="10" y="3" width="1.5" height="6"></rect></svg>',
    director: '<svg class="stitch-pixel" aria-hidden="true" style="color:#236E12" viewBox="0 0 12 12" shape-rendering="crispEdges" fill="currentColor"><rect x="3" y="1" width="6" height="2"></rect><rect x="1" y="3" width="2" height="6"></rect><rect x="9" y="3" width="2" height="6"></rect><rect x="3" y="9" width="6" height="2"></rect><rect x="4" y="4" width="4" height="4" opacity="0.5"></rect></svg>'
  };
  const q = selector => document.querySelector(selector);
  // The canvas transforms nodes, but its floating toolbar stays in screen pixels.
  function fitRatioMenu(picker) {
    const anchor = picker.getBoundingClientRect();
    const scale = anchor.height / picker.offsetHeight;
    if (!(scale > 0)) return;
    const canvas = q('.canvas-wrap').getBoundingClientRect();
    const bar = q('.test-canvas-toolbar')?.getBoundingClientRect();
    const floor = bar?.height ? Math.min(canvas.bottom,bar.top) : canvas.bottom;
    const above = (anchor.top - canvas.top - 8) / scale - 6;
    const below = (floor - anchor.bottom - 8) / scale - 6;
    const up = below < 340 && above > below;
    picker.classList.toggle('open-up',up);
    picker.style.setProperty('--ratio-space', Math.max(0,Math.floor(up ? above : below))+'px');
  }
  function bindPickerNavigation() {
    // The existing triggers stop click propagation. Close the other group
    // before that happens, including keyboard-initiated trigger clicks.
    document.addEventListener('click',event=>{
      const trigger=event.target.closest('[data-assistant-picker-trigger],.node-select-trigger');
      if (!trigger) return;
      if (trigger.hasAttribute('data-assistant-picker-trigger')) {
        closeNodeSelects();
        return;
      }
      closeAssistantPickers();
      const picker=trigger.closest('[data-node-select]:not(.open)');
      if (picker?.querySelector('.ratio-menu')) fitRatioMenu(picker);
    },true);
    document.addEventListener('keydown',event=>{
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const key=event.key;
      if (!['ArrowDown','ArrowUp','Home','End','Escape'].includes(key)) return;
      // Resolution opens directly on arrow keys without a trigger click.
      if (event.target.closest('.test-resolution-picker') && key!=='Escape') closeAssistantPickers();
      const field=event.target.closest('[data-assistant-picker]');
      if (!field) return;
      const trigger=field.querySelector('[data-assistant-picker-trigger]');
      const open=field.classList.contains('open');
      if (key==='Escape' && !open) return;
      event.preventDefault();
      event.stopPropagation();
      if (key==='Escape') {
        closeAssistantPickers();
        trigger.focus();
        return;
      }
      if (!open) trigger.click();
      const options=[...field.querySelectorAll('[data-assistant-picker-option]:not(:disabled)')];
      if (!options.length) return;
      const current=options.indexOf(event.target.closest('[data-assistant-picker-option]') || field.querySelector('[aria-selected=true]'));
      const next=key==='Home' ? 0 : key==='End' ? options.length-1 :
        (current+(key==='ArrowDown' ? 1 : -1)+options.length)%options.length;
      options[next].focus();
    },true);
    window.addEventListener('resize',()=>{
      const menu=q('[data-node-select].open > .ratio-menu');
      if (menu) fitRatioMenu(menu.parentElement);
    });
  }
  function mount() {
    const sidebar = q('.sidebar'), app = q('.app');
    if (!sidebar || !app || mount.complete) return;
    mount.complete=true;
    document.body.classList.add('v3-canvas');
    bindPickerNavigation();

    const nodeButtons = [...sidebar.querySelectorAll('.button-grid:has([data-add-node]) button')];
    for (const button of nodeButtons) {
      const type = button.dataset.addNode || (button.querySelector('[src$="director-cube.svg"]') ? 'director' : '');
      if (pixels[type]) button.insertAdjacentHTML('afterbegin',pixels[type]);
    }
    const footer = document.createElement('div');
    footer.className = 'stitch-footer';
    footer.textContent = '节点画布工作区';
    sidebar.append(footer);

    // Preserve each control's original element, label, focus and listeners.
    const symbol = (element, name) => {
      if (!element) return;
      const glyph = document.createElement('span');
      glyph.setAttribute('aria-hidden','true');
      glyph.className = 'stitch-icon';
      glyph.textContent = name;
      element.prepend(glyph);
    };
    const resources = [...sidebar.querySelectorAll('.gallery-entry')];
    resources.forEach((b,i)=>symbol(b,['photo_library','video_library','bookmark','auto_fix_high','grid_view'][i]));
    for (const [tool, glyph] of Object.entries({
      select:'arrow_selector_tool', 'select-all':'crop_free', pan:'pan_tool',
      minus:'remove', plus:'add', arrange:'grid_view', undo:'undo', redo:'redo'
    })) symbol(q('[data-tool="'+tool+'"]'), glyph);
    for (const [selector, glyph] of Object.entries({
      '.assistant-title-mark':'auto_awesome', '.assistant-orb':'auto_awesome',
      '#assistantSendButton':'arrow_upward', '#assistantAttachButton':'attach_file',
      '.assistant-history-toggle':'history', '#assistantCloseButton':'keyboard_double_arrow_right'
    })) symbol(q(selector),glyph);
    const starters = [...document.querySelectorAll('#assistantStarterCards strong')];
    starters.forEach((title,i)=>symbol(title,['lightbulb','account_tree','explore','auto_awesome'][i]));
    document.fonts.load('16px StitchCanvasSymbols').then(fonts=>{
      if (fonts.length) document.body.classList.add('stitch-symbols');
    }).catch(()=>{}); // Retain bundled legacy icons if the font isn't available.

    // D15A keeps every icon in view and reveals names together on hover.
    const project = q('#projectHubButton');
    project.insertAdjacentHTML('afterbegin','<svg class="stitch-folder" viewBox="0 0 12 12" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true"><rect x="1" y="2" width="4" height="2"/><rect x="1" y="4" width="10" height="6" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="3" y="6" width="6" height="2" opacity="0.6"/></svg>');
    project.setAttribute('aria-label','项目合集');
    const targets = [q('.brand'),project,...nodeButtons,...resources];
    const labels = document.createElement('div');
    labels.className = 'stitch-labels';
    labels.setAttribute('aria-hidden','true');
    const entries = targets.map((target,i)=>{
      const label=document.createElement('span');
      label.textContent = i===0 ? target.querySelector('h1').firstChild.textContent :
        (target.getAttribute('aria-label') || [...target.childNodes].filter(c=>c.nodeType===3).map(c=>c.textContent).join('').trim() || target.querySelector('span:last-child')?.textContent);
      labels.append(label);
      return label;
    });
    document.body.append(labels);
    function positionLabels() {
      const show = app.classList.contains('sidebar-collapsed') && sidebar.matches(':hover,:focus-within');
      labels.hidden = !show;
      if (!show) return;
      const rects = targets.map(t=>t.getBoundingClientRect());
      entries.forEach((entry,i)=>{
        entry.style.top = (rects[i].top + rects[i].height/2) + 'px';
        entry.classList.toggle('active', targets[i].matches(':hover,:focus-visible'));
      });
    }
    for (const name of ['pointerover','pointerleave','focusin','focusout','scroll'])
      sidebar.addEventListener(name,positionLabels,{passive:true});
    new MutationObserver(positionLabels).observe(app,{attributes:true,attributeFilter:['class']});
    positionLabels();

    // Use the existing move/resize geometry so the rail and toolbar track the
    // panel. Do not alter any saved position or restore over a user adjustment.
    function defaultAssistant() {
      if (typeof applyAssistantPanelGeometry!=='function' || document.body.dataset.canvasReady!=='true') return;
      try { if (canvasTestStorage.getItem(assistantPanelGeometryStorageKey)) return; } catch {return;}
      if (q('#assistantPanel').matches('.moving,.resizing')) return;
      const width = Math.min(innerWidth, innerWidth>=1280 ? 358 : 328);
      const gap = Math.min(80,Math.max(0,(innerHeight-360)/2));
      applyAssistantPanelGeometry({left:innerWidth-width-16,top:gap,width,height:innerHeight-gap*2},false);
    }
    function frameStarter() {
      // Frame only the untouched two-node starter. Keep real project views,
      // node dimensions, connections and saved transforms intact.
      // The shell may have already autosaved its first frame, so distinguish
      // a new project by its creation time as well as the exact starter pair.
      const project=projects.find(item=>item.id===activeProjectId);
      if (!(Number(project?.createdAt)>=performance.timeOrigin) || nodes.length!==2 ||
        nodes[0].type!=='image' || nodes[1].type!=='generator' || nodes[1].prompt!==defaultPrompt ||
        nodes[0].x!==70 || nodes[0].y!==130 || nodes[1].x!==460 || nodes[1].y!==40 ||
        !q('.node.image .reference-empty-visual') || !app.classList.contains('assistant-open')) return;
      const area=canvasFitViewport();
      if(area.width<240 || area.height<240) return;
      const height=Math.max(530,q('.node.generator')?.offsetHeight || 0);
      view.zoom=Math.min(0.7,(area.width-24)/870,(area.height-32)/height);
      view.x=area.left+12-70*view.zoom;
      view.y=area.top+Math.max(24,Math.min(72,area.height-height*view.zoom))-40*view.zoom;
      applyCanvasTransform();
    }
    defaultAssistant();
    requestAnimationFrame(frameStarter);
    window.addEventListener('resize',()=>{defaultAssistant();positionLabels();});

    // Fixed-height prompt box + expand icon before char count + themed prompt editor modal
    function openPromptModal(sourceTextarea) {
      document.querySelector('dialog.wd-prompt-modal')?.close();
      const dialog = document.createElement('dialog');
      dialog.className = 'wd-prompt-modal';
      dialog.innerHTML =
        '<div class="wd-pm-head">' +
          '<div class="wd-pm-title"><span>编辑提示词</span><span class="wd-pm-count"></span></div>' +
          '<button type="button" class="wd-pm-shrink" title="缩小并保存" aria-label="缩小并保存">' +
            '<svg viewBox="0 0 24 24"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M10 14l-7 7"/></svg>' +
          '</button>' +
        '</div>' +
        '<div class="wd-pm-body"><textarea class="wd-pm-textarea" placeholder="在此清晰编辑完整提示词..."></textarea></div>' +
        '<div class="wd-pm-foot">' +
          '<span class="wd-pm-hint">内容实时自动同步至节点 · Ctrl+Enter 保存并关闭</span>' +
          '<button type="button" class="wd-pm-save">保存</button>' +
        '</div>';
      const editor = dialog.querySelector('.wd-pm-textarea');
      const countEl = dialog.querySelector('.wd-pm-count');
      const shrinkBtn = dialog.querySelector('.wd-pm-shrink');
      const saveBtn = dialog.querySelector('.wd-pm-save');
      editor.value = sourceTextarea.value || '';
      const syncBack = () => {
        countEl.textContent = Array.from(editor.value).length + ' 字';
        if (sourceTextarea.isConnected && sourceTextarea.value !== editor.value) {
          sourceTextarea.value = editor.value;
          sourceTextarea.dispatchEvent(new Event('input', { bubbles: true }));
        }
      };
      syncBack();
      editor.addEventListener('input', syncBack);
      editor.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); syncBack(); dialog.close(); }
      });
      shrinkBtn.onclick = () => { syncBack(); dialog.close(); };
      saveBtn.onclick = () => { syncBack(); dialog.close(); };
      dialog.addEventListener('click', e => { if (e.target === dialog) { syncBack(); dialog.close(); } });
      dialog.addEventListener('close', () => { syncBack(); dialog.remove(); sourceTextarea.focus(); });
      document.body.append(dialog);
      dialog.showModal();
      editor.focus();
      editor.setSelectionRange(editor.value.length, editor.value.length);
    }

    let promptEnhanceScheduled = false;
    function enhancePrompts(root) {
      const wraps = (root || document).querySelectorAll('.node.generator .prompt-field-wrap');
      for (const wrap of wraps) {
        const ta = wrap.querySelector('textarea.prompt-textarea');
        if (!ta) continue;
        const nextText = Array.from(ta.value || '').length + ' 字';
        let tools = wrap.querySelector(':scope > .wd-prompt-tools');
        if (!tools) {
          tools = document.createElement('div');
          tools.className = 'wd-prompt-tools';
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'wd-prompt-expand';
          btn.title = '放大编辑提示词';
          btn.setAttribute('aria-label', '放大编辑提示词');
          btn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>';
          btn.addEventListener('pointerdown', e => e.stopPropagation());
          btn.addEventListener('click', e => { e.stopPropagation(); openPromptModal(ta); });
          const count = document.createElement('span');
          count.className = 'wd-prompt-count';
          count.textContent = nextText;
          tools.append(btn, count);
          wrap.append(tools);
          const updateCount = () => {
            const t = Array.from(ta.value || '').length + ' 字';
            if (count.textContent !== t) count.textContent = t;
          };
          ta.addEventListener('input', updateCount);
        } else {
          const count = tools.querySelector('.wd-prompt-count');
          if (count && count.textContent !== nextText) count.textContent = nextText;
        }
      }
    }
    window.wdEnhancePromptRow = enhancePrompts;
    function scheduleEnhancePrompts() {
      if (promptEnhanceScheduled) return;
      promptEnhanceScheduled = true;
      requestAnimationFrame(() => {
        promptEnhanceScheduled = false;
        enhancePrompts(stageEl);
      });
    }
    const stageEl = q('#canvas') || q('.canvas-wrap') || document.body;
    const promptObs = new MutationObserver((records) => {
      for (const r of records) {
        if (r.target?.closest?.('.wd-prompt-tools')) continue;
        if (r.addedNodes && r.addedNodes.length) {
          scheduleEnhancePrompts();
          return;
        }
      }
    });
    promptObs.observe(stageEl, { childList: true, subtree: true });
    enhancePrompts(stageEl);
  }
  // Legacy boot decorates the toolbar and the director module after the
  // project opens. Listen at their two small mount points only.
  function waitForControls() {
    const grid=q('.sidebar .button-grid');
    if (!grid) return;
    const observer=new MutationObserver(check);
    function check() {
      if (document.body.dataset.testReady!=='true' || !grid.querySelector('[src$="director-cube.svg"]')) return;
      observer.disconnect();
      mount();
    }
    observer.observe(document.body,{attributes:true,attributeFilter:['data-test-ready']});
    observer.observe(grid,{childList:true});
    check();
  }
  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded',waitForControls,{once:true});
  else waitForControls();
})();
