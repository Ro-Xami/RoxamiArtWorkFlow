(() => {
  'use strict';
  const F = globalThis.Flow, S = F.state, $ = F.$;
  const selectedGroup = () => S.graph.groups.find(g => g.members.length === S.selected.size && g.members.every(id => S.selected.has(id)));
  const palette = ['#a98aff','#51c6c2','#ffbd65','#679ee8','#eb85ac','#85cd94'];

  F.groupBounds = group => {
    const boxes = group.members.map(id => {
      const node = F.node(id), el = F.element(id);
      if (!node || !el) return null;
      return { x:node.x, y:node.y, w:el.offsetWidth, h:el.offsetHeight };
    }).filter(Boolean);
    if (!boxes.length) return;
    const x = Math.min(...boxes.map(b=>b.x)) - 24;
    const y = Math.min(...boxes.map(b=>b.y)) - 66;
    return { x,y,w:Math.max(...boxes.map(b=>b.x+b.w))-x+24,h:Math.max(...boxes.map(b=>b.y+b.h))-y+25 };
  };
  F.drawGroups = () => {
    const root = $('#frames');
    const selected = selectedGroup();
    root.innerHTML = S.graph.groups.map(group => {
      const r = F.groupBounds(group);
      if (!r) return '';
      return `<div class="group-frame${group === selected ? ' active' : ''}" data-frame="${group.id}"
        style="--frame:${group.color};left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px">
        <div class="group-title" title="拖动分组 · 双击编辑">
          ${F.icon('Group')}<strong>${F.escape(group.name)}</strong><small>${group.members.length}</small>
          ${F.actionIcon('Ellipsis','group-menu','分组菜单')}
        </div></div>`;
    }).join('');
    const actions = $('#selection-tools');
    actions.hidden = S.selected.size < 2 || !!S.edge;
    actions.querySelector('[data-do=group]').innerHTML = F.icon(selected ? 'Ungroup':'Group') + (selected ? '解组' : '打组');
  };
  function ungroup(frame) {
    if (!frame) return;
    S.graph.groups = S.graph.groups.filter(g=>g !== frame);
    F.drawGroups();
    F.record();
  }
  F.ungroup = () => {
    const groups = S.graph.groups.filter(g => g.members.some(id => S.selected.has(id)));
    if (!groups.length) return;
    S.graph.groups = S.graph.groups.filter(g => !groups.includes(g));
    F.drawGroups();
    F.record();
  };
  F.editFrame = group => {
    F.dialog('编辑分组',`<form class="group-form">
      <input class="field" type="text" name="title" maxlength="64" required aria-label="分组名称" value="${F.escape(group.name)}">
      <div class="swatches">${palette.map(c=>`<button type="button" style="--swatch:${c}" data-swatch="${c}" aria-label="${c}"></button>`).join('')}
        <input type="color" name="tint" aria-label="分组颜色" value="${group.color}"></div>
      <div class="dialog-actions"><button data-do="close" type="button" class="btn">取消</button>
        <button class="btn primary" type="submit">确定</button></div>
    </form>`);
    const form = $('.group-form');
    const { title, tint } = form.elements;
    const update = () => {
      for (const button of form.querySelectorAll('[data-swatch]')) button.classList.toggle('chosen',button.dataset.swatch===tint.value);
    };
    for (const button of form.querySelectorAll('[data-swatch]')) button.onclick = () => { tint.value=button.dataset.swatch; update(); };
    tint.oninput = update;
    update(); title.select();
    form.onsubmit = e => {
      e.preventDefault();
      group.name = title.value.trim() || group.name;
      group.color = tint.value;
      $('#dialog').close();
      F.drawGroups();
      F.record();
    };
  };
  F.groupSelected = () => {
    if (!S.selected.size) return F.notify('请先框选节点',true);
    if (selectedGroup()) return ungroup(selectedGroup());
    F.removeMembers(S.graph,S.selected);
    const count = S.graph.groups.length;
    const group = F.makeGroup('分组 ' + (count+1),palette[count % palette.length],S.selected);
    S.graph.groups.push(group);
    F.drawGroups();
    if (S.fitted) F.fit();
    F.record();
  };
  F.selectionMenu = () => {
    const g = selectedGroup();
    return [null, ...(g ? [['PencilLine','编辑分组',()=>F.editFrame(g)],['Ungroup','取消分组',()=>ungroup(g),'Ctrl+Shift+G']]
      : [['Group','选区打组',F.groupSelected,'C']]), ['Blocks','封装为特效',F.collapseSelected,'Alt+G']];
  };
  F.frameMenu = (id,x,y) => {
    const group = S.graph.groups.find(g=>g.id===id);
    if (!group) return;
    F.select(group.members);
    F.menu(x,y,F.selectionMenu().slice(1));
  };
  $('#frames').addEventListener('click',e=>{
    const el = e.target.closest('[data-do=group-menu]');
    if (el) F.frameMenu(el.closest('[data-frame]').dataset.frame,e.clientX,e.clientY);
  });

  F.collapseSelected = () => {
    if (!S.selected.size) return F.notify('请选择要封装的节点',true);
    if (S.parents.length >= 8) return F.notify('子图层数已达上限',true);
    F.form('封装为特效','封装',selectedGroup()?.name || '自定义特效',name => {
      try {
        const n = F.collapse(S.graph,S.selected,name);
        S.selected = new Set([n.id]);
        F.setSection('fx');
        F.rebuild(S.fitted,true);
        F.record();
      } catch (e) { F.notify(F.issue(e),true); }
    });
  };

  F.breadcrumbs = () => {
    const el = $('#breadcrumbs');
    el.hidden = !S.parents.length;
    document.body.classList.toggle('inside-effect',!el.hidden);
    if (el.hidden) return;
    const names = S.parents.map(p=>p.graph.name).concat(S.graph.name);
    el.innerHTML = F.actionIcon('ArrowLeft','back-effect','返回上层 (Esc)') +
      '<span title="'+F.escape(names.join(' / '))+'">'+F.escape(names.at(-2))+'</span>'+F.icon('ChevronRight')+
      '<strong>'+F.escape(S.graph.name)+'</strong>'+F.actionIcon('Save','save-effect','保存特效');
  };
  F.enterEffect = id => {
    const node = F.node(id);
    if (!node?.inner || S.parents.length>=8) return;
    F.cancelGesture();
    const resume = S.playing;
    F.pause();
    const step = { id, view:{...S.view}, fitted:S.fitted, section:S.section, selected:[...S.selected] };
    F.loadContext(F.rootGraph(),[...S.parents,step]);
    F.setSection('fx');
    S.selected = new Set(F.primary() ? [F.primary().id] : []);
    F.rebuild(true,true);
    if (resume && S.count>1) F.play();
  };
  F.exitEffect = () => {
    if (!S.parents.length) return;
    const resume = S.playing;
    F.pause(); F.cancelGesture();
    F.syncParents();
    const step = S.parents.pop();
    S.graph = step.graph;
    S.bindings = step.bindings;
    S.streams = step.streams;
    S.view = step.view;
    S.fitted = step.fitted;
    S.selected = new Set([step.id]);
    F.setSection(step.section);
    F.rebuild(S.fitted,true);
    F.transform();
    if (resume && S.count>1) F.play();
  };

  F.insertEffect = (inner, point, edit = false, edge = null, from = null) => {
    if (S.graph.nodes.length >= 300) return F.notify('画布节点数量已达上限',true);
    const p = point || F.clientToWorld(F.center().x,F.center().y);
    const n = F.effectNode(inner, Math.round(p.x-140),Math.round(p.y-155));
    const anchor = edge || from ? F.node(edge?.fromNodeId || from) : !point && S.selected.size===1 && F.node([...S.selected][0]);
    const draft = { ...S.graph, nodes:[...S.graph.nodes,n], connections:[...S.graph.connections] };
    const port = anchor && F.definition(anchor).output && F.preferredPort(anchor,n);
    if ((from || edge) && !port) throw Error('特效没有匹配的输入端口');
    if (port) F.connect(draft,anchor.id,n.id,port);
    if (edge) F.connect(draft,n.id,edge.toNodeId,edge.toPort);
    if (S.parents.length + F.effectDepth(draft) > 8) throw Error('子图层数已达上限');
    F.deserialize(F.blueprint(draft));
    Object.assign(S.graph,draft);
    S.selected = new Set([n.id]);
    F.rebuild(false,true);
    if (!point || edge || from) F.layout();
    else { S.fitted=false; F.record(); }
    if (edit) F.enterEffect(n.id);
    return n;
  };
  F.createEffect = () => F.form('新建特效','创建','自定义特效',name => {
    const g = {...F.empty(),name};
    const tex = F.createNode('texture-param',0,0,{label:'贴图'});
    tex.asset = 'sample';
    const output = F.createNode('export',440,34);
    g.nodes.push(tex,output);
    F.connect(g,tex.id,output.id,'图片');
    try { F.insertEffect(g,null,true); }
    catch (e) { F.notify(F.issue(e),true); }
  });
})();
