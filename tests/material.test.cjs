'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
for (const js of ['graph','material-nodes','material','effects','recipes','presets','pixel-normal','perfect-pixel',
    'operations','engine','shortcuts','packages']) require('../js/'+js+'.js');
const F = globalThis.Flow;
const img = (width,height,values) => ({width,height,data:new Uint8ClampedArray(values),name:'tex'});
const sample = img(2,1,[255,0,0,255, 0,255,0,255]);
const assets = new Map([['sample',{count:()=>1,read:async()=>sample}]]);
const field = (...values) => ({lanes:values.length,data:new Float32Array(values),uniform:true});
const shade = (type,params={},inputs=[],w=1,h=1,seconds=0) => F.shade(type,F.cleanParams(type,params),inputs,
  {width:w,height:h,seconds,duration:2});
const near = (v,expected,eps=1e-5) => assert.ok(Math.abs(v-expected)<eps,v+' ≠ '+expected);
const values = f=>Array.from(f.data);
function graph(...types) {
  const g={...F.empty(),fxWidth:8,fxHeight:6};
  for (const type of types) {
    const node=F.createNode(type,0,0);
    if (F.isMedia(type)) node.asset='sample';
    g.nodes.push(node);
  }
  const link=(a,b,port)=>F.connect(g,g.nodes[a].id,g.nodes[b].id,port || F.definition(g.nodes[b]).inputs[0]);
  return {g,link,n:g.nodes};
}
const streamFor = (g,n=g.nodes.at(-1))=>F.plan(g,assets).get(n.id);

