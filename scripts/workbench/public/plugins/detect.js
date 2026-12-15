// Path checks are intentionally separate from the preview allowlist. Never run project code.
const rules=[
 ['Egret',/(^|\/)(egretproperties\.json|egret(?:\.min)?\.js|[^/]+\.exml|default\.thm\.json)$/i],
 ['Cocos Creator',/(^|\/)(creator\.d\.ts|cc\.d\.ts|cocos-creator(?:\.min)?\.js|libcocos\.so|settings\/v2\/packages\/project\.json|cocos-js\/cc\.js)$/i],
 ['Cocos2d-x',/(^|\/)(libcocos2d(?:x|js)?\.so|cocos2d(?:-js)?(?:\.min)?\.js|[^/]+\.cs[bd])$/i],
 ['Unity',/(^|\/)(projectsettings\/projectversion\.txt|libunity\.so|unityplayer\.dll|unityloader\.js|globalgamemanagers|unityengine\.coremodule\.dll|[^/]+\.(unity|unitypackage|unity3d))$/i],
 ['Unity UGUI',/(^|\/)unityengine\.ui\.dll$/i],
 ['Unity UI Toolkit',/\.uxml$/i],
 ['LayaAir',/(^|\/)(laya(?:air)?(?:\.(core|ui|d3))?(?:\.min)?\.js|laya\.d\.ts|layaflash\.json|[^/]+\.(laya|layadcc|layaair|ls|lh))$/i],
 ['FairyGUI',/(^|\/)([^/]+\.(fairy|fui)|[^/]+_fui\.bytes|fairygui(?:\.min)?\.(dll|js|ts)|fairygui\/package\.xml)$/i],
 ['Godot',/(^|\/)(project\.godot|project\.binary|libgodot_android\.so|[^/]+\.(tscn|tres|gdextension|godot))$/i],
 ['LayaAir',/(^|\/)(laya\.config\.js|laya\.library\.js|\.laya\/launch\.json)$/i],
 ['Phaser',/(^|\/)phaser(?:[.-][\w.-]+)?\.js$/i],
 ['Unreal Engine',/(^|\/)(libue4\.so|libunreal\.so|content\/paks\/[^/]+\.pak|[^/]+\.(uproject|umap|uasset|uplugin))$/i],
 ['libGDX',/(^|\/)(libgdx(?:-freetype)?\.so|gdx(?:-backend-[\w-]+)?-\d[\d.]+\.jar)$/i],
 ['LÖVE',/\.love$/i],['Defold',/(^|\/)(game\.projectc?|game\.arci|dmengine\.js)$/i],
 ['PlayCanvas',/(^|\/)playcanvas(?:[.-][\w.-]+)?\.js$/i],
 ['PixiJS',/(^|\/)pixi(?:\.min)?\.js$/i],['Three.js',/(^|\/)three(?:\.module)?(?:\.min)?\.js$/i],
 ['GameMaker',/(^|\/)([^/]+\.yyp|data\.win|game\.unx)$/i],
 ['RPG Maker',/(^|\/)(rpg_core|rmmz_core)\.js$/i],
 ['Construct',/(^|\/)(c2runtime\.js|c3runtime\.js|[^/]+\.c3proj)$/i],
 ['Spine',/\.skel$/i],['DragonBones',/_(ske|tex)\.(dbbin|json)$/i]
];
export const probeRE=/\.(prefab|scene|fire|unity|atlas|pack|pck|js|html?|meta|cs|ui|fui|pak|asset|uss)$|(?:^|\/)(?:package|project|manifest|project\.config|settings)\.json$/i;
export function inspectPaths(paths){
  const hits=new Map(),add=(k,p)=>{if(!hits.has(k))hits.set(k,p)};
  let html='',android=false;
  for(const p of paths){
    for(const [k,re] of rules)if(re.test(p)&&!(/\.libgdx\.exml$/i.test(p)&&k==='Egret'))add(k,p);
    if(/(^|\/)index\.html?$/i.test(p))html=p;
    if(/\.libgdx\.exml$/i.test(p))add('libGDX 图集',p);
    if(/(^|\/)com\/badlogic\/gdx\//i.test(p))add('libGDX',p);
    if(/(^|\/)AndroidManifest\.xml$/i.test(p))android=true;
  }
  return {add,report(){
    if(hits.has('libGDX'))hits.delete('libGDX 图集');
    if(hits.has('Unity UGUI')||hits.has('Unity UI Toolkit'))hits.delete('Unity');
    if(hits.has('Cocos Creator')&&/cocos2d-js/i.test(hits.get('Cocos2d-x')||''))hits.delete('Cocos2d-x');
    if(!hits.size&&html&&!android)add('原生 H5（候选）',html);
    return [...hits].map(([name,path])=>({name,path}));
  }};
}
export function inspectText(path,t,add){
  const hit=name=>add(name,path);
  if(/\.(prefab|unity|asset|scene|fire)$/i.test(path)){
    if(/tag:unity3d\.com|^--- !u!\d+|^(?:RectTransform|GameObject|MonoBehaviour):/m.test(t)){
      hit('Unity');
      if(/^--- !u!(?:223|224)\s|^(?:Canvas|RectTransform|CanvasRenderer):|UnityEngine\.UI\./m.test(t))hit('Unity UGUI');
      if(/UnityEngine\.UIElements\./.test(t))hit('Unity UI Toolkit');
    }else if(/"__type__"\s*:\s*"cc\.(Node|Prefab|Scene|SceneAsset)"/.test(t)){
      hit('Cocos Creator');return /"__type__"\s*:\s*"cc\.Node"/.test(t);
    }else if(/"_\$type"\s*:|"type"\s*:\s*"(Scene|View|Dialog|Sprite|Panel|Scene3D)"/.test(t))hit('LayaAir');
  }
  if(/\.meta$/i.test(path)){
    if(/^fileFormatVersion:\s*\d+[\s\S]*^guid:\s*[\da-f]{32}/mi.test(t))hit('Unity');
    if(/"uuid"\s*:/.test(t)&&/"(?:importer|subMetas|ver)"\s*:/.test(t))hit('Cocos Creator');
  }
  if(/\.(js|html?|json|cs|ui|uss)$/i.test(path)){
    if(/\bPhaser\.(Game|Scene|AUTO)|"phaser"\s*:/.test(t))hit('Phaser');
    if(/\bLaya\.(init|stage|Sprite)|"layaair"\s*:/.test(t))hit('LayaAir');
    if(/\b(fairygui|fgui|FairyGUI)\b/.test(t))hit('FairyGUI');
    if(/\begret\.(runEgret|DisplayObject)/.test(t))hit('Egret');
    if(/\bcreateUnityInstance\s*\(/.test(t))hit('Unity');
    if(/\bUnityEngine\.UI\b/.test(t))hit('Unity UGUI');
    if(/\bUnityEngine\.UIElements\b|-unity-font/.test(t))hit('Unity UI Toolkit');
    if(/"creator"\s*:\s*\{|"@cocos\/creator"\s*:|cc\.director\.runScene/.test(t))hit('Cocos Creator');
    if(/\bPIXI\.(Application|Container)/.test(t))hit('PixiJS');
    if(/\bTHREE\.(Scene|WebGLRenderer)/.test(t))hit('Three.js');
  }
  if(/\.pck$/i.test(path)&&t.startsWith('GDPC'))hit('Godot');
  if(/\.fui$/i.test(path)&&t.startsWith('FGUI'))hit('FairyGUI');
  if(/\.(atlas|pack)$/i.test(path)&&/^\s*(?:xy|bounds):\s*\d+,/m.test(t)&&/^\s*filter:/m.test(t))hit('libGDX 图集');
  return false;
}
