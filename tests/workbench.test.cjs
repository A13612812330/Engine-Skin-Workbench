const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net');
const {spawn,spawnSync}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const {buildWorkbench}=require('../scripts/build-workbench.cjs');
const root=path.resolve(__dirname,'..'),mock=path.join(__dirname,'fixtures/codex-mock.js');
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
