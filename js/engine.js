// A stream computes one requested frame at a time. It can be shared by any
// number of branches, and survives graph edits that did not affect its inputs.
(() => {
  'use strict';
  const F = globalThis.Flow;
  const cache = new Map();
  const maxBytes = 128 * 1024 * 1024;
  let cacheBytes = 0, nextStream = 0;

  function remember(key, frame) {
    cache.set(key, frame);
    cacheBytes += frame.data.byteLength;
    while (cacheBytes > maxBytes || cache.size > 512) {
      const first = cache.keys().next().value;
      cacheBytes -= cache.get(first).data.byteLength;
      cache.delete(first);
    }
  }
  F.clearCache = () => { cache.clear(); cacheBytes = 0; };

  function cached(read) {
    const tag = ++nextStream;
    const pending = new Map();
    return async index => {
      const key = tag + ':' + index;
      if (cache.has(key)) {
        const hit = cache.get(key);
        cache.delete(key);
        cache.set(key, hit);
        return hit;
      }
      if (pending.has(index)) return pending.get(index);
      const task = Promise.resolve().then(() => read(index)).then(frame => {
        remember(key, frame);
        return frame;
      }).finally(() => pending.delete(index));
      pending.set(index, task);
      return task;
    };
  }

  let worker, taskId = 0;
  const jobs = new Map();
  function startWorker() {
    if (typeof Worker === 'undefined' || location.protocol === 'file:') return null;
    try {
      const instance = new Worker('js/worker.js?v=4');
      instance.onmessage = ({ data }) => {
        const job = jobs.get(data.id);
        jobs.delete(data.id);
        if (data.error) job.reject(Error(data.error));
        else job.resolve(data.frame);
      };
      instance.onerror = e => {
        e.preventDefault();
        instance.terminate();
        worker = null;
        for (const job of jobs.values()) job.fallback();
        jobs.clear();
      };
      return instance;
    } catch { return null; }
  }

  async function compute(type, params, frames, index, material = false) {
    const args = [type, params, frames, index];
    const process = material ? F.shade : F.process;
    const cheap = material
      ? F.types[type].compact || index.width * index.height < 131072
      : type === 'sprite-split' || (type !== 'perfect-pixel' &&
        frames.every(f => f.width * f.height < 65536) && !(params.width * params.height > 65536));
    if (cheap) return process(...args);
    if (worker === undefined) worker = startWorker();
    if (!worker) return process(...args);
    return new Promise((resolve, reject) => {
      const id = ++taskId;
      jobs.set(id, { resolve, reject, fallback: () => Promise.resolve().then(() => process(...args)).then(resolve, reject) });
      worker.postMessage({ id, args, material });
    });
  }

  const fail = problem => ({ count: 0, problem, read: async () => { throw Error(problem); } });

  function scaledInput(frame, width, height) {
    if (frame.width === width && frame.height === height) return frame;
    const result = F.process('resize', { width, height, sampling: 'point' }, [frame]);
    return { ...result, name: frame.name, numbered: frame.numbered };
  }

  // A material has no intrinsic pixel grid. Evaluate UVs and intermediate math at
  // the consumer's resolution, keeping native texels for a texture sampler.
  function materialStream(node, p, inputs, graph) {
    const type = node.type, def = F.types[type];
    const { fps = 12, duration = 2, fxWidth = 256, fxHeight = 256 } = graph;
    const dependencies = inputs.filter(Boolean);
    const missing = def.pins.find((pin,i) => pin.required && !inputs[i]);
    if (missing) return fail('请连接' + missing.name);
    const broken = dependencies.find(input => input.problem);
    if (broken) return fail(broken.problem);
    const autoTime = def.pins.some((pin,i) => pin.kind === 'time' && !inputs[i]);
    const moves = type === 'panner' ? (p.speedU || p.speedV || inputs[2])
      : type === 'flipbook' ? p.rate : p.speed || (type === 'rotator' && inputs[3]);
    const timed = type === 'time' || !!(autoTime && moves) || dependencies.some(input => input.timed);
    const count = timed ? Math.max(1, Math.round(duration * fps)) : Math.max(1, ...dependencies.map(i => i.count));
    if (!timed && dependencies.some(i => i.count !== 1 && i.count !== count)) return fail('两组序列的帧数不一致');
    const reference = type === 'texture-sample' && p.size === 'canvas' ? null
      : dependencies.map(input => input.raw ? input.reference : input).find(Boolean);
    const size = async index => {
      if (!reference) return { width: fxWidth, height: fxHeight };
      const { width, height } = await reference.read(index % reference.count);
      return { width, height };
    };
    const render = cached(async key => {
      const [index,width,height] = key.split(':').map(Number);
      F.checkSize(width,height);
      const frames = await Promise.all(inputs.map(async (input,i) => {
        if (!input) return null;
        const frame = index % input.count;
        const native = type === 'texture-sample' && i === 0;
        const value = input.raw
          ? await input.raw(frame, native ? await input.size(frame) : { width, height })
          : await input.read(frame);
        const pin = def.pins[i];
        const lanes = value.lanes || 4;
        if ((pin.kind === 'uv' || pin.kind === 'vector') && lanes !== 2) throw Error(pin.name + ' 需要二维向量');
        if (pin.kind === 'time' && lanes !== 1) throw Error('Time 需要标量');
        if (pin.kind === 'scalar' && lanes === 2) throw Error(pin.name + ' 需要标量或颜色');
        return input.raw || native ? value : scaledInput(value,width,height);
      }));
      const value = await compute(type, p, frames, { width, height, seconds: index / fps, duration }, true);
      const source = frames.find(f => f?.source || (f && !f.lanes));
      return { ...value, width, height, name: source?.name || type, numbered: source?.numbered, source: !!source };
    });
    const raw = (i, resolution) => render(i + ':' + resolution.width + ':' + resolution.height);
    const raster = (value, inspect) => {
      const { width, height, name, numbered } = value;
      const data = F.materialFrame(value,width,height,inspect);
      return { ...data, name, numbered };
    };
    const read = cached(async i => raster(await raw(i,await size(i)),false));
    const preview = async i => {
      const v = await raw(i,await size(i));
      if (def.compact) return F.materialFrame(v,1,1);
      if (v.lanes === 2) return raster(v,true);
      return read(i);
    };
    return { count, read, timed, raw, size, reference, preview };
  }

  function makeStream(node, inputs, asset, graph) {
    const { type, enabled } = node, p = { ...node.params };
    if (!enabled) return inputs[0] ? { ...inputs[0] } : fail('节点已停用');
    if (type === 'fx-input') return fail('请连接外层输入');
    if (F.types[type].material && !F.isMedia(type)) return materialStream(node, p, inputs, graph);
    if (!inputs.length) {
      if (!asset) return fail(type === 'video-frames' ? '请选择视频' : '请选择图像');
      const count = asset.count(p.fps);
      if (!count || count > 65535) return fail('帧数超出范围');
      return { count, read: cached(index => asset.read(index, p.fps)) };
    }
    const missing = inputs.findIndex(input => !input);
    if (missing >= 0) return fail('请连接' + F.types[type].inputs[missing]);
    const invalid = inputs.find(input => input.problem);
    if (invalid) return fail(invalid.problem);
    const first = inputs[0];
    if (type === 'export') return { count: first.count, read: first.read, timed: first.timed };
    if (type === 'sprite-merge') return { count: 1, read: cached(() => F.merge(first, p)) };
    const cells = type === 'sprite-split' ? p.rows * p.cols : 1;
    const timed = inputs.some(input => input.timed);
    const count = Math.max(...inputs.filter(i => !timed || i.timed).map(i => i.count)) * cells;
    if (count > 65535) return fail('序列过长，请减少帧数');
    if (!timed && inputs.length > 1 && inputs.some(i => i.count !== 1 && i.count !== count)) return fail('两组序列的帧数不一致');

    const read = cached(async index => {
      const frames = await Promise.all(inputs.map(i => i.read(Math.floor(index / cells) % i.count)));
      const a = frames[0];
      if (type === 'file-sort') {
        return { ...a, name: p.prefix + String(p.startIndex + index).padStart(p.digits, '0'), numbered: true };
      }
      const out = await compute(type, p, frames, index);
      let name = a.name;
      if (type === 'pixel-normal') name += '_normal';
      if (type === 'lighting') name = frames[1].name + '_lit';
      if (type === 'sprite-split') name += '_' + String(index + 1).padStart(3, '0');
      return { ...out, name, numbered: a.numbered };
    });
    return { count, read, timed };
  }

  F.plan = (graph, assets, previous = new Map(), bindings = new Map()) => {
    const map = new Map();
    const nodes = new Map(graph.nodes.map(node => [node.id, node]));
    const edges = new Map(graph.connections.map(c => [c.toNodeId + ':' + c.toPort, c.fromNodeId]));
    const pending = new Set();
    function visit(node) {
      if (map.has(node.id)) return map.get(node.id);
      if (pending.has(node.id)) throw Error('工作流包含环路');
      pending.add(node.id);
      const def = F.definition(node);
      const inputs = def.inputs.map(key => {
        const upstream = nodes.get(edges.get(node.id + ':' + key));
        return upstream && visit(upstream);
      });
      const asset = assets.get(node.asset);
      const before = previous.get(node.id);
      const settings = def.material && [graph.fps, graph.duration, graph.fxWidth, graph.fxHeight];
      const signature = JSON.stringify([node.type, node.enabled, node.params, settings, node.inner]);
      const unchanged = before && before.signature === signature && before.asset === asset && before.inputs?.length === inputs.length
        && inputs.every((input, i) => before.inputs[i] === input);
      let stream;
      if (node.key && bindings.has(node.key)) stream = bindings.get(node.key);
      else if (unchanged) stream = before;
      else if (node.enabled && node.inner) {
        const external = new Map();
        def.inputs.forEach((key,i) => { if (inputs[i]) external.set(key,inputs[i]); });
        const inside = F.plan({ ...node.inner, ...F.clockSettings(graph) }, assets, before?.inside, external);
        const result = F.effectOutput(node.inner);
        const source = result ? inside.get(result.id) : fail('子图需要一个已连接的图像输出');
        stream = { ...source, inside, inputs, signature, asset };
      } else stream = { ...makeStream(node, inputs, asset, graph), inputs, signature, asset };
      pending.delete(node.id);
      map.set(node.id, stream);
      return stream;
    }
    graph.nodes.forEach(visit);
    return map;
  };
})();
