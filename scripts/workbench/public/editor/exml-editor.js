/* Browser EXML editor: one XML document drives design, layers, properties and save. */
(() => {
  'use strict';
  const api=(...args)=>window.station.api(...args);
  const openSkin=name=>window.station.open(name);
  const report=e=>recordOperation(e.message);
  const $ = id => document.getElementById(id);
  const dialog = $('exmlEditorDialog'), center = dialog.querySelector('.ee-center');
  const overlay = $('eeOverlay'), viewport = $('eeViewport'), artboard = $('eeArtboard');
  let renderFrame = $('eeRenderFrame');
  let renderedDocument = null, previewDocument = null, geometrySequence = 0;
  let panelsReady = false, panelGeneration = 0, panelIdle = 0, panelTimer = 0, panelsQueued = false;
  function cancelPanelWork() {
    ++panelGeneration;
    if (panelIdle) window.cancelIdleCallback(panelIdle);
    clearTimeout(panelTimer);
    panelIdle = panelTimer = 0;
    panelsQueued = false;
  }
  function setPanelsBusy(busy) {
    for (const id of ['eeLayers', 'eeInspector']) $(id).setAttribute('aria-busy', String(busy));
    dialog.querySelector('.ee-layer-panel').inert = busy;
    dialog.querySelector('.ee-right').inert = busy;
    overlay.inert = busy || !skinInfo?.canEdit;
  }
  function loadPanels(session) {
    if (panelsReady || panelsQueued) return;
    panelsQueued = true;
    const epoch = panelGeneration, documentModel = model;
    const jobs = [
      () => { renderLayers(); renderLayersVisibility(); },
      () => { renderInspector(); renderHistory(); renderStates(); },
      () => {
        initCodeEditor(); syncSourceEditor(); codeEditor.clearHistory();
        renderFiles(); renderFileTabs();
        panelsReady = true;
        drawSelection(); updateDirty(); setPanelsBusy(false);
      }
    ];
    const step = () => {
      if (epoch !== panelGeneration || model !== documentModel || session !== activeFrameSession || !editorOpened) return;
      jobs.shift()();
      if (jobs.length) enqueue();
      else panelsQueued = false;
    };
    const enqueue = () => {
      if (window.requestIdleCallback) panelIdle = window.requestIdleCallback(step, {timeout: 160});
      else panelTimer = setTimeout(step, 0);
    };
    enqueue();
  }
  function loadPreviewFrame(url) {
    cancelPanelWork();
    renderedDocument = null;
    rendererAllStates = null;
    geometrySequence = 0;
    artboard.style.visibility = 'hidden';
    if(url!=='about:blank'){
      const session=activeFrameSession;
      window.station.prepare(editorData).then(()=>{
        if(session===activeFrameSession)dispatchPreview({type:'render'});
      }).catch(err=>setStatus(err.message,true));
    }
  }
  const inline = !window.AssignmentViewerMode;
  let docked = inline;
  let inlineZoom = null;
  let viewerTicket = 0;
  const entryHome = $('editExml').parentElement;
  const homeControls = ['eeZoom'].map(id => {
    const node = $(id), anchor = document.createComment(id + ' original position');
    node.before(anchor);
    return {node, anchor};
  });
  function mountInline() {
    docked = true;
    inlineZoom = null;
    $('eeZoom').value = 'fit';
    dialog.classList.add('ee-inline');
    const body = dialog.querySelector('.ee-body');
    const workspace = dialog.querySelector('.ee-inline-workspace') || document.createElement('section');
    workspace.className = 'ee-inline-workspace';
    workspace.setAttribute('aria-label', '皮肤设计画布');
    for (const {node} of homeControls) $('eeHomeControls').insertBefore(node, $('eeHomeReload'));
    $('eeZoom').querySelector('[value="fit"]').textContent = '适应窗口';
    const heading = document.createElement('div');
    heading.className = 'ee-inline-heading';
    heading.append($('eeHomeHeading'), dialog.querySelector('.ee-toolbar'), dialog.querySelector('.ee-titlebar'));
    workspace.append(heading, center,
      $('eeConflict'), $('eeWarnings'), $('eeOperationLog'), dialog.querySelector('.ee-status'));
    workspace.querySelector('.ee-titlebar').append($('editExml'));
    const sidebar = dialog.querySelector('.ee-inline-sidebar') || document.createElement('aside');
    sidebar.className = 'ee-inline-sidebar';
    sidebar.setAttribute('aria-label', '图层和属性');
    sidebar.append(dialog.querySelector('.ee-layer-panel'), dialog.querySelector('.ee-right'));
    body.append(workspace, sidebar);
    document.querySelector('main').append(dialog);
    dialog.setAttribute('open', '');
    document.body.classList.add('home-exml-active');
    artboard.style.visibility = 'hidden';
  }
  if (inline) mountInline();
  function showFullEditor() {
    docked = false;
    entryHome.append($('editExml'));
    dialog.close();
    document.body.classList.remove('home-exml-active');
    const body = dialog.querySelector('.ee-body');
    for (const {node, anchor} of homeControls) anchor.after(node);
    $('eeZoom').querySelector('[value="fit"]').textContent = '适应';
    dialog.prepend($('eeHomeHeading'));
    dialog.prepend(dialog.querySelector('.ee-titlebar'), dialog.querySelector('.ee-toolbar'));
    body.append(center, dialog.querySelector('.ee-layer-panel'), dialog.querySelector('.ee-right'));
    dialog.append($('eeConflict'), $('eeWarnings'), $('eeOperationLog'), dialog.querySelector('.ee-status'));
    dialog.querySelector('.ee-inline-workspace').remove();
    dialog.querySelector('.ee-inline-sidebar').remove();
    dialog.classList.remove('ee-inline');
    document.body.append(dialog);
    dialog.showModal();
    renderFiles();
    fitArtboard();
    activeFrameSession = '';
    artboard.style.visibility = 'hidden';
    setStatus('正在更新预览…');
    schedulePreview(0);
  }
  const displayTags = new Set(['Skin', 'Group', 'Image', 'Label', 'Button', 'BitmapLabel',
    'CheckBox', 'RadioButton', 'ToggleButton', 'TextInput', 'TextArea', 'Scroller', 'List',
    'DataGroup', 'ItemRenderer', 'Component', 'Rect', 'ProgressBar', 'HSlider', 'VSlider',
    'HScrollBar', 'VScrollBar', 'TabBar', 'Panel', 'TitleWindow', 'HGroup', 'VGroup']);
  const groups = [
    {title: '通常', names: ['id', 'class', 'visible', 'enabled', 'touchEnabled', 'alpha', 'includeIn', 'excludeFrom']},
    {title: '样式', names: ['source', 'icon', 'skinName', 'text', 'label', 'font', 'fontFamily', 'size',
      'bold', 'italic', 'wordWrap', 'lineSpacing',
      'textColor', 'stroke', 'strokeColor', 'textAlign', 'verticalAlign', 'fillMode', 'scale9Grid', 'style',
      'fillColor', 'fillAlpha', 'strokeWeight', 'strokeAlpha', 'itemRendererSkinName']},
    {title: '大小&位置', names: ['x', 'y', 'width', 'height', 'anchorOffsetX', 'anchorOffsetY', 'scaleX', 'scaleY', 'skewX', 'skewY', 'rotation']},
    {title: '布局', names: ['left', 'right', 'top', 'bottom', 'horizontalCenter', 'verticalCenter',
      'percentWidth', 'percentHeight', 'minWidth', 'minHeight', 'maxWidth', 'maxHeight']}
  ];
  const typeValues = {
    visible: ['true', 'false'], enabled: ['true', 'false'], touchEnabled: ['true', 'false'],
    fillMode: ['scale', 'clip', 'repeat'], textAlign: ['left', 'center', 'right', 'justify'],
    verticalAlign: ['top', 'middle', 'bottom', 'justify'], scaleX: null, scaleY: null
  };
  let model, baseXml = '', baseRevision = '', editorData = null, skinInfo = null;
  let selected = new Set(), geometry = new Map(), currentState = '', inspectorTab = 'common';
  let zoom = 1, grid = false, snap = true, tool = 'select', locked = new Set(), hidden = new Set();
  let draftKey = '', drag = null, sourceTimer = 0, hitSequence = 0;
  let canvasContextHit = null;
  let renderTimer = 0, renderTicket = 0, frameSequence = 0, statusTimer = 0, syncSource = false;
  let activeFrameSession = '', rendererAllStates = null;
  let animationGroupKey = '', animationItemKey = '', animationPathKey = '', animationTime = 0, animationPlaying = false, animationTimer = 0;
  let editorOpened = false, codeEditor = null, sourceModel = null, clipboard = '', allAssets = [], context = null, opening = false, saving = false;
  let exporting = false;
  let dimensions = [720, 1280], animationBase = new Map(), collapsed = new Set(), spacePressed = false, resourceTimer = 0, resourceTicket = 0;
  const openedFiles = new Map();
  let operationLogs = [];
  function renderOperationLogs() {
    const project = window.SkinViewerContext().projectId;
    const entries = operationLogs.filter(entry => entry.projectId === project);
    const list = $('eeLogList');
    list.replaceChildren();
    for (const entry of entries) {
      const row = document.createElement('div');
      row.className = 'ee-log-row is-error';
      row.textContent = `[${entry.time}] 错误 · ${entry.name || '项目'} · 包 ${entry.pack || '0'}：${entry.message}`;
      list.append(row);
    }
    if (!entries.length) {
      const empty = document.createElement('div');
      empty.className = 'ee-log-empty';
      empty.textContent = '暂无报错';
      list.append(empty);
    }
    $('eeLogCount').textContent = `${entries.length} 条`;
    $('eeCopyLog').disabled = !entries.length;
    $('eeClearLog').disabled = !entries.length;
    list.scrollTop = list.scrollHeight;
  }
  function recordOperation(message, target = context || window.SkinViewerContext()) {
    if (!message) return;
    const previous = operationLogs.at(-1);
    if (previous && previous.projectId === target.projectId && previous.pack === target.pack &&
        previous.name === target.name && previous.message === String(message)) return;
    operationLogs.push({projectId:target.projectId,pack:target.pack,name:target.name,
      message:String(message),time:new Date().toLocaleTimeString('zh-CN',{hour12:false})});
    operationLogs = operationLogs.slice(-100);
    renderOperationLogs();
  }
  window.addEventListener('viewer-operation-error', event => recordOperation(event.detail.message, event.detail));
  $('eeClearLog').onclick = () => {
    operationLogs = operationLogs.filter(entry => entry.projectId !== window.SkinViewerContext().projectId);
    renderOperationLogs();
  };
  $('eeCopyLog').onclick = async () => {
    try {
      const content = $('eeLogList').innerText;
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(content);
      else {
        const input = document.createElement('textarea');
        input.value = content;
        input.style.cssText = 'position:fixed;left:-9999px;top:0';
        $('eeOperationLog').append(input);
        try { input.select(); if (!document.execCommand('copy')) throw Error('copy failed'); }
        finally { input.remove(); $('eeCopyLog').focus(); }
      }
    }
    catch (_) { recordOperation('无法复制日志，请选择日志文本后复制'); }
  };
  let sliceTarget = null, sliceZoom = 1, sliceLoading = false;
  let sliceOffset = {x:0,y:0}, sliceDrag = null, sliceGuides = [0,0,1,1], sliceFitMode = true;
  let sliceResultSize = {width:1,height:1};
  const colorProperties = new Set(['textColor', 'strokeColor', 'fillColor', 'color']);
  const propertyLabels = {fontFamily:'字体',textColor:'文字色',strokeColor:'描边色',fillColor:'填充色',scale9Grid:'九宫格',
    source:'图片',icon:'图标',skinName:'皮肤',itemRendererSkinName:'条目皮肤',font:'位图字体',text:'文本',label:'标签',
    bold:'粗体',italic:'斜体',wordWrap:'换行',lineSpacing:'行距',x:'X',y:'Y',width:'宽',height:'高',
    anchorOffsetX:'X锚点',anchorOffsetY:'Y锚点',scaleX:'X缩放',scaleY:'Y缩放',skewX:'X倾斜',skewY:'Y倾斜',rotation:'旋转'};
  const numberProperties = new Set(['x','y','width','height','size','stroke','strokeWeight','lineSpacing','alpha','fillAlpha','strokeAlpha',
    'rotation','scaleX','scaleY','skewX','skewY','anchorOffsetX','anchorOffsetY','minWidth','minHeight','maxWidth','maxHeight']);
  const parentAlignments = [
    ['left', '左对齐', 'align-start-vertical'], ['hcenter', '水平居中', 'align-center-vertical'],
    ['right', '右对齐', 'align-end-vertical'], ['top', '顶部对齐', 'align-start-horizontal'],
    ['vcenter', '垂直居中', 'align-center-horizontal'], ['bottom', '底部对齐', 'align-end-horizontal'],
    ['stretch-x', '左右拉伸', 'move-horizontal'], ['stretch-y', '上下拉伸', 'move-vertical'],
    ['fill', '填满父容器', 'expand']
  ];
  const detailedConstraints = [
    ['left', '左边距'], ['horizontalCenter', '水平居中'], ['right', '右边距'],
    ['top', '上边距'], ['verticalCenter', '垂直居中'], ['bottom', '下边距']
  ];

  function setStatus(message, isError = false, temporary = false) {
    if (isError) recordOperation(message);
    const label = $('eeStatus');
    label.textContent = message;
    label.classList.toggle('is-error', isError);
    clearTimeout(statusTimer);
    if (temporary) statusTimer = setTimeout(() => setStatus(model ? '设计视图就绪' : '就绪'), 4200);
  }
  function icon(name) {
    const library = window.lucide;
    const definition = library?.icons[name.replace(/(^|-)([a-z0-9])/g, (_, prefix, letter) => letter.toUpperCase())];
    if (definition) {
      const [tag, attrs, children] = definition;
      return library.createElement([tag, {...attrs, 'stroke-width':1.7, 'data-lucide':name,
        class:`lucide lucide-${name}`}, children]);
    }
    const element = document.createElement('i');
    element.dataset.lucide = name;
    return element;
  }
  function refreshIcons() {
    if (!window.lucide) return;
    for (const element of document.querySelectorAll('i[data-lucide]'))
      element.replaceWith(icon(element.dataset.lucide));
  }
  function pathForKey(key) {
    if (key === '0') return 'root';
    const node = model.node(key), parts = [];
    for (let current = node; current && current !== model.root; current = current.parentElement) {
      const siblings = current.parentElement ? [...current.parentElement.children].filter(row => row.localName === current.localName) : [current];
      parts.unshift(`${current.localName}[${siblings.indexOf(current)}]`);
    }
    return parts.join('/');
  }
  function selectionToken(key) {
    const node = model.node(key);
    return node?.getAttribute('id') ? 'id:' + node.getAttribute('id') : key === '0' ? 'root' : 'path:' + pathForKey(key);
  }
  function findToken(token) {
    if (token === 'root') return '0';
    if (token.startsWith('id:')) return String(model.nodes.findIndex(node => node.getAttribute('id') === token.slice(3)));
    if (token.startsWith('path:')) {
      const path = token.slice(5);
      return model.nodes.findIndex(node => pathForKey(model.key(node)) === path).toString();
    }
    return null;
  }
  function rememberSelection() { return [...selected].map(selectionToken); }
  const selectionIdRenames = new WeakMap();
  function selectionForHistory(tokens, targetCursor) {
    const step = Math.sign(targetCursor - model.cursor);
    for (let cursor = model.cursor; cursor !== targetCursor; cursor += step) {
      const entry = model.history[step > 0 ? cursor + 1 : cursor];
      const pairs = selectionIdRenames.get(entry);
      if (!pairs) continue;
      const aliases = new Map(step > 0 ? pairs : pairs.map(([before, after]) => [after, before]));
      tokens = tokens.map(token => aliases.get(token) ?? token);
    }
    return tokens;
  }
  function restoreSelection(tokens, render = true) {
    selected.clear();
    for (const token of tokens) {
      const key = findToken(token);
      if (key !== null && Number(key) >= 0 && !isLocked(key)) selected.add(key);
    }
    if (render) {
      renderLayers();
      renderInspector();
      drawSelection();
    }
  }
  function mutate(callback) {
    if (!model || opening || !skinInfo?.canEdit) return false;
    const retained = rememberSelection();
    const selectionNodes = [...selected].map(key => model.node(key));
    const selectionIds = selectionNodes.map(node => node?.getAttribute('id'));
    const previousEntry = model.history[model.cursor];
    const animationRefs = [animationGroupKey,animationItemKey,animationPathKey].map(key => model.node(key));
    const previousKeys = [animationGroupKey,animationItemKey,animationPathKey];
    try {
      const changed = callback();
      if (changed === false) return false;
      if (animationGroupKey === previousKeys[0]) animationGroupKey = model.key(animationRefs[0]) || '';
      if (animationItemKey === previousKeys[1]) animationItemKey = model.key(animationRefs[1]) || '';
      if (animationPathKey === previousKeys[2]) animationPathKey = model.key(animationRefs[2]) || '';
      const renamedIds = [];
      const nextSelection = selectionNodes.map((node, index) => {
        const key = model.key(node);
        if (key === null) return retained[index];
        const token = selectionToken(key);
        if (selectionIds[index] !== node.getAttribute('id')) renamedIds.push([retained[index], token]);
        return token;
      });
      // Remember only real ID edits; deleted nodes must not select their successor.
      if (renamedIds.length && model.history[model.cursor] !== previousEntry)
        selectionIdRenames.set(model.history[model.cursor], renamedIds);
      restoreSelection(nextSelection, false);
      syncAfterEdit();
      return true;
    } catch (error) { setStatus(error.message, true, true); return false; }
  }
  function draftStorageKey() { return `exml-editor-draft:${context.projectId}:${context.pack}:${skinInfo.path}`; }
  function editorApi(route, options, target = context, extra = {}) {
    if (window.SkinViewerContext().projectId !== target.projectId) throw new DOMException('项目已切换', 'AbortError');
    const query = new URLSearchParams({pack: target.pack, name: target.name, ...extra});
    return api(route + '?' + query, options);
  }
  function sourceMatchesModel() {
    return !codeEditor || sourceModel !== model ||
      codeEditor.getValue().replace(/\r\n?/g, '\n') === model.xml.replace(/\r\n?/g, '\n');
  }
  function flushSource() {
    clearTimeout(sourceTimer);
    if (!model || !codeEditor || center.dataset.mode !== 'source' || sourceMatchesModel()) return true;
    try {
      const retained = rememberSelection();
      model.source(codeEditor.getValue());
      restoreSelection(retained);
      syncAfterEdit({source: true});
      return true;
    } catch (error) {
      $('eeSourceError').textContent = error.message;
      $('eeSourceError').hidden = false;
      setStatus('源码存在错误，请修正后再继续', true);
      return false;
    }
  }
  let comparedBase = null, comparedBaseKey = '', comparedXml = null, comparedEqual = false;
  function matchesSavedXml(xml) {
    if (xml === baseXml) return true;
    if (comparedBase !== baseXml) {
      comparedBase = baseXml;
      comparedBaseKey = ExmlDocument.contentKey(baseXml);
      comparedXml = null;
    }
    if (comparedXml !== xml) {
      comparedXml = xml;
      try { comparedEqual = ExmlDocument.contentKey(xml) === comparedBaseKey; }
      catch (_) { comparedEqual = false; }
    }
    return comparedEqual;
  }
  function saveLocalDraft() {
    if (!model || !skinInfo) return;
    const xml = codeEditor && center.dataset.mode === 'source' && !sourceMatchesModel() ? codeEditor.getValue() : model.xml;
    try {
      if (matchesSavedXml(xml)) { if (draftKey) localStorage.removeItem(draftKey); return; }
      localStorage.setItem(draftKey, JSON.stringify({revision: baseRevision, xml, savedAt: Date.now()}));
    }
    catch (_) { setStatus('浏览器暂存空间不足，仍可继续编辑', true, true); }
  }
  let openedXml = '';
  function currentXml() {
    return codeEditor && sourceModel === model && !sourceMatchesModel() ? codeEditor.getValue() : model.xml;
  }
  function isDirty() {
    return !!model && !matchesSavedXml(currentXml());
  }
  function hasNewEdits() {
    if (!isDirty()) return false;
    const xml = currentXml();
    if (xml === openedXml) return false;
    try { return ExmlDocument.contentKey(xml) !== ExmlDocument.contentKey(openedXml); }
    catch (_) { return true; }
  }
  function updateDirty() {
    const dirty = isDirty();
    $('eeDirtyBadge').textContent = dirty ? '未保存' : '已保存';
    $('eeDirtyBadge').classList.toggle('is-dirty', dirty);
    $('eeSave').disabled = opening || saving || !dirty || !skinInfo?.canEdit;
    $('eeSave').title = skinInfo?.canEdit ? '保存到本机浏览器，建议另行导出 ZIP' : '当前账号没有此皮肤的编辑权限';
    $('eeExportSkin').disabled = opening || saving || exporting || !model;
    updateStateControls();
    if (context) renderFileTabs();
    window.station.dirty(dirty);
  }
  function setMode() {
    stopAnimation();
    center.dataset.mode = 'design';
    $('eeDesign').hidden = false;
    $('eeSource').hidden = true;
    $('eeAnimation').hidden = true;
    overlay.style.pointerEvents = 'auto';
    renderFrame.style.pointerEvents = 'none';
    $('eeGridLayer').style.display = grid ? 'block' : 'none';
    drawSelection();
  }
  function initCodeEditor() {
    if (codeEditor) return;
    codeEditor = CodeMirror.fromTextArea($('eeCode'), {
      mode: 'application/xml', lineNumbers: true, lineWrapping: false, indentUnit: 2,
      tabSize: 2, indentWithTabs: true, autoCloseTags: true, matchTags: {bothTags: true},
      extraKeys: {'Ctrl-S': () => save(), 'Cmd-S': () => save()}
    });
    codeEditor.on('change', () => {
      if (syncSource || !model) return;
      clearTimeout(sourceTimer);
      $('eeSourceError').hidden = true;
      updateDirty();
      sourceTimer = setTimeout(() => {
        try {
          const next = codeEditor.getValue();
          const retained = rememberSelection();
          if (model.source(next)) {
            restoreSelection(retained);
            syncAfterEdit({source: true});
          }
        } catch (error) {
          $('eeSourceError').textContent = error.message;
          $('eeSourceError').hidden = false;
        }
      }, 280);
    });
  }
  function setOpening(value) {
    opening = value;
    dialog.setAttribute('aria-busy', String(value));
    dialog.querySelector('.ee-body').inert = value;
    dialog.querySelector('.ee-toolbar').inert = value;
    dialog.querySelector('.ee-titlebar').inert = value;
    $('eeHomeHeading').inert = value;
    updateEntry();
    updateDirty();
  }
  function installDocument(nextContext, result, nextModel) {
      cancelDrag();
      stopAnimation();
      clearTimeout(sourceTimer);
      clearTimeout(renderTimer);
      clearTimeout(resourceTimer);
      ++renderTicket;
      ++resourceTicket;
      context = {...nextContext};
      const sourceSkin = nextContext.data?.skins?.at(-1);
      $('eeHomeSkinName').textContent = nextContext.name;
      $('eeHomeSkinName').title = nextContext.name;
      $('eeHomeSkinSource').textContent = `当前包 ${nextContext.pack} · 皮肤来源 ${sourceSkin?.pack === '0' ? '公共皮肤' : '马甲包 ' + (sourceSkin?.pack || nextContext.pack)}`;
      $('eeHomeSkinSource').textContent=nextContext.subtitle;
      $('eeHomeSkinSource').title = $('eeHomeSkinSource').textContent;
      renderOperationLogs();
      skinInfo = result;
      dialog.classList.toggle('ee-readonly', !result.canEdit);
      $('eeInspector').inert = !result.canEdit;
      overlay.inert = !result.canEdit;
      baseXml = result.xml;
      baseRevision = result.revision;
      model = nextModel;
      inlineZoom = null;
      locked = new Set();
      hidden = new Set();
      collapsed.clear();
      allAssets = [];
      editorData = null;
      activeFrameSession = '';
      loadPreviewFrame('about:blank');
      panelsReady = false;
      setPanelsBusy(true);
      $('eeLayers').textContent = '正在加载图层…';
      $('eeInspector').textContent = '正在加载属性…';
      $('eeSelectionTitle').textContent = '等待画面显示';
      $('eeHistory').replaceChildren();
      $('eeFiles').replaceChildren();
      animationBase.clear();
      selected.clear();
      selected.add('0');
      geometry.clear();
      animationGroupKey = '';
      animationItemKey = '';
      animationPathKey = '';
      animationTime = 0;
      currentState = '';
      $('eeOnlyState').checked = false;
      draftKey = draftStorageKey();
      dimensions = [Number(model.root.getAttribute('width')) || 720, Number(model.root.getAttribute('height')) || 1280];
      $('eeFileName').textContent = `${result.path} · ${context.projectName}`;
      $('eeConflict').hidden = true;
      let recoveredConflict = false;
      try {
        const draftData = JSON.parse(localStorage.getItem(draftKey) || 'null');
        if (draftData?.xml && matchesSavedXml(draftData.xml)) {
          localStorage.removeItem(draftKey);
        } else if (result.canEdit && draftData?.xml) {
          let recovered = false;
          try { model.source(draftData.xml); recovered = true; }
          catch (_) { setStatus('本机草稿格式无效，已保留草稿并载入服务器文件', true); }
          recoveredConflict = recovered && !!draftData.revision && draftData.revision !== baseRevision;
          if (recoveredConflict) {
            baseRevision = draftData.revision;
            $('eeConflict').hidden = false;
            $('eeConflict').querySelector('span').textContent = '已恢复基于旧版本的本地草稿。保存前请载入最新版本并合并修改。';
            setStatus('已恢复旧版本草稿，服务器文件保持最新版本', true);
          } else if (recovered) setStatus('已恢复浏览器中暂存的未保存草稿');
        }
      } catch (error) { setStatus('本地草稿无法读取：' + error.message, true); }
      // Recovered drafts are already retained locally; warn only for edits made after opening.
      openedXml = model.xml;
      $('eeState').value = '';
      updateDirty();
      editorOpened = true;
      renderStates();
      dialog.classList.remove('ee-show-left', 'ee-show-layers', 'ee-show-right');
      if (docked) {
        $('eeZoom').value = 'fit';
        dialog.setAttribute('open', '');
        document.body.classList.add('home-exml-active');
      } else if (!dialog.open) dialog.showModal();
      setMode();
      if (recoveredConflict) $('eeConflict').hidden = false;
      $('eeContextMenu').hidden = true;
      rememberOpenFile();
      renderFileTabs();
      refreshIcons();
      fitArtboard();
      schedulePreview(0);
  }
  async function open() {
    if (opening || saving) return;
    if (docked && editorOpened) { showFullEditor(); return; }
    if (opening || dialog.open) return;
    const nextContext = {...window.SkinViewerContext()};
    if (!nextContext.name || !nextContext.data) return;
    const rootSkin = nextContext.data.skins.at(-1);
    const allowed = window.WorkSession?.user?.role === 'admin' || rootSkin?.canEdit === true;
    if (!allowed) { setStatus('当前账号只有查看权限，不能编辑此皮肤', true, true); return; }
    setOpening(true);
    setStatus('正在载入 EXML 文档…');
    try {
      const result = await editorApi('/api/exml', undefined, nextContext);
      const nextModel = new ExmlDocument(result.xml), latest = window.SkinViewerContext();
      if (latest.name !== nextContext.name || latest.projectId !== nextContext.projectId || latest.pack !== nextContext.pack) return;
      installDocument(nextContext, result, nextModel);
    } catch (error) { setStatus(error.message, true); report(error); }
    finally { setOpening(false); }
  }
  let skinFamily = null;
  // 同一主皮肤下保留访问过的文档和渲染窗口；窗口始终留在 DOM，避免纹理与引擎被卸载。
  const familyViews = new Map();
  let familyEpoch = 0, renderEpoch = 0, activeViewEpoch = -1;
  function clearFamilyViews() {
    ++familyEpoch;
    for (const view of familyViews.values()) if (view.frame !== renderFrame) view.frame.remove();
    familyViews.clear();
  }
  function prepareFamilySwitch(name, family) {
    const next = window.SkinViewerContext();
    if (!docked || !family || !skinFamily || family.root !== skinFamily.root ||
        context?.projectId !== next.projectId || context?.pack !== next.pack) {
      clearFamilyViews(); return null;
    }
    if (context.name !== name && activeViewEpoch === familyEpoch && editorOpened && panelsReady && renderedDocument &&
        sourceMatchesModel() && renderedDocument.documentElement.outerHTML === model.doc.documentElement.outerHTML) {
      stopAnimation(); cancelDrag(); cancelPanelWork();
      const panels = {};
      for (const id of ['eeLayers','eeInspector','eeHistory']) {
        const node = $(id), fragment = document.createDocumentFragment();
        fragment.append(...node.childNodes);
        panels[id] = {fragment, scroll: node.scrollTop};
      }
      familyViews.set(context.name, {
        frame: renderFrame, epoch: familyEpoch, panels, context, model, baseXml, baseRevision, editorData, skinInfo,
        selected: new Set(selected), geometry: new Map(geometry), currentState, inspectorTab,
        zoom, inlineZoom, locked: new Set(locked), hidden: new Set(hidden),
        draftKey, activeFrameSession, rendererAllStates, renderedDocument, previewDocument,
        geometrySequence, dimensions: [...dimensions], animationBase: new Map(animationBase),
        collapsed: new Set(collapsed), openedXml, onlyState: $('eeOnlyState').checked,
        layerSearch: $('eeLayerSearch').value, warnings: $('eeWarnings').textContent,
        selectionTitle: $('eeSelectionTitle').textContent,
        conflict: !$('eeConflict').hidden, conflictText: $('eeConflict').querySelector('span').textContent,
        scroll: [viewport.scrollLeft, viewport.scrollTop],
        resourceNames: familyResourceNames
      });
      // 暂停隐藏窗口的刷新循环，图片与引擎继续保留，恢复时无需重新加载。
      
      renderFrame.removeAttribute('id'); renderFrame.style.display = 'none';
      const nextFrame = renderFrame.cloneNode(false);
      nextFrame.removeAttribute('src'); nextFrame.id = 'eeRenderFrame'; nextFrame.style.display = '';
      renderFrame.before(nextFrame); renderFrame = nextFrame;
    }
    return familyViews.get(name)?.context.data || null;
  }
  let familyResourceNames = [];
  function restoreFamilyView(next) {
    const view = familyViews.get(next.name);
    if (!view || view.context.projectId !== next.projectId || view.context.pack !== next.pack ||
        view.context.data !== next.data) return false;
    cancelPanelWork(); clearTimeout(renderTimer); clearTimeout(sourceTimer); clearTimeout(resourceTimer);
    ++renderTicket; ++resourceTicket;
    renderFrame.remove();
    renderFrame = view.frame; renderFrame.id = 'eeRenderFrame'; renderFrame.style.display = '';
    
    ({context, model, baseXml, baseRevision, editorData, skinInfo, selected, geometry,
      currentState, inspectorTab, zoom, inlineZoom, locked, hidden, draftKey, activeFrameSession,
      rendererAllStates, renderedDocument, previewDocument, geometrySequence, dimensions,
      animationBase, collapsed, openedXml} = view);
    // 缓存窗口重新变成活动窗口，后续修改只作用于当前文档。
    familyViews.delete(next.name);
    activeViewEpoch = view.epoch;
    familyResourceNames = view.resourceNames;
    editorOpened = true; panelsReady = true;
    $('eeOnlyState').checked = view.onlyState; $('eeLayerSearch').value = view.layerSearch;
    for (const [id, panel] of Object.entries(view.panels)) {
      $(id).replaceChildren(panel.fragment); $(id).scrollTop = panel.scroll;
    }
    $('eeHomeSkinName').textContent = context.name; $('eeHomeSkinName').title = context.name;
    $('eeHomeSkinSource').textContent = `当前包 ${context.pack} · 皮肤来源 ${skinInfo.pack === '0' ? '公共皮肤' : '马甲包 ' + (skinInfo.pack || context.pack)}`;
    $('eeHomeSkinSource').title = $('eeHomeSkinSource').textContent;
    $('eeSelectionTitle').textContent = view.selectionTitle;
    $('eeFileName').textContent = `${skinInfo.path} · ${context.projectName}`;
    $('eeWarnings').textContent = view.warnings; $('eeWarnings').hidden = !view.warnings;
    $('eeConflict').hidden = !view.conflict;
    $('eeConflict').querySelector('span').textContent = view.conflictText;
    dialog.classList.toggle('ee-readonly', !skinInfo.canEdit);
    $('eeInspector').inert = !skinInfo.canEdit;
    setMode();
    renderStates(); syncSourceEditor(); codeEditor?.clearHistory();
    renderFileTabs(); updateDirty(); setPanelsBusy(false);
    $('eeUndo').disabled = model.cursor <= 0;
    $('eeRedo').disabled = model.cursor >= model.history.length - 1;
    dialog.querySelectorAll('[data-ee-inspector]').forEach(button =>
      button.classList.toggle('is-active', button.dataset.eeInspector === inspectorTab));
    artboard.style.visibility = ''; fitArtboard(); drawSelection();
    viewport.scrollLeft = view.scroll[0]; viewport.scrollTop = view.scroll[1];
    setStatus('已恢复已加载皮肤');
    if (docked) $('status').textContent = '已恢复已加载皮肤';
    window.publishViewerResources(editorData, familyResourceNames);
    window.dispatchEvent(new CustomEvent('exml-preview-visible', {detail: {...context}}));
    return true;
  }
  function setSkinFamily(family) {
    const ownedNames = family.ownedNames || new Set();
    if (!family.ownedNames && window.WorkSession?.employee()) {
      for (const resource of family.preview?.resources || []) {
        if (resource.canEdit !== true || resource.excludedFromWork || resource.missing || resource.type === 'font') continue;
        for (const match of window.ResourceReferences.find(family.preview, resource))
          ownedNames.add(match.skinName);
      }
    }
    skinFamily = {root: family.root, ownedNames,
      skins: family.skins.map(skin => ({name: skin.name, path: skin.path}))};
    const select = $('eeHomeSkinSelect');
    select.replaceChildren();
    const employee = docked && window.WorkSession?.employee();
    select.hidden = !employee;
    $('eeHomeSkinName').hidden = !!employee;
    if (!employee) return;
    const files = skinFamily.skins.filter(file =>
      file.name === family.root || ownedNames.has(file.name)).sort((a, b) =>
      Number(b.name === family.root) - Number(a.name === family.root) ||
      a.name.localeCompare(b.name));
    for (const file of files) {
      const option = document.createElement('option');
      option.value = file.name;
      option.textContent = (file.name === family.root ? '主皮肤 · ' : '子皮肤 · ') + file.name;
      select.append(option);
    }
    select.value = window.SkinViewerContext().name;
    select.disabled = false;
  }
  $('eeHomeSkinSelect').onchange = async () => {
    const select = $('eeHomeSkinSelect'), previous = context?.name;
    const family = skinFamily, name = select.value;
    if (opening || saving || !family || !family.skins.some(skin => skin.name === name)) {
      select.value = previous || ''; return;
    }
    select.disabled = true;
    try { await openSkin(name, {skinFamily: family}); }
    catch (error) { report(error); }
    finally {
      select.value = context?.name || previous || '';
      select.disabled = false;
    }
  };
  async function loadViewer() {
    if (!docked) return;
    const next = {...window.SkinViewerContext()}, ticket = ++viewerTicket;
    if (!next.name || !next.data) { resetViewer(); return; }
    if (restoreFamilyView(next)) return;
    const sameDocument = context?.projectId === next.projectId && context?.pack === next.pack &&
      context?.name === next.name;
    if (editorOpened && sameDocument && (saving || isDirty())) {
      schedulePreview(0);
      return;
    }
    setOpening(true);
    try {
      const root = next.data.skins.at(-1);
      const result = root?.revision && typeof root.canEdit === 'boolean'
        ? {...root, projectId: next.projectId}
        : await editorApi('/api/exml', undefined, next);
      const latest = window.SkinViewerContext();
      if (ticket !== viewerTicket || latest.projectId !== next.projectId ||
          latest.pack !== next.pack || latest.name !== next.name) return;
      installDocument(next, result, new ExmlDocument(result.xml));
    } catch (error) {
      if (ticket === viewerTicket) {
        resetViewer();
        report(error);
        throw error;
      }
    } finally { if (ticket === viewerTicket) setOpening(false); }
  }
  function beforeSkinChange() {
    if (!docked || !editorOpened) return true;
    if (saving) { setStatus('正在保存，请稍候'); return false; }
    if (hasNewEdits() && !window.confirm('当前皮肤有未保存的修改。切换后保留本机草稿，仍要切换吗？')) return false;
    if (isDirty()) saveLocalDraft();
    return true;
  }
  function resetViewer({keepLayout = true, loading = false} = {}) {
    if (!docked) return;
    ++viewerTicket;
    clearTimeout(renderTimer); clearTimeout(sourceTimer);
    ++renderTicket; activeFrameSession = '';
    stopAnimation(); cancelDrag();
    editorOpened = false; model = null; context = null; skinInfo = null;
    currentState = ''; $('eeOnlyState').checked = false; renderStates();
    setOpening(false);
    clearTimeout(resourceTimer);
    ++resourceTicket;
    dialog.toggleAttribute('open', keepLayout);
    document.body.classList.toggle('home-exml-active', keepLayout);
    loadPreviewFrame('about:blank');
    panelsReady = false;
    setPanelsBusy(true);
    geometry.clear();
    selected.clear();
    clearSelectionGraphics();
    $('eeSelectionTitle').textContent = '尚未选择图层';
    $('eeHomeSkinName').textContent = loading ? '正在载入皮肤…' : '尚未选择皮肤';
    $('eeHomeSkinSource').textContent = '';
    $('eeHomeSkinSelect').disabled = true;
    $('eeLayers').replaceChildren();
    $('eeInspector').replaceChildren();
    $('eeHistory').replaceChildren();
    $('eeConflict').hidden = true;
    $('eeWarnings').hidden = true;
    $('eeFiles').replaceChildren();
    $('eeContextMenu').hidden = true;
    setStatus('等待载入皮肤');
    renderOperationLogs();
  }
  function fileScope() { return context.projectId + ':' + context.pack; }
  function rememberOpenFile() {
    const files = openedFiles.get(fileScope()) || [];
    if (!files.some(file => file.name === context.name)) files.push({name: context.name, path: skinInfo.path});
    openedFiles.set(fileScope(), files);
  }
  function renderFileTabs() {
    const target = $('eeFileTabs');
    target.replaceChildren();
    if (!context) return;
    for (const file of openedFiles.get(fileScope()) || []) {
      const button = document.createElement('button'), label = document.createElement('span');
      const active = file.name === context.name;
      button.className = 'ee-file-tab' + (active ? ' is-active' : '');
      button.dataset.name = file.name;
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', String(active));
      button.title = file.path;
      label.textContent = file.name + '.exml' + (active && isDirty() ? ' *' : '');
      button.append(icon('file-code'), label);
      button.onclick = () => switchSkin(file.name);
      target.append(button);
    }
    refreshIcons();
  }
  function renderFiles() {
    if (docked) { $('eeFiles').replaceChildren(); return; }
    if (!context) return;
    const target = $('eeFiles'), query = $('eeFileSearch').value.trim().toLowerCase();
    const current = window.SkinViewerContext();
    const sameScope = current.projectId === context.projectId && current.pack === context.pack;
    const assigned = window.WorkSession?.assignedSkinNames(context.projectId, context.pack);
    const files = (sameScope ? current.skins || [] : []).filter(file =>
      (!assigned || assigned.has(file.name)) && `${file.name} ${file.path}`.toLowerCase().includes(query))
      .sort((a,b) => (a.path || a.name).localeCompare(b.path || b.name, 'zh-CN'));
    target.replaceChildren();
    $('eeFileCount').textContent = String(files.length);
    const folders = new Map([['', target]]);
    function folder(path) {
      if (folders.has(path)) return folders.get(path);
      const parts = path.split('/'), name = parts.pop(), parent = folder(parts.join('/'));
      const details = document.createElement('details'), summary = document.createElement('summary'), children = document.createElement('div');
      details.className = 'ee-file-folder';
      details.open = true;
      summary.append(icon('folder'), document.createTextNode(name));
      details.append(summary, children); parent.append(details); folders.set(path, children);
      return children;
    }
    for (const file of files) {
      const path = (file.path || file.name).replace(/\\/g, '/').split('/'); path.pop();
      const button = document.createElement('button'), label = document.createElement('span');
      button.className = 'ee-skin-file' + (file.name === context.name ? ' is-active' : '');
      button.dataset.name = file.name;
      button.setAttribute('role', 'treeitem');
      button.setAttribute('aria-selected', String(file.name === context.name));
      button.title = file.path || file.name;
      button.disabled = file.canEdit === false && window.WorkSession?.user?.role !== 'admin';
      label.textContent = file.name + '.exml';
      button.append(icon('file-code'), label);
      button.onclick = () => switchSkin(file.name);
      folder(path.join('/')).append(button);
    }
    if (!files.length) {
      const empty = document.createElement('div'); empty.className = 'ee-files-empty'; empty.textContent = '没有匹配的皮肤'; target.append(empty);
    }
    revealInPanel(target, target.querySelector('.ee-skin-file.is-active'));
    refreshIcons();
  }
  async function switchSkin(name) {
    if (opening || saving || !context || name === context.name) return false;
    if (hasNewEdits() && !window.confirm('当前皮肤有未保存的修改。切换后会保留在本机草稿中，仍要切换吗？')) return false;
    saveLocalDraft();
    cancelDrag();
    clearTimeout(renderTimer);
    ++renderTicket;
    const previous = context, nextContext = {...context, name};
    setOpening(true);
    setStatus('正在载入 ' + name + '…');
    try {
      const result = await editorApi('/api/exml', undefined, nextContext);
      if (!result.canEdit && window.WorkSession?.user?.role !== 'admin') throw Error('当前账号没有此皮肤的编辑权限');
      const nextModel = new ExmlDocument(result.xml);
      await openSkin(name);
      const latest = window.SkinViewerContext();
      if (latest.projectId !== nextContext.projectId || latest.pack !== nextContext.pack || latest.name !== name) throw new DOMException('项目或皮肤已切换', 'AbortError');
      installDocument({...latest}, result, nextModel);
      return true;
    } catch (error) {
      const latest = window.SkinViewerContext();
      if (latest.projectId === previous.projectId && latest.pack === previous.pack && latest.name !== previous.name) {
        try { await openSkin(previous.name); } catch (_) {}
      }
      setStatus('皮肤切换失败：' + error.message, true);
      schedulePreview();
      return false;
    } finally { setOpening(false); }
  }
  function requestClose(restoreInline = true) {
    if (saving || opening) { setStatus('正在载入或保存，请稍候'); return false; }
    if (inline && !docked && restoreInline) {
      for (const child of document.querySelectorAll('.ee-small-dialog[open]')) child.close();
      cancelDrag();
      dialog.close();
      mountInline();
      dialog.setAttribute('open', '');
      document.body.classList.add('home-exml-active');
      $('eeContextMenu').hidden = true;
      fitArtboard();
      activeFrameSession = '';
      artboard.style.visibility = 'hidden';
      setStatus('正在更新预览…');
      schedulePreview(0);
      return true;
    }
    if (hasNewEdits() && !window.confirm('当前 EXML 有未保存的修改。关闭后可从本机暂存草稿恢复，仍要关闭吗？')) return false;
    if (isDirty()) saveLocalDraft();
    for (const child of document.querySelectorAll('.ee-small-dialog[open]')) child.close();
    stopAnimation();
    clearTimeout(sourceTimer);
    clearTimeout(renderTimer);
    ++renderTicket;
    cancelDrag();
    $('eeContextMenu').hidden = true;
    if (docked) resetViewer(); else dialog.close();
    editorOpened = false;
    loadPreviewFrame('about:blank');
    if (inline && !docked) {
      mountInline();
      resetViewer();
    }
    return true;
  }
  function syncSourceEditor() {
    if (!codeEditor || sourceModel === model && sourceMatchesModel()) return;
    syncSource = true;
    codeEditor.setValue(model.xml.replace(/\r\n?/g, '\n'));
    sourceModel = model;
    syncSource = false;
    $('eeSourceError').hidden = true;
  }
  function syncAfterEdit(options = {}) {
    const geometryOnly = syncGeometryPreview();
    syncSourceEditor();
    if (geometryOnly) {
      renderInspector();
      renderHistory();
    } else renderAll();
    saveLocalDraft();
    updateDirty();
    drawSelection();
    $('eeConflict').hidden = true;
    if (options.source) setStatus('源码解析成功，实时预览已更新');
    if (!geometryOnly) schedulePreview();
    if (center.dataset.mode === 'animation') renderAnimationPanel();
  }
  function renderAll() {
    if (!model) return;
    if (!panelsReady) { updateDirty(); return; }
    renderLayers();
    renderInspector();
    renderHistory();
    renderStates();
    updateDirty();
    $('eeGridLayer').style.display = grid && center.dataset.mode !== 'preview' ? 'block' : 'none';
  }
  function isDisplay(node) {
    return !!node && (node.namespaceURI === 'http://ns.egret.com/eui' && displayTags.has(node.localName) ||
      node.namespaceURI && node.namespaceURI !== 'http://ns.egret.com/eui' && node.namespaceURI !== 'http://ns.egret.com/wing' && node.namespaceURI !== 'egret.tween.*' &&
      /^[A-Z_]/.test(node.localName));
  }
  function typeOfNode(node){
    if(!context?.creator)return node?.localName||'组件';
    return node?.localName==='Skin'?'Node':node?.localName==='Image'?'Sprite':node?.localName==='Group'?'Node':node?.localName||'Node';
  }
  function layerTitle(node) {
    const id = node.getAttribute('id');
    return `${typeOfNode(node)}${id ? ' · ' + id : ''}`;
  }
  function matchingBranch(node, query) {
    return !query || layerTitle(node).toLowerCase().includes(query) ||
      [...node.children].some(child => matchingBranch(child, query));
  }
  let layerSelectionModel = null, layerAnchorToken = null, layerDrag = null;
  let layerClickToken = null, layerClickTime = 0;
  function layerDisplayParent(node) {
    for (let parent = node?.parentElement; parent; parent = parent.parentElement)
      if (isDisplay(parent)) return parent;
    return null;
  }
  function layerContainer(node) {
    return !!node && node.localName !== 'Scroller' &&
      (['Skin','Group','HGroup','VGroup','Component','ItemRenderer','Panel','TitleWindow'].includes(node.localName) ||
        isDisplay(node) && (node.namespaceURI !== 'http://ns.egret.com/eui' || model.displayChildren(node).length > 0));
  }
  function visibleLayerItems() {
    if (layerSelectionModel !== model) {
      layerSelectionModel = model; layerAnchorToken = null; layerDrag = null;
      layerClickToken = null; layerClickTime = 0;
    }
    const query = $('eeLayerSearch').value.trim().toLowerCase(), items = [];
    function visit(node, depth) {
      if (!matchingBranch(node, query)) return;
      const key = model.key(node), token = selectionToken(key), blocked = isLocked(key);
      if (query && blocked && !layerTitle(node).toLowerCase().includes(query)) return;
      // Wing opens the full matching path so a hit cannot remain inside a folded branch.
      if (query && !blocked && [...node.children].some(child => matchingBranch(child, query))) collapsed.delete(token);
      items.push({node, key, token, depth, blocked});
      if (!collapsed.has(token)) for (const child of node.children) visit(child, depth + 1);
    }
    if (model) visit(model.root, 0);
    return items;
  }
  function clearLayerDrop() {
    for (const row of $('eeLayers').querySelectorAll('.is-drag-target')) {
      row.classList.remove('is-drag-target'); delete row.dataset.dropPosition;
    }
  }
  function layerDropPlan(keys, targetKey, position) {
    if (!model || !['before','inside','after'].includes(position)) return null;
    const target = model.node(targetKey), nodes = model.topNodes(keys);
    if (!target || !isDisplay(target) || isLocked(targetKey) || !nodes.length ||
        nodes.some(node => node === model.root || !isDisplay(node) || isLocked(model.key(node)) ||
          layerDisplayParent(node)?.localName === 'Scroller' || node === target || node.contains(target))) return null;
    if (position === 'inside' && !layerContainer(target)) return null;
    if (position !== 'inside' && (target === model.root || layerDisplayParent(target)?.localName === 'Scroller')) return null;
    let parent = position === 'inside' ? target : target.parentElement;
    if (position === 'inside') {
      const content = [...target.children].find(child =>
        child.namespaceURI === target.namespaceURI && child.localName === 'elementsContent');
      if (content) parent = [...content.children].find(child => child.localName === 'Array') || content;
    }
    if (!parent || nodes.some(node => node === parent || node.contains(parent))) return null;
    let before = position === 'inside' ? null : position === 'before' ? target : target.nextElementSibling;
    while (before && nodes.includes(before)) before = before.nextElementSibling;
    return {nodes, parent, before, displayParent: position === 'inside' ? target : layerDisplayParent(target)};
  }
  function renderLayers() {
    const container = $('eeLayers');
    if (!model || !panelsReady && !panelsQueued) return;
    const scrollTop = container.scrollTop, scrollLeft = container.scrollLeft;
    container.replaceChildren();
    for (const {node, key, token, depth, blocked} of visibleLayerItems()) {
      const row = document.createElement('div');
      row.className = 'ee-layer' + (selected.has(key) ? ' is-selected' : '') +
        (blocked ? ' is-locked' : '');
      row.dataset.key = key;
      row.setAttribute('role', 'treeitem');
      row.setAttribute('aria-selected', String(selected.has(key)));
      row.style.paddingLeft = `${5 + depth * 13}px`;
      if (node.children.length) {
        const disclosure = document.createElement('button');
        disclosure.className = 'ee-icon';
        disclosure.title = '展开或折叠';
        disclosure.setAttribute('aria-label', disclosure.title);
        disclosure.append(icon(collapsed.has(token) ? 'chevron-right' : 'chevron-down'));
        row.setAttribute('aria-expanded', String(!collapsed.has(token)));
        disclosure.onclick = event => {
          event.stopPropagation();
          if (collapsed.has(token)) collapsed.delete(token); else collapsed.add(token);
          renderLayers();
        };
        row.append(disclosure);
      } else {
        const spacer = document.createElement('span');
        spacer.className = 'ee-icon'; row.append(spacer);
      }
      const eye = document.createElement('button');
      eye.className = 'ee-icon'; eye.title = hidden.has(selectionToken(key)) ? '显示图层' : '隐藏图层';
      eye.setAttribute('aria-label', eye.title); eye.append(icon(hidden.has(selectionToken(key)) ? 'eye-off' : 'eye'));
      eye.onclick = event => {
        event.stopPropagation();
        const token = selectionToken(key);
        if (hidden.has(token)) hidden.delete(token); else hidden.add(token);
        renderLayers();
        dispatchPreview({type: 'editor-visibility', key, visible: !hidden.has(token)}, location.origin);
        drawSelection();
      };
      row.append(eye);
      const lockButton = document.createElement('button');
      lockButton.className = 'ee-icon'; lockButton.title = locked.has(selectionToken(key)) ? '解锁图层' : '锁定图层';
      lockButton.setAttribute('aria-label', lockButton.title);
      lockButton.append(icon(locked.has(selectionToken(key)) ? 'lock-keyhole' : 'unlock'));
      lockButton.onclick = event => {
        event.stopPropagation();
        const token = selectionToken(key);
        if (locked.has(token)) locked.delete(token);
        else {
          locked.add(token); collapsed.add(token);
          for (const selectedKey of selected) if (isLocked(selectedKey)) selected.delete(selectedKey);
        }
        renderLayers();
        renderInspector(); drawSelection(); updatePositionLabel();
      };
      row.append(lockButton);
      const label = document.createElement('button');
      label.className = 'ee-layer-label'; label.title = layerTitle(node);
      label.setAttribute('aria-disabled', String(blocked));
      label.append(icon(isDisplay(node) ? 'square' : 'list-tree'));
      const caption = document.createElement('span');
      caption.className = 'ee-layer-type'; caption.textContent = layerTitle(node);
      label.append(caption);
      label.onclick = event => {
        const additive = event.ctrlKey || event.metaKey, now = performance.now();
        const twice = !additive && !event.shiftKey && layerClickToken === token && now - layerClickTime < 300;
        layerClickToken = token; layerClickTime = twice ? 0 : now;
        selectKey(key, additive, event.shiftKey);
        if (twice && !blocked && node.children.length) {
          if (collapsed.has(token)) collapsed.delete(token); else collapsed.add(token);
          renderLayers();
        }
      };
      row.append(label);
      row.oncontextmenu = event => {
        event.preventDefault();
        if (isLocked(key)) return;
        if (!selected.has(key)) selectKey(key, event.ctrlKey || event.metaKey);
        showContextMenu(event.clientX, event.clientY);
      };
      row.draggable = !!skinInfo?.canEdit && node !== model.root && isDisplay(node) && !blocked &&
        layerDisplayParent(node)?.localName !== 'Scroller';
      row.ondragstart = event => {
        if (!row.draggable || !event.dataTransfer) { event.preventDefault(); return; }
        if (!selected.has(key)) {
          selected.clear(); selected.add(key); layerAnchorToken = token;
          for (const item of container.children) {
            const active = item.dataset.key === key;
            item.classList.toggle('is-selected', active); item.setAttribute('aria-selected', String(active));
          }
          renderInspector(); drawSelection();
        }
        const nodes = model.topNodes([...selected]);
        if (nodes.some(item => item === model.root || !isDisplay(item) || isLocked(model.key(item)) ||
            layerDisplayParent(item)?.localName === 'Scroller')) {
          event.preventDefault(); return;
        }
        layerDrag = {model, nodes};
        event.dataTransfer.setData('application/x-exml-key', key);
        event.dataTransfer.setData('application/x-exml-keys', JSON.stringify(nodes.map(item => model.key(item))));
        event.dataTransfer.effectAllowed = 'move';
      };
      const dropPosition = event => {
        if (node === model.root) return 'inside';
        const rect = row.getBoundingClientRect(), fraction = (event.clientY - rect.top) / rect.height;
        return layerContainer(node) ? fraction < .36 ? 'before' : fraction > .64 ? 'after' : 'inside' :
          fraction < .36 ? 'before' : fraction > .64 ? 'after' : null;
      };
      row.ondragover = event => {
        clearLayerDrop();
        if (!layerDrag || layerDrag.model !== model) return;
        const position = dropPosition(event), keys = layerDrag.nodes.map(item => model.key(item));
        if (!layerDropPlan(keys, key, position)) return;
        event.preventDefault(); event.dataTransfer.dropEffect = 'move';
        row.classList.add('is-drag-target'); row.dataset.dropPosition = position;
      };
      row.ondragleave = event => {
        if (!(event.relatedTarget instanceof Node) || !row.contains(event.relatedTarget)) {
          row.classList.remove('is-drag-target'); delete row.dataset.dropPosition;
        }
      };
      row.ondrop = event => {
        event.preventDefault(); clearLayerDrop();
        if (!layerDrag || layerDrag.model !== model) return;
        const keys = layerDrag.nodes.map(item => model.key(item)), position = dropPosition(event);
        layerDrag = null; reparentLayer(keys, key, position);
      };
      row.ondragend = () => { layerDrag = null; clearLayerDrop(); };
      container.append(row);
    }
    container.scrollTop = scrollTop; container.scrollLeft = scrollLeft;
    refreshIcons();
  }
  function selectKey(key, additive = false, range = false) {
    if (!model.node(key) || isLocked(key)) return;
    if (range && !additive) {
      const items = visibleLayerItems(), keys = items.map(item => item.key);
      const anchor = layerAnchorToken ? findToken(layerAnchorToken) : [...selected].find(item => keys.includes(item));
      const start = keys.indexOf(anchor), end = keys.indexOf(key);
      selected.clear();
      if (start < 0 || end < 0) selected.add(key);
      else for (const candidate of keys.slice(Math.min(start, end), Math.max(start, end) + 1))
        if (!isLocked(candidate)) selected.add(candidate);
      if (start < 0) layerAnchorToken = selectionToken(key);
    } else if (additive && selected.has(key)) selected.delete(key);
    else if (additive) selected.add(key);
    else { selected.clear(); selected.add(key); layerAnchorToken = selectionToken(key); }
    renderLayers();
    renderInspector();
    drawSelection();
    updatePositionLabel();
  }
  function commonAttribute(node, name) {
    return ExmlGeometry.attribute(node, name, currentState);
  }
  function propertyValue(keys, name, raw = false, source = geometry) {
    const values = keys.map(key => {
      const node = model.node(key);
      if (raw) return node.getAttribute(name);
      const value = source.get(key)?.properties?.[name];
      return value !== undefined ? String(typeof value === 'number' ? Math.round(value*1e6)/1e6 : value) : commonAttribute(node, name);
    });
    return values.every(value => value === values[0]) ? (values[0] ?? '') : '';
  }
  function applicableProperty(node, name) {
    const type = node.localName, base = name.split('.')[0];
    if ([...node.attributes].some(attribute => attribute.name.split('.')[0] === base)) return true;
    const styles = {
      source: ['Image'], fillMode: ['Image'], scale9Grid: ['Image'],
      skinName: ['Component','Button','CheckBox','RadioButton','ToggleButton','TextInput','TextArea','ProgressBar','Panel','TitleWindow'],
      icon: ['Button','CheckBox','RadioButton','ToggleButton'], label: ['Button','CheckBox','RadioButton','ToggleButton'],
      text: ['Label','BitmapLabel','TextInput','TextArea'], font: ['BitmapLabel'],
      fontFamily: ['Label','TextInput','TextArea'], size: ['Label','BitmapLabel','TextInput','TextArea'],
      textColor: ['Label','TextInput','TextArea'], textAlign: ['Label','TextInput','TextArea'],
      bold: ['Label','TextInput','TextArea'], italic: ['Label','TextInput','TextArea'],
      wordWrap: ['Label','TextInput','TextArea'], lineSpacing: ['Label','TextInput','TextArea'],
      verticalAlign: ['Label','TextInput','TextArea'], stroke: ['Label'], strokeColor: ['Label','Rect'],
      fillColor: ['Rect'], fillAlpha: ['Rect'], strokeWeight: ['Rect'], strokeAlpha: ['Rect'],
      itemRendererSkinName: ['List','DataGroup','TabBar']
    };
    if (base === 'class') return node === model.root;
    if (styles[base]) return styles[base].includes(type);
    if (base === 'enabled') return !['Skin','Group','HGroup','VGroup','Image','Label','BitmapLabel','Rect'].includes(type);
    return true;
  }
  function renderInspector() {
    if (!panelsReady && !panelsQueued) return;
    const panel = $('eeInspector');
    panel.replaceChildren();
    if (!model || !selected.size) {
      $('eeSelectionTitle').textContent = '未选择组件';
      return;
    }
    const keys = [...selected], node = model.node(keys[0]), id = node?.getAttribute('id');
    for (const button of dialog.querySelectorAll('[data-ee-align]')) {
      const label = parentAlignments.find(item => item[0] === button.dataset.eeAlign)?.[1] || '对齐';
      button.title = label + (keys.length === 1 ? ' · 相对父容器' : ' · 所选组件之间');
      button.setAttribute('aria-label', button.title);
    }
    $('eeSelectionTitle').textContent = `${typeOfNode(node)}${id ? ' · ' + id : ''}${keys.length > 1 ? ' · 已选 ' + keys.length + ' 项' : ''}`;
    const available = new Set();
    keys.forEach(key => [...model.node(key).attributes].forEach(attribute => {
      if (attribute.name!=='creatorIndex' && !attribute.name.startsWith('xmlns') && !attribute.name.startsWith('viewerInspect')) available.add(attribute.name);
    }));
    if (inspectorTab === 'all' || !isDisplay(node)) {
      renderAllAttributes(panel, keys, available);
      return;
    }
    const showGroups = inspectorTab === 'common' ? groups : groups.filter(group => group.title !== '通常');
    for (const group of showGroups) {
      const details = document.createElement('details');
      details.open = group.title === '通常' || group.title === '样式' || group.title === '大小&位置';
      const summary = document.createElement('summary'); summary.textContent = group.title; details.append(summary);
      const grid = document.createElement('div'); grid.className = 'ee-props';
      if (group.title === '大小&位置') grid.classList.add('ee-geometry-props');
      const names = inspectorTab === 'common' ? group.names :
        [...new Set([...group.names, ...available].filter(name => group.names.some(base => name === base || name.startsWith(base + '.'))))];
      for (const name of names) {
        if (!isKnownProperty(name) && !available.has(name)) continue;
        if (!keys.some(key => applicableProperty(model.node(key), name))) continue;
        addProperty(grid, keys, name);
      }
      if (grid.childElementCount) { details.append(grid); panel.append(details); }
      if (group.title === '大小&位置' && keys.every(key => key !== '0' && isDisplay(model.node(key)))) {
        const order = document.createElement('details'), orderSummary = document.createElement('summary');
        order.open = true; order.className = 'ee-constraint-section';
        orderSummary.textContent = '排列'; order.append(orderSummary);
        const orderTools = document.createElement('div'); orderTools.className = 'ee-constraint-order';
        for (const [direction, label] of [
          ['front','置于顶层'],['up','上移一层'],['back','置于底层'],['down','下移一层']
        ]) {
          const button = document.createElement('button'); button.type = 'button'; button.className = 'ee-icon';
          button.dataset.eeConstraintOrder = direction; button.title = label; button.setAttribute('aria-label', label);
          button.append(constraintOrderIcon(direction)); button.onclick = () => reorder(direction);
          orderTools.append(button);
        }
        order.append(orderTools); panel.append(order);
        const details = document.createElement('details'), summary = document.createElement('summary');
        details.open = true; details.className = 'ee-constraint-section';
        summary.textContent = '快捷约束'; details.append(summary);
        const tools = document.createElement('div'); tools.className = 'ee-parent-alignment';
        for (const [kind, label] of parentAlignments) {
          const button = document.createElement('button'); button.type = 'button'; button.className = 'ee-icon';
          button.dataset.eeParentAlign = kind; button.title = label + ' · 相对父容器';
          button.setAttribute('aria-label', button.title); button.append(constraintToolIcon(kind));
          button.onclick = () => alignToParent(kind);
          tools.append(button);
        }
        details.append(tools); panel.append(details); refreshIcons();
        renderDetailedConstraints(panel, keys);
      }
    }
  }
  function constraintValues(keys, name) {
    const values = keys.map(key => commonAttribute(model.node(key), name));
    const enabled = values.map(value => value !== null && value.trim() !== '');
    return {enabled:enabled.some(Boolean), mixed:!enabled.every(value => value === enabled[0]),
      value:values.every(value => value === values[0]) ? (values[0] ?? '') : '',
      different:!values.every(value => value === values[0])};
  }
  function constraintOrderIcon(direction) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox','0 0 16 16'); svg.setAttribute('aria-hidden','true');
    const path = (d, color, fill = 'none') => {
      const element = document.createElementNS(svg.namespaceURI, 'path');
      element.setAttribute('d',d); element.setAttribute('stroke',color); element.setAttribute('fill',fill);
      element.setAttribute('stroke-width','1'); svg.append(element);
    };
    const top = direction === 'front' || direction === 'up';
    const layer = y => path(`M2 ${y}l6 -2 6 2 -6 2Z`,'#c2c2c2','#c2c2c2');
    layer(top ? 12 : 3);
    if (direction === 'front') path('M4 1H12','#c2c2c2');
    else if (direction === 'back') path('M4 15H12','#c2c2c2');
    else layer(top ? 9 : 6);
    path(top ? 'M8 8V3M5 6L8 3 11 6' : 'M8 8V13M5 10L8 13 11 10','#10c98c');
    return svg;
  }
  function constraintToolIcon(kind) {
    const paths = {
      left:['M9 4h5v7H9z','M1 1h1v13H1zM3 7h5v1H3zM5 9.868L1.98 7.49 5 5.112z'],
      hcenter:['M5 4h5v7H5z','M1 1h1v13H1zM7 1h1v2H7zM7 12h1v2H7zM13 1h1v13h-1z'],
      right:['M1 4h5v7H1z','M13 1h1v13h-1zM7 7h5v1H7zM10 9.868l3.02-2.378L10 5.112z'],
      top:['M4 9h7v5H4z','M1 1h13v1H1zM7 3h1v5H7zM9.868 5L7.49 1.98 5.112 5z'],
      vcenter:['M4 5h7v5H4z','M1 1h13v1H1zM12 7h2v1h-2zM1 7h2v1H1zM1 13h13v1H1z'],
      bottom:['M4 1h7v5H4z','M1 13h13v1H1zM7 7h1v5H7zM5.132 10l2.378 3.02L9.888 10z'],
      'stretch-x':['M1 9h13v5H1z','M1 1h1v7H1zM13 1h1v7h-1zM11 2v5H4V2h7zm-1 4V3H5v3h5z'],
      'stretch-y':['M1 1h5v13H1z','M7 1h7v1H7zM7 13h7v1H7zM13 11H8V4h5v7zm-4-1h3V5H9v5z'],
      fill:['M1 7h7v7H1z','M9 7h5v1H9zM9 13h5v1H9zM13 12h-3V9h3v3zm-2-1h1v-1h-1v1zM1 1h1v5H1zM7 1h1v5H7zM6 2v3H3V2h3zM5 4V3H4v1h1z']
    };
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox','0 0 15 15'); svg.setAttribute('aria-hidden','true');
    paths[kind].forEach((d, index) => {
      const element = document.createElementNS(svg.namespaceURI, 'path');
      element.setAttribute('d',d); element.setAttribute('fill',index ? '#4f89ff' : '#c2c2c2');
      element.setAttribute('stroke','none'); svg.append(element);
    });
    return svg;
  }
  function constraintUnavailable(keys) {
    if (!skinInfo?.canEdit) return '当前账号没有此皮肤的编辑权限';
    if (keys.some(isLocked)) return '请先解锁组件';
    if (keys.some(key => !geometry.has(key))) return '请等待组件预览完成';
    if (keys.some(key => geometry.get(key).autoLayout || geometry.get(key).parentScroller ||
        model.node(key).parentElement?.localName === 'Scroller'))
      return '此组件由父容器自动布局控制';
    return '';
  }
  function renderDetailedConstraints(panel, keys) {
    const details = document.createElement('details'), summary = document.createElement('summary');
    details.open = true; details.className = 'ee-constraint-section ee-detailed-constraints';
    summary.textContent = '详细约束'; details.append(summary);
    const container = document.createElement('div'); container.className = 'ee-constraints';
    const diagram = document.createElement('div'); diagram.className = 'ee-constraint-diagram';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 150 150'); svg.setAttribute('aria-hidden', 'true');
    const shape = (tag, attributes) => {
      const element = document.createElementNS(svg.namespaceURI, tag);
      for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
      svg.append(element);
      return element;
    };
    shape('rect', {x:0,y:0,width:150,height:150,class:'ee-constraint-parent'});
    for (const [name, x, y] of [
      ['left',14,null],['horizontalCenter',75,null],['right',136,null],
      ['top',null,14],['verticalCenter',null,75],['bottom',null,136]
    ]) shape('line', {x1:x ?? 0,y1:y ?? 0,x2:x ?? 150,y2:y ?? 150,'data-ee-constraint-guide':name});
    shape('rect', {class:'ee-constraint-item-back'});
    shape('rect', {class:'ee-constraint-item'});
    diagram.append(svg);
    for (const [name, label] of detailedConstraints) {
      const field = document.createElement('div'); field.className = 'ee-constraint-field'; field.dataset.constraint = name;
      const caption = document.createElement('label');
      const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.dataset.eeConstraint = name;
      checkbox.setAttribute('aria-label', label + '约束');
      checkbox.onchange = () => setDetailedConstraint(keys, name, checkbox.checked);
      const title = document.createElement('span'); title.textContent = label;
      caption.append(checkbox, title);
      const input = document.createElement('input'); input.type = 'text'; input.autocomplete = 'off';
      input.inputMode = 'decimal'; input.spellcheck = false; input.dataset.eeConstraintValue = name;
      input.setAttribute('aria-label', label + '偏移');
      input.onkeydown = event => {
        if (event.key === 'Enter') { event.preventDefault(); input.blur(); }
        if (event.key === 'Escape') { event.preventDefault(); renderInspector(); }
      };
      input.onchange = () => editConstraintOffset(keys, name, input.value);
      addConstraintRegulator(input, keys, name);
      field.append(caption, input); diagram.append(field);
    }
    container.append(diagram); details.append(container); panel.append(details);
    refreshDetailedConstraints(keys);
  }
  function refreshDetailedConstraints(keys = [...selected]) {
    const section = $('eeInspector').querySelector('.ee-detailed-constraints');
    if (!section) return;
    const unavailable = constraintUnavailable(keys), states = {};
    for (const button of $('eeInspector').querySelectorAll('[data-ee-constraint-order]'))
      button.disabled = !skinInfo?.canEdit || keys.some(isLocked);
    for (const [name, label] of detailedConstraints) {
      const value = constraintValues(keys, name); states[name] = value;
      const checkbox = section.querySelector(`[data-ee-constraint="${name}"]`);
      const input = section.querySelector(`[data-ee-constraint-value="${name}"]`);
      checkbox.checked = value.enabled && !value.mixed; checkbox.indeterminate = value.mixed;
      checkbox.disabled = !!unavailable;
      checkbox.title = unavailable || label + ' · 勾选保持当前位置，取消保留位置和尺寸';
      checkbox.closest('label').title = checkbox.title;
      const field = checkbox.closest('.ee-constraint-field');
      field.classList.toggle('is-active', value.enabled);
      field.classList.toggle('is-mixed', value.mixed);
      field.classList.toggle('is-override', !!currentState && keys.some(key => model.node(key).hasAttribute(name + '.' + currentState)));
      input.disabled = !!unavailable || !value.enabled;
      if (document.activeElement !== input && !input.classList.contains('is-regulating')) input.value = value.value;
      input.placeholder = value.different ? '混合值' : '';
      input.title = unavailable || label + ' · 拖动调节，单击输入；支持数字、算式、百分比和绑定' +
        (currentState ? ' · ' + currentState : '');
      const line = section.querySelector(`[data-ee-constraint-guide="${name}"]`);
      line.classList.toggle('is-active', value.enabled); line.classList.toggle('is-mixed', value.mixed);
    }
    // Wing's diagram reflects the independent edges; paired edges stretch the example.
    const axis = (start, center, end) => states[start].enabled && states[end].enabled ? [15,120] :
      [states[center].enabled ? 45 : states[end].enabled ? 75 : 15,60];
    const [x, width] = axis('left', 'horizontalCenter', 'right');
    const [y, height] = axis('top', 'verticalCenter', 'bottom');
    for (const [selector, attributes] of [
      ['.ee-constraint-item-back', {x,y,width,height}],
      ['.ee-constraint-item', {x:x+2,y:y+17,width:width-4,height:height-19}]
    ]) for (const [name, value] of Object.entries(attributes)) section.querySelector(selector).setAttribute(name, value);
  }
  function setDetailedConstraint(keys, name, enabled) {
    if (!model || opening || !skinInfo?.canEdit) return;
    if (!alignmentAllowed(keys)) { refreshDetailedConstraints(keys); return; }
    const changed = mutate(() => model.commit((enabled ? '启用' : '取消') + ' ' + name + ' 约束', () => {
      for (const key of keys) model.attributes([key],
        ExmlGeometry.constraint(model.node(key), geometry.get(key), name, enabled, currentState), currentState);
    }));
    refreshDetailedConstraints(keys);
    if (changed) setStatus(enabled ? '已按组件当前位置设置约束' : '已取消约束并保留组件位置和尺寸');
  }
  function editConstraintOffset(keys, name, next) {
    next = next.trim();
    if (next === constraintValues(keys, name).value) return;
    try { next = constraintOffsetValue(next); }
    catch (_) {
      setStatus('约束偏移需为数字、有效算式、百分比或绑定表达式', true, true);
      renderInspector();
      return;
    }
    if (next === constraintValues(keys, name).value) return;
    if (!model || opening || !skinInfo?.canEdit) return;
    if (!alignmentAllowed(keys)) { refreshDetailedConstraints(keys); return; }
    const changed = mutate(() => model.commit('修改 ' + name + ' 约束偏移', () => {
      for (const key of keys) {
        const node = model.node(key);
        const values = commonAttribute(node, name) === null ?
          ExmlGeometry.constraint(node, geometry.get(key), name, true, currentState) : {};
        model.attributes([key], {...values,[name]:next}, currentState);
      }
    }));
    if (changed) setStatus('已更新约束偏移');
  }
  function constraintOffsetValue(text) {
    if (/^\{[\s\S]+\}$/.test(text)) return text;
    const percent = text.endsWith('%');
    const expression = (percent ? text.slice(0,-1) : text).replace(/\s+/g, '');
    if (!expression || expression.length > 256 || /[^0-9.+*/()-]/.test(expression)) throw Error('无效算式');
    const tokens = expression.match(/\d+\.?\d*|\.\d+|[()+*/-]/g) || [];
    if (tokens.join('') !== expression) throw Error('无效算式');
    let index = 0, depth = 0;
    const factor = () => {
      if (++depth > 32) throw Error('算式过长');
      const token = tokens[index++];
      let value;
      if (token === '+' || token === '-') value = (token === '-' ? -1 : 1) * factor();
      else if (token === '(') {
        value = sum();
        if (tokens[index++] !== ')') throw Error('括号不匹配');
      } else if (token && /^(?:\d+\.?\d*|\.\d+)$/.test(token)) value = Number(token);
      else throw Error('无效算式');
      --depth;
      return value;
    };
    const product = () => {
      let value = factor();
      while (tokens[index] === '*' || tokens[index] === '/') {
        const operation = tokens[index++], right = factor();
        if (operation === '/' && right === 0) throw Error('不能除以零');
        value = operation === '*' ? value * right : value / right;
      }
      return value;
    };
    const sum = () => {
      let value = product();
      while (tokens[index] === '+' || tokens[index] === '-') {
        const operation = tokens[index++], right = product();
        value = operation === '+' ? value + right : value - right;
      }
      return value;
    };
    const value = Math.round(sum() * 1e6) / 1e6;
    if (index !== tokens.length || !Number.isFinite(value)) throw Error('无效算式');
    return String(value) + (percent ? '%' : '');
  }
  function addConstraintRegulator(input, keys, name) {
    addNumberRegulator(input, keys, name, {
      allowed:() => !constraintUnavailable(keys),
      preview:value => keys.map(key => ({key,values:{[name]:value}})),
      commit:value => editConstraintOffset(keys, name, value)
    });
  }
  function addNumberRegulator(input, keys, name, options) {
    let regulation = null;
    const numeric = () => /^[+-]?(?:\d+\.?\d*|\.\d+)%?$/.test(input.value.trim()) &&
      Number.isFinite(parseFloat(input.value));
    const reset = session => {
      if (activeFrameSession === session.frame)
        dispatchPreview({type:'editor-transform-reset',baseSequence:geometrySequence}, location.origin);
    };
    const valid = session => editorOpened && model === session.model && model.xml === session.xml &&
      currentState === session.state && activeFrameSession === session.frame && input.isConnected;
    const finish = (commit, event) => {
      if (!regulation) return;
      const session = regulation; regulation = null;
      const changed = session.value !== parseFloat(session.initial);
      const finalValue = String(session.value) + (session.percent ? '%' : '');
      window.removeEventListener('keydown', escape, true);
      input.classList.remove('is-regulating');
      if (input.hasPointerCapture(session.pointer)) input.releasePointerCapture(session.pointer);
      reset(session);
      if (!valid(session)) return;
      if (commit && changed) options.commit(finalValue,session.geometry);
      else {
        input.value = session.initial;
        if (commit && event) {
          const rect = input.getBoundingClientRect();
          if (event.clientX >= rect.left && event.clientX <= rect.right &&
              event.clientY >= rect.top && event.clientY <= rect.bottom) input.focus();
        }
      }
    };
    const escape = event => {
      if (event.key !== 'Escape') return;
      event.preventDefault(); event.stopImmediatePropagation(); finish(false);
    };
    input.onpointerdown = event => {
      if (event.button !== 0 || event.pointerType === 'touch' || document.activeElement === input ||
          input.disabled || !numeric() || !options.allowed()) return;
      event.preventDefault(); event.stopPropagation();
      regulation = {model,xml:model.xml,state:currentState,frame:activeFrameSession,
        pointer:event.pointerId,x:event.clientX,value:parseFloat(input.value),initial:input.value,
        percent:input.value.trim().endsWith('%'),geometry:new Map(geometry)};
      input.setPointerCapture(event.pointerId); input.classList.add('is-regulating');
      window.addEventListener('keydown', escape, true);
    };
    input.onpointermove = event => {
      input.style.cursor = document.activeElement !== input && numeric() ? 'ew-resize' : 'text';
      if (!regulation) return;
      if (!valid(regulation)) { finish(false); return; }
      event.preventDefault();
      const delta = Math.floor(event.clientX - regulation.x);
      regulation.x = event.clientX;
      if (!delta) return;
      const precision = 10 ** (options.decimal ?? 6);
      let value = Math.round((regulation.value + delta * (options.step ?? 1)) * precision) / precision;
      if (options.min !== undefined) value = Math.max(options.min,value);
      if (options.max !== undefined) value = Math.min(options.max,value);
      regulation.value = value;
      input.value = String(regulation.value) + (regulation.percent ? '%' : '');
      try {
        dispatchPreview({type:'editor-transform',reset:true,baseSequence:geometrySequence,
          changes:options.preview(input.value,regulation.geometry)}, location.origin);
      } catch (error) { setStatus(error.message,true,true); finish(false); }
    };
    input.onpointerup = event => finish(true, event);
    input.onpointercancel = () => finish(false);
    input.onlostpointercapture = () => finish(false);
  }
  function isKnownProperty(name) {
    const base = name.split('.')[0];
    return groups.some(group => group.names.includes(base)) ||
      ['name', 'percentWidth', 'percentHeight', 'minWidth', 'minHeight', 'maxWidth', 'maxHeight',
        'source', 'icon', 'skinName', 'itemRendererSkinName', 'font', 'fontFamily', 'fontSize',
        'size', 'text', 'label', 'prompt', 'textColor', 'color', 'stroke', 'strokeColor',
        'alpha', 'visible', 'enabled', 'touchEnabled', 'selected', 'selectedIndex', 'currentState',
        'scale9Grid', 'fillMode', 'horizontalAlign', 'verticalAlign', 'textAlign', 'lineSpacing',
        'bold', 'italic', 'underline', 'wordWrap', 'maxChars', 'restrict', 'rotation',
        'anchorOffsetX', 'anchorOffsetY', 'includeIn', 'excludeFrom', 'style', 'fontWeight',
        'layoutDirection', 'gap', 'padding', 'horizontalGap', 'verticalGap', 'percent',
        'verticalScrollPolicy', 'horizontalScrollPolicy', 'scrollEnabled', 'itemRendererSkinName'].includes(base);
  }
  function addProperty(container, keys, name) {
    const value = propertyValue(keys, name);
    const override = !!currentState && !name.includes('.') && keys.some(key => model.node(key).hasAttribute(name + '.' + currentState));
    const row = document.createElement('div');
    row.className = 'ee-property' + (override ? ' is-override' : '');
    row.dataset.name = name;
    const label = document.createElement('span');
    label.textContent = propertyLabels[name] || name; label.title = override ? name + ' · 当前状态覆盖值' : name;
    row.append(label);
    let input;
    const values = typeValues[name];
    if (values) {
      input = document.createElement('select');
       const blank = document.createElement('option'); blank.value = ''; blank.textContent = '默认'; input.append(blank);
      values.forEach(option => { const item = document.createElement('option'); item.value = option; item.textContent = option; input.append(item); });
       if (value && !values.includes(value)) { const custom = new Option(value, value); input.append(custom); }
       input.value = value;
    } else {
      input = document.createElement('input');
      input.value = value;
      if (['bold','italic','wordWrap'].includes(name)) { input.type = 'checkbox'; input.checked = value === 'true'; }
      else if (numericProperty(name)) { input.type = 'text'; input.inputMode = 'decimal'; }
      input.title = name + (currentState ? ' · ' + currentState : '');
      if (value && /^-?(?:\d+\.?\d*|\.\d+)%?$/.test(value)) {
        input.inputMode = 'decimal';
      }
      if (name === 'source' || name === 'icon' || name === 'font' || name === 'skinName' || name === 'itemRendererSkinName')
        input.autocomplete = 'off';
    }
    input.dataset.property = name;
    input.setAttribute('aria-label', propertyLabels[name] || name);
    input.onkeydown = event => {
      if (event.key === 'Enter') { event.preventDefault(); input.blur(); }
      if (event.key === 'Escape') {
        event.preventDefault();event.stopPropagation();
        // Removing a focused edited input may fire change before it disappears.
        input.onchange=null;
        input.value=propertyValue(keys,name);
        if (input.type==='checkbox')input.checked=input.value==='true';
        input.blur();renderInspector();
      }
    };
    input.onchange = () => editProperty(keys, name, input.type === 'checkbox' ? String(input.checked) : input.value);
    if (numericProperty(name)) addNumberRegulator(input,keys,name,{
      ...numberRegulatorOptions(name),
      allowed:() => skinInfo?.canEdit && !keys.some(isLocked) &&
        keys.every(key => geometry.has(key)) && !(['x','y'].includes(name) &&
          keys.some(key => geometry.get(key).autoLayout || geometry.get(key).parentScroller)),
      preview:(value,base) => keys.map(key => ({key,values:propertyChanges(key,name,value,base)})),
      commit:(value,base) => editProperty(keys,name,value,base)
    });
    row.append(input);
    const kind = colorProperties.has(name) ? 'color' : name === 'fontFamily' ? 'font' :
      name === 'scale9Grid' ? 'slice' : ['source','icon','font','skinName','itemRendererSkinName'].includes(name) ? 'resource' :
      ['text','label'].includes(name) ? 'text' : '';
    if (kind) {
      row.dataset.editor = kind;
      const action = document.createElement('button'); action.type = 'button';
      action.className = 'ee-property-action' + (kind === 'color' ? ' ee-color-swatch' : '');
      action.title = kind === 'color' ? '选择' + (propertyLabels[name] || name) : kind === 'slice' ? '编辑图片九宫格' :
        kind === 'font' ? '选择字体' : kind === 'text' ? '编辑多行文本' : '选择' + (propertyLabels[name] || name);
      action.setAttribute('aria-label', action.title); action.dataset.propertyDialog = name;
      if (kind !== 'color') action.append(icon(kind === 'slice' ? 'grid-3x3' : kind === 'font' ? 'type' : kind === 'text' ? 'text-cursor-input' : 'folder-open'));
      action.onclick = () => openPropertyDialog(keys, name, kind);
      input.ondblclick = action.onclick;
      if (kind === 'slice') { input.readOnly = true; input.onclick = action.onclick; }
      row.append(action);
    }
    if (currentState && override) {
      const reset = document.createElement('button');
      reset.type = 'button'; reset.className = 'ee-reset'; reset.title = '恢复默认状态属性';
      reset.setAttribute('aria-label', reset.title); reset.append(icon('rotate-ccw'));
      reset.onclick = () => mutate(() => model.attributes(keys, {[name + '.' + currentState]: ''}));
      row.append(reset);
    }
    container.append(row);
    refreshPropertyInput(input, keys);
  }
  function propertyTarget(keys, name) {
    const targetModel = model, targetState = currentState;
    const initial = Object.fromEntries(groups.flatMap(group => group.names).map(property => [property, propertyValue(keys, property)]));
    const live = values => dispatchPreview({type:'editor-transform',reset:true,baseSequence:geometrySequence,
      changes:keys.map(key => ({key,values}))}, location.origin);
    const reset = () => dispatchPreview({type:'editor-transform-reset',baseSequence:geometrySequence}, location.origin);
    const valid = () => editorOpened && model === targetModel && currentState === targetState && keys.every(key => !!model.node(key));
    return {name, value: initial[name], values:initial, preview(values) { if (valid()) live(values); }, cancel:reset,
      apply(values) {
        if (!valid()) throw Error('编辑目标已变化，请重新打开属性窗口');
        reset();
        const changed = Object.fromEntries(Object.entries(values).filter(([property,value]) => {
          if (value === '') return keys.some(key => model.node(key).hasAttribute(
            targetState && !property.includes('.') ? property+'.'+targetState : property));
          if (colorProperties.has(property) && value !== '')
            return ExmlPropertyDialogs.colorNumber(value) !== ExmlPropertyDialogs.colorNumber(initial[property]);
          return value !== initial[property];
        }));
        if (!Object.keys(changed).length) return true;
        return mutate(() => model.attributes(keys, changed, targetState));
      }};
  }
  function openPropertyDialog(keys, name, kind) {
    if (opening || !model) return;
    if (kind === 'slice') { openNineSlice(keys).catch(error => setStatus(error.message, true)); return; }
    const options = propertyTarget(keys, name);
    if (kind === 'color') ExmlPropertyDialogs.openColor(options);
    if (kind === 'font') {
      options.fonts = model.nodes.map(node => node.getAttribute('fontFamily')).filter(Boolean);
      ExmlPropertyDialogs.openFont(options);
    }
    if (kind === 'text') ExmlPropertyDialogs.openText(options);
    if (kind === 'resource') {
      const target = {...context}, skin = ['skinName','itemRendererSkinName'].includes(name);
      options.title = '选择' + (propertyLabels[name] || name);
      options.images = !skin;
      options.resource = editorData?.resources.find(resource => resource.name === options.value && !resource.missing);
      options.load = async (query, offset) => {
        if (skin) {
          const resources = (target.skins || []).filter(row => row.name !== target.name &&
            `${row.name} ${row.path}`.toLowerCase().includes(query.toLowerCase()));
          return {resources: resources.slice(offset,offset+80),total:resources.length,limit:80};
        }
        return editorApi('/api/exml/resources', undefined, target,
          {kind: name === 'font' ? 'font' : 'image', q: query, offset});
      };
      ExmlPropertyDialogs.openResource(options);
    }
    refreshIcons();
  }
  function editProperty(keys, name, next, source = geometry) {
    if (keys.some(isLocked)) { setStatus('请先解锁需要修改的组件',true,true); renderInspector(); return; }
    if (numericProperty(name) && next.trim()) {
      try { next = numericPropertyValue(name,next.trim()); }
      catch (error) { setStatus(error.message,true,true); renderInspector(); return; }
    }
    if (colorProperties.has(name) && next.trim()) {
      const value = ExmlPropertyDialogs.colorNumber(next);
      if (value === null) { setStatus('颜色需为 0–16777215、#RRGGBB 或 0xRRGGBB', true, true); refreshInspectorValues(); return; }
      next = '0x' + value.toString(16).padStart(6,'0').toUpperCase();
    }
    if (next === propertyValue(keys, name, false, source)) return;
    mutate(() => model.commit('修改 ' + name, () => {
      for (const key of keys) {
        model.attributes([key], propertyChanges(key,name,next,source), currentState);
      }
    }));
    refreshInspectorValues();
  }
  function numericProperty(name) {
    return numberProperties.has(name) || detailedConstraints.some(([property]) => name === property) ||
      ['percentWidth','percentHeight'].includes(name);
  }
  function numberRegulatorOptions(name) {
    if (['alpha','fillAlpha','strokeAlpha'].includes(name)) return {step:.01,decimal:3,min:0,max:1};
    if (name === 'strokeWeight') return {step:1,decimal:0,min:0,max:200};
    if (['scaleX','scaleY'].includes(name)) return {step:.1,decimal:6};
    if (['size','stroke','lineSpacing'].includes(name)) return {step:1,decimal:0};
    return {step:1,decimal:6};
  }
  function numericPropertyValue(name, text) {
    if (/^\{[\s\S]+\}$/.test(text)) return text;
    if (text === 'NaN' && ['width','height','percentWidth','percentHeight','left','right','top','bottom',
      'horizontalCenter','verticalCenter'].includes(name)) return text;
    let result;
    try { result = constraintOffsetValue(text); }
    catch (_) { throw Error('请输入数字、有效算式或绑定表达式'); }
    if (result.endsWith('%') && !['width','height','left','right','top','bottom','horizontalCenter',
      'verticalCenter','percentWidth','percentHeight'].includes(name)) throw Error('此属性不支持百分比');
    const value = parseFloat(result), settings = numberRegulatorOptions(name);
    if ((settings.min !== undefined && value < settings.min) || (settings.max !== undefined && value > settings.max) ||
        (['width','height','size','minWidth','minHeight','maxWidth','maxHeight'].includes(name) && value < 0))
      throw Error('数值超出此属性的有效范围');
    if (settings.decimal === 0 && !Number.isInteger(value)) result = String(Math.round(value));
    return result;
  }
  function propertyChanges(key, name, next, source = geometry) {
    const row = source.get(key), node = model.node(key);
    if (row && ['x','y'].includes(name) && (row.autoLayout || row.parentScroller))
      throw Error('此组件的位置由父容器自动布局控制，请修改布局属性或图层顺序');
    return row && key !== '0' ? ExmlGeometry.property(node,row,name,next,currentState) : {[name]:next};
  }
  function refreshPropertyInput(input, keys) {
    const name = input.dataset.property, value = propertyValue(keys, name);
    const raw = propertyValue(keys, name, true);
    if (document.activeElement !== input && !input.classList.contains('is-regulating')) {
      if (input.tagName === 'SELECT' && value && ![...input.options].some(option => option.value === value))
        input.add(new Option(value, value));
      input.value = value;
      if (input.type === 'checkbox') input.checked = value === 'true';
    }
    const computed = value !== raw;
    input.closest('.ee-property').classList.toggle('is-computed', computed);
    input.title = name + (computed ? ' · 当前显示值 ' + value + ' · XML ' + (raw || '未设置') : ' · XML ' + (raw || '未设置'));
    const swatch = input.closest('.ee-property').querySelector('.ee-color-swatch');
    if (swatch) {
      const number = ExmlPropertyDialogs.colorNumber(value);
      swatch.style.backgroundColor = number === null ? '' : '#' + number.toString(16).padStart(6,'0');
    }
  }
  function refreshInspectorValues() {
    if (!model || !selected.size) return;
    for (const input of $('eeInspector').querySelectorAll('[data-property]')) refreshPropertyInput(input, [...selected]);
    refreshDetailedConstraints();
  }
  function renderAllAttributes(panel, keys, names) {
    const details = document.createElement('details');
    details.open = true;
    const summary = document.createElement('summary'); summary.textContent = '全部 XML 属性'; details.append(summary);
    const list = document.createElement('div'); list.className = 'ee-all-props';
    for (const name of [...names].sort()) {
      const row = document.createElement('label'); row.className = 'ee-raw-attribute';
      const caption = document.createElement('span'); caption.textContent = name;
      const value = document.createElement('input'); value.value = propertyValue(keys, name, true); value.title = name;
      value.onchange = () => mutate(() => model.attributes(keys, {[name]: value.value}));
      const remove = document.createElement('button'); remove.title = '删除属性'; remove.setAttribute('aria-label', '删除 ' + name);
      remove.append(icon('x')); remove.onclick = () => mutate(() => model.attributes(keys, {[name]: ''}));
      row.append(caption, value, remove); list.append(row);
    }
    const add = document.createElement('div'); add.className = 'ee-custom-prop';
    const keyInput = document.createElement('input'); keyInput.placeholder = '属性名';
    const valueInput = document.createElement('input'); valueInput.placeholder = '属性值';
    const addButton = document.createElement('button'); addButton.title = '添加属性'; addButton.setAttribute('aria-label', '添加属性'); addButton.append(icon('plus'));
    addButton.onclick = () => {
      if (!keyInput.value.trim()) { keyInput.focus(); return; }
      const name = keyInput.value.trim();
      mutate(() => model.attributes(keys, {[name]: valueInput.value}));
    };
    add.append(keyInput, valueInput, addButton);
    list.append(add); details.append(list); panel.append(details); refreshIcons();
  }
  function renderHistory() {
    const target = $('eeHistory'); target.replaceChildren();
    if (!model) return;
    model.history.forEach((entry, index) => {
      const button = document.createElement('button');
      button.textContent = `${index === model.cursor ? '● ' : ''}${entry.label}`;
      button.classList.toggle('is-current', index === model.cursor);
      button.onclick = () => {
        if (opening || !skinInfo?.canEdit) return;
        const selection = selectionForHistory(rememberSelection(), index);
        model.restore(index);
        restoreSelection(selection, false);
        syncAfterEdit();
      };
      target.append(button);
    });
    revealInPanel(target.parentElement, target.querySelector('.is-current'));
    $('eeUndo').disabled = model.cursor <= 0;
    $('eeRedo').disabled = model.cursor >= model.history.length - 1;
  }
  function revealInPanel(panel, item) {
    if (!item || !panel.clientHeight) return;
    const bounds = panel.getBoundingClientRect(), rect = item.getBoundingClientRect();
    if (rect.top < bounds.top) panel.scrollTop -= bounds.top - rect.top;
    else if (rect.bottom > bounds.bottom) panel.scrollTop += rect.bottom - bounds.bottom;
  }
  function renderStates() {
    const selector = $('eeState'), previous = currentState;
    selector.replaceChildren();
    const defaultOption = document.createElement('option'); defaultOption.value = ''; defaultOption.textContent = '所有状态'; selector.append(defaultOption);
    model?.states.forEach(state => { const option = document.createElement('option'); option.value = state; option.textContent = state; selector.append(option); });
    if ([...selector.options].some(option => option.value === previous)) selector.value = previous;
    currentState = selector.value;
    if (!currentState) $('eeOnlyState').checked = false;
    const tabs = $('eeStateTabs'), scroll = tabs.scrollLeft;
    tabs.replaceChildren($('eeAllStates'));
    for (const state of model?.states || []) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'ee-state-tab';
      button.dataset.stateMode = 'state'; button.dataset.state = state;
      button.setAttribute('role', 'tab');
      const initial = model.root.getAttribute('currentState') === state;
      button.textContent = (initial ? '★ ' : '') + state;
      button.title = state + (initial ? ' · 初始状态' : '') + ' · 双击重命名';
      button.onclick = () => selectState(state);
      button.ondblclick = () => {
        if (canEditState() && currentState === state) stateDialog('rename');
      };
      tabs.append(button);
    }
    tabs.scrollLeft = scroll;
    updateStateControls();
    requestAnimationFrame(updateStateOverflow);
  }
  function canEditState() {
    return !context?.creator && editorOpened && !!model && !!skinInfo?.canEdit && !opening && !saving;
  }
  function updateStateControls() {
    $('eeAddState').title=context?.creator?'Creator 场景不支持 EXML 皮肤状态':'新建状态';
    const editable = canEditState(), ready = editorOpened && !!model && !opening && !saving;
    $('eeAddState').disabled = !editable;
    $('eeRenameState').disabled = $('eeDeleteState').disabled = $('eeStartState').disabled = !editable || !currentState;
    $('eeState').disabled = !ready;
    const initial = !!currentState && model?.root.getAttribute('currentState') === currentState;
    $('eeStartState').setAttribute('aria-pressed', String(initial));
    $('eeStartState').title = initial ? '取消初始状态' : '设为初始状态';
    $('eeStartState').setAttribute('aria-label', $('eeStartState').title);
    for (const button of $('eeStateTabs').querySelectorAll('[role="tab"]')) {
      const active = (button.dataset.state || '') === currentState;
      button.disabled = !ready;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
    }
  }
  function selectState(name, {only = !!name} = {}) {
    if (!editorOpened || !model || opening || saving || !flushSource()) return;
    if (name && !model.states.includes(name)) return;
    cancelDrag(); stopAnimation();
    const modeChanged = $('eeOnlyState').checked !== only;
    currentState = name;
    $('eeState').value = name;
    $('eeOnlyState').checked = only;
    updateStateControls();
    // All-state rendering includes every state-exclusive node. Restore the
    // original membership rules before entering a concrete state.
    if (modeChanged || !activeFrameSession || artboard.style.visibility === 'hidden' ||
        rendererAllStates !== !only || !sourceMatchesModel()) {
      schedulePreview(0);
    } else {
      dispatchPreview({type: 'state', value: name}, location.origin);
    }
    renderLayers(); renderInspector(); drawSelection();
    setStatus(name ? '当前状态：' + name : '所有状态 · 编辑基础属性');
    const active = $('eeStateTabs').querySelector('[aria-selected="true"]');
    if (active) revealStateTab(active);
  }
  function revealStateTab(tab) {
    const panel = $('eeStateTabs'), bounds = panel.getBoundingClientRect(), rect = tab.getBoundingClientRect();
    if (rect.left < bounds.left) panel.scrollLeft -= bounds.left - rect.left;
    else if (rect.right > bounds.right) panel.scrollLeft += rect.right - bounds.right;
    updateStateOverflow();
  }
  function updateStateOverflow() {
    const tabs = $('eeStateTabs'), overflow = tabs.scrollWidth > tabs.clientWidth + 1;
    $('eeStatePrevious').hidden = $('eeStateNext').hidden = !overflow;
    $('eeStatePrevious').disabled = tabs.scrollLeft < 1;
    $('eeStateNext').disabled = tabs.scrollLeft + tabs.clientWidth >= tabs.scrollWidth - 1;
  }
  function setZoom(next) {
    if (docked) return;
    if (next < 0) { $('eeZoom').value = 'fit'; fitArtboard(); return; }
    zoom = Math.max(.1, Math.min(4, next));
    $('eeZoom').querySelector('[value="custom"]')?.remove();
    const option = [...$('eeZoom').options].find(row => Number(row.value) === zoom);
    if (option) $('eeZoom').value = option.value;
    else {
      const custom = document.createElement('option'); custom.value = 'custom';
      custom.dataset.scale = zoom; custom.textContent = Math.round(zoom * 100) + '%';
      $('eeZoom').append(custom); $('eeZoom').value = 'custom';
    }
    fitArtboard(); drawSelection(); drawRulers(); updatePositionLabel();
  }
  function fitArtboard() {
    if (!model) return;
    const width = dimensions[0], height = dimensions[1];
    if (docked && inlineZoom !== null) zoom = inlineZoom;
    else if ($('eeZoom').value === 'fit') {
      const padding = getComputedStyle($('eeMat'));
      const insetX = parseFloat(padding.paddingLeft) + parseFloat(padding.paddingRight);
      const insetY = parseFloat(padding.paddingTop) + parseFloat(padding.paddingBottom);
      const availableWidth = Math.max(1, viewport.clientWidth - insetX - 2);
      const availableHeight = Math.max(1, viewport.clientHeight - insetY - 2);
      zoom = Math.max(.01, Math.min(availableWidth / width, availableHeight / height, docked ? 4 : 1));
    }
    artboard.style.width = width * zoom + 'px';
    artboard.style.height = height * zoom + 'px';
    // Keep the renderer in document coordinates; apply one uniform display transform.
    renderFrame.style.width = width + 'px';
    renderFrame.style.height = height + 'px';
    renderFrame.style.transformOrigin = '0 0';
    renderFrame.style.transform = `scale(${zoom})`;
    $('eeGridLayer').style.backgroundSize = `${8 * zoom}px ${8 * zoom}px`;
    $('eeRulerX').dataset.scale = zoom;
    $('eeRulerY').dataset.scale = zoom;
    drawRulers();
    drawSelection();
    updatePositionLabel();
  }
  function drawRulers() {
    if (!model) return;
    const width = $('eeRulerX').clientWidth, height = $('eeRulerY').clientHeight;
    const dpr = window.devicePixelRatio || 1, scale = Number($('eeRulerX').dataset.scale) || zoom;
    for (const [id, w, h, vertical] of [['eeRulerX', width, 20, false], ['eeRulerY', 20, height, true]]) {
      const canvas = $(id), context = canvas.getContext('2d');
      canvas.width = Math.max(1, Math.round(w * dpr)); canvas.height = Math.max(1, Math.round(h * dpr));
      context.scale(dpr, dpr); context.fillStyle = '#b9b9c2'; context.font = '9px Consolas';
      context.strokeStyle = '#66666d'; context.lineWidth = 1;
      const boardRect = artboard.getBoundingClientRect(), rulerRect = canvas.getBoundingClientRect();
      const offset = vertical ? boardRect.top-rulerRect.top : boardRect.left-rulerRect.left;
      const start = Math.floor(-offset / scale / 10) * 10;
      const end = Math.ceil(((vertical ? h : w)-offset) / scale / 10) * 10;
      for (let tick = start; tick <= end; tick += 10) {
        const position = offset + tick * scale;
        context.beginPath(); context.moveTo(vertical ? 14 : position, vertical ? position : 14);
        context.lineTo(vertical ? 20 : position, vertical ? position : (tick % 50 === 0 ? 9 : 13)); context.stroke();
        if (tick % 50 === 0 && tick >= 0) context.fillText(String(tick), vertical ? 2 : position + 2, vertical ? position + 8 : 9);
      }
    }
  }
  function boundsFor(key) { return geometry.get(key)?.bounds || null; }
  function clearSelectionGraphics() {
    overlay.replaceChildren();
    overlay.classList.remove('is-pan');
  }
  function drawSelection() {
    if (!model || center.dataset.mode === 'preview' || center.dataset.mode === 'source') {
      clearSelectionGraphics(); return;
    }
    overlay.querySelectorAll('.ee-selection').forEach(element => element.remove());
    for (const key of selected) {
      const row = geometry.get(key), box = boundsFor(key);
      if (!box || !row?.visible || hidden.has(selectionToken(key))) continue;
      const rect = document.createElement('div');
      rect.className = 'ee-selection'; rect.dataset.key = key;
      rect.style.left = box.x * zoom + 'px'; rect.style.top = box.y * zoom + 'px';
      rect.style.width = Math.max(2, box.width * zoom) + 'px'; rect.style.height = Math.max(2, box.height * zoom) + 'px';
      const screenPoint = (x,y) => ({
        x:(row.matrix.a*x + row.matrix.c*y + row.matrix.tx - box.x)*zoom,
        y:(row.matrix.b*x + row.matrix.d*y + row.matrix.ty - box.y)*zoom
      });
      const outline = document.createElementNS('http://www.w3.org/2000/svg','svg');
      outline.classList.add('ee-selection-outline'); outline.setAttribute('aria-hidden','true');
      const polygon = document.createElementNS(outline.namespaceURI,'polygon');
      polygon.setAttribute('points',[[0,0],[row.width,0],[row.width,row.height],[0,row.height]]
        .map(([x,y]) => { const point=screenPoint(x,y); return point.x+','+point.y; }).join(' '));
      outline.append(polygon);rect.append(outline);
      if (isDisplay(model.node(key)) && !isLocked(key) && key !== '0') {
        for (const [handle, x, y] of [['nw',0,0],['n',.5,0],['ne',1,0],['e',1,.5],
          ['se',1,1],['s',.5,1],['sw',0,1],['w',0,.5]]) {
          const button = document.createElement('button'); button.className = 'ee-handle'; button.dataset.handle = handle;
          button.title = `调整大小 · ${handle}`; button.setAttribute('aria-label', button.title);
          const point = screenPoint(x*row.width,y*row.height);
          button.style.left = point.x + 'px'; button.style.top = point.y + 'px'; rect.append(button);
        }
        const rotate = document.createElement('button'); rotate.className = 'ee-rotate'; rotate.title = '旋转组件';
        const top=screenPoint(row.width/2,0),bottom=screenPoint(row.width/2,row.height);
        const length=Math.hypot(bottom.x-top.x,bottom.y-top.y)||1;
        rotate.style.left=top.x+(top.x-bottom.x)/length*24+'px';
        rotate.style.top=top.y+(top.y-bottom.y)/length*24+'px';
        rotate.setAttribute('aria-label', rotate.title); rect.append(rotate);
        const anchor=document.createElement('button');anchor.className='ee-anchor';
        anchor.title='拖动锚点 · Shift 吸附到九宫格位置';anchor.setAttribute('aria-label',anchor.title);
        const pivot=screenPoint(row.properties?.anchorOffsetX||0,row.properties?.anchorOffsetY||0);
        anchor.style.left=pivot.x+'px';anchor.style.top=pivot.y+'px';rect.append(anchor);
      }
      overlay.append(rect);
    }
    refreshIcons();
  }
  function updatePositionLabel(point) {
    const key = [...selected][0], row = geometry.get(key);
    const position = point ? `x: ${Math.round(point.x)} · y: ${Math.round(point.y)}` :
      row ? `x: ${Math.round(row.x)} · y: ${Math.round(row.y)}` : 'x: 0 · y: 0';
    $('eePosition').textContent = `${position} · ${Math.round(zoom * 100)}%`;
  }
  function pointerPoint(event) {
    const rect = overlay.getBoundingClientRect();
    return {x: (event.clientX - rect.left) / zoom, y: (event.clientY - rect.top) / zoom,
      clientX: event.clientX, clientY: event.clientY};
  }
  function localPoint(event) {
    const rect = overlay.getBoundingClientRect();
    return {x: (event.clientX - rect.left) / zoom, y: (event.clientY - rect.top) / zoom};
  }
  function isLocked(key) {
    for (let node = model?.node(key); node; node = node.parentElement) {
      const ancestorKey = model.key(node);
      if (ancestorKey !== null && locked.has(selectionToken(ancestorKey))) return true;
    }
    return false;
  }
  function lockedKeys() { return [...geometry.keys()].filter(isLocked); }
  function showGuides(lines) {
    overlay.querySelectorAll('.ee-guide').forEach(node => node.remove());
    for (const [axis, value] of lines) {
      const guide = document.createElement('div'); guide.className = 'ee-guide ' + axis;
      if (axis === 'x') guide.style.left = value * zoom + 'px';
      else guide.style.top = value * zoom + 'px';
      overlay.append(guide);
    }
  }
  function snapDelta(keys, dx, dy) {
    if (!snap) return {dx, dy};
    const source = drag?.base || geometry;
    const selectedGeometry = keys.map(key => source.get(key)).filter(Boolean);
    if (!selectedGeometry.length) return {dx, dy};
    const tolerance = 10 / zoom, rootWidth = Number(model.root.getAttribute('width')) || 720;
    const rootHeight = Number(model.root.getAttribute('height')) || 1280;
    const moving = (source.get(drag?.hitKey) || selectedGeometry[0]).bounds;
    const others = [...source].filter(([key, row]) => row.visible && !keys.includes(key) &&
      !keys.some(parentKey => model.node(parentKey)?.contains(model.node(key))));
    const xValues = [0, rootWidth / 2, rootWidth, ...others.flatMap(([, row]) => [row.bounds.x, row.bounds.x + row.bounds.width / 2, row.bounds.x + row.bounds.width])];
    const yValues = [0, rootHeight / 2, rootHeight, ...others.flatMap(([, row]) => [row.bounds.y, row.bounds.y + row.bounds.height / 2, row.bounds.y + row.bounds.height])];
    let guideX = null, guideY = null, bestX = tolerance, bestY = tolerance, correctionX = 0, correctionY = 0;
    for (const edge of [moving.x + dx, moving.x + dx + moving.width / 2, moving.x + dx + moving.width]) {
      for (const value of xValues) if (Math.abs(value - edge) < bestX) { bestX = Math.abs(value - edge); correctionX = value - edge; guideX = value; }
    }
    for (const edge of [moving.y + dy, moving.y + dy + moving.height / 2, moving.y + dy + moving.height]) {
      for (const value of yValues) if (Math.abs(value - edge) < bestY) { bestY = Math.abs(value - edge); correctionY = value - edge; guideY = value; }
    }
    if (grid && guideX === null) correctionX = Math.round((moving.x+dx)/8)*8-moving.x-dx;
    if (grid && guideY === null) correctionY = Math.round((moving.y+dy)/8)*8-moving.y-dy;
    showGuides([...(guideX === null ? [] : [['x', guideX]]), ...(guideY === null ? [] : [['y', guideY]])]);
    return {dx: dx + correctionX, dy: dy + correctionY};
  }
  function currentDragChanges(point) {
    const dx = point.x - drag.start.x, dy = point.y - drag.start.y;
    let result = [];
    if (drag.kind === 'move') {
      const snapped = snapDelta(drag.keys, dx, dy);
      if (eventShift()) {
        if (Math.abs(dx) > Math.abs(dy)) snapped.dy = 0;
        else snapped.dx = 0;
      }
      result = drag.keys.map(key => {
        const row = drag.base.get(key), node = model.node(key);
        const local = ExmlGeometry.inverseVector(row.parentMatrix, snapped.dx, snapped.dy);
        return {key, values: ExmlGeometry.move(node, row, local.x, local.y, currentState)};
      }).filter(change => Object.keys(change.values).length);
    } else if (drag.kind === 'resize') {
      result = drag.keys.map(key => ({key,values:ExmlGeometry.resize(model.node(key),drag.base.get(key),
        drag.handle,dx,dy,currentState,{shiftKey:eventShift()})}));
    } else if (drag.kind === 'anchor') {
      const key=drag.hitKey;
      result=[{key,values:ExmlGeometry.anchor(model.node(key),drag.base.get(key),dx,dy,currentState,
        {shiftKey:eventShift()})}];
    } else if (drag.kind === 'rotate') {
      const row = drag.base.get(drag.hitKey);
      if (!row) return [];
      const centerPoint = {
        x:row.parentMatrix.a*row.x+row.parentMatrix.c*row.y+row.parentMatrix.tx,
        y:row.parentMatrix.b*row.x+row.parentMatrix.d*row.y+row.parentMatrix.ty
      };
      const startAngle = Math.atan2(drag.start.y - centerPoint.y, drag.start.x - centerPoint.x);
      const nextAngle = Math.atan2(point.y - centerPoint.y, point.x - centerPoint.x);
      const delta=(nextAngle-startAngle)*180/Math.PI;
      result = drag.keys.map(key=>{
        let rotation=(drag.base.get(key).rotation+delta)%360;
        if (eventShift()) rotation=Math.round(rotation/45)*45;
        return {key,values:{rotation:ExmlGeometry.round(rotation)}};
      });
    }
    return result;
  }
  function commitTransform(point) {
    if (!drag?.moved || !['move', 'resize', 'rotate','anchor'].includes(drag.kind)) return;
    const changes = currentDragChanges(point), refs = rememberSelection();
    model.commit('变换组件', () => {
      for (const change of changes) model.attributes([change.key], change.values, currentState);
    });
    restoreSelection(refs, false);
    syncAfterEdit();
  }
  let shiftPressed = false;
  function eventShift() { return shiftPressed; }
  function applyDrag(point) {
    if (!drag || !drag.moved || !['move', 'resize', 'rotate','anchor'].includes(drag.kind)) return;
    const changes = currentDragChanges(point);
    dispatchPreview({type: 'editor-transform', reset: true, changes, baseSequence:geometrySequence}, location.origin);
    $('eePosition').textContent = `x: ${Math.round(point.x)} · y: ${Math.round(point.y)} · ${Math.round(zoom * 100)}%`;
  }
  function pointerDown(event) {
    if (!model || opening || center.dataset.mode !== 'design' || (event.button !== 0 && event.button !== 1)) return;
    cancelDrag();
    shiftPressed = event.shiftKey;
    overlay.focus({preventScroll:true});
    if (event.button === 1 || tool === 'pan' || spacePressed) {
      if (docked) { event.preventDefault(); return; }
      drag = {kind: 'pan', clientX: event.clientX, clientY: event.clientY, scrollLeft: viewport.scrollLeft, scrollTop: viewport.scrollTop};
      overlay.classList.add('is-pan'); overlay.setPointerCapture(event.pointerId); event.preventDefault(); return;
    }
    const point = pointerPoint(event);
    // At small display scales the controls' larger hit areas overlap. Resolve
    // from their real centers, so a side's hit area cannot steal a corner.
    const controls=[...overlay.querySelectorAll('.ee-handle,.ee-anchor,.ee-rotate')].map(button=>{
      const bounds=button.getBoundingClientRect();
      return {button,distance:Math.hypot(event.clientX-bounds.x-bounds.width/2,
        event.clientY-bounds.y-bounds.height/2)};
    }).sort((a,b)=>Math.abs(a.distance-b.distance)>1e-6?a.distance-b.distance:
      Number(b.button.classList.contains('ee-anchor'))-Number(a.button.classList.contains('ee-anchor')));
    let control=controls.find(({button,distance})=>distance<=(button.classList.contains('ee-rotate')?8:5))?.button;
    if (!control) control=controls.find(({button,distance})=>{
      if (!button.classList.contains('ee-handle')||button.dataset.handle.length!==2||distance>10)return false;
      const row=geometry.get(button.closest('.ee-selection').dataset.key);
      const local=ExmlGeometry.inversePoint(row.matrix,point.x,point.y);
      return local.x<0||local.y<0||local.x>row.width||local.y>row.height;
    })?.button;
    const handleButton=control?.classList.contains('ee-handle')?control:null,
      handle=handleButton?.dataset.handle,hitKey=control?.closest('.ee-selection')?.dataset.key;
    const keys=model.topNodes([...selected]).map(node=>model.key(node))
      .filter(key=>key!=='0'&&!isLocked(key)&&geometry.has(key));
    if (control?.classList.contains('ee-anchor')&&hitKey) {
      if (!isLocked(hitKey)) {
        drag={kind:'anchor',hitKey,keys:[hitKey],start:point,base:new Map(geometry)};
        overlay.setPointerCapture(event.pointerId);event.preventDefault();
      }
      return;
    }
    if (handle && hitKey) {
      const key = hitKey;
      if (!isLocked(key)) {
        const handleRect=handleButton.getBoundingClientRect(),
          distance=Math.hypot(event.clientX-handleRect.x-handleRect.width/2,event.clientY-handleRect.y-handleRect.height/2);
        const local=ExmlGeometry.inversePoint(geometry.get(key).matrix,point.x,point.y),row=geometry.get(key);
        const outside=local.x<0||local.y<0||local.x>row.width||local.y>row.height;
        if (distance<=5 || (handle.length===2&&outside)) {
          drag = {kind: distance>5?'rotate':'resize', handle, keys,hitKey:key,
            start: point, base: new Map(geometry)};
          overlay.setPointerCapture(event.pointerId); event.preventDefault();return;
        }
      }
    }
    if (control?.classList.contains('ee-rotate') && hitKey) {
      const key = hitKey;
      if (!isLocked(key)) {
        drag = {kind: 'rotate', keys,hitKey:key,start: point, base: new Map(geometry)};
        overlay.setPointerCapture(event.pointerId); event.preventDefault();
      }
      return;
    }
    const id = ++hitSequence;
    drag = {kind: 'hit', id, keys: [], start: point, latest: point, additive: event.ctrlKey || event.metaKey,
      base: new Map(geometry), original: new Set(selected)};
    drag.timer = setTimeout(() => {
      if (drag?.id === id && drag.kind === 'hit') resolveHit(null);
    }, 800);
    dispatchPreview({type: 'editor-hit-test', x: point.x, y: point.y,
      requestId: id, excludedKeys:lockedKeys(), tolerance:5/zoom}, location.origin);
    overlay.setPointerCapture(event.pointerId); event.preventDefault();
  }
  function pointerMove(event) {
    shiftPressed = event.shiftKey;
    const point = pointerPoint(event);
    if (!drag) { updatePositionLabel(point); return; }
    if (drag.kind === 'pan') {
      viewport.scrollLeft = drag.scrollLeft - (event.clientX - drag.clientX);
      viewport.scrollTop = drag.scrollTop - (event.clientY - drag.clientY);
      drawRulers(); updatePositionLabel(point); return;
    }
    if (drag.kind === 'hit') {
      drag.latest = point;
      if (Math.hypot(point.clientX - drag.start.clientX, point.clientY - drag.start.clientY) > 4) drag.moved = true;
      if (drag.hitKnown && drag.moved) advanceHit();
      return;
    }
    if (drag.kind === 'marquee') {
      updateMarquee(point);
      return;
    }
    if (Math.hypot(point.clientX - drag.start.clientX, point.clientY - drag.start.clientY) > 4) drag.moved = true;
    try { applyDrag(point); } catch (error) { setStatus(error.message, true); cancelDrag(); }
  }
  function pointerUp(event) {
    if (!drag) return;
    shiftPressed = event.shiftKey;
    const current = drag, point = pointerPoint(event);
    if (current.kind === 'hit') {
      current.latest = point;
      current.released = true;
      if (current.hitKnown) advanceHit();
      return;
    }
    if (current.kind === 'marquee') {
      finishMarquee(point);
      return;
    }
    try { commitTransform(point); } catch (error) { setStatus(error.message, true); }
    clearDrag();
  }
  function clearDrag() {
    clearTimeout(drag?.timer);
    drag?.marquee?.remove();
    drag = null;
    showGuides([]);
    overlay.classList.remove('is-pan');
  }
  function cancelDrag() {
    if (drag && ['move','resize','rotate'].includes(drag.kind)) {
      dispatchPreview({type: 'editor-transform-reset', baseSequence:geometrySequence}, location.origin);
    }
    clearDrag();
  }
  function updateMarquee(point) {
    if (!drag?.marquee) return;
    const left = Math.min(drag.start.x, point.x), top = Math.min(drag.start.y, point.y);
    drag.marquee.style.left = left * zoom + 'px'; drag.marquee.style.top = top * zoom + 'px';
    drag.marquee.style.width = Math.abs(point.x - drag.start.x) * zoom + 'px';
    drag.marquee.style.height = Math.abs(point.y - drag.start.y) * zoom + 'px';
  }
  function finishMarquee(point) {
    if (!drag || drag.kind !== 'marquee') return;
    const current = drag, left = Math.min(current.start.x, point.x), top = Math.min(current.start.y, point.y);
    const right = Math.max(current.start.x, point.x), bottom = Math.max(current.start.y, point.y);
    const found = [...geometry].filter(([key, row]) => row.visible && row.key !== '0' && !isLocked(key) &&
      row.bounds.x <= right && row.bounds.x + row.bounds.width >= left &&
      row.bounds.y <= bottom && row.bounds.y + row.bounds.height >= top &&
      !(model.displayChildren(model.node(key)).length && row.bounds.x <= left && row.bounds.y <= top &&
        row.bounds.x+row.bounds.width >= right && row.bounds.y+row.bounds.height >= bottom)).map(([key]) => key);
    if (!current.additive) selected.clear();
    found.forEach(key => selected.add(key));
    clearDrag();
    renderLayers(); renderInspector(); drawSelection();
  }
  function resolveHit(key) {
    if (drag?.kind !== 'hit') return;
    clearTimeout(drag.timer);
    drag.hitKey = key;
    drag.hitKnown = true;
    advanceHit();
  }
  function advanceHit() {
    if (drag?.kind !== 'hit' || !drag.hitKnown) return;
    const current = drag, key = current.hitKey;
    if (!current.moved) {
      if (current.released) {
        if (key !== null && !isLocked(key)) selectKey(String(key), current.additive);
        else if (!current.additive) { selected.clear(); renderLayers(); renderInspector(); drawSelection(); }
        clearDrag();
      }
      return;
    }
    if (key === null || key === '0' || isLocked(key)) {
      current.kind = 'marquee';
      current.marquee = document.createElement('div');
      current.marquee.className = 'ee-marquee';
      overlay.append(current.marquee);
      updateMarquee(current.latest);
      if (current.released) finishMarquee(current.latest);
      return;
    }
    if (!selected.has(key)) {
      if (!current.additive) selected.clear();
      selected.add(key);
    }
    current.kind = 'move';
    current.keys = model.topNodes([...selected]).map(node => model.key(node)).filter(candidate => candidate !== '0' && !isLocked(candidate) && geometry.has(candidate));
    renderLayers(); renderInspector(); drawSelection();
    try {
      applyDrag(current.latest);
      if (current.released) { commitTransform(current.latest); clearDrag(); }
    } catch (error) { setStatus(error.message, true); cancelDrag(); }
  }
