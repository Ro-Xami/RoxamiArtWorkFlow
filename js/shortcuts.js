(() => {
  'use strict';
  const F = globalThis.Flow;
  F.keyActions = {
    save:['保存','Ctrl+S'], downloadProject:['导出配置文件','Ctrl+Shift+S'], open:['打开配置','Ctrl+O'],
    run:['运行预览','Ctrl+Enter'], export:['导出图像','Ctrl+E'], 'save-frame':['导出当前帧','Ctrl+Alt+E'],
    play:['播放 / 暂停','P'], prev:['上一帧','ArrowLeft'], next:['下一帧','ArrowRight'],
    undo:['撤销','Ctrl+Z'], redo:['重做','Ctrl+Y'], copy:['复制','Ctrl+C'], duplicate:['复制节点','Ctrl+D'],
    selectAll:['全选','Ctrl+A'], remove:['删除所选','Delete'], group:['选区打组','C'], ungroup:['取消分组','Ctrl+Shift+G'],
    'make-effect':['封装为特效','Alt+G'], add:['添加节点','Tab'], search:['搜索节点','/'],
    hand:['平移工具','H'], pointer:['选择工具','V'], fit:['适应画布','F'], layout:['自动布局','L'],
    'reset-zoom':['重置缩放','Ctrl+0'], plus:['放大','Ctrl+='], minus:['缩小','Ctrl+-'],
    shelf:['资源库','B'], params:['参数面板','I'], presets:['工作流模板','T']
  };
  const defaults = Object.fromEntries(Object.entries(F.keyActions).map(([key,row])=>[key,row[1]]));
  F.defaultKeys = () => ({ ...defaults });
  F.bindings = F.defaultKeys();
  const valid = /^(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?(?:[A-Z0-9]|F(?:[1-9]|1[0-2])|Tab|Enter|Arrow(?:Up|Down|Left|Right)|Delete|Backspace|Home|End|PageUp|PageDown|[\/=.,;\[\]'-])$/;
  F.hotkey = e => {
    const key = e.key.length === 1 ? e.key.toUpperCase() : e.key;
    const char = ({Equal:'=',Minus:'-',Slash:'/',Comma:',',Period:'.',Semicolon:';',Quote:"'",BracketLeft:'[',BracketRight:']'})[e.code] || key;
    return [e.ctrlKey||e.metaKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : '',char].filter(Boolean).join('+');
  };
  F.readKeys = data => {
    const keys = data?.shortcuts;
    if (!keys || typeof keys!=='object' || Array.isArray(keys)) throw Error('无效的快捷键配置');
    const bindings = F.defaultKeys();
    const used = new Set();
    for (const key of Object.keys(bindings)) {
      const combo = Object.hasOwn(keys,key) ? keys[key] : bindings[key];
      if (typeof combo !== 'string' || (combo && !valid.test(combo))) throw Error('无效的快捷键 · '+F.keyActions[key][0]);
      if (combo && used.has(combo)) throw Error('快捷键重复 · '+combo);
      bindings[key] = combo;
      if (combo) used.add(combo);
    }
    return bindings;
  };
  F.shortcutFile = keys => ({kind:'roxami.shortcuts', version:1, shortcuts:{...keys}});
  F.actionFromKey = e => {
    const combo = F.hotkey(e);
    const defined = Object.keys(F.bindings).find(k=>F.bindings[k] === combo);
    if (defined) return defined;
    const fallback = { 'Ctrl+Shift+Z':'redo','Ctrl+Shift+=':'plus','Ctrl+G':'group',Backspace:'remove','Shift+/':'keys' }[combo];
    if (fallback === 'keys' || fallback && F.bindings[fallback] === defaults[fallback]) return fallback;
  };
  F.listenShortcut = (key,button) => {
    const stop = () => {
      window.removeEventListener('keydown',capture,true);
      document.removeEventListener('pointerdown',cancel,true);
      button.textContent = F.bindings[key] || '—';
      button.classList.remove('recording');
    };
    const cancel = e => { if (e.target !== button) stop(); };
    const capture = e => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (['Control','Meta','Shift','Alt'].includes(e.key)) return;
      stop();
      if (e.key === 'Escape') return;
      const combo = e.key === 'Backspace' ? '' : F.hotkey(e);
      const keys = {...F.bindings,[key]:combo};
      try { F.applyKeys(F.readKeys(F.shortcutFile(keys))); }
      catch(e) { F.notify(e.message,true); }
    };
    button.classList.add('recording');
    button.textContent = '按下新按键';
    window.addEventListener('keydown',capture,true);
    document.addEventListener('pointerdown',cancel,true);
  };
})();
