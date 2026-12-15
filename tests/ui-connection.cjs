// Checks authentication compatibility and actionable errors. Never submits image jobs.
const {chromium}=require('playwright'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process'),{setTimeout:delay}=require('node:timers/promises'),{buildWorkbench}=require('../scripts/build-workbench.cjs');
const live=process.argv.includes('--live'),ports=live?[4297,4298,4307]:[4418];let server;
if(!live){const project=path.resolve(__dirname,'../.qa/connection-'+Date.now());buildWorkbench({project,port:4418});server=spawn(process.execPath,[path.join(project,'start.cjs')],{windowsHide:true,stdio:'ignore',env:{...process.env,ENGINE_SKIN_CODEX:path.join(__dirname,'fixtures/codex-mock.js')}})}
async function main(){
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{for(const port of ports){
  const url='http://127.0.0.1:'+port+'/';for(let i=0;i<100;i++){try{if((await fetch(url+'api/health')).ok)break}catch{}await delay(50)}
  const context=await browser.newContext({viewport:{width:1600,height:1000},serviceWorkers:'block'}),p=await context.newPage(),errors=[],calls=[];
  p.setDefaultTimeout(20000);p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>{const u=r.request().url();if(!u.startsWith(url)||u.includes('/api/codex/jobs'))return r.abort();return r.continue()});
  p.on('request',r=>{if(r.url().includes('/api/codex/connect'))calls.push(r.url())});
  await p.goto(url+'#engines');await p.locator('#eng-connection').click();
  const check=async()=>{await p.locator('#eng-test').click();await p.waitForFunction(()=>!document.querySelector('#eng-test').disabled)};
  await check();const result=await p.locator('#eng-service-status').innerText();assert.match(result,/已连接/);assert(calls[0].endsWith('?refresh=1'));
  console.log('PASS port',port,result);
  let response={loggedIn:false,requiresOpenaiAuth:true,imageGeneration:true,modelAvailable:true};
  await p.route('**/api/codex/connect**',r=>r.fulfill({json:response}));await check();assert.match(await p.locator('#eng-service-status').innerText(),/需要 OpenAI 登录/);
  response={loggedIn:false,requiresOpenaiAuth:false,imageGeneration:false,modelAvailable:true};await check();assert.match(await p.locator('#eng-service-status').innerText(),/未启用图片生成/);
  response={loggedIn:false,requiresOpenaiAuth:false,imageGeneration:true,modelAvailable:false};await check();assert.match(await p.locator('#eng-service-status').innerText(),/不在当前可用列表/);
  response={loggedIn:false,requiresOpenaiAuth:false,imageGeneration:true,modelAvailable:true,selectedModel:'mock-image'};await check();assert.match(await p.locator('#eng-service-status').innerText(),/已连接 · mock-image/);
  assert.deepEqual(errors,[]);await context.close();
 }}finally{await browser.close()}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1}).finally(()=>server?.kill());
