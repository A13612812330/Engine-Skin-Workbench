// Isolated Edge + local protocol fixture; no model, game execution or image generation.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process'),{setTimeout:delay}=require('node:timers/promises');
const {buildWorkbench}=require('../scripts/build-workbench.cjs');
const root=path.resolve(__dirname,'..'),project=path.join(root,'.qa','tasks-'+Date.now()),fixture=path.join(project,'fixture'),port=4430,url='http://127.0.0.1:'+port+'/';
buildWorkbench({project,port});fs.mkdirSync(fixture);fs.writeFileSync(path.join(fixture,'index.html'),'<h1>Synthetic local source</h1>');
const server=spawn(process.execPath,[path.join(project,'start.cjs')],{windowsHide:true,stdio:'ignore',env:{...process.env,ENGINE_SKIN_PYTHON:process.env.ENGINE_SKIN_PYTHON||'D:/Codex/tools/skill-runtime/Scripts/python.exe',CODEX_HOME:path.join(project,'test-codex'),ENGINE_SKIN_MODEL:'local-task-fixture',ENGINE_SKIN_CODEX:path.join(root,'tests/fixtures/task-codex-mock.js')}});
(async()=>{
 for(let n=0;n<100;n++){try{if((await fetch(url+'api/health')).ok)break}catch{}await delay(50)}
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1600,height:1000}}),errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error('PAGE ERROR '+e.message)});page.setDefaultTimeout(20000);
  let imageCalls=0;await page.route('**/api/codex/jobs',route=>{imageCalls++;return route.abort()});
  await page.goto(url+'#engines');await page.locator('#eng-catalog').waitFor({state:'visible'});
  page.on('console',message=>{if(message.type()==='error')console.error(message.text())});
  const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=19;c.height=27;c.getContext('2d').fillRect(0,0,19,27);return c.toDataURL().split(',')[1]});
  const file=path.join(fixture,'tile.png');fs.writeFileSync(file,Buffer.from(png,'base64'));
  await page.locator('#eng-files').setInputFiles(file);await page.waitForFunction(()=>document.querySelector('#eng-project').textContent.includes('tile'));
  await page.locator('#eng-catalog').click();await page.locator('#eng-art-grid button').first().click();
  const bigger=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=30;c.height=40;c.getContext('2d').fillRect(0,0,30,40);return c.toDataURL().split(',')[1]});const replacement=path.join(project,'replacement.png');fs.writeFileSync(replacement,Buffer.from(bigger,'base64'));
  await page.locator('#eng-art-file').setInputFiles(replacement);await page.getByText(/简单换皮需要同尺寸图片/).waitFor();
  await page.locator('#eng-art-close').click();await page.locator('#eng-task-mode').selectOption('adapt');await page.locator('#eng-catalog').click();await page.locator('#eng-art-file').setInputFiles(replacement);await page.getByText(/已保存替换 · 覆盖/).waitFor();assert.match(await page.locator('#eng-art-detail').innerText(),/30 × 40/);await page.locator('#eng-art-close').click();
  await page.locator('#eng-task-open').click();await page.locator('#eng-task-brief').fill('Synthetic adaptation with new UI size');await page.locator('#eng-task-source').fill(fixture);await page.locator('#eng-task-engine').fill('H5');
  await page.locator('#eng-task-connect').click();await page.getByText(/Codex：local-task-fixture/).waitFor();
  await page.locator('#eng-task-prepare').click();await page.getByText('副本已准备，尚未调用模型。可开始只读逆向分析。',{exact:true}).waitFor();
  assert(await page.locator('#eng-task-develop').isDisabled());await page.locator('#eng-task-analyze').click();await page.locator('#eng-task-output').filter({hasText:'Synthetic read-only analysis'}).waitFor();
  await page.locator('#eng-task-develop').click();await page.locator('#eng-task-output').filter({hasText:'Synthetic copy development'}).waitFor();
  const download=page.waitForEvent('download');await page.locator('#eng-task-download').click();assert((await(await download).path()));
  await page.locator('#eng-task-close').click();await page.reload();await page.waitForFunction(()=>document.querySelector('#eng-task-mode')?.value==='adapt');await page.locator('#eng-task-open').click();await page.getByText(/Synthetic adaptation/).count();
  assert.equal(await page.locator('#eng-task-brief').inputValue(),'Synthetic adaptation with new UI size');
  await page.locator('#eng-task-report').click();await page.locator('#eng-task-output').filter({hasText:'Synthetic copy development'}).waitFor();
  const saved=await page.evaluate(async()=>{const db=await new Promise(r=>{const q=indexedDB.open('mini-game-ui-workflow');q.onsuccess=()=>r(q.result)});return new Promise(r=>{const q=db.transaction('projects').objectStore('projects').getAll();q.onsuccess=()=>r(q.result.find(p=>p.name.includes('tile')).taskWorkflow)})});assert.deepEqual(saved.dimensionChanges[0].oldSize,[19,27]);assert.deepEqual(saved.dimensionChanges[0].newSize,[30,40]);
  await page.screenshot({path:path.join(project,'task-center.png'),fullPage:true});assert.deepEqual(errors,[]);assert.equal(imageCalls,0);
  console.log('PASS three task modes, size guard and resize mapping, skill connection, analysis/development, downloads and reload persistence. Screenshot: '+path.join(project,'task-center.png'));
 }finally{await browser.close()}
})().catch(error=>{console.error(error.stack);process.exitCode=1}).finally(()=>server.kill());
