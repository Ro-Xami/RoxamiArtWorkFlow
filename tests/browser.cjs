// UI and download checks. Serve the same files under a GitHub Pages-style subpath.
const { chromium } = require('playwright');
const { PNG } = require('pngjs');
const JSZip = require('jszip');
const http = require('node:http');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..');
require('../js/graph.js');
require('../js/pixel-normal.js');
const F = globalThis.Flow;
const server = http.createServer((req, res) => {
  const base = '/RoxamiArtWorkFlow/';
  const filename = req.url.slice(base.length) || 'index.html';
  if (!req.url.startsWith(base) || !/^(?:(?:js|assets)\/)?[a-zA-Z0-9_.-]+\.(js|html|css|svg|png)$/.test(filename)) {
    res.writeHead(404).end();
    return;
  }
  const mime = { js: 'text/javascript', html: 'text/html', svg: 'image/svg+xml', css: 'text/css', png: 'image/png' };
  res.setHeader('Content-Type', mime[filename.split('.').pop()] + ';charset=utf-8');
  fs.createReadStream(path.join(root, filename)).on('error', () => res.writeHead(404).end()).pipe(res);
});

function sample(name, w, h, variant) {
  const png = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      png.data[p] = (variant * 71 + x) % 256;
      png.data[p+1] = (x < w/2 ? 55 : 210) + variant;
      png.data[p+2] = (variant * y) % 256;
      png.data[p+3] = x === 0 || y === 0 || x === w - 1 || y === h - 1 ? 0 : 255;
    }
  }
  return { name, mimeType: 'image/png', buffer: PNG.sync.write(png) };
}
function expectMap(result, original, params = {}) {
  const input = PNG.sync.read(original.buffer);
  const png = PNG.sync.read(result);
  const expected = F.generateNormal(input, F.cleanParams('pixel-normal', params));
  assert.equal(png.width, expected.width);
  assert.equal(png.height, expected.height);
  assert.equal(png.data.compare(Buffer.from(expected.data)), 0, 'downloaded normals differ from graph');
}
async function download(page, selector) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator(selector).click()]);
  return { name: file.suggestedFilename(), data: fs.readFileSync(await file.path()) };
}

