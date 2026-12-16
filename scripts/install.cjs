const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawnSync}=require('node:child_process');
const {bundled}=require('./build-workbench.cjs');
const {skills}=require('./plugins.cjs');

function install(){
  if(+process.versions.node.split('.')[0]<22)throw Error('Node.js 22+ required');
  const source=path.dirname(__dirname);
  const home=process.env.CODEX_HOME||path.join(os.homedir(),'.codex');
  const target=path.resolve(home,'skills','engine-skin-workbench');
  const root=process.platform==='win32'&&fs.existsSync('D:/Codex/projects')?
    'D:/Codex/projects/engine-skin-workbench-project':path.join(os.homedir(),'engine-skin-workbench-project');
  const project=path.resolve(process.argv.slice(2).find(x=>x!=='--no-browser')||root);
  const packageFiles=['SKILL.md','agents/openai.yaml','安装并搭建.cmd','scripts/install.cjs',
    'README.md','docs/workbench.png','LICENSE','THIRD_PARTY_NOTICES.md','references/runbook.md','references/adapters.md','references/deep-collection.md','references/task-workflows.md',
    ...skills.map(name=>'assets/skills/'+name+'.md'),...bundled.map(name=>'scripts/'+name)];
  const pending=[];
  for(const file of packageFiles){
    const content=fs.readFileSync(path.join(source,file));
    const dest=path.join(target,file);
    for(let dir=dest;dir!==path.dirname(target);dir=path.dirname(dir)){
      if(fs.lstatSync(dir,{throwIfNoEntry:false})?.isSymbolicLink())throw Error('请检查安装目录链接 '+dir);
    }
    if(!fs.existsSync(dest))pending.push({dest,content});
    else if(!fs.readFileSync(dest).equals(content))throw Error('已保留不同版本的技能文件 '+dest);
  }
  for(const {dest,content} of pending){
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,content,{flag:'wx'});
  }
  console.log('已安装 '+target);
  const child=spawnSync(process.execPath,[path.join(target,'scripts','workstation.cjs'),'setup',
    '--project-dir',project,'--open',process.argv.includes('--no-browser')?'no':'yes'],{stdio:'inherit',windowsHide:true});
  if(child.error)throw child.error;
  process.exitCode=child.status??1;
}
try{install()}catch(error){console.error(error.message);process.exitCode=1}
