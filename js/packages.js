// JSON is data only. Never evaluate expressions or follow paths from a package.
(() => {
  'use strict';
  const F = globalThis.Flow;
  const MAX_PACKAGE = 128 * 1024 * 1024;
  const suffix = {workflow:'.flow.json',effect:'.fx.json',shortcuts:'.json'};
  const names = {workflow:'工作流',effect:'特效',shortcuts:'快捷键'};
  F.kindName = kind => names[kind];
  F.packageName = (kind,name) => kind === 'shortcuts' ? 'shortcuts.json' : F.safeName(name).slice(0,64) + suffix[kind];
  F.blobJSON = value => new Blob([JSON.stringify(value,null,2)],{type:'application/json'});
  F.packageKind = (data,name='') => {
    if (data?.kind === 'roxami.shortcuts' || data?.shortcuts && /^shortcuts\.json$/i.test(name)) return 'shortcuts';
    if (data?.kind === 'roxami.effect' || /\.fx\.json$/i.test(name)) return 'effect';
    if (Array.isArray(data?.nodes)) return 'workflow';
    throw Error('无法识别的配置文件');
  };
  F.readJSON = async file => {
    if (!file || file.size > MAX_PACKAGE) throw Error('配置文件超过 128 MB');
    try { return JSON.parse(await file.text()); }
    catch { throw Error('无法解析 ' + (file.name || '配置文件')); }
  };
  const base64 = file => new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(Error('无法读取素材 ' + file.name));
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',')+1));
    reader.readAsDataURL(file);
  });

  F.packageGraph = async (graph,kind,assets,embed = true) => {
    if (kind === 'effect' && !F.effectOutput(graph)) throw Error('特效需要一个已连接的图像输出');
    const data = { ...F.blueprint(graph), kind:'roxami.' + kind };
    F.deserialize(data);
    if (!embed) return data;
    const media = new Map();
    let bytes = 0;
    for (const [index,n] of [...F.walk(graph)].entries()) {
      if (!n.asset || n.asset === 'sample') continue;
      const asset = assets.get(n.asset);
      if (!asset) throw Error('找不到贴图，请重新选择素材');
      if (!media.has(n.asset)) {
        const files = [];
        for (const file of asset.files) {
          bytes += file.size;
          if (bytes > MAX_PACKAGE * .72) throw Error('素材超过 92 MB，可在资源库关闭「包含素材」后保存');
          files.push({name:file.name,type:file.type,base64:await base64(file)});
        }
        media.set(n.asset,{kind:asset.kind,refs:[],files});
      }
      media.get(n.asset).refs.push(index);
    }
    if (media.size) data.media = [...media.values()];
    return data;
  };
  F.unpackGraph = async (data,assets,name = '') => {
    const graph = F.deserialize(data,F.baseName(name || '未命名工作流'));
    if (F.packageKind(data,name) === 'effect' && !F.effectOutput(graph)) throw Error('特效缺少图像输出');
    if (!data.media) return graph;
    const all = [...F.walk(graph)], cache = new Map(), seen = new Set();
    try {
      if (!Array.isArray(data.media) || data.media.length > all.length) throw Error('无效的素材列表');
      for (const entry of data.media) {
        if (!Array.isArray(entry?.refs) || !entry.refs.length || !Array.isArray(entry.files) ||
            !entry.files.length || entry.files.length > 65535 || !['image','video'].includes(entry.kind)) throw Error('无效的素材信息');
        const video = entry.kind === 'video';
        const id = 'a'+crypto.randomUUID();
        for (const index of entry.refs) {
          const node = all[index];
          if (!Number.isInteger(index) || seen.has(index) || !node || !F.isMedia(node.type) ||
              (node.type === 'video-frames') !== video) throw Error('素材和节点不匹配');
          node.asset = id;
          seen.add(index);
        }
        const files = entry.files.map(f => {
          if (typeof f?.base64 !== 'string') throw Error('素材内容损坏');
          const bytes = Uint8Array.from(atob(f.base64),c=>c.charCodeAt(0));
          return new File([bytes],F.safeName(f.name),{type:String(f.type || '')});
        });
        cache.set(id,video ? await F.videoAsset(files[0]) : await F.imageAsset(files));
      }
    } catch(e) {
      for (const asset of cache.values()) asset.dispose?.();
      throw e;
    }
    for (const [id,asset] of cache) assets.set(id,asset);
    return graph;
  };
})();
