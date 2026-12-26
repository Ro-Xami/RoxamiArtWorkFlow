// Templates use exactly the same editable nodes and connections as user projects.
(() => {
  'use strict';
  const F = globalThis.Flow;
  function template(name, build) {
    return () => {
      const graph = { ...F.empty(), name, fps: 24 };
      const add = (type, x, y, params) => {
        const node = F.createNode(type, x, y, params);
        if (type === 'load-image') node.asset = 'sample';
        graph.nodes.push(node);
        return node;
      };
      const link = (a, b, port = F.types[b.type].inputs[0]) => F.connect(graph, a.id, b.id, port);
      build(add, link);
      return graph;
    };
  }

  F.presets = {
    flow: template('UV 流动贴图', (add, link) => {
      const uv = add('uv', 0, 84, { tileU: 2, tileV: 2 });
      const time = add('time', 0, 520);
      const image = add('load-image', 336, 0);
      const pan = add('panner', 336, 397, { speedU: .5, speedV: -.5 });
      const sample = add('texture-sample', 690, 180, { filter: 'point' });
      link(uv, pan);
      link(time, pan, 'Time');
      link(image, sample);
      link(pan, sample, 'UV');
      link(sample, add('export', 1040, 218));
    }),
    vortex: template('能量漩涡', (add, link) => {
      const twist = add('twirl', 0, 0, { strength: 1.05, radius: .68 });
      const time = add('time', 0, 460);
      const pan = add('panner', 333, 178, { speedU: 0, speedV: .5 });
      const noise = add('noise', 666, 93, { scale: 4, octaves: 5, mode: 'ridge', roughness: .48 });
      const gradient = add('gradient-map', 999, 93, {
        low: '#090a28', mid: '#5831ca', high: '#53fff7', contrast: 1.65, pivot: .36
      });
      link(twist, pan);
      link(time, pan, 'Time');
      link(pan, noise);
      link(noise, gradient);
      link(gradient, add('export', 1332, 151));
    }),
    dissolve: template('燃烧溶解', (add, link) => {
      const image = add('load-image', 0, 0);
      const time = add('time', 0, 503);
      const noise = add('noise', 352, 38, { scale: 5, seed: 38, roughness: .62 });
      const wave = add('sine', 352, 497, { period: 2, range: 'positive', phase: -.035 });
      const fx = add('dissolve', 690, 173, { color: '#ff651e', edge: .09, intensity: 2.6 });
      link(image, fx);
      link(noise, fx, '遮罩');
      link(time, wave);
      link(wave, fx, '进度');
      link(fx, add('export', 1040, 213));
    }),
    sweep: template('金色扫光', (add, link) => {
      const image = add('load-image', 0, 0);
      const time = add('time', 0, 390);
      const glow = add('sweep', 376, 40, { color: '#ffc963', phase: .5, width: .097 });
      link(image, glow);
      link(time, glow, 'Time');
      link(glow, add('export', 742, 137));
    }),
    rim: template('法线边缘光', (add, link) => {
      const image = add('load-image', 0, 0);
      const normal = add('pixel-normal', 348, 118, { strength: 310 });
      const rim = add('fresnel', 754, 138, { base: 0, power: 1.4, viewX: -.36, viewY: .18 });
      const glow = add('emissive', 1090, 0, { color: '#36daff', intensity: 2.2 });
      link(image, normal);
      link(normal, rim);
      link(image, glow);
      link(rim, glow, '遮罩');
      link(glow, add('export', 1430, 0));
    }),
    normal: F.example
  };
  for (const key of F.recipes) {
    const def = F.types[key];
    F.presets[key] = template(def.title, (add, link) => {
      const hasImage = def.pins.some(pin => pin.kind === 'image');
      const source = hasImage && add('load-image',0,46);
      const effect = add(key,hasImage ? 390 : 0,0);
      if (source) link(source,effect,F.preferredPort(source,effect));
      link(effect,add('export',effect.x + 406,62));
    });
  }
  const key = new URLSearchParams(globalThis.location?.search).get('preset');
  F.presetKey = Object.hasOwn(F.presets, key) ? key : '';
})();
