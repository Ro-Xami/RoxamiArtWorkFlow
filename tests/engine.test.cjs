const { test } = require('node:test');
const assert = require('node:assert/strict');
const { inflateSync } = require('node:zlib');
for (const name of ['graph','pixel-normal','perfect-pixel','operations','engine','media']) require('../js/' + name + '.js');
const F = globalThis.Flow;
const frame = (width, height, pixel = () => [30, 100, 180, 255], name = 'sample') => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set(pixel(i % width, Math.floor(i / width)), 4 * i);
  return { width, height, data, name };
};
const pixel = (image, x, y) => Array.from(image.data.subarray(4*(image.width*y+x), 4*(image.width*y+x)+4));
const run = (type, p, ...inputs) => F.process(type, F.cleanParams(type, p), inputs, 0);
const normal = (src, params) => run('pixel-normal', params, src);

test('pixel-normal yields exactly the original 6×4 reference bytes, including partial alpha', () => {
  const data = Uint8ClampedArray.from({ length: 24*4 }, (_, i) => i%4 === 3
    ? [0,35,127,128,182,255,255,255][Math.floor(i/4)%8] : i*13%256);
  const actual = normal({ data, width: 6, height: 4 });
  assert.equal(Buffer.from(actual.data).toString('hex'),
    '000000008bb4f3235a95f77f3586e680a898f6b6cda0dfff3ac3d2ff86e4cdff00000000814ff523842bdf7fb04ae980' +
    '1a77ccb65da0f6ffd1acd7ffbcbdddff0000000095baef23304bd47f641dcc80b326cab68d3fedff6e6ffdffc07bedff');
});

test('isolating contour and luminance, flipping green, moving the light', () => {
  const make = stripe => frame(23, 23, (x, y) => {
    const value = stripe && x === 11 ? 230 : 110;
    return [value, value, value, (x - 11) ** 2 + (y - 11) ** 2 <= 100 ? 255 : 0];
  });
  const a = make(false), b = make(true);
  const p = { brightness: 0, softness: 38, width: 4 };
  const map = normal(a, p);
  assert.deepEqual(map.data, normal(b, p).data);
  assert.notDeepEqual(normal(b, { outline: 0 }).data, normal(a, { outline: 0 }).data);
  assert.deepEqual(pixel(map, 11, 11), [128,128,255,255]);
  assert.deepEqual(pixel(map, 0, 0), [0,0,0,0]);
  assert.ok(pixel(map,1,11)[0] < 128 && pixel(map,21,11)[0] > 128);
  const other = normal(a, { ...p, flip: true });
  for (let i = 0; i < map.data.length; i += 4) {
    if (!a.data[i+3]) continue;
    assert.equal(map.data[i+1] + other.data[i+1], 255);
    for (const c of [0,2,3]) assert.equal(map.data[i+c], other.data[i+c]);
  }
  const top = { lightX: .5, lightY: 0 };
  const bottom = { lightX: .5, lightY: 1 };
  const lit = (n, light) => pixel(run('lighting', light, n, a), 11, 1)[0];
  assert.ok(lit(map, top) > lit(map, bottom));
  assert.ok(lit(other, top) < lit(other, bottom));
  assert.throws(() => run('lighting', top, map, frame(2,3)), /尺寸/);
});

test('one-pixel, transparent, zero strength and extreme values', () => {
  assert.deepEqual(pixel(normal(frame(1,1)),0,0),[128,128,255,255]);
  const data = frame(5, 8, (x, y) => [x, 230, y, x * 63]);
  const zero = normal(data, { strength: 0, width: 64 });
  assert.deepEqual(pixel(zero, 3, 4), [128,128,255,189]);
  assert.deepEqual(pixel(zero, 0, 5), [0,0,0,0]);
  const max = normal(data,{ width: 64, strength: 2000, softness: 100 });
  for (let i = 3; i < data.data.length; i += 4) assert.equal(max.data[i], data.data[i]);
});

