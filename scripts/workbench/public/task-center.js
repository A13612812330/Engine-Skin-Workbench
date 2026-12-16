const el=(tag,text='')=>{const node=document.createElement(tag);node.textContent=text;return node};
export const taskPanel=`<section class="task-strip" aria-label="任务类型"><label>当前任务 <select id="eng-task-mode" aria-label="当前任务类型"><option value="skin">简单换皮</option><option value="adapt">微调换皮</option><option value="rebuild">复刻</option></select></label><span id="eng-task-summary">保持原尺寸与玩法，替换 UI、弹窗和美术样式</span><button id="eng-task-open">任务与逆向技能</button></section>
<dialog id="eng-task-center" class="asset-dialog" aria-labelledby="eng-task-title"><header><b id="eng-task-title">任务与逆向技能</b><button id="eng-task-close">关闭</button></header>
<div id="eng-task-cards" class="task-cards"></div><ol id="eng-task-steps" class="task-steps"></ol>
<div class="task-fields"><label>目标引擎<input id="eng-task-engine" placeholder="沿用来源 / H5 / Cocos / Unity / Godot"></label><label>来源目录<input id="eng-task-source" placeholder="已解析项目可留空沿用来源；也可填完整本机目录"></label></div>
<p id="eng-task-source-note"></p><label class="task-label">本次目标<textarea id="eng-task-brief" rows="4" placeholder="题材与风格、需要更换的页面、希望保留或调整的玩法…"></textarea></label>
<details><summary>资源与数值映射（JSON，可选）</summary><p>资源用 oldPath / newPath / oldSize / newSize；数值用 sourceFile / jsonPath / original / unit / multiply / add / target / evidence。原值 × multiply + add。未知项留空。</p><textarea id="eng-task-mappings" rows="6" aria-label="资源与数值映射">[]</textarea><button id="eng-task-map-template">插入映射模板</button></details>
<div class="task-actions"><button id="eng-task-connect">检测逆向技能连接</button><button id="eng-task-prepare" class="sv-primary">准备任务副本</button></div><p id="eng-task-status" role="status"></p>
<details><summary>本机技能与工具</summary><div id="eng-task-skills"></div></details>
<label class="task-label">当前项目的任务<select id="eng-task-jobs" aria-label="选择任务"><option value="">尚无任务</option></select></label><div id="eng-task-job"></div>
<div class="task-actions"><button id="eng-task-analyze" disabled>运行只读逆向分析</button><button id="eng-task-develop" disabled>执行副本开发</button><button id="eng-task-stop" disabled>停止任务</button><button id="eng-task-download" disabled>下载任务与结果</button><button id="eng-task-report" disabled>查看报告</button></div>
<p>准备副本不调用模型。分析与开发使用本机 Codex 的模型额度；不会由此入口提交生图。副本开发仅写任务 result 目录，验收需按报告逐项核对。</p><pre id="eng-task-output" tabindex="0"></pre></dialog>`;
const fallback={skin:{name:'简单换皮',description:'保持原尺寸与玩法，替换 UI、弹窗和美术样式',steps:[]},adapt:{name:'微调换皮',description:'允许修改尺寸、布局与部分玩法，需要同步检查引用和碰撞',steps:[]},rebuild:{name:'复刻',description:'保留核心玩法方向，根据证据与数值映射建立新工程',steps:[]}};
const states={prepared:'副本已准备',starting:'正在连接',running:'执行中',completed:'本阶段已返回',failed:'失败',cancelled:'已停止',interrupted:'服务曾中断'};
export function taskCenter({$,owner,actions,current,context,notify}){
 let modes=fallback,selected=null,disposed=false,timer=null,saving=null,working=false,jobs=[];
 const draft=()=>owner.taskWorkflow||(owner.taskWorkflow={mode:'skin',brief:'',sourcePath:'',targetEngine:'',mappings:'[]',dimensionChanges:[]});
 const save=async()=>actions.saveState(owner),schedule=()=>{clearTimeout(saving);saving=setTimeout(()=>save().catch(e=>notify(e.message,true)),300)};
 const mode=()=>Object.hasOwn(modes,draft().mode)?draft().mode:'skin';
 const api=async(route='',body)=>{
  const response=await fetch('/api/tasks'+route,{method:body===undefined?'GET':'POST',headers:{'X-Workstation':'tasks-v1',...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
  if(!response.ok){const error=await response.json().catch(()=>({}));throw Error(error.error||'任务服务请求失败')}return response;
 };
 const status=text=>$('task-status').textContent=text;
 const wrap=fn=>async()=>{if(working)return;working=true;try{await fn()}catch(e){if(current())status(e.message)}finally{working=false;if(current())buttons()}};
 const activeJob=()=>selected&&['starting','running'].includes(selected.state);
 function buttons(){for(const name of ['analyze','develop','download','report'])$('task-'+name).disabled=!selected||working||!!activeJob();$('task-analyze').disabled||=!selected?.sourceFiles;$('task-develop').disabled||=!selected?.hasAnalysis;$('task-stop').disabled=!activeJob()||working;$('task-prepare').disabled=working;$('task-connect').disabled=working}
 function renderMode(){
  const value=mode();$('task-mode').value=value;$('task-summary').textContent=modes[value].description+(draft().dimensionChanges?.length?' · '+draft().dimensionChanges.length+' 项尺寸变化待适配':'');
  $('task-cards').replaceChildren();
  for(const [key,m]of Object.entries(modes)){
   const b=el('button');b.setAttribute('aria-pressed',String(value===key));b.append(el('strong',m.name),el('span',m.description));b.onclick=()=>changeMode(key);$('task-cards').append(b);
  }
  $('task-steps').replaceChildren(...modes[value].steps.map(s=>el('li',s)));
  const ctx=context(),count=ctx.db?.changes.size||0;
  $('task-source-note').textContent=(ctx.intake?'已关联本机解析来源，可留空来源目录。':'浏览器内项目没有自动对应的本机完整路径，请填游戏目录；仅图片展示包不足以开发玩法。')+(count?' 当前浏览器有 '+count+' 项修改，任务来源不会自动包含这些修改。需要接续修改时，先重建导出副本，并填写该副本目录。':'');
 }
 async function changeMode(value){draft().mode=value;renderMode();await save()}
 function showCapabilities(data){
  const holder=$('task-skills');holder.replaceChildren();
  for(const skill of data.skills||[]){const state=skill.runtimeEnabled===true?'Codex 已启用':skill.runtimeEnabled===false?'Codex 未启用':skill.installed?'已安装，连接待检测':'未安装';holder.append(el('p',skill.name+' · '+state))}
  if(data.mcp?.length){holder.append(el('b','本次连接的 MCP'));for(const m of data.mcp)holder.append(el('p',m.name+' · '+m.tools+' 个工具 · '+(m.available?'已发现工具':'连接/工具待确认')))}
  if(data.errors?.length)holder.append(el('p',data.errors.join('\n')));
 }
 function renderJob(j){
  selected=j;const holder=$('task-job');holder.replaceChildren();
  if(!j){buttons();return}
  holder.append(el('b',(modes[j.mode]?.name||j.mode)+' · '+(states[j.state]||j.state)+(j.phase?' · '+(j.phase==='analysis'?'分析':'开发'):'')),el('p','来源副本 '+j.sourceFiles+' 个文件；排除 '+j.excluded.length+' 项；输出：'+j.resultDirectory));
  if(j.error)holder.append(el('p',j.error));if(j.events.length)holder.append(el('p',j.events.slice(-3).map(e=>e.message).join('\n')));
  const details=el('details');details.append(el('summary','验收项（尚未由执行完成自动勾选）'));for(const c of j.checks)details.append(el('p',c.name+' · '+(c.status==='verified'?'有验收证据':'待验证')));holder.append(details);buttons();
 }
 async function refreshJobs(){
  const data=await(await api('?projectId='+encodeURIComponent(owner.id))).json();if(disposed||!current())return;
  jobs=data.jobs;$('task-jobs').replaceChildren(...(jobs.length?jobs.map(j=>new Option((modes[j.mode]?.name||j.mode)+' · '+states[j.state]+' · '+new Date(j.createdAt).toLocaleString('zh-CN',{hour12:false}),j.id)): [new Option('尚无任务','')]));
  const id=selected?.id||draft().lastJobId,j=jobs.find(j=>j.id===id)||jobs[0]||null;if(j)$('task-jobs').value=j.id;renderJob(j);
 }
 async function report(){if(!selected)return;const data=await(await api('/'+selected.id+'/report')).json();$('task-output').textContent=Object.entries(data.reports).map(([name,text])=>'── '+name+' ──\n'+text).join('\n\n')||'暂无报告。请先运行分析，或检查任务错误。'}
 $('task-mode').onchange=()=>changeMode($('task-mode').value).catch(e=>notify(e.message,true));
 for(const [field,key]of [['brief','brief'],['source','sourcePath'],['engine','targetEngine'],['mappings','mappings']]){
  $('task-'+field).value=draft()[key]||'';$('task-'+field).oninput=()=>{draft()[key]=$('task-'+field).value;schedule()};
 }
 $('task-map-template').onclick=()=>{
  if($('task-mappings').value.trim()&&!['[]',''].includes($('task-mappings').value.trim()))return status('已有映射，请保留后自行添加记录');
  draft().mappings=JSON.stringify([{kind:'asset',oldPath:'',newPath:'',oldSize:null,newSize:null,reference:'',layout:'pending',collision:'pending',animation:'pending'},{kind:'number',sourceFile:'',jsonPath:'',original:null,unit:'',multiply:1,add:0,target:null,evidence:'待提取'}],null,2);$('task-mappings').value=draft().mappings;schedule();
 };
 $('task-open').onclick=async()=>{
  renderMode();$('task-center').showModal();status('正在核对本机技能…');
  try{const data=await(await api('/status')).json();if(!current())return;modes=data.modes;renderMode();showCapabilities(data);await refreshJobs();status('选择任务类型，填写目标，再准备独立副本。')}
  catch(e){status(e.message)}
 };
 $('task-close').onclick=()=>$('task-center').close();
 $('task-connect').onclick=wrap(async()=>{status('正在检测实际 Codex 技能与 MCP，可能需要几十秒…');const data=await(await api('/connect',{})).json();if(!current())return;showCapabilities(data);status('Codex：'+(data.model||'无模型')+' · '+(!data.loggedIn&&data.requiresOpenaiAuth!==false?'需要登录':'连接已返回')+'。工具发现不等于目标已解析。')});
 $('task-prepare').onclick=wrap(async()=>{
  const d=draft();let mappings;try{mappings=JSON.parse(d.mappings||'[]')}catch{throw Error('映射必须是 JSON 数组')}if(!Array.isArray(mappings))throw Error('映射必须是 JSON 数组');
  const ctx=context();status('正在建立任务副本…');
  const job=await(await api('',{mode:mode(),projectId:owner.id,brief:d.brief,sourcePath:d.sourcePath,targetEngine:d.targetEngine||'沿用来源',intakeId:ctx.intake?.id,mappings:[...mappings,...(d.dimensionChanges||[])],context:{projectName:owner.name,engines:ctx.db?.engines.map(e=>({name:e.name,evidence:e.path}))||[],browserEditCount:ctx.db?.changes.size||0}})).json();
  if(!current())return;selected=job;d.lastJobId=job.id;await save();await refreshJobs();status(job.sourceFiles?'副本已准备，尚未调用模型。可开始只读逆向分析。':'任务草案已准备。请补充来源目录后重新准备副本，再运行分析。');
 });
 $('task-jobs').onchange=()=>{const j=jobs.find(j=>j.id===$('task-jobs').value);renderJob(j);draft().lastJobId=j?.id;$('task-output').textContent='';schedule()};
 for(const [name,phase]of [['analyze','analysis'],['develop','development']])$('task-'+name).onclick=wrap(async()=>{selected=await(await api('/'+selected.id+'/run',{phase})).json();renderJob(selected);status(phase==='analysis'?'已提交只读分析，使用本机 Codex 模型额度。':'已提交副本开发，结果保存在任务 result 目录。')});
 $('task-stop').onclick=wrap(async()=>{await api('/'+selected.id+'/cancel',{});status('已请求停止，已有结果保留。');await refreshJobs()});
 $('task-report').onclick=wrap(report);
 $('task-download').onclick=wrap(async()=>{const response=await api('/'+selected.id+'/package');actions.download(await response.blob(),selected.id+'.zip')});
 timer=setInterval(async()=>{if(disposed||!current()||!$('task-center').open||!activeJob())return;try{const was=selected.state;const job=await(await api('/'+selected.id)).json();if(disposed||!current())return;renderJob(job);if(was!==job.state&&!activeJob()){await refreshJobs();await report()}}catch(e){status(e.message)}},1600);
 renderMode();
 return {mode,refresh:renderMode,hasMetadata:()=>mode()!=='skin'||!!draft().brief||!!draft().targetEngine||!!draft().dimensionChanges?.length||!['','[]'].includes(draft().mappings.trim()),dimensionChange:async(path,before,after)=>{
  const d=draft();d.dimensionChanges||=[];d.dimensionChanges=d.dimensionChanges.filter(r=>r.oldPath!==path);if(before[0]!==after[0]||before[1]!==after[1])d.dimensionChanges.push({kind:'asset',oldPath:path,newPath:path,oldSize:before,newSize:after,reference:'需检查来源引用',layout:'pending',collision:'pending',animation:'pending',status:'needs-adaptation'});await save();
 },clearDimensionChange:async path=>{draft().dimensionChanges=(draft().dimensionChanges||[]).filter(r=>r.oldPath!==path);await save()},dispose(){disposed=true;clearInterval(timer);clearTimeout(saving);if(saving)save().catch(()=>{});if($('task-center').open)$('task-center').close()}};
}
