// Native, inspectable material graphs. Each insertion creates an independent instance.
(() => {
  'use strict';
  const F = globalThis.Flow;
  const entries = [];
  function recipe(key, name, icon, alias, build) {
    entries.push(key);
    F.registerRecipe(key, icon, alias, () => {
      const g = { ...F.empty(), name, fps:24 };
      const depth = new Map(), order = new Map();
      const op = (type, params, ...inputs) => {
        const n = F.createNode(type,0,0,params);
        if (type === 'texture-param') n.asset = 'sample';
        g.nodes.push(n);
        inputs.forEach((src,i) => { if (src) F.connect(g,src.id,n.id,F.types[type].inputs[i]); });
        return n;
      };
      const result = build({
        op, image: () => op('texture-param',{label:'贴图'}),
        tint: (color,label='光色') => op('color',{label,color}),
        slider: (label,value,max=1,min=0,step=.01) => op('slider',{label,value,min,max,step}),
        wave: (phase=0) => op('sine',{range:'positive',phase,period:2},op('time')),
        move: (speedU,speedV,uv) => op('panner',{speedU,speedV},uv,op('time'))
      });
      const end = op('export',{},result);
      // Right-align dependencies so late inputs sit next to their consumer.
      const visit = (id, d) => {
        if (depth.get(id) >= d) return;
        if (!order.has(id)) order.set(id,order.size);
        depth.set(id,d);
        for (const edge of g.connections) if (edge.toNodeId === id) visit(edge.fromNodeId,d+1);
      };
      visit(end.id,0);
      const max = Math.max(...depth.values());
      for (let i=0;i<=max;i++) {
        const column = g.nodes.filter(n => depth.get(n.id) === i).sort((a,b)=>order.get(a.id)-order.get(b.id));
        const heights = column.map(n => {
          const def = F.types[n.type];
          if (n.type === 'pixel-normal') return 560;
          if (n.type === 'texture-param') return 455;
          if (n.type === 'export') return 380;
          const large = ['dissolve','sweep','emissive','gradient-map','texture-sample','opacity'].includes(n.type);
          return (def.compact ? 116 : large ? 345 : 257) + def.params.length*33 + Math.max(0,def.inputs.length-1)*28;
        });
        let y = -Math.round(heights.reduce((a,b)=>a+b,0)/2) - (column.length-1)*20;
        column.forEach((n,j) => { n.x=(max-i)*362; n.y=y; y+=heights[j]+40; });
      }
      return g;
    });
  }

  recipe('burn','余烬溶解','Flame','Dissolve 烧蚀',({op,image,slider,wave,tint}) => {
    const amount = op('multiply',{},wave(-.035),slider('消散幅度',.92));
    return op('dissolve',{edge:.095,soft:.023,intensity:2.4}, image(),op('noise',{seed:45,scale:5}),amount,tint('#ff5b13','火焰色'));
  });

  recipe('hologram','全息投影','ScanLine','Hologram 扫描线',({op,image,tint,slider,move}) => {
    const uv = move(0,-.5,op('uv',{tileV:16}));
    const stripe = op('sine',{range:'positive'},op('component-mask',{channels:'g'},uv));
    const mask = op('lerp',{a:.35,b:1},null,null,stripe);
    const light = op('emissive',{},image(),stripe,slider('光强',1.4,4),tint('#00deff'));
    const fx = op('opacity',{},light,mask);
    return op('lerp',{},light,fx,op('switch',{label:'透明扫描线'}));
  });

  recipe('heat','热浪扭曲','Waves','Heat Haze 折射 水面',({op,image,move,slider}) => {
    const map = op('noise',{scale:5,octaves:3},move(0,.5,op('uv',{tileU:.75})));
    const amount = slider('扰动强度',.052,.35,0,.001);
    const uv = op('distort',{},null,map,amount);
    return op('texture-sample',{wrap:'border'},image(),uv);
  });

  recipe('prism','棱镜色差','Blend','Chromatic Aberration RGB 分离 故障',({op,image,wave,slider}) => {
    const texture = image();
    const amount = op('multiply',{},wave(.09),slider('偏移',.046,.2,0,.001));
    const delta = op('append',{},amount,op('constant',{value:0,expose:false}));
    const shift = (mode,channels) => op('component-mask',{channels},
      op('texture-sample',{wrap:'border'},texture,op(mode,{},op('uv'),delta)));
    const red = shift('add','r'), blue = shift('subtract','b');
    const green = op('component-mask',{channels:'g'},texture);
    const rgb = op('append',{},op('append',{},red,green),blue);
    return op('append',{},rgb,op('component-mask',{channels:'a'},texture));
  });

  recipe('neon','霓虹轮廓','Eclipse','Rim Fresnel 像素法线 描边',({op,image,tint,slider,wave}) => {
    const texture = image();
    const normal = op('pixel-normal',{strength:350,softness:48},texture);
    const rim = op('fresnel',{base:0,power:1.2,viewX:.22,viewY:.27},normal);
    const intensity = op('multiply',{},wave(.2),slider('高光强度',2.7,6));
    return op('emissive',{},texture,rim,intensity,tint('#44ffff','轮廓色'));
  });

  recipe('shatter','晶格消散','Shapes','Shatter 碎裂 破碎',({op,image,wave,tint,slider}) => {
    const cell = op('voronoi',{mode:'cell',scale:12,seed:16});
    const amount = op('multiply',{},wave(-.06),slider('破碎程度',1));
    return op('dissolve',{edge:.12,soft:.01,intensity:1.8},image(),cell,amount,tint('#48a5ff','碎片色'));
  });

  recipe('wipe','扇形显隐','PieChart','Radial Wipe 扇形遮罩 冷却',({op,image,wave,slider}) => {
    const angle = op('component-mask',{channels:'r'},op('polar'));
    const delta = op('subtract',{},wave(.07),angle);
    const mask = op('smoothstep',{min:0},delta,null,slider('羽化',.035,.5,.001,.001));
    return op('opacity',{},image(),mask);
  });

  recipe('glint','流星彩光','Sparkles','Sweep 星光 光带',({op,image,tint,slider}) => {
    const time = op('time');
    const light = op('sweep',{phase:.49,width:.074},image(),time,slider('亮度',1.25,4),tint('#ff9d30'));
    return op('sweep',{phase:.34,width:.032,angle:30,color:'#aadaff',intensity:1.18},light,time);
  });

  recipe('portal','秘法光环','Orbit','Portal 魔法阵 光圈',({op,slider,move}) => {
    const shape = op('radial-gradient',{radius:.5});
    const ring = op('abs',{},op('subtract',{},shape,slider('内缩',.29,.9)));
    const uv = move(.5,-.5,op('polar',{angular:3,radial:1}));
    const noise = op('noise',{mode:'ridge',roughness:.49,scale:5},uv);
    const flame = op('multiply',{},noise,slider('火舌长度',.21,.4));
    const band = op('subtract',{},ring,flame);
    const density = op('smoothstep',{min:.12,max:-.08},band);
    return op('gradient-map',{low:'#160331',mid:'#9743ff',high:'#aaffff',alpha:'luma',contrast:1.1},density);
  });

  recipe('sparks','飘动星尘','Stars','Sparks 粒子 火花',({op,slider}) => {
    const velocity = op('vector2',{label:'飘动方向',x:-.5,y:.5});
    const uv = op('panner',{},op('twirl',{strength:.08}),op('time'),velocity);
    const cells = op('voronoi',{mode:'distance',scale:10,seed:236},uv);
    const lights = op('power',{},op('one-minus',{},cells),slider('聚拢',12,42,1,.1));
    const light = op('multiply',{b:2},lights);
    return op('gradient-map',{low:'#33142d',mid:'#ff7728',high:'#fff7ae',pivot:.26,alpha:'luma',contrast:1},light);
  });

  recipe('radar','雷达扫描','Radar','Radar 扫描 扇形',({op,move,slider}) => {
    const uv = move(-.5,0,op('polar'));
    const arc = op('frac',{},op('component-mask',{channels:'r'},uv));
    const beam = op('power',{},arc,slider('收束',4,16,1,.1));
    const field = op('sphere-mask',{radius:.46,hardness:.97});
    const circle = op('multiply',{},field,beam);
    return op('gradient-map',{low:'#051920',mid:'#198e79',high:'#a5ffb6',alpha:'luma',contrast:1},circle);
  });

  recipe('arcs','电弧裂纹','Zap','Lightning 闪电 裂缝',({op,slider,move}) => {
    const uv = move(0,.5);
    const noise = op('noise',{scale:4,octaves:5},uv);
    const coords = op('distort',{},null,noise,slider('曲折度',.145,.5,0,.001));
    const mask = op('voronoi',{scale:4,seed:128,mode:'edge'},coords);
    const energy = op('power',{b:2.4},mask);
    return op('gradient-map',{low:'#060821',mid:'#3233ce',high:'#b7fdff',pivot:.42,contrast:1,alpha:'luma'},energy);
  });
  F.fxGroups.splice(1,0,['特效子图',entries]);
  F.groups.splice(F.groups.findIndex(([name]) => name === '材质特效'),0,F.fxGroups[1]);
  F.recipes = entries;
})();