test('one loader can feed both normal and light without re-decoding or reprocessing', async () => {
  const graph = F.example();
  const [input, mapper, output, lamp] = graph.nodes;
  let reads = 0;
  const assets = new Map([['sample', { count: () => 3, read: i => { reads++; return frame(8,6,undefined,'图'+i); } }]]);
  const plan = F.plan(graph, assets);
  const [normals, file, lit] = await Promise.all([mapper, output, lamp].map(n => plan.get(n.id).read(1)));
  assert.equal(reads,1);
  assert.equal(normals, file);
  assert.equal(file.name,'图1_normal');
  assert.equal(lit.name,'图1_lit');
  assert.equal(plan.get(input.id).count,3);
  lamp.params.lightX = .9;
  const changed = F.plan(graph, assets, plan);
  assert.equal(changed.get(mapper.id), plan.get(mapper.id));
  assert.notEqual(changed.get(lamp.id), plan.get(lamp.id));
  assert.notDeepEqual((await changed.get(lamp.id).read(1)).data,lit.data);
  mapper.enabled = false;
  const bypass = F.plan(graph,assets,changed);
  assert.equal(await bypass.get(output.id).read(1), await plan.get(input.id).read(1));
});

test('v1 JSON and current JSON round trip, invalid graphs stay rejected', () => {
  const old = {
    version: 1,
    nodes: [
      {id:'n2', type:'load-image', x:2, y:73}, {id:'n5', type:'perfect-pixel', x:314, y:0, params:{ gridWMode:'manual' }},
      {id:'n6',type:'export',x:640,y:30,params:{format:'image/webp'}}
    ],
    connections: [
      {fromNodeId:'n2',fromPort:'图片',toNodeId:'n5',toPort:'图片'},
      {fromNodeId:'n5',fromPort:'图片',toNodeId:'n6',toPort:'图片'}
    ]
  };
  const graph = F.deserialize(old);
  assert.equal(graph.nodes[1].params.gridMode,'manual');
  assert.equal(graph.nodes[2].params.format,'image/webp');
  const mid = F.createNode('pixel-normal', 500, 100);
  graph.nodes.push(mid);
  F.connect(graph,graph.nodes[1].id,mid.id,'图片');
  F.connect(graph,mid.id,graph.nodes[2].id,'图片');
  assert.equal(graph.connections.length,3);
  const text = F.serialize(graph);
  assert.throws(() => F.connect(graph, mid.id, graph.nodes[1].id, '图片'), /环路/);
  assert.equal(F.serialize(graph),text);
  assert.equal(F.deserialize(JSON.parse(text)).connections.length,3);
  assert.throws(() => F.deserialize({ ...old, nodes: [{ type:'__proto__' }] }), /未知节点/);
  assert.throws(() => F.deserialize({ ...old, nodes: [...old.nodes,old.nodes[0]] }), /编号/);
  assert.throws(() => F.deserialize({ ...old, connections: [{ fromNodeId: 'missing' }] }), /端口/);
  assert.equal(F.cleanParams('pixel-normal',{width:1000}).width,64);
  assert.equal(F.cleanParams('export',{format:'text/html'}).format,'image/png');
});

test('rotate, crop, resize and color operators preserve pixel coordinates and alpha', () => {
  const a = frame(3,2,(x,y) => [x+y*3,50,150,190]);
  const first = image => [...image.data].filter((_,i) => !(i%4));
  assert.deepEqual(first(run('flip-rotate',{rotate:'90'},a)),[3,0,4,1,5,2]);
  assert.deepEqual(first(run('flip-rotate',{rotate:'270'},a)),[2,5,1,4,0,3]);
  assert.deepEqual(first(run('flip-rotate',{flipH:true},a)),[2,1,0,5,4,3]);
  assert.deepEqual(first(run('crop',{x:1,y:1,w:9,h:4},a)),[4,5]);
  assert.deepEqual(first(run('resize',{width:6,height:2},a)),[0,0,1,1,2,2,3,3,4,4,5,5]);
  assert.throws(() => run('crop',{x:3},a), /起点/);
  assert.deepEqual(run('color-adjust',{},a).data,a.data);
  assert.deepEqual(pixel(run('threshold',{value:0},a),0,0),[255,255,255,190]);
  const gray = pixel(run('grayscale',{},a),0,0);
  assert.equal(gray[0],gray[2]);
  assert.equal(gray[3],190);
  assert.deepEqual(run('blend',{opacity:0},frame(3,2),a).data,a.data);
  assert.deepEqual(run('blend',{opacity:100},frame(3,2),a).data,frame(3,2).data);
});

