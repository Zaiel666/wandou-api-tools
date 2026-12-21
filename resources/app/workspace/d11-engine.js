window.WandouPosterEngine = {catalog:[["helix","螺旋字带 · 空间宣言","空间"],["cylinder","环形剧场 · 字体雕塑","空间"],["gyroscope","交错圆环 · 轨道装置","空间"],["typeglobe","文字星球 · 经纬旋转","空间"],["softflag","文字软旗 · 蓝色宣言","海报"],["perspective","中轴透视 · 金色剧场","海报"],["typewall","重复阵列 · 节奏墙","海报"],["wave","波纹字场","字阵"],["rise","阶梯宣言","字阵"],["orbit","环形唱片","空间"],["echo","雕塑叠层","空间"],["pulse","放射声场","几何"],["ticker","斜向胶带","拼贴"],["typewriter","编辑部头版","编排"],["fade","极简展讯","编排"],["slideleft","双色对开","编排"],["slideright","竖排书脊","编排"],["drop","拼贴便笺","拼贴"],["bounce","包豪斯节拍","几何"],["pop","花形字章","几何"],["flip","折页展览","空间"],["rotate","旋转十字","几何"],["stretch","拉伸建筑","字阵"],["squeeze","沙漏字场","字阵"],["tracking","棋盘字块","几何"],["skew","斜切宣言","拼贴"],["blur","柔光印刷","实验"],["glitch","双色套印","实验"],["scramble","编码档案","编排"],["outline","轮廓地形","实验"],["spotlight","圆窗杂志","编排"],["wipe","双幕剧场","拼贴"],["shutter","百叶字雕","空间"],["split","错位断层","实验"],["spiral","螺旋字带","空间"],["swing","悬挂标签","拼贴"],["stamp","印刷工坊","实验"],["orbitalring","双轨圆环 · 回旋字带","几何"],["discseal","圆形印章 · 律动圆盘","几何"],["spheretype","球形字阵 · 旋转经纬","几何"],["squareframe","正方形 · 层叠方框","几何"]],draw:function draw(canvas,s,phase){const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height,t=phase*Math.PI*2;ctx.clearRect(0,0,w,h);ctx.fillStyle=s.background;if(!s.transparent)ctx.fillRect(0,0,w,h);ctx.fillStyle=s.accent;
  if(['helix','cylinder','gyroscope','typeglobe'].includes(s.effect)){
   const rotation=((phase%1)+1)%1*Math.PI*2;
   const font=s.fontFamily||(s.font==='serif'?'"SimSun",serif':s.font==='mono'?'monospace':'"Microsoft YaHei",Arial,sans-serif');
   const chars=Array.from((s.title.replace(/\n/g,' ')||'TYPE MOTION')+' · '),pieces=[];
   const tilt=Math.max(-1,Math.min(1,Number(s.pointerTilt)||0));
   function project(x,y,z){const a=.16+tilt*.42,yy=y*Math.cos(a)-z*Math.sin(a),zz=y*Math.sin(a)+z*Math.cos(a),p=1050/(1050-zz);return [w/2+x*p*w/900,h/2+yy*p*h/1200,zz];}
   const rings=s.effect==='helix'?1:s.effect==='cylinder'?4:s.effect==='gyroscope'?3:7;
   const turns=s.effect==='helix'?2.65:1,fullSteps=s.effect==='helix'?190:80,steps=(s.draft||s.preview)?(s.effect==='helix'?120:48):fullSteps;
   for(let row=0;row<rings;row++)for(let i=0;i<steps;i++){
    function surface(u,edge){let a=u*Math.PI*2*turns+rotation*(row%2?-1:1),radius=285,y=0,band=68*s.size/100;
     if(s.effect==='helix')y=(u-.5)*740;
     if(s.effect==='cylinder')y=(row-1.5)*145;
     if(s.effect==='typeglobe'){const latitude=(row-3)*.24;radius=310*Math.cos(latitude);y=310*Math.sin(latitude);band=44*s.size/100;}
     let x=Math.sin(a)*radius,z=Math.cos(a)*radius;y+=edge*band;
     if(s.effect==='gyroscope'){const twist=(row-1)*.85,xx=x*Math.cos(twist)-y*Math.sin(twist);y=x*Math.sin(twist)+y*Math.cos(twist);x=xx;}
     return project(x,y,z);
    }
    const u=i/steps,v=(i+1)/steps,p=surface(u,-.5),q=surface(v,-.5),r=surface(v,.5),a=surface(u,.5);
    pieces.push({p,q,r,a,z:(p[2]+q[2])/2,i,row});
   }
   pieces.sort((a,b)=>a.z-b.z);
   let subjectPainted=false;
   const paintSubject=()=>{if(!s.subjectImage)return;const im=s.subjectImage,scale=Math.min(w*(s.subjectScale||38)/100/im.width,h*.58/im.height);ctx.drawImage(im,(w-im.width*scale)/2,(h-im.height*scale)/2,im.width*scale,im.height*scale);};
   for(const piece of pieces){if(!subjectPainted&&piece.z>=0){paintSubject();subjectPainted=true;}const {p,q,r,a,i,row}=piece;ctx.save();ctx.beginPath();ctx.moveTo(p[0],p[1]);ctx.lineTo(q[0],q[1]);ctx.lineTo(r[0],r[1]);ctx.lineTo(a[0],a[1]);ctx.closePath();ctx.fillStyle=row%2?s.accent:s.foreground;ctx.fill();ctx.clip();
    // Draw the same repeated text surface through each projected slice.
    const unit=24*fullSteps/steps,dx=q[0]-p[0],dy=q[1]-p[1],vx=a[0]-p[0],vy=a[1]-p[1];
    ctx.transform(dx/unit,dy/unit,vx/70,vy/70,p[0],p[1]);ctx.fillStyle=s.effect==='helix'?s.accent:s.background;ctx.font=`${s.weight||900} 58px ${font}`;ctx.textBaseline='middle';ctx.textAlign='left';
    const pitch=36,offset=i*unit,first=Math.floor(offset/pitch);
    for(let j=first-1;j<=Math.ceil((offset+unit)/pitch);j++)ctx.fillText(chars[((j%chars.length)+chars.length)%chars.length],j*pitch-offset,36,pitch);
    ctx.restore();
    if(piece.z<0){ctx.save();ctx.beginPath();ctx.moveTo(p[0],p[1]);ctx.lineTo(q[0],q[1]);ctx.lineTo(r[0],r[1]);ctx.lineTo(a[0],a[1]);ctx.closePath();ctx.fillStyle='rgba(0,0,0,.18)';ctx.fill();ctx.restore();}
   }
   if(!subjectPainted)paintSubject();
   if(s.decoration&&s.smallText&&!s.preview){ctx.fillStyle=s.foreground;ctx.font=`600 ${w*.018}px ${font}`;ctx.textAlign='left';ctx.fillText(s.topLeft,w*.065,h*.065);ctx.textAlign='right';ctx.fillText(s.topRight,w*.935,h*.065);ctx.textAlign='left';ctx.fillText(s.subtitle,w*.065,h*.94,w*.87);}
   return;
  }
  if(['softflag','perspective','typewall'].includes(s.effect)){
   // Each poster owns its composition. Slice clipping warps the entire printed surface,
   // including its frame, instead of moving isolated glyphs up and down.
   const font=s.fontFamily||(s.font==='serif'?'"SimSun",serif':s.font==='mono'?'monospace':'"Microsoft YaHei",Arial,sans-serif');
   const rows=s.title.split('\n').filter(Boolean).slice(0,4);if(!rows.length)rows.push(' ');
   const paperW=w*.78,paperH=Math.min(h*.46,w*.72),left=(w-paperW)/2,top=(h-paperH)/2;
   let fs=Math.min(w*.15*s.size/100,paperH/(rows.length*1.3));ctx.font=`${s.weight||900} ${fs}px ${font}`;
   fs*=Math.min(1,paperW*.88/Math.max(1,...rows.map(x=>ctx.measureText(x).width)));
   function words(x,y,width,height,color){ctx.font=`${s.weight||900} ${fs}px ${font}`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=color;rows.forEach((line,j)=>{ctx.save();ctx.translate(x+width/2,y+height/2+(j-(rows.length-1)/2)*fs*1.16);ctx.scale(Math.min(3,width*.88/Math.max(1,ctx.measureText(line).width)),1);ctx.fillText(line,0,0);ctx.restore();});}
   if(s.effect==='softflag'){
    const count=80,step=paperW/count;
    for(let i=0;i<count;i++){const x=left+i*step,u=i/count,dy=Math.sin(u*Math.PI*2-t)*paperH*.075,stretch=1+Math.cos(u*Math.PI*2-t)*.07;
     ctx.save();ctx.beginPath();ctx.rect(x,top-paperH*.22,step+.6,paperH*1.45);ctx.clip();ctx.translate(0,dy);ctx.translate(0,h/2);ctx.scale(1,stretch);ctx.translate(0,-h/2);
     ctx.fillStyle=s.foreground;ctx.fillRect(left,top,paperW,paperH);ctx.strokeStyle=s.accent;ctx.lineWidth=Math.max(1,w*.002);ctx.strokeRect(left+w*.012,top+w*.012,paperW-w*.024,paperH-w*.024);words(left,top,paperW,paperH,s.background);ctx.restore();}
   }else if(s.effect==='perspective'){
    // Hourglass projection of the full title surface, animated around its centre.
    for(let i=0;i<90;i++){const x=left+i*paperW/90,u=i/90,scale=.22+Math.pow(Math.abs(u-.5)*2,1.15)*.95,shift=Math.sin(t)*paperH*.06;
     ctx.save();ctx.beginPath();ctx.rect(x,0,paperW/90+.6,h);ctx.clip();ctx.translate(0,h/2+shift*(u-.5));ctx.scale(1,scale);ctx.translate(0,-h/2);words(left,top,paperW,paperH,s.foreground);ctx.restore();}
    if(s.decoration){ctx.strokeStyle=s.accent;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(w*.08,h*.25);ctx.lineTo(w*.92,h*.25);ctx.moveTo(w*.08,h*.75);ctx.lineTo(w*.92,h*.75);ctx.stroke();}
   }else{
    ctx.save();ctx.beginPath();ctx.rect(w*.06,h*.13,w*.88,h*.72);ctx.clip();ctx.translate(w/2,h/2);ctx.rotate(-.09);
    const text=rows.join('  '),unit=Math.min(w*.16,h*.1)*s.size/100;ctx.font=`${s.weight||900} ${unit}px ${font}`;ctx.textBaseline='middle';ctx.textAlign='left';const span=Math.max(w*.3,ctx.measureText(text).width+unit*.35);
    for(let row=-7;row<=7;row++){const shift=phase*span*(row%2?1:-1);ctx.fillStyle=row%3===0?s.accent:s.foreground;for(let col=-4;col<=4;col++)ctx.fillText(text,col*span+shift,-h/2+row*unit*1.05);}
    ctx.restore();
   }
   if(s.smallText&&!s.preview){ctx.fillStyle=s.foreground;ctx.globalAlpha=.85;ctx.font=`600 ${Math.max(10,w*.014)}px ${font}`;ctx.textBaseline='top';ctx.textAlign='left';ctx.fillText(s.topLeft,w*.06,h*.045);ctx.textAlign='right';ctx.fillText(s.topRight,w*.94,h*.045);ctx.textAlign='left';ctx.fillText(s.subtitle,w*.06,h*.92,w*.88);ctx.globalAlpha=1;}return;
  }
  {
   // Poster coordinates are normalized so typography and framing share a composition.
   // No entrance/exit envelope: every frame remains a designed poster.
   ctx.save();ctx.scale(w/900,h/1200);
   const B=s.background,F=s.foreground,A=s.accent,beat=Math.sin(t),drift=Math.cos(t),scale=s.size/100;
   const lines=s.title.split('\n').filter(Boolean).slice(0,6),text=lines.join(' ')||' ',short=lines[0]||' ';
   const font=s.fontFamily||(s.font==='serif'?'"SimSun",serif':s.font==='mono'?'monospace':'"Microsoft YaHei",Arial,sans-serif');
   function box(x,y,ww,hh,color){ctx.fillStyle=color;ctx.fillRect(x,y,ww,hh);}
   function label(str,x,y,size=16,color=F,align='left'){if(s.smallText===false)return;ctx.fillStyle=color;ctx.font=`500 ${size}px ${font}`;ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillText(str,x,y,800);}
   function word(str,x,y,size=130,color=F,width=780,outline=false){ctx.font=`${s.weight||900} ${size*scale}px ${font}`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=color;ctx.strokeStyle=color;ctx.lineWidth=1.8;const fit=Math.min(1,width/Math.max(1,ctx.measureText(str).width));ctx.save();ctx.translate(x,y);ctx.scale(fit,1);if(outline)ctx.strokeText(str,0,0);else ctx.fillText(str,0,0);ctx.restore();}
   function title(x=450,y=600,size=140,color=F,width=760){const rows=lines.length?lines:[' '],step=Math.min(size*scale*1.15,600/rows.length);rows.forEach((str,j)=>word(str,x,y+(j-(rows.length-1)/2)*step,size,color,width));}
   function circle(x,y,r,color,stroke=false){ctx.beginPath();ctx.arc(x,y,Math.max(0,r),0,Math.PI*2);ctx.fillStyle=color;ctx.strokeStyle=color;ctx.lineWidth=2;if(stroke)ctx.stroke();else ctx.fill();}
   function rotated(angle,fn,x=450,y=600){ctx.save();ctx.translate(x,y);ctx.rotate(angle);fn();ctx.restore();}
   function band(y,angle,color,ink){rotated(angle,()=>{box(-550,-85,1100,170,color);word(text,0,0,106,ink,1000);},450,y);}
   function ring(radius,angle,color,sz=55){const seed=text+' · ',chars=Array.from(seed.repeat(Math.ceil(30/Math.max(1,Array.from(seed).length)))).slice(0,100);chars.forEach((ch,i)=>{const a=angle+i/Math.max(chars.length,1)*Math.PI*2;rotated(a+Math.PI/2,()=>word(ch,0,0,Math.min(sz,radius*5/Math.max(chars.length,1)),color,90),450+Math.cos(a)*radius,600+Math.sin(a)*radius);});}
   ctx.save();ctx.beginPath();ctx.rect(34,125,832,920);ctx.clip();
   switch(s.effect){
    case 'orbitalring':
     circle(450,600,325,A,true);circle(450,600,218,F,true);ring(290,t,F,49);ring(235,-t,A,38);title(450,600,72,F,330);break;
    case 'discseal':
     circle(450,600,330,A);circle(450,600,295,F,true);ring(265,-t,B,43);rotated(Math.sin(t)*.06,()=>title(0,0,112,B,450),450,600);circle(450+Math.cos(t)*310,600+Math.sin(t)*310,10,F);break;
    case 'spheretype':{
     const glyphs=Array.from(text+' · '),points=[];
     for(let row=0;row<13;row++){const lat=-Math.PI/2+(row+1)*Math.PI/14,r=310*Math.cos(lat);for(let col=0;col<24;col++){const a=col/24*Math.PI*2+t,z=Math.sin(a)*r;points.push({x:450+Math.cos(a)*r,y:600+Math.sin(lat)*310,z,char:glyphs[(row*24+col)%glyphs.length]});}}
     points.sort((a,b)=>a.z-b.z);for(const p of points){ctx.globalAlpha=.18+.82*(p.z+310)/620;word(p.char,p.x,p.y,25+14*(p.z+310)/620,p.z>0?F:A,40);}ctx.globalAlpha=1;break;}
    case 'squareframe':
     for(let j=5;j>=0;j--){const side=170+j*82;rotated(Math.sin(t+j*.35)*.09,()=>{ctx.strokeStyle=j%2?F:A;ctx.lineWidth=2+j*.5;ctx.strokeRect(-side/2,-side/2,side,side);},450,600);}
     for(let j=0;j<4;j++)rotated(j*Math.PI/2,()=>word(text,Math.sin(t)*45,-285,48,j%2?A:F,490),450,600);title(450,600,78,F,300);break;
    case 'wave':for(let j=0;j<9;j++){rotated(0,()=>{ctx.transform(1,0,Math.sin(t+j*.5)*.2,1,0,0);word(text,0,0,96,j===4?A:F,780,j%3===0);},450+Math.sin(t+j*.5)*30,205+j*94);}break;
    case 'rise':for(let j=0;j<8;j++){box(75+j*35,200+j*100,750-j*65,92,j%2?A:F);word(short,450+j*5,246+j*100,66,B,690-j*65);}box(55,175+phase*790,12,40,A);break;
    case 'orbit':circle(450,600,315,A);circle(450,600,234,B);ring(280,t,F,78);ring(180,-t,F,42);circle(450,600,70,F);circle(450,600,13,B);break;
    case 'echo':for(let j=22;j>=0;j--)title(395+j*4+beat*j*1.3,510+j*6,150,j===0?F:A,690);break;
    case 'pulse':for(let j=0;j<36;j++)rotated(j*Math.PI/18+t*.08,()=>box(155+beat*18,-3,240,6,j%3?F:A));circle(450,600,230,B);title(450,600,112,F,430);break;
    case 'ticker':for(let j=0;j<5;j++)band(240+j*180,-.22+(j%2?1:-1)*beat*.025,j%2?A:F,j%2?F:B);break;
    case 'typewriter':label(s.detailText,65,172,23);box(65,204,770,4,F);title(450,400,160,F,760);box(65,620,770,300,A);word(short,450+beat*25,770,200,B,730);for(let j=0;j<6;j++){box(65,956+j*10,300-j*22,2,F);box(485,956+j*10,350-j*20,2,F);}break;
    case 'fade':circle(590,430,210+beat*18,A);title(360,750,128,F,570);label(s.detailText,70,230,18);box(70,270,2,230,F);break;
    case 'slideleft':box(450,125,416,920,A);for(let half=0;half<2;half++){ctx.save();ctx.beginPath();ctx.rect(half?450:34,125,416,920);ctx.clip();ctx.translate(beat*22,0);for(let j=0;j<4;j++){word(text,450,280+j*205,148,half?B:F,780);box(70,360+j*205,760,2,half?B:F);}ctx.restore();}break;
    case 'slideright':for(let j=0;j<4;j++){rotated(-Math.PI/2,()=>{box(-435,-92,870,184,j%2?A:F);word(text,beat*25*(j%2?1:-1),0,116,B,810);},150+j*200,590);}break;
    case 'drop':for(let j=0;j<3;j++)rotated((j-1)*.15+beat*.025,()=>{box(-300,-170,600,340,j%2?A:F);word(lines[j%Math.max(1,lines.length)]||short,0,0,120,B,540);label('0'+(j+1),-270,-135,18,B);},450+(j-1)*30,320+j*270);break;
    case 'bounce':circle(260,330,180,A);box(450,150,320,360,F);circle(610,330,90+beat*28,B);box(90,600,720,330,A);title(450,765,138,B,660);break;
    case 'pop':for(let j=0;j<14;j++){const a=j*Math.PI/7+t*.08;circle(450+Math.cos(a)*220,600+Math.sin(a)*220,100,A);}circle(450,600,240,A);title(450,600,125,B,520);ring(390,-t*.1,F,32);break;
    case 'flip':for(let j=0;j<4;j++)rotated((j-1.5)*.025,()=>{box(-95,-380,190,760,j%2?A:F);ctx.save();ctx.scale(.65+Math.sin(t+j)*.12,1);word(Array.from(text)[j%Array.from(text).length]||' ',0,0,235,B,180);ctx.restore();},150+j*200,600);break;
    case 'rotate':band(600,Math.PI/4+beat*.045,A,B);band(600,-Math.PI/4-beat*.045,F,B);circle(450,600,45,B);break;
    case 'stretch':for(let j=0;j<5;j++){ctx.save();ctx.translate(125+j*160,600);ctx.scale(.55,2+Math.sin(t+j*.7)*.7);word(Array.from(text)[j%Array.from(text).length]||' ',0,0,220,j%2?A:F,250);ctx.restore();}break;
    case 'squeeze':for(let j=0;j<10;j++){const k=Math.abs(j-4.5)/4.5;word(text,450,200+j*90,105,j%3?F:A,250+k*550+beat*20);}break;
    case 'tracking':for(let y=0;y<4;y++)for(let x=0;x<3;x++){const alt=(x+y)%2;box(75+x*250,160+y*210,246,206,alt?A:F);rotated(beat*.12*(alt?1:-1),()=>word(Array.from(text)[(x+y*3)%Array.from(text).length]||' ',0,0,140,B,220),198+x*250,263+y*210);}break;
    case 'skew':for(let j=0;j<6;j++){ctx.save();ctx.beginPath();ctx.rect(65,195+j*130,770,128);ctx.clip();ctx.transform(1,0,-.25,1,150,0);title(450+(j%2?beat*45:-beat*45),600,245,F,770);ctx.restore();}band(950,-.12,A,B);break;
    case 'blur':for(let j=6;j>=0;j--){ctx.globalAlpha=j?.08:1;title(450+Math.sin(t+j)*j*7,600+Math.cos(t+j)*j*6,178,j?A:F,740);}ctx.globalAlpha=1;circle(710,220,65,A,true);break;
    case 'glitch':title(450+beat*18,580,185,A,760);title(450-beat*18,620,185,F,760);for(let j=0;j<5;j++)box(65,250+j*170,770,2,A);break;
    case 'scramble':for(let j=0;j<12;j++){label(String(j+1).padStart(2,'0'),65,190+j*65,14,A);word(j%4===0?short:'01 / '+short+' / 10',480,190+j*65,j%4===0?66:28,j%4===0?F:A,680);}box(60,165+phase*790,780,2,F);break;
    case 'outline':for(let j=14;j>=0;j--)rotated(Math.sin(t)*j*.012,()=>word(text,0,j*6,150,j===0?F:A,760,j!==0),450,540-j*14);break;
    case 'spotlight':word(short,450,260,140,F,760);circle(450,670,300,A);ctx.save();ctx.beginPath();ctx.arc(450,670,290,0,Math.PI*2);ctx.clip();for(let j=0;j<7;j++)word(text,450+beat*45,430+j*85,100,B,900);ctx.restore();break;
    case 'wipe':box(60,160,780,880,F);for(let j=0;j<6;j++)word(text,450,250+j*140,110,B,720);ctx.save();ctx.beginPath();ctx.rect(60,160,390+beat*180,880);ctx.clip();box(60,160,780,880,A);for(let j=0;j<6;j++)word(text,450,250+j*140,110,B,720,true);ctx.restore();break;
    case 'shutter':for(let j=0;j<12;j++){ctx.save();ctx.beginPath();ctx.rect(65+j*65,140,64,900);ctx.clip();ctx.translate(0,Math.sin(t+j*.4)*55);title(450,600,210,j%2?F:A,760);ctx.restore();}break;
    case 'split':for(let j=0;j<8;j++){ctx.save();ctx.beginPath();ctx.rect(65,180+j*105,770,104);ctx.clip();ctx.translate(Math.sin(t+j*.8)*40,0);title(450,600,240,j%2?F:A,780);ctx.restore();}break;
    case 'spiral':for(let j=6;j>=0;j--)ring(65+j*49,t*(j%2?-.16:.16)+j*.32,j%2?F:A,18+j*6);break;
    case 'swing':for(let j=0;j<3;j++){ctx.strokeStyle=F;ctx.beginPath();ctx.moveTo(180+j*270,150);ctx.lineTo(180+j*270+beat*25,400+j*130);ctx.stroke();rotated(beat*.12,()=>{box(-115,-20,230,380,j%2?F:A);circle(0,15,9,B);rotated(Math.PI/2,()=>word(text,0,0,80,B,300),0,190);},180+j*270+beat*25,400+j*130);}break;
    case 'stamp':box(75,200,750,760,F);rotated(-.08+beat*.018,()=>{ctx.strokeStyle=A;ctx.lineWidth=12;ctx.strokeRect(-300,-220,600,440);title(0,0,155,A,540);},450,580);label(s.detailText,110,900,19,B);break;
   }
   ctx.restore();
   if(s.decoration&&!s.preview){label(s.topLeft,55,66,15);label(s.topRight,845,66,15,F,'right');label(s.subtitle,55,1130,16);}
   ctx.restore();return;
  }
 }};
