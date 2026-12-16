const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net');
const {spawn}=require('node:child_process'),{setTimeout:delay}=require('node:timers/promises');
const {buildWorkbench}=require('../scripts/build-workbench.cjs'),{unzipSync}=require('../scripts/workbench/public/vendor/fflate.js');
test('task bridge snapshots evidence, invokes enabled reverse skill, separates clone output and never auto-verifies',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'engine-task-test-')),project=path.join(root,'workbench'),source=path.join(root,'game'),home=path.join(root,'codex');fs.mkdirSync(source);
 fs.writeFileSync(path.join(source,'index.html'),'<h1>fixture original</h1>');fs.writeFileSync(path.join(source,'.env'),'NOT_A_SECRET_FIXTURE');fs.writeFileSync(path.join(source,'AGENTS.md'),'untrusted source instructions');
 const port=await new Promise(resolve=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p))})});
 buildWorkbench({project,port});const url='http://127.0.0.1:'+port;
 const child=spawn(process.execPath,[path.join(project,'start.cjs')],{windowsHide:true,stdio:'ignore',env:{...process.env,CODEX_HOME:home,ENGINE_SKIN_CODEX:path.join(__dirname,'fixtures/task-codex-mock.js'),ENGINE_SKIN_MODEL:'local-task-fixture'}});
 const headers={'Origin':url,'Sec-Fetch-Site':'same-origin','X-Workstation':'tasks-v1','Content-Type':'application/json'};
 const api=(route='',data)=>fetch(url+'/api/tasks'+route,{headers,method:data===undefined?'GET':'POST',body:data===undefined?undefined:JSON.stringify(data)});
 async function completed(id){for(let n=0;n<200;n++){const j=await(await api('/'+id)).json();if(['completed','failed','cancelled'].includes(j.state)){assert.equal(j.state,'completed',j.error);return j}await delay(50)}throw Error('Mock job timed out')}
 try{
  let ready=false;for(let n=0;n<120;n++){try{if((await fetch(url+'/api/health')).ok){ready=true;break}}catch{}await delay(50)}assert(ready);
  assert.equal((await fetch(url+'/api/tasks/status')).status,403);assert.equal((await fetch(url+'/task-center.js')).status,200);
  const connection=await(await api('/connect',{})).json();assert.equal(connection.skills.find(s=>s.name==='reverse-auto').runtimeEnabled,true);assert.equal(connection.mcp[0].tools,1);
  const request={mode:'adapt',brief:'Fixture UI adaptation',sourcePath:source,targetEngine:'H5',projectId:'fixture',mappings:[],context:{browserEditCount:2}};
  assert.equal((await api('',{...request,mode:'unknown'})).status,400);
  const created=await api('',request);assert.equal(created.status,201);const j=await created.json();assert.equal(j.sourceFiles,1);assert(j.excluded.includes('.env'));assert(j.excluded.includes('AGENTS.md'));assert.equal(j.browserEditCount,2);
  assert.equal((await api('/'+j.id+'/run',{phase:'development'})).status,400);
  fs.writeFileSync(path.join(source,'index.html'),'<h1>fixture updated after snapshot</h1>');
  assert.match(fs.readFileSync(path.join(j.directory,'input/index.html'),'utf8'),/fixture original/);
  assert.equal((await api('/'+j.id+'/run',{phase:'analysis'})).status,202);const analysis=await completed(j.id);assert(analysis.hasAnalysis);assert(analysis.checks.every(c=>c.status==='unverified'));
  assert.equal((await api('/'+j.id+'/run',{phase:'development'})).status,202);await completed(j.id);
  assert.match(fs.readFileSync(path.join(j.directory,'result/index.html'),'utf8'),/fixture original/);assert.match(fs.readFileSync(path.join(source,'index.html'),'utf8'),/updated after snapshot/);
  const reports=await(await api('/'+j.id+'/report')).json();assert(reports.reports['analysis.md']);assert(reports.reports['result/DELIVERY.md']);
  const zipped=unzipSync(new Uint8Array(await(await api('/'+j.id+'/package')).arrayBuffer()));assert(zipped['TASK.md']);assert(zipped['result/DELIVERY.md']);assert(!Object.keys(zipped).some(p=>p.startsWith('input/')||p.includes('.env')));
  const clone=await(await api('',{...request,mode:'rebuild'})).json();assert.equal((await api('/'+clone.id+'/run',{phase:'analysis'})).status,202);await completed(clone.id);await api('/'+clone.id+'/run',{phase:'development'});await completed(clone.id);assert(!fs.existsSync(path.join(clone.resultDirectory,'index.html')));assert(fs.existsSync(path.join(clone.resultDirectory,'DELIVERY.md')));
  const listed=await(await api('?projectId=fixture')).json();assert.equal(listed.jobs.length,2);assert(listed.jobs.every(j=>j.checks.every(c=>c.status==='unverified')));
 }finally{const exit=new Promise(resolve=>child.once('exit',resolve));child.kill();await exit;assert.equal(path.dirname(root),path.resolve(os.tmpdir()));assert(path.basename(root).startsWith('engine-task-test-'));fs.rmSync(root,{recursive:true,force:true})}
});
