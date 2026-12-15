export const assetDialogs=`
<dialog id="eng-intake" class="asset-dialog" aria-labelledby="eng-intake-title">
 <header><b id="eng-intake-title">本机解析与 H5 采集</b><button id="eng-intake-close">关闭</button></header>
 <p>输入本机目录、游戏包路径或原始 H5 链接。自动追踪可发现的 Cocos 分包，读取配置表及关卡数据，并报告缺失资源。展示用截图包不等于完整游戏。</p>
 <form id="eng-intake-form"><input id="eng-intake-path" required placeholder="D:\\游戏目录、APK / EXE / ASAR / PCK 路径，或 https://…" aria-label="来源路径或链接"><button id="eng-intake-start" class="sv-primary">开始解析</button></form>
 <div class="sv-row"><button id="eng-intake-upload">选择包文件</button><input id="eng-intake-file" type="file" hidden accept=".zip,.apk,.aab,.love,.jar,.exe,.asar,.pck,.assets,.bundle,.unity3d,.unityweb"><button id="eng-intake-cancel" disabled>停止解析</button></div>
 <small id="eng-intake-deps"></small><p id="eng-intake-progress" role="status"></p><div id="eng-intake-report"></div>
 <footer><button id="eng-intake-load" disabled class="sv-primary">导入解析资源</button></footer>
</dialog>
<dialog id="eng-global" class="asset-dialog" aria-labelledby="eng-global-title">
 <header><b id="eng-global-title">全局美术生图</b><button id="eng-global-close">关闭</button></header>
 <p id="eng-global-note"></p>
 <div class="sv-row"><label><input type="checkbox" id="eng-global-all"> 全选当前列表</label><label><input type="checkbox" id="eng-global-skip" checked> 保留已有修改</label><label id="eng-global-dedup-label"><input type="checkbox" id="eng-global-dedup" checked> 同图只生成一次</label></div>
 <textarea id="eng-global-prompt" rows="4" placeholder="统一题材、画风、颜色和需要保留的内容" aria-label="全局风格提示词"></textarea>
 <div id="eng-global-list"></div><p id="eng-global-status" role="status"></p>
 <footer><small id="eng-global-count"></small><button id="eng-global-confirm" class="sv-primary">开始生成</button></footer>
</dialog>
<dialog id="eng-asset-preview" aria-labelledby="eng-asset-preview-title">
 <header><div><b id="eng-asset-preview-title"></b><small id="eng-asset-preview-size"></small></div><button id="eng-asset-preview-close">关闭</button></header>
 <div class="asset-preview-toolbar"><button id="eng-asset-preview-less" aria-label="缩小图片">−</button><button id="eng-asset-preview-more" aria-label="放大图片">＋</button><button id="eng-asset-preview-actual">原尺寸</button><button id="eng-asset-preview-fit">适应窗口</button></div>
 <div id="eng-asset-preview-stage"><img id="eng-asset-preview-image" alt=""></div>
</dialog>`;
const node=(tag,text='')=>{const element=document.createElement(tag);element.textContent=text;return element};
const sha=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
// Filter first; edited members remain visible even when their originals are identical.
export function foldAssets(rows,changes,collapse,expanded=new Set()){
 const entries=[],groups=new Map();
 for(const row of rows){
  const key=row.duplicates?.[0].key;
  if(!collapse||!key||changes.has(row.key)||expanded.has(key)){entries.push({row,members:[row]});continue}
  if(!groups.has(key)){const entry={row,members:[]};groups.set(key,entry);entries.push(entry)}
  groups.get(key).members.push(row);
 }
 return entries;
}
// Hints are only candidates. Split them by both original and current content before spending quota.
export async function verifyAssetGroups(rows,{changes,skip,readOriginal,hash=sha,progress=()=>{}}){
 const groups=new Map();let done=0;
 for(const row of rows){
  if(skip&&changes.has(row.key))continue;
  progress(++done,rows.length,row);
  const original=await readOriginal(row),fingerprint=await hash(original);
  const content=changes.has(row.key)?await hash(changes.get(row.key)):fingerprint;
  const key=row.format+':'+fingerprint+':'+content;
  if(!groups.has(key))groups.set(key,{row,targets:[],fingerprint,content});
  groups.get(key).targets.push(row.key);
 }
 return [...groups.values()];
}
export function assetTools({$,owner,actions,current,context,readOriginal,importProject,commit,notify}){
 let importId=null,importReport=null,poll=null,globalMode='generate',choices=[],modalBusy=false,ticking=false,autoImport=false;
 const urls=[];
 let renderSerial=0,originalObserver=null,originalQueue=[],originalActive=0,zoomUrl=null,zoomScale=1;
 const originals=new Map();
 const ctx=()=>context();
 const wrap=fn=>async e=>{try{await fn(e)}catch(error){notify(error.message,true)}};
 const click=(name,fn)=>$(name).onclick=wrap(fn);
 const api=async(route,body,raw=false)=>{
  const response=await fetch('/api/intake/'+route,{method:body===undefined?'GET':'POST',headers:{'X-Workstation':'intake-v1',...(body===undefined?{}:{'Content-Type':raw?'application/zip':'application/json'})},body:body===undefined?undefined:raw?body:JSON.stringify(body)});
  if(!response.ok){const detail=await response.json().catch(()=>({}));throw Error(detail.error||'解析服务请求失败')}
  return response;
 };
 const status=message=>$('global-status').textContent=message;
 function preview(blob){const image=node('img');image.alt='';const url=URL.createObjectURL(blob);urls.push(url);image.src=url;return image}
 function scalePreview(value){
  const image=$('asset-preview-image');if(!image.naturalWidth)return;
  zoomScale=Math.max(.02,Math.min(16,value));image.style.width=image.naturalWidth*zoomScale+'px';image.style.height=image.naturalHeight*zoomScale+'px';
  $('asset-preview-size').textContent=image.naturalWidth+' × '+image.naturalHeight+' px · '+Math.round(zoomScale*100)+'%';
 }
 function fitPreview(){const stage=$('asset-preview-stage'),image=$('asset-preview-image');scalePreview(Math.min((stage.clientWidth-32)/image.naturalWidth,(stage.clientHeight-32)/image.naturalHeight,8))}
 function openPreview(blob,title){
  const dialog=$('asset-preview'),image=$('asset-preview-image');
  if(zoomUrl)URL.revokeObjectURL(zoomUrl);zoomUrl=URL.createObjectURL(blob);
  $('asset-preview-title').textContent=title;$('asset-preview-size').textContent='正在读取尺寸…';
  image.alt=title;image.style.width=image.style.height='';image.onload=fitPreview;image.src=zoomUrl;
  if(!dialog.open)dialog.showModal();
 }
 click('asset-preview-close',()=>$('asset-preview').close());
 click('asset-preview-less',()=>scalePreview(zoomScale/1.5));click('asset-preview-more',()=>scalePreview(zoomScale*1.5));
 click('asset-preview-actual',()=>scalePreview(1));click('asset-preview-fit',fitPreview);
 $('asset-preview').onclose=()=>{if(zoomUrl)URL.revokeObjectURL(zoomUrl);zoomUrl=null;$('asset-preview-image').removeAttribute('src')};
 function originalFor(row){
  if(!originals.has(row.key)){
   const pending=Promise.resolve().then(()=>readOriginal(row));originals.set(row.key,pending);
   pending.catch(()=>{if(originals.get(row.key)===pending)originals.delete(row.key)});
  }
  return originals.get(row.key);
 }
 function comparison(row,kind,blob){
  const figure=node('figure'),caption=node('figcaption',kind),button=node('button'),note=node('small',blob?'点击放大':'原图按需加载');
  button.type='button';button.className='asset-zoom';button.setAttribute('aria-label','放大'+kind+' · '+row.label);
  const ticket=renderSerial;let loaded=blob,loading=null;
  if(blob)button.append(preview(blob));else button.textContent='加载原图';
  async function load(){
   if(loaded)return loaded;if(loading)return loading;
   button.textContent='读取中…';note.textContent='正在读取原始素材';
   loading=originalFor(row).then(original=>{
    if(ticket!==renderSerial||!current())return null;
    loaded=original;button.replaceChildren(preview(original));note.textContent='点击放大';return original;
   }).catch(error=>{if(ticket===renderSerial){button.textContent='重试读取';note.textContent='原图读取失败 · '+error.message}return null}).finally(()=>loading=null);
   return loading;
  }
  button.onclick=wrap(async e=>{e.preventDefault();e.stopPropagation();const image=loaded||await load();if(image&&ticket===renderSerial&&current())openPreview(image,kind+' · '+row.label)});
  figure.append(caption,button,note);
  if(!blob){figure.loadOriginal=load;originalObserver?.observe(figure)}
  return figure;
 }
 function pumpOriginals(){
  while(originalActive<4&&originalQueue.length){
   const {figure,ticket}=originalQueue.shift();if(ticket!==renderSerial||!figure.isConnected)continue;
   originalActive++;figure.loadOriginal().finally(()=>{originalActive--;pumpOriginals()});
  }
 }
 function clearGlobalPreviews(){
  renderSerial++;originalObserver?.disconnect();originalObserver=null;originalQueue=[];
  for(const url of urls.splice(0))URL.revokeObjectURL(url);
 }
 function describeReport(report){
  const host=$('intake-report');host.replaceChildren();
  host.append(node('b',report.name+' · '+report.stats.images+' 张美术资源'),node('p',report.stats.files+' 个来源文件 · '+report.stats.unresolved+' 项未解析'));
  host.append(node('small',report.engines.map(e=>e.name+'（'+e.evidence+'）').join('、')||'通用美术资源'));
  for(const warning of report.warnings||[])host.append(node('p',warning));
  if(report.web)host.append(node('p','H5 静态采集已下载 '+report.web.downloaded+' 项，失败候选 '+report.web.failed.length+' 项。运行时动态资源仍需核对，完整离线运行尚未确认。'));
  if(report.discovery){
   const discovery=report.discovery,coverage=discovery.coverage;
   host.append(node('b','深度解析：'+discovery.bundles+' 个分包 · '+discovery.tables.length+' 张配置表 · '+discovery.levelTables+' 张关卡候选表'));
   host.append(node('p','清单文件 '+coverage.availableFiles+' / '+coverage.expectedFiles+' 项已采集；缺少 '+coverage.missingFiles.length+' 项，原生格式待确认 '+coverage.unresolvedNative.length+' 项；已读取 '+(discovery.binaryDocuments||0)+' 个 CCON 二进制文档。'));
   host.append(node('p',discovery.note));
   const download=node('button','下载完整采集报告');download.onclick=wrap(async()=>actions.download(await(await api('jobs/'+report.id+'/analysis/discovery.json')).blob(),'采集覆盖报告.json'));host.append(download);
   if(coverage.missingBundles?.length)host.append(node('p','缺少分包：'+coverage.missingBundles.join('、')));
   const missing=node('details');missing.append(node('summary','查看缺失文件与未确定格式'),node('pre',[...coverage.missingFiles,...coverage.unresolvedNative.map(r=>(r.path||r.uuid)+' · '+r.reason),...(coverage.excluded||[]),...(coverage.downloadFailures||[]).map(r=>r.url+' · '+r.error)].join('\n')||'没有已知缺失；尚未验证全部运行状态'));host.append(missing);
   for(const table of discovery.tables){
    const detail=node('details'),title=node('summary',table.name+' · '+table.rows+' 条'+(table.classification==='level-data'?' · '+table.levelIds.length+' 个关卡编号（配置）':''));
    detail.append(title,node('small',table.bundle+' / '+table.source));
    const controls=node('div'),view=node('button','查看配置数据'),save=node('button','下载配置 JSON'),filter=node('select'),output=node('pre');
    filter.setAttribute('aria-label',table.name+' 关卡筛选');filter.hidden=true;filter.append(new Option('全部记录',''),...table.levelIds.map(id=>new Option('编号 '+id,id)));
    let payload;
    const read=async()=>payload??=(await(await api('jobs/'+report.id+'/analysis/'+table.file)).json());
    const render=()=>{const rows=filter.value?Object.fromEntries(Object.entries(payload).filter(([,r])=>r&&String(r[table.levelField])===filter.value)):payload;const text=JSON.stringify(rows,null,2);output.textContent=text.length>80000?text.slice(0,80000)+'\n…显示已截断，请下载完整 JSON':text};
    view.onclick=wrap(async()=>{view.disabled=true;try{await read();filter.hidden=!table.levelIds.length;render()}finally{view.disabled=false}});
    filter.onchange=render;save.onclick=wrap(async()=>actions.download(new Blob([JSON.stringify(await read(),null,2)],{type:'application/json'}),table.name+'.json'));
    controls.append(view,save,filter);detail.append(controls,output);host.append(detail);
   }
  }
  if(report.kind==='apk'||report.kind==='aab')host.append(node('p','支持资源重建导出，生成的包需要签名并在设备验证。'));
  if(report.unresolved?.length){const detail=node('details'),summary=node('summary','查看未解析资源');detail.append(summary,node('pre',report.unresolved.map(r=>r.path+' · '+r.reason).join('\n')));host.append(detail)}
 }
 async function pollImport(){
  if(!current()||!importId)return;
  try{
   const task=await(await api('jobs/'+importId)).json();
   if(!current())return;
   $('intake-progress').textContent=task.progress||task.state;
   if(task.state==='completed'){
    importReport=task.report;describeReport(task.report);$('intake-load').disabled=!task.report.stats.images;
    $('intake-progress').textContent='解析完成，请核对资源清单后导入';finishImport();if(autoImport&&task.report.stats.images)await loadImport();return;
   }
   if(task.state==='failed'){throw Error(task.error||'解析失败')}
   poll=setTimeout(pollImport,900);
  }catch(error){$('intake-progress').textContent=error.message;finishImport()}
 }
 function finishImport(){$('intake-start').disabled=$('intake-upload').disabled=false;$('intake-cancel').disabled=true;clearTimeout(poll)}
 async function beginImport(input,file,automatic=false){
  autoImport=automatic;
  $('intake-start').disabled=$('intake-upload').disabled=true;$('intake-load').disabled=true;importReport=null;
  $('intake-report').replaceChildren();$('intake-progress').textContent=file?'正在上传包文件…':'正在启动解析…';
  try{
   let result;
   if(file){const response=await fetch('/api/intake/upload',{method:'POST',headers:{'X-Workstation':'intake-v1','X-File-Name':encodeURIComponent(file.name)},body:file});result=await response.json();if(!response.ok)throw Error(result.error)}
   else result=await(await api('jobs',input)).json();
   importId=result.id;$('intake-cancel').disabled=false;await pollImport();
  }catch(error){finishImport();$('intake-progress').textContent=error.message}
 }
 click('intake-open',async()=>{
  if(!$('intake-path').value&&/^https?:\/\//i.test(ctx().catalog?.base||''))$('intake-path').value=new URL('index.html',ctx().catalog.base).href;
  $('intake').showModal();
  try{const data=await(await api('status')).json();$('intake-deps').textContent=Object.entries(data.dependencies).map(([k,v])=>k+' '+(v===true?'可用':v===false?'缺失':v)).join(' · ')}catch(error){$('intake-deps').textContent=error.message}
 });
 click('from-intake',()=>{$('import-dialog').close();return $('intake-open').onclick()});
 click('intake-close',()=>$('intake').close());
 $('intake-form').onsubmit=wrap(async e=>{e.preventDefault();const value=$('intake-path').value.trim();return beginImport(/^https?:\/\//i.test(value)?{url:value}:{path:value})});
 click('intake-upload',()=>$('intake-file').click());
 $('intake-file').onchange=wrap(e=>{const file=e.target.files[0];e.target.value='';if(file)return beginImport(null,file)});
 click('intake-cancel',async()=>{if(importId)await api('jobs/'+importId+'/cancel',{});finishImport();$('intake-progress').textContent='已停止解析';importId=null});
 async function loadImport(){
  if(!importReport||!importId)return;
  $('intake-load').disabled=true;
  try{const blob=await(await api('jobs/'+importId+'/import')).blob();$('intake').close();await importProject(new File([blob],importReport.name+'.zip',{type:'application/zip'}),importReport.name)}
  finally{$('intake-load').disabled=false}
 }
 click('intake-load',loadImport);
 click('intake-report-open',()=>{const {intake}=ctx();if(!intake)return;importId=intake.id;importReport=intake;describeReport(intake);$('intake-load').disabled=true;$('intake-progress').textContent='当前项目解析报告';$('intake').showModal()});
 async function importFiles(files,name){
  $('intake').showModal();
  if(files.length===1&&!files[0].webkitRelativePath&&/\.(zip|apk|aab|love|jar|exe|asar|pck|assets|bundle|ab|unity3d|unityweb)$/i.test(files[0].name))return beginImport(null,files[0],true);
  $('intake-start').disabled=$('intake-upload').disabled=true;$('intake-load').disabled=true;autoImport=true;
  try{
   const upload=await(await api('folders',{name})).json();let cursor=0,done=0;
   async function next(){
    while(cursor<files.length){
     const file=files[cursor++],rel=file.webkitRelativePath?.replace(/^[^/]+\//,'')||file.name;
     const response=await fetch('/api/intake/folders/'+upload.id+'/file',{method:'POST',headers:{'X-Workstation':'intake-v1','X-Relative-Path':encodeURIComponent(rel)},body:file});
     if(!response.ok)throw Error((await response.json()).error||'文件上传失败');
     $('intake-progress').textContent='已接收 '+(++done)+' / '+files.length+' 个文件';
    }
   }
   await Promise.all(Array.from({length:Math.min(4,files.length)},next));
   const task=await(await api('folders/'+upload.id+'/finish',{})).json();importId=task.id;$('intake-cancel').disabled=false;await pollImport();
  }catch(error){finishImport();$('intake-progress').textContent=error.message}
 }
 click('intake-export',async()=>{
  const {db,intake}=ctx();if(!intake)throw Error('当前项目没有本机解析映射，请从「本机解析」导入');
  const entries=Object.create(null);
  for(const row of ctx().catalog.rows)if(db.changes.has(row.key))entries[row.key]=new Uint8Array(await db.changes.get(row.key).arrayBuffer());
  if(!Object.keys(entries).length)throw Error('请先替换游戏素材');
  $('intake-export').disabled=true;
  try{
   notify('正在按来源映射重建导出副本…');
   const data=await(await api('jobs/'+intake.id+'/export',new Blob([fflate.zipSync(entries,{level:0})],{type:'application/zip'}),true)).json();
   actions.download(await(await api('jobs/'+intake.id+'/'+(data.unsigned?'package':'download'))).blob(),data.unsigned?'修改后-未签名.'+data.kind:'修改后-'+intake.name+'.zip');
   $('intake-preview').disabled=!data.entry||!data.previewRoot;notify(data.note);
  }finally{$('intake-export').disabled=false}
 });
 click('intake-preview',async()=>{
  const {intake}=ctx();if(!intake)return;
  const data=await(await api('jobs/'+intake.id+'/preview',{})).json();
  window.open(data.url,'_blank','noopener,noreferrer');notify('已打开独立来源的本地 HTML 副本，请检查运行效果');
 });
 function count(){
  const selected=choices.filter(c=>c.check.checked&&!c.check.disabled);
  $('global-count').textContent='已选 '+selected.length+' 项'+(globalMode==='generate'?($('global-dedup').checked?' · 候选分组，校验后确定生成数':' · 每项 1 张，使用本机 Codex 额度'):' · 按源尺寸和格式校验后应用');
  $('global-confirm').disabled=modalBusy||!selected.length;
  const available=choices.filter(c=>!c.check.disabled);
  $('global-all').checked=!!available.length&&available.length===selected.length;$('global-all').indeterminate=selected.length>0&&selected.length<available.length;
 }
 function renderGlobal(){
  const {catalog,db}=ctx();if(!catalog)return;
  clearGlobalPreviews();
  const skip=$('global-skip').checked,dedup=globalMode==='generate'&&$('global-dedup').checked,seen=new Set();
  choices=[];const list=$('global-list');list.replaceChildren();
  if(globalMode==='apply')originalObserver=new IntersectionObserver(entries=>{
   for(const entry of entries)if(entry.isIntersecting){originalObserver?.unobserve(entry.target);originalQueue.push({figure:entry.target,ticket:renderSerial})}
   pumpOriginals();
  },{root:list,rootMargin:'120px'});
  let source;
  if(globalMode==='generate')source=catalog.rows;
  else{
   const cells=new Map();
   for(const run of owner.runs)for(const cell of run.cells){const origin=cell.main?.engineOrigin;if(!cell.result||cell.removedAt||!origin)continue;
    for(const key of origin.targets||[origin.path])if(!cells.has(key))cells.set(key,{cell,origin});
   }
   source=catalog.rows.filter(r=>cells.has(r.key)).map(r=>({...r,result:cells.get(r.key)}));
  }
  for(const raw of source){
   const row=dedup?(raw.duplicates||[raw]).find(r=>!skip||!db.changes.has(r.key))||raw:raw;
   const group=row.duplicates||[row],groupKey=group[0].key;
   if(dedup&&seen.has(groupKey))continue;seen.add(groupKey);
   const label=node('label'),check=node('input');check.type='checkbox';check.checked=true;check.disabled=skip&&db.changes.has(row.key);if(check.disabled)check.checked=false;
   const title=node('div');title.append(node('b',row.label),node('small',row.source+' · '+(dedup?group.length:1)+' 张素材'+(db.changes.has(row.key)?' · 已修改':'')));
   label.append(check,title);
   const item=node('div');item.className='global-item';item.append(label);
   if(row.result){
    const pair=node('div');pair.className='asset-comparison';
    pair.append(comparison(row,'原始素材',db.files.get(row.key)));
    if(db.changes.has(row.key))pair.append(comparison(row,'当前图片（将被替换）',db.changes.get(row.key)));
    pair.append(comparison(row,'生成结果',row.result.cell.result));item.append(pair);
   }
   list.append(item);choices.push({row,check});check.onchange=count;
  }
  count();
 }
 function openGlobal(mode){
  const {catalog,prompt}=ctx();if(!catalog)throw Error('请先导入有图片的项目');
  globalMode=mode;$('global-title').textContent=mode==='generate'?'全局美术生图':'批量应用生成结果';
  $('global-note').textContent=mode==='generate'?'按全项目美术清单生成，不受资源弹窗的搜索范围限制。同图只生成一次时，先读取候选原图校验；内容不同会拆开生成，读取失败不提交。任务支持暂停和刷新恢复。':'对照原始素材与生成结果，点击图片可放大查看。已有修改会另列当前图片，默认保留。应用前逐张校验原图、尺寸和格式，不匹配的项目会跳过。';
  $('global-confirm').textContent=mode==='generate'?'开始全局生成':'确认应用选中成图';
  $('global-prompt').hidden=mode!=='generate';$('global-prompt').value=prompt;
  originals.clear();$('global').classList.toggle('show-comparison',mode==='apply');
  $('global-dedup-label').hidden=mode!=='generate';status('');renderGlobal();$('global').showModal();
 }
 click('global-generate',()=>openGlobal('generate'));click('global-apply',()=>openGlobal('apply'));
 click('global-close',()=>{if(!modalBusy)$('global').close()});
 $('global').oncancel=e=>{if(modalBusy)e.preventDefault()};
 $('global').onclose=()=>{clearGlobalPreviews();originals.clear();if($('asset-preview').open)$('asset-preview').close()};
 $('global-all').onchange=e=>{for(const c of choices)if(!c.check.disabled)c.check.checked=e.target.checked;count()};
 for(const key of ['global-skip','global-dedup'])$(key).onchange=renderGlobal;
 async function generatedFile(blob,row,original){
  const [image,before]=await Promise.all([createImageBitmap(blob),createImageBitmap(original)]);
  try{
   if(image.width!==before.width||image.height!==before.height)throw Error('成图尺寸不符');
   const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;canvas.getContext('2d').drawImage(image,0,0);
   const mime='image/'+(row.format==='jpg'?'jpeg':row.format),output=await new Promise(resolve=>canvas.toBlob(resolve,mime,.98));
   if(output?.type!==mime)throw Error('当前浏览器无法编码原图格式');return output;
  }finally{image.close();before.close()}
 }
 click('global-confirm',async()=>{
  if(modalBusy)return;
  const selected=choices.filter(c=>c.check.checked&&!c.check.disabled);if(!selected.length)return;
  if(globalMode==='generate'){
   if(owner.artPlan?.state==='running')throw Error('已有全局任务正在处理，请先暂停后续提交');
   const prompt=$('global-prompt').value.trim();if(!prompt)throw Error('请填写统一风格提示词');
   const context=ctx(),dedup=$('global-dedup').checked,skip=$('global-skip').checked;
   modalBusy=true;$('global').querySelectorAll('header,.sv-row,textarea,#eng-global-list').forEach(n=>n.inert=true);count();
   try{
    let verified;
    if(dedup){
     const rows=[...new Map(selected.flatMap(c=>c.row.duplicates||[c.row]).map(r=>[r.key,r])).values()];
     verified=await verifyAssetGroups(rows,{changes:context.db.changes,skip,readOriginal,progress:(n,total,row)=>{
      if(!current()||ctx().identity!==context.identity)throw Error('项目已切换，未提交生成');
      status('正在校验原图 '+n+' / '+total+' · '+row.label+'（尚未提交生图）');
     }});
    }else verified=selected.map(c=>({row:c.row,targets:[c.row.key]}));
    if(!current()||ctx().identity!==context.identity)throw Error('项目已切换，未提交生成');
    if(!verified.length)throw Error('没有可生成的素材');
    const prior=owner.artPlan;
    owner.artPlan={id:crypto.randomUUID(),state:'running',keys:verified.map(g=>g.row.key),cursor:0,activeRun:null,prompt,
     groups:Object.fromEntries(verified.map(g=>[g.row.key,{targets:g.targets,fingerprint:g.fingerprint,content:g.content}])),
     source:context.identity,dedup,skip,refs:context.guides,created:Date.now()};
    try{await actions.saveState(owner)}catch(error){owner.artPlan=prior;throw error}
    $('global').close();notify('全局美术任务已创建，共 '+verified.length+' 项');queueTick();
   }catch(error){status('未提交生成 · '+error.message)}
   finally{modalBusy=false;$('global').querySelectorAll('header,.sv-row,textarea,#eng-global-list').forEach(n=>n.inert=false);count()}
   return;
  }
  modalBusy=true;count();const changes=new Map(),errors=[];
  try{
   for(const [index,{row}]of selected.entries()){
    status('正在校验 '+(index+1)+' / '+selected.length+' · '+row.label);
    try{
     const original=await readOriginal(row);
     if(await sha(original)!==row.result.origin.fingerprint)throw Error('原始文件与生成任务不匹配');
     const output=await generatedFile(row.result.cell.result,row,original);changes.set(row.key,output);
    }catch(error){errors.push(row.label+' · '+error.message)}
   }
   if(!current())return;
   if(changes.size)await commit(changes,'已批量应用 '+changes.size+' 张成图'+(errors.length?' · '+errors.length+' 项未应用':''));
   status((changes.size?'已应用 '+changes.size+' 张，支持撤销最近批次。':'没有可应用的成图。')+(errors.length?'\n'+errors.join('\n'):''));
   if(!errors.length)$('global').close();
  }finally{modalBusy=false;count()}
 });
 click('global-pause',async()=>{if(owner.artPlan){owner.artPlan.state='paused';const run=owner.runs.find(r=>r.id===owner.artPlan.activeRun);if(run)run.paused=true;await actions.saveState(owner);notify('已暂停后续提交，当前正在生成的图片继续处理');planStatus()}});
 click('global-resume',async()=>{
  const plan=owner.artPlan;if(!plan)return;
  if(plan.source!==ctx().identity)throw Error('请切回创建任务时的工程版本');
  if(plan.activeRun){const run=owner.runs.find(r=>r.id===plan.activeRun);if(run?.cells.some(c=>!c.result&&['failed','cancelled','interrupted'].includes(c.state)))throw Error('请先在生成队列中重试失败项，再继续全局任务');if(run)run.paused=false}
  plan.state='running';await actions.saveState(owner);planStatus();queueTick();
 });
 function planStatus(){
  const plan=owner.artPlan;
  const done=plan?owner.runs.flatMap(r=>r.cells).filter(c=>c.main?.engineOrigin?.plan===plan.id&&c.result).length:0;
  $('global-progress').textContent=plan?'全局任务 · '+plan.cursor+' / '+plan.keys.length+' 已加入队列 · '+({running:'处理中',paused:'已暂停',completed:'已完成'}[plan.state]||plan.state)+' · 已生成 '+done+' 张':'';
  $('global-pause').hidden=!plan||plan.state!=='running';$('global-resume').hidden=!plan||plan.state!=='paused';
 }
 async function queueTick(){
  planStatus();const plan=owner.artPlan;
  if(ticking||!current()||!ctx().catalog||plan?.state!=='running')return;
  if(plan.source!==ctx().identity)return;
  ticking=true;
  try{
   if(plan.activeRun){
    const run=owner.runs.find(r=>r.id===plan.activeRun);
    if(!run)throw Error('找不到全局任务的生成记录');
    if(run.cells.some(c=>!c.result&&['failed','cancelled','interrupted'].includes(c.state)))throw Error('部分生成失败，请在生成队列重试后继续');
    if(run.cells.some(c=>!c.result))return;
    plan.activeRun=null;await actions.saveState(owner);
   }
   if(plan.cursor>=plan.keys.length){plan.state='completed';await actions.saveState(owner);notify('全局美术生成已完成，请点「批量应用成图」核对并应用');return}
   const batch=plan.cursor,rows=plan.keys.slice(batch,batch+32),inputs=[];
   const existing=owner.runs.find(r=>r.cells.some(c=>c.main?.engineOrigin?.plan===plan.id&&c.main.engineOrigin.batch===batch));
   if(existing){plan.activeRun=existing.id;plan.cursor+=rows.length;await actions.saveState(owner);return}
   for(const key of rows){
    if(!current()||plan.state!=='running')return;
    const row=ctx().catalog.byPath.get(key);if(!row)throw Error('任务素材已不在当前项目中');
    if(plan.skip&&ctx().db.changes.has(key))continue;
    const original=await readOriginal(row),blob=ctx().db.changes.get(key)||original,verified=plan.groups?.[key],fingerprint=await sha(original);
    if(verified?.fingerprint&&(verified.fingerprint!==fingerprint||verified.content!==await sha(blob)))throw Error('任务素材已变化，请重新创建全局任务');
    inputs.push({file:new File([blob],row.label.split('/').pop()+'.'+row.format,{type:blob.type}),
     origin:{path:key,fingerprint,plan:plan.id,batch,targets:verified?.targets||(plan.dedup?row.duplicates||[row]:[row]).map(r=>r.key)}});
   }
   if(!current()||plan.state!=='running')return;
   if(inputs.length){
    await actions.generate(owner,inputs,plan.prompt+'\n保留每张素材原尺寸、透明区域和图集排版。统一所有素材的题材、色板与材质。',[],plan.refs||[],1);
    const run=owner.runs.find(r=>r.cells.some(c=>c.main?.engineOrigin?.plan===plan.id&&c.main.engineOrigin.batch===batch));
    plan.activeRun=run?.id;
    if(run&&plan.state!=='running')run.paused=true;
   }
   plan.cursor+=rows.length;await actions.saveState(owner);
  }catch(error){plan.state='paused';await actions.saveState(owner).catch(()=>{});notify('全局任务已暂停 · '+error.message,true)}
  finally{ticking=false;if(current())planStatus()}
 }
 const timer=setInterval(queueTick,1400);
 return {preview:openPreview,refresh(){
  const {catalog,intake}=ctx();
  for(const key of ['global-generate','global-apply'])$(key).disabled=!catalog;
  $('intake-export').hidden=$('intake-preview').hidden=$('intake-report-open').hidden=!intake;
  planStatus();
 },importFiles,importLink(url){$('intake').showModal();return beginImport({url},null,true)},dispose(){clearTimeout(poll);clearInterval(timer);clearGlobalPreviews();originals.clear();if($('asset-preview').open)$('asset-preview').close()}};
}