test('sprite → frames → normal → merge is cell aligned in all four directions', async () => {
  const input = frame(12,8,(x,y)=>[x*10,y*10,80,255]);
  for (const direction of ['lr-tb','lr-bt','rl-tb','rl-bt']) {
    const p = {rows:2,cols:3,direction};
    const sprites = {count:6,read: async i=>F.process('sprite-split',p,[input],i)};
    assert.deepEqual((await F.merge(sprites,p)).data,input.data);
    const graph = F.empty();
    graph.nodes = ['load-image','sprite-split','pixel-normal','file-sort','sprite-merge','export']
      .map(type => F.createNode(type,0,0,p));
    graph.nodes[0].asset = 'data';
    for (let i=1;i<graph.nodes.length;i++) {
      F.connect(graph,graph.nodes[i-1].id,graph.nodes[i].id,i===1?'图集':'图片');
    }
    const sources = new Map([['data',{count:()=>1,read:()=>input}]]);
    const plans = F.plan(graph,sources);
    const renamed = plans.get(graph.nodes[3].id);
    assert.equal(renamed.count,6);
    assert.equal((await renamed.read(5)).name,'output_005');
    const atlas = await plans.get(graph.nodes[5].id).read(0);
    for (let i=0;i<6;i++) {
      const cell = F.process('sprite-split',p,[atlas],i);
      assert.deepEqual(cell.data,normal(await sprites.read(i)).data);
    }
  }
  assert.throws(() => run('sprite-split',{rows:5,cols:1},input),/整除/);
});

test('Perfect Pixel center, median and majority retain a simple pixel grid', () => {
  const a = frame(8,8,(x,y) => [Math.floor(x/4)*255,Math.floor(y/4)*255,20,255]);
  for (const method of ['center','median','majority']) {
    const out = run('perfect-pixel',{ gridMode:'manual',gridWManual:2,gridHManual:2,refine:0,method },a);
    assert.equal(out.width,2);
    assert.deepEqual(pixel(out,1,1),[255,255,20,255]);
    assert.deepEqual(pixel(out,0,1),[0,255,20,255]);
  }
});

test('automatic grid, coarse median sampling and alpha-aware denoising', () => {
  const image = frame(128,128,(x,y) => {
    const a = x >> 3, b = y >> 3;
    return [(a*17+b*43)%256, (a*61+b*19)%256, (a*23+b*53)%256,255];
  });
  const detected = run('perfect-pixel', { gridMode:'auto' }, image);
  assert.equal(detected.width,16);
  assert.equal(detected.height,16);
  const median = run('perfect-pixel', { gridMode:'manual', gridWManual:1, gridHManual:1, method:'median' }, image);
  const expected = [0,1,2,3].map(c => {
    const channel = image.data.filter((v,i) => i%4 === c);
    return channel.sort()[channel.length >> 1];
  });
  assert.deepEqual(pixel(median,0,0),expected);
  const keys = [[24,3,89,240],[27,3,89,240],[24,3,89,90],[14,200,250,0],[24,3,89,240]];
  const palette = frame(5,1,x => keys[x]);
  const reduced = run('perfect-pixel',{
    gridMode:'manual', gridWManual:5, gridHManual:1, denoise:true, denoiseThreshold:5
  },palette);
  assert.deepEqual(pixel(reduced,1,0),keys[0]);
  assert.deepEqual(pixel(reduced,2,0),keys[2]);
  assert.deepEqual(pixel(reduced,3,0),[0,0,0,0]);
});

test('raw PNG keeps RGB values on semi-transparent edges', async () => {
  const image = frame(8,6,(x,y) => [43+x,205-y,247,x*3+y]);
  const blob = await F.encode(image);
  const png = Buffer.from(await blob.arrayBuffer());
  assert.equal(png.toString('ascii',37,41),'IDAT');
  const raw = inflateSync(png.subarray(41,41+png.readUInt32BE(33)));
  for (let y=0;y<6;y++) {
    assert.equal(raw[y*33],0);
    assert.deepEqual(raw.subarray(y*33+1,(y+1)*33),Buffer.from(image.data.slice(y*32,(y+1)*32)));
  }
});
