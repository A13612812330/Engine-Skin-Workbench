// libGDX TexturePacker data, top-left page coordinates. Views are derived sheets, never runtime scenes.
function parse(raw){
  const pages=[];
  for(const block of raw.trim().split(/\r?\n[ \t]*\r?\n/)){
    const lines=block.trim().split(/\r?\n/);
    const name=lines.shift().trim();
    if(!/\.(png|webp|jpe?g)$/i.test(name)||/[\\:]/.test(name)||name.split('/').some(s=>!s||s==='..'||s==='.'))continue;
    const page={name,regions:[]};let row=page;
    for(const line of lines){
      const val=line.trim(),k=val.indexOf(':');
      if(k<0){row={name:val};page.regions.push(row)}
      else{
        const key=val.slice(0,k),value=val.slice(k+1).trim();
        if(['rotate','xy','size','bounds','orig','offset','offsets','index'].includes(key))row[key]=value;
      }
    }
    if(page.regions.length)pages.push(page);
  }
  return pages;
}
const nums=s=>(s||'').split(',').map(Number);
const ident=s=>s.replace(/[^a-z0-9_\u4e00-\u9fff-]/gi,'_').slice(0,90);
export async function atlasIndex(files,warnings){
  const sheets=new Map(),sprites=new Map();
  for(const [path,file] of files){
    if(!/\.(atlas|pack)$/i.test(path)||file.size>4194304)continue;
    const dir=path.slice(0,path.lastIndexOf('/')+1);
    for(const page of parse(await file.text())){
      const image=dir+page.name;
      if(!files.has(image)){warnings.push(image);continue}
      const base=dir+ident(page.name.replace(/\.[^.]+$/,'')),layout=base+'.libgdx.exml';
      if(files.has(layout)||page.regions.length>2000||sprites.size+page.regions.length>20000){warnings.push(layout);continue}
      const regions=[];let W=0,H=0,area=0;
      for(const r of page.regions){
        const [x,y,w,h]=r.bounds?nums(r.bounds):[...nums(r.xy),...nums(r.size)];
        const rot=/^(true|90)$/i.test(r.rotate),pw=rot?h:w,ph=rot?w:h;
        if(![x,y,w,h].every(Number.isSafeInteger)||x<0||y<0||w<1||h<1||x+pw>8192||y+ph>8192||
           !/^(false|0|true|90)$/i.test(r.rotate||'0')||(area+=w*h)>64000000){warnings.push(path);continue}
        const id='r'+String(regions.length+1).padStart(4,'0')+'_'+ident(r.name);
        const key=base.slice(dir.length)+'.regions/'+id+'.png',p=dir+key;
        if(files.has(p)||sprites.has(p)){warnings.push(p);continue}
        W=Math.max(W,x+pw);H=Math.max(H,y+ph);
        regions.push({id,p,key,x,y,w,h,rot,pw,ph,name:r.name,index:r.index,orig:r.orig,offset:r.offset,offsets:r.offsets});
      }
      const [a,b]=nums(page.size);
      if(a>=W&&b>=H&&a<=8192&&b<=8192){W=a;H=b}
      else if(!page.size&&/\.png$/i.test(image)){
        const head=new DataView(await files.get(image).slice(0,24).arrayBuffer());
        if(head.byteLength===24&&head.getUint32(0)===0x89504e47){
          const width=head.getUint32(16),height=head.getUint32(20);
          if(width>=W&&height>=H&&width<=8192&&height<=8192){W=width;H=height}
        }
      }
      if(!regions.length||W*H>20000000){warnings.push(path);continue}
      const xml='<e:Skin xmlns:e="http://ns.egret.com/eui" width="'+W+'" height="'+H+'">\n'+
        regions.map(r=>'<e:Image id="'+r.id.replaceAll('-','_')+'" source="'+r.key+'" x="'+r.x+'" y="'+(r.y+(r.rot?r.w:0))+'" width="'+r.w+'" height="'+r.h+'"'+(r.rot?' rotation="-90"':'')+'/>').join('\n')+'\n</e:Skin>';
      files.set(layout,new Blob([xml],{type:'application/xml'}));
      const sheet={layout,image,path,regions,W,H};sheets.set(layout,sheet);
      for(const r of regions)sprites.set(r.p,sheet);
    }
  }
  async function decode(sheet){
    const src=await createImageBitmap(files.get(sheet.image));
    try{
      const c=document.createElement('canvas');
      const regions=sheet.regions;
      for(let n=0;n<regions.length;n+=12)await Promise.all(regions.slice(n,n+12).map(async r=>{
        if(files.has(r.p))return;
        if(r.x+r.pw>src.width||r.y+r.ph>src.height)throw Error('图集坐标超出图片范围 '+r.name);
        c.width=r.w;c.height=r.h;
        const g=c.getContext('2d');
        if(r.rot){g.translate(r.w,0);g.rotate(Math.PI/2)}
        g.drawImage(src,r.x,r.y,r.pw,r.ph,0,0,r.pw,r.ph);
        const blob=await new Promise(resolve=>c.toBlob(resolve,'image/png'));
        if(!blob)throw Error('图集读取失败 '+r.name);
        files.set(r.p,blob);
      }));
    }finally{src.close()}
  }
  async function ensure(p){
    const s=sheets.get(p)||sprites.get(p);if(!s)return;
    if(!s.ready)s.ready=decode(s).catch(err=>{s.ready=null;throw err});
    return s.ready;
  }
  return {sheets,sprites,ensure};
}
