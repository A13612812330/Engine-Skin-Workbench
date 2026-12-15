import {color,n} from './layout.js';
export function cocos(text){
  const data=JSON.parse(text);
  if(!Array.isArray(data)||!data.some(o=>o?.__type__==='cc.Node'))throw Error('需要 Creator 源工程的序列化节点，暂不解析编译后的场景');
  const ref=v=>Number.isInteger(v?.__id__)?data[v.__id__]:v;
  const components=node=>(node._components||[]).map(ref).filter(c=>c&&c._enabled!==false);
  const nodes=data.filter(o=>o?.__type__==='cc.Node');
  const root=nodes.find(o=>components(o).some(c=>c.__type__==='cc.Canvas'))||ref(data[0]?.data)||nodes.find(o=>!o._parent||ref(o._parent)?.__type__==='cc.Scene')||nodes[0];
  function bounds(o){
    const t=components(o).find(c=>c.__type__==='cc.UITransform')||o;
    return [n(t._contentSize?.width),n(t._contentSize?.height),n(t._anchorPoint?.x,.5),n(t._anchorPoint?.y,.5)];
  }
  const [rw,rh,ax,ay]=bounds(root),width=rw||750,height=rh||1334,layers=[],seen=new Set();
  function visit(o,px,py,sx,sy,depth){
    if(!o||o._active===false||seen.has(o))return;
    if(depth>100||seen.size>5000)throw Error('场景层级或节点数量超限');
    seen.add(o);
    const pos=o._lpos||o._position,trs=o._trs?.array,scale=o._lscale||o._scale;
    if(o!==root){
      px+=sx*n(pos?.x??trs?.[0]);py-=sy*n(pos?.y??trs?.[1]);
      sx*=n(scale?.x??trs?.[7],1);sy*=n(scale?.y??trs?.[8],1);
    }
    const [w,h,a,b]=bounds(o);
    const layer={x:px-w*sx*a,y:py-h*sy*(1-b),w:w*sx,h:h*sy,opacity:n(o._opacity,255)/255,id:o._name,depth,fields:{}};
    const rect=(components(o).find(c=>c.__type__==='cc.UITransform')||o)._contentSize;
    const coords=pos||trs;
    const map={width:[rect,'width'],height:[rect,'height']};
    if(o!==root&&coords){map.x=[coords,pos?'x':0];map.y=[coords,pos?'y':1]}
    for(const [k,[target,field]] of Object.entries(map))if(Number.isFinite(target?.[field]))layer.fields[k]=target[field];
    layer.edit=(key,value)=>{const [target,field]=map[key];target[field]=value;return JSON.stringify(data,null,2)};
    for(const c of components(o)){
      if(c.__type__==='cc.Sprite'&&c._spriteFrame)layers.push({...layer,name:'Sprite',key:ref(c._spriteFrame)?.__uuid__||o._name,natural:!w||!h});
      if(c.__type__==='cc.Label')layers.push({...layer,name:'Label',label:c._string??c._N$string??'',size:n(c._fontSize,24),color:color(c._color||o._color,'white')});
    }
    for(const child of o._children||[])visit(ref(child),px,py,sx,sy,depth+1);
  }
  visit(root,width*ax,height*(1-ay),1,1,0);
  if(!layers.length)throw Error('没有可预览的 Sprite 或 Label，可切换到图片列表');
  return {width,height,layers,states:[]};
}
