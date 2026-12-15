import {color,n} from './layout.js';
export function egret(text,state){
  if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error('不解析外部 XML 声明');
  const xml=new DOMParser().parseFromString(text,'application/xml'),root=xml.documentElement;
  if(xml.querySelector('parsererror')||root.localName!=='Skin')throw Error('EXML 格式不完整，请选择其他皮肤');
  const states=(root.getAttribute('states')||'').split(',').map(x=>x.trim()).filter(Boolean);
  state=states.includes(state)?state:states[0]||'';
  const width=n(root.getAttribute('width'),750),height=n(root.getAttribute('height'),1334),layers=[];
  function visit(el,ox,oy,pw,ph,depth){
    if(depth>64||layers.length>5000)throw Error('界面层级或控件数量超限');
    const get=k=>el.getAttribute(k+'.'+state)??el.getAttribute(k);
    const matches=k=>(get(k)||'').split(',').map(s=>s.trim()).includes(state);
    if(get('visible')==='false'||(get('includeIn')&&!matches('includeIn'))||(get('excludeFrom')&&matches('excludeFrom')))return;
    const dim=(s,max,d)=>s?.endsWith('%')?max*n(s.slice(0,-1))/100:n(s,d);
    const w=dim(get('width'),pw,pw-n(get('left'))-n(get('right'))),h=dim(get('height'),ph,ph-n(get('top'))-n(get('bottom')));
    const x=ox+(get('horizontalCenter')!=null?(pw-w)/2+n(get('horizontalCenter')):get('right')!=null&&get('left')==null?pw-w-n(get('right')):n(get('left')??get('x')));
    const y=oy+(get('verticalCenter')!=null?(ph-h)/2+n(get('verticalCenter')):get('bottom')!=null&&get('top')==null?ph-h-n(get('bottom')):n(get('top')??get('y')));
    const layer={x,y,w,h,rotation:n(get('rotation')),opacity:n(get('alpha'),1),name:el.localName,id:get('id'),depth};
    layer.edit=(key,value)=>{
      const attr=get(key+'.'+state)!=null?key+'.'+state:key;
      el.setAttribute(attr,String(value));
      return new XMLSerializer().serializeToString(xml);
    };
    layer.fields=Object.fromEntries(['x','y','width','height','alpha','text','size'].filter(k=>get(k)!=null&&
      (k==='text'||Number.isFinite(+get(k)))).map(k=>[k,get(k)]));
    if(get('source'))layers.push({...layer,key:get('source'),natural:!get('width')&&!get('height')&&!get('left')&&!get('right')});
    if(el.localName==='Rect')layers.push({...layer,fill:color(get('fillColor'),'#fff')});
    if(get('text'))layers.push({...layer,label:get('text'),size:n(get('size'),24),color:color(get('textColor'),'white')});
    for(const child of el.children)visit(child,x,y,w,h,depth+1);
  }
  for(const child of root.children)visit(child,0,0,width,height,0);
  return {width,height,states,state,layers};
}
