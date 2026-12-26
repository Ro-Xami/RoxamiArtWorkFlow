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
      const instance = new Worker('js/worker.js');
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

  async function compute(type, params, frames, index) {
    const args = [type, params, frames, index];
    if (type === 'sprite-split' || (type !== 'perfect-pixel' &&
      frames.every(f => f.width * f.height < 65536) && !(params.width * params.height > 65536))) {
      return F.process(...args);
    }
    if (worker === undefined) worker = startWorker();
    if (!worker) return F.process(...args);
    return new Promise((resolve, reject) => {
      const id = ++taskId;
      jobs.set(id, { resolve, reject, fallback: () => Promise.resolve().then(() => F.process(...args)).then(resolve, reject) });
      worker.postMessage({ id, args });
    });
  }

  function makeStream(node, inputs, asset) {
    const { type, enabled } = node, p = { ...node.params };
    const fail = problem => ({ count: 0, problem, read: async () => { throw Error(problem); } });
    if (!enabled) return inputs[0] ? { count: inputs[0].count, read: inputs[0].read, problem: inputs[0].problem } : fail('节点已停用');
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
    if (type === 'export') return { count: first.count, read: first.read };
    if (type === 'sprite-merge') return { count: 1, read: cached(() => F.merge(first, p)) };
    const cells = type === 'sprite-split' ? p.rows * p.cols : 1;
    const count = Math.max(...inputs.map(input => input.count)) * cells;
    if (count > 65535) return fail('序列过长，请减少帧数');
    if (inputs.length > 1 && inputs.some(i => i.count !== 1 && i.count !== count)) return fail('两组序列的帧数不一致');

    const read = cached(async index => {
      const frames = await Promise.all(inputs.map(i => i.read(i.count === 1 ? 0 : Math.floor(index / cells))));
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
    return { count, read };
  }

  F.plan = (graph, assets, previous = new Map()) => {
    const map = new Map();
    const nodes = new Map(graph.nodes.map(node => [node.id, node]));
    const edges = new Map(graph.connections.map(c => [c.toNodeId + ':' + c.toPort, c.fromNodeId]));
    const pending = new Set();
    function visit(node) {
      if (map.has(node.id)) return map.get(node.id);
      if (pending.has(node.id)) throw Error('工作流包含环路');
      pending.add(node.id);
      const inputs = F.types[node.type].inputs.map(key => {
        const upstream = nodes.get(edges.get(node.id + ':' + key));
        return upstream && visit(upstream);
      });
      const asset = assets.get(node.asset);
      const before = previous.get(node.id);
      const signature = JSON.stringify([node.type, node.enabled, node.params]);
      const unchanged = before && before.signature === signature && before.asset === asset
        && inputs.every((input, i) => before.inputs[i] === input);
      const stream = unchanged ? before : { ...makeStream(node, inputs, asset), inputs, signature, asset };
      pending.delete(node.id);
      map.set(node.id, stream);
      return stream;
    }
    graph.nodes.forEach(visit);
    return map;
  };
})();
