// One generation request, with explicit non-overlapping cells and persistent source identities.
const sha=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
const canvas=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c};
const encode=(c,type='image/png')=>new Promise((resolve,reject)=>c.toBlob(b=>b?.type===type?resolve(b):reject(Error('无法编码原始图片格式')),type,.98));
const node=(tag,text='')=>{const e=document.createElement(tag);e.textContent=text;return e};
export function sheetLayout(items){
 if(!items.length||items.length>16)throw Error('每张拼板请选择 1–16 个元素');
 const columns=Math.ceil(Math.sqrt(items.length)),tile=512,gap=24,label=28;
 const stride=tile+label+gap,width=columns*stride+gap,height=width;
 const cells=items.map((item,index)=>{
  if(!Number.isInteger(item.width)||!Number.isInteger(item.height)||item.width<1||item.height<1||item.width*item.height>16777216)throw Error('元素尺寸无效或超过 1600 万像素');
  const scale=Math.min(1,tile/item.width,tile/item.height),w=Math.max(1,Math.round(item.width*scale)),h=Math.max(1,Math.round(item.height*scale));
  return {...item,x:gap+(index%columns)*stride+label/2+Math.floor((tile-w)/2),y:gap+Math.floor(index/columns)*stride+label+Math.floor((tile-h)/2),w,h,labelX:gap+(index%columns)*stride,labelY:gap+Math.floor(index/columns)*stride};
 });
 return {version:1,width,height,cells};
}
export async function makeSheet(items){
 const meta=sheetLayout(items),c=canvas(meta.width,meta.height),g=c.getContext('2d');
 for(const [i,cell]of meta.cells.entries()){
  const image=await createImageBitmap(items[i].blob);
  try{g.fillStyle='#526478';g.font='16px sans-serif';g.fillText(String(i+1).padStart(2,'0'),cell.labelX,cell.labelY+20);g.drawImage(image,cell.x,cell.y,cell.w,cell.h)}finally{image.close()}
 }
 return {blob:await encode(c),meta:{...meta,cells:meta.cells.map(({blob,...cell})=>cell)}};
}
export async function splitSheet(blob,meta,originals,preserveAlpha=true){
 if(meta.version!==1||!Array.isArray(meta.cells)||!meta.cells.length||meta.cells.length>16||!Number.isInteger(meta.width)||!Number.isInteger(meta.height)||meta.width<1||meta.height<1||meta.width>4096||meta.height>4096)throw Error('拆分记录无效');
 const seen=new Set();
 for(const cell of meta.cells){
  if(seen.has(cell.key)||!['png','webp','jpg'].includes(cell.format)||!['x','y','w','h','width','height'].every(k=>Number.isInteger(cell[k]))||cell.x<0||cell.y<0||cell.w<1||cell.h<1||cell.x+cell.w>meta.width||cell.y+cell.h>meta.height||cell.width<1||cell.height<1||cell.width*cell.height>16777216)throw Error('元素裁切坐标或尺寸无效');
  seen.add(cell.key);
 }
 const image=await createImageBitmap(blob);
 try{
  // Resized model outputs are allowed only when the sheet aspect ratio is retained.
  if(image.width>8192||image.height>8192||Math.abs((image.width/image.height)/(meta.width/meta.height)-1)>.01)throw Error('成图宽高比与拼板不符，无法自动拆分，请重新生成');
  const output=[];
  for(const cell of meta.cells){
   const original=originals.get(cell.key);if(!original||await sha(original)!==cell.fingerprint)throw Error('原始素材已变化，未拆分：'+cell.name);
   const before=await createImageBitmap(original);
   try{
    if(before.width!==cell.width||before.height!==cell.height)throw Error('原图尺寸已变化');
    const c=canvas(cell.width,cell.height),g=c.getContext('2d');
    g.drawImage(image,cell.x*image.width/meta.width,cell.y*image.height/meta.height,cell.w*image.width/meta.width,cell.h*image.height/meta.height,0,0,cell.width,cell.height);
    if(preserveAlpha&&cell.format!=='jpg'){
     const mask=canvas(cell.width,cell.height),mg=mask.getContext('2d');mg.drawImage(before,0,0);
     const pixels=g.getImageData(0,0,c.width,c.height),alpha=mg.getImageData(0,0,c.width,c.height).data;
     for(let i=3;i<pixels.data.length;i+=4)pixels.data[i]=alpha[i];
     g.putImageData(pixels,0,0);
    }
    const result=await encode(c,'image/'+(cell.format==='jpg'?'jpeg':cell.format));
    if(result.size>32*1024*1024)throw Error('拆分后单图超过 32 MB');
    output.push({cell,original,result});
   }finally{before.close()}
  }
  return output;
 }finally{image.close()}
}
export const sheetDialogs=`<dialog id="eng-sheet" class="asset-dialog" aria-labelledby="eng-sheet-title">
 <header><b id="eng-sheet-title">整页元素一次生成</b><button id="eng-sheet-close">关闭</button></header>
 <p id="eng-sheet-note">勾选元素，排为固定分区拼板，一次生图后自动拆分。按原尺寸和原路径替换游戏贴图，不替换整页预览截图。</p>
 <div id="eng-sheet-options"><textarea id="eng-sheet-prompt" rows="4" aria-label="整页元素风格提示词"></textarea><label><input id="eng-sheet-page-reference" type="checkbox" checked> 使用当前页面预览作风格参考（另取前 2 张参考图）</label><br><label><input id="eng-sheet-auto" type="checkbox" checked> 完成后自动打开拆分对照</label></div>
 <div id="eng-sheet-review-options" hidden><label><input id="eng-sheet-alpha" type="checkbox" checked> 保留原图透明轮廓（新造型超出原轮廓会裁掉）</label><button id="eng-sheet-show">放大完整拼板</button></div>
 <div id="eng-sheet-list"></div><p id="eng-sheet-status" role="status"></p>
 <footer><small id="eng-sheet-count"></small><button id="eng-sheet-generate" class="sv-primary">一次生成并自动拆分</button><button id="eng-sheet-apply" class="sv-primary" hidden>确认批量替换</button></footer>
</dialog>`;

