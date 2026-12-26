(() => {
  'use strict';
  const F = globalThis.Flow, S = F.state, $ = F.$;
  const space = $('#workspace'), world = $('#world'), wires = $('#wires'), map = $('#minimap');
  let gesture = null, mapFrame = null, lastTap = null;
  function doubleTap(id) {
    const now = performance.now();
    if (lastTap && id === lastTap.id && now-lastTap.time < 440) {
      lastTap = null;
      return true;
    }
    lastTap = {id,time:now};
    return false;
  }
  const points = new Map();
  const area = () => space.getBoundingClientRect();
  const local = (x, y) => ({ x: x - area().left, y: y - area().top });
  const convert = point => ({ x: (point.x - S.view.x) / S.view.z, y: (point.y - S.view.y) / S.view.z });
  F.clientToWorld = (x, y) => convert(local(x, y));
  F.center = () => ({ x: area().left + space.clientWidth / 2, y: area().top + space.clientHeight / 2 });
  const rect = node => {
    const el = F.element(node.id);
    return { left: node.x, top: node.y, right: node.x + el.offsetWidth, bottom: node.y + el.offsetHeight };
  };
  function bounds(nodes) {
    const all = nodes.map(rect);
    const ids = new Set(nodes.map(n => n.id));
    for (const group of S.graph.groups) if (group.members.every(id=>ids.has(id))) {
      const r = F.groupBounds(group);
      if (r) all.push({left:r.x,top:r.y,right:r.x+r.w,bottom:r.y+r.h});
    }
    const x = Math.min(...all.map(r => r.left)), y = Math.min(...all.map(r => r.top));
    return { x, y, w: Math.max(...all.map(r => r.right)) - x, h: Math.max(...all.map(r => r.bottom)) - y };
  }

  F.transform = () => {
    const { x, y, z } = S.view;
    world.style.transform = `translate(${x}px,${y}px) scale(${z})`;
    const grid = 22 * (z < .45 ? z * 3 : z < .7 ? z * 2 : z);
    space.style.backgroundSize = grid + 'px ' + grid + 'px';
    space.style.backgroundPosition = (x % grid) + 'px ' + (y % grid) + 'px';
    $('#zoom').textContent = Math.round(100 * z) + '%';
    F.drawMap();
  };
  F.fit = (subset = S.graph.nodes, overview = false) => {
    const narrow = matchMedia('(max-width:680px)').matches;
    const focus = narrow && !overview;
    S.fitted = !overview || !narrow;
    if (focus && subset.length > 1) {
      const node = F.node([...S.selected][0]) || F.primary();
      subset = [node];
    }
    if (!subset.length) {
      S.view = { x: 0, y: 0, z: 1 };
    } else {
      const b = bounds(subset);
      const w = space.clientWidth, h = space.clientHeight;
      const side = w > 1100 ? 54 : w > 650 ? 28 : 18;
      const top = narrow || S.parents.length ? 73 : !$('#resolution').hidden ? 60 : h > 720 ? 35 : 23;
      const bottom = document.body.classList.contains('sequence') && (narrow || w < 791) ? 132 : Math.max(74, map.offsetHeight + 34);
      const ceiling = focus ? 1.35 : w > 1600 && h > 930 ? 1.15 : 1;
      const z = F.clamp(Math.floor(100 * Math.min((w - side * 2) / b.w, (h - top - bottom) / b.h)) / 100, .12, ceiling);
      S.view = { x: Math.round((w - b.w * z) / 2 - b.x * z),
        y: Math.round((h + top - bottom - b.h * z) / 2 - b.y * z), z };
    }
    F.transform();
    F.draft();
  };
  F.page = delta => {
    const nodes = S.graph.nodes;
    if (!nodes.length) return;
    const index = Math.max(0, nodes.findIndex(n => S.selected.has(n.id)));
    const next = nodes[(index + delta + nodes.length) % nodes.length];
    F.select([next.id]);
    F.fit([next]);
  };
  F.zoom = (z, anchor = { x: space.clientWidth / 2, y: space.clientHeight / 2 }) => {
    const point = convert(anchor);
    z = F.clamp(z, .12, 3);
    S.view = { x: anchor.x - z * point.x, y: anchor.y - z * point.y, z };
    S.fitted = false;
    F.transform();
    F.draft();
  };

  function portPoint(socket) {
    const node = F.node(socket.closest('.node').dataset.id);
    const pin = socket.querySelector('.pin').getBoundingClientRect();
    const box = socket.closest('.node').getBoundingClientRect();
    return { x: node.x + (pin.left + pin.width / 2 - box.left) / S.view.z,
      y: node.y + (pin.top + pin.height / 2 - box.top) / S.view.z };
  }
  function path(a, b, blocks) {
    const dx = b.x - a.x;
    const d = Math.max(50, Math.min(245, Math.abs(dx) * .5));
    const blocked = blocks?.filter(r => a.x + 30 < r.left && b.x - 30 > r.right
      && r.top < Math.max(a.y, b.y) + 8 && r.bottom > Math.min(a.y, b.y) - 8);
    if (blocked?.length) {
      // Long branches go around intermediate nodes instead of crossing their controls.
      const top = Math.min(...blocked.map(r => r.top)) - 42;
      const bottom = Math.max(...blocked.map(r => r.bottom)) + 42;
      const over = a.y + b.y < top + bottom;
      const y = over ? Math.min(top, a.y, b.y) : Math.max(bottom, a.y, b.y);
      const first = (a.x + Math.min(...blocked.map(r => r.left))) / 2;
      const last = (b.x + Math.max(...blocked.map(r => r.right))) / 2;
      const mid = (first + last) / 2;
      const h1 = Math.min(85, (mid - first) / 2);
      const h2 = Math.min(85, (last - mid) / 2);
      return `M${a.x},${a.y} C${first + 32},${a.y} ${first - 35},${y} ${first + h1},${y}
        H${last - h2} C${last + 32},${y} ${last - 32},${b.y} ${b.x},${b.y}`;
    }
    return `M${a.x},${a.y} C${a.x + d},${a.y} ${b.x - d},${b.y} ${b.x},${b.y}`;
  }
  F.drawWires = () => {
    const blocks = S.graph.nodes.map(rect);
    const ports = new Map();
    for (const socket of document.querySelectorAll('#nodes .socket')) {
      const id = socket.closest('.node').dataset.id;
      ports.set(id + ':' + socket.dataset.dir + ':' + socket.dataset.port, portPoint(socket));
    }
    let markup = '';
    for (const [i, edge] of S.graph.connections.entries()) {
      const a = ports.get(edge.fromNodeId + ':out:' + edge.fromPort);
      const b = ports.get(edge.toNodeId + ':in:' + edge.toPort);
      if (!a || !b) continue;
      const d = path(a, b, blocks);
      const tint = F.wireColor(F.node(edge.fromNodeId));
      markup += `<g style="--wire:var(--${tint})"><path class="wire-hit" data-edge="${i}" d="${d}"/><path class="wire ${edge === S.edge ? 'selected' : ''}" d="${d}"/></g>`;
    }
    wires.innerHTML = markup + '<path class="wire draft" fill="none" d=""/>';
  };

  F.drawMap = () => {
    map.hidden = !S.minimap || !S.graph.nodes.length;
    if (map.hidden || !map.clientWidth) return;
    const b = bounds(S.graph.nodes);
    const v = { ...convert({ x: 0, y: 0 }), w: space.clientWidth / S.view.z, h: space.clientHeight / S.view.z };
    const left = Math.min(b.x, v.x), top = Math.min(b.y, v.y);
    const w = Math.max(b.x + b.w, v.x + v.w) - left, h = Math.max(b.y + b.h, v.y + v.h) - top;
    const z = Math.min((map.clientWidth - 12) / w, (map.clientHeight - 12) / h);
    mapFrame = { x: (map.clientWidth - w * z) / 2 - left * z, y: (map.clientHeight - h * z) / 2 - top * z, z };
    const blocks = S.graph.nodes.map(node => {
      const r = rect(node);
      const color = 'var(--' + F.types[node.type].color + ')';
      return `<rect x="${r.left}" y="${r.top}" width="${r.right-r.left}" height="${r.bottom-r.top}" rx="15" fill="${color}" fill-opacity=".32" stroke="${color}" stroke-width="${S.selected.has(node.id) ? 10 : 4}"/>`;
    }).join('');
    map.querySelector('svg').innerHTML = `<g transform="translate(${mapFrame.x},${mapFrame.y}) scale(${z})">
      <rect x="${v.x}" y="${v.y}" width="${v.w}" height="${v.h}" rx="24" fill="#cac3ff" fill-opacity=".035" stroke="#686879" stroke-width="${1/z}"/>${blocks}</g>`;
  };

  function moveElements() {
    for (const node of S.graph.nodes) {
      const el = F.element(node.id);
      el.style.left = node.x + 'px';
      el.style.top = node.y + 'px';
    }
    F.drawGroups();
    F.drawWires();
    F.drawMap();
  }
  F.layout = () => {
    const levels = new Map();
    function level(id) {
      if (levels.has(id)) return levels.get(id);
      const inputs = S.graph.connections.filter(c => c.toNodeId === id);
      const depth = Math.max(0, ...inputs.map(c => level(c.fromNodeId) + 1));
      levels.set(id, depth);
      return depth;
    }
    const columns = [];
    for (const node of S.graph.nodes) (columns[level(node.id)] ??= []).push(node);
    let x = 0;
    for (const column of columns) {
      column.sort((a, b) => a.y - b.y);
      const heights = column.map(n => F.element(n.id).offsetHeight);
      let y = -(heights.reduce((a, b) => a + b, 0) + (column.length - 1) * 54) / 2;
      column.forEach((node, i) => {
        node.x = Math.round(x);
        node.y = Math.round(y);
        y += heights[i] + 54;
      });
      x += Math.max(...column.map(n => F.element(n.id).offsetWidth)) + 122;
    }
    moveElements();
    F.fit();
    F.record();
  };

  function release() {
    gesture = null;
    $('#marquee').hidden = true;
    space.classList.remove('panning');
    $('.socket.target')?.classList.remove('target','incompatible');
    const draft = $('.draft');
    if (draft) draft.setAttribute('d', '');
  }
  F.cancelGesture = () => {
    if (gesture?.kind === 'move') {
      for (const old of gesture.original) if (F.node(old.id)) Object.assign(F.node(old.id), old);
      moveElements();
    }
    release();
    points.clear();
  };

  function join(a, b) {
    if (!b || a.dataset.dir === b.dataset.dir) return false;
    const [output, input] = a.dataset.dir === 'out' ? [a, b] : [b, a];
    const from = output.closest('.node').dataset.id;
    const to = input.closest('.node').dataset.id;
    try {
      if (F.connect(S.graph, from, to, input.dataset.port)) {
        F.rebuild();
        F.record();
      }
    } catch (error) { F.notify(error.message, true); }
    return true;
  }
  function findPort(x, y) {
    const hit = document.elementFromPoint(x, y)?.closest('.socket');
    if (hit) return hit;
    for (const pin of document.querySelectorAll('.pin')) {
      const box = pin.getBoundingClientRect();
      if (Math.hypot(box.x + box.width / 2 - x, box.y + box.height / 2 - y) < 18) return pin.parentElement;
    }
  }
  function drawCable(e) {
    const g = gesture;
    if (!g.socket.isConnected) return release();
    $('.socket.target')?.classList.remove('target','incompatible');
    const target = findPort(e.clientX, e.clientY);
    const valid = target && target.dataset.dir !== g.socket.dataset.dir;
    if (valid) {
      const [out,input]=target.dataset.dir==='out' ? [target,g.socket] : [g.socket,target];
      const src=F.node(out.closest('.node').dataset.id), dst=F.node(input.closest('.node').dataset.id);
      target.classList.add('target');
      target.classList.toggle('incompatible',src===dst || !F.compatible(src,dst,input.dataset.port));
    }
    const b = valid ? portPoint(target) : F.clientToWorld(e.clientX, e.clientY);
    const a = portPoint(g.socket);
    const draft = $('.draft');
    draft.style.setProperty('--wire', getComputedStyle(g.socket).getPropertyValue('--port'));
    draft.setAttribute('d', g.socket.dataset.dir === 'out' ? path(a, b) : path(b, a));
  }
  function mapTo(e) {
    const m = map.getBoundingClientRect(), f = gesture.mapFrame;
    const x = (e.clientX - m.left - f.x) / f.z;
    const y = (e.clientY - m.top - f.y) / f.z;
    S.view.x = space.clientWidth / 2 - S.view.z * x;
    S.view.y = space.clientHeight / 2 - S.view.z * y;
    S.fitted = false;
    F.transform();
  }
  function pinchData() {
    const [a, b] = points.values();
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  }
  space.addEventListener('pointerdown', e => {
    if (e.button === 2 || S.busy) return;
    const p = local(e.clientX, e.clientY);
    const el = e.target.closest('.node');
    const id = el?.dataset.id;
    if (gesture?.latched) {
      const first = gesture.socket;
      release();
      if (join(first, findPort(e.clientX, e.clientY))) return;
    }
    if (e.target.closest('.floating,#empty')) return;
    if (e.pointerType === 'touch') {
      points.set(e.pointerId, p);
      if (points.size === 2) {
        release();
        const pinch = pinchData();
        gesture = { kind: 'pinch', pinch, anchor: convert(pinch), zoom: S.view.z };
        space.setPointerCapture(e.pointerId);
        return;
      }
    }
    const pan = S.space || S.mode === 'hand' || e.button === 1;
    if (!pan && id && !S.selected.has(id) && e.target.closest('button,label,select,input')) F.select([id]);
    if (!pan && e.target.closest('button,label,select,input')) return;
    if (e.target.closest('#minimap')) {
      gesture = { kind: 'map', mapFrame };
      mapTo(e);
    } else if (pan) {
      gesture = { kind: 'pan', p, view: { ...S.view } };
      space.classList.add('panning');
    } else if (e.target.closest('.group-title')) {
      const frame = e.target.closest('[data-frame]').dataset.frame;
      const group = S.graph.groups.find(g => g.id === frame);
      F.select(group.members);
      const original = group.members.map(id => ({id, x:F.node(id).x, y:F.node(id).y}));
      gesture = {kind:'move', frame, original, p};
    } else if (e.target.closest('.socket')) {
      const socket = e.target.closest('.socket');
      if (e.altKey) {
        const output = socket.dataset.dir === 'out';
        S.graph.connections = S.graph.connections.filter(c => output ? c.fromNodeId !== id : c.toNodeId !== id || c.toPort !== socket.dataset.port);
        F.record();
        F.rebuild();
        return;
      }
      gesture = { kind: 'wire', socket, p };
    } else if (e.target.closest('[data-edge]')) {
      const edge = S.graph.connections[+e.target.closest('[data-edge]').dataset.edge];
      F.select([], edge);
      return;
    } else if (el) {
      if (e.ctrlKey || e.metaKey || e.shiftKey) {
        const ids = new Set(S.selected);
        if (ids.has(id)) ids.delete(id); else ids.add(id);
        F.select(ids);
        if (!ids.has(id)) return;
      } else if (!S.selected.has(id)) F.select([id]);
      const preview = e.target.closest('.preview');
      if (preview && el.dataset.type === 'lighting') {
        gesture = { kind: 'light', id, preview };
        F.moveLight(F.node(id), preview, e);
      } else {
        const original = [...S.selected].map(key => {
          const { id, x, y } = F.node(key);
          return { id, x, y };
        });
        gesture = { kind: 'move', id, original, p, preview };
      }
    } else if (e.pointerType === 'touch') {
      gesture = { kind: 'pan', p, view: { ...S.view } };
    } else {
      const keep = (e.ctrlKey || e.metaKey || e.shiftKey) ? [...S.selected] : [];
      F.select(keep);
      gesture = { kind: 'marquee', keep, p };
    }
    if (!gesture) return;
    document.activeElement?.blur();
    space.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  space.addEventListener('pointermove', e => {
    const g = gesture;
    const p = local(e.clientX, e.clientY);
    if (points.has(e.pointerId)) points.set(e.pointerId, p);
    if (!g) return;
    const dx = p.x - g.p?.x, dy = p.y - g.p?.y;
    g.moved ||= Math.hypot(dx, dy) > 3;
    if (g.kind === 'pinch' && points.size >= 2) {
      const now = pinchData();
      const z = F.clamp(g.zoom * now.d / g.pinch.d, .12, 3);
      S.view = { x: now.x - g.anchor.x * z, y: now.y - g.anchor.y * z, z };
      S.fitted = false;
      F.transform();
    } else if (g.kind === 'pan') {
      S.view = { ...g.view, x: g.view.x + dx, y: g.view.y + dy };
      S.fitted = false;
      F.transform();
    } else if (g.kind === 'map') mapTo(e);
    else if (g.kind === 'move' && g.moved) {
      for (const old of g.original) {
        const node = F.node(old.id);
        node.x = Math.round(old.x + dx / S.view.z);
        node.y = Math.round(old.y + dy / S.view.z);
      }
      S.fitted = false;
      moveElements();
    } else if (g.kind === 'marquee' && g.moved) {
      const box = $('#marquee');
      box.hidden = false;
      box.style.cssText = `left:${Math.min(p.x, g.p.x)}px;top:${Math.min(p.y, g.p.y)}px;width:${Math.abs(dx)}px;height:${Math.abs(dy)}px`;
      const a = convert(g.p), b = convert(p);
      const ids = S.graph.nodes.filter(node => {
        const r = rect(node);
        return r.left <= Math.max(a.x, b.x) && r.right >= Math.min(a.x, b.x)
          && r.top <= Math.max(a.y, b.y) && r.bottom >= Math.min(a.y, b.y);
      }).map(n => n.id);
      F.select([...g.keep, ...ids]);
    } else if (g.kind === 'wire') drawCable(e);
    else if (g.kind === 'light') F.moveLight(F.node(g.id), g.preview, e);
  });
  space.addEventListener('pointerup', e => {
    points.delete(e.pointerId);
    const g = gesture;
    if (!g || g.latched) return;
    if (g.kind === 'wire' && !g.moved) {
      g.latched = true;
      return;
    }
    release();
    if (g.kind === 'wire') {
      const port = findPort(e.clientX, e.clientY);
      if (!join(g.socket, port) && !port && g.socket.dataset.dir === 'out'
          && !document.elementFromPoint(e.clientX, e.clientY)?.closest('.node')) {
        F.addMenu(e.clientX, e.clientY, null, g.socket.closest('.node').dataset.id);
      }
    } else if (g.kind === 'move') {
      if (g.moved) F.record();
      else if (g.frame) {
        if (doubleTap(g.frame)) F.editFrame(S.graph.groups.find(group=>group.id===g.frame));
      } else if (S.view.z < .62 && matchMedia('(max-width:680px)').matches) {
        F.select([g.id]);
        F.fit([F.node(g.id)]);
      } else if (F.node(g.id)?.inner) {
        if (doubleTap(g.id)) F.enterEffect(g.id);
      } else if (g.preview) {
        if (F.isMedia(F.node(g.id).type) && !S.bindings.has(F.node(g.id).key)) F.choose(g.id);
        else F.showViewer(g.id);
      } else if (!e.shiftKey && !e.ctrlKey && !e.metaKey) {
        F.select([g.id]);
        if (doubleTap(g.id)) F.fit([F.node(g.id)]);
      }
    } else if (g.kind === 'light') F.record();
    else if (g.kind !== 'marquee') F.draft();
  });
  space.addEventListener('pointercancel', F.cancelGesture);
  window.addEventListener('pointerup', e => points.delete(e.pointerId));

  space.addEventListener('wheel', e => {
    if (e.target.closest('input,select')) {
      if (e.target.matches('input[type=number]')) e.preventDefault();
      return;
    }
    e.preventDefault();
    if (gesture && !gesture.latched) return;
    F.zoom(S.view.z * Math.exp(-Math.sign(e.deltaY) * .115), local(e.clientX, e.clientY));
    if (gesture?.latched) drawCable(e);
  }, { passive: false });
  space.addEventListener('contextmenu', e => {
    if (e.target.closest('input,select')) return;
    e.preventDefault();
    release();
    const node = e.target.closest('.node');
    const edge = e.target.closest('[data-edge]');
    const frame = e.target.closest('[data-frame]');
    if (frame) F.frameMenu(frame.dataset.frame,e.clientX,e.clientY);
    else if (node) F.nodeMenu(node.dataset.id, e.clientX, e.clientY);
    else if (edge) {
      const connection = S.graph.connections[+edge.dataset.edge];
      F.select([], connection);
      F.menu(e.clientX, e.clientY, [
        ['Plus', '插入节点', () => F.addMenu(e.clientX, e.clientY, connection)],
        ['Unplug', '断开连接', F.removeSelected, 'Delete', 'danger']
      ]);
    } else if (S.selected.size > 1) F.menu(e.clientX,e.clientY,[
      ['Plus','添加节点',()=>F.addMenu(e.clientX,e.clientY)],...F.selectionMenu()
    ]);
    else F.addMenu(e.clientX, e.clientY);
  });
  space.addEventListener('dragover', e => {
    e.preventDefault();
    if (e.dataTransfer.types.includes('Files')) {
      e.dataTransfer.dropEffect = 'copy';
      space.classList.add('drop');
    }
  });
  space.addEventListener('dragleave', e => {
    if (!space.contains(e.relatedTarget)) space.classList.remove('drop');
  });
  space.addEventListener('drop', e => {
    e.preventDefault();
    space.classList.remove('drop');
    const p = F.clientToWorld(e.clientX, e.clientY);
    const type = e.dataTransfer.getData('application/x-roxami-node');
    const effect = e.dataTransfer.getData('application/x-roxami-effect');
    if (effect) F.useEntry(effect,p,false,S.graph.connections[e.target.closest('[data-edge]')?.dataset.edge]);
    else if (Object.hasOwn(F.types, type) && type !== 'effect') {
      const hit = e.target.closest('[data-edge]');
      F.addNode(type, p, hit && S.graph.connections[+hit.dataset.edge]);
    } else if (e.dataTransfer.files.length) {
      F.acceptFiles([...e.dataTransfer.files], e.target.closest('.node')?.dataset.id, p);
    }
  });
  for (const event of ['dragover', 'drop']) document.addEventListener(event, e => e.preventDefault());
  F.toggleLibrary = force => {
    document.body.classList.toggle('collapsed', force ?? !document.body.classList.contains('collapsed'));
    if (S.fitted) F.fit();
    F.draft();
  };
  $('#scrim').onclick = () => F.toggleLibrary(true);
  F.tool = mode => {
    S.mode = mode;
    $('#workspace').classList.toggle('pan', mode === 'hand' || S.space);
    for (const key of ['hand', 'pointer']) {
      $('[data-do=' + key + ']').setAttribute('aria-pressed', String(key === mode));
    }
  };
  new ResizeObserver(() => {
    if (!S.ready) return;
    if (S.fitted) F.fit();
    else F.drawMap();
    F.drawWires();
  }).observe(space);
})();
