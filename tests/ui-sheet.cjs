// Synthetic artwork and intercepted image jobs only. No paid generation or personal assets.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process'),{setTimeout:delay}=require('node:timers/promises');
const {buildWorkbench}=require('../scripts/build-workbench.cjs'),zip=require('../scripts/workbench/public/vendor/fflate.js');
const root=path.resolve(__dirname,'..'),project=path.join(root,'.qa','sheet-'+Date.now()),port=4419,url='http://127.0.0.1:'+port+'/';
buildWorkbench({project,port});
const server=spawn(process.execPath,[path.join(project,'start.cjs')],{windowsHide:true,stdio:'ignore',env:{...process.env,ENGINE_SKIN_CODEX:path.join(__dirname,'fixtures/codex-mock.js')}});
async function main(){
 for(let n=0;n<100;n++){try{if((await fetch(url+'api/health')).ok)break}catch{}await delay(50)}
 const browser=await chromium.launch({channel:'msedge',headless:true}),p=await browser.newPage({viewport:{width:1600,height:1000},serviceWorkers:'block'});
 const id=k=>p.locator('#eng-'+k),errors=[],requests=[],images=new Map();p.setDefaultTimeout(25000);p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/api/codex/jobs',async route=>{
  const input=route.request().postDataJSON(),name='sheet-'+(requests.length+1);requests.push(input);
  const data=await p.evaluate(async preview=>{
   const source=await(await fetch(preview)).blob(),image=await createImageBitmap(source),c=document.createElement('canvas');c.width=image.width;c.height=image.height;
   const g=c.getContext('2d'),colors=['#ff0000','#00ff00','#0000ff','#ff00ff'];
   colors.forEach((color,i)=>{g.fillStyle=color;g.fillRect(i%2*c.width/2,Math.floor(i/2)*c.height/2,c.width/2,c.height/2)});
   image.close();return c.toDataURL().split(',')[1];
  },input.preview);
  images.set(name,Buffer.from(data,'base64'));await route.fulfill({json:{id:name,state:'queued'}});
 });
 await p.route('**/api/codex/jobs/**',route=>{
  const name=route.request().url().split('/jobs/')[1].split('/')[0];
  return route.request().url().endsWith('.png')?route.fulfill({contentType:'image/png',body:images.get(name)}):route.fulfill({json:{id:name,state:'completed',outputs:[{targetId:'concept'}]}});
 });
 try{
  await p.goto(url+'#engines');await id('global-generate').waitFor();
  const pictures=await p.evaluate(()=>Array.from({length:5},(_,i)=>{
   const c=document.createElement('canvas');c.width=16+i*4;c.height=12+i*4;const g=c.getContext('2d');g.fillStyle='#987654';g.fillRect(2,2,c.width-4,c.height-4);return c.toDataURL().split(',')[1];
  }));
  const paths=['assets/a.png','assets/b.png','assets/c.png','assets/d.png'],page='preview/start.exml',snapshot='snapshot.png';
  const rows=paths.map((key,i)=>({uid:'00000000-0000-4000-8000-'+String(i).padStart(12,'0'),local:key,paths:[key],label:key,source:'test',frames:[],format:'png'}));
  const files=Object.fromEntries(paths.map((key,i)=>[key,Buffer.from(pictures[i],'base64')]));files[snapshot]=Buffer.from(pictures[4],'base64');
  files[page]=Buffer.from('<e:Skin xmlns:e="http://ns.egret.com/eui" width="32" height="28"><e:Image source="../snapshot.png" width="32" height="28"/></e:Skin>');
  files['workstation.art.json']=Buffer.from(JSON.stringify({version:2,kind:'local-assets',base:'',rows,elementGroups:[{page,snapshot,items:rows.map((r,i)=>({uid:r.uid,name:'Element '+(i+1)}))}]}));
  const fixture=Buffer.from(zip.zipSync(files));
  await p.route('**/api/local-demo',r=>r.fulfill({contentType:'application/zip',headers:{'X-Demo-Name':'sheet-fixture','X-Demo-Entry':page},body:fixture}));
  await p.reload();await p.getByRole('button',{name:'整页元素一次生成',exact:true}).waitFor();
  await p.getByRole('button',{name:'整页元素一次生成',exact:true}).click();await p.waitForFunction(()=>!document.querySelector('#eng-sheet-generate').disabled);
  assert.equal(await p.locator('#eng-sheet-list input:checked').count(),4);await id('sheet-prompt').fill('Mock palette only');await id('sheet-generate').click();
  await p.waitForFunction(()=>document.querySelector('#eng-sheet').open&&!document.querySelector('#eng-sheet-apply').hidden&&!document.querySelector('#eng-sheet-apply').disabled,null,{timeout:60000});
  assert.equal(requests.length,1,'four elements must use exactly one image job');
  assert.equal(requests[0].designMode,'asset-sheet');assert.equal(requests[0].sheetCells.length,4);assert.equal(requests[0].references.length,1,'current page is a style reference');
  assert.match(await id('sheet-status').innerText(),/已自动拆分 4 张/);assert.equal(await p.locator('#eng-sheet-list input:checked').count(),4);
  await p.getByRole('button',{name:'放大原始素材 · Element 1',exact:true}).click();await p.waitForFunction(()=>document.querySelector('#eng-asset-preview-image').naturalWidth===16);await p.keyboard.press('Escape');assert(await id('sheet').isVisible());
  await id('sheet-apply').click();await p.waitForFunction(()=>!document.querySelector('#eng-sheet').open);await p.reload();
  await id('catalog').click();await id('art-filter').selectOption('changed');assert.equal(await p.locator('#eng-art-grid>button').count(),4);
  const download=p.waitForEvent('download');await id('art-export').click();const exported=zip.unzipSync(fs.readFileSync(await(await download).path()));assert.deepEqual(Object.keys(exported).sort(),paths);
  const pixels=await p.evaluate(async pairs=>Promise.all(pairs.map(async([path,b64])=>{
   const blob=await(await fetch('data:image/png;base64,'+b64)).blob(),img=await createImageBitmap(blob),c=document.createElement('canvas');c.width=img.width;c.height=img.height;const g=c.getContext('2d');g.drawImage(img,0,0);
   const result={path,width:img.width,height:img.height,corner:[...g.getImageData(0,0,1,1).data],center:[...g.getImageData(3,3,1,1).data]};img.close();return result;
  })),Object.entries(exported).map(([key,bytes])=>[key,Buffer.from(bytes).toString('base64')]));
  const colors=[[255,0,0,255],[0,255,0,255],[0,0,255,255],[255,0,255,255]];
  pixels.forEach((value,i)=>{assert.equal(value.width,16+i*4);assert.equal(value.height,12+i*4);assert.equal(value.corner[3],0,'original transparency retained');assert.deepEqual(value.center,colors[i],'each crop must match its own sheet cell')});
  await id('art-close').click();await p.getByRole('button',{name:'查看拆分并批量替换',exact:true}).click();
  await p.waitForFunction(()=>document.querySelectorAll('#eng-sheet-list input:disabled').length===4);assert(await id('sheet-apply').isDisabled(),'existing applied edits are protected');await id('sheet-close').click();
  await id('catalog').click();await id('art-batch-undo').click();await id('art-filter').selectOption('changed');assert.equal(await p.locator('#eng-art-grid>button').count(),0,'undo works after reload');await id('art-close').click();
  // Source change detection and invalid output geometry must fail without applying anything.
  const guards=await p.evaluate(async()=>{
   const {makeSheet,splitSheet}=await import('/element-sheet.js'),source=document.createElement('canvas');source.width=source.height=8;source.getContext('2d').fillRect(1,1,6,6);const original=await new Promise(r=>source.toBlob(r));
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await original.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
   const {meta,blob}=await makeSheet([{blob:original,key:'a',name:'A',format:'png',width:8,height:8,fingerprint:hash}]);
   const bad=document.createElement('canvas');bad.width=100;bad.height=1;const wrong=await new Promise(r=>bad.toBlob(r));let geometry=false,identity=false;
   try{await splitSheet(wrong,meta,new Map([['a',original]]))}catch(e){geometry=e.message.includes('宽高比')}
   try{await splitSheet(blob,meta,new Map([['a',new Blob(['different'])]]))}catch(e){identity=e.message.includes('原始素材已变化')}
   return {geometry,identity};
  });assert.deepEqual(guards,{geometry:true,identity:true});assert.equal(requests.length,1);assert.deepEqual(errors,[]);
  await p.screenshot({path:path.join(project,'passed.png')});console.log('PASS one job / four crops, correct colors and dimensions, alpha preserved, zoom, reload, export, conflict protection, persistent batch undo, invalid geometry/source rejection');
 }catch(error){await p.screenshot({path:path.join(project,'failure.png')});console.error('Fixture',project,'errors',errors,'status',await id('sheet-status').textContent());throw error}
 finally{await browser.close()}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1}).finally(()=>server.kill());
