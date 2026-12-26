(() => {
  'use strict';
  const F = globalThis.Flow;
  F.checkSize = (w, h) => {
    if (!(w >= 1 && h >= 1)) throw Error('图像尺寸无效');
    if (w > 16384 || h > 16384 || w * h > 16777216) throw Error('图像过大，请先裁剪或缩小尺寸');
  };
  function blank(width, height) {
    F.checkSize(width, height);
    return { width, height, data: new Uint8ClampedArray(width * height * 4) };
  }

  function paste(source, target, sx, sy, dx, dy, w, h) {
    for (let y = 0; y < h; y++) {
      const start = ((y + sy) * source.width + sx) * 4;
      target.data.set(source.data.subarray(start, start + w * 4), ((y + dy) * target.width + dx) * 4);
    }
  }
  const rgba32 = frame => new Uint32Array(frame.data.buffer, frame.data.byteOffset, frame.width * frame.height);

  function resize(input, p) {
    const { width: w, height: h } = p;
    F.checkSize(w, h);
    if (input.width === w && input.height === h) return input;
    if (p.sampling === 'smooth') {
      const src = new OffscreenCanvas(input.width, input.height);
      src.getContext('2d').putImageData(new ImageData(input.data, input.width, input.height), 0, 0);
      const ctx = new OffscreenCanvas(w, h).getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src, 0, 0, w, h);
      return { width: w, height: h, data: ctx.getImageData(0, 0, w, h).data };
    }
    const output = blank(w, h), src = rgba32(input), dst = rgba32(output);
    const columns = Int32Array.from({ length: w }, (_, x) => Math.floor((x + .5) * input.width / w));
    for (let y = 0; y < h; y++) {
      const start = Math.floor((y + .5) * input.height / h) * input.width;
      for (let x = 0; x < w; x++) dst[y * w + x] = src[start + columns[x]];
    }
    return output;
  }

  function rotate(input, p) {
    const { width: w, height: h } = input;
    const output = +p.rotate % 180 ? blank(h, w) : blank(w, h);
    const src = rgba32(input), dst = rgba32(output);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const sx = p.flipH ? w - 1 - x : x, sy = p.flipV ? h - 1 - y : y;
        const i = p.rotate === '90' ? sx * h + h - 1 - sy
          : p.rotate === '180' ? (h - 1 - sy) * w + w - 1 - sx
          : p.rotate === '270' ? (w - 1 - sx) * h + sy : sy * w + sx;
        dst[i] = src[y * w + x];
      }
    }
    return output;
  }

  function color(type, input, p) {
    const { width, height } = input, src = input.data;
    const output = blank(width, height), dst = output.data;
    const gain = 1 + p.contrast / 100, sat = 1 + p.saturation / 100;
    const bias = 128 * (1 - gain) + p.brightness * 2.55;
    for (let i = 0; i < src.length; i += 4) {
      const gray = .299 * src[i] + .587 * src[i + 1] + .114 * src[i + 2];
      if (type === 'color-adjust') {
        for (let c = i; c < i + 3; c++) dst[c] = (gray + (src[c] - gray) * sat) * gain + bias;
      } else {
        dst[i] = dst[i + 1] = dst[i + 2] = type === 'threshold' ? (gray >= p.value ? 255 : 0) : gray;
      }
      dst[i + 3] = src[i + 3];
    }
    return output;
  }

  // A is the adjustable foreground. Blend in straight sRGB and composite alpha.
  function blend(a, b, p) {
    const output = blank(Math.max(a.width, b.width), Math.max(a.height, b.height));
    const mix = {
      normal: x => x, multiply: (x, y) => x * y, screen: (x, y) => x + y - x * y,
      overlay: (x, y) => y < .5 ? 2 * x * y : 1 - 2 * (1 - x) * (1 - y),
      darken: Math.min, lighten: Math.max
    }[p.mode];
    for (let y = 0; y < output.height; y++) {
      for (let x = 0; x < output.width; x++) {
        const i = 4 * (y * a.width + x), j = 4 * (y * b.width + x), k = 4 * (y * output.width + x);
        const aa = x < a.width && y < a.height ? a.data[i + 3] / 255 * p.opacity / 100 : 0;
        const ab = x < b.width && y < b.height ? b.data[j + 3] / 255 : 0;
        const alpha = aa + ab * (1 - aa);
        if (!alpha) continue;
        for (let c = 0; c < 3; c++) {
          const top = aa ? a.data[i + c] / 255 : 0, base = ab ? b.data[j + c] / 255 : 0;
          const value = (1 - ab) * aa * top + (1 - aa) * ab * base + aa * ab * mix(top, base);
          output.data[k + c] = 255 * value / alpha;
        }
        output.data[k + 3] = alpha * 255;
      }
    }
    return output;
  }

  function gridCell(index, rows, cols, direction) {
    const col = index % cols, row = Math.floor(index / cols);
    return [direction.startsWith('rl') ? cols - 1 - col : col, direction.endsWith('bt') ? rows - 1 - row : row];
  }

  F.merge = async (stream, p) => {
    const first = await stream.read(0);
    const { width: w, height: h } = first;
    const cols = Math.ceil(stream.count / p.rows);
    const output = blank(w * cols, h * p.rows);
    for (let i = 0; i < stream.count; i++) {
      const frame = await stream.read(i);
      if (frame.width !== w || frame.height !== h) throw Error('合并图集需要等尺寸图片');
      const [x, y] = gridCell(i, p.rows, cols, p.direction);
      paste(frame, output, 0, 0, x * w, y * h, w, h);
    }
    output.name = first.name + '_atlas';
    return output;
  };

  function split(input, p, index) {
    const w = input.width / p.cols, h = input.height / p.rows;
    if (!Number.isInteger(w) || !Number.isInteger(h)) throw Error('图集尺寸不能被行列数整除');
    const [x, y] = gridCell(index % (p.rows * p.cols), p.rows, p.cols, p.direction);
    const output = blank(w, h);
    paste(input, output, x * w, y * h, 0, 0, w, h);
    return output;
  }

  function pixelate(input, p) {
    const w = p.gridMode === 'manual' ? p.gridWManual : p.gridMode === 'power2' ? +p.gridW : null;
    const h = p.gridMode === 'manual' ? p.gridHManual : p.gridMode === 'power2' ? +p.gridH : null;
    const result = globalThis.RoxamiBlueprint.processPerfectPixel(input, w, h, p.refine / 100,
      p.method, p.denoise, p.denoiseThreshold);
    if (!result) throw Error('未检测到像素网格，请手动设置尺寸');
    return result;
  }

  F.process = (type, p, inputs, index) => {
    const [a, b] = inputs;
    switch (type) {
      case 'pixel-normal': return F.generateNormal(a, p);
      case 'lighting': return F.illuminate(a, b, p);
      case 'perfect-pixel': return pixelate(a, p);
      case 'resize': return resize(a, p);
      case 'flip-rotate': return rotate(a, p);
      case 'crop': {
        if (p.x >= a.width || p.y >= a.height) throw Error('裁剪起点超出图像');
        const out = blank(Math.min(p.w, a.width - p.x), Math.min(p.h, a.height - p.y));
        paste(a, out, p.x, p.y, 0, 0, out.width, out.height);
        return out;
      }
      case 'grayscale':
      case 'threshold':
      case 'color-adjust': return color(type, a, p);
      case 'blend': return blend(a, b, p);
      case 'sprite-split': return split(a, p, index);
      default: throw Error('无法处理此节点');
    }
  };
})();
