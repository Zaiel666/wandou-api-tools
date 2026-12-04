'use strict';

window.createWalletAdmin = function createWalletAdmin(api) {
  const $=selector=>document.querySelector(selector);
  const lookup=$('#member-lookup-form'), email=$('#manual-email');
  const credit=$('#manual-credit-form'), plan=$('#manual-plan'), custom=$('#manual-custom');
  const settings=$('#image-settings-form');
  const lookupStatus=$('#member-lookup-status'), creditStatus=$('#manual-credit-status'), settingsStatus=$('#image-settings-status');
  const keyForm=$('#provider-key-form'), verifyForm=$('#provider-verify-form'), keyStatus=$('#provider-action-status');
  let target=null, revision=0, probeTimer;

  async function refresh(version=revision,writeSettings=true) {
    const state=await api('/admin/wallet');
    if(version!==revision)return;
    if(writeSettings){
      $('#image-settings-price').value=state.price || '';
      $('#image-settings-limit').value=state.dailyLimit || '';
      $('#image-settings-enabled').checked=state.enabled;
    }
    $('#image-settings-enabled').disabled=state.keyPhase!=='passed'||!state.transportReady;
    $('#image-settings-current').textContent=state.available
      ? state.model+' · 1024 × 1024 · 每张 '+state.price+' 算力'
      : state.keyPhase==='passed'&&state.transportReady?'请确认扣费标准和每日上限。':'密钥验证通过后可开启账户生图。';
    const labels={missing:'尚未填写密钥。',idle:'密钥已加密保存，等待生图验证。',queued:'已提交验证，正在等待生成。',
      running:'正在生成验证图片。',passed:'已通过真实生图验证。',failed:'这次未收到有效图片，请核对渠道后再试。'};
    $('#provider-key-current').textContent=state.keyStorageReady?labels[state.keyPhase]:'密钥存储暂未就绪。';
    const inProgress=state.keyPhase==='queued'||state.keyPhase==='running';
    keyForm.hidden=!state.keyStorageReady||inProgress;
    verifyForm.hidden=!state.transportReady||!['idle','failed'].includes(state.keyPhase);
    clearTimeout(probeTimer);
    if(inProgress)probeTimer=setTimeout(()=>void poll(version),3000);
  }

  async function poll(version) {
    try { await refresh(version,false); }
    catch {if(version===revision)probeTimer=setTimeout(()=>void poll(version),6000);}
  }

  async function submit(event,status,action) {
    event.preventDefault();
    const version=revision;
    const control=event.submitter;
    control.disabled=true;
    status.textContent='';
    try {await action(version);}
    catch(error){if(version===revision)status.textContent=error.message;}
    finally {control.disabled=false;}
  }

  function resetTarget() {
    target=null;
    credit.hidden=true;
    lookupStatus.textContent='';
    creditStatus.textContent='';
  }
  email.addEventListener('input',resetTarget);
  plan.addEventListener('change',()=>{
    custom.disabled=plan.value!=='custom';
    $('#manual-custom-label').hidden=custom.disabled;
  });
  lookup.addEventListener('submit',event=>submit(event,lookupStatus,async version=>{
    resetTarget();
    const submitted=email.value;
    const result=await api('/admin/wallet/lookup',{email:submitted});
    if(version!==revision||email.value!==submitted)return;
    target=result.account;
    credit.hidden=false;
    lookupStatus.textContent=target.email+' · 可用 '+target.balance+' 算力';
    $('#manual-reference').focus();
  }));
  credit.addEventListener('submit',event=>submit(event,creditStatus,async version=>{
    const account=target;
    if(!account)return;
    const paidCents=plan.value==='custom'?custom.valueAsNumber*100:Number(plan.value);
    const password=$('#manual-password');
    let result;
    try {
      result=await api('/admin/wallet/credit',{email:account.email,accountId:account.id,paidCents,
        custom:plan.value==='custom',reference:$('#manual-reference').value,password:password.value});
    } finally {if(version===revision)password.value='';}
    if(version!==revision||account!==target)return;
    target=result.account;
    lookupStatus.textContent=target.email+' · 可用 '+target.balance+' 算力';
    creditStatus.textContent=(result.duplicate?'该交易已入账。':'已到账 '+result.credits+' 算力。')+' 流水编号 '+result.entryId+'。';
    $('#manual-reference').value='';
  }));
  settings.addEventListener('submit',event=>submit(event,settingsStatus,async version=>{
    const password=$('#image-settings-password');
    try {
      await api('/admin/wallet/settings',{
        price:$('#image-settings-price').valueAsNumber,
        dailyLimit:$('#image-settings-limit').valueAsNumber,
        enabled:$('#image-settings-enabled').checked,password:password.value
      });
    } finally {if(version===revision)password.value='';}
    if(version!==revision)return;
    await refresh(version);
    if(version===revision)settingsStatus.textContent='生图设置已保存。';
  }));
  keyForm.addEventListener('submit',event=>submit(event,keyStatus,async version=>{
    const key=$('#provider-key'), password=$('#provider-key-password');
    const sent={key:key.value,password:password.value};
    key.value=password.value='';
    await api('/admin/wallet/provider-key',sent);
    if(version!==revision)return;
    await refresh(version);
    if(version===revision)keyStatus.textContent='密钥已保存。可单独提交生图验证。';
  }));
  verifyForm.addEventListener('submit',event=>submit(event,keyStatus,async version=>{
    const password=$('#provider-verify-password'), confirm=$('#provider-verify-charge');
    const sent={password:password.value,confirmCharge:confirm.checked};
    password.value='';
    confirm.checked=false;
    await api('/admin/wallet/verify-key',sent);
    if(version!==revision)return;
    await refresh(version,false);
    if(version===revision)keyStatus.textContent='验证已提交。';
  }));
  return {
    show(user) {
      const version=++revision;
      clearTimeout(probeTimer);
      resetTarget();
      lookup.reset();
      credit.reset();
      plan.dispatchEvent(new Event('change'));
      settings.reset();
      keyForm.reset();
      verifyForm.reset();
      keyForm.hidden=verifyForm.hidden=true;
      keyStatus.textContent='';
      settingsStatus.textContent='';
      $('#image-settings-current').textContent='';
      if(user)void refresh(version).catch(error=>{if(version===revision)settingsStatus.textContent=error.message;});
    }
  };
};
