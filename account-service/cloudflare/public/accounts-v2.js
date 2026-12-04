'use strict';

const $ = selector => document.querySelector(selector);
const admin = location.pathname === '/admin';
const form = $('#auth-form');
const emailField = $('#email');
const passwordField = $('#password');
const confirmation = $('#confirm');
const codeField = $('#auth-code');
const sendButton = $('#send-auth-code');
const submit = $('#auth-submit');
const sendStatus = $('#auth-code-status');
const errorText = $('#auth-error');
let mode = admin || ['/login','/account'].includes(location.pathname) ? 'login' : 'register';

try {
  const theme = localStorage.getItem('theme');
  if(theme==='dark')document.documentElement.dataset.theme='dark';
} catch {}

$('#theme').addEventListener('click',()=>{
  const theme = document.documentElement.dataset.theme==='dark'?'light':'dark';
  document.documentElement.dataset.theme=theme;
  try {localStorage.setItem('theme',theme);} catch {}
});

async function api(path,body) {
  const options={credentials:'same-origin',signal:AbortSignal.timeout(25000)};
  if(body)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json','X-Wandou-Client':'account-lab'},body:JSON.stringify(body)});
  let response,data;
  try {
    response=await fetch('/api'+path,options);
    data=await response.json();
  } catch {
    throw new Error('账户服务暂时不可用，请稍后再试。');
  }
  if(!response.ok)throw Object.assign(new Error(data.error||'账户服务暂时不可用，请稍后再试。'),{status:response.status});
  return data;
}

function show(user) {
  $('#auth-view').hidden=Boolean(user);
  if(!admin) {
    memberCenter.show(user);
    return;
  }
  $('#signed-in').hidden=!user;
  $('#verified-email').textContent=user?.email||'';
  $('#account-title').textContent=admin?'管理员账户':'我的账户';
  walletAdmin.show(user);
}

const memberCenter=admin?null:window.createMemberCenter(api,()=>show(null));
const walletAdmin=admin?window.createWalletAdmin(api):null;

function select(next) {
  mode=next;
  const registration=mode==='register';
  const needCode=registration||admin;
  $('#auth-title').textContent=admin?(registration?'首次设置管理员密码':'管理员登录'):(registration?'创建豌豆 AI 账户':'登录豌豆 AI');
  document.querySelectorAll('[data-auth-mode]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.authMode===mode)));
  $('#confirm-label').hidden=!registration;
  confirmation.disabled=!registration;
  $('#auth-code-panel').hidden=!needCode;
  codeField.required=needCode;
  codeField.disabled=!needCode;
  passwordField.autocomplete=registration?'new-password':'current-password';
  submit.textContent=admin?(registration?'设置密码并登录':'登录管理账户'):(registration?'注册并登录':'登录');
  codeField.value='';
  sendStatus.textContent='';
  errorText.textContent='';
}

if(admin) {
  $('[data-auth-mode=register]').textContent='首次设置';
  $('[data-auth-mode=login]').textContent='管理员登录';
  $('#auth-subtitle').textContent='使用管理员邮箱接收验证码。';
}
document.querySelectorAll('[data-auth-mode]').forEach(button=>button.addEventListener('click',()=>select(button.dataset.authMode)));
select(mode);

sendButton.addEventListener('click',async()=>{
  if(!emailField.reportValidity() || (admin&&!passwordField.reportValidity())) return;
  const address=emailField.value;
  const selected=mode;
  sendButton.disabled=true;
  try {
    const body=admin?{email:address,password:passwordField.value,mode:mode==='register'?'setup':'login'}:{email:address,purpose:'register'};
    await api(admin?'/admin-auth/begin':'/register-code',body);
    if(emailField.value===address&&mode===selected)sendStatus.textContent='请查看邮件，验证码 5 分钟内有效。';
  } catch(error) {sendStatus.textContent=error.message;}
  finally {sendButton.disabled=false;}
});

form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(mode==='register' && passwordField.value!==confirmation.value) {
    errorText.textContent='两次输入的密码不一致。';
    return;
  }
  submit.disabled=true;
  errorText.textContent='';
  try {
    const body={email:emailField.value,password:passwordField.value};
    if (mode==='register' || admin) body.code=codeField.value;
    if (admin) body.mode=mode==='register'?'setup':'login';
    const data=await api(admin?'/admin-auth/verify':mode==='register'?'/register':'/login',body);
    show(data.user);
    form.reset();
  } catch(error) {errorText.textContent=error.message;}
  finally {submit.disabled=false;}
});

async function logout(event) {
  const control=event.currentTarget;
  control.disabled=true;
  try {
    await api(admin?'/admin/session/logout':'/logout',{});
    $('#account-message').textContent='';
    show(null);
    select('login');
  } catch(error) {$('#account-message').textContent=error.message;}
  finally {control.disabled=false;}
}
$('#sign-out').addEventListener('click',logout);
$('#mobile-logout')?.addEventListener('click',logout);

api(admin?'/admin/session':'/me').then(data=>show(data.user)).catch(error=>{errorText.textContent=error.message;});

