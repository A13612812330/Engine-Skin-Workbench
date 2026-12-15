import {draw as render} from './preview.js';
import {leaf,group} from '../engine-model.js';

// Use editor coordinates for layout. Keep the Creator object table, UUIDs and
// component references intact and project only representable edits back to JSON.
function creator(raw){
  const data=JSON.parse(raw),ref=r=>Number.isInteger(r?.__id__)?data[r.__id__]:r;
  const comps=o=>(o._components||[]).map(ref).filter(Boolean);
  const component=(o,k)=>comps(o).find(c=>c.__type__==='cc.'+k);
  const bounds=o=>component(o,'UITransform')||o;
  const candidates=data.filter(o=>o?.__type__==='cc.Node');
  const root=candidates.find(o=>component(o,'Canvas'))||ref(data[0]?.data)||candidates.find(o=>!o._parent||ref(o._parent)?.__type__==='cc.Scene')||candidates[0];
  const ns='http://ns.egret.com/eui',doc=document.implementation.createDocument(ns,'e:Skin');
  const seen=new Map(),names=new Set();
  function visit(o,parent,depth){
    if(!o||seen.has(o))return;
    if(depth>100||seen.size>5000)throw Error('场景过大');
    const i=data.indexOf(o),t=bounds(o),size=t._contentSize||{},a=t._anchorPoint||{};
    const w=size.width||(!depth?750:0),h=size.height||(!depth?1334:0);
    const sprite=component(o,'Sprite'),label=component(o,'Label');
    const node=depth?doc.createElementNS(ns,'e:'+(sprite?'Image':label?'Label':'Group')):doc.documentElement;
    if(parent)parent.node.append(node);
    const pos=o._lpos||o._position,trs=o._trs?.array,s=o._lscale||o._scale;
    const x0=parent?parent.w*parent.ax:0,y0=parent?parent.h*(1-parent.ay):0;
    let name=String(o._name||'Node').replace(/[^a-zA-Z0-9_\u4e00-\u9fa5]/g,'_');
    if(!name||/^\d/.test(name))name='node_'+name;
    while(names.has(name))name+='_';
    names.add(name);
    const fields={id:name,creatorIndex:i,width:w,height:h,visible:o._active!==false,alpha:(o._opacity??255)/255};
    if(depth)Object.assign(fields,{x:x0+(pos?.x??trs?.[0]??0),y:y0-(pos?.y??trs?.[1]??0),
      anchorOffsetX:w*(a.x??.5),anchorOffsetY:h*(1-(a.y??.5)),scaleX:s?.x??trs?.[7]??1,scaleY:s?.y??trs?.[8]??1});
    if(sprite)fields.source=ref(sprite._spriteFrame)?.__uuid__||'';
    if(label)Object.assign(fields,{text:label._string??label._N$string??'',size:label._fontSize??24});
    for(const [k,v] of Object.entries(fields))node.setAttribute(k,String(v));
    const row={node,i,o,w,h,ax:a.x??.5,ay:a.y??.5,fields,parent};
    seen.set(o,row);
    for(const child of o._children||[])visit(ref(child),row,depth+1);
  }
  visit(root,null,0);
  const xml=new XMLSerializer().serializeToString(doc);
  function encode(edited){
    const output=structuredClone(data),lookup=new Map([...seen.values()].map(row=>[row.i,row]));
    const xmlDoc=new DOMParser().parseFromString(edited,'application/xml');
    const nodes=[...xmlDoc.querySelectorAll('*')];
    const ids=nodes.map(el=>Number(el.getAttribute('creatorIndex')));
    if(nodes.length!==seen.size||new Set(ids).size!==nodes.length||nodes.some(el=>!el.hasAttribute('creatorIndex')))
      throw Error('Cocos 暂不支持增加或删除节点，请撤销后重试');
    for(const [j,el] of nodes.entries()){
      const row=lookup.get(ids[j]);
      if(!row||row.parent?.i!==(el.parentElement?+el.parentElement.getAttribute('creatorIndex'):undefined))throw Error('Cocos 不支持改变节点父级');
      const {i,o,fields:f,parent}=row,out=output[i];
      const vals=Object.fromEntries([...el.attributes].map(a=>[a.name,a.value]));
      const changed=k=>String(f[k])!==vals[k]&&!(vals[k]===undefined&&f[k]===undefined);
      const num=k=>Number(vals[k]??f[k]);
      const target=obj=>output[data.indexOf(obj)];
      const t=target(bounds(o)),rect=t._contentSize;
      for(const k of new Set([...Object.keys(vals),...Object.keys(f)])){
        if(k.startsWith('xmlns')||!changed(k))continue;
        if(!(k in f)||k==='creatorIndex'||k==='source')throw Error('Cocos 暂无法回写 '+k+'，请撤销对应修改');
        if(k==='id'){out._name=vals.id||o._name;continue}
        if(k==='visible'){out._active=vals.visible!=='false';continue}
        if(k==='text'||k==='size'){
          const label=target(component(o,'Label'));
          label[k==='size'?'_fontSize':'_string' in label?'_string':'_N$string']=k==='size'?num(k):vals[k]||'';continue;
        }
        if(!Number.isFinite(num(k)))throw Error('请输入有效数字');
        if(k==='width'||k==='height'){if(!rect)throw Error('节点缺少尺寸组件');rect[k]=num(k)}
        else if(k==='alpha'){
          if('_opacity' in o)out._opacity=Math.round(num(k)*255);
          else throw Error('此节点没有可写的 opacity 属性');
        }else if(k==='x'||k==='y'||k==='scaleX'||k==='scaleY'){
          const scale=k.startsWith('scale'),axis=k.toLowerCase().at(-1);
          const p=scale?out._lscale||out._scale:out._lpos||out._position;
          const parentElement=el.parentElement;
          const parentW=+parentElement.getAttribute('width'),parentH=+parentElement.getAttribute('height');
          const ox=parent.parent?+parentElement.getAttribute('anchorOffsetX'):parentW*parent.ax;
          const oy=parent.parent?+parentElement.getAttribute('anchorOffsetY'):parentH*(1-parent.ay);
          const v=scale?num(k):axis==='x'?num(k)-ox:oy-num(k);
          if(p)p[axis]=v;
          else if(out._trs?.array)out._trs.array[(scale?7:0)+(axis==='y'?1:0)]=v;
          else if(scale)out._lscale={__type__:'cc.Vec3',x:1,y:1,z:1,[axis]:v};
          else out._lpos={__type__:'cc.Vec3',x:0,y:0,z:0,[axis]:v};
        }
      }
      if(['anchorOffsetX','anchorOffsetY','width','height'].some(changed)&&parent&&num('width')&&num('height')){
        t._anchorPoint={...t._anchorPoint,__type__:'cc.Vec2',x:num('anchorOffsetX')/num('width'),y:1-num('anchorOffsetY')/num('height')};
      }
      if(el.children.length){
        const order=[...el.children].map(c=>Number(c.getAttribute('creatorIndex')));
        const byId=new Map(o._children.map(v=>[v.__id__,v]));
        if(order.every(id=>byId.has(id))&&order.length===byId.size)out._children=order.map(id=>byId.get(id));
      }
    }
    return new Blob([JSON.stringify(output,null,2)],{type:'application/json'});
  }
  return {xml,encode};
}
export function layoutBridge(host,callbacks){
  let context={},source,db,path,cache=new Map(),epoch=0,session=crypto.randomUUID();
  const byName=new Map();
  const file=p=>db.changes.get(p)||db.files.get(p);
  const resolve=name=>db.images.includes(name)?name:db.resolve(name,path);
  function resource(name){
    const p=resolve(name);
    if(!p||!file(p))return {name,missing:true};
    const blob=file(p);
    if(!cache.has(blob))cache.set(blob,URL.createObjectURL(blob));
    return {name,url:cache.get(blob),path:p,type:'image'};
  }
  function payload(xml){
    const doc=new ExmlDocument(xml),names=new Set();
    for(const el of doc.nodes)for(const attr of el.attributes)if(attr.name.split('.')[0]==='source')names.add(attr.value);
    return {projectId:context.projectId,pack:context.pack,name:context.name,
      skins:[{name:context.name,pack:context.pack,path,xml,canEdit:true,revision:session}],
      resources:[...names].map(resource)};
  }
  async function open(name){
    const target=context.skins.find(s=>s.name===name);
    if(target&&target.path!==path)await callbacks.navigate(target.path);
  }
  async function api(url,options){
    const {pathname,searchParams:q}=new URL(url,location.origin);
    const xml=options?.body&&JSON.parse(options.body).xml;
    if(pathname==='/api/exml/preview')return payload(xml);
    if(pathname==='/api/exml/save'){
      const blob=source.encode(xml);
      const prior=db.changes.get(path);
      db.changes.set(path,blob);
      try{await callbacks.saved()}
      catch(error){if(prior)db.changes.set(path,prior);else db.changes.delete(path);throw error}
      context.data=payload(xml);
      return {revision:session,path,backup:''};
    }
    if(pathname==='/api/exml/resources'||pathname==='/api/assets'){
      const term=(q.get('q')||'').toLowerCase(),start=Number(q.get('offset'))||0;
      const rows=db.images.filter(p=>p.toLowerCase().includes(term));
      const batch=rows.slice(start,start+80);
      for(const p of batch)await db.atlas.ensure(p);
      const resources=batch.map(resource);
      return {resources,assets:resources,total:rows.length,limit:80};
    }
    if(pathname==='/api/exml')return context.data.skins[0];
    throw Error('未支持的编辑请求');
  }
  async function prepare(data){
    const token=++epoch;
    const rows=await Promise.all(data.resources.filter(r=>!r.missing).map(async r=>{
      const image=new Image();image.src=r.url;
      try{await image.decode();return [r.name,image]}catch{return null}
    }));
    if(token===epoch){byName.clear();for(const row of rows)if(row)byName.set(...row)}
  }
  window.SkinViewerContext=()=>context;
  window.publishViewerResources=()=>{};
  window.station={api,prepare,open,dirty:callbacks.dirty,suspended:callbacks.suspended,
    async exportLayout(xml){await callbacks.exportLayout(source.encode(xml))},
    draw(canvas,doc,state,all,hidden,temporary){
      const result=render(canvas,doc,state,all,hidden,temporary,byName);
      callbacks.rendered(result.resourceNames.map(resolve).filter(Boolean),canvas,result.nodes);
      return result;
    }};
  return {
    dispose(){
      epoch++;for(const src of cache.values())URL.revokeObjectURL(src);
      cache.clear();byName.clear();
    },
    async show(database,p,projectName,revision){
      if(db!==database||path!==p){
        for(const url of cache.values())URL.revokeObjectURL(url);
        cache.clear();byName.clear();epoch++;
      }
      db=database;path=p;session=revision;
      const raw=await file(p).text(),egret=/\.exml$/i.test(p);
      source=egret?{xml:raw,encode:xml=>new Blob([xml],{type:'application/xml'})}:creator(raw);
      const name=leaf(p).replace(/\.exml$/i,'');
      context={projectId:callbacks.projectKey+':'+revision,projectName,name,creator:!egret,pack:group(p),subtitle:db.atlas.sheets.has(p)?'libGDX · 图集坐标 · 衍生布局':group(p)+' · '+(egret?'EXML 皮肤':'源节点 · 画布坐标'),
        skins:db.layouts.map(path=>({path,name:leaf(path).replace(/\.exml$/i,''),canEdit:true}))};
      context.data=payload(source.xml);
      await ExmlEditor.loadViewer();ExmlEditor.updateEntry();
      document.getElementById('eeStateBar').hidden=false;
      document.getElementById('eeStateBar').title=egret?'':'Creator 节点没有 EXML 状态';
    },
    refresh(){if(ExmlEditor.editingPath===path)ExmlEditor.refreshResources(payload(ExmlEditor.xml))},
    encode(){return source.encode(ExmlEditor.xml)}
  };
}
