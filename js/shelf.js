(() => {
  'use strict';
  const F = globalThis.Flow, S=F.state, $=F.$, W=F.workspace, esc=F.escape, icon=F.icon;
  const shelf=$('#shelf'), root=$('#shelf-body');
  const panels={library:['FolderOpen','资源库'],effects:['Blocks','自定义特效'],params:['SlidersVertical','参数与预览'],keys:['Keyboard','快捷键']};
  S.shelf='';
  const button=(key,img,title,extra='')=>`<button class="icon-btn" data-task="${key}" title="${title}" aria-label="${title}" ${extra}>${icon(img)}</button>`;
  const action=(key,img,label)=>`<button class="btn" data-task="${key}">${icon(img)}${label}</button>`;
  const entryRow = entry => {
    const {kind,name,id}=entry;
    return `<div class="entry" data-entry="${esc(id)}" data-name="${esc(name)}" data-role="${kind}" draggable="${kind==='effect'}">
      <button class="entry-name" data-task="use" title="${esc(name)}">${icon(kind==='effect'?'Blocks':'Workflow')}<span>${esc(name)}</span></button>
      ${button('entry-menu','Ellipsis','更多操作')}</div>`;
  };
  function library(fxOnly) {
    const entries=[...W.entries.values()].sort((a,b)=>b.modified-a.modified);
    const directory=W.dir;
    const folder = `<div class="directory">
      <button data-task="${directory && !W.connected ? 'refresh':'folder'}" title="选择配置文件夹">
        ${icon(directory ? 'FolderOpen' : 'FolderPlus')}<span>${directory ? esc(directory.name) : '选择配置文件夹'}</span>
      </button>${button('refresh','RefreshCw','刷新资源库')}${button('options','Ellipsis','资源库设置')}</div>`;
    const controls = `<div class="shelf-actions">${fxOnly || S.parents.length ? action('new-fx','Plus','新建特效') : action('save','Save','保存工作流')}
      ${action('import','FileUp','导入')}</div>`;
    const search = `<label class="search">${icon('Search')}<input placeholder="搜索资源" type="search" aria-label="搜索资源" id="entry-filter"></label>`;
    const list=kind=>{
      const items = entries.filter(e=>e.kind===kind);
      const op = kind==='effect' ? button('new-fx','Plus','新建特效') : button('save','Save','保存工作流');
      return `<section class="entry-section"><h3>${F.kindName(kind)}<small>${items.length}</small>${op}</h3>
        ${items.map(entryRow).join('')}</section>`;
    };
    const recipes = F.recipes.map(type=>{
      const d=F.types[type];
      return `<div class="entry" data-recipe="${type}" data-role="effect" data-name="${d.title}" draggable="true">
        <button class="entry-name" data-task="recipe">${icon(d.icon)}<span>${d.title}</span></button>
        ${button('edit-recipe','SquareArrowOutUpRight','添加并编辑子图')}</div>`;
    }).join('');
    return folder + (directory&&!W.connected ? action('refresh','FolderSync','重新授权并加载') : '') + controls + search +
      '<div class="shelf-scroll">' + (!fxOnly ? list('workflow') : '') + list('effect') +
      (fxOnly ? `<section class="entry-section"><h3>内置特效<small>${F.recipes.length}</small></h3>${recipes}</section>` : '') +
      '</div><div class="shelf-bottom">' + (fxOnly ? action('store-fx','Save','保存为特效') :
        '<label>包含素材<input class="switch" type="checkbox" id="include-media" '+(W.embed?'checked':'')+'></label>')+'</div>';
  }
  function monitor() {
    const options=[];
    function add(graph, title) {
      const outputs=graph.nodes.filter(n=>n.type==='export' && n.enabled);
      outputs.forEach((n,i)=>options.push({node:n, title:title+(outputs.length>1?' '+(i+1):'')}));
    }
    add(F.rootGraph(),'最终输出');
    if (S.parents.length) add(S.graph,'子图输出');
    if (!options.length) return '';
    if (!options.some(o=>o.node.id===S.monitorId)) S.monitorId=options[0].node.id;
    const items=options.map(({node,title})=>`<option value="${node.id}"${node.id===S.monitorId?' selected':''}>${title}</option>`);
    return `<section class="output-monitor"><div class="monitor-head">
      ${items.length>1 ? '<select id="monitor-select" aria-label="监看输出">'+items.join('')+'</select>' : '<span>'+options[0].title+'</span>'}
      <small></small>${button('monitor-frame','ImageDown','导出预览帧')}${button('monitor-toggle',S.hideMonitor?'EyeOff':'Eye','切换输出预览')}
      </div><div class="monitor-image checker" ${S.hideMonitor?'hidden':''}><canvas hidden></canvas><span></span></div></section>`;
  }
  function parameterList() {
    const list = [];
    const addSection = (label,nodes,owner) => {
      if (!nodes.length) return;
      list.push(`<section class="param-section"><h3>${esc(label)}</h3>${nodes.map(n=>{
        const driven = owner ? S.graph.connections.some(e=>e.toNodeId===owner.id && e.toPort===n.key) : S.bindings.has(n.key);
        const title = esc(F.paramName(n));
        return `<div class="prop"><button class="prop-label" data-go="${owner?.id || n.id}" title="定位参数">
          ${icon(F.types[n.type].icon)}<span>${title}</span>${icon('Scan')}</button>
          ${driven ? '<span class="bound">连线驱动</span>' : F.parameterControl(n)}</div>`;
      }).join('')}</section>`);
    };
    addSection('当前画布', S.graph.nodes.filter(n=>F.types[n.type].parameter),null);
    for (const n of S.graph.nodes) if (n.inner) addSection(n.inner.name,n.inner.nodes.filter(F.isExposed),n);
    return monitor() + '<div class="shelf-scroll">'+list.join('')+
      '<section class="param-section"><h3>添加参数</h3><div class="param-grid">'+
      ['texture-param','slider','vector','switch','color','constant','vector2','fx-input'].map(type=>
        `<button data-param-type="${type}">${icon(F.types[type].icon)}${F.types[type].title}</button>`).join('')+
      '</div></section></div>';
  }
  function shortcuts() {
    return '<div class="shelf-actions">'+action('import','FileUp','导入')+action('export-keys','FileDown','导出')+'</div>'+
      '<div class="shelf-scroll keys">'+Object.entries(F.keyActions).map(([id,[name]]) =>
        `<div class="key-action"><span>${name}</span><button data-keybind="${id}" title="单击改键 · 退格清除">${esc(F.bindings[id] || '—')}</button></div>`
      ).join('')+'<div class="fixed-keys">空格 + 拖动平移　Alt + 单击断线</div></div><div class="shelf-bottom">'+action('reset-keys','RotateCcw','恢复默认')+'</div>';
  }

  const head = shelf.querySelector('.shelf-head h2');
  const nav = document.createElement('div');
  nav.className='shelf-nav';
  nav.innerHTML=Object.entries(panels).map(([key,[img,name]]) =>
    `<button data-panel="${key}" title="${name}" aria-label="${name}">${icon(img)}</button>`).join('');
  shelf.insertBefore(nav,root);
  let previousItems = '';
  F.renderShelf = () => {
    const items = JSON.stringify([...W.entries.keys()]);
    if (items !== previousItems) { previousItems=items; F.library(); }
    if (!S.shelf) return;
    const scroll = root.querySelector('.shelf-scroll')?.scrollTop || 0;
    const search = $('#entry-filter')?.value || '';
    head.textContent=panels[S.shelf][1];
    root.innerHTML=S.shelf==='keys'?shortcuts():S.shelf==='params'?parameterList():library(S.shelf==='effects');
    const filter=$('#entry-filter');
    if (filter) {
      filter.oninput=()=>{
        const term=filter.value.toLowerCase().trim();
        for (const entry of root.querySelectorAll('.entry')) entry.hidden=!entry.dataset.name.toLowerCase().includes(term);
      };
      filter.value=search;
      filter.oninput();
    }
    if ($('#include-media')) $('#include-media').onchange=e=>F.includeMedia(e.target.checked);
    if ($('#monitor-select')) $('#monitor-select').onchange=e=>{S.monitorId=e.target.value; F.refresh(true);};
    if (S.shelf==='params' && S.ready) F.redrawMonitor?.();
    root.querySelector('.shelf-scroll').scrollTop=scroll;
  };
  F.toggleShelf = (name,keep=false) => {
    S.shelf=(!keep && name===S.shelf) ? '' : name;
    shelf.hidden=!S.shelf;
    $('#shelf-backdrop').hidden=!S.shelf;
    document.body.classList.toggle('shelf-visible',!!S.shelf);
    for (const btn of document.querySelectorAll('[data-panel]')) {
      btn.setAttribute('aria-pressed',String(!!S.shelf && btn.dataset.panel===S.shelf));
    }
    root.replaceChildren();
    if (S.shelf && matchMedia('(max-width:860px)').matches) F.toggleLibrary(true);
    F.renderShelf();
    if (S.ready && F.refresh) F.refresh(S.live);
    if (S.fitted && S.ready) F.fit();
  };
  F.keys=()=>F.toggleShelf('keys');
  document.addEventListener('click',e=>{
    const el=e.target.closest('[data-panel]');
    if (el) F.toggleShelf(el.dataset.panel,el.closest('.shelf-nav'));
  });
  function actionMenu(el,items) {
    const b=el.getBoundingClientRect();
    F.menu(b.left,b.bottom+4,items);
  }
  function storeFX() {
    const instance=S.selected.size===1&&F.node([...S.selected][0]);
    if (!S.parents.length && instance?.inner) return F.saveEffect(instance.inner);
    if (S.parents.length) return F.saveEffect(S.graph);
    if (!F.effectOutput(S.graph)) return F.notify('请选中特效或连接一个图像输出',true);
    F.form('保存为特效','保存',S.graph.name,name=>F.saveEffect({...S.graph,name}));
  }
  function addRecipe(key,p,edit) {
    const n=F.addNode(key,p);
    if (n && edit) F.enterEffect(n.id);
    if (matchMedia('(max-width:900px)').matches) F.toggleShelf('');
  }
  root.addEventListener('click',e=>{
    const button=e.target.closest('button');
    if (!button) return;
    const {keybind,task,go,paramType}=button.dataset;
    if (keybind) return F.listenShortcut(keybind,button);
    if (go) {
      if (matchMedia('(max-width:900px)').matches) F.toggleShelf('');
      F.select([go]); F.fit([F.node(go)]); return;
    }
    if (paramType) {
      F.addNode(paramType);
      if (matchMedia('(max-width:900px)').matches) F.toggleShelf('');
      return;
    }
    const row=button.closest('.entry');
    const id=row?.dataset.entry;
    const entry=W.entries.get(id);
    const actions={
      save:()=>F.saveDocument(), 'new-fx':F.createEffect, 'store-fx':storeFX, folder:F.linkDirectory, refresh:F.reloadLibrary,
      'monitor-toggle':()=>{S.hideMonitor=!S.hideMonitor; F.renderShelf(); F.refresh(S.live);},
      'monitor-frame':()=>F.saveMonitorFrame(),
      import:()=>$('#import-files').click(), 'export-keys':F.exportKeys, 'reset-keys':()=>F.applyKeys(F.defaultKeys()),
      use:()=>F.useEntry(id), recipe:()=>addRecipe(row.dataset.recipe),
      'edit-recipe':()=>addRecipe(row.dataset.recipe,null,true),
      'entry-menu':()=>actionMenu(button,[
        ...(entry.kind==='effect' ? [['Blocks','添加并编辑子图',()=>F.useEntry(id,null,true)]] : []),
        ['FileDown','导出文件',()=>F.downloadEntry(id)],
        ...(!entry.handle ? [null,['Trash2','移除',()=>F.removeLocalEntry(id),'','danger']] : [])
      ]),
      options:()=>actionMenu(button,[
        ['Folder','选择配置文件夹',F.linkDirectory],
        ...(W.dir ? [['Unlink','断开文件夹',F.disconnect]] : []),
        ['FileDown','导出当前配置',()=>F.saveDocument(true)],['Keyboard','快捷键设置',F.keys],
        null, ['PackageOpen','备份资源库 ZIP',()=>F.backupLibrary()],
        ['GalleryVerticalEnd','下载示例库 ZIP',()=>F.backupLibrary(true)]
      ])
    };
    actions[task]?.();
  });
  root.addEventListener('dragstart',e=>{
    const row=e.target.closest('.entry[draggable=true]');
    if (!row) return;
    e.dataTransfer.effectAllowed='copy';
    if (row.dataset.recipe) e.dataTransfer.setData('application/x-roxami-node',row.dataset.recipe);
    else e.dataTransfer.setData('application/x-roxami-effect',row.dataset.entry);
  });
  for (const input of [$('#import-files'),$('#folder-input')]) {
    input.onchange=()=>{
      const files=[...input.files]; input.value='';
      if (files.length) F.importEntries(files);
    };
  }
  root.addEventListener('dragover',e=>e.preventDefault());
  root.addEventListener('drop',e=>{
    e.preventDefault();
    if (e.dataTransfer.files.length) F.importEntries([...e.dataTransfer.files]);
  });
  F.updateHints=()=>{
    for (const el of document.querySelectorAll('[data-do][title]')) {
      const action=el.dataset.do;
      if (!Object.hasOwn(F.bindings,action)) continue;
      const label=el.title.replace(/ \([^)]*\)$/,'');
      el.title=label+(F.bindings[action]?' ('+F.bindings[action]+')':'');
    }
  };
})();