async function workflow(browser, url, mobile = false) {
  const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: mobile, hasTouch: mobile, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [], workers = [];
  page.setDefaultTimeout(6000);
  page.on('pageerror', e => { console.error('pageerror', e); errors.push(e.message); });
  page.on('response', res => { if (!res.ok() && ![304, 206].includes(res.status())) errors.push(res.url()); });
  page.on('worker', w => workers.push(w.url()));
  const type = name => page.locator('.node[data-type="' + name + '"]');
  const normal = type('pixel-normal'), light = type('lighting'), source = type('load-image');
  const click = key => page.locator('[data-do="' + key + '"]').first().click();
  const pick = async files => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), source.locator('.file-line').click()]);
    await chooser.setFiles(files);
  };
  const graph = () => page.evaluate(() => Flow.state.graph);
  const body = async () => page.locator('#notifications').innerText();
  const location = async locator => {
    const b = await locator.boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  const drag = async (from, to) => {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to, { steps: 8 });
    await page.mouse.up();
  };
  try {
    await page.goto(url);
    await normal.locator('canvas:visible').waitFor();
    await light.locator('canvas:visible').waitFor();
    assert.equal(await page.locator('.item').count(), 16);
    assert.equal((await graph()).connections.length, 4);
    assert.equal(await normal.locator('canvas').getAttribute('width'), '128');
    if (mobile) {
      assert.ok((await normal.boundingBox()).width >= 300);
      await page.locator('[data-do=back-node]').tap();
      assert.equal(await source.evaluate(e => e.classList.contains('selected')), true);
      await page.locator('[data-do=next-node]').tap();
      await normal.locator('.switch').tap();
      assert.equal((await graph()).nodes.find(n => n.type === 'pixel-normal').params.flip, true);
      await click('fit');
      await normal.locator('.node-head').tap();
      assert.ok((await normal.boundingBox()).width >= 300);
      console.log('mobile node focus and tap OK');
      return;
    }
    const saved = await download(page, '[data-do=save]');
    const doc = JSON.parse(saved.data);
    assert.equal(doc.nodes.length, 4);
    assert.equal(doc.connections.length, 4);
    assert.ok(!saved.data.toString().includes('data:image'));
    const original = sample('琥珀.png', 97, 65, 2);
    await pick(original);
    await page.waitForFunction(() => document.querySelector('[data-type=pixel-normal] canvas').width === 97);
    const file = await download(page, '.download-node');
    assert.equal(file.name, '琥珀_normal.png');
    expectMap(file.data, original);
    await normal.locator('[data-key=width] input[type=number]').fill('11');
    await page.keyboard.press('Enter');
    await normal.locator('.switch').click();
    const update = await download(page, '[data-do=export]');
    expectMap(update.data, original, { width: 11, flip: true });
    const pos = await location(light.locator('canvas'));
    await drag(pos, [pos[0]+48, pos[1]+26]);
    assert.ok((await graph()).nodes.find(n => n.type === 'lighting').params.lightX > .6);
    const stable = await download(page, '.download-node');
    assert.ok(update.data.equals(stable.data), 'light drag changed the normal export');
    console.log('input, width, flip, lighting, PNG OK');
    await click('run');
    await page.locator('#viewer[open] canvas:visible').waitFor();
    await page.locator('[data-channel=lit]').click();
    await page.locator('#viewer .light-handle:visible').waitFor();
    await click('view-more');
    await page.keyboard.press('Escape');
    await page.locator('#viewer').waitFor({ state: 'hidden' });
    await normal.locator('[data-do=reset]').click();
    const series = [sample('帧10.png', 37, 41, 8),sample('帧2.png', 37, 41, 6),sample('帧1.png', 37, 41, 1)];
    await pick(series);
    await page.locator('#timeline:visible').waitFor();
    await click('next');
    assert.equal(await page.locator('#counter').innerText(), '2 / 3');
    await click('prev');
    await page.locator('#fps').fill('99');
    await click('play');
    await page.waitForFunction(() => Flow.state.frame !== 0);
    await click('play');
    assert.equal(await page.locator('#fps').inputValue(), '60');
    const archive = await download(page, '[data-do=export]');
    assert.equal(archive.name, '帧1_normals.zip');
    const zip = await JSZip.loadAsync(archive.data, { checkCRC32: true });
    assert.deepEqual(Object.keys(zip.files), ['001_帧1_normal.png','002_帧2_normal.png','003_帧10_normal.png']);
    for (const [i, name] of Object.keys(zip.files).entries()) expectMap(await zip.files[name].async('nodebuffer'), series[2-i]);
    await pick([original,series[0]]);
    await page.locator('.notice.error').waitFor();
    assert.match(await body(), /尺寸不一致/);
    assert.equal((await page.locator('#counter').innerText()).endsWith('/ 3'), true);
    console.log('zoom viewer, sequence sort, playback, ZIP CRC and rollback OK');
    await page.waitForTimeout(300);
    await page.reload();
    await page.locator('#timeline:visible').waitFor();
    assert.equal(await page.locator('#fps').inputValue(), '60');
    assert.equal(await source.locator('.file-line').innerText(), '帧1.png');
    const big = sample('larger.png', 433, 310, 1);
    await pick(big);
    await page.waitForFunction(() => document.querySelector('[data-type=pixel-normal] canvas').width === 433);
    const workerFile = await download(page, '.download-node');
    expectMap(workerFile.data, big);
    if (url.startsWith('http')) assert.ok(workers.some(url => url.includes('worker.js')));
    console.log('local draft and large image processing OK');

    // Disconnect, reconnect and rewire using the actual canvas hit areas.
    const from = await location(normal.locator('.out .pin'));
    const to = await location(type('export').locator('.in .pin'));
    await page.mouse.click((from[0]+to[0])/2,(from[1]+to[1])/2);
    await page.keyboard.press('Delete');
    assert.equal((await graph()).connections.length,3);
    await drag(from,to);
    assert.equal((await graph()).connections.length,4);
    await page.keyboard.press('Control+z');
    assert.equal((await graph()).connections.length,3);
    await page.keyboard.press('Control+y');
    assert.equal((await graph()).connections.length,4);
    await page.mouse.click((from[0]+to[0])/2,(from[1]+to[1])/2,{button:'right'});
    await page.getByRole('menuitem',{name:'插入节点'}).click();
    await page.locator('#menu input').fill('重命名');
    await page.keyboard.press('Enter');
    assert.equal((await graph()).nodes.length, 5);
    assert.equal((await graph()).connections.length, 5);
    const renamed = await download(page, '.download-node');
    assert.equal(renamed.name,'output_000.png');
    expectMap(renamed.data, big);
    await page.locator('#filter').fill('pixel-normal');
    assert.equal(await page.locator('.item').count(),1);
    await page.locator('#filter').press('Escape');
    await page.setInputFiles('#graph-file', {name:'workflow.json', mimeType:'application/json', buffer:saved.data});
    await page.waitForFunction(() => Flow.state.graph.nodes.length === 4);
    assert.equal(await source.locator('.file-line').innerText(),'fox-mage.png');
    await drag(await location(light.locator('.out .pin')),await location(normal.locator('.in .pin')));
    assert.match(await body(), /环路/);
    assert.equal((await graph()).connections.length,4);
    console.log('save/load, wire hit, reconnect, undo/redo, insert and cycle guard OK');
    // Import a v1 studio graph that does not know about pixel-normal and
    // physically drop the node from the palette onto its last wire.
    const legacy = {
      version: 1,
      nodes: [
        { id:'n1', type:'load-image', x:0, y:0 },
        { id:'n2', type:'crop', x:395, y:0, params:{ x:1, y:2, w:65, h:25 } },
        { id:'n3', type:'export', x:790, y:0, params:{ format:'image/png' } }
      ],
      connections: [
        { fromNodeId:'n1', fromPort:'图片', toNodeId:'n2', toPort:'图片' },
        { fromNodeId:'n2', fromPort:'图片', toNodeId:'n3', toPort:'图片' }
      ]
    };
    await page.setInputFiles('#graph-file', { name:'v1.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(legacy)) });
    await type('crop').waitFor();
    await pick(original);
    await page.waitForFunction(() => document.querySelector('[data-type=crop] canvas').width === 65);
    const a = await location(type('crop').locator('.out .pin'));
    const b = await location(type('export').locator('.in .pin'));
    const midpoint = [(a[0]+b[0])/2,(a[1]+b[1])/2];
    const item = page.locator('[data-add=pixel-normal]');
    await item.scrollIntoViewIfNeeded();
    await drag(await location(item),midpoint);
    await normal.waitFor();
    await page.waitForFunction(() => document.querySelector('[data-type=pixel-normal] canvas').width === 65);
    assert.equal((await graph()).connections.length,3);
    const crop = new PNG({width:65,height:25});
    PNG.bitblt(PNG.sync.read(original.buffer),crop,1,2,65,25,0,0);
    expectMap((await download(page,'.download-node')).data, {buffer:PNG.sync.write(crop)});
    await normal.locator('.expand').click();
    await page.locator('[data-channel=lit]').click();
    await page.locator('#viewer .light-handle:visible').waitFor();
    await page.keyboard.press('Escape');
    console.log('v1 crop → dragged pixel-normal → PNG and standalone light preview OK');
  } catch (error) {
    console.error(url, await body(), JSON.stringify(await graph()));
    throw error;
  } finally {
    await context.close();
    assert.deepEqual(errors, []);
  }
}

(async () => {
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const browser = await chromium.launch({ channel: process.env.BROWSER || 'chrome', headless: true });
  try {
    const local = 'http://127.0.0.1:' + server.address().port + '/RoxamiArtWorkFlow/';
    const url = process.env.FLOW_URL || local;
    await workflow(browser, url);
    await workflow(browser, url, true);
    if (!process.env.FLOW_URL) await workflow(browser, pathToFileURL(path.join(root, 'index.html')).href);
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; }).finally(() => server.close());
