const el=(t,s='')=>{const e=document.createElement(t);e.textContent=s;return e};
const regionFile='workstation.element-regions.json';
const validRect=(r,W,H)=>r&&['x','y','w','h'].every(k=>Number.isFinite(r[k]))&&r.x>=0&&r.y>=0&&r.w>=2&&r.h>=2&&r.x+r.w<=W+.1&&r.y+r.h<=H+.1;
// Match opaque, varied source pixels. Ambiguous or weak matches remain unlocated.
export async function matchElement(snapshot,blob){
 const image=await createImageBitmap(blob),scale=Math.min(1,240/snapshot.width),W=Math.round(snapshot.width*scale),H=Math.round(snapshot.height*scale);
 try{
  const c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(snapshot,0,0,W,H);const screen=g.getImageData(0,0,W,H).data;
  let best=null,second=Infinity;
  for(const ratio of [.5,.667,.75,1,1.25,1.5]){
   const w=Math.round(image.width*scale*ratio),h=Math.round(image.height*scale*ratio);if(w<4||h<4||w>W||h>H)continue;
   const t=document.createElement('canvas');t.width=w;t.height=h;const tg=t.getContext('2d',{willReadFrequently:true});tg.drawImage(image,0,0,w,h);const data=tg.getImageData(0,0,w,h).data,samples=[];
   for(let y=1;y<h;y+=Math.max(1,Math.floor(h/9)))for(let x=1;x<w;x+=Math.max(1,Math.floor(w/9))){const i=(y*w+x)*4;if(data[i+3]>248)samples.push({x,y,r:data[i],g:data[i+1],b:data[i+2]})}
   if(samples.length<12)continue;
   const avg=samples.reduce((a,p)=>a+p.r+p.g+p.b,0)/(samples.length*3),variance=samples.reduce((a,p)=>a+(p.r-avg)**2+(p.g-avg)**2+(p.b-avg)**2,0)/(samples.length*3);if(variance<180)continue;
   for(let y=0;y<=H-h;y++)for(let x=0;x<=W-w;x++){let sum=0,n=0;const limit=Math.min(32,best?best.error*1.8+2:32)*samples.length*3;for(const p of samples){const i=((y+p.y)*W+x+p.x)*4;sum+=Math.abs(screen[i]-p.r)+Math.abs(screen[i+1]-p.g)+Math.abs(screen[i+2]-p.b);n++;if(sum>limit)break}if(n!==samples.length)continue;const error=sum/(n*3);if(!best||error<best.error){if(best&&(Math.abs(x+w/2-best.x-best.w/2)>Math.max(w,best.w)*.35||Math.abs(y+h/2-best.y-best.h/2)>Math.max(h,best.h)*.35))second=Math.min(second,best.error);best={x,y,w,h,error}}else if(Math.abs(x+w/2-best.x-best.w/2)>Math.max(w,best.w)*.35||Math.abs(y+h/2-best.y-best.h/2)>Math.max(h,best.h)*.35)second=Math.min(second,error)}
   await new Promise(r=>setTimeout(r,0));
  }
  return best&&best.error<18&&(second>best.error*1.35+2)?{x:best.x/scale,y:best.y/scale,w:best.w/scale,h:best.h/scale,method:'match'}:null;
 }finally{image.close()}
}
export function previewElements({context,readOriginal,save,notify,pick,status}){
 let serial=0,overlay=null,selected=null,rows=[],canvas=null,group=null,marking=false,disposed=false,cancelMark=null,resize=null,signature='';const cache=new WeakMap();
 function clear(){serial++;signature='';resize?.disconnect();cancelMark?.();overlay?.remove();overlay=null;marking=false}
 function select(row){selected=row;for(const b of overlay?.querySelectorAll('[data-element]')||[])b.setAttribute('aria-pressed',String(b.dataset.element===row?.key));pick(row)}
 async function mount({host,target,items,page,nodes,resolve,enabled=true}){
  const next=JSON.stringify([page.page,target?.width,target?.height,enabled,nodes?.map(n=>[n.key,n.visible,n.bounds])]);
  if(overlay&&canvas===target&&signature===next)return;
  clear();canvas=target;group=page;rows=items;if(!enabled||!target||!items.length)return;
  signature=next;
  const token=serial,db=context().db,W=target.width,H=target.height;overlay=el('div');overlay.className='eng-element-overlay';overlay.style.width=W+'px';overlay.style.height=H+'px';host.append(overlay);
  const root=overlay,valid=()=>!disposed&&serial===token&&context().db===db;
  const align=()=>{const r=target.getBoundingClientRect(),p=host.getBoundingClientRect(),sx=p.width/Math.max(1,host.offsetWidth),sy=p.height/Math.max(1,host.offsetHeight);root.style.transformOrigin='0 0';root.style.transform=`scale(${r.width/W/sx},${r.height/H/sy})`};align();resize=new ResizeObserver(align);resize.observe(host);resize.observe(target);
  const regionSource=db.changes.get(regionFile)||db.files.get(regionFile);let saved={};try{saved=JSON.parse(await regionSource?.text()||'{}')}catch{}
  if(!valid())return;
  let pageCache=cache.get(db);if(!pageCache){pageCache=new Map();cache.set(db,pageCache)}
  const snapshot=page.snapshot&&db.files.get(page.snapshot)?await createImageBitmap(db.files.get(page.snapshot)):null;
  try{
   if(!valid())return;
   status('正在定位可点击元素…');let located=0;
   const positions=[];
   for(const row of items){
    if(!valid())return;
    let rect=saved[page.page]?.[row.uid];if(rect&&(rect.canvasWidth!==W||rect.canvasHeight!==H))rect=null;
    rect=rect||page.rects?.[row.uid];
    if(!validRect(rect,W,H)){
     const node=nodes?.find(n=>n.visible&&n.properties.source&&resolve(n.properties.source)===row.key);
     rect=node?{x:node.bounds.x,y:node.bounds.y,w:node.bounds.width,h:node.bounds.height}:null;
    }
    if(!validRect(rect,W,H)&&snapshot&&snapshot.width===W&&snapshot.height===H){
     const key=page.page+'\n'+row.key;
     if(!pageCache.has(key))pageCache.set(key,(async()=>{const shot=await createImageBitmap(db.files.get(page.snapshot));try{return await matchElement(shot,await readOriginal(row))}finally{shot.close()}})().catch(()=>null));rect=await pageCache.get(key);
    }
    if(validRect(rect,W,H)){positions.push({row,rect});located++}
   }
   if(!valid())return;
   positions.sort((a,b)=>b.rect.w*b.rect.h-a.rect.w*a.rect.h);
   for(const {row,rect}of positions){const b=el('button');b.dataset.element=row.key;b.setAttribute('aria-label','选中元素 '+(row.elementName||row.label));b.title=row.elementName||row.label;b.style.cssText=`left:${rect.x}px;top:${rect.y}px;width:${rect.w}px;height:${rect.h}px`;b.setAttribute('aria-pressed',String(selected?.key===row.key));b.onpointerdown=e=>e.stopPropagation();b.onclick=e=>{e.stopPropagation();select(row)};root.append(b)}
   status('可点选 '+located+' / '+items.length+' 个元素 · 未定位的元素可在侧栏选中后标注区域');
  }finally{snapshot?.close()}
 }
 function mark(row){
  if(!overlay||!canvas||!group)throw Error('请先返回预览页并开启「预览点选」');
  cancelMark?.();
  selected=row;if(!row)throw Error('请先在可替换元素列表选择一个元素');
  marking=true;const root=overlay,db=context().db,token=serial,page=group.page,W=canvas.width,H=canvas.height;
  root.classList.add('marking');status('请在预览画布拖出「'+(row.elementName||row.label)+'」的区域；Esc 取消');
  let start,box;
  const point=e=>{const b=root.getBoundingClientRect();return {x:Math.max(0,Math.min(W,(e.clientX-b.left)/b.width*W)),y:Math.max(0,Math.min(H,(e.clientY-b.top)/b.height*H))}};
  const finish=()=>{marking=false;cancelMark=null;root.classList.remove('marking');root.onpointerdown=root.onpointermove=root.onpointerup=root.onpointercancel=null;box?.remove();document.removeEventListener('keydown',escape,true)};cancelMark=finish;
  const escape=e=>{if(e.key==='Escape'){e.stopPropagation();finish();status('已取消标注')}};document.addEventListener('keydown',escape,true);
  root.onpointerdown=e=>{if(e.button!==0)return;e.stopPropagation();e.preventDefault();start=point(e);root.setPointerCapture(e.pointerId);box=el('span');box.className='eng-region-mark';root.append(box)};
  root.onpointermove=e=>{e.stopPropagation();if(!start)return;const p=point(e);box.style.cssText=`left:${Math.min(start.x,p.x)}px;top:${Math.min(start.y,p.y)}px;width:${Math.abs(start.x-p.x)}px;height:${Math.abs(start.y-p.y)}px`};
  root.onpointercancel=finish;
  root.onpointerup=async e=>{e.stopPropagation();if(!start)return;const p=point(e),rect={x:Math.round(Math.min(start.x,p.x)),y:Math.round(Math.min(start.y,p.y)),w:Math.round(Math.abs(start.x-p.x)),h:Math.round(Math.abs(start.y-p.y)),canvasWidth:W,canvasHeight:H};finish();
   try{if(!validRect(rect,W,H))throw Error('标注区域太小，请重新框选');if(serial!==token||context().db!==db)return;let data={};try{data=JSON.parse(await(db.changes.get(regionFile)||db.files.get(regionFile))?.text()||'{}')}catch{};data[page]={...data[page],[row.uid]:rect};await save(db,regionFile,new Blob([JSON.stringify(data)],{type:'application/json'}));signature='';notify('已保存元素位置标注');await context().redraw()}catch(error){notify(error.message,true)}
  };
 }
 return {mount,select,mark,clear,dispose(){disposed=true;clear()}};
}