test('UV texel centres, period, negative times and rotation conventions',()=>{
  assert.deepEqual(values(shade('uv',{},[],2,2)),[.25,.25,.75,.25,.25,.75,.75,.75]);
  assert.deepEqual(values(shade('uv',{tileU:3,tileV:-2,offsetV:.25})),[1.5,-.75]);
  near(shade('time',{mode:'phase',speed:-.5},[],1,1,.5).data[0],.875);
  near(shade('time',{period:.75,offset:-1},[],1,1,.5).data[0],.25);
  const p=shade('panner',{fractional:true},[field(.1,.2),field(2),field(-.15,.6)]);
  near(p.data[0],.8); near(p.data[1],.4);
  for (const [name,input] of [['rotator',field(.5)],['custom-rotator',field(.25)]]) {
    const q=shade(name,{},[field(1,.5),input]); near(q.data[0],.5); near(q.data[1],1);
  }
  assert.deepEqual(values(shade('flipbook',{cols:2,rows:2,rate:4},[],1,1,.5)),[.25,.75]);
  assert.deepEqual(values(shade('flipbook',{cols:2,rows:2,rate:4,loop:false},[],1,1,2)),[.75,.75]);
});
test('Texture Sample addressing and bilinear alpha weighting',()=>{
  const point=(wrap,x) => values(shade('texture-sample',{wrap,filter:'point'},[sample,field(x,.5)]));
  assert.deepEqual(point('repeat',-.25),[0,1,0,1]);
  assert.deepEqual(point('border',-.25),[0,0,0,0]);
  assert.deepEqual(point('mirror',-.25),[1,0,0,1]);
  assert.deepEqual(point('clamp',1.25),[0,1,0,1]);
  const red=img(2,1,[255,0,0,255, 0,0,0,0]);
  assert.deepEqual(values(shade('texture-sample',{},[red,field(.5,.5)])),[1,0,0,.5]);
  assert.deepEqual(values(shade('texture-sample',{},[sample],2)),[1,0,0,1,0,1,0,1]);
});
test('Float values stay unclamped between expressions, with vector broadcasting',()=>{
  const a=shade('multiply',{b:4},[field(1,-1,3)]);
  assert.deepEqual(values(a),[4,-4,12]);
  assert.deepEqual(values(shade('divide',{},[a,field(4)])),[1,-1,3]);
  assert.deepEqual(values(shade('lerp',{},[a,field(0),field(.25,.5,.75)])),[3,-2,3]);
  assert.deepEqual(values(shade('frac',{},[field(-.25,1.25)])),[.75,.25]);
  assert.deepEqual(values(shade('append',{},[field(1,2),field(3,4)])),[1,2,3,4]);
  near(shade('dot',{},[field(1,-2),field(3,7)]).data[0],-11);
  near(shade('sine',{period:2},[field(.5)]).data[0],1);
  near(shade('cosine',{period:1,range:'positive'},[field(.5)]).data[0],0);
  near(shade('smoothstep',{},[field(.5)]).data[0],.5);
  assert.throws(()=>shade('multiply',{},[field(1,2),field(1,2,3)]),/通道/);
});
test('Periodic noise, opaque dissolve endpoints and normal-facing Fresnel',()=>{
  for (const type of ['noise','voronoi']) {
    near(shade(type,{},[field(.175,.3)]).data[0],shade(type,{},[field(-.825,1.3)]).data[0],1e-4);
  }
  const base=field(.2,.4,.8,.5);
  assert.deepEqual(values(shade('dissolve',{progress:0},[base,field(0)])),values(base));
  near(shade('dissolve',{progress:1},[base,field(1)]).data[3],0);
  near(shade('fresnel',{base:.18},[field(.5,.5,1,1)]).data[0],.18);
  near(shade('fresnel',{base:.18},[field(1,.5,.5,1)]).data[0],1);
});
test('Default expressions all produce finite per-pixel values with required inputs',()=>{
  const names=F.fxGroups.flatMap(g=>g[1]).filter(k=>!F.types[k].recipe && !['fx-input','texture-param'].includes(k));
  for(const key of names) {
    const def=F.types[key];
    const args=def.pins.map(p=>!p.required?null:p.kind==='image'?field(.3,.2,.6,.8):field(.25));
    const result=shade(key,{},args,5,3,.175);
    assert.ok(result.data.every(Number.isFinite),key);
    assert.equal(result.data.length, result.lanes*(result.uniform ? 1 : 15),key);
  }
});
test('Timeline drives native and canvas resolutions, caching and output previews', async()=>{
  const {g,link,n}=graph('load-image','uv','time','panner','texture-sample','pixel-normal','export');
  link(1,3); link(2,3,'Time'); link(0,4); link(3,4,'UV'); link(4,5); link(5,6);
  assert.equal(F.preferredPort(n[2],'panner'),'Time');
  assert.equal(F.preferredPort(n[1],'texture-sample'),'UV');
  const c=structuredClone(g.connections);
  assert.throws(()=>link(0,3,'UV'),/类型/);
  assert.deepEqual(g.connections,c);
  const streams=F.plan(g,assets);
  const result=streams.get(n[6].id);
  assert.equal(result.count,24);
  assert.equal((await result.read(0)).width,2);
  assert.deepEqual((await streams.get(n[4].id).read(12)).data,new Uint8ClampedArray([0,255,0,255,255,0,0,255]));
  const same=F.plan(g,assets,streams);
  assert.strictEqual(result,same.get(n[6].id));
  g.duration=1.25; g.fps=20; n[4].params.size='canvas';
  const next=F.plan(g,assets,same);
  assert.strictEqual(next.get(n[0].id),same.get(n[0].id));
  assert.equal(next.get(n[6].id).count,25);
  const frame=await next.get(n[6].id).read(2);
  assert.equal(frame.width,8); assert.equal(frame.height,6);
  near((await next.get(n[2].id).preview(10)).values[0],.5);
});
test('Slider step uses its configured origin, vector and switch feed ordinary calculations',()=>{
  const node=F.createNode('slider',0,0,{min:-.23,max:.91,step:.1,value:.258});
  near(node.params.value,.27);
  assert.deepEqual(values(shade('vector',{lanes:'4',x:1,y:-3,z:.5,w:2})),[1,-3,.5,2]);
  assert.equal(shade('switch',{value:false}).data[0],0);
  assert.equal(shade('switch',{value:true}).data[0],1);
});
test('Wrapping a selection preserves external fan-out, grouping, editable pins and nested assets',async()=>{
  const {g,link,n}=graph('load-image','pixel-normal','lighting','export');
  link(0,1); link(0,2,'原图'); link(1,2,'法线'); link(2,3);
  g.groups.push(F.makeGroup('光照','#d448ef',[n[1].id,n[2].id]));
  const before=await streamFor(g,n[3]).read(0);
  const effect=F.collapse(g,new Set([n[1].id,n[2].id]),'像素着色');
  assert.equal(effect.inner.groups.length,1);
  assert.equal(g.groups.length,0);
  assert.equal(F.definition(effect).pins.length,1);
  const pin=F.definition(effect).pins[0];
  pin.node.params.label='重命名后';
  assert.equal(g.connections.length,2);
  assert.deepEqual((await streamFor(g,n[3]).read(0)).data,before.data);
  const copy=F.deserialize(JSON.parse(F.serialize(g)));
  const imported=copy.nodes.find(n=>n.inner);
  assert.equal(F.definition(imported).pins[0].label,'重命名后');
  assert.deepEqual((await streamFor(copy,copy.nodes.find(n=>n.type==='export')).read(0)).data,before.data);
  const next=F.collapse(g,new Set([n[0].id,effect.id]),'双层嵌套');
  assert.equal(F.definition(next).pins[0].node.type,'texture-param');
  assert.equal(F.effectDepth(g),2);
  assert.deepEqual((await streamFor(g,n[3]).read(0)).data,before.data);
  const data=F.blueprint(g);
  assert.ok(!JSON.stringify(data).includes('file:///'));
  assert.equal(F.effectDepth(F.deserialize(data)),2);
});
test('Effect parameter defaults, external overrides and instance isolation',async()=>{
  const {g,link,n}=graph('constant','export');
  const inner=graph('slider','multiply','export');
  inner.link(0,1);inner.link(1,2);
  const fx=F.effectNode(inner.g,100,0);
  g.nodes.push(fx);link(2,1);
  const initial=F.plan(g,assets);
  assert.equal((await initial.get(n[1].id).read(0)).data[0],255);
  inner.n[0].params.value=.25;
  const next=F.plan(g,assets,initial);
  assert.equal((await next.get(n[1].id).read(0)).data[0],128);
  n[0].params.value=.125;
  link(0,2,F.definition(fx).inputs[0]);
  const ext=F.plan(g,assets,next);
  assert.equal((await ext.get(n[1].id).read(0)).data[0],64);
  g.connections.pop();
  assert.equal((await F.plan(g,assets,ext).get(n[1].id).read(0)).data[0],128);
  const copy=F.deserialize(JSON.parse(F.serialize(g)));
  copy.nodes[2].inner.nodes[0].params.value=.6;
  assert.equal(fx.inner.nodes[0].params.value,.25);
});
test('All templates and custom recipes render after portable JSON round trip',async()=>{
  const data=img(32,32,new Uint8ClampedArray(32*32*4).map((_,k)=>k%4===3 ? 255 : (k*139+Math.floor(k/128)*7)%255));
  const demoAssets=new Map([['sample',{count:()=>1,read:async()=>data}]]);
  for (const [key,create] of Object.entries(F.presets)) {
    const source=create();
    source.fxWidth=47;source.fxHeight=32;
    const g=F.deserialize(JSON.parse(F.serialize(source)));
    const out=g.nodes.find(n=>n.type==='export');
    const stream=F.plan(g,demoAssets).get(out.id);
    assert.ok(!stream.problem,key+' '+stream.problem);
    const a=await stream.read(0),b=await stream.read(14%stream.count);
    assert.equal(a.data.length,a.width*a.height*4,key);
    if (!['rim','normal'].includes(key)) {
      assert.equal(stream.count,48,key);
      assert.notDeepEqual(a.data,b.data,key);
    }
  }
});
test('Embers preview stays visible by default and can dissolve completely',async()=>{
  const image=img(64,64,new Uint8ClampedArray(64*64*4).fill(255));
  const images=new Map([['sample',{count:()=>1,read:async()=>image}]]);
  const g=F.presets.burn();
  const output=()=>F.plan(g,images).get(g.nodes.at(-1).id);
  const minimum=async stream=>{
    let low=Infinity;
    for(let i=0;i<stream.count;i++){
      const frame=await stream.read(i);
      const visible=frame.data.reduce((sum,value,j)=>sum+Number(j%4===3 && value>=128),0);
      low=Math.min(low,visible);
    }
    return low;
  };
  assert.ok(await minimum(output())>64*64*.05);
  g.nodes.find(n=>n.inner).inner.nodes.find(n=>n.type==='slider').params.value=1;
  assert.equal(await minimum(output()),0);
});

test('Unsafe or duplicate structures and shortcut conflicts fail validation',()=>{
  assert.throws(()=>F.deserialize({nodes:[{type:'__proto__'}],connections:[]}),/未知/);
  const {g,n}=graph('slider','slider');
  n[1].key=n[0].key;
  assert.throws(()=>F.deserialize(JSON.parse(F.serialize(g))),/重复/);
  assert.throws(()=>F.readKeys({shortcuts:{save:'Ctrl+O'}}),/重复/);
  assert.equal(F.readKeys({shortcuts:{save:'Ctrl+K'}}).save,'Ctrl+K');
  assert.throws(()=>F.readKeys({shortcuts:{save:'<img src=x>'}}),/无效/);
});
