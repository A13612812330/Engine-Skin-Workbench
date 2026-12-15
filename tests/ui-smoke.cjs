// Optional browser check: install Playwright separately; all image jobs are mocked.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process'),{setTimeout:delay}=require('node:timers/promises');
const {buildWorkbench}=require('../scripts/build-workbench.cjs');
const root=path.resolve(__dirname,'..'),project=path.join(root,'.qa','browser-'+Date.now()),port=4407,url='http://127.0.0.1:'+port+'/';
buildWorkbench({project,port});
const server=spawn(process.execPath,[path.join(project,'start.cjs')],{windowsHide:true,stdio:'ignore',env:{...process.env,ENGINE_SKIN_CODEX:path.join(__dirname,'fixtures/codex-mock.js')}});
async function main(){
 let ready=false;for(let i=0;i<100;i++){try{if((await fetch(url+'api/health')).ok){ready=true;break}}catch{}await delay(50)}assert(ready);
 const browser=await chromium.launch({channel:process.env.ENGINE_SKIN_BROWSER||'msedge',headless:true});
 const p=await browser.newPage({viewport:{width:1880,height:1080},serviceWorkers:'block'});p.setDefaultTimeout(30000);
 const errors=[],requests=[],images=new Map();p.on('pageerror',e=>errors.push(e.message));
 const id=k=>p.locator('#eng-'+k);
 await p.route('**/api/codex/jobs',async route=>{
  const input=route.request().postDataJSON(),name='mock-'+(requests.length+1);requests.push(input);
  const data=await p.evaluate(async preview=>{const img=new Image();img.src=preview;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;c.getContext('2d').fillRect(0,0,c.width,c.height);return c.toDataURL().split(',')[1]},input.preview);
  images.set(name,Buffer.from(data,'base64'));await route.fulfill({json:{id:name,state:'queued'}});
 });
 await p.route('**/api/codex/jobs/**',route=>{
  const name=route.request().url().split('/jobs/')[1].split('/')[0];
  return route.request().url().endsWith('.png')?route.fulfill({contentType:'image/png',body:images.get(name)}):route.fulfill({json:{id:name,state:'completed',outputs:[{targetId:'concept'}]}});
 });
 async function draw(locator){const area=await locator.boundingBox();await p.mouse.move(area.x+area.width*.2,area.y+area.height*.2);await p.mouse.down();await p.mouse.move(area.x+area.width*.6,area.y+area.height*.5);await p.mouse.up()}
 try{
  await p.goto(url+'#engines');await p.locator('#eeLayers .ee-layer-label').first().waitFor();
  assert.match(await p.title(),/Engine Skin Workbench/);
  const xml=await p.evaluate(()=>ExmlEditor.xml),main=await p.locator('#eeRenderFrame').screenshot(),side=await p.locator('.ee-inline-sidebar').boundingBox();
  fs.mkdirSync(path.join(root,'docs'),{recursive:true});await p.screenshot({path:path.join(root,'docs/workbench.png')});
  await id('refinemode').click();await p.locator('.eng-refine-overlay').waitFor();
  assert.equal(await p.locator('#eng-refine-panel canvas').count(),0);
  const a=await p.locator('.eng-refine-overlay').boundingBox(),b=await p.locator('#eeRenderFrame').boundingBox();
  for(const key of ['x','y','width','height'])assert(Math.abs(a[key]-b[key])<2);
  assert.deepEqual(await p.locator('#eeRenderFrame').screenshot(),main);assert.deepEqual(await p.locator('.ee-inline-sidebar').boundingBox(),side);assert.equal(await p.evaluate(()=>ExmlEditor.xml),xml);
  await draw(p.locator('.eng-refine-overlay'));await id('run').click();await p.waitForFunction(()=>document.querySelector('#eng-results img'));
  assert.equal(requests.length,1);assert.equal(requests[0].designMode,'composition-refine');assert(requests[0].editRegions.length);
  await id('genmode').click();assert.equal(await p.locator('.eng-refine-overlay').count(),0);
  assert.equal(await p.evaluate(()=>ExmlEditor.xml),xml);assert(await p.locator('#eeLayers').isVisible());
  console.log('Built-in demo, custom-provider connection, main-canvas refinement and layout preservation PASS');
  const data=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=48;c.height=32;c.getContext('2d').fillRect(0,0,48,32);return c.toDataURL().split(',')[1]});
  await id('files').setInputFiles({name:'sample.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')});await p.waitForFunction(()=>document.querySelector('#eng-project').textContent==='sample.png');
  await id('refinemode').click();assert(await id('stage').isVisible());await draw(p.locator('#eng-stage canvas+canvas'));
  await id('run').click();await p.waitForFunction(()=>document.querySelector('#eng-results img'));assert.equal(requests.length,2);assert.equal(requests[1].designMode,'composition-refine');
  assert.deepEqual(errors,[]);console.log('Single-image upload, refinement on original main canvas, mock generation PASS');
  fs.writeFileSync(path.join(project,'ui-results.json'),JSON.stringify({passed:true,mockJobs:requests.length,errors},null,2));
 }catch(error){await p.screenshot({path:path.join(project,'failure.png')});console.error(await id('info').innerText());throw error}finally{await browser.close()}
}
main().then(()=>process.exitCode=0).catch(e=>{console.error(e.stack);process.exitCode=1}).finally(()=>server.kill());
