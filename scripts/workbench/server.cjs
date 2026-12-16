const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const {readSession,workspaceFile}=require('../workflow.cjs');
const args=Object.fromEntries(Array.from({length:Math.floor(process.argv.slice(2).length/2)},(_,i)=>[process.argv[2+i*2],process.argv[3+i*2]]));
const port=Number(args['--port']||4307);
const {identity,inventory,browserFiles}=require('../plugins.cjs');
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('端口应为 1024–65535');
const manifest=args['--session']?path.resolve(args['--session']):null;
if(manifest)readSession(manifest);
const storage=args['--runtime']?path.resolve(args['--runtime']):manifest?path.join(path.dirname(manifest),'.workflow-runtime'):path.join(os.homedir(),'.engine-skin-workbench','runtime');
process.env.ART_WORKFLOW_RUNTIME=storage;
const bridge=require('./codex-bridge-service.cjs');
const files=new Set([...browserFiles,'/index.html','/studio.css','/studio.js','/pixels.js','/storage.js','/batch-plan.js','/engines.js','/play.js','/engine-model.js','/engine-demo.js','/engines.css','/vendor/fflate.js']);
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.psd':'application/octet-stream'};
const api=/^\/api\/codex\/(?:hello|connect|jobs(?:\/psd-run-[a-f0-9]{24}(?:\/cancel|\/images\/concept\.png)?)?)$/;
const status=(res,code,value)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value))};
const player=require("./play.cjs")(status);
const intake=require("./intake.cjs")(status);
const tasks=require('./task-service.cjs')(status);
const server=http.createServer((req,res)=>{
  const hosts=[`127.0.0.1:${port}`,`localhost:${port}`],origin=req.headers.origin;
  if(!hosts.includes(req.headers.host)||(origin&&origin!==`http://${req.headers.host}`))return status(res,403,{error:'仅开放本机工作台'});
  const url=new URL(req.url,'http://localhost'),pathname=url.pathname;
  if(req.method==='GET'&&pathname==='/api/health')return status(res,200,{app:'engine-skin-workbench',port,instance:identity(path.dirname(__dirname)),session:!!manifest});
  if(req.method==='GET'&&pathname==='/api/plugins')return status(res,200,inventory());
  if(pathname==='/api/tasks'||pathname.startsWith('/api/tasks/')){tasks.handle(req,res,url).catch(()=>{if(!res.headersSent)status(res,500,{error:'任务服务异常'})});return}
  if(req.method==='GET'&&pathname==='/api/local-demo'){
    if(req.headers['sec-fetch-site']!=='same-origin'||url.search)return status(res,403,{error:'只允许工作台读取本机演示'});
    const config=path.join(__dirname,'..','local-demo.json');
    if(!fs.existsSync(config)){res.writeHead(204,{'Cache-Control':'no-store'});return res.end()}
    try{
      const {file,name,sha256,entry}=JSON.parse(fs.readFileSync(config,'utf8'));
      if(!path.isAbsolute(file)||!/\.zip$/i.test(file)||!fs.lstatSync(file).isFile()||fs.statSync(file).size>160*1024*1024)throw Error();
      const bytes=fs.readFileSync(file);
      if(crypto.createHash('sha256').update(bytes).digest('hex')!==sha256)throw Error();
      res.writeHead(200,{'Content-Type':'application/zip','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
        'X-Demo-Name':encodeURIComponent(name||'本机演示'),'X-Demo-Entry':encodeURIComponent(entry||'')});
      return res.end(bytes);
    }catch{return status(res,409,{error:'本机演示缺失或校验失败'})}
  }
  if(pathname.startsWith('/api/intake/')){intake.handle(req,res,pathname).catch(()=>{if(!res.headersSent)status(res,500,{error:'本机解析服务异常'})});return}
  if(pathname==='/api/play'||pathname.startsWith('/api/play/')){
    player.handle(req,res,pathname).catch(()=>{if(!res.headersSent)status(res,500,{error:'本机试玩服务异常'})});
    return;
  }
  if(api.test(pathname)&&bridge.handle(req,res,url,port))return;
  if(req.method==='GET'&&(pathname==='/api/workflow/session'||pathname.startsWith('/api/workflow/assets/'))){
    if(!manifest)return status(res,404,{error:'未载入工作流项目清单'});
    if(req.headers['sec-fetch-site']!=='same-origin')return status(res,403,{error:'请从本机工作台读取素材'});
    try{
      const data=readSession(manifest),assets=[data.main,...data.references,...data.results,...(data.final?[data.final]:[])];
      const clean=({id,name,kind,slot,focus})=>({id,name,kind,slot,focus,url:'/api/workflow/assets/'+id});
      if(pathname==='/api/workflow/session')return status(res,200,{id:data.id,name:data.name,main:clean(data.main),references:data.references.map(clean),settings:data.settings,slots:data.slots,results:data.results.map(clean),final:data.final?clean(data.final):null});
      const id=pathname.slice('/api/workflow/assets/'.length),asset=assets.find(item=>item.id===id);
      if(!asset)return status(res,404,{error:'项目中没有此素材'});
      const disk=workspaceFile(path.dirname(manifest),asset.file),body=fs.readFileSync(disk);
      const expected=crypto.createHash('sha256').update(body).digest('hex');
      if(expected!==asset.sha256)return status(res,409,{error:'素材已被改动，请使用项目中的原始副本'});
      res.writeHead(200,{'Content-Type':types[path.extname(disk)]||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      return res.end(body);
    }catch(e){return status(res,400,{error:e.message})}
  }
  const file=pathname==='/'?'/index.html':pathname;
  if(req.method!=='GET'||!files.has(file)){res.writeHead(404);return res.end('Not found');}
  let body;
  try{body=fs.readFileSync(path.join(__dirname,'public',file.slice(1)))}
  catch{return status(res,404,{error:'工作台文件缺失，请重新执行搭建命令'})}
  res.writeHead(200,{'Content-Type':types[path.extname(file)],'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(body);
});
server.listen(port,'127.0.0.1',()=>{
  const url='http://127.0.0.1:'+port+'/#engines';
  console.log('Engine Skin Workbench '+url);
  if(args['--open']==='yes'&&process.platform==='win32'){
    const child=require('node:child_process').spawn('explorer.exe',[url],{windowsHide:true,stdio:'ignore'});
    child.on('error',()=>console.log('请在浏览器中打开 '+url));
  }
});
server.on('error',error=>{console.error(error.message);process.exitCode=1});
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{tasks.close();bridge.close();await player.close();await intake.close();server.close(()=>process.exit(0))});
