const fs=require('node:fs');
const path=require('node:path');
const net=require('node:net');
const {spawn,spawnSync}=require('node:child_process');
const {parseArgs}=require('node:util');
const {setTimeout:sleep}=require('node:timers/promises');
const {identity,inventory}=require('./plugins.cjs');
const {buildWorkbench}=require('./build-workbench.cjs');

async function doctor(){
  const {CodexRPC}=require('./workbench/codex-rpc.cjs');
  const report={node:process.version,plugins:inventory()};
  let rpc;
  try{
    rpc=new CodexRPC();
    const {loggedIn,requiresOpenaiAuth,imageGeneration,defaultModel}=await rpc.initialize();
    report.codex={available:true,loggedIn,requiresOpenaiAuth,imageGeneration,defaultModel};
  }catch(error){report.codex={available:false,error:error.message}}
  finally{rpc?.close()}
  return report;
}
const base=port=>'http://127.0.0.1:'+port;
async function sameService(port,instance){
  try{
    const res=await fetch(base(port)+'/api/health',{redirect:'error',signal:AbortSignal.timeout(800)});
    if(!res.ok||!res.headers.get('content-type')?.includes('application/json'))return false;
    const data=await res.json();
    return data.app==='engine-skin-workbench'&&data.instance===instance&&data.port===port;
  }catch{return false}
}
function free(port){
  return new Promise((resolve,reject)=>{
    const probe=net.createServer();
    probe.once('error',e=>['EADDRINUSE','EACCES'].includes(e.code)?resolve(false):reject(e));
    probe.listen(port,'127.0.0.1',()=>probe.close(()=>resolve(true)));
  });
}
async function launch(directory,show,override){
  const config=JSON.parse(fs.readFileSync(path.join(directory,'workbench.json'),'utf8'));
  if(config.app!=='engine-skin-workbench')throw Error('请指定已经搭建的工作台目录');
  const instance=identity(directory),runtime=path.join(directory,'.runtime');
  fs.mkdirSync(runtime,{recursive:true});
  const last=path.join(runtime,'port');
  const prior=fs.existsSync(last)?Number(fs.readFileSync(last,'utf8')):null;
  const first=override??config.port;
  const ports=new Set([...(override==null&&prior?[prior]:[]),...Array.from({length:24},(_,i)=>first+i)]);
  for(const port of ports){
    if(!Number.isInteger(port)||port<1024||port>65535)continue;
    const reused=!await free(port);
    let child;
    if(reused){
      if(!await sameService(port,instance))continue;
    }else{
      const log=path.join(runtime,'launch.log'),fd=fs.openSync(log,'a');
      try{
        child=spawn(process.execPath,[path.join(directory,'start.cjs'),'--port',String(port)],
          {cwd:directory,windowsHide:true,detached:true,stdio:['ignore',fd,fd]});
      }finally{fs.closeSync(fd)}
      let ready=false;
      for(let i=0;i<60;i++){
        if(await sameService(port,instance)){ready=true;break}
        if(child.exitCode!==null)break;
        await sleep(100);
      }
      if(!ready){
        if(child.exitCode===null)child.kill();
        throw Error('服务启动失败，查看 '+log);
      }
      child.unref();
    }
    fs.writeFileSync(last,String(port));
    const url=base(port)+'/#engines';
    if(show){
      const opener=process.platform==='win32'?'explorer.exe':process.platform==='darwin'?'open':'xdg-open';
      const tab=spawn(opener,[url],{windowsHide:true,detached:true,stdio:'ignore'});
      tab.on('error',()=>console.error('请在浏览器中打开 '+url));
      tab.unref();
    }
    return {url,port,reused,pid:child?.pid,health:base(port)+'/api/health'};
  }
  throw Error('没有可用端口，请通过 --port 指定其他起始端口');
}
async function main(){
  if(+process.versions.node.split('.')[0]<22)throw Error('需要 Node.js 22 或更高版本');
  const [command='setup',...args]=process.argv.slice(2);
  const {values:v}=parseArgs({args,options:Object.fromEntries(['project-dir','out-dir','port','open'].map(k=>[k,{type:'string'}]))});
  if(!['setup','build','doctor','open'].includes(command))throw Error('命令为 setup、build、open 或 doctor');
  if(v.open&&!['yes','no'].includes(v.open))throw Error('--open 仅支持 yes 或 no');
  const port=v.port===undefined?undefined:Number(v.port);
  if(port!==undefined&&(!Number.isInteger(port)||port<1024||port>65535))throw Error('端口应为 1024–65535');
  if(command==='doctor')return doctor();
  const here=fs.existsSync(path.join(__dirname,'workbench.json'));
  const project=path.resolve(v['project-dir']||(here?__dirname:'engine-skin-workbench'));
  const output=path.resolve(v['out-dir']||project);
  if(command==='open')return launch(output,v.open!=='no',port);
  let saved;
  const config=path.join(output,'workbench.json');
  if(fs.existsSync(config)){
    const c=JSON.parse(fs.readFileSync(config,'utf8'));
    if(c.app==='engine-skin-workbench')saved=c.port;
  }
  const built=buildWorkbench({project,output,port:saved??port});
  if(command==='build')return built;
  const active=await launch(output,v.open!=='no',port);
  return {...built,...active,diagnostics:await doctor()};
}
main().then(result=>console.log(JSON.stringify(result,null,2))).catch(e=>{console.error(e.message);process.exitCode=1});
