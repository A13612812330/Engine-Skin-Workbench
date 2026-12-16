const opened=new Promise((resolve,reject)=>{
  const request=indexedDB.open('mini-game-ui-workflow',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('projects',{keyPath:'id'});
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
});

async function update(id,change){
  const db=await opened;
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('projects','readwrite');
    const store=tx.objectStore('projects');
    const request=store.get(id);
    let result;
    request.onsuccess=()=>{
      result=change(request.result);
      if(result!==undefined)store.put(result);
    };
    tx.oncomplete=()=>resolve(result);
    tx.onabort=tx.onerror=()=>reject(tx.error||Error('项目保存失败'));
  });
}
export async function save(project){
  if(project.deletedAt)return;
  return update(project.id,current=>current?.deletedAt||current?.purged?undefined:project);
}
export function trashProject(id){
  return update(id,current=>current&&!current.purged?{...current,deletedAt:current.deletedAt||Date.now()}:undefined);
}
export function restoreProject(id){
  return update(id,current=>{
    if(!current?.deletedAt||current.purged)return;
    const {deletedAt,...restored}=current;
    return restored;
  });
}
export async function purgeProject(id){
  // Keep only its identifier so a stale tab cannot write the deleted project back.
  let previous;
  const result=await update(id,current=>{if(current?.deletedAt){previous=current;return {id,purged:true}}});
  if(result){
    try{await clearProjectWorkspace(id)}catch(error){await update(id,()=>previous);throw error}
    const prefix='workstation-path:'+id;
    for(const key of Object.keys(localStorage))if(key===prefix||key===prefix+id||key.startsWith(prefix+id+':demo:'))localStorage.removeItem(key);
    if(localStorage.getItem('workstation-active')===id)localStorage.removeItem('workstation-active');
  }
  return result;
}
export async function isProjectActive(id){
  const db=await opened;
  return new Promise((resolve,reject)=>{
    const request=db.transaction('projects').objectStore('projects').get(id);
    request.onsuccess=()=>resolve(!!request.result&&!request.result.deletedAt&&!request.result.purged);
    request.onerror=()=>reject(request.error);
  });
}
export async function wasPurged(id){
  const db=await opened;
  return new Promise((resolve,reject)=>{
    const request=db.transaction('projects').objectStore('projects').get(id);
    request.onsuccess=()=>resolve(!!request.result?.purged);
    request.onerror=()=>reject(request.error);
  });
}
export async function loadAll(){
  const db=await opened;
  return new Promise((resolve,reject)=>{
    const request=db.transaction('projects').objectStore('projects').getAll();
    request.onsuccess=()=>resolve(request.result.filter(project=>!project.purged));
    request.onerror=()=>reject(request.error);
  });
}
export function dataURL(blob){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.readAsDataURL(blob)})}
export async function pack(project){
  const indexes=new Map(),blobs=[];
  const json=JSON.stringify(project,(_key,value)=>{
    if(!(value instanceof Blob))return value;
    if(!indexes.has(value)){ indexes.set(value,blobs.length); blobs.push(value); }
    return {$asset:indexes.get(value)};
  });
  return new Blob([JSON.stringify({format:'art-canvas-studio',version:1,project:json,assets:await Promise.all(blobs.map(dataURL))})],{type:'application/json'});
}
export async function unpack(file){
  const data=JSON.parse(await file.text());
  if(!['art-canvas-studio','mini-game-ui-workflow'].includes(data.format)||data.version!==1||!Array.isArray(data.assets)||!data.assets.every(v=>typeof v==='string'&&v.startsWith('data:')))throw Error('请选择美术画布独立版的备份');
  const blobs=await Promise.all(data.assets.map(async value=>(await fetch(value)).blob()));
  const project=JSON.parse(data.project,(_key,value)=>value&&Number.isInteger(value.$asset)?blobs[value.$asset]:value);
  if(!project?.name||!Array.isArray(project.assets)||!Array.isArray(project.edits)||!Array.isArray(project.runs)||!Array.isArray(project.versions))throw Error('备份缺少项目数据');
  return project;
}

// Keep large source blobs out of the project list and generation queue.
// A new source and its first edit set commit in the same transaction.
let workspaceDb;
async function openWorkspace(){
  if(!workspaceDb)workspaceDb=new Promise((resolve,reject)=>{
    const req=indexedDB.open('engine-skin-workbench-resources',1);
    req.onupgradeneeded=()=>{for(const key of ['sources','edits'])req.result.createObjectStore(key)};
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
  return workspaceDb;
}
export async function readWorkspace(id){
  const db=await openWorkspace();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['sources','edits']);
    const source=tx.objectStore('sources').get(id),changes=tx.objectStore('edits').get(id),batch=tx.objectStore('edits').get(id+':batch');
    tx.oncomplete=()=>resolve(source.result&&{...source.result,changes:changes.result||new Map(),lastBatch:batch.result||null});
    tx.onabort=()=>reject(tx.error||Error('项目读取失败'));
  });
}
async function clearProjectWorkspace(id){
  const db=await openWorkspace();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['sources','edits'],'readwrite');
    for(const name of ['sources','edits']){
      const cursor=tx.objectStore(name).openCursor();
      cursor.onsuccess=()=>{const c=cursor.result;if(!c)return;
        const key=String(c.key);
        if(key===id||key===id+':batch'||key.startsWith(id+':demo:'))c.delete();
        c.continue();
      };
    }
    tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(tx.error||Error('项目资源清理失败，可重试彻底删除'));
  });
}
export async function storeWorkspace(id,source,changes,lastBatch=undefined){
  const db=await openWorkspace();
  // A File from a folder may become unreadable when moved. Store a detached copy.
  if(source){
    const blobs=new Map();
    for(const [path,file] of source.files){
      blobs.set(path,file instanceof File?new Blob([await file.arrayBuffer()],{type:file.type}):file);
    }
    source={...source,files:blobs};
  }
  const projectId=id.split(':demo:')[0];
  if(!await isProjectActive(projectId))throw Error('项目已删除，请重新打开项目管理');
  const result=await new Promise((resolve,reject)=>{
    const tx=db.transaction(['sources','edits'],'readwrite');
    tx.oncomplete=()=>resolve(source);
    tx.onabort=()=>reject(Error(tx.error?.name==='QuotaExceededError'?'本地存储空间不足，请先释放空间再试':'项目保存失败，请检查浏览器存储权限'));
    try{
      if(source)tx.objectStore('sources').put(source,id);
      tx.objectStore('edits').put(changes,id);
      if(lastBatch!==undefined)tx.objectStore('edits').put(lastBatch,id+':batch');
    }catch(error){tx.abort();reject(error)}
  });
  // Deletion and blob conversion use separate databases: recheck after commit.
  if(!await isProjectActive(projectId)){
    if(await wasPurged(projectId))await clearProjectWorkspace(projectId);
    throw Error('项目已删除，本次修改未保存');
  }
  return result;
}
