// Browser/worker CPU material evaluator. Values stay floating point between
// expressions and are converted to an image only for viewing or an image node.
(() => {
  'use strict';
  const F = globalThis.Flow = globalThis.Flow || {};
  const TAU = Math.PI * 2;
  const sat = x => Math.min(1, Math.max(0, x));
  const mix = (a, b, t) => a + (b - a) * t;
  const mod = (x, n) => x - n * Math.floor(x / n);
  const frac = x => x - Math.floor(x);
  const smooth = (a, b, x) => {
    if (a === b) return x < a ? 0 : 1;
    const s = sat((x - a) / (b - a));
    return s * s * (3 - 2 * s);
  };
  const hex = text => [1, 3, 5].map(i => parseInt(text.slice(i, i + 2), 16) / 255);

  function uniform(...values) {
    return { lanes: values.length, uniform: true, data: new Float32Array(values) };
  }
  function field(width, height, lanes, constant = false) {
    return { width, height, lanes, uniform: constant, data: new Float32Array(lanes * (constant ? 1 : width * height)) };
  }
  function floating(frame) {
    if (!frame || frame.lanes) return frame;
    const out = field(frame.width, frame.height, 4);
    for (let i = 0; i < frame.data.length; i++) out.data[i] = frame.data[i] / 255;
    return out;
  }
  function at(v, i, c = 0) {
    return v.data[(v.uniform ? 0 : i * v.lanes) + (v.lanes === 1 ? 0 : c)];
  }
  function mask(v, i) {
    if (v.lanes === 1) return at(v, i);
    if (v.lanes === 2) throw Error('遮罩需要标量或颜色');
    return .2126 * at(v, i) + .7152 * at(v, i, 1) + .0722 * at(v, i, 2);
  }
  function colorInput(color) {
    if (color.lanes === 2) throw Error('请连接图像或颜色');
    return color;
  }
  const alpha = (v, i) => v.lanes === 4 ? at(v, i, 3) : 1;

  F.materialFrame = (value, width, height, inspectUV = false) => {
    const data = new Uint8ClampedArray(width * height * 4);
    const { lanes } = value;
    for (let i = 0, j = 0; j < data.length; i++, j += 4) {
      if (lanes === 2 && inspectUV) {
        const u = frac(at(value, i)), v = frac(at(value, i, 1));
        const grid = (Math.floor(u * 8) + Math.floor(v * 8)) % 2;
        data[j] = 20 + u * 208 + grid * 22;
        data[j+1] = 24 + v * 205 + grid * 22;
        data[j+2] = 70 + 32 * grid;
      } else {
        data[j] = at(value, i) * 255;
        data[j+1] = at(value, i, 1) * 255;
        data[j+2] = lanes === 2 ? 0 : at(value, i, 2) * 255;
      }
      data[j+3] = alpha(value, i) * 255;
    }
    return { width, height, data, values: value.uniform ? Array.from(value.data) : null };
  };

  // Periodic value noise so translating by one tile reproduces the same texels.
  function hash(x, y, seed) {
    let h = Math.imul(x, 1597334677) ^ Math.imul(y, 3812015801) ^ Math.imul(seed, 2798796415);
    h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
    h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function noise(x, y, scale, seed) {
    const u = frac(x) * scale, v = frac(y) * scale;
    const a = Math.floor(u), b = Math.floor(v);
    const c = (a + 1) % scale, d = (b + 1) % scale;
    const tx = smooth(0, 1, u-a), ty = smooth(0, 1, v-b);
    return mix(mix(hash(a,b,seed), hash(c,b,seed), tx), mix(hash(a,d,seed), hash(c,d,seed), tx), ty);
  }
  function fractal(u, v, p) {
    let weight = 1, sum = 0, total = 0, scale = p.scale;
    for (let k = 0; k < p.octaves; k++) {
      let n = noise(u, v, scale, p.seed + k * 17);
      if (p.mode === 'ridge') n = (1 - Math.abs(2 * n - 1)) ** 2;
      if (p.mode === 'turbulence') n = Math.abs(2 * n - 1);
      sum += n * weight;
      total += weight;
      weight *= p.roughness;
      scale *= 2;
    }
    return sum / total;
  }
  function voronoi(u, v, p) {
    const x = frac(u) * p.scale, y = frac(v) * p.scale;
    const tx = Math.floor(x), ty = Math.floor(y);
    let nearest = Infinity, second = Infinity, cell = 0;
    for (let iy = ty - 1; iy <= ty + 1; iy++) {
      for (let ix = tx - 1; ix <= tx + 1; ix++) {
        const a = mod(ix, p.scale), b = mod(iy, p.scale);
        const dx = ix + .5 + p.jitter * (hash(a,b,p.seed)-.5) - x;
        const dy = iy + .5 + p.jitter * (hash(a,b,p.seed+21)-.5) - y;
        const dist = dx*dx + dy*dy;
        if (dist < nearest) {
          second = nearest;
          nearest = dist;
          cell = hash(a,b,p.seed+52);
        } else second = Math.min(second, dist);
      }
    }
    if (p.mode === 'cell') return cell;
    if (p.mode === 'edge') return 1 - smooth(.005, .12, Math.sqrt(second) - Math.sqrt(nearest));
    return Math.sqrt(nearest);
  }

  function coordinateTexel(v, size, wrap) {
    if (v >= 0 && v < size) return v;
    if (wrap === 'border') return -1;
    if (wrap === 'clamp') return Math.max(0, Math.min(size - 1, v));
    if (wrap === 'mirror') {
      const x = mod(v, size * 2);
      return x >= size ? 2 * size - x - 1 : x;
    }
    return mod(v, size);
  }

  function sample(texture, uv, p, w, h) {
    const { width: tw, height: th, data } = texture;
    const n = texture.lanes || 4;
    const scale = texture.lanes ? 1 : 1/255;
    const out = field(w, h, 4);
    const dst = out.data;
    const point = p.filter === 'point';
    for (let y = 0, i = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i++) {
        const sx = (uv ? at(uv,i) : (x+.5)/w) * tw - (point ? 0 : .5);
        const sy = (uv ? at(uv,i,1) : (y+.5)/h) * th - (point ? 0 : .5);
        const x0 = Math.floor(sx), y0 = Math.floor(sy);
        const fx = sx-x0, fy = sy-y0;
        let r = 0, g = 0, b = 0, a = 0;
        // Weigh by alpha for interpolation so transparent black cannot darken the edges.
        for (let k = 0; k < (point ? 1 : 4); k++) {
          const ax = k & 1, ay = k >> 1;
          const tx = coordinateTexel(x0+ax, tw, p.wrap);
          const ty = coordinateTexel(y0+ay, th, p.wrap);
          if (tx < 0 || ty < 0) continue;
          const offset = texture.uniform ? 0 : (ty * tw + tx) * n;
          const weight = point ? 1 : (ax ? fx : 1-fx) * (ay ? fy : 1-fy);
          const coverage = weight * (n === 4 ? data[offset+3] * scale : 1);
          r += data[offset] * coverage;
          g += data[offset + (n > 1 ? 1 : 0)] * coverage;
          b += (n === 2 ? 0 : data[offset + (n > 1 ? 2 : 0)]) * coverage;
          a += coverage;
        }
        if (a > 0) {
          dst[i*4] = r * scale / a;
          dst[i*4+1] = g * scale / a;
          dst[i*4+2] = b * scale / a;
          dst[i*4+3] = a;
        }
      }
    }
    return out;
  }

  function coordinates(type, p, [uv,b,c,d], w, h, seconds) {
    const pattern = ['linear-gradient','radial-gradient','sphere-mask','noise','voronoi'].includes(type);
    const out = field(w,h,pattern ? 1 : 2);
    const dst = out.data;
    const angle = p.angle * TAU / 360;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const length = Math.min(p.length || p.cols*p.rows, p.cols*p.rows);
    for (let y = 0, i = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i++) {
        const u = uv ? at(uv,i) : (x+.5)/w;
        const v = uv ? at(uv,i,1) : (y+.5)/h;
        let s = u, t = v;
        switch (type) {
          case 'uv':
            s = u * p.tileU + p.offsetU;
            t = v * p.tileV + p.offsetV;
            break;
          case 'panner': {
            const clock = b ? at(b,i) : seconds;
            s += clock * (c ? at(c,i) : p.speedU);
            t += clock * (c ? at(c,i,1) : p.speedV);
            if (p.fractional) { s = frac(s); t = frac(t); }
            break;
          }
          case 'custom-rotator':
          case 'rotator':
          case 'twirl': {
            const cx = c ? at(c,i) : p.cx, cy = c ? at(c,i,1) : p.cy;
            const dx = u-cx, dy = v-cy;
            let a;
            if (type === 'rotator') a = angle + (b ? at(b,i) : seconds) * (d ? mask(d,i) : p.speed) * TAU / 360;
            if (type === 'custom-rotator') a = (b ? mask(b,i) : p.turns) * TAU;
            if (type === 'twirl') a = (b ? mask(b,i) : p.strength) * TAU * (1 - smooth(0,p.radius,Math.hypot(dx,dy)));
            const co = Math.cos(a), si = Math.sin(a);
            s = cx + dx * co - dy * si;
            t = cy + dx * si + dy * co;
            break;
          }
          case 'polar':
            s = (Math.atan2(v-p.cy, u-p.cx) / TAU + .5) * p.angular;
            t = Math.hypot(u-p.cx, v-p.cy) * 2 * p.radial;
            break;
          case 'distort': {
            const strength = c ? mask(c,i) : p.strength;
            const centered = p.encoding === 'centered';
            s += strength * (centered ? at(b,i)*2 - 1 : at(b,i));
            t += strength * (centered ? at(b,i,1)*2 - 1 : at(b,i,1));
            break;
          }
          case 'flipbook': {
            const index = Math.floor((b ? at(b,i) : seconds) * p.rate + 1e-6);
            const frame = mod(p.first + (p.loop ? mod(index,length) : Math.min(length-1,Math.max(0,index))),p.rows*p.cols);
            s = (frame % p.cols + frac(u)) / p.cols;
            t = (Math.floor(frame / p.cols) + frac(v)) / p.rows;
            break;
          }
          case 'linear-gradient':
            dst[i] = ((u-.5) * cos + (v-.5) * sin) * p.scale + .5 + p.offset;
            continue;
          case 'radial-gradient': {
            const r = Math.max(.000001, b ? mask(b,i) : p.radius);
            const v0 = sat(1 - Math.hypot(u-p.cx,v-p.cy) / r) ** p.density;
            dst[i] = p.invert ? 1-v0 : v0;
            continue;
          }
          case 'sphere-mask': {
            const r = Math.max(0,c ? mask(c,i) : p.radius);
            const hardness = sat(d ? mask(d,i) : p.hardness);
            const distance = Math.hypot(u-(b ? at(b,i) : p.cx),v-(b ? at(b,i,1) : p.cy));
            dst[i] = 1 - smooth(r*hardness,r,distance);
            continue;
          }
          case 'noise': dst[i] = fractal(u,v,p); continue;
          case 'voronoi': dst[i] = voronoi(u,v,p); continue;
        }
        dst[2*i] = s;
        dst[2*i+1] = t;
      }
    }
    return out;
  }

  function math(type, p, [a,b,c], w, h) {
    if (!a) a = uniform(p.a);
    const binary = ['add','subtract','multiply','divide','power','min','max','lerp','dot'].includes(type);
    if (binary && !b) b = uniform(p.b);
    if (type === 'lerp' && !c) c = uniform(p.alpha);
    const count = [a,b,c].filter(Boolean).every(x => x.uniform) ? 1 : w*h;
    const unary = type === 'length' || type === 'normalize';
    const channels = {r:0,g:1,b:2,a:3};
    const max = Math.max(a.lanes, binary ? b.lanes : 1, type === 'lerp' ? c.lanes : 1);
    if (binary && [a,b,type === 'lerp' && c].some(v => v && v.lanes !== 1 && v.lanes !== max)) {
      throw Error('向量通道数不一致，请先用通道遮罩拆分');
    }
    let lanes = max, order;
    if (type === 'length' || type === 'dot') lanes = 1;
    if (type === 'append') {
      lanes = a.lanes + b.lanes;
      if (lanes > 4) throw Error('拼接不能超过 4 个通道');
    }
    if (type === 'component-mask') {
      order = p.channels === 'luma' ? [] : Array.from(p.channels, k => channels[k]);
      lanes = order.length || 1;
      if (a.lanes > 1 && order.some(k => k >= a.lanes)) throw Error('输入中没有所选通道');
    }
    const output = field(w,h,lanes,count === 1);
    const dst = output.data;
    for (let i = 0; i < count; i++) {
      if (type === 'component-mask') {
        if (order.length) for (let j = 0; j < lanes; j++) dst[i*lanes+j] = at(a,i,order[j]);
        else dst[i] = mask(a,i);
        continue;
      }
      if (type === 'append') {
        for (let j = 0; j < a.lanes; j++) dst[i*lanes+j] = at(a,i,j);
        for (let j = 0; j < b.lanes; j++) dst[i*lanes+a.lanes+j] = at(b,i,j);
        continue;
      }
      if (unary || type === 'dot') {
        let sum = 0;
        for (let j = 0; j < max; j++) sum += at(a,i,j) * at(unary ? a : b,i,j);
        if (type === 'dot') dst[i] = sum;
        else if (type === 'length') dst[i] = Math.sqrt(sum);
        else if (sum > 0) {
          const inv = 1/Math.sqrt(sum);
          for (let j = 0; j < lanes; j++) dst[i*lanes+j] = at(a,i,j)*inv;
        }
        continue;
      }
      for (let j = 0; j < lanes; j++) {
        const x = at(a,i,j), y = binary ? at(b,i,j) : 0;
        let value;
        switch (type) {
          case 'add': value = x + y; break;
          case 'subtract': value = x - y; break;
          case 'multiply': value = x * y; break;
          case 'divide': value = x / (Math.abs(y) < 1e-6 ? (y < 0 ? -1e-6 : 1e-6) : y); break;
          case 'power': value = Math.max(0,x) ** y; break;
          case 'min': value = Math.min(x,y); break;
          case 'max': value = Math.max(x,y); break;
          case 'lerp': value = mix(x,y,at(c,i,j)); break;
          case 'one-minus': value = 1-x; break;
          case 'frac': value = frac(x); break;
          case 'abs': value = Math.abs(x); break;
          case 'floor': value = Math.floor(x); break;
          case 'ceil': value = Math.ceil(x); break;
          case 'saturate': value = sat(x); break;
          case 'sine':
          case 'cosine': {
            const angle = TAU * (x / p.period + p.phase);
            value = type === 'sine' ? Math.sin(angle) : Math.cos(angle);
            if (p.range === 'positive') value = .5 * (value + 1);
            break;
          }
          case 'step': value = x >= (b ? mask(b,i) : p.edge) ? 1 : 0; break;
          case 'clamp': value = Math.min(c ? mask(c,i) : p.max, Math.max(b ? mask(b,i) : p.min,x)); break;
          case 'smoothstep': value = smooth(b ? mask(b,i) : p.min,c ? mask(c,i) : p.max,x); break;
          default: throw Error('未实现的材质计算');
        }
        dst[i*lanes+j] = Number.isNaN(value) ? 0 : Math.min(1e18, Math.max(-1e18, value));
      }
    }
    return output;
  }

  function effects(type, p, [a,b,c,tint], w, h, seconds) {
    if (type !== 'gradient-map') colorInput(a);
    if (tint) colorInput(tint);
    const out = field(w,h,type === 'fresnel' ? 1 : 4);
    const dst = out.data;
    const color = p.color && hex(p.color);
    const low = p.low && hex(p.low), mid = p.mid && hex(p.mid), high = p.high && hex(p.high);
    const sin = Math.sin(p.angle * TAU/360), cos = Math.cos(p.angle * TAU/360);
    const rayLength = Math.hypot(p.viewX,p.viewY,1);
    for (let i = 0; i < w*h; i++) {
      const j = i*4;
      if (type === 'gradient-map') {
        const m = sat((mask(a,i)-.5) * p.contrast + .5);
        const blend = m < p.pivot ? smooth(0,p.pivot,m) : smooth(p.pivot,1,m);
        for (let k = 0; k < 3; k++) {
          dst[j+k] = m < p.pivot ? mix(low[k],mid[k],blend) : mix(mid[k],high[k],blend);
        }
        dst[j+3] = p.alpha === 'luma' ? m : 1;
        continue;
      }
      const opacity = alpha(a,i);
      if (type === 'fresnel') {
        if (a.lanes < 3) throw Error('请连接 RGB 法线贴图');
        const x = at(a,i)*2-1, y = at(a,i,1)*2-1, z = at(a,i,2)*2-1;
        const dot = sat((x*p.viewX+y*p.viewY+z)/(rayLength * (Math.hypot(x,y,z)||1)));
        dst[i] = (p.base + (1-p.base) * (1-dot) ** p.power) * opacity;
        continue;
      }
      for (let k = 0; k < 3; k++) dst[j+k] = at(a,i,k);
      dst[j+3] = opacity;
      if (type === 'opacity') {
        const value = sat(p.invert ? 1-mask(b,i) : mask(b,i));
        dst[j+3] = p.mode === 'clip' ? (value >= p.threshold ? opacity : 0)
          : p.mode === 'replace' ? value : value * opacity;
      } else if (type === 'dissolve') {
        const progress = sat(c ? mask(c,i) : p.progress);
        if (progress <= 0) continue;
        const width = p.edge, feather = p.soft;
        const distance = sat(mask(b,i)) - progress*(1+width+2*feather) + width+feather;
        dst[j+3] = progress >= 1 ? 0 : opacity*smooth(-feather,feather,distance);
        const glow = width ? 1-smooth(0,width,distance) : 0;
        for (let k = 0; k < 3; k++) dst[j+k] = mix(dst[j+k],(tint ? at(tint,i,k) : color[k])*p.intensity,glow);
      } else {
        const intensity = c ? mask(c,i) : p.intensity;
        let amount;
        if (type === 'sweep') {
          const x = (i%w+.5)/w - .5, y = (Math.floor(i/w)+.5)/h - .5;
          const axis = (x*cos + y*sin) / (Math.abs(cos)+Math.abs(sin)) + .5;
          const center = frac((b ? at(b,i) : seconds)*p.speed+p.phase)*(1+4*p.width)-2*p.width;
          const dist = Math.abs(axis-center)/p.width;
          amount = intensity * (.78*Math.exp(-3*dist*dist) + .22*Math.exp(-dist*dist));
        } else {
          amount = intensity * (b ? mask(b,i) : p.mask);
          if (!p.keepAlpha) dst[j+3] = Math.max(opacity,sat(amount));
        }
        for (let k = 0; k < 3; k++) dst[j+k] += (tint ? at(tint,i,k) : color[k])*amount;
      }
    }
    return out;
  }

  const coordinateNodes = new Set(['uv','panner','rotator','custom-rotator','polar','twirl','distort',
    'flipbook','noise','voronoi','linear-gradient','radial-gradient','sphere-mask']);
  const effectNodes = new Set(['fresnel','opacity','dissolve','sweep','emissive','gradient-map']);

  F.shade = (type, p, frames, { width:w, height:h, seconds, duration }) => {
    if (type === 'time') {
      const period = p.period || duration;
      const t = seconds * p.speed + p.offset;
      return uniform(p.mode === 'phase' ? mod(t,period) / period : p.period ? mod(t,period) : t);
    }
    if (type === 'constant') return uniform(p.value);
    if (type === 'slider') return uniform(Math.min(Math.max(p.min,p.max),Math.max(Math.min(p.min,p.max),p.value)));
    if (type === 'switch') return uniform(p.value ? 1 : 0);
    if (type === 'vector') return uniform(...[p.x,p.y,p.z,p.w].slice(0, Number(p.lanes)));
    if (type === 'vector2') return uniform(p.x,p.y);
    if (type === 'color') return uniform(...hex(p.color),p.alpha);
    if (type === 'texture-sample') return sample(frames[0],frames[1],p,w,h);
    const values = frames.map(floating);
    if (coordinateNodes.has(type)) return coordinates(type,p,values,w,h,seconds);
    if (effectNodes.has(type)) return effects(type,p,values,w,h,seconds);
    return math(type,p,values,w,h);
  };
})();
