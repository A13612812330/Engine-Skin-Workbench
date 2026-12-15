const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net');
const {spawn,spawnSync}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const {buildWorkbench}=require('../scripts/build-workbench.cjs');
const root=path.resolve(__dirname,'..'),mock=path.join(__dirname,'fixtures/codex-mock.js');
const grouping=()=>import('data:text/javascript;base64,'+fs.readFileSync(path.join(root,'scripts/workbench/public/asset-tools.js')).toString('base64'));
test('folding preserves matching members and keeps every edited asset visible',async()=>{
 const {foldAssets}=await grouping(),rows=Array.from({length:40},(_,i)=>({key:'coin-'+i}));
 for(const row of rows)row.duplicates=rows;
 const edits=new Map([[rows[0].key,new Blob(['new'])]]);
 const folded=foldAssets(rows,edits,true);assert.equal(folded.length,2);assert.equal(folded[0].row,rows[0]);assert.equal(folded[1].members.length,39);
 assert.equal(foldAssets(rows.slice(38),edits,true)[0].row,rows[38]);
 assert.equal(foldAssets(rows,edits,true,new Set([rows[0].key])).length,40);
 assert.equal(foldAssets(rows,edits,false).length,40);
});
test('generation verifies candidates, splits collisions and respects different current edits',async()=>{
 const {verifyAssetGroups}=await grouping(),rows=['a','b','c','d'].map(key=>({key,format:'png'}));
 const originals=new Map([['a',new Blob(['same'])],['b',new Blob(['same'])],['c',new Blob(['collision'])],['d',new Blob(['same'])]]);
 const changes=new Map([['d',new Blob(['edited'])]]),options={changes,skip:false,readOriginal:r=>originals.get(r.key),hash:b=>b.text()};
 assert.deepEqual((await verifyAssetGroups(rows,options)).map(g=>g.targets),[['a','b'],['c'],['d']]);
 assert.deepEqual((await verifyAssetGroups(rows,{...options,skip:true})).map(g=>g.targets),[['a','b'],['c']]);
 await assert.rejects(verifyAssetGroups(rows,{...options,readOriginal:()=>{throw Error('offline')}}),/offline/);
});
const scratch=()=>fs.mkdtempSync(path.join(os.tmpdir(),'engine-skin-test-'));
const remove=dir=>{const absolute=path.resolve(dir);assert.equal(path.dirname(absolute),path.resolve(os.tmpdir()));assert(path.basename(absolute).startsWith('engine-skin-test-'));fs.rmSync(absolute,{recursive:true,force:true})};
const freePort=()=>new Promise(resolve=>{const server=net.createServer();server.listen(0,'127.0.0.1',()=>{const port=server.address().port;server.close(()=>resolve(port))})});
async function ready(url){for(let n=0;n<100;n++){try{const r=await fetch(url+'/api/health');if(r.ok)return await r.json()}catch{}await delay(50)}throw Error('Server did not become ready')}
test('fresh deploy is complete and rebuild preserves changed user files',()=>{
 const dir=scratch();try{
  const built=buildWorkbench({project:dir,port:4407});assert(built.created>50);assert.equal(built.plugins.length,9);
  assert(fs.existsSync(path.join(dir,'workbench/python-runtime.cjs')));assert(fs.existsSync(path.join(dir,'setup-deps.cjs')));
  assert.equal(buildWorkbench({project:dir,port:4407}).created,0);
  const file=path.join(dir,'workbench/public/engines.js'),changed=fs.readFileSync(file,'utf8')+'\n// user change\n';fs.writeFileSync(file,changed);
  assert.throws(()=>buildWorkbench({project:dir,port:4407}),/已保留不同/);assert.equal(fs.readFileSync(file,'utf8'),changed);
 }finally{remove(dir)}
});
test('generated HTTP service serves all plugins and enforces local API boundaries',async()=>{
 const dir=scratch(),port=await freePort();buildWorkbench({project:dir,port});
 const child=spawn(process.execPath,[path.join(dir,'start.cjs')],{windowsHide:true,stdio:'ignore'}),url='http://127.0.0.1:'+port;
 try{
  assert.equal((await ready(url)).app,'engine-skin-workbench');
  const plugins=await(await fetch(url+'/api/plugins')).json();assert.equal(plugins.length,9);assert(plugins.every(p=>p.ready));
  assert.match(await(await fetch(url+'/')).text(),/Engine Skin Workbench/);
  assert.equal((await fetch(url+'/asset-tools.js')).status,200);
  assert.equal((await fetch(url+'/api/intake/status')).status,403);
  assert.equal((await fetch(url+'/api/codex/connect',{method:'POST',body:'{}'})).status,403);
  assert.equal((await fetch(url+'/unknown')).status,404);
 }finally{const exited=new Promise(resolve=>child.once('exit',resolve));child.kill();await exited;remove(dir)}
});
test('custom provider without OpenAI login is reported accurately',async()=>{
 const previous=process.env.ENGINE_SKIN_CODEX;process.env.ENGINE_SKIN_CODEX=mock;
 const {CodexRPC}=require('../scripts/workbench/codex-rpc.cjs');const rpc=new CodexRPC();
 try{const result=await rpc.initialize();assert.equal(result.loggedIn,false);assert.equal(result.requiresOpenaiAuth,false);assert.equal(result.imageGeneration,true);assert.equal(result.defaultModel,'mock-image')}
 finally{const exited=new Promise(resolve=>rpc.child.once('exit',resolve));rpc.close();await exited;if(previous===undefined)delete process.env.ENGINE_SKIN_CODEX;else process.env.ENGINE_SKIN_CODEX=previous}
});
test('asset sheet uses dedicated transparent generation rules and rejects invalid cell geometry',async()=>{
 const dir=scratch(),port=await freePort();buildWorkbench({project:dir,port});
 const child=spawn(process.execPath,[path.join(dir,'start.cjs')],{windowsHide:true,stdio:'ignore',env:{...process.env,ENGINE_SKIN_CODEX:mock}}),url='http://127.0.0.1:'+port;
 try{
  await ready(url);const hello=await(await fetch(url+'/api/codex/hello',{headers:{Origin:url}})).json();
  const input={clientJobId:'sheet-fixture',projectId:'fixture',baseHash:'a'.repeat(64),scope:'concept',style:'mock sheet',designMode:'asset-sheet',targets:[],references:[],prompt:'统一蓝色',
   preview:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',sheetCells:[{name:'A',x:0,y:0,w:1,h:1}]};
  const send=body=>fetch(url+'/api/codex/jobs',{method:'POST',headers:{Origin:url,'X-PSD-Bridge-Key':hello.key},body:JSON.stringify(body)});
  const bad=await send({...input,sheetCells:[{name:'A',x:0,y:0,w:2,h:1}]});assert.equal(bad.status,400);assert.match((await bad.json()).error,/超出拼板/);
  assert.equal((await send({...input,sheetCells:[...input.sheetCells,...input.sheetCells]})).status,400);
  const good=await send(input);assert.equal(good.status,201);const job=await good.json();
  const request=JSON.parse(fs.readFileSync(path.join(dir,'.runtime/jobs',job.id,'request.json'),'utf8'));
  assert.equal(request.designMode,'asset-sheet');assert.equal(request.sheetCells.length,1);
  const policy=require('../scripts/workbench/psd-generation-policy.js'),prompt=policy.prompt(request,request.targets[0]);
  assert.match(prompt,/transparent_background=true/);assert.match(prompt,/统一蓝色/);assert.doesNotMatch(prompt,/完整小游戏截图|完整的全新游戏界面效果图/);
  assert.match(policy.instructions(request),/元素拼板/);
 }finally{const exited=new Promise(resolve=>child.once('exit',resolve));child.kill();await exited;remove(dir)}
});
test('explicit connection check refreshes cached provider capabilities',async()=>{
 const dir=scratch(),port=await freePort(),modelFile=path.join(dir,'model.txt');buildWorkbench({project:dir,port});fs.writeFileSync(modelFile,'first-model');
 const child=spawn(process.execPath,[path.join(dir,'start.cjs')],{windowsHide:true,stdio:'ignore',env:{...process.env,ENGINE_SKIN_CODEX:mock,ENGINE_SKIN_MOCK_MODEL_FILE:modelFile}}),url='http://127.0.0.1:'+port;
 try{
  await ready(url);const hello=await(await fetch(url+'/api/codex/hello',{headers:{Origin:url}})).json();
  const connect=async(refresh='')=>{const res=await fetch(url+'/api/codex/connect'+refresh,{method:'POST',headers:{Origin:url,'X-PSD-Bridge-Key':hello.key},body:'{}'});assert.equal(res.status,200);return res.json()};
  assert.equal((await connect()).selectedModel,'first-model');fs.writeFileSync(modelFile,'second-model');
  assert.equal((await connect()).selectedModel,'first-model');const fresh=await connect('?refresh=1');assert.equal(fresh.selectedModel,'second-model');assert.equal(fresh.requiresOpenaiAuth,false);assert.equal(fresh.imageGeneration,true);
 }finally{const exited=new Promise(resolve=>child.once('exit',resolve));child.kill();await exited;remove(dir)}
});
test('installer works in a clean CODEX_HOME with adapters and deployment scripts',async()=>{
 const dir=scratch(),home=path.join(dir,'codex-home'),project=path.join(dir,'html');let processId;
 try{
  const installed=spawnSync(process.execPath,[path.join(root,'scripts/install.cjs'),project,'--no-browser'],{windowsHide:true,encoding:'utf8',timeout:30000,env:{...process.env,CODEX_HOME:home,ENGINE_SKIN_CODEX:mock}});
  processId=Number(installed.stdout?.match(/"pid":\s*(\d+)/)?.[1]);
  assert.equal(installed.status,0,installed.stdout+'\n'+installed.stderr);assert(processId);
  const skill=path.join(home,'skills/engine-skin-workbench');
  for(const name of ['SKILL.md','docs/workbench.png','references/adapters.md','scripts/setup-deps.cjs','scripts/workbench/python-runtime.cjs'])assert(fs.existsSync(path.join(skill,name)),name);
  const port=Number(fs.readFileSync(path.join(project,'.runtime/port'),'utf8'));
  assert.equal((await ready('http://127.0.0.1:'+port)).app,'engine-skin-workbench');
  assert.match(installed.stdout,/"requiresOpenaiAuth": false/);
 }finally{if(processId){process.kill(processId);await delay(300)}remove(dir)}
});
