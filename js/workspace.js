// A selected directory is the active library. Without a directory the same
// operations use an IndexedDB library, shared between drafts on this origin.
(() => {
  'use strict';
  const F = globalThis.Flow, S = F.state;
  const W = F.workspace = { entries:new Map(), dir:null, connected:false, embed:true, ready:false };
  const folders = {workflow:'Workflows',effect:'Materials'};
  const idFor = (kind,name) => kind + ':' + name;
  const report = e => {
    if (e?.name === 'AbortError') return;
    F.notify(e?.name === 'NotAllowedError' ? '请在资源库重新授权文件夹' : F.issue(e), true);
  };
  F.report = report;
  let db;
  function connectDB() {
    return new Promise((resolve,reject) => {
      const req = indexedDB.open('roxami-flow-library',1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('options');
        req.result.createObjectStore('entries');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  function table(name,method,...args) {
    if (!db) return Promise.resolve();
    return new Promise((resolve,reject) => {
      const tx = db.transaction(name,method.startsWith('get') ? 'readonly' : 'readwrite');
      const request = tx.objectStore(name)[method](...args);
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error || Error('本地存储不可用'));
    });
  }
  const option = key => table('options','get',key);
  const setOption = (key,value) => table('options','put',value,key);
  F.includeMedia = value => { W.embed = !!value; setOption('embed',W.embed).catch(report); };
  function setKeys(keys) {
    F.bindings = keys;
    F.updateHints?.();
  }
  function validate(data,filename) {
    const kind = F.packageKind(data,filename);
    if (kind === 'shortcuts') return { kind, name:'快捷键',keys:F.readKeys(data) };
    const graph = F.deserialize(data,F.baseName(filename));
    if (kind === 'effect' && !F.effectOutput(graph)) throw Error('无效的特效输出');
    return { kind, name:graph.name };
  }
  const permission = {mode:'readwrite'};
  const allowed = async (dir,ask) => !dir.queryPermission || await dir.queryPermission(permission)==='granted'
    || ask && await dir.requestPermission(permission)==='granted';

  async function localLibrary() {
    const entries = await table('entries','getAll') || [];
    const keys = await option('keys');
    W.entries = new Map(entries.map(item=>[item.id,item]));
    W.connected = false;
    setKeys(keys ? F.readKeys(keys) : F.defaultKeys());
    F.renderShelf?.();
  }

  async function scan(dir,ask = false) {
    if (!await allowed(dir,ask)) {
      W.connected = false;
      F.renderShelf?.();
      if (ask) throw Error('需要读写授权才能使用这个文件夹');
      return false;
    }
    const entries = new Map(), skipped = [];
    let keys;
    async function walkDirectory(handle,folder = '') {
      for await (const file of handle.values()) {
        if (file.kind === 'directory') {
          if (!folder && /^(workflows|materials|effects|工作流|特效|材质)$/i.test(file.name)) await walkDirectory(file,file.name);
          continue;
        }
        if (!/\.json$/i.test(file.name)) continue;
        try {
          const contents = await file.getFile();
          const data = await F.readJSON(contents);
          const doc = validate(data,file.name);
          if (doc.kind === 'shortcuts') { keys = doc.keys; continue; }
          const id = idFor(doc.kind,doc.name);
          if (entries.has(id) && entries.get(id).modified > contents.lastModified) continue;
          entries.set(id,{ id, ...doc, handle:file, folder, modified:contents.lastModified });
        } catch (e) {
          if (folder || /\.(fx|flow)\.json$|^shortcuts\.json$/i.test(file.name)) skipped.push(file.name);
        }
      }
    }
    await walkDirectory(dir);
    W.entries = entries;
    W.dir = dir;
    W.connected = true;
    setKeys(keys || F.defaultKeys());
    F.renderShelf?.();
    if (skipped.length) F.notify('已跳过 ' + skipped.length + ' 个无效文件 · ' + skipped[0],true);
    else if (ask) F.notify('已载入 ' + entries.size + ' 个文件' + (keys ? '和快捷键' : ''));
    return true;
  }
  F.linkDirectory = async () => {
    try {
      if (!window.showDirectoryPicker) return F.$('#folder-input').click();
      const dir = await window.showDirectoryPicker({id:'roxami-flow',mode:'readwrite'});
      if (await scan(dir,true)) {
        try { await setOption('directory',dir); } catch { F.notify('已连接，本次会话有效'); }
      }
    } catch(e) { report(e); }
  };
  F.disconnect = async () => {
    W.dir = null;
    await setOption('directory',null);
    await localLibrary();
  };
  F.reloadLibrary = async () => {
    try {
      if (W.dir) await scan(W.dir,true);
      else { await localLibrary(); F.notify('资源库已刷新'); }
    } catch(e) { report(e); }
  };

  async function writeFile(kind,name,blob) {
    const dir = W.dir;
    if (dir) {
      if (!await allowed(dir,true)) throw Error('未获得配置目录读写权限');
      if (!W.connected) await scan(dir);
      const previous = W.entries.get(idFor(kind,name));
      const folder = previous?.handle || !folders[kind] ? dir : await dir.getDirectoryHandle(folders[kind],{create:true});
      const filename = F.packageName(kind,name);
      const file = previous?.handle || await folder.getFileHandle(filename,{create:true});
      const existing = await file.getFile();
      if (existing.size) {
        const doc = validate(await F.readJSON(existing),existing.name);
        if (doc.kind !== kind || doc.name !== name) throw Error('同名文件已存在，请更改名称');
        if (previous && previous.modified !== existing.lastModified) throw Error('文件已在外部修改，请刷新资源库后再保存');
      }
      const writable = await file.createWritable();
      try { await writable.write(blob); await writable.close(); }
      catch(e) { await writable.abort().catch(()=>{}); throw e; }
      if (kind !== 'shortcuts') {
        const id = idFor(kind,name);
        W.entries.set(id,{ id,kind,name,handle:file,modified:(await file.getFile()).lastModified });
      }
    } else if (kind === 'shortcuts') await setOption('keys',await F.readJSON(blob));
    else {
      const id = idFor(kind,name);
      const entry = { id,kind,name,blob,modified:Date.now() };
      await table('entries','put',entry,id);
      W.entries.set(id,entry);
    }
    F.renderShelf?.();
  }

  F.applyKeys = async keys => {
    try {
      await writeFile('shortcuts','快捷键',F.blobJSON(F.shortcutFile(keys)));
      setKeys(keys);
      F.renderShelf?.();
      F.notify('快捷键已保存');
    } catch(e) { report(e); }
  };
  F.exportKeys = () => F.download(F.blobJSON(F.shortcutFile(F.bindings)),'shortcuts.json');

  async function save(graph,kind,download) {
    try {
      F.flushDraft();
      if (!W.ready) await F.shelfReady;
      const name = graph.name;
      const data = await F.packageGraph(structuredClone(graph),kind,S.assets,W.embed);
      const blob = F.blobJSON(data);
      if (!download) await writeFile(kind,name,blob);
      if (download || !W.dir) F.download(blob,F.packageName(kind,name));
      if (!download) F.notify('已保存到' + (W.dir ? ' ' + W.dir.name : '本地资源库'));
    } catch(e) { report(e); }
  }
  F.saveEffect = (graph,download = false) => save(F.reusable(graph),'effect',download);
  F.saveDocument = (download = false) => S.parents.length ? F.saveEffect(S.graph,download) : save(S.graph,'workflow',download);

  async function readEntry(item) {
    if (!item) throw Error('请刷新资源库');
    return item.handle ? item.handle.getFile() : item.blob;
  }
  F.backupLibrary = async (examples = false) => {
    try {
      const zip = F.archive();
      const add = (kind,name,blob) => zip.add(folders[kind]+'/'+F.packageName(kind,name),blob);
      if (examples) {
        for (const key of F.recipes) {
          const graph = F.types[key].recipe();
          await add('effect',graph.name,F.blobJSON(await F.packageGraph(graph,'effect',S.assets)));
        }
        for (const [key,create] of Object.entries(F.presets)) if (!F.recipes.includes(key)) {
          const graph = create();
          await add('workflow',graph.name,F.blobJSON(await F.packageGraph(graph,'workflow',S.assets)));
        }
      } else {
        for (const item of W.entries.values()) await add(item.kind,item.name,await readEntry(item));
      }
      const keys = examples ? F.defaultKeys() : F.bindings;
      await zip.add('shortcuts.json',F.blobJSON(F.shortcutFile(keys)));
      F.download(zip.finish(),examples ? 'Roxami-Examples.zip' : 'Roxami-Library.zip');
    } catch(e) { report(e); }
  };
  F.downloadEntry = async id => {
    try {
      const entry = W.entries.get(id);
      F.download(await readEntry(entry),F.packageName(entry.kind,entry.name));
    } catch(e) { report(e); }
  };
  F.removeLocalEntry = id => {
    const entry = W.entries.get(id);
    if (!entry || entry.handle) return;
    F.form('从资源库移除「'+entry.name+'」？','移除',null,async()=>{
      try {
        await table('entries','delete',id);
        W.entries.delete(id);
        F.renderShelf();
      } catch(e) { report(e); }
    });
  };
  async function useData(data,name,point,edit,edge,from) {
    const graph = await F.unpackGraph(data,S.assets,name);
    let result;
    if (F.packageKind(data,name)==='effect') result=F.insertEffect(graph,point,edit,edge,from);
    else F.replace(graph);
    if (matchMedia('(max-width:900px)').matches) F.toggleShelf('');
    return result;
  }
  F.useEntry = async (id,point,edit = false,edge,from) => {
    try {
      const file = await readEntry(W.entries.get(id));
      return await useData(await F.readJSON(file),file.name,point,edit,edge,from);
    } catch(e) { report(e); }
  };
  F.openDataFile = async (file,point) => {
    try {
      const data = await F.readJSON(file);
      const doc = validate(data,file.name);
      if (doc.kind === 'shortcuts') return F.applyKeys(doc.keys);
      await useData(data,file.name,point,false);
    } catch(e) { report(e); }
  };
  F.importEntries = async files => {
    files = [...files];
    let total = 0;
    const failed = [];
    for (const file of files) {
      if (/\.zip$/i.test(file.name)) {
        try { files.push(...await F.libraryFiles(file)); }
        catch (e) { failed.push(F.issue(e)); }
        continue;
      }
      if (!/\.json$/i.test(file.name)) continue;
      try {
        const data = await F.readJSON(file);
        const doc = validate(data,file.name);
        if (doc.kind === 'shortcuts') {
          await writeFile(doc.kind,doc.name,F.blobJSON(F.shortcutFile(doc.keys)));
          setKeys(doc.keys);
        } else {
          // Validate embedded images before admitting an import to the library.
          const temp = new Map();
          try { await F.unpackGraph(data,temp,file.name); }
          finally { for (const a of temp.values()) a.dispose?.(); }
          // Importing a file should never replace an artist's existing revision.
          let name=doc.name, serial=2;
          while (W.entries.has(idFor(doc.kind,name))) {
            const suffix=' (' + serial++ + ')';
            name=doc.name.slice(0,64-suffix.length)+suffix;
          }
          await writeFile(doc.kind,name,F.blobJSON({...data,name,kind:'roxami.'+doc.kind}));
        }
        total++;
      } catch (e) { failed.push(file.name+' · '+F.issue(e)); }
    }
    F.renderShelf();
    F.notify('已导入 '+total+' 项'+(failed.length ? '，跳过 '+failed.length+' 项 · '+failed[0] : ''),!!failed.length);
  };
  F.shelfReady = (async () => {
    try {
      db = await connectDB();
      W.embed = (await option('embed')) !== false;
      W.dir = await option('directory') || null;
      if (W.dir) await scan(W.dir);
      else await localLibrary();
    } catch(e) { report(e); }
    finally { W.ready=true; F.renderShelf?.(); }
  })();
})();
