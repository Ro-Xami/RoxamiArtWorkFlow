(() => {
  'use strict';
  const F = globalThis.Flow, S = F.state, $ = F.$;
  const timeline = $('#timeline'), viewer = $('#viewer');
  $('#workspace').append(timeline);
  let generation = 0, requested = false, forceNext = false, drawing = false;
  let focus = null, timer, nextTick = 0;
  const sourceFor = id => S.streams.get(id);
  const request = stream => stream.read(S.frame % stream.count);
  const title = n => F.definition(n).title;
  const status = frame => frame.width + ' × ' + frame.height;
  const lightSettings = F.cleanParams('lighting');

  function showFrame(canvas, frame, z) {
    if (canvas.lastFrame !== frame) {
      canvas.width = frame.width;
      canvas.height = frame.height;
      canvas.getContext('2d').putImageData(new ImageData(frame.data, frame.width, frame.height), 0, 0);
      canvas.lastFrame = frame;
    }
    canvas.style.width = frame.width * z + 'px';
    canvas.style.height = frame.height * z + 'px';
    canvas.hidden = false;
  }

  function handle(stage, params) {
    const target = stage.querySelector('.light-handle');
    if (!target) return;
    target.hidden = !params;
    if (!params) return;
    const box = stage.getBoundingClientRect();
    const pic = stage.querySelector('canvas').getBoundingClientRect();
    target.style.left = 100 * (pic.left - box.left + params.lightX * pic.width) / box.width + '%';
    target.style.top = 100 * (pic.top - box.top + params.lightY * pic.height) / box.height + '%';
  }

  F.moveLight = (node, stage, e) => {
    const box = stage.querySelector('canvas').getBoundingClientRect();
    if (!box.width || !box.height) return;
    const p = node?.params || lightSettings;
    p.lightX = F.clamp((e.clientX - box.left) / box.width, 0, 1);
    p.lightY = F.clamp((e.clientY - box.top) / box.height, 0, 1);
    handle(stage, p);
    F.refresh(true);
  };

  function setIssue(el, node, message) {
    const file = F.isMedia(node.type);
    const issue = el.querySelector('.missing,.issue');
    const canvas = el.querySelector('canvas');
    if (canvas) canvas.hidden = true;
    if (el.querySelector('.light-handle')) el.querySelector('.light-handle').hidden = true;
    const size = el.querySelector('.size');
    if (size) size.textContent = '';
    const readout = el.querySelector('.readout');
    if (readout) readout.textContent = '';
    issue.classList.toggle('error', !file);
    issue.innerHTML = (file ? F.icon('Upload') : '') + F.escape(message);
  }

  async function drawNode(node, revision, force) {
    const el = F.element(node.id), stream = sourceFor(node.id);
    if (el.lastStream === stream && stream.count === 1 && !el.querySelector('.stale')) return;
    const preview = el.querySelector('.preview');
    const download = el.querySelector('.download-node');
    if (download) {
      download.disabled = !!stream.problem || !node.enabled;
      download.querySelector('span').textContent = stream.count > 1 ? '导出序列 ZIP' :
        '导出 ' + F.types.export.params[0].options[node.params.format];
    }
    if (stream.problem) {
      setIssue(el, node, stream.problem);
      return;
    }
    if (!force && !S.live && !viewer.open && !F.isMedia(node.type)) {
      if (preview) preview.classList.add('stale');
      return;
    }
    try {
      const frame = stream.preview ? await stream.preview(S.frame % stream.count) : await request(stream);
      if (generation !== revision || !el.isConnected) return;
      el.querySelector('.missing,.issue').textContent = '';
      const readout = el.querySelector('.readout');
      if (readout && frame.values) {
        if (node.type === 'color') {
          readout.textContent = node.params.color.toUpperCase();
          readout.style.setProperty('--swatch', node.params.color);
        } else {
          const seconds = node.type === 'time' && node.params.mode === 'seconds';
          readout.textContent = frame.values.map(v => Number(v.toFixed(3))).join(', ') + (seconds ? ' s' : '');
        }
      }
      const size = el.querySelector('.size');
      if (size) size.textContent = status(frame) + (stream.count > 1 ? ' · ' + stream.count + ' 帧' : '');
      if (node.type === 'load-image' && stream.count > 1 && stream.asset) {
        const file = stream.asset.files[S.frame % stream.count];
        const button = el.querySelector('.file-line');
        button.title = file.name;
        button.querySelector('span').textContent = file.name;
      }
      if (preview) {
        const picture = preview.querySelector('.picture');
        const canvas = picture.querySelector('canvas');
        const scale = Math.min(picture.clientWidth / frame.width, picture.clientHeight / frame.height);
        showFrame(canvas, frame, scale);
        canvas.setAttribute('aria-label', title(node) + ' ' + status(frame));
        preview.classList.remove('stale');
        if (node.type === 'lighting') handle(preview, node.enabled && node.params);
      }
      el.lastStream = stream;
    } catch (error) {
      if (revision === generation) setIssue(el, node, F.issue(error));
    }
  }

  function schedule(force = false) {
    generation++;
    forceNext ||= force;
    if (!requested && !drawing) requestAnimationFrame(render);
    requested = true;
  }

  F.monitorOutput = () => {
    const id = S.monitorId;
    const node = F.node(id) || F.rootGraph().nodes.find(n=>n.id===id);
    const stream = sourceFor(id) || S.parents[0]?.streams.get(id);
    return node && stream ? { stream,format:node.params.format } : null;
  };
  F.redrawMonitor = () => schedule(S.live);
  async function drawMonitor(revision,force) {
    const area = $('.monitor-image');
    if (!area || area.hidden || !S.live && !force) return;
    const output = F.monitorOutput();
    if (!output) return;
    const canvas=area.querySelector('canvas'), label=area.querySelector('span');
    const size=area.parentElement.querySelector('small');
    try {
      const frame = await request(output.stream);
      if (revision!==generation || !area.isConnected) return;
      label.textContent='';
      size.textContent=status(frame);
      showFrame(canvas, frame, Math.min(area.clientWidth/frame.width,area.clientHeight/frame.height));
    } catch(e) {
      if (revision!==generation) return;
      canvas.hidden=true; label.textContent=F.issue(e); size.textContent='';
    }
  }

  async function render() {
    const revision = generation, force = forceNext;
    requested = false;
    forceNext = false;
    drawing = true;
    try {
      if (viewer.open) await drawViewer(revision);
      else await Promise.all([drawMonitor(revision,force), ...S.graph.nodes.map(n => drawNode(n, revision, force))]);
      if (generation === revision && !viewer.open && !S.playing) {
        F.drawWires();
        F.drawMap();
      }
    } catch (e) {
      if (revision === generation) F.notify(F.issue(e), true);
    } finally {
      drawing = false;
      if (requested) requestAnimationFrame(render);
      else if (S.playing) {
        // Keep Time in sync with wall time even when a heavy frame takes more
        // than one tick. Explicit seeks and exports still visit exact indices.
        const delay = Math.max(0, nextTick - performance.now());
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (!S.playing) return;
          const step = 1000 / S.graph.fps;
          const ticks = 1 + Math.max(0,Math.floor((performance.now()-nextTick)/step));
          nextTick += ticks * step;
          F.frame(S.frame + ticks);
        }, delay);
      }
    }
  }

  function updateTimeline() {
    const streams = focus ? [viewerStream()] : [...S.streams.values()];
    const monitored = !focus && S.shelf==='params' && !S.hideMonitor && F.monitorOutput();
    if (monitored) streams.push(monitored.stream);
    const animated = streams.filter(s => s.timed);
    const timed = !!animated.length;
    S.count = Math.max(1, ...(timed ? animated : streams).map(s => s.count));
    if (S.count <= 1 && S.playing) F.pause();
    S.frame = Math.min(S.frame, S.count - 1);
    $('#duration-label').hidden = !timed;
    timeline.hidden = S.count < 2 && !timed;
    document.body.classList.toggle('sequence', !timeline.hidden);
    $('#seek').max = S.count - 1;
    $('#seek').value = S.frame;
    $('#counter').textContent = (S.frame + 1) + ' / ' + S.count;
    F.rangeStyle($('#seek'));
  }
  F.refresh = (force = false) => {
    // Reuse the inner streams of the root plan, so the current subgraph and
    // the pinned final output are always evaluating the very same parameters.
    let active;
    if (S.parents.length) {
      const root = { ...F.rootGraph(), ...F.clockSettings(S.graph) };
      active = F.plan(root,S.assets,S.parents[0].streams);
      for (const parent of S.parents) {
        if (!active) break;
        parent.streams=active;
        active=active.get(parent.id)?.inside;
      }
    }
    S.streams = active || F.plan(S.graph, S.assets, S.streams, S.bindings);
    updateTimeline();
    schedule(force);
  };
  F.frame = index => {
    S.frame = (S.count + index) % S.count;
    updateTimeline();
    schedule(true);
  };
  F.pause = () => {
    clearTimeout(timer);
    S.playing = false;
    F.setIcon($('[data-do=play]'), 'Play', '播放');
  };
  F.play = () => {
    if (S.playing) return F.pause();
    if (S.count <= 1) return;
    S.playing = true;
    nextTick = performance.now() + 1000 / S.graph.fps;
    F.setIcon($('[data-do=play]'), 'Pause', '暂停');
    F.frame(S.frame + 1);
  };
  $('#seek').oninput = e => { F.pause(); F.frame(+e.target.value); };
  $('#fps').onchange = e => {
    S.graph.fps = F.clamp(Math.round(+e.target.value) || 12, 1, 60);
    e.target.value = S.graph.fps;
    if (S.playing) nextTick = performance.now() + 1000 / S.graph.fps;
    F.refresh(true);
    F.record();
  };
  $('#duration').onchange = e => {
    S.graph.duration = F.clamp(Math.round(+e.target.value * 100) / 100 || 2, .01, 300);
    e.target.value = S.graph.duration;
    F.refresh(true);
    F.record();
  };

  // A normal node can always be inspected under light, even with no lighting
  // node connected. This temporary preview does not add a hidden graph output.
  function channels(id) {
    const upstream = (target, port) => {
      const c = S.graph.connections.find(c => c.toNodeId === target && c.toPort === port);
      return c && F.node(c.fromNodeId);
    };
    let node = F.node(id);
    if (node.type === 'export') node = upstream(node.id, '图片') || node;
    if (node.type === 'lighting' && node.enabled) {
      return { base: upstream(node.id, '原图'), normal: upstream(node.id, '法线'), lit: node, mode: 'lit' };
    }
    if (node.type === 'pixel-normal' && node.enabled) {
      const base = upstream(node.id, '图片');
      const lit = S.graph.nodes.find(n => n.type === 'lighting' && n.enabled
        && upstream(n.id, '法线') === node && upstream(n.id, '原图') === base);
      return { base, normal: node, lit, mode: 'normal' };
    }
    return { result: F.node(id), mode: 'result' };
  }

  function viewerStream() {
    const { parts } = focus;
    if (parts[parts.mode]) return sourceFor(parts[parts.mode].id);
    if (parts.mode !== 'lit') throw Error('请先连接输入图像');
    const normal = sourceFor(parts.normal.id);
    const base = sourceFor(parts.base.id);
    return {
      count: normal.count, timed: normal.timed,
      read: async i => {
        const a = await normal.read(i), b = await base.read(i % base.count);
        return { ...F.illuminate(a, b, lightSettings), name: b.name + '_lit' };
      }
    };
  }

  F.viewerOutput = () => ({ stream: viewerStream(), format: F.node(focus.id).params.format || 'image/png' });
  function viewTransform() {
    if (!focus?.frame) return;
    const stage = viewer.querySelector('.stage');
    const canvas = stage.querySelector('canvas');
    const { frame, parts } = focus;
    if (focus.fit) {
      focus.z = Math.min((stage.clientWidth - 34) / frame.width, (stage.clientHeight - 34) / frame.height);
      focus.x = focus.y = 0;
    }
    showFrame(canvas, frame, focus.z);
    canvas.style.transform = `translate(${focus.x}px,${focus.y}px)`;
    viewer.querySelector('.percent').textContent = Math.round(focus.z * 100) + '%';
    const lit = parts.mode === 'lit';
    stage.classList.toggle('light', lit);
    handle(stage, lit && (parts.lit?.params || lightSettings));
  }

  async function drawViewer(revision) {
    if (!viewer.open || !focus) return;
    const err = viewer.querySelector('.failure');
    try {
      const stream = viewerStream();
      if (stream.problem) throw Error(stream.problem);
      const frame = await request(stream);
      if (revision !== generation || !viewer.open) return;
      focus.frame = frame;
      err.textContent = '';
      viewer.querySelector('.meta').textContent = stream.count > 1 ? frame.name + ' · ' + status(frame) : status(frame);
      viewTransform();
    } catch (error) {
      if (revision !== generation || !viewer.open) return;
      focus.frame = null;
      viewer.querySelector('canvas').hidden = true;
      viewer.querySelector('.light-handle').hidden = true;
      err.textContent = F.issue(error);
    }
  }

  function viewZoom(factor, x = 0, y = 0) {
    if (!focus?.frame) return;
    const z = F.clamp(focus.z * factor, .01, 128);
    focus.x = x - (x - focus.x) * z / focus.z;
    focus.y = y - (y - focus.y) * z / focus.z;
    focus.z = z;
    focus.fit = false;
    viewTransform();
  }

  F.showViewer = (id, outputs = []) => {
    if (!id) return;
    const stream = sourceFor(id);
    if (!stream || stream.problem) return F.notify(stream?.problem || '请连接图像', true);
    const resume = S.playing;
    F.pause();
    const node = F.node(id), parts = channels(id);
    focus = { id, parts, fit: true, z: 1, x: 0, y: 0 };
    const tabs = parts.base && parts.normal ? '<div class="tabs">' +
      Object.entries({ base: '原图', normal: '法线', lit: '光照' })
        .map(([key, label]) => `<button data-channel="${key}" class="${parts.mode === key ? 'chosen' : ''}">${label}</button>`).join('') + '</div>' : '';
    const choices = outputs.length > 1 ? '<select class="field" aria-label="选择输出">' + outputs.map((item, i) =>
      `<option value="${item.id}"${item.id === id ? ' selected' : ''}>输出 ${i+1} · ${F.types.export.params[0].options[item.params.format]}</option>`).join('') + '</select>' : '';
    const { actionIcon, icon } = F;
    viewer.innerHTML = `<div class="dialog-head"><h2>${F.escape(title(node))}</h2>${choices}<span class="meta"></span>
        <button class="btn primary" data-do="view-export">${icon('Download')}导出</button>
        ${actionIcon('X', 'close', '关闭预览', 'close')}</div>
      <div class="stage checker"><canvas width="1" height="1" hidden></canvas><span class="light-handle" hidden></span><span class="failure"></span></div>
      <div class="viewer-foot">${tabs || '<span></span>'}
        <div class="cluster">${actionIcon('Minus', 'view-less', '缩小')}<button class="percent" data-do="view-actual" title="原始尺寸"></button>
        ${actionIcon('Plus', 'view-more', '放大')}${actionIcon('Scan', 'view-fit', '适应窗口')}</div></div>`;
    viewer.querySelector('.viewer-foot').insertBefore(timeline, viewer.querySelector('.cluster'));
    if (!viewer.open) viewer.showModal();
    const select = viewer.querySelector('select');
    if (select) select.onchange = () => F.showViewer(select.value, outputs);
    for (const tab of viewer.querySelectorAll('[data-channel]')) {
      tab.onclick = () => {
        parts.mode = tab.dataset.channel;
        viewer.querySelector('.chosen')?.classList.remove('chosen');
        tab.classList.add('chosen');
        updateTimeline();
        schedule(true);
      };
    }
    const stage = viewer.querySelector('.stage');
    stage.onwheel = e => {
      e.preventDefault();
      const b = stage.getBoundingClientRect();
      viewZoom(Math.exp(-Math.sign(e.deltaY) * .16), e.clientX - b.left - b.width / 2, e.clientY - b.top - b.height / 2);
    };
    let drag;
    stage.onpointerdown = e => {
      stage.setPointerCapture(e.pointerId);
      const light = parts.mode === 'lit' && e.button === 0 && !e.shiftKey;
      drag = { dx: e.clientX - focus.x, dy: e.clientY - focus.y, light };
      if (light) F.moveLight(parts.lit, stage, e);
    };
    stage.onpointermove = e => {
      if (!drag) return;
      if (drag.light) F.moveLight(parts.lit, stage, e);
      else {
        focus.fit = false;
        focus.x = e.clientX - drag.dx;
        focus.y = e.clientY - drag.dy;
        viewTransform();
      }
    };
    stage.onpointerup = stage.onpointercancel = () => {
      if (drag?.light) F.record();
      drag = null;
    };
    stage.ondblclick = () => { focus.fit = true; viewTransform(); };
    updateTimeline();
    schedule(true);
    if (resume) F.play();
  };
  F.viewAction = name => {
    if (!focus) return;
    if (name === 'view-more') viewZoom(1.25);
    if (name === 'view-less') viewZoom(.8);
    if (name === 'view-actual') {
      Object.assign(focus, { fit: false, x: 0, y: 0, z: 1 });
      viewTransform();
    }
    if (name === 'view-fit') { focus.fit = true; viewTransform(); }
    if (name === 'view-export') F.export([F.viewerOutput()]);
  };
  viewer.onclose = () => {
    F.pause();
    focus = null;
    $('#workspace').append(timeline);
    viewer.replaceChildren();
    updateTimeline();
    schedule(true);
  };
  window.addEventListener('resize', () => {
    viewTransform();
    if (S.shelf==='params') F.redrawMonitor();
  });
})();
