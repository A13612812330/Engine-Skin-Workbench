// Optional Playwright regression. No real image generation or remote assets.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process'),{setTimeout:delay}=require('node:timers/promises');
const {buildWorkbench}=require('../scripts/build-workbench.cjs'),zip=require('../scripts/workbench/public/vendor/fflate.js');
const root=path.resolve(__dirname,'..'),project=path.join(root,'.qa','fold-'+Date.now()),port=4417,url='http://127.0.0.1:'+port+'/';
buildWorkbench({project,port});
const server=spawn(process.execPath,[path.join(project,'start.cjs')],{windowsHide:true,stdio:'ignore',env:{...process.env,ENGINE_SKIN_CODEX:path.join(__dirname,'fixtures/codex-mock.js')}});
async function main(){
 for(let i=0;i<100;i++){try{if((await fetch(url+'api/health')).ok)break}catch{}await delay(50)}
 const browser=await chromium.launch({channel:'msedge',headless:true}),p=await browser.newPage({viewport:{width:1600,height:1000},serviceWorkers:'block'});
 p.setDefaultTimeout(25000);const errors=[],requests=[],images=new Map();p.on('pageerror',e=>errors.push(e.message));
 const id=k=>p.locator('#eng-'+k),art=k=>id('art-'+k),cards=p.locator('#eng-art-grid>button');
 await p.route('**/api/codex/jobs',async route=>{
  const input=route.request().postDataJSON(),name='mock-'+(requests.length+1);requests.push(input);
  const data=await p.evaluate(preview=>new Promise(async resolve=>{const img=new Image();img.src=preview;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;c.getContext('2d').fillRect(0,0,c.width,c.height);resolve(c.toDataURL().split(',')[1])}),input.preview);
  images.set(name,Buffer.from(data,'base64'));await route.fulfill({json:{id:name,state:'queued'}});
 });
 await p.route('**/api/codex/jobs/**',route=>{
  const name=route.request().url().split('/jobs/')[1].split('/')[0];
  return route.request().url().endsWith('.png')?route.fulfill({contentType:'image/png',body:images.get(name)}):route.fulfill({json:{id:name,state:'completed',outputs:[{targetId:'concept'}]}});
 });
 try{
  await p.goto(url+'#engines');await p.locator('#eeLayers .ee-layer-label').first().waitFor();
  const pictures=await p.evaluate(()=>Array.from({length:40},(_,i)=>{const c=document.createElement('canvas');c.width=c.height=16;const g=c.getContext('2d');g.fillStyle=`rgb(${i*5},${i*3},${i*2})`;g.fillRect(0,0,16,16);return c.toDataURL().split(',')[1]}));
  const paths=['folderA/coin.png','folderB/coin.png','folderC/coin.png','folderD/collision.png',...Array.from({length:37},(_,i)=>'filler/item-'+i+'.png')];
  const rows=paths.map((key,i)=>({uid:'00000000-0000-4000-8000-'+String(i).padStart(12,'0'),local:key,paths:[key],label:key,source:key.split('/')[0],frames:[],format:'png',...(i<4?{digestHint:'a'.repeat(32)+'-100'}:{})}));
  const files=Object.fromEntries(paths.map((key,i)=>[key,Buffer.from(pictures[i<3?0:i-2],'base64')]));
  files['workstation.art.json']=Buffer.from(JSON.stringify({version:2,kind:'local-assets',base:'',rows}));
  const fixtureZip=Buffer.from(zip.zipSync(files));
  await p.route('**/api/local-demo',r=>r.fulfill({contentType:'application/zip',headers:{'X-Demo-Name':'fold-fixture.zip','X-Demo-Entry':paths[0]},body:fixtureZip}));
  await p.reload();await p.waitForFunction(()=>document.querySelector('#eng-project').textContent==='fold-fixture.zip');await id('catalog').click();
  assert.match(await art('status').innerText(),/共 41 张/);await art('next').click();assert.equal(await cards.count(),5);
  await art('collapse').check();assert.match(await art('status').innerText(),/匹配 41 张 · 显示 38 项 · 隐藏 3 张/);
  await art('next').click();assert.equal(await cards.count(),2);await art('prev').click();assert.equal(await cards.count(),36);assert.match(await cards.first().innerText(),/已折叠 · 4 张候选/);
  await cards.first().click();await art('members').selectOption('folderC/coin.png');assert.equal(await art('name').innerText(),'folderC/coin.png');
  await art('expand').click();assert.match(await art('status').innerText(),/显示 41 项/);await art('expand').click();assert.match(await art('status').innerText(),/显示 38 项/);
  await art('query').fill('folderB/coin');assert.match(await art('status').innerText(),/匹配 1 张 · 显示 1 项/);assert.equal(await art('name').innerText(),'folderB/coin.png');
  await art('query').fill('');await art('group').selectOption('folderC');assert.equal(await art('name').innerText(),'folderC/coin.png');assert.equal(await cards.count(),1);await art('group').selectOption('');
  await art('query').fill('folderA/coin');await art('file').setInputFiles({name:'edit.png',mimeType:'image/png',buffer:Buffer.from(pictures[39],'base64')});
  await p.waitForFunction(()=>document.querySelector('#eng-art-status').textContent.includes('已保存替换'));await art('query').fill('');
  assert.match(await art('status').innerText(),/显示 39 项 · 隐藏 2 张/);assert.match(await cards.first().innerText(),/已替换/);
  await art('filter').selectOption('changed');assert.equal(await cards.count(),1);await art('filter').selectOption('local');assert.match(await art('status').innerText(),/显示 39 项/);
  await p.reload();await id('catalog').click();assert(await art('collapse').isChecked());assert.match(await art('status').innerText(),/显示 39 项/);
  await art('close').click();await id('global-generate').click();assert(await id('global-dedup').isChecked());
  await id('global-all').uncheck();await p.locator('#eng-global-list label').filter({has:p.getByText('folderB/coin.png',{exact:true})}).locator('input').check();
  await id('global-prompt').fill('Mock fixture only');await id('global-confirm').click();
  await p.waitForFunction(()=>document.querySelector('#eng-global-progress').textContent.includes('已完成'),null,{timeout:60000});
  assert.equal(requests.length,2,'two actual contents in one hint group must generate twice');
  await id('global-apply').click();assert.equal(await p.locator('#eng-global-list input:checked').count(),3);
  const collision=p.locator('#eng-global-list .global-item').filter({has:p.getByText('folderD/collision.png',{exact:true})});
  const original=collision.getByRole('button',{name:'放大原始素材 · folderD/collision.png',exact:true});
  await original.click();await p.waitForFunction(()=>document.querySelector('#eng-asset-preview-image').naturalWidth===16);
  assert.match(await id('asset-preview-title').innerText(),/原始素材.*collision/);
  const originalBytes=await id('asset-preview-image').evaluate(async img=>Array.from(new Uint8Array(await(await fetch(img.src)).arrayBuffer())));
  assert.deepEqual(Buffer.from(originalBytes),Buffer.from(pictures[1],'base64'));
  await id('asset-preview-actual').click();assert.equal(await id('asset-preview-image').evaluate(img=>img.width),16);
  await id('asset-preview-more').click();assert.equal(await id('asset-preview-image').evaluate(img=>img.width),24);
  await p.keyboard.press('Escape');assert(await id('global').isVisible());
  await collision.getByRole('button',{name:'放大生成结果 · folderD/collision.png',exact:true}).click();
  assert.match(await id('asset-preview-title').innerText(),/生成结果/);await id('asset-preview-close').click();
  await id('global-confirm').click();
  await p.waitForFunction(()=>!document.querySelector('#eng-global').open);await id('catalog').click();
  await art('filter').selectOption('changed');assert.equal(await cards.count(),4,'three targets applied, independent prior edit kept');
  const download=p.waitForEvent('download');await art('export').click();const patch=zip.unzipSync(fs.readFileSync(await(await download).path()));
  assert.deepEqual(Buffer.from(patch['folderA/coin.png']),Buffer.from(pictures[39],'base64'));
  assert.equal(Object.keys(patch).length,4);assert.deepEqual(errors,[]);
  await art('close').click();await id('global-apply').click();
  await p.getByRole('button',{name:'放大原始素材 · folderD/collision.png',exact:true}).click();
  const afterBytes=await id('asset-preview-image').evaluate(async img=>Array.from(new Uint8Array(await(await fetch(img.src)).arrayBuffer())));
  assert.deepEqual(Buffer.from(afterBytes),Buffer.from(pictures[1],'base64'),'original remains viewable after applying');
  await id('asset-preview-close').click();
  await p.getByRole('button',{name:'放大当前图片（将被替换） · folderD/collision.png',exact:true}).click();
  const currentBytes=await id('asset-preview-image').evaluate(async img=>Array.from(new Uint8Array(await(await fetch(img.src)).arrayBuffer())));
  assert.deepEqual(Buffer.from(currentBytes),Buffer.from(patch['folderD/collision.png']));await id('asset-preview-close').click();await id('global-close').click();
  const remoteId='00000000-0000-4000-8000-999999999999',remotePath='assets/test/native/00/'+remoteId+'.abcdef.png';
  const remoteZip=Buffer.from(zip.zipSync({'placeholder.png':Buffer.from(pictures[0],'base64'),'workstation.art.json':Buffer.from(JSON.stringify({version:2,base:'https://assets.invalid/',rows:[{uid:remoteId,label:'Online asset',source:'test',paths:[remotePath],frames:[],format:'png'}]}))}));
  await p.route('**/api/local-demo',r=>r.fulfill({contentType:'application/zip',headers:{'X-Demo-Name':'remote-fixture','X-Demo-Entry':'placeholder.png'},body:remoteZip}));
  let failOriginal=false,originalReads=0;
  await p.route('**/api/play/edit-source',r=>{originalReads++;return failOriginal?r.fulfill({status:503,json:{error:'fixture offline'}}):r.fulfill({contentType:'image/png',body:Buffer.from(pictures[1],'base64')})});
  await p.reload();await p.waitForFunction(()=>document.querySelector('#eng-project').textContent==='remote-fixture');
  await id('global-generate').click();await id('global-prompt').fill('Mock remote');await id('global-confirm').click();
  await p.waitForFunction(()=>{const t=document.querySelector('#eng-global-progress').textContent;return t.includes('1 / 1')&&t.includes('已完成')},null,{timeout:60000});
  assert.equal(requests.length,3);failOriginal=true;await id('global-apply').click();await p.getByText('原图读取失败 · fixture offline',{exact:true}).waitFor();
  failOriginal=false;await p.getByRole('button',{name:'放大原始素材 · Online asset',exact:true}).click();await p.waitForFunction(()=>document.querySelector('#eng-asset-preview-image').naturalWidth===16);
  assert(originalReads>=4);assert.equal(requests.length,3,'view and retry never create generation jobs');await id('asset-preview-close').click();
  await p.screenshot({path:path.join(project,'comparison.png')});assert.deepEqual(errors,[]);
  console.log('PASS: paging, collapse/expand, member selection, search/source filters, edited visibility, persisted preference, verified generation 2 jobs / 3 targets, prior edit preserved');
  console.log('PASS: original/current/result comparison, click zoom, actual size, Escape, originals retained after apply, remote lazy loading and failed-read retry without generation');
 }catch(error){await p.screenshot({path:path.join(project,'failure.png')});console.error('Fixture',project,'errors',errors,'art',await art('status').textContent(),'global',await id('global-status').textContent());throw error}
 finally{await browser.close()}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1}).finally(()=>server.kill());
