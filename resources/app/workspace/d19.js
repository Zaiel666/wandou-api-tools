document.querySelectorAll('[data-edit]').forEach((b,i)=>b.onclick=()=>{const field=document.getElementById(i?'output-path':'install-path');field.readOnly=false;field.focus();field.select()});
for(const btn of document.querySelectorAll('button'))if(['close','remove'].includes(btn.textContent.trim()))btn.onclick=()=>parent.wandouWorkspace?.home();
