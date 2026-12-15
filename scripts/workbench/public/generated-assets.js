// Generated choices are resolved against original content before they can be applied.
const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await b.arrayBuffer())),n=>n.toString(16).padStart(2,'0')).join('');
const el=(t,s='')=>{const e=document.createElement(t);e.textContent=s;return e};
export const generatedDialog=`<dialog id="eng-generated" class="asset-dialog"><header><b>选择生成结果并替换</b><button id="eng-generated-close">关闭</button></header><p>点击图片放大对照。选择一张成图后应用到当前素材，保留原尺寸、格式及发布路径；可撤销最近批次。</p><div id="eng-generated-list"></div><p id="eng-generated-status" role="status"></p></dialog>`;
export function generatedAssets({$,owner,current,context,sheets,readOriginal,commit,preview,notify}){
 let ticket=0,working=false,disposed=false;const urls=[];
 function candidates(row){
  const identity=context().identity,found=[];
  for(const run of owner.runs)for(const cell of run.cells){
   if(!cell.result||cell.removedAt)continue;
   const origin=cell.main?.engineOrigin;if(!origin)continue;
   const sheet=origin.elementSheet,spec=sheet?.cells.find(s=>s.key===row.key&&s.uid===row.uid);
   if(sheet?sheet.source===identity&&!!spec:(origin.targets||[origin.path]).includes(row.key))found.push({cell,origin,spec});
  }
  return found;
 }
 function clear(){ticket++;for(const u of urls.splice(0))URL.revokeObjectURL(u);$('generated-list').replaceChildren()}
 function picture(blob,title){const f=el('figure'),b=el('button'),i=el('img');const u=URL.createObjectURL(blob);urls.push(u);i.src=u;i.alt='';b.className='asset-zoom';b.setAttribute('aria-label','放大'+title);b.append(i);b.onclick=()=>preview(blob,title);f.append(el('figcaption',title),b);return f}
 async function convert(blob,row,original){
  const a=await createImageBitmap(blob),b=await createImageBitmap(original);
  try{if(a.width!==b.width||a.height!==b.height)throw Error('成图尺寸与原图不符，请重新生成');const c=document.createElement('canvas');c.width=a.width;c.height=a.height;c.getContext('2d').drawImage(a,0,0);const type='image/'+(row.format==='jpg'?'jpeg':row.format),out=await new Promise(r=>c.toBlob(r,type,.98));if(out?.type!==type)throw Error('无法转换为原素材格式');return out}finally{a.close();b.close()}
 }
 async function open(row){
  if(working||!row)return;clear();const serial=ticket,ctx=context(),identity=ctx.identity,db=ctx.db;
  const valid=()=>!disposed&&current()&&ticket===serial&&context().db===db&&context().identity===identity;
  $('generated-status').textContent='正在校验原图和生成结果…';$('generated').showModal();
  try{
   const original=await readOriginal(row),fingerprint=await hash(original),before=await hash(db.changes.get(row.key)||original),choices=candidates(row);
   if(!valid())return;
   for(const [index,choice]of choices.entries()){
    const article=el('article'),pair=el('div');pair.className='asset-comparison';article.append(el('b',(row.elementName||row.label)+' · 成图 '+(index+1)+(choice.spec?' · 整页拆分':'')));$('generated-list').append(article);
    try{
     if(fingerprint!==(choice.spec?.fingerprint||choice.origin.fingerprint))throw Error('原素材与此生成记录不匹配');
     const output=choice.spec?(await sheets.parts(choice.cell)).find(p=>p.cell.key===row.key)?.result:await convert(choice.cell.result,row,original);
     if(!valid())return;if(!output)throw Error('没有对应的拆分结果');
     pair.append(picture(original,'原始素材'));
     if(db.changes.has(row.key))pair.append(picture(db.changes.get(row.key),'当前图片（将被替换）'));
     pair.append(picture(output,'生成结果'));article.append(pair);
     const apply=el('button','使用此成图替换'),already=await hash(output)===before;
     apply.disabled=already;if(already)apply.textContent='已应用此成图';
     apply.onclick=async()=>{
      if(working)return;working=true;$('generated-list').inert=true;$('generated-close').disabled=true;
      try{
       if(!valid()||await hash(await readOriginal(row))!==fingerprint||await hash(db.changes.get(row.key)||original)!==before)throw Error('素材已变化，请重新打开生成结果后选择');
       if(!valid())throw Error('项目已切换，未应用成图');
       await commit(new Map([[row.key,output]]),'已应用生成结果 · '+(row.elementName||row.label)+'，可撤销最近批次');
       if(valid()){$('generated').close();notify('已保存生成结果到实际素材')}
      }catch(e){if(valid())$('generated-status').textContent=e.message}
      finally{working=false;$('generated-list').inert=false;$('generated-close').disabled=false}
     };article.append(apply);
    }catch(e){article.append(el('small',e.message))}
   }
   if(valid())$('generated-status').textContent=choices.length?'共 '+choices.length+' 个生成结果；拆分默认保留原图透明轮廓。':'暂无可用成图。请先单张生成或使用「整页元素一次生成」。';
  }catch(e){if(valid())$('generated-status').textContent=e.message}
 }
 $('generated-close').onclick=()=>{if(!working)$('generated').close()};$('generated').oncancel=e=>{if(working)e.preventDefault()};$('generated').onclose=clear;
 return {candidates,open,dispose(){disposed=true;clear();if($('generated').open)$('generated').close()}};
}
