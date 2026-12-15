/* Property dialogs stage changes locally; the editor commits only on Apply. */
(() => {
  'use strict';
  const el = (tag, className = '', text = '') => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const colorNumber = value => {
    const text = String(value).trim();
    const number = /^#[\da-f]{6}$/i.test(text) ? parseInt(text.slice(1), 16) : Number(text);
    return text && Number.isInteger(number) && number >= 0 && number <= 0xffffff ? number : null;
  };
  const hex = value => '#' + value.toString(16).padStart(6, '0').toUpperCase();
  function create(options, id, title) {
    const dialog = el('dialog', 'ee-small-dialog ee-property-dialog');
    dialog.id = id;
    dialog.setAttribute('aria-label', title);
    const heading = el('h3', '', title), body = el('div', 'ee-dialog-body');
    const error = el('p', 'ee-dialog-error'), actions = el('div', 'ee-dialog-actions');
    error.setAttribute('role', 'alert'); error.hidden = true;
    const clear = el('button', '', '恢复默认'), cancel = el('button', '', '取消'), apply = el('button', '', '确定');
    clear.dataset.action = 'clear'; cancel.dataset.action = 'cancel'; apply.dataset.action = 'apply';
    actions.append(clear, cancel, apply); dialog.append(heading, body, error, actions);
    let done = false;
    function showError(message) { error.textContent = message; error.hidden = !message; }
    function commit(values) {
      try {
        if (options.apply(values) === false) { showError('属性未应用，请检查输入或重新打开此窗口'); return; }
        done = true; dialog.close();
      } catch (failure) { showError(failure.message); }
    }
    clear.onclick = () => commit({[options.name]: ''});
    cancel.onclick = () => dialog.close();
    dialog.addEventListener('close', () => {
      if (!done) options.cancel?.();
      dialog.remove();
    });
    dialog.addEventListener('keydown', event => {
      if (event.isComposing || event.defaultPrevented || event.key !== 'Enter') return;
      const target = event.target;
      if (target instanceof HTMLTextAreaElement && !event.ctrlKey && !event.metaKey) return;
      if (target instanceof HTMLButtonElement) return;
      event.preventDefault();
      if (target instanceof HTMLInputElement && target.type === 'number') target.blur();
      if (!apply.disabled) apply.click();
    });
    document.body.append(dialog);
    return {dialog, body, actions, apply, clear, commit, showError, show() { dialog.showModal(); }};
  }
  function field(label, input) {
    const node = el('label', 'ee-dialog-field');
    node.append(el('span', '', label), input); return node;
  }
  function input(value, label, type = 'text') {
    const node = el('input'); node.type = type; node.value = value;
    node.setAttribute('aria-label', label); return node;
  }
  function navigateOptions(event, list, choose, grid = false) {
    const buttons = [...list.children].filter(button => !button.disabled);
    if (!buttons.length) return false;
    const key = event.key;
    let index = buttons.indexOf(document.activeElement);
    if (index < 0) index = buttons.findIndex(button => button.getAttribute('aria-selected') === 'true');
    let columns = 1;
    if (grid) {
      const top = buttons[0].getBoundingClientRect().top;
      columns = buttons.filter(button => Math.abs(button.getBoundingClientRect().top - top) < 2).length || 1;
    }
    const amount = {ArrowDown:columns,ArrowUp:-columns,ArrowRight:1,ArrowLeft:-1}[key];
    if (amount === undefined && key !== 'Home' && key !== 'End') return false;
    event.preventDefault(); event.stopPropagation();
    const next = key === 'Home' ? 0 : key === 'End' ? buttons.length - 1 :
      Math.max(0,Math.min(buttons.length-1,index < 0 ? amount > 0 ? 0 : buttons.length-1 : index+amount));
    const button = buttons[next];
    choose(button); button.focus(); button.scrollIntoView({block:'nearest'});
    return true;
  }
  function regulateNumber(node, {min = 0, max = 255, preview, cancel}) {
    let drag = null;
    const finish = (restore = false) => {
      if (!drag) return;
      const session = drag; drag = null;
      window.removeEventListener('keydown', escape, true);
      if (node.hasPointerCapture(session.pointer)) node.releasePointerCapture(session.pointer);
      node.classList.remove('ee-number-regulating');
      if (restore) { node.value = session.initial; cancel?.(); }
    };
    const escape = event => {
      if (event.key !== 'Escape') return;
      event.preventDefault(); event.stopImmediatePropagation(); finish(true);
    };
    node.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.pointerType === 'touch' || document.activeElement === node ||
          node.disabled || node.value.trim() === '' || !Number.isFinite(Number(node.value))) return;
      event.preventDefault();
      drag = {pointer:event.pointerId,x:event.clientX,value:Number(node.value),initial:node.value};
      node.setPointerCapture(event.pointerId); node.classList.add('ee-number-regulating');
      window.addEventListener('keydown',escape,true);
    });
    node.addEventListener('pointermove', event => {
      node.style.cursor = document.activeElement === node ? 'text' : 'ew-resize';
      if (!drag) return;
      const next = Math.max(min,Math.min(max,Math.round(drag.value+event.clientX-drag.x)));
      node.value = String(next); preview();
    });
    node.addEventListener('pointerup', event => {
      if (!drag) return;
      const click = event.clientX === drag.x;
      finish();
      if (click) { node.focus(); node.select(); }
    });
    node.addEventListener('pointercancel',()=>finish(true));
    node.addEventListener('lostpointercapture',()=>finish(true));
    node.closest('dialog').addEventListener('close',()=>finish());
  }
  function openFont(options) {
    const ui = create(options, 'eeFontDialog', '选择字体');
    const family = input(options.value || '', '字体名称');
    family.id = 'eeFontFamily';
    family.placeholder = options.value ? '' : '默认或混合字体';
    const search = input('', '搜索字体'); search.placeholder = '搜索字体';
    const list = el('div', 'ee-font-list'); list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', '字体');
    const size = input(options.values.size || '', '字号', 'number'); size.min = '1'; size.max = '512';
    size.placeholder = options.values.size ? '' : '默认或混合字号';
    const bold = input('', '粗体', 'checkbox'), italic = input('', '斜体', 'checkbox');
    bold.checked = options.values.bold === 'true'; italic.checked = options.values.italic === 'true';
    bold.indeterminate = options.values.bold === ''; italic.indeterminate = options.values.italic === '';
    const sampleText = input(options.values.text || options.values.label || '字体预览 AaBb 0123456789', '预览文本');
    const sample = el('div', 'ee-font-sample'); sample.id = 'eeFontSample';
    const settings = el('div', 'ee-font-settings');
    settings.append(field('字号', size), field('粗体', bold), field('斜体', italic));
    const fonts = [...new Set([options.value, ...(options.fonts || []), 'Arial', 'Verdana', 'Tahoma', 'Times New Roman',
      'Georgia', 'Courier New', 'Consolas', 'Microsoft YaHei', 'Microsoft JhengHei', 'SimHei', 'SimSun',
      'NSimSun', 'KaiTi', 'FangSong', 'DengXian', 'Noto Sans SC', 'Noto Serif SC', 'PingFang SC',
      'Heiti SC', 'Source Han Sans SC', 'DFKai-SB', 'FangSong_GB2312', 'Helvetica', 'KaiTi_GB2312',
      'Lucida Family', 'MingLiU', 'PMingLiU', 'Times', 'Trebuchet MS', 'sans-serif', 'serif', 'monospace'].filter(Boolean))];
    const fontLabels = {'DFKai-SB':'标楷体',FangSong:'仿宋',FangSong_GB2312:'仿宋_GB2312',
      KaiTi:'楷体',KaiTi_GB2312:'楷体_GB2312','Microsoft YaHei':'微软雅黑',
      'Microsoft JhengHei':'微软正黑体',MingLiU:'明细体',NSimSun:'新宋体',
      PMingLiU:'新明细体',SimHei:'黑体',SimSun:'宋体'};
    const changed = new Set();
    const values = () => ({fontFamily: family.value.trim(), size: size.value,
      bold: String(bold.checked), italic: String(italic.checked)});
    const changes = () => Object.fromEntries(Object.entries(values()).filter(([name])=>changed.has(name)));
    function preview() {
      const next = values();
      sample.textContent = sampleText.value;
      sample.style.fontFamily = next.fontFamily;
      sample.style.fontSize = Math.max(1, Math.min(128, Number(next.size) || 24)) + 'px';
      sample.style.fontWeight = bold.checked ? 'bold' : 'normal';
      sample.style.fontStyle = italic.checked ? 'italic' : 'normal';
      for (const button of list.children) button.setAttribute('aria-selected', String(button.dataset.font === family.value));
      const edit = changes();
      if ((!changed.has('size') || (Number.isFinite(Number(next.size)) && Number(next.size) > 0 && Number(next.size) <= 512)) &&
          Object.keys(edit).length) options.preview?.(edit);
    }
    function renderList() {
      list.replaceChildren();
      for (const font of fonts.filter(name => (name+' '+(fontLabels[name]||'')).toLowerCase().includes(search.value.trim().toLowerCase()))) {
        const button = el('button', 'ee-font-option', font+(fontLabels[font]?' ('+fontLabels[font]+')':''));
        button.dataset.font = font; button.style.fontFamily = font; button.setAttribute('role', 'option');
        button.onclick = () => { family.value = font; changed.add('fontFamily'); preview(); };
        button.ondblclick = () => ui.apply.click(); list.append(button);
      }
      preview();
    }
    for (const [node,name] of [[family,'fontFamily'],[size,'size'],[bold,'bold'],[italic,'italic']])
      node.addEventListener('input',()=>{changed.add(name);node.indeterminate=false;preview();});
    sampleText.addEventListener('input',preview);
    search.oninput = renderList;
    ui.dialog.addEventListener('keydown',event=>{
      if (event.isComposing || ![family,search,list,...list.children].includes(event.target)) return;
      if (event.key === 'Enter' && event.target !== family) {
        event.preventDefault();event.stopPropagation();
        const button = event.target.closest('.ee-font-option') ||
          list.querySelector('[aria-selected=true]') || list.firstElementChild;
        if(button)button.click();
        ui.apply.click();return;
      }
      if ([family,search].includes(event.target) && !['ArrowDown','ArrowUp'].includes(event.key)) return;
      navigateOptions(event,list,button=>button.click());
    },true);
    ui.apply.onclick = () => {
      if (changed.has('size') && (!Number.isFinite(Number(size.value)) || Number(size.value) <= 0 || Number(size.value) > 512)) {
        ui.showError('请输入 1–512 的字号'); return;
      }
      ui.commit(changes());
    };
    ui.body.append(field('字体', family), search, list, settings, sampleText, sample);
    regulateNumber(size,{min:1,max:512,
      preview:()=>{changed.add('size');preview();},cancel:preview});
    ui.show(); renderList(); family.focus(); family.select();
  }
  function rgbToHsv(number) {
    const r = (number >> 16) / 255, g = (number >> 8 & 255) / 255, b = (number & 255) / 255;
    const max = Math.max(r,g,b), min = Math.min(r,g,b), delta = max-min;
    let h = delta === 0 ? 0 : max === r ? ((g-b)/delta)%6 : max === g ? (b-r)/delta+2 : (r-g)/delta+4;
    return [(h*60+360)%360, max ? delta/max : 0, max];
  }
  function hsvToRgb(h,s,v) {
    const c=v*s, x=c*(1-Math.abs(h/60%2-1)), m=v-c;
    const [r,g,b]=h<60?[c,x,0]:h<120?[x,c,0]:h<180?[0,c,x]:h<240?[0,x,c]:h<300?[x,0,c]:[c,0,x];
    return (Math.round((r+m)*255)<<16)+(Math.round((g+m)*255)<<8)+Math.round((b+m)*255);
  }
  function openColor(options) {
    const ui = create(options, 'eeColorDialog', '选择颜色 · ' + options.name);
    const initial = colorNumber(options.value) ?? 0, before = el('button', 'ee-color-preview'), after = el('div', 'ee-color-preview');
    before.type = 'button'; before.style.backgroundColor = hex(initial); before.title = '还原当前颜色 ' + hex(initial);
    before.setAttribute('aria-label','还原当前颜色'); after.id = 'eeColorNew';
    const board = el('canvas', 'ee-color-board'); board.width = 256; board.height = 180;
    board.setAttribute('aria-label', '饱和度与亮度');
    const hue = input('0', '色相', 'range'); hue.min = '0'; hue.max = '360'; hue.className = 'ee-color-hue';
    const hexInput = input(hex(initial), '十六进制颜色'); hexInput.id = 'eeColorHex'; hexInput.maxLength = 8;
    const channels = ['R','G','B'].map(label => {
      const node = input('0', label, 'number'); node.min = '0'; node.max = '255'; node.step = '1'; return node;
    });
    const hsv = ['H','S','V'].map((label,index)=>{
      const node = input('0',label,'number'); node.min='0'; node.max=index?'100':'360'; node.step='1'; return node;
    });
    const swatches = el('div', 'ee-color-swatches');
    const right = el('div', 'ee-color-fields'), top = el('div', 'ee-color-layout'), left = el('div');
    const markers = el('div', 'ee-color-comparison');
    markers.append(field('新的', after), field('当前', before));
    right.append(markers, field('Hex', hexInput), ...channels.map((node,i)=>field(['R','G','B'][i],node)),
      ...hsv.map((node,i)=>field(['H','S %','V %'][i],node)));
    left.append(board, hue); top.append(left,right);
    let number=initial, [h,s,v]=rgbToHsv(initial), valid=true, changed=false;
    function draw() {
      const ctx=board.getContext('2d');
      ctx.fillStyle=hex(hsvToRgb(h,1,1));ctx.fillRect(0,0,256,180);
      const saturation=ctx.createLinearGradient(0,0,256,0);saturation.addColorStop(0,'#fff');saturation.addColorStop(1,'#fff0');
      ctx.fillStyle=saturation;ctx.fillRect(0,0,256,180);
      const brightness=ctx.createLinearGradient(0,0,0,180);brightness.addColorStop(0,'#0000');brightness.addColorStop(1,'#000');
      ctx.fillStyle=brightness;ctx.fillRect(0,0,256,180);
      ctx.beginPath();ctx.arc(s*256,(1-v)*180,5,0,Math.PI*2);ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.stroke();
    }
    function update(next, preserveHue=false, notify=true) {
      number=next;valid=true;ui.showError('');ui.apply.disabled=false;
      if(!preserveHue)[h,s,v]=rgbToHsv(next);
      hexInput.value=hex(next);channels.forEach((node,i)=>node.value=String(next>>((2-i)*8)&255));
      hsv.forEach((node,index)=>node.value=String(Math.round([h,s*100,v*100][index]*100)/100));
      hue.value=String(Math.round(h));after.style.backgroundColor=hex(next);draw();
      if(notify){changed=true;options.preview?.({[options.name]: next});}
    }
    function invalid() { valid=false;ui.apply.disabled=true;ui.showError('颜色需为有效十六进制、RGB 0–255、H 0–360 或 S/V 0–100'); }
    hexInput.oninput=()=>{
      const text=hexInput.value,match=/^(?:#|0x)?([\da-f]{1,6})$/i.exec(text.trim());
      if(!match)invalid();else {
        update(parseInt(match[1],16));
        hexInput.value=text;
      }
    };
    hexInput.onchange=()=>{if(valid)hexInput.value=hex(number);};
    const updateRgb=()=>{
      if(channels.some(input=>input.value===''||!Number.isInteger(Number(input.value))||Number(input.value)<0||Number(input.value)>255)){invalid();return;}
      update((Number(channels[0].value)<<16)+(Number(channels[1].value)<<8)+Number(channels[2].value));
    };
    const updateHsv=()=>{
      if(hsv.some((input,index)=>input.value===''||!Number.isFinite(Number(input.value))||
          Number(input.value)<0||Number(input.value)>(index?100:360))){invalid();return;}
      h=Number(hsv[0].value);s=Number(hsv[1].value)/100;v=Number(hsv[2].value)/100;
      update(hsvToRgb(h,s,v),true);
    };
    channels.forEach(node=>node.oninput=updateRgb);
    hsv.forEach(node=>node.oninput=updateHsv);
    hue.oninput=()=>{h=Number(hue.value);update(hsvToRgb(h,s,v),true);};
    function pick(event) {
      const rect=board.getBoundingClientRect();s=Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width));
      v=1-Math.max(0,Math.min(1,(event.clientY-rect.top)/rect.height));update(hsvToRgb(h,s,v),true);
    }
    board.onpointerdown=event=>{board.setPointerCapture(event.pointerId);pick(event);};
    board.onpointermove=event=>{if(board.hasPointerCapture(event.pointerId))pick(event);};
    board.onpointerup=event=>{if(board.hasPointerCapture(event.pointerId))board.releasePointerCapture(event.pointerId);};
    for(const color of ['#FFFFFF','#000000','#D24E62','#ED8B35','#F5D45C','#3BAB88','#3D9AD9','#8869C6','#B3B8C2']){
      const button=el('button');button.style.backgroundColor=color;button.title=color;button.setAttribute('aria-label',color);
      button.onclick=()=>update(colorNumber(color));swatches.append(button);
    }
    function restore() {
      options.cancel?.();update(initial,false,false);changed=false;
    }
    before.onclick=restore;
    const restoreButton=el('button','','还原');restoreButton.type='button';restoreButton.dataset.action='restore';
    restoreButton.onclick=restore;ui.actions.prepend(restoreButton);
    ui.apply.onclick=()=>{if(valid)ui.commit(changed?
      {[options.name]:'0x'+number.toString(16).padStart(6,'0').toUpperCase()} : {});};
    ui.body.append(top,swatches);
    for(const [nodes,maxima,preview] of [[channels,[255,255,255],updateRgb],[hsv,[360,100,100],updateHsv]])
      nodes.forEach((node,index)=>{
        regulateNumber(node,{max:maxima[index],preview,cancel:preview});
        node.addEventListener('change',()=>{
          if(node.value===''||!Number.isFinite(Number(node.value)))return;
          node.value=String(Math.max(0,Math.min(maxima[index],Math.round(Number(node.value)))));
          preview();
        });
      });
    ui.show();update(initial,false,false);hexInput.focus();hexInput.select();
  }
  const resourceDraws = new WeakMap();
  function drawResource(canvas, resource) {
    const token = {};
    resourceDraws.set(canvas, token);
    canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
    const image=new Image();image.onload=()=>{
      if (resourceDraws.get(canvas) !== token) return;
      const frame=resource.frame, width=frame?(frame.sourceW||frame.w):image.naturalWidth, height=frame?(frame.sourceH||frame.h):image.naturalHeight;
      const ctx=canvas.getContext('2d'),scale=Math.min(canvas.width/width,canvas.height/height);
      ctx.clearRect(0,0,canvas.width,canvas.height);
      const x=(canvas.width-width*scale)/2,y=(canvas.height-height*scale)/2;
      if(frame)ctx.drawImage(image,frame.x,frame.y,frame.w,frame.h,x+(frame.offX||0)*scale,y+(frame.offY||0)*scale,frame.w*scale,frame.h*scale);
      else ctx.drawImage(image,x,y,width*scale,height*scale);
    };image.src=resource.textureUrl||resource.url;
  }
  function openResource(options) {
    const ui=create(options,'eeResourceDialog',options.title);
    ui.dialog.classList.add('ee-resource-dialog');
    const search=input('', '搜索资源');search.placeholder='搜索名称或路径';
    const list=el('div','ee-resource-options'),status=el('div','ee-dialog-note'),preview=el('canvas','ee-resource-preview');
    preview.width=420;preview.height=170;
    const value=input(options.value||'','资源名称');value.id='eeResourceValue';
    preview.hidden=options.images===false;
    if(options.resource)drawResource(preview,options.resource);
    const paging=el('div','ee-resource-paging'),previous=el('button','','上一页'),next=el('button','','下一页');
    paging.append(previous,status,next);
    let offset=0,sequence=0,timer=0,loading=false;
    list.setAttribute('role','listbox');list.setAttribute('aria-label',options.title);
    function choose(resource) {
      value.value=resource.name;
      for(const button of list.children)button.setAttribute('aria-selected',String(button.dataset.value===resource.name));
      if(resource.url)drawResource(preview,resource);
      else {
        resourceDraws.set(preview,{});
        preview.getContext('2d').clearRect(0,0,preview.width,preview.height);
      }
    }
    function pending() {
      loading=true;ui.apply.disabled=true;previous.disabled=true;next.disabled=true;
      list.replaceChildren();status.textContent='正在载入…';ui.showError('');
    }
    async function load() {
      const ticket=++sequence;pending();
      try{
        const result=await options.load(search.value,offset);
        if(ticket!==sequence||!ui.dialog.open)return;
        for(const resource of result.resources){
          const button=el('button','ee-resource-option');button.dataset.value=resource.name;
          button.resource=resource;
          button.setAttribute('role','option');button.setAttribute('aria-selected',String(resource.name===value.value));button.title=resource.path||resource.name;
          if(resource.url){const canvas=el('canvas');canvas.width=100;canvas.height=70;drawResource(canvas,resource);button.append(canvas);}
          button.append(el('span','',resource.name));button.onclick=()=>choose(resource);button.ondblclick=()=>{choose(resource);ui.apply.click();};list.append(button);
          if(resource.name===value.value&&resource.url)drawResource(preview,resource);
        }
        loading=false;ui.apply.disabled=false;
        status.textContent=result.total?`${offset+1}–${Math.min(offset+result.limit,result.total)} / ${result.total}`:'没有匹配的资源';
        previous.disabled=offset===0;next.disabled=offset+result.limit>=result.total;
      }catch(failure){if(ticket===sequence&&ui.dialog.open){
        loading=false;ui.apply.disabled=false;ui.showError(failure.message);status.textContent='载入失败';
      }}
    }
    search.oninput=()=>{offset=0;++sequence;clearTimeout(timer);pending();timer=setTimeout(load,180);};
    ui.dialog.addEventListener('keydown',event=>{
      if(event.isComposing || !(event.target===search || list.contains(event.target)))return;
      if(event.key==='Enter'){
        event.preventDefault();event.stopPropagation();
        if(loading)return;
        const button=event.target.closest('.ee-resource-option') ||
          list.querySelector('[aria-selected=true]') || list.firstElementChild;
        if(button)choose(button.resource);
        if(button || value.value.trim())ui.apply.click();
        return;
      }
      if(event.target===search && !['ArrowDown','ArrowUp'].includes(event.key))return;
      navigateOptions(event,list,button=>choose(button.resource),true);
    },true);
    previous.onclick=()=>{offset=Math.max(0,offset-80);load();};next.onclick=()=>{offset+=80;load();};
    ui.apply.onclick=()=>{if(!value.value.trim()){ui.showError('请选择资源或输入资源名称');return;}ui.commit({[options.name]:value.value.trim()});};
    ui.dialog.addEventListener('close',()=>{++sequence;clearTimeout(timer);});
    const results=el('section','ee-resource-results'),details=el('section','ee-resource-details');
    results.setAttribute('aria-label','资源列表');details.setAttribute('aria-label','选中资源预览');
    results.append(search,list,paging);details.append(preview,field('名称',value));
    ui.body.append(results,details);ui.show();load();search.focus();
  }
  function openText(options) {
    const ui=create(options,'eeTextDialog','编辑文本');
    const value=el('textarea','ee-text-content');value.value=options.value||'';value.setAttribute('aria-label','文本内容');
    let changed=false;
    value.oninput=()=>{changed=true;options.preview?.({[options.name]:value.value});};
    ui.apply.onclick=()=>ui.commit(changed?{[options.name]:value.value}:{});
    const note=el('div','ee-dialog-note','Enter 换行 · Ctrl / ⌘ + Enter 确定 · Esc 取消');
    ui.body.append(value,note);ui.show();value.focus();
  }
  window.ExmlPropertyDialogs={openFont,openColor,openResource,openText,colorNumber};
})();
