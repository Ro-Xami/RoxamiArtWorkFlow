(() => {
  'use strict';
  const F = globalThis.Flow;
  F.safeName = name => String(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().replace(/[. ]+$/, '').slice(0, 180) || 'output';
  F.baseName = name => F.safeName(String(name).replace(/\.[^.]+$/, ''));

  function pixels(image, width, height, name) {
    F.checkSize(width, height);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    canvas.width = canvas.height = 0;
    return { width, height, data, name };
  }

  async function bitmap(file) {
    try { return await createImageBitmap(file); }
    catch { throw Error('无法读取图像 · ' + file.name); }
  }

  F.sample = async () => {
    const bytes = Uint8Array.from(atob(FlowSample.split(',')[1]), c => c.charCodeAt(0));
    return F.imageAsset([new File([bytes], 'fox-mage.png', { type: 'image/png' })]);
  };

  F.imageAsset = async (files, progress) => {
    const order = new Intl.Collator('zh-CN', { numeric: true });
    files = Array.from(files).sort((a, b) => order.compare(a.name, b.name));
    if (!files.length || files.length > 65535) throw Error('请选择 1 至 65535 张图片');
    let width, height;
    // Check every frame before replacing the active input. Keep only file handles in memory.
    for (let i = 0; i < files.length; i++) {
      progress?.(i + 1, files.length);
      const image = await bitmap(files[i]);
      try {
        if (!i) {
          width = image.width;
          height = image.height;
          F.checkSize(width, height);
        } else if (image.width !== width || image.height !== height) {
          throw Error('序列帧尺寸不一致 · ' + files[i].name);
        }
      } finally { image.close(); }
    }
    return {
      kind: 'image', files, width, height, count: () => files.length,
      async read(index) {
        const file = files[index], image = await bitmap(file);
        try { return pixels(image, width, height, F.baseName(file.name)); }
        finally { image.close(); }
      }
    };
  };

  function once(video, event) {
    return new Promise((resolve, reject) => {
      const done = error => {
        clearTimeout(timer);
        video.removeEventListener(event, success);
        video.removeEventListener('error', failed);
        if (error) reject(error);
        else resolve();
      };
      const success = () => done();
      const failed = () => done(Error('无法读取视频，请检查编码格式'));
      const timer = setTimeout(() => done(Error('视频解码超时')), 15000);
      video.addEventListener(event, success);
      video.addEventListener('error', failed);
    });
  }

  F.videoAsset = async file => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    const dispose = () => {
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    };
    try {
      video.muted = true;
      video.preload = 'auto';
      video.playsInline = true;
      const ready = once(video, 'loadeddata');
      video.src = url;
      await ready;
      if (video.duration === Infinity) {
        const duration = once(video, 'durationchange');
        video.currentTime = 1e10;
        await duration;
      }
      if (!Number.isFinite(video.duration) || video.duration <= 0) throw Error('视频时长无效');
      const width = video.videoWidth, height = video.videoHeight;
      F.checkSize(width, height);
      let queue = Promise.resolve();
      const count = fps => Math.max(1, Math.ceil(video.duration * fps - 1e-6));
      return {
        kind: 'video', files: [file], width, height, count, dispose,
        read(index, fps) {
          const job = queue.then(async () => {
            const time = index / fps;
            if (video.seeking || Math.abs(video.currentTime - time) > 1e-6 || video.readyState < 2) {
              const ready = once(video, 'seeked');
              video.currentTime = time;
              await ready;
            }
            const name = F.baseName(file.name) + '_' + String(index + 1).padStart(4, '0');
            return pixels(video, width, height, name);
          });
          queue = job.catch(() => {});
          return job;
        }
      };
    } catch (error) {
      dispose();
      throw error;
    }
  };

  const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
    let x = i;
    for (let j = 0; j < 8; j++) x = (x >>> 1) ^ ((x & 1) ? 0xedb88320 : 0);
    return x;
  });
  function checksum(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 255];
    return (~crc) >>> 0;
  }

  function chunk(type, bytes) {
    const result = new Uint8Array(bytes.length + 12);
    const view = new DataView(result.buffer);
    view.setUint32(0, bytes.length);
    result.set(new TextEncoder().encode(type), 4);
    result.set(bytes, 8);
    view.setUint32(8 + bytes.length, checksum(result.subarray(4, 8 + bytes.length)));
    return result;
  }

  // Encode straight RGBA directly. Canvas premultiplication would round the RGB
  // channels of translucent normals, especially on anti-aliased sprite edges.
  async function png({ width, height, data }) {
    const header = new Uint8Array(13), info = new DataView(header.buffer);
    info.setUint32(0, width);
    info.setUint32(4, height);
    header.set([8, 6], 8);
    const stride = width * 4;
    const scan = new Uint8Array(height * (stride + 1));
    for (let y = 0; y < height; y++) {
      scan.set(data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
    }
    const compressed = new Blob([scan]).stream().pipeThrough(new CompressionStream('deflate'));
    const bytes = new Uint8Array(await new Response(compressed).arrayBuffer());
    return new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', header), chunk('IDAT', bytes), chunk('IEND', new Uint8Array())], { type: 'image/png' });
  }

  F.encode = async (frame, type = 'image/png') => {
    if (type === 'image/png' && typeof CompressionStream !== 'undefined') return png(frame);
    const canvas = document.createElement('canvas');
    canvas.width = frame.width;
    canvas.height = frame.height;
    const ctx = canvas.getContext('2d');
    ctx.putImageData(new ImageData(frame.data, frame.width, frame.height), 0, 0);
    if (type === 'image/jpeg') {
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    const result = await new Promise(resolve => canvas.toBlob(resolve, type, .97));
    if (!result || result.type !== type) throw Error('当前浏览器不支持该导出格式');
    return result;
  };

  // PNG, JPEG and WebP are already compressed. Store UTF-8 entries without
  // recompressing them, using Blob parts so large batches can be paged to disk.
  F.archive = () => {
    const files = [], directory = [], names = new Set();
    let offset = 0, directorySize = 0;
    return {
      async add(name, blob) {
        if (directory.length >= 65535 || offset + directorySize + blob.size > 0xffffffff) {
          throw Error('压缩包过大，请分批导出');
        }
        const suffix = name.lastIndexOf('.');
        const original = name;
        let number = 1;
        while (names.has(name.toLowerCase())) {
          name = original.slice(0, suffix) + '_' + (++number) + original.slice(suffix);
        }
        names.add(name.toLowerCase());
        const filename = new TextEncoder().encode(name);
        const header = new Uint8Array(30 + filename.length);
        const local = new DataView(header.buffer);
        local.setUint32(0, 0x04034b50, true);
        local.setUint16(4, 20, true);
        local.setUint16(6, 0x800, true);
        local.setUint16(12, 33, true);
        local.setUint32(14, checksum(new Uint8Array(await blob.arrayBuffer())), true);
        local.setUint32(18, blob.size, true);
        local.setUint32(22, blob.size, true);
        local.setUint16(26, filename.length, true);
        header.set(filename, 30);
        const record = new Uint8Array(46 + filename.length);
        const central = new DataView(record.buffer);
        central.setUint32(0, 0x02014b50, true);
        central.setUint16(4, 20, true);
        record.set(header.subarray(4, 30), 6);
        central.setUint32(42, offset, true);
        record.set(filename, 46);
        files.push(header, blob);
        directory.push(record);
        offset += header.length + blob.size;
        directorySize += record.length;
      },
      finish() {
        if (offset + directorySize > 0xffffffff) throw Error('压缩包过大，请分批导出');
        const end = new DataView(new ArrayBuffer(22));
        end.setUint32(0, 0x06054b50, true);
        end.setUint16(8, directory.length, true);
        end.setUint16(10, directory.length, true);
        end.setUint32(12, directorySize, true);
        end.setUint32(16, offset, true);
        return new Blob([...files, ...directory, end.buffer], { type: 'application/zip' });
      }
    };
  };

  // Read only the uncompressed JSON entries created by the library exporter.
  // File paths from the archive are never used for filesystem writes.
  F.libraryFiles = async file => {
    const files = [];
    const decoder = new TextDecoder('utf-8',{fatal:true});
    const invalid = () => Error('请导入本工具的资源库 ZIP，其他压缩包请解压后选择文件夹');
    let offset=0;
    while (offset+4<=file.size) {
      const header=new DataView(await file.slice(offset,offset+30).arrayBuffer());
      const magic=header.getUint32(0,true);
      if (magic===0x02014b50 && files.length) return files;
      if (magic!==0x04034b50 || header.byteLength<30 || header.getUint16(6,true)!==0x800 ||
          header.getUint16(8,true)!==0 || files.length>=4096) throw invalid();
      const size=header.getUint32(18,true), chars=header.getUint16(26,true);
      if (size!==header.getUint32(22,true) || size>128*1024*1024) throw invalid();
      const path=decoder.decode(await file.slice(offset+30,offset+30+chars).arrayBuffer());
      if (!/^(?:shortcuts\.json|(?:Workflows|Materials)\/[^/\\]+\.json)$/i.test(path)) throw invalid();
      offset += 30+chars+header.getUint16(28,true);
      const blob=file.slice(offset,offset+size);
      if (blob.size!==size || checksum(new Uint8Array(await blob.arrayBuffer()))!==header.getUint32(14,true)) {
        throw Error('资源库文件损坏 · '+path);
      }
      files.push(new File([blob],path.split('/').at(-1),{type:'application/json'}));
      offset+=size;
    }
    throw invalid();
  };

  F.download = (blob, filename) => {
    const a = document.createElement('a');
    a.download = filename;
    a.href = URL.createObjectURL(blob);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };

  F.exportStreams = async (outputs, project, progress) => {
    const total = outputs.reduce((n, o) => n + o.stream.count, 0);
    if (total > 65535) throw Error('序列过长，请分批导出');
    for (const { stream } of outputs) if (stream.problem) throw Error(stream.problem);
    if (!total) throw Error('请先连接图像输出节点');
    const zip = total > 1 ? F.archive() : null;
    let done = 0, archiveName = F.safeName(project);
    for (const { stream, format } of outputs) {
      const ext = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' }[format];
      for (let i = 0; i < stream.count; i++) {
        progress?.(++done, total);
        const frame = await stream.read(i);
        const blob = await F.encode(frame, format);
        const prefix = stream.count > 1 && !frame.numbered
          ? String(i + 1).padStart(Math.max(3, String(stream.count).length), '0') + '_' : '';
        const file = prefix + F.safeName(frame.name) + ext;
        if (!zip) return { blob, filename: file };
        if (outputs.length === 1 && !i) {
          archiveName = F.safeName(frame.name) + (frame.name.endsWith('_normal') ? 's' : '_frames');
        }
        await zip.add(file, blob);
        if (done % 5 === 0) await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
    return { blob: zip.finish(), filename: archiveName + '.zip' };
  };
})();
