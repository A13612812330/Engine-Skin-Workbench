/* The XML DOM is authoritative; preview-only IDs never enter saved documents. */
(() => {
  'use strict';
  const EUI = 'http://ns.egret.com/eui';
  const WING = 'http://ns.egret.com/wing';
  const displayTypes = new Set(['Skin', 'Group', 'Image', 'Label', 'Button', 'BitmapLabel',
    'CheckBox', 'RadioButton', 'ToggleButton', 'TextInput', 'TextArea', 'Scroller', 'List',
    'DataGroup', 'ItemRenderer', 'Component', 'Rect', 'ProgressBar', 'HSlider', 'VSlider',
    'HScrollBar', 'VScrollBar', 'TabBar', 'Panel', 'TitleWindow', 'HGroup', 'VGroup']);
  const names = value => [...new Set((value || '').split(',').map(name => name.trim()).filter(Boolean))];
  const isDisplay = node => !!node && (node.namespaceURI === EUI && displayTypes.has(node.localName) ||
    node.namespaceURI && node.namespaceURI !== EUI && node.namespaceURI !== WING &&
    node.namespaceURI !== 'egret.tween.*' && /^[A-Z_]/.test(node.localName));
  function renameBinding(value, mapping) {
    if (!value.trimStart().startsWith('{') || !mapping.size) return value;
    // IDs are binding roots, not quoted text or members such as other.panel.
    return value.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[A-Za-z_$][\w$]*/g,
      (token, offset) => {
        if (!mapping.has(token)) return token;
        const before = value.slice(0, offset).trimEnd(), after = value.slice(offset + token.length).trimStart();
        if (after.startsWith(':') || (before.endsWith('.') && !/\bthis\s*\.\s*$/.test(before))) return token;
        return mapping.get(token);
      });
  }
  function renameReferences(node, mapping) {
    for (const attr of [...node.attributes]) {
      if (attr.name === 'target' && mapping.has(attr.value)) node.setAttribute(attr.name, mapping.get(attr.value));
      else if (attr.value.trimStart().startsWith('{')) node.setAttribute(attr.name, renameBinding(attr.value, mapping));
    }
    for (const child of node.childNodes) {
      if ((child.nodeType === 3 || child.nodeType === 4) && child.data.trimStart().startsWith('{'))
        child.data = renameBinding(child.data, mapping);
    }
  }
  function renameElement(node, localName) {
    const replacement = node.ownerDocument.createElementNS(node.namespaceURI,
      (node.prefix ? node.prefix + ':' : '') + localName);
    for (const attribute of [...node.attributes]) {
      replacement.setAttributeNS(attribute.namespaceURI, attribute.name, attribute.value);
    }
    while (node.firstChild) replacement.append(node.firstChild);
    node.replaceWith(replacement);
    return replacement;
  }
  function parse(xml) {
    if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(xml)) throw Error('不支持 DTD 或实体声明');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const error = doc.querySelector('parsererror');
    if (error) throw Error(error.textContent.trim());
    if (doc.documentElement.localName !== 'Skin') throw Error('根节点必须是 Skin');
    const ids = new Set();
    for (const node of doc.getElementsByTagName('*')) {
      const id = node.getAttribute('id');
      if (id && ids.has(id)) throw Error('组件 ID 重复：' + id);
      if (id) ids.add(id);
    }
    return doc;
  }
  class ExmlDocument {
    static contentKey(xml) {
      const doc = parse(xml.replace(/^\uFEFF?\s*<\?xml\s[^?]*\?>\s*/i, ''));
      return new XMLSerializer().serializeToString(doc).trim();
    }
    constructor(xml) {
      this.history = [{xml, label: '打开文件'}];
      this.cursor = 0;
      this.load(xml);
    }
    load(xml) {
      this.doc = parse(xml);
      this.xml = xml;
      this.nodes = [...this.doc.getElementsByTagName('*')];
    }
    node(key) { return key !== null && key !== undefined && key !== '' ? this.nodes[Number(key)] : undefined; }
    key(node) { const index = this.nodes.indexOf(node); return index < 0 ? null : String(index); }
    get root() { return this.doc.documentElement; }
    stateList() {
      return [...this.root.children].find(node =>
        node.namespaceURI === this.root.namespaceURI && node.localName === 'states');
    }
    stateNodes(root = this.root) {
      const result = [];
      const visit = node => {
        result.push(node);
        for (const child of node.children) {
          if (child.namespaceURI === WING ||
              (child.localName === 'Skin' && child.namespaceURI === this.root.namespaceURI)) continue;
          visit(child);
        }
      };
      visit(root);
      return result;
    }
    get states() {
      const declarations = [...(this.stateList()?.children || [])].filter(node =>
        node.namespaceURI === this.root.namespaceURI && node.localName === 'State');
      const declared = [...new Set(declarations.map(node => (node.getAttribute('name') || '').trim()).filter(Boolean))];
      return declared.length ? declared : names(this.root.getAttribute('states'));
    }
    addState(name, options = {}) {
      if (!/^[A-Za-z_]\w*$/.test(name) || this.states.includes(name)) throw Error('状态名称需为未使用的英文标识符');
      const source = options.source === undefined ? '' : options.source;
      if (source !== null && source !== '' && !this.states.includes(source)) throw Error('复制来源状态不存在');
      return this.commit('新建状态', () => {
        const root = this.root, stateList = this.stateList(), previousStates = this.states;
        const nodes = this.stateNodes();
        const usedIds = new Set(this.nodes.map(node => node.getAttribute('id')).filter(Boolean));
        const cloneProperty = node => {
          let copy = node.cloneNode(true);
          const mapping = new Map();
          for (let child of this.stateNodes(copy)) {
            if (child.localName.endsWith('.' + source)) {
              const replacement = renameElement(child, child.localName.slice(0, -source.length) + name);
              if (child === copy) copy = replacement;
              child = replacement;
            }
            for (const attribute of [...child.attributes]) {
              if (attribute.name.endsWith('.' + source)) {
                child.setAttribute(attribute.name.slice(0, -source.length) + name, attribute.value);
              }
            }
            for (const attribute of ['includeIn', 'excludeFrom']) {
              const values = names(child.getAttribute(attribute));
              if (values.includes(source)) child.setAttribute(attribute, [...values, name].join(','));
            }
          }
          const copiedNodes = [copy, ...copy.getElementsByTagName('*')];
          for (const child of copiedNodes) {
            const id = child.getAttribute('id');
            if (!id) continue;
            const base = id + '_' + name;
            let next = base, index = 2;
            while (usedIds.has(next)) next = base + '_' + index++;
            usedIds.add(next);
            mapping.set(id, next);
            child.setAttribute('id', next);
          }
          for (const child of copiedNodes) {
            renameReferences(child, mapping);
          }
          node.after(copy);
        };
        if (source === null) {
          // Existing content keeps its current memberships; the new state starts
          // without root display elements, including explicit elementsContent.
          const hide = parent => {
            for (const child of parent.children) {
              if (child === stateList || child.namespaceURI === WING) continue;
              if (child.localName === 'elementsContent' || child.localName === 'Array') {
                hide(child);
              } else if (/^[A-Z_]/.test(child.localName) && child.localName !== 'Skin' &&
                         !child.hasAttribute('includeIn')) {
                child.setAttribute('excludeFrom', [...names(child.getAttribute('excludeFrom')), name].join(','));
              }
            }
          };
          hide(root);
        } else {
          for (const node of nodes) {
            if (source) {
              for (const attribute of [...node.attributes]) {
                if (attribute.name.endsWith('.' + source)) {
                  node.setAttribute(attribute.name.slice(0, -source.length) + name, attribute.value);
                }
              }
              if (node !== root && node.localName.endsWith('.' + source)) {
                cloneProperty(node);
              }
            }
            for (const attribute of ['includeIn', 'excludeFrom']) {
              if (!node.hasAttribute(attribute)) continue;
              const values = names(node.getAttribute(attribute));
              if ((source && values.includes(source)) || (!source && attribute === 'excludeFrom')) {
                node.setAttribute(attribute, [...values, name].join(','));
              }
            }
          }
        }
        if (stateList) {
          const prefix = stateList.prefix || this.root.prefix;
          const state = this.doc.createElementNS(root.namespaceURI, (prefix ? prefix + ':' : '') + 'State');
          state.setAttribute('name', name);
          stateList.append(state);
        } else {
          root.setAttribute('states', [...previousStates, name].join(','));
        }
        if (options.start) root.setAttribute('currentState', name);
      });
    }
    setStartState(name) {
      if (name && !this.states.includes(name)) throw Error('初始状态不存在');
      return this.commit('设置初始状态', () => {
        if (name) this.root.setAttribute('currentState', name);
        else this.root.removeAttribute('currentState');
      });
    }
    get prefix() {
      return this.namespacePrefix(EUI, 'e');
    }
    namespacePrefix(namespace, preferred) {
      const existing = this.root.lookupPrefix(namespace);
      if (existing) return existing;
      let prefix = preferred, index = 2;
      while (this.root.lookupNamespaceURI(prefix)) prefix = preferred + index++;
      this.root.setAttributeNS('http://www.w3.org/2000/xmlns/', 'xmlns:' + prefix, namespace);
      return prefix;
    }
    commit(label, operation) {
      if (this.inTransaction) {
        operation();
        this.nodes = [...this.doc.getElementsByTagName('*')];
        return true;
      }
      const previous = this.xml;
      const previousContent = new XMLSerializer().serializeToString(this.doc);
      try {
        this.inTransaction = true;
        operation();
        const xml = new XMLSerializer().serializeToString(this.doc);
        parse(xml);
        if (xml === previousContent) return false;
        if (xml === previous) return false;
        this.history.splice(this.cursor + 1);
        this.history.push({xml, label});
        if (this.history.length > 150) this.history.shift();
        this.cursor = this.history.length - 1;
        this.xml = xml;
        this.nodes = [...this.doc.getElementsByTagName('*')];
        return true;
      } catch (error) { this.load(previous); throw error; }
      finally { this.inTransaction = false; }
    }
    source(xml) {
      const doc = parse(xml);
      if (xml === this.xml) return false;
      this.history.splice(this.cursor + 1);
      this.history.push({xml, label: '编辑源码'});
      if (this.history.length > 150) this.history.shift();
      this.cursor = this.history.length - 1;
      this.doc = doc;
      this.xml = xml;
      this.nodes = [...doc.getElementsByTagName('*')];
      return true;
    }
    undo() { if (!this.cursor) return false; this.load(this.history[--this.cursor].xml); return true; }
    redo() { if (this.cursor >= this.history.length - 1) return false; this.load(this.history[++this.cursor].xml); return true; }
    attributes(keys, values, state = '') {
      return this.commit('修改属性', () => {
        const renamedIds = new Map();
        for (const key of keys) {
          const node = this.node(key);
          for (const [name, value] of Object.entries(values)) {
            if (!/^[A-Za-z_][\w.-]*$/.test(name) || name === 'xmlns') throw Error('属性名称无效');
            const attr = state && !name.includes('.') && !['id', 'states', 'includeIn', 'excludeFrom', 'class'].includes(name) ? name + '.' + state : name;
            if (attr === 'id' && value !== '' && value !== null) {
              const previousId = node.getAttribute('id');
              if (previousId && previousId !== String(value)) renamedIds.set(previousId, String(value));
            }
            if (value === '' || value === null) node.removeAttribute(attr);
            else node.setAttribute(attr, String(value));
          }
        }
        if (renamedIds.size) {
          for (const node of this.nodes) renameReferences(node, renamedIds);
        }
      });
    }
    topNodes(keys) {
      const chosen = new Set(keys.map(key => this.node(key)).filter(Boolean));
      // Wing keeps selections in display depth order, independent of click order.
      const selected = this.nodes.filter(node => chosen.has(node));
      return selected.filter(node => !selected.some(other => other !== node && other.contains(node)));
    }
    displayChildren(parent) {
      const result = [];
      for (const child of parent?.children || []) {
        if (isDisplay(child)) result.push(child);
        else if (child.namespaceURI === EUI &&
          (child.localName.split('.')[0] === 'elementsContent' || child.localName === 'Array'))
          result.push(...this.displayChildren(child));
      }
      return result;
    }
    remove(keys) {
      return this.commit('删除组件', () => {
        const removed = this.topNodes(keys).filter(node => node !== this.root);
        const ids = new Set(removed.flatMap(node => [node,...node.getElementsByTagName('*')]).map(node => node.getAttribute('id')).filter(Boolean));
        removed.forEach(node => node.remove());
        for (const node of this.nodes) {
          if (node.localName === 'TweenItem' && ids.has((node.getAttribute('target') || '').replace(/^\{|\}$/g,''))) node.remove();
        }
      });
    }
    insert(type, parentKey, attributes = {}) {
      let added;
      this.commit('添加 ' + type, () => {
        const parent = this.node(parentKey) || this.root;
        const prefix = this.prefix;
        added = this.doc.createElementNS(EUI, prefix + ':' + (['HGroup','VGroup'].includes(type) ? 'Group' : type));
        for (const [key, value] of Object.entries(attributes)) added.setAttribute(key, String(value));
        if (['HGroup','VGroup'].includes(type)) {
          const layout = this.doc.createElementNS(EUI, prefix + ':layout');
          layout.append(this.doc.createElementNS(EUI, prefix + ':' + (type === 'HGroup' ? 'HorizontalLayout' : 'VerticalLayout')));
          added.append(layout);
        }
        parent.appendChild(added);
      });
      return this.key(added);
    }
    copy(keys) {
      const wrapper = this.root.cloneNode(false);
      for (const attr of [...wrapper.attributes]) if (!attr.name.startsWith('xmlns')) wrapper.removeAttributeNode(attr);
      for (const node of this.topNodes(keys)) if (node !== this.root) wrapper.append(node.cloneNode(true));
      return new XMLSerializer().serializeToString(wrapper);
    }
    paste(xml, parentKey, options = {}) {
      const imported = parse(xml), added = [];
      this.commit('粘贴组件', () => {
        const parent = this.node(parentKey) || this.root;
        const after = this.node(options.afterKey);
        const anchor = this.displayChildren(parent).includes(after) ? after : null;
        const destination = anchor?.parentElement || parent;
        const before = anchor?.nextSibling || null;
        // Keep geometry keyed by the DOM node: inserting changes the numeric keys.
        const rows = new Map(this.nodes.map(node => [node, options.geometry?.get(this.key(node))]));
        const sourceRows = new Map([...imported.documentElement.children].map(node => {
          const id = node.getAttribute('id');
          const source = this.nodes.find(other => other.namespaceURI === node.namespaceURI &&
            other.localName === node.localName && (id ? other.getAttribute('id') === id : other.isEqualNode(node)));
          return [node, rows.get(source)];
        }));
        const property = (node, name) => {
          const stateName = options.state ? name + '.' + options.state : '';
          const raw = stateName && node.hasAttribute(stateName) ? node.getAttribute(stateName) : node.getAttribute(name);
          const row = rows.get(node), measured = row?.properties?.[name] ?? row?.[name];
          if (raw !== null) {
            const number = Number(raw);
            // Wing compares declared percentage/binding values as strings.
            return raw.trim() && !Number.isNaN(number) ? number : raw === 'NaN' ? NaN : raw;
          }
          return Number.isFinite(measured) ? measured : ['x','y'].includes(name) ? 0 : NaN;
        };
        const ids = new Set(this.nodes.map(n => n.getAttribute('id')).filter(Boolean));
        const mapping = new Map();
        for (const node of [...imported.getElementsByTagName('*')].slice(1)) {
          const id = node.getAttribute('id');
          if (!id) continue;
          let next = id;
          for (let count = 2; ids.has(next); count++) next = id + '_' + count;
          ids.add(next); mapping.set(id, next); node.setAttribute('id', next);
        }
        for (const node of [...imported.getElementsByTagName('*')].slice(1)) {
          renameReferences(node, mapping);
        }
        for (const node of [...imported.documentElement.children]) {
          const copy = this.doc.importNode(node, true);
          destination.insertBefore(copy, before); added.push(copy);
          rows.set(copy, sourceRows.get(node));
          if (options.offsetOnOverlap && this.displayChildren(parent).some(other =>
            other !== copy && other.namespaceURI === copy.namespaceURI && other.localName === copy.localName &&
            ['x','y','width','height'].every(name => property(other,name) === property(copy,name)))) {
            // Wing makes one +10 move, even when that position is also occupied.
            for (const name of ['x','y']) {
              const value = property(copy,name);
              // Keep our preserved state declarations from overriding the move.
              if (Number.isFinite(value))
                copy.setAttribute(options.state ? name + '.' + options.state : name, String(value + 10));
            }
          }
        }
      });
      return added.map(node => this.key(node));
    }
    reorder(keys, direction) {
      if (!['front', 'back', 'up', 'down'].includes(direction)) throw Error('未知的图层顺序');
      return this.commit('调整图层', () => {
        const selected = new Set(this.topNodes(keys).filter(node => node !== this.root && isDisplay(node)));
        for (const parent of new Set([...selected].map(node => node.parentNode))) {
          const original = [...parent.children].filter(isDisplay), ordered = [...original];
          if (direction === 'front') ordered.sort((a, b) => Number(selected.has(a)) - Number(selected.has(b)));
          else if (direction === 'back') ordered.sort((a, b) => Number(selected.has(b)) - Number(selected.has(a)));
          else if (direction === 'up') {
            for (let index = ordered.length - 2; index >= 0; index--) {
              if (selected.has(ordered[index]) && !selected.has(ordered[index + 1]))
                [ordered[index], ordered[index + 1]] = [ordered[index + 1], ordered[index]];
            }
          } else {
            for (let index = 1; index < ordered.length; index++) {
              if (selected.has(ordered[index]) && !selected.has(ordered[index - 1]))
                [ordered[index], ordered[index - 1]] = [ordered[index - 1], ordered[index]];
            }
          }
          if (ordered.every((node, index) => node === original[index])) continue;
          // Only replace display slots; layout/state/declaration elements stay put.
          const slots = original.map(node => {
            const slot = this.doc.createComment('');
            parent.insertBefore(slot, node);
            return slot;
          });
          original.forEach(node => node.remove());
          slots.forEach((slot, index) => slot.replaceWith(ordered[index]));
        }
      });
    }
    reparent(key, parentKey, beforeKey = null) {
      return this.commit('移动图层', () => {
        const node = this.node(key), parent = this.node(parentKey);
        if (!node || !parent || node === this.root || node === parent || node.contains(parent)) throw Error('不能将图层移动到此位置');
        if (beforeKey && this.node(beforeKey)?.parentNode === parent) parent.insertBefore(node, this.node(beforeKey));
        else parent.append(node);
      });
    }
    group(keys, attributes = {}) {
      let group;
      this.commit('组合图层', () => {
        const nodes = this.topNodes(keys).filter(node => node !== this.root && isDisplay(node));
        if (nodes.length < 2 || nodes.some(node => node.parentNode !== nodes[0].parentNode)) throw Error('组合需要选择同一容器内的至少两个图层');
        const parent = nodes[0].parentNode;
        group = this.doc.createElementNS(EUI, this.prefix + ':Group');
        for (const [name, value] of Object.entries(attributes)) group.setAttribute(name, String(value));
        // A group occupies the highest selected depth, as in Wing groupNodes.
        parent.insertBefore(group, nodes[nodes.length - 1].nextSibling);
        nodes.forEach(node => group.append(node));
      });
      return this.key(group);
    }
    ungroup(keys) {
      return this.commit('取消组合', () => {
        const allStates = ['', ...this.states];
        const restrict = (allowed, node, propertyState = '') => {
          const included = names(node.getAttribute('includeIn')), excluded = names(node.getAttribute('excludeFrom'));
          for (const name of [...included, ...excluded, ...(propertyState ? [propertyState] : [])]) {
            if (!this.states.includes(name)) throw Error('此组合使用状态组或未知状态，取消组合会改变显示范围，请先调整状态');
          }
          return new Set([...allowed].filter(name => (!included.length || included.includes(name)) &&
            !excluded.includes(name) && (!propertyState || name === propertyState)));
        };
        for (const group of this.topNodes(keys)) {
          if (group === this.root || group.namespaceURI !== EUI || group.localName !== 'Group' || !group.parentNode) continue;
          for (const child of this.displayChildren(group)) {
            const gates = [];
            for (let node = child.parentElement; node; node = node.parentElement) {
              const state = node === group ? '' : node.localName.match(/^elementsContent\.(.+)$/)?.[1] || '';
              if (node.hasAttribute('includeIn') || node.hasAttribute('excludeFrom') || state) gates.push({node, state});
              if (node === group) break;
            }
            if (gates.length) {
              const own = restrict(new Set(allStates), child);
              const allowed = gates.reduce((states, gate) => restrict(states, gate.node, gate.state), own);
              if (!allowed.size) {
                // No include/exclude spelling can exclude the unnamed base
                // state as well as every named state without discarding data.
                throw Error('此组合内有组件在所有状态中均隐藏，取消组合无法保留显示范围，请先调整状态');
              }
              if (allowed.size !== own.size || [...allowed].some(state => !own.has(state))) {
                if (allowed.has('')) {
                  const excluded = this.states.filter(state => !allowed.has(state));
                  child.removeAttribute('includeIn');
                  if (excluded.length) child.setAttribute('excludeFrom', excluded.join(','));
                  else child.removeAttribute('excludeFrom');
                } else {
                  child.setAttribute('includeIn', this.states.filter(state => allowed.has(state)).join(','));
                  child.removeAttribute('excludeFrom');
                }
              }
            }
            group.parentNode.insertBefore(child, group);
          }
          group.remove();
        }
      });
    }
    replace(xml) {
      this.doc = parse(xml);
      this.xml = xml;
      this.nodes = [...this.doc.getElementsByTagName('*')];
    }
    restore(index) {
      if (!Number.isInteger(index) || index < 0 || index >= this.history.length) return false;
      this.cursor = index;
      this.load(this.history[index].xml);
      return true;
    }
    animationNamespace() {
      return this.namespacePrefix('egret.tween.*', 'tween');
    }
    declarations() {
      let list = [...this.root.children].find(node => node.localName === 'Declarations');
      if (!list) {
        const namespace = 'http://ns.egret.com/wing';
        list = this.doc.createElementNS(namespace, this.namespacePrefix(namespace, 'w') + ':Declarations');
        const first = this.root.firstChild;
        this.root.insertBefore(list, first?.nodeType === 1 ? first : first?.nextSibling || null);
      }
      return list;
    }
    animationGroups() {
      const declarations = [...this.root.children].find(node => node.localName === 'Declarations');
      return declarations ? [...declarations.children].filter(node => node.localName === 'TweenGroup') : [];
    }
    addAnimationGroup() {
      let group;
      this.commit('新建动画组', () => {
        const prefix = this.animationNamespace();
        group = this.doc.createElementNS('egret.tween.*', prefix + ':TweenGroup');
        let base = 'tweenGroup', id = base, index = 2;
        while (this.nodes.some(node => node.getAttribute('id') === id)) id = base + index++;
        group.setAttribute('id', id);
        this.declarations().append(group);
      });
      return this.key(group);
    }
    addAnimationItem(groupKey, targetKey) {
      let item;
      this.commit('添加动画轨道', () => {
        const group = this.node(groupKey), target = this.node(targetKey);
        const id = target?.getAttribute('id');
        if (!group || group.localName !== 'TweenGroup' || !id) throw Error('请先选择带 ID 的组件和动画组');
        if ([...group.children].some(row => row.getAttribute('target') === '{' + id + '}')) throw Error('此组件已在该动画组中');
        const prefix = this.animationNamespace();
        item = this.doc.createElementNS('egret.tween.*', prefix + ':TweenItem');
        item.setAttribute('target', '{' + id + '}');
        group.append(item);
      });
      return this.key(item);
    }
    addAnimationPath(itemKey, kind, duration, props) {
      return this.commit(kind === 'To' ? '添加动画关键帧' : '添加时间点', () => {
        const item = this.node(itemKey);
        if (!item || item.localName !== 'TweenItem' || !['To', 'Set', 'Wait'].includes(kind)) throw Error('动画轨道无效');
        const prefix = this.animationNamespace();
        const path = this.doc.createElementNS('egret.tween.*', prefix + ':' + kind);
        if (kind !== 'Set') path.setAttribute('duration', String(Math.max(0, Number(duration) || 0)));
        if (kind !== 'Wait') {
          const properties = this.doc.createElementNS('egret.tween.*', prefix + ':props');
          const object = this.doc.createElementNS(EUI, this.prefix + ':Object');
          for (const [name, value] of Object.entries(props || {})) object.setAttribute(name, '{' + value + '}');
          properties.append(object); path.append(properties);
        }
        item.append(path);
      });
    }
    renameState(oldName, newName) {
      if (!oldName || oldName === newName || !this.states.includes(oldName)) return false;
      if (newName && (!/^[A-Za-z_]\w*$/.test(newName) || (newName !== oldName && this.states.includes(newName)))) throw Error('状态名称需为未使用的英文标识符');
      return this.commit(newName ? '编辑状态' : '删除状态', () => {
        const previousStates = this.states, stateList = this.stateList(), nodes = this.stateNodes();
        const states = names(this.root.getAttribute('states'));
        if (this.root.hasAttribute('states')) {
          const next = states.flatMap(s => s === oldName ? (newName ? [newName] : []) : [s]);
          if (next.length) this.root.setAttribute('states', next.join(','));
          else this.root.removeAttribute('states');
        }
        if (this.root.getAttribute('currentState') === oldName) {
          if (newName) this.root.setAttribute('currentState', newName);
          else this.root.removeAttribute('currentState');
        }
        for (let node of nodes) {
          if (node !== this.root && !this.root.contains(node)) continue;
          if (node.parentElement === stateList && node.localName === 'State' &&
              node.getAttribute('name') === oldName) {
            if (newName) node.setAttribute('name', newName); else node.remove();
            continue;
          }
          if (!newName && node !== this.root) {
            const included = names(node.getAttribute('includeIn'));
            const excluded = names(node.getAttribute('excludeFrom'));
            const allowed = previousStates.filter(state => !excluded.includes(state));
            if ((included.length === 1 && included[0] === oldName) ||
                (!included.length && excluded.length && allowed.length === 1 && allowed[0] === oldName)) {
              node.remove();
              continue;
            }
          }
          if (node !== this.root && node.localName.endsWith('.' + oldName)) {
            if (!newName) { node.remove(); continue; }
            node = renameElement(node, node.localName.slice(0, -oldName.length) + newName);
          }
          for (const attr of [...node.attributes]) {
            if (oldName && attr.name.endsWith('.' + oldName)) {
              if (newName) node.setAttribute(attr.name.slice(0, -oldName.length) + newName, attr.value);
              node.removeAttribute(attr.name);
            }
            if (oldName && ['includeIn', 'excludeFrom'].includes(attr.name)) {
              const values = names(attr.value).flatMap(s => s === oldName ? (newName ? [newName] : []) : [s]);
              if (values.length) node.setAttribute(attr.name, values.join(',')); else node.removeAttribute(attr.name);
            }
          }
        }
        if (stateList && ![...stateList.children].some(node =>
          node.namespaceURI === this.root.namespaceURI && node.localName === 'State')) stateList.remove();
      });
    }
  }
  window.ExmlDocument = ExmlDocument;
})();
