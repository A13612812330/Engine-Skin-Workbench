// Test-only JSON-RPC server. Never connects to a model or reads account files.
const readline=require('node:readline');
const results={initialize:{},'account/read':{account:null,requiresOpenaiAuth:false},
  'modelProvider/capabilities/read':{imageGeneration:true},
  'model/list':{data:[{model:'mock-image',displayName:'Mock image model',isDefault:true}]}};
readline.createInterface({input:process.stdin}).on('line',line=>{
  const message=JSON.parse(line);if(message.id===undefined)return;
  let result=results[message.method];
  if(message.method==='model/list'&&process.env.ENGINE_SKIN_MOCK_MODEL_FILE){const model=require('node:fs').readFileSync(process.env.ENGINE_SKIN_MOCK_MODEL_FILE,'utf8');result={data:[{model,isDefault:true}]}}
  process.stdout.write(JSON.stringify(result?{id:message.id,result}:{id:message.id,error:{code:-32601,message:'Test server does not run generation'}})+'\n');
});
