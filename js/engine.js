/* ============================================================================
 * Night Sky — Multi-Pass Real-Time Engine (v2.0)
 * Preserves 100% of v1 features (6 weather states, auto-cycle, aurora blooms,
 * meteors, flying owl, storm lightning, 16 authentic nature audio tracks, UI,
 * clock, Wallpaper Engine properties) and adds:
 *   - Multi-pass HDR FBO pipeline + separable Gaussian bloom + ACES tone map
 *   - Wallpaper Engine Audio Listener (Atmospheric Sync & Aurora Sky Spectrum)
 *   - Astronomical Moon Phase selector (Full / Crescent / Gibbous / Real-Time)
 *   - Toggleable Mouse Parallax & Quality Presets (Ultra / High / Balanced)
 *   - Toggleable Storm Void-Purple Torch, Fireflies, and Falling Leaves
 *   - FPS limiter via applyGeneralProperties
 * ============================================================================ */
(function () {
    'use strict';

    const params = new URLSearchParams(window.location.search);

    const canvas = document.getElementById('glcanvas');
    const gl = canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: params.has('capture') || params.has('hideUI')
    });

    if (!gl) {
        const msg = document.createElement('div');
        msg.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#060c18;color:#dbeafe;font-size:1.1rem;padding:24px;text-align:center;';
        msg.textContent = 'WebGL 2.0 is required to run Night Sky Wallpaper Engine.';
        document.body.appendChild(msg);
        return;
    }

    // Track errors cleanly for debugging / automated verification
    window.__NS_ERRORS = [];
    window.addEventListener('error', (e) => window.__NS_ERRORS.push(String(e.message || e)));

    // ------------------------------------------------------------------------
    // Shader & Program Compilation Helpers
    // ------------------------------------------------------------------------
    function compileShader(type, src, label) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
            const log = gl.getShaderInfoLog(s);
            console.error(`Shader compile error [${label}]:`, log);
            window.__NS_ERRORS.push(`Shader [${label}]: ${log}`);
            gl.deleteShader(s);
            return null;
        }
        return s;
    }

    function createProgram(vsSrc, fsSrc, label) {
        const vs = compileShader(gl.VERTEX_SHADER, vsSrc, label + ':VS');
        const fs = compileShader(gl.FRAGMENT_SHADER, fsSrc, label + ':FS');
        const prog = gl.createProgram();
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
            const log = gl.getProgramInfoLog(prog);
            console.error(`Program link error [${label}]:`, log);
            window.__NS_ERRORS.push(`Link [${label}]: ${log}`);
            return null;
        }
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        return prog;
    }

    function getUniforms(prog, names) {
        const map = {};
        for (const n of names) map[n] = gl.getUniformLocation(prog, n);
        return map;
    }

    // Fullscreen triangle (optimal single draw call, zero diagonal seam)
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

    const S = window.NightSkyShaders;
    const progSky   = createProgram(S.FULLSCREEN_VS, S.SKY_MOUNTAIN_FS, 'SKY_MOUNTAIN');
    const progComp  = createProgram(S.FULLSCREEN_VS, S.COMPOSITE_FS, 'COMPOSITE');
    const progBloom = createProgram(S.FULLSCREEN_VS, S.BLOOM_EXTRACT_FS, 'BLOOM_EXTRACT');
    const progBlur  = createProgram(S.FULLSCREEN_VS, S.BLUR_FS, 'BLUR');
    const progFinal = createProgram(S.FULLSCREEN_VS, S.FINAL_FS, 'FINAL');

    // Bind vertex attrib location 0 across programs
    for (const p of [progSky, progComp, progBloom, progBlur, progFinal]) {
        if (!p) return;
        const loc = gl.getAttribLocation(p, 'in_vert');
        if (loc >= 0) {
            gl.enableVertexAttribArray(loc);
            gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
        }
    }

    const uSky = getUniforms(progSky, [
        'u_resolution', 'u_time', 'u_hdr_scale', 'u_quality',
        'u_rain_light', 'u_rain_heavy', 'u_snow_amt', 'u_wind_amt', 'u_fog_amt',
        'u_aurora_amt', 'u_aurora_color_mode', 'u_moon_phase_angle',
        'u_audio_mode', 'u_audio_bass', 'u_audio_mid', 'u_audio_high', 'u_audio_tex',
        'u_lightning', 'u_lightning_pos',
        'u_shooting_star', 'u_shooting_star_progress', 'u_shooting_star_brightness', 'u_shooting_star_len',
        'u_owl_data', 'u_owl_dir', 'u_owl_wing_phase',
        'u_santa_data', 'u_santa_dir', 'u_santa_phase',
        'u_parallax', 'u_cloud_tex', 'u_moon_tex', 'u_mountain_tex', 'u_santa_tex'
    ]);

    const uComp = getUniforms(progComp, [
        'u_scene_tex', 'u_cloud_tex',
        'u_fg_left_albedo', 'u_fg_left_data', 'u_fg_right_albedo', 'u_fg_right_data',
        'u_xmas_albedo', 'u_xmas_data', 'u_hamlet_tex', 'u_mountain_tex',
        'u_resolution', 'u_time', 'u_hdr_scale',
        'u_rain_light', 'u_rain_heavy', 'u_snow_amt', 'u_wind_amt', 'u_fog_amt',
        'u_aurora_amt', 'u_aurora_color_mode',
        'u_storm_purple_torch', 'u_show_fireflies', 'u_show_leaves', 'u_show_christmas_tree', 'u_show_distant_town',
        'u_audio_mode', 'u_audio_bass', 'u_audio_mid', 'u_audio_high',
        'u_lightning', 'u_lightning_pos', 'u_parallax', 'u_left_torch_uv', 'u_transition_blur'
    ]);

    const uBloom = getUniforms(progBloom, ['u_tex', 'u_hdr_scale', 'u_threshold']);
    const uBlur  = getUniforms(progBlur, ['u_tex', 'u_dir']);
    const uFinal = getUniforms(progFinal, ['u_main_tex', 'u_bloom_a', 'u_bloom_b', 'u_cloud_tex', 'u_hdr_scale', 'u_bloom_strength', 'u_transition_blur']);

    // ------------------------------------------------------------------------
    // Safe HDR Half-Float FBO Detection (with seamless RGBA8 fallback)
    // ------------------------------------------------------------------------
    const extCBF = gl.getExtension('EXT_color_buffer_float');
    const extCBHF = gl.getExtension('EXT_color_buffer_half_float');
    let useHalfFloat = !!(extCBF || extCBHF);
    let hdrScale = useHalfFloat ? 1.0 : 0.25;

    function createFBO(w, h, useFloat) {
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        if (useFloat) {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
        } else {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        }
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

        const fb = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        if (status !== gl.FRAMEBUFFER_COMPLETE) {
            gl.deleteFramebuffer(fb);
            gl.deleteTexture(tex);
            return null;
        }
        return { fb, tex, w, h };
    }

    function destroyFBO(f) {
        if (!f) return;
        gl.deleteFramebuffer(f.fb);
        gl.deleteTexture(f.tex);
    }

    // Build all procedural GPU textures once
    const assets = window.NightSkyTextures.buildAll(gl);
    const audioTexData = new Uint8Array(64);

    // ------------------------------------------------------------------------
    // Quality Preset & Viewport FBO Management
    // ------------------------------------------------------------------------
    let qualityPreset = 2; // 0=balanced, 1=high, 2=ultra
    let fboScene = null, fboMain = null;
    let fboBloomA1 = null, fboBloomA2 = null; // half-res
    let fboBloomB1 = null, fboBloomB2 = null; // quarter-res
    let internalW = 0, internalH = 0;

    function rebuildFBOs(w, h) {
        destroyFBO(fboScene); destroyFBO(fboMain);
        destroyFBO(fboBloomA1); destroyFBO(fboBloomA2);
        destroyFBO(fboBloomB1); destroyFBO(fboBloomB2);

        const tryCreate = (fw, fh) => {
            if (useHalfFloat) {
                const f = createFBO(fw, fh, true);
                if (f) return f;
                useHalfFloat = false;
                hdrScale = 0.25;
                console.warn('Falling back to RGBA8 FBO pipeline.');
            }
            return createFBO(fw, fh, false);
        };

        fboScene   = tryCreate(w, h);
        fboMain    = tryCreate(w, h);
        const hw = Math.max(2, Math.round(w * 0.5)), hh = Math.max(2, Math.round(h * 0.5));
        const qw = Math.max(2, Math.round(w * 0.25)), qh = Math.max(2, Math.round(h * 0.25));
        fboBloomA1 = tryCreate(hw, hh);
        fboBloomA2 = tryCreate(hw, hh);
        fboBloomB1 = tryCreate(qw, qh);
        fboBloomB2 = tryCreate(qw, qh);
    }

    function resize(force) {
        const baseDpr = Math.min(window.devicePixelRatio || 1, 2.0);
        const scale = qualityPreset === 2 ? 1.0 : (qualityPreset === 1 ? 0.85 : 0.68);
        const w = Math.max(320, Math.round(window.innerWidth * baseDpr * scale));
        const h = Math.max(200, Math.round(window.innerHeight * baseDpr * scale));
        if (force || w !== internalW || h !== internalH) {
            internalW = w;
            internalH = h;
            canvas.width = w;
            canvas.height = h;
            rebuildFBOs(w, h);
        }
    }
    window.addEventListener('resize', () => resize(false));
    resize(true);

    // ------------------------------------------------------------------------
    // Simulation State (Default Theme: Winter Snowfall + Arctic Cyan + Bright!)
    // ------------------------------------------------------------------------
    let current_weather_mode = 4; // Winter Snowfall default
    let auto_weather_preset = 4;
    let auto_weather_next_switch = performance.now() / 1000 + (180 + Math.random() * 70);

    let current_aurora_intensity_level = 3; // Bright (85%) continuous aurora default
    let current_aurora_color_mode = 2;      // Arctic Cyan default
    let aurora_color_setting = 'cyan';      // 'emerald' | 'purple' | 'cyan' | 'random'

    // New user-configurable toggles & modes
    let moon_phase_mode = 'full';     // full | crescent | gibbous | realtime
    let audio_reactive_mode = 1;      // 0=off, 1=atmospheric, 2=spectrum
    let audio_sensitivity = 1.0;
    let audio_demo_active = false;
    let mouse_parallax_enabled = true;
    let storm_purple_torch = true;
    let show_fireflies = true;
    let show_falling_leaves = false;
    let shooting_stars_enabled = true;
    let owl_enabled = true;
    let show_christmas_tree = true;
    let show_santa = true;
    let show_distant_town = true;
    let christmas_sounds_enabled = true;
    let targetFps = 0; // 0 = uncapped (native VSync)

    // Smooth crossfaded weather state (starts squarely in Winter Snowfall)
    let target_rain_light = 0, target_rain_heavy = 0, target_snow = 1.0, target_wind = 0.35, target_fog = 0.08, target_aurora = 0.85;
    let current_rain_light = 0, current_rain_heavy = 0, current_snow = 1.0, current_wind = 0.35, current_fog = 0.08, current_aurora = 0.85;
    let transition_blur = 0.0;

    // Start aurora in middle of a full bloom so landing frame always showcases Image 2 beauty
    let aurora_bloom_start = performance.now() / 1000 - 15.0;
    let next_aurora_bloom = performance.now() / 1000 + 30.0 + (80 + Math.random() * 70);

    // Astronomical lunar phase angle (radians: 0=full, PI=new, ~1.9=crescent, ~0.85=gibbous)
    function computeRealtimeMoonAngle() {
        const synodic = 29.530588853;
        const refNewMoon = Date.UTC(2000, 0, 6, 18, 14, 0);
        const days = (Date.now() - refNewMoon) / 86400000;
        const phase = ((days % synodic) + synodic) % synodic / synodic; // 0=new, 0.5=full
        // Angle from full moon: 0 at full, PI at new
        return Math.abs(phase - 0.5) * 2.0 * Math.PI;
    }

    function getMoonPhaseAngle() {
        if (moon_phase_mode === 'full') return 0.0;
        if (moon_phase_mode === 'crescent') return 1.98;
        if (moon_phase_mode === 'gibbous') return 0.82;
        return computeRealtimeMoonAngle();
    }

    // Mouse parallax tracking (smoothly damped)
    let targetParX = 0, targetParY = 0;
    let parX = 0, parY = 0;
    window.addEventListener('mousemove', (e) => {
        if (!mouse_parallax_enabled) return;
        targetParX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2.0;
        targetParY = (0.5 - e.clientY / Math.max(1, window.innerHeight)) * 2.0;
    }, { passive: true });
    window.addEventListener('mouseleave', () => { targetParX = 0; targetParY = 0; });

    // Lightning state
    let lightning_intensity = 0;
    let lightning_pos_x = 0.45, lightning_pos_y = 0.68;
    let next_lightning_time = performance.now() / 1000 + 3.5;
    let lightning_flash_sequence = [];

    function triggerLightning() {
        const now = performance.now() / 1000;
        next_lightning_time = now + 5.5 + Math.random() * 4.5;
        lightning_pos_x = 0.22 + Math.random() * 0.55;
        lightning_pos_y = 0.58 + Math.random() * 0.16;
        const v = Math.floor(Math.random() * 3);
        if (v === 0) {
            lightning_flash_sequence = [[now + 0.3, 0.3], [now + 0.45, 1.0], [now + 0.6, 0.55], [now + 0.78, 0.85], [now + 1.15, 0.0]];
        } else if (v === 1) {
            lightning_flash_sequence = [[now + 0.5, 0.2], [now + 0.62, 0.6], [now + 0.78, 0.1], [now + 1.8, 0.4], [now + 1.95, 1.0], [now + 2.25, 0.0]];
        } else {
            lightning_flash_sequence = [[now + 0.6, 0.3], [now + 0.75, 1.0], [now + 0.95, 0.35], [now + 1.4, 0.92], [now + 1.8, 0.0]];
        }
        playRealThunder(v);
    }

    function evaluateLightning() {
        const now = performance.now() / 1000;
        if (!lightning_flash_sequence.length) { lightning_intensity = 0; return; }
        if (now > lightning_flash_sequence[lightning_flash_sequence.length - 1][0]) {
            lightning_intensity = 0;
            lightning_flash_sequence = [];
            return;
        }
        for (let i = 0; i < lightning_flash_sequence.length - 1; i++) {
            const [t0, v0] = lightning_flash_sequence[i];
            const [t1, v1] = lightning_flash_sequence[i + 1];
            if (now >= t0 && now <= t1) {
                lightning_intensity = v0 + (v1 - v0) * ((now - t0) / Math.max(0.001, t1 - t0));
                return;
            }
        }
        lightning_intensity = 0;
    }

    // Shooting Star State
    let shooting_star_active = false;
    let ss_sx = 0.5, ss_sy = 0.75, ss_dx = -0.35, ss_dy = -0.18;
    let ss_prog = 0, ss_bright = 0, ss_len = 0.08, ss_dur = 1.0, ss_start = 0;
    let next_auto_shooting_star = performance.now() / 1000 + (7 + Math.random() * 18);

    function triggerShootingStar() {
        shooting_star_active = true;
        ss_start = performance.now() / 1000;
        ss_dur = 0.9 + Math.random() * 0.5;
        ss_len = 0.06 + Math.random() * 0.04;
        ss_prog = 0.001;
        ss_bright = 0;
        const left = Math.random() > 0.5;
        if (left) {
            ss_sx = 0.55 + Math.random() * 0.40;
            ss_sy = 0.72 + Math.random() * 0.23;
            const ang = (-166 + Math.random() * 24) * Math.PI / 180;
            const dist = 0.70 + Math.random() * 0.25;
            ss_dx = Math.cos(ang) * dist;
            ss_dy = Math.sin(ang) * dist;
        } else {
            ss_sx = 0.05 + Math.random() * 0.40;
            ss_sy = 0.72 + Math.random() * 0.23;
            const ang = (-38 + Math.random() * 24) * Math.PI / 180;
            const dist = 0.70 + Math.random() * 0.25;
            ss_dx = Math.cos(ang) * dist;
            ss_dy = Math.sin(ang) * dist;
        }
        next_auto_shooting_star = performance.now() / 1000 + (7 + Math.random() * 18);
    }

    // Flying Owl State
    let owl_active = false;
    let owl_sx = -0.08, owl_sy = 0.36, owl_ex = 1.08, owl_ey = 0.34;
    let owl_px = -0.1, owl_py = 0.36, owl_dx = 1, owl_dy = -0.05;
    let owl_scale = 0.015, owl_alpha = 0, owl_dur = 15, owl_start = 0;
    let owl_wing = 0, owl_sound_played = false;
    let next_owl_flight = performance.now() / 1000 + (28 + Math.random() * 42);
    let next_owl_ambient = performance.now() / 1000 + (30 + Math.random() * 30);

    function triggerOwlFlight() {
        owl_active = true;
        owl_start = performance.now() / 1000;
        owl_dur = 13 + Math.random() * 5;
        owl_scale = 0.014 + Math.random() * 0.004;
        owl_sound_played = false;
        const l2r = Math.random() > 0.5;
        owl_sx = l2r ? -0.08 : 1.08;
        owl_ex = l2r ? 1.08 : -0.08;
        owl_sy = 0.34 + Math.random() * 0.10;
        owl_ey = 0.32 + Math.random() * 0.09;
        const d = Math.hypot(owl_ex - owl_sx, owl_ey - owl_sy) || 1;
        owl_dx = (owl_ex - owl_sx) / d;
        owl_dy = (owl_ey - owl_sy) / d;
        owl_px = owl_sx; owl_py = owl_sy; owl_alpha = 0; owl_wing = 0;
        next_owl_flight = performance.now() / 1000 + owl_dur + (45 + Math.random() * 45);
    }

    // Distant Flying Santa Sleigh & Reindeer State (every 45-85s!)
    let santa_active = false;
    let santa_sx = -0.14, santa_sy = 0.72, santa_ex = 1.14, santa_ey = 0.76;
    let santa_px = -0.14, santa_py = 0.72, santa_dx = 1, santa_dy = 0.04;
    let santa_scale = 0.068, santa_alpha = 0, santa_dur = 16.0, santa_start = 0, santa_phase = 0;
    let next_santa_flight = performance.now() / 1000 + (22 + Math.random() * 35);

    function triggerSantaFlight() {
        santa_active = true;
        santa_start = performance.now() / 1000;
        santa_dur = 14.0 + Math.random() * 5.0;
        santa_scale = 0.044 + Math.random() * 0.012;
        const l2r = Math.random() > 0.35;
        santa_sx = l2r ? -0.14 : 1.14;
        santa_ex = l2r ? 1.14 : -0.14;
        santa_sy = 0.67 + Math.random() * 0.10;
        santa_ey = 0.70 + Math.random() * 0.10;
        const d = Math.hypot(santa_ex - santa_sx, santa_ey - santa_sy) || 1;
        santa_dx = (santa_ex - santa_sx) / d;
        santa_dy = (santa_ey - santa_sy) / d;
        santa_px = santa_sx; santa_py = santa_sy; santa_alpha = 0; santa_phase = 0;
        next_santa_flight = performance.now() / 1000 + santa_dur + (45 + Math.random() * 40);
        playSleighBells(santa_dur);
    }

    // ------------------------------------------------------------------------
    // Wallpaper Engine Real-Time Desktop Audio Listener (Music Sync!)
    // ------------------------------------------------------------------------
    const rawBands = new Float32Array(64);
    const smoothBands = new Float32Array(64);
    let audioBass = 0, audioMid = 0, audioHigh = 0;
    let lastLiveAudioTime = 0;

    function handleAudioArray(audioArray) {
        if (!audioArray || audioArray.length < 128) return;
        lastLiveAudioTime = performance.now() / 1000;
        for (let i = 0; i < 64; i++) {
            const stereo = (audioArray[i] + audioArray[i + 64]) * 0.5;
            rawBands[i] = Math.min(1.5, Math.max(0.0, stereo));
        }
    }

    if (typeof window.wallpaperRegisterAudioListener === 'function') {
        window.wallpaperRegisterAudioListener(handleAudioArray);
    }

    function updateAudioReactive(elapsed, dt) {
        const nowSec = performance.now() / 1000;
        const usingLive = (nowSec - lastLiveAudioTime) < 1.0;

        if (!usingLive && audio_demo_active) {
            // Pleasant musical wave simulation for testing in regular browsers
            const beat = Math.pow(Math.max(0, Math.sin(elapsed * 2.1 * Math.PI * 0.5)), 4.0);
            for (let i = 0; i < 64; i++) {
                const t = i / 63;
                const bassWave = Math.exp(-t * 5.0) * (0.28 + beat * 0.72);
                const midWave = Math.exp(-Math.pow((t - 0.38) * 4.0, 2.0)) * (0.22 + 0.38 * (0.5 + 0.5 * Math.sin(elapsed * 3.4 + i * 0.35)));
                const hiWave = Math.exp(-Math.pow((t - 0.78) * 4.5, 2.0)) * (0.12 + 0.32 * (0.5 + 0.5 * Math.cos(elapsed * 7.2 + i * 0.6)));
                rawBands[i] = bassWave + midWave + hiWave;
            }
        } else if (!usingLive) {
            for (let i = 0; i < 64; i++) rawBands[i] *= 0.90;
        }

        const rise = Math.min(1.0, dt * 14.0);
        const fall = Math.min(1.0, dt * 4.5);
        let bSum = 0, mSum = 0, hSum = 0;

        for (let i = 0; i < 64; i++) {
            const target = Math.min(1.0, rawBands[i] * audio_sensitivity);
            smoothBands[i] += (target - smoothBands[i]) * (target > smoothBands[i] ? rise : fall);
            audioTexData[i] = Math.round(Math.min(1.0, Math.max(0.0, smoothBands[i])) * 255);
            if (i < 8) bSum += smoothBands[i];
            else if (i < 30) mSum += smoothBands[i];
            else hSum += smoothBands[i];
        }

        audioBass = bSum / 8.0;
        audioMid  = mSum / 22.0;
        audioHigh = hSum / 34.0;

        gl.activeTexture(gl.TEXTURE5);
        gl.bindTexture(gl.TEXTURE_2D, assets.audioTex);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 64, 1, gl.RED, gl.UNSIGNED_BYTE, audioTexData);
    }

    // ------------------------------------------------------------------------
    // Authentic Nature + Real Recorded Christmas Audio Engine
    // ------------------------------------------------------------------------
    let audioCtx = null;
    let soundEnabled = false;
    let gainMaster, gainTorch, gainWater, gainWind, gainRainL, gainRainH, gainSnow, gainCrickets, gainXmasBox;
    let next_xmas_chime_time = performance.now() / 1000 + (35 + Math.random() * 30);
    const audioBuffers = {};
    const audioFiles = {
        torch: 'assets/audio/torch.ogg',
        water: 'assets/audio/water.ogg',
        wind: 'assets/audio/wind.ogg',
        rain_l: 'assets/audio/rain_light.ogg',
        rain_h: 'assets/audio/rain_heavy.ogg',
        snow: 'assets/audio/snow.ogg',
        crickets: 'assets/audio/crickets.ogg',
        thunder_1: 'assets/audio/thunder_1.wav',
        thunder_2: 'assets/audio/thunder_2.wav',
        thunder_3: 'assets/audio/thunder_3.wav',
        owl_1: 'assets/audio/owl_1.ogg',
        owl_2: 'assets/audio/owl_2.ogg',
        owl_3: 'assets/audio/owl_3.ogg',
        owl_4: 'assets/audio/owl_4.ogg',
        owl_5: 'assets/audio/owl_5.ogg',
        sleigh_bells: 'assets/audio/sleigh_bells.wav',
        xmas_box: 'assets/audio/christmas_music_box.ogg',
        xmas_chimes: 'assets/audio/christmas_chimes.ogg'
    };

    async function loadAudioFile(key, url) {
        try {
            const resp = await fetch(url);
            if (!resp.ok) return;
            const buf = await resp.arrayBuffer();
            audioBuffers[key] = await audioCtx.decodeAudioData(buf);
        } catch (e) {
            // Silent ignore on file:/// CORS restrictions outside Wallpaper Engine
        }
    }

    function createLoop(buf, g) {
        if (!buf) return;
        const src = audioCtx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.connect(g);
        src.start();
    }

    async function initAudioEngine() {
        if (audioCtx) return;
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        audioCtx = new AC();
        gainMaster   = audioCtx.createGain(); gainMaster.gain.setValueAtTime(0.90, audioCtx.currentTime); gainMaster.connect(audioCtx.destination);
        gainTorch    = audioCtx.createGain(); gainTorch.gain.setValueAtTime(0.32, audioCtx.currentTime); gainTorch.connect(gainMaster);
        gainWater    = audioCtx.createGain(); gainWater.gain.setValueAtTime(0.22, audioCtx.currentTime); gainWater.connect(gainMaster);
        gainWind     = audioCtx.createGain(); gainWind.gain.setValueAtTime(0.04, audioCtx.currentTime); gainWind.connect(gainMaster);
        gainRainL    = audioCtx.createGain(); gainRainL.gain.setValueAtTime(0.0, audioCtx.currentTime); gainRainL.connect(gainMaster);
        gainRainH    = audioCtx.createGain(); gainRainH.gain.setValueAtTime(0.0, audioCtx.currentTime); gainRainH.connect(gainMaster);
        gainSnow     = audioCtx.createGain(); gainSnow.gain.setValueAtTime(0.0, audioCtx.currentTime); gainSnow.connect(gainMaster);
        gainCrickets = audioCtx.createGain(); gainCrickets.gain.setValueAtTime(0.22, audioCtx.currentTime); gainCrickets.connect(gainMaster);
        gainXmasBox  = audioCtx.createGain(); gainXmasBox.gain.setValueAtTime(christmas_sounds_enabled ? 0.16 : 0.0, audioCtx.currentTime); gainXmasBox.connect(gainMaster);

        await Promise.all(Object.entries(audioFiles).map(([k, u]) => loadAudioFile(k, u)));
        createLoop(audioBuffers.torch, gainTorch);
        createLoop(audioBuffers.water, gainWater);
        createLoop(audioBuffers.wind, gainWind);
        createLoop(audioBuffers.rain_l, gainRainL);
        createLoop(audioBuffers.rain_h, gainRainH);
        createLoop(audioBuffers.snow, gainSnow);
        createLoop(audioBuffers.crickets, gainCrickets);
        createLoop(audioBuffers.xmas_box, gainXmasBox);
    }

    function playSleighBells(dur) {
        if (!soundEnabled || !christmas_sounds_enabled || !audioCtx) return;
        const buf = audioBuffers.sleigh_bells;
        if (!buf) return;
        const now = audioCtx.currentTime;
        const src = audioCtx.createBufferSource();
        src.buffer = buf;
        const playDur = Math.min(dur || buf.duration, Math.max(4.0, buf.duration));
        src.loop = playDur > buf.duration;
        const g = audioCtx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.28, now + Math.min(1.5, playDur * 0.25));
        g.gain.setValueAtTime(0.28, Math.max(now + 1.5, now + playDur - 2.0));
        g.gain.linearRampToValueAtTime(0.0001, now + playDur);
        src.connect(g); g.connect(gainMaster);
        src.start(now);
        src.stop(now + playDur + 0.05);
    }

    function playChristmasChimes() {
        if (!soundEnabled || !christmas_sounds_enabled || !audioCtx) return;
        const buf = audioBuffers.xmas_chimes;
        if (!buf) return;
        const src = audioCtx.createBufferSource();
        src.buffer = buf;
        const g = audioCtx.createGain();
        g.gain.setValueAtTime(0.14, audioCtx.currentTime);
        src.connect(g); g.connect(gainMaster); src.start();
    }

    function playRealThunder(v) {
        if (!soundEnabled || !audioCtx) return;
        const buf = audioBuffers[v === 0 ? 'thunder_1' : (v === 1 ? 'thunder_2' : 'thunder_3')] || audioBuffers.thunder_1;
        if (!buf) return;
        const src = audioCtx.createBufferSource();
        src.buffer = buf;
        const g = audioCtx.createGain();
        g.gain.setValueAtTime(0.95, audioCtx.currentTime);
        src.connect(g); g.connect(gainMaster); src.start();
    }

    function playRealOwl() {
        if (!soundEnabled || !audioCtx) return;
        const buf = audioBuffers['owl_' + (1 + Math.floor(Math.random() * 5))];
        if (!buf) return;
        const src = audioCtx.createBufferSource();
        src.buffer = buf;
        const g = audioCtx.createGain();
        g.gain.setValueAtTime(0.35, audioCtx.currentTime);
        src.connect(g); g.connect(gainMaster); src.start();
    }

    function startAudio() {
        initAudioEngine();
        if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
        soundEnabled = true;
        const b = document.getElementById('sound-banner');
        if (b) b.classList.add('hidden');
        const btn = document.getElementById('btn-sound-toggle');
        if (btn) btn.innerText = '🔊';
    }

    if (!params.has('hideUI')) {
        window.addEventListener('click', () => { if (!soundEnabled) startAudio(); }, { once: true });
    }

    function toggleAudio() {
        if (!audioCtx) { startAudio(); return; }
        soundEnabled = !soundEnabled;
        if (soundEnabled) {
            audioCtx.resume();
            gainMaster.gain.setValueAtTime(0.90, audioCtx.currentTime);
            document.getElementById('btn-sound-toggle').innerText = '🔊';
        } else {
            gainMaster.gain.setValueAtTime(0.0, audioCtx.currentTime);
            document.getElementById('btn-sound-toggle').innerText = '🔇';
        }
    }

    // ------------------------------------------------------------------------
    // UI Controls, Labels, Clock & Hotkeys
    // ------------------------------------------------------------------------
    const fixedClock = params.get('clock');
    const fixedDate = params.get('date');

    function updateClock() {
        if (fixedClock) {
            document.getElementById('clock-time').innerText = fixedClock;
            if (fixedDate) document.getElementById('clock-date').innerText = fixedDate;
            return;
        }
        const now = new Date();
        document.getElementById('clock-time').innerText =
            `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        document.getElementById('clock-date').innerText =
            now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    }
    setInterval(updateClock, 1000);
    updateClock();

    function applyWeatherPresetInstant(mode) {
        if (mode === 0) [current_rain_light, current_rain_heavy, current_snow, current_wind, current_fog] = [0, 0, 0, 0, 0];
        else if (mode === 1) [current_rain_light, current_rain_heavy, current_snow, current_wind, current_fog] = [0, 0, 0, 1, 0];
        else if (mode === 2) [current_rain_light, current_rain_heavy, current_snow, current_wind, current_fog] = [1, 0, 0, 0.25, 0.08];
        else if (mode === 3) [current_rain_light, current_rain_heavy, current_snow, current_wind, current_fog] = [0, 1, 0, 0.85, 0.18];
        else if (mode === 4) [current_rain_light, current_rain_heavy, current_snow, current_wind, current_fog] = [0, 0, 1, 0.35, 0.08];
        else if (mode === 5) [current_rain_light, current_rain_heavy, current_snow, current_wind, current_fog] = [0, 0, 0, 0, 1];
    }

    function setWeather(mode) {
        current_weather_mode = mode;
        for (let i = 0; i <= 6; i++) {
            const el = document.getElementById(`btn-w${i}`);
            if (el) el.classList.toggle('active', i === mode);
        }
    }

    function refreshControlLabels() {
        const aLabels = ['Off (0%)', 'Soft (30%)', 'Moderate (55%)', 'Bright (85%)', 'Auto Bloom'];
        const cLabels = ['Emerald', 'Purple/Violet', 'Arctic Cyan'];
        const mLabels = { full: 'Full', crescent: 'Crescent', gibbous: 'Gibbous', realtime: 'Real-Time' };
        const auLabels = ['Off', 'Atmospheric', 'Sky Spectrum'];
        const qLabels = ['Balanced', 'High', 'Ultra'];

        const elA = document.getElementById('btn-aurora-int');
        if (elA) elA.innerText = `Aurora: ${aLabels[current_aurora_intensity_level]} [T]`;
        const elC = document.getElementById('btn-aurora-col');
        if (elC) elC.innerText = `Color: ${cLabels[current_aurora_color_mode]} [N]`;
        const elM = document.getElementById('btn-moon-phase');
        if (elM) elM.innerText = `Moon: ${mLabels[moon_phase_mode] || 'Full'} [P]`;
        const elAu = document.getElementById('btn-audio-mode');
        if (elAu) elAu.innerText = `Music: ${auLabels[audio_reactive_mode]} [V]`;
        const elDemo = document.getElementById('btn-audio-demo');
        if (elDemo) elDemo.classList.toggle('active', audio_demo_active);
        const elQ = document.getElementById('btn-quality');
        if (elQ) elQ.innerText = `Quality: ${qLabels[qualityPreset]} [Q]`;
        const elTree = document.getElementById('btn-xmas-tree');
        if (elTree) elTree.classList.toggle('active', show_christmas_tree);
        const elTown = document.getElementById('btn-distant-town');
        if (elTown) elTown.classList.toggle('active', show_distant_town);
        const elXAudio = document.getElementById('btn-xmas-audio');
        if (elXAudio) elXAudio.classList.toggle('active', christmas_sounds_enabled);
        for (let i = 0; i <= 6; i++) {
            const elW = document.getElementById(`btn-w${i}`);
            if (elW) elW.classList.toggle('active', i === current_weather_mode);
        }
    }

    function toggleChristmasTree() {
        show_christmas_tree = !show_christmas_tree;
        refreshControlLabels();
    }

    function toggleDistantTown() {
        show_distant_town = !show_distant_town;
        refreshControlLabels();
    }

    function toggleChristmasSounds() {
        christmas_sounds_enabled = !christmas_sounds_enabled;
        if (gainXmasBox && audioCtx) {
            gainXmasBox.gain.setTargetAtTime(christmas_sounds_enabled ? 0.16 : 0.0, audioCtx.currentTime, 0.25);
        }
        refreshControlLabels();
    }

    function cycleAuroraIntensity() {
        current_aurora_intensity_level = (current_aurora_intensity_level + 1) % 5;
        refreshControlLabels();
    }

    function cycleAuroraColor() {
        current_aurora_color_mode = (current_aurora_color_mode + 1) % 3;
        aurora_color_setting = ['emerald', 'purple', 'cyan'][current_aurora_color_mode];
        refreshControlLabels();
    }

    function cycleMoonPhase() {
        const order = ['full', 'crescent', 'gibbous', 'realtime'];
        moon_phase_mode = order[(order.indexOf(moon_phase_mode) + 1) % order.length];
        refreshControlLabels();
    }

    function cycleAudioReactive() {
        audio_reactive_mode = (audio_reactive_mode + 1) % 3;
        refreshControlLabels();
    }

    function toggleAudioDemo() {
        audio_demo_active = !audio_demo_active;
        if (audio_demo_active && audio_reactive_mode === 0) audio_reactive_mode = 1;
        refreshControlLabels();
    }

    function cycleQuality() {
        qualityPreset = (qualityPreset + 1) % 3;
        resize(true);
        refreshControlLabels();
    }

    function toggleMenu() {
        document.getElementById('controls-panel').classList.toggle('visible');
    }

    function toggleFullscreen() {
        if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
        else document.exitFullscreen().catch(() => {});
    }

    // Expose UI handlers globally for onclick bindings
    window.setWeather = setWeather;
    window.cycleAuroraIntensity = cycleAuroraIntensity;
    window.cycleAuroraColor = cycleAuroraColor;
    window.cycleMoonPhase = cycleMoonPhase;
    window.cycleAudioReactive = cycleAudioReactive;
    window.toggleAudioDemo = toggleAudioDemo;
    window.cycleQuality = cycleQuality;
    window.triggerShootingStar = triggerShootingStar;
    window.triggerOwlFlight = triggerOwlFlight;
    window.triggerSantaFlight = triggerSantaFlight;
    window.toggleChristmasTree = toggleChristmasTree;
    window.toggleDistantTown = toggleDistantTown;
    window.toggleChristmasSounds = toggleChristmasSounds;
    window.toggleMenu = toggleMenu;
    window.toggleAudio = toggleAudio;
    window.startAudio = startAudio;
    window.toggleFullscreen = toggleFullscreen;

    window.addEventListener('keydown', (e) => {
        const k = e.key.toLowerCase();
        if (k === '1') setWeather(0);
        else if (k === '2') setWeather(1);
        else if (k === '3') setWeather(2);
        else if (k === '4') setWeather(3);
        else if (k === '5') setWeather(4);
        else if (k === '6') setWeather(5);
        else if (k === 'a' || k === ' ') setWeather(6);
        else if (k === 't') cycleAuroraIntensity();
        else if (k === 'n') cycleAuroraColor();
        else if (k === 'p') cycleMoonPhase();
        else if (k === 'v') cycleAudioReactive();
        else if (k === 'q') cycleQuality();
        else if (k === 's') triggerShootingStar();
        else if (k === 'o') triggerOwlFlight();
        else if (k === 'c') triggerSantaFlight();
        else if (k === 'x') toggleChristmasTree();
        else if (k === 'd') toggleDistantTown();
        else if (k === 'm') toggleAudio();
        else if (k === 'b' || k === 'h') toggleMenu();
    });

    // ------------------------------------------------------------------------
    // Wallpaper Engine Properties Listener (All v1 + v2 properties wired!)
    // ------------------------------------------------------------------------
    window.wallpaperPropertyListener = {
        applyGeneralProperties: function (properties) {
            if (properties && properties.fps !== undefined) {
                targetFps = Number(properties.fps) || 0;
            }
        },
        applyUserProperties: function (properties) {
            if (!properties) return;
            if (properties.show_clock) {
                document.getElementById('clock-container').style.display = properties.show_clock.value ? 'block' : 'none';
            }
            if (properties.show_ui_buttons) {
                document.getElementById('controls-panel').classList.toggle('visible', properties.show_ui_buttons.value);
            }
            if (properties.weather_mode) {
                const map = { clear: 0, breeze: 1, light_rain: 2, heavy_rain: 3, snow: 4, fog: 5, auto: 6 };
                if (map[properties.weather_mode.value] !== undefined) setWeather(map[properties.weather_mode.value]);
            }
            if (properties.aurora_intensity) {
                const map = { off: 0, soft: 1, moderate: 2, bright: 3, auto: 4 };
                if (map[properties.aurora_intensity.value] !== undefined) current_aurora_intensity_level = map[properties.aurora_intensity.value];
            }
            if (properties.aurora_color) {
                aurora_color_setting = properties.aurora_color.value;
                const map = { emerald: 0, purple: 1, cyan: 2, random: 3 };
                const v = map[properties.aurora_color.value];
                if (v !== undefined) current_aurora_color_mode = (v === 3) ? Math.floor(Math.random() * 3) : v;
            }
            if (properties.shooting_stars) shooting_stars_enabled = !!properties.shooting_stars.value;
            if (properties.owl_silhouette) owl_enabled = !!properties.owl_silhouette.value;
            if (properties.show_christmas_tree) show_christmas_tree = !!properties.show_christmas_tree.value;
            if (properties.show_santa) show_santa = !!properties.show_santa.value;
            if (properties.show_distant_town !== undefined) show_distant_town = !!properties.show_distant_town.value;
            if (properties.christmas_sounds !== undefined) {
                christmas_sounds_enabled = !!properties.christmas_sounds.value;
                if (gainXmasBox && audioCtx) {
                    gainXmasBox.gain.setTargetAtTime(christmas_sounds_enabled ? 0.16 : 0.0, audioCtx.currentTime, 0.25);
                }
            }
            if (properties.moon_phase) moon_phase_mode = properties.moon_phase.value;
            if (properties.audio_reactive_mode) {
                const map = { off: 0, atmospheric: 1, spectrum: 2 };
                if (map[properties.audio_reactive_mode.value] !== undefined) audio_reactive_mode = map[properties.audio_reactive_mode.value];
            }
            if (properties.audio_sensitivity !== undefined) {
                audio_sensitivity = Number(properties.audio_sensitivity.value);
            }
            if (properties.quality_preset) {
                const map = { balanced: 0, high: 1, ultra: 2 };
                if (map[properties.quality_preset.value] !== undefined) {
                    qualityPreset = map[properties.quality_preset.value];
                    resize(true);
                }
            }
            if (properties.mouse_parallax) {
                mouse_parallax_enabled = !!properties.mouse_parallax.value;
                if (!mouse_parallax_enabled) { targetParX = 0; targetParY = 0; }
            }
            if (properties.storm_purple_torch) storm_purple_torch = !!properties.storm_purple_torch.value;
            if (properties.show_fireflies) show_fireflies = !!properties.show_fireflies.value;
            if (properties.show_falling_leaves) show_falling_leaves = !!properties.show_falling_leaves.value;
            if (properties.sound_enabled) {
                if (!properties.sound_enabled.value) {
                    if (soundEnabled && audioCtx) {
                        soundEnabled = false;
                        gainMaster.gain.setValueAtTime(0.0, audioCtx.currentTime);
                        document.getElementById('btn-sound-toggle').innerText = '🔇';
                    }
                } else {
                    if (!soundEnabled) startAudio();
                }
            }
            refreshControlLabels();
        }
    };

    // ------------------------------------------------------------------------
    // Optional Deterministic URL Query Params (for live visual verification)
    // ------------------------------------------------------------------------
    let timeOffset = parseFloat(params.get('t') || '0') || 0;
    if (params.has('weather')) {
        const wMap = { clear: 0, breeze: 1, light_rain: 2, heavy_rain: 3, snow: 4, fog: 5, auto: 6 };
        const wm = wMap[params.get('weather')];
        if (wm !== undefined) {
            setWeather(wm);
            if (wm < 6) applyWeatherPresetInstant(wm);
        }
    }
    if (params.has('aurora')) {
        const aMap = { off: 0, soft: 1, moderate: 2, bright: 3, auto: 4 };
        const am = aMap[params.get('aurora')];
        if (am !== undefined) {
            current_aurora_intensity_level = am;
            const vals = [0.0, 0.30, 0.55, 0.85, 0.85];
            current_aurora = target_aurora = vals[am];
        }
    }
    if (params.has('auroraColor')) {
        const ac = params.get('auroraColor');
        const cMap = { emerald: 0, purple: 1, cyan: 2 };
        const cm = cMap[ac];
        if (cm !== undefined) {
            current_aurora_color_mode = cm;
            aurora_color_setting = ac;
        }
    }
    if (params.has('moon')) {
        moon_phase_mode = params.get('moon');
    }
    if (params.has('audioMode')) {
        const mMap = { off: 0, atmospheric: 1, spectrum: 2 };
        const mm = mMap[params.get('audioMode')];
        if (mm !== undefined) audio_reactive_mode = mm;
    }
    if (params.get('audioDemo') === '1') audio_demo_active = true;
    if (params.get('fireflies') === '0') show_fireflies = false;
    if (params.get('leaves') === '0') show_falling_leaves = false;
    if (params.get('leaves') === '1') show_falling_leaves = true;
    if (params.get('xmas') === '0') show_christmas_tree = false;
    if (params.get('village') === '0') show_distant_town = false;
    if (params.get('village') === '1') show_distant_town = true;
    if (params.has('parallaxX')) {
        const px = Math.max(-1, Math.min(1, parseFloat(params.get('parallaxX')) || 0));
        parX = targetParX = px;
    }
    if (params.has('parallaxY')) {
        const py = Math.max(-1, Math.min(1, parseFloat(params.get('parallaxY')) || 0));
        parY = targetParY = py;
    }
    if (params.get('triggerSanta') === '1') {
        santa_active = true;
        santa_sx = -0.10; santa_ex = 1.10; santa_sy = 0.72; santa_ey = 0.77;
        santa_px = 0.44; santa_py = 0.755; santa_dx = 1; santa_dy = 0.05;
        santa_scale = 0.050; santa_alpha = 0.92; santa_dur = 22.0;
        santa_start = performance.now() / 1000 - 9.8;
    }
    if (params.has('santaProgress')) {
        const sp = Math.max(0.0, Math.min(1.0, parseFloat(params.get('santaProgress')) || 0.0));
        santa_active = true;
        santa_sx = -0.05; santa_ex = 1.05; santa_sy = 0.72; santa_ey = 0.77;
        santa_px = -0.05 + sp * 1.10;
        santa_py = 0.72 + sp * 0.05 + Math.sin(sp * Math.PI) * 0.045;
        santa_dx = 1; santa_dy = 0.05;
        santa_scale = 0.050;
        santa_alpha = sp < 0.08 ? sp / 0.08 : (sp > 0.92 ? (1.0 - sp) / 0.08 : 0.95);
        santa_dur = 22.0;
        santa_start = performance.now() / 1000 - sp * 12.0;
    }
    if (params.get('hideUI') === '1') {
        const sb = document.getElementById('sound-banner');
        const qa = document.getElementById('quick-actions');
        if (sb) sb.style.display = 'none';
        if (qa) qa.style.display = 'none';
    }
    if (params.get('hideClock') === '1') {
        document.getElementById('clock-container').style.display = 'none';
    }
    if (params.get('triggerLightning') === '1') {
        lightning_intensity = 0.85;
        lightning_pos_x = 0.42;
        lightning_pos_y = 0.68;
    }
    if (params.get('triggerOwl') === '1') {
        owl_active = true;
        owl_px = 0.30; owl_py = 0.41; owl_dx = 1; owl_dy = -0.02;
        owl_scale = 0.017; owl_alpha = 0.9; owl_wing = 0.35;
        owl_start = performance.now() / 1000 - 3.0;
        owl_dur = 20.0;
        owl_sx = 0.25; owl_sy = 0.41; owl_ex = 0.90; owl_ey = 0.39;
    }
    if (params.get('triggerMeteor') === '1') {
        shooting_star_active = true;
        ss_sx = 0.48; ss_sy = 0.88; ss_dx = -0.32; ss_dy = -0.18;
        ss_len = 0.09; ss_start = performance.now() / 1000 - 0.35; ss_dur = 1.6;
    }
    refreshControlLabels();

    // ------------------------------------------------------------------------
    // Multi-Pass Render Loop
    // ------------------------------------------------------------------------
    let lastTime = performance.now();
    let lastFrameDraw = 0;
    const startTime = performance.now();

    function drawFullscreen() {
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function runBlurPass(srcFBO, tmpFBO) {
        gl.useProgram(progBlur);
        gl.activeTexture(gl.TEXTURE0);
        gl.uniform1i(uBlur.u_tex, 0);

        // Horizontal blur: src -> tmp
        gl.bindFramebuffer(gl.FRAMEBUFFER, tmpFBO.fb);
        gl.viewport(0, 0, tmpFBO.w, tmpFBO.h);
        gl.bindTexture(gl.TEXTURE_2D, srcFBO.tex);
        gl.uniform2f(uBlur.u_dir, 1.0 / srcFBO.w, 0.0);
        drawFullscreen();

        // Vertical blur: tmp -> src
        gl.bindFramebuffer(gl.FRAMEBUFFER, srcFBO.fb);
        gl.bindTexture(gl.TEXTURE_2D, tmpFBO.tex);
        gl.uniform2f(uBlur.u_dir, 0.0, 1.0 / tmpFBO.h);
        drawFullscreen();
    }

    function render(now) {
        requestAnimationFrame(render);

        if (targetFps > 0 && (now - lastFrameDraw) < (1000 / targetFps) - 1.5) return;
        lastFrameDraw = now;

        const currentTime = now / 1000;
        const elapsed = (now - startTime) / 1000 + timeOffset;
        const dt = Math.max(0.0, Math.min(0.1, (now - lastTime) / 1000));
        lastTime = now;

        // Smooth mouse parallax damping
        const parBlend = Math.min(1.0, dt * 4.2);
        parX += (targetParX - parX) * parBlend;
        parY += (targetParY - parY) * parBlend;

        // Update audio-reactive FFT & bands
        updateAudioReactive(elapsed, dt);

        // 1. Weather targets (6 weather states + auto 180-250s cycle)
        if (current_weather_mode === 0) [target_rain_light, target_rain_heavy, target_snow, target_wind, target_fog] = [0, 0, 0, 0, 0];
        else if (current_weather_mode === 1) [target_rain_light, target_rain_heavy, target_snow, target_wind, target_fog] = [0, 0, 0, 1, 0];
        else if (current_weather_mode === 2) [target_rain_light, target_rain_heavy, target_snow, target_wind, target_fog] = [1, 0, 0, 0.25, 0.08];
        else if (current_weather_mode === 3) [target_rain_light, target_rain_heavy, target_snow, target_wind, target_fog] = [0, 1, 0, 0.85, 0.18];
        else if (current_weather_mode === 4) [target_rain_light, target_rain_heavy, target_snow, target_wind, target_fog] = [0, 0, 1, 0.35, 0.08];
        else if (current_weather_mode === 5) [target_rain_light, target_rain_heavy, target_snow, target_wind, target_fog] = [0, 0, 0, 0, 1];
        else {
            if (currentTime >= auto_weather_next_switch) {
                const pool = [0, 1, 2, 3, 4, 5].filter((m) => m !== auto_weather_preset);
                auto_weather_preset = pool[Math.floor(Math.random() * pool.length)];
                auto_weather_next_switch = currentTime + 180 + Math.random() * 70;
            }
            if (auto_weather_preset === 0) [target_rain_light, target_rain_heavy, target_snow, target_wind, target_fog] = [0, 0, 0, 0, 0];
            else if (auto_weather_preset === 1) [target_rain_light, target_rain_heavy, target_snow, target_wind, target_fog] = [0, 0, 0, 1, 0];
            else if (auto_weather_preset === 2) [target_rain_light, target_rain_heavy, target_snow, target_wind, target_fog] = [1, 0, 0, 0.25, 0.08];
            else if (auto_weather_preset === 3) [target_rain_light, target_rain_heavy, target_snow, target_wind, target_fog] = [0, 1, 0, 0.85, 0.18];
            else if (auto_weather_preset === 4) [target_rain_light, target_rain_heavy, target_snow, target_wind, target_fog] = [0, 0, 1, 0.35, 0.08];
            else [target_rain_light, target_rain_heavy, target_snow, target_wind, target_fog] = [0, 0, 0, 0, 1];
        }

        // 2. Aurora bloom scheduler
        if (current_aurora_intensity_level === 0) target_aurora = 0.0;
        else if (current_aurora_intensity_level === 1) target_aurora = 0.30;
        else if (current_aurora_intensity_level === 2) target_aurora = 0.55;
        else if (current_aurora_intensity_level === 3) target_aurora = 0.85;
        else {
            const snowMult = current_snow > 0.25 ? 0.50 : 1.0;
            if (currentTime >= next_aurora_bloom && (currentTime - aurora_bloom_start) > 46.0) {
                aurora_bloom_start = currentTime;
                if (aurora_color_setting === 'random') {
                    current_aurora_color_mode = Math.floor(Math.random() * 3);
                }
                next_aurora_bloom = currentTime + 45.0 + (80 + Math.random() * 70) * snowMult;
            }
            const be = currentTime - aurora_bloom_start;
            if (be < 45.0) {
                if (be < 6.0) target_aurora = (be / 6.0) * 0.85;
                else if (be > 39.0) target_aurora = ((45.0 - be) / 6.0) * 0.85;
                else target_aurora = 0.85;
            } else target_aurora = 0.0;
        }

        // 3. Smooth S-curve weather crossfades + dreamy optical transition blur breath
        const max_delta = Math.max(
            Math.abs(target_rain_light - current_rain_light),
            Math.abs(target_rain_heavy - current_rain_heavy),
            Math.abs(target_snow - current_snow),
            Math.abs(target_wind - current_wind),
            Math.abs(target_fog - current_fog)
        );
        const smooth_rate = 1.0 - Math.exp(-dt * 0.42);
        const smooth_approach = (c, t) => Math.abs(t - c) < 0.002 ? t : c + (t - c) * smooth_rate;
        current_rain_light = smooth_approach(current_rain_light, target_rain_light);
        current_rain_heavy = smooth_approach(current_rain_heavy, target_rain_heavy);
        current_snow       = smooth_approach(current_snow, target_snow);
        current_wind       = smooth_approach(current_wind, target_wind);
        current_fog        = smooth_approach(current_fog, target_fog);
        current_aurora    += (target_aurora - current_aurora) * Math.min(1.0, dt * 1.5);

        const target_tblur = Math.min(1.0, max_delta * 1.8) * (1.0 - Math.max(0.0, 1.0 - max_delta * 4.5));
        transition_blur += (target_tblur - transition_blur) * Math.min(1.0, dt * 2.5);

        // 4. Lightning (unless pinned for verification)
        if (params.get('triggerLightning') !== '1') {
            if (current_rain_heavy > 0.35) {
                if (currentTime >= next_lightning_time) triggerLightning();
                evaluateLightning();
            } else lightning_intensity = 0.0;
        }

        // 5. Shooting stars
        if (shooting_star_active) {
            const nt = (currentTime - ss_start) / Math.max(0.01, ss_dur);
            if (nt >= 1.0) {
                shooting_star_active = false; ss_prog = 0; ss_bright = 0;
            } else {
                ss_prog = nt;
                ss_bright = nt < 0.08 ? nt / 0.08 : (nt > 0.84 ? (1.0 - nt) / 0.16 : 1.0);
            }
        } else if (shooting_stars_enabled && current_rain_heavy < 0.30 && currentTime >= next_auto_shooting_star) {
            triggerShootingStar();
        }

        // 6. Flying Owl
        if (owl_active) {
            const fe = currentTime - owl_start;
            const nt = fe / Math.max(0.01, owl_dur);
            if (nt >= 1.0) {
                owl_active = false; owl_alpha = 0;
            } else {
                owl_px = owl_sx + (owl_ex - owl_sx) * nt;
                owl_py = owl_sy + (owl_ey - owl_sy) * nt + Math.sin(fe * 1.8) * 0.008;
                owl_alpha = nt < 0.12 ? nt / 0.12 : (nt > 0.85 ? (1.0 - nt) / 0.15 : 1.0);
                const cyc = fe % 3.6;
                owl_wing = cyc < 1.6 ? Math.sin(cyc * 11.5) * 0.85 : 0.05;
                if (soundEnabled && !owl_sound_played && nt >= 0.35 && nt <= 0.65) {
                    playRealOwl(); owl_sound_played = true;
                }
            }
        } else {
            owl_alpha = 0;
            if (owl_enabled && current_rain_heavy < 0.35 && currentTime >= next_owl_flight) triggerOwlFlight();
        }

        if (soundEnabled && owl_enabled && current_rain_heavy < 0.20 && !owl_active && currentTime >= next_owl_ambient) {
            playRealOwl();
            next_owl_ambient = currentTime + (30 + Math.random() * 30);
        }

        // 6B. Distant Flying Santa Sleigh Lifecycle
        if (santa_active) {
            const se = currentTime - santa_start;
            const nt = se / Math.max(0.01, santa_dur);
            if (nt >= 1.0) {
                santa_active = false; santa_alpha = 0;
            } else if (params.get('triggerSanta') !== '1' && !params.has('santaProgress')) {
                santa_px = santa_sx + (santa_ex - santa_sx) * nt;
                santa_py = santa_sy + (santa_ey - santa_sy) * nt + Math.sin(nt * Math.PI) * 0.045;
                santa_alpha = nt < 0.08 ? nt / 0.08 : (nt > 0.92 ? (1.0 - nt) / 0.08 : 1.0);
                santa_phase = (se * 7.5) % 4.0;
            } else {
                santa_phase = (se * 7.5) % 4.0;
            }
        } else {
            santa_alpha = 0;
            if (show_santa && current_rain_heavy < 0.40 && currentTime >= next_santa_flight) triggerSantaFlight();
        }

        // 7. Ambient Audio Mixing (+ occasional real Christmas chimes & music box loop)
        if (soundEnabled && audioCtx && gainTorch) {
            const na = audioCtx.currentTime;
            gainTorch.gain.setTargetAtTime(0.32, na, 0.1);
            gainWater.gain.setTargetAtTime(0.22 + current_wind * 0.12, na, 0.1);
            gainWind.gain.setTargetAtTime(0.04 + current_wind * 0.55 + current_rain_heavy * 0.25, na, 0.1);
            gainRainL.gain.setTargetAtTime(current_rain_light * 0.40, na, 0.1);
            gainRainH.gain.setTargetAtTime(current_rain_heavy * 0.75, na, 0.1);
            gainSnow.gain.setTargetAtTime(current_snow * 0.40, na, 0.1);
            const precip = Math.max(current_rain_light, Math.max(current_rain_heavy, current_snow));
            gainCrickets.gain.setTargetAtTime(Math.max(0.0, 0.22 * (1.0 - precip * 2.0) * (1.0 - current_wind * 0.6)), na, 0.1);
            if (gainXmasBox) {
                const xmasTarget = (christmas_sounds_enabled ? 0.16 : 0.0) * (1.0 - current_rain_heavy * 0.65);
                gainXmasBox.gain.setTargetAtTime(xmasTarget, na, 0.25);
            }
            if (christmas_sounds_enabled && current_rain_heavy < 0.35 && currentTime >= next_xmas_chime_time) {
                playChristmasChimes();
                next_xmas_chime_time = currentTime + (35 + Math.random() * 30);
            }
        }

        // ---------------- PASS 1: SKY, AURORA, CLOUDS, MOUNTAINS, OWL ----------------
        gl.bindVertexArray(vao);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fboScene.fb);
        gl.viewport(0, 0, fboScene.w, fboScene.h);
        gl.useProgram(progSky);

        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, assets.cloudTex);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, assets.moonTex);
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, assets.mountainTex);
        gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, assets.santaTex);
        gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, assets.audioTex);

        gl.uniform1i(uSky.u_cloud_tex, 0);
        gl.uniform1i(uSky.u_moon_tex, 1);
        gl.uniform1i(uSky.u_mountain_tex, 2);
        gl.uniform1i(uSky.u_santa_tex, 4);
        gl.uniform1i(uSky.u_audio_tex, 5);
        gl.uniform2f(uSky.u_resolution, fboScene.w, fboScene.h);
        gl.uniform1f(uSky.u_time, elapsed);
        gl.uniform1f(uSky.u_hdr_scale, hdrScale);
        gl.uniform1i(uSky.u_quality, qualityPreset);
        gl.uniform1f(uSky.u_rain_light, current_rain_light);
        gl.uniform1f(uSky.u_rain_heavy, current_rain_heavy);
        gl.uniform1f(uSky.u_snow_amt, current_snow);
        gl.uniform1f(uSky.u_wind_amt, current_wind);
        gl.uniform1f(uSky.u_fog_amt, current_fog);
        gl.uniform1f(uSky.u_aurora_amt, current_aurora);
        gl.uniform1i(uSky.u_aurora_color_mode, current_aurora_color_mode);
        gl.uniform1f(uSky.u_moon_phase_angle, getMoonPhaseAngle());
        gl.uniform1i(uSky.u_audio_mode, audio_reactive_mode);
        gl.uniform1f(uSky.u_audio_bass, audioBass);
        gl.uniform1f(uSky.u_audio_mid, audioMid);
        gl.uniform1f(uSky.u_audio_high, audioHigh);
        gl.uniform1f(uSky.u_lightning, lightning_intensity * Math.max(current_rain_heavy, params.get('triggerLightning') === '1' ? 1.0 : 0.0));
        gl.uniform2f(uSky.u_lightning_pos, lightning_pos_x, lightning_pos_y);
        gl.uniform4f(uSky.u_shooting_star, ss_sx, ss_sy, ss_dx, ss_dy);
        gl.uniform1f(uSky.u_shooting_star_progress, ss_prog);
        gl.uniform1f(uSky.u_shooting_star_brightness, ss_bright);
        gl.uniform1f(uSky.u_shooting_star_len, ss_len);
        gl.uniform4f(uSky.u_owl_data, owl_px, owl_py, owl_scale, owl_alpha);
        gl.uniform2f(uSky.u_owl_dir, owl_dx, owl_dy);
        gl.uniform1f(uSky.u_owl_wing_phase, owl_wing);
        gl.uniform4f(uSky.u_santa_data, santa_px, santa_py, santa_scale, santa_alpha);
        gl.uniform2f(uSky.u_santa_dir, santa_dx, santa_dy);
        gl.uniform1f(uSky.u_santa_phase, santa_phase);
        gl.uniform2f(uSky.u_parallax, parX, parY);
        drawFullscreen();

        // ---------------- PASS 2: WATER REFLECTIONS, FX, FOREGROUND, XMAS TREE, TORCH ----------------
        gl.bindFramebuffer(gl.FRAMEBUFFER, fboMain.fb);
        gl.viewport(0, 0, fboMain.w, fboMain.h);
        gl.useProgram(progComp);

        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fboScene.tex);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, assets.cloudTex);
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, assets.leftFg.albedoTex);
        gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, assets.leftFg.dataTex);
        gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, assets.rightFg.albedoTex);
        gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, assets.rightFg.dataTex);
        gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, assets.xmasTree.albedoTex);
        gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, assets.xmasTree.dataTex);
        gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D, assets.hamletTex);
        gl.activeTexture(gl.TEXTURE9); gl.bindTexture(gl.TEXTURE_2D, assets.mountainTex);

        gl.uniform1i(uComp.u_scene_tex, 0);
        gl.uniform1i(uComp.u_cloud_tex, 1);
        gl.uniform1i(uComp.u_fg_left_albedo, 2);
        gl.uniform1i(uComp.u_fg_left_data, 3);
        gl.uniform1i(uComp.u_fg_right_albedo, 4);
        gl.uniform1i(uComp.u_fg_right_data, 5);
        gl.uniform1i(uComp.u_xmas_albedo, 6);
        gl.uniform1i(uComp.u_xmas_data, 7);
        gl.uniform1i(uComp.u_hamlet_tex, 8);
        gl.uniform1i(uComp.u_mountain_tex, 9);
        gl.uniform2f(uComp.u_resolution, fboMain.w, fboMain.h);
        gl.uniform1f(uComp.u_time, elapsed);
        gl.uniform1f(uComp.u_hdr_scale, hdrScale);
        gl.uniform1f(uComp.u_rain_light, current_rain_light);
        gl.uniform1f(uComp.u_rain_heavy, current_rain_heavy);
        gl.uniform1f(uComp.u_snow_amt, current_snow);
        gl.uniform1f(uComp.u_wind_amt, current_wind);
        gl.uniform1f(uComp.u_fog_amt, current_fog);
        gl.uniform1f(uComp.u_aurora_amt, current_aurora);
        gl.uniform1i(uComp.u_aurora_color_mode, current_aurora_color_mode);
        gl.uniform1f(uComp.u_storm_purple_torch, storm_purple_torch ? 1.0 : 0.0);
        gl.uniform1f(uComp.u_show_fireflies, show_fireflies ? 1.0 : 0.0);
        gl.uniform1f(uComp.u_show_leaves, show_falling_leaves ? 1.0 : 0.0);
        gl.uniform1f(uComp.u_show_christmas_tree, show_christmas_tree ? 1.0 : 0.0);
        gl.uniform1f(uComp.u_show_distant_town, show_distant_town ? 1.0 : 0.0);
        gl.uniform1i(uComp.u_audio_mode, audio_reactive_mode);
        gl.uniform1f(uComp.u_audio_bass, audioBass);
        gl.uniform1f(uComp.u_audio_mid, audioMid);
        gl.uniform1f(uComp.u_audio_high, audioHigh);
        gl.uniform1f(uComp.u_lightning, lightning_intensity * Math.max(current_rain_heavy, params.get('triggerLightning') === '1' ? 1.0 : 0.0));
        gl.uniform2f(uComp.u_lightning_pos, lightning_pos_x, lightning_pos_y);
        gl.uniform2f(uComp.u_parallax, parX, parY);
        gl.uniform2f(uComp.u_left_torch_uv, assets.leftFg.torchUV.x, assets.leftFg.torchUV.y);
        gl.uniform1f(uComp.u_transition_blur, transition_blur);
        drawFullscreen();

        // ---------------- PASS 3: SEPARABLE HDR GAUSSIAN BLOOM ----------------
        gl.useProgram(progBloom);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fboBloomA1.fb);
        gl.viewport(0, 0, fboBloomA1.w, fboBloomA1.h);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, fboMain.tex);
        gl.uniform1i(uBloom.u_tex, 0);
        gl.uniform1f(uBloom.u_hdr_scale, hdrScale);
        gl.uniform1f(uBloom.u_threshold, 0.88);
        drawFullscreen();

        runBlurPass(fboBloomA1, fboBloomA2);

        if (qualityPreset >= 1) {
            // Downsample into quarter-res for wider silky atmospheric halo
            gl.useProgram(progBlur);
            gl.bindFramebuffer(gl.FRAMEBUFFER, fboBloomB1.fb);
            gl.viewport(0, 0, fboBloomB1.w, fboBloomB1.h);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, fboBloomA1.tex);
            gl.uniform1i(uBlur.u_tex, 0);
            gl.uniform2f(uBlur.u_dir, 1.0 / fboBloomA1.w, 0.0);
            drawFullscreen();
            runBlurPass(fboBloomB1, fboBloomB2);
        }

        // ---------------- PASS 4: ACES FILMIC TONE MAP + OUTPUT ----------------
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.useProgram(progFinal);

        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fboMain.tex);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, fboBloomA1.tex);
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, qualityPreset >= 1 ? fboBloomB1.tex : fboBloomA1.tex);
        gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, assets.cloudTex);

        gl.uniform1i(uFinal.u_main_tex, 0);
        gl.uniform1i(uFinal.u_bloom_a, 1);
        gl.uniform1i(uFinal.u_bloom_b, 2);
        gl.uniform1i(uFinal.u_cloud_tex, 3);
        gl.uniform1f(uFinal.u_hdr_scale, hdrScale);
        gl.uniform1f(uFinal.u_bloom_strength, 0.30);
        gl.uniform1f(uFinal.u_transition_blur, transition_blur);
        drawFullscreen();

        window.__NS_READY = true;
    }

    requestAnimationFrame(render);
})();
