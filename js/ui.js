(() => {
  'use strict';
  const F = globalThis.Flow, S = F.state;
  const $ = F.$ = selector => document.querySelector(selector);
  const esc = F.escape = text => String(text).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
  const icon = F.icon = (name, extra = '') => `<svg class="icon ${extra}" aria-hidden="true" viewBox="0 0 24 24">${FlowIcons[name]}</svg>`;
  const action = F.actionIcon = (name, key, label, extra = '') =>
    `<button class="icon-btn ${extra}" data-do="${key}" title="${label}" aria-label="${label}">${icon(name)}</button>`;
  F.setIcon = (el, name, title) => {
    el.innerHTML = icon(name);
    if (title) el.title = title;
    el.setAttribute('aria-label', el.title);
    el.classList.add('icon-btn');
  };

  for (const el of document.querySelectorAll('[data-icon]')) {
    if (el.tagName === 'BUTTON') F.setIcon(el, el.dataset.icon);
    else el.outerHTML = icon(el.dataset.icon);
  }
  F.notify = (text, error = false) => {
    const host = $('#notifications');
    const item = document.createElement('div');
    item.className = 'notice' + (error ? ' error' : '');
    item.innerHTML = icon(error ? 'TriangleAlert' : 'CircleCheck') + esc(text);
    host.replaceChildren(item);
    setTimeout(() => item.remove(), error ? 4300 : 2100);
  };

  const matches = (type, query) => {
    const aliases = {
      'pixel-normal': '法线贴图 normalmap', 'perfect-pixel': '像素化',
      'load-image': '导入图片 加载图片 序列帧', 'video-frames': '提取视频帧',
      'lighting': '光源 光照预览 light', export: '导出图片 下载',
      resize: '调整大小 缩放', blend: '叠加 混合', 'file-sort': '排序'
    };
    const keywords = [type, F.types[type].title, aliases[type]].join(' ').toLowerCase();
    return query.toLowerCase().trim().split(/\s+/).every(part => keywords.includes(part));
  };

  const groups = $('#groups');
  const closed = new Set();
  F.library = () => {
    const query = $('#filter').value;
    let html = '';
    for (const [title, types] of F.groups) {
      const items = types.filter(type => matches(type, query));
      if (!items.length) continue;
      const hidden = !query && closed.has(title);
      html += `<div class="category ${hidden ? 'shut' : ''}"><button data-category="${title}" aria-expanded="${!hidden}">${icon('ChevronDown')}${title}</button>`;
      for (const type of items) {
        const def = F.types[type];
        html += `<button type="button" class="item" data-add="${type}" draggable="true" style="--tint:var(--${def.color})">${icon(def.icon)}${def.title}${icon('Plus', 'add')}</button>`;
      }
      html += '</div>';
    }
    groups.innerHTML = html || '<p class="none">没有匹配的节点</p>';
    highlightLibrary();
  };
  const highlightLibrary = () => {
    const current = S.selected.size === 1 ? F.node([...S.selected][0])?.type : '';
    for (const el of groups.querySelectorAll('.item')) el.classList.toggle('current', current === el.dataset.add);
  };
  groups.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button) return;
    const { category, add } = button.dataset;
    if (category) {
      const hiding = button.parentElement.classList.toggle('shut');
      button.setAttribute('aria-expanded', String(!hiding));
      if (hiding) closed.add(category); else closed.delete(category);
    } else if (add) {
      if (matchMedia('(max-width:860px)').matches) F.toggleLibrary(true);
      F.addNode(add);
    }
  });
  groups.addEventListener('dragstart', e => {
    const type = e.target.closest('.item')?.dataset.add;
    if (!type) return;
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData('application/x-roxami-node', type);
  });
  $('#filter').oninput = F.library;
  $('#filter').onkeydown = e => {
    if (e.key === 'Enter') groups.querySelector('.item')?.click();
    if (e.key === 'Escape') {
      $('#filter').value = '';
      F.library();
      $('#filter').blur();
    }
  };

  function param(p, node) {
    const value = node.params[p.key];
    if (p.kind === 'hidden') return '';
    const hidden = p.when && node.params[p.when[0]] !== p.when[1];
    const attr = `data-param="${p.key}" aria-label="${p.label}"`;
    const label = `<span>${p.label}</span>`;
    let input = '';
    if (p.kind === 'select') {
      const options = Object.entries(p.options).map(([k, text]) => `<option value="${k}"${k === value ? ' selected' : ''}>${text}</option>`).join('');
      input = `<select class="field" ${attr}>${options}</select>`;
    } else if (p.kind === 'toggle') {
      input = `<input type="checkbox" role="switch" class="switch" ${attr} ${value ? 'checked' : ''}>`;
    } else if (p.kind === 'color' || p.kind === 'text') {
      input = `<input type="${p.kind}" class="field" ${attr} value="${esc(value)}" maxlength="80">`;
    } else {
      const limits = `min="${p.min}" max="${p.max}" value="${value}"`;
      if (p.kind === 'range') input = `<input type="range" ${attr} ${limits} style="--amount:${(value-p.min)*100/(p.max-p.min)}%">`;
      input += `<span class="field num"><input type="number" data-param="${p.key}" aria-label="${p.label}数值" ${limits}>${p.unit ? '<small>' + p.unit + '</small>' : ''}</span>`;
    }
    return `<label class="param ${p.kind}" data-key="${p.key}"${hidden ? ' hidden' : ''}>${label}${input}</label>`;
  }

  F.wireColor = node => node.type === 'pixel-normal' ? 'purple' : node.type === 'lighting' ? 'amber' : 'blue';
  function socket(node, dir, port) {
    const output = dir === 'out';
    const edge = S.graph.connections.find(c => output ? c.fromNodeId === node.id : c.toNodeId === node.id && c.toPort === port);
    const from = output ? node : edge && F.node(edge.fromNodeId);
    const color = from ? F.wireColor(from) : port === '法线' ? 'purple' : 'blue';
    const text = { 图片: '图像', 图片A: '前景', 图片B: '背景' }[port] || port;
    const title = (output ? '输出' : '输入') + ' · ' + text;
    return `<div class="socket ${dir} ${edge ? 'linked' : ''}" data-dir="${dir}" data-port="${port}" title="${title}" style="--port:var(--${color})"><span class="pin"></span>${text}</div>`;
  }

  function nodeHTML(node) {
    const { id, type, enabled } = node, def = F.types[type];
    const source = !def.inputs.length, output = type === 'export', light = type === 'lighting';
    const file = S.assets.get(node.asset);
    const size = '<span class="size"></span>';
    const srcName = file ? esc(file.files[0].name) : type === 'video-frames' ? '选择视频' : '选择图片或序列帧';
    const params = def.params.filter(p => !(light && p.kind === 'color')).map(p => param(p, node)).join('');
    const reset = def.params.length && !output ? action('RotateCcw', 'reset', '重置参数', 'reset') : '';
    let content = `<div class="ports">${source ? size : socket(node, 'in', def.inputs[0])}
      ${output ? size : socket(node, 'out', def.output)}</div>`;
    if (!output) {
      content += `<div class="preview checker" title="${light ? '移动光源' : source ? '单击更换素材' : '放大预览'}">
        <div class="picture"><canvas width="1" height="1" hidden></canvas></div>
        <div class="missing"></div>
        ${light ? '<span class="light-handle" hidden></span>' : ''}
        ${action('Maximize2', 'view', '放大预览', 'expand')}</div>`;
    }
    if (source) content += `<button class="file-line" title="${srcName}" data-do="choose"><span>${srcName}</span>${icon('FolderOpen')}</button>`;
    if (params) content += '<div class="params">' + params + '</div>';
    if (def.inputs.length > 1) {
      content += `<div class="lower-port">${socket(node, 'in', def.inputs[1])}${light ? param(def.params[1], node) : ''}</div>`;
    }
    if (output) content += `<div class="issue"></div><button class="btn download-node" data-do="download">${icon('Download')}<span>导出 PNG</span></button>`;
    return `<article data-id="${id}" data-type="${type}" class="node ${enabled ? '' : 'disabled'}"
      style="left:${node.x}px;top:${node.y}px;--tint:var(--${def.color})" aria-label="${def.title}">
      <div class="node-head"><span class="badge">${icon(def.icon)}</span><h2>${def.title}</h2>
      ${reset}${action('Ellipsis', 'node-menu', '节点菜单')}</div>${content}</article>`;
  }

  F.element = id => $('#nodes [data-id="' + id + '"]');
  F.select = (ids = [], edge = null) => {
    S.selected = new Set(ids);
    S.edge = edge;
    const selectedIndex = S.graph.nodes.findIndex(n => S.selected.has(n.id));
    $('.pager').hidden = S.graph.nodes.length < 2;
    $('#focus-node').textContent = Math.max(1, selectedIndex + 1) + ' / ' + S.graph.nodes.length;
    for (const el of document.querySelectorAll('.node')) {
      const selected = S.selected.has(el.dataset.id);
      el.classList.toggle('selected', selected);
      el.style.zIndex = selected ? 1 : '';
    }
    highlightLibrary();
    F.drawWires();
    F.drawMap();
  };
  F.renderNodes = () => {
    $('#project-name').textContent = S.graph.name;
    document.title = S.graph.name + ' · Roxami Flow';
    $('#nodes').innerHTML = S.graph.nodes.map(nodeHTML).join('');
    $('#empty').hidden = !!S.graph.nodes.length;
    $('#live').checked = S.live;
    $('#fps').value = S.graph.fps;
    F.select([...S.selected].filter(id => F.node(id)));
  };

  F.rangeStyle = el => {
    el.style.setProperty('--amount', ((el.value - el.min) / Math.max(1, el.max - el.min) * 100) + '%');
  };
  function edit(e) {
    const input = e.target;
    if (!input.dataset.param) return;
    const el = input.closest('.node');
    const node = F.node(el.dataset.id);
    const params = F.types[node.type].params;
    const param = params.find(p => p.key === input.dataset.param);
    const final = e.type === 'change';
    if (input.type === 'number' && input.value === '' && !final) return;
    const raw = input.type === 'checkbox' ? input.checked : input.value;
    const value = F.cleanValue(param, input.type === 'number' && raw === '' ? node.params[param.key] : raw);
    const changed = node.params[param.key] !== value;
    node.params[param.key] = value;
    for (const control of el.querySelectorAll('[data-param="' + param.key + '"]')) {
      if (control.type === 'checkbox') control.checked = value;
      else if (control !== input || final) control.value = value;
      if (control.type === 'range') F.rangeStyle(control);
    }
    for (const p of params) if (p.when?.[0] === param.key) {
      el.querySelector('[data-key="' + p.key + '"]').hidden = p.when[1] !== value;
      F.drawWires();
      F.drawMap();
    }
    if (changed) F.refresh();
    if (final) F.record();
  }
  $('#nodes').addEventListener('input', edit);
  $('#nodes').addEventListener('change', edit);
  $('#nodes').addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches('input[type=number],input[type=text]')) e.target.blur();
  });

  const menu = $('#menu');
  F.hideMenu = () => { menu.hidden = true; menu.replaceChildren(); };
  const position = (x, y) => {
    menu.hidden = false;
    menu.style.left = F.clamp(x, 6, innerWidth - menu.offsetWidth - 7) + 'px';
    menu.style.top = F.clamp(y, 6, innerHeight - menu.offsetHeight - 7) + 'px';
  };
  F.menu = (x, y, items) => {
    menu.innerHTML = items.map((row, i) => row
      ? `<button role="menuitem" class="menu-item ${row[4] || ''}" data-index="${i}">${icon(row[0])}${esc(row[1])}<span class="hint">${row[3] || ''}</span></button>` : '<hr>').join('');
    menu.onclick = e => {
      const btn = e.target.closest('[data-index]');
      if (!btn) return;
      F.hideMenu();
      items[+btn.dataset.index][2]();
    };
    position(x, y);
  };
  F.addMenu = (x, y, edge = null, from = null) => {
    menu.innerHTML = `<label class="search">${icon('Search')}<input aria-label="查找节点" placeholder="搜索节点" type="search" autocomplete="off"></label><div class="results"></div>`;
    const input = menu.querySelector('input'), results = menu.querySelector('.results');
    let index = 0;
    function update() {
      const types = F.groups.flatMap(group => group[1]).filter(t => {
        const def = F.types[t];
        return matches(t, input.value) && (!from || def.inputs.length) && (!edge || def.inputs.length && def.output);
      });
      results.innerHTML = types.map((type, i) => {
        const def = F.types[type];
        return `<button role="menuitem" class="menu-item${!i ? ' active' : ''}" style="--tint:var(--${def.color})" data-type="${type}">${icon(def.icon)}${def.title}</button>`;
      }).join('') || '<div class="none">没有匹配的节点</div>';
      index = 0;
    }
    input.oninput = update;
    input.onkeydown = e => {
      const list = results.querySelectorAll('button');
      if (!list.length) return;
      if (e.key === 'Enter') list[index].click();
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        list[index].classList.remove('active');
        index = (index + (e.key === 'ArrowUp' ? -1 : 1) + list.length) % list.length;
        list[index].classList.add('active');
        list[index].scrollIntoView({ block: 'nearest' });
      }
    };
    menu.onclick = e => {
      const type = e.target.closest('[data-type]')?.dataset.type;
      if (!type) return;
      F.hideMenu();
      F.addNode(type, F.clientToWorld(x, y), edge, from);
    };
    update();
    position(x, y);
    input.focus();
  };
  window.addEventListener('pointerdown', e => {
    if (!menu.hidden && !menu.contains(e.target)) F.hideMenu();
  }, true);

  const dialog = $('#dialog');
  F.dialog = (title, html) => {
    dialog.innerHTML = `<div class="dialog-head"><h2>${esc(title)}</h2>${action('X', 'close', '关闭', 'close')}</div><div class="dialog-body">${html}</div>`;
    dialog.showModal();
  };
  F.form = (title, button, value, callback) => {
    F.dialog(title, `<form>${value == null ? '' : '<input type="text" class="field" maxlength="64" required aria-label="工作流名称" value="' + esc(value) + '">'}
      <div class="dialog-actions"><button type="button" class="btn" data-do="close">取消</button>
      <button type="submit" class="btn ${value == null ? 'danger' : 'primary'}">${button}</button></div></form>`);
    const input = dialog.querySelector('input');
    input?.focus();
    input?.select();
    dialog.querySelector('form').onsubmit = e => {
      e.preventDefault();
      if (input && !input.value.trim()) return;
      dialog.close();
      callback(input?.value.trim());
    };
  };
  F.keys = () => {
    const keys = [
      ['添加节点', '右键 / Tab'], ['平移画布', '空格 拖动'], ['缩放画布', '滚轮'],
      ['多选', 'Shift 单击'], ['复制节点', 'Ctrl D'], ['删除所选', 'Delete'],
      ['适应画布', 'F'], ['自动布局', 'L'], ['撤销 / 重做', 'Ctrl Z / Ctrl Y'],
      ['打开 / 保存', 'Ctrl O / Ctrl S'], ['运行预览', 'Ctrl Enter'], ['导出', 'Ctrl E']
    ];
    F.dialog('快捷键', keys.map(([label, key]) => `<div class="shortcut">${label}<span>${key.split(' ').map(k => k === '/' ? ' / ' : '<kbd>' + k + '</kbd>').join('')}</span></div>`).join(''));
  };
  F.library();
})();
