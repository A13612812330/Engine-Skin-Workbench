/* Coordinate conversion is shared by pointer edits, keyboard nudges and alignment. */
((root) => {
  'use strict';
  const round = value => Math.round(value * 1000) / 1000;
  function inverseVector(matrix, x, y) {
    const {a, b, c, d} = matrix, determinant = a * d - b * c;
    if (Math.abs(determinant) < 1e-9) throw Error('缩放为零的组件不能拖动');
    return {x: (d * x - c * y) / determinant, y: (a * y - b * x) / determinant};
  }
  function inversePoint(matrix, x, y) {
    return inverseVector(matrix, x - matrix.tx, y - matrix.ty);
  }
  function attribute(node, name, state) {
    const value = state && node.hasAttribute(name + '.' + state) ?
      node.getAttribute(name + '.' + state) : node.getAttribute(name);
    return value === 'NaN' ? null : value;
  }
  function clearedAttribute(node, name, state = '') {
    const percentSize = name === 'percentWidth' ? 'width' :
      name === 'percentHeight' ? 'height' : '';
    // EXML compiles width="50%" to percentWidth, including inherited values.
    const inherited = node.hasAttribute(name) ||
      (percentSize && node.getAttribute(percentSize)?.trim().endsWith('%'));
    return state && inherited ? 'NaN' : null;
  }
  function shifted(value, delta, size) {
    if (value?.endsWith('%')) return round(parseFloat(value) + delta * 100 / (size || 1)) + '%';
    if (value?.startsWith('{')) throw Error('绑定属性请在源码中修改');
    const number = Number(value);
    if (!Number.isFinite(number)) throw Error('无法修改非数值布局属性');
    return round(number + delta);
  }
  function move(node, geometry, dx, dy, state = '') {
    const values = {};
    for (const [delta, before, after, center, axis, size] of [
      [dx, 'left', 'right', 'horizontalCenter', 'x', geometry.parentWidth],
      [dy, 'top', 'bottom', 'verticalCenter', 'y', geometry.parentHeight]
    ]) {
      if (!delta) continue;
      let constrained = false;
      for (const [name, sign] of [[before, 1], [after, -1], [center, 1]]) {
        const value = attribute(node, name, state);
        if (value !== null) { values[name] = shifted(value, delta * sign, name === center ? size / 2 : size); constrained = true; }
      }
      if (!constrained) values[axis] = round(geometry[axis] + delta);
    }
    return values;
  }
  function alignToParent(node, geometry, kind, state = '') {
    const modes = {
      left: ['left'], hcenter: ['horizontalCenter'], right: ['right'],
      top: ['top'], vcenter: ['verticalCenter'], bottom: ['bottom'],
      'stretch-x': ['left', 'right'], 'stretch-y': ['top', 'bottom'],
      fill: ['left', 'right', 'top', 'bottom']
    };
    const targets = modes[kind];
    if (!targets) throw Error('未知的对齐方式');
    const values = {};
    const clear = name => {
      // State overrides must disable inherited constraints, rather than reveal them.
      values[name] = clearedAttribute(node, name, state);
    };
    for (const [axis, size, percent, start, end, center] of [
      ['x', 'width', 'percentWidth', 'left', 'right', 'horizontalCenter'],
      ['y', 'height', 'percentHeight', 'top', 'bottom', 'verticalCenter']
    ]) {
      if (![start, end, center].some(name => targets.includes(name))) continue;
      for (const name of [start, end, center]) {
        if (targets.includes(name)) values[name] = 0;
        else clear(name);
      }
      values[axis] = null;
      if (targets.includes(start) && targets.includes(end)) {
        clear(size);
        clear(percent);
      } else if (attribute(node, start, state) !== null && attribute(node, end, state) !== null &&
        !Number.isFinite(parseFloat(attribute(node, size, state))) &&
        !Number.isFinite(parseFloat(attribute(node, percent, state)))) {
        // Releasing a stretched edge must retain the component's visible size.
        values[size] = round(geometry[size]);
      }
    }
    return values;
  }
  function constraint(node, geometry, name, enabled, state = '') {
    const axes = [
      ['x', 'width', 'percentWidth', 'left', 'right', 'horizontalCenter', geometry.parentWidth],
      ['y', 'height', 'percentHeight', 'top', 'bottom', 'verticalCenter', geometry.parentHeight]
    ];
    const axis = axes.find(([, , , before, after, center]) => [before, after, center].includes(name));
    if (!axis) throw Error('未知的约束属性');
    const [position, size, percent, before, after, center, parentSize] = axis;
    const active = property => attribute(node, property, state) !== null;
    if (active(name) === !!enabled) return {};
    const values = {};
    const clear = property => {
      values[property] = clearedAttribute(node, property, state);
    };
    if (enabled) {
      const bounds = geometry.layoutBounds || geometry;
      const origin = Math.round(bounds[position]), extent = Math.round(bounds[size]);
      if (![origin, extent, parentSize].every(Number.isFinite)) throw Error('请等待组件预览完成后再设置约束');
      values[name] = name === before ? origin :
        name === after ? parentSize - origin - extent : origin + extent / 2 - parentSize / 2;
      // Position has a numeric default; the active constraint takes precedence
      // over an inherited x/y without writing an invalid NaN position.
      values[position] = null;
      if (name !== center && active(name === before ? after : before)) clear(size);
    } else {
      clear(name);
      if (name !== center && active(before) && active(after)) {
        // Releasing a stretched edge keeps its untransformed runtime size.
        values[size] = geometry[size];
        clear(percent);
      }
      if (![before, after, center].some(property => property !== name && active(property)))
        values[position] = geometry[position];
    }
    return values;
  }
  function resize(node, geometry, handle, dx, dy, state = '', options = {}) {
    const decimal = options.decimal ?? 3, precision = 10 ** decimal;
    const editedNumber = value => Math.round(value * precision) / precision;
    const horizontal = /[we]/.test(handle), vertical = /[ns]/.test(handle);
    const corner = horizontal && vertical, scale = !!options.shiftKey && !corner;
    const parentDelta = inverseVector(geometry.parentMatrix, dx, dy);
    const xAxis = inverseVector(geometry.parentMatrix, geometry.matrix.a, geometry.matrix.b);
    const yAxis = inverseVector(geometry.parentMatrix, geometry.matrix.c, geometry.matrix.d);
    let local = inverseVector(geometry.matrix, dx, dy);
    if (!corner) {
      // Wing projects side-handle movement onto that side's axis. A matrix
      // inverse would mix the second axis into the result for skewed objects.
      local = {x: (parentDelta.x * xAxis.x + parentDelta.y * xAxis.y) /
        (xAxis.x * xAxis.x + xAxis.y * xAxis.y),
      y: (parentDelta.x * yAxis.x + parentDelta.y * yAxis.y) /
        (yAxis.x * yAxis.x + yAxis.y * yAxis.y)};
    }
    const minimum = options.minimumSize ?? 1;
    let width = horizontal ? Math.max(minimum, geometry.width + (handle.includes('w') ? -local.x : local.x)) : geometry.width;
    let height = vertical ? Math.max(minimum, geometry.height + (handle.includes('n') ? -local.y : local.y)) : geometry.height;
    if (corner && options.shiftKey && geometry.width > 0 && geometry.height > 0) {
      const ratio = geometry.width / geometry.height;
      if (width / height > ratio) height = width / ratio;
      else width = height * ratio;
    }
    if (Math.abs(width - geometry.width) < 1e-9 && Math.abs(height - geometry.height) < 1e-9) return {};
    const rx = geometry.width ? width / geometry.width : 1;
    const ry = geometry.height ? height / geometry.height : 1;
    const runtime = name => geometry.properties?.[name] ?? (Number(attribute(node, name, state)) || 0);
    const oldAnchorX = runtime('anchorOffsetX'), oldAnchorY = runtime('anchorOffsetY');
    const anchorX = !scale && options.preserveAnchorRatio !== false ? oldAnchorX * rx : oldAnchorX;
    const anchorY = !scale && options.preserveAnchorRatio !== false ? oldAnchorY * ry : oldAnchorY;
    const nextX = scale && horizontal ? {x:xAxis.x * rx,y:xAxis.y * rx} : xAxis;
    const nextY = scale && vertical ? {x:yAxis.x * ry,y:yAxis.y * ry} : yAxis;
    const ox = handle.includes('w') ? geometry.width - width : 0;
    const oy = handle.includes('n') ? geometry.height - height : 0;
    const origin = inversePoint(geometry.parentMatrix, geometry.matrix.tx, geometry.matrix.ty);
    const nextOrigin = {x:origin.x + xAxis.x * ox + yAxis.x * oy,
      y:origin.y + xAxis.y * ox + yAxis.y * oy};
    const position = {
      x:geometry.x + nextOrigin.x - origin.x + nextX.x * anchorX + nextY.x * anchorY -
        xAxis.x * oldAnchorX - yAxis.x * oldAnchorY,
      y:geometry.y + nextOrigin.y - origin.y + nextX.y * anchorX + nextY.y * anchorY -
        xAxis.y * oldAnchorX - yAxis.y * oldAnchorY
    };
    const runtimeWidth = scale ? geometry.width : width, runtimeHeight = scale ? geometry.height : height;
    const corners = [[0,0],[runtimeWidth,0],[runtimeWidth,runtimeHeight],[0,runtimeHeight]]
      .map(([x,y]) => ({x:nextOrigin.x + nextX.x * x + nextY.x * y,
        y:nextOrigin.y + nextX.y * x + nextY.y * y}));
    const left = Math.min(...corners.map(point => point.x)), top = Math.min(...corners.map(point => point.y));
    const layoutNumber = options.preciseBounds ? editedNumber : Math.round;
    const bounds = {x:layoutNumber(left),y:layoutNumber(top),
      width:layoutNumber(Math.max(...corners.map(point => point.x)) - left),
      height:layoutNumber(Math.max(...corners.map(point => point.y)) - top)};
    const values = {};
    for (const [enabled, next, before, after, center, axis, property, percent, parentSize] of [
      [horizontal, width, 'left', 'right', 'horizontalCenter', 'x', 'width', 'percentWidth', geometry.parentWidth],
      [vertical, height, 'top', 'bottom', 'verticalCenter', 'y', 'height', 'percentHeight', geometry.parentHeight]
    ]) {
      const active = [before, after, center].filter(name => attribute(node, name, state) !== null);
      // FocusRectExt writes every active constraint from the final AABB. This
      // also keeps centers and paired edges consistent when all three coexist.
      for (const name of active) {
        if (attribute(node, name, state)?.startsWith('{')) throw Error('绑定属性请在源码中修改');
        values[name] = name === before ? bounds[axis] : name === after ?
          parentSize - bounds[axis] - bounds[property] :
          bounds[axis] + bounds[property] / 2 - parentSize / 2;
      }
      if (!active.length && Math.abs(position[axis] - geometry[axis]) > 1e-9)
        values[axis] = editedNumber(position[axis]);
      if (!enabled) continue;
      if (scale) values[property === 'width' ? 'scaleX' : 'scaleY'] = editedNumber(
        (geometry[property === 'width' ? 'scaleX' : 'scaleY'] ?? 1) * (property === 'width' ? rx : ry));
      else {
        if (!(active.includes(before) && active.includes(after))) {
          values[property] = editedNumber(next);
          values[percent] = clearedAttribute(node, percent, state);
        }
        const anchor = property === 'width' ? anchorX : anchorY;
        if (Math.abs(anchor - (property === 'width' ? oldAnchorX : oldAnchorY)) > 1e-9)
          values[property === 'width' ? 'anchorOffsetX' : 'anchorOffsetY'] = editedNumber(anchor);
      }
    }
    return values;
  }
  function property(node, geometry, name, value, state = '') {
    const text = String(value ?? '').trim(), number = Number(text);
    const numeric = text !== '' && Number.isFinite(number);
    if (numeric && geometry && ['x', 'y'].includes(name)) {
      if (geometry.autoLayout) throw Error('此组件的位置由父容器自动布局控制，请修改布局属性或图层顺序');
      const constraints = name === 'x' ? ['left','right','horizontalCenter'] : ['top','bottom','verticalCenter'];
      return Object.fromEntries([[name, value], ...constraints.map(property =>
        [property, clearedAttribute(node, property, state)])]);
    }
    if (['width', 'height'].includes(name)) {
      const percent = name === 'width' ? 'percentWidth' : 'percentHeight';
      if (!text) return {[name]: value, [percent]: null};
      if (text.endsWith('%') && Number.isFinite(Number(text.slice(0, -1))) && text.slice(0, -1).trim()) {
        // Wing releases the trailing edge when percentage sizing is entered.
        // Only one spelling may define this state's percentage override.
        return {[name]: value, [percent]: null,
          [name === 'width' ? 'right' : 'bottom']: clearedAttribute(node, name === 'width' ? 'right' : 'bottom', state)};
      }
      if (numeric && number >= 0 && geometry) {
        const dx = name === 'width' ? number - geometry.width : 0;
        const dy = name === 'height' ? number - geometry.height : 0;
        return resize(node, geometry, name === 'width' ? 'e' : 's',
          geometry.matrix.a * dx + geometry.matrix.c * dy,
          geometry.matrix.b * dx + geometry.matrix.d * dy, state,
          {preserveAnchorRatio:false,minimumSize:0,decimal:6,preciseBounds:true});
      }
    }
    if (['percentWidth', 'percentHeight'].includes(name)) {
      const size = name === 'percentWidth' ? 'width' : 'height';
      const localSize = node.getAttribute(size + (state ? '.' + state : ''));
      const values = {[name]: value};
      if (localSize?.trim().endsWith('%')) values[size] = null;
      return values;
    }
    return {[name]: value};
  }
  function anchor(node, geometry, dx, dy, state = '', options = {}) {
    const oldX = geometry.properties?.anchorOffsetX ?? (Number(attribute(node, 'anchorOffsetX', state)) || 0);
    const oldY = geometry.properties?.anchorOffsetY ?? (Number(attribute(node, 'anchorOffsetY', state)) || 0);
    const local = inverseVector(geometry.matrix, dx, dy);
    let x = oldX + local.x, y = oldY + local.y;
    if (options.shiftKey && x >= 0 && x <= geometry.width && y >= 0 && y <= geometry.height) {
      const snap = (value, size) => value < size / 4 ? 0 : value < size * 3 / 4 ? size / 2 : size;
      x = snap(x, geometry.width);
      y = snap(y, geometry.height);
    }
    if (Math.abs(x - oldX) < 1e-9 && Math.abs(y - oldY) < 1e-9) return {};
    const delta = inverseVector(geometry.parentMatrix,
      geometry.matrix.a * (x - oldX) + geometry.matrix.c * (y - oldY),
      geometry.matrix.b * (x - oldX) + geometry.matrix.d * (y - oldY));
    let bounds = geometry.layoutBounds;
    if (!bounds) {
      const corners = [[0,0],[geometry.width,0],[geometry.width,geometry.height],[0,geometry.height]]
        .map(([cx,cy]) => inversePoint(geometry.parentMatrix,
          geometry.matrix.a * cx + geometry.matrix.c * cy + geometry.matrix.tx,
          geometry.matrix.b * cx + geometry.matrix.d * cy + geometry.matrix.ty));
      const left = Math.min(...corners.map(point => point.x)), top = Math.min(...corners.map(point => point.y));
      bounds = {x:left,y:top,width:Math.max(...corners.map(point => point.x)) - left,
        height:Math.max(...corners.map(point => point.y)) - top};
    }
    const values = {anchorOffsetX:round(x),anchorOffsetY:round(y)};
    for (const [axis, size, before, after, center, parentSize] of [
      ['x','width','left','right','horizontalCenter',geometry.parentWidth],
      ['y','height','top','bottom','verticalCenter',geometry.parentHeight]
    ]) {
      const active = [before,after,center].filter(name => attribute(node, name, state) !== null);
      const origin = Math.round(bounds[axis]), extent = Math.round(bounds[size]);
      for (const name of active) {
        if (attribute(node, name, state)?.startsWith('{')) throw Error('绑定属性请在源码中修改');
        values[name] = name === before ? origin : name === after ? parentSize - origin - extent :
          origin + extent / 2 - parentSize / 2;
      }
      if (!active.length && Math.abs(delta[axis]) > 1e-9) values[axis] = round(geometry[axis] + delta[axis]);
    }
    return values;
  }
  const api = {round, inverseVector, inversePoint, attribute, clearedAttribute,
    move, alignToParent, constraint, resize, property, anchor};
  if (typeof module !== 'undefined') module.exports = api;
  else root.ExmlGeometry = api;
})(typeof window === 'undefined' ? globalThis : window);
