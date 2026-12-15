'use strict';
// Only the host's checksum-pinned demo can start a trial. Never accept a URL or file path from the UI.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {unzipSync}=require('./public/vendor/fflate.js');
const limit=161*1024*1024;
function trusted(){
  const file=path.join(__dirname,'../local-demo.json');
  if(!fs.existsSync(file))return null;
  const cfg=JSON.parse(fs.readFileSync(file,'utf8'));
  if(!cfg.playURL)return null;
  const url=new URL(cfg.playURL);
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||
     !url.pathname.endsWith('/index.html')||!/^[a-f0-9]{64}$/.test(cfg.sha256))throw Error('请检查本机试玩配置');
  return {...cfg,url,base:new URL('.',url).href};
}
function readCatalog(cfg){
  if(!path.isAbsolute(cfg.file)||!fs.lstatSync(cfg.file).isFile()||fs.statSync(cfg.file).size>160*1024*1024)throw Error();
  const bytes=fs.readFileSync(cfg.file);
  if(crypto.createHash('sha256').update(bytes).digest('hex')!==cfg.sha256)throw Error();
  const key='workstation.art.json',zip=unzipSync(bytes,{filter:e=>e.name===key&&e.originalSize<=6000000});
  const {base,rows}=JSON.parse(Buffer.from(zip[key]));
  if(new URL(base).href!==cfg.base)throw Error();
  const map=new Map();
  for(const r of rows){
    if(!/^[0-9a-f-]{36}$/.test(r.uid)||!['png','webp'].includes(r.format)||map.has(r.uid)||
       !r.paths.length||r.paths.length>64||r.paths.some(p=>!/^assets\/[\w-]+\/native\/[a-f0-9]{2}\/[a-f0-9-]{36}\.[a-f0-9]+\.(png|webp)$/.test(p)||
       !p.includes('/'+r.uid+'.')||!p.endsWith('.'+r.format)))throw Error();
    map.set(r.uid,r);
  }
  return map;
}
async function patches(req,catalog){
  const type=req.headers['content-type']||'';
  const length=Number(req.headers['content-length']);
  if(!Number.isSafeInteger(length)||length>limit||!type.startsWith('multipart/form-data;'))throw Error();
  let total=0;const chunks=[];
  for await(const chunk of req){if((total+=chunk.length)>limit)throw Error();chunks.push(chunk)}
  const fields=await new Response(Buffer.concat(chunks),{headers:{'content-type':type}}).formData();
  const files=new Map(),ids=new Set();
  for(const [uid,part] of fields){
    const row=catalog.get(uid);
    if(!row||ids.has(uid)||!part.size||part.size>32*1024*1024)throw Error();
    const body=Buffer.from(await part.arrayBuffer());
    if(row.format==='png'?body.toString('hex',0,8)!=='89504e470d0a1a0a':
       body.toString('ascii',0,4)!=='RIFF'||body.toString('ascii',8,12)!=='WEBP')throw Error();
    for(const p of row.paths)files.set(p,{uid,body,contentType:'image/'+row.format});
    ids.add(uid);
  }
  if(!ids.size)throw Error();
  return {files,total:ids.size};
}
module.exports=function player(send){
  let session=null,busy=false,cache;
  const alive=()=>session&&!session.page.isClosed()&&session.browser.isConnected();
  const state=cfg=>({version:cfg?.sha256,active:!!alive(),busy,mode:session?.mode||'',total:session?.total||0,
    matched:session?.hits.size||0,failed:session?.failures.size||0});
  async function close(){
    const s=session;session=null;
    if(s)await s.browser.close().catch(()=>{});
  }
  async function open(cfg){
    if(alive()&&session.version===cfg.sha256&&session.url===cfg.url.href)return session;
    await close();
    const {chromium}=require('playwright-core');
    const browser=await chromium.launch({channel:'msedge',headless:false,chromiumSandbox:true,
      args:['--window-size=490,880','--window-position=48,40'],timeout:16000});
    try{
      const context=await browser.newContext({viewport:null,acceptDownloads:false,serviceWorkers:'block',hasTouch:true});
      const page=await context.newPage();
      const s={browser,page,url:cfg.url.href,version:cfg.sha256,hits:new Set(),failures:new Set(),files:new Map()};
      session=s;
      const gone=()=>{if(session===s)session=null};
      browser.on('disconnected',gone);
      page.on('close',()=>{gone();browser.close().catch(()=>{})});
      context.on('page',other=>{if(other!==page)other.close().catch(()=>{})});
      await context.routeWebSocket('**/*',socket=>socket.close());
      await context.route('**/*',async route=>{
        const request=route.request(),url=new URL(request.url());
        try{
          if(request.method()!=='GET'||!url.href.startsWith(cfg.base)||
             request.isNavigationRequest()&&url.href!==s.url)return await route.abort();
          url.search='';url.hash='';
          const item=s.files.get(url.href.slice(cfg.base.length)),hits=s.hits;
          if(!item)return await route.continue();
          await route.fulfill({body:item.body,status:200,contentType:item.contentType,headers:{'Cache-Control':'no-store'}});
          hits.add(item.uid);
        }catch{await route.abort().catch(()=>{})}
      });
      page.on('response',r=>{if(r.status()>=400&&r.url().startsWith(cfg.base))s.failures.add(r.url())});
      return s;
    }catch(e){await browser.close().catch(()=>{});throw e}
  }
// Only resolve an individual image from the host's verified demo manifest.
  async function editSource(req,res,cfg,error){
    const uid=req.headers['x-art-uid'];
    if(!/^[a-f0-9-]{36}$/.test(uid||'')||Number(req.headers['content-length']||0)||req.headers['transfer-encoding'])
      return error(400,'请选择单张贴图');
    let row;
    try{row=catalogFor(cfg).get(uid)}catch{return error(409,'试玩清单校验失败，请检查演示项目')}
    if(!row||row.local)return error(404,'当前项目未找到该在线贴图');
    const max=32*1024*1024;
    const signal=AbortSignal.timeout(18000);
    try{
      const upstream=await fetch(cfg.base+row.paths[0],{redirect:'error',signal,credentials:'omit'});
      const mime='image/'+row.format;
      if(upstream.status!==200||upstream.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!==mime||
         Number(upstream.headers.get('content-length'))>max){
        await upstream.body?.cancel();
        return error(422,'原站图片暂不可用、格式不符或超过 32 MB');
      }
      const parts=[];let size=0;
      for await(const data of upstream.body){
        size+=data.length;
        if(size>max)return error(413,'单图最大 32 MB');
        parts.push(data);
      }
      const bytes=Buffer.concat(parts);
      if(row.format==='png'?bytes.toString('hex',0,8)!=='89504e470d0a1a0a':
        bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WEBP')return error(422,'源图片格式异常');
      res.writeHead(200,{'Content-Type':mime,'X-Content-Type-Options':'nosniff','Content-Length':size,
        'Cross-Origin-Resource-Policy':'same-origin','Cache-Control':'no-store'});
      res.end(bytes);
    }catch{return error(502,'读取在线图片失败，请检查网络后重试')}
  }
  function catalogFor(cfg){
    if(!cache||cache.version!==cfg.sha256||cache.base!==cfg.base)
      cache={version:cfg.sha256,base:cfg.base,map:readCatalog(cfg)};
    return cache.map;
  }
  async function handle(req,res,pathname){
    const error=(n,error)=>send(res,n,{error});
    if(req.headers['sec-fetch-site']!=='same-origin'||req.headers['x-workstation']!=='play-v1')return error(403,'请从本机工作台操作');
    let cfg;
    try{cfg=trusted()}catch{return error(409,'本机试玩配置无效')}
    if(req.method==='GET'&&pathname==='/api/play')return send(res,200,state(cfg));
    if(req.method!=='POST'||req.headers.origin!=='http://'+req.headers.host)return error(403,'请从本机工作台操作');
    const action=pathname.slice('/api/play/'.length);
    if(action==='edit-source'){
      if(!cfg||req.headers['x-demo-version']!==cfg.sha256)return error(409,'项目版本已变化，请刷新后重试');
      return editSource(req,res,cfg,error);
    }
    if(!['original','skin','refresh','restore','close'].includes(action))return error(404,'无效的试玩操作');
    if(!cfg||req.headers['x-demo-version']!==cfg.sha256)return error(409,'请刷新工作台后重试');
    if(busy)return error(409,'试玩窗口正在启动');
    busy=true;
    let note='未能打开 Edge，请检查 Edge 和 playwright-core 是否可用';
    try{
      if(action==='close'){await close();return send(res,200,{...state(cfg),busy:false})}
      const skin=action==='skin'||action==='refresh'&&alive()&&session.mode==='skin';
      if(!alive()&&action==='refresh')return error(409,'试玩窗口已关闭，请重新启动');
      note='本机演示包与试玩地址不匹配';
      const catalog=catalogFor(cfg);
      note='请先替换美术资源中的贴图，检查图片格式与大小';
      const next=skin?await patches(req,catalog):{files:new Map(),total:0};
      note='未能打开 Edge，请检查 Edge 和 playwright-core 是否可用';
      const s=await open(cfg);
      Object.assign(s,next,{mode:skin?'skin':'original',hits:new Set(),failures:new Set()});
      note='游戏加载失败，请检查网络和原始 H5 地址';
      try{
        await s.page.bringToFront();
        const r=await s.page.goto(s.url,{waitUntil:'domcontentloaded',timeout:30000});
        if(!r?.ok())throw Error();
      }catch(e){await close();throw e}
      return send(res,200,{...state(cfg),busy:false});
    }catch(e){console.error('H5 trial:',e.message.slice(0,175));return error(422,note)}
    finally{busy=false}
  }
  return {handle,close};
};
