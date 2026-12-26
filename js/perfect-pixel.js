globalThis.RoxamiBlueprint = globalThis.RoxamiBlueprint || {};
(function(ns) {
    // Adapted from RoxamiStudios Workflow / blueprint-perfect-pixel.js.
    'use strict';
    function imageDataToGray(id) {
        const d = id.data;
        const gray = new Float32Array(id.width * id.height);
        for (let i = 0; i < gray.length; i++) {
            gray[i] = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114;
        }
        return gray;
    }

    function sobelXY(gray, w, h) {
        const kx = [-1, 0, 1, -2, 0, 2, -1, 0, 1];
        const ky = [-1, -2, -1, 0, 0, 0, 1, 2, 1];
        function conv2d(data, w, h, kernel) {
            const out = new Float32Array(w * h);
            for (let y = 1; y < h - 1; y++) {
                for (let x = 1; x < w - 1; x++) {
                    let s = 0;
                    for (let ky = -1; ky <= 1; ky++) {
                        for (let kx = -1; kx <= 1; kx++) {
                            const ki = (ky + 1) * 3 + (kx + 1);
                            s += data[(y + ky) * w + (x + kx)] * kernel[ki];
                        }
                    }
                    out[y * w + x] = s;
                }
            }
            return out;
        }
        const gx = conv2d(gray, w, h, kx);
        const gy = conv2d(gray, w, h, ky);
        return [gx, gy];
    }

    function sumAbsGradX(gx, w, h) {
        const sum = new Float32Array(w);
        for (let x = 0; x < w; x++) {
            let s = 0;
            for (let y = 0; y < h; y++) {
                s += Math.abs(gx[y * w + x]);
            }
            sum[x] = s;
        }
        return sum;
    }

    function sumAbsGradY(gy, w, h) {
        const sum = new Float32Array(h);
        for (let y = 0; y < h; y++) {
            let s = 0;
            for (let x = 0; x < w; x++) {
                s += Math.abs(gy[y * w + x]);
            }
            sum[y] = s;
        }
        return sum;
    }

    function smooth1D(arr, ks) {
        const len = arr.length;
        if (ks < 3) return arr;
        if (ks % 2 === 0) ks++;
        const sigma = ks / 6.0;
        const half = (ks / 2) | 0;
        const kernel = new Float32Array(ks);
        let sum = 0;
        for (let i = 0; i < ks; i++) {
            const x = i - half;
            kernel[i] = Math.exp(-(x * x) / (2 * sigma * sigma));
            sum += kernel[i];
        }
        for (let i = 0; i < ks; i++) kernel[i] /= sum;
        const result = new Float32Array(len);
        for (let i = 0; i < len; i++) {
            let s = 0;
            for (let j = 0; j < ks; j++) {
                let idx = i + j - half;
                if (idx < 0) idx = 0;
                if (idx >= len) idx = len - 1;
                s += arr[idx] * kernel[j];
            }
            result[i] = s;
        }
        return result;
    }

    function findBestGrid(origin, rangeMin, rangeMax, gradMag) {
        const best = Math.round(origin);
        const len = gradMag.length;
        let mx = -Infinity;
        for (let i = 0; i < len; i++) {
            const v = gradMag[i];
            if (v > mx) mx = v;
        }
        if (mx < 1e-6) return best;
        const peaks = [];
        const rMin = Math.max(1, Math.round(origin - rangeMin));
        const rMax = Math.min(len - 2, Math.round(origin + rangeMax));
        for (let i = rMin; i <= rMax; i++) {
            if (gradMag[i] > gradMag[i - 1] && gradMag[i] > gradMag[i + 1]) {
                peaks.push({ val: gradMag[i], idx: i });
            }
        }
        if (peaks.length === 0) return best;
        peaks.sort((a, b) => b.val - a.val);
        return peaks[0].idx;
    }

    function refineGrids(imageData, gridW, gridH, refineIntensity) {
        const gray = imageDataToGray(imageData);
        const w = imageData.width;
        const h = imageData.height;
        const [gx, gy] = sobelXY(gray, w, h);
        const gradXSum = sumAbsGradX(gx, w, h);
        const gradYSum = sumAbsGradY(gy, w, h);
        const cellW = w / gridW;
        const cellH = h / gridH;
        const refineW = cellW * refineIntensity;
        const refineH = cellH * refineIntensity;
        const xCoords = [];
        const yCoords = [];

        let x = findBestGrid(w / 2, cellW, cellW, gradXSum);
        while (x < w + cellW / 2) {
            x = findBestGrid(x, refineW, refineW, gradXSum);
            xCoords.push(Math.round(x));
            x += cellW;
        }
        x = findBestGrid(w / 2, cellW, cellW, gradXSum) - cellW;
        while (x > -cellW / 2) {
            x = findBestGrid(x, refineW, refineW, gradXSum);
            xCoords.push(Math.round(x));
            x -= cellW;
        }

        let y = findBestGrid(h / 2, cellH, cellH, gradYSum);
        while (y < h + cellH / 2) {
            y = findBestGrid(y, refineH, refineH, gradYSum);
            yCoords.push(Math.round(y));
            y += cellH;
        }
        y = findBestGrid(h / 2, cellH, cellH, gradYSum) - cellH;
        while (y > -cellH / 2) {
            y = findBestGrid(y, refineH, refineH, gradYSum);
            yCoords.push(Math.round(y));
            y -= cellH;
        }

        xCoords.sort((a, b) => a - b);
        yCoords.sort((a, b) => a - b);
        return [xCoords, yCoords];
    }

    function createFixedGrid(iw, ih, gridW, gridH, refine, gradXSum, gradYSum) {
        gridW = Math.min(gridW, iw);
        gridH = Math.min(gridH, ih);
        if (gridW < 1) gridW = 1;
        if (gridH < 1) gridH = 1;
        const cellW = iw / gridW;
        const cellH = ih / gridH;
        const refineW = cellW * refine;
        const refineH = cellH * refine;

        const xCoords = [];
        xCoords.push(0);
        for (let i = 1; i < gridW; i++) {
            const ideal = (i * iw) / gridW;
            xCoords.push(Math.round(findBestGrid(ideal, refineW, refineW, gradXSum)));
        }
        xCoords.push(iw);

        const yCoords = [];
        yCoords.push(0);
        for (let i = 1; i < gridH; i++) {
            const ideal = (i * ih) / gridH;
            yCoords.push(Math.round(findBestGrid(ideal, refineH, refineH, gradYSum)));
        }
        yCoords.push(ih);

        xCoords.sort((a, b) => a - b);
        yCoords.sort((a, b) => a - b);

        for (let i = 1; i < xCoords.length; i++) {
            if (xCoords[i] <= xCoords[i - 1]) xCoords[i] = xCoords[i - 1] + 1;
        }
        for (let i = 1; i < yCoords.length; i++) {
            if (yCoords[i] <= yCoords[i - 1]) yCoords[i] = yCoords[i - 1] + 1;
        }

        xCoords[0] = 0;
        xCoords[xCoords.length - 1] = iw;
        yCoords[0] = 0;
        yCoords[yCoords.length - 1] = ih;

        return [xCoords, yCoords];
    }

    function detectPeak(proj, peakWidth, relThr, minDist) {
        const len = proj.length;
        const center = (len / 2) | 0;
        let mx = -Infinity;
        for (let i = 0; i < len; i++) if (proj[i] > mx) mx = proj[i];
        if (mx < 1e-6) return null;
        const thr = mx * relThr;
        const candidates = [];
        for (let i = 1; i < len - 1; i++) {
            let isPeak = true;
            for (let j = 1; j < peakWidth; j++) {
                if (i - j < 0 || i + j >= len) continue;
                if (proj[i - j + 1] < proj[i - j] || proj[i + j - 1] < proj[i + j]) { isPeak = false; break; }
            }
            if (isPeak && proj[i] >= thr) {
                let leftClimb = 0;
                for (let k = i; k > 0; k--) {
                    if (proj[k] > proj[k - 1]) leftClimb = Math.abs(proj[i] - proj[k - 1]);
                    else break;
                }
                let rightFall = 0;
                for (let k = i; k < len - 1; k++) {
                    if (proj[k] > proj[k + 1]) rightFall = Math.abs(proj[i] - proj[k + 1]);
                    else break;
                }
                candidates.push({ index: i, score: Math.max(leftClimb, rightFall) });
            }
        }
        if (candidates.length === 0) return null;
        const left = candidates.filter(c => c.index < center - minDist && c.index > center * 0.25);
        const right = candidates.filter(c => c.index > center + minDist && c.index < center * 1.75);
        if (left.length === 0 || right.length === 0) return null;
        left.sort((a, b) => b.score - a.score);
        right.sort((a, b) => b.score - a.score);
        return Math.abs(right[0].index - left[0].index) / 2;
    }

    // Reuse bit permutations and roots across rows, columns and animation frames.
    // The same radix-2 butterflies and Float32 writes preserve the original grid.
    const plans = new Map();
    function fftPlan(n) {
        if (plans.has(n)) return plans.get(n);
        const swaps = [], stages = [];
        for (let i = 1, j = 0; i < n; i++) {
            let bit = n >> 1;
            while (j & bit) { j ^= bit; bit >>= 1; }
            j ^= bit;
            if (i < j) swaps.push(i, j);
        }
        for (let size = 2; size <= n; size *= 2) {
            const cos = new Float64Array(size / 2);
            const sin = new Float64Array(size / 2);
            for (let k = 0; k < size / 2; k++) {
                const angle = -2 * Math.PI * k / size;
                cos[k] = Math.cos(angle);
                sin[k] = Math.sin(angle);
            }
            stages.push({ size, cos, sin });
        }
        const transform = (re, im, offset) => {
            for (let k = 0; k < swaps.length; k += 2) {
                const i = offset + swaps[k], j = offset + swaps[k + 1];
                const r = re[i], t = im[i];
                re[i] = re[j]; im[i] = im[j]; re[j] = r; im[j] = t;
            }
            for (const { size, cos, sin } of stages) {
                for (let base = offset; base < offset + n; base += size) {
                    for (let k = 0; k < size / 2; k++) {
                        const a = base + k, b = a + size / 2;
                        const tr = cos[k] * re[b] - sin[k] * im[b];
                        const ti = sin[k] * re[b] + cos[k] * im[b];
                        re[b] = re[a] - tr; im[b] = im[a] - ti;
                        re[a] += tr; im[a] += ti;
                    }
                }
            }
        };
        plans.set(n, transform);
        return transform;
    }

    function fft2D(grayData, w, h) {
        const paddedW = 1 << Math.ceil(Math.log2(w));
        const paddedH = 1 << Math.ceil(Math.log2(h));
        const re = new Float32Array(paddedW * paddedH);
        const im = new Float32Array(paddedW * paddedH);
        const row = fftPlan(paddedW), col = fftPlan(paddedH);
        for (let y = 0; y < h; y++) {
            re.set(grayData.subarray(y * w, (y + 1) * w), y * paddedW);
            row(re, im, y * paddedW);
        }
        const colRe = new Float32Array(paddedH);
        const colIm = new Float32Array(paddedH);
        for (let x = 0; x < paddedW; x++) {
            for (let y = 0; y < paddedH; y++) {
                colRe[y] = re[y * paddedW + x];
                colIm[y] = im[y * paddedW + x];
            }
            col(colRe, colIm, 0);
            for (let y = 0; y < paddedH; y++) {
                re[y * paddedW + x] = colRe[y];
                im[y * paddedW + x] = colIm[y];
            }
        }
        return [re, im, paddedW, paddedH];
    }

    function fftShift(mag, pw, ph) {
        const shifted = new Float32Array(pw * ph);
        const hw = (pw / 2) | 0;
        const hh = (ph / 2) | 0;
        for (let y = 0; y < ph; y++) {
            for (let x = 0; x < pw; x++) {
                const sy = (y + hh) % ph;
                const sx = (x + hw) % pw;
                shifted[sy * pw + sx] = mag[y * pw + x];
            }
        }
        return shifted;
    }

    function estimateGridFFT(gray, w, h, peakWidth) {
        const [re, im, pw, ph] = fft2D(gray, w, h);
        for (let i = 0; i < pw * ph; i++) {
            const mag = Math.sqrt(re[i] * re[i] + im[i] * im[i]);
            re[i] = 1 - Math.log1p(mag);
        }
        const magShifted = fftShift(re, pw, ph);
        const bandR = (pw / 2) | 0;
        const bandC = (ph / 2) | 0;
        const hw = (pw / 2) | 0;
        const hh = (ph / 2) | 0;

        const rowSum = new Float32Array(pw);
        for (let x = 0; x < pw; x++) {
            let s = 0, cnt = 0;
            for (let y = hh - bandC; y < hh + bandC; y++) {
                if (y >= 0 && y < ph) { s += magShifted[y * pw + x]; cnt++; }
            }
            rowSum[x] = cnt > 0 ? s / cnt : 0;
        }
        const colSum = new Float32Array(ph);
        for (let y = 0; y < ph; y++) {
            let s = 0, cnt = 0;
            for (let x = hw - bandR; x < hw + bandR; x++) {
                if (x >= 0 && x < pw) { s += magShifted[y * pw + x]; cnt++; }
            }
            colSum[y] = cnt > 0 ? s / cnt : 0;
        }

        let mxRS = -Infinity, mnRS = Infinity;
        for (let i = 0; i < rowSum.length; i++) { if (rowSum[i] > mxRS) mxRS = rowSum[i]; if (rowSum[i] < mnRS) mnRS = rowSum[i]; }
        if (mxRS - mnRS > 1e-8) for (let i = 0; i < rowSum.length; i++) rowSum[i] = (rowSum[i] - mnRS) / (mxRS - mnRS);

        let mxCS = -Infinity, mnCS = Infinity;
        for (let i = 0; i < colSum.length; i++) { if (colSum[i] > mxCS) mxCS = colSum[i]; if (colSum[i] < mnCS) mnCS = colSum[i]; }
        if (mxCS - mnCS > 1e-8) for (let i = 0; i < colSum.length; i++) colSum[i] = (colSum[i] - mnCS) / (mxCS - mnCS);

        const smoothRS = smooth1D(rowSum, 17);
        const smoothCS = smooth1D(colSum, 17);
        const scaleRow = detectPeak(smoothRS, peakWidth, 0.35, 6);
        const scaleCol = detectPeak(smoothCS, peakWidth, 0.35, 6);
        if (scaleRow === null || scaleCol === null || scaleCol <= 0) return null;
        return [scaleCol, scaleRow];
    }

    function detectGridScale(imageData, peakWidth, minSize) {
        const gray = imageDataToGray(imageData);
        const w = imageData.width;
        const h = imageData.height;
        let result = estimateGridFFT(gray, w, h, peakWidth);
        if (result !== null) {
            const pxW = w / result[0];
            const pxH = h / result[1];
            if (Math.min(pxW, pxH) < minSize || Math.max(pxW, pxH) > 20 || pxW / pxH > 1.5 || pxH / pxW > 1.5) {
                result = null;
            }
        }
        if (result === null) {
            const [gx, gy] = sobelXY(gray, w, h);
            const gradXSum = sumAbsGradX(gx, w, h);
            const gradYSum = sumAbsGradY(gy, w, h);
            let mxX = -Infinity; for (let i = 0; i < gradXSum.length; i++) if (gradXSum[i] > mxX) mxX = gradXSum[i];
            let mxY = -Infinity; for (let i = 0; i < gradYSum.length; i++) if (gradYSum[i] > mxY) mxY = gradYSum[i];
            const thrX = mxX * 0.2;
            const thrY = mxY * 0.2;
            const peaksX = [], peaksY = [];
            for (let i = 1; i < gradXSum.length - 1; i++)
                if (gradXSum[i] > gradXSum[i - 1] && gradXSum[i] > gradXSum[i + 1] && gradXSum[i] >= thrX)
                    if (peaksX.length === 0 || i - peaksX[peaksX.length - 1] >= 4) peaksX.push(i);
            for (let i = 1; i < gradYSum.length - 1; i++)
                if (gradYSum[i] > gradYSum[i - 1] && gradYSum[i] > gradYSum[i + 1] && gradYSum[i] >= thrY)
                    if (peaksY.length === 0 || i - peaksY[peaksY.length - 1] >= 4) peaksY.push(i);
            if (peaksX.length < 4 || peaksY.length < 4) return null;
            const intervalsX = [], intervalsY = [];
            for (let i = 1; i < peaksX.length; i++) intervalsX.push(peaksX[i] - peaksX[i - 1]);
            for (let i = 1; i < peaksY.length; i++) intervalsY.push(peaksY[i] - peaksY[i - 1]);
            intervalsX.sort((a, b) => a - b);
            intervalsY.sort((a, b) => a - b);
            const medX = intervalsX[(intervalsX.length / 2) | 0];
            const medY = intervalsY[(intervalsY.length / 2) | 0];
            if (medX <= 0 || medY <= 0) return null;
            return [Math.round(w / medX), Math.round(h / medY)];
        }
        return [result[0], result[1]];
    }

    function sampleCenter(imageData, xCoords, yCoords) {
        const w = xCoords.length - 1;
        const h = yCoords.length - 1;
        const out = new Uint8ClampedArray(w * h * 4);
        const d = imageData.data;
        const iw = imageData.width;
        for (let y = 0; y < h; y++) {
            const cy = ((yCoords[y] + yCoords[y + 1]) / 2) | 0;
            const safeCy = Math.min(Math.max(cy, 0), imageData.height - 1);
            for (let x = 0; x < w; x++) {
                const cx = ((xCoords[x] + xCoords[x + 1]) / 2) | 0;
                const safeCx = Math.min(Math.max(cx, 0), iw - 1);
                const si = (safeCy * iw + safeCx) * 4;
                const di = (y * w + x) * 4;
                out[di] = d[si];
                out[di + 1] = d[si + 1];
                out[di + 2] = d[si + 2];
                out[di + 3] = d[si + 3];
            }
        }
        return out;
    }

    function sampleMedian(imageData, xCoords, yCoords) {
        const w = xCoords.length - 1;
        const h = yCoords.length - 1;
        const out = new Uint8ClampedArray(w * h * 4);
        const d = imageData.data;
        const iw = imageData.width;
        const hist = new Uint32Array(4 * 256);
        for (let y = 0; y < h; y++) {
            const y0 = yCoords[y];
            const y1 = yCoords[y + 1];
            for (let x = 0; x < w; x++) {
                const x0 = xCoords[x];
                const x1 = xCoords[x + 1];
                // A very coarse user grid can put millions of pixels in one cell.
                if ((y1 - y0) * (x1 - x0) > 64) {
                    hist.fill(0);
                    let count = 0;
                    for (let cy = Math.max(0, y0); cy < Math.min(y1, imageData.height); cy++) {
                        for (let cx = Math.max(0, x0); cx < Math.min(x1, iw); cx++) {
                            const si = (cy * iw + cx) * 4;
                            for (let c = 0; c < 4; c++) hist[c * 256 + d[si + c]]++;
                            count++;
                        }
                    }
                    for (let c = 0; c < 4; c++) {
                        let remaining = count >> 1;
                        for (let v = 0; v < 256; v++) {
                            remaining -= hist[c * 256 + v];
                            if (remaining < 0) { out[(y * w + x) * 4 + c] = v; break; }
                        }
                    }
                    continue;
                }
                const rVals = [], gVals = [], bVals = [], aVals = [];
                for (let cy = y0; cy < y1; cy++) {
                    if (cy < 0 || cy >= imageData.height) continue;
                    for (let cx = x0; cx < x1; cx++) {
                        if (cx < 0 || cx >= iw) continue;
                        const si = (cy * iw + cx) * 4;
                        rVals.push(d[si]);
                        gVals.push(d[si + 1]);
                        bVals.push(d[si + 2]);
                        aVals.push(d[si + 3]);
                    }
                }
                rVals.sort((a, b) => a - b);
                gVals.sort((a, b) => a - b);
                bVals.sort((a, b) => a - b);
                aVals.sort((a, b) => a - b);
                const di = (y * w + x) * 4;
                out[di] = rVals.length > 0 ? rVals[(rVals.length / 2) | 0] : 0;
                out[di + 1] = gVals.length > 0 ? gVals[(gVals.length / 2) | 0] : 0;
                out[di + 2] = bVals.length > 0 ? bVals[(bVals.length / 2) | 0] : 0;
                out[di + 3] = aVals.length > 0 ? aVals[(aVals.length / 2) | 0] : 0;
            }
        }
        return out;
    }

    function sampleMajority(imageData, xCoords, yCoords, maxSamples, iters) {
        const w = xCoords.length - 1;
        const h = yCoords.length - 1;
        const out = new Uint8ClampedArray(w * h * 4);
        const d = imageData.data;
        const iw = imageData.width;
        for (let y = 0; y < h; y++) {
            const y0 = yCoords[y];
            const y1 = yCoords[y + 1];
            for (let x = 0; x < w; x++) {
                const x0 = xCoords[x];
                const x1 = xCoords[x + 1];
                const left = Math.max(0, x0), top = Math.max(0, y0);
                const cw = Math.min(x1, iw) - left, ch = Math.min(y1, imageData.height) - top;
                if (cw <= 0 || ch <= 0) continue;
                const count = Math.min(cw * ch, maxSamples);
                const step = cw * ch / count, samples = [];
                for (let i = 0; i < count; i++) {
                    const idx = Math.floor(i * step);
                    const si = ((top + Math.floor(idx / cw)) * iw + left + idx % cw) * 4;
                    samples.push([d[si], d[si + 1], d[si + 2], d[si + 3]]);
                }
                if (samples.length < 2) {
                    const di = (y * w + x) * 4;
                    out[di] = samples[0][0]; out[di + 1] = samples[0][1]; out[di + 2] = samples[0][2]; out[di + 3] = samples[0][3];
                    continue;
                }
                let c0 = samples[0];
                let c1 = samples[0];
                let lastCnt0 = 0, lastCnt1 = 0;
                let maxDist = 0;
                for (let i = 0; i < samples.length; i++) {
                    for (let j = i + 1; j < samples.length; j++) {
                        const dist = (samples[i][0] - samples[j][0]) ** 2 + (samples[i][1] - samples[j][1]) ** 2 + (samples[i][2] - samples[j][2]) ** 2 + (samples[i][3] - samples[j][3]) ** 2;
                        if (dist > maxDist) { maxDist = dist; c0 = samples[i]; c1 = samples[j]; }
                    }
                }
                for (let iter = 0; iter < iters; iter++) {
                    let g0R = 0, g0G = 0, g0B = 0, g0A = 0, g0Cnt = 0;
                    let g1R = 0, g1G = 0, g1B = 0, g1A = 0, g1Cnt = 0;
                    for (let i = 0; i < samples.length; i++) {
                        const dr = samples[i][0] - c0[0], dg = samples[i][1] - c0[1], db = samples[i][2] - c0[2], da = samples[i][3] - c0[3];
                        const d0 = dr * dr + dg * dg + db * db + da * da;
                        const d1r = samples[i][0] - c1[0], d1g = samples[i][1] - c1[1], d1b = samples[i][2] - c1[2], d1a = samples[i][3] - c1[3];
                        const d1 = d1r * d1r + d1g * d1g + d1b * d1b + d1a * d1a;
                        if (d0 <= d1) { g0R += samples[i][0]; g0G += samples[i][1]; g0B += samples[i][2]; g0A += samples[i][3]; g0Cnt++; }
                        else { g1R += samples[i][0]; g1G += samples[i][1]; g1B += samples[i][2]; g1A += samples[i][3]; g1Cnt++; }
                    }
                    if (g0Cnt > 0) c0 = [(g0R / g0Cnt) | 0, (g0G / g0Cnt) | 0, (g0B / g0Cnt) | 0, (g0A / g0Cnt) | 0];
                    if (g1Cnt > 0) c1 = [(g1R / g1Cnt) | 0, (g1G / g1Cnt) | 0, (g1B / g1Cnt) | 0, (g1A / g1Cnt) | 0];
                    lastCnt0 = g0Cnt; lastCnt1 = g1Cnt;
                }
                const p = lastCnt0 >= lastCnt1 ? c0 : c1;
                const di = (y * w + x) * 4;
                out[di] = p[0]; out[di + 1] = p[1]; out[di + 2] = p[2]; out[di + 3] = p[3];
            }
        }
        return out;
    }

    function mergeSimilarColors(pixels, w, h, threshold) {
        const packed = new Uint32Array(pixels.buffer, pixels.byteOffset, w * h);
        const result = new Uint8ClampedArray(pixels.length);
        const dst = new Uint32Array(result.buffer);
        const colors = new Map();
        let opaque = true;
        for (let i = 0; i < packed.length; i++) {
            const j = i * 4, alpha = pixels[j + 3];
            if (!alpha) continue;
            if (threshold <= 1) { dst[i] = packed[i]; continue; }
            if (alpha !== 255) opaque = false;
            const key = packed[i];
            const entry = colors.get(key);
            if (entry) entry.count++;
            else colors.set(key, {
                key, r: pixels[j], g: pixels[j + 1], b: pixels[j + 2], a: alpha, count: 1
            });
        }
        if (threshold <= 1) return result;
        const entries = Array.from(colors.values()).sort((a, b) => b.count - a.count);
        // Every rejected color has a representative strictly closer than threshold.
        // Only its own bucket and adjacent buckets can contain a closer candidate.
        const buckets = new Map(), limit = threshold * threshold;
        const neighbors = [];
        for (let a = opaque ? 0 : -1; a <= (opaque ? 0 : 1); a++)
            for (let b = -1; b <= 1; b++)
                for (let g = -1; g <= 1; g++)
                    for (let r = -1; r <= 1; r++)
                        neighbors.push(r + g * 256 + b * 65536 + a * 16777216);

        function nearest(c, earlyExit) {
            let best, bestDist = limit;
            for (const offset of neighbors) {
                const list = buckets.get(c.bucket + offset);
                if (!list) continue;
                for (const d of list) {
                    const dr = c.r - d.r, dg = c.g - d.g, db = c.b - d.b, da = c.a - d.a;
                    const dist = dr * dr + dg * dg + db * db + da * da;
                    if (dist < bestDist || (best && dist === bestDist && d.order < best.order)) {
                        if (earlyExit) return d;
                        bestDist = dist;
                        best = d;
                    }
                }
            }
            return best;
        }
        let order = 0;
        for (const c of entries) {
            c.bucket = Math.floor(c.r / threshold) + Math.floor(c.g / threshold) * 256
                + Math.floor(c.b / threshold) * 65536 + Math.floor(c.a / threshold) * 16777216;
            if (nearest(c, true)) continue;
            c.order = order++;
            if (!buckets.has(c.bucket)) buckets.set(c.bucket, []);
            buckets.get(c.bucket).push(c);
        }
        for (const c of entries) {
            c.target = c.order === undefined ? nearest(c, false).key : c.key;
        }
        for (let i = 0; i < packed.length; i++) {
            if (pixels[i * 4 + 3]) dst[i] = colors.get(packed[i]).target;
        }
        return result;
    }

    function processSingleImageEx(imageData, gridW, gridH, refineOverride, methodOverride, denoiseOverride, denoiseThrOverride) {
        const refine = refineOverride !== null && refineOverride !== undefined ? refineOverride : 0.25;
        const method = methodOverride || 'center';
        const useDenoise = denoiseOverride !== null && denoiseOverride !== undefined ? denoiseOverride : false;
        const denoiseT = denoiseThrOverride !== null && denoiseThrOverride !== undefined ? denoiseThrOverride : 15;

        let xCoords, yCoords;

        if (gridW !== null || gridH !== null) {
            let useW = gridW, useH = gridH;
            if (gridW === null || gridH === null) {
                const detected = detectGridScale(imageData, 6, 4.0);
                if (detected === null) {
                    return null;
                }
                if (gridW === null) useW = detected[0];
                if (gridH === null) useH = detected[1];
            }
            const gray = imageDataToGray(imageData);
            const [gx, gy] = sobelXY(gray, imageData.width, imageData.height);
            const gradXSum = sumAbsGradX(gx, imageData.width, imageData.height);
            const gradYSum = sumAbsGradY(gy, imageData.width, imageData.height);
            [xCoords, yCoords] = createFixedGrid(imageData.width, imageData.height, useW, useH, refine, gradXSum, gradYSum);
        } else {
            const detected = detectGridScale(imageData, 6, 4.0);
            if (detected === null) {
                return null;
            }
            [xCoords, yCoords] = refineGrids(imageData, detected[0], detected[1], refine);
        }

        const outW = xCoords.length - 1;
        const outH = yCoords.length - 1;

        let outData;
        if (method === 'majority') {
            outData = sampleMajority(imageData, xCoords, yCoords, 128, 6);
        } else if (method === 'median') {
            outData = sampleMedian(imageData, xCoords, yCoords);
        } else {
            outData = sampleCenter(imageData, xCoords, yCoords);
        }

        if (useDenoise) {
            outData = mergeSimilarColors(outData, outW, outH, denoiseT);
        }

        return {
            width: outW,
            height: outH,
            data: outData
        };
    }


    ns.processPerfectPixel = processSingleImageEx;
})(globalThis.RoxamiBlueprint);
