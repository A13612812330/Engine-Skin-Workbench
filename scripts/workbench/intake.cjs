'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const {pythonLaunch}=require('./python-runtime.cjs');
module.exports=function intake(send){
  const root=path.join(process.env.ART_WORKFLOW_RUNTIME,'intake'),running=new Map(),previews=new Map(),folders=new Map();
  fs.mkdirSync(root,{recursive:true});
  const write=(p,v)=>{const tmp=p+'.tmp';fs.writeFileSync(tmp,JSON.stringify(v));fs.renameSync(tmp,p)};
  const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
  const directory=id=>{if(!/^[a-f0-9]{32}$/.test(id))throw Error('解析任务编号无效');const p=path.join(root,id);if(!fs.existsSync(p))throw Error('解析任务已不存在，请重新解析');return p};
  function worker(input){
    return new Promise((resolve,reject)=>{
      const python=pythonLaunch(process.env.ART_WORKFLOW_RUNTIME);
      const child=spawn(python.command,[...python.args,path.join(__dirname,'intake-worker.py')],{windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8',PYTHONUTF8:'1'},stdio:['pipe','pipe','pipe']});
      let text='',error='',finished=false;
      if(input.id)running.set(input.id,child);
      const timer=setTimeout(()=>{child.kill();finish(Error('解析超过 15 分钟，请选择较小的资源目录'))},15*60*1000);
      function finish(failure,result){if(finished)return;finished=true;clearTimeout(timer);if(input.id)running.delete(input.id);failure?reject(failure):resolve(result)}
      child.stdout.on('data',chunk=>{text+=chunk.toString();if(text.length>32*1024*1024){child.kill();finish(Error('解析报告过大，请拆分资源目录'))}});
      child.stderr.on('data',chunk=>error=(error+chunk.toString()).slice(-6000));
      child.on('error',()=>finish(Error('Python 运行环境不可用，请配置 MINI_GAME_PYTHON')));
      child.on('close',()=>{
        try{const lines=text.trim().split(/\r?\n/),result=JSON.parse(lines.at(-1));if(!result.ok)throw Error(result.error);finish(null,result.result)}
        catch(e){finish(Error(e.message.startsWith('Unexpected')?'解析器未返回有效报告，请检查 Python 依赖':e.message||error||'解析已停止'))}
      });
      child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(input));
    });
  }
  function start(input){
    if(running.size>=2)throw Error('已有两项解析任务，请等待完成');
    const id=crypto.randomBytes(16).toString('hex'),jobDir=path.join(root,id);fs.mkdirSync(jobDir);
    const data={...input,id,jobDir,action:'scan'};write(path.join(jobDir,'request.json'),data);
    write(path.join(jobDir,'state.json'),{id,state:'running',created:Date.now()});
    worker(data).then(report=>write(path.join(jobDir,'state.json'),{id,state:'completed',report}),error=>write(path.join(jobDir,'state.json'),{id,state:'failed',error:error.message}));
    return {id,state:'running'};
  }
  async function body(req,max){let total=0;const chunks=[];for await(const c of req){total+=c.length;if(total>max)throw Error('请求体超过大小上限');chunks.push(c)}return Buffer.concat(chunks)}
  function file(res,p,type){if(!fs.existsSync(p))return send(res,404,{error:'文件尚未生成'});res.writeHead(200,{'Content-Type':type,'Content-Length':fs.statSync(p).size,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Disposition':'attachment; filename="workstation-export.zip"'});fs.createReadStream(p).pipe(res)}
  async function preview(id,dir){
    const result=read(path.join(dir,'export.json')),report=read(path.join(dir,'report.json'));
    if(!report.entry||!result.previewRoot)throw Error('该项目尚无可运行的本地 HTML 入口');
    if(previews.has(id))return previews.get(id).url;
    const base=fs.realpathSync(result.previewRoot);
    const server=http.createServer((req,res)=>{
      try{
        if(req.method!=='GET'||!/^127\.0\.0\.1:\d+$/.test(req.headers.host||'')){res.writeHead(403);return res.end()}
        let rel=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname).replace(/^\//,'');
        if(!rel)rel=report.entry;
        if(rel.includes('\\')||rel.split('/').some(v=>['..','.',''].includes(v))||rel.includes(':')||rel.includes('\0'))throw Error();
        const p=path.join(base,rel),real=fs.realpathSync(p);
        if(!real.startsWith(base+path.sep)||!fs.statSync(real).isFile())throw Error();
        const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript','.mjs':'application/javascript','.json':'application/json','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.wasm':'application/wasm','.svg':'image/svg+xml','.woff':'font/woff','.woff2':'font/woff2','.ogg':'audio/ogg','.mp3':'audio/mpeg'}[path.extname(p).toLowerCase()]||'application/octet-stream';
        res.writeHead(200,{'Content-Type':mime,'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cache-Control':'no-store'});fs.createReadStream(real).pipe(res);
      }catch{res.writeHead(404);res.end('Resource not found')}
    });
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
    const url='http://127.0.0.1:'+server.address().port+'/'+report.entry.split('/').map(encodeURIComponent).join('/');previews.set(id,{server,url});return url;
  }
  async function handle(req,res,pathname){
    if(req.headers['sec-fetch-site']!=='same-origin'||req.headers['x-workstation']!=='intake-v1')return send(res,403,{error:'请从本机工作台操作解析器'});
    if(req.method==='POST'&&req.headers.origin!=='http://'+req.headers.host)return send(res,403,{error:'只接受工作台同源操作'});
    try{
      if(pathname==='/api/intake/status'&&req.method==='GET'){
        const dependencies=await worker({action:'status'}).catch(error=>({error:error.message}));
        return send(res,200,{dependencies,adapters:['folder','zip','apk','aab','h5','asar','pck','unity','exe-static'],active:running.size});
      }
      if(pathname==='/api/intake/jobs'&&req.method==='POST'){
        const input=JSON.parse((await body(req,20000)).toString());
        if(typeof input.path!=='string'&&typeof input.url!=='string')throw Error('请输入本机绝对路径或 H5 链接');
        if(input.path&&!path.isAbsolute(input.path))throw Error('请输入本机绝对路径');
        return send(res,202,start({path:input.path,url:input.url}));
      }
      if(pathname==='/api/intake/folders'&&req.method==='POST'){
        const input=JSON.parse((await body(req,10000)).toString()),id=crypto.randomBytes(16).toString('hex');
        const target=path.join(root,'uploads',id,'source');fs.mkdirSync(target,{recursive:true});
        folders.set(id,{target,name:String(input.name||'导入文件夹').slice(0,64),bytes:0,count:0,busy:0});
        return send(res,201,{id});
      }
      const folderMatch=pathname.match(/^\/api\/intake\/folders\/([a-f0-9]{32})\/(file|finish)$/);
      if(folderMatch&&req.method==='POST'){
        const [,id,action]=folderMatch,upload=folders.get(id);if(!upload)throw Error('文件夹上传会话已结束，请重新导入');
        if(action==='finish'){
          if(upload.busy)throw Error('仍有文件正在上传');
          const result=start({path:upload.target,name:upload.name});folders.delete(id);return send(res,202,result);
        }
        const name=decodeURIComponent(req.headers['x-relative-path']||'');
        if(!name||name.length>600||name.includes('\\')||name.includes(':')||/[\x00-\x1f]/.test(name)||name.split('/').some(p=>['','..','.','__proto__','prototype','constructor'].includes(p)||p.endsWith(' ')||p.endsWith('.')||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(p)))throw Error('文件相对路径无效');
        if(++upload.count>100000)throw Error('文件夹超过 10 万项');
        const target=path.join(upload.target,...name.split('/'));if(fs.existsSync(target))throw Error('文件夹存在重复路径');
        fs.mkdirSync(path.dirname(target),{recursive:true});upload.busy++;
        const stream=await fs.promises.open(target,'wx');let bytes=0;
        try{for await(const chunk of req){bytes+=chunk.length;upload.bytes+=chunk.length;if(bytes>512*1024*1024||upload.bytes>2*1024*1024*1024)throw Error('文件夹超过 2 GB 或单文件超过 512 MB，请选择资源子目录');await stream.writeFile(chunk)}await stream.close()}
        catch(error){await stream.close().catch(()=>{});fs.rmSync(target,{force:true});throw error}
        finally{upload.busy--}
        return send(res,200,{uploaded:true});
      }
      const analysisMatch=pathname.match(/^\/api\/intake\/jobs\/([a-f0-9]{32})\/analysis\/(discovery\.json|tables\/[a-f0-9]{20}\.json)$/);
      if(analysisMatch&&req.method==='GET'){
        const [,id,relative]=analysisMatch,dir=directory(id);
        return file(res,path.join(dir,'analysis',relative),'application/json; charset=utf-8');
      }
      if(pathname==='/api/intake/upload'&&req.method==='POST'){
        if(running.size>=2)throw Error('已有两项任务，请稍后上传');
        const name=decodeURIComponent(req.headers['x-file-name']||'');
        if(!/\.(zip|apk|aab|love|jar|exe|asar|pck|assets|bundle|ab|unity3d|unityweb)$/i.test(name))throw Error('不支持该包格式');
        const upload=path.join(root,'uploads');fs.mkdirSync(upload,{recursive:true});const target=path.join(upload,crypto.randomBytes(16).toString('hex')+path.extname(name));
        const handle=await fs.promises.open(target,'wx');let total=0;
        try{for await(const chunk of req){total+=chunk.length;if(total>512*1024*1024)throw Error('包文件最大 512 MB，请选择本机路径解析');await handle.writeFile(chunk)}await handle.close()}
        catch(error){await handle.close().catch(()=>{});fs.rmSync(target,{force:true});throw error}
        return send(res,202,start({path:target,name:path.basename(name,path.extname(name))}));
      }
      const match=pathname.match(/^\/api\/intake\/jobs\/([a-f0-9]{32})(?:\/(import|export|download|package|preview|cancel))?$/);
      if(!match)return send(res,404,{error:'未知解析操作'});
      const [,id,action]=match,dir=directory(id);
      if(!action&&req.method==='GET'){
        const state=read(path.join(dir,'state.json'));
        if(state.state==='running'&&!running.has(id)){state.state='failed';state.error='解析服务已重启，请重新解析';write(path.join(dir,'state.json'),state)}
        let progress;try{progress=read(path.join(dir,'progress.json')).message}catch{}
        return send(res,200,{...state,progress});
      }
      if(action==='import'&&req.method==='GET')return file(res,path.join(dir,'import.zip'),'application/zip');
      if(action==='download'&&req.method==='GET')return file(res,path.join(dir,'output.zip'),'application/zip');
      if(action==='package'&&req.method==='GET'){
        const output=read(path.join(dir,'export.json'));if(!output.package)throw Error('该项目没有 APK / AAB 导出');return file(res,output.package,'application/octet-stream');
      }
      if(action==='cancel'&&req.method==='POST'){running.get(id)?.kill();return send(res,200,{cancelled:true})}
      if(action==='preview'&&req.method==='POST')return send(res,200,{url:await preview(id,dir)});
      if(action==='export'&&req.method==='POST'){
        if(running.has(id))throw Error('该解析任务仍在处理');
        if(!fs.existsSync(path.join(dir,'report.json')))throw Error('请先完成解析');
        const patch=await body(req,160*1024*1024);fs.writeFileSync(path.join(dir,'patch.zip'),patch);
        const result=await worker({action:'export',id,jobDir:dir});return send(res,200,result);
      }
      return send(res,405,{error:'不支持此操作'});
    }catch(error){return send(res,400,{error:error.message})}
  }
  async function close(){for(const child of running.values())child.kill();for(const {server}of previews.values())server.close();previews.clear()}
  return {handle,close};
};
