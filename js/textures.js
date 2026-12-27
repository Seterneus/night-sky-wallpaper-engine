/* ============================================================================
 * Night Sky — Procedural GPU Texture & Foreground Asset Generator (v2.1)
 * Upgrades:
 *   - Periodic seamless 2048px distant alpine mountains (gl.REPEAT — zero edge clamp!)
 *   - Full overscan bleed on left & right foreground sprites (zero parallax cutoff!)
 *   - Natural feathery pine crowns (no wireframe triangles!) & clean organic rocks
 *   - High-detail nocturnal Christmas Tree loader (from data URI in christmas_assets.js)
 *     with automatic high-detail botanical fir fallback & exact lantern/light anchors
 *   - 4-frame crisp articulated Santa Sleigh & 4 Reindeer galloping silhouette atlas
 * ============================================================================ */
(function () {
    'use strict';

    function createRng(seed) {
        let a = seed >>> 0;
        return function () {
            a |= 0;
            a = (a + 0x6D2B79F5) | 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
    function smoothstep(e0, e1, x) {
        const t = clamp01((x - e0) / (e1 - e0));
        return t * t * (3 - 2 * t);
    }
    function lerp(a, b, t) { return a + (b - a) * t; }

    function hash2i(ix, iy, period, seed) {
        const x = ((ix % period) + period) % period;
        const y = ((iy % period) + period) % period;
        let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    }

    function valueNoiseTileable(u, v, period, seed) {
        const x = u * period;
        const y = v * period;
        const ix = Math.floor(x), iy = Math.floor(y);
        const fx = x - ix, fy = y - iy;
        const sx = fx * fx * (3 - 2 * fx);
        const sy = fy * fy * (3 - 2 * fy);
        return lerp(
            lerp(hash2i(ix, iy, period, seed), hash2i(ix + 1, iy, period, seed), sx),
            lerp(hash2i(ix, iy + 1, period, seed), hash2i(ix + 1, iy + 1, period, seed), sx),
            sy
        );
    }

    function fbmTileable(u, v, basePeriod, octaves, seed, lacunarity, gain) {
        let sum = 0, amp = 0.5, norm = 0, p = basePeriod;
        for (let i = 0; i < octaves; i++) {
            sum += amp * valueNoiseTileable(u, v, p, seed + i * 97);
            norm += amp;
            amp *= (gain || 0.5);
            p = Math.round(p * (lacunarity || 2));
        }
        return sum / norm;
    }

    function noise1Periodic(u, period, seed) {
        const x = ((u % 1) + 1) % 1 * period;
        const i = Math.floor(x);
        const f = x - i;
        const s = f * f * (3 - 2 * f);
        return lerp(hash2i(i, 0, period, seed), hash2i(i + 1, 0, period, seed), s);
    }

    function ridged1Periodic(u, basePeriod, octaves, seed) {
        let sum = 0, amp = 0.5, norm = 0, weight = 1.0, p = basePeriod;
        for (let i = 0; i < octaves; i++) {
            let n = 1.0 - Math.abs(noise1Periodic(u, p, seed + i * 53) * 2.0 - 1.0);
            n = n * n * weight;
            weight = clamp01(n * 1.75);
            sum += n * amp;
            norm += amp;
            p = Math.round(p * 2);
            amp *= 0.50;
        }
        return sum / norm;
    }

    function worleyTileable(u, v, cells, seed) {
        const x = u * cells, y = v * cells;
        const ix = Math.floor(x), iy = Math.floor(y);
        let minDist2 = 10.0;
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                const cx = ix + dx, cy = iy + dy;
                const px = cx + hash2i(cx, cy, cells, seed) - x;
                const py = cy + hash2i(cx, cy, cells, seed + 7919) - y;
                const d2 = px * px + py * py;
                if (d2 < minDist2) minDist2 = d2;
            }
        }
        return clamp01(1.0 - Math.sqrt(minDist2));
    }

    function createTexture2D(gl, width, height, data, wrapS, wrapT, filter) {
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
        return tex;
    }

    function uploadCanvasToTexture(gl, tex, canvas, flipY) {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flipY ? 1 : 0);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.generateMipmap(gl.TEXTURE_2D);
        return tex;
    }

    function createTextureFromCanvas(gl, canvas, flipY) {
        return uploadCanvasToTexture(gl, gl.createTexture(), canvas, flipY);
    }

    // ========================================================================
    // 1. Tileable 256×256 Smooth Cloud & Noise Texture
    //    R: Smooth billowy fBm cloud body
    //    G: Soft secondary cloud wisp detail
    //    B: Smooth fBm for mist/aurora modulation
    //    A: High-freq grain / snow sparkle / anti-banding dither
    // ========================================================================
    function createCloudNoiseTexture(gl) {
        const S = 256;
        const data = new Uint8Array(S * S * 4);
        const rng = createRng(424242);

        for (let y = 0; y < S; y++) {
            const v = y / S;
            for (let x = 0; x < S; x++) {
                const u = x / S;
                const pf = fbmTileable(u, v, 4, 5, 101, 2, 0.50);
                const w1 = worleyTileable(u, v, 4, 202);
                const w2 = worleyTileable(u, v, 8, 303);
                const cloudBase = clamp01(pf * 0.72 + (w1 * 0.65 + w2 * 0.35) * 0.36 - 0.04);
                const wisp = clamp01(fbmTileable(u, v, 8, 4, 707, 2, 0.48));
                const smoothFbm = clamp01(fbmTileable(u, v, 6, 4, 808, 2, 0.50));
                const grain = rng();

                const idx = (y * S + x) * 4;
                data[idx + 0] = Math.round(cloudBase * 255);
                data[idx + 1] = Math.round(wisp * 255);
                data[idx + 2] = Math.round(smoothFbm * 255);
                data[idx + 3] = Math.round(grain * 255);
            }
        }
        return createTexture2D(gl, S, S, data, gl.REPEAT, gl.REPEAT, gl.LINEAR);
    }

    // ========================================================================
    // 2. Detailed 512×512 Procedural Lunar Surface Texture
    // ========================================================================
    function createMoonTexture(gl) {
        const S = 512;
        const data = new Uint8Array(S * S * 4);
        const rng = createRng(987654);

        const maria = [
            { x: -0.44, y: 0.16, rx: 0.32, ry: 0.46, rot: -0.25, d: 0.48 },
            { x: -0.32, y: -0.18, rx: 0.26, ry: 0.24, rot: 0.3, d: 0.44 },
            { x: -0.20, y: 0.36, rx: 0.28, ry: 0.24, rot: 0.15, d: 0.50 },
            { x: 0.18, y: 0.30, rx: 0.21, ry: 0.19, rot: -0.2, d: 0.44 },
            { x: 0.34, y: 0.05, rx: 0.24, ry: 0.20, rot: 0.4, d: 0.42 },
            { x: 0.56, y: -0.10, rx: 0.19, ry: 0.22, rot: -0.1, d: 0.38 },
            { x: 0.62, y: 0.24, rx: 0.13, ry: 0.10, rot: 0.1, d: 0.46 },
            { x: -0.12, y: -0.32, rx: 0.22, ry: 0.18, rot: 0.2, d: 0.36 },
            { x: 0.16, y: -0.26, rx: 0.18, ry: 0.14, rot: -0.3, d: 0.32 }
        ];
        const craters = [
            { x: -0.10, y: -0.62, r: 0.065, depth: 0.34, rays: 0.52 },
            { x: -0.28, y: 0.08, r: 0.058, depth: 0.30, rays: 0.38 },
            { x: -0.46, y: 0.10, r: 0.036, depth: 0.24, rays: 0.26 },
            { x: 0.06, y: 0.04, r: 0.042, depth: 0.22, rays: 0.0 }
        ];
        for (let i = 0; i < 65; i++) {
            const ang = rng() * Math.PI * 2;
            const rad = Math.sqrt(rng()) * 0.90;
            craters.push({ x: Math.cos(ang) * rad, y: Math.sin(ang) * rad, r: 0.014 + Math.pow(rng(), 2.2) * 0.065, depth: 0.10 + rng() * 0.18, rays: 0.0 });
        }

        for (let y = 0; y < S; y++) {
            const ny = (y / (S - 1)) * 2.0 - 1.0;
            for (let x = 0; x < S; x++) {
                const nx = (x / (S - 1)) * 2.0 - 1.0;
                const r2 = nx * nx + ny * ny;
                const u = x / S, v = y / S;
                const wx = nx + (fbmTileable(u, v, 4, 4, 1111, 2, 0.5) - 0.5) * 0.20;
                const wy = ny + (fbmTileable(u, v, 4, 4, 2222, 2, 0.5) - 0.5) * 0.20;
                let albedo = 0.84 + (fbmTileable(u, v, 10, 5, 3333, 2, 0.55) - 0.5) * 0.20 + (valueNoiseTileable(u, v, 48, 4444) - 0.5) * 0.07;

                let mariaMask = 0;
                for (let m = 0; m < maria.length; m++) {
                    const b = maria[m];
                    const dx = wx - b.x, dy = wy - b.y;
                    const ca = Math.cos(b.rot), sa = Math.sin(b.rot);
                    const rx = (dx * ca - dy * sa) / b.rx;
                    const ry = (dx * sa + dy * ca) / b.ry;
                    mariaMask = Math.max(mariaMask, smoothstep(1.12, 0.35, Math.sqrt(rx * rx + ry * ry)) * b.d);
                }
                mariaMask *= smoothstep(0.18, 0.62, fbmTileable(u, v, 6, 3, 5555, 2, 0.5));
                albedo *= (1.0 - mariaMask * 0.72);

                let height = albedo;
                for (let c = 0; c < craters.length; c++) {
                    const cr = craters[c];
                    const dx = nx - cr.x, dy = ny - cr.y;
                    const d = Math.sqrt(dx * dx + dy * dy);
                    if (d < cr.r * 1.4) {
                        const t = d / cr.r;
                        if (t < 1.0) {
                            const bowl = smoothstep(0.0, 1.0, t);
                            albedo -= (1.0 - bowl * bowl) * cr.depth * 0.32;
                            const rim = Math.exp(-Math.pow((t - 0.96) * 10.0, 2.0));
                            const side = clamp01(0.5 + (-dx * 0.5 + dy * 0.7) / (d + 0.001) * 0.5);
                            albedo += rim * cr.depth * (0.28 + side * 0.28);
                            height += rim * 0.14 - (1.0 - bowl) * 0.12;
                        }
                    }
                    if (cr.rays > 0 && d < 0.78 && d > cr.r * 0.9) {
                        const ang = Math.atan2(dy, dx);
                        const rayPat = Math.pow(Math.max(0, Math.sin(ang * 11.0 + cr.x * 13.0) * 0.5 + Math.cos(ang * 19.0 - cr.y * 9.0) * 0.5), 2.5);
                        albedo += rayPat * smoothstep(0.78, cr.r, d) * smoothstep(cr.r * 0.9, cr.r * 2.2, d) * cr.rays * 0.22;
                    }
                }
                const idx = (y * S + x) * 4;
                data[idx + 0] = Math.round(clamp01(albedo) * 255);
                data[idx + 1] = Math.round(clamp01(albedo * 1.01) * 255);
                data[idx + 2] = Math.round(clamp01(mariaMask * 0.8 + 0.15) * 255);
                data[idx + 3] = Math.round(r2 < 1.0 ? clamp01(height) * 255 : 0);
            }
        }
        return createTexture2D(gl, S, S, data, gl.CLAMP_TO_EDGE, gl.CLAMP_TO_EDGE, gl.LINEAR);
    }

    // ========================================================================
    // 3. Periodic Seamless Distant Alpine Mountain Heightfield (2048×4, REPEAT)
    //    Lower, farther, cleaner silhouettes — ZERO clamping shelves at parallax edges!
    // ========================================================================
    function periodicDist(u, c) {
        const d = Math.abs(u - c);
        return Math.min(d, 1.0 - d);
    }

    function periodicPeak(u, center, width, height, sharpness) {
        const d = periodicDist(u, center) / width;
        if (d >= 1.25) return 0;
        const t = clamp01(1.0 - d * 0.80);
        return height * Math.pow(t, sharpness || 1.45);
    }

    function createMountainTexture(gl) {
        const W = 2048, H = 4;
        const heights = [new Float32Array(W), new Float32Array(W), new Float32Array(W), new Float32Array(W)];

        for (let i = 0; i < W; i++) {
            const u = i / W; // periodic [0, 1)

            // Layer 0 (Far Distant Majestic Range — low distant horizon height ~0.095 max)
            let h0 = 0.022;
            h0 += periodicPeak(u, 0.520, 0.135, 0.072, 1.42);
            h0 += periodicPeak(u, 0.445, 0.078, 0.045, 1.50);
            h0 += periodicPeak(u, 0.610, 0.085, 0.042, 1.48);
            h0 += periodicPeak(u, 0.185, 0.105, 0.056, 1.45);
            h0 += periodicPeak(u, 0.045, 0.095, 0.048, 1.40);
            h0 += periodicPeak(u, 0.310, 0.090, 0.038, 1.50);
            h0 += periodicPeak(u, 0.775, 0.115, 0.060, 1.45);
            h0 += periodicPeak(u, 0.905, 0.095, 0.046, 1.42);
            h0 += (ridged1Periodic(u, 14, 4, 1001) - 0.38) * 0.024 + (noise1Periodic(u, 36, 1002) - 0.5) * 0.008;
            heights[0][i] = clamp01(h0 * 5.0); // decoded /5.0 in shader for crisp precision!

            // Layer 1 (Mid-Far Soft Snowy Distant Ridge — ~0.068 max)
            let h1 = 0.015;
            h1 += periodicPeak(u, 0.110, 0.095, 0.036, 1.48);
            h1 += periodicPeak(u, 0.255, 0.090, 0.038, 1.50);
            h1 += periodicPeak(u, 0.485, 0.110, 0.052, 1.46);
            h1 += periodicPeak(u, 0.575, 0.085, 0.040, 1.52);
            h1 += periodicPeak(u, 0.735, 0.105, 0.046, 1.48);
            h1 += periodicPeak(u, 0.875, 0.095, 0.038, 1.45);
            h1 += (ridged1Periodic(u, 18, 4, 2001) - 0.38) * 0.019 + (noise1Periodic(u, 44, 2002) - 0.5) * 0.006;
            heights[1][i] = clamp01(h1 * 5.0);

            // Layer 2 (Mid-Near Dark Distant Foothills — ~0.042 max)
            let h2 = 0.010;
            h2 += periodicPeak(u, 0.060, 0.110, 0.026, 1.38);
            h2 += periodicPeak(u, 0.215, 0.095, 0.024, 1.42);
            h2 += periodicPeak(u, 0.355, 0.105, 0.028, 1.40);
            h2 += periodicPeak(u, 0.515, 0.110, 0.022, 1.38);
            h2 += periodicPeak(u, 0.665, 0.100, 0.026, 1.42);
            h2 += periodicPeak(u, 0.815, 0.110, 0.028, 1.40);
            h2 += periodicPeak(u, 0.945, 0.095, 0.024, 1.38);
            h2 += (ridged1Periodic(u, 22, 4, 3001) - 0.38) * 0.013 + (noise1Periodic(u, 52, 3002) - 0.5) * 0.004;
            heights[2][i] = clamp01(h2 * 5.0);

            // Layer 3 (Subtle Far Shoreline Forest Line — ~0.014 max)
            let h3 = 0.004;
            h3 += periodicPeak(u, 0.14, 0.22, 0.008, 1.3);
            h3 += periodicPeak(u, 0.52, 0.20, 0.006, 1.3);
            h3 += periodicPeak(u, 0.86, 0.22, 0.009, 1.3);
            h3 += noise1Periodic(u, 32, 4001) * 0.003 + Math.abs(noise1Periodic(u, 180, 4002) - 0.5) * 0.003;
            heights[3][i] = clamp01(h3 * 5.0);
        }

        const data = new Uint8Array(W * H * 4);
        for (let i = 0; i < W; i++) {
            // Wide smooth periodic slope kernel (ZERO vertical shading bands!)
            const il = (i - 28 + W) % W;
            const ir = (i + 28) % W;
            const du = 56 / W;

            for (let c = 0; c < 4; c++) {
                const h = heights[c][i];
                const slope = (heights[c][ir] - heights[c][il]) / du;
                const avg = (heights[c][(i - 72 + W) % W] + heights[c][(i + 72) % W]) * 0.5;
                const prom = clamp01((h - avg) * 3.6 + 0.35);
                const crag = clamp01(ridged1Periodic(i / W, 20 + c * 6, 3, 5000 + c * 31));

                data[(0 * W + i) * 4 + c] = Math.round(h * 255);
                data[(1 * W + i) * 4 + c] = Math.round(clamp01(0.5 + slope * 0.12) * 255);
                data[(2 * W + i) * 4 + c] = Math.round(prom * 255);
                data[(3 * W + i) * 4 + c] = Math.round(crag * 255);
            }
        }
        // IMPORTANT: gl.REPEAT horizontally so parallax scrolling NEVER clamps flat!
        return createTexture2D(gl, W, H, data, gl.REPEAT, gl.CLAMP_TO_EDGE, gl.LINEAR);
    }

    // ========================================================================
    // 4. Organic Feathery Spruce / Fir Renderer (No wireframe triangle tips!)
    // ========================================================================
    function drawOrganicSpruce(aCtx, dCtx, cx, baseY, height, maxWidth, rng, opts) {
        opts = opts || {};
        const topY = baseY - height;
        const lean = opts.lean || 0;

        function strokeLine(ctx, x1, y1, x2, y2, lw, color) {
            ctx.strokeStyle = color;
            ctx.lineWidth = lw;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
        }

        // Tapered natural trunk
        const trunkSegs = 12;
        for (let s = 0; s < trunkSegs; s++) {
            const t0 = s / trunkSegs, t1 = (s + 1) / trunkSegs;
            const y0 = lerp(baseY, topY + height * 0.04, t0);
            const y1 = lerp(baseY, topY + height * 0.04, t1);
            const x0 = cx + lean * t0 * t0 + Math.sin(t0 * 4.5 + (opts.seed || 0)) * maxWidth * 0.02;
            const x1 = cx + lean * t1 * t1 + Math.sin(t1 * 4.5 + (opts.seed || 0)) * maxWidth * 0.02;
            const lw = Math.max(1.8, maxWidth * 0.09 * (1.0 - t0 * 0.85));
            strokeLine(aCtx, x0, y0, x1, y1, lw, 'rgb(14, 12, 11)');
            const swayByte = Math.round(clamp01(Math.pow(t0, 1.35) * 0.85) * 255);
            strokeLine(dCtx, x0, y0, x1, y1, lw, `rgba(${opts.torchSide === 'right' ? 190 : 95}, 150, ${swayByte}, 0.15)`);
        }

        // Layered drooping evergreen boughs all the way to the crown spire
        const numTiers = Math.round(height / 11);
        for (let i = 0; i < numTiers; i++) {
            const yRel = i / (numTiers - 1);
            const y = lerp(baseY - height * 0.04, topY + 2, yRel);
            const tx = cx + lean * yRel * yRel + Math.sin(yRel * 4.5 + (opts.seed || 0)) * maxWidth * 0.02;

            // Natural spruce silhouette taper smoothly down to a slender feathery spire
            const env = Math.pow(1.0 - yRel, 0.92) * (0.86 + Math.sin(yRel * 3.8 + (opts.seed || 0)) * 0.10);
            const tierSpan = Math.max(4.5, maxWidth * env);
            const droop = lerp(0.32, 0.05, yRel);
            const swayWeight = clamp01(0.14 + Math.pow(yRel, 1.15) * 0.86);

            const branchesThisTier = yRel > 0.86 ? 2 : (rng() > 0.25 ? 3 : 2);
            for (let b = 0; b < branchesThisTier; b++) {
                const side = b === 0 ? -1 : (b === 1 ? 1 : (rng() > 0.5 ? -1 : 1));
                const lenMult = (0.64 + rng() * 0.50) * (b === 2 ? 0.65 : 1.0);
                const bxEnd = tx + side * tierSpan * lenMult;
                const byEnd = y + Math.abs(bxEnd - tx) * (droop + rng() * 0.16) + (rng() - 0.5) * 9;
                const ctrlX = lerp(tx, bxEnd, 0.55);
                const ctrlY = lerp(y, byEnd, 0.35) + (1.0 - yRel) * 8;

                aCtx.strokeStyle = 'rgb(11, 16, 13)';
                aCtx.lineWidth = Math.max(1.0, (1.0 - yRel) * 3.8);
                aCtx.lineCap = 'round';
                aCtx.beginPath();
                aCtx.moveTo(tx, y);
                aCtx.quadraticCurveTo(ctrlX, ctrlY, bxEnd, byEnd);
                aCtx.stroke();

                // Broken organic snow-cushion clusters along upper bough (starts away from trunk to avoid ladder rungs!)
                const cushionSway = Math.round(clamp01(swayWeight * 0.85) * 255);
                const cSegs = Math.max(2, Math.round(Math.abs(bxEnd - tx) / 14));
                for (let cs = 1; cs < cSegs; cs++) {
                    if (rng() < 0.22) continue;
                    const ct0 = Math.max(0.18, cs / cSegs - 0.08);
                    const ct1 = Math.min(0.98, cs / cSegs + 0.14);
                    const i0 = 1 - ct0, i1 = 1 - ct1;
                    const sx0 = i0 * i0 * tx + 2 * i0 * ct0 * ctrlX + ct0 * ct0 * bxEnd;
                    const sy0 = i0 * i0 * y + 2 * i0 * ct0 * ctrlY + ct0 * ct0 * byEnd;
                    const sx1 = i1 * i1 * tx + 2 * i1 * ct1 * ctrlX + ct1 * ct1 * bxEnd;
                    const sy1 = i1 * i1 * y + 2 * i1 * ct1 * ctrlY + ct1 * ct1 * byEnd;
                    dCtx.strokeStyle = `rgba(128, 238, ${cushionSway}, ${(0.72 + rng() * 0.22).toFixed(2)})`;
                    dCtx.lineWidth = lerp(4.2, 2.2, yRel) * (0.75 + rng() * 0.45);
                    dCtx.lineCap = 'round';
                    dCtx.beginPath();
                    dCtx.moveTo(sx0, sy0 - 1.2);
                    dCtx.lineTo(sx1, sy1 - 1.0);
                    dCtx.stroke();
                }

                const subCount = Math.max(3, Math.round(Math.abs(bxEnd - tx) / 6.5));
                for (let k = 0; k <= subCount; k++) {
                    const kt = k / subCount;
                    const inv = 1 - kt;
                    const px = inv * inv * tx + 2 * inv * kt * ctrlX + kt * kt * bxEnd;
                    const py = inv * inv * y + 2 * inv * kt * ctrlY + kt * kt * byEnd;
                    const twigScale = (0.52 + Math.sin(kt * Math.PI) * 0.55) * lerp(1.0, 0.35, yRel);
                    const needles = Math.max(3, Math.round(4 + twigScale * 8));

                    for (let n = 0; n < needles; n++) {
                        const ang = (Math.PI * 0.5) + (rng() - 0.5) * 1.48 + side * -0.18;
                        const nLen = (5 + rng() * 12) * twigScale;
                        const nx2 = px + Math.cos(ang) * nLen;
                        const ny2 = py + Math.sin(ang) * nLen;

                        const shade = 0.72 + rng() * 0.45;
                        const gVal = Math.round(clamp01((16 + yRel * 8) * shade / 255) * 255);
                        aCtx.strokeStyle = `rgb(${Math.round(gVal * 0.50)}, ${gVal}, ${Math.round(gVal * 0.85 + 3)})`;
                        aCtx.lineWidth = 1.1 + rng() * 1.3;
                        aCtx.beginPath();
                        aCtx.moveTo(px + (rng() - 0.5) * 2.5, py + (rng() - 0.5) * 2.5);
                        aCtx.lineTo(nx2, ny2);
                        aCtx.stroke();

                        // Selective upper-bough snow cushions preserving deep dark evergreen underside contrast!
                        const isTopBough = (n % 4 === 0) && (kt > 0.22);
                        const normX = Math.round(clamp01(0.5 + side * 0.22 + (nx2 - px) * 0.015) * 255);
                        const normY = Math.round(clamp01((isTopBough ? 0.90 : 0.42) - (ny2 - py) * 0.012) * 255);
                        const swayB = Math.round(clamp01(swayWeight * (0.62 + kt * 0.38)) * 255);
                        const snowA = isTopBough ? clamp01(0.60 + rng() * 0.28) : 0.06;
                        dCtx.strokeStyle = `rgba(${normX}, ${normY}, ${swayB}, ${snowA.toFixed(2)})`;
                        dCtx.lineWidth = isTopBough ? 2.4 : 1.6;
                        dCtx.beginPath();
                        dCtx.moveTo(px, py);
                        dCtx.lineTo(nx2, ny2);
                        dCtx.stroke();
                    }
                }
            }
        }

        // Feathery organic pine leader tip + delicate crown snow cap
        const tipX = cx + lean;
        strokeLine(aCtx, tipX, topY + 22, tipX, topY - 8, 1.8, 'rgb(11, 18, 15)');
        for (let k = 0; k < 20; k++) {
            const kt = k / 19;
            const fy = lerp(topY + 24, topY - 8, kt);
            const ang = (rng() > 0.5 ? -1 : 1) * (0.45 + rng() * 0.85);
            const len = (1.0 - kt * 0.72) * (6 + rng() * 6);
            strokeLine(aCtx, tipX, fy, tipX + Math.sin(ang) * len, fy + Math.cos(ang) * len * 0.55, 1.2, 'rgb(12, 20, 16)');
            if (k % 2 === 0 || kt > 0.55) {
                strokeLine(dCtx, tipX, fy, tipX + Math.sin(ang) * len, fy + 1.5, 2.0, 'rgba(128, 232, 245, 0.72)');
            }
        }
    }

    // Soft organic dark mossy lakeside rock (no harsh flat low-poly grey triangles!)
    function drawOrganicRock(aCtx, dCtx, cx, cy, rx, ry, rot, rng, moonSide) {
        const pts = [];
        const n = 16;
        for (let i = 0; i < n; i++) {
            const ang = (i / n) * Math.PI * 2;
            const lump = 0.88 + Math.sin(ang * 3 + rot * 4) * 0.08 + (rng() - 0.5) * 0.12;
            const flatBottom = Math.sin(ang) > 0.30 ? 0.62 : 1.0;
            const x = Math.cos(ang) * rx * lump;
            const y = Math.sin(ang) * ry * lump * flatBottom;
            const ca = Math.cos(rot), sa = Math.sin(rot);
            pts.push([cx + x * ca - y * sa, cy + x * sa + y * ca]);
        }

        function path(ctx) {
            ctx.beginPath();
            const mx0 = (pts[n - 1][0] + pts[0][0]) * 0.5;
            const my0 = (pts[n - 1][1] + pts[0][1]) * 0.5;
            ctx.moveTo(mx0, my0);
            for (let i = 0; i < n; i++) {
                const next = pts[(i + 1) % n];
                ctx.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + next[0]) * 0.5, (pts[i][1] + next[1]) * 0.5);
            }
            ctx.closePath();
        }

        // Soft blurred ground-contact shadow so rocks sit firmly embedded (no pasted half-dome or harsh black ring!)
        aCtx.save();
        aCtx.filter = 'blur(6px)';
        aCtx.fillStyle = 'rgba(2, 5, 9, 0.32)';
        aCtx.beginPath();
        aCtx.ellipse(cx, cy + ry * 0.44, rx * 1.12, Math.max(2.5, ry * 0.34), rot * 0.3, 0, Math.PI * 2);
        aCtx.fill();
        aCtx.filter = 'none';
        aCtx.restore();

        path(aCtx);
        const mx = moonSide === 'left' ? -rx * 0.5 : rx * 0.5;
        const grad = aCtx.createRadialGradient(cx + mx, cy - ry * 0.5, rx * 0.1, cx, cy + ry * 0.2, Math.max(rx, ry) * 1.25);
        grad.addColorStop(0.0, 'rgb(20, 25, 31)');
        grad.addColorStop(0.55, 'rgb(11, 14, 18)');
        grad.addColorStop(1.0, 'rgb(4, 6, 8)');
        aCtx.fillStyle = grad;
        aCtx.fill();

        // Smooth rounded rock normal + zero sway + lush snow cap on upper surface
        dCtx.save();
        path(dCtx);
        dCtx.clip();
        const dg = dCtx.createLinearGradient(cx, cy - ry, cx, cy + ry * 0.55);
        dg.addColorStop(0.0, 'rgba(130, 244, 0, 0.95)');
        dg.addColorStop(0.45, 'rgba(130, 198, 0, 0.62)');
        dg.addColorStop(0.75, 'rgba(128, 128, 0, 0.08)');
        dg.addColorStop(1.0, 'rgba(128, 92, 0, 0.0)');
        dCtx.fillStyle = dg;
        dCtx.fillRect(cx - rx * 1.4, cy - ry * 1.4, rx * 2.8, ry * 2.8);
        dCtx.restore();
    }

    function drawGrassTuft(aCtx, dCtx, bx, by, count, maxH, spread, rng, tint) {
        tint = tint || [18, 22, 16];
        // Soft blurred root shadow anchoring grass naturally into the ground
        aCtx.save();
        aCtx.filter = 'blur(3px)';
        aCtx.fillStyle = 'rgba(3, 5, 6, 0.58)';
        aCtx.beginPath();
        aCtx.ellipse(bx, by + 1.5, spread * 0.58, Math.max(4, maxH * 0.09), 0, 0, Math.PI * 2);
        aCtx.fill();
        aCtx.filter = 'none';
        aCtx.restore();

        for (let i = 0; i < count; i++) {
            const ox = (rng() - 0.5) * spread;
            const h = maxH * (0.45 + rng() * 0.65);
            const curve = (rng() - 0.5) * h * 0.82;
            const lw = 1.0 + rng() * 1.7;
            const shade = 0.7 + rng() * 0.65;
            const x0 = bx + ox, y0 = by + (rng() - 0.3) * 5.0;
            const x1 = x0 + curve * 0.45, y1 = y0 - h * 0.58;
            const x2 = x0 + curve, y2 = y0 - h;

            const r = Math.round(tint[0] * shade), g = Math.round(tint[1] * shade), b = Math.round(tint[2] * shade);
            const bg = aCtx.createLinearGradient(x0, y0, x2, y2);
            bg.addColorStop(0.0, `rgba(${Math.round(r * 0.35)}, ${Math.round(g * 0.35)}, ${Math.round(b * 0.35)}, 0.18)`);
            bg.addColorStop(0.24, `rgba(${Math.round(r * 0.72)}, ${Math.round(g * 0.72)}, ${Math.round(b * 0.72)}, 0.86)`);
            bg.addColorStop(1.0, `rgba(${r}, ${g}, ${b}, 1.0)`);
            aCtx.strokeStyle = bg;
            aCtx.lineWidth = lw;
            aCtx.lineCap = 'round';
            aCtx.beginPath();
            aCtx.moveTo(x0, y0);
            aCtx.quadraticCurveTo(x1, y1, x2, y2);
            aCtx.stroke();

            const nx = Math.round(clamp01(0.5 + (curve / Math.max(1, h)) * 0.45) * 255);
            const dg = dCtx.createLinearGradient(x0, y0, x2, y2);
            dg.addColorStop(0.0, `rgba(${nx}, 150, 120, 0.0)`);
            dg.addColorStop(0.6, `rgba(${nx}, 190, 200, 0.25)`);
            dg.addColorStop(1.0, `rgba(${nx}, 225, 240, 0.45)`);
            dCtx.strokeStyle = dg;
            dCtx.lineWidth = lw + 0.8;
            dCtx.beginPath();
            dCtx.moveTo(x0, y0);
            dCtx.quadraticCurveTo(x1, y1, x2, y2);
            dCtx.stroke();

            if (rng() > 0.84) {
                aCtx.fillStyle = `rgb(${Math.min(255, r + 24)}, ${Math.min(255, g + 14)}, ${Math.min(255, b + 6)})`;
                aCtx.beginPath();
                aCtx.ellipse(x2, y2 + 3, 2.0, 5.8, curve * 0.015, 0, Math.PI * 2);
                aCtx.fill();
            }
        }
    }

    function drawShoreBush(aCtx, dCtx, cx, cy, rx, ry, rng, baseCol) {
        baseCol = baseCol || [24, 29, 20];
        // Grounded soft shadow beneath bush
        aCtx.save();
        aCtx.filter = 'blur(4px)';
        aCtx.fillStyle = 'rgba(3, 5, 6, 0.55)';
        aCtx.beginPath();
        aCtx.ellipse(cx, cy + ry * 0.55, rx * 0.96, ry * 0.26, 0, 0, Math.PI * 2);
        aCtx.fill();
        aCtx.filter = 'none';
        aCtx.restore();

        for (let i = 0; i < 165; i++) {
            const a = rng() * Math.PI * 2;
            const d = Math.sqrt(rng());
            const lx = cx + Math.cos(a) * rx * d;
            const ly = cy + Math.sin(a) * ry * d * 0.82 - (1 - d) * ry * 0.2;
            const rSize = 3.0 + rng() * 6.0;
            const s = 0.65 + (1.0 - (ly - (cy - ry)) / (ry * 2)) * 0.55 + rng() * 0.35;
            aCtx.fillStyle = `rgb(${Math.round(baseCol[0] * s)}, ${Math.round(baseCol[1] * s)}, ${Math.round(baseCol[2] * s)})`;
            aCtx.beginPath();
            aCtx.ellipse(lx, ly, rSize * 1.1, rSize * 0.70, rng() * Math.PI, 0, Math.PI * 2);
            aCtx.fill();

            const nx = Math.round(clamp01(0.5 + (lx - cx) / Math.max(1, rx) * 0.42) * 255);
            const ny = Math.round(clamp01(0.72 - (ly - cy) / Math.max(1, ry) * 0.34) * 255);
            const isTop = (ly < cy + ry * 0.05) ? clamp01(0.55 + (cy - ly) / Math.max(1, ry) * 0.42) : 0.14;
            dCtx.fillStyle = `rgba(${nx}, ${ny}, ${Math.round((0.30 + d * 0.45) * 255)}, ${isTop.toFixed(2)})`;
            dCtx.beginPath();
            dCtx.ellipse(lx, ly, rSize * 1.1, rSize * 0.70, 0, 0, Math.PI * 2);
            dCtx.fill();
        }
    }

    // Subtle organic mottled dark earth texture (NO polka dots!)
    function paintDarkEarthTexture(ctx, rng, x0, x1, y0, y1) {
        for (let i = 0; i < 45; i++) {
            const gx = lerp(x0, x1, rng());
            const gy = lerp(y0, y1, rng());
            const rad = 28 + rng() * 72;
            const dark = rng() > 0.5;
            const g = ctx.createRadialGradient(gx, gy, 2, gx, gy, rad);
            g.addColorStop(0.0, dark ? 'rgba(3, 5, 6, 0.35)' : 'rgba(20, 22, 20, 0.22)');
            g.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(gx - rad, gy - rad, rad * 2, rad * 2);
        }
    }

    // ========================================================================
    // 5. Left Foreground Sprite WITH FULL PARALLAX OVERSCAN BLEED
    //    Screen UV maps left edge x=-0.075, bottom y=-0.045
    //    Outer trees at x=0.06, 0.14 stay offscreen at rest & appear seamlessly on mouse-left!
    // ========================================================================
    function createLeftForeground(gl) {
        const W = 1024, H = 1024;
        const aCan = document.createElement('canvas'); aCan.width = W; aCan.height = H;
        const dCan = document.createElement('canvas'); dCan.width = W; dCan.height = H;
        const aCtx = aCan.getContext('2d');
        const dCtx = dCan.getContext('2d');
        const rng = createRng(777111);

        function drawShorePath(ctx) {
            ctx.beginPath();
            ctx.moveTo(0, H);
            ctx.lineTo(0, H * 0.72);
            ctx.bezierCurveTo(W * 0.12, H * 0.726, W * 0.24, H * 0.748, W * 0.36, H * 0.778);
            ctx.bezierCurveTo(W * 0.45, H * 0.802, W * 0.55, H * 0.818, W * 0.65, H * 0.838);
            ctx.bezierCurveTo(W * 0.75, H * 0.858, W * 0.81, H * 0.876, W * 0.785, H * 0.896);
            ctx.bezierCurveTo(W * 0.76, H * 0.916, W * 0.69, H * 0.920, W * 0.72, H * 0.946);
            ctx.bezierCurveTo(W * 0.75, H * 0.970, W * 0.86, H * 0.985, W * 0.96, H);
            ctx.lineTo(0, H);
            ctx.closePath();
        }

        // 2-stage soft blurred submerged shallow-water drop-off skirt (eliminates razor shore seam!)
        aCtx.save();
        aCtx.filter = 'blur(14px)';
        drawShorePath(aCtx);
        aCtx.fillStyle = 'rgba(4, 9, 14, 0.55)';
        aCtx.fill();
        aCtx.filter = 'blur(5px)';
        drawShorePath(aCtx);
        aCtx.fillStyle = 'rgba(8, 12, 13, 0.82)';
        aCtx.fill();
        aCtx.filter = 'none';
        aCtx.restore();

        drawShorePath(aCtx);
        const shoreGrad = aCtx.createLinearGradient(0, H * 0.72, 0, H);
        shoreGrad.addColorStop(0.0, 'rgba(15, 17, 16, 0.94)');
        shoreGrad.addColorStop(0.38, 'rgba(8, 10, 10, 1.0)');
        shoreGrad.addColorStop(1.0, 'rgba(3, 4, 5, 1.0)');
        aCtx.fillStyle = shoreGrad;
        aCtx.fill();

        aCtx.save();
        drawShorePath(aCtx);
        aCtx.clip();
        paintDarkEarthTexture(aCtx, rng, 0, W * 0.92, H * 0.72, H);
        aCtx.restore();

        // Smooth ground snow-drift mask (thick on upper bank, tapers smoothly to wet waterline!)
        dCtx.save();
        dCtx.filter = 'blur(6px)';
        drawShorePath(dCtx);
        const dShoreGrad = dCtx.createLinearGradient(0, H * 0.72, 0, H * 0.96);
        dShoreGrad.addColorStop(0.0, 'rgba(136, 226, 0, 0.78)');
        dShoreGrad.addColorStop(0.42, 'rgba(136, 212, 0, 0.52)');
        dShoreGrad.addColorStop(0.88, 'rgba(136, 172, 0, 0.08)');
        dShoreGrad.addColorStop(1.0, 'rgba(136, 160, 0, 0.0)');
        dCtx.fillStyle = dShoreGrad;
        dCtx.fill();
        dCtx.filter = 'none';
        dCtx.restore();

        // Low organic dark shore ledges breaking up water contact edge
        for (let i = 0; i < 16; i++) {
            const t = i / 15;
            drawOrganicRock(aCtx, dCtx, lerp(W * 0.30, W * 0.78, t) + (rng() - 0.5) * 18, lerp(H * 0.77, H * 0.875, t) + (rng() - 0.5) * 10, 9 + rng() * 14, 4 + rng() * 7, (rng() - 0.5) * 0.3, rng, 'right');
        }

        // Overscan outer forest pines (revealed smoothly when moving mouse far left!)
        drawOrganicSpruce(aCtx, dCtx, W * 0.045, H * 0.835, H * 0.68, W * 0.145, rng, { seed: 2.1, lean: 4, torchSide: 'right' });
        drawOrganicSpruce(aCtx, dCtx, W * 0.135, H * 0.825, H * 0.52, W * 0.115, rng, { seed: 8.5, lean: -3, torchSide: 'right' });
        // Hero visible left evergreens
        drawOrganicSpruce(aCtx, dCtx, W * 0.355, H * 0.815, H * 0.31, W * 0.082, rng, { seed: 1.7, lean: -5, torchSide: 'right' });
        drawOrganicSpruce(aCtx, dCtx, W * 0.225, H * 0.845, H * 0.76, W * 0.155, rng, { seed: 4.3, lean: 4, torchSide: 'right' });

        // Smooth mossy dark lakeside boulders (including wet boulder in water near tip!)
        drawOrganicRock(aCtx, dCtx, W * 0.855, H * 0.850, W * 0.044, H * 0.032, -0.06, rng, 'right');
        drawOrganicRock(aCtx, dCtx, W * 0.245, H * 0.885, W * 0.072, H * 0.040, -0.10, rng, 'right');
        drawOrganicRock(aCtx, dCtx, W * 0.505, H * 0.895, W * 0.034, H * 0.018, 0.08, rng, 'right');
        drawOrganicRock(aCtx, dCtx, W * 0.685, H * 0.880, W * 0.026, H * 0.014, -0.04, rng, 'right');

        // Bushes, reeds & wild grass around the torch
        drawShoreBush(aCtx, dCtx, W * 0.345, H * 0.845, W * 0.090, H * 0.062, rng, [26, 28, 17]);
        drawShoreBush(aCtx, dCtx, W * 0.245, H * 0.875, W * 0.070, H * 0.046, rng, [20, 22, 15]);
        drawShoreBush(aCtx, dCtx, W * 0.10, H * 0.865, W * 0.085, H * 0.052, rng, [16, 19, 14]);
        drawGrassTuft(aCtx, dCtx, W * 0.44, H * 0.86, 24, H * 0.078, W * 0.07, rng, [32, 28, 16]);
        drawGrassTuft(aCtx, dCtx, W * 0.56, H * 0.855, 32, H * 0.105, W * 0.11, rng, [34, 29, 16]);
        drawGrassTuft(aCtx, dCtx, W * 0.68, H * 0.865, 22, H * 0.085, W * 0.09, rng, [24, 22, 15]);
        drawGrassTuft(aCtx, dCtx, W * 0.36, H * 0.895, 24, H * 0.068, W * 0.08, rng, [26, 24, 15]);

        // Weathered wooden torch stake anchored in left shore bank
        const tbX = W * 0.468, tbY = H * 0.895;
        const thX = W * 0.488, thY = H * 0.692;
        aCtx.strokeStyle = 'rgb(34, 24, 16)'; aCtx.lineWidth = 7.0; aCtx.lineCap = 'round';
        aCtx.beginPath(); aCtx.moveTo(tbX, tbY); aCtx.lineTo(thX, thY); aCtx.stroke();
        aCtx.strokeStyle = 'rgb(68, 44, 22)'; aCtx.lineWidth = 2.4;
        aCtx.beginPath(); aCtx.moveTo(tbX + 1.6, tbY); aCtx.lineTo(thX + 1.4, thY); aCtx.stroke();
        aCtx.fillStyle = 'rgb(28, 18, 12)';
        aCtx.beginPath(); aCtx.ellipse(thX, thY + 4, 8.0, 13, 0.10, 0, Math.PI * 2); aCtx.fill();

        dCtx.strokeStyle = 'rgba(165, 190, 0, 0.05)'; dCtx.lineWidth = 8;
        dCtx.beginPath(); dCtx.moveTo(tbX, tbY); dCtx.lineTo(thX, thY); dCtx.stroke();

        return {
            albedoTex: createTextureFromCanvas(gl, aCan, true),
            dataTex: createTextureFromCanvas(gl, dCan, true),
            torchUV: { x: thX / W, y: 1.0 - (thY / H) }
        };
    }

    // ========================================================================
    // 6. Right Foreground Sprite WITH FULL PARALLAX OVERSCAN BLEED
    //    Includes continuous offscreen right bank & outer pines so mouse-right NEVER cuts off!
    // ========================================================================
    function createRightForeground(gl) {
        const W = 1024, H = 1024;
        const aCan = document.createElement('canvas'); aCan.width = W; aCan.height = H;
        const dCan = document.createElement('canvas'); dCan.width = W; dCan.height = H;
        const aCtx = aCan.getContext('2d');
        const dCtx = dCan.getContext('2d');
        const rng = createRng(888222);

        function drawRightShorePath(ctx) {
            ctx.beginPath();
            ctx.moveTo(W, H);
            ctx.lineTo(W, H * 0.725);
            ctx.bezierCurveTo(W * 0.86, H * 0.738, W * 0.70, H * 0.762, W * 0.54, H * 0.794);
            ctx.bezierCurveTo(W * 0.38, H * 0.824, W * 0.24, H * 0.854, W * 0.13, H * 0.878);
            ctx.bezierCurveTo(W * 0.065, H * 0.892, W * 0.075, H * 0.910, W * 0.16, H * 0.924);
            ctx.bezierCurveTo(W * 0.25, H * 0.940, W * 0.36, H * 0.972, W * 0.44, H);
            ctx.lineTo(W, H);
            ctx.closePath();
        }

        // 2-stage soft blurred submerged shallow-water drop-off skirt
        aCtx.save();
        aCtx.filter = 'blur(14px)';
        drawRightShorePath(aCtx);
        aCtx.fillStyle = 'rgba(4, 9, 14, 0.55)';
        aCtx.fill();
        aCtx.filter = 'blur(5px)';
        drawRightShorePath(aCtx);
        aCtx.fillStyle = 'rgba(7, 11, 14, 0.82)';
        aCtx.fill();
        aCtx.filter = 'none';
        aCtx.restore();

        drawRightShorePath(aCtx);
        const sGrad = aCtx.createLinearGradient(0, H * 0.73, 0, H);
        sGrad.addColorStop(0.0, 'rgba(14, 18, 22, 0.94)');
        sGrad.addColorStop(0.40, 'rgba(7, 10, 13, 1.0)');
        sGrad.addColorStop(1.0, 'rgba(3, 5, 7, 1.0)');
        aCtx.fillStyle = sGrad;
        aCtx.fill();

        aCtx.save();
        drawRightShorePath(aCtx);
        aCtx.clip();
        paintDarkEarthTexture(aCtx, rng, W * 0.08, W, H * 0.73, H);
        aCtx.restore();

        dCtx.save();
        dCtx.filter = 'blur(6px)';
        drawRightShorePath(dCtx);
        const drGrad = dCtx.createLinearGradient(0, H * 0.725, 0, H * 0.96);
        drGrad.addColorStop(0.0, 'rgba(116, 228, 0, 0.78)');
        drGrad.addColorStop(0.44, 'rgba(116, 212, 0, 0.54)');
        drGrad.addColorStop(0.88, 'rgba(116, 174, 0, 0.08)');
        drGrad.addColorStop(1.0, 'rgba(116, 160, 0, 0.0)');
        dCtx.fillStyle = drGrad;
        dCtx.fill();
        dCtx.filter = 'none';
        dCtx.restore();

        for (let i = 0; i < 18; i++) {
            const t = i / 17;
            drawOrganicRock(aCtx, dCtx, lerp(W * 0.12, W * 0.80, t) + (rng() - 0.5) * 16, lerp(H * 0.892, H * 0.768, t) + (rng() - 0.5) * 10, 8 + rng() * 14, 4 + rng() * 7, (rng() - 0.5) * 0.3, rng, 'left');
        }

        // Overscan far-right outer evergreens (revealed seamlessly on mouse-right!)
        drawOrganicSpruce(aCtx, dCtx, W * 0.965, H * 0.835, H * 0.62, W * 0.135, rng, { seed: 3.3, lean: -4, torchSide: 'left' });
        drawOrganicSpruce(aCtx, dCtx, W * 0.865, H * 0.825, H * 0.48, W * 0.115, rng, { seed: 7.7, lean: 3, torchSide: 'left' });
        // Companion right-side evergreen
        drawOrganicSpruce(aCtx, dCtx, W * 0.765, H * 0.815, H * 0.52, W * 0.118, rng, { seed: 6.4, lean: -4, torchSide: 'left' });

        // Smooth mossy dark boulders (NO flat grey triangle facets!)
        drawOrganicRock(aCtx, dCtx, W * 0.545, H * 0.825, W * 0.072, H * 0.044, -0.10, rng, 'left');
        drawOrganicRock(aCtx, dCtx, W * 0.625, H * 0.885, W * 0.038, H * 0.022, 0.08, rng, 'left');
        drawOrganicRock(aCtx, dCtx, W * 0.335, H * 0.890, W * 0.030, H * 0.017, -0.05, rng, 'left');

        // Grass tufts & low bushes along right promontory
        drawShoreBush(aCtx, dCtx, W * 0.435, H * 0.835, W * 0.064, H * 0.042, rng, [16, 22, 20]);
        drawShoreBush(aCtx, dCtx, W * 0.88, H * 0.855, W * 0.075, H * 0.048, rng, [14, 19, 18]);
        drawGrassTuft(aCtx, dCtx, W * 0.28, H * 0.848, 30, H * 0.085, W * 0.11, rng, [16, 23, 21]);
        drawGrassTuft(aCtx, dCtx, W * 0.42, H * 0.828, 26, H * 0.078, W * 0.10, rng, [16, 22, 20]);
        drawGrassTuft(aCtx, dCtx, W * 0.52, H * 0.818, 20, H * 0.064, W * 0.08, rng, [14, 20, 19]);
        drawGrassTuft(aCtx, dCtx, W * 0.19, H * 0.878, 16, H * 0.050, W * 0.07, rng, [14, 19, 18]);

        // Soft snow-drift bed & overlapping foreground grass blades around Christmas Tree trunk landing spot
        dCtx.save();
        dCtx.filter = 'blur(14px)';
        const driftG = dCtx.createRadialGradient(W * 0.63, H * 0.868, W * 0.015, W * 0.63, H * 0.868, W * 0.145);
        driftG.addColorStop(0.0, 'rgba(128, 224, 0, 0.68)');
        driftG.addColorStop(0.55, 'rgba(128, 208, 0, 0.42)');
        driftG.addColorStop(1.0, 'rgba(128, 180, 0, 0.0)');
        dCtx.fillStyle = driftG;
        dCtx.fillRect(W * 0.46, H * 0.78, W * 0.34, H * 0.18);
        dCtx.filter = 'none';
        dCtx.restore();
        drawGrassTuft(aCtx, dCtx, W * 0.63, H * 0.878, 24, H * 0.052, W * 0.15, rng, [16, 22, 18]);

        return {
            albedoTex: createTextureFromCanvas(gl, aCan, true),
            dataTex: createTextureFromCanvas(gl, dCan, true)
        };
    }

    // ========================================================================
    // 7. Dedicated Christmas Tree Texture Pair (uses Nano Banana image Data URI
    //    from js/christmas_assets.js, with instant botanical fir fallback!)
    // ========================================================================
    function buildChristmasTreeDataCanvas(imgOrCanvas, W, H) {
        const tmp = document.createElement('canvas'); tmp.width = W; tmp.height = H;
        const tCtx = tmp.getContext('2d');
        tCtx.drawImage(imgOrCanvas, 0, 0, W, H);
        const src = tCtx.getImageData(0, 0, W, H);
        const dCan = document.createElement('canvas'); dCan.width = W; dCan.height = H;
        const dCtx = dCan.getContext('2d');
        const dst = dCtx.createImageData(W, H);

        // Pass 1: generous multi-radius vertical alpha + green-shelf upper bough detection
        const rawSnow = new Float32Array(W * H);
        for (let y = 0; y < H; y++) {
            const vTop = 1.0 - y / H; // 0 bottom, 1 top
            for (let x = 0; x < W; x++) {
                const i = (y * W + x) * 4;
                const a = src.data[i + 3];
                if (a < 8) continue;

                const aUp2 = y >= 2 ? src.data[((y - 2) * W + x) * 4 + 3] : 0;
                const aUp5 = y >= 5 ? src.data[((y - 5) * W + x) * 4 + 3] : 0;
                const aUp9 = y >= 9 ? src.data[((y - 9) * W + x) * 4 + 3] : 0;
                const edgeShelf = clamp01(
                    ((a - aUp2) * 0.45 + (a - aUp5) * 0.35 + (a - aUp9) * 0.25) / 145.0
                );

                // Detect upward-facing bright evergreen bough tiers inside silhouette
                const r = src.data[i + 0] / 255.0;
                const g = src.data[i + 1] / 255.0;
                const b = src.data[i + 2] / 255.0;
                const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
                let lumUp = lum;
                if (y >= 4) {
                    const iu = ((y - 4) * W + x) * 4;
                    if (src.data[iu + 3] > 20) {
                        lumUp = (0.2126 * src.data[iu] + 0.7152 * src.data[iu + 1] + 0.0722 * src.data[iu + 2]) / 255.0;
                    }
                }
                const greenDominance = clamp01((g - Math.max(r, b) * 0.86) * 4.5);
                const innerShelf = clamp01((lum - lumUp) * 3.8) * greenDominance;
                // Exclude saturated red/orange ornaments from receiving heavy snow mask
                const isRedOrnament = smoothstep(0.10, 0.26, r - g * 1.15);

                const baseSnow = clamp01(edgeShelf * 0.96 + innerShelf * 0.85 + (vTop > 0.14 ? 0.18 * greenDominance : 0.0));
                rawSnow[y * W + x] = baseSnow * (1.0 - isRedOrnament * 0.88);
            }
        }

        // Pass 2: 3x3 smoothing for soft, fluffy pillowy snow cushions
        for (let y = 0; y < H; y++) {
            const vTop = 1.0 - y / H;
            for (let x = 0; x < W; x++) {
                const i = (y * W + x) * 4;
                const a = src.data[i + 3];
                if (a < 8) continue;

                let sum = 0, cnt = 0;
                for (let dy = -1; dy <= 1; dy++) {
                    const yy = y + dy;
                    if (yy < 0 || yy >= H) continue;
                    for (let dx = -1; dx <= 1; dx++) {
                        const xx = x + dx;
                        if (xx < 0 || xx >= W) continue;
                        sum += rawSnow[yy * W + xx];
                        cnt++;
                    }
                }
                const smoothSnow = clamp01((sum / cnt) * 1.12);
                const aL = x > 2 ? src.data[(y * W + (x - 3)) * 4 + 3] : 0;
                const aR = x < W - 3 ? src.data[(y * W + (x + 3)) * 4 + 3] : 0;
                const nx = clamp01(0.5 + (aL - aR) / 480.0);
                const ny = clamp01(0.48 + smoothSnow * 0.48);
                const sway = clamp01(Math.pow(vTop, 1.35) * 0.90);

                dst.data[i + 0] = Math.round(nx * 255);
                dst.data[i + 1] = Math.round(ny * 255);
                dst.data[i + 2] = Math.round(sway * 255);
                dst.data[i + 3] = Math.round(smoothSnow * 255);
            }
        }
        dCtx.putImageData(dst, 0, 0);
        return { albedoCanvas: tmp, dataCanvas: dCan };
    }

    function createChristmasTree(gl) {
        const W = 512, H = 682;
        // Immediate synchronous fallback evergreen fir so frame 1 is always rich
        const fbA = document.createElement('canvas'); fbA.width = W; fbA.height = H;
        const fbD = document.createElement('canvas'); fbD.width = W; fbD.height = H;
        const rng = createRng(12252026);
        drawOrganicSpruce(fbA.getContext('2d'), fbD.getContext('2d'), W * 0.5, H * 0.94, H * 0.86, W * 0.42, rng, { seed: 12.25, torchSide: 'left' });

        const albedoTex = createTextureFromCanvas(gl, fbA, true);
        const dataTex = createTextureFromCanvas(gl, fbD, true);

        const xmas = { albedoTex, dataTex, loaded: false };
        const assets = window.NightSkyChristmasAssets;
        if (assets && assets.treeDataURI) {
            const img = new Image();
            img.onload = function () {
                const pair = buildChristmasTreeDataCanvas(img, W, H);
                uploadCanvasToTexture(gl, albedoTex, pair.albedoCanvas, true);
                uploadCanvasToTexture(gl, dataTex, pair.dataCanvas, true);
                xmas.loaded = true;
            };
            img.src = assets.treeDataURI;
        }
        return xmas;
    }

    // ========================================================================
    // 8. 4-Frame Crisp Vector Santa Sleigh & 4 Reindeer Silhouette Atlas (1024×128)
    //    Each frame is 256×128 facing RIGHT (+X)
    // ========================================================================
    function createSantaAtlas(gl) {
        const FW = 256, FH = 128, FRAMES = 4;
        const can = document.createElement('canvas');
        can.width = FW * FRAMES;
        can.height = FH;
        const ctx = can.getContext('2d');
        ctx.clearRect(0, 0, can.width, can.height);

        function drawReindeer(ox, oy, sc, phase, isLead) {
            ctx.save();
            ctx.translate(ox, oy);
            ctx.scale(sc, sc);
            ctx.fillStyle = '#ffffff';
            ctx.strokeStyle = '#ffffff';
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';

            const bob = Math.sin(phase) * 2.5;
            ctx.translate(0, bob);

            // Body
            ctx.beginPath();
            ctx.ellipse(0, 0, 14, 5.8, -0.05, 0, Math.PI * 2);
            ctx.fill();
            // Neck & chest
            ctx.beginPath();
            ctx.moveTo(8, -2);
            ctx.lineTo(15, -13);
            ctx.lineTo(20, -11);
            ctx.lineTo(13, 3);
            ctx.closePath();
            ctx.fill();
            // Head & muzzle
            ctx.beginPath();
            ctx.ellipse(21, -13, 6.2, 3.6, 0.12, 0, Math.PI * 2);
            ctx.fill();
            // Ears
            ctx.beginPath(); ctx.ellipse(16, -17, 2.2, 3.6, -0.5, 0, Math.PI * 2); ctx.fill();
            // Antlers
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(18, -16); ctx.lineTo(14, -26); ctx.lineTo(11, -24);
            ctx.moveTo(15, -22); ctx.lineTo(19, -27);
            ctx.moveTo(20, -16); ctx.lineTo(20, -25); ctx.lineTo(24, -27);
            ctx.stroke();
            // Tail
            ctx.beginPath(); ctx.moveTo(-13, -1); ctx.lineTo(-18, -4); ctx.lineTo(-15, 2); ctx.closePath(); ctx.fill();

            // Animated galloping legs!
            const fAng = Math.sin(phase) * 0.72;
            const bAng = -Math.sin(phase + 0.45) * 0.75;
            ctx.lineWidth = 2.6;
            // Front pair
            ctx.beginPath(); ctx.moveTo(10, 3); ctx.lineTo(10 + Math.cos(0.95 - fAng) * 14, 3 + Math.sin(0.95 - fAng) * 14); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(8, 3); ctx.lineTo(8 + Math.cos(1.3 - fAng * 0.85) * 13, 3 + Math.sin(1.3 - fAng * 0.85) * 13); ctx.stroke();
            // Hind pair
            ctx.beginPath(); ctx.moveTo(-10, 3); ctx.lineTo(-10 + Math.cos(2.15 + bAng) * 14, 3 + Math.sin(2.15 + bAng) * 14); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(-8, 3); ctx.lineTo(-8 + Math.cos(1.85 + bAng * 0.85) * 13, 3 + Math.sin(1.85 + bAng * 0.85) * 13); ctx.stroke();

            // Mark Rudolph's nose subtly in blue channel? Better: shader places Rudolph glow cleanly at lead nose!
            if (isLead) {
                ctx.fillStyle = 'rgba(255, 190, 190, 1.0)';
                ctx.beginPath(); ctx.arc(27, -12.5, 2.0, 0, Math.PI * 2); ctx.fill();
            }
            ctx.restore();
        }

        for (let f = 0; f < FRAMES; f++) {
            const bx = f * FW;
            const phase = (f / FRAMES) * Math.PI * 2;
            ctx.save();
            ctx.translate(bx, 0);
            ctx.fillStyle = '#ffffff';
            ctx.strokeStyle = '#ffffff';
            ctx.lineCap = 'round';

            // Sleigh runners (vintage curled front!)
            ctx.lineWidth = 2.8;
            ctx.beginPath();
            ctx.moveTo(20, 90);
            ctx.lineTo(78, 90);
            ctx.bezierCurveTo(90, 90, 95, 78, 86, 74);
            ctx.stroke();
            // Runner struts
            ctx.lineWidth = 2.2;
            ctx.beginPath(); ctx.moveTo(32, 90); ctx.lineTo(34, 80); ctx.moveTo(68, 90); ctx.lineTo(70, 80); ctx.stroke();

            // Ornate curved sleigh body
            ctx.beginPath();
            ctx.moveTo(22, 82);
            ctx.lineTo(76, 82);
            ctx.bezierCurveTo(84, 72, 80, 62, 68, 65);
            ctx.bezierCurveTo(58, 67, 50, 70, 42, 64);
            ctx.bezierCurveTo(32, 54, 18, 56, 20, 70);
            ctx.closePath();
            ctx.fill();

            // Overflowing gift sack behind Santa
            ctx.beginPath(); ctx.ellipse(35, 58, 12, 11, -0.25, 0, Math.PI * 2); ctx.fill();
            // Santa torso & shoulders
            ctx.beginPath(); ctx.ellipse(54, 58, 9.5, 11, 0.14, 0, Math.PI * 2); ctx.fill();
            // Santa head & hat with pom-pom streaming back
            ctx.beginPath(); ctx.arc(57, 44, 5.5, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.moveTo(52, 42); ctx.lineTo(62, 42); ctx.lineTo(46, 33); ctx.closePath(); ctx.fill();
            ctx.beginPath(); ctx.arc(45, 33, 2.2, 0, Math.PI * 2); ctx.fill();

            // Delicate harness reins connecting sleigh to reindeer team
            ctx.lineWidth = 1.25;
            ctx.beginPath();
            ctx.moveTo(61, 56);
            ctx.quadraticCurveTo(106, 68, 134, 62);
            ctx.lineTo(212, 56);
            ctx.moveTo(76, 72);
            ctx.quadraticCurveTo(108, 76, 134, 66);
            ctx.lineTo(212, 60);
            ctx.stroke();

            // 4 Reindeer in staggered dynamic formation (Lead Rudolph far right!)
            drawReindeer(126, 72, 0.72, phase + 0.0, false);
            drawReindeer(152, 66, 0.74, phase + 1.5, false);
            drawReindeer(182, 62, 0.75, phase + 3.0, false);
            drawReindeer(214, 57, 0.78, phase + 4.4, true);

            ctx.restore();
        }
        return createTextureFromCanvas(gl, can, true);
    }

    // ========================================================================
    // 9. Distant Terraced Alpine Valley Village Texture (512×160 RGBA8)
    //    NO flat dark horizontal baseline bar — individual snow-roofed chalets,
    //    winding hillside lamps & pines nestle directly INTO the mountain valley!
    //    Channel packing (un-premultiplied, flipY -> v=0 base, v=1 upper slope):
    //      R: Timber/stone chalet & conifer albedo (28..72)
    //      G: Roof snow-cap & local snow-mound mask (0..255)
    //      B: Warm window & hillside lane lamp emissive mask (0..255, ~26–30 spots)
    //      A: Soft silhouette opacity (0 everywhere between clusters!)
    // ========================================================================
    function createDistantHamletTexture(gl) {
        const W = 512, H = 160;
        const rng = createRng(827361);

        const silCan = document.createElement('canvas'); silCan.width = W; silCan.height = H;
        const snowCan = document.createElement('canvas'); snowCan.width = W; snowCan.height = H;
        const emitCan = document.createElement('canvas'); emitCan.width = W; emitCan.height = H;
        const sCtx = silCan.getContext('2d');
        const nCtx = snowCan.getContext('2d');
        const eCtx = emitCan.getContext('2d');

        function drawPine(x, baseY, h, w) {
            sCtx.fillStyle = 'rgb(30,30,30)';
            const tiers = 5;
            for (let t = 0; t < tiers; t++) {
                const frac = t / tiers;
                const ty = baseY - h * (0.18 + frac * 0.80);
                const tw = w * (1.0 - frac * 0.72);
                const th = h * 0.34;
                sCtx.beginPath();
                sCtx.moveTo(x, ty - th * 0.5);
                sCtx.lineTo(x - tw * 0.5, ty + th * 0.5);
                sCtx.lineTo(x + tw * 0.5, ty + th * 0.5);
                sCtx.closePath();
                sCtx.fill();

                nCtx.strokeStyle = 'rgb(190,190,190)';
                nCtx.lineWidth = 1.5;
                nCtx.beginPath();
                nCtx.moveTo(x - tw * 0.38, ty + th * 0.24);
                nCtx.lineTo(x, ty - th * 0.44);
                nCtx.lineTo(x + tw * 0.38, ty + th * 0.24);
                nCtx.stroke();
            }
            sCtx.fillRect(x - 1, baseY - h * 0.20, 2, h * 0.20);
        }

        function drawChalet(x, baseY, w, wallH, roofH, shade, windows) {
            // Soft tiny snowbank cushion right under chalet foundation (blends into mountain slope!)
            const sg = nCtx.createRadialGradient(x + w * 0.5, baseY + 1, 2, x + w * 0.5, baseY + 1, w * 0.82);
            sg.addColorStop(0.0, 'rgba(215,215,215,0.85)');
            sg.addColorStop(1.0, 'rgba(215,215,215,0.0)');
            nCtx.fillStyle = sg;
            nCtx.fillRect(x - w * 0.4, baseY - 4, w * 1.8, 12);

            // Warm timber / stone chalet body
            sCtx.fillStyle = `rgb(${shade},${shade},${shade})`;
            sCtx.fillRect(x, baseY - wallH, w, wallH);

            // Steep pitched alpine/nordic gable roof
            sCtx.fillStyle = `rgb(${Math.max(24, shade - 10)},${Math.max(24, shade - 10)},${Math.max(24, shade - 10)})`;
            sCtx.beginPath();
            sCtx.moveTo(x - 2.5, baseY - wallH + 1);
            sCtx.lineTo(x + w * 0.5, baseY - wallH - roofH);
            sCtx.lineTo(x + w + 2.5, baseY - wallH + 1);
            sCtx.closePath();
            sCtx.fill();

            // Heavy winter snow blanket on roof slopes
            nCtx.strokeStyle = 'rgb(245,245,245)';
            nCtx.lineWidth = 3.0;
            nCtx.lineCap = 'round';
            nCtx.lineJoin = 'round';
            nCtx.beginPath();
            nCtx.moveTo(x - 2.0, baseY - wallH + 0.5);
            nCtx.lineTo(x + w * 0.5, baseY - wallH - roofH + 0.5);
            nCtx.lineTo(x + w + 2.0, baseY - wallH + 0.5);
            nCtx.stroke();

            // Crisp warm glowing windows (2x2 to 3x2 px)
            for (const win of windows) {
                const wx = Math.round(x + w * win.fx);
                const wy = Math.round(baseY - wallH * win.fy);
                const b = Math.round(win.b);
                eCtx.fillStyle = `rgb(${b},${b},${b})`;
                eCtx.fillRect(wx, wy, win.w || 2, win.h || 2);
            }
        }

        function drawLamp(x, y, b) {
            const v = Math.round(b);
            eCtx.fillStyle = `rgb(${v},${v},${v})`;
            eCtx.fillRect(Math.round(x), Math.round(y), 2, 2);
        }

        // --- Scattered alpine conifers tucked naturally around all 3 terraced tiers ---
        const pines = [
            // Lower edges & gaps
            [52, 146, 20, 9], [68, 140, 24, 11], [108, 134, 18, 8], [156, 138, 22, 10],
            [202, 136, 19, 9], [268, 140, 23, 10], [326, 134, 18, 8], [382, 139, 24, 11],
            [438, 145, 22, 10], [454, 148, 17, 8],
            // Mid valley pockets
            [118, 116, 20, 9], [164, 108, 23, 10], [218, 112, 18, 8], [284, 110, 21, 9],
            [338, 112, 19, 9], [392, 118, 22, 10], [362, 104, 16, 7],
            // Upper valley fold framing
            [158, 84, 17, 8], [202, 78, 19, 8], [296, 80, 18, 8], [336, 88, 16, 7],
            [224, 70, 15, 7], [272, 72, 15, 7]
        ];
        for (const p of pines) drawPine(p[0], p[1], p[2], p[3]);

        // --- Tier 3: Upper Valley-Fold Outliers (smaller, climbing gently into saddle) ---
        drawChalet(170, 84, 14, 7, 5, 58, [{ fx: 0.35, fy: 0.60, b: 175 }]);
        drawChalet(210, 76, 16, 8, 6, 62, [{ fx: 0.28, fy: 0.58, b: 195 }, { fx: 0.66, fy: 0.58, b: 145 }]);
        drawChalet(274, 78, 15, 8, 6, 60, [{ fx: 0.36, fy: 0.62, b: 185 }]);
        drawChalet(314, 86, 13, 7, 5, 56, [{ fx: 0.34, fy: 0.58, b: 165 }]);

        // --- Tier 2: Mid Mountain-Valley Pocket (terraced chalets + slender chapel spire) ---
        drawChalet(122, 114, 20, 10, 7, 54, [{ fx: 0.28, fy: 0.62, b: 205 }, { fx: 0.64, fy: 0.62, b: 155 }]);
        drawChalet(170, 106, 22, 11, 8, 64, [{ fx: 0.22, fy: 0.64, b: 225, w: 3 }, { fx: 0.66, fy: 0.58, b: 170 }]);
        drawChalet(200, 116, 19, 10, 7, 52, [{ fx: 0.35, fy: 0.60, b: 190 }]);

        // Understated mountain valley chapel (nave y=96..112, steeple tip y=64)
        sCtx.fillStyle = 'rgb(48,48,48)';
        sCtx.fillRect(237, 96, 18, 16);
        sCtx.beginPath();
        sCtx.moveTo(234, 97); sCtx.lineTo(246, 82); sCtx.lineTo(258, 97);
        sCtx.closePath(); sCtx.fill();
        sCtx.fillRect(243, 78, 6, 16);
        sCtx.beginPath();
        sCtx.moveTo(242, 79); sCtx.lineTo(246, 64); sCtx.lineTo(250, 79);
        sCtx.closePath(); sCtx.fill();
        nCtx.strokeStyle = 'rgb(240,240,240)'; nCtx.lineWidth = 2.4;
        nCtx.beginPath(); nCtx.moveTo(235, 96); nCtx.lineTo(246, 83); nCtx.lineTo(257, 96); nCtx.stroke();
        eCtx.fillStyle = 'rgb(245,245,245)'; eCtx.fillRect(245, 101, 2, 3);
        eCtx.fillStyle = 'rgb(195,195,195)'; eCtx.fillRect(241, 103, 2, 2); eCtx.fillRect(249, 103, 2, 2);

        drawChalet(288, 108, 22, 11, 8, 66, [{ fx: 0.24, fy: 0.62, b: 235 }, { fx: 0.66, fy: 0.62, b: 180 }]);
        drawChalet(340, 114, 19, 10, 7, 56, [{ fx: 0.30, fy: 0.60, b: 210 }]);
        drawChalet(376, 118, 20, 10, 7, 52, [{ fx: 0.26, fy: 0.62, b: 195 }, { fx: 0.66, fy: 0.62, b: 150 }]);

        // --- Tier 1: Lower Mountain-Foot Fan (curved, staggered — ZERO flat bar!) ---
        drawChalet(62,  144, 20, 10, 7, 50, [{ fx: 0.26, fy: 0.62, b: 220 }, { fx: 0.64, fy: 0.62, b: 165 }]);
        drawChalet(116, 136, 25, 12, 9, 68, [{ fx: 0.20, fy: 0.64, b: 250, w: 3 }, { fx: 0.64, fy: 0.58, b: 175 }]);
        drawChalet(166, 142, 18, 9,  7, 46, [{ fx: 0.36, fy: 0.60, b: 190 }]);
        drawChalet(214, 134, 26, 13, 10, 70, [{ fx: 0.18, fy: 0.66, b: 245, w: 3 }, { fx: 0.54, fy: 0.62, b: 205 }, { fx: 0.76, fy: 0.62, b: 145 }]);
        drawChalet(276, 142, 22, 11, 8, 58, [{ fx: 0.26, fy: 0.62, b: 230 }, { fx: 0.66, fy: 0.64, b: 160 }]);
        drawChalet(336, 138, 24, 12, 9, 62, [{ fx: 0.24, fy: 0.62, b: 240 }, { fx: 0.66, fy: 0.60, b: 175 }]);
        drawChalet(398, 144, 20, 10, 7, 48, [{ fx: 0.32, fy: 0.62, b: 215 }, { fx: 0.68, fy: 0.60, b: 155 }]);

        // --- Winding hillside switchback lane lamps (climbing from foot into valley pocket) ---
        drawLamp(150, 132, 205);
        drawLamp(190, 124, 195);
        drawLamp(228, 118, 220);
        drawLamp(266, 122, 200);
        drawLamp(312, 128, 190);
        drawLamp(258, 94,  180);
        drawLamp(234, 84,  165);

        // Pack into raw RGBA8 Uint8Array flipped vertically so v=0 is bottom foothill base!
        const silD = sCtx.getImageData(0, 0, W, H).data;
        const snoD = nCtx.getImageData(0, 0, W, H).data;
        const emiD = eCtx.getImageData(0, 0, W, H).data;
        const out = new Uint8Array(W * H * 4);

        for (let y = 0; y < H; y++) {
            const dstY = H - 1 - y;
            const bottomFade = y > 148 ? clamp01(1.0 - (y - 148) / 11.0) : 1.0;
            for (let x = 0; x < W; x++) {
                const si = (y * W + x) * 4;
                const di = (dstY * W + x) * 4;
                const endFade = x < 42 ? smoothstep(10, 42, x) : (x > W - 42 ? smoothstep(W - 10, W - 42, x) : 1.0);
                const silA = silD[si + 3] / 255.0;
                const emiVal = emiD[si];
                const snoVal = snoD[si] * (snoD[si + 3] / 255.0);
                const finalA = clamp01(Math.max(silA, emiVal > 0 ? 0.90 : 0.0) * bottomFade * endFade);

                out[di + 0] = silD[si];
                out[di + 1] = Math.round(clamp01(snoVal / 255.0) * 255);
                out[di + 2] = Math.round(clamp01((emiVal / 255.0) * endFade * (0.93 + rng() * 0.07)) * 255);
                out[di + 3] = Math.round(finalA * 255);
            }
        }
        return createTexture2D(gl, W, H, out, gl.CLAMP_TO_EDGE, gl.CLAMP_TO_EDGE, gl.LINEAR);
    }

    window.NightSkyTextures = {
        buildAll: function (gl) {
            const cloudTex = createCloudNoiseTexture(gl);
            const moonTex = createMoonTexture(gl);
            const mountainTex = createMountainTexture(gl);
            const leftFg = createLeftForeground(gl);
            const rightFg = createRightForeground(gl);
            const xmasTree = createChristmasTree(gl);
            const santaTex = createSantaAtlas(gl);
            const hamletTex = createDistantHamletTexture(gl);

            const audioData = new Uint8Array(64);
            const audioTex = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, audioTex);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 64, 1, 0, gl.RED, gl.UNSIGNED_BYTE, audioData);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

            return { cloudTex, moonTex, mountainTex, leftFg, rightFg, xmasTree, santaTex, hamletTex, audioTex };
        }
    };
})();
