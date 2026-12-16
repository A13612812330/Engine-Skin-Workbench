import {playPanel,setupPlay} from './play.js';
import {sheetDialogs,elementSheetTools} from './element-sheet.js';
import {generatedDialog,generatedAssets} from './generated-assets.js';
import {previewElements} from './preview-elements.js';
import {taskPanel,taskCenter} from './task-center.js';
import {assetTools,assetDialogs,foldAssets} from './asset-tools.js';
import {readWorkspace,storeWorkspace} from './storage.js';
import {layoutBridge} from './editor/layout-bridge.js';
import {readFiles,indexProject,fromLink,paint,leaf,group,references} from './engine-model.js';
import {samples} from './engine-demo.js';
const $=name=>document.getElementById('eng-'+name);
const views=new WeakMap();
const blobOf=c=>new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('图片转换失败'))));
const el=(tag,text='')=>{const e=document.createElement(tag);e.textContent=text;return e};
const fingerprint=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
let active;
const layout=`<header class="sv-top">
 <div class="sv-logo">UI</div><div class="sv-brand"><strong id="eng-project"></strong><small>多引擎皮肤与资源查看器 · Codex</small></div>
 <button class="sv-badge" id="eng-badge" title="查看识别依据">按需加载</button>
 <button id="eng-export" disabled>⇩ 导出所有修改过的资源</button>
 <label>项目 <select id="eng-projects" aria-label="项目"></select></label>
 <button id="eng-new">新建项目</button><button id="eng-settings">项目设置</button><button id="eng-manage-projects">项目管理</button><button id="eng-guide-open">使用说明</button>
 <div class="sv-import"><button id="eng-demo">示例工程</button><button id="eng-link">链接导入</button><button id="eng-zip" title="文件 / ZIP / APK、文件夹或链接">导入项目</button><button id="eng-folder">导入文件夹</button><button id="eng-intake-open">本机解析</button></div>
 <button id="eng-connection" title="查看本机 Codex 生图设置">生图接口</button>
</header>
${taskPanel}
${assetDialogs}
${sheetDialogs}
${generatedDialog}
<dialog id="eng-art" aria-labelledby="eng-art-heading">
  <header><div><b id="eng-art-heading">美术资源</b><small id="eng-art-stats"></small></div><button id="eng-art-play" hidden>换皮试玩</button><button id="eng-art-export">导出图片替换包</button><button id="eng-art-batch-undo" disabled>撤销最近批次</button><button id="eng-art-close">关闭</button></header>
  <div class="art-bar"><input type="search" id="eng-art-query" placeholder="搜索名称、帧名、UUID 或路径…" aria-label="查找美术资源">
  <select id="eng-art-group" aria-label="选择资源包"></select>
  <select id="eng-art-filter" aria-label="图片范围"><option value="">全部图片</option><option value="local">本地预览</option><option value="remote">在线预览</option><option value="multi">多包共用</option><option value="duplicate">重复素材</option><option value="changed">已替换</option><option value="generated">有生成结果</option></select>
  <label class="art-collapse" title="按同图候选折叠；已替换图片单独显示。全局生成前校验实际内容。"><input id="eng-art-collapse" type="checkbox">折叠相似素材</label></div>
  <div class="art-body"><section id="eng-art-grid" aria-label="图片列表"></section>
  <aside><div id="eng-art-preview"></div><b id="eng-art-name"></b>
  <small id="eng-art-detail"></small><div class="art-buttons"><button id="eng-art-replace">替换图片</button><button id="eng-art-undo">撤销替换</button></div>
  <div id="eng-art-members-panel" hidden><label for="eng-art-members">同组成员（当前筛选）</label><select id="eng-art-members"></select><button id="eng-art-expand">展开此组</button><small>折叠只显示一个代表；替换当前图片仅修改所选成员，共用成图请用「批量替换同图」。</small></div>
  <button id="eng-art-edit" class="sv-primary" hidden title="打开当前贴图进行生图或局部精修，不自动提交任务">去生图</button>
  <button id="eng-art-batch" disabled>批量替换同图</button>
  <button id="eng-art-generated" disabled>选择生成结果并替换</button><button id="eng-art-original" disabled>放大原始素材</button>
  <input type="file" accept="image/png" hidden id="eng-art-file">
  <details><summary>替换路径与帧名</summary><pre id="eng-art-targets"></pre></details>
  <small>简单换皮保持原尺寸；微调换皮可改独立图片尺寸，变更登记到任务映射，仍需适配布局。图集和 Spine 贴图需保留排版及透明区域。导出不修改线上游戏。</small></aside></div>
  <footer><span id="eng-art-status" role="status"></span><button id="eng-art-prev">上一页</button><button id="eng-art-next">下一页</button></footer>
</dialog>
<dialog id="eng-batch" aria-labelledby="eng-batch-title">
 <header><b id="eng-batch-title">批量替换同图</b><button id="eng-batch-cancel">取消</button></header>
 <div class="batch-pair">
  <div id="eng-batch-before"></div>
  <div><b id="eng-batch-name"></b><small id="eng-batch-description"></small></div>
  <span aria-hidden="true">→</span><div id="eng-batch-after"></div>
  <div><button id="eng-batch-choose">选择新图</button><small id="eng-batch-source"></small></div>
 </div>
 <input id="eng-batch-file" hidden type="file">
 <p id="eng-batch-status" role="status"></p>
 <div id="eng-batch-list"></div>
 <footer><label><input id="eng-batch-all" type="checkbox"> 全选可用项</label><small id="eng-batch-count"></small>
 <button id="eng-batch-apply" class="sv-primary" disabled>确认批量替换</button></footer>
</dialog>

<dialog id="eng-project-manager" aria-labelledby="eng-manager-title">
 <header><h2 id="eng-manager-title">项目管理</h2><button id="eng-manager-close">关闭</button></header>
 <p>项目保存在当前浏览器的此地址。移入回收站后可以恢复；原始游戏目录、本机解析结果和任务副本保留在磁盘。</p>
 <div class="sv-row"><input type="search" id="eng-manager-query" placeholder="搜索项目名称" aria-label="搜索项目"><label><input type="checkbox" id="eng-manager-trash">查看回收站</label></div>
 <p id="eng-manager-status" role="status"></p><section id="eng-manager-list"></section>
 <form id="eng-manager-confirm" hidden><p id="eng-manager-warning"></p><label>输入完整项目名称确认彻底删除<input id="eng-manager-confirm-name" autocomplete="off" required></label><div class="sv-row"><button type="button" id="eng-manager-cancel">取消</button><button id="eng-manager-purge">彻底删除</button></div></form>
</dialog>
<dialog id="eng-guide" aria-labelledby="eng-guide-title">
 <header><h2 id="eng-guide-title">工作台使用说明</h2><button id="eng-guide-close">关闭</button></header>
 <ol><li><b>建立项目：</b>点击「新建项目」，再导入工程文件夹、ZIP 或图片。H5 链接、逆向发布包和引擎封装文件优先用「本机解析」。示例工程仅供体验。</li>
 <li><b>选择任务：</b>简单换皮保持素材尺寸、玩法和数值；微调换皮可改独立图片尺寸及部分玩法，需要检查布局、碰撞和动画；复刻按证据及数值映射建立新工程。</li>
 <li><b>查看与换图：</b>选择预览页，在画布点选元素，或打开「美术资源」。可以直接替换图片、选择生成结果，或在主画布框选精修。</li>
 <li><b>批量生成：</b>「整页元素一次生成」将已映射元素拼成一张图，生成后拆分；「全局生图」按资源生成，可折叠同图。放大对照原图与成图后，再批量应用。</li>
 <li><b>逆向与开发：</b>打开「任务与逆向技能」→ 检测技能连接 → 填本机来源目录和目标 → 准备副本 → 只读分析 → 副本开发 → 检查报告并下载。浏览器修改需先「重建导出副本」，解压后作为来源目录。</li>
 <li><b>验收与交付：</b>用「换皮试玩」或「运行本地副本」验证，再导出资源或任务包。逐关、布局和玩法需要实际检查，模型完成不代表验收通过。</li></ol>
 <p>「项目设置」用于改名；「项目管理」支持搜索、打开、改名、移入回收站、恢复和彻底删除。恢复后批量队列保持暂停，需要手动继续。</p>
 <p>改动保存在当前浏览器与端口，建议及时导出。彻底删除仅清理该项目的浏览器数据；磁盘任务副本、解析记录需另行管理。生图和模型任务使用本机账号额度，由你点击提交。</p>
</dialog>
<dialog class="sv-project-dialog" id="eng-project-dialog" aria-labelledby="eng-project-title">
 <form id="eng-project-form">
  <h2 id="eng-project-title">新建项目</h2>
  <label for="eng-project-name">项目名称</label>
  <input id="eng-project-name" maxlength="64" required autocomplete="off" placeholder="输入项目名称">
  <small id="eng-project-tip"></small>
  <div id="eng-project-error" role="alert"></div>
  <footer><button type="button" id="eng-project-cancel">取消</button><button class="sv-primary" id="eng-project-save">创建项目</button></footer>
 </form>
</dialog>
<dialog class="sv-project-dialog" id="eng-import-dialog" aria-labelledby="eng-import-title">
 <header><h2 id="eng-import-title">导入项目</h2><button id="eng-import-close" aria-label="关闭">×</button></header>
 <p id="eng-import-tip"></p>
 <button id="eng-from-files"><b>文件 / ZIP / APK</b><small>工程压缩包、AAB、布局文件或多张图片</small></button>
 <button id="eng-from-folder"><b>导入文件夹</b><small>保留图片、布局与资源表的相对路径</small></button>
 <button id="eng-from-intake"><b>本机解析 / H5 采集</b><small>本机目录、APK、EXE、Unity、ASAR、PCK 和 H5 链接</small></button>
 <button id="eng-from-link"><b>链接导入</b><small>H5 静态采集、工程包或资源直链</small></button>
 <small>也可直接拖入文件或目录。资源按浏览器和端口保存，工程包最大 160 MB。</small>
</dialog>

<input hidden type="file" webkitdirectory multiple id="eng-directory">
<input hidden type="file" multiple id="eng-files" accept=".zip,.apk,.aab,.exe,.asar,.pck,.assets,.bundle,.ab,.unity3d,.unityweb,.love,.jar,.atlas,.pack,.unity,.uxml,.ls,.lh,.fui,.tscn,.godot,.uproject,.uasset,.js,.html,.exml,.prefab,.fire,.scene,.meta,.json,.png,.jpg,.jpeg,.webp">
<form id="eng-urlbar" hidden><input id="eng-url" required type="url" placeholder="输入 H5 网页、ZIP、界面文件或图片链接" aria-label="资源链接"><button>读取链接</button></form>
<div class="eng-page-actions"><label>页面 <select id="eng-page-select" aria-label="元素预览页"></select></label><button id="eng-page-generate" class="sv-primary">整页元素一次生成</button><label><input id="eng-page-pick" type="checkbox" checked>预览点选</label><button id="eng-page-mark" disabled>标注选中元素</button><button id="eng-page-manage" disabled>选中元素成图/替换</button><button id="eng-page-deselect" disabled>取消选择</button><small id="eng-page-status" role="status">请选择预览页</small></div>
<main class="eng-grid">
 <aside class="sv-tree">
  <button id="eng-catalog" hidden>美术资源</button>${playPanel}<label for="eng-filter">预览包</label><select id="eng-filter" aria-label="按引擎或工作包筛选"></select>
  <div class="sv-row"><button id="eng-help">目录说明</button><button id="eng-plugins">技能与插件</button></div>
  <div class="sv-tabs"><button id="eng-layouts">皮肤</button><button id="eng-images">资源目录</button></div>
  <input id="eng-search" type="search" placeholder="搜索皮肤名称…" aria-label="搜索资源">
  <small id="eng-total"></small><div class="sv-row"><button id="eng-prev">↑ 上一个</button><button id="eng-next">↓ 下一个</button></div>
  <div id="eng-list"></div>
  <div class="sv-index"><b>资源索引</b><small>按图片名称查询引用皮肤</small>
    <form id="eng-find"><input id="eng-key" required placeholder="资源名 / 图片路径" aria-label="资源索引"><button>查询</button></form>
    <div id="eng-matches"></div></div>
  <small id="eng-summary"></small>
 </aside>
 <section class="sv-center" hidden>
  <div class="sv-heading"><div><b id="eng-name">正在加载</b><small id="eng-type"></small></div><button id="eng-download" disabled>⇩ 下载预览</button></div>
  <div class="sv-bar"><button id="eng-pointer" title="选择图层" aria-label="选择图层">↖</button><button id="eng-rect" title="框选精修区域">矩形</button><button id="eng-lasso" title="沿轮廓绘制精修区域">套索</button><button id="eng-clear" title="清除精修选区">清除</button><i></i>
   <button id="eng-less" title="缩小">−</button><button id="eng-fit" title="适应窗口">适应</button><button id="eng-more" title="放大">＋</button><button id="eng-full" title="展开画布" aria-label="展开画布">⛶</button></div>
  <div id="eng-stage"></div>
  <div class="sv-state">状态 <select id="eng-state" aria-label="皮肤状态" hidden></select><span id="eng-size"></span></div>
  <div class="sv-log"><b>操作日志</b><button id="eng-resetlog">清空</button><div id="eng-info" role="status" aria-live="polite"></div><small id="eng-path"></small></div>
 </section>
 <aside class="sv-used"><div class="sv-heading"><b>所用资源</b><span id="eng-picked"></span></div>
  <small id="eng-res-count"></small><div class="sv-row"><label><input type="checkbox" id="eng-all"> 全选</label><button id="eng-whole">完整界面</button></div>
  <section id="eng-elements" hidden></section>
  <div id="eng-refs"></div>
  <div id="eng-changes"><button id="eng-replace">替换图片</button><button id="eng-undo">恢复原图</button></div>
  <input id="eng-replacement" hidden type="file" accept="image/png,image/jpeg,image/webp">
 </aside>
 <aside class="sv-dock">
  <div class="sv-row asset-actions"><button id="eng-global-generate" disabled>全局生图</button><button id="eng-global-apply" disabled>批量应用成图</button><button id="eng-intake-report-open" hidden>解析报告</button><button id="eng-intake-export" hidden>重建导出副本</button><button id="eng-intake-preview" hidden disabled>运行本地副本</button></div>
  <small id="eng-global-progress"></small><div class="sv-row"><button id="eng-global-pause" hidden>暂停后续任务</button><button id="eng-global-resume" hidden>继续全局任务</button></div>
  <div class="sv-connect"><button id="eng-check">检测连接</button><span id="eng-model" role="status">本机 Codex</span></div>
  <div class="sv-options">
   <div class="sv-heading"><b>提示词和设置</b><button id="eng-queue">查看生成队列</button></div>
   <div class="sv-tabs"><button id="eng-genmode">生图</button><button id="eng-refinemode">局部精修</button></div>
   <section id="eng-refine-panel" hidden>
    <div class="sv-row"><b>局部精修选区</b><button id="eng-refine-rect">矩形</button><button id="eng-refine-lasso">套索</button><button id="eng-refine-clear">清除</button><button id="eng-refine-fit">适应</button></div>
    <small>在左侧主画布拖动圈选精修范围，可添加多个选区。</small>
   </section>
   <small id="eng-target"></small>
   <textarea id="eng-prompt" aria-label="提示词" rows="5" placeholder="输入换图提示词"></textarea>
   <button id="eng-run" disabled>开始生成</button>
   <div class="sv-heading"><b>参考图（最多 3 张）</b><button id="eng-addref">上传参考图</button></div>
   <input id="eng-refinput" type="file" multiple accept="image/png,image/jpeg,image/webp" hidden><div id="eng-guides"></div>
   <div class="sv-row"><label for="eng-count">每项生成数量</label><input type="number" id="eng-count" min="1" max="32" value="1"></div>
   <small id="eng-tip"></small>
  </div>
  <div class="sv-out"><div class="sv-heading"><b id="eng-result-title" aria-live="polite">生成结果</b><button id="eng-history">历史</button></div><div id="eng-results" aria-live="polite"></div></div>
 </aside>
</main>
<div id="eng-notice" role="status" hidden></div><dialog id="eng-queued"><div class="sv-heading"><h2>生成队列</h2><form method="dialog"><button>关闭</button></form></div><div id="eng-jobs"></div></dialog>
<dialog id="eng-service"><div class="sv-heading"><h2>生图接口</h2><form method="dialog"><button>关闭</button></form></div>
 <p>使用已登录的本机 Codex CLI。提交时会发送所选图片、参考图和提示词，并使用当前账号的额度。</p>
 <div class="sv-row"><span id="eng-service-status">尚未检测</span><button id="eng-test">检测连接</button></div></dialog>
<dialog id="eng-tools"><div class="sv-heading"><h2>技能与插件</h2><form method="dialog"><button>关闭</button></form></div>
 <p>项目技能位于 .agents/skills。下方显示插件文件和技能说明的完整性。</p>
 <div id="eng-tool-list" aria-live="polite"></div>
 <p>在右侧「检测连接」查看本机 Codex 授权。</p></dialog>
<dialog id="eng-scan"><h2>引擎识别结果</h2><pre id="eng-scan-details" style="white-space:pre-wrap;overflow-wrap:anywhere"></pre>
<p>没有可预览的源布局或图片。请包含图集配套图片、PNG、JPG、WebP 或支持的布局。当前工程已保留。</p>
<form method="dialog"><button>关闭</button></form></dialog>
<dialog id="eng-manual"><h2>目录与引擎说明</h2>
 <b>当前工程</b><pre id="eng-evidence"></pre>
 <p>可识别 Unity UGUI、UI Toolkit、LayaAir、FairyGUI、Godot、Phaser、H5、Unreal 等。可查看其中的独立 PNG、JPG 和 WebP。只有识别标记时无法恢复布局。</p>
 <p>libGDX 图集需要 .atlas 或 .pack 和同目录图片。图层坐标来自图集排版。导出的 .libgdx.exml 和 .regions 是衍生文件，不会改写游戏包或重打图集。</p>
 <button type="button" id="eng-built-in">打开内置 Egret / Cocos 示例</button><p>导入源工程的资源文件夹、ZIP 或支持跨域访问的资源直链。普通游戏试玩页请先取得源工程。</p>
 <p>Egret 需要 EXML、assets 图片目录和资源表。支持切换工作包和皮肤状态。Cocos Creator 需要 .prefab、.scene 或 .fire，以及图片和对应的 .meta 文件。</p>
 <p>这里展示静态布局，不运行游戏脚本。图集、动画、复杂嵌套组件可能与游戏不同。选中图层后可修改基础坐标和尺寸。</p>
 <p>勾选图片生成独立素材，选择完整界面生成整图。局部精修需要先在画布上框选或套索圈选，选区外保留原像素。直接生成会使用本机 Codex 账号额度。</p>
 <p>已导入资源、已保存的布局和图片修改保存在当前浏览器与端口。未保存的布局请先按 Ctrl+S。导出 ZIP 保留改动图片和布局的相对路径。生图记录保存在当前浏览器中。</p><form method="dialog"><button>关闭</button></form></dialog>`;

