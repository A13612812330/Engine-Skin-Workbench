// Real local parser + isolated browser. Synthetic game data; no external game or model calls.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process'),{setTimeout:delay}=require('node:timers/promises');
const {buildWorkbench}=require('../scripts/build-workbench.cjs');
const root=path.resolve(__dirname,'..'),project=path.join(root,'.qa','discovery-'+Date.now()),fixture=path.join(project,'fixture'),port=4428,url='http://127.0.0.1:'+port+'/';
buildWorkbench({project,port});
const write=(rel,data)=>{const dest=path.join(fixture,rel);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,typeof data==='string'||Buffer.isBuffer(data)?data:JSON.stringify(data))};
const uuid='aa000000-0000-0000-0000-000000000000';
write('assets/resources/config.json',{name:'resources',importBase:'import',nativeBase:'native',uuids:[uuid],paths:{0:['conf/ld_level_conf',0]},types:['cc.JsonAsset'],versions:{import:[]},packs:{},extensionMap:{},redirect:[]});
write('assets/resources/import/aa/'+uuid+'.json',[1,0,0,[['cc.JsonAsset',['_name','json'],1]],[[0,0,1,3]],[[0,'ld_level_conf',{'1':{level:1,round:1,enemy:'first'},'2':{level:2,round:1,enemy:'second'}}]],0,0,[],[],[]]);
write('tile.png',Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAFklEQVR4nGP8z8DwnwEPYMInOXwUAAASWwIOH0pJXQAAAABJRU5ErkJggg==','base64'));
const server=spawn(process.execPath,[path.join(project,'start.cjs')],{windowsHide:true,stdio:'ignore',env:{...process.env,ENGINE_SKIN_PYTHON:process.env.ENGINE_SKIN_PYTHON||'D:/Codex/tools/skill-runtime/Scripts/python.exe'}});
(async()=>{
 for(let n=0;n<100;n++){try{if((await fetch(url+'api/health')).ok)break}catch{}await delay(50)}
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const p=await browser.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(25000);
  await p.route('**/api/codex/jobs',()=>{throw Error('Image generation is not part of discovery verification')});
  await p.goto(url+'#engines');await p.locator('#eng-intake-open').click();await p.locator('#eng-intake-path').fill(fixture);await p.locator('#eng-intake-start').click();
  await p.getByText('深度解析：1 个分包 · 1 张配置表 · 1 张关卡候选表',{exact:true}).waitFor();
  await p.getByText('ld_level_conf · 2 条 · 2 个关卡编号（配置）',{exact:true}).click();
  await p.getByRole('button',{name:'查看配置数据',exact:true}).click();await p.getByLabel('ld_level_conf 关卡筛选').selectOption('2');
  const text=await p.locator('#eng-intake-report details').last().locator('pre').innerText();assert.match(text,/second/);assert.doesNotMatch(text,/first/);
  const downloaded=p.waitForEvent('download');await p.getByRole('button',{name:'下载配置 JSON',exact:true}).click();
  const table=JSON.parse(fs.readFileSync(await(await downloaded).path(),'utf8'));assert.equal(table['1'].enemy,'first');assert.equal(table['2'].level,2);
  await p.locator('#eng-intake-load').click();await p.locator('#eng-intake-report-open').waitFor();await p.reload();await p.locator('#eng-intake-report-open').click();
  await p.getByText('深度解析：1 个分包 · 1 张配置表 · 1 张关卡候选表',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);await p.screenshot({path:path.join(project,'passed.png')});console.log('PASS real parser report, per-level filtering, full JSON download and report persistence after import/reload');
 }finally{await browser.close()}
})().catch(error=>{console.error(error.stack);process.exitCode=1}).finally(()=>server.kill());
