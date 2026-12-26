// Material expression descriptors. A pin may replace one or more constant controls.
(() => {
  'use strict';
  const F = globalThis.Flow;
  const numeric = (key, label, value, min = -1000, max = 1000, step = .01, unit = '') =>
    ({ key, label, value, min, max, step, unit, kind: 'number' });
  const slider = (...args) => ({ ...numeric(...args), kind: 'range' });
  const opt = (key, label, value, options) => ({ kind: 'select', key, label, value, options });
  const color = (key, label, value) => ({ kind: 'color', key, label, value });
  const pin = (name, kind, ...controls) => ({ name, kind, controls, required: !controls.length && !['uv','time'].includes(kind) });
  const uv = pin('UV', 'uv'), time = pin('Time', 'time'), image = pin('图像', 'image');
  const scalar = (name, key) => pin(name, 'scalar', key);
  const xy = (a = .5, b = .5) => [numeric('cx', '中心 U', a), numeric('cy', '中心 V', b)];
  const tint = { uv: 'teal', scalar: 'amber', value: 'violet', image: 'blue', color: 'pink' };
  const titleFor = { uv: 'UV', scalar: '值', value: '结果', color: '颜色', image: '图像' };
  const add = (type, title, alias, icon, kind, pins, params, extra = {}) => {
    F.types[type] = { title, alias, icon, kind, pins, params, material: true, color: tint[kind],
      inputs: pins.map(p => p.name), output: titleFor[kind], ...extra };
  };

  add('uv', 'UV 坐标', 'TexCoord TextureCoordinate 纹理坐标 平铺', 'Grid2x2', 'uv', [], [
    numeric('tileU', '平铺 U', 1), numeric('tileV', '平铺 V', 1),
    numeric('offsetU', '偏移 U', 0), numeric('offsetV', '偏移 V', 0)
  ]);
  add('time', 'Time 时间', '秒 循环 时钟', 'Clock3', 'scalar', [], [
    opt('mode', '输出', 'seconds', { seconds: '秒', phase: '周期 0 – 1' }),
    numeric('speed', '速率', 1, -100, 100, .01, '×'),
    numeric('offset', '偏移', 0, -3600, 3600, .01, 's'),
    numeric('period', '周期', 0, 0, 3600, .01, 's')
  ], { output: 'Time', compact: true });
  add('panner', 'Panner 平移', 'UV 平移 滚动 流动 Speed', 'Move', 'uv',
    [uv, time, pin('速度', 'vector', 'speedU', 'speedV')], [
      numeric('speedU', '速度 U', .5), numeric('speedV', '速度 V', 0),
      { kind:'toggle', key:'fractional', label:'仅保留小数', value:false }
    ]);
  add('rotator', 'Rotator 旋转', '旋转 UV', 'RotateCw', 'uv',
    [uv, time, pin('中心', 'vector', 'cx', 'cy'), scalar('角速度', 'speed')], [
      numeric('speed', '角速度', 180, -3600, 3600, .1, '°/s'), numeric('angle', '初始角度', 0, -3600, 3600, .1, '°'), ...xy()
    ]);
  add('custom-rotator', '自定义旋转', 'CustomRotator UV', 'Orbit', 'uv',
    [uv, scalar('角度', 'turns'), pin('中心', 'vector', 'cx','cy')], [
      slider('turns', '旋转圈数', .25, -1, 1, .001), ...xy()
    ]);
  add('polar', '极坐标', 'Polar Coordinates UV 圆形', 'Aperture', 'uv', [uv], [
    numeric('angular', '角向重复', 1), numeric('radial', '径向缩放', 1), ...xy()
  ]);
  add('twirl', 'UV 漩涡', 'Twirl Swirl 扭曲', 'Orbit', 'uv', [uv, scalar('强度','strength')], [
    slider('strength', '旋转圈数', .65, -3, 3), numeric('radius', '半径', .6, .001, 10, .001), ...xy()
  ]);
  add('distort', 'UV 扭曲', 'Distort UV Displacement 扰动 位移 法线', 'Waves', 'uv',
    [uv, pin('偏移图','value'), scalar('强度','strength')], [
      slider('strength', '强度', .08, -1, 1, .001),
      opt('encoding','偏移数据','centered',{ centered:'RG → −1 ~ 1', raw:'原始 RG' })
    ]);
  add('flipbook', 'Flipbook 序列', 'UV 图集 子图 翻页 SubUV', 'Film', 'uv',
    [uv, time], [
      numeric('rows','行数',4,1,100,1), numeric('cols','列数',4,1,100,1),
      numeric('rate','播放帧率',8,-240,240,.1,'fps'), numeric('first','起始帧',0,0,9999,1),
      numeric('length','有效帧数',0,0,10000,1),
      { kind:'toggle', key:'loop', label:'循环', value:true }
    ]);
  add('texture-sample', '纹理采样', 'TextureSample Texture2D 贴图 采样器 UV', 'Image', 'image', [image, uv], [
    opt('wrap','寻址','repeat',{ repeat:'重复', clamp:'钳制', mirror:'镜像', border:'透明边界' }),
    opt('filter','过滤','linear',{ linear:'双线性', point:'最近邻' }),
    opt('size','输出尺寸','source',{ source:'跟随纹理', canvas:'材质尺寸' })
  ]);
  add('constant', '标量参数', 'Constant Scalar Parameter 常量 数值', 'Hash', 'scalar', [],
    [numeric('value','数值',1,-65536,65536,.001)], { compact:true });
  add('vector2', '二维向量', 'Constant2Vector Vector2 float2 UV', 'MoveDiagonal', 'uv', [],
    [numeric('x','X',1,-1000,1000,.001), numeric('y','Y',1,-1000,1000,.001)], { compact:true, output:'XY' });
  add('color', '颜色参数', 'Constant3Vector Constant4Vector VectorParameter RGBA 颜色', 'SwatchBook', 'color', [],
    [color('color','颜色','#66ccff'), slider('alpha','不透明度',1,0,1,.01)], { compact:true });
  add('component-mask','通道遮罩','ComponentMask 提取 通道 RGBA UV','Component','value',[pin('输入','value')],[
    opt('channels','通道','r',{ r:'R / U', g:'G / V', b:'B', a:'A', rg:'RG', gb:'GB', ba:'BA', rgb:'RGB', luma:'亮度' })
  ]);
  add('append','拼接向量','AppendVector 合并通道','Combine','value',[pin('A','value'),pin('B','value')],[]);
  const a = pin('A','value','a'), b = pin('B','value','b');
  function binary(type,title,alias,icon,bDefault) {
    add(type,title,alias,icon,'value',[a,b],[numeric('a','A',0),numeric('b','B',bDefault)]);
  }
  binary('add','Add 相加','加法','Plus',.5);
  binary('subtract','Subtract 相减','减法','Minus',.5);
  binary('multiply','Multiply 相乘','乘法','X',2);
  binary('divide','Divide 相除','除法','Divide',2);
  binary('power','Power 幂','Pow 次方','ArrowUp01',2);
  binary('min','Min 最小值','Minimum','ArrowDown',.5);
  binary('max','Max 最大值','Maximum','ArrowUp',.5);
  add('lerp','Lerp 插值','LinearInterpolate 线性插值 混合','Blend','value',[a,b,pin('Alpha','value','alpha')],[
    numeric('a','A',0),numeric('b','B',1),slider('alpha','Alpha',.5,0,1,.001)
  ]);

  const val = pin('输入','value');
  for (const [type,title,alias,icon] of [
    ['one-minus','OneMinus 反相','反转 1-x','Contrast'], ['frac','Frac 小数','Fraction 取小数','Percent'],
    ['abs','Abs 绝对值','Absolute','UnfoldHorizontal'], ['floor','Floor 下取整','向下取整','ArrowDown'],
    ['ceil','Ceil 上取整','向上取整','ArrowUp'], ['saturate','Saturate 限幅','饱和 0-1 钳制','Minimize2'],
    ['length','Length 长度','向量 模长','Scaling'], ['normalize','Normalize 归一化','单位向量','MoveDiagonal']
  ]) add(type,title,alias,icon,type === 'length' ? 'scalar' : 'value',[val],[]);
  add('dot','Dot 点积','DotProduct 向量','Dot','scalar',[pin('A','value'),pin('B','value')],[]);
  for (const [type,title] of [['sine','Sine 正弦'],['cosine','Cosine 余弦']]) {
    add(type,title,'波形 周期 Sin Cos','Activity','value',[pin('输入','value')],[
      numeric('period','周期',1,.001,1000,.001), numeric('phase','相位',0,-1000,1000,.001),
      opt('range','范围','signed',{signed:'−1 ~ 1',positive:'0 ~ 1'})
    ]);
  }
  add('step','Step 阶跃','阈值','ChartSpline','value',[val,scalar('阈值','edge')],[slider('edge','阈值',.5,0,1,.001)]);
  for (const [type,title] of [['clamp','Clamp 钳制'],['smoothstep','SmoothStep 平滑阶跃']]) {
    add(type,title,'范围 平滑 插值','ChartSpline','value',[val,scalar('最小值','min'),scalar('最大值','max')],[
      numeric('min','最小值',0,-1000,1000,.001),numeric('max','最大值',1,-1000,1000,.001)
    ]);
  }
  add('linear-gradient','线性渐变','LinearGradient UV 梯度','ArrowLeftRight','scalar',[uv],[
    slider('angle','角度',0,-180,180,1,'°'),numeric('scale','缩放',1),numeric('offset','偏移',0)
  ]);
  add('radial-gradient','径向渐变','RadialGradientExponential UV 梯度 圆形 圆环','CircleDot','scalar',
    [uv,scalar('半径','radius')],[
      numeric('radius','半径',.5,.001,10,.001), slider('density','密度',1,.01,10),
      {kind:'toggle',key:'invert',label:'反相',value:false}, ...xy()
    ]);
  add('sphere-mask','球形遮罩','SphereMask 圆形 衰减','Crosshair','scalar',
    [uv,pin('中心','vector','cx','cy'),scalar('半径','radius'),scalar('硬度','hardness')],[
      slider('radius','半径',.4,.001,1,.001),slider('hardness','硬度',.75,0,1,.001), ...xy()
    ]);
  const noiseParams = () => [numeric('scale','单元数',6,1,512,1),numeric('seed','种子',13,0,65535,1)];
  add('noise','Noise 噪声','FBM 程序纹理 分形 云纹 无缝','ChartScatter','scalar',[uv],[
    ...noiseParams(), slider('octaves','层数',4,1,8,1),slider('roughness','粗糙度',.55,0,1),
    opt('mode','类型','fbm',{fbm:'分形',ridge:'脊线',turbulence:'湍流'})
  ]);
  add('voronoi','Voronoi 细胞','Worley 噪声 泰森多边形 裂纹','Shapes','scalar',[uv],[
    ...noiseParams(),opt('mode','类型','edge',{edge:'边界',distance:'距离',cell:'分区'}),slider('jitter','随机度',1,0,1)
  ]);
  add('gradient-map','渐变映射','GradientMap Ramp 调色 色带','Rainbow','color',[pin('遮罩','scalar')],[
    color('low','暗部','#0a1039'),color('mid','中间色','#7741f8'),color('high','亮部','#71ffef'),
    slider('pivot','中点',.5,.001,.999,.001),slider('contrast','对比度',1.5,.01,8),
    opt('alpha','透明度','solid',{solid:'不透明',luma:'跟随遮罩'})
  ]);
  add('fresnel','Fresnel 边缘光','菲涅耳 法线 边缘','Eclipse','scalar',[pin('法线','image')],[
    slider('power','指数',3,.01,20),slider('base','基础反射',.04,0,1),slider('viewX','视线 X',0,-2,2),slider('viewY','视线 Y',0,-2,2)
  ]);
  add('opacity','透明遮罩','Opacity Mask Alpha 透明度 裁切','Layers','image',[image,pin('遮罩','scalar')],[
    opt('mode','模式','multiply',{multiply:'相乘',replace:'替换',clip:'裁切'}),
    {...slider('threshold','阈值',.5,0,1,.001),when:['mode','clip']},
    {kind:'toggle',key:'invert',label:'反相',value:false}
  ]);
  add('dissolve','溶解','Dissolve 燃烧 消散 遮罩','Flame','image',
    [image,pin('遮罩','scalar'),scalar('进度','progress'),pin('边缘色','image','color')],[
      slider('progress','进度',.45,0,1,.001),slider('edge','边宽',.055,0,.5,.001),
      slider('soft','羽化',.015,0,.3,.001),color('color','边缘颜色','#ff8a30'),slider('intensity','边缘亮度',2,0,8)
    ]);
  add('sweep','流光扫光','LightSweep 高光 扫描 闪光','Sparkles','image',[image,time,scalar('强度','intensity'),pin('光色','image','color')],[
    color('color','光色','#fff3bb'),slider('intensity','强度',1.6,0,6),
    slider('angle','倾角',30,-180,180,1,'°'),slider('width','宽度',.085,.001,.5,.001),
    numeric('speed','速率',.5,-100,100,.001),slider('phase','相位',.38,0,1,.001)
  ]);
  add('emissive','自发光','Emissive Additive 加色 发光','SunDim','image',
    [image,pin('遮罩','scalar','mask'),scalar('强度','intensity'),pin('光色','image','color')],[
      color('color','光色','#40e8ff'),slider('intensity','强度',1,0,12),slider('mask','遮罩',1,0,1),
      {kind:'toggle',key:'keepAlpha',label:'保留原图透明度',value:true}
    ]);

  F.fxGroups = [
    ['坐标与时间', ['uv','time','panner','rotator','custom-rotator','texture-sample','flipbook','polar','twirl','distort']],
    ['材质特效', ['dissolve','sweep','emissive','fresnel','opacity','gradient-map']],
    ['纹理与遮罩', ['noise','voronoi','linear-gradient','radial-gradient','sphere-mask']],
    ['参数与通道', ['constant','vector2','color','component-mask','append']],
    ['常用运算', ['multiply','add','subtract','divide','power','lerp','one-minus','frac','sine','cosine','saturate','clamp','step','smoothstep']],
    ['数学', ['dot','length','normalize','abs','floor','ceil','min','max']]
  ];
  F.groups.push(...F.fxGroups);
  F.isMedia = type => type === 'load-image' || type === 'video-frames' || type === 'texture-param';
  F.valueKind = node => {
    if (node.inner) return F.definition(node).kind;
    if (node.type === 'fx-input') return node.params.kind;
    if (node.type === 'vector') return node.params.lanes === '2' ? 'uv' : 'color';
    if (node.type === 'component-mask') {
      const channels = node.params.channels;
      return channels.length === 2 ? 'uv' : channels === 'rgb' ? 'color' : 'scalar';
    }
    return F.types[node.type].kind || 'image';
  };
  F.compatible = (node, type, port) => {
    const target = F.definition(type).pins?.find(p => p.name === port);
    const kind = F.valueKind(node);
    if (!target || kind === 'value' || target.kind === 'value') return true;
    if (target.kind === 'uv' || target.kind === 'vector') return kind === 'uv';
    if (target.kind === 'time') return kind === 'scalar';
    if (target.kind === 'scalar') return kind !== 'uv';
    return kind !== 'uv' && node.type !== 'time';
  };
  F.preferredPort = (node, type) => {
    const def = F.definition(type), kind = F.valueKind(node);
    if (def.pins) {
      const match = def.pins.find(p => p.kind === kind || kind === 'scalar' && p.kind === 'time');
      if (match) return match.name;
      if (typeof type !== 'string' && type.inner || def.recipe) {
        const pin = def.pins.find(p => p.kind === 'value' || kind === 'value' ||
          kind === 'color' && p.kind === 'image' || kind === 'image' && p.kind === 'color');
        return pin?.name;
      }
    }
    return def.inputs.find(port => F.compatible(node, type, port));
  };
  F.canInsert = (edge, type) => {
    const def = F.types[type];
    return def.output && F.preferredPort(F.node(edge.fromNodeId), type)
      && F.compatible({ type, params:F.cleanParams(type) }, F.node(edge.toNodeId), edge.toPort);
  };
})();