export async function enginePage(host,owner,actions){
  if(active?.owner===owner){active.refresh();return}
  active?.detach();
  const nativeEditor=host.querySelector('#exmlEditorDialog');
  if(nativeEditor)ExmlEditor.resetViewer();
  host.innerHTML=layout;
  if(nativeEditor)host.querySelector('main').append(nativeEditor);
  host.classList.remove('show-native','expanded');
  const defaults=()=>({prompt:'保留布局、文字、轮廓与透明区域，将画面调整为细腻的手绘冒险风格，统一光影与材质。',guides:[],count:1,history:[],tab:'layouts',query:'',chosen:[]});
  const state=views.get(owner)||defaults();
  views.set(owner,state);
  let taskSuite=null,assetSuite=null,sheetSuite=null,generatedSuite=null,elementOverlay=null,selectedElement=null;
  let view,seq=0,busy=false,tool='pointer',regions=[],drag=null,zoom=1,layerIndex=-1,showAll=false,showHistory=false;
  let matches=[],target,overlay,observer,frame,painting=0;
  const current=()=>active?.owner===owner&&active.detach===detach;
  const links=new Map();
  function url(blob){if(!links.has(blob))links.set(blob,URL.createObjectURL(blob));return links.get(blob)}
  function clearUrls(){for(const src of links.values())URL.revokeObjectURL(src);links.clear()}
  let detachPlay;
  function detach(){taskSuite?.dispose();host.querySelectorAll('.eng-refine-overlay').forEach(node=>node.remove());elementOverlay?.dispose();generatedSuite?.dispose();sheetSuite?.dispose();assetSuite?.dispose();if(batch.open)batch.close();for(const src of batchUrls.splice(0))URL.revokeObjectURL(src);detachPlay?.();releaseArtUrls();bridge.dispose();seq++;painting++;observer?.disconnect();clearUrls()}
  function message(text,bad=false){
    if(!current())return;
    const notice=$('notice');
    if(bad)window.dispatchEvent(new CustomEvent('viewer-operation-error',{detail:{...window.SkinViewerContext(),message:text}}));
    if(text&&!text.startsWith('已打开 ')&&!text.startsWith('已选择')&&!text.startsWith('正在索引')){
      notice.hidden=false;notice.textContent=text;clearTimeout(notice.timer);
      notice.timer=setTimeout(()=>notice.hidden=true,bad?5500:2400);
    }
    notice.classList.toggle('problem',bad);
    $('info').textContent=text;$('info').classList.toggle('problem',bad);
  }
  function wrap(fn){return async e=>{try{await fn(e)}catch(err){message(err.message,true)}}}
  const click=(k,fn)=>$(k).onclick=wrap(fn);
  function button(name,fn){const btn=el('button',name);btn.onclick=wrap(fn);return btn}
  function pressed(k,value){$(k).setAttribute('aria-pressed',String(value))}
  function refresh(){
    taskSuite?.refresh();
    assetSuite?.refresh();
    sheetSuite?.refresh();
    if(selectedArt&&art.open){const n=generatedSuite?.candidates(selectedArt).length||0;$('art-generated').disabled=!n;$('art-generated').textContent='选择生成结果并替换'+(n?' · '+n+' 张':'')}
    $('projects').replaceChildren(...actions.projects().map(p=>new Option(!p.workspaceKind&&p.name==='未命名项目'?'示例工程':p.name,p.id,false,p===owner)));
    if(state.db){
      const {engines,atlas,images,layouts,warnings}=state.db;
      const names=engines.map(e=>e.name).join(' + ')||'图片资源';
      $('badge').textContent=names;
      $('badge').title=names+' · 查看识别依据';
      const lines=engines.map(e=>e.name+'  ·  '+e.path);
      const preview=layouts.length&&layouts.every(p=>p.startsWith('预览/'));
      lines.push((layouts.length-atlas.sheets.size)+(preview?' 个预览页':' 个源布局')+'  ·  '+(images.length-atlas.sprites.size)+' 张图片');
      if(preview)lines.push('预览页为界面截图和素材表，不包含原始场景。');
      if(atlas.sheets.size)lines.push(atlas.sheets.size+' 页图集  ·  '+atlas.sprites.size+' 个区域');
      if(!layouts.length)lines.push('当前工程仅提供独立图片预览和替换');
      if(warnings.length)lines.push('请检查资源 '+warnings.slice(0,5).join('、'));
      $('evidence').textContent=lines.join('\n');
      $('summary').textContent=state.name+' · '+(atlas.sheets.size?atlas.sheets.size+' 页图集 · '+atlas.sprites.size+' 个区域 · '+(images.length-atlas.sprites.size)+' 张原图':lines[engines.length]);
      $('layouts').textContent=atlas.sheets.size?(layouts.length===atlas.sheets.size?'图集':'布局 / 图集'):preview?'预览页':'皮肤';
      $('layouts').disabled=!layouts.length;
    }
    $('project').textContent=(owner.workspaceKind||'demo')==='demo'&&['未命名项目','示例工程'].includes(owner.name)?state.name||owner.name:owner.name;
    $('project').title=$('project').textContent;
    if(!state.db)$('name').textContent=owner.name;
    $('projects').title='项目保存在当前浏览器 · '+location.host;
    results();
  }
  function chosen(){return state.chosen[0]||''}
  function changed(p){return state.db.changes.get(p)||state.db.files.get(p)}

  function lock(value){
    busy=value;
    host.querySelector('.eng-grid').inert=value;
    host.querySelector('.eng-grid').setAttribute('aria-busy',String(value));
    for(const k of ['demo','folder','zip','link','export','projects','new','settings','manage-projects'])$(k).disabled=value;
    $('export').disabled=value||(!state.db?.changes.size&&!window.ExmlEditor?.hasUnsavedChanges);
  }
  async function guarded(work){
    if(busy)return;lock(true);
    try{await work()}finally{if(current())lock(false)}
  }
  function queue(){
    const jobs=$('jobs');jobs.replaceChildren();
    for(const run of owner.runs.filter(r=>r.engine||r.cells.some(c=>c.main?.engineOrigin))){
      const row=el('article');row.append(el('b',(run.refine?'局部精修 · ':'生图 · ')+(run.main?.name||'素材')),
        el('small',new Date(run.created).toLocaleString()),actions.renderGenerationProgress(run),actions.runActions(owner,run));
      jobs.append(row);
    }
    if(!jobs.children.length)jobs.textContent='暂无多引擎生成任务';
  }
  // A whole-page render is only interchangeable with an untransformed, full-size single layer.
  function singleImage(){
    if(!view||view.raster||view.layers.length!==1||view.refs.length!==1||view.missing.length)return;
    const [layer]=view.layers,[p]=view.refs;
    if(layer.asset!==p||layer.x!==0||layer.y!==0||layer.rotation||(layer.opacity??1)!==1||
      layer.w!==view.canvas.width||layer.h!==view.canvas.height)return;
    const nodes=view.nodes||[],images=nodes.filter(n=>n.visible&&n.properties.source);
    if(images.length!==1||nodes.some(n=>n.visible&&(n.alpha!==1||n.properties.text||n.properties.label)))return;
    const [{width,height,matrix:m,properties}]=images;
    if(width!==layer.w||height!==layer.h||properties.scale9Grid||m.a!==1||m.d!==1||m.b||m.c||m.tx||m.ty)return;
    return p;
  }
const entryFor=p=>catalog?.byPath.get(p);
  const elementName=p=>entryFor(p)?.elementName||leaf(entryFor(p)?.label||p);
  const isOnline=p=>!!entryFor(p)&&!entryFor(p).local;
  const imageTitle=p=>isOnline(p)?elementName(p)+'.'+entryFor(p).format:leaf(p);
  const canLocate=p=>state.db?.files.has(p)||isOnline(p);
  function pageGroup(){
    const mapped=catalog?.groups.find(g=>g.page===state.path||g.snapshot===state.path||g.items.some(r=>r.key===state.path));
    if(mapped)return mapped;
    if(view&&!view.raster){const items=[...new Set(view.refs)].map(p=>entryFor(p)).filter(Boolean);if(items.length)return {page:state.path,items}}
  }
  function pickElement(row){selectedElement=row;$('page-mark').disabled=!row;
    $('page-manage').disabled=$('page-deselect').disabled=!row;
    for(const b of $('elements').querySelectorAll('[data-element-key]'))b.setAttribute('aria-pressed',String(b.dataset.elementKey===row?.key));
    syncActions();message(row?'已选择 '+(row.elementName||row.label)+' · 开始生成将仅生成此元素，可查看成图和替换':'已取消元素选择');
  }
  async function openElementArt(row){await $('catalog').onclick();if(art.open){$('art-query').value='';$('art-filter').value='';$('art-group').value='';redrawArt(row,true)}}
  function mountElements(){
    const group=pageGroup(),target=view?.raster?view.canvas:document.getElementById('eeRenderFrame'),holder=view?.raster?frame:document.getElementById('eeArtboard');
    if(!group||group.page!==state.path&&group.snapshot!==state.path||!holder||tool!=='pointer'){elementOverlay?.clear();return}
    if(target.width!==view.canvas.width||target.height!==view.canvas.height)return;
    return elementOverlay?.mount({host:holder,target,items:group.items,page:group,nodes:view.nodes,resolve:s=>state.db.resolve(s,state.path),enabled:$('page-pick').checked});
  }
  function elementList(){
    const box=$('elements');
    const group=pageGroup();
    if(!group?.items.some(r=>r.key===selectedElement?.key))selectedElement=null;
    $('page-mark').disabled=!selectedElement;
    $('page-manage').disabled=$('page-deselect').disabled=!selectedElement;
    $('page-generate').disabled=!group;$('page-generate').title=group?'一次生成 '+group.items.length+' 个元素':'请先选择布局页或导入带有元素映射的工程';
    $('page-select').replaceChildren(...(catalog?.groups||[]).map(g=>new Option(leaf(g.page),g.page,false,g===group)));
    if(!group)$('page-status').textContent='请先选择布局页；截图项目需提供元素映射';
    box.replaceChildren();box.hidden=!group;
    if(!group)return;
    const head=el('div'),isPage=group.page===state.path;
    head.append(el('b','可替换元素'));
    if(!isPage)head.append(button('返回预览页',()=>locate(group.page)));
    box.append(head,el('small',isPage?'点击画布或下方缩略图选择元素；成图可从美术资源应用。':'只修改所选贴图，效果见「换皮试玩」。'));
    for(const r of group.items){
      const path=r.key,row=el('div'),open=button('',()=>elementOverlay.select(r)),img=el('img');
      open.title='选择 '+(r.elementName||r.label)+' · '+path;open.dataset.elementKey=path;
      open.setAttribute('aria-pressed',String(selectedElement?.key===path));
      img.src=artSrc(r);img.alt='';
      const name=el('span',r.elementName||r.label);
      if(state.db.changes.has(path))name.append(el('small','已替换'));
      else if(r.paths.length>1)name.append(el('small',r.paths.length+' 个发布位置'));
      open.append(img,name);
      const upload=button('替换',()=>{
        const input=el('input');input.type='file';input.accept='image/png,image/jpeg,image/webp';
        input.onchange=wrap(async()=>{
          if(!current()||!input.files.length)return;
          if(state.path!==path)await locate(path);
          if(view?.raster&&state.path===path)await replace(input.files[0],path);
        });
        input.click();
      });
      upload.title='上传同尺寸图片替换 '+r.elementName;
      const manage=button('成图/替换',()=>openElementArt(r)),edit=button('生图',()=>locate(path));
      row.append(open,manage,edit,upload);box.append(row);
    }
  }
  async function locate(path,origin){
    const db=state.db;
    if(isOnline(path)&&!db.files.has(path)){
      message('正在打开 '+elementName(path)+'…');
      await prepareArt(entryFor(path));
    }
    if(!db?.files.has(path)||origin&&await fingerprint(db.files.get(path))!==origin.fingerprint)
      throw Error('原始文件与本次生成不匹配，请切换到对应的工程版本');
    if(!current()||db!==state.db||!await keep())return;
    state.tab=db.images.includes(path)?'images':'layouts';state.query='';state.filter='';
    await select(path,'',[],-1,true);
    if(view&&state.path===path&&origin){
      const card=[...$('results').children].find(el=>el.dataset.task===origin.task);
      if(card)card.scrollIntoView({block:'nearest'});
    }
  }
  function applyPath(origin){
    if(!view||view.fingerprints.get(origin.path)!==origin.fingerprint)return;
    if(state.db.images.includes(origin.path)&&(state.chosen.includes(origin.path)||!chosen()&&view.refs.includes(origin.path)))return origin.path;
    if(!chosen()&&origin.path===state.path)return singleImage();
  }
  let submitting='';
  const phase={running:'生成中',draft:'等待提交',queued:'排队中',cancelled:'已取消',completed:'正在接收成图',failed:'生成失败',interrupted:'已中断'};
  function results(){
    if(!current())return;
    if($('queued').open)queue();
    const holder=$('results'),previous=holder.scrollTop,first=holder.firstElementChild?.dataset.task;
    holder.replaceChildren();
    const tasks=[];
    for(const run of owner.runs)for(const cell of run.cells){
      const origin=cell.main?.engineOrigin;
      if(!origin||cell.removedAt)continue;
      const p=applyPath(origin);
      const related=!!p||origin.path===state.path&&view?.fingerprints.get(origin.path)===origin.fingerprint;
      const active=!cell.result&&['running','draft','queued','completed'].includes(cell.state);
      tasks.push({run,cell,origin,p,related,active});
    }
    const active=tasks.filter(t=>t.active).length;
    $('result-title').textContent='生成结果'+(active?' · '+active+' 项进行中':submitting?' · 提交中':'');
    $('history').textContent=showHistory?'返回最近':'全部历史';
    if(submitting)holder.append(el('small',submitting));
    // Keep running and recent work visible through selection changes and reloads.
    const visible=tasks.filter((t,i)=>showHistory||t.active||t.related||i<6||t.run===tasks[0].run);
    visible.sort((a,b)=>Number(b.active)-Number(a.active));
    for(const {run,cell,origin,p,related,active} of visible){
      const row=el('div');row.dataset.task=cell.id;
      const name=elementName(origin.path);
      const when=new Date(run.created).toLocaleTimeString('zh-CN',{hour12:false});
      const label=el('small',cell.name+' · '+name+' · '+when);label.title=origin.path;
      row.append(label);
      const target=p||origin.path,game=entryFor(target);
      const openOrigin=()=>locate(origin.path,{...origin,task:cell.id});
      const jump=()=>{if(canLocate(origin.path)&&!related)row.append(button('定位原图',openOrigin))};
      if(cell.result){
        const img=el('img');img.src=url(cell.result);img.alt=cell.name;img.loading='lazy';
        const preview=button('',()=>actions.openResult(run,cell,owner));preview.title='预览成图';preview.append(img);row.append(preview);
        if(origin.elementSheet){
          row.append(button('查看拆分并批量替换',()=>sheetSuite.review(cell)),button('下载完整拼板',()=>actions.download(cell.result,'元素拼板.png')),
            el('small','一次生成 '+origin.elementSheet.cells.length+' 个元素，按固定分区拆分。确认后替换游戏贴图，可撤销最近批次。'));
          holder.append(row);continue;
        }
        if(p){
          const apply=button(game?'应用到元素':'应用成图',()=>{
            if(p!==applyPath(origin))throw Error('画布已变化，请重新选择原始素材');
            return replace(cell.result,p);
          });
          apply.className='sv-primary';apply.title='替换 '+p;row.append(apply);
          if(game?.duplicates)row.append(button('批量替换同图',()=>openBatch(game,cell.result)));
          if(state.db.changes.has(p))row.append(button('恢复原图',()=>modify(p,null,leaf(p)+' 恢复原图')));
        }else if(game)row.append(button('选择成图并替换元素',()=>generatedSuite.open(game)));else jump();
        row.append(button('下载',()=>actions.download(cell.result,imageTitle(origin.path).replace(/\.[^.]+$/,'')+'.png')));
        if(!related)row.append(el('small',canLocate(origin.path)?'请定位到原图后应用，避免覆盖其他素材。':'当前工程没有原图，仅可预览和下载。'));
        else if(!p)row.append(el('small','整页无法直接覆盖图层。请在「所用资源」勾选一张图片后生成。'));
        else if(catalog&&!game)row.append(el('small','只更新预览截图。要换游戏素材，请先选「可替换元素」或「美术资源」。'));
        else if(game)row.append(el('small','目标 · '+elementName(p)+'，应用后点「换皮试玩」查看。'));
        else if(p!==origin.path)row.append(el('small','替换单图层 · '+leaf(p)));
      }else{
        const status=el('strong',phase[cell.state]||cell.state||'等待中');status.className=active?'task-active':'';
        row.append(status);jump();
        if(cell.syncError||cell.error)row.append(el('small',cell.syncError||cell.error));
        else if(active)row.append(el('small',run.refine?'正在处理选区，完成后可查看合成结果。':'完成后在这里预览成图。'));
      }
      holder.append(row);
    }
    if(!holder.childElementCount)holder.append(el('small','提交后在这里查看进度和成图'));
    if(first&&holder.firstElementChild?.dataset.task===first)holder.scrollTop=previous;
  }

  function list(){
    const {db,tab,query}=state;if(!db)return;
    const images=tab==='images',filter=$('filter');
    pressed('layouts',!images);pressed('images',images);
    $('search').value=query;$('search').placeholder=images?'搜索图片路径…':db.atlas.sheets.size?'搜索图集或布局…':'搜索皮肤名称…';
    const groups=[...new Set(db.layouts.map(group))];
    filter.replaceChildren(new Option('全部引擎与工作包',''),...groups.map(g=>new Option(g,g)));
    filter.value=state.filter||'';filter.disabled=!groups.length||images;
    matches=db[tab].filter(p=>(images||!filter.value||group(p)===filter.value)&&(p+' '+(entryFor(p)?.label||'')).toLowerCase().includes(query.toLowerCase()));
    $('total').textContent=matches.length+(images?' 张图片':db.atlas.sheets.size&&db.atlas.sheets.size===db.layouts.length?' 页图集':db.atlas.sheets.size?' 个布局':$('layouts').textContent==='预览页'?' 个预览页':' 个皮肤')+' · 共 '+db[tab].length+' 项';
    const holder=$('list'),scroll=holder.scrollTop;holder.replaceChildren();
    if(!matches.length)holder.textContent='没有匹配项';
    const idx=matches.indexOf(state.path);
    const page=120;
    let first=Math.max(0,idx-12),last=Math.min(matches.length,first+page);
    if(matches.length<=240){first=0;last=matches.length}
    function rows(start,end){
      return matches.slice(start,end).map(p=>{
        const row=button('',()=>select(p));row.title=p;
        const title=images?imageTitle(p):leaf(p).replace(/(?:\.libgdx)?\.[^.]+$/i,'');
        const subtitle=images?entryFor(p)?.source||p.split('/').at(-2)||'图片':db.atlas.sheets.has(p)?'libGDX · '+db.atlas.sheets.get(p).regions.length+' 个区域':group(p);
        row.append(el('strong',title),el('small',(db.changes.has(p)?'已修改 · ':'')+subtitle));
        row.setAttribute('aria-pressed',String(state.path===p));return row;
      });
    }
    const before=button('加载前面的资源',()=>{
      const height=holder.scrollHeight,next=Math.max(0,first-page);
      before.after(...rows(next,first));first=next;
      if(!first)before.remove();
      holder.scrollTop+=holder.scrollHeight-height;
    });
    const more=button('加载更多',()=>{
      more.before(...rows(last,last+page));last+=page;
      if(last>=matches.length)more.remove();
    });
    if(first)holder.append(before);
    holder.append(...rows(first,last));
    if(last<matches.length)holder.append(more);
    holder.scrollTop=scroll;
    const selected=holder.querySelector('[aria-pressed=true]');
    if(selected&&!query){
      const rect=selected.getBoundingClientRect(),area=holder.getBoundingClientRect();
      if(rect.top<area.top||rect.bottom>area.bottom)holder.scrollTop+=rect.top-area.top-6;
    }
    $('images').disabled=false;
    $('prev').disabled=idx<=0;$('next').disabled=!matches.length||idx===matches.length-1;
    $('export').disabled=busy||(!db.changes.size&&!window.ExmlEditor?.hasUnsavedChanges);
    $('export').textContent='⇩ 导出所有修改过的资源'+(db.changes.size?' ('+db.changes.size+')':'');
  }
  function refs(){
    elementList();
    const holder=$('refs');holder.replaceChildren();
    for(const p of view?.refs||[]){
      const row=el('div'),img=el('img'),label=el('span',imageTitle(p)),check=el('input');
      const btn=button('',()=>pick([p]));
      img.src=url(changed(p));img.alt='';btn.title=p;btn.append(img,label);btn.setAttribute('aria-pressed',String(state.chosen.includes(p)));
      check.type='checkbox';check.checked=state.chosen.includes(p);check.setAttribute('aria-label','勾选 '+leaf(p));
      check.onchange=wrap(()=>pick(check.checked?[...state.chosen,p]:state.chosen.filter(x=>x!==p)));
      const tools=el('div');
      tools.append(button('查看引用',()=>find(leaf(p))),button('替换',async()=>{await pick([p]);$('replacement').click()}),
        ...(isOnline(p)&&!state.db.changes.has(p)?[]:[button(state.db.changes.has(p)?'恢复原图':'直接使用',()=>toggleAsset(p))]));
      row.append(check,btn,tools);holder.append(row);
    }
    $('picked').textContent='[勾选 '+state.chosen.length+']';
    $('res-count').textContent=(view?.refs.length||0)+' 项 · 已修改 '+(view?.refs.filter(p=>state.db.changes.has(p)).length||0);
    $('all').checked=!!view?.refs.length&&state.chosen.length===view.refs.length;
    $('all').disabled=!view?.refs.length||view.raster;
    $('whole').disabled=!view||view.raster;pressed('whole',!chosen());
    $('changes').hidden=state.chosen.length!==1;
    $('undo').disabled=!state.db?.changes.has(chosen());
    results();syncActions();
  }
  function syncActions(){
    const refine=tool!=='pointer',n=state.chosen.length||1;
    for(const key of ['genmode','refinemode','pointer','rect','lasso'])pressed(key,key===tool||(refine?key==='refinemode':key==='genmode'));
    const selected=chosen(),part=entryFor(selected);
    const snapshot=catalog?.groups.find(g=>g.page===state.path||g.snapshot===state.path);
    $('target').textContent=n>1?'已选 '+n+' 张独立素材':part?'游戏元素 · '+elementName(selected):
      snapshot?'仅预览截图 · 换游戏元素请点左侧缩略图':selected?leaf(selected):'完整界面 · '+leaf(state.path||'');
    $('run').disabled=!view||!target||(refine&&!regions.length);
    $('run').textContent=(refine?'开始精修':'开始生成')+' · '+(n*state.count)+' 张';
    if(!refine&&selectedElement&&pageGroup()?.page===state.path){$('target').textContent='选中游戏元素 · '+(selectedElement.elementName||selectedElement.label);$('run').textContent='生成选中元素 · '+state.count+' 张'}
    $('download').disabled=!view||(isOnline(state.path)&&!state.db.changes.has(state.path));
    $('tip').textContent=refine?(regions.length?'已选 '+regions.length+' 处，选区外保留原像素':'在画布上拖动圈选精修范围'):'使用本机 Codex 额度，仅提交所选主图、参考图及提示词。';
    $('clear').disabled=$('refine-clear').disabled=!regions.length;
    pressed('refine-rect',tool==='rect');pressed('refine-lasso',tool==='lasso');
  }
  async function pick(paths){
    if(!view)return;
    state.chosen=view.raster?[state.path]:paths;
    layerIndex=chosen()?view.layers.findIndex(l=>l.asset===chosen()):-1;
    tool='pointer';regions=[];target=null;refs();inspect();await stage();
    message(chosen()?'已选择 '+state.chosen.length+' 张素材':'已选择完整界面');
  }
  function drawOverlay(){
    if(!overlay||!target)return;
    const ctx=overlay.getContext('2d'),scale=target.width/Math.max(1,overlay.getBoundingClientRect().width);
    ctx.clearRect(0,0,overlay.width,overlay.height);
    ctx.lineWidth=1.5*scale;ctx.strokeStyle='#65d8ff';ctx.fillStyle='#3dabef38';
    const focus=view.layers[layerIndex];
    if(tool==='pointer'&&focus&&target===view.canvas)ctx.strokeRect(focus.x,focus.y,focus.w,focus.h);
    for(const [i,r] of [...regions,...(drag?.pending?[drag.pending]:[])].entries()){
      ctx.beginPath();
      if(r.points){for(const p of r.points)ctx.lineTo(p.x,p.y);ctx.closePath()}else ctx.rect(r.x,r.y,r.w,r.h);
      ctx.fill();ctx.stroke();ctx.save();ctx.fillStyle='#006aac';ctx.fillRect(r.x,r.y,18*scale,17*scale);
      ctx.font=12*scale+'px sans-serif';ctx.fillStyle='#fff';ctx.fillText(String(i+1),r.x+4*scale,r.y+13*scale);ctx.restore();
    }
  }
  function fit(){
    if(!frame||!target)return;
    const holder=frame.parentElement,s=Math.min((holder.clientWidth-30)/target.width,(holder.clientHeight-28)/target.height);
    frame.style.width=Math.max(1,Math.round(target.width*s*zoom))+'px';drawOverlay();
  }
  async function stage(){
    const id=++painting;
    host.querySelectorAll('.eng-refine-overlay').forEach(node=>node.remove());
    elementOverlay?.clear();
    const native=view&&!view.raster;
    $('refine-panel').hidden=tool==='pointer';
    host.classList.toggle('show-native',native);
    host.querySelector('.sv-center').hidden=native;
    if(native&&tool==='pointer'){
      observer?.disconnect();overlay=frame=null;drag=null;regions=[];
      target=document.getElementById('eeRenderFrame');syncActions();await mountElements();return;
    }
    observer?.disconnect();drag=null;regions=[];zoom=1;
    let canvas;
    if(view.raster)canvas=view.canvas;
    else canvas=document.getElementById('eeRenderFrame');
    if(id!==painting||!current())return;
    target=canvas;overlay=el('canvas');overlay.width=canvas.width;overlay.height=canvas.height;
    overlay.style.cursor=tool==='pointer'?'default':'crosshair';
    let holder;
    if(native){
      frame=null;holder=document.getElementById('eeArtboard');
      overlay.className='eng-refine-overlay';overlay.setAttribute('aria-label','主画布局部精修选区');holder.append(overlay);
    }else{
      frame=el('div');frame.append(canvas,overlay);holder=$('stage');holder.replaceChildren(frame);
    }
    $('size').textContent=canvas.width+' × '+canvas.height+' px';
    $('path').textContent=state.path;fit();
    observer=new ResizeObserver(()=>{
      if(native){
        const src=document.getElementById('eeRenderFrame');target=src;canvas=src;
        if(overlay.width!==src.width||overlay.height!==src.height){overlay.width=src.width;overlay.height=src.height;regions=[];syncActions()}
        drawOverlay();
      }else fit();
    });observer.observe(holder);
    function point(e){
      const box=overlay.getBoundingClientRect();
      return {x:Math.round(Math.max(0,Math.min(1,(e.clientX-box.left)/box.width))*canvas.width),
        y:Math.round(Math.max(0,Math.min(1,(e.clientY-box.top)/box.height))*canvas.height)};
    }
    overlay.onpointerdown=e=>{
      if(e.button!==0)return;
      if(native)e.stopPropagation();
      const start=point(e);
      if(tool==='pointer'){
        layerIndex=view.layers.findLastIndex(l=>start.x>=l.x&&start.y>=l.y&&start.x<l.x+l.w&&start.y<l.y+l.h);
        inspect();drawOverlay();return;
      }
      overlay.setPointerCapture(e.pointerId);
      drag={start,points:tool==='lasso'?[start]:null};
    };
    overlay.onpointermove=e=>{if(native)e.stopPropagation();if(drag){drag.pending=actions.currentRefineShape(drag,point(e));drawOverlay()}};
    overlay.onpointerup=e=>{
      if(native)e.stopPropagation();
      if(!drag)return;
      const shape=actions.currentRefineShape(drag,point(e));drag=null;
      if(shape.w>=3&&shape.h>=3&&(!shape.points||shape.points.length>=3))regions.push(shape);
      else message('选区过小，请重新圈选',true);
      drawOverlay();syncActions();
    };
    overlay.onpointercancel=()=>{drag=null;drawOverlay()};
    syncActions();
    await mountElements();
  }
const bridge=layoutBridge(host,{
    projectKey:owner.id,
    async saved(){await saveChanges();list();message('已保存到本机浏览器')},
    dirty(dirty){$('export').disabled=busy||(!dirty&&!state.db?.changes.size)},
    suspended(){return !host.classList.contains('show-native')},
    navigate:path=>select(path),
    exportLayout:blob=>exportZip(true,blob),
    rendered(paths,canvas,nodes){
      if(!view||view.raster)return;
      const previous=singleImage();
      view.nodes=nodes;
      const next=[...new Set(paths)];
      if(next.join('\n')!==view.refs.join('\n')){
        view.refs=next;
        state.chosen=state.chosen.filter(p=>next.includes(p));
        for(const p of next)if(!view.fingerprints.has(p)){
          const map=view.fingerprints;
          fingerprint(state.db.files.get(p)).then(hash=>map.set(p,hash));
        }
        refs();
      }else if(previous!==singleImage())results();
      if(tool==='pointer')mountElements()?.catch(error=>message(error.message,true));
    }
  });
  function inspect(){
    if(!view||view.raster||!chosen())return;
    const match=view.nodes?.find(n=>n.properties.source&&state.db.resolve(n.properties.source,state.path)===chosen());
    if(match)ExmlEditor.select(match.key);
  }
  async function keep(){
    if(!view||view.raster||!window.ExmlEditor?.hasUnsavedChanges)return true;
    await ExmlEditor.save();
    if(ExmlEditor.hasUnsavedChanges){message('当前修改无法保存，请检查属性或撤销修改',true);return false}
    return true;
  }
const art=$('art'), grid=$('art-grid'),pageSize=36;
  let catalog=null,subset=[],filteredArt=[],artEntries=[],offset=0,selectedArt,artToken=0,artBusy=false;
  const expandedArt=new Set(),collapseKey='engine-skin-workbench:collapse-similar';
  try{$('art-collapse').checked=localStorage.getItem(collapseKey)==='true'}catch{}
  const artLinks=new Map();
  function releaseArtUrls(){
    for(const url of artLinks.values())URL.revokeObjectURL(url);
    artLinks.clear();
  }
  function artStatus(msg,error=false){
    $('art-status').textContent=msg;
    $('art-status').classList.toggle('error',error);
  }
  function artSrc(row,original=false){
    const blob=(!original&&state.db.changes.get(row.key))||state.db.files.get(row.key);
    if(!blob)return catalog.base+row.paths[0];
    if(!artLinks.has(blob))artLinks.set(blob,URL.createObjectURL(blob));
    return artLinks.get(blob);
  }
  function artImage(row){
    const image=el('img');image.alt='';image.referrerPolicy='no-referrer';image.draggable=false;
    image.onerror=()=>image.replaceWith(el('small','图片暂不可用'));
    image.src=artSrc(row);return image;
  }
  function pickArt(row){
    ++artToken;selectedArt=row;
    for(const card of grid.children){
      const entry=artEntries.find(e=>e.row.uid===card.dataset.id);
      card.setAttribute('aria-pressed',String(!!row&&!!entry?.members.includes(row)));
    }
    $('art-preview').replaceChildren();
    $('art-replace').disabled=true;$('art-undo').disabled=!row||!state.db.changes.has(row.key);
    $('art-name').textContent=row?.label||'没有匹配的图片';
    $('art-targets').textContent=row?[...row.paths,...row.frames].join('\n'):'';
    $('art-detail').textContent='';
    $('art-edit').hidden=!row;
    $('art-batch').disabled=!row;
    const generated=row?generatedSuite?.candidates(row).length||0:0;
    $('art-generated').disabled=!generated;$('art-generated').textContent='选择生成结果并替换'+(generated?' · '+generated+' 张':'');
    $('art-original').disabled=!row;
    $('art-batch').textContent='批量替换同图'+(row?' · '+sameRows(row).length+' 张':'');
    const members=row?.duplicates?filteredArt.filter(r=>r.duplicates===row.duplicates):[];
    $('art-members-panel').hidden=members.length<2;
    $('art-members').replaceChildren(...members.map(r=>new Option(r.label+(state.db.changes.has(r.key)?' · 已替换':''),r.key)));
    if(row)$('art-members').value=row.key;
    $('art-expand').hidden=!$('art-collapse').checked||members.filter(r=>!state.db.changes.has(r.key)).length<2;
    $('art-expand').textContent=expandedArt.has(row?.duplicates?.[0].key)?'收起此组':'展开此组';
    if(!row)return;
    $('art-file').accept='image/'+(row.format==='jpg'?'jpeg':row.format);
    const img=artImage(row),token=artToken;
    img.style.cursor='zoom-in';img.title='点击放大当前素材';img.onclick=wrap(async()=>assetSuite.preview(state.db.changes.get(row.key)||await fetchArtOriginal(row),'当前素材 · '+row.label));
    $('art-preview').append(img);
    const describe=()=>{
      if(token!==artToken||!img.naturalWidth)return;
      const mode=state.db.changes.has(row.key)?'已替换':row.local?'本地预览':'在线预览';
      $('art-detail').textContent=mode+' · '+row.format.toUpperCase()+' · '+img.naturalWidth+' × '+img.naturalHeight+' px\n'+row.source+' · '+row.paths.length+' 个发布路径 · '+row.frames.length+' 个帧名';
      $('art-replace').disabled=artBusy;
    };
    img.onload=describe;if(img.complete)describe();
  }
  function redrawArt(preferred,locate=false){
    releaseArtUrls();
    const q=$('art-query').value.trim().toLowerCase(),group=$('art-group').value,filter=$('art-filter').value;
    const changed=state.db.changes;
    filteredArt=catalog.rows.filter(row=>(!group||row.groups.includes(group))&&(!q||row.search.includes(q))&&
      (!filter||({generated:!!generatedSuite?.candidates(row).length,changed:changed.has(row.key),local:!!row.local,remote:!row.local,multi:row.paths.length>1,duplicate:!!row.duplicates})[filter]));
    artEntries=foldAssets(filteredArt,changed,$('art-collapse').checked,expandedArt);
    for(const entry of artEntries)if(entry.members.includes(preferred))entry.row=preferred;
    subset=artEntries.map(e=>e.row);
    if(locate&&subset.includes(preferred))offset=Math.floor(subset.indexOf(preferred)/pageSize)*pageSize;
    if(offset>=subset.length)offset=Math.max(0,Math.floor((subset.length-1)/pageSize)*pageSize);
    const slice=subset.slice(offset,offset+pageSize);
    grid.replaceChildren(...slice.map(row=>{
      const btn=button('',()=>pickArt(row)),box=el('span');
      box.className='art-thumb';box.append(artImage(row));
      btn.dataset.id=row.uid;btn.title=row.label;
      btn.append(box,el('b',leaf(row.label)),el('small',(changed.has(row.key)?'已替换 · ':'')+row.source));
      const members=artEntries.find(e=>e.row===row).members;
      if(members.length>1)btn.append(el('small','已折叠 · '+members.length+' 张候选'));
      else if(row.duplicates)btn.append(el('small','同图候选 · '+row.duplicates.length+' 张'+(changed.has(row.key)?' · 单独显示':'')));
      return btn;
    }));
    grid.scrollTop=0;
    $('art-prev').disabled=!offset;$('art-next').disabled=offset+pageSize>=subset.length;
    $('art-export').disabled=!catalog.rows.some(r=>changed.has(r.key)&&changed.get(r.key)!==state.db.files.get(r.key));
    artStatus(subset.length?($('art-collapse').checked?'匹配 '+filteredArt.length+' 张 · 显示 '+subset.length+' 项 · 隐藏 '+(filteredArt.length-subset.length)+' 张':'共 '+subset.length+' 张')+' · 第 '+(1+offset/pageSize)+' / '+Math.ceil(subset.length/pageSize)+' 页':'未找到匹配项');
    $('art-batch-undo').disabled=!state.lastBatch;
    pickArt(slice.includes(preferred)?preferred:slice[0]);
  }
  function artLock(value){
    artBusy=value;
    for(const node of art.querySelectorAll('header,.art-bar,.art-body,footer'))node.inert=value;
  }
  async function applyArt(row,file){
    if(!row||artBusy)return;
    const db=state.db,before=db.changes.get(row.key);let sizeChange=null;
    artLock(true);
    try{
      if(file){
        if(file.size>32*1024*1024)throw Error('请选择 32 MB 以内的图片');
        const head=new Uint8Array(await file.slice(0,12).arrayBuffer());
        if(row.format==='webp'){
          if(String.fromCharCode(...head.slice(0,4),...head.slice(8))!=='RIFFWEBP')throw Error('请使用同格式 WebP 图片');
        }else if(row.format==='jpg'){if(head[0]!==255||head[1]!==216||head[2]!==255)throw Error('请选择有效的 JPEG 图片')}else if(head.slice(0,8).join()!=='137,80,78,71,13,10,26,10')throw Error('请选择有效的 PNG 图片');
        const origin=el('img');origin.referrerPolicy='no-referrer';origin.src=artSrc(row,true);
        await origin.decode();
        const bitmap=await createImageBitmap(file);
        try{
          sizeChange=[[origin.naturalWidth,origin.naturalHeight],[bitmap.width,bitmap.height]];
          if(bitmap.width*bitmap.height>20000000)throw Error('图片像素过大，请缩小后重试');
          if(bitmap.width!==origin.naturalWidth||bitmap.height!==origin.naturalHeight){
            if(taskSuite.mode()==='skin')throw Error('简单换皮需要同尺寸图片 '+origin.naturalWidth+' × '+origin.naturalHeight+' px；需要改尺寸时选择微调换皮');
            if(row.frames.length||db.atlas.sheets.has(row.key)||db.atlas.sprites.has(row.key))throw Error('图集改尺寸需要在工程副本中同步调整切片和引用，请通过任务中心处理');
            sizeChange=[[origin.naturalWidth,origin.naturalHeight],[bitmap.width,bitmap.height]];
          }
        }finally{bitmap.close()}
        const blob=new Blob([await file.arrayBuffer()],{type:'image/'+(row.format==='jpg'?'jpeg':row.format)});
        db.changes.set(row.key,blob);
      }else db.changes.delete(row.key);
      try{await saveChanges()}
      catch(err){if(before)db.changes.set(row.key,before);else db.changes.delete(row.key);throw err}
      if(sizeChange)await taskSuite.dimensionChange(row.key,...sizeChange);
      else if(!file)await taskSuite.clearDimensionChange(row.key);
      if(view?.refs.includes(row.key)||state.path===row.key){
        await select(state.path,state.mode,state.chosen,-1,true);
      }
      list();artLock(false);redrawArt(row);
      artStatus(file?'已保存替换 · 覆盖 '+row.paths.length+' 个发布路径'+(taskSuite.mode()!=='skin'?' · 改尺寸项需检查布局、碰撞与动画':''):'已恢复原图');
    }catch(e){artStatus(e.message,true)}
    finally{artLock(false)}
  }
  async function exportArt(){
    const entries=Object.create(null);
    let count=0,bytes=0;
    for(const row of catalog.rows){
      const blob=state.db.changes.get(row.key);
      if(!blob||blob===state.db.files.get(row.key))continue;
      if((bytes+=blob.size*row.paths.length)>160*1024*1024)throw Error('本次替换超过 160 MB，请分批操作');
      const data=new Uint8Array(await blob.arrayBuffer());
      for(const p of row.paths)entries[p]=data;
      count++;
    }
    if(!count)throw Error('尚无图片替换');
    if(taskSuite.hasMetadata())entries['workstation.task.json']=new TextEncoder().encode(JSON.stringify(owner.taskWorkflow,null,2));
    actions.download(new Blob([fflate.zipSync(entries,{level:0})],{type:'application/zip'}),'H5-图片替换.zip');
    artStatus('已导出 '+count+' 张替换图 · '+Object.keys(entries).length+' 个发布路径');
  }
  async function initCatalog(db){
    detachPlay?.();$('play').hidden=$('art-play').hidden=true;
    catalog=null;expandedArt.clear();$('catalog').hidden=true;
    let source=db.files.get('workstation.art.json');
    state.intake=null;
    try{const meta=db.files.get('workstation.intake.json');if(meta){const data=JSON.parse(await meta.text());if(/^[a-f0-9]{32}$/.test(data.id))state.intake=data}}catch{}
    if(!source){
      const rows=[];
      for(const path of db.images){
        if(!db.files.has(path)||! /\.(png|jpe?g|webp)$/i.test(path))continue;
        const hash=await fingerprint(new Blob([path])),uid=hash.slice(0,8)+'-'+hash.slice(8,12)+'-'+hash.slice(12,16)+'-'+hash.slice(16,20)+'-'+hash.slice(20,32);
        rows.push({uid,label:path,source:path.split('/').slice(0,-1).join('/')||'主目录',local:path,paths:[path],frames:[],format:/\.webp$/i.test(path)?'webp':/\.png$/i.test(path)?'png':'jpg'});
      }
      if(!rows.length){assetSuite?.refresh();return}
      source=new Blob([JSON.stringify({version:2,kind:'local-assets',base:'',rows})],{type:'application/json'});
    }
    if(source.size>6000000)return;
    try{
      const {base,rows,elementGroups,kind}=JSON.parse(await source.text()),localCatalog=kind==='local-assets',u=localCatalog?{href:'',hostname:'本机'}:new URL(base);
      if(!localCatalog&&(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!u.pathname.endsWith('/')||!Array.isArray(rows)||!rows.length||rows.length>12000))throw Error();
      if(!Array.isArray(rows)||!rows.length||rows.length>12000)throw Error();
      const keys=new Set(),paths=new Set(),groups=new Set();
      for(const r of rows){
        if(!/^[\da-f-]{36}$/i.test(r.uid)||typeof r.label!=='string'||typeof r.source!=='string'||!Array.isArray(r.frames)||!Array.isArray(r.paths)||!r.paths.length)throw Error();
        if(r.paths.length>64||r.frames.some(f=>typeof f!=='string'))throw Error();
        if(localCatalog){
          if(!r.local||!db.images.includes(r.local)||r.paths.length!==1||r.paths[0]!==r.local||!['png','jpg','webp'].includes(r.format))throw Error();
          r.groups=[r.source];groups.add(r.source);
        }else r.groups=r.paths.map(p=>{
          if(typeof p!=='string'||!/^assets\/[\w-]+\/native\/[a-f0-9]{2}\/[a-f0-9-]{36}\.[a-f0-9]+\.(png|webp)$/i.test(p)||!['png','webp'].includes(r.format)||!p.endsWith('.'+r.format)||paths.has(p)||!p.includes('/'+r.uid+'.'))throw Error();
          paths.add(p);const g=p.split('/')[1];groups.add(g);return g;
        });
        if(r.local&&!db.images.includes(r.local))throw Error();
        r.key=r.local||r.paths[0];
        if(!r.local&&db.files.has(r.key)&&!db.onlineRefs?.has(r.key))throw Error();
        if(keys.has(r.key))throw Error();keys.add(r.key);
        r.search=[r.uid,r.label,r.local,r.source,...r.paths,...r.frames].join('\n').toLowerCase();
      }
      const byPath=new Map(rows.map(r=>[r.key,r])),byId=new Map(rows.map(r=>[r.uid,r]));
      await identifyDuplicates(rows,db);
      catalog={base:u.href,rows,byPath,groups:[]};
      if(Array.isArray(elementGroups))for(const group of elementGroups.slice(0,200)){
        if(!db.layouts.includes(group?.page)||!Array.isArray(group.items))continue;
        const items=[];
        for(const spec of group.items.slice(0,40)){
          const row=byId.get(spec?.uid);
          if(!row?.local||typeof spec.name!=='string')continue;
          row.elementName=spec.name.slice(0,64);items.push(row);
        }
        const rects=Object.fromEntries(group.items.filter(s=>s?.rect&&typeof s.uid==='string').map(s=>[s.uid,s.rect]));
        if(items.length)catalog.groups.push({page:group.page,snapshot:group.snapshot,items,rects});
      }
      $('art-group').replaceChildren(new Option('全部资源包',''),...[...groups].sort().map(g=>new Option(g,g)));
      $('catalog').textContent='美术资源 · '+rows.length;
      $('catalog').hidden=false;
      if(!localCatalog&&state.storageKey&&current()){
        detachPlay=setupPlay({panel:$('play'),shortcut:$('art-play'),version:state.storageKey.split(':').pop(),rows,db,current,
          notify:(note,bad)=>{if(art.open)artStatus(note,bad);else message(note,bad)},
          openArt:async()=>{
            if(!art.open)await $('catalog').onclick();
            if(art.open)artStatus('还没有可试玩的替换贴图。请先替换一张游戏图片，修改整页截图只影响预览。',true);
          }});
      }
      $('art-stats').textContent=rows.length+' 张图片 · '+rows.filter(r=>r.local).length+' 张本地'+(localCatalog?' · 支持同图分组和全局生图':' · 其余按需从 '+u.hostname+' 预览');
      assetSuite?.refresh();
    }catch{db.warnings.push('workstation.art.json')}
  }
  click('catalog',async()=>{
    if(!catalog||!await keep())return;
    const remote=!state.storageKey&&catalog.rows.some(row=>!row.local);
    $('art-query').value=isOnline(state.path)?entryFor(state.path).uid:'';$('art-filter').value='';$('art-group').value='';offset=0;
    art.showModal();
    if(remote&&!catalog.accepted){
      grid.replaceChildren(button('从 '+new URL(catalog.base).hostname+' 加载在线预览',()=>{catalog.accepted=true;redrawArt()}));
      $('art-export').disabled=$('art-prev').disabled=$('art-next').disabled=true;
      art.querySelector('.art-bar').inert=true;pickArt(null);
      grid.firstChild.addEventListener('click',()=>art.querySelector('.art-bar').inert=false);
      return;
    }
    art.querySelector('.art-bar').inert=false;redrawArt();
  });
  art.oncancel=e=>{if(artBusy)e.preventDefault()};
  art.onclose=()=>{++artToken;grid.replaceChildren();$('art-preview').replaceChildren();releaseArtUrls()};
  click('art-close',()=>art.close());
// Keep an on-demand reference outside the saved project source. Only edits go to db.changes.
  async function fetchArtOriginal(row){
    const db=state.db,source=catalog;
    if(!row)throw Error('没有选择素材');
    if(db.files.has(row.key))return db.files.get(row.key);
    const version=state.storageKey?.split(':').pop();
    if(!version&&!source.accepted)throw Error('请在「美术资源」确认在线预览来源后再编辑');
    let response;
    try{
      const signal=AbortSignal.timeout(21000);
      response=version?await fetch('/api/play/edit-source',{method:'POST',signal,headers:{
        'X-Workstation':'play-v1','X-Demo-Version':version,'X-Art-Uid':row.uid
      }}):await fetch(source.base+row.paths[0],{mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal});
    }catch{throw Error(version?'读取在线贴图超时或连接中断，请重试':'此图片无法跨域读取，请导入本地原图或手动替换')}
    if(!response.ok){
      const detail=version?await response.json().catch(()=>({})):null;
      throw Error(detail?.error||'无法打开在线贴图，请检查网络和原图地址');
    }
    if(Number(response.headers.get('content-length'))>32*1024*1024)throw Error('单图最大 32 MB');
    const blob=await response.blob();
    if(blob.type.split(';')[0]!=='image/'+row.format||blob.size>32*1024*1024)throw Error('图片格式不符或超过 32 MB');
    const bitmap=await createImageBitmap(blob).catch(()=>null);
    if(!bitmap)throw Error('在线图片解码失败，请重新选择');
    const {width,height}=bitmap;bitmap.close();
    if(!width||!height||width>8192||height>8192||width*height>20000000)throw Error('图片尺寸超过画布上限');
    if(!current()||state.db!==db||source!==catalog)throw Error('项目已切换，请重新选择');
    return blob;
  }
  async function prepareArt(row){
    const db=state.db;
    if(!row||db.files.has(row.key))return;
    const blob=await fetchArtOriginal(row);
    if(db.files.has(row.key))return;
    (db.onlineRefs??=new Set()).add(row.key);
    db.files.set(row.key,blob);db.images.unshift(row.key);
  }
  async function openArtEditor(){
    const row=selectedArt;
    if(artBusy||!row)return;
    const ticket=artToken;
    artLock(true);
    try{
      if(!row.local)artStatus('正在打开 '+row.label+'…');
      await prepareArt(row);
      if(!current()||!art.open||ticket!==artToken)return;
      art.close();state.tab='images';state.query='';
      await select(row.key);
      if(view?.raster&&state.path===row.key){
        $('prompt').focus();
        message('已打开 '+elementName(row.key)+' · 生成后点「应用到元素」');
      }
    }catch(e){if(current())artStatus(e.message,true)}
    finally{artLock(false)}
  }
  click('art-edit',openArtEditor);
  for(const k of ['art-query','art-filter','art-group'])$(k).oninput=()=>{offset=0;redrawArt()};
  $('art-collapse').onchange=()=>{
    try{localStorage.setItem(collapseKey,String($('art-collapse').checked))}catch{}
    if($('art-collapse').checked)$('global-dedup').checked=true;
    expandedArt.clear();offset=0;redrawArt(selectedArt,true);
  };
  $('art-members').onchange=()=>redrawArt(catalog.byPath.get($('art-members').value),true);
  click('art-expand',()=>{
    const key=selectedArt?.duplicates?.[0].key;if(!key)return;
    if(expandedArt.has(key))expandedArt.delete(key);else expandedArt.add(key);
    redrawArt(selectedArt,true);
  });
  click('art-next',()=>{offset+=pageSize;redrawArt()});
  click('art-prev',()=>{offset-=pageSize;redrawArt()});
  click('art-replace',()=>$('art-file').click());
  $('art-file').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)return applyArt(selectedArt,f)};
  click('art-undo',()=>applyArt(selectedArt,null));
  click('art-export',async()=>{artLock(true);try{await exportArt()}catch(e){artStatus(e.message,true)}finally{artLock(false)}});

  const batch=$('batch');
  let batchContext=null,batchSerial=0,batchSaving=false;
  const batchUrls=[];
  function batchImage(blob){
    const image=el('img');image.alt='';
    const src=URL.createObjectURL(blob);batchUrls.push(src);image.src=src;return image;
  }
  function batchStatus(text,bad=false){$('batch-status').textContent=text;$('batch-status').classList.toggle('error',bad)}
  const sameRows=row=>row?.duplicates||[row];
  function batchCount(){
    const ctx=batchContext;if(!ctx)return;
    const ready=ctx.items.filter(i=>i.verified),selected=ready.filter(i=>i.check.checked);
    $('batch-count').textContent='已选 '+selected.length+' 张 · '+selected.reduce((n,i)=>n+i.row.paths.length,0)+' 个发布位置';
    $('batch-apply').disabled=batchSaving||!ctx.done||!ctx.blob||!selected.length;
    $('batch-all').checked=!!ready.length&&selected.length===ready.length;
    $('batch-all').indeterminate=selected.length>0&&selected.length<ready.length;
    $('batch-all').disabled=batchSaving||!ctx.done||!ready.length;
    $('batch-choose').disabled=batchSaving||!ctx.done;
  }
  async function batchReplacement(file,ctx){
    if(!file||ctx!==batchContext)return;
    if(file.size>32*1024*1024)throw Error('请选择 32 MB 以内的图片');
    const head=new Uint8Array(await file.slice(0,12).arrayBuffer());
    const png=head.slice(0,8).join()==='137,80,78,71,13,10,26,10';
    const webp=String.fromCharCode(...head.slice(0,4),...head.slice(8))==='RIFFWEBP';
    const jpeg=head[0]===255&&head[1]===216&&head[2]===255;
    if(ctx.row.format==='png'?!png:ctx.row.format==='jpg'?!jpeg:!webp)throw Error('请使用同格式 '+ctx.row.format.toUpperCase()+' 图片');
    const bitmap=await createImageBitmap(file);
    try{if(bitmap.width!==ctx.width||bitmap.height!==ctx.height)throw Error('需要同尺寸图片 '+ctx.width+' × '+ctx.height+' px')}
    finally{bitmap.close()}
    if(ctx!==batchContext)return;
    ctx.blob=new Blob([await file.arrayBuffer()],{type:'image/'+(ctx.row.format==='jpg'?'jpeg':ctx.row.format)});
    $('batch-after').replaceChildren(batchImage(ctx.blob));
    $('batch-source').textContent='新图已就绪 · '+ctx.width+' × '+ctx.height+' px';
    batchCount();
  }
  async function openBatch(row,replacement){
    if(!row||!await keep())return;
    const db=state.db,source=catalog,ticket=++batchSerial;
    const ctx={row,db,items:[],done:false,blob:null};batchContext=ctx;
    const rows=sameRows(row);
    $('batch-name').textContent=row.label;
    $('batch-description').textContent=rows.length+' 张候选 · '+rows.reduce((n,r)=>n+r.paths.length,0)+' 个发布位置';
    $('batch-before').replaceChildren();$('batch-after').replaceChildren();$('batch-list').replaceChildren();
    $('batch-source').textContent='选择新图，或使用当前已替换图片';
    $('batch-file').accept='image/'+(row.format==='jpg'?'jpeg':row.format);
    batchStatus('正在逐张读取原图并核对完整 SHA-256…');
    batch.showModal();batchCount();
    const valid=()=>current()&&db===state.db&&catalog===source&&batch.open&&ticket===batchSerial;
    try{
      const original=await fetchArtOriginal(row);
      if(!valid())return;
      const hash=await fingerprint(original),bitmap=await createImageBitmap(original);
      ctx.width=bitmap.width;ctx.height=bitmap.height;bitmap.close();
      $('batch-before').append(batchImage(original));
      for(const candidate of rows){
        if(!valid())return;
        const item={row:candidate},label=el('label'),check=el('input'),detail=el('div'),status=el('small','正在核对');
        check.type='checkbox';check.disabled=true;item.check=check;
        detail.append(el('b',candidate.label),el('small',candidate.source+' · '+candidate.paths.length+' 个发布位置'));
        label.append(check,el('span'),detail,status);$('batch-list').append(label);ctx.items.push(item);
        try{
          const blob=candidate===row?original:await fetchArtOriginal(candidate);
          if(!valid())return;
          if(candidate.format!==row.format||await fingerprint(blob)!==hash)throw Error('原图内容不同，已排除');
          item.verified=true;check.disabled=false;
          item.before=db.changes.get(candidate.key)||null;
          check.checked=!item.before||candidate===row;
          label.children[1].replaceWith(batchImage(blob));
          status.textContent=item.before?'已单独修改，请按需勾选':'原图完全一致';
        }catch(error){status.textContent=error.message;label.title=error.message}
        check.onchange=batchCount;
      }
      if(!valid())return;
      ctx.done=true;
      batchStatus('已核对 '+ctx.items.filter(i=>i.verified).length+' 张。其他已修改素材默认不勾选，请检查后确认。');
      const file=replacement||db.changes.get(row.key);
      if(file){
        let output=file;
        if(replacement&&row.format==='webp'){
          const image=await createImageBitmap(file);
          try{
            if(image.width!==ctx.width||image.height!==ctx.height)throw Error('生成图尺寸与原图不符');
            const canvas=el('canvas');canvas.width=image.width;canvas.height=image.height;
            canvas.getContext('2d').drawImage(image,0,0);
            output=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.98));
            if(output?.type!=='image/webp')throw Error('浏览器不支持 WebP 转换');
          }finally{image.close()}
        }
        await batchReplacement(output,ctx);
      }
    }catch(error){if(valid()){ctx.done=true;batchStatus(error.message,true)}}
    finally{if(valid())batchCount()}
  }
  async function refreshBatchView(note){
    if(view&&(state.db.changes.has(state.path)||view.refs.some(p=>entryFor(p))))await select(state.path,state.mode,state.chosen,-1,true);
    list();if(art.open)redrawArt(selectedArt);refs();message(note);if(art.open)artStatus(note);
    $('art-batch-undo').disabled=!state.lastBatch;
  }
  click('batch-apply',async()=>{
    const ctx=batchContext;if(!ctx?.done||!ctx.blob||batchSaving)return;
    const chosen=ctx.items.filter(i=>i.verified&&i.check.checked);
    if(!chosen.length)return;
    batchSaving=true;$('batch-cancel').disabled=true;batchCount();
    const oldBatch=state.lastBatch,previous=new Map(ctx.db.changes);
    try{
      if(ctx.db!==state.db)throw Error('项目已切换');
      const hash=await fingerprint(ctx.blob);
      const entries=chosen.map(i=>({key:i.row.key,before:ctx.db.changes.get(i.row.key)||null}));
      for(const item of chosen)ctx.db.changes.set(item.row.key,ctx.blob);
      state.lastBatch={hash,entries};
      try{await saveChanges()}
      catch(error){ctx.db.changes=previous;state.lastBatch=oldBatch;throw error}
      batch.close();
      await refreshBatchView('已批量替换 '+chosen.length+' 张素材 · '+chosen.reduce((n,i)=>n+i.row.paths.length,0)+' 个发布位置，可换皮试玩');
    }catch(error){batchStatus(error.message,true)}
    finally{batchSaving=false;$('batch-cancel').disabled=false;batchCount()}
  });
  click('art-batch-undo',async()=>{
    const last=state.lastBatch;if(!last||artBusy)return;
    artLock(true);
    const db=state.db,previous=new Map(db.changes);
    try{
      let count=0;
      for(const item of last.entries){
        const blob=db.changes.get(item.key);
        if(!blob||await fingerprint(blob)!==(item.hash||last.hash))continue;
        if(item.before)db.changes.set(item.key,item.before);else db.changes.delete(item.key);
        count++;
      }
      state.lastBatch=null;
      try{await saveChanges()}catch(error){db.changes=previous;state.lastBatch=last;throw error}
      await refreshBatchView('已撤销最近批次 '+count+' 张，之后单独修改的素材已保留');
    }catch(error){artStatus(error.message,true)}finally{artLock(false)}
  });
  click('art-batch',()=>openBatch(selectedArt));
  click('batch-cancel',()=>{if(!batchSaving)batch.close()});
  click('batch-choose',()=>$('batch-file').click());
  $('batch-file').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';
    const ctx=batchContext;if(ctx){ctx.blob=null;$('batch-after').replaceChildren();$('batch-source').textContent='正在校验新图…';batchCount()}
    try{await batchReplacement(file,ctx)}catch(error){batchStatus(error.message,true);$('batch-source').textContent='请重新选择同格式同尺寸的新图'}
  };
  $('batch-all').onchange=e=>{for(const item of batchContext?.items||[])if(item.verified)item.check.checked=e.target.checked;batchCount()};
  batch.oncancel=e=>{if(batchSaving)e.preventDefault()};
  batch.onclose=()=>{++batchSerial;batchContext=null;for(const src of batchUrls.splice(0))URL.revokeObjectURL(src)};

  async function identifyDuplicates(rows,db){
    const parent=new Map(rows.map(r=>[r,r])),hints=new Map(),local=new Map();
    const root=r=>{while(parent.get(r)!==r)r=parent.get(r);return r};
    function join(map,key,r){if(map.has(key))parent.set(root(r),root(map.get(key)));else map.set(key,r)}
    for(const r of rows){
      if(/^[a-f0-9]{32}-[1-9][0-9]{0,8}$/.test(r.digestHint||''))join(hints,r.format+':'+r.digestHint,r);
      if(r.local)join(local,r.format+':'+await fingerprint(db.files.get(r.key)),r);
    }
    const groups=new Map();
    for(const r of rows){const key=root(r);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r)}
    for(const group of groups.values())if(group.length>1)for(const r of group)r.duplicates=group;
  }

  async function exportZip(one,layout){
    const entries=Object.create(null);
    for(const [p,blob] of state.db.changes){
      if(one&&p!==state.path&&!view.refs.includes(p))continue;
      entries[p]=new Uint8Array(await blob.arrayBuffer());
    }
    if(one)entries[state.path]=new Uint8Array(await layout.arrayBuffer());
    else if(!view?.raster&&ExmlEditor.hasUnsavedChanges)entries[state.path]=new Uint8Array(await bridge.encode().arrayBuffer());
    const {db}=state;
    for(const path of Object.keys(entries)){
      const sheet=db.atlas.sheets.get(path);
      if(!sheet)continue;
      await db.atlas.ensure(path);
      for(const {p} of sheet.regions)entries[p]=new Uint8Array(await changed(p).arrayBuffer());
    }
    const name=one?leaf(state.path)+'-修改.zip':'修改资源.zip';
    if(taskSuite.hasMetadata())entries['workstation.task.json']=new TextEncoder().encode(JSON.stringify(owner.taskWorkflow,null,2));
    actions.download(new Blob([fflate.zipSync(entries,{level:0})],{type:'application/zip'}),name);
    message((Object.keys(entries).some(p=>state.db.atlas.sheets.has(p)||state.db.atlas.sprites.has(p))?'已导出图集衍生文件 ':'已按原路径导出 ')+Object.keys(entries).length+' 个文件');
  }

  async function select(path,mode='',picks=[],index=-1,skipSave=false){
    if(!skipSave && !await keep())return;
    const serial=++seq,{db}=state;
    painting++;observer?.disconnect();clearUrls();target=view=overlay=frame=null;
    Object.assign(state,{path,mode,chosen:[]});layerIndex=index;tool='pointer';regions=[];
    list();refs();guides();message('');
    $('name').textContent=imageTitle(path);$('path').textContent=path;$('stage').textContent='正在解析…';
    $('size').textContent='';$('type').textContent=group(path);$('state').hidden=true;
    try{
      const result=await paint(db,path,mode);
      result.preview=await blobOf(result.canvas);
      result.fingerprints=new Map();
      for(const p of new Set([path,...result.refs])){
        if(serial!==seq)return;
        result.fingerprints.set(p,await fingerprint(db.files.get(p)));
      }
      if(serial!==seq||!current())return;
      view=result;state.chosen=result.raster?[path]:picks.filter(p=>result.refs.includes(p));
      state.mode=result.state;
      $('state').replaceChildren(...result.states.map(s=>new Option(s,s,false,s===result.state)));
      $('state').hidden=!result.states.length;
      $('type').textContent=group(path)+(result.raster?'':' · '+result.refs.length+' 张图片');
      if(!result.raster){
        await bridge.show(db,path,state.name,result.fingerprints.get(path));
        if(serial!==seq)return;
      }
      refs();await stage();
      if(serial!==seq||!current())return;
      // Keep only the open online original in memory. Previously applied changes stay in the edits map.
      for(const key of db.onlineRefs||[])if(key!==path&&!view.refs.includes(key)){
        db.onlineRefs.delete(key);db.files.delete(key);
        const pos=db.images.indexOf(key);if(pos>=0)db.images.splice(pos,1);
        list();
      }
      localStorage.setItem(pathKey+(state.storageKey||''),path);
      const notes=[];
      if(result.missing.length)notes.push('未解析 '+result.missing.length+' 项，请包含图片、.meta 或资源表。'+result.missing.slice(0,3).join('、'));
      if(db.warnings.length)notes.push(db.warnings.length+' 个元数据文件读取失败');
      message(notes.join(' ')||'已打开 '+leaf(path),!!notes.length);
    }catch(err){
      if(!current()||serial!==seq)return;
      host.classList.remove('show-native');host.querySelector('.sv-center').hidden=false;
      $('stage').textContent='无法预览，请检查资源或选择其他文件';message(err.message,true);
    }
  }
