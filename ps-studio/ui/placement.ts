export type Placement = {scale:number, x:number, y:number};
type Bounds = {left:number, top:number, right:number, bottom:number};
type Selection = {shape:string,x:number,y:number,x2:number,y2:number};
const samplingEdge=384;
function sample(image:HTMLCanvasElement|ImageBitmap,w:number,h:number){
  const c=document.createElement('canvas'); c.width=w;c.height=h;
  const ctx=c.getContext('2d')!;ctx.drawImage(image,0,0,w,h);
  return ctx.getImageData(0,0,w,h).data;
}
function bounds(mask:Uint8Array,w:number,h:number):Bounds|undefined{
  let left=w,top=h,right=0,bottom=0,count=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(mask[y*w+x]){
    left=Math.min(x,left);right=Math.max(x+1,right);top=Math.min(y,top);bottom=Math.max(y+1,bottom);count++;
  }
  if(count>=32)return {left,right,top,bottom};
}
// Only snap when a uniform surrounding area, silhouette and foreground colors agree.
export function matchSubject(source:HTMLCanvasElement,cutout:ImageBitmap,selection?:Selection):Placement|undefined{
  if(Math.abs((source.width/source.height)/(cutout.width/cutout.height)-1)>.02)return;
  const factor=samplingEdge/Math.max(source.width,source.height);
  const w=Math.max(1,Math.round(source.width*factor)),h=Math.max(1,Math.round(source.height*factor));
  const src=sample(source,w,h),cut=sample(cutout,w,h);
  const box=selection?.shape==='box'?selection:undefined;
  const left=box?Math.max(0,Math.floor(Math.min(box.x,box.x2)*w)):0;
  const top=box?Math.max(0,Math.floor(Math.min(box.y,box.y2)*h)):0;
  const right=box?Math.min(w,Math.ceil(Math.max(box.x,box.x2)*w)):w;
  const bottom=box?Math.min(h,Math.ceil(Math.max(box.y,box.y2)*h)):h;
  if(right-left<6||bottom-top<6)return;
  const edges:number[]=[];
  for(let x=left;x<right;x++){edges.push(4*(top*w+x),4*((bottom-1)*w+x))}
  for(let y=top;y<bottom;y++){edges.push(4*(y*w+left),4*(y*w+right-1))}
  const bg=[0,1,2,3].map(c=>edges.map(i=>src[i+c]).sort((a,b)=>a-b)[Math.floor(edges.length/2)]);
  const distance=(i:number)=>Math.max(...bg.map((v,c)=>Math.abs(src[i+c]-v)));
  if(edges.filter(i=>distance(i)<=24).length<edges.length*.96)return;
  const target=new Uint8Array(w*h),subject=new Uint8Array(w*h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x;
    subject[i]=Number(cut[4*i+3]>=128);
    if(x>=left&&x<right&&y>=top&&y<bottom)target[i]=Number(src[4*i+3]>=128&&distance(4*i)>40);
  }
  const a=bounds(target,w,h),b=bounds(subject,w,h);if(!a||!b)return;
  if(selection?.shape==='arrow'&&!target[Math.min(h-1,Math.floor(selection.y2*h))*w+Math.min(w-1,Math.floor(selection.x2*w))])return;
  const sx=(a.right-a.left)/(b.right-b.left),sy=(a.bottom-a.top)/(b.bottom-b.top);
  if(Math.abs(sx/sy-1)>.08)return;
  const scale=(sx+sy)/2,dx=(a.left+a.right-scale*(b.left+b.right))/2,dy=(a.top+a.bottom-scale*(b.top+b.bottom))/2;
  if(scale<.1||scale>8||Math.abs(scale-1)<.008&&Math.abs(dx)<1&&Math.abs(dy)<1)return;
  let intersection=0,union=0,colorError=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const cx=Math.floor((x+.5-dx)/scale),cy=Math.floor((y+.5-dy)/scale),i=y*w+x,j=cy*w+cx;
    const inside=cx>=0&&cx<w&&cy>=0&&cy<h&&subject[j];
    if(inside||target[i])union++;
    if(inside&&target[i]){
      intersection++;
      for(let c=0;c<3;c++)colorError+=Math.abs(src[i*4+c]-cut[j*4+c]);
    }
  }
  if(intersection<.94*union||colorError/(3*intersection)>28)return;
  return {scale,x:dx/w,y:dy/h};
}
export function placeImage(image:ImageBitmap,placement:Placement){
  const out=document.createElement('canvas');out.width=image.width;out.height=image.height;
  const ctx=out.getContext('2d')!;ctx.imageSmoothingQuality='high';
  ctx.drawImage(image,placement.x*out.width,placement.y*out.height,placement.scale*out.width,placement.scale*out.height);
  return out;
}
