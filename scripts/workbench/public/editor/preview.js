import {color,n} from '../plugins/layout.js';
const matrix=m=>({a:m.a,b:m.b,c:m.c,d:m.d,tx:m.e,ty:m.f});
function box(m,w,h){
  const pts=[[0,0],[w,0],[w,h],[0,h]].map(([x,y])=>m.transformPoint({x,y}));
  const xs=pts.map(p=>p.x),ys=pts.map(p=>p.y),x=Math.min(...xs),y=Math.min(...ys);
  return {x,y,width:Math.max(...xs)-x,height:Math.max(...ys)-y};
}
function drawImage(ctx,img,w,h,grid){
  const [x,y,a,b]=String(grid).split(',').map(Number);
  if(!(a>0&&b>0&&x>=0&&y>=0&&x+a<=img.width&&y+b<=img.height&&w>=img.width-a&&h>=img.height-b)){
    ctx.drawImage(img,0,0,w,h);return;
  }
  const X=[0,x,x+a,img.width],Y=[0,y,y+b,img.height];
  const U=[0,x,w-img.width+x+a,w],V=[0,y,h-img.height+y+b,h];
  for(let i=0;i<3;i++)for(let j=0;j<3;j++)if(X[i+1]>X[i]&&Y[j+1]>Y[j])
    ctx.drawImage(img,X[i],Y[j],X[i+1]-X[i],Y[j+1]-Y[j],U[i],V[j],U[i+1]-U[i],V[j+1]-V[j]);
}
export function draw(canvas,doc,state,all,hidden,temporary,images){
  const nodes=[],resources=new Set(),ctx=canvas.getContext('2d');
  const root=doc.documentElement,W=n(root.getAttribute('width'),720),H=n(root.getAttribute('height'),1280);
  if(W<1||H<1||W>8192||H>8192||W*H>20000000)throw Error('画布尺寸超限');
  canvas.width=W;canvas.height=H;
  let index=0;
  function visit(el,parent,depth){
    if(depth>80||index>6000)throw Error('图层层级或数量超限');
    const key=String(index++),attrs=Object.fromEntries(Array.from(el.attributes,a=>[a.name,a.value]));
    if(state)for(const [k,v] of Object.entries(attrs))if(k.endsWith('.'+state))attrs[k.slice(0,-state.length-1)]=v;
    Object.assign(attrs,temporary.get(key));
    const a=attrs,num=(k,d=0)=>n(a[k],d),pw=parent.width,ph=parent.height;
    const has=k=>a[k]!=null&&a[k]!=='',matches=k=>String(a[k]||'').split(',').map(s=>s.trim()).includes(state);
    const img=images.get(a.source),text=a.text??a.label,size=num('size',24);
    const dim=(k,total,fallback)=>String(a[k]).endsWith('%')?parseFloat(a[k])*total/100:num(k,fallback);
    const width=depth?dim('width',pw,has('percentWidth')?num('percentWidth')*pw/100:has('left')&&has('right')?pw-num('left')-num('right'):img?.width||(text?size*String(text).length:pw)):W;
    const height=depth?dim('height',ph,has('percentHeight')?num('percentHeight')*ph/100:has('top')&&has('bottom')?ph-num('top')-num('bottom'):img?.height||(text?size*1.25:ph)):H;
    const x=has('horizontalCenter')?(pw-width)/2+num('horizontalCenter'):has('left')?num('left'):has('right')?pw-width-num('right'):num('x');
    const y=has('verticalCenter')?(ph-height)/2+num('verticalCenter'):has('top')?num('top'):has('bottom')?ph-height-num('bottom'):num('y');
    const rotation=num('rotation'),scaleX=num('scaleX',1),scaleY=num('scaleY',1),alpha=num('alpha',1),anchorOffsetX=num('anchorOffsetX'),anchorOffsetY=num('anchorOffsetY');
    const local=new DOMMatrix().translate(x,y).rotate(rotation).skewX(num('skewX')).skewY(num('skewY')).scale(scaleX,scaleY).translate(-anchorOffsetX,-anchorOffsetY);
    const world=parent.world.multiply(local);
    const visible=parent.visible&&!hidden.has(key)&&String(a.visible)!=='false'&&alpha>0&&(all||((!has('includeIn')||matches('includeIn'))&&!matches('excludeFrom')))&&!['Declarations','states','State'].includes(el.localName);
    const properties={...a,x,y,width,height,rotation,scaleX,scaleY,alpha,anchorOffsetX,anchorOffsetY,skewX:num('skewX'),skewY:num('skewY'),visible:String(a.visible)!=='false',touchEnabled:String(a.touchEnabled)!=='false'};
    nodes.push({key,visible,properties,x,y,width,height,rotation,scaleX,scaleY,alpha,parentWidth:pw,parentHeight:ph,
      matrix:matrix(world),parentMatrix:matrix(parent.world),bounds:box(world,width,height),layoutBounds:box(local,width,height)});
    ctx.save();ctx.setTransform(world);ctx.globalAlpha*=Math.min(1,Math.max(0,alpha));
    if(visible){
      if(a.source)resources.add(a.source);
      if(img)drawImage(ctx,img,width,height,a.scale9Grid);
      if(el.localName==='Rect'){
        ctx.save();ctx.fillStyle=color(a.fillColor,'#fff');ctx.globalAlpha*=num('fillAlpha',1);ctx.fillRect(0,0,width,height);ctx.restore();
        if(num('strokeWeight')){ctx.lineWidth=num('strokeWeight');ctx.strokeStyle=color(a.strokeColor,'#000');ctx.strokeRect(0,0,width,height)}
      }
      if(text){
        ctx.font=(a.italic==='true'?'italic ':'')+(a.bold==='true'?'bold ':'')+size+'px '+(a.fontFamily||'Microsoft YaHei');
        ctx.textBaseline='top';ctx.textAlign=a.textAlign||'left';ctx.fillStyle=color(a.textColor,'#fff');
        const lines=String(text).split('\n'),h=size+num('lineSpacing');
        const tx=a.textAlign==='center'?width/2:a.textAlign==='right'?width:0;
        const ty=a.verticalAlign==='middle'?(height-lines.length*h)/2:a.verticalAlign==='bottom'?height-lines.length*h:0;
        lines.forEach((line,i)=>ctx.fillText(line,tx,ty+i*h));
      }
    }
    for(const child of el.children)visit(child,{world,visible,width,height},depth+1);
    ctx.restore();
  }
  visit(root,{width:W,height:H,world:new DOMMatrix(),visible:true},0);
  return {nodes,resourceNames:[...resources]};
}
