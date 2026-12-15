'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process'),{parseArgs}=require('node:util');
const {pythonLaunch}=require('./workbench/python-runtime.cjs');
const {values}=parseArgs({options:{'project-dir':{type:'string'},python:{type:'string'},check:{type:'boolean',default:false}}});
function run(command,args,input){
  const result=spawnSync(command,args,{windowsHide:true,stdio:input===undefined?'inherit':['pipe','pipe','pipe'],input,encoding:'utf8'});
  if(result.error)throw result.error;
  if(result.status!==0)throw Error('Python 命令失败，退出码 '+result.status);
  return result.stdout;
}
try{
  const project=path.resolve(values['project-dir']||path.join(process.cwd(),'workspace'));
  const runtime=path.join(project,'.runtime');
  if(values.python)process.env.ENGINE_SKIN_PYTHON=values.python;
  const base=pythonLaunch(runtime);
  const worker=path.join(__dirname,'workbench','intake-worker.py');
  if(values.check){
    const output=run(base.command,[...base.args,worker],JSON.stringify({action:'status'}));
    const report=JSON.parse(output.trim().split(/\r?\n/).at(-1));
    console.log(JSON.stringify(report,null,2));
    if(!report.ok||Object.values(report.result).some(value=>value===false))process.exitCode=1;
  }else{
    const env=path.join(runtime,'python');
    if(!fs.existsSync(env)){fs.mkdirSync(runtime,{recursive:true});run(base.command,[...base.args,'-m','venv',env])}
    const executable=path.join(env,process.platform==='win32'?'Scripts/python.exe':'bin/python');
    run(executable,['-m','pip','install','-r',path.join(__dirname,'workbench','requirements-intake.txt')]);
    console.log('解析依赖已安装到 '+env+'。重启工作台后生效。');
  }
}catch(error){console.error(error.message);process.exitCode=1}
