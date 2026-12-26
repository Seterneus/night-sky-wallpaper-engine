/* ============================================================================
 * Night Sky — Procedural GPU Texture & Foreground Asset Generator (v2.0)
 * Generates tileable volumetric cloud noise, lunar surface albedo/craters,
 * asymmetric 4-layer alpine mountain heightfields + slopes, and high-detail
 * normal-mapped foreground shoreline/evergreen/rock/grass/bush textures.
 * Zero external dependencies; works cleanly over file:/// in Wallpaper Engine.
 * ============================================================================ */
(function () {
    'use strict';

    // Deterministic seeded PRNG (Mulberry32)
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

    function clamp01(v) {
        return v < 0 ? 0 : (v > 1 ? 1 : v);
    }

    function smoothstep(e0, e1, x) {
        const t = clamp01((x - e0) / (e1 - e0));
        return t * t * (3 - 2 * t);
    }

    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    // Tileable integer hash for periodic 2D noise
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
        const ix = Math.floor(x);
        const iy = Math.floor(y);
        const fx = x - ix;
        const fy = y - iy;
        const sx = fx * fx * (3 - 2 * fx);
        const sy = fy * fy * (3 - 2 * fy);
        const a = hash2i(ix, iy, period, seed);
        const b = hash2i(ix + 1, iy, period, seed);
        const c = hash2i(ix, iy + 1, period, seed);
        const d = hash2i(ix + 1, iy + 1, period, seed);
        return lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
    }

    function fbmTileable(u, v, basePeriod, octaves, seed, lacunarity, gain) {
        let sum = 0;
        let amp = 0.5;
        let norm = 0;
        let p = basePeriod;
        for (let i = 0; i < octaves; i++) {
            sum += amp * valueNoiseTileable(u, v, p, seed + i * 97);
            norm += amp;
            amp *= (gain || 0.5);
            p = Math.round(p * (lacunarity || 2));
        }
        return sum / norm;
    }

    // Tileable Worley cellular distance (returns 1 - minDist for billowy clouds)
    function worleyTileable(u, v, cells, seed) {
        const x = u * cells;
        const y = v * cells;
        const ix = Math.floor(x);
        const iy = Math.floor(y);
        let minDist2 = 10.0;
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                const cx = ix + dx;
                const cy = iy + dy;
                const jx = hash2i(cx, cy, cells, seed);
                const jy = hash2i(cx, cy, cells, seed + 7919);
                const px = cx + jx - x;
                const py = cy + jy - y;
                const d2 = px * px + py * py;
                if (d2 < minDist2) minDist2 = d2;
            }
        }
        return clamp01(1.0 - Math.sqrt(minDist2));
    }

    // 1D smooth value noise
    function hash1(i, seed) {
        let h = Math.imul(i | 0, 374761393) ^ Math.imul(seed | 0, 668265263);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    }

    function noise1(x, seed) {
        const i = Math.floor(x);
        const f = x - i;
        const s = f * f * (3 - 2 * f);
        return lerp(hash1(i, seed), hash1(i + 1, seed), s);
    }

    function ridged1(x, octaves, seed) {
        let sum = 0;
        let amp = 0.5;
        let freq = 1.0;
        let norm = 0;
        let weight = 1.0;
        for (let i = 0; i < octaves; i++) {
            let n = 1.0 - Math.abs(noise1(x * freq, seed + i * 53) * 2.0 - 1.0);
            n = n * n * weight;
            weight = clamp01(n * 1.85);
            sum += n * amp;
            norm += amp;
            freq *= 2.13;
            amp *= 0.52;
        }
        return sum / norm;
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

    function createTextureFromCanvas(gl, canvas, flipY) {
        const tex = gl.createTexture();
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

    // ========================================================================
    // 1. Tileable 256×256 Volumetric Cloud & Multi-Use Noise Texture
    //    R: Billowy Perlin-Worley cloud shape
    //    G: Wispy high-freq cloud erosion detail
    //    B: Smooth fBm (water wavelets, aurora modulation, drifting mist)
    //    A: High-freq grain / sparkle / anti-banding dither
    // ========================================================================
    function createCloudNoiseTexture(gl) {
        const S = 256;
        const data = new Uint8Array(S * S * 4);
        const rng = createRng(424242);

        for (let y = 0; y < S; y++) {
            const v = y / S;
            for (let x = 0; x < S; x++) {
                const u = x / S;
                const pf = fbmTileable(u, v, 4, 5, 101, 2, 0.52);
                const w1 = worleyTileable(u, v, 4, 202);
                const w2 = worleyTileable(u, v, 8, 303);
                const w3 = worleyTileable(u, v, 16, 404);
                const worleyFbm = w1 * 0.60 + w2 * 0.28 + w3 * 0.12;
                // Remap Perlin fBm by Worley to get billowy stratocumulus domes
                const billow = clamp01((pf * 0.55 + worleyFbm * 0.65 - 0.15) * 1.15);

                const e1 = worleyTileable(u, v, 12, 505);
                const e2 = worleyTileable(u, v, 24, 606);
                const e3 = fbmTileable(u, v, 8, 4, 707, 2, 0.5);
                const erode = clamp01(e1 * 0.45 + e2 * 0.30 + e3 * 0.25);

                const smoothFbm = clamp01(fbmTileable(u, v, 6, 4, 808, 2, 0.5));
                const grain = rng();

                const idx = (y * S + x) * 4;
                data[idx + 0] = Math.round(billow * 255);
                data[idx + 1] = Math.round(erode * 255);
                data[idx + 2] = Math.round(smoothFbm * 255);
                data[idx + 3] = Math.round(grain * 255);
            }
        }
        return createTexture2D(gl, S, S, data, gl.REPEAT, gl.REPEAT, gl.LINEAR);
    }

    // ========================================================================
    // 2. Detailed 512×512 Procedural Lunar Surface Texture
    //    Dark basaltic maria basins + highland craters + micro-relief
    // ========================================================================
    function createMoonTexture(gl) {
        const S = 512;
        const data = new Uint8Array(S * S * 4);
        const rng = createRng(987654);

        // Major lunar maria blobs (approximating recognizable near-side moon)
        const maria = [
            // Oceanus Procellarum (left)
            { x: -0.44, y: 0.16, rx: 0.32, ry: 0.46, rot: -0.25, d: 0.48 },
            { x: -0.32, y: -0.18, rx: 0.26, ry: 0.24, rot: 0.3, d: 0.44 },
            // Mare Imbrium (upper-left-center)
            { x: -0.20, y: 0.36, rx: 0.28, ry: 0.24, rot: 0.15, d: 0.50 },
            // Mare Serenitatis (upper-right-center)
            { x: 0.18, y: 0.30, rx: 0.21, ry: 0.19, rot: -0.2, d: 0.44 },
            // Mare Tranquillitatis (right-center)
            { x: 0.34, y: 0.05, rx: 0.24, ry: 0.20, rot: 0.4, d: 0.42 },
            // Mare Fecunditatis / Crisium (far right)
            { x: 0.56, y: -0.10, rx: 0.19, ry: 0.22, rot: -0.1, d: 0.38 },
            { x: 0.62, y: 0.24, rx: 0.13, ry: 0.10, rot: 0.1, d: 0.46 },
            // Mare Nubium / Humorum (lower left-center)
            { x: -0.12, y: -0.32, rx: 0.22, ry: 0.18, rot: 0.2, d: 0.36 },
            { x: 0.16, y: -0.26, rx: 0.18, ry: 0.14, rot: -0.3, d: 0.32 }
        ];

        // Seeded craters (Tycho rays, Copernicus, Kepler, plus small craters)
        const craters = [
            { x: -0.10, y: -0.62, r: 0.065, depth: 0.34, rays: 0.52 }, // Tycho
            { x: -0.28, y: 0.08, r: 0.058, depth: 0.30, rays: 0.38 },  // Copernicus
            { x: -0.46, y: 0.10, r: 0.036, depth: 0.24, rays: 0.26 },  // Kepler
            { x: 0.06, y: 0.04, r: 0.042, depth: 0.22, rays: 0.0 }
        ];
        for (let i = 0; i < 65; i++) {
            const ang = rng() * Math.PI * 2;
            const rad = Math.sqrt(rng()) * 0.90;
            craters.push({
                x: Math.cos(ang) * rad,
                y: Math.sin(ang) * rad,
                r: 0.014 + Math.pow(rng(), 2.2) * 0.065,
                depth: 0.10 + rng() * 0.18,
                rays: 0.0
            });
        }

        for (let y = 0; y < S; y++) {
            const ny = (y / (S - 1)) * 2.0 - 1.0;
            for (let x = 0; x < S; x++) {
                const nx = (x / (S - 1)) * 2.0 - 1.0;
                const r2 = nx * nx + ny * ny;

                // Subtle domain warp for organic coastlines on maria
                const u = x / S;
                const v = y / S;
                const warpX = fbmTileable(u, v, 4, 4, 1111, 2, 0.5) - 0.5;
                const warpY = fbmTileable(u, v, 4, 4, 2222, 2, 0.5) - 0.5;
                const wx = nx + warpX * 0.20;
                const wy = ny + warpY * 0.20;

                // Bright highland base
                const fine = fbmTileable(u, v, 10, 5, 3333, 2, 0.55);
                const micro = valueNoiseTileable(u, v, 48, 4444);
                let albedo = 0.84 + (fine - 0.5) * 0.20 + (micro - 0.5) * 0.07;

                // Darken basaltic maria basins
                let mariaMask = 0;
                for (let m = 0; m < maria.length; m++) {
                    const b = maria[m];
                    const dx = wx - b.x;
                    const dy = wy - b.y;
                    const ca = Math.cos(b.rot), sa = Math.sin(b.rot);
                    const rx = (dx * ca - dy * sa) / b.rx;
                    const ry = (dx * sa + dy * ca) / b.ry;
                    const d = Math.sqrt(rx * rx + ry * ry);
                    const mask = smoothstep(1.12, 0.35, d) * b.d;
                    mariaMask = Math.max(mariaMask, mask);
                }
                // Break up maria with bright highland noise intrusions
                mariaMask *= smoothstep(0.18, 0.62, fbmTileable(u, v, 6, 3, 5555, 2, 0.5));
                albedo *= (1.0 - mariaMask * 0.72);

                // Apply craters & bright ejecta rays
                let height = albedo;
                for (let c = 0; c < craters.length; c++) {
                    const cr = craters[c];
                    const dx = nx - cr.x;
                    const dy = ny - cr.y;
                    const d = Math.sqrt(dx * dx + dy * dy);
                    if (d < cr.r * 1.4) {
                        const t = d / cr.r;
                        if (t < 1.0) {
                            const bowl = smoothstep(0.0, 1.0, t);
                            albedo -= (1.0 - bowl * bowl) * cr.depth * 0.32;
                            // Rim highlight biased toward upper-left sunlight
                            const rim = Math.exp(-Math.pow((t - 0.96) * 10.0, 2.0));
                            const side = clamp01(0.5 + (-dx * 0.5 + dy * 0.7) / (d + 0.001) * 0.5);
                            albedo += rim * cr.depth * (0.28 + side * 0.28);
                            height += rim * 0.14 - (1.0 - bowl) * 0.12;
                        }
                    }
                    if (cr.rays > 0 && d < 0.78 && d > cr.r * 0.9) {
                        const ang = Math.atan2(dy, dx);
                        const rayPat = Math.pow(Math.max(0, Math.sin(ang * 11.0 + cr.x * 13.0) * 0.5 + Math.cos(ang * 19.0 - cr.y * 9.0) * 0.5), 2.5);
                        const rayFade = smoothstep(0.78, cr.r, d) * smoothstep(cr.r * 0.9, cr.r * 2.2, d);
                        albedo += rayPat * rayFade * cr.rays * 0.22;
                    }
                }

                albedo = clamp01(albedo);
                height = clamp01(height);
                // Cool blue-white moonlight tint stored lightly; shader drives final illumination
                const idx = (y * S + x) * 4;
                data[idx + 0] = Math.round(albedo * 255);
                data[idx + 1] = Math.round(clamp01(albedo * 1.01) * 255);
                data[idx + 2] = Math.round(clamp01(mariaMask * 0.8 + 0.15) * 255); // maria hint for subtle tinting
                data[idx + 3] = Math.round(r2 < 1.0 ? height * 255 : 0);
            }
        }
        return createTexture2D(gl, S, S, data, gl.CLAMP_TO_EDGE, gl.CLAMP_TO_EDGE, gl.LINEAR);
    }

    // ========================================================================
    // 3. Asymmetric 4-Layer Alpine Mountain Heightfield Texture (2048×4 RGBA)
    //    Row 0: Height above horizon (R=far, G=midFar, B=midNear, A=shoreline)
    //    Row 1: Horizontal slope dH/dx encoded as 0.5 + slope * 1.8
    //    Row 2: Ridge/peak prominence mask (for moonlight snow crests)
    //    Row 3: Secondary rocky crag detail
    // ========================================================================
    function gaussian(x, center, width, height) {
        const d = (x - center) / width;
        return height * Math.exp(-d * d);
    }

    // Natural rugged alpine massif with broad shouldered ridges & craggy profile
    function alpinePeak(x, center, leftW, rightW, height, sharpness) {
        const w = x < center ? leftW : rightW;
        const d = Math.abs(x - center) / w;
        if (d >= 1.35) return 0;
        const t = clamp01(1.0 - d * 0.78);
        return height * Math.pow(t, sharpness || 1.38) * (1.0 - Math.pow(d / 1.35, 3.0) * 0.15);
    }

    function createMountainTexture(gl) {
        const W = 2048;
        const H = 4;
        const heights = [
            new Float32Array(W),
            new Float32Array(W),
            new Float32Array(W),
            new Float32Array(W)
        ];

        for (let i = 0; i < W; i++) {
            const u = i / (W - 1);

            // --- Layer 0 (Far Majestic Alpine Range — rugged broad massifs like Image 2) ---
            let h0 = 0.048;
            // Hero central grand broad massif (u ≈ 0.525, rugged double-shouldered summit)
            h0 += alpinePeak(u, 0.525, 0.115, 0.125, 0.172, 1.35);
            h0 += alpinePeak(u, 0.468, 0.062, 0.055, 0.105, 1.45);
            h0 += alpinePeak(u, 0.585, 0.060, 0.068, 0.098, 1.40);
            // Left mountain cluster
            h0 += alpinePeak(u, 0.020, 0.085, 0.082, 0.132, 1.32);
            h0 += alpinePeak(u, 0.118, 0.075, 0.072, 0.118, 1.42);
            h0 += alpinePeak(u, 0.195, 0.065, 0.062, 0.140, 1.48);
            h0 += alpinePeak(u, 0.275, 0.068, 0.065, 0.088, 1.35);
            h0 += alpinePeak(u, 0.355, 0.070, 0.065, 0.102, 1.42);
            // Right mountain cluster
            h0 += alpinePeak(u, 0.678, 0.065, 0.068, 0.086, 1.35);
            h0 += alpinePeak(u, 0.745, 0.062, 0.060, 0.118, 1.42);
            h0 += alpinePeak(u, 0.808, 0.078, 0.072, 0.150, 1.40);
            h0 += alpinePeak(u, 0.892, 0.072, 0.068, 0.106, 1.38);
            h0 += alpinePeak(u, 0.972, 0.082, 0.080, 0.162, 1.32);
            // Multi-scale irregular rocky ridge detail (breaks up smooth curves!)
            const ridge0 = ridged1(u * 14.0 + 3.1, 5, 1001);
            const crag0 = noise1(u * 38.0 + 7.4, 1002);
            const micro0 = ridged1(u * 78.0 + 1.9, 3, 1003);
            h0 += (ridge0 - 0.38) * 0.056 + (crag0 - 0.5) * 0.022 + (micro0 - 0.45) * 0.012;
            heights[0][i] = clamp01(h0 * 3.2);

            // --- Layer 1 (Mid-Far Moonlit Snowy Massifs — steep faceted ridges below center) ---
            let h1 = 0.030;
            h1 += alpinePeak(u, 0.080, 0.078, 0.072, 0.078, 1.40);
            h1 += alpinePeak(u, 0.180, 0.068, 0.062, 0.090, 1.45);
            h1 += alpinePeak(u, 0.295, 0.072, 0.068, 0.066, 1.35);
            h1 += alpinePeak(u, 0.405, 0.062, 0.060, 0.078, 1.42);
            // Hero moonlit snowy central ridge (Image 2's glowing blue-white peaks!)
            h1 += alpinePeak(u, 0.500, 0.085, 0.082, 0.122, 1.42);
            h1 += alpinePeak(u, 0.558, 0.065, 0.068, 0.096, 1.48);
            h1 += alpinePeak(u, 0.648, 0.060, 0.062, 0.074, 1.38);
            // Right dramatic moonlit shoulder
            h1 += alpinePeak(u, 0.772, 0.082, 0.076, 0.118, 1.42);
            h1 += alpinePeak(u, 0.865, 0.068, 0.072, 0.086, 1.45);
            h1 += alpinePeak(u, 0.955, 0.075, 0.075, 0.110, 1.35);
            const ridge1 = ridged1(u * 17.0 + 11.7, 5, 2001);
            const crag1 = noise1(u * 46.0 + 2.3, 2002);
            const micro1 = ridged1(u * 92.0 + 6.1, 3, 2003);
            h1 += (ridge1 - 0.38) * 0.044 + (crag1 - 0.5) * 0.018 + (micro1 - 0.45) * 0.009;
            heights[1][i] = clamp01(h1 * 3.2);

            // --- Layer 2 (Mid-Near Dark Rocky Foothills Range) ---
            let h2 = 0.018;
            h2 += alpinePeak(u, 0.045, 0.088, 0.080, 0.068, 1.30);
            h2 += alpinePeak(u, 0.165, 0.075, 0.070, 0.060, 1.35);
            h2 += alpinePeak(u, 0.255, 0.068, 0.065, 0.072, 1.40);
            h2 += alpinePeak(u, 0.352, 0.072, 0.068, 0.062, 1.35);
            h2 += alpinePeak(u, 0.448, 0.068, 0.072, 0.052, 1.30);
            h2 += alpinePeak(u, 0.545, 0.072, 0.068, 0.056, 1.35);
            h2 += alpinePeak(u, 0.638, 0.068, 0.065, 0.064, 1.38);
            h2 += alpinePeak(u, 0.728, 0.072, 0.068, 0.066, 1.35);
            h2 += alpinePeak(u, 0.822, 0.078, 0.072, 0.062, 1.32);
            h2 += alpinePeak(u, 0.915, 0.082, 0.076, 0.070, 1.35);
            const ridge2 = ridged1(u * 21.0 + 19.3, 5, 3001);
            const crag2 = noise1(u * 55.0 + 5.1, 3002);
            const micro2 = ridged1(u * 105.0 + 9.2, 3, 3003);
            h2 += (ridge2 - 0.38) * 0.032 + (crag2 - 0.5) * 0.014 + (micro2 - 0.45) * 0.008;
            heights[2][i] = clamp01(h2 * 3.2);

            // --- Layer 3 (Far Shoreline Foothills with faint treeline jitter) ---
            let h3 = 0.008;
            h3 += gaussian(u, 0.08, 0.14, 0.015);
            h3 += gaussian(u, 0.36, 0.12, 0.009);
            h3 += gaussian(u, 0.64, 0.15, 0.011);
            h3 += gaussian(u, 0.92, 0.16, 0.016);
            const treeJitter = Math.abs(Math.sin(u * 380.0) * 0.5 + noise1(u * 190.0, 4001) * 0.5) * 0.0035;
            h3 += noise1(u * 22.0, 4002) * 0.008 + treeJitter;
            heights[3][i] = clamp01(h3 * 3.2);
        }

        const data = new Uint8Array(W * H * 4);
        for (let i = 0; i < W; i++) {
            // Wide smooth slope kernel captures broad alpine mountain faces (zero vertical barcode stripes!)
            const il = Math.max(0, i - 18);
            const ir = Math.min(W - 1, i + 18);
            const du = (ir - il) / (W - 1);

            for (let c = 0; c < 4; c++) {
                const h = heights[c][i];
                const slope = (heights[c][ir] - heights[c][il]) / Math.max(0.0001, du);
                // Ridge prominence: peaks where local height exceeds neighborhood average
                const avg = (heights[c][Math.max(0, i - 55)] + heights[c][Math.min(W - 1, i + 55)]) * 0.5;
                const prom = clamp01((h - avg) * 4.2 + 0.35);
                const crag = clamp01(ridged1((i / W) * (24 + c * 8) + c * 7.3, 4, 5000 + c * 31));

                data[(0 * W + i) * 4 + c] = Math.round(h * 255);
                data[(1 * W + i) * 4 + c] = Math.round(clamp01(0.5 + slope * 0.14) * 255);
                data[(2 * W + i) * 4 + c] = Math.round(prom * 255);
                data[(3 * W + i) * 4 + c] = Math.round(crag * 255);
            }
        }
        return createTexture2D(gl, W, H, data, gl.CLAMP_TO_EDGE, gl.CLAMP_TO_EDGE, gl.LINEAR);
    }

    // ========================================================================
    // 4. High-Detail Procedural Foreground Anchor Sprites (Left & Right)
    //    Each sprite outputs:
    //      albedoTex: RGBA painted organic pine trees, rocky shores, boulders,
    //                 wild grass tufts, bushes, reeds, and torch pole.
    //      dataTex:   R=NormalX, G=NormalY, B=WindSwayWeight, A=SnowMask
    // ========================================================================
    function drawOrganicSpruce(aCtx, dCtx, cx, baseY, height, maxWidth, rng, opts) {
        opts = opts || {};
        const topY = baseY - height;
        const lean = opts.lean || 0;

        // Helper to paint synced albedo & data canvas
        function strokeLine(ctx, x1, y1, x2, y2, lw, color) {
            ctx.strokeStyle = color;
            ctx.lineWidth = lw;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
        }

        // 1. Trunk (dark bark with subtle vertical curvature)
        const trunkSegs = 12;
        for (let s = 0; s < trunkSegs; s++) {
            const t0 = s / trunkSegs;
            const t1 = (s + 1) / trunkSegs;
            const y0 = lerp(baseY, topY + height * 0.05, t0);
            const y1 = lerp(baseY, topY + height * 0.05, t1);
            const x0 = cx + lean * t0 * t0 + Math.sin(t0 * 4.5 + (opts.seed || 0)) * maxWidth * 0.025;
            const x1 = cx + lean * t1 * t1 + Math.sin(t1 * 4.5 + (opts.seed || 0)) * maxWidth * 0.025;
            const lw = Math.max(2, maxWidth * 0.095 * (1.0 - t0 * 0.86));
            strokeLine(aCtx, x0, y0, x1, y1, lw, 'rgb(16, 13, 12)');
            // Subtle warm bark highlight on torch-facing edge if requested
            if (opts.torchSide === 'right') {
                strokeLine(aCtx, x0 + lw * 0.25, y0, x1 + lw * 0.25, y1, lw * 0.35, 'rgb(28, 22, 18)');
            }
            const swayByte = Math.round(clamp01(Math.pow(t0, 1.3) * 0.9) * 255);
            const nx = opts.torchSide === 'right' ? 195 : 95;
            strokeLine(dCtx, x0, y0, x1, y1, lw, `rgba(${nx}, 150, ${swayByte}, 0.25)`);
        }

        // 2. Layered asymmetric organic drooping boughs with realistic pine needle tufts
        const numTiers = Math.round(height / 14);
        for (let i = 0; i < numTiers; i++) {
            const yRel = i / (numTiers - 1); // 0 = bottom, 1 = top apex
            const y = lerp(baseY - height * 0.05, topY + 8, yRel);
            const tx = cx + lean * yRel * yRel + Math.sin(yRel * 4.5 + (opts.seed || 0)) * maxWidth * 0.025;

            // Natural spruce silhouette envelope (fuller lower-mid, slender pointed spire top)
            const env = Math.pow(1.0 - yRel, 0.88) * (0.82 + Math.sin(yRel * 3.2) * 0.14);
            const tierSpan = maxWidth * env;
            const droop = lerp(0.32, 0.08, yRel);
            const swayWeight = clamp01(0.18 + Math.pow(yRel, 1.15) * 0.82);

            // Occasional subtle natural gaps between whorls
            const branchesThisTier = yRel > 0.82 ? 2 : (rng() > 0.22 ? 3 : 2);
            for (let b = 0; b < branchesThisTier; b++) {
                const side = b === 0 ? -1 : (b === 1 ? 1 : (rng() > 0.5 ? -1 : 1));
                if (side === -1 && opts.trimLeft && rng() < 0.2) continue;
                const lenMult = (0.62 + rng() * 0.52) * (b === 2 ? 0.68 : 1.0);
                const bxEnd = tx + side * tierSpan * lenMult;
                const byEnd = y + Math.abs(bxEnd - tx) * (droop + rng() * 0.18) + (rng() - 0.5) * 14;
                const ctrlX = lerp(tx, bxEnd, 0.55);
                const ctrlY = lerp(y, byEnd, 0.35) + (1.0 - yRel) * 10;

                // Woody main bough stem
                aCtx.strokeStyle = 'rgb(12, 16, 14)';
                aCtx.lineWidth = Math.max(1.2, (1.0 - yRel) * 4.2);
                aCtx.lineCap = 'round';
                aCtx.beginPath();
                aCtx.moveTo(tx, y);
                aCtx.quadraticCurveTo(ctrlX, ctrlY, bxEnd, byEnd);
                aCtx.stroke();

                // Individual hanging secondary twigs & needle tufts along the bough
                const subCount = Math.max(4, Math.round(Math.abs(bxEnd - tx) / 7.5));
                for (let k = 0; k <= subCount; k++) {
                    const kt = k / subCount;
                    const inv = 1 - kt;
                    const px = inv * inv * tx + 2 * inv * kt * ctrlX + kt * kt * bxEnd;
                    const py = inv * inv * y + 2 * inv * kt * ctrlY + kt * kt * byEnd;

                    const twigScale = (0.55 + Math.sin(kt * Math.PI) * 0.55) * lerp(1.0, 0.45, yRel);
                    const needles = Math.round(5 + twigScale * 8);

                    for (let n = 0; n < needles; n++) {
                        const ang = (Math.PI * 0.5) + (rng() - 0.5) * 1.45 + side * -0.18;
                        const nLen = (7 + rng() * 14) * twigScale;
                        const nx2 = px + Math.cos(ang) * nLen;
                        const ny2 = py + Math.sin(ang) * nLen;

                        // Subtle dark evergreen color variation (deeper teal-green on sunlit/upper tips)
                        const shade = 0.72 + (1.0 - kt) * -0.15 + rng() * 0.45;
                        const gVal = Math.round(clamp01((16 + yRel * 10) * shade / 255) * 255);
                        const rVal = Math.round(gVal * 0.52);
                        const bVal = Math.round(gVal * 0.88 + 4);

                        aCtx.strokeStyle = `rgb(${rVal}, ${gVal}, ${bVal})`;
                        aCtx.lineWidth = 1.15 + rng() * 1.4;
                        aCtx.beginPath();
                        aCtx.moveTo(px + (rng() - 0.5) * 3, py + (rng() - 0.5) * 3);
                        aCtx.lineTo(nx2, ny2);
                        aCtx.stroke();

                        // Sync normal, wind sway, and snow mask
                        // Top needles receive strong snow mask & upward normal; outer needles sway more
                        const normX = Math.round(clamp01(0.5 + side * 0.25 + (nx2 - px) * 0.015) * 255);
                        const normY = Math.round(clamp01(0.72 - (ny2 - py) * 0.015) * 255);
                        const swayB = Math.round(clamp01(swayWeight * (0.65 + kt * 0.35)) * 255);
                        const snowA = clamp01(0.32 + (1.0 - Math.abs(Math.cos(ang))) * 0.55 + rng() * 0.2);

                        dCtx.strokeStyle = `rgba(${normX}, ${normY}, ${swayB}, ${snowA.toFixed(2)})`;
                        dCtx.lineWidth = 2.0;
                        dCtx.beginPath();
                        dCtx.moveTo(px, py);
                        dCtx.lineTo(nx2, ny2);
                        dCtx.stroke();
                    }
                }
            }
        }

        // Crisp pointed spire leader at top
        const tipX = cx + lean;
        strokeLine(aCtx, tipX, topY + 26, tipX, topY - 4, 2.2, 'rgb(10, 18, 16)');
        for (let k = 0; k < 14; k++) {
            const fy = lerp(topY + 30, topY, k / 13);
            const fSpan = (1 - k / 13) * 14 + 2;
            strokeLine(aCtx, tipX, fy, tipX - fSpan, fy + 4, 1.3, 'rgb(11, 20, 17)');
            strokeLine(aCtx, tipX, fy, tipX + fSpan, fy + 4, 1.3, 'rgb(11, 20, 17)');
            strokeLine(dCtx, tipX - fSpan, fy + 4, tipX + fSpan, fy + 4, 2.0, 'rgba(128, 220, 250, 0.85)');
        }
    }

    function drawBoulder(aCtx, dCtx, cx, cy, rx, ry, rot, rng, moonSide) {
        // Faceted angular rock polygon
        const pts = [];
        const n = 9;
        for (let i = 0; i < n; i++) {
            const ang = (i / n) * Math.PI * 2;
            const rJit = 0.82 + rng() * 0.30;
            const flatBottom = Math.sin(ang) > 0.35 ? 0.68 : 1.0;
            const x = Math.cos(ang) * rx * rJit;
            const y = Math.sin(ang) * ry * rJit * flatBottom;
            const ca = Math.cos(rot), sa = Math.sin(rot);
            pts.push([cx + x * ca - y * sa, cy + x * sa + y * ca, ang]);
        }

        // Dark granite base
        aCtx.save();
        aCtx.beginPath();
        aCtx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) aCtx.lineTo(pts[i][0], pts[i][1]);
        aCtx.closePath();
        const grad = aCtx.createLinearGradient(
            cx + (moonSide === 'left' ? -rx : rx) * 0.7, cy - ry,
            cx - (moonSide === 'left' ? -rx : rx) * 0.5, cy + ry * 0.7
        );
        grad.addColorStop(0.0, 'rgb(28, 34, 42)');
        grad.addColorStop(0.45, 'rgb(13, 17, 22)');
        grad.addColorStop(1.0, 'rgb(5, 7, 10)');
        aCtx.fillStyle = grad;
        aCtx.fill();

        // Facet lines inside rock
        aCtx.clip();
        for (let f = 0; f < 5; f++) {
            const fx = cx + (rng() - 0.5) * rx * 1.1;
            const fy = cy + (rng() - 0.5) * ry * 0.9;
            aCtx.fillStyle = `rgba(${20 + f * 8}, ${26 + f * 8}, ${34 + f * 8}, 0.28)`;
            aCtx.beginPath();
            aCtx.moveTo(fx, fy - ry * 0.5);
            aCtx.lineTo(fx + rx * (0.3 + rng() * 0.5), fy + ry * 0.4);
            aCtx.lineTo(fx - rx * (0.2 + rng() * 0.4), fy + ry * 0.5);
            aCtx.closePath();
            aCtx.fill();
        }
        aCtx.restore();

        // Data map: faceted boulder normal + zero wind sway + snow on upper faces
        dCtx.save();
        dCtx.beginPath();
        dCtx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) dCtx.lineTo(pts[i][0], pts[i][1]);
        dCtx.closePath();
        dCtx.clip();
        const dg = dCtx.createLinearGradient(cx - rx, cy - ry, cx + rx, cy + ry);
        dg.addColorStop(0.0, 'rgba(65, 225, 0, 0.92)');
        dg.addColorStop(0.45, 'rgba(135, 195, 0, 0.72)');
        dg.addColorStop(1.0, 'rgba(210, 105, 0, 0.15)');
        dCtx.fillStyle = dg;
        dCtx.fillRect(cx - rx * 1.4, cy - ry * 1.4, rx * 2.8, ry * 2.8);
        dCtx.restore();
    }

    function drawGrassTuft(aCtx, dCtx, bx, by, count, maxH, spread, rng, tint) {
        tint = tint || [18, 22, 16];
        for (let i = 0; i < count; i++) {
            const ox = (rng() - 0.5) * spread;
            const h = maxH * (0.45 + rng() * 0.65);
            const curve = (rng() - 0.5) * h * 0.85;
            const lw = 1.1 + rng() * 1.8;

            const shade = 0.7 + rng() * 0.65;
            const r = Math.round(clamp01(tint[0] * shade / 255) * 255);
            const g = Math.round(clamp01(tint[1] * shade / 255) * 255);
            const b = Math.round(clamp01(tint[2] * shade / 255) * 255);

            const x0 = bx + ox;
            const y0 = by;
            const x1 = x0 + curve * 0.45;
            const y1 = y0 - h * 0.58;
            const x2 = x0 + curve;
            const y2 = y0 - h;

            aCtx.strokeStyle = `rgb(${r}, ${g}, ${b})`;
            aCtx.lineWidth = lw;
            aCtx.lineCap = 'round';
            aCtx.beginPath();
            aCtx.moveTo(x0, y0);
            aCtx.quadraticCurveTo(x1, y1, x2, y2);
            aCtx.stroke();

            // Normal points perpendicular/upward toward torch & moon; high sway on grass tips
            const dirX = clamp01(0.5 + (curve / Math.max(1, h)) * 0.45);
            const nx = Math.round(dirX * 255);
            dCtx.strokeStyle = `rgba(${nx}, 205, 225, 0.45)`;
            dCtx.lineWidth = lw + 0.8;
            dCtx.beginPath();
            dCtx.moveTo(x0, y0);
            dCtx.quadraticCurveTo(x1, y1, x2, y2);
            dCtx.stroke();

            // Occasional reed seed head (golden-brown catching torchlight nicely!)
            if (rng() > 0.84) {
                aCtx.fillStyle = `rgb(${Math.min(255, r + 26)}, ${Math.min(255, g + 16)}, ${Math.min(255, b + 6)})`;
                aCtx.beginPath();
                aCtx.ellipse(x2, y2 + 3, 2.2, 6.2, curve * 0.015, 0, Math.PI * 2);
                aCtx.fill();
            }
        }
    }

    function drawShoreBush(aCtx, dCtx, cx, cy, rx, ry, rng, baseCol) {
        baseCol = baseCol || [24, 29, 20];
        const leaves = 155;
        for (let i = 0; i < leaves; i++) {
            const a = rng() * Math.PI * 2;
            const d = Math.sqrt(rng());
            const lx = cx + Math.cos(a) * rx * d;
            const ly = cy + Math.sin(a) * ry * d * 0.82 - (1 - d) * ry * 0.2;
            const rSize = 3.2 + rng() * 6.5;
            const s = 0.65 + (1.0 - (ly - (cy - ry)) / (ry * 2)) * 0.55 + rng() * 0.35;
            const r = Math.round(clamp01(baseCol[0] * s / 255) * 255);
            const g = Math.round(clamp01(baseCol[1] * s / 255) * 255);
            const b = Math.round(clamp01(baseCol[2] * s / 255) * 255);

            aCtx.fillStyle = `rgb(${r}, ${g}, ${b})`;
            aCtx.beginPath();
            aCtx.ellipse(lx, ly, rSize * 1.1, rSize * 0.72, rng() * Math.PI, 0, Math.PI * 2);
            aCtx.fill();

            // Outward normal biased toward torch on right so bush catches warm glow vividly
            const nx = Math.round(clamp01(0.5 + (lx - cx) / Math.max(1, rx) * 0.42) * 255);
            const ny = Math.round(clamp01(0.65 - (ly - cy) / Math.max(1, ry) * 0.32) * 255);
            const sway = Math.round(clamp01(0.35 + d * 0.45) * 255);
            dCtx.fillStyle = `rgba(${nx}, ${ny}, ${sway}, ${(0.55 + rng() * 0.3).toFixed(2)})`;
            dCtx.beginPath();
            dCtx.ellipse(lx, ly, rSize * 1.1, rSize * 0.72, 0, 0, Math.PI * 2);
            dCtx.fill();
        }
    }

    function createLeftForeground(gl) {
        const W = 1024, H = 1024;
        const aCan = document.createElement('canvas'); aCan.width = W; aCan.height = H;
        const dCan = document.createElement('canvas'); dCan.width = W; dCan.height = H;
        const aCtx = aCan.getContext('2d');
        const dCtx = dCan.getContext('2d');
        const rng = createRng(777111);

        // Transparent clear
        aCtx.clearRect(0, 0, W, H);
        dCtx.clearRect(0, 0, W, H);

        // 1. Organic jagged dark rocky left shoreline bank jutting out toward right
        function drawShorePath(ctx) {
            ctx.beginPath();
            ctx.moveTo(0, H);
            ctx.lineTo(0, H * 0.78);
            ctx.lineTo(W * 0.07, H * 0.786);
            ctx.lineTo(W * 0.14, H * 0.798);
            ctx.lineTo(W * 0.21, H * 0.818);
            ctx.lineTo(W * 0.28, H * 0.842);
            ctx.lineTo(W * 0.36, H * 0.862);
            ctx.lineTo(W * 0.45, H * 0.876);
            ctx.lineTo(W * 0.54, H * 0.888);
            ctx.lineTo(W * 0.63, H * 0.906);
            ctx.lineTo(W * 0.685, H * 0.922);
            ctx.lineTo(W * 0.66, H * 0.938);
            ctx.lineTo(W * 0.60, H * 0.952);
            ctx.lineTo(W * 0.555, H * 0.968);
            ctx.lineTo(W * 0.61, H * 0.980);
            ctx.lineTo(W * 0.74, H * 0.992);
            ctx.lineTo(W * 0.90, H);
            ctx.lineTo(0, H);
            ctx.closePath();
        }
        drawShorePath(aCtx);
        const shoreGrad = aCtx.createLinearGradient(0, H * 0.78, 0, H);
        shoreGrad.addColorStop(0.0, 'rgb(16, 18, 17)');
        shoreGrad.addColorStop(0.45, 'rgb(9, 11, 11)');
        shoreGrad.addColorStop(1.0, 'rgb(3, 4, 5)');
        aCtx.fillStyle = shoreGrad;
        aCtx.fill();

        // Jagged rocky shoreline ledges & stones breaking up water contact edge
        for (let i = 0; i < 18; i++) {
            const t = i / 17;
            const lx = lerp(W * 0.22, W * 0.68, t) + (rng() - 0.5) * 24;
            const ly = lerp(H * 0.82, H * 0.92, t) + (rng() - 0.5) * 14;
            drawBoulder(aCtx, dCtx, lx, ly, 8 + rng() * 16, 4 + rng() * 8, (rng() - 0.5) * 0.4, rng, 'right');
        }

        // Subtle dirt/pebble texture on shore
        aCtx.save();
        drawShorePath(aCtx);
        aCtx.clip();
        for (let i = 0; i < 380; i++) {
            const px = rng() * W * 0.85;
            const py = H * (0.79 + rng() * 0.21);
            const pr = 1.5 + rng() * 4.5;
            const v = Math.round(10 + rng() * 18);
            aCtx.fillStyle = `rgba(${v + 4}, ${v + 2}, ${v}, 0.42)`;
            aCtx.beginPath();
            aCtx.ellipse(px, py, pr * 1.4, pr * 0.7, 0, 0, Math.PI * 2);
            aCtx.fill();
        }
        aCtx.restore();

        drawShorePath(dCtx);
        dCtx.fillStyle = 'rgba(150, 205, 0, 0.78)';
        dCtx.fill();

        // 2. Two tall organic evergreens on far left (matching Image 2 left framing)
        // Companion shorter spruce right behind shore knoll
        drawOrganicSpruce(aCtx, dCtx, W * 0.215, H * 0.855, H * 0.34, W * 0.088, rng, {
            seed: 1.7, lean: -6, torchSide: 'right'
        });
        // Tall hero spruce on far-left edge
        drawOrganicSpruce(aCtx, dCtx, W * 0.045, H * 0.895, H * 0.81, W * 0.165, rng, {
            seed: 4.3, lean: 5, torchSide: 'right'
        });

        // 3. Textured shoreline rocks & isolated wet boulder in the water near peninsula tip
        drawBoulder(aCtx, dCtx, W * 0.735, H * 0.895, W * 0.046, H * 0.036, -0.08, rng, 'right'); // rock in water!
        drawBoulder(aCtx, dCtx, W * 0.09, H * 0.945, W * 0.082, H * 0.048, -0.15, rng, 'right');
        drawBoulder(aCtx, dCtx, W * 0.365, H * 0.955, W * 0.036, H * 0.020, 0.10, rng, 'right');
        drawBoulder(aCtx, dCtx, W * 0.56, H * 0.935, W * 0.028, H * 0.015, -0.05, rng, 'right');

        // 4. Lush warm-lit bushes & wild reeds/grass tufts around the torch base
        drawShoreBush(aCtx, dCtx, W * 0.205, H * 0.895, W * 0.095, H * 0.068, rng, [28, 30, 18]);
        drawShoreBush(aCtx, dCtx, W * 0.115, H * 0.925, W * 0.072, H * 0.050, rng, [22, 24, 16]);
        drawGrassTuft(aCtx, dCtx, W * 0.31, H * 0.91, 24, H * 0.085, W * 0.07, rng, [32, 28, 16]);
        drawGrassTuft(aCtx, dCtx, W * 0.44, H * 0.905, 34, H * 0.115, W * 0.12, rng, [36, 30, 16]);
        drawGrassTuft(aCtx, dCtx, W * 0.56, H * 0.915, 22, H * 0.095, W * 0.09, rng, [26, 24, 15]);
        drawGrassTuft(aCtx, dCtx, W * 0.23, H * 0.945, 26, H * 0.075, W * 0.09, rng, [28, 25, 16]);

        // 5. Slanted weathered wooden torch stake anchored in left shore bank
        const tbX = W * 0.335, tbY = H * 0.948;
        const thX = W * 0.358, thY = H * 0.728;
        aCtx.strokeStyle = 'rgb(34, 24, 16)';
        aCtx.lineWidth = 7.5;
        aCtx.lineCap = 'round';
        aCtx.beginPath();
        aCtx.moveTo(tbX, tbY);
        aCtx.lineTo(thX, thY);
        aCtx.stroke();
        // Bright warm edge strip facing flame
        aCtx.strokeStyle = 'rgb(64, 42, 22)';
        aCtx.lineWidth = 2.6;
        aCtx.beginPath();
        aCtx.moveTo(tbX + 1.8, tbY);
        aCtx.lineTo(thX + 1.6, thY);
        aCtx.stroke();

        // Wrapped cloth torch head
        aCtx.fillStyle = 'rgb(28, 18, 12)';
        aCtx.beginPath();
        aCtx.ellipse(thX, thY + 4, 8.5, 14, 0.10, 0, Math.PI * 2);
        aCtx.fill();
        aCtx.strokeStyle = 'rgb(52, 34, 18)';
        aCtx.lineWidth = 1.6;
        for (let w = -6; w <= 8; w += 4) {
            aCtx.beginPath();
            aCtx.moveTo(thX - 7, thY + w);
            aCtx.lineTo(thX + 7, thY + w + 2);
            aCtx.stroke();
        }

        // Data for torch stake (zero sway, neutral normal)
        dCtx.strokeStyle = 'rgba(165, 190, 0, 0.1)';
        dCtx.lineWidth = 9;
        dCtx.beginPath();
        dCtx.moveTo(tbX, tbY);
        dCtx.lineTo(thX, thY);
        dCtx.stroke();

        // Note: flipY=true uploads canvas bottom as WebGL v=0
        return {
            albedoTex: createTextureFromCanvas(gl, aCan, true),
            dataTex: createTextureFromCanvas(gl, dCan, true),
            // Exact torch head position in sprite GL UV (v=0 bottom, v=1 top)
            torchUV: { x: thX / W, y: 1.0 - (thY / H) }
        };
    }

    function createRightForeground(gl) {
        const W = 1024, H = 1024;
        const aCan = document.createElement('canvas'); aCan.width = W; aCan.height = H;
        const dCan = document.createElement('canvas'); dCan.width = W; dCan.height = H;
        const aCtx = aCan.getContext('2d');
        const dCtx = dCan.getContext('2d');
        const rng = createRng(888222);

        aCtx.clearRect(0, 0, W, H);
        dCtx.clearRect(0, 0, W, H);

        // 1. Dramatic jagged dark rocky peninsula jutting diagonally into bottom-right lake
        function drawRightShorePath(ctx) {
            ctx.beginPath();
            ctx.moveTo(W, H);
            ctx.lineTo(W, H * 0.782);
            ctx.lineTo(W * 0.90, H * 0.792);
            ctx.lineTo(W * 0.79, H * 0.808);
            ctx.lineTo(W * 0.68, H * 0.828);
            ctx.lineTo(W * 0.56, H * 0.848);
            ctx.lineTo(W * 0.44, H * 0.870);
            ctx.lineTo(W * 0.33, H * 0.892);
            ctx.lineTo(W * 0.22, H * 0.912);
            ctx.lineTo(W * 0.125, H * 0.928);
            ctx.lineTo(W * 0.085, H * 0.939);
            ctx.lineTo(W * 0.14, H * 0.953);
            ctx.lineTo(W * 0.23, H * 0.968);
            ctx.lineTo(W * 0.34, H * 0.982);
            ctx.lineTo(W * 0.47, H);
            ctx.lineTo(W, H);
            ctx.closePath();
        }
        drawRightShorePath(aCtx);
        const sGrad = aCtx.createLinearGradient(0, H * 0.80, 0, H);
        sGrad.addColorStop(0.0, 'rgb(14, 18, 22)');
        sGrad.addColorStop(0.45, 'rgb(7, 10, 13)');
        sGrad.addColorStop(1.0, 'rgb(3, 5, 7)');
        aCtx.fillStyle = sGrad;
        aCtx.fill();

        // Irregular dark rocky shoreline ledges along the right water edge
        for (let i = 0; i < 20; i++) {
            const t = i / 19;
            const lx = lerp(W * 0.12, W * 0.78, t) + (rng() - 0.5) * 20;
            const ly = lerp(H * 0.938, H * 0.818, t) + (rng() - 0.5) * 12;
            drawBoulder(aCtx, dCtx, lx, ly, 7 + rng() * 15, 3.5 + rng() * 7.5, (rng() - 0.5) * 0.35, rng, 'left');
        }

        aCtx.save();
        drawRightShorePath(aCtx);
        aCtx.clip();
        for (let i = 0; i < 420; i++) {
            const px = W * (0.10 + rng() * 0.90);
            const py = H * (0.80 + rng() * 0.20);
            const pr = 1.5 + rng() * 4.8;
            const v = Math.round(9 + rng() * 18);
            aCtx.fillStyle = `rgba(${v}, ${v + 2}, ${v + 5}, 0.40)`;
            aCtx.beginPath();
            aCtx.ellipse(px, py, pr * 1.4, pr * 0.65, 0, 0, Math.PI * 2);
            aCtx.fill();
        }
        aCtx.restore();

        drawRightShorePath(dCtx);
        dCtx.fillStyle = 'rgba(108, 212, 0, 0.80)';
        dCtx.fill();

        // 2. Two tall organic evergreens framing right edge (matching Image 2 right side)
        drawOrganicSpruce(aCtx, dCtx, W * 0.835, H * 0.865, H * 0.40, W * 0.105, rng, {
            seed: 9.1, lean: 4, torchSide: 'left'
        });
        drawOrganicSpruce(aCtx, dCtx, W * 0.952, H * 0.885, H * 0.56, W * 0.125, rng, {
            seed: 6.4, lean: -5, torchSide: 'left'
        });

        // 3. Sculpted dark shoreline boulders catching crisp moon rim light
        drawBoulder(aCtx, dCtx, W * 0.665, H * 0.865, W * 0.088, H * 0.056, -0.18, rng, 'left');
        drawBoulder(aCtx, dCtx, W * 0.725, H * 0.935, W * 0.042, H * 0.025, 0.12, rng, 'left');
        drawBoulder(aCtx, dCtx, W * 0.42, H * 0.945, W * 0.032, H * 0.018, -0.06, rng, 'left');

        // 4. Grass tufts & low bushes along the right promontory ridge
        drawShoreBush(aCtx, dCtx, W * 0.53, H * 0.88, W * 0.068, H * 0.044, rng, [16, 22, 20]);
        drawGrassTuft(aCtx, dCtx, W * 0.36, H * 0.885, 32, H * 0.095, W * 0.12, rng, [16, 24, 22]);
        drawGrassTuft(aCtx, dCtx, W * 0.50, H * 0.865, 28, H * 0.085, W * 0.11, rng, [16, 22, 20]);
        drawGrassTuft(aCtx, dCtx, W * 0.62, H * 0.855, 22, H * 0.072, W * 0.08, rng, [14, 20, 19]);
        drawGrassTuft(aCtx, dCtx, W * 0.25, H * 0.915, 16, H * 0.052, W * 0.07, rng, [14, 19, 18]);

        return {
            albedoTex: createTextureFromCanvas(gl, aCan, true),
            dataTex: createTextureFromCanvas(gl, dCan, true)
        };
    }

    // Export public builder
    window.NightSkyTextures = {
        buildAll: function (gl) {
            const cloudTex = createCloudNoiseTexture(gl);
            const moonTex = createMoonTexture(gl);
            const mountainTex = createMountainTexture(gl);
            const leftFg = createLeftForeground(gl);
            const rightFg = createRightForeground(gl);

            // Initial empty 64×1 audio FFT texture (R8)
            const audioData = new Uint8Array(64);
            const audioTex = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, audioTex);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 64, 1, 0, gl.RED, gl.UNSIGNED_BYTE, audioData);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

            return {
                cloudTex,
                moonTex,
                mountainTex,
                leftFg,
                rightFg,
                audioTex
            };
        }
    };
})();
