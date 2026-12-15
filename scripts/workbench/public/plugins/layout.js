export function color(v,fallback){
  if(typeof v==='string'&&/^(0x|#)[0-9a-f]{6}$/i.test(v))return v.replace(/^0x/i,'#');
  if(v&&typeof v==='object')return 'rgba('+[v.r??255,v.g??255,v.b??255,(v.a??255)/255].join(',')+')';
  return fallback;
}
export const n=(v,f=0)=>v!=null&&v!==''&&Number.isFinite(+v)?+v:f;
