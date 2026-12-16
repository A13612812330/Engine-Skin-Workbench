import {enginePage} from './engines.js';
import {loadAll,save,dataURL,trashProject,restoreProject,purgeProject,isProjectActive} from './storage.js';
import {canvas,png,bitmap,cropArea,localRegions,mergeGenerated,tracePolygon} from './pixels.js';
const $=k=>document.getElementById(k),now=Date.now,id=()=>crypto.randomUUID();
document.title='Engine Skin Workbench · '+location.port;
const localModelOnly=!['127.0.0.1','localhost'].includes(location.hostname);
const taskLetter=n=>String.fromCharCode(65+n%26)+(n>=26?Math.floor(n/26):'');
const decoded=async blob=>({image:await bitmap(blob)});
const persist=save;
const say=message=>{const notice=$('eng-notice');notice.textContent=message;notice.hidden=false;setTimeout(()=>notice.hidden=true,5000)};
const node=(tag,text,cls='')=>{const e=document.createElement(tag);e.textContent=text;e.className=cls;return e};
function button(text,fn){const b=node('button',text);b.onclick=async()=>{try{await fn()}catch(e){say(e.message)}};return b}
async function prepareMain(file){
  const image=await bitmap(file);
  return {name:file.name,preview:await png(image),width:image.width,height:image.height};
}
async function generationImageURL(blob,label='图片'){
  // ZIP entries and old saved references may have an empty or incorrect MIME type.
  // Decode the actual pixels instead of trusting Blob.type, then send a real PNG.
  let image;
  try{image=await bitmap(blob)}catch{throw Error(label+'：无法读取图片内容，请重新选择 PNG/JPEG/WebP 图片')}
  const encoded=await png(image);
  if(encoded.size>16*1024*1024)throw Error(label+'：转换后超过 16 MB，请缩小图片后重试');
  return dataURL(encoded);
}
function openResult(run,cell){
  const box=$('previewResult'),img=box.querySelector('img');
  img.src=URL.createObjectURL(cell.result);box.onclose=()=>URL.revokeObjectURL(img.src);box.showModal();
}
function download(blob,name){
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function renderGenerationProgress(run){
  return node('p',run.cells.filter(c=>c.result).length+' / '+run.cells.length+' 张 · '+(nextCandidate(run)?.error||jobStates[nextCandidate(run)?.state]||'已完成'));
}
function refreshRuns(owner){if(owner===project)enginePage($('engines'),project,engineActions)}
function fresh(name='示例工程',workspaceKind='demo'){return {id:id(),name,workspaceKind,runs:[],workstation:true,updated:now()}}
const projects=(await loadAll()).filter(p=>!p.deletedAt&&(p.workstation||p.runs?.some(r=>r.engine)));
if(!projects.length){projects.push((await loadAll()).length?fresh('新项目','empty'):fresh());await save(projects[0])}
let project=projects.find(p=>p.id===localStorage.getItem('workstation-active'))||projects[0];
async function switchProject(p){
  if(!p||p===project)return;
  project=p;localStorage.setItem('workstation-active',p.id);
  await enginePage($('engines'),project,engineActions);
}
async function bridgeToken(){
  if(!bridgeKey){
    const hello=await(await fetch('/api/codex/hello')).json();bridgeKey=hello.key;
    if(!bridgeKey)throw Error('本机服务不可用');
  }
  return bridgeKey;
}
function refineBox(a,b){
  return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)};
}
function currentRefineShape(drag,point){
  if(!drag.points)return refineBox(drag.start,point);
  const points=drag.points;
  const last=points.at(-1);
  if(points.length<600&&(last.x!==point.x||last.y!==point.y))points.push(point);
  const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
  return {...refineBox({x:Math.min(...xs),y:Math.min(...ys)},{x:Math.max(...xs),y:Math.max(...ys)}),points};
}
let bridgeKey=null,modelStatus=null,pollBusy=false;
async function api(path,body,retry=true){
  if(localModelOnly)throw Error('生图与解析使用主机本机入口');
  await bridgeToken();
  const response=await fetch('/api/codex/'+path,{method:body===undefined?'GET':'POST',headers:{'X-PSD-Bridge-Key':bridgeKey,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
  if(response.status===403&&retry){bridgeKey=null;modelStatus=null;return api(path,body,false)}
  if(!response.ok){const data=await response.json().catch(()=>({}));throw Error(data.error||`生图服务返回 ${response.status}`)}
  return response;
}
async function connect(refresh=false){
  if(modelStatus&&!refresh)return;
  const info=await(await api('connect'+(refresh?'?refresh=1':''),{})).json();
  if(!info.loggedIn&&info.requiresOpenaiAuth!==false)throw Error('当前提供方需要 OpenAI 登录，请在本机 Codex 完成登录后重试');
  if(!info.imageGeneration)throw Error('已连接 Codex，但当前提供方未启用图片生成');
  if(info.modelAvailable===false)throw Error('已连接 Codex，但配置的模型不在当前可用列表中');
  modelStatus=info;
}
const engineActions={
  download,openResult,currentRefineShape,
  saveState:owner=>persist(owner),
  projects:()=>projects,switchProject,
  allProjects:()=>loadAll().then(items=>items.filter(p=>p.workstation||p.runs?.some(r=>r.engine))),
  async manageProject(p,operation){
    const live=projects.find(item=>item.id===p.id)||p;
    if(operation==='trash'){
      if(live.runs.some(r=>putting.has(r)||r.cells.some(c=>c.bridge&&!terminal.has(c.state))))throw Error('项目还有生成任务，请先在生成队列中取消或等待完成，再删除。');
      const response=await fetch('/api/tasks?projectId='+encodeURIComponent(p.id),{headers:{'X-Workstation':'tasks-v1'}});
      if(!response.ok)throw Error('无法确认任务状态，请恢复本机连接后再删除。');
      const {jobs}=await response.json();
      if(jobs.some(j=>['running','starting'].includes(j.state)))throw Error('项目正在分析或开发，请先在任务中心停止，再删除。');
      const removed=await trashProject(p.id);if(!removed)throw Error('项目状态已变化，请重新打开项目管理。');
      Object.assign(live,removed);
      const index=projects.indexOf(live);if(index>=0)projects.splice(index,1);
      if(live===project){
        if(!projects.length){const next=fresh('新项目','empty');await save(next);projects.push(next)}
        await switchProject(projects[0]);
      }else refreshRuns(project);
    }else if(operation==='restore'){
      const restored=await restoreProject(p.id);if(!restored)throw Error('项目已恢复或已彻底删除。');
      const base=restored.name.slice(0,52);let n=1;
      while(projects.some(item=>item.name===restored.name))restored.name=base+'（恢复 '+n+++'）';
      for(const run of restored.runs)if(run.sequential)run.paused=true;
      await save(restored);projects.push(restored);refreshRuns(project);
    }else if(operation==='purge'){
      if(!await purgeProject(p.id))throw Error('请先将项目移入回收站。');
    }
  },
  async settings(p,name){
    const revised={...p,name,updated:now()};
    await save(revised);Object.assign(p,revised);refreshRuns(p);
  },
  async newProject(name,prepare,kind='empty'){
    const p=fresh(name,kind);
    await save(p);
    try{if(prepare)await prepare(p);await save(p)}
    catch(error){await trashProject(p.id);await purgeProject(p.id);throw error}
    projects.push(p);await switchProject(p);
  },
  runActions,renderGenerationProgress,
  // Direct submissions stay in the resource editor and use the studio's own queue and pixel masks.
  async generate(owner,files,prompt,regions,refs,count){
    if(localModelOnly)throw Error('请从本机入口调用 Codex');
    if(files.length*count>32)throw Error('一次最多生成 32 张');
    await connect();
    const inputs=[];
    for(const {file,origin} of files){
      const main=await prepareMain(file);main.engineOrigin=origin;inputs.push(main);
    }
    if(owner!==project||owner.deletedAt)throw Error('项目或页面已切换，请重试');
    const main=inputs[0],refine=regions.length>0;
    const settings={scope:'directed',strength:'balanced',title:'',prompt,editRegions:regions,protectRegions:[]};
    const run={id:id(),before:main.preview,main,created:now(),settings,sequential:true,cells:[],engine:true};
    if(refine)Object.assign(run,{area:cropArea(regions,main.width,main.height),refine:true,refineRound:1,refineRefs:refs});
    for(let variation=1;variation<=count;variation++)inputs.forEach((entry,task)=>{
      run.cells.push({id:id(),name:(refine?'精修 ':'生图 ')+taskLetter(task)+variation,main:entry,
        variation,variant:variation,task,prompt,references:refs,state:'draft'});
    });
    owner.runs.unshift(run);
    try{await persist(owner)}catch(error){owner.runs=owner.runs.filter(x=>x!==run);throw error}
    refreshRuns(owner);await submit(owner,run);
  },
  async check(){modelStatus=null;await connect(true);return modelStatus.selectedModel||modelStatus.defaultModel},
};
const terminal=new Set(['completed','failed','cancelled','interrupted']);
const jobStates={queued:'排队',running:'生成中',failed:'失败',cancelled:'取消',interrupted:'中断',completed:'已生成',draft:'待提交'};
const putting=new WeakSet();
const distinctVariant='以本任务之前的成图作对照，在这次允许改动的范围内，明显改变主体轮廓、造型结构与材质细节，至少让其中两项一眼可辨。参考图表达的设计意图仍需保留。只换颜色、表情、局部饰品或微调光影不算新方案。保留主图中锁定的布局、文字和非目标区域。';
function nextCandidate(run){return run.cells.find(cell=>!cell.result)}
async function inputImage(blob,area){
  if(!area)return blob;
  const {image}=await decoded(blob),{x,y,w,h}=area,c=canvas(w,h);
  c.getContext('2d').drawImage(image,x,y,w,h,0,0,w,h);
  return png(c);
}
async function refineReferences(run,input){
  const {underlay,overlay}=run.replacementGuide||{};
  const refs=[];
  for(const [name,referenceKind,blob] of [['替换前底板','refine-underlay',underlay],['新素材位置层','refine-overlay',overlay]]){
    if(!blob)continue;
    const input=await inputImage(blob,run.area);
    if(input.size<=16*1024*1024)refs.push({name,referenceKind,png:await generationImageURL(input,name)});
  }
  if(run.refineRound>1||run.settings.editRegions?.some(region=>region.points)){
    const {image}=await decoded(input),guide=canvas(image.width,image.height),ctx=guide.getContext('2d');
    ctx.drawImage(image,0,0);
    const scale=Math.max(12,Math.round(Math.min(image.width,image.height)*.03));
    ctx.strokeStyle='#0073ff';ctx.lineWidth=Math.max(2,Math.round(scale/6));
    ctx.font=`bold ${scale}px sans-serif`;ctx.textBaseline='middle';ctx.textAlign='center';
    for(const [index,{x,y,w,h,points}] of localRegions(run.settings.editRegions,run.area).entries()){
      if(points){tracePolygon(ctx,points);ctx.stroke()}else ctx.strokeRect(x,y,w,h);
      const left=Math.min(x,Math.max(0,guide.width-2*scale)),top=Math.min(y,Math.max(0,guide.height-scale));
      ctx.fillStyle='#005ac9';ctx.fillRect(left,top,2*scale,scale);
      ctx.fillStyle='#fff';ctx.fillText(String(index+1),left+scale,top+scale/2);
    }
    const marked=await png(guide);
    if(marked.size<=16*1024*1024)refs.push({name:'编号选区参考',referenceKind:'refine-selection',png:await generationImageURL(marked,'编号选区参考')});
  }
  for(const ref of run.refineRefs||[]){
    refs.push({name:`参考图${ref.number} · ${ref.name}`,referenceKind:'refine-user-style',png:await generationImageURL(ref.blob,ref.name||'精修参考图')});
  }
  return refs;
}
async function generationInput(before,area){
  const input=await inputImage(before,area),preview=await generationImageURL(input,'主图');
  const digest=await crypto.subtle.digest('SHA-256',await before.arrayBuffer());
  const baseHash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
  return {input,preview,baseHash};
}
async function submit(owner,run,requested=run.cells){
  if(owner.deletedAt||!await isProjectActive(owner.id))throw Error('项目已删除，不能提交生成任务');
  if(putting.has(run))return;
  putting.add(run);
  const eligible=cell=>cell&&!cell.result&&(!cell.bridge||terminal.has(cell.state));
  const cells=(run.sequential?[nextCandidate(run)]:requested).filter(eligible);
  let sharedInput,sharedReferences,submitting=cells[0];
  try{
    await connect();
    for(const cell of cells){
      if(owner.deletedAt)return;
      submitting=cell;
      const before=cell.main?.preview||run.before;
      const {input,preview,baseHash}=run.refine?(sharedInput??=await generationInput(before,run.area)):await generationInput(before,run.area);
      const references=run.refine?(sharedReferences??=await refineReferences(run,input)):await Promise.all((cell.references||(cell.reference?[cell.reference]:[])).map(async ref=>({name:ref.number?`参考图${ref.number} · ${ref.name}`:ref.name,focus:ref.focus||'',png:await generationImageURL(ref.blob,ref.name||'参考图')})));
      const prior=run.sequential&&run.cells.find(item=>item.task===cell.task&&item.variation===cell.variation-1)?.result;
      if(prior&&prior.size<=16*1024*1024)references.push({name:'同任务上一张候选',referenceKind:'variant-contrast',png:await generationImageURL(prior,'同任务上一张候选')});
      const lassoNote=run.refine&&run.settings.editRegions?.some(region=>region.points)?'\n带编号的套索蓝线是实际修补边界，对应矩形坐标只用于定位。只修改轮廓内要修的像素，避免让文字或控件跨出轮廓。':'';
      const numberedRefs=run.refine?[]:references.flatMap((ref,index)=>/^参考图\d+ · /.test(ref.name)?[`第 ${index+2} 张输入图片对应「${ref.name}」`]:[]);
      const repairRefs=references.flatMap((ref,index)=>ref.referenceKind==='refine-user-style'?[`第 ${index+2} 张输入图片对应「${ref.name}」`]:[]);
      const referenceNote=numberedRefs.length?'\n界面参考图编号与附件顺序的对应关系：'+numberedRefs.join('；')+'。':'';
      const repairNote=repairRefs.length?'\n精修参考：'+repairRefs.join('；')+'。按用户指定用途参考这些图片的局部颜色、纹理和造型，保留当前画布布局和非目标内容。':'';
      const batchNote=run.refine&&run.cells.length>1?`\n这是本轮第 ${cell.variant} 张方案，独立完成同一精修要求，保留指定位置、大小、配色和文案。`:'';
      const prompt=(cell.prompt??run.settings.prompt)+(run.refine?lassoNote+repairNote+batchNote:referenceNote+'\n变体 '+(cell.variation||cell.variant)+(cell.variation>1?'。'+distinctVariant:'。'));
      const response=await api('jobs',{clientJobId:cell.id,projectId:owner.id,baseHash,preview,scope:'concept',designMode:cell.main?.engineOrigin?.elementSheet?'asset-sheet':run.refine?'composition-refine':'scoped-edit',sheetCells:cell.main?.engineOrigin?.elementSheet?.cells.map(({name,x,y,w,h})=>({name,x,y,w,h})),followup:run.refineRound>1,style:cell.name.slice(0,180),editScope:run.settings.scope,styleStrength:run.settings.strength,focusMode:run.area?'region':'full',gameTitle:run.settings.title,prompt,editRegions:localRegions(run.settings.editRegions,run.area),protectRegions:localRegions(run.settings.protectRegions,run.area),targets:[],references});
      const job=await response.json();cell.bridge=job.id;cell.state=job.state;cell.error='';cell.checked=now();
      await persist(owner);refreshRuns(owner);
    }
  }catch(error){
    if((run.sequential||run.refine)&&submitting&&!submitting.result){
      submitting.state='failed';submitting.error=error.message;submitting.checked=now();
      await persist(owner);refreshRuns(owner);
    }
    throw error;
  }finally{putting.delete(run)}
}
function runActions(owner,run,cells=run.cells){
  const actions=node('div','','button-row run-actions');
  if(localModelOnly||run.sample||run.inputOnly)return actions;
  const next=nextCandidate(run);
  const retry=run.sequential?next&&(run.paused||terminal.has(next.state)):cells.some(c=>!c.result&&(!c.bridge||terminal.has(c.state)));
  if(retry)actions.append(button('提交／重试',async()=>{run.paused=false;await submit(owner,run,cells)}));
  if(cells.some(c=>c.bridge&&!terminal.has(c.state)))actions.append(button('取消',async()=>{
    if(run.sequential){run.paused=true;await persist(owner)}
    for(const cell of cells.filter(c=>c.bridge&&!terminal.has(c.state))){const result=await(await api(`jobs/${cell.bridge}/cancel`,{})).json();cell.state=result.state;cell.checked=now()}
    await persist(owner);refreshRuns(owner);
  }));
  return actions;
}
const previousRefineAspectError='模型返回的比例与输入不符，未合入结果。可重试，局部精修也可重新框选。';
const checkedRefineFits=new WeakSet();
const maxRefineAspectDrift=.06;
function canRecoverRefine(run,cell){
  return run.refine&&cell.state==='failed'&&cell.error===previousRefineAspectError&&!checkedRefineFits.has(cell);
}
async function pollGeneration(owner){
  if(owner.deletedAt||!await isProjectActive(owner.id))return;
  const active=owner.runs.filter(r=>r.engine).flatMap(run=>run.cells.filter(c=>c.bridge&&!c.result&&(!terminal.has(c.state)||c.state==='completed'||canRecoverRefine(run,c))).map(cell=>[run,cell]));
  let changed=false;
  for(const [run,cell] of active){
    try{
      if(canRecoverRefine(run,cell))checkedRefineFits.add(cell);
      const job=await(await api(`jobs/${cell.bridge}`)).json();
      if(cell.bridge!==job.id||cell.state==='cancelled')continue;
      if(cell.syncError){delete cell.syncError;changed=true}
      const message=job.events?.at(-1)?.message;
      if(cell.state!==job.state||cell.error!==job.error||cell.message!==message)changed=true;
      cell.state=job.state;cell.error=job.error;cell.message=message;cell.checked=now();
      if(job.outputs?.some(o=>o.targetId==='concept')){
        const raw=await(await api(`jobs/${cell.bridge}/images/concept.png`)).blob();
        const original=(await decoded(cell.main?.preview||run.before)).image,returned=await bitmap(raw);
        if(cell.bridge!==job.id||cell.state==='cancelled')continue;
        const {w,h}=run.area||{w:original.width,h:original.height};
        const ratio=(returned.width/returned.height)/(w/h);
        const ratioDrift=Math.max(ratio,1/ratio)-1;
        if(run.refine&&ratioDrift>maxRefineAspectDrift){
          cell.state='failed';
          cell.error=`模型返回的比例与输入不符（输入 ${w} × ${h}，返回 ${returned.width} × ${returned.height}），未合入。可重试或缩小圈选范围。`;
          changed=true;
          continue;
        }
        const result=await png(mergeGenerated(original,returned,run.area,run.settings.editRegions,run.settings.protectRegions,run.refine));
        if(cell.bridge!==job.id||cell.state==='cancelled')continue;
        cell.result=result;
        cell.width=original.width;cell.height=original.height;
        cell.state='completed';
        changed=true;
      }
    }catch(e){
      const error='状态同步失败，正在重试 · '+e.message;
      if(cell.syncError!==error){cell.syncError=error;changed=true}
    }
  }
  if(changed){
    refreshRuns(owner);
    try{await persist(owner)}catch(e){say('结果尚未保存，请先下载成图。'+e.message)}
  }
  for(const run of owner.runs){
    if(!run.engine||!run.sequential||run.paused||nextCandidate(run)?.state!=='draft')continue;
    try{await submit(owner,run)}catch(e){say(e.message)}
  }
}
await enginePage($('engines'),project,engineActions);
setInterval(async()=>{
  if(pollBusy)return;
  pollBusy=true;
  try{for(const owner of projects)if(owner.runs.some(r=>r.engine&&r.cells.some(c=>!c.result)))await pollGeneration(owner)}
  finally{pollBusy=false}
},1700);
