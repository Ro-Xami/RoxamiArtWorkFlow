// Parameters belong to each effect instance. Pins use stable keys rather than labels.
(() => {
  'use strict';
  const F = globalThis.Flow;
  const number = (key, label, value, min = -65536, max = 65536) =>
    ({ key, label, value, min, max, step: .001, kind: 'number' });
  const parameter = (title, icon, color, kind, params, alias, compact = true) => ({
    title, icon, color, kind, params, alias, inputs: [], pins: [], material: true, compact,
    output: { scalar: '值', image: '图像', value: '结果' }[kind]
  });
  F.types.slider = parameter('滑块参数', 'SlidersHorizontal', 'amber', 'scalar', [
    { ...number('value', '数值', .5), kind: 'range' }, number('min','最小值',0), number('max','最大值',1),
    number('step','步长',.01,.001,65536)
  ], 'Slider Scalar Parameter 范围');
  F.types.switch = parameter('开关参数','ToggleRight','mint','scalar',[
    { key:'value', kind:'toggle', value:true, label:'开启' }
  ], 'Static Switch Bool 布尔 真假');
  F.types.vector = parameter('向量参数','Move3d','teal','value',[
    {key:'lanes',kind:'select',label:'维数',value:'3',options:{2:'XY',3:'XYZ',4:'XYZW'}},
    ...['x','y','z','w'].map(k => number(k,k.toUpperCase(),0))
  ],'Vector2 Vector3 Vector4 float3 float4 三维 四维');
  F.types['texture-param'] = parameter('贴图参数','ImagePlus','blue','image',[],
    'Texture2D TextureObjectParameter 纹理 图片', false);
  F.types['fx-input'] = parameter('子图输入','LogIn','violet','value',[
    {key:'kind',kind:'select',label:'类型',value:'image',options:{image:'图像',scalar:'标量',uv:'UV',color:'颜色',value:'任意'}}
  ],'FunctionInput 外部输入',false);
  const parameters = ['texture-param','slider','switch','vector','color','constant','vector2','fx-input'];
  for (const type of parameters) {
    const def = F.types[type];
    def.parameter = true;
    def.params.unshift({key:'label',kind:'text',label:'名称',value:def.title});
    if (type !== 'fx-input') def.params.push({key:'expose',kind:'toggle',label:'公开参数',value:true});
  }
  F.fxGroups.find(([name]) => name === '参数与通道')[1] = [...parameters,'component-mask','append'];
  F.paramName = n => n.params.label?.trim() || F.types[n.type].title;
  F.isExposed = n => F.types[n.type].parameter && n.params.expose !== false;
  F.controls = (node, short = false) => {
    const p = node.params, base = F.types[node.type].params;
    let fields = base;
    if (node.type === 'slider') {
      const min = Math.min(p.min,p.max), max = Math.max(p.min,p.max);
      fields = base.map(d => d.key === 'value' ? { ...d, min, max, step:p.step, origin:min } : d);
    }
    if (node.type === 'vector') fields = fields.filter(d => !['z','w'].includes(d.key) || 'xyzw'.indexOf(d.key) < +p.lanes);
    return short ? fields.filter(d => !['label','expose','min','max','step','lanes','kind'].includes(d.key)) : fields;
  };
  F.normalizeParameter = n => {
    if (n.type === 'slider') {
      const field = F.controls(n).find(d => d.key === 'value');
      n.params.value = F.cleanValue(field, n.params.value);
    }
    return n;
  };

  F.types.effect = {
    title:'自定义特效', icon:'Blocks', kind:'image', color:'pink', output:'结果',
    material:true, inputs:[], pins:[], params:[]
  };
  F.effectOutput = graph => {
    const outputs = graph.nodes.filter(n => n.enabled && n.type === 'export');
    if (outputs.length !== 1) return null;
    const edge = graph.connections.find(e => e.toNodeId === outputs[0].id);
    return edge && graph.nodes.find(n => n.id === edge.fromNodeId);
  };
  F.effectDefinition = graph => {
    const pins = graph.nodes.filter(F.isExposed).sort((a,b) =>
      Number(b.type === 'texture-param') - Number(a.type === 'texture-param')).map(n => ({
      name:n.key, label:F.paramName(n), kind:F.valueKind(n), controls:[], required:n.type === 'fx-input', node:n
    }));
    const output = F.effectOutput(graph);
    return { ...F.types.effect, title:graph.name, pins, inputs:pins.map(p => p.name),
      kind: output ? F.valueKind(output) : 'value' };
  };
  F.effectNode = (inner,x,y) => ({...F.createNode('effect',x,y),inner});
  F.effectDepth = graph => Math.max(0,...graph.nodes.map(n=>n.inner ? 1+F.effectDepth(n.inner) : 0));
  F.reusable = graph => {
    const sources = graph.nodes.filter(n=>n.type==='load-image');
    if (!sources.length) return graph;
    const nodes = graph.nodes.map(n => {
      if (n.type !== 'load-image') return n;
      const label = sources.length > 1 ? '贴图 ' + (sources.indexOf(n)+1) : '贴图';
      return { ...n, type:'texture-param', params:F.cleanParams('texture-param',{label}), key:F.newKey() };
    });
    const connections = graph.connections.map(c=>sources.some(n=>n.id===c.fromNodeId)
      ? {...c,fromPort:F.types['texture-param'].output} : c);
    return { ...graph, nodes, connections };
  };
  F.registerRecipe = (key, icon, alias, recipe) => {
    const def = F.effectDefinition(recipe());
    F.types[key] = { ...def, icon, alias, recipe };
  };
  F.clockSettings = graph => ({ fps:graph.fps, duration:graph.duration, fxWidth:graph.fxWidth, fxHeight:graph.fxHeight });

  F.makeGroup = (name, color, ids) => ({ id:F.nextId(), name, color, members:[...ids] });
  F.removeMembers = (graph, ids) => {
    graph.groups = (graph.groups || []).map(g => ({ ...g, members:g.members.filter(id => !ids.has(id)) }))
      .filter(g => g.members.length);
  };
  // Collapse a subgraph with one result. Preserve all external input fan-out.
  F.collapse = (graph, ids, name) => {
    const nodes = graph.nodes.filter(n => ids.has(n.id) && n.type !== 'export');
    if (!nodes.length) throw Error('请选择要封装的节点');
    const members = new Set(nodes.map(n => n.id));
    const internal = [], entering = [], leaving = [], retained = [];
    for (const edge of graph.connections) {
      const from = members.has(edge.fromNodeId), to = members.has(edge.toNodeId);
      (from ? (to ? internal : leaving) : (to ? entering : retained)).push(edge);
    }
    const ends = new Set(leaving.map(e => e.fromNodeId));
    if (!ends.size) for (const n of nodes) if (!internal.some(e => e.fromNodeId === n.id)) ends.add(n.id);
    if (ends.size !== 1) throw Error('特效需要一个结果，请将多个分支合并后再封装');
    const inner = { ...F.empty(), ...F.clockSettings(graph), name, nodes:[...nodes], connections:internal,
      groups:graph.groups.filter(g => g.members.every(id => members.has(id))) };
    const x = Math.min(...nodes.map(n=>n.x)), y = Math.min(...nodes.map(n=>n.y));
    const end = nodes.find(n => ends.has(n.id));
    const output = F.createNode('export',Math.max(...nodes.map(n=>n.x))+375,end.y);
    inner.nodes.push(output);
    F.connect(inner,end.id,output.id,'图片');
    const ports = new Map();
    for (const edge of entering) {
      const source = graph.nodes.find(n => n.id === edge.fromNodeId);
      if (!ports.has(source.id)) {
        const kind = F.valueKind(source);
        const pin = F.createNode('fx-input',x-355,y+ports.size*373,{
          kind, label: F.types[source.type].parameter ? F.paramName(source) : F.definition(source).title
        });
        inner.nodes.push(pin);
        ports.set(source.id,pin);
      }
      F.connect(inner,ports.get(source.id).id,edge.toNodeId,edge.toPort);
    }
    const effect = F.effectNode(F.reusable(inner),x,y);
    const draft = { ...graph, nodes:[...graph.nodes.filter(n=>!members.has(n.id)),effect], connections:retained };
    for (const [id, pin] of ports) F.connect(draft,id,effect.id,pin.key);
    for (const e of leaving) F.connect(draft,effect.id,e.toNodeId,e.toPort);
    F.removeMembers(draft,members);
    F.deserialize(F.blueprint(draft)); // Validate limits before committing the replacement.
    Object.assign(graph,draft);
    return effect;
  };
})();
