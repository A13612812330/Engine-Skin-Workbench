export const playPanel='<section id="eng-play" hidden aria-label="H5 试玩">'+
  '<div><button data-play="original" title="在独立 Edge 窗口打开在线游戏">启动原版</button>'+
  '<button data-play="skin" title="加载当前已替换的游戏贴图">换皮试玩</button>'+
  '<button data-play="refresh" title="按当前模式重新载入游戏和最新贴图">刷新游戏</button>'+
  '<button data-play="restore" title="切换到原版，保留工作台修改">恢复原版</button></div>'+
  '<small role="status"></small></section>';

export function setupPlay({panel,shortcut,version,rows,db,current,notify,openArt}){
  const text=panel.querySelector('small'),buttons=[...panel.querySelectorAll('button')];
  const headers={'X-Workstation':'play-v1','X-Demo-Version':version};
  let disposed=false,working=false,timer,seq=0,last=null;
  const valid=()=>!disposed&&current();
  function draw(data){
    last=data;
    for(const button of buttons){
      const action=button.dataset.play;
      button.disabled=working||data.busy||action==='refresh'&&!data.active||action==='restore'&&data.mode!=='skin';
      button.setAttribute('aria-pressed',String(data.active&&(data.mode===action)));
    }
    shortcut.disabled=working||data.busy;
    if(working||data.busy)text.textContent='正在载入游戏…';
    else if(!data.active)text.textContent='在线试玩 · 独立 Edge 窗口';
    else if(data.mode==='skin')text.textContent='已加载替换图 '+data.matched+' / '+data.total;
    else text.textContent='原版运行中 · 保留工作台修改';
    if(!working&&data.active&&data.failed)text.textContent+=' · '+data.failed+' 项请求异常';
  }
  function schedule(){
    clearTimeout(timer);
    if(valid()&&(last?.active||last?.busy))timer=setTimeout(check,1800);
  }
  async function check(){
    if(!valid()||working)return;
    const serial=++seq;
    try{
      const r=await fetch('/api/play',{headers,cache:'no-store'});
      if(!r.ok)throw Error();
      const info=await r.json();
      if(!valid()||serial!==seq)return;
      if(info.version!==version){panel.hidden=shortcut.hidden=true;return}
      panel.hidden=shortcut.hidden=false;draw(info);
    }catch{if(valid()&&serial===seq&&last)text.textContent='连接中断，请刷新工作台'}
    if(serial===seq)schedule();
  }
  async function start(action){
    if(!valid()||working||!last)return;
    let body;
    if(action==='skin'||action==='refresh'&&last.mode==='skin'){
      body=new FormData();let size=0;
      for(const row of rows){
        const blob=db.changes.get(row.key);
        if(!blob||blob===db.files.get(row.key))continue;
        if((size+=blob.size)>160*1024*1024)return notify('试玩图片总量超过 160 MB，请减少替换数量',true);
        body.append(row.uid,blob,row.uid+'.'+row.format);
      }
      if(!size){
        if(action==='refresh'){action='restore';body=undefined}
        else return openArt();
      }
    }
    ++seq;clearTimeout(timer);working=true;draw(last);
    try{
      const r=await fetch('/api/play/'+action,{method:'POST',headers,body});
      const data=await r.json();
      if(!r.ok)throw Error(data.error||'请重新打开试玩窗口');
      if(!valid())return;
      last=data;
      notify(data.mode==='skin'?'换皮试玩已启动，在 Edge 中查看。贴图会随游戏进度加载。':
        action==='restore'?'已恢复原版试玩，工作台修改已保留':'已在独立 Edge 窗口打开原版');
    }catch(e){if(valid())notify(e.message,true)}
    finally{working=false;if(valid()){draw(last);schedule()}}
  }
  for(const b of buttons)b.onclick=()=>start(b.dataset.play);
  shortcut.onclick=()=>start('skin');
  check();
  return ()=>{disposed=true;clearTimeout(timer);shortcut.onclick=null};
}
