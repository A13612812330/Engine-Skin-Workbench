// Local protocol fixture. No model, network, source execution or account access.
const fs=require('node:fs'),path=require('node:path'),readline=require('node:readline');let thread,cwd,sandbox;
const reply=(id,result)=>process.stdout.write(JSON.stringify({id,result})+'\n');
const event=(method,params)=>process.stdout.write(JSON.stringify({method,params})+'\n');
readline.createInterface({input:process.stdin}).on('line',line=>{
 const m=JSON.parse(line),p=m.params||{};if(m.id===undefined)return;
 switch(m.method){
  case 'initialize':return reply(m.id,{});
  case 'account/read':return reply(m.id,{account:null,requiresOpenaiAuth:false});
  case 'modelProvider/capabilities/read':return reply(m.id,{imageGeneration:false});
  case 'model/list':return reply(m.id,{data:[{model:'local-task-fixture',isDefault:true}]});
  case 'skills/list':return reply(m.id,{data:[{cwd:p.cwds[0],skills:['reverse-auto','rea-skill','craft-anything','game-remix-workbench','game-art-direction','h5-game-architecture','browser-testing'].map(name=>({name,enabled:true,path:path.join(process.env.CODEX_HOME,'skills',name,'SKILL.md')})),errors:[]}]});
  case 'mcpServerStatus/list':return reply(m.id,{data:[{name:'fixture-only',tools:{inspect:{}},authStatus:'unsupported'}],nextCursor:null});
  case 'thread/start':thread='fixture-thread';cwd=p.cwd;sandbox=p.sandbox;return reply(m.id,{thread:{id:thread}});
  case 'turn/interrupt':event('turn/completed',{turn:{id:'fixture-turn',status:'interrupted'}});return reply(m.id,{});
  case 'turn/start':{
   if(!p.input.some(i=>i.type==='skill'&&i.name==='reverse-auto'))return process.stdout.write(JSON.stringify({id:m.id,error:{message:'Missing explicit reverse-auto skill'}})+'\n');
   reply(m.id,{turn:{id:'fixture-turn'}});
   setTimeout(()=>{
    if(sandbox==='workspace-write')fs.writeFileSync(path.join(cwd,'DELIVERY.md'),'Synthetic development result; not a real game.');
    const text=sandbox==='read-only'?'Synthetic read-only analysis; no target executed.':'Synthetic copy development; checks remain unverified.';
    event('item/completed',{item:{id:'agent-1',type:'agentMessage',text}});event('turn/completed',{turn:{id:'fixture-turn',status:'completed'}});
   },60);return;
  }
  default:return process.stdout.write(JSON.stringify({id:m.id,error:{code:-32601,message:'Unsupported fixture method'}})+'\n');
 }
});
