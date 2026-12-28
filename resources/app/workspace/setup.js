    function goInstallStep(step) {
      [1, 2, 3].forEach((n) => {
        document.getElementById('install-step-' + n).hidden = n !== step;
        const tab = document.getElementById('step-tab-' + n);
        tab.className = n === step
          ? 'px-2.5 py-1 rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm transition-colors'
          : 'px-2.5 py-1 rounded-sm text-light-on-surface-variant hover:text-light-on-surface font-label text-label-sm transition-colors';
      });
    }

const $=id=>document.getElementById(id),call=window.setup.send;
let step=1,toastTimer;
const buttons=Array.from(document.querySelectorAll('#install-step-1 button'));
function show(n){step=n;goInstallStep(n);requestAnimationFrame(()=>call('size',document.body.firstElementChild.offsetHeight))}
function tip(value){clearTimeout(toastTimer);$('install-toast-msg').textContent=value;$('install-toast').classList.remove('hidden');toastTimer=setTimeout(()=>$('install-toast').classList.add('hidden'),6000)}
function fill(data){
 if(data.version){
  const v='v'+data.version;
  if($('setup-version'))$('setup-version').textContent=v;
  document.title='豌豆工作站 安装 · '+data.version;
 }
 for(const key of ['install','output'])$(key+'-path').value=data[key];
 $('output-hint').textContent=data.space;$('location-hint').textContent=data.hint;
 if(buttons[2])buttons[2].textContent=data.existing?'覆盖升级工作站':'开始安装';
}
document.querySelector('[aria-label="最小化"]').onclick=()=>call('min');
document.querySelector('[aria-label="关闭安装程序"]').onclick=()=>step===2?tip('正在写入文件，请等待完成'):call('close');
for(let i=0;i<2;i++)buttons[i].onclick=async()=>{const r=await call('pick',i?'output':'install');if(r?.error)return tip(r.error);if(r)fill(r)};
buttons[2].onclick=async()=>{
 if(step!==1)return;
 if(!$('consent').checked)return tip('请先确认保存位置');
 $('install-toast').classList.add('hidden');show(2);
 const r=await call('install',{links:$('links').checked,confirm:$('consent').checked});
 if(r.error){show(1);tip(r.error);return}
 $('installed-at').textContent='数据位置 '+r.output;show(3);if(r.warning)tip(r.warning)
};
$('launch').onclick=async()=>{const r=await call('launch');if(r?.error)tip(r.error)};
window.setup.status(({pct,message})=>{if(step!==2)show(2);$('install-bar').style.width=pct+'%';$('install-pct').textContent=pct+'%';$('install-module').textContent=message});
call('config').then(data=>{if(data.upgrading){show(2);return}fill(data);show(1)});
