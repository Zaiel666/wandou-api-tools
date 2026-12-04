'use strict';

window.createMemberImages = function createMemberImages(api) {
  const $=selector=>document.querySelector(selector);
  const form=$('#member-image-form'), prompt=$('#member-image-prompt'), button=form.querySelector('button');
  const quote=$('#member-image-quote'), status=$('#member-image-status'), result=$('#member-image-result');
  const balance=$('#member-image-balance');
  let accountState=null, pending=null, currentJob=null, revision=0, timer, opening=false, submitting=false;
  const active=job=>job?.status==='queued'||job?.status==='running';
  const jobStatus={queued:'等待生成，已预留算力。',running:'正在生成，关闭页面后可在消费记录中查看。',succeeded:'图片已生成。',failed:'这次生成未完成，预留算力已退回。'};

  function updateControls() {
    prompt.disabled=submitting||active(currentJob)||Boolean(pending);
    button.disabled=submitting||active(currentJob)||!accountState?.available;
    button.textContent=pending&&!submitting?'查看提交结果':'生成图片';
  }

  function renderJob(job,amount) {
    currentJob=job;
    balance.textContent=amount;
    status.textContent=jobStatus[job.status]||'正在确认任务状态。';
    result.replaceChildren();
    if(job.imageAvailable){
      const image=document.createElement('img');
      const link=document.createElement('a');
      image.alt='生成结果';
      image.src='/api/member/images/'+job.id+'/file';
      link.className='secondary';
      link.href='/api/member/images/'+job.id+'/download';
      link.textContent='下载图片';
      result.append(image,link);
    }
    updateControls();
    clearTimeout(timer);
    if(active(job))timer=setTimeout(()=>void poll(job.id,revision),3000);
  }

  async function poll(id,version) {
    if(version!==revision||currentJob?.id!==id)return;
    try{
      const data=await api('/member/images/'+id);
      if(version===revision&&currentJob?.id===id)renderJob(data.job,data.balance);
    }catch(error){
      if(version!==revision||currentJob?.id!==id)return;
      status.textContent=error.status===401?'登录已过期，请重新登录后查看消费记录。':'暂时读不到状态，请稍后查看消费记录。';
      if(error.status!==401)timer=setTimeout(()=>void poll(id,version),6000);
    }
  }

  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(!accountState?.available||submitting||active(currentJob))return;
    const version=revision;
    pending ||= {requestId:crypto.randomUUID(),prompt:prompt.value.trim(),price:accountState.price};
    submitting=true;
    status.textContent='正在提交生图任务…';
    updateControls();
    try{
      const data=await api('/member/images',pending);
      if(version!==revision)return;
      pending=null;
      renderJob(data.job,data.balance);
    }catch(error){
      if(version!==revision)return;
      if(error.status && error.status<500)pending=null;
      status.textContent=pending?'暂未收到任务号。可核对同一次提交。':error.message;
    }finally{
      if(version===revision){submitting=false;updateControls();}
    }
  });

  return {
    async open() {
      if(opening)return;
      opening=true;
      const version=revision;
      try {
        const [state,history]=await Promise.all([api('/member/wallet'),api('/history')]);
        if(version!==revision)return;
        accountState=state;
        balance.textContent=state.balance;
        quote.textContent=state.available?state.model+' · 1024 × 1024 · 每张 '+state.price+' 算力':'账户生图暂未开放。';
        if(!submitting&&!pending&&!currentJob&&history.jobs.length)renderJob(history.jobs[0],state.balance);
      }catch(error){if(version===revision)quote.textContent=error.message;}
      finally{if(version===revision){opening=false;updateControls();}}
    },
    reset() {
      revision++;
      clearTimeout(timer);
      accountState=pending=currentJob=null;
      opening=submitting=false;
      form.reset();
      balance.textContent='—';
      quote.textContent='正在读取生图设置…';
      status.textContent='';
      result.replaceChildren();
      updateControls();
    }
  };
};
