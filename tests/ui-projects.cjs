// Isolated browser storage and synthetic resources; no paid model calls.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process'),{setTimeout:delay}=require('node:timers/promises');
const {buildWorkbench}=require('../scripts/build-workbench.cjs');
const root=path.resolve(__dirname,'..'),project=path.join(root,'.qa','projects-'+Date.now()),port=4431,url='http://127.0.0.1:'+port+'/';
buildWorkbench({project,port});
const original=path.join(project,'original.txt');fs.writeFileSync(original,'unchanged original');
const server=spawn(process.execPath,[path.join(project,'start.cjs')],{windowsHide:true,stdio:'ignore'});
(async()=>{
 for(let n=0;n<100;n++){try{if((await fetch(url+'api/health')).ok)break}catch{}await delay(50)}
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1600,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);
  let calls=0;await page.route('**/api/codex/jobs',route=>{calls++;return route.abort()});
  await page.goto(url+'#engines');await page.locator('#eng-manage-projects').waitFor();
  await page.evaluate(async()=>{
   const s=await import('/storage.js');const items=await s.loadAll();for(const p of items){await s.trashProject(p.id);await s.purgeProject(p.id)}
   for(const [id,name] of [['qa-a','项目甲'],['qa-ab','项目乙']]){
    await s.save({id,name,workstation:true,workspaceKind:'empty',runs:[],updated:Date.now()});
    for(const key of [id,id+':demo:v1',id+':demo:v2'])await s.storeWorkspace(key,{files:new Map([['tile.png',new Blob(['original'])]])},new Map([['tile.png',new Blob(['replacement'])]]),{paths:['tile.png']});
   }
   localStorage.setItem('workstation-active','qa-a');
  });
  await page.reload();await page.locator('#eng-manage-projects').click();
  const row=id=>page.locator('#eng-manager-list article[data-project-id="'+id+'"]');
  await row('qa-ab').getByRole('textbox').fill('项目乙改名');await row('qa-ab').getByRole('button',{name:'保存名称'}).click();await row('qa-ab').getByText('项目乙改名',{exact:true}).waitFor();
  await page.locator('#eng-manager-query').fill('甲');assert.equal(await page.locator('#eng-manager-list article').count(),1);await page.locator('#eng-manager-query').fill('');
  await row('qa-a').getByRole('button',{name:'移入回收站'}).click();await page.waitForFunction(()=>document.querySelector('#eng-projects')?.value==='qa-ab');
  await page.locator('#eng-manage-projects').click();await page.locator('#eng-manager-trash').check();await row('qa-a').waitFor();
  await row('qa-a').getByRole('button',{name:'恢复',exact:true}).click();await row('qa-a').waitFor({state:'detached'});
  assert.equal(await page.evaluate(async()=>{const s=await import('/storage.js');return (await s.readWorkspace('qa-a')).changes.get('tile.png').text()}),'replacement');
  await page.locator('#eng-manager-trash').uncheck();await row('qa-a').getByRole('button',{name:'移入回收站'}).click();await row('qa-a').waitFor({state:'detached'});
  await page.locator('#eng-manager-trash').check();await row('qa-a').getByRole('button',{name:'彻底删除',exact:true}).click();
  await page.locator('#eng-manager-confirm-name').fill('不匹配');await page.locator('#eng-manager-purge').click();await page.getByText('项目名称不一致，请输入完整名称。',{exact:true}).waitFor();
  await page.locator('#eng-manager-confirm-name').fill('项目甲');await page.locator('#eng-manager-purge').click();await row('qa-a').waitFor({state:'detached'});
  const result=await page.evaluate(async()=>{
   const s=await import('/storage.js');await s.save({id:'qa-a',name:'stale',workstation:true,runs:[]});let rejected=false;
   try{await s.storeWorkspace('qa-a',{files:new Map()},new Map())}catch{rejected=true}
   return {purged:await s.wasPurged('qa-a'),rejected,all:await s.loadAll(),empty:!(await s.readWorkspace('qa-a'))&&!(await s.readWorkspace('qa-a:demo:v1'))&&!(await s.readWorkspace('qa-a:demo:v2')),other:await(await s.readWorkspace('qa-ab')).changes.get('tile.png').text()};
  });assert(result.purged&&result.rejected&&result.empty);assert.equal(result.other,'replacement');assert(!result.all.some(p=>p.id==='qa-a'));
  await page.locator('#eng-manager-trash').uncheck();await row('qa-ab').getByRole('button',{name:'移入回收站'}).click();await page.waitForFunction(()=>document.querySelector('#eng-projects')?.selectedOptions[0]?.textContent==='新项目');
  await page.reload();assert.equal(await page.locator('#eng-projects option').count(),1);await page.locator('#eng-guide-open').click();await page.getByRole('heading',{name:'工作台使用说明'}).waitFor();await page.locator('#eng-guide-close').click();
  // An active generation must block deletion; unsubmitted drafts restore paused.
  await page.evaluate(async()=>{const s=await import('/storage.js');await s.save({id:'qa-busy',name:'运行中',workstation:true,workspaceKind:'empty',updated:Date.now(),runs:[{engine:true,sequential:true,cells:[{bridge:'qa-job',state:'running'}]}]})});
  await page.reload();await page.locator('#eng-manage-projects').click();await row('qa-busy').getByRole('button',{name:'移入回收站'}).click();await page.getByText('项目还有生成任务，请先在生成队列中取消或等待完成，再删除。',{exact:true}).waitFor();assert(await row('qa-busy').isVisible());
  await page.screenshot({path:path.join(project,'project-manager.png'),fullPage:true});assert.deepEqual(errors,[]);assert.equal(calls,0);assert.equal(fs.readFileSync(original,'utf8'),'unchanged original');
  console.log('PASS project rename/search/trash/restore/purge, exact cache cleanup, stale write guard, last project, active-job guard and usage guide. '+project);
 }finally{await browser.close()}
})().catch(error=>{console.error(error.stack);process.exitCode=1}).finally(()=>server.kill());