const pathKey='workstation-path:'+owner.id;
  async function saveChanges(){
    const snapshot=state.stored?null:state.source;
    await storeWorkspace(state.storageKey||owner.id,snapshot,state.db.changes,state.lastBatch||null);
    state.stored=true;
  }
  function uniqueName(input){
    const base=input.replace(/\.(zip|apk|aab)$/i,'').trim().slice(0,56)||'导入项目';
    const taken=new Set(actions.projects().map(p=>p.name));
    let name=base;
    for(let i=2;taken.has(name);i++)name=base+' ('+i+')';
    return name;
  }
  async function load(get,name,kind='import',saved=null){
    if(!await keep())return;
    await guarded(async()=>{
      message('正在索引资源…');
      const files=await get();
      const source={name:files.demoName||name,entry:files.entry,inventory:files.inventory,files:new Map(files)};
      const db=await indexProject(files);
      if(!current())return;
      if(!db.layouts.length&&!db.images.length){
        const details=db.engines.map(e=>e.name+'  ·  '+e.path);
        $('scan-details').textContent=[name,...(details.length?details:['未识别引擎']),...db.warnings.slice(0,3)].join('\n');
        $('scan').showModal();message('未切换工程，详见识别结果');return;
      }
      if(saved)db.changes=saved.changes;
      const preferred=files.entry||db.layouts.find(p=>/\/textures\/menu\/menu\.libgdx\.exml$/i.test(p));
      if(db.layouts.includes(preferred)){
        db.layouts.splice(db.layouts.indexOf(preferred),1);
        db.layouts.unshift(preferred);
      }
      const paths=[...db.layouts,...db.images];
      const recent=kind==='import'?'':localStorage.getItem(pathKey+(state.storageKey||''));
      let path=[recent,preferred,kind==='builtin'&&db.layouts.find(p=>p.endsWith('.exml'))].find(p=>paths.includes(p))||paths[0];
      if(kind==='import'){
        // Validate before committing. A corrupt first asset must not hide a valid project.
        const trials=new Set([path,...db.layouts.slice(0,5),...db.images.slice(0,10)]);
        let reason='';
        for(const candidate of trials){
          try{await paint(db,candidate);path=candidate;reason='';break}
          catch(err){reason=err.message}
        }
        if(reason&&trials.size===paths.length)throw Error('导入失败，原项目已保留。'+reason);
        if(reason)message('部分资源无法预览，请在资源目录选择其他图片。');
        source.entry=path;
      }
      const next={db,source,stored:!!saved,name:source.name,path,query:'',filter:'',mode:'',chosen:[],tab:db.layouts.includes(path)?'layouts':'images',history:[],lastBatch:saved?.lastBatch||null};
      if(kind==='import'){
        async function commit(target){
          const copy=await storeWorkspace(target.id,source,db.changes);
          next.source=copy;next.stored=true;
          for(const [p,blob] of copy.files)if(db.files.has(p))db.files.set(p,blob);
        }
        if(state.db||state.recovery){
          await actions.newProject(uniqueName(source.name),async p=>{
            await commit(p);views.set(p,{...defaults(),...next});
          },'import');
          return;
        }
        await commit(owner);
      }
      Object.assign(state,next);
      await initCatalog(db);
      $('matches').replaceChildren();$('key').value='';$('urlbar').hidden=true;$('url').value='';
      let resumeError='';
      if(state.storageKey&&recent&&isOnline(recent)){
        try{
          await prepareArt(entryFor(recent));
          if(!current())return;
          path=recent;state.tab='images';
        }catch(e){resumeError=e.message}
      }
      refresh();await select(path,'',[],-1,true);
      if(resumeError)message('上次编辑的在线贴图暂时无法打开 · '+resumeError,true);
    });
  }
  function blank(failed=false){
    host.classList.remove('show-native','expanded');
    host.querySelector('.sv-center').hidden=false;
    $('badge').textContent=failed?'读取失败':'空白项目';
    $('name').textContent=owner.name;$('type').textContent='';$('summary').textContent='尚未导入资源';
    $('list').textContent='暂无资源';$('total').textContent='0 项';
    for(const k of ['prev','next','filter','layouts','images'])$(k).disabled=true;
    const panel=el('section');panel.className='sv-empty';
    const go=button('导入项目',()=>openImport());go.className='sv-primary';
    panel.append(el('strong',failed?'暂时无法恢复项目':'导入第一份资源'),
      el('small',failed?'请重新打开页面。再次导入将另建项目。':'选择工程文件夹、ZIP、APK 或图片，导入后可在这里预览。'),go);
    $('stage').replaceChildren(panel);
    refs();guides();syncActions();
  }
  function openImport(){
    $('import-tip').textContent=state.db||state.recovery?'将创建独立项目，当前项目和修改会保留。':'将资源导入「'+owner.name+'」。';
    $('import-dialog').showModal();
  }
  function editProject(create){
    const box=$('project-dialog'),input=$('project-name');
    $('project-title').textContent=create?'新建项目':'项目设置';
    $('project-save').textContent=create?'创建项目':'保存';
    $('project-tip').textContent=create?'创建后可导入文件夹、压缩包或资源链接。':'本机存储位置为当前浏览器的 '+location.host+'。改名不会改变原文件。';
    $('project-error').textContent='';input.value=create?'':owner.name;
    $('project-form').onsubmit=async e=>{
      e.preventDefault();
      const name=input.value.trim(),save=$('project-save');
      if(!name||actions.projects().some(p=>p.name===name&&(create||p!==owner))){
        $('project-error').textContent=name?'项目名称已存在，请换一个名称。':'请输入项目名称。';input.focus();return;
      }
      save.disabled=true;
      try{
        if(create){
          if(!await keep())throw Error('当前修改未保存，请检查后重试。');
          await actions.newProject(name);
        }else{
          await actions.settings(owner,name);
          if(!state.db)$('name').textContent=name;
        }
        box.close();
      }catch(err){$('project-error').textContent=err.message}
      finally{save.disabled=false}
    };
    box.showModal();input.focus();input.select();
  }
  let managerBusy=false,purgeTarget=null;
  async function managerWork(work){
    if(managerBusy)return;
    managerBusy=true;$('manager-list').inert=true;$('manager-confirm').inert=true;
    $('manager-status').textContent='正在处理…';
    try{await work();if(current())await renderProjects()}
    catch(error){if(current())$('manager-status').textContent=error.message}
    finally{managerBusy=false;if(current()){$('manager-list').inert=false;$('manager-confirm').inert=false}}
  }
  async function renderProjects(){
    const items=await actions.allProjects();if(!current())return;
    const trash=$('manager-trash').checked,query=$('manager-query').value.trim().toLocaleLowerCase();
    const list=$('manager-list');list.replaceChildren();
    const filtered=items.filter(p=>!!p.deletedAt===trash&&p.name.toLocaleLowerCase().includes(query)).sort((a,b)=>(b.deletedAt||b.updated)-(a.deletedAt||a.updated));
    $('manager-status').textContent=(trash?'回收站':'当前项目')+' · '+filtered.length+' 项';
    for(const p of filtered){
      const row=el('article');row.dataset.projectId=p.id;
      const info=el('div'),title=el('b',p.name+(p.id===owner.id?' · 当前':''));
      info.append(title,el('small',(trash?'删除于 ':'更新于 ')+new Date(p.deletedAt||p.updated).toLocaleString()+' · '+(p.runs?.length||0)+' 次生成记录'));row.append(info);
      if(trash){
        row.append(button('恢复',()=>managerWork(()=>actions.manageProject(p,'restore'))),button('彻底删除',()=>{
          purgeTarget=p;$('manager-confirm-name').value='';$('manager-warning').textContent='将永久删除「'+p.name+'」的浏览器项目、源资源缓存、修改和生成记录，无法恢复。';$('manager-confirm').hidden=false;$('manager-confirm-name').focus();
        }));
      }else{
        row.append(button('打开',async()=>{if(await keep()){$('project-manager').close();await actions.switchProject(actions.projects().find(item=>item.id===p.id))}}));
        const name=el('input');name.value=p.name;name.maxLength=64;name.setAttribute('aria-label','重命名 '+p.name);
        row.append(name,button('保存名称',()=>managerWork(async()=>{
          const value=name.value.trim();if(!value)throw Error('请输入项目名称。');
          if(actions.projects().some(item=>item.id!==p.id&&item.name===value))throw Error('项目名称已存在。');
          await actions.settings(actions.projects().find(item=>item.id===p.id),value);
        })),button('移入回收站',()=>managerWork(()=>actions.manageProject(p,'trash'))));
      }
      list.append(row);
    }
    if(!filtered.length)list.append(el('p',query?'没有匹配的项目':trash?'回收站为空':'暂无项目'));
  }
  click('manage-projects',async()=>{if(!await keep())return;$('manager-confirm').hidden=true;await renderProjects();$('project-manager').showModal()});
  click('manager-close',()=>{if(!managerBusy)$('project-manager').close()});
  $('project-manager').oncancel=e=>{if(managerBusy)e.preventDefault()};
  $('manager-query').oninput=wrap(renderProjects);
  $('manager-trash').onchange=wrap(async()=>{$('manager-confirm').hidden=true;await renderProjects()});
  click('manager-cancel',()=>{$('manager-confirm').hidden=true;purgeTarget=null});
  $('manager-confirm').onsubmit=e=>{e.preventDefault();managerWork(async()=>{
    if(!purgeTarget||$('manager-confirm-name').value!==purgeTarget.name)throw Error('项目名称不一致，请输入完整名称。');
    await actions.manageProject(purgeTarget,'purge');purgeTarget=null;$('manager-confirm').hidden=true;
  })};
  click('guide-open',()=>$('guide').showModal());click('guide-close',()=>$('guide').close());
  async function showExample(kind){
    if(!await keep())return;
    const match=(owner.workspaceKind||'demo')===kind?owner:actions.projects().find(p=>(p.workspaceKind||'demo')===kind);
    if(match){
      if(match===owner&&state.db){
        state.query='';state.filter='';state.tab=state.db.layouts.length?'layouts':'images';
        return select(state.source.entry||state.db[state.tab][0]);
      }
      if(match!==owner)return actions.switchProject(match);
    }else{
      return actions.newProject(uniqueName(kind==='builtin'?'内置示例':'示例工程'),null,kind);
    }
    return load(kind==='builtin'?samples:localDemo,'示例工程',kind);
  }
  async function modify(path,blob,note,idx=layerIndex){
    if(!await keep())return;
    const changes=state.db.changes,old=changes.get(path);
    state.history.push({path,old,note});
    if(state.history.length>30)state.history.shift();
    if(blob)changes.set(path,blob);else changes.delete(path);
    await select(state.path,state.mode,state.chosen,idx,true);
    if(!view){
      state.history.pop();if(old)changes.set(path,old);else changes.delete(path);
      await select(state.path,state.mode,state.chosen);throw Error('修改后预览失败，已恢复');
    }
    try{await saveChanges()}
    catch(err){
      state.history.pop();if(old)changes.set(path,old);else changes.delete(path);
      await select(state.path,state.mode,state.chosen,idx,true);throw err;
    }
    message(note+' · 已保存到本机浏览器');
  }
  async function toggleAsset(p){
    await modify(p,state.db.changes.has(p)?null:state.db.files.get(p),leaf(p)+(state.db.changes.has(p)?' 恢复原图':' 直接使用'));
  }
  async function replace(file,p=chosen()){
    if(!p||!file)return;
    await guarded(async()=>{
      const {canvas}=await paint(state.db,p),img=await createImageBitmap(file);
      try{
        const before=[canvas.width,canvas.height],after=[img.width,img.height],resized=before[0]!==after[0]||before[1]!==after[1];
        if(img.width*img.height>20000000)throw Error('图片像素过大，请缩小后重试');
        if(resized){
          if(taskSuite.mode()==='skin')throw Error('简单换皮需要同尺寸图片 '+before.join(' × ')+' px；需要改尺寸时选择微调换皮');
          if(state.db.atlas.sheets.has(p)||state.db.atlas.sprites.has(p))throw Error('图集改尺寸请通过任务中心同步适配切片和引用');
          canvas.width=img.width;canvas.height=img.height;
        }
        const g=canvas.getContext('2d');g.clearRect(0,0,canvas.width,canvas.height);g.drawImage(img,0,0);
        const type=/\.webp$/i.test(p)?'image/webp':/\.png$/i.test(p)?'image/png':'image/jpeg';
        const output=await new Promise(resolve=>canvas.toBlob(resolve,type,.98));
        if(output?.type!==type)throw Error('浏览器不支持原始图片格式');
        await modify(p,output,'已替换 '+leaf(p));
        await taskSuite.dimensionChange(p,before,after);
      }finally{img.close()}
    });
  }
  async function transfer(){
    if(!view||busy)return;
    if(!view.raster&&!chosen()&&document.getElementById('eeArtboard').style.visibility==='hidden')throw Error('界面正在载入，请稍后重试');
    const prompt=$('prompt').value.trim();
    if(!prompt)throw Error('请先填写生图提示词');
    if(!$('count').reportValidity())return;
    const {path,chosen:assets,count}=state;
    if(!assets.length&&!view.raster)view.preview=await blobOf(target);
    let files=(assets.length?assets:['']).map(p=>{
      const name=p?imageTitle(p):leaf(path).replace(/\.[^.]+$/,'.png');
      const blob=p?changed(p):view.preview;
      const file=new File([blob],name,{type:/\.webp$/i.test(name)?'image/webp':/\.png$/i.test(name)?'image/png':'image/jpeg'});
      return {file,origin:{fingerprint:view.fingerprints.get(p||path),path:p||path}};
    });
    if(tool==='pointer'&&selectedElement&&pageGroup()?.page===state.path){
      const row=selectedElement,db=state.db,original=await fetchArtOriginal(row),blob=db.changes.get(row.key)||original;
      if(!current()||state.db!==db||state.path!==path)throw Error('项目或页面已切换，未提交生成');
      files=[{file:new File([blob],imageTitle(row.key),{type:'image/'+(row.format==='jpg'?'jpeg':row.format)}),origin:{path:row.key,fingerprint:await fingerprint(original)}}];
    }
    if(tool!=='pointer'&&!regions.length)throw Error('先在画布上选中要精修的范围');
    await guarded(async()=>{
      const guides=state.guides.map((blob,i)=>({id:crypto.randomUUID(),blob,name:blob.name,number:i+1,enabled:true}));
      message('正在提交本机 Codex…');
      showHistory=false;
      submitting='正在连接本机 Codex · '+files.length*count+' 张';results();
      $('results').scrollTop=0;
      $('result-title').scrollIntoView({block:'nearest'});
      try{
        await actions.generate(owner,files,prompt,structuredClone(regions),guides,count);
        message('已提交，可在生成结果查看进度');
      }finally{submitting='';results()}
    });
  }
  function guides(){
    const holder=$('guides');holder.replaceChildren();
    state.guides.forEach((file,i)=>{
      const img=el('img');img.src=url(file);img.alt=file.name;
      const remove=button((i+1)+' ×',()=>{state.guides.splice(i,1);guides()});
      remove.title='移除 '+file.name;remove.prepend(img);holder.append(remove);
    });
    $('addref').disabled=state.guides.length>=3;
  }
  async function find(query){
    $('key').value=query;
    const holder=$('matches'),db=state.db;
    holder.textContent='查询中…';
    const found=await references(db,query);
    if(!current()||db!==state.db||query!==$('key').value)return;
    holder.textContent=found.length?'':'未找到引用';
    for(const path of found){
      const entry=button(leaf(path)+' · '+group(path),()=>{state.filter='';state.query='';state.tab='layouts';return select(path)});
      entry.title=path;holder.append(entry);
    }
  }
  const assetContext=()=>({db:state.db,catalog,intake:state.intake,prompt:$('prompt').value,guides:state.guides.map((blob,i)=>({id:crypto.randomUUID(),blob,name:blob.name,number:i+1,enabled:true})),
    identity:state.storageKey||owner.id+':'+(state.source?.name||'')+':'+state.source?.files.size});
  taskSuite=taskCenter({$,owner,actions,current,context:assetContext,notify:message});
  async function commitAssetChanges(changes,note){
      const db=state.db,previous=new Map(db.changes),oldBatch=state.lastBatch,entries=[];
      for(const [key,blob]of changes)entries.push({key,before:db.changes.get(key)||null,hash:await fingerprint(blob)});
      for(const [key,blob]of changes)db.changes.set(key,blob);
      state.lastBatch={entries};
      try{await saveChanges()}catch(error){db.changes=previous;state.lastBatch=oldBatch;throw error}
      await refreshBatchView(note);
  }
  assetSuite=assetTools({$,owner,actions,current,context:assetContext,
    readOriginal:fetchArtOriginal,importProject:(file,name)=>load(()=>readFiles([file]),name),notify:message,commit:commitAssetChanges});
  sheetSuite=elementSheetTools({$,owner,actions,current,context:assetContext,readOriginal:fetchArtOriginal,
    commit:commitAssetChanges,preview:(blob,title)=>assetSuite.preview(blob,title),notify:message});
  generatedSuite=generatedAssets({$,owner,current,context:assetContext,sheets:sheetSuite,readOriginal:fetchArtOriginal,commit:commitAssetChanges,preview:(blob,title)=>assetSuite.preview(blob,title),notify:message});
  elementOverlay=previewElements({context:()=>({...assetContext(),redraw:mountElements}),readOriginal:fetchArtOriginal,
    save:async(db,key,blob)=>{const before=db.changes.get(key);db.changes.set(key,blob);try{await saveChanges()}catch(e){if(before)db.changes.set(key,before);else db.changes.delete(key);throw e}},notify:message,pick:pickElement,status:text=>$('page-status').textContent=text});
  click('page-generate',()=>{const group=pageGroup();if(!group)throw Error('请先选择预览页');return sheetSuite.open(group)});
  $('page-select').onchange=wrap(e=>locate(e.target.value));$('page-pick').onchange=wrap(mountElements);
  click('page-mark',()=>elementOverlay.mark(selectedElement));
  click('page-manage',()=>selectedElement&&openElementArt(selectedElement));
  click('page-deselect',()=>elementOverlay.select(null));
  click('art-generated',()=>generatedSuite.open(selectedArt));
  click('art-original',async()=>{if(selectedArt)assetSuite.preview(await fetchArtOriginal(selectedArt),'原始素材 · '+selectedArt.label)});
  active={owner,detach,refresh};
  $('prompt').value=state.prompt;$('prompt').oninput=e=>state.prompt=e.target.value;
  $('count').value=state.count;$('count').required=true;$('count').oninput=e=>{state.count=e.target.validity.valid?e.target.valueAsNumber||1:1;syncActions()};
  $('projects').onchange=wrap(async e=>{
    const next=actions.projects().find(p=>p.id===e.target.value);
    e.target.value=owner.id;
    if(await keep())await actions.switchProject(next);
  });
  click('new',()=>editProject(true));
  click('settings',()=>editProject(false));
  click('project-cancel',()=>$('project-dialog').close());
  click('zip',openImport);
  click('import-close',()=>$('import-dialog').close());
  for(const k of ['files','folder','link'])click('from-'+k,()=>{
    $('import-dialog').close();
    if(k==='link')$('urlbar').hidden=true;
    $(k).click();
  });
  click('connection',()=>{$('service-status').textContent=$('model').textContent;$('service').showModal()});
  click('test',()=> $('check').click());click('queue',()=>{queue();$('queued').showModal()});
  click('resetlog',()=>message(''));

  click('plugins',async()=>{
    const list=$('tool-list');
    $('tools').showModal();
    list.textContent='检查中…';
    try{
      const response=await fetch('/api/plugins');
      if(!response.ok)throw Error('无法读取插件清单');
      const items=await response.json();
      list.replaceChildren(...items.map(item=>{
        const row=el('section'),label=el('b',item.ready?'文件齐全':'缺少文件');
        label.className=item.ready?'ready':'missing';
        row.append(label,el('strong',item.name),el('small',item.usage+' · $'+item.skill));
        return row;
      }));
    }catch(error){list.textContent=error.message}
  });
  click('badge',()=>$('manual').showModal());
  click('help',()=>$('manual').showModal());
  click('history',()=>{showHistory=!showHistory;results()});
  click('addref',()=>$('refinput').click());
  $('refinput').onchange=wrap(async e=>{
    const files=[...e.target.files];e.target.value='';
    if(state.guides.length+files.length>3)throw Error('最多上传 3 张参考图');
    for(const file of files){if(file.size>16*1024*1024)throw Error('单张参考图最大 16 MB');(await createImageBitmap(file)).close()}
    state.guides.push(...files);guides();
  });
  $('find').onsubmit=wrap(e=>{e.preventDefault();if(!state.db)return;return find($('key').value)});
  click('check',async()=>{
    $('test').disabled=true;$('service-status').textContent='正在检测…';$('check').disabled=true;$('model').textContent='正在检测…';
    try{const model=await actions.check();if(current())$('model').textContent='已连接 · '+model}
    catch(e){if(current())$('model').textContent='连接失败 · '+e.message;throw e}
    finally{if(current()){$('service-status').textContent=$('model').textContent;$('test').disabled=$('check').disabled=false}}
  });
  click('link',()=>{$('urlbar').hidden=!$('urlbar').hidden;if(!$('urlbar').hidden)$('url').focus()});
  $('urlbar').onsubmit=wrap(e=>{e.preventDefault();const value=$('url').value;return /\.(zip|apk|aab|png|jpe?g|webp|exml|prefab|scene|fire)(?:[?#]|$)/i.test(value)?load(async()=>readFiles(await fromLink(value)),'链接资源'):assetSuite.importLink(value)});
// Collect directory entries before leaving the drop event. Chromium returns them in pages.
  function handleFiles(files){
    if(!files.length)throw Error('未发现文件，请选择包含资源的目录。');
    const label=files[0].webkitRelativePath?.split('/')[0]||files[0].name;
    return assetSuite.importFiles(files,label);
  }
  host.ondragover=e=>{
    if(!e.dataTransfer.types.includes('Files'))return;
    e.preventDefault();e.dataTransfer.dropEffect=busy?'none':'copy';
  };
  host.ondrop=wrap(async e=>{
    if(!e.dataTransfer.types.includes('Files'))return;
    e.preventDefault();
    if(busy||host.querySelector('dialog[open]'))return;
    if($('import-dialog').open)$('import-dialog').close();
    const files=Array.from(e.dataTransfer.files);
    const entries=Array.from(e.dataTransfer.items,i=>i.webkitGetAsEntry?.()).filter(Boolean);
    if(!entries.some(i=>i.isDirectory))return handleFiles(files);
    if(entries.length!==1)throw Error('一次请拖入一个工程文件夹。');
    const found=[];message('正在索引文件夹…');
    async function walk(entry,dir=''){
      if(entry.isDirectory){
        if(/^(node_modules|\.git|__MACOSX|library|temp)$/i.test(entry.name)&&dir)return;
        const reader=entry.createReader();
        for(;;){
          const page=await new Promise((yes,no)=>reader.readEntries(yes,no));
          if(!page.length)break;
          for(const child of page)await walk(child,dir+entry.name+'/');
        }
      }else if(entry.isFile){
        if(found.length>=100000)throw Error('请选择较小的资源目录。');
        const file=await new Promise((yes,no)=>entry.file(yes,no));
        Object.defineProperty(file,'webkitRelativePath',{value:dir+entry.name});
        found.push(file);
      }
    }
    await guarded(()=>walk(entries[0]));
    if(current())await handleFiles(found);
  });

  click('folder',()=>$('directory').click());
  for(const input of ['directory','files']){
    $(input).onchange=wrap(e=>{
      const files=Array.from(e.target.files);e.target.value='';
      if(files.length)return handleFiles(files);
    });
  }
  $('filter').onchange=wrap(()=>{state.filter=$('filter').value;state.query='';list();if(matches.length&&!matches.includes(state.path))return select(matches[0])});
  $('search').oninput=e=>{state.query=e.target.value;list()};

  for(const tab of ['layouts','images'])click(tab,()=>{state.tab=tab;state.query='';list()});
  for(const [id,delta] of [['prev',-1],['next',1]])click(id,async()=>{
    const path=matches[matches.indexOf(state.path)+delta];if(!path)return;
    await select(path);$('list').querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
  });
  $('state').onchange=wrap(e=>select(state.path,e.target.value));
  $('all').onchange=wrap(e=>pick(e.target.checked?[...view.refs]:[]));
  click('whole',()=>pick([]));
  for(const [k,t] of [['rect','rect'],['lasso','lasso'],['pointer','pointer'],['genmode','pointer'],['refinemode','rect']])click(k,async()=>{
    if(!view||tool===t)return;
    if(t!=='pointer'&&state.chosen.length>1)throw Error('请先选一张素材或完整界面');
    const reset=t==='pointer'||tool==='pointer';
    if(t!=='pointer'&&tool==='pointer'&&!view.raster){state.chosen=[];refs()}
    tool=t;
    if(reset)await stage();else syncActions();
    message(tool==='pointer'?'选择模式':'在画布上拖动圈选范围，支持多个选区');
  });
  click('clear',()=>{regions=[];drawOverlay();syncActions()});
  for(const key of ['rect','lasso','clear','fit'])click('refine-'+key,()=>$(key).onclick());
  click('fit',()=>{if(host.classList.contains('show-native'))return document.getElementById('eeZoomRestore').click();zoom=1;fit()});click('less',()=>{zoom=Math.max(.2,zoom/1.25);fit()});
  click('more',()=>{zoom=Math.min(10,zoom*1.25);fit()});
  click('full',()=>host.classList.toggle('expanded'));
  click('run',transfer);
  click('download',async()=>actions.download(await blobOf(target),leaf(tool!=='pointer'&&chosen()||state.path).replace(/\.[^.]+$/,'.png')));
  click('replace',()=>$('replacement').click());
  $('replacement').onchange=wrap(e=>{const file=e.target.files[0];e.target.value='';return replace(file)});
  click('undo',()=>toggleAsset(chosen()));
  click('export',()=>exportZip(false));
  click('built-in',()=>{$('manual').close();return showExample('builtin')});
  click('demo',()=>showExample('demo'));
  async function localDemo(){
    try{
      const r=await fetch('/api/local-demo',{cache:'no-store'});
      if(r.status===204)return samples();
      if(!r.ok)throw Error('演示文件缺失或已变更');
      const archive=await r.blob();
      const files=await readFiles([new File([archive],'demo.zip')]);
      files.version=await fingerprint(archive);
      files.demoName=decodeURIComponent(r.headers.get('X-Demo-Name'));
      files.entry=decodeURIComponent(r.headers.get('X-Demo-Entry'));
      return files;
    }catch(e){message('本机演示加载失败，已切换内置示例。'+e.message,true);return samples()}
  }
  lock(true);refresh();
  try{
    await import('./editor/exml-editor.js');
    if(!current())return;
    if(state.db){
      await initCatalog(state.db);
      await select(state.path,state.mode,state.chosen,-1,true);return;
    }
    // Keep snapshots of different demo bundles separate, even when their display names match.
    let demoFiles=null;
    if((owner.workspaceKind||'demo')==='demo'){
      demoFiles=await localDemo();
      if(demoFiles.version)state.storageKey=owner.id+':demo:'+demoFiles.version;
    }
    let saved=await readWorkspace(state.storageKey||owner.id);
    if(!saved&&state.storageKey){
      const manifest=demoFiles.get('workstation.art.json');
      let versions=[];
      if(manifest)try{
        const {prior,older}=JSON.parse(await manifest.text());
        versions=[prior,...(Array.isArray(older)?older.slice(0,4):[])];
      }catch{}
      for(const prior of versions){
        if(!localStorage.getItem(pathKey+state.storageKey)&&/^[a-f0-9]{64}$/.test(prior||'')){
          const recent=localStorage.getItem(pathKey+owner.id+':demo:'+prior);
          if(recent&&demoFiles.has(recent))localStorage.setItem(pathKey+state.storageKey,recent);
        }
        if(saved)break;
        if(!/^[a-f0-9]{64}$/.test(prior||''))continue;
        const priorData=await readWorkspace(owner.id+':demo:'+prior);
        if(priorData&&priorData.entry===demoFiles.entry){
          const changes=priorData.changes;
          await storeWorkspace(state.storageKey,{files:new Map(demoFiles),entry:demoFiles.entry,name:demoFiles.demoName,inventory:demoFiles.inventory},changes);
          saved=await readWorkspace(state.storageKey);
        }
      }
      const previous=!saved&&await readWorkspace(owner.id);
      if(previous&&previous.entry===demoFiles.entry&&previous.name===demoFiles.demoName){
        if(manifest)previous.files.set('workstation.art.json',manifest);
        saved=previous;
      }
    }
    if(!current())return;
    lock(false);
    if(saved){
      const files=new Map(saved.files);
      files.inventory=saved.inventory;files.entry=saved.entry;
      await load(()=>files,saved.name,'restore',saved);
    }else if(demoFiles)await load(()=>demoFiles,'示例工程','demo');
    else if(owner.workspaceKind==='empty')blank();
    else if(owner.workspaceKind==='import')throw Error('本机项目数据缺失，请从原始文件重新导入');
    else await showExample(owner.workspaceKind||'demo');
  }catch(err){
    if(current()){state.recovery=true;blank(true);message(err.message,true)}
  }finally{if(current())lock(false)}
}
