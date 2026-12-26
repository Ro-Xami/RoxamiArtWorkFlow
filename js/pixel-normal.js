// pixel-normal: distance bevel + independent luminance Sobel + tangent-space RGB.
(() => {
  'use strict';
  const F = globalThis.Flow = globalThis.Flow || {};

  function sobel(field, x, y, w, h, pair) {
    const i = y * w + x;
    const tl = x && y ? field[i - w - 1] : 0;
    const tr = x < w - 1 && y ? field[i - w + 1] : 0;
    const bl = x && y < h - 1 ? field[i + w - 1] : 0;
    const br = x < w - 1 && y < h - 1 ? field[i + w + 1] : 0;
    const left = x ? field[i - 1] : 0, right = x < w - 1 ? field[i + 1] : 0;
    const top = y ? field[i - w] : 0, bottom = y < h - 1 ? field[i + w] : 0;
    pair[0] = tl + 2 * left + bl - (tr + 2 * right + br);
    pair[1] = bl + 2 * bottom + br - (tl + 2 * top + tr);
  }

  function bevelSlopes(pixels, w, h, width, outline, horizontal) {
    const size = w * h;
    const height = new Float32Array(size);
    const edge = new Uint8Array(size);
    const slopes = new Float32Array(size * 2);
    // The border outside the canvas counts as transparent, including on opaque inputs.
    for (let y = 0; y < h; y++) {
      let last = -1;
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (pixels[4 * i + 3] < 128) last = x;
        horizontal[i] = x - last;
      }
      last = w;
      for (let x = w - 1; x >= 0; x--) {
        const i = y * w + x;
        if (pixels[4 * i + 3] < 128) last = x;
        horizontal[i] = Math.min(horizontal[i], last - x) ** 2;
      }
    }
    const limit = (width + 1) ** 2;
    for (let y = 0; y < h; y++) {
      const border = Math.min(limit, (y + 1) ** 2, (h - y) ** 2);
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!horizontal[i]) continue;
        let distance = Math.min(border, horizontal[i]);
        for (let offset = 1; offset * offset < distance; offset++) {
          const vertical = offset * offset;
          if (y >= offset) distance = Math.min(distance, vertical + horizontal[i - offset * w]);
          if (y + offset < h) distance = Math.min(distance, vertical + horizontal[i + offset * w]);
        }
        edge[i] = distance <= width * width;
        const bevel = edge[i] ? Math.fround(1 - Math.sqrt(distance) / (width + 1)) : 0;
        height[i] = outline * (1 - bevel);
      }
    }
    const pair = [0, 0];
    for (let i = 0; i < size; i++) {
      if (!edge[i]) continue;
      sobel(height, i % w, Math.floor(i / w), w, h, pair);
      slopes[2 * i] = pair[0];
      slopes[2 * i + 1] = pair[1];
    }
    return { height, edge, slopes };
  }

  // The original 2D Gaussian is separable. Keep just the rows touched by the
  // vertical pass and convolve the mask too, so transparent neighbors add no weight.
  function smoother(w, h, radius, { height, slopes }) {
    const weights = Array.from({ length: radius + 1 }, (_, d) => Math.exp(-2 * d * d / (radius * radius)));
    const rows = Array.from({ length: 2 * radius + 1 }, () => new Float64Array(w * 3));
    let filled = -1;
    function prepare(y) {
      const line = rows[y % rows.length];
      for (let x = 0; x < w; x++) {
        let dx = 0, dy = 0, mask = 0;
        const end = Math.min(w - 1, x + radius);
        for (let u = Math.max(0, x - radius); u <= end; u++) {
          const k = y * w + u;
          if (!height[k]) continue;
          const weight = weights[Math.abs(x - u)];
          dx += weight * slopes[2 * k];
          dy += weight * slopes[2 * k + 1];
          mask += weight;
        }
        line[3 * x] = dx;
        line[3 * x + 1] = dy;
        line[3 * x + 2] = mask;
      }
    }
    return (x, y, pair) => {
      const end = Math.min(h - 1, y + radius);
      // Skip untouched rows in the flat interior of large sprites.
      filled = Math.max(filled, y - radius - 1);
      while (filled < end) prepare(++filled);
      let dx = 0, dy = 0, mask = 0;
      for (let v = Math.max(0, y - radius); v <= end; v++) {
        const line = rows[v % rows.length];
        const weight = weights[Math.abs(v - y)];
        dx += weight * line[3 * x];
        dy += weight * line[3 * x + 1];
        mask += weight * line[3 * x + 2];
      }
      pair[0] = dx / mask;
      pair[1] = dy / mask;
    };
  }

  F.generateNormal = ({ data: pixels, width: w, height: h }, params) => {
    const { flip, width } = params;
    const outline = params.outline / 100, softness = params.softness / 100;
    const brightness = params.brightness / 100, strength = params.strength / 100;
    const normals = new Uint8ClampedArray(pixels.length);
    const tone = new Float32Array(w * h);
    const shape = outline && strength ? bevelSlopes(pixels, w, h, width, outline, tone) : null;
    const radius = Math.min(12, Math.max(2, Math.ceil(width * (.5 + softness))));
    const smooth = softness && shape ? smoother(w, h, radius, shape) : null;
    if (brightness) {
      for (let i = 0; i < tone.length; i++) {
        const j = 4 * i;
        const luma = (.2126 * pixels[j] + .7152 * pixels[j + 1] + .0722 * pixels[j + 2]) / 255;
        tone[i] = pixels[j + 3] < 128 ? 0 : brightness * luma;
      }
    }
    const pair = [0, 0];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x, j = 4 * i;
        if (!pixels[j + 3]) continue;
        let dx = shape ? shape.slopes[2 * i] : 0;
        let dy = shape ? shape.slopes[2 * i + 1] : 0;
        if (smooth && shape.edge[i]) {
          smooth(x, y, pair);
          dx += softness * (pair[0] - dx);
          dy += softness * (pair[1] - dy);
          const depth = (shape.height[i] / outline * (width + 1) - 1) / width;
          const taper = 1 - depth * depth * (3 - 2 * depth);
          const attenuation = 1 - softness + softness * taper / (1 + Math.hypot(dx, dy) * strength);
          dx *= attenuation;
          dy *= attenuation;
        }
        if (brightness) {
          sobel(tone, x, y, w, h, pair);
          dx += pair[0];
          dy += pair[1];
        }
        dx *= strength;
        dy *= strength;
        const scale = 127.5 / Math.hypot(dx, dy, 1);
        normals[j] = 127.5 + dx * scale;
        normals[j + 1] = 127.5 + dy * scale;
        if (flip) normals[j + 1] = 255 - normals[j + 1];
        normals[j + 2] = 127.5 + scale;
        normals[j + 3] = pixels[j + 3];
      }
    }
    return { width: w, height: h, data: normals };
  };

  F.illuminate = (normal, source, params) => {
    const { width: w, height: h, data: pixels } = source;
    if (normal.width !== w || normal.height !== h) throw Error('原图和法线尺寸不一致');
    const normals = normal.data;
    const data = new Uint8ClampedArray(pixels.length);
    const rgb = [1, 3, 5].map(i => parseInt(params.color.slice(i, i + 2), 16) / 255);
    const z = Math.max(w, h) * .45;
    for (let i = 0; i < w * h; i++) {
      const j = 4 * i;
      if (!pixels[j + 3]) continue;
      const x = params.lightX * w - i % w - .5;
      const y = Math.floor(i / w) + .5 - params.lightY * h;
      const dot = ((normals[j] - 127.5) * x + (normals[j + 1] - 127.5) * y
        + (normals[j + 2] - 127.5) * z) / 127.5;
      const diffuse = Math.max(0, dot / Math.hypot(x, y, z));
      for (let c = 0; c < 3; c++) data[j + c] = pixels[j + c] * (params.ambient / 100 + diffuse * rgb[c]);
      data[j + 3] = pixels[j + 3];
    }
    return { width: w, height: h, data };
  };
})();
