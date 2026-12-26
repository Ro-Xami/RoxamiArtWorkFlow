(() => {
  'use strict';
  const F = globalThis.Flow;
  const S = F.state = {
    graph: F.empty(), assets: new Map(), streams: new Map(),
    selected: new Set(), edge: null, frame: 0, count: 1,
    live: true, playing: false, busy: false, ready: false,
    mode: 'pointer', space: false, minimap: true, fitted: true,
    view: { x: 0, y: 0, z: 1 }
  };
  F.node = id => S.graph.nodes.find(n => n.id === id);
  F.issue = err => err instanceof Error ? err.message : String(err);
  F.primary = () => S.graph.nodes.find(n => n.type === 'pixel-normal')
    || S.graph.nodes.find(n => F.types[n.type].inputs.length) || S.graph.nodes[0];

  // Local drafts are deliberately separate from portable JSON blueprints.
  // Images stay inside IndexedDB on this origin and are rewritten only on replacement.
  let db, savedAssets = '', timer, failed = false;
  function openDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('roxami-art-workflow', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('draft');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  function read(key) {
    return new Promise((resolve, reject) => {
      const request = db.transaction('draft').objectStore('draft').get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  function save() {
    clearTimeout(timer);
    if (!S.ready || !db) return;
    const refs = S.graph.nodes.map(n => n.asset || null);
    const ids = [...new Set(refs.filter(id => id && id !== 'sample'))];
    const stamp = JSON.stringify(ids);
    try {
      const transaction = db.transaction('draft', 'readwrite');
      const table = transaction.objectStore('draft');
      table.put({ data: F.serialize(S.graph), refs, live: S.live, minimap: S.minimap,
        fitted: S.fitted, view: S.view, collapsed: document.body.classList.contains('collapsed'),
        mobile: matchMedia('(max-width:860px)').matches }, 'project');
      if (savedAssets !== stamp) {
        table.put(ids.map(id => {
          const asset = S.assets.get(id);
          return { id, kind: asset.kind, files: asset.files };
        }), 'files');
        savedAssets = stamp;
      }
      transaction.onabort = warn;
    } catch { warn(); }
  }
  function warn() {
    savedAssets = '';
    if (!failed) F.notify('本地暂存不可用，请保存工作流文件', true);
    failed = true;
  }
  F.draft = () => {
    clearTimeout(timer);
    if (S.ready) timer = setTimeout(save, 200);
  };
  window.addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && timer) save();
  });

  F.restore = async () => {
    const mobile = matchMedia('(max-width:860px)').matches;
    document.body.classList.toggle('collapsed', mobile);
    S.assets.set('sample', await F.sample());
    S.graph = F.example();
    try {
      db = await openDB();
      const [draft, media] = await Promise.all([read('project'), read('files')]);
      if (!draft) return;
      const graph = F.deserialize(JSON.parse(draft.data));
      for (const entry of media || []) {
        if (!draft.refs.includes(entry.id)) continue;
        try {
          const asset = entry.kind === 'video' ? await F.videoAsset(entry.files[0]) : await F.imageAsset(entry.files);
          S.assets.set(entry.id, asset);
        } catch { F.notify('请重新选择输入素材', true); }
      }
      graph.nodes.forEach((node, i) => {
        const id = draft.refs[i];
        if (S.assets.has(id)) node.asset = id;
      });
      S.graph = graph;
      S.live = draft.live !== false;
      S.minimap = draft.minimap !== false;
      document.body.classList.toggle('collapsed', mobile || (!draft.mobile && draft.collapsed));
      if (draft.mobile === mobile && !draft.fitted && draft.view && draft.view.z > 0) {
        S.fitted = false;
        S.view = draft.view;
      }
    } catch { warn(); }
  };

  const past = [], future = [];
  let baseline;
  const snapshot = () => JSON.stringify(S.graph);
  function prune() {
    const keep = new Set(['sample']);
    const include = graph => graph.nodes.forEach(node => keep.add(node.asset));
    include(S.graph);
    for (const state of [...past, ...future]) include(JSON.parse(state));
    for (const [id, asset] of S.assets) {
      if (!keep.has(id)) {
        asset.dispose?.();
        S.assets.delete(id);
      }
    }
  }
  function buttons() {
    document.querySelector('[data-do=undo]').disabled = !past.length;
    document.querySelector('[data-do=redo]').disabled = !future.length;
  }
  F.beginHistory = () => { baseline = snapshot(); buttons(); };
  F.record = () => {
    const current = snapshot();
    if (current === baseline) return;
    past.push(baseline);
    baseline = current;
    if (past.length > 60) past.shift();
    future.length = 0;
    if (S.assets.size > 2) prune();
    buttons();
    F.draft();
  };
  F.travel = undo => {
    const from = undo ? past : future, to = undo ? future : past;
    if (!from.length) return;
    F.pause();
    to.push(baseline);
    baseline = from.pop();
    const graph = JSON.parse(baseline);
    const replace = !graph.nodes.some(n => F.node(n.id));
    S.graph = graph;
    S.selected = new Set([...S.selected].filter(id => F.node(id)));
    S.edge = null;
    F.rebuild(replace || S.fitted, true);
    buttons();
    F.draft();
  };
})();
