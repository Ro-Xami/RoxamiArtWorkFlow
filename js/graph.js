// The port keys and original parameter names also accept RoxamiStudios v1 blueprints.
(() => {
  'use strict';
  const F = globalThis.Flow = globalThis.Flow || {};
  const range = (key, label, value, min = 0, max = 100, unit = '%') =>
    ({ key, label, value, min, max, unit, kind: 'range' });
  const number = (key, label, value, min = 1, max = 4096, unit = '') =>
    ({ key, label, value, min, max, unit, kind: 'number' });
  const toggle = (key, label, value = false) => ({ key, label, value, kind: 'toggle' });
  const choice = (key, label, value, options) => ({ key, label, value, options, kind: 'select' });
  const directions = choice('direction', '排列方向', 'lr-tb', {
    'lr-tb': '从左到右，从上到下', 'rl-tb': '从右到左，从上到下',
    'lr-bt': '从左到右，从下到上', 'rl-bt': '从右到左，从下到上'
  });
  const sizes = Object.fromEntries([32, 64, 128, 256, 512, 1024, 2048].map(s => [s, s]));
  const define = (title, icon, color, params = [], inputs = ['图片'], output = '图片') =>
    ({ title, icon, color, params, inputs, output });

  F.groups = [
    ['输入', ['load-image', 'video-frames']],
    ['变换', ['resize', 'crop', 'flip-rotate']],
    ['色彩', ['color-adjust', 'grayscale', 'threshold', 'blend']],
    ['像素与图集', ['perfect-pixel', 'pixel-normal', 'lighting', 'sprite-split', 'sprite-merge']],
    ['输出', ['file-sort', 'export']]
  ];

  F.types = {
    'load-image': define('图像输入', 'Image', 'blue', [], []),
    'video-frames': define('视频拆帧', 'Film', 'blue', [number('fps', '采样帧率', 24, 1, 60, 'fps')], [], '帧序列'),
    resize: define('调整尺寸', 'Scaling', 'teal', [
      number('width', '宽度', 512, 1, 8192, 'px'), number('height', '高度', 512, 1, 8192, 'px'),
      choice('sampling', '采样', 'point', { point: '最近邻', smooth: '平滑' })
    ]),
    crop: define('裁剪', 'Crop', 'teal', [
      number('x', '起点 X', 0, 0, 16383, 'px'), number('y', '起点 Y', 0, 0, 16383, 'px'),
      number('w', '宽度', 256, 1, 16384, 'px'), number('h', '高度', 256, 1, 16384, 'px')
    ]),
    'flip-rotate': define('翻转与旋转', 'FlipHorizontal', 'teal', [
      toggle('flipH', '水平翻转'), toggle('flipV', '垂直翻转'),
      choice('rotate', '顺时针旋转', '0', { 0: '0°', 90: '90°', 180: '180°', 270: '270°' })
    ]),
    'color-adjust': define('色彩调整', 'SlidersHorizontal', 'pink', [
      range('brightness', '亮度', 0, -100), range('contrast', '对比度', 0, -100),
      range('saturation', '饱和度', 0, -100)
    ]),
    grayscale: define('灰度化', 'Contrast', 'pink'),
    threshold: define('阈值', 'ScanLine', 'pink', [range('value', '阈值', 128, 0, 255, '')]),
    blend: define('图层混合', 'Blend', 'pink', [
      choice('mode', '混合模式', 'normal', {
        normal: '正常', multiply: '正片叠底', screen: '滤色', overlay: '叠加', darken: '变暗', lighten: '变亮'
      }),
      range('opacity', '不透明度', 100)
    ], ['图片A', '图片B']),
    'perfect-pixel': define('完美像素', 'Grid3x3', 'purple', [
      choice('gridMode', '网格尺寸', 'auto', { auto: '自动检测', power2: '2 的幂', manual: '手动' }),
      { ...choice('gridW', '宽度', '256', sizes), when: ['gridMode', 'power2'] },
      { ...choice('gridH', '高度', '256', sizes), when: ['gridMode', 'power2'] },
      { ...number('gridWManual', '宽度', 256), when: ['gridMode', 'manual'] },
      { ...number('gridHManual', '高度', 256), when: ['gridMode', 'manual'] },
      choice('method', '采样方式', 'center', { center: '中心采样', median: '中位数', majority: '多数色' }),
      range('refine', '精炼强度', 25, 0, 50), toggle('denoise', '减少杂色'),
      { ...range('denoiseThreshold', '合并阈值', 15, 1, 100, ''), when: ['denoise', true] }
    ]),
    'pixel-normal': define('像素法线', 'Box', 'purple', [
      range('width', '轮廓范围', 4, 1, 64, 'px'), range('softness', '轮廓软化', 75),
      range('outline', '轮廓权重', 75), range('brightness', '亮度权重', 25),
      range('strength', '法线强度', 150, 0, 2000), toggle('flip', '翻转绿色通道')
    ], ['图片'], '法线'),
    lighting: define('光照预览', 'Sun', 'amber', [
      range('ambient', '环境光', 24), { key: 'color', label: '光源颜色', kind: 'color', value: '#ffffff' },
      { key: 'lightX', kind: 'hidden', value: .25, min: 0, max: 1 },
      { key: 'lightY', kind: 'hidden', value: .2, min: 0, max: 1 }
    ], ['法线', '原图']),
    'sprite-split': define('拆分图集', 'Grid2x2', 'purple', [
      number('rows', '行数', 4, 1, 100), number('cols', '列数', 4, 1, 100), directions
    ], ['图集']),
    'sprite-merge': define('合并图集', 'LayoutGrid', 'purple', [
      number('rows', '行数', 4, 1, 100), directions
    ], ['图片'], '图集'),
    'file-sort': define('批量重命名', 'ListOrdered', 'mint', [
      { key: 'prefix', label: '文件名前缀', kind: 'text', value: 'output_' },
      number('startIndex', '起始编号', 0, 0, 9999), number('digits', '编号位数', 3, 1, 6)
    ]),
    export: define('图像输出', 'Download', 'mint', [
      choice('format', '输出格式', 'image/png', { 'image/png': 'PNG', 'image/jpeg': 'JPEG', 'image/webp': 'WebP' })
    ], ['图片'], null)
  };

  F.clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  F.cleanValue = (p, v) => {
    if (v == null) return p.value;
    if (p.kind === 'select') return Object.hasOwn(p.options, v) ? String(v) : p.value;
    if (p.kind === 'toggle') return typeof v === 'boolean' ? v : p.value;
    if (p.kind === 'text') return String(v).slice(0, 80);
    if (p.kind === 'color') return /^#[0-9a-f]{6}$/i.test(v) ? String(v) : p.value;
    if (!Number.isFinite(+v)) return p.value;
    return F.clamp(p.kind === 'hidden' ? +v : Math.round(+v), p.min, p.max);
  };

  F.cleanParams = (type, raw = {}) => {
    const source = { ...raw };
    if (type === 'perfect-pixel' && !source.gridMode) {
      source.gridMode = [source.gridWMode, source.gridHMode].find(mode => mode && mode !== 'auto');
    }
    return Object.fromEntries(F.types[type].params.map(p => [p.key, F.cleanValue(p, source[p.key])]));
  };

  let serial = 0;
  F.nextId = () => 'n' + (++serial);
  F.createNode = (type, x, y, params) => ({
    id: F.nextId(), type, x, y, enabled: true, params: F.cleanParams(type, params)
  });

  // Only a single source per input. Reject a cycle before replacing a good edge.
  F.connect = (graph, fromId, toId, port) => {
    const from = graph.nodes.find(n => n.id === fromId);
    const to = graph.nodes.find(n => n.id === toId);
    const fromPort = from && F.types[from.type].output;
    if (!fromPort || !to || !F.types[to.type].inputs.includes(port)) throw Error('无效的节点端口');
    const seen = new Set([toId]);
    for (const id of seen) {
      if (id === fromId) throw Error('节点之间不能形成环路');
      for (const edge of graph.connections) if (edge.fromNodeId === id) seen.add(edge.toNodeId);
    }
    const existing = graph.connections.find(e => e.toNodeId === toId && e.toPort === port);
    if (existing?.fromNodeId === fromId) return false;
    if (existing) graph.connections.splice(graph.connections.indexOf(existing), 1);
    graph.connections.push({ fromNodeId: fromId, fromPort, toNodeId: toId, toPort: port });
    return true;
  };

  F.empty = () => ({ name: '未命名工作流', nodes: [], connections: [], fps: 12 });
  F.example = () => {
    const graph = F.empty();
    graph.name = '像素法线工作流';
    const image = F.createNode('load-image', 0, 124);
    image.asset = 'sample';
    const normal = F.createNode('pixel-normal', 364, 0);
    const output = F.createNode('export', 780, 35);
    const light = F.createNode('lighting', 780, 244);
    graph.nodes.push(image, normal, output, light);
    F.connect(graph, image.id, normal.id, '图片');
    F.connect(graph, normal.id, output.id, '图片');
    F.connect(graph, normal.id, light.id, '法线');
    F.connect(graph, image.id, light.id, '原图');
    return graph;
  };

  // The file stores graph structure, never local file paths or image bytes.
  F.serialize = graph => JSON.stringify({
    version: 2, name: graph.name, fps: graph.fps,
    nodes: graph.nodes.map(({ id, type, x, y, params, enabled, asset }) => ({
      id, type, x: Math.round(x), y: Math.round(y), params, enabled,
      sample: asset === 'sample' || undefined
    })),
    connections: graph.connections
  }, null, 2);

  F.deserialize = (data, fallbackName = '未命名工作流') => {
    if (!Array.isArray(data?.nodes) || !Array.isArray(data?.connections)
        || data.nodes.length > 300 || data.connections.length > 600) throw Error('无效的工作流文件');
    const graph = F.empty();
    graph.name = (typeof data.name === 'string' && data.name.trim() || fallbackName).slice(0, 64);
    graph.fps = F.clamp(Math.round(+data.fps) || 12, 1, 60);
    const ids = new Map();
    for (const raw of data.nodes) {
      if (!raw || typeof raw.type !== 'string' || !Object.hasOwn(F.types, raw.type)) throw Error('工作流包含未知节点');
      if (typeof raw.id !== 'string' || !raw.id || ids.has(raw.id)) throw Error('无效的节点编号');
      const node = F.createNode(raw.type, F.clamp(+raw.x || 0, -1e5, 1e5),
        F.clamp(+raw.y || 0, -1e5, 1e5), raw.params);
      node.enabled = raw.enabled !== false;
      if (raw.sample === true && raw.type === 'load-image') node.asset = 'sample';
      ids.set(raw.id, node.id);
      graph.nodes.push(node);
    }
    for (const edge of data.connections) {
      F.connect(graph, ids.get(edge.fromNodeId), ids.get(edge.toNodeId), edge.toPort);
    }
    return graph;
  };
})();
