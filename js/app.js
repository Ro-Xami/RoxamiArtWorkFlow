(() => {
  'use strict';
  const F = globalThis.Flow, S = F.state, $ = F.$;
  const selected = () => S.graph.nodes.filter(n => S.selected.has(n.id));
  const activeOutputs = () => S.graph.nodes.filter(n => n.type === 'export' && n.enabled);
  const bundle = nodes => nodes.map(n => ({ stream: S.streams.get(n.id), format: n.params.format || 'image/png' }));
  let clipboard, fileTarget, cancel = false;

  F.rebuild = (fit = false, force = false) => {
    F.renderNodes();
    F.refresh(force);
    if (fit) F.fit();
  };
  function replace(graph) {
    F.pause();
    F.cancelGesture();
    S.graph = graph;
    S.frame = 0;
    S.selected = new Set(F.primary() ? [F.primary().id] : []);
    F.rebuild(true, true);
    F.record();
  }
  function addReference(type, x, y, asset) {
    if (S.graph.nodes.length >= 300) throw Error('画布节点数量已达上限');
    const node = F.createNode(type, x, y);
    if (asset) node.asset = asset;
    S.graph.nodes.push(node);
    return node;
  }

  F.addNode = (type, point, edge, from, asset) => {
    const def = F.types[type];
    if (!def) return;
    if (S.graph.nodes.length >= 300) return F.notify('画布节点数量已达上限', true);
    if (edge && (!def.inputs.length || !def.output)) return F.notify('此节点不能插入连线', true);
    const auto = !point || !!edge || !!from;
    const anchor = !point && S.selected.size === 1 ? selected()[0] : null;
    const source = edge ? F.node(edge.fromNodeId) : from ? F.node(from) : anchor && F.types[anchor.type].output ? anchor : null;
    if (!point) {
      const { x, y } = F.center();
      point = F.clientToWorld(x, y);
    }
    const node = addReference(type, Math.round(point.x - 133), Math.round(point.y - 54), asset);
    if (source && def.inputs.length) {
      if (edge) S.graph.connections.splice(S.graph.connections.indexOf(edge), 1);
      F.connect(S.graph, source.id, node.id, def.inputs[0]);
      if (edge) F.connect(S.graph, node.id, edge.toNodeId, edge.toPort);
      if (type === 'lighting' && source.type === 'pixel-normal') {
        const original = S.graph.connections.find(c => c.toNodeId === source.id);
        if (original) F.connect(S.graph, original.fromNodeId, node.id, '原图');
      }
    }
    S.selected = new Set([node.id]);
    F.rebuild(false, true);
    if (auto) F.layout();
    else {
      S.fitted = false;
      F.record();
    }
    if (!def.inputs.length && !asset && !from && !edge) F.choose(node.id);
    return node;
  };

  F.removeSelected = () => {
    if (S.edge) S.graph.connections = S.graph.connections.filter(c => c !== S.edge);
    else if (S.selected.size) {
      S.graph.nodes = S.graph.nodes.filter(n => !S.selected.has(n.id));
      S.graph.connections = S.graph.connections.filter(c => !S.selected.has(c.fromNodeId) && !S.selected.has(c.toNodeId));
    } else return;
    S.edge = null;
    S.selected.clear();
    F.rebuild();
    F.record();
  };
  function copy() {
    if (!S.selected.size) return;
    const nodes = selected();
    clipboard = {
      nodes: structuredClone(nodes),
      edges: S.graph.connections.filter(c => S.selected.has(c.toNodeId) && S.selected.has(c.fromNodeId)),
      assets: new Map(nodes.filter(n => n.asset).map(n => [n.asset, S.assets.get(n.asset)]))
    };
  }
  function paste() {
    if (!clipboard) return;
    if (S.graph.nodes.length + clipboard.nodes.length > 300) return F.notify('画布节点数量已达上限', true);
    const ids = new Map();
    for (const n of clipboard.nodes) {
      n.x += 38;
      n.y += 42;
      const node = addReference(n.type, n.x, n.y, n.asset);
      if (n.asset) S.assets.set(n.asset, clipboard.assets.get(n.asset));
      node.params = { ...n.params };
      node.enabled = n.enabled;
      ids.set(n.id, node.id);
    }
    for (const edge of clipboard.edges) F.connect(S.graph, ids.get(edge.fromNodeId), ids.get(edge.toNodeId), edge.toPort);
    S.selected = new Set(ids.values());
    F.rebuild();
    F.record();
  }
  const duplicate = () => { if (S.selected.size) { copy(); paste(); } };
  function reset(node) {
    node.params = F.cleanParams(node.type);
    F.rebuild(false, true);
    F.record();
  }
  F.nodeMenu = (id, x, y) => {
    if (!S.selected.has(id)) F.select([id]);
    const node = F.node(id), def = F.types[node.type];
    const list = [
      ['Maximize2', '放大预览', () => F.showViewer(id)],
      ['Download', '导出结果', () => F.export(bundle([node]))],
      null,
      ['Copy', '复制节点', duplicate, 'Ctrl+D'],
      ['Power', node.enabled ? '停用节点' : '启用节点', () => {
        const enabled = !node.enabled;
        for (const n of selected()) n.enabled = enabled;
        F.rebuild();
        F.record();
      }],
      ['Unplug', '断开连线', () => {
        S.graph.connections = S.graph.connections.filter(c => !S.selected.has(c.toNodeId) && !S.selected.has(c.fromNodeId));
        F.rebuild();
        F.record();
      }],
      null, ['Trash2', '删除节点', F.removeSelected, 'Delete', 'danger']
    ];
    if (def.params.length) list.splice(4, 0, ['RotateCcw', '重置参数', () => reset(node)]);
    if (!def.inputs.length) list.unshift(['FolderOpen', '选择素材', () => F.choose(id)]);
    F.menu(x, y, list);
  };

  function saveProject() {
    F.download(new Blob([F.serialize(S.graph)], { type: 'application/json' }), F.safeName(S.graph.name) + '.json');
  }
  function projectMenu() {
    const b = $('#project').getBoundingClientRect();
    const live = () => {
      S.live = !S.live;
      $('#live').checked = S.live;
      F.refresh();
      F.draft();
    };
    F.menu(b.left, b.bottom + 7, [
      ['FilePlus', '新建工作流', () => F.form('新建工作流', '新建', '未命名工作流',
        name => replace({ ...F.empty(), name }))],
      ['PencilLine', '重命名', () => F.form('重命名工作流', '确定', S.graph.name, name => {
        S.graph.name = name;
        $('#project-name').textContent = name;
        document.title = name + ' · Roxami Flow';
        F.record();
      })],
      ['FolderOpen', '打开工作流', () => $('#graph-file').click(), 'Ctrl+O'],
      ['Save', '保存工作流', saveProject, 'Ctrl+S'],
      null, ['Box', '像素法线示例', () => replace(F.example())],
      [S.live ? 'EyeOff' : 'Eye', S.live ? '关闭实时预览' : '开启实时预览', live],
      ['RefreshCw', '刷新预览', () => F.refresh(true)],
      ['Keyboard', '快捷键', F.keys, '?'],
      null, ['Trash2', '清空画布', () => F.form('清空画布？', '清空', null,
        () => replace({ ...F.empty(), name: S.graph.name })), '', 'danger']
    ]);
  }
  async function openProject(file) {
    try {
      if (file.size > 5 * 1024 * 1024) throw Error('工作流文件过大');
      const data = JSON.parse(await file.text());
      replace(F.deserialize(data, F.baseName(file.name)));
    } catch (error) {
      F.notify(error instanceof SyntaxError ? '无法解析工作流文件' : F.issue(error), true);
    }
  }

  async function job(label, task, show = true) {
    if (S.busy) return;
    F.pause();
    S.busy = true;
    cancel = false;
    const modal = $('#busy');
    const progress = (i, total) => {
      if (cancel) throw Error('已取消');
      $('#busy-label').textContent = label + (total > 1 ? '  ' + i + ' / ' + total : '');
      modal.querySelector('progress').value = total ? i / total : 0;
    };
    progress(0, 1);
    if (show) modal.showModal();
    try { await task(progress); }
    catch (error) {
      if (!cancel) {
        if ($('#viewer').open) $('#viewer').close();
        F.notify(F.issue(error), true);
      }
    } finally {
      if (modal.open) modal.close();
      S.busy = false;
    }
  }
  $('#busy').oncancel = e => { e.preventDefault(); cancel = true; };
  F.export = outputs => job('正在导出', async progress => {
    const result = await F.exportStreams(outputs, S.graph.name, progress);
    if (!cancel) F.download(result.blob, result.filename);
  }, outputs.length > 1 || outputs[0]?.stream.count > 1);

  const picker = $('#source-file');
  F.choose = id => {
    if (S.busy) return;
    fileTarget = id;
    const video = F.node(id).type === 'video-frames';
    picker.accept = video ? 'video/*' : 'image/*';
    picker.multiple = !video;
    picker.value = '';
    picker.click();
  };
  F.acceptFiles = (files, targetId, point) => {
    if (!files.length) return;
    if (files.length === 1 && /\.json$/i.test(files[0].name)) return openProject(files[0]);
    const video = files[0].type.startsWith('video/') || /\.(mp4|mov|webm|ogv|m4v)$/i.test(files[0].name);
    const kind = video ? 'video-frames' : 'load-image';
    let node = F.node(targetId);
    if (node?.type !== kind) node = S.graph.nodes.find(n => n.type === kind && (!n.asset || n.asset === 'sample'));
    if (video && files.length !== 1) return F.notify('一次请选择一个视频', true);
    return job('正在导入', async progress => {
      const asset = video ? await F.videoAsset(files[0]) : await F.imageAsset(files, progress);
      if (cancel) { asset.dispose?.(); return; }
      const id = 'a' + crypto.randomUUID();
      S.assets.set(id, asset);
      S.frame = 0;
      if (!node) F.addNode(kind, point, undefined, undefined, id);
      else {
        node.asset = id;
        node.enabled = true;
        S.selected = new Set([node.id]);
        F.rebuild(S.fitted, true);
        F.record();
      }
    }, files.length > 1 || video);
  };
  picker.onchange = () => F.acceptFiles([...picker.files], fileTarget);
  $('#graph-file').onchange = e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) openProject(file);
  };

  function run() {
    F.refresh(true);
    const outputs = activeOutputs();
    const target = outputs[0] || selected().find(n => n.enabled) || S.graph.nodes.findLast(n => n.enabled);
    if (!target) return F.notify('请添加节点', true);
    F.showViewer(target.id, outputs);
  }
  function exportAll() {
    const outputs = activeOutputs();
    if (!outputs.length) {
      const usable = selected().filter(n => n.enabled && n.type !== 'export');
      if (!usable.length) return F.notify('请连接图像输出节点，或选中要导出的节点', true);
      return F.export(bundle(usable));
    }
    F.export(bundle(outputs));
  }

  const commands = {
    undo: () => F.travel(true), redo: () => F.travel(false),
    open: () => $('#graph-file').click(), save: saveProject,
    run, export: exportAll, library: () => F.toggleLibrary(), keys: F.keys,
    add: () => { const { x, y } = F.center(); F.addMenu(x, y); },
    'node-menu': (id, el) => {
      const b = el.getBoundingClientRect();
      F.nodeMenu(id, b.left, b.bottom + 4);
    },
    choose: id => F.choose(id), reset: id => reset(F.node(id)),
    download: id => F.export(bundle([F.node(id)])), view: id => F.showViewer(id),
    pointer: () => F.tool('pointer'), hand: () => F.tool('hand'),
    minus: () => F.zoom(S.view.z / 1.2), plus: () => F.zoom(S.view.z * 1.2),
    'reset-zoom': () => F.zoom(1), fit: () => F.fit(S.graph.nodes, true), layout: F.layout,
    'back-node': () => F.page(-1), 'next-node': () => F.page(1), 'focus-node': () => F.page(0),
    map: () => {
      S.minimap = !S.minimap;
      $('[data-do=map]').setAttribute('aria-pressed', String(S.minimap));
      F.drawMap();
      F.draft();
    },
    prev: () => { F.pause(); F.frame(S.frame - 1); }, next: () => { F.pause(); F.frame(S.frame + 1); },
    play: F.play, close: (_, el) => el.closest('dialog').close(), cancel: () => { cancel = true; }
  };
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-do]');
    if (!el || el.disabled || (S.busy && el.dataset.do !== 'cancel')) return;
    const key = el.dataset.do;
    if (key.startsWith('view-')) F.viewAction(key);
    else commands[key]?.(el.closest('.node')?.dataset.id, el);
  });
  $('#project').onclick = projectMenu;
  $('#live').onchange = e => {
    S.live = e.target.checked;
    F.refresh(S.live);
    F.draft();
  };
  document.addEventListener('paste', e => {
    if (S.busy || e.target.closest('input,select') || $('dialog[open]')) return;
    const files = [...e.clipboardData.files].filter(file => file.type.startsWith('image/'));
    if (files.length) {
      e.preventDefault();
      F.acceptFiles(files, [...S.selected][0]);
    } else if (clipboard) {
      e.preventDefault();
      paste();
    }
  });
  document.addEventListener('keydown', e => {
    if (S.busy) return;
    if (e.key === 'Escape') {
      F.hideMenu();
      F.cancelGesture();
      return;
    }
    if (e.target.closest('input,select,textarea,[contenteditable]')) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if ($('#viewer').open) {
      if (key === ' ' && S.count > 1) { e.preventDefault(); F.play(); }
      if (key === 'arrowleft') commands.prev();
      if (key === 'arrowright') commands.next();
      return;
    }
    if ($('dialog[open]')) return;
    if (mod) {
      const command = {
        z: e.shiftKey ? commands.redo : commands.undo, y: commands.redo, s: saveProject,
        o: commands.open, e: exportAll, enter: run, d: duplicate, c: copy,
        a: () => F.select(S.graph.nodes.map(n => n.id)),
        '0': commands['reset-zoom'], '=': commands.plus, '+': commands.plus, '-': commands.minus
      }[key];
      if (command) { e.preventDefault(); command(); }
      return;
    }
    if (e.altKey) return;
    if (key === ' ') {
      e.preventDefault();
      if (!e.repeat) { S.space = true; F.tool(S.mode); }
      return;
    }
    const shortcuts = {
      delete: F.removeSelected, backspace: F.removeSelected, f: commands.fit, l: commands.layout,
      h: commands.hand, v: commands.pointer, tab: commands.add, '?': F.keys,
      '/': () => { F.toggleLibrary(false); $('#filter').focus(); },
      arrowleft: commands.prev, arrowright: commands.next
    };
    const command = shortcuts[key];
    if (command) { e.preventDefault(); command(); }
  });
  function releaseSpace() { S.space = false; F.tool(S.mode); }
  document.addEventListener('keyup', e => { if (e.key === ' ') releaseSpace(); });
  window.addEventListener('blur', () => { releaseSpace(); F.cancelGesture(); });
  window.addEventListener('resize', F.hideMenu);
  matchMedia('(max-width:860px)').addEventListener('change', e => F.toggleLibrary(e.matches));
  async function init() {
    await F.restore();
    const primary = F.primary();
    if (primary) S.selected.add(primary.id);
    S.ready = true;
    $('[data-do=map]').setAttribute('aria-pressed', String(S.minimap));
    F.beginHistory();
    F.rebuild(S.fitted, true);
    F.transform();
  }
  init().catch(error => F.notify(F.issue(error), true));
})();