export function elementSheetTools({$,owner,actions,current,context,readOriginal,commit,preview,notify}){
 let group=null,choices=[],reviewCell=null,working=false,disposed=false,ticket=0,watch=null;
 const urls=[],cache=new Map(),ctx=()=>context();
 const status=text=>$('sheet-status').textContent=text;
 const valid=identity=>!disposed&&current()&&ctx().identity===identity;
 const wrap=fn=>async e=>{try{await fn(e)}catch(error){status(error.message);notify(error.message,true)}};
 function lock(value){working=value;for(const k of ['sheet-options','sheet-review-options','sheet-list'])$(k).inert=value;$('sheet-close').disabled=value;count()}
 function count(){const n=choices.filter(c=>c.check.checked&&!c.check.disabled).length;$('sheet-count').textContent=reviewCell?'已选 '+n+' 张 · 校验后一起保存，可撤销':'已选 '+n+' 个元素 · 1 张拼板 / 1 次生成';$('sheet-generate').disabled=$('sheet-apply').disabled=working||!n||n>16}
 function clear(){for(const url of urls.splice(0))URL.revokeObjectURL(url);$('sheet-list').replaceChildren();choices=[]}
 function picture(blob,title){
  const figure=node('figure'),b=node('button'),img=node('img'),src=URL.createObjectURL(blob);urls.push(src);
  b.type='button';b.className='asset-zoom';b.setAttribute('aria-label','放大'+title);img.src=src;img.alt='';b.append(img);b.onclick=()=>preview(blob,title);figure.append(node('figcaption',title),b);return figure;
 }
 function selection(label,checked=true){const check=node('input');check.type='checkbox';check.checked=checked;check.setAttribute('aria-label',label);check.onchange=count;return check}
 function mode(review){$('sheet-options').hidden=review;$('sheet-review-options').hidden=!review;$('sheet-generate').hidden=review;$('sheet-apply').hidden=!review}
 async function open(selectedGroup){
  if(working)return;const serial=++ticket,identity=ctx().identity;
  group=selectedGroup;reviewCell=null;clear();mode(false);status('正在读取元素…');
  $('sheet-title').textContent='整页元素一次生成 · '+selectedGroup.items.length+' 项';$('sheet-prompt').value=ctx().prompt;
  $('sheet-page-reference').disabled=!ctx().db.files.has(selectedGroup.snapshot);
  if(!$('sheet').open)$('sheet').showModal();lock(true);
  try{
   for(const row of selectedGroup.items){
    const original=await readOriginal(row);
    if(serial!==ticket||!valid(identity))return;
    const item=node('article'),label=node('label'),check=selection('生成 '+(row.elementName||row.label));
    label.append(check,node('b',row.elementName||row.label));item.append(label,picture(ctx().db.changes.get(row.key)||original,'当前素材 · '+(row.elementName||row.label)));
    $('sheet-list').append(item);choices.push({row,check});
   }
   status('生成的元素按编号拆分。请保持分区、文字及形状位置；模型若移动元素，请重新生成。');
  }finally{if(serial===ticket&&!disposed)lock(false)}
 }
 async function originals(meta){
  const map=new Map();
  for(const cell of meta.cells){const row=ctx().catalog?.byPath.get(cell.key);if(!row||row.uid!==cell.uid||row.format!==cell.format)throw Error('素材映射已变化：'+cell.name);map.set(cell.key,await readOriginal(row))}
  return map;
 }
 const metadata=cell=>cell.main?.engineOrigin?.elementSheet;
 function ensure(cell,preserve){
  const meta=metadata(cell),key=cell.id+':'+preserve;
  if(!meta||meta.source!==ctx().identity)throw Error('请切回生成拼板时的工程版本');
  if(!cache.has(key)){
   const pending=originals(meta).then(source=>splitSheet(cell.result,meta,source,preserve));cache.set(key,pending);
   pending.catch(()=>cache.delete(key));
  }
  return cache.get(key);
 }
 async function review(cell){
  if(working)return;
  if(!cell.result)throw Error('拼板仍在生成，请等待完成');
  const serial=++ticket,identity=ctx().identity;reviewCell=cell;clear();mode(true);status('正在自动拆分并校验原图…');
  $('sheet-title').textContent='拆分对照与批量替换';if(!$('sheet').open)$('sheet').showModal();lock(true);
  try{
   const parts=await ensure(cell,$('sheet-alpha').checked);
   if(serial!==ticket||!valid(identity))return;
   for(const part of parts){
    const {cell:spec,original,result}=part,item=node('article'),label=node('label'),check=selection('应用 '+spec.name),pair=node('div');pair.className='asset-comparison';
    label.append(check,node('b',spec.name+' · '+spec.width+' × '+spec.height));item.append(label);
    pair.append(picture(original,'原始素材 · '+spec.name));
    if(ctx().db.changes.has(spec.key))pair.append(picture(ctx().db.changes.get(spec.key),'当前修改 · '+spec.name));
    pair.append(picture(result,'拆分结果 · '+spec.name));item.append(pair);
    if(await sha(ctx().db.changes.get(spec.key)||original)!==spec.content){check.checked=false;check.disabled=true;item.append(node('small','生成后此素材已修改，已保留；请基于当前素材重新生成。'))}
    $('sheet-list').append(item);choices.push({...part,check});
   }
   status('已自动拆分 '+parts.length+' 张。请放大核对边缘、文字和分区，再确认替换。原图不会被覆盖。');
  }catch(error){status(error.message);throw error}
  finally{if(serial===ticket&&!disposed)lock(false)}
 }
 $('sheet-generate').onclick=wrap(async()=>{
  if(working||!group)return;
  const selected=choices.filter(c=>c.check.checked&&!c.check.disabled),prompt=$('sheet-prompt').value.trim();
  if(!prompt)throw Error('请填写统一风格提示词');
  const identity=ctx().identity,db=ctx().db,page=group.page,auto=$('sheet-auto').checked;lock(true);
  try{
   const inputs=[];
   for(const {row}of selected){
    const original=await readOriginal(row),blob=db.changes.get(row.key)||original,image=await createImageBitmap(blob);
    try{inputs.push({key:row.key,uid:row.uid,name:row.elementName||row.label,format:row.format,width:image.width,height:image.height,fingerprint:await sha(original),content:await sha(blob),blob})}finally{image.close()}
   }
   const {blob,meta}=await makeSheet(inputs);meta.source=identity;meta.page=page;
   if(!valid(identity))throw Error('项目已切换，未提交生成');
   let refs=ctx().guides||[];
   if($('sheet-page-reference').checked&&!$('sheet-page-reference').disabled){
    const reference=db.changes.get(group.snapshot)||db.files.get(group.snapshot);
    refs=[{id:crypto.randomUUID(),blob:reference,name:'当前页面预览，仅作统一画风参考，禁止合成整页',number:1,enabled:true},...refs.slice(0,2).map((r,i)=>({...r,number:i+2}))];
   }
   const rules='\n本任务生成一张可自动拆分的元素拼板。严格保持输入画布 '+meta.width+' × '+meta.height+' 像素、每个元素的分区位置、尺寸比例与透明区域，不要合成为完整场景，不移动、交换、增删或跨区绘制元素，不在素材区域添加编号文字。所有元素风格一致。编号仅位于裁切区域外。各元素裁切位置（左上角 x,y,宽w,高h）：\n'+meta.cells.map((c,i)=>(i+1)+' '+c.name+': '+[c.x,c.y,c.w,c.h].join(',')).join('\n');
   status('正在提交 1 张拼板…');
   const file=new File([blob],'整页元素拼板.png',{type:'image/png'});
   const marker=crypto.randomUUID();meta.id=marker;
   await actions.generate(owner,[{file,origin:{path:page,fingerprint:await sha(db.files.get(page)),elementSheet:meta}}],prompt+rules,[],refs,1);
   const cell=owner.runs.flatMap(r=>r.cells).find(c=>metadata(c)?.id===marker);
   if(auto&&cell)watch=cell.id;
   if(valid(identity)){$('sheet').close();notify('已提交 1 张拼板，完成后自动拆分 '+inputs.length+' 个元素')}
  }finally{if(!disposed)lock(false);refresh()}
 });
 $('sheet-apply').onclick=wrap(async()=>{
  if(working||!reviewCell)return;const meta=metadata(reviewCell),identity=ctx().identity,db=ctx().db;
  if(meta.source!==identity)throw Error('项目已变化，未替换');
  const selected=choices.filter(c=>c.check.checked&&!c.check.disabled);if(!selected.length)return;lock(true);
  try{
   const changes=new Map();
   for(const {cell,original,result}of selected){
    const row=ctx().catalog?.byPath.get(cell.key);
    if(!row||await sha(await readOriginal(row))!==cell.fingerprint||await sha(db.changes.get(cell.key)||original)!==cell.content)throw Error('素材已变化，未替换：'+cell.name+'。请重新打开拆分对照。');
    changes.set(cell.key,result);
   }
   if(!valid(identity)||ctx().db!==db)throw Error('项目已切换，未替换');
   await commit(changes,'已拆分并批量替换 '+changes.size+' 个元素，可换皮试玩或撤销最近批次');
   if(valid(identity)){$('sheet').close();notify('已替换 '+changes.size+' 个游戏元素，可点「换皮试玩」查看')}
  }finally{if(!disposed)lock(false)}
 });
 $('sheet-close').onclick=()=>{if(!working)$('sheet').close()};
 $('sheet').oncancel=e=>{if(working)e.preventDefault()};
 $('sheet').onclose=()=>{ticket++;clear()};
 $('sheet-alpha').onchange=wrap(()=>review(reviewCell));
 $('sheet-show').onclick=()=>{if(reviewCell)preview(reviewCell.result,'完整元素拼板')};
 function refresh(){
  if(disposed||!current()||!watch||working)return;
  const cell=owner.runs.flatMap(r=>r.cells).find(c=>c.id===watch);
  if(!cell?.result||metadata(cell)?.source!==ctx().identity||$('sheet').open)return;
  watch=null;review(cell).catch(error=>{if(current())notify('自动拆分未完成 · '+error.message,true)});
 }
 return {open,review,refresh,parts:cell=>ensure(cell,true),dispose(){disposed=true;ticket++;cache.clear();clear();if($('sheet').open)$('sheet').close()}};
}