// Drive the design tools and history from static geometry. No scripts from imported projects.
  let transientValues=new Map();
  function drawModel(transient){
    const output=window.station.draw(renderFrame,model.doc,currentState,!$('eeOnlyState').checked,
      new Set([...hidden].map(findToken)),transient?transientValues:new Map());
    return {...output,sequence:geometrySequence+1,transient,session:activeFrameSession};
  }
  function dispatchPreview(message){
    if(!editorOpened||!activeFrameSession)return;
    if(message.type==='editor-hit-test'){
      const exclude=new Set(message.excludedKeys);
      const item=[...geometry.values()].reverse().find(n=>{
        if(!n.visible||n.key==='0'||exclude.has(n.key))return false;
        const m=n.matrix,d=m.a*m.d-m.b*m.c;
        if(!d)return false;
        const x=message.x-m.tx,y=message.y-m.ty;
        const u=(m.d*x-m.c*y)/d,v=(m.a*y-m.b*x)/d;
        return u>=0&&v>=0&&u<=n.width&&v<=n.height;
      });
      const session=activeFrameSession;
      queueMicrotask(()=>receiveRenderer({type:'editor-hit',key:item?.key??null,session,requestId:message.requestId}));
      return;
    }
    if(message.type!=='editor-transform'||message.reset)transientValues.clear();
    for(const change of message.changes||[])transientValues.set(change.key,{...transientValues.get(change.key),...change.values});
    try{
      if(message.type==='render')rendererAllStates=!$('eeOnlyState').checked;
      const data=drawModel(message.type.startsWith('editor-transform'));
      if(message.type==='render')receiveRenderer({...data,type:'rendered'});
      else if(message.report!==false)receiveRenderer({...data,type:'editor-geometry'});
    }catch(error){setStatus(error.message,true)}
  }
  function receiveRenderer(message){
    if(!editorOpened||!activeFrameSession||message.session!==activeFrameSession)return;

    if (message.type === 'dimensions') {
      dimensions = message.dimensions;
      fitArtboard();
    }
    if (message.type === 'rendered') {
      activeViewEpoch = renderEpoch;
      familyResourceNames = message.resourceNames || [];
      renderedDocument = previewDocument;
      // Wait for the renderer's next paint before exposing the new document.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (editorOpened && message.session === activeFrameSession) {
          fitArtboard();
          if (docked) inlineZoom ??= zoom;
          artboard.style.visibility = '';
          // Yield a visible frame before traversing geometry or building panels.
          requestAnimationFrame(() => setTimeout(() => {
            if (!editorOpened || message.session !== activeFrameSession) return;
            dispatchPreview({type: 'editor-initialize'}, location.origin);
            window.publishViewerResources(editorData, message.resourceNames);
            window.dispatchEvent(new CustomEvent('exml-preview-visible', {detail: {...context}}));
          }, 0));
        }
      }));
      setStatus(message.message || '实时预览已更新');
      if (docked) $('status').textContent = message.message || '实时预览已更新';
      const warnings = message.warnings || [];
      $('eeWarnings').textContent = warnings.join('\n');
      $('eeWarnings').hidden = !warnings.length;
      if ($('eeResources').offsetParent) renderResources($('eeResourceSearch').value);
    }
    if (message.type === 'editor-geometry') {
      updateGeometry(message);
      if (artboard.style.visibility !== 'hidden') window.publishViewerResources(editorData, message.resourceNames);
      loadPanels(message.session);
      if (!message.transient && center.dataset.mode === 'animation') updateAnimationFrame();
    }
    if (message.type === 'editor-hit') {
      if (canvasContextHit?.id === message.requestId) {
        const request = canvasContextHit; canvasContextHit = null;
        if (message.key !== null && message.key !== '0' && !isLocked(message.key) && !selected.has(message.key))
          selectKey(String(message.key));
        showContextMenu(request.x,request.y);
        return;
      }
      if (drag?.kind === 'hit' && message.requestId === drag.id) resolveHit(message.key);
    }
    if (message.type === 'error') setStatus(message.message || '预览渲染失败', true);
  }
  function updateGeometry(message) {
    if (message.sequence !== undefined) {
      if (message.sequence <= geometrySequence) return;
      geometrySequence = message.sequence;
    }
    geometry = new Map(message.nodes.map(row => [row.key, {...row, key: row.key}]));
    if (!message.transient) animationBase = new Map(geometry);
    drawSelection();
    renderLayersVisibility();
    refreshInspectorValues();
  }
  const geometryProperties = new Set(['x','y','width','height','percentWidth','percentHeight',
    'left','right','top','bottom','horizontalCenter','verticalCenter','rotation','scaleX','scaleY',
    'anchorOffsetX','anchorOffsetY','minWidth','minHeight','maxWidth','maxHeight',
    'alpha','visible','enabled','touchEnabled','text','label','prompt','fontFamily','size','bold','italic',
    'wordWrap','lineSpacing','textColor','stroke','strokeColor','textAlign','verticalAlign',
    'fillColor','fillAlpha','strokeWeight','strokeAlpha']);
  function syncGeometryPreview() {
    if (!renderedDocument || !activeFrameSession || center.dataset.mode !== 'design') return false;
    const previous = [...renderedDocument.getElementsByTagName('*')], next = model.nodes;
    if (previous.length !== next.length) return false;
    const previousParents = new Map(previous.map((node, index) => [node, index]));
    const nextParents = new Map(next.map((node, index) => [node, index]));
    const changes = [];
    const geometryAttributes = (node,names) => Object.fromEntries([...node.attributes]
      .filter(attr => names.has(attr.name.split('.')[0])).map(attr => [attr.name, attr.value]));
    for (let index = 0; index < next.length; index++) {
      const before = previous[index], after = next[index];
      if (before.tagName !== after.tagName || before.namespaceURI !== after.namespaceURI ||
          previousParents.get(before.parentElement) !== nextParents.get(after.parentElement) ||
          before.childNodes.length !== after.childNodes.length) return false;
      for (let child = 0; child < before.childNodes.length; child++) {
        const a = before.childNodes[child], b = after.childNodes[child];
        if (a.nodeType !== b.nodeType || a.nodeValue !== b.nodeValue) return false;
      }
      const names = new Set([...before.attributes, ...after.attributes].map(attr => attr.name));
      const changed = new Set();
      for (const name of names) {
        if (before.getAttribute(name) === after.getAttribute(name)) continue;
        if (!index || !isDisplay(after) || !geometryProperties.has(name.split('.')[0])) return false;
        changed.add(name.split('.')[0]);
      }
      if (changed.size) {
        for (const [size,percent]of [['width','percentWidth'],['height','percentHeight']])
          if (changed.has(size)||changed.has(percent)) { changed.add(size);changed.add(percent); }
        changes.push({key:String(index), previous:geometryAttributes(before,changed),
          attributes:geometryAttributes(after,changed)});
      }
    }
    // Undo may match the still-visible document while a structural preview is
    // pending. State tabs and layers still need a full update in that case.
    if (!changes.length) return false;
    try {
      // The renderer shares this origin, so consecutive commands use current geometry immediately.
      const result = drawModel(false);
      if (!result) return false;
      clearTimeout(renderTimer);
      ++renderTicket;
      renderedDocument = model.doc.cloneNode(true);
      updateGeometry(result);
      return true;
    } catch (_) { return false; }
  }
  function renderLayersVisibility() {
    for (const row of $('eeLayers').querySelectorAll('.ee-layer')) {
      const visible = geometry.get(row.dataset.key)?.visible;
      row.classList.toggle('is-invisible', visible === false);
    }
  }
  function makePreviewPayload(xml = model.xml, target = context) {
    const preview = target.data, root = preview?.skins?.at(-1);
    if (preview?.name === target.name && preview.pack === target.pack &&
        preview.projectId === target.projectId && root?.xml === xml) return Promise.resolve(preview);
    return editorApi('/api/exml/preview', {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({xml})
    }, target);
  }
  function schedulePreview(delay = 45) {
    if (!model || !editorOpened) return;
    clearTimeout(renderTimer);
    const ticket = ++renderTicket, xml = model.xml, target = context;
    renderTimer = setTimeout(async () => {
      try {
        const result = await makePreviewPayload(xml, target);
        if (ticket !== renderTicket || model.xml !== xml) return;
        editorData = result;
        artboard.style.visibility = 'hidden';
        dimensions = [Number(model.root.getAttribute('width')) || dimensions[0],
          Number(model.root.getAttribute('height')) || dimensions[1]];
        fitArtboard();
        activeFrameSession = String(++frameSequence);
        // 记录渲染时的资源版本，失效通知之后到达的旧画面不得重新进入缓存。
        renderEpoch = familyEpoch;
        previewDocument = model.doc.cloneNode(true);
        loadPreviewFrame('/preview.html?editor&session=' + activeFrameSession);
      } catch (error) {
        if (error.name !== 'AbortError' && ticket === renderTicket) setStatus(error.message, true);
      }
    }, delay);
  }
  function selectIds(ids) {
    selected.clear();
    for (const id of ids) {
      const index = model.nodes.findIndex(node => node.getAttribute('id') === id);
      if (index >= 0) selected.add(String(index));
    }
    if (!selected.size) selected.add('0');
    renderLayers(); renderInspector(); drawSelection();
  }
  async function save() {
    if (!model || opening || saving || !flushSource() || !isDirty()) return;
    if (!skinInfo.canEdit && WorkSession?.user?.role !== 'admin') { setStatus('当前账号没有此皮肤的编辑权限', true); return; }
    const savedXml = model.xml;
    saving = true;
    $('eeSave').disabled = true; setStatus('正在验证并保存 EXML…');
    try {
      const result = await editorApi('/api/exml/save', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({xml: savedXml, revision: baseRevision})
      });
      baseXml = savedXml; baseRevision = result.revision; openedXml = savedXml;
      saveLocalDraft();
      updateDirty(); renderAll(); setStatus(`已保存到本机浏览器，可导出修改 ZIP`);
      window.dispatchEvent(new CustomEvent('exml-saved', {detail: {projectId: context.projectId, path: result.path, revision: result.revision}}));
      const latest = window.SkinViewerContext();
      if (latest.projectId === context.projectId && latest.pack === context.pack && latest.name === context.name) await openSkin(context.name);
      if (dialog.open) {
        skinInfo = {...skinInfo, revision: baseRevision};
        schedulePreview(0);
      }
    } catch (error) {
      if (error.message.includes('文件已被其他操作修改')) {
        $('eeConflict').hidden = false;
        $('eeConflict').querySelector('span').textContent = error.message + '。草稿仍保存在浏览器。';
        setStatus('保存冲突：当前草稿已保留', true);
      } else setStatus(error.message, true);
    } finally { saving = false; updateDirty(); }
  }
  async function exportSkin() {
    if (!model || opening || saving || exporting || !flushSource()) return;
    const target = {...context};
    try {
      exporting=true;updateDirty();
      await window.station.exportLayout(currentXml());
      setStatus('已导出当前文件与关联资源');
    } catch (error) {
      if (context?.projectId === target.projectId && context?.pack === target.pack && context?.name === target.name)
        setStatus('导出失败：' + error.message, true);
    } finally { exporting = false; updateDirty(); }
  }
  async function reloadLatest() {
    if (opening || saving || !model) return;
    setOpening(true);
    try {
      cancelDrag();
      stopAnimation();
      const latest = await editorApi('/api/exml');
      const nextModel = new ExmlDocument(latest.xml);
      baseXml = latest.xml; baseRevision = latest.revision; skinInfo = latest;
      model = nextModel; openedXml = model.xml; currentState = ''; selected = new Set(['0']);
      locked.clear(); hidden.clear(); collapsed.clear(); geometry.clear();
      $('eeConflict').hidden = true;
      try { localStorage.removeItem(draftKey); } catch (_) {}
      renderAll(); syncSourceEditor(); syncAfterEdit();
      setStatus('已载入最新文件版本');
    } catch (error) { setStatus(error.message, true); }
    finally { setOpening(false); }
  }
  function nodeTypeLabel(node) { return node?.localName || '组件'; }
  function addComponent(type, point = null, resource = '') {
    if (!model || opening || !skinInfo?.canEdit) return;
    const parentKey = [...selected].find(key => ['Skin', 'Group', 'Scroller', 'Component', 'DataGroup'].includes(model.node(key)?.localName)) || '0';
    const parentGeometry = geometry.get(parentKey);
    const centerX = point?.x ?? (viewport.scrollLeft + viewport.clientWidth / 2 - 50) / zoom;
    const centerY = point?.y ?? (viewport.scrollTop + viewport.clientHeight / 2 - 50) / zoom;
    const idStem = type.charAt(0).toLowerCase() + type.slice(1);
    let id = idStem, sequence = 2;
    while (model.nodes.some(node => node.getAttribute('id') === id)) id = idStem + sequence++;
    const local = parentGeometry ? ExmlGeometry.inversePoint(parentGeometry.matrix, centerX, centerY) : {x: centerX, y: centerY};
    const values = {id, x: Math.round(local.x - 40), y: Math.round(local.y - 30)};
    if (type === 'Image' || type === 'Rect') Object.assign(values, {width: 80, height: 60});
    if (type === 'Image' && resource) Object.assign(values, {source: resource});
    if (type === 'Label' || type === 'BitmapLabel') Object.assign(values, {text: type === 'Label' ? '文本' : '', size: 24});
    if (type === 'Button') Object.assign(values, {label: '按钮'});
    const key = model.insert(type, parentKey, values);
    selected = new Set([key]);
    restoreSelection([...selected].map(selectionToken));
    syncAfterEdit();
    if (resource) setStatus(`${resource} 已添加到画布`);
  }
  function deleteSelected() {
    if (!selected.size || selected.has('0')) return;
    if ([...selected].some(isLocked)) { setStatus('请先解锁需要删除的组件',true,true); return; }
    mutate(() => model.remove([...selected]));
    selected.clear(); selected.add('0'); renderAll(); drawSelection();
  }
  function duplicateSelected() {
    if (!model || opening || !skinInfo?.canEdit) return;
    if (!selected.size || selected.has('0')) return;
    const xml = model.copy([...selected]);
    try {
      let anchor = model.nodes.filter(node => selected.has(model.key(node)) && isDisplay(node)).at(-1);
      let parent = layerDisplayParent(anchor) || model.root;
      if (parent.localName === 'Scroller') { anchor = parent; parent = layerDisplayParent(parent) || model.root; }
      const keys = model.paste(xml, model.key(parent), {
        afterKey:model.key(anchor),offsetOnOverlap:true,state:currentState,geometry
      });
      clipboard = model.copy(keys);
      try { localStorage.setItem('exml-editor-clipboard', clipboard); } catch (_) {}
      selected = new Set(keys.map(String)); syncAfterEdit(); renderLayers(); renderInspector();
    } catch (error) { setStatus(error.message, true); }
  }
  function groupSelected() {
    if (!model || opening || !skinInfo?.canEdit) return;
    try {
      const nodes = model.topNodes([...selected]), rows = nodes.map(node => geometry.get(model.key(node)));
      if ([...selected].some(isLocked)) throw Error('请先解锁需要组合的组件');
      if (nodes.length < 2 || rows.some(row => !row)) throw Error('请选择同一容器中至少两个可见组件');
      const parent = rows[0].parentMatrix;
      const needsParentFrame = nodes.some(node => [...node.attributes].some(attr =>
        /^(left|right|top|bottom|horizontalCenter|verticalCenter|percentWidth|percentHeight)(\.|$)|^[xy]\./.test(attr.name) ||
        /^(width|height)(\.|$)/.test(attr.name) && attr.value.trim().endsWith('%')));
      const points = rows.flatMap(row => [[0,0],[row.width,0],[0,row.height],[row.width,row.height]].map(([x,y]) =>
        ExmlGeometry.inversePoint(parent, row.matrix.a*x + row.matrix.c*y + row.matrix.tx, row.matrix.b*x + row.matrix.d*y + row.matrix.ty)));
      const x = needsParentFrame ? 0 : Math.min(...points.map(point => point.x));
      const y = needsParentFrame ? 0 : Math.min(...points.map(point => point.y));
      const width = needsParentFrame ? rows[0].parentWidth : Math.max(...points.map(point => point.x)) - x;
      const height = needsParentFrame ? rows[0].parentHeight : Math.max(...points.map(point => point.y)) - y;
      let key;
      model.commit('组合图层', () => {
        key = model.group([...selected], {x: ExmlGeometry.round(x), y: ExmlGeometry.round(y), width: ExmlGeometry.round(width), height: ExmlGeometry.round(height)});
        if (!needsParentFrame) nodes.forEach((node,index) => model.attributes([model.key(node)], {x: ExmlGeometry.round(rows[index].x-x), y: ExmlGeometry.round(rows[index].y-y)}));
      });
      selected = new Set([String(key)]); syncAfterEdit(); renderLayers(); renderInspector();
    } catch (error) { setStatus(error.message, true); }
  }
  function transformToParent(node, row, matrix) {
    const local = ExmlGeometry.inversePoint(matrix, row.matrix.tx, row.matrix.ty);
    const xAxis = ExmlGeometry.inverseVector(matrix, row.matrix.a, row.matrix.b);
    const yAxis = ExmlGeometry.inverseVector(matrix, row.matrix.c, row.matrix.d);
    const anchorX = Number(commonAttribute(node,'anchorOffsetX')) || 0, anchorY = Number(commonAttribute(node,'anchorOffsetY')) || 0;
    const values = {x: ExmlGeometry.round(local.x + xAxis.x*anchorX + yAxis.x*anchorY),
      y: ExmlGeometry.round(local.y + xAxis.y*anchorX + yAxis.y*anchorY),
      scaleX: ExmlGeometry.round(Math.hypot(xAxis.x,xAxis.y)), scaleY: ExmlGeometry.round(Math.hypot(yAxis.x,yAxis.y)),
      rotation: 0, skewX: ExmlGeometry.round(Math.atan2(-yAxis.x,yAxis.y)*180/Math.PI),
      skewY: ExmlGeometry.round(Math.atan2(xAxis.y,xAxis.x)*180/Math.PI),
      width: row.width, height: row.height, percentWidth: null, percentHeight: null,
      left: null, right: null, top: null, bottom: null, horizontalCenter: null, verticalCenter: null};
    for (const name of ['percentWidth','percentHeight','left','right','top','bottom','horizontalCenter','verticalCenter'])
      values[name] = ExmlGeometry.clearedAttribute(node,name,currentState);
    return values;
  }
  function reparentLayer(keys, targetKey, position = 'inside') {
    if (!model || opening || !skinInfo?.canEdit) return;
    const plan = layerDropPlan(Array.isArray(keys) ? keys : [keys], targetKey, position);
    if (!plan) return;
    const {nodes, parent, before, displayParent} = plan;
    const parentRow = geometry.get(model.key(displayParent));
    const transforms = nodes.map(node => {
      if (layerDisplayParent(node) === displayParent) return {node, values: null};
      const row = geometry.get(model.key(node));
      return {node, values: row && parentRow ? transformToParent(node, row, parentRow.matrix) : undefined};
    });
    if (transforms.some(item => item.values === undefined)) {
      setStatus('请等待组件预览完成后再移动到其他容器', true, true); return;
    }
    const changed = mutate(() => model.commit('移动图层', () => {
      for (const {node, values} of transforms)
        if (values) model.attributes([model.key(node)], values, currentState);
      for (const node of nodes) parent.insertBefore(node, before);
    }));
    if (changed) {
      selected = new Set(nodes.map(node => model.key(node)));
      layerAnchorToken = selectionToken([...selected][0]);
      renderLayers(); renderInspector(); drawSelection(); updatePositionLabel();
    }
  }
  function ungroupSelected() {
    if (!model || opening || !skinInfo?.canEdit) return;
    if ([...selected].some(isLocked)) { setStatus('请先解锁需要取消组合的组件',true,true); return; }
    const keys = [...selected].filter(key => model.node(key)?.localName === 'Group' &&
      model.node(key).namespaceURI === 'http://ns.egret.com/eui');
    if (!keys.length) return;
    const groups = keys.map(key => model.node(key)), children = groups.flatMap(group => model.displayChildren(group));
    const transforms = children.map(node => {
      const group = groups.find(group => model.displayChildren(group).includes(node));
      const row = geometry.get(model.key(node)), groupRow = geometry.get(model.key(group));
      const unchanged = groupRow && groupRow.x === 0 && groupRow.y === 0 && groupRow.rotation === 0 &&
        groupRow.scaleX === 1 && groupRow.scaleY === 1 && groupRow.width === groupRow.parentWidth && groupRow.height === groupRow.parentHeight;
      const values = !unchanged && row && groupRow ? transformToParent(node, row, groupRow.parentMatrix) : null;
      if (values) values.alpha = ExmlGeometry.round(row.alpha * groupRow.alpha);
      return {node, values};
    });
    mutate(() => model.commit('取消组合', () => {
      transforms.forEach(({node,values}) => { if (values) model.attributes([model.key(node)], values, currentState); });
      model.ungroup(groups.map(node => model.key(node)));
    }));
    selected = new Set(children.map(node => model.key(node)).filter(key => key !== null));
    renderAll(); drawSelection();
  }
  function alignmentKeys() {
    return model.topNodes([...selected]).filter(node => node !== model.root && isDisplay(node)).map(node => model.key(node));
  }
  function alignmentAllowed(keys) {
    if (!keys.length) { setStatus('请选择需要对齐的组件', true, true); return false; }
    if (keys.some(isLocked)) { setStatus('请先解锁需要对齐的组件', true, true); return false; }
    if (keys.some(key => !geometry.has(key))) { setStatus('请等待组件预览完成后再对齐', true, true); return false; }
    if (keys.some(key => geometry.get(key).autoLayout || geometry.get(key).parentScroller ||
        model.node(key).parentElement?.localName === 'Scroller')) {
      setStatus('此组件由父容器自动布局控制，请修改父容器的布局属性', true, true); return false;
    }
    return true;
  }
  function alignToParent(kind, keys) {
    if (!model || opening || !skinInfo?.canEdit) return;
    keys = keys || alignmentKeys();
    if (!alignmentAllowed(keys)) return;
    if(context.creator && ['left','right','hcenter','top','bottom','vcenter'].includes(kind)){
      const patches=keys.map(key=>{
        const row=geometry.get(key), box=row.layoutBounds;
        const right=row.parentWidth-box.width,bottom=row.parentHeight-box.height;
        const dx=({left:0,right,hcenter:right/2})[kind],dy=({top:0,bottom,vcenter:bottom/2})[kind];
        return [key,dx==null?{y:row.y+dy-box.y}:{x:row.x+dx-box.x}];
      });
      mutate(()=>model.commit('相对父容器对齐',()=>{
        for(const [key,attrs] of patches)model.attributes([key],attrs,'');
      }));
      return;
    }
    const changed = mutate(() => model.commit('相对父容器对齐', () => {
      for (const key of keys) model.attributes([key],
        ExmlGeometry.alignToParent(model.node(key), geometry.get(key), kind, currentState), currentState);
    }));
    if (changed) setStatus('已相对各自的父容器设置约束');
  }
  function alignSelected(kind) {
    if (!model || opening || !skinInfo?.canEdit) return;
    const keys = alignmentKeys(), spread = kind === 'spread-x' || kind === 'spread-y';
    if (!alignmentAllowed(keys)) return;
    if (!spread && keys.length === 1) { alignToParent(kind, keys); return; }
    if (spread && keys.length < 3) { setStatus('均匀分布需要选择至少三个组件', true, true); return; }
    const parent = model.node(keys[0]).parentElement;
    if (keys.some(key => model.node(key).parentElement !== parent)) {
      setStatus('请选择同一父容器中的组件进行相互对齐或分布', true, true); return;
    }
    if (spread) {
      const axis=kind==='spread-x'?'x':'y';
      const ordered=keys.map(key=>({key,node:model.node(key),row:geometry.get(key)}))
        .sort((a,b)=>a.row[axis]-b.row[axis]);
      const spacing=(ordered.at(-1).row[axis]-ordered[0].row[axis])/(ordered.length-1);
      let position=ordered[0].row[axis],remainder=0;
      const changes=ordered.slice(1,-1).map(({key,node,row})=>{
        const next=Math.round(position+spacing+remainder);
        remainder+=position+spacing-next;position=next;
        const values={};
        // Wing spreads parent-local origins and releases only intermediate
        // nodes' constraints. The two endpoints retain their original XML.
        for (const name of ['left','right','top','bottom','horizontalCenter','verticalCenter'])
          values[name]=ExmlGeometry.clearedAttribute(node,name,currentState);
        for (const coordinate of ['x','y']) if (row[coordinate]!==0) values[coordinate]=row[coordinate];
        for (const [size,percent]of [['width','percentWidth'],['height','percentHeight']]) {
          if (ExmlGeometry.attribute(node,size,currentState)?.trim().endsWith('%')) {
            values[size]=row[size];values[percent]=ExmlGeometry.clearedAttribute(node,percent,currentState);
          }
        }
        values[axis]=next;
        return {key,values};
      });
      const changed=mutate(()=>model.commit('均匀分布组件',()=>{
        for (const {key,values}of changes) model.attributes([key],values,currentState);
      }));
      if (changed) setStatus('已均匀分布所选组件');
      return;
    }
    const boxes = keys.map(key => ({key, bounds: geometry.get(key)?.bounds, row: geometry.get(key)})).filter(item => item.bounds && item.row);
    if (boxes.length < 2) return;
    const left = Math.min(...boxes.map(item => item.bounds.x));
    const right = Math.max(...boxes.map(item => item.bounds.x + item.bounds.width));
    const top = Math.min(...boxes.map(item => item.bounds.y));
    const bottom = Math.max(...boxes.map(item => item.bounds.y + item.bounds.height));
    let xTarget, yTarget;
    if (kind === 'left') xTarget = left;
    if (kind === 'right') xTarget = right;
    if (kind === 'hcenter') xTarget = (left + right) / 2;
    if (kind === 'top') yTarget = top;
    if (kind === 'bottom') yTarget = bottom;
    if (kind === 'vcenter') yTarget = (top + bottom) / 2;
    const changed = mutate(() => model.commit('对齐组件', () => { for (const item of boxes) {
      let dx = 0, dy = 0, box = item.bounds;
      if (['left','right','hcenter'].includes(kind)) dx = kind === 'left' ? left - box.x :
        kind === 'right' ? right - box.x - box.width : xTarget - box.x - box.width / 2;
      if (['top','bottom','vcenter'].includes(kind)) dy = kind === 'top' ? top - box.y :
        kind === 'bottom' ? bottom - box.y - box.height : yTarget - box.y - box.height / 2;
      if (dx || dy) {
        const local = ExmlGeometry.inverseVector(item.row.parentMatrix, dx, dy);
        model.attributes([item.key], ExmlGeometry.move(model.node(item.key), item.row, local.x, local.y, currentState), currentState);
      }
    } }));
    if (changed) setStatus('已对齐所选组件');
  }
  function renderResources(query = '') {
    const target = $('eeResources'), search = query.trim().toLowerCase();
    target.replaceChildren();
    const items = [...new Map([...(editorData?.resources || []), ...allAssets].map(row => [row.name,row])).values()];
    items.filter(row => !row.missing && /\.(png|jpe?g|webp|gif)$/i.test(row.path) &&
      `${row.name} ${row.path}`.toLowerCase().includes(search)).slice(0, 60).forEach(resource => {
      const button = document.createElement('button'); button.className = 'ee-resource'; button.draggable = true;
      button.title = `${resource.name} · ${resource.path}`;
      const image = document.createElement('img'); image.loading = 'lazy';
      image.src = resource.textureUrl || resource.url; image.alt = '';
      const caption = document.createElement('span'); caption.textContent = resource.name;
      button.append(image, caption);
      button.onclick = () => {
        if (selected.size && model.node([...selected][0]).localName === 'Image')
          mutate(() => model.attributes([...selected], {source: resource.name}, currentState));
        else addComponent('Image', null, resource.name);
      };
      button.ondragstart = event => {
        event.dataTransfer.setData('application/x-exml-resource', resource.name);
        event.dataTransfer.setData('application/x-exml-size', JSON.stringify([image.naturalWidth || 80, image.naturalHeight || 60]));
        event.dataTransfer.effectAllowed = 'copy';
      };
      target.append(button);
    });
    if (!target.childElementCount) {
      const note = document.createElement('small'); note.textContent = items.length ? '没有匹配的图片资源' : '当前预览尚未引用图片资源'; target.append(note);
    }
  }
  async function loadPaletteResources() {
    renderResources();
    const details = $('eeResources').closest('details');
    details.ontoggle = async () => {
      if (!details.open || allAssets.length) return;
      await searchPaletteResources();
    };
  }
  async function searchPaletteResources() {
    const ticket = ++resourceTicket, query = $('eeResourceSearch').value;
    try {
      const result = await api(`/api/assets?pack=${encodeURIComponent(context.pack)}&q=${encodeURIComponent(query || '.png')}`);
      if (!editorOpened || ticket !== resourceTicket) return;
      allAssets = result.files.filter(item => /\.(png|jpe?g|webp|gif)$/i.test(item.path))
        .map(item => ({name:item.path, path:item.path, url:scopedUrl('/asset/'+item.path.split('/').map(encodeURIComponent).join('/'))}));
      renderResources(query);
    } catch (error) { if (error.name !== 'AbortError') setStatus(error.message, true); }
  }
  function createContextButton(label, key, action, shortcut = '') {
    const button = document.createElement('button');
    button.textContent = label;
    if (shortcut) { const hint = document.createElement('kbd'); hint.textContent = shortcut; button.append(hint); }
    button.onclick = () => { $('eeContextMenu').hidden = true; action(); };
    $('eeContextMenu').append(button);
  }
  function showContextMenu(x, y) {
    const menu = $('eeContextMenu'); menu.replaceChildren();
    createContextButton('剪切', 'cut', cutSelected, 'Ctrl+X');
    createContextButton('复制', 'copy', copySelected, 'Ctrl+C');
    createContextButton('复制并偏移', 'duplicate', duplicateSelected, 'Ctrl+D');
    createContextButton('粘贴', 'paste', pasteSelected, 'Ctrl+V');
    createContextButton('组合', 'group', groupSelected);
    createContextButton('取消组合', 'ungroup', ungroupSelected);
    createContextButton('删除', 'delete', deleteSelected, 'Del');
    for (const [direction, title] of [['front','置于顶层'],['up','上移一层'],['down','下移一层'],['back','置于底层']])
      createContextButton(title, direction, () => reorder(direction));
    for (const [kind,title] of [['spread-x','水平均匀分布'],['spread-y','垂直均匀分布']])
      createContextButton(title, kind, () => alignSelected(kind));
    menu.hidden = false;
    const bounds=menu.getBoundingClientRect();
    menu.style.left = Math.max(4,Math.min(x,innerWidth-bounds.width-4)) + 'px';
    menu.style.top = Math.max(4,Math.min(y,innerHeight-bounds.height-4)) + 'px';
  }
  function copySelected() {
    if (!model || !selected.size || selected.has('0')) return;
    clipboard = model.copy([...selected]);
    try { localStorage.setItem('exml-editor-clipboard', clipboard); } catch (_) {}
    setStatus('组件已复制');
  }
  function cutSelected() {
    if (!model || !skinInfo?.canEdit || !selected.size || selected.has('0')) return;
    if ([...selected].some(isLocked)) { setStatus('请先解锁需要剪切的组件',true,true); return; }
    copySelected(); deleteSelected();
  }
  function selectAllComponents() {
    if (!model) return;
    selected = new Set(model.displayChildren(model.root).map(node => model.key(node)).filter(key => !isLocked(key)));
    renderLayers(); renderInspector(); drawSelection();
  }
  function pasteSelected() {
    if (!model || opening || !skinInfo?.canEdit) return;
    if (!clipboard) try { clipboard = localStorage.getItem('exml-editor-clipboard') || ''; } catch (_) {}
    if (!clipboard) { setStatus('剪贴板中没有 EXML 组件', true, true); return; }
    try {
      let anchor = model.nodes.filter(node => selected.has(model.key(node)) && isDisplay(node)).at(-1);
      let parent = anchor && anchor !== model.root ? layerDisplayParent(anchor) : model.root;
      if (parent?.localName === 'Scroller') { anchor = parent; parent = layerDisplayParent(parent); }
      parent ||= model.root;
      if (!anchor || anchor === model.root) anchor = model.displayChildren(parent).at(-1);
      const keys = model.paste(clipboard, model.key(parent), {
        afterKey:model.key(anchor),offsetOnOverlap:true,state:currentState,geometry
      });
      clipboard = model.copy(keys);
      try { localStorage.setItem('exml-editor-clipboard', clipboard); } catch (_) {}
      selected = new Set(keys.map(String)); syncAfterEdit();
    } catch (error) { setStatus(error.message, true); }
  }
  function sourceFormat() {
    if (!codeEditor) return;
    const xml = codeEditor.getValue();
    try {
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      if (doc.querySelector('parsererror')) throw Error(doc.querySelector('parsererror').textContent);
      const formatted = formatXml(xml);
      syncSource = true; codeEditor.setValue(formatted); syncSource = false;
      model.source(formatted); syncAfterEdit({source: true});
      setStatus('源码已格式化');
    } catch (error) { setStatus('格式化失败：' + error.message, true); }
  }
  function formatXml(xml) {
    const doc = new DOMParser().parseFromString(xml, 'application/xml'), serializer = new XMLSerializer();
    function formatted(node, depth) {
      const indent = '\t'.repeat(depth);
      if (node.nodeType !== 1 || !node.children.length ||
          [...node.childNodes].some(child => child.nodeType === 4 || child.nodeType === 3 && child.textContent.trim())) {
        return indent + serializer.serializeToString(node);
      }
      const shallow = serializer.serializeToString(node.cloneNode(false));
      const children = [...node.childNodes].filter(child => child.nodeType !== 3 || child.textContent.trim());
      return indent + shallow.replace(/\/>$/, '>') + '\n' + children.map(child => formatted(child,depth+1)).join('\n') +
        '\n' + indent + '</' + node.tagName + '>';
    }
    const declaration = xml.match(/^\s*(<\?xml[^?]*\?>)/)?.[1];
    return (declaration ? declaration+'\n' : '') + [...doc.childNodes].map(node => formatted(node,0)).join('\n');
  }
  function newState() { stateDialog('new'); }
  function stateDialog(action) {
    if (!canEditState()) return;
    const rename = action === 'rename';
    if (rename && !currentState) return;
    $('eeStateDialogTitle').textContent = rename ? '重命名状态' : '新建状态';
    $('eeStateName').value = rename ? currentState : '';
    $('eeStateName').placeholder = '例如 selected';
    $('eeStateSourceField').hidden = $('eeStateInitialField').hidden = rename;
    $('eeStateSource').replaceChildren(
      new Option('复制所有状态的基础界面', ''),
      ...model.states.map(name => new Option('复制状态：' + name, name)),
      new Option('空白状态', '$blank'));
    $('eeStateSource').value = currentState;
    $('eeStateInitial').checked = false;
    $('eeStateDialogError').hidden = true;
    $('eeStateConfirm').onclick = event => {
      event.preventDefault();
      const name = $('eeStateName').value.trim();
      if (!/^[A-Za-z_]\w*$/.test(name)) {
        $('eeStateDialogError').textContent = '状态名称需要以英文字母或下划线开头，后面可使用字母、数字或下划线。';
        $('eeStateDialogError').hidden = false;
        $('eeStateName').focus();
        return;
      }
      try {
        const changed = mutate(() => {
          const source = $('eeStateSource').value;
          const result = rename ? model.renameState(currentState, name) : model.addState(name, {
            source: source === '$blank' ? null : source, start: $('eeStateInitial').checked});
          if (result === false) return false;
          currentState = name;
          $('eeOnlyState').checked = true;
          return result;
        });
        if (!changed && name !== currentState) return;
        renderAll(); $('eeState').value = name; $('eeStateDialog').close();
      } catch (error) {
        $('eeStateDialogError').textContent = error.message;
        $('eeStateDialogError').hidden = false;
      }
    };
    $('eeStateDialog').showModal();
    $('eeStateName').focus();
  }
  function deleteState() {
    if (!canEditState() || !currentState || !window.confirm(`删除状态「${currentState}」、它独有的组件及状态覆盖属性？此操作可以撤销。`)) return;
    const removed = currentState;
    mutate(() => {
      const changed = model.renameState(removed, '');
      currentState = ''; $('eeOnlyState').checked = false;
      return changed;
    });
    renderStates();
  }
  function propertyForNode(node, property) {
    let result = null;
    const group = model.node(animationGroupKey);
    const item = [...(group?.children || [])].find(row => row.localName === 'TweenItem' &&
      row.getAttribute('target') === '{' + node.getAttribute('id') + '}');
    const paths = [...(item?.children || [])].filter(row => ['To','Set','Wait'].includes(row.localName));
    for (const path of paths) {
      if (path.localName === 'Wait') continue;
      const target = path.querySelector('*[x], *[y], *[alpha], *[scaleX], *[scaleY]');
      const properties = path.querySelector('props > *');
      const value = properties?.getAttribute(property);
      if (value !== null && value !== undefined) {
        const parsed = Number(String(value).replace(/[{}]/g, ''));
        if (Number.isFinite(parsed)) result = {time: path.localName === 'To' ? Number(path.getAttribute('duration')) || 0 : 0,
          value: parsed, kind: path.localName};
      }
    }
    return result;
  }
  function animationTracks() {
    const group = model.node(animationGroupKey);
    return [...(group?.children || [])].filter(row => row.localName === 'TweenItem');
  }
  function animationPathRows(item) {
    return [...item.children].filter(row => ['To','Set','Wait'].includes(row.localName));
  }
  function tweenProperties(path) { return [...path.children].find(node => node.localName === 'props')?.children[0]; }
  function animationDuration(item) {
    return animationPathRows(item).reduce((total, path) => total + (path.localName === 'Set' ? 0 : Number(path.getAttribute('duration')) || 0), 0);
  }
  function renderAnimationPanel() {
    const panel = $('eeAnimation');
    panel.replaceChildren();
    const toolbar = document.createElement('div'); toolbar.className = 'ee-animation-toolbar';
    const groupSelect = document.createElement('select'); groupSelect.setAttribute('aria-label', '动画组');
    const groupsList = model.animationGroups();
    groupsList.forEach(group => {
      const option = document.createElement('option'); option.value = model.key(group);
      option.textContent = group.getAttribute('id') || '未命名动画组'; groupSelect.append(option);
    });
    if (!groupsList.some(group => model.key(group) === animationGroupKey)) animationGroupKey = groupsList.length ? model.key(groupsList[0]) : '';
    groupSelect.value = animationGroupKey;
    groupSelect.onchange = () => {
      stopAnimation(); animationGroupKey = groupSelect.value; animationItemKey = ''; animationPathKey = '';
      animationTime = 0; updateAnimationFrame(); renderAnimationPanel();
    };
    toolbar.append(groupSelect);
    const action = (label, iconName, title, callback) => {
      const button = document.createElement('button'); button.className = 'ee-icon'; button.title = title;
      button.setAttribute('aria-label', title); button.append(icon(iconName)); button.onclick = callback; toolbar.append(button);
    };
    action('','plus','新建动画组', () => {
      mutate(() => { animationGroupKey = model.addAnimationGroup(); animationItemKey = ''; animationPathKey = ''; });
    });
    action('','trash-2','删除动画组', () => {
      const group = model.node(animationGroupKey);
      if (group && window.confirm('删除当前动画组及所有动画轨道？')) {
        mutate(() => { model.remove([model.key(group)]); animationGroupKey = ''; animationItemKey = ''; animationPathKey = ''; });
      }
    });
    action('','plus','为所选组件添加轨道', () => {
      try {
        mutate(() => { animationItemKey = model.addAnimationItem(animationGroupKey, [...selected][0] || ''); animationPathKey = ''; });
      } catch (error) { setStatus(error.message, true, true); }
    });
    action('','trash-2','删除所选轨道', () => {
      const item = model.node(animationItemKey);
      if (item) mutate(() => { model.remove([model.key(item)]); animationItemKey = ''; animationPathKey = ''; });
    });
    const play = document.createElement('button'); play.dataset.eeAnimationPlay = '';
    play.title = animationPlaying ? '暂停动画' : '播放动画'; play.setAttribute('aria-label',play.title);
    play.append(icon(animationPlaying ? 'pause' : 'play'));
    play.onclick = () => animationPlaying ? stopAnimation() : playAnimation(); toolbar.append(play);
    const addKey = document.createElement('button'); addKey.textContent = '添加关键帧';
    addKey.onclick = () => addAnimationKeyframe(); toolbar.append(addKey);
    action('','timer','添加等待段', () => addAnimationSegment('Wait'));
    action('','square-dot','添加瞬时设置', () => addAnimationSegment('Set'));
    const time = document.createElement('input'); time.type = 'number'; time.min = '0'; time.step = '50';
    time.value = String(animationTime); time.title = '播放头位置（毫秒）'; time.setAttribute('aria-label', '播放头毫秒');
    time.onchange = () => { animationTime = Math.max(0, Number(time.value) || 0); updateAnimationFrame(); renderAnimationPanel(); };
    toolbar.append(time);
    const allDuration = Math.max(500, ...animationTracks().map(animationDuration));
    const ruler = document.createElement('input'); ruler.type = 'range'; ruler.min = '0'; ruler.max = String(allDuration);
    ruler.step = '10'; ruler.value = String(Math.min(animationTime, allDuration)); ruler.title = '拖动播放头';
    ruler.oninput = () => { animationTime = Number(ruler.value); time.value = ruler.value; updateAnimationFrame(); };
    toolbar.append(ruler); panel.append(toolbar);
    if (!groupsList.length) {
      const empty = document.createElement('div'); empty.className = 'ee-animation-empty';
      empty.textContent = '暂无动画组'; panel.append(empty);
    } else {
      const timeline = document.createElement('div'); timeline.className = 'ee-timeline';
      for (const item of animationTracks()) {
        const row = document.createElement('div'); row.className = 'ee-track';
        const target = (item.getAttribute('target') || '').replace(/[{}]/g, '');
        const caption = document.createElement('button'); caption.textContent = target || '未指定目标';
        caption.title = '选择轨道目标组件'; caption.onclick = () => {
          const key = model.nodes.findIndex(node => node.getAttribute('id') === target);
          if (key >= 0) selectKey(String(key));
          animationItemKey = model.key(item); animationPathKey = ''; renderAnimationPanel();
        };
        row.append(caption);
        const body = document.createElement('div'); body.className = 'ee-track-body';
        let offset = 0;
        for (const path of animationPathRows(item)) {
          const duration = path.localName === 'Set' ? 0 : Number(path.getAttribute('duration')) || 0;
          const block = document.createElement('button'), startTime = offset;
          block.className = 'ee-keyframe' + (model.key(path) === animationPathKey ? ' is-selected' : '');
          block.style.left = (offset / allDuration * 100) + '%';
          block.style.width = Math.max(5, duration / allDuration * 100) + '%';
          block.title = `${path.localName} · ${offset} ms${duration ? ' · ' + duration + ' ms' : ''}`;
          block.textContent = path.localName === 'Wait' ? '' : path.localName;
          block.onclick = () => {
            animationItemKey = model.key(item); animationPathKey = model.key(path); animationTime = startTime;
            updateAnimationFrame(); renderAnimationPanel();
          };
          body.append(block); offset += duration;
        }
        const playhead = document.createElement('div'); playhead.className = 'ee-playhead';
        playhead.style.left = Math.min(100, animationTime / allDuration * 100) + '%'; body.append(playhead);
        row.append(body); timeline.append(row);
      }
      panel.append(timeline);
      if (!animationTracks().length) {
        const empty = document.createElement('div'); empty.className = 'ee-animation-empty';
        empty.textContent = '暂无动画轨道'; panel.append(empty);
      }
    }
    renderKeyframeProperties(panel);
    refreshIcons();
  }
  function renderKeyframeProperties(panel) {
    const path = model.node(animationPathKey);
    if (!path || !['To','Set','Wait'].includes(path.localName)) return;
    const fields = document.createElement('div'); fields.className = 'ee-keyframe-props';
    const property = (name,value,callback,type='number') => {
      const label = document.createElement('label'); label.textContent = name;
      const input = document.createElement('input'); input.type = type; input.value = value; input.title = name;
      input.step = 'any'; input.onchange = () => {
        if (type === 'number' && input.value !== '' && !Number.isFinite(Number(input.value))) return;
        callback(input.value);
      };
      label.append(input); fields.append(label);
    };
    if (path.localName !== 'Set') property('duration',path.getAttribute('duration') || '0', value => {
      if (Number(value) < 0) { setStatus('动画时长不能为负数',true,true); return; }
      mutate(() => model.attributes([model.key(path)],{duration:Number(value) || 0}));
    });
    if (path.localName === 'To') property('ease',path.getAttribute('ease') || '', value =>
      mutate(() => model.attributes([model.key(path)],{ease:value})), 'text');
    const props = tweenProperties(path);
    if (props) for (const name of new Set(['x','y','alpha','scaleX','scaleY','rotation',...[...props.attributes].map(attr=>attr.name)])) {
      property(name,(props.getAttribute(name) || '').replace(/^\{|\}$/g,''), value =>
        mutate(() => model.attributes([model.key(props)],{[name]:value === '' ? null : '{'+value+'}'})));
    }
    const remove = document.createElement('button'); remove.className = 'ee-icon'; remove.title = '删除所选关键帧';
    remove.setAttribute('aria-label',remove.title); remove.append(icon('trash-2'));
    remove.onclick = () => mutate(() => { model.remove([model.key(path)]); animationPathKey = ''; });
    fields.append(remove); panel.append(fields);
  }
  function addAnimationSegment(kind, values = {}) {
    if (!model.node(animationItemKey)) { setStatus('请先选择动画轨道',true,true); return; }
    mutate(() => {
      const item = model.node(animationItemKey);
      model.addAnimationPath(animationItemKey,kind,500,values);
      animationPathKey = model.key(item.lastElementChild);
    });
  }
  function addAnimationKeyframe() {
    const item = model.node(animationItemKey), nodeId = item?.getAttribute('target')?.replace(/[{}]/g, '');
    const targetKey = model.nodes.findIndex(node => node.getAttribute('id') === nodeId);
    if (!item || targetKey < 0) { setStatus('请先选择动画轨道', true, true); return; }
    const node = model.node(String(targetKey)), values = {};
    for (const name of ['x','y','alpha','scaleX','scaleY','rotation']) {
      const value = commonAttribute(node, name);
      if (value !== null && value !== '' && !value.startsWith('{')) values[name] = value;
    }
    addAnimationSegment('To',values);
    setStatus('已添加 Tween 关键帧');
  }
  function animationValue(item, time) {
    const initial = {}, targetId = (item.getAttribute('target') || '').replace(/[{}]/g, '');
    const targetKey = String(model.nodes.findIndex(node => node.getAttribute('id') === targetId));
    const row = animationBase.get(targetKey);
    for (const name of ['x','y','width','height','alpha','scaleX','scaleY','rotation']) if (row) initial[name] = Number(row[name]);
    let cursor = 0, current = {...initial};
    for (const path of animationPathRows(item)) {
      const duration = path.localName === 'Set' ? 0 : Number(path.getAttribute('duration')) || 0;
      if (time < cursor) break;
      if (path.localName === 'Wait' && time < cursor + duration) break;
      const properties = tweenProperties(path);
      const end = {};
      for (const attribute of [...(properties?.attributes || [])]) {
        const value = Number(attribute.value.replace(/[{}]/g, ''));
        if (Number.isFinite(value)) end[attribute.name] = value;
      }
      if (path.localName === 'Set') Object.assign(current, end);
      else if (path.localName === 'To') {
        if (time < cursor + duration) {
          let ratio = duration ? Math.max(0, Math.min(1, (time - cursor) / duration)) : 1;
          const easeName = (path.getAttribute('ease') || '').replace(/[{}]/g,'').split('.').at(-1);
          const ease = undefined;
          if (typeof ease === 'function') ratio = ease(ratio);
          for (const [name, value] of Object.entries(end)) {
            const from = Number.isFinite(current[name]) ? current[name] : value;
            current[name] = from + (value - from) * ratio;
          }
          return {key: targetKey, values: current};
        }
        Object.assign(current, end);
      }
      cursor += duration;
    }
    return {key: targetKey, values: current};
  }
  function updateAnimationFrame() {
    if (!model || !editorData) return;
    const changes = animationTracks().map(item => animationValue(item, animationTime));
    dispatchPreview({type: 'editor-transform', reset: true, changes, report: false, baseSequence:geometrySequence}, location.origin);
  }
  function playAnimation() {
    if (animationPlaying) return;
    if (!animationTracks().length) { setStatus('当前动画组没有动画轨道', true, true); return; }
    animationPlaying = true;
    let previous = performance.now();
    const step = now => {
      if (!animationPlaying) return;
      animationTime += now - previous; previous = now;
      const total = Math.max(1, ...animationTracks().map(animationDuration));
      if (animationTime >= total) animationTime = animationTime % total;
      updateAnimationFrame();
      const timeInput = $('eeAnimation').querySelector('input[type=number]'), ruler = $('eeAnimation').querySelector('input[type=range]');
      if (timeInput) timeInput.value = String(Math.round(animationTime));
      if (ruler) ruler.value = String(animationTime);
      $('eeAnimation').querySelectorAll('.ee-playhead').forEach(element => element.style.left = Math.min(100,animationTime/total*100)+'%');
      animationTimer = requestAnimationFrame(step);
    };
    animationTimer = requestAnimationFrame(step);
    renderAnimationPanel();
  }
  function stopAnimation() {
    animationPlaying = false;
    cancelAnimationFrame(animationTimer);
    const play = $('eeAnimation').querySelector('[data-ee-animation-play]');
    if (play) { play.replaceChildren(icon('play')); play.title = '播放动画'; play.setAttribute('aria-label',play.title); refreshIcons(); }
  }
  async function openNineSlice(keys = [...selected]) {
    if (sliceLoading || $('eeNineDialog').open) return;
    const key = keys[0], node = key && model.node(key), targetModel = model, targetState = currentState;
    if (keys.length !== 1 || !node || node.localName !== 'Image') { setStatus('请选择一个 Image 组件', true, true); return; }
    const target = propertyTarget(keys, 'scale9Grid');
    const source = commonAttribute(node, 'source');
    sliceLoading = true;
    try {
      const preview = await makePreviewPayload();
      const resource = preview.resources.find(row => row.name === source && !row.missing);
      if (!resource) throw Error('当前图片资源缺失，请先选择有效的图片');
      const image = $('eeSlicePreview');
      image.src = resource.textureUrl || resource.url;
      await image.decode();
      if (resource.frame) {
        const f = resource.frame, canvas = document.createElement('canvas');
        canvas.width = f.sourceW || f.w; canvas.height = f.sourceH || f.h;
        canvas.getContext('2d').drawImage(image,f.x,f.y,f.w,f.h,f.offX||0,f.offY||0,f.w,f.h);
        image.src = canvas.toDataURL('image/png');
        await image.decode();
      }
      if (model !== targetModel || currentState !== targetState || !dialog.open) return;
      sliceTarget = target;
      const raw = commonAttribute(node, 'scale9Grid') || '', value = raw.split(',').map(Number);
      const enabled = raw.trim() !== '';
      const left = Math.floor(image.naturalWidth/8), top = Math.floor(image.naturalHeight/8);
      const defaults = [left,top,image.naturalWidth-2*left,image.naturalHeight-2*top];
      sliceGuides = defaults;
      setNineSliceValues(enabled && value.length === 4 ? value : defaults);
      const properties = geometry.get(key)?.properties || {};
      sliceResultSize = {width:Number(properties.width) || image.naturalWidth,
        height:Number(properties.height) || image.naturalHeight};
      $('eeSliceEnabled').checked = enabled;
      $('eeSliceDimensions').textContent = image.naturalWidth + ' × ' + image.naturalHeight;
      $('eeSliceError').hidden = true;
      $('eeNineDialog').showModal();
      fitNineSlice();
      refreshIcons();
    } finally {
      sliceLoading = false;
    }
  }
  function fitNineSlice() {
    const image = $('eeSlicePreview'), viewport = $('eeSliceViewport');
    sliceFitMode = true;
    sliceZoom = Math.max(1/32,Math.min(64,(viewport.clientWidth-48)/image.naturalWidth,
      (viewport.clientHeight-48)/image.naturalHeight));
    sliceOffset = {x:(viewport.clientWidth-image.naturalWidth*sliceZoom)/2,
      y:(viewport.clientHeight-image.naturalHeight*sliceZoom)/2};
    drawNineGrid();
  }
  function zoomNineSlice(next, anchor) {
    const view = $('eeSliceViewport'), previous = sliceZoom, pointerAnchored = !!anchor;
    anchor ||= {x:view.clientWidth/2,y:view.clientHeight/2};
    sliceZoom = Math.max(1/32,Math.min(64,next));
    sliceOffset.x = anchor.x-(anchor.x-sliceOffset.x)*sliceZoom/previous;
    sliceOffset.y = anchor.y-(anchor.y-sliceOffset.y)*sliceZoom/previous;
    sliceFitMode = false;
    if (!pointerAnchored) constrainNineSlicePan();
    drawNineGrid();
  }
  function constrainNineSlicePan() {
    const image = $('eeSlicePreview'), view = $('eeSliceViewport');
    const w = image.naturalWidth*sliceZoom, h = image.naturalHeight*sliceZoom;
    sliceOffset.x = Math.max(Math.min(60,w)-w,Math.min(view.clientWidth-Math.min(60,w),sliceOffset.x));
    sliceOffset.y = Math.max(Math.min(60,h)-h,Math.min(view.clientHeight-Math.min(60,h),sliceOffset.y));
  }
  function setNineSliceValues(values) {
    ['Left','Top','Width','Height'].forEach((part,index) => $('eeSlice'+part).value = String(values[index]));
  }
  function nineSliceValues() {
    return ['Left','Top','Width','Height'].map(part => $('eeSlice'+part).valueAsNumber);
  }
  function validNineSlice(values) {
    const image = $('eeSlicePreview');
    return !values.some(value => !Number.isInteger(value) || value < 0) &&
      values[0]+values[2] <= image.naturalWidth && values[1]+values[3] <= image.naturalHeight;
  }
  function boundedNineSlice(values) {
    const image = $('eeSlicePreview'), next = [];
    for (let axis=0;axis<2;axis++) {
      const size = axis === 0 ? image.naturalWidth : image.naturalHeight;
      const start = Number.isFinite(values[axis]) ? values[axis] : sliceGuides[axis];
      const length = Number.isFinite(values[axis+2]) ? values[axis+2] : sliceGuides[axis+2];
      const a = Math.max(0,Math.min(size,Math.round(start))), b = Math.max(0,Math.min(size,Math.round(start+length)));
      next[axis] = Math.min(a,b); next[axis+2] = Math.abs(b-a);
    }
    return next;
  }
  function moveNineSliceEdge(index, position, base = sliceGuides) {
    const image = $('eeSlicePreview'), axis = index%2, next = [...base];
    const opposite = base[axis]+(index<2 ? base[axis+2] : 0);
    position = Math.max(0,Math.min(axis === 0 ? image.naturalWidth : image.naturalHeight,Math.round(position)));
    next[axis] = Math.min(position,opposite); next[axis+2] = Math.abs(position-opposite);
    if (sliceDrag) sliceDrag.activeEdge = axis+(position>opposite ? 2 : 0);
    setNineSliceValues(next);
    drawNineGrid();
  }
  function endNineSliceDrag(event) {
    if (!sliceDrag || (event && event.pointerId !== sliceDrag.pointerId)) return;
    const {node,pointerId} = sliceDrag;
    sliceDrag = null;
    if (node.hasPointerCapture(pointerId)) node.releasePointerCapture(pointerId);
    $('eeSliceViewport').classList.remove('is-panning');
    $('eeSliceMat').querySelectorAll('.is-dragging').forEach(line => line.classList.remove('is-dragging'));
  }
  function createNineSliceLine(index, axis) {
    const line = document.createElement('div');
    line.className = 'ee-slice-line'; line.dataset.axis = axis; line.dataset.edge = index;
    line.tabIndex = 0; line.setAttribute('role','slider');
    line.setAttribute('aria-orientation',axis === 'x' ? 'horizontal' : 'vertical');
    line.setAttribute('aria-label',['左分割线','上分割线','右分割线','下分割线'][index]);
    line.onkeydown = event => {
      const delta = (axis === 'x' ? {ArrowLeft:-1,ArrowRight:1} : {ArrowUp:-1,ArrowDown:1})[event.key];
      if (!delta) return;
      event.preventDefault(); event.stopPropagation();
      moveNineSliceEdge(index,sliceGuides[index%2]+(index<2 ? 0 : sliceGuides[index%2+2])+delta*(event.shiftKey?10:1));
    };
    line.onpointerdown = event => {
      if (event.button !== 0 || sliceDrag) return;
      event.preventDefault(); event.stopPropagation();
      line.focus({preventScroll:true});
      sliceDrag = {kind:'edge',node:line,pointerId:event.pointerId,index,activeEdge:index,base:[...sliceGuides],
        start:axis === 'x' ? event.clientX : event.clientY};
      line.setPointerCapture(event.pointerId);
      line.classList.add('is-dragging');
    };
    line.onpointermove = event => {
      if (sliceDrag?.node !== line || sliceDrag.pointerId !== event.pointerId) return;
      const {base,start} = sliceDrag, origin = index%2;
      const delta = ((axis === 'x' ? event.clientX : event.clientY)-start)/sliceZoom;
      moveNineSliceEdge(index,base[origin]+(index<2 ? 0 : base[origin+2])+delta,base);
    };
    line.onpointerup = line.onpointercancel = line.onlostpointercapture = endNineSliceDrag;
    $('eeSliceMat').append(line);
    return line;
  }
  function drawNineGrid() {
    const image = $('eeSlicePreview'), view = $('eeSliceViewport'), box = $('eeSliceImage');
    const values = nineSliceValues(), enabled = $('eeSliceEnabled').checked;
    const valid = validNineSlice(values);
    sliceGuides = boundedNineSlice(values);
    $('eeSliceApply').disabled = enabled && !valid;
    $('eeSliceError').hidden = !enabled || valid;
    $('eeSliceError').textContent = '九宫格区域必须在图片范围内，坐标和宽高须为非负整数';
    ['Left','Top','Width','Height'].forEach(part => $('eeSlice'+part).disabled = !enabled);
    box.style.width = image.naturalWidth*sliceZoom+'px'; box.style.height = image.naturalHeight*sliceZoom+'px';
    box.style.transform = `translate(${sliceOffset.x}px,${sliceOffset.y}px)`;
    $('eeSliceZoomValue').textContent = Math.floor(sliceZoom*10000)/100+'%';
    $('eeSliceFit').title = sliceFitMode ? '原始尺寸' : '适应窗口';
    $('eeSliceFit').setAttribute('aria-label','九宫格'+$('eeSliceFit').title);
    $('eeSliceFit').setAttribute('aria-pressed',String(sliceFitMode));
    const [x,y,w,h] = sliceGuides;
    for (const [index,axis,position] of [[0,'x',x],[2,'x',x+w],[1,'y',y],[3,'y',y+h]]) {
      const line = $('eeSliceMat').querySelector(`[data-edge="${index}"]`) || createNineSliceLine(index,axis);
      const screenPosition = sliceOffset[axis]+position*sliceZoom, extent = axis === 'x' ? view.clientWidth : view.clientHeight;
      line.hidden = !enabled || screenPosition < 0 || screenPosition > extent;
      line.classList.toggle('is-dragging',sliceDrag?.kind === 'edge' && sliceDrag.activeEdge === index);
      line.setAttribute('aria-valuenow', String(position));
      line.setAttribute('aria-valuemin','0');
      line.setAttribute('aria-valuemax',String(axis === 'x' ? image.naturalWidth : image.naturalHeight));
      if (axis === 'x') line.style.left = screenPosition+'px'; else line.style.top = screenPosition+'px';
    }
    drawNineResult(enabled && valid ? values : null);
  }
  function drawNineResult(values) {
    const image = $('eeSlicePreview'), canvas = $('eeSliceResult'), ctx = canvas.getContext('2d');
    const width = image.naturalWidth, height = image.naturalHeight;
    const pixelRatio = window.devicePixelRatio || 1, cw = canvas.clientWidth, ch = canvas.clientHeight;
    canvas.width = Math.round(cw*pixelRatio); canvas.height = Math.round(ch*pixelRatio);
    ctx.setTransform(pixelRatio,0,0,pixelRatio,0,0);
    ctx.clearRect(0,0,cw,ch);
    if (!width || !height) return;
    const dstWidth = sliceResultSize.width, dstHeight = sliceResultSize.height;
    const scale = Math.min((cw-24)/dstWidth,(ch-20)/dstHeight);
    ctx.translate((cw-dstWidth*scale)/2,(ch-dstHeight*scale)/2); ctx.scale(scale,scale);
    if (!values) { ctx.drawImage(image,0,0,dstWidth,dstHeight); return; }
    let [x,y,w,h] = values;
    // EUI stretches one pixel for coincident guides and falls back to scaling when the borders cannot fit.
    if (!w) { w = 1; x = Math.min(x,width-1); }
    if (!h) { h = 1; y = Math.min(y,height-1); }
    if (width-w>dstWidth || height-h>dstHeight) { ctx.drawImage(image,0,0,dstWidth,dstHeight); return; }
    const sx = [0,x,x+w,width], sy = [0,y,y+h,height];
    const dx = [0,values[0],dstWidth-(width-x-w),dstWidth], dy = [0,values[1],dstHeight-(height-y-h),dstHeight];
    for (let row=0;row<3;row++) for (let col=0;col<3;col++) {
      const sw=sx[col+1]-sx[col], sh=sy[row+1]-sy[row];
      if (sw>0&&sh>0) ctx.drawImage(image,sx[col],sy[row],sw,sh,dx[col],dy[row],dx[col+1]-dx[col],dy[row+1]-dy[row]);
    }
  }
  function applyNineSlice(value) {
    if (sliceTarget?.apply({scale9Grid:value})) $('eeNineDialog').close();
  }
  function undo() {
    if (!model || opening || !skinInfo?.canEdit || !flushSource()) return;
    const tokens = selectionForHistory(rememberSelection(), Math.max(0, model.cursor - 1));
    if (!model.undo()) return;
    restoreSelection(tokens, false); syncAfterEdit();
  }
  function redo() {
    if (!model || opening || !skinInfo?.canEdit || !flushSource()) return;
    const tokens = selectionForHistory(rememberSelection(), Math.min(model.history.length - 1, model.cursor + 1));
    if (!model.redo()) return;
    restoreSelection(tokens, false); syncAfterEdit();
  }
  function keyboard(event) {
    if(window.station.suspended() || event.target.closest?.('.sv-dock,.sv-tree,.sv-used,.sv-top'))return;
    if (!dialog.open || !editorOpened) return;
    if (docked && !dialog.contains(event.target)) return;
    if (opening) { event.preventDefault(); return; }
    if (document.querySelector('.ee-small-dialog[open]')) return;
    const command = event.ctrlKey || event.metaKey, target = event.target;
    const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement ||
      target.closest('.CodeMirror') || target.isContentEditable;
    if (event.key === 'Escape') {
      if (drag) { cancelDrag(); event.preventDefault(); return; }
      if (!$('eeContextMenu').hidden) $('eeContextMenu').hidden = true;
      else if (!docked) requestClose();
      event.preventDefault(); return;
    }
    if (typing) return;
    if (!skinInfo?.canEdit) return;
    shiftPressed = event.shiftKey;
    if (event.code === 'Space') { spacePressed = true; event.preventDefault(); return; }
    if (command && event.key.toLowerCase() === 's') { event.preventDefault(); save(); return; }
    if (command && event.key.toLowerCase() === 'z' && !event.shiftKey) { event.preventDefault(); undo(); return; }
    if ((command && event.key.toLowerCase() === 'y') || (command && event.shiftKey && event.key.toLowerCase() === 'z')) { event.preventDefault(); redo(); return; }
    if (command && (event.key.toLowerCase() === 'c' || event.key === 'Insert')) { event.preventDefault(); copySelected(); return; }
    if (command && event.key.toLowerCase() === 'a') { event.preventDefault(); selectAllComponents(); return; }
    if ((command && event.key.toLowerCase() === 'x') || (event.shiftKey && event.key === 'Delete')) {
      event.preventDefault(); cutSelected(); return;
    }
    if ((command && event.key.toLowerCase() === 'v') || (event.shiftKey && event.key === 'Insert')) { event.preventDefault(); pasteSelected(); return; }
    if (command && event.key.toLowerCase() === 'd') { event.preventDefault(); duplicateSelected(); return; }
    if (command && event.key.toLowerCase() === 'g') { event.preventDefault(); event.shiftKey ? ungroupSelected() : groupSelected(); return; }
    if (event.altKey && event.shiftKey && ['g','u'].includes(event.key.toLowerCase())) {
      event.preventDefault(); event.key.toLowerCase() === 'g' ? groupSelected() : ungroupSelected(); return;
    }
    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); deleteSelected(); return; }
    if (event.key.toLowerCase() === 'v') { tool = 'select'; $('eeSelectTool').classList.add('is-active'); $('eePanTool').classList.remove('is-active'); }
    if (event.key.toLowerCase() === 'h') { tool = 'pan'; $('eePanTool').classList.add('is-active'); $('eeSelectTool').classList.remove('is-active'); }
    if (event.key.startsWith('Arrow') && selected.size) {
      event.preventDefault();
      const offset = event.shiftKey ? 10 : 1;
      const delta = {ArrowLeft: [-offset,0], ArrowRight: [offset,0], ArrowUp: [0,-offset], ArrowDown: [0,offset]}[event.key];
      const values = model.topNodes([...selected]).map(node => model.key(node)).filter(key => !isLocked(key) && key !== '0').map(key => {
        const row = geometry.get(key);
        if (row?.autoLayout || row?.parentScroller) return null;
        const local = row && ExmlGeometry.inverseVector(row.parentMatrix, ...delta);
        return row && {key, values: ExmlGeometry.move(model.node(key), row, local.x, local.y, currentState)};
      }).filter(Boolean);
      if (!values.length) return;
      mutate(() => model.commit('微调组件位置', () => {
        for (const value of values) model.attributes([value.key], value.values, currentState);
      }));
    }
  }
  function enableDragDrop() {
    overlay.ondragover = event => {
      if (event.dataTransfer.types.includes('application/x-exml-resource') || event.dataTransfer.types.includes('application/x-exml-component')) {
        event.preventDefault(); event.dataTransfer.dropEffect = 'copy';
      }
    };
    overlay.ondrop = event => {
      const resource = event.dataTransfer.getData('application/x-exml-resource');
      const type = event.dataTransfer.getData('application/x-exml-component');
      if (!resource && !type) return;
      event.preventDefault();
      addComponent(type || 'Image', pointerPoint(event), resource);
    };
    for (const button of dialog.querySelectorAll('[data-ee-component]')) {
      button.draggable = true;
      button.ondragstart = event => event.dataTransfer.setData('application/x-exml-component', button.dataset.eeComponent);
      button.onclick = () => addComponent(button.dataset.eeComponent);
    }
  }
  function setInspectorTab(value) {
    inspectorTab = value;
    for (const tab of dialog.querySelectorAll('[data-ee-inspector]')) tab.classList.toggle('is-active', tab.dataset.eeInspector === value);
    renderInspector();
  }
  function reorder(direction) {
    if (!model || !selected.size) return;
    if ([...selected].some(isLocked)) { setStatus('请先解锁需要排列的组件', true, true); return; }
    mutate(() => model.reorder([...selected], direction));
  }
  function renderConflictActions() { $('eeConflict').hidden = false; }

  window.ExmlEditor = {
    get xml(){return editorOpened ? currentXml():null},
    get editingPath(){return skinInfo?.path},
    redraw(){schedulePreview(0)},
    select(key){selectKey(key)},
    save,
    referencePreview(preview) {
      if (!preview || !model || !editorOpened || context?.projectId !== projectId || context?.name !== window.SkinViewerContext().name) return preview;
      return {...preview, skins:preview.skins.map(skin => skin.path === skinInfo?.path ? {...skin, xml:model.xml} : skin)};
    },
    async locateReference(match) {
      const initial = window.SkinViewerContext();
      if (!initial.data?.skins.some(skin => skin.path === match.skinPath)) throw Error('引用皮肤已变更，请重新查看引用');
      if (initial.name !== match.skinName) {
        await openSkin(match.skinName);
      }
      for (let attempt = 0; attempt < 100 && (opening || !panelsReady); attempt++) await new Promise(resolve => setTimeout(resolve, 50));
      if (!model || !panelsReady || context?.projectId !== initial.projectId || context?.name !== match.skinName) throw Error('未能定位图层，请等待皮肤载入后重试');
      const node = match.nodeId ? model.nodes.find(node => node.getAttribute('id') === match.nodeId) : model.node(match.key);
      if (!node || node.localName !== match.tag) throw Error('引用节点已变更，请重新查看引用');
      $('eeLayerSearch').value = '';
      for (let parent = node; parent; parent = parent.parentElement) collapsed.delete(selectionToken(model.key(parent)));
      selectKey(model.key(node));
      revealInPanel($('eeLayers'), $('eeLayers').querySelector('.ee-layer.is-selected'));
      setStatus('已定位：' + match.attribute + ' · 隐藏或状态专用节点可能不在当前画面显示');
    },
    open,
    get inline() { return docked; },
      get hasUnsavedChanges() { return saving || (editorOpened && isDirty()); },
    loadViewer,
    setSkinFamily,
    prepareFamilySwitch,
    invalidateFamily: clearFamilyViews,
    refreshResources(preview) {
      clearFamilyViews();
      if (!editorOpened || !context || preview.projectId !== context.projectId ||
          preview.pack !== context.pack || preview.name !== context.name) return;
      // Keep the live EXML model, state, selection and unsaved edits. The fresh
      // preview supplies current image URLs and modification metadata.
      context = {...context, data: preview};
      schedulePreview(0);
    },
    beforeSkinChange,
    resetViewer,
    updateEntry,
    beforeNavigate() { return !dialog.open || requestClose(false); },
    get opened() { return dialog.open; }
  };
  function updateEntry() {
    const current = window.SkinViewerContext();
    const root = current.data?.skins?.at(-1);
    $('editExml').hidden = !current.name || !root || !(window.WorkSession?.user?.role === 'admin' || root.canEdit === true);
    $('editExml').disabled = opening;
  }

  $('editExml').onclick = () => open();
  $('eeClose').onclick = requestClose;
  dialog.addEventListener('cancel', event => { event.preventDefault(); requestClose(); });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) requestClose();
  });
  $('eeSave').onclick = save;
  $('eeExportSkin').onclick = exportSkin;
  $('eeHomeReload').onclick = () => {
    if (!model || opening || saving) return;
    schedulePreview(0);
  };
  $('eeUndo').onclick = undo;
  $('eeRedo').onclick = redo;
  $('eeReloadLatest').onclick = reloadLatest;
  $('eeKeepDraft').onclick = () => { $('eeConflict').hidden = true; setStatus('草稿仍保存在此浏览器'); };
  dialog.querySelectorAll('[data-ee-inspector]').forEach(button => button.onclick = () => setInspectorTab(button.dataset.eeInspector));
  dialog.querySelectorAll('[data-ee-order]').forEach(button => button.onclick = () => reorder(button.dataset.eeOrder));
  dialog.querySelectorAll('[data-ee-align]').forEach(button => button.onclick = () => alignSelected(button.dataset.eeAlign));
  $('eeLayerSearch').oninput = renderLayers;
  $('eeFileSearch').oninput = renderFiles;
  $('eeResourceSearch').oninput = () => {
    renderResources($('eeResourceSearch').value);
    clearTimeout(resourceTimer);
    resourceTimer = setTimeout(searchPaletteResources, 250);
  };
  $('eeGrid').onclick = () => { grid = !grid; $('eeGrid').setAttribute('aria-pressed', String(grid)); $('eeGridLayer').style.display = grid ? 'block' : 'none'; };
  $('eeSnap').onclick = () => { snap = !snap; $('eeSnap').setAttribute('aria-pressed', String(snap)); setStatus(snap ? '吸附已开启' : '吸附已关闭'); };
  $('eeSelectTool').onclick = () => { tool = 'select'; $('eeSelectTool').classList.add('is-active'); $('eePanTool').classList.remove('is-active'); };
  $('eePanTool').onclick = () => { tool = 'pan'; $('eePanTool').classList.add('is-active'); $('eeSelectTool').classList.remove('is-active'); };
  $('eeZoom').onchange = () => setZoom($('eeZoom').value === 'fit' ? -1 : Number($('eeZoom').selectedOptions[0].dataset.scale || $('eeZoom').value));
  $('eeZoomIn').onclick = () => setZoom(zoom * 1.2);
  $('eeZoomOut').onclick = () => setZoom(zoom / 1.2);
  $('eeZoomRestore').onclick = () => { $('eeZoom').value = 'fit'; fitArtboard(); };
  $('eeViewport').addEventListener('scroll', () => { drawRulers(); updatePositionLabel(); });
  $('eeViewport').addEventListener('wheel', event => {
    if (docked) { event.preventDefault(); return; }
    if (event.ctrlKey || event.metaKey) { event.preventDefault(); setZoom(zoom * (event.deltaY < 0 ? 1.1 : 1 / 1.1)); }
  }, {passive: false});
  $('eeState').onchange = () => selectState($('eeState').value);
  $('eeAddState').onclick = newState;
  $('eeStateCancel').onclick = () => $('eeStateDialog').close();
  $('eeRenameState').onclick = () => stateDialog('rename');
  $('eeStartState').onclick = () => {
    if (!canEditState() || !currentState) return;
    mutate(() => model.setStartState(model.root.getAttribute('currentState') === currentState ? '' : currentState));
  };
  $('eeDeleteState').onclick = deleteState;
  $('eeAllStates').onclick = () => selectState('');
  $('eeStatePrevious').onclick = () => $('eeStateTabs').scrollBy({left: -Math.max(120, $('eeStateTabs').clientWidth * .8), behavior: 'smooth'});
  $('eeStateNext').onclick = () => $('eeStateTabs').scrollBy({left: Math.max(120, $('eeStateTabs').clientWidth * .8), behavior: 'smooth'});
  $('eeStateTabs').addEventListener('scroll', updateStateOverflow);
  $('eeStateTabs').addEventListener('wheel', event => {
    const tabs = $('eeStateTabs');
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX) && tabs.scrollWidth > tabs.clientWidth + 1) {
      event.preventDefault(); tabs.scrollLeft += event.deltaY;
    }
  }, {passive: false});
  new ResizeObserver(updateStateOverflow).observe($('eeStateTabs'));
  $('eeOnlyState').onchange = () => {
    const only = $('eeOnlyState').checked;
    selectState(only ? currentState : '', {only});
    schedulePreview(0);
  };
  $('eeStateTabs').onkeydown = event => {
    const tabs = [...$('eeStateTabs').querySelectorAll('[role="tab"]')];
    const index = tabs.indexOf(event.target);
    if (index < 0 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 :
      (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    tabs[next].click();
    tabs[next].focus({preventScroll: true});
    revealStateTab(tabs[next]);
  };
  $('eeFormat').onclick = sourceFormat;
  $('eeScale9').onclick = () => openNineSlice().catch(error => setStatus(error.message, true));
  ['eeSliceLeft','eeSliceTop','eeSliceWidth','eeSliceHeight'].forEach(id => $(id).oninput = drawNineGrid);
  $('eeSliceApply').onclick = () => {
    if (!$('eeSliceEnabled').checked) { applyNineSlice(''); return; }
    const values = nineSliceValues();
    if (validNineSlice(values)) applyNineSlice(values.join(','));
  };
  $('eeSliceEnabled').onchange = () => { endNineSliceDrag(); drawNineGrid(); };
  $('eeSliceZoomOut').onclick = () => zoomNineSlice(sliceZoom/2);
  $('eeSliceZoomIn').onclick = () => zoomNineSlice(sliceZoom*2);
  $('eeSliceFit').onclick = () => sliceFitMode ? zoomNineSlice(1) : fitNineSlice();
  $('eeSliceViewport').onwheel = event => {
    event.preventDefault();
    if (sliceDrag || !event.deltaY) return;
    const rect = $('eeSliceViewport').getBoundingClientRect();
    zoomNineSlice(sliceZoom*(event.deltaY<0 ? 20/19 : .95),{x:event.clientX-rect.left,y:event.clientY-rect.top});
  };
  $('eeSliceViewport').onpointerdown = event => {
    if (event.button !== 0 || sliceDrag || event.target.closest('.ee-slice-line')) return;
    event.preventDefault();
    const view = $('eeSliceViewport');
    sliceDrag = {kind:'pan',node:view,pointerId:event.pointerId,x:event.clientX,y:event.clientY,offset:{...sliceOffset}};
    view.setPointerCapture(event.pointerId);
    view.classList.add('is-panning');
  };
  $('eeSliceViewport').onpointermove = event => {
    if (sliceDrag?.kind !== 'pan' || sliceDrag.pointerId !== event.pointerId) return;
    sliceOffset = {x:sliceDrag.offset.x+event.clientX-sliceDrag.x,y:sliceDrag.offset.y+event.clientY-sliceDrag.y};
    sliceFitMode = false;
    constrainNineSlicePan(); drawNineGrid();
  };
  $('eeSliceViewport').onpointerup = $('eeSliceViewport').onpointercancel =
    $('eeSliceViewport').onlostpointercapture = endNineSliceDrag;
  new ResizeObserver(() => {
    if (!$('eeNineDialog').open || sliceDrag) return;
    if (sliceFitMode) fitNineSlice(); else { constrainNineSlicePan(); drawNineGrid(); }
  }).observe($('eeSliceViewport'));
  $('eeNineDialog').addEventListener('close', () => { endNineSliceDrag(); sliceTarget = null; });
  $('eeSliceClear').onclick = () => applyNineSlice('');
  $('eeSliceCancel').onclick = () => $('eeNineDialog').close();
  function togglePanel(name) {
    const show = !dialog.classList.contains(name);
    dialog.classList.remove('ee-show-left', 'ee-show-layers', 'ee-show-right');
    if (show) dialog.classList.add(name);
  }
  $('eeLeftToggle').onclick = () => togglePanel('ee-show-left');
  $('eeLayersToggle').onclick = () => togglePanel('ee-show-layers');
  $('eeRightToggle').onclick = () => togglePanel('ee-show-right');
  $('eeScale9').disabled = false;
  overlay.addEventListener('pointerdown', pointerDown);
  overlay.addEventListener('pointermove', pointerMove);
  overlay.addEventListener('pointerup', pointerUp);
  overlay.addEventListener('pointercancel', cancelDrag);
  overlay.addEventListener('contextmenu', event => {
    event.preventDefault();
    if (!model || opening) return;
    const point = pointerPoint(event), id = ++hitSequence;
    canvasContextHit = {id,x:event.clientX,y:event.clientY};
    dispatchPreview({type:'editor-hit-test',x:point.x,y:point.y,requestId:id,
      excludedKeys:lockedKeys(),tolerance:5/zoom},location.origin);
  });
  $('eeContextMenu').hidden = true;
  document.addEventListener('pointerdown', event => {
    if (!event.target.closest('#eeContextMenu') && !event.target.closest('.ee-layer')) $('eeContextMenu').hidden = true;
  });

  window.addEventListener('keydown', keyboard);
  window.addEventListener('keyup', event => {
    if (event.key === 'Shift') shiftPressed = false;
    if (event.code === 'Space') spacePressed = false;
  });
  window.addEventListener('blur', () => { spacePressed = false; shiftPressed = false; cancelDrag(); });
  window.addEventListener('beforeunload', event => {
    if (!editorOpened || !isDirty()) return;
    saveLocalDraft();
    if (hasNewEdits()) { event.preventDefault(); event.returnValue = ''; }
  });
  window.addEventListener('resize', () => {
    if (!dialog.open || drag || $('eeZoom').value !== 'fit') return;
    inlineZoom = null;
    fitArtboard();
    if (docked && artboard.style.visibility !== 'hidden') inlineZoom = zoom;
  });
  new ResizeObserver(() => {
    if (dialog.open && !drag && $('eeZoom').value === 'fit') fitArtboard();
  }).observe(viewport);
  window.addEventListener('exml-saved', () => { allAssets = []; clearFamilyViews(); });
  enableDragDrop();
})();
