const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');

// Explicit registration only. Imported projects never supply executable plugins.
const plugins=[
  ['intake','本机多引擎解析','H5 分包与关卡配置采集、目录、APK、EXE 静态资源、Unity 纹理、ASAR 与 PCK 的来源映射和副本导出','workstation-import',['intake.cjs','intake-worker.py','h5_discovery.py','python-runtime.cjs','requirements-intake.txt','public/asset-tools.js']],
  ['detect','多引擎识别','按文件路径和内容识别引擎、UI 框架和资源类型','workstation-import',['public/plugins/detect.js']],
  ['atlas','libGDX 图集','识别 .atlas / .pack、按页预览、分离区域并生成可编辑图层','workstation-import',['public/plugins/atlas.js']],
  ['egret','Egret 白鹭','EXML 皮肤、状态和属性编辑','workstation-import',
    ['public/plugins/egret.js','public/plugins/layout.js','public/engine-model.js']],
  ['cocos','Cocos Creator','Prefab、Scene、Fire 和图片引用','workstation-import',
    ['public/plugins/cocos.js','public/plugins/layout.js','public/engine-model.js']],
  ['zip','工程 ZIP','导入与按原路径导出改动','workstation-import',
    ['public/vendor/fflate.js','public/vendor/fflate.LICENSE','public/engines.js','public/preview-elements.js','public/generated-assets.js']],
  ['codex','本机 Codex 与逆向任务','参考图、批量生图、逆向技能连接与三类副本开发任务','workstation-task',
    ['codex-rpc.cjs','codex-bridge-service.cjs','task-service.cjs','public/task-center.js','psd-generation-policy.js','public/batch-plan.js','public/studio.js','public/element-sheet.js']],
  ['refine','局部精修','矩形、套索与选区合成','workstation-art',
    ['public/pixels.js','public/engines.js','public/studio.js']],
  ['layers','图层与属性','图层排序、显隐锁定、状态与修改历史','workstation-layers',
    ["public/editor/closetag.js", "public/editor/codemirror.css", "public/editor/codemirror.js", "public/editor/exml-canvas-parity.css", "public/editor/exml-editor.css", "public/editor/exml-editor.js", "public/editor/exml-geometry.js", "public/editor/exml-inline.css", "public/editor/exml-model.js", "public/editor/exml-property-dialogs.js", "public/editor/exml-property-parity.css", "public/editor/layout-bridge.js", "public/editor/LICENSE", "public/editor/lucide-LICENSE", "public/editor/lucide.js", "public/editor/matchtags.js", "public/editor/preview.js", "public/editor/xml-fold.js", "public/editor/xml.js"]]
].map(([id,name,usage,skill,files])=>({id,name,usage,skill,files}));
const skills=[...new Set([...plugins.map(p=>p.skill),'workstation-task'])];
const pluginFiles=[...new Set(plugins.flatMap(p=>p.files))];
const browserFiles=pluginFiles.filter(p=>p.startsWith('public/')&&/\.(js|css)$/.test(p)).map(p=>p.slice(6));
const skillFile=skill=>'.agents/skills/'+skill+'/SKILL.md';
const identity=dir=>crypto.createHash('sha256').update(fs.realpathSync.native(dir)).digest('hex').slice(0,24);
function inventory(){
  const exists=file=>{try{const s=fs.statSync(path.join(__dirname,file));return s.isFile()&&s.size>0}catch{return false}};
  const built=exists('workbench.json');
  return plugins.map(({files,...p})=>({...p,ready:files.every(f=>exists('workbench/'+f))&&exists(built?skillFile(p.skill):'../assets/skills/'+p.skill+'.md')}));
}
module.exports={plugins,skills,pluginFiles,browserFiles,skillFile,identity,inventory};
