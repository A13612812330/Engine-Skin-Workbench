import {inspectPaths,inspectText,probeRE} from './plugins/detect.js';
import {atlasIndex} from './plugins/atlas.js';
import {egret} from './plugins/egret.js';
import {cocos} from './plugins/cocos.js';
// Read data only. No project scripts, remote subresources or external XML entities.
const imageRE=/\.(png|jpe?g|webp)$/i, layoutRE=/\.(exml|prefab|scene|fire)$/i;
const allowed=/\.(atlas|pack|exml|prefab|scene|fire|png|jpe?g|webp|res\.json|(?:png|jpe?g|webp)\.meta)$/i;
export const leaf=p=>p.split('/').pop();
const pack=p=>p.match(/(?:^|\/)(?:otherRes|otherskins)\/([^/]+)\//i)?.[1]||'0';
export function group(path){
  if(/\.libgdx\.exml$|\.regions\//i.test(path))return 'libGDX · 图集';
  if(/\.(prefab|scene|fire)$/i.test(path))return 'Cocos Creator';
  if(/\.exml$/i.test(path)||/(?:^|\/)(?:otherRes|otherskins|commonskins|common)\//i.test(path)){
    const num=pack(path);
    return num==='0'?'Egret · 主包':'Egret · '+num+' 包';
  }
  return '图片';
}
const sizeLimit=160*1024*1024;
function checkPath(path){
  if(!path||path.length>600||/[\\:\x00-\x1f]/.test(path)||path.split('/').some(s=>['','.','..','__proto__','constructor','prototype'].includes(s)))throw Error('不支持的文件路径');
  return !/(^|\/)(node_modules|\.git|__MACOSX|library|temp)\//i.test(path);
}
export async function readFiles(files){
  const source=new Map();
  let total=0,count=0,probeBytes=0,probes=0;
  const inventory=new Set();
  source.inventory=inventory;
  function accept(path,size){
    if(!checkPath(path))return false;
    if(inventory.has(path))throw Error('存在同名文件，请改为导入文件夹');
    if(inventory.size>=100000)throw Error('工程目录超过 10 万项，请选择资源子目录');
    inventory.add(path);
    if(['workstation.art.json','workstation.intake.json','workstation.element-regions.json','workstation.discovery.json'].includes(path)&&size>6000000)throw Error('美术清单过大');
    if(!allowed.test(path)&&!['workstation.art.json','workstation.intake.json','workstation.element-regions.json','workstation.discovery.json'].includes(path)){
      if(/\.unity$/i.test(path)&&size<=16*1024*1024&&probeBytes+size<=24*1024*1024){probeBytes+=size;return true}
      if(!probeRE.test(path)||size>2*1024*1024||probeBytes+size>24*1024*1024||probes>=3000)return false;
      probeBytes+=size;probes++;
      return true;
    }
    if(++count>9000||(total+=size)>sizeLimit||size>32*1024*1024)throw Error('请选择较小的资源目录（最多 9000 项、160 MB，单文件 32 MB）');
    return true;
  }
  if(files.length===1&&/\.(zip|apk|aab)$/i.test(files[0].name)){
    if(files[0].size>sizeLimit)throw Error('压缩包超过 160 MB');
    const entries=fflate.unzipSync(new Uint8Array(await files[0].arrayBuffer()),{filter:f=>!f.name.endsWith('/')&&accept(f.name,f.originalSize)});
    for(const [path,data] of Object.entries(entries))source.set(path,new Blob([data]));
  }else for(const file of files){
    const path=file.webkitRelativePath?.replace(/^[^/]+\//,'')||file.name;
    if(accept(path,file.size)){
      if(source.has(path))throw Error('存在同名文件，请改为导入文件夹');
      source.set(path,file);
    }
  }

  return source;
}
export async function fromLink(input){
  const url=new URL(input);
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password)throw Error('请使用 HTTP 或 HTTPS 资源链接');
  let response;
  try{response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(30000)})}
  catch{throw Error('请求超时或浏览器不允许跨域读取，请下载后导入本地文件')}
  if(!response.ok)throw Error('资源请求失败 HTTP '+response.status);
  const type=response.headers.get('content-type')||'';
  if(type.includes('text/html'))throw Error('该链接返回试玩网页。请提供工程 ZIP 直链，或选择本地资源目录。');
  const chunks=[];let length=0;
  for await(const chunk of response.body){
    if((length+=chunk.length)>sizeLimit)throw Error('下载文件超过 160 MB');
    chunks.push(chunk);
  }
  const blob=new Blob(chunks,{type});
  let name=decodeURIComponent(leaf(url.pathname));
  if((await blob.slice(0,2).text())==='PK')name='project.zip';
  else if(!allowed.test(name)&&/^image\/(png|webp|jpeg)/i.test(type))name='image.'+type.split('/')[1].split(';')[0];
  return [new File([blob],name,{type})];
}
function expandUUID(id){
  const [raw,suffix]=String(id).split('@');
  if(raw.length!==22)return String(id);
  const table='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let hex=raw.slice(0,2);
  for(let i=2;i<22;i+=2){
    const a=table.indexOf(raw[i]),b=table.indexOf(raw[i+1]);
    if(a<0||b<0)return id;
    hex+=((a<<6)|b).toString(16).padStart(3,'0');
  }
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/,'$1-$2-$3-$4-')+(suffix?'@'+suffix:'');
}
export async function indexProject(files){
  const ids=new Map(),names=new Map(),warnings=[],layouts=[];
  const scan=inspectPaths(files.inventory||files.keys());
  for(const [p,blob] of files){
    if(/\.exml$/i.test(p))layouts.push(p);
    else if(probeRE.test(p)){
      const canRender=inspectText(p,await blob.slice(0,layoutRE.test(p)||/\.unity$/i.test(p)?blob.size:262144).text(),scan.add);
      if(canRender&&layoutRE.test(p))layouts.push(p);
      if(!allowed.test(p)&&!['workstation.art.json','workstation.intake.json','workstation.discovery.json'].includes(p))files.delete(p);
    }
  }
  const atlas=await atlasIndex(files,warnings);
  if(atlas.sheets.size)scan.add('libGDX 图集',atlas.sheets.values().next().value.path);
  const engines=scan.report();
  layouts.push(...atlas.sheets.keys());layouts.sort();
  const paths=[...files.keys()],images=[...paths.filter(p=>imageRE.test(p)),...atlas.sprites.keys()].sort();
  function alias(k,p){
    const list=names.get(k)||new Set();list.add(p);names.set(k,list);
  }
  for(const p of images){
    const name=leaf(p);
    for(const key of [name,name.replace(imageRE,''),name.replace(/\.([^.]+)$/,'_$1')])alias(key,p);
  }
  for(const p of paths.filter(p=>/\.meta$|\.res\.json$/i.test(p))){
    try{
      if(/\.meta$/i.test(p)&&!(await files.get(p).slice(0,100).text()).trimStart().startsWith('{'))continue;
      const meta=JSON.parse(await files.get(p).text());
      if(p.endsWith('.meta')){
        const image=p.slice(0,-5);
        if(!files.has(image))continue;
        for(const item of [meta,...Object.values(meta.subMetas||{})])if(item?.uuid)ids.set(expandUUID(item.uuid),image);
      }else for(const r of meta.resources||[]){
        const target=p.slice(0,p.lastIndexOf('/')+1)+String(r.url).replace(/^\.\//,'');
        if(r.name&&files.has(target)&&imageRE.test(target))alias(r.name,target);
      }
    }catch{warnings.push(p)}
  }
  function resolve(key,layout){
    if(!key)return null;
    if(!/\.exml$/i.test(layout)){
      const uuid=expandUUID(key);return ids.get(uuid)||ids.get(uuid.split('@')[0])||null;
    }
    if(atlas.sprites.has(key))return key;
    const direct=layout.slice(0,layout.lastIndexOf('/')+1)+key;
    if((atlas.sprites.has(direct)||files.has(direct))&&imageRE.test(direct))return direct;
    let candidates=[...(names.get(key)||images.filter(p=>p===key||p.endsWith('/'+key)))];
    const root=layout.match(/^(.*?)(?:^|\/)skins\//i);
    if(root)candidates=candidates.filter(p=>p.startsWith((root[1]?root[1]+'/':'')+'assets/'));
    for(const selected of new Set([pack('/'+layout),'0'])){
      const matches=candidates.filter(p=>pack('/'+p)===selected);
      if(matches.length===1)return matches[0];
      if(matches.length>1)return null;
    }
    return null;
  }
  return {files,images,layouts,resolve,warnings,engines,atlas,changes:new Map()};
}
export async function paint(db,path,state){
  await db.atlas.ensure(path);
  const raster=imageRE.test(path),assets=new Map(),missing=new Set();
  const load=async p=>{
    if(!assets.has(p))assets.set(p,await createImageBitmap(db.changes.get(p)||db.files.get(p)));
    return assets.get(p);
  };
  try{
    let model;
    if(raster){
      const img=await load(path);
      model={width:img.width,height:img.height,layers:[{key:path,x:0,y:0,w:img.width,h:img.height}],states:[]};
    }else{
      const text=await (db.changes.get(path)||db.files.get(path)).text();
      model=/\.exml$/i.test(path)?egret(text,state):cocos(text);
    }
    const {width,height,layers}=model;
    if(width<1||height<1||width>8192||height>8192||width*height>20000000)throw Error('预览尺寸超限');
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d');
    ctx.textBaseline='top';
    for(const l of layers){
      ctx.globalAlpha=l.opacity??1;
      if(l.key){
        const resolved=raster?path:db.resolve(l.key,path);
        if(!resolved){missing.add(l.key);continue}
        try{
          const img=await load(resolved);
          l.asset=resolved;
          if(l.natural){l.w=img.width;l.h=img.height}
          ctx.save();ctx.translate(l.x,l.y);
          if(l.rotation)ctx.rotate(l.rotation*Math.PI/180);
          ctx.drawImage(img,0,0,l.w,l.h);ctx.restore();
        }catch{missing.add(l.key)}
      }else if(l.fill){ctx.fillStyle=l.fill;ctx.fillRect(l.x,l.y,l.w,l.h)}
      else if(l.label){ctx.fillStyle=l.color;ctx.font=l.size+'px "Microsoft YaHei",sans-serif';ctx.fillText(l.label,l.x,l.y)}
    }
    return {canvas,layers,refs:[...assets.keys()],missing:[...missing],states:model.states,state:model.state,raster};
  }finally{for(const bitmap of assets.values())bitmap.close()}
}
export async function references(db,query){
  const q=query.toLowerCase(),found=[];
  for(const p of db.layouts){
    try{
      const sheet=db.atlas.sheets.get(p);
      if(sheet&&!db.changes.has(p)){
        if(sheet.image.toLowerCase().includes(q)||sheet.regions.some(r=>r.p.toLowerCase().includes(q)||r.name.toLowerCase().includes(q)))found.push(p);
        continue;
      }
      const text=await (db.changes.get(p)||db.files.get(p)).text();
      let keys;
      if(/\.exml$/i.test(p)){
        const first=egret(text,'');
        keys=[first,...first.states.slice(1).map(s=>egret(text,s))].flatMap(s=>s.layers.map(l=>l.key));
      }else keys=cocos(text).layers.map(l=>l.key);
      if(keys.some(k=>k&&(String(k).toLowerCase().includes(q)||db.resolve(k,p)?.toLowerCase().includes(q))))found.push(p);
    }catch{ /* An unsupported scene does not prevent indexing the remaining layouts. */ }
  }
  return found;
}
