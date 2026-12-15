// Both examples go through the same parsers as imported files.
function art(w,h,draw){
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const g=c.getContext('2d');
  function path(d,fill){g.fillStyle=fill;g.fill(new Path2D(d))}
  function circle(x,y,r,fill){g.fillStyle=fill;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill()}
  draw(g,path,circle);
  return new Promise(resolve=>c.toBlob(resolve));
}
async function harbor(dusk){
  return art(800,600,(g,path,circle)=>{
    const sky=g.createLinearGradient(0,0,0,390);
    for(const [i,c] of (dusk?['#27275d','#93689c','#ffb584']:['#499da8','#a2d4c7','#ffe2a1']).entries())sky.addColorStop(i/2,c);
    g.fillStyle=sky;g.fillRect(0,0,800,600);
    circle(543,213,135,'#fff4ce23');circle(543,213,108,'#fff4ce38');circle(543,213,86,'#fff5c8');
    for(let i=0;i<24;i++)circle((129*i)%800,(41*i)%170,1+i%3,'#fff5d899');
    for(const [x,y,s] of [[50,166,1],[328,105,.6],[610,206,1.2],[340,260,.7]]){
      g.save();g.translate(x,y);g.scale(s,s);
      path('M0 0 Q25 -16 53 -13 Q88 -68 126 -18 Q154 -22 168 -6 L228 0Z','#fffae277');g.restore();
    }
    path('M0 282L120 312L226 236L370 326L420 302L512 345L721 242L800 288V410H0Z',dusk?'#a87993':'#83b5ae');
    path('M0 310L260 358L350 314L474 367L672 322L746 268L800 277V415H0Z',dusk?'#694f81':'#538e92');
    const ocean=g.createLinearGradient(0,370,0,600);
    ocean.addColorStop(0,dusk?'#9b83ac':'#62c6c2');ocean.addColorStop(1,dusk?'#191938':'#0d4156');
    g.fillStyle=ocean;g.fillRect(0,369,800,231);
    for(let i=0;i<115;i++){
      const x=(i*191)%800,y=371+(i*67)%205;
      g.fillStyle=Math.abs(x-543)<64?'#ffdf9d99':'#c0f4e755';g.fillRect(x,y,7+i%45,2+i%3);
    }
    path('M138 434L214 351L315 350L380 398L433 408L460 448H74Z','#174b5d');
    path('M105 438L206 344L305 336L398 408L320 386L281 422L247 376L186 430Z','#32837b');
    path('M201 350L223 174H282L304 350Z','#fff0c2');
    path('M218 215L287 215L293 265L212 265Z','#ed6b46');
    path('M263 174H282L304 350H276Z','#44234c30');
    path('M235 350V314Q251 291 267 314V350Z M211 171H293V184H211Z M221 170V126H284V170Z','#153754');
    path('M229 164V134H246V164Z M253 164V134H276V164Z','#ffdb78');
    path('M207 128L252 91L297 128Z','#ce533a');circle(252,92,6,'#ffe5a3');
    for(const [x,y,s] of [[100,397,.9],[160,374,1.35],[326,374,.87],[374,395,.6],[40,420,1.3],[754,460,1.9],[698,495,1.3]]){
      g.save();g.translate(x,y);g.scale(s,s);
      path('M0 0L-36 0L-18 -35L-30 -35L-12 -68L-21 -68L0 -121L22 -66L12 -66L32 -32L19 -32L38 0Z','#123f4f');g.restore();
    }
    for(const [x,y] of [[365,171],[410,157],[466,225]])path('M'+x+' '+y+'q14 -2 20 5q7 -12 25 -12q-17 6 -23 20Z','#24445a');
    path('M0 412Q126 392 196 491L312 530L604 535Q698 416 800 445V600H0Z',dusk?'#181931':'#103a49');
    g.fillStyle='white';g.font='bold 34px "Microsoft YaHei"';g.fillText(dusk?'暮色航道':'晴空海岸',42,515);
    g.font='18px "Segoe UI"';g.fillStyle='#d3efeb';g.fillText('CHAPTER   0'+(dusk?'2':'1')+'    /    LIGHTHOUSE BAY',44,554);
  });
}
export async function samples(){
  const files=new Map();
  const put=(k,v)=>files.set(k,v instanceof Blob?v:new Blob([typeof v==='string'?v:JSON.stringify(v)]));
  const badge=await art(112,112,(g,path,circle)=>{
    circle(56,58,50,'#192b46');circle(56,54,49,'#ffe7a3');circle(56,54,42,'#b67737');circle(56,54,38,'#22677a');
    path('M56 13L66 45L96 54L66 62L56 95L46 62L16 54L46 45Z','#fff4bb');
    path('M56 13V54L66 45Z M96 54H56L66 62Z M56 95V54L46 62Z M16 54H56L46 45Z','#e8ac4a');circle(56,54,6,'white');
  });
  put('egret/resource/assets/shore.png',await harbor(false));
  put('egret/resource/assets/compass.png',badge);
  put('egret/resource/skins/CoastSkin.exml','<e:Skin xmlns:e="http://ns.egret.com/eui" width="800" height="600" states="normal,compact"><e:Image source="shore_png" width="800" height="600"/><e:Image source="compass_png" width="98" height="98" x="660" y="463" includeIn="normal"/></e:Skin>');
  const ids=['a4496705-dae3-4c8d-adeb-01ef4b2b9871','32d2cde6-44d5-4165-a68c-b2b23a31df1b'];
  put('creator/assets/night.png',await harbor(true));put('creator/assets/guide.png',badge);
  ids.forEach((uuid,i)=>put('creator/assets/'+(i?'guide':'night')+'.png.meta',{uuid,subMetas:{f9941:{uuid:uuid+'@f9941'}}}));
  const ref=__id__=>({__id__}),sprite=i=>({__type__:'cc.Sprite',_spriteFrame:{__uuid__:ids[i]+'@f9941'}});
  const rect=(width,height)=>({__type__:'cc.UITransform',_contentSize:{width,height}});
  put('creator/assets/Dusk.prefab',[{__type__:'cc.Prefab',data:ref(1)},
    {__type__:'cc.Node',_name:'Dusk',_components:[ref(2),ref(3)],_children:[ref(4)]},rect(800,600),sprite(0),
    {__type__:'cc.Node',_name:'Guide',_lpos:{x:309,y:-212},_components:[ref(5),ref(6)]},rect(98,98),sprite(1)]);
  return files;
}
