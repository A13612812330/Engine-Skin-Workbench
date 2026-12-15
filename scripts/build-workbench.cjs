const fs=require('node:fs');
const path=require('node:path');
const {plugins,skills,pluginFiles,skillFile}=require('./plugins.cjs');
const bundled=[
  'workflow.cjs','workstation.cjs','build-workbench.cjs','plugins.cjs','start.cjs','setup-deps.cjs',
  ...new Set([...pluginFiles,'server.cjs','play.cjs','public/play.js','public/index.html','public/studio.css','public/storage.js',
    'public/engine-demo.js','public/engines.css'].map(f=>'workbench/'+f)),
];
function buildWorkbench({project,output,port=4307}){
  const directory=path.resolve(output||project);
  if(!Number.isInteger(port)||port<1024||port>65535)throw Error('端口应为 1024–65535');
  const entries=new Map();
  const read=f=>fs.readFileSync(path.join(__dirname,f));
  for(const name of bundled)entries.set(name,read(name));
  const installed=!fs.existsSync(path.join(__dirname,'workbench.json'));
  for(const skill of skills)entries.set(skillFile(skill),read(installed?'../assets/skills/'+skill+'.md':skillFile(skill)));
  const manifest=path.relative(directory,path.join(project,'mini-game-ui.workflow.json'));
  entries.set('workbench.json',Buffer.from(JSON.stringify({app:'engine-skin-workbench',port,manifest,skills,plugins},null,2)+'\n'));
  entries.set('启动工作台.cmd',Buffer.from([
    '@echo off','setlocal','cd /d "%~dp0"','where node >nul 2>&1 || (echo Node.js 22+ required & pause & exit /b 1)',
    'node workstation.cjs open --open yes','if errorlevel 1 pause',''
  ].join('\r\n')));
  // Check all destinations before creating anything. Never traverse a linked child.
  const pending=[];
  for(const [name,bytes] of entries){
    let target=directory;
    for(const part of name.split('/')){
      target=path.join(target,part);
      const stat=fs.lstatSync(target,{throwIfNoEntry:false});
      if(stat&&(stat.isSymbolicLink()||(target!==path.join(directory,name)&&!stat.isDirectory())))
        throw Error('目标包含链接或非目录，已保留 '+target);
    }
    if(!fs.existsSync(target))pending.push([target,bytes]);
    else if(!fs.statSync(target).isFile()||!fs.readFileSync(target).equals(bytes))
      throw Error('已保留不同的文件 '+target+'。请用 --out-dir 指定新目录或直接启动原工作台。');
  }
  for(const [file,bytes] of pending){
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,bytes,{flag:'wx'});
  }
  const launcher=path.join(directory,'start.cjs');
  return {directory,html:path.join(directory,'workbench/public/index.html'),launcher,
    windows:path.join(directory,'启动工作台.cmd'),created:pending.length,
    skills,plugins:plugins.map(p=>p.id),url:'http://127.0.0.1:'+port+'/#engines',launchArgs:[process.execPath,launcher]};
}
module.exports={buildWorkbench,bundled};
