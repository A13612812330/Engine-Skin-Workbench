'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
function pythonLaunch(runtime){
  const configured=process.env.ENGINE_SKIN_PYTHON||process.env.MINI_GAME_PYTHON;
  const local=path.join(runtime,'python',process.platform==='win32'?'Scripts/python.exe':'bin/python');
  const candidates=configured?[[configured,[]]]:fs.existsSync(local)?[[local,[]]]:
    process.platform==='win32'?[['python',[]],['py',['-3']],['python3',[]]]:[['python3',[]],['python',[]]];
  for(const [command,args]of candidates){
    const check=spawnSync(command,[...args,'-c','import sys; assert sys.version_info >= (3,10)'],{windowsHide:true,stdio:'ignore',timeout:10000});
    if(!check.error&&check.status===0)return {command,args};
  }
  throw Error('需要 Python 3.10+；请安装 Python 或设置 ENGINE_SKIN_PYTHON 为解释器路径');
}
module.exports={pythonLaunch};
