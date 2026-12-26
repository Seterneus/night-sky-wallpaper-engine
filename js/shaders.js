/* ============================================================================
 * Night Sky — Multi-Pass WebGL 2.0 Shader Suite (v2.0)
 * Pass 1: SKY_MOUNTAIN_FS  (Atmosphere, Stars, Moon+22° Halo, Aurora behind
 *                           Volumetric Light-Marched Clouds, Shooting Stars,
 *                           4-Layer 3D-Shaded Alpine Mountains, Flying Owl)
 * Pass 2: COMPOSITE_FS     (Perspective Lake Reflections, Microfacet Moon
 *                           Glitter, Aurora/Torch Water Pools, Mist, Fireflies,
 *                           Leaves, Rain/Snow, Normal-Mapped Wind-Animated
 *                           Foreground Shores/Trees, Live GPU Torch Flame)
 * Pass 3: BLOOM_EXTRACT_FS / BLUR_FS (Separable HDR Gaussian Bloom)
 * Pass 4: FINAL_FS         (ACES Filmic Tone Map, Subtle Vignette, Dither)
 * ============================================================================ */
(function () {
    'use strict';

    const FULLSCREEN_VS = `#version 300 es
    in vec2 in_vert;
    out vec2 v_uv;
    void main() {
        v_uv = in_vert * 0.5 + 0.5;
        gl_Position = vec4(in_vert, 0.0, 1.0);
    }`;

    // ========================================================================
    // PASS 1: SKY, AURORA, VOLUMETRIC CLOUDS, 4-LAYER MOUNTAINS & OWL
    // ========================================================================
    const SKY_MOUNTAIN_FS = `#version 300 es
    precision highp float;
    precision highp int;

    in vec2 v_uv;
    out vec4 fragColor;

    uniform vec2  u_resolution;
    uniform float u_time;
    uniform float u_hdr_scale;     // 1.0 for HDR float FBO, 0.25 fallback for RGBA8
    uniform int   u_quality;       // 0 = balanced, 1 = high, 2 = ultra

    // Weather uniforms (0..1 smooth crossfaded)
    uniform float u_rain_light;
    uniform float u_rain_heavy;
    uniform float u_snow_amt;
    uniform float u_wind_amt;
    uniform float u_fog_amt;

    // Aurora uniforms
    uniform float u_aurora_amt;
    uniform int   u_aurora_color_mode; // 0=Emerald, 1=Purple, 2=Arctic Cyan

    // Moon phase (0=full, 1=crescent, 2=gibbous, 3=realtime custom phase)
    uniform float u_moon_phase_angle;  // 0 = full, PI = new, ~1.9 = crescent, ~0.8 = gibbous

    // Audio reactive uniforms
    uniform int   u_audio_mode;    // 0=off, 1=atmospheric, 2=spectrum
    uniform float u_audio_bass;
    uniform float u_audio_mid;
    uniform float u_audio_high;
    uniform sampler2D u_audio_tex; // 64x1 R8 smoothed FFT spectrum

    // Lightning, Meteor, Owl
    uniform float u_lightning;
    uniform vec2  u_lightning_pos;
    uniform vec4  u_shooting_star;
    uniform float u_shooting_star_progress;
    uniform float u_shooting_star_brightness;
    uniform float u_shooting_star_len;
    uniform vec4  u_owl_data;      // (x, y, scale, alpha)
    uniform vec2  u_owl_dir;
    uniform float u_owl_wing_phase;

    // Mouse parallax (-1..1 smooth)
    uniform vec2  u_parallax;

    // Pre-baked procedural GPU textures
    uniform sampler2D u_cloud_tex;
    uniform sampler2D u_moon_tex;
    uniform sampler2D u_mountain_tex;

    // ------------------------------------------------------------------------
    // Noise & Hash Utilities
    // ------------------------------------------------------------------------
    float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
    }

    vec2 hash22(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.xx + p3.yz) * p3.zy);
    }

    float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
            mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x),
            mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x),
            f.y
        );
    }

    float fbm3(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 r = mat2(0.80, 0.60, -0.60, 0.80);
        for (int i = 0; i < 3; ++i) {
            v += a * vnoise(p);
            p = r * p * 2.05 + vec2(3.1, 1.7);
            a *= 0.5;
        }
        return v;
    }

    float ridgedFbm3(vec2 p) {
        float v = 0.0;
        float a = 0.55;
        mat2 r = mat2(0.82, 0.57, -0.57, 0.82);
        for (int i = 0; i < 3; ++i) {
            float n = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
            v += a * n * n;
            p = r * p * 2.18 + vec2(1.9, 4.3);
            a *= 0.48;
        }
        return v;
    }

    // ------------------------------------------------------------------------
    // Detailed Moon + Phase Shading + Delicate 22-Degree Lunar Halo
    // ------------------------------------------------------------------------
    vec3 compute_moon_disc(vec2 uv, vec2 moon_pos, float aspect, out float moon_alpha, out float d_moon, out float phase_lit_out) {
        vec2 p = (uv - moon_pos) * vec2(aspect, 1.0);
        d_moon = length(p);
        float R = 0.0325;
        moon_alpha = smoothstep(R + 0.0012, R - 0.0008, d_moon);
        phase_lit_out = 0.0;
        if (moon_alpha <= 0.001) return vec3(0.0);

        vec2 lp = p / R;
        float z = sqrt(max(0.0, 1.0 - dot(lp, lp)));
        vec3 N = normalize(vec3(lp.x, lp.y, z));

        // Sample procedural lunar maria & craters texture
        vec2 tex_uv = lp * 0.49 + 0.5;
        vec4 m_sample = texture(u_moon_tex, tex_uv);
        float albedo = m_sample.r;
        float maria = m_sample.b;

        // Sun direction from phase angle (0 = full moon facing viewer)
        float pa = u_moon_phase_angle;
        vec3 L = normalize(vec3(-sin(pa), 0.14 * sin(pa), cos(pa)));
        float ndl = dot(N, L);
        // Clean terminator so crescent moon's dark half blends seamlessly into the night sky
        float phase_lit = smoothstep(-0.04, 0.20, ndl);
        phase_lit_out = phase_lit;
        float earthshine = 0.010 * (1.0 - phase_lit);

        // Realistic soft limb darkening (subtle so full moon looks crisp & radiant)
        float limb = pow(max(0.0, z), 0.30);
        float lit = phase_lit * (0.68 + 0.32 * limb) + earthshine;

        // Cool icy-white highlands vs distinct slate-blue lunar maria basins (crisp photographic contrast!)
        vec3 col_highland = vec3(0.92, 0.96, 1.04);
        vec3 col_maria    = vec3(0.24, 0.36, 0.58);
        vec3 surface = mix(col_highland, col_maria, smoothstep(0.14, 0.72, maria) * 0.90);
        surface *= mix(0.38, 1.18, albedo);

        // Balanced luminance so craters & maria remain razor-sharp inside the 22° halo
        return surface * lit * 0.94;
    }

    vec3 compute_moon_halo(float d_moon, float total_precip, float cloud_trans) {
        float fullness = clamp(0.45 + 0.55 * cos(u_moon_phase_angle * 0.5), 0.18, 1.0);
        float moon_dim = mix(1.0, 0.72, u_rain_light) * mix(1.0, 0.28, u_rain_heavy) * mix(1.0, 0.82, u_snow_amt);

        // Tight soft inner atmospheric glow
        float corona = exp(-d_moon * 40.0) * 0.42 + exp(-d_moon * 13.5) * 0.16;
        // Wide sky blue lunar scatter
        float wide = exp(-d_moon * 3.4) * (0.14 + total_precip * 0.06);

        // Iconic delicate 22-degree circular ice-crystal lunar halo ring (as in Image 2)
        float ring_r = 0.082;
        float ring_width = mix(0.014, 0.020, u_snow_amt);
        float ring = exp(-pow((d_moon - ring_r) / ring_width, 2.0));
        float inner_rim = exp(-pow((d_moon - (ring_r - 0.008)) / 0.006, 2.0)) * 0.34;
        float ring_vis = mix(0.24, 0.36, u_snow_amt) * (1.0 - u_rain_heavy * 0.85) * (0.60 + 0.40 * cloud_trans);

        vec3 col_corona = vec3(0.68, 0.84, 1.05);
        vec3 col_ring   = vec3(0.58, 0.76, 1.00);
        vec3 col_wide   = vec3(0.18, 0.32, 0.60);

        return (col_corona * corona + col_ring * (ring + inner_rim) * ring_vis + col_wide * wide) * moon_dim * fullness;
    }

    // ------------------------------------------------------------------------
    // Rich Multi-Layer Stars + Hero Diffraction Star
    // ------------------------------------------------------------------------
    vec3 compute_stars(vec2 uv, float t, float aspect, float cloud_trans, float horizon_y) {
        if (uv.y < horizon_y + 0.02) return vec3(0.0);
        float vis = cloud_trans * (1.0 - u_rain_light * 0.45) * (1.0 - u_rain_heavy * 0.95) * (1.0 - u_snow_amt * 0.35);
        vis *= smoothstep(horizon_y + 0.02, horizon_y + 0.16, uv.y);
        if (vis <= 0.01) return vec3(0.0);

        float hi_sparkle = 1.0 + u_audio_high * 0.75 * float(u_audio_mode == 1);
        vec3 star_col = vec3(0.0);

        for (int layer = 0; layer < 4; ++layer) {
            float scale = (layer == 0) ? 115.0 : ((layer == 1) ? 68.0 : ((layer == 2) ? 38.0 : 18.0));
            float thresh = (layer == 0) ? 0.66 : ((layer == 1) ? 0.80 : ((layer == 2) ? 0.92 : 0.975));
            vec2 p = vec2(uv.x * aspect, uv.y) * scale;
            p.x += t * 0.002 * float(layer + 1);

            vec2 id = floor(p);
            vec2 f  = fract(p) - 0.5;
            float exist = hash12(id + float(layer) * 31.7 + 7.1);
            if (exist > thresh) {
                vec2 rnd = (hash22(id + float(layer) * 19.3) - 0.5) * 0.66;
                float d = length(f - rnd);

                float phase = hash12(id + 11.4) * 6.2831;
                float spd = 0.7 + hash12(id + 23.8) * 1.9;
                float twinkle = 0.62 + 0.38 * sin(t * spd + phase);
                twinkle = mix(1.0, twinkle, 0.75);

                float mag = pow(hash12(id + 47.2), 1.4);
                float base_b = (layer == 0) ? 0.35 : ((layer == 1) ? 0.55 : ((layer == 2) ? 0.80 : 1.15));
                float r = (layer == 0) ? 0.032 : ((layer == 1) ? 0.042 : ((layer == 2) ? 0.055 : 0.070));
                float core = smoothstep(r, 0.0, d) + exp(-d * (layer >= 2 ? 24.0 : 42.0)) * (layer >= 2 ? 0.25 : 0.08);

                float tint = hash12(id + 63.9);
                vec3 c = tint < 0.38 ? vec3(0.84, 0.93, 1.0)
                       : tint < 0.72 ? vec3(1.0, 1.0, 1.0)
                       : tint < 0.90 ? vec3(1.0, 0.95, 0.84)
                       : vec3(0.70, 0.85, 1.0);

                star_col += c * core * base_b * (0.45 + 0.75 * mag) * twinkle;
            }
        }

        // Subtle Hero Bright Star with delicate 4-point diffraction spikes (upper-left of moon, like Image 2)
        vec2 hero_pos = vec2(0.372, 0.805) + u_parallax * vec2(0.003, 0.0015);
        vec2 hp = (uv - hero_pos) * vec2(aspect, 1.0);
        float hd = length(hp);
        if (hd < 0.05) {
            float hero_twinkle = 0.88 + 0.12 * sin(t * 1.4 + 0.7);
            float hcore = exp(-hd * 520.0) * 1.9 + exp(-hd * 110.0) * 0.42;
            float spike_h = exp(-abs(hp.y) * 900.0) * exp(-abs(hp.x) * 95.0);
            float spike_v = exp(-abs(hp.x) * 900.0) * exp(-abs(hp.y) * 95.0);
            star_col += vec3(0.90, 0.96, 1.0) * (hcore + (spike_h + spike_v) * 0.78) * hero_twinkle * hi_sparkle;
        }

        return star_col * vis * hi_sparkle;
    }

    // ------------------------------------------------------------------------
    // Aurora Borealis — Tall Vertical Striated Curtains (BEHIND clouds!)
    // Matches Image 2: sweeping emerald/cyan base soaring into violet upper rays
    // Integrates Audio Spectrum (u_audio_tex) & Atmospheric Sync bass swell
    // ------------------------------------------------------------------------
    vec3 compute_aurora_band(
        vec2 uv, float t, float aspect,
        float base_y, float band_h, float x_freq, float fold_amp, float speed, float offset_x,
        vec3 col_low, vec3 col_mid, vec3 col_high
    ) {
        // Horizontal screen-space fold matching sweeping curtains in Image 2
        float u = uv.x + offset_x;
        float drift = t * speed * 0.015;
        float wave = sin(u * x_freq * 6.2831 + drift * 2.2) * fold_amp
                   + cos(u * x_freq * 11.4 - drift * 1.5) * (fold_amp * 0.42)
                   + (texture(u_cloud_tex, vec2(u * 0.42 + drift * 0.12, 0.25 + drift * 0.05)).b - 0.5) * 0.095;

        float ribbon_base = base_y + wave;
        float h = uv.y - ribbon_base;
        if (h < -0.04 || h > band_h) return vec3(0.0);

        float hn = clamp((h + 0.04) / (band_h + 0.04), 0.0, 1.0);

        // Tall crisp vertical striated ray pillars (higher pillar contrast like Image 2!)
        float curl = sin(u * 10.5 + hn * 1.1 + drift * 2.8) * 0.018;
        float rx = (uv.x + curl + offset_x * 0.5) * aspect;
        float r1 = texture(u_cloud_tex, vec2(rx * 1.55 + drift * 0.22, hn * 0.10 - t * 0.012)).b;
        float r2 = texture(u_cloud_tex, vec2(rx * 3.80 - drift * 0.16, hn * 0.06 + t * 0.008)).b;
        float r3 = vnoise(vec2(rx * 44.0 + sin(uv.y * 4.5 + t * 0.12) * 0.55, hn * 1.2 - t * 0.07));
        float r4 = vnoise(vec2(rx * 88.0 - t * 0.04, hn * 0.9 + t * 0.03));

        // Combine macro curtain brightness + silky vertical pillar rays (soft floor prevents harsh black slots!)
        float raw_p = r1 * 0.40 + r2 * 0.30 + r3 * 0.38;
        float pillars = (0.14 + 0.86 * pow(smoothstep(0.20, 0.86, raw_p), 1.55)) * 1.95;
        float fine_streaks = mix(0.62, 1.38, r4);

        // Audio spectrum modulation (mode 2: smooth FFT bands flow across horizontal curtains!)
        float spec_mult = 1.0;
        float spec_height_boost = 1.0;
        if (u_audio_mode == 2) {
            float sx = clamp(abs(uv.x - 0.5) * 2.0, 0.0, 1.0);
            float fft = texture(u_audio_tex, vec2(sx, 0.5)).r;
            spec_mult = 0.55 + fft * 1.75;
            spec_height_boost = 0.82 + fft * 0.70;
        } else if (u_audio_mode == 1) {
            spec_mult = 1.0 + u_audio_bass * 0.55;
            spec_height_boost = 1.0 + u_audio_bass * 0.22;
        }

        // Soft top fade so violet tips dissolve naturally into deep starry space
        float top_fade = smoothstep(0.95, 0.52, hn);
        float v_env = smoothstep(0.0, 0.10, hn) * exp(-pow(hn * (1.92 / spec_height_boost), 1.22)) * top_fade;
        // Secondary tall upper ray emission (subtle ethereal violet-blue beams)
        float upper_rays = smoothstep(0.20, 0.48, hn) * exp(-pow((hn - 0.42) * 2.3, 2.0)) * top_fade * pow(smoothstep(0.28, 0.86, r3), 1.65) * 0.52;

        // Horizontal framing: richer across left-center vista, quiet dark sky around upper-right moon!
        float h_left = smoothstep(0.0, 0.14, uv.x) * smoothstep(0.66, 0.42, uv.x);
        float h_right_low = smoothstep(0.68, 0.82, uv.x) * smoothstep(1.0, 0.88, uv.x) * smoothstep(0.64, 0.44, uv.y) * 0.62;
        float h_mask = clamp(0.18 + h_left * 0.82 + h_right_low, 0.0, 1.0);
        float intensity = (v_env * pillars * fine_streaks + upper_rays * fine_streaks) * h_mask * spec_mult;

        // Rich physical emission color gradient: emerald base → teal-cyan mid → subtle indigo-violet top
        vec3 col = mix(col_low, col_mid, smoothstep(0.10, 0.42, hn));
        col = mix(col, col_high, smoothstep(0.38, 0.84, hn));

        return col * intensity;
    }

    vec3 compute_aurora(vec2 uv, float t, float aspect, float horizon_y) {
        if (u_aurora_amt <= 0.002 || uv.y < horizon_y - 0.02) return vec3(0.0);
        float weather_dim = (1.0 - u_rain_light * 0.42) * (1.0 - u_rain_heavy * 0.85) * (1.0 - u_snow_amt * 0.20);
        float amt = u_aurora_amt * weather_dim;
        if (amt <= 0.002) return vec3(0.0);

        vec3 low1, mid1, high1;
        vec3 low2, mid2, high2;
        vec3 amb;

        if (u_aurora_color_mode == 1) {
            // Purple / Violet / Magenta
            low1  = vec3(0.68, 0.16, 1.00);
            mid1  = vec3(0.48, 0.14, 0.92);
            high1 = vec3(0.88, 0.28, 0.72);
            low2  = vec3(0.55, 0.12, 0.95);
            mid2  = vec3(0.80, 0.22, 0.86);
            high2 = vec3(0.38, 0.18, 0.78);
            amb   = vec3(0.30, 0.08, 0.48);
        } else if (u_aurora_color_mode == 2) {
            // Arctic Cyan / Ice Blue
            low1  = vec3(0.08, 0.92, 0.98);
            mid1  = vec3(0.08, 0.62, 0.92);
            high1 = vec3(0.48, 0.56, 1.00);
            low2  = vec3(0.08, 0.78, 0.96);
            mid2  = vec3(0.14, 0.88, 0.80);
            high2 = vec3(0.36, 0.48, 0.95);
            amb   = vec3(0.04, 0.34, 0.52);
        } else {
            // Signature rich Emerald → Teal-Cyan → Subtle Indigo-Violet (balanced like Image 2!)
            low1  = vec3(0.06, 0.96, 0.44);
            mid1  = vec3(0.08, 0.72, 0.68);
            high1 = vec3(0.32, 0.18, 0.76);
            low2  = vec3(0.05, 0.88, 0.48);
            mid2  = vec3(0.10, 0.62, 0.76);
            high2 = vec3(0.28, 0.15, 0.68);
            amb   = vec3(0.04, 0.36, 0.28);
        }

        // Main sweeping lower-mid curtain across left-center vista
        vec3 c1 = compute_aurora_band(uv, t, aspect, 0.455, 0.48, 0.72, 0.055, 0.95, 0.05, low1, mid1, high1);
        // Secondary taller background curtain peeking upward on left & center
        vec3 c2 = compute_aurora_band(uv, t, aspect, 0.505, 0.48, 0.55, 0.065, 0.68, 0.41, low2, mid2, high2);
        // Distant low emerald horizon arc behind right peaks
        vec3 c3 = compute_aurora_band(uv, t, aspect, 0.415, 0.34, 0.95, 0.036, 0.52, 0.73, low1 * 0.85, mid1 * 0.78, high1 * 0.62);

        // Soft restrained ambient sky airglow rising behind the mountains
        float glow_v = exp(-pow((uv.y - 0.50) * 4.5, 2.0)) * (0.60 + 0.40 * sin(uv.x * 3.14159));
        float glow_h = exp(-pow((uv.x - 0.34) * 2.4, 2.0)) * 0.60 + 0.35;
        vec3 ambient = amb * glow_v * glow_h * 0.22;

        return (c1 * 0.78 + c2 * 0.44 + c3 * 0.40 + ambient) * amt;
    }

    // ------------------------------------------------------------------------
    // Volumetric Light-Marched Sculpted Clouds (IN FRONT of Stars & Aurora)
    // Produces dramatic dark undersides, billowy domes, moonlit silver linings,
    // subtle aurora bounce light, and internal storm lightning illumination.
    // ------------------------------------------------------------------------
    float sample_cloud_field(vec2 uv, float t, float aspect, float layer_idx) {
        // Broad sweeping painterly stratocumulus banks matching Image 2 (never tiny floating ovals!)
        float left_bank   = exp(-pow((uv.x - 0.14) * 2.65, 2.0) - pow((uv.y - 0.70) * 6.8, 2.0)) * 1.02;
        float left_shelf  = exp(-pow((uv.x - 0.28) * 3.4, 2.0) - pow((uv.y - 0.66) * 10.5, 2.0)) * 0.86;
        float center_bank = exp(-pow((uv.x - 0.52) * 3.8, 2.0) - pow((uv.y - 0.645) * 10.0, 2.0)) * 0.90;
        float right_shelf = exp(-pow((uv.x - 0.78) * 2.55, 2.0) - pow((uv.y - 0.655) * 8.2, 2.0)) * 0.96;
        float right_bank  = exp(-pow((uv.x - 0.94) * 2.45, 2.0) - pow((uv.y - 0.715) * 5.2, 2.0)) * 1.04;
        float cluster = max(max(max(left_bank, left_shelf), max(center_bank, right_shelf)), right_bank);

        // Overcast expansion for rain/storm/snow
        float overcast_env = smoothstep(0.38, 0.60, uv.y) * smoothstep(1.02, 0.86, uv.y);
        float region = mix(cluster, max(cluster, overcast_env * 0.94), clamp(u_rain_heavy * 0.96 + u_rain_light * 0.35 + u_snow_amt * 0.25, 0.0, 1.0));

        if (region <= 0.02) return 0.0;

        float spd = (0.0018 + u_wind_amt * 0.0036 + u_rain_heavy * 0.0045) * (layer_idx == 0.0 ? 1.0 : 1.65);
        vec2 c_uv = vec2(uv.x * aspect * (layer_idx == 0.0 ? 0.46 : 0.82) + t * spd + layer_idx * 0.41,
                         (uv.y - 0.50) * (layer_idx == 0.0 ? 1.65 : 2.35));

        // Domain-warp cloud UVs for lush billowing cauliflower silhouettes!
        vec2 warp = (texture(u_cloud_tex, c_uv * 0.75 + vec2(0.13, 0.27)).rg - 0.5) * 0.16;
        vec2 tex = texture(u_cloud_tex, c_uv + warp).rg;
        vec2 detail = texture(u_cloud_tex, (c_uv + warp) * 2.5 + vec2(t * spd * 0.25, 0.19)).rg;

        float billow = smoothstep(0.20, 0.82, tex.r * 0.66 + detail.r * 0.34);
        float wispy  = tex.g * 0.55 + detail.g * 0.45;

        float density = (billow * 0.96 + 0.18 - wispy * 0.30) * region;
        float thresh = mix(0.26, 0.16, u_rain_light);
        thresh = mix(thresh, 0.08, u_rain_heavy);
        thresh = mix(thresh, 0.20, u_snow_amt);

        float d = smoothstep(thresh, thresh + 0.40, density);
        if (layer_idx == 0.0) {
            float dm = length((uv - vec2(0.68, 0.785)) * vec2(aspect, 1.0));
            float moon_window = mix(smoothstep(0.044, 0.125, dm), 1.0, u_rain_heavy * 0.85 + u_rain_light * 0.35);
            d *= moon_window;
        }
        return clamp(d * (layer_idx == 0.0 ? 0.92 : 0.64), 0.0, 1.0);
    }

    vec4 compute_clouds(vec2 uv, float t, float aspect, vec2 moon_pos, float aurora_amt, vec3 aurora_tint) {
        if (uv.y < 0.33 || uv.y > 0.99) return vec4(0.0);

        float d0 = sample_cloud_field(uv, t, aspect, 0.0);
        float d1 = sample_cloud_field(uv, t, aspect, 1.0) * 0.58;
        float density = clamp(d0 + d1 * (1.0 - d0 * 0.72), 0.0, 1.0);
        if (density <= 0.005) return vec4(0.0);

        // Directional light marching toward the moon for crisp silver-lined cumulus domes
        vec2 to_moon = moon_pos - uv;
        float moon_dist = length(to_moon * vec2(aspect, 1.0));
        vec2 step_dir = normalize(to_moon + vec2(0.0001)) * 0.016;

        int steps = (u_quality == 2) ? 5 : ((u_quality == 1) ? 4 : 3);
        float occ = 0.0;
        for (int s = 1; s <= 5; ++s) {
            if (s > steps) break;
            vec2 sp = uv + step_dir * float(s);
            occ += sample_cloud_field(sp, t, aspect, 0.0) * (0.45 / float(s) * 2.2);
        }
        float self_shadow = exp(-occ * 2.9);
        float top_light = smoothstep(0.60, 0.76, uv.y) * 0.42 + 0.06;

        float forward_scatter = exp(-moon_dist * 4.8) * (1.15 - density * 0.35);
        float silver_rim = pow(clamp(self_shadow, 0.0, 1.0), 1.35) * (1.0 - density * 0.22) * (0.55 + forward_scatter * 1.95);

        float moon_power = mix(1.0, 0.68, u_rain_light) * mix(1.0, 0.24, u_rain_heavy) * mix(1.0, 0.85, u_snow_amt);
        float mid_warm = 1.0 + u_audio_mid * 0.25 * float(u_audio_mode == 1);

        // Rich moody slate-blue cloud bellies matching Image 2
        vec3 col_dark = mix(vec3(0.026, 0.042, 0.068), vec3(0.018, 0.030, 0.052), u_rain_light);
        col_dark = mix(col_dark, vec3(0.009, 0.016, 0.030), u_rain_heavy);
        col_dark = mix(col_dark, vec3(0.034, 0.052, 0.084), u_snow_amt);

        vec3 col_lit = vec3(0.32, 0.44, 0.62) * moon_power * mid_warm;
        vec3 col_rim = vec3(0.82, 0.92, 1.12) * moon_power * mid_warm;

        vec3 cloud_col = mix(col_dark, col_lit, clamp(self_shadow * 0.78 + top_light * 0.40, 0.0, 1.0));
        cloud_col += col_rim * silver_rim * 0.84;

        // Subtle emerald/cyan bounce glow on cloud undersides directly above bright aurora curtains
        float under_aurora = smoothstep(0.73, 0.59, uv.y) * (1.0 - self_shadow * 0.65) * aurora_amt * 0.22;
        cloud_col += aurora_tint * under_aurora * (0.35 + 0.65 * (1.0 - smoothstep(0.0, 0.35, abs(uv.x - 0.36))));

        // Restrained moody internal storm sheet lightning (never blows out the whole night sky!)
        if (u_lightning > 0.002) {
            float d_l = length((uv - u_lightning_pos) * vec2(aspect, 1.0));
            float l_glow = (exp(-d_l * 6.0) * 0.68 + exp(-d_l * 14.0) * 1.15) * u_lightning;
            cloud_col += vec3(0.58, 0.74, 1.02) * l_glow * (0.35 + 0.65 * (1.0 - self_shadow * 0.4));
        }

        float alpha = smoothstep(0.04, 0.84, density) * mix(0.84, 0.95, u_rain_heavy);
        return vec4(cloud_col, alpha);
    }

    // ------------------------------------------------------------------------
    // Shooting Star (Needle-thin plasma beam & pinpoint sparkling head)
    // ------------------------------------------------------------------------
    vec3 compute_shooting_star(vec2 uv, float aspect, float cloud_trans) {
        if (u_shooting_star_brightness <= 0.001 || u_shooting_star_progress <= 0.0) return vec3(0.0);
        float vis = cloud_trans * (1.0 - u_rain_heavy * 0.92) * (1.0 - u_rain_light * 0.35);
        if (vis <= 0.01) return vec3(0.0);

        vec2 head = u_shooting_star.xy + u_shooting_star.zw * u_shooting_star_progress;
        vec2 dir_n = normalize(u_shooting_star.zw + vec2(0.0001));
        float eff_len = u_shooting_star_len * smoothstep(0.0, 0.12, u_shooting_star_progress);
        vec2 tail = head - dir_n * eff_len;

        vec2 pa = (uv - tail) * vec2(aspect, 1.0);
        vec2 ba = (head - tail) * vec2(aspect, 1.0);
        float len2 = dot(ba, ba);
        if (len2 < 1e-7) return vec3(0.0);
        float h = clamp(dot(pa, ba) / len2, 0.0, 1.0);
        float d = length(pa - ba * h);

        float core = exp(-d * 6500.0) * pow(h, 0.9) * 2.2;
        float trail = exp(-d * 1700.0) * pow(h, 1.6) * 0.65;
        float hd = length((uv - head) * vec2(aspect, 1.0));
        float flare = exp(-hd * 3800.0) * 2.2 + exp(-hd * 1100.0) * 0.50;

        vec3 col = vec3(1.0, 1.0, 1.0) * (core + flare) + vec3(0.68, 0.88, 1.0) * trail;
        return col * u_shooting_star_brightness * vis;
    }

    // ------------------------------------------------------------------------
    // 4-Layer 3D-Shaded Alpine Mountains with Moonlit Snow Ridges & Haze
    // ------------------------------------------------------------------------
    vec3 shade_mountain_layer(
        vec2 uv, float u_sample, float h_top, float slope_x, float ridge_prom,
        int layer, vec2 moon_pos, float aspect, vec3 aurora_tint
    ) {
        float depth_from_top = max(0.0, h_top - uv.y);
        // Crisp ±35° diagonal alpine rock ridges/facets (ridged fBm) for rugged rocky mountain depth!
        float freq_x = 10.5 + float(layer) * 4.5;
        float freq_y = 14.5 + float(layer) * 6.5;
        vec2 mp_a = vec2(u_sample * aspect * freq_x + (uv.y - h_top) * 10.5, (uv.y - h_top) * freq_y);
        vec2 mp_b = vec2(u_sample * aspect * freq_x * 1.15 - (uv.y - h_top) * 9.5, (uv.y - h_top) * freq_y * 1.05);
        float crag = (layer <= 1)
            ? mix(fbm3(mp_a + float(layer) * 5.7), ridgedFbm3(mp_b + float(layer) * 3.1), 0.48)
            : fbm3(mp_a + float(layer) * 5.7);
        float crag_dx = ((layer <= 1)
            ? mix(fbm3(mp_a + vec2(0.24, 0.12) + float(layer) * 5.7), ridgedFbm3(mp_b + vec2(0.22, -0.10) + float(layer) * 3.1), 0.48)
            : fbm3(mp_a + vec2(0.28, 0.14) + float(layer) * 5.7)) - crag;

        // Taper horizontal ridge slope gently downward into the mountain base
        float slope_fade = exp(-depth_from_top * 9.0);
        float nx = clamp(-slope_x * 1.35 * slope_fade - crag_dx * 2.05, -0.85, 0.85);
        float ny = clamp(0.45 + ridge_prom * 0.25 + (crag - 0.5) * 0.28, 0.20, 0.90);
        float nz = sqrt(max(0.12, 1.0 - nx * nx * 0.45 - ny * ny * 0.28));
        vec3 N = normalize(vec3(nx, ny, nz));

        vec3 L_moon = normalize(vec3(moon_pos.x - u_sample, (moon_pos.y - uv.y) * 1.1 + 0.12, 0.42));
        float ndl = max(0.0, dot(N, L_moon));

        // Base atmospheric slate color stepping closer/darker with each range (aerial perspective!)
        vec3 base_col;
        vec3 haze_col;
        float haze_amt;
        float snow_line;

        if (layer == 0) {
            // Far majestic peaks: dreamy blue-slate aerial haze
            base_col = vec3(0.044, 0.084, 0.152);
            haze_col = vec3(0.115, 0.195, 0.315);
            haze_amt = mix(0.66, 0.92, u_fog_amt);
            snow_line = 0.06;
        } else if (layer == 1) {
            // Mid-far snow-capped ridges catching dramatic icy moonlight (hero central peaks!)
            base_col = vec3(0.026, 0.052, 0.098);
            haze_col = vec3(0.085, 0.150, 0.255);
            haze_amt = mix(0.42, 0.84, u_fog_amt);
            snow_line = 0.048;
        } else if (layer == 2) {
            // Mid-near crisp dark rocky charcoal-slate silhouette range (separates cleanly against valley haze!)
            base_col = vec3(0.013, 0.020, 0.030);
            haze_col = vec3(0.036, 0.062, 0.105);
            haze_amt = mix(0.10, 0.65, u_fog_amt);
            snow_line = 0.068;
        } else {
            // Far shoreline foothills hugging water edge
            base_col = vec3(0.010, 0.016, 0.024);
            haze_col = vec3(0.030, 0.054, 0.092);
            haze_amt = mix(0.09, 0.60, u_fog_amt);
            snow_line = 0.09;
        }

        // Natural organic snow slopes on moon-facing alpine facets (no uniform neon ridge ribbon!)
        float base_snow_bias = (layer == 1) ? 0.38 : ((layer == 0) ? 0.14 : 0.02);
        float slope_snow = smoothstep(0.35, 0.85, ndl) * smoothstep(0.28, 0.72, crag);
        float snow_cover = smoothstep(snow_line * 1.25, snow_line * 0.18, depth_from_top)
                         * (0.45 * smoothstep(0.34, 0.78, crag + ridge_prom * 0.35) + 0.55 * slope_snow)
                         * clamp(base_snow_bias + u_snow_amt * 0.58, 0.0, 0.86);
        if (layer == 1) {
            float hero_lit_zone = exp(-pow((u_sample - 0.535) * 4.5, 2.0)) * 0.95
                                + exp(-pow((u_sample - 0.79) * 5.0, 2.0)) * 0.85
                                + exp(-pow((u_sample - 0.21) * 5.5, 2.0)) * 0.30;
            snow_cover = max(snow_cover, smoothstep(0.068, 0.008, depth_from_top) * hero_lit_zone * 0.78 * slope_snow);
        }

        vec3 albedo = mix(base_col * (0.72 + 0.52 * crag), vec3(0.22, 0.34, 0.52), snow_cover);

        // Directional moonlight shading + restrained soft rim along upper ridgeline
        float moon_dim = mix(1.0, 0.68, u_rain_light) * mix(1.0, 0.28, u_rain_heavy);
        float rim = exp(-depth_from_top * 110.0) * smoothstep(0.15, 0.78, ndl) * 0.36;
        vec3 moon_light = vec3(0.60, 0.78, 1.02) * (ndl * 0.88 + rim) * moon_dim;

        // Subtle upward emerald/cyan aurora bounce on far/mid ridges only (keeps Layer 2 dark & crisp!)
        float bounce_mult = (layer <= 1) ? 0.10 : 0.02;
        vec3 aurora_bounce = aurora_tint * u_aurora_amt * exp(-depth_from_top * 28.0) * bounce_mult * (1.0 - u_rain_heavy * 0.8);

        vec3 col = albedo * (0.85 + 0.55 * moon_dim) + albedo * moon_light * mix(0.45, 1.55, snow_cover) + aurora_bounce;

        // Stronger steel-blue valley mist pooling at base of Layer 0 & 1 for dramatic misty 3D separation!
        float valley_mist = exp(-max(0.0, uv.y - 0.275) * (layer == 0 ? 12.5 : (layer == 1 ? 16.5 : 32.0)));
        float mist_wave = 0.75 + 0.25 * texture(u_cloud_tex, vec2(u_sample * 1.8 + u_time * 0.004 * float(layer + 1), 0.35 + float(layer) * 0.2)).b;
        float mist_boost = (layer <= 1) ? 0.36 : 0.10;
        float final_haze = clamp(haze_amt * (0.45 + 0.55 * valley_mist * mist_wave) + valley_mist * mist_boost, 0.0, 0.94);

        // Weather darkening on haze
        haze_col *= mix(1.0, 0.72, u_rain_light) * mix(1.0, 0.36, u_rain_heavy);
        col = mix(col, haze_col, final_haze);

        // Storm lightning flash grazing mountain peaks
        if (u_lightning > 0.002) {
            float d_lx = abs(u_sample - u_lightning_pos.x);
            col += vec3(0.28, 0.38, 0.56) * u_lightning * exp(-d_lx * 2.6) * (0.3 + 0.7 * (rim + snow_cover * 0.5));
        }

        return col;
    }

    // ------------------------------------------------------------------------
    // Articulated Side-View Flying Owl Silhouette
    // ------------------------------------------------------------------------
    float smin_owl(float a, float b, float k) {
        float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
        return mix(b, a, h) - k * h * (1.0 - h);
    }

    float dist_seg_owl(vec2 p, vec2 a, vec2 b, float r0, float r1) {
        vec2 pa = p - a;
        vec2 ba = b - a;
        float h = clamp(dot(pa, ba) / max(0.0001, dot(ba, ba)), 0.0, 1.0);
        return length(pa - ba * h) - mix(r0, r1, h);
    }

    vec4 compute_flying_owl(vec2 uv, float aspect) {
        float alpha = u_owl_data.w;
        if (alpha <= 0.001) return vec4(0.0);

        vec2 p = (uv - u_owl_data.xy) * vec2(aspect, 1.0);
        float scale = max(0.001, u_owl_data.z);
        float facing = u_owl_dir.x < 0.0 ? -1.0 : 1.0;
        float slope = clamp(u_owl_dir.y / max(0.1, abs(u_owl_dir.x)), -0.32, 0.32);
        vec2 lp = vec2(p.x * facing, p.y - p.x * slope * facing) / scale;

        if (length(lp) > 2.2) return vec4(0.0);

        float d_body = length(vec2(lp.x + 0.04, lp.y * 1.55)) - 0.26;
        float d_chest = length(vec2(lp.x - 0.18, (lp.y + 0.04) * 1.3)) - 0.20;
        float d_head = length(vec2(lp.x - 0.34, (lp.y - 0.07) * 1.15)) - 0.15;
        float d_torso = smin_owl(smin_owl(d_body, d_chest, 0.08), d_head, 0.09);
        float d_beak = length(vec2(lp.x - 0.44, (lp.y + 0.01 + max(0.0, lp.x - 0.44) * 0.5) * 1.8)) - 0.05;
        float tail_x = lp.x + 0.26;
        float d_tail = max(abs(lp.y + 0.03 + tail_x * 0.18) - (0.05 + max(0.0, -tail_x) * 0.16), abs(tail_x + 0.22) - 0.22);
        float d_bird = min(min(d_torso, d_beak), d_tail);

        float theta = u_owl_wing_phase * 0.90 + 0.20;
        vec2 root = vec2(-0.02, 0.06);
        vec2 wrist = vec2(root.x - 0.36 * cos(theta), root.y + 0.50 * sin(theta));
        vec2 tip = vec2(wrist.x - 0.45 * cos(theta * 0.70 - 0.20), wrist.y + 0.58 * sin(theta * 0.70 + 0.20));
        float d_wing = smin_owl(dist_seg_owl(lp, root, wrist, 0.16, 0.12), dist_seg_owl(lp, wrist, tip, 0.12, 0.03), 0.06);

        float d_far = 10.0;
        if (theta > -0.15) {
            float ft = theta + 0.22;
            vec2 fr = vec2(-0.08, 0.10);
            vec2 fw = vec2(fr.x - 0.32 * cos(ft), fr.y + 0.46 * sin(ft));
            vec2 ftip = vec2(fw.x - 0.40 * cos(ft * 0.70 - 0.20), fw.y + 0.52 * sin(ft * 0.70 + 0.20));
            d_far = smin_owl(dist_seg_owl(lp, fr, fw, 0.13, 0.09), dist_seg_owl(lp, fw, ftip, 0.09, 0.02), 0.05);
        }

        float shape = smoothstep(0.04, -0.04, min(min(d_bird, d_wing), d_far));
        return vec4(vec3(0.012, 0.020, 0.034), shape * alpha * 0.65);
    }

    // ------------------------------------------------------------------------
    // MAIN PASS 1
    // ------------------------------------------------------------------------
    void main() {
        vec2 uv = v_uv;
        float aspect = u_resolution.x / u_resolution.y;
        float vert_factor = smoothstep(1.30, 0.55, aspect);
        float horizon_y = mix(0.272, 0.305, vert_factor);
        float total_precip = max(max(u_rain_light, u_rain_heavy), u_snow_amt);

        // Subtle sky parallax offset
        vec2 sky_uv = uv + u_parallax * vec2(0.004, 0.002);
        vec2 moon_pos = vec2(mix(0.680, 0.580, vert_factor), mix(0.785, 0.805, vert_factor)) + u_parallax * vec2(0.003, 0.0015);

        // 1. Rich Atmospheric Night Sky Gradient (deeper cinematic indigo contrast like Image 2)
        vec3 zenith = mix(vec3(0.008, 0.017, 0.046), vec3(0.006, 0.014, 0.036), u_rain_light);
        zenith = mix(zenith, vec3(0.004, 0.009, 0.022), u_rain_heavy);
        zenith = mix(zenith, vec3(0.012, 0.024, 0.058), u_snow_amt);

        vec3 mid_sky = mix(vec3(0.024, 0.050, 0.106), vec3(0.018, 0.038, 0.082), u_rain_light);
        mid_sky = mix(mid_sky, vec3(0.010, 0.020, 0.046), u_rain_heavy);
        mid_sky = mix(mid_sky, vec3(0.030, 0.058, 0.120), u_snow_amt);

        vec3 horiz_sky = mix(vec3(0.072, 0.132, 0.232), vec3(0.052, 0.095, 0.168), u_rain_light);
        horiz_sky = mix(horiz_sky, vec3(0.024, 0.044, 0.086), u_rain_heavy);
        horiz_sky = mix(horiz_sky, vec3(0.088, 0.148, 0.252), u_snow_amt);

        float grad = clamp((uv.y - horizon_y) / (1.0 - horizon_y), 0.0, 1.0);
        vec3 col = mix(horiz_sky, mid_sky, smoothstep(0.0, 0.42, grad));
        col = mix(col, zenith, smoothstep(0.32, 1.0, grad));

        // Subtle moody lightning sky glow (localized to storm clouds)
        if (u_lightning > 0.002) {
            float d_sl = length((uv - u_lightning_pos) * vec2(aspect, 1.0));
            col += vec3(0.16, 0.24, 0.42) * exp(-d_sl * 3.0) * u_lightning;
        }

        // 2. Aurora tint reference for mountain & cloud bounce light
        vec3 aurora_tint = (u_aurora_color_mode == 1) ? vec3(0.62, 0.20, 0.92)
                         : (u_aurora_color_mode == 2) ? vec3(0.10, 0.80, 0.95)
                         : vec3(0.12, 0.92, 0.56);

        // 3. Clouds evaluated first for optical transmittance over stars & aurora
        vec4 clouds = compute_clouds(sky_uv + u_parallax * vec2(0.005, 0.002), u_time, aspect, moon_pos, u_aurora_amt, aurora_tint);
        float cloud_trans = 1.0 - clouds.a;

        // 4. Stars & Shooting Star (behind clouds)
        vec3 stars = compute_stars(sky_uv, u_time, aspect, cloud_trans, horizon_y);
        vec3 meteor = compute_shooting_star(sky_uv, aspect, cloud_trans);
        col += stars + meteor;

        // 5. Aurora Borealis (BEHIND sculpted volumetric clouds, exactly like Image 2!)
        vec3 aurora = compute_aurora(sky_uv, u_time, aspect, horizon_y);
        // Aurora softens gently behind thick cloud bellies while remaining radiant in gaps
        col += aurora * mix(0.24, 1.0, cloud_trans);

        // 6. Moon disc + halo (crescent moon unlit half blends seamlessly with sky/clouds!)
        float moon_alpha = 0.0;
        float d_moon = 1.0;
        float phase_lit = 1.0;
        vec3 moon_disc = compute_moon_disc(uv, moon_pos, aspect, moon_alpha, d_moon, phase_lit);
        vec3 moon_halo = compute_moon_halo(d_moon, total_precip, cloud_trans);

        col += moon_halo * 0.52;

        // Lit lunar surface blends seamlessly onto sky (unlit crescent half never stamps a dark circle!)
        float moon_vis = mix(0.22, 1.0, pow(cloud_trans, 0.55)) * (1.0 - u_rain_heavy * 0.72);
        float disc_blend = moon_alpha * phase_lit * moon_vis;
        col = mix(col, moon_disc, disc_blend);

        // 7. Composite Sculpted Volumetric Clouds IN FRONT of Aurora & Stars
        col = mix(col, clouds.rgb, clouds.a);

        // Delicate translucent forward glow of moon halo & 22° ring across wispy cloud edges
        col += moon_halo * 0.34;

        // 8. 4-Layer 3D-Shaded Alpine Mountains with Atmospheric Haze & Valley Mist
        float m_u0 = clamp(uv.x + u_parallax.x * 0.008, 0.001, 0.999);
        float m_u1 = clamp(uv.x + u_parallax.x * 0.013, 0.001, 0.999);
        float m_u2 = clamp(uv.x + u_parallax.x * 0.019, 0.001, 0.999);
        float m_u3 = clamp(uv.x + u_parallax.x * 0.025, 0.001, 0.999);

        // Decode heights (stored *3.2 in texture, row 0=height, row 1=slope, row 2=prominence)
        vec4 h_all = vec4(
            texture(u_mountain_tex, vec2(m_u0, 0.125)).r,
            texture(u_mountain_tex, vec2(m_u1, 0.125)).g,
            texture(u_mountain_tex, vec2(m_u2, 0.125)).b,
            texture(u_mountain_tex, vec2(m_u3, 0.125)).a
        ) / 3.2;

        vec4 s_all = (vec4(
            texture(u_mountain_tex, vec2(m_u0, 0.375)).r,
            texture(u_mountain_tex, vec2(m_u1, 0.375)).g,
            texture(u_mountain_tex, vec2(m_u2, 0.375)).b,
            texture(u_mountain_tex, vec2(m_u3, 0.375)).a
        ) - 0.5) / 0.16;

        vec4 p_all = vec4(
            texture(u_mountain_tex, vec2(m_u0, 0.625)).r,
            texture(u_mountain_tex, vec2(m_u1, 0.625)).g,
            texture(u_mountain_tex, vec2(m_u2, 0.625)).b,
            texture(u_mountain_tex, vec2(m_u3, 0.625)).a
        );

        float aa = 1.6 / u_resolution.y;
        float top0 = horizon_y + h_all.x;
        float top1 = horizon_y + h_all.y;
        float top2 = horizon_y + h_all.z;
        float top3 = horizon_y + h_all.w;

        if (uv.y <= top0 + aa) {
            float m0 = smoothstep(top0 + aa, top0 - aa, uv.y);
            vec3 c0 = shade_mountain_layer(uv, m_u0, top0, s_all.x, p_all.x, 0, moon_pos, aspect, aurora_tint);
            col = mix(col, c0, m0);
        }
        if (uv.y <= top1 + aa) {
            float m1 = smoothstep(top1 + aa, top1 - aa, uv.y);
            vec3 c1 = shade_mountain_layer(uv, m_u1, top1, s_all.y, p_all.y, 1, moon_pos, aspect, aurora_tint);
            col = mix(col, c1, m1);
        }
        if (uv.y <= top2 + aa) {
            float m2 = smoothstep(top2 + aa, top2 - aa, uv.y);
            vec3 c2 = shade_mountain_layer(uv, m_u2, top2, s_all.z, p_all.z, 2, moon_pos, aspect, aurora_tint);
            col = mix(col, c2, m2);
        }
        if (uv.y <= top3 + aa) {
            float m3 = smoothstep(top3 + aa, top3 - aa, uv.y);
            vec3 c3 = shade_mountain_layer(uv, m_u3, top3, s_all.w, p_all.w, 3, moon_pos, aspect, aurora_tint);
            col = mix(col, c3, m3);
        }

        // Subtle atmospheric horizon glow line at water contact
        float horiz_band = exp(-pow((uv.y - horizon_y) * 28.0, 2.0)) * mix(0.14, 0.36, u_fog_amt);
        col += vec3(0.08, 0.14, 0.24) * horiz_band;

        // 9. Flying Owl Silhouette gliding above the mountain horizon
        vec4 owl = compute_flying_owl(uv, aspect);
        if (owl.a > 0.001) {
            col = mix(col, owl.rgb, owl.a);
        }

        fragColor = vec4(col * u_hdr_scale, 1.0);
    }`;

    // ========================================================================
    // PASS 2: PERSPECTIVE WATER REFLECTIONS, MIST, FIREFLIES, PRECIP,
    //         NORMAL-MAPPED WIND-ANIMATED FOREGROUND & LIVE GPU TORCH FLAME
    // ========================================================================
    const COMPOSITE_FS = `#version 300 es
    precision highp float;
    precision highp int;

    in vec2 v_uv;
    out vec4 fragColor;

    uniform sampler2D u_scene_tex;
    uniform sampler2D u_cloud_tex;
    uniform sampler2D u_fg_left_albedo;
    uniform sampler2D u_fg_left_data;
    uniform sampler2D u_fg_right_albedo;
    uniform sampler2D u_fg_right_data;

    uniform vec2  u_resolution;
    uniform float u_time;
    uniform float u_hdr_scale;

    // Weather
    uniform float u_rain_light;
    uniform float u_rain_heavy;
    uniform float u_snow_amt;
    uniform float u_wind_amt;
    uniform float u_fog_amt;

    // Feature toggles
    uniform float u_aurora_amt;
    uniform int   u_aurora_color_mode;
    uniform float u_storm_purple_torch; // 0 or 1
    uniform float u_show_fireflies;     // 0 or 1
    uniform float u_show_leaves;        // 0 or 1

    // Audio reactivity
    uniform int   u_audio_mode;
    uniform float u_audio_bass;
    uniform float u_audio_mid;
    uniform float u_audio_high;

    // Lightning & Parallax
    uniform float u_lightning;
    uniform vec2  u_lightning_pos;
    uniform vec2  u_parallax;

    // Torch anchor UV inside left foreground sprite
    uniform vec2  u_left_torch_uv;

    // Helpers
    float hash11(float p) {
        p = fract(p * 0.1031);
        p *= p + 33.33;
        p *= p + p;
        return fract(p);
    }

    float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
    }

    vec2 hash22(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.xx + p3.yz) * p3.zy);
    }

    // Perspective-foreshortened delicate raindrop ripples (flat horizontal ellipses on lake surface!)
    vec2 compute_rain_ripple_grad(vec2 uv, float t, float aspect, float horizon_y, float rain_amt) {
        if (rain_amt <= 0.005 || uv.y >= horizon_y) return vec2(0.0);
        float depth = max(0.03, horizon_y - uv.y);
        float persp = 1.0 / (depth + 0.09);
        // Stretch Y coordinate strongly so rings look flat & perspective-accurate on the lake!
        vec2 g_uv = vec2(uv.x * aspect * 13.0, persp * 3.8) * mix(1.0, 1.25, u_rain_heavy);
        vec2 id = floor(g_uv);
        vec2 f = fract(g_uv) - 0.5;
        vec2 grad = vec2(0.0);

        for (int dy = -1; dy <= 1; ++dy) {
            for (int dx = -1; dx <= 1; ++dx) {
                vec2 cid = id + vec2(float(dx), float(dy));
                float ex = hash12(cid * 7.13);
                if (ex < mix(0.62, 0.38, u_rain_heavy)) continue;
                vec2 rnd = hash22(cid) - 0.5;
                vec2 cell_f = f - vec2(float(dx), float(dy)) - rnd * 0.45;
                float phase = hash12(cid * 3.17);
                float age = fract(t * mix(0.85, 1.35, u_rain_heavy) + phase);
                float radius = age * 0.36;
                float d = length(cell_f);
                float ring = (d - radius);
                float env = exp(-ring * ring * 420.0) * (1.0 - age) * (1.0 - age) * smoothstep(0.0, 0.10, age);
                float slope = -ring * 52.0 * env;
                grad += (cell_f / max(0.001, d)) * slope;
            }
        }
        return grad * rain_amt * mix(0.0018, 0.0038, u_rain_heavy);
    }

    // Perspective-projected water surface normal
    vec3 water_normal(vec2 uv, float t, float aspect, float horizon_y, float total_rain) {
        float y_rel = max(0.001, horizon_y - uv.y);
        // Perspective depth stretches ripples horizontally near shore & compresses near horizon
        float pz = 0.085 / (y_rel + 0.016);
        float px = (uv.x - 0.5) * aspect * pz * 0.65;

        float wind_spd = 0.14 + u_wind_amt * 0.34 + u_rain_heavy * 0.32;
        float amp = (0.042 + u_wind_amt * 0.052 + u_rain_light * 0.018 + u_rain_heavy * 0.048)
                  * (1.0 + u_audio_bass * 0.18 * float(u_audio_mode == 1));

        // Finer perspective wavelet frequencies (crisp lake ripples instead of coarse zebra bands!)
        float w1 = texture(u_cloud_tex, vec2(px * 0.42 + t * wind_spd * 0.06, pz * 0.82 + t * wind_spd * 0.14)).b;
        float w2 = texture(u_cloud_tex, vec2(px * 0.86 - t * wind_spd * 0.09, pz * 1.68 - t * wind_spd * 0.20)).b;
        float w3 = texture(u_cloud_tex, vec2(px * 1.45 + t * wind_spd * 0.05, pz * 2.60 + t * wind_spd * 0.32)).r;

        float w1x = texture(u_cloud_tex, vec2(px * 0.42 + 0.018 + t * wind_spd * 0.06, pz * 0.82 + t * wind_spd * 0.14)).b;
        float w2y = texture(u_cloud_tex, vec2(px * 0.86 - t * wind_spd * 0.09, pz * 1.68 + 0.022 - t * wind_spd * 0.20)).b;
        float w3y = texture(u_cloud_tex, vec2(px * 1.45 + t * wind_spd * 0.05, pz * 2.60 + 0.032 + t * wind_spd * 0.32)).r;

        // Horizontal wavelet ripple modulation for crisp broken moonlight shimmer lines (like Image 2)
        float dx = ((w1x - w1) * 1.55 + (w2 - 0.5) * 0.25) * amp;
        float dy = ((w2y - w2) * 2.15 + (w3y - w3) * 1.45) * amp * 1.65;

        // Add subtle raindrop concentric ring slopes
        vec2 rain_g = compute_rain_ripple_grad(uv, t, aspect, horizon_y, total_rain);
        dx += rain_g.x * 16.0;
        dy += rain_g.y * 16.0;

        // Attenuate slightly right at horizon to avoid harsh shimmer line
        float near_fade = smoothstep(0.0, 0.018, y_rel);
        return normalize(vec3(-dx * 12.0 * near_fade, -dy * 10.0 * near_fade, 1.0));
    }

    // Naturally flowing horizon & valley mist
    vec3 compute_horizon_mist(vec2 uv, float t, float aspect, float horizon_y) {
        float v_band = exp(-pow((uv.y - horizon_y) * mix(18.0, 6.5, u_fog_amt), 2.0));
        if (v_band <= 0.002) return vec3(0.0);
        float m1 = texture(u_cloud_tex, vec2(uv.x * aspect * 0.45 + t * 0.008, uv.y * 1.6)).b;
        float m2 = texture(u_cloud_tex, vec2(uv.x * aspect * 0.90 - t * 0.005, uv.y * 2.4 + 0.3)).r;
        float density = v_band * smoothstep(0.22, 0.85, m1 * 0.58 + m2 * 0.42) * mix(0.14, 0.64, u_fog_amt);
        vec3 col = mix(vec3(0.09, 0.16, 0.26), vec3(0.13, 0.20, 0.30), u_fog_amt);
        col *= mix(1.0, 0.65, u_rain_heavy);
        return col * density;
    }

    // 12 Bioluminescent Fireflies (4 circling pairs + 4 solitary near shores/trees/torch)
    void eval_fireflies(float t, float aspect, out vec2 fpos[12], out float fbr[12], out vec3 fcol[12]) {
        vec3 c_gold  = vec3(1.00, 0.86, 0.36);
        vec3 c_green = vec3(0.26, 1.00, 0.48);
        float rain_dim = (1.0 - u_rain_light * 0.42) * (1.0 - u_rain_heavy * 0.88) * (1.0 - u_snow_amt * 0.55);
        float hi_boost = 1.0 + u_audio_high * 0.85 * float(u_audio_mode == 1);

        for (int p = 0; p < 4; ++p) {
            float seed = float(p) * 2.83 + 1.1;
            vec2 center = vec2(
                0.22 + float(p) * 0.18 + sin(t * 0.20 + seed * 3.1) * 0.042,
                0.15 + sin(seed * 2.4) * 0.065 + cos(t * 0.16 + seed * 2.7) * 0.030
            );
            float ang = t * (1.1 + hash11(seed) * 0.45) + seed * 2.1;
            float rad = 0.013 + sin(t * 0.55 + seed) * 0.006;
            vec2 ov = vec2(cos(ang) * rad / aspect, sin(ang) * rad);

            fpos[p * 2]     = center + ov;
            fbr[p * 2]      = pow(max(0.0, sin(t * (1.05 + hash11(seed + 2.0) * 0.5) + seed * 3.5)), 4.0) * rain_dim * hi_boost;
            fcol[p * 2]     = c_gold;

            fpos[p * 2 + 1] = center - ov;
            fbr[p * 2 + 1]  = pow(max(0.0, sin(t * (1.20 + hash11(seed + 5.0) * 0.5) + seed * 4.8 + 1.4)), 4.0) * rain_dim * hi_boost;
            fcol[p * 2 + 1] = c_green;
        }

        // 4 Solitary fireflies near torch, right trees, left bushes, mid reeds
        fpos[8]  = vec2(0.165 + sin(t * 0.31) * 0.024, 0.175 + cos(t * 0.24) * 0.032);
        fbr[8]   = pow(max(0.0, sin(t * 0.85 + 1.1)), 4.8) * rain_dim * hi_boost;
        fcol[8]  = c_gold;

        fpos[9]  = vec2(0.895 + cos(t * 0.28) * 0.026, 0.145 + sin(t * 0.22) * 0.038);
        fbr[9]   = pow(max(0.0, sin(t * 0.92 + 2.6)), 4.8) * rain_dim * hi_boost;
        fcol[9]  = c_green;

        fpos[10] = vec2(0.095 + sin(t * 0.30 + 0.5) * 0.022, 0.105 + cos(t * 0.21) * 0.022);
        fbr[10]  = pow(max(0.0, sin(t * 0.78 + 4.1)), 4.8) * rain_dim * hi_boost;
        fcol[10] = c_gold;

        fpos[11] = vec2(0.515 + cos(t * 0.23) * 0.042, 0.105 + sin(t * 0.17) * 0.022);
        fbr[11]  = pow(max(0.0, sin(t * 0.88 + 5.5)), 4.8) * rain_dim * hi_boost;
        fcol[11] = c_green;
    }

    // Subtle Organic Falling Autumn Leaves
    vec4 compute_leaves(vec2 uv, float t, float aspect) {
        if (u_show_leaves < 0.5) return vec4(0.0);
        vec4 out_l = vec4(0.0);
        float wm = 1.0 + u_wind_amt * 1.6 + u_rain_heavy * 1.1;
        for (int i = 0; i < 4; ++i) {
            float seed = float(i) * 3.41 + 0.7;
            float depth = 0.55 + hash11(seed + 1.0) * 0.6;
            float size = 0.0085 * depth;
            vec2 pos = vec2(
                fract(seed * 0.31 + t * (0.026 + hash11(seed + 2.0) * 0.016) * depth * wm + sin(t * 1.5 + seed * 3.5) * 0.032),
                fract(seed * 0.68 - t * (0.020 + hash11(seed + 3.0) * 0.014) * depth * (1.0 + u_wind_amt * 0.3))
            );
            vec2 p = (uv - pos) * vec2(aspect, 1.0);
            if (length(p) > size * 1.6) continue;
            float ang = t * (2.2 + hash11(seed + 4.0) * 2.5) * wm + seed * 4.0;
            float flip = cos(t * (4.1 + hash11(seed + 5.0) * 3.5) * wm + seed * 2.5);
            mat2 rot = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
            vec2 lp = rot * p;
            lp.x /= max(0.20, abs(flip));
            vec2 lu = lp / size;
            float y_norm = (lu.y + 0.7) / 1.7;
            if (y_norm < 0.0 || y_norm > 1.0) continue;
            float w = 0.42 * sin(y_norm * 3.14159) * (1.0 - pow(y_norm, 3.0) * 0.38);
            float mask = smoothstep(w + 0.04, w - 0.04, abs(lu.x));
            if (mask > 0.01) {
                vec3 lcol = mix(vec3(0.20, 0.07, 0.025), vec3(0.38, 0.16, 0.055), smoothstep(0.0, w, abs(lu.x)));
                out_l.rgb = mix(out_l.rgb, lcol, mask * 0.9);
                out_l.a = max(out_l.a, mask * 0.9);
            }
        }
        return out_l;
    }

    // Multi-Layer Depth-of-Field Snowfall
    vec3 compute_snow(vec2 uv, float t, float aspect) {
        if (u_snow_amt <= 0.005) return vec3(0.0);
        float drift = u_wind_amt * 0.16 + 0.03;
        float tot = 0.0;
        for (int l = 0; l < 3; ++l) {
            float sc = l == 0 ? 40.0 : (l == 1 ? 24.0 : 13.0);
            float fs = l == 0 ? 0.65 : (l == 1 ? 1.05 : 1.55);
            float r  = l == 0 ? 0.026 : (l == 1 ? 0.042 : 0.068);
            vec2 sp = vec2((uv.x + drift * uv.y) * aspect * sc, uv.y * sc + t * fs);
            sp.x += sin(t * 1.1 + sp.y * 0.65 + float(l) * 2.1) * 0.38;
            vec2 id = floor(sp);
            vec2 f = fract(sp) - 0.5;
            float ex = hash12(id + float(l) * 47.3);
            if (ex > (l == 2 ? 0.89 : 0.74)) {
                vec2 off = (hash22(id) - 0.5) * 0.66;
                float d = length(f - off);
                float flake = smoothstep(r, r * 0.15, d) + (l == 2 ? exp(-d * 18.0) * 0.38 : 0.0);
                tot += flake * (l == 2 ? 0.85 : (l == 1 ? 0.62 : 0.42)) * ex;
            }
        }
        return vec3(0.84, 0.92, 1.04) * tot * u_snow_amt;
    }

    // Silky Cinematic Wind-Slanted Rain Streaks (varied alpha & tapered soft tails!)
    vec3 compute_rain(vec2 uv, float t, float aspect, vec2 torch_pos, vec3 torch_hue) {
        float total = max(u_rain_light, u_rain_heavy);
        if (total <= 0.005) return vec3(0.0);
        float slant = 0.11 + u_wind_amt * 0.09 + u_rain_heavy * 0.05;
        float val = 0.0;

        vec2 p1 = vec2((uv.x + uv.y * slant) * aspect * 92.0, uv.y * 8.0 + t * mix(18.0, 32.0, u_rain_heavy));
        vec2 id1 = floor(p1);
        vec2 f1 = fract(p1);
        float e1 = hash12(id1);
        if (e1 > mix(0.86, 0.68, u_rain_heavy)) {
            float vary = 0.45 + hash12(id1 + 9.2) * 0.55;
            val += smoothstep(0.11, 0.0, abs(f1.x - 0.5)) * smoothstep(0.0, 0.32, f1.y) * smoothstep(1.0, 0.55, f1.y) * mix(0.075, 0.14, u_rain_heavy) * vary;
        }

        vec2 p2 = vec2((uv.x + uv.y * slant) * aspect * 52.0, uv.y * 5.2 + t * mix(22.0, 38.0, u_rain_heavy));
        vec2 id2 = floor(p2);
        vec2 f2 = fract(p2);
        float e2 = hash12(id2 + 19.4);
        if (e2 > mix(0.92, 0.80, u_rain_heavy)) {
            float vary = 0.45 + hash12(id2 + 14.7) * 0.55;
            val += smoothstep(0.085, 0.0, abs(f2.x - 0.5)) * smoothstep(0.0, 0.34, f2.y) * smoothstep(1.0, 0.50, f2.y) * mix(0.10, 0.19, u_rain_heavy) * vary;
        }

        float dt = length((uv - torch_pos) * vec2(aspect, 1.0));
        vec3 base_c = vec3(0.58, 0.74, 0.94) + vec3(0.24, 0.34, 0.50) * u_lightning;
        vec3 lit_c = mix(base_c, torch_hue * 1.25, exp(-dt * 8.5) * 0.65);
        return lit_c * val * total;
    }

    // Normal-mapped foreground sprite shading (lush dark silhouettes + warm torch + cool rim + snow!)
    vec4 sample_and_shade_fg(
        sampler2D a_tex, sampler2D d_tex, vec2 local_uv, vec2 screen_uv, float aspect,
        vec2 torch_pos, vec3 torch_col, float torch_power, float hard_weather, float is_left
    ) {
        if (local_uv.x < 0.0 || local_uv.x > 1.0 || local_uv.y < 0.0 || local_uv.y > 1.0) return vec4(0.0);

        // First read sway weight so wind displacement curves tree tips & grass naturally
        float sway_w = texture(d_tex, local_uv).b;
        float wind_str = 0.0022 + u_wind_amt * 0.0095 + u_rain_heavy * 0.0075;
        float sway = (sin(u_time * (1.35 + u_wind_amt * 1.6) + local_uv.y * 8.5 + local_uv.x * 11.0)
                    + sin(u_time * 3.1 + local_uv.x * 24.0) * 0.35) * wind_str * sway_w;
        vec2 su = clamp(local_uv + vec2(-sway, 0.0), 0.001, 0.999);

        vec4 alb = texture(a_tex, su);
        if (alb.a < 0.02) return vec4(0.0);
        vec4 dat = texture(d_tex, su);

        vec2 n2 = dat.rg * 2.0 - 1.0;
        vec3 N = normalize(vec3(n2.x, n2.y, 0.65));
        float snow_mask = dat.a;

        // Grounded lush dark nocturnal albedo (matches Image 2's rich dark pines & rocky shores!)
        vec3 dark_alb = alb.rgb * 0.28;
        vec3 amb = dark_alb * (0.72 + 0.28 * (1.0 - u_rain_heavy * 0.50));

        // Cool directional moonlight MULTIPLIED by albedo + delicate grazing rim highlight on boulders/edges
        vec3 L_moon = normalize(vec3(0.68 - screen_uv.x, 0.785 - screen_uv.y, 0.35));
        float moon_diff = max(0.0, dot(N, L_moon));
        float moon_dim = mix(1.0, 0.68, u_rain_light) * mix(1.0, 0.32, u_rain_heavy);
        vec3 moon_lit = dark_alb * vec3(1.10, 1.50, 2.20) * moon_diff * moon_dim * 1.45;
        // Subtle grazing icy rim strictly on upward-facing boulder/shore crests
        float rim = pow(max(0.0, dot(N, normalize(vec3(is_left > 0.5 ? 0.35 : -0.45, 0.90, 0.15)))), 5.0) * (1.0 - sway_w * 0.7);
        moon_lit += vec3(0.032, 0.050, 0.080) * rim * moon_dim * (0.40 + 0.60 * alb.a);

        // Dynamic snow accumulation (ONLY activates when u_snow_amt > 0!)
        float snow_amt_local = snow_mask * u_snow_amt * smoothstep(0.20, 0.88, alb.a) * 0.62;
        vec3 snow_col = vec3(0.28, 0.36, 0.48) * (0.55 + 0.55 * moon_diff);
        vec3 base = mix(amb + moon_lit, snow_col, snow_amt_local);

        // Warm Flickering Torch Point Light (rich golden-amber wraparound on dark bushes/grass/reeds!)
        vec2 dp = (screen_uv - torch_pos) * vec2(aspect, 1.0);
        float d_t = length(dp);
        vec3 L_torch = normalize(vec3(-dp.x, -dp.y + 0.015, 0.065));
        float t_ndot = max(0.0, dot(N, L_torch));
        float t_falloff = exp(-d_t * mix(10.5, 6.8, hard_weather)) * 0.78
                        + exp(-d_t * mix(24.0, 15.0, hard_weather)) * 1.25;
        float side_mult = is_left > 0.5 ? 1.0 : 0.06;
        vec3 surf_tint = mix(vec3(0.24, 0.19, 0.12), vec3(1.0, 0.85, 0.62), clamp(alb.r * 5.2, 0.0, 1.0));
        vec3 torch_lit = torch_col * surf_tint * t_falloff * (0.28 + 0.98 * t_ndot) * torch_power * side_mult;
        // Warm translucent backlight glow along grass & bush tips near torch
        torch_lit += torch_col * exp(-d_t * 16.0) * sway_w * 0.44 * torch_power * side_mult;

        // Subtle lightning rim on foreground
        vec3 l_rim = vec3(0.08, 0.12, 0.19) * u_lightning * max(0.0, dot(N, vec3(0.0, 0.85, 0.5)));

        return vec4(base + torch_lit + l_rim, alb.a);
    }

    // Live Procedural GPU Torch Flame & Rising Sparks
    vec3 compute_torch_flame(vec2 uv, vec2 torch_pos, float t, float aspect, float hard_weather, float mid_pulse) {
        vec2 p = (uv - torch_pos) * vec2(aspect, 1.0);
        if (length(p) > 0.32) return vec3(0.0);

        float flick_rate = mix(1.0, 1.9, u_wind_amt) * mix(1.0, 2.2, u_rain_heavy);
        float flick = sin(t * 17.0 * flick_rate) * 0.11 + cos(t * 29.0 * flick_rate) * 0.07 + sin(t * 8.5 * flick_rate) * 0.12;

        // Crisp fiery orange natural flame (transitions to Void Purple only when enabled & in hard weather)
        vec3 core_n = vec3(1.00, 0.94, 0.62);
        vec3 mid_n  = vec3(1.00, 0.42, 0.06);
        vec3 out_n  = vec3(0.92, 0.14, 0.01);
        vec3 halo_n = vec3(1.00, 0.46, 0.10);

        vec3 core_v = vec3(0.96, 0.84, 1.00);
        vec3 mid_v  = vec3(0.74, 0.20, 1.00);
        vec3 out_v  = vec3(0.36, 0.06, 0.82);
        vec3 halo_v = vec3(0.68, 0.22, 0.98);

        vec3 c_core = mix(core_n, core_v, hard_weather);
        vec3 c_mid  = mix(mid_n,  mid_v,  hard_weather);
        vec3 c_out  = mix(out_n,  out_v,  hard_weather);
        vec3 c_halo = mix(halo_n, halo_v, hard_weather);

        float fh = 0.038 * (1.0 + flick * 0.28 + mid_pulse * 0.22) * mix(1.0, 1.28, hard_weather);
        float fw = 0.0095 * (1.0 + flick * 0.20 + mid_pulse * 0.16) * mix(1.0, 1.22, hard_weather);

        vec3 out_col = vec3(0.0);
        if (p.y >= -0.008 && p.y <= fh * 1.15) {
            float hn = clamp((p.y + 0.004) / fh, 0.0, 1.0);
            float turb = texture(u_cloud_tex, vec2(p.x * 14.0, p.y * 8.0 - t * (1.8 + u_wind_amt * 1.5))).b - 0.5;
            float lean = (0.004 + u_wind_amt * 0.011 + u_rain_heavy * 0.012) * pow(hn, 1.4) + turb * 0.012 * hn;
            float taper = fw * sin(clamp(hn, 0.0, 1.0) * 3.14159 * 0.85) * (1.0 - hn * 0.55);
            float shape = smoothstep(taper + 0.0045, max(0.0, taper - 0.003), abs(p.x - lean));
            shape *= smoothstep(1.02, 0.62, hn) * smoothstep(-0.008, 0.004, p.y);

            vec3 fc = mix(c_core, c_mid, smoothstep(0.05, 0.52, hn));
            fc = mix(fc, c_out, smoothstep(0.52, 0.96, hn));
            out_col += fc * shape * (2.6 + hard_weather * 1.1 + mid_pulse * 0.6);
        }

        // Delicate soft volumetric atmospheric glow around the flame (never washes out the pole!)
        float d = length(p - vec2(0.0, fh * 0.30));
        float clip_fade = smoothstep(0.32, 0.14, d);
        float g_inner = exp(-d * mix(34.0, 22.0, hard_weather)) * (0.85 + flick * 0.14);
        float g_outer = exp(-d * mix(10.5, 6.8, hard_weather)) * (0.26 + flick * 0.05);
        out_col += c_halo * (g_inner * 1.0 + g_outer * 0.45) * clip_fade * mix(1.0, 1.38, hard_weather) * (1.0 + mid_pulse * 0.35);

        // Rising glowing sparks / embers
        int n_emb = hard_weather > 0.1 ? 6 : 3;
        for (int i = 0; i < 6; ++i) {
            if (i >= n_emb) break;
            float seed = float(i) * 13.7 + 2.3;
            float age = fract(t * (0.55 + hash11(seed) * 0.35) + hash11(seed + 4.1));
            vec2 ep = vec2(
                sin(t * 2.2 + seed) * 0.015 * age + (0.008 + u_wind_amt * 0.032) * age,
                fh * 0.5 + age * 0.095
            );
            float ed = length(p - ep);
            float spark = smoothstep(0.0022, 0.0, ed) * (1.0 - age) * smoothstep(0.0, 0.12, age);
            out_col += mix(c_mid, c_core, hash11(seed * 1.7)) * spark * 2.8;
        }
        return out_col;
    }

    // ------------------------------------------------------------------------
    // MAIN PASS 2
    // ------------------------------------------------------------------------
    void main() {
        vec2 uv = v_uv;
        float aspect = u_resolution.x / u_resolution.y;
        float vert_factor = smoothstep(1.30, 0.55, aspect);
        float horizon_y = mix(0.272, 0.305, vert_factor);
        float total_rain = max(u_rain_light, u_rain_heavy);
        vec2 moon_pos = vec2(mix(0.680, 0.580, vert_factor), mix(0.785, 0.805, vert_factor)) + u_parallax * vec2(0.003, 0.0015);

        // Compute foreground sprite screen rects (strictly aspect-preserved!)
        float fg_h = mix(0.68, 0.56, vert_factor);
        float fg_w = fg_h / aspect; // square sprite in pixel space!
        vec2 left_uv  = vec2((uv.x + u_parallax.x * 0.032) / fg_w, (uv.y + u_parallax.y * 0.016) / fg_h);
        vec2 right_uv = vec2((uv.x - (1.0 - fg_w) + u_parallax.x * 0.032) / fg_w, (uv.y + u_parallax.y * 0.016) / fg_h);

        // Exact world screen UV of the torch head
        vec2 torch_pos = vec2(u_left_torch_uv.x * fg_w - u_parallax.x * 0.032,
                              u_left_torch_uv.y * fg_h - u_parallax.y * 0.016);

        float hard_weather = clamp(u_rain_heavy * 1.0 + u_snow_amt * 0.65 + u_rain_light * 0.30, 0.0, 1.0) * u_storm_purple_torch;
        vec3 torch_col = mix(vec3(1.00, 0.56, 0.18), vec3(0.76, 0.24, 1.00), hard_weather);
        float mid_pulse = (u_audio_mode == 1) ? u_audio_mid : 0.0;
        float flick = 0.92 + 0.08 * sin(u_time * 14.0) + 0.05 * cos(u_time * 27.0);
        float torch_power = flick * (1.0 + hard_weather * 0.65 + mid_pulse * 0.35);

        vec3 col = vec3(0.0);
        vec3 wN = vec3(0.0, 0.0, 1.0);

        if (uv.y >= horizon_y) {
            // Directly sample HDR Sky + Aurora + Clouds + Mountains + Owl
            col = texture(u_scene_tex, uv).rgb / u_hdr_scale;
        } else {
            // --- PERSPECTIVE-CORRECT REALISTIC LAKE WATER ---
            wN = water_normal(uv, u_time, aspect, horizon_y, total_rain);
            float y_dist = max(0.001, horizon_y - uv.y);

            // Fresnel reflectance (grazing horizon reflects strongly; steep foreground shows deeper slate water)
            vec3 V = normalize(vec3(0.0, 0.30 + (1.0 - y_dist / horizon_y) * 0.68, 0.62));
            float fresnel = clamp(0.06 + 0.88 * pow(1.0 - max(0.0, dot(wN, V)), 3.2), 0.12, 0.96);

            // Mirror sky/aurora/mountains across horizon with wave distortion & subtle 3-tap vertical ripple blur
            vec2 distort = vec2(wN.x * (0.048 + y_dist * 0.11), wN.y * (0.032 + y_dist * 0.085));
            float ref_y = horizon_y + y_dist * 1.12;
            vec2 ruv = vec2(clamp(uv.x + distort.x, 0.002, 0.998), clamp(ref_y + distort.y, horizon_y + 0.003, 0.994));

            float blur = 0.004 + y_dist * 0.048 + u_wind_amt * 0.012 + total_rain * 0.018;
            vec3 refl = (
                texture(u_scene_tex, ruv).rgb * 0.50 +
                texture(u_scene_tex, clamp(ruv + vec2(0.0, blur), horizon_y + 0.003, 0.995)).rgb * 0.25 +
                texture(u_scene_tex, clamp(ruv - vec2(0.0, blur), horizon_y + 0.003, 0.995)).rgb * 0.25
            ) / u_hdr_scale;

            // Subtle natural emerald aurora reflection pool in center-left foreground water
            vec3 aurora_tint = (u_aurora_color_mode == 1) ? vec3(0.65, 0.20, 0.95)
                             : (u_aurora_color_mode == 2) ? vec3(0.08, 0.85, 0.98)
                             : vec3(0.08, 0.96, 0.48);
            float pool_x = exp(-pow((uv.x - 0.39) * 5.4, 2.0));
            float pool_y = smoothstep(0.0, 0.14, y_dist) * (0.65 + 0.35 * sin(u_time * 0.4 + uv.x * 6.0));
            float wave_break = smoothstep(-0.08, 0.22, wN.y * 2.4 + texture(u_cloud_tex, vec2(uv.x * 11.0 + u_time * 0.03, y_dist * 32.0)).b - 0.36);
            vec3 aurora_pool = aurora_tint * pool_x * pool_y * wave_break * u_aurora_amt * 0.24 * (1.0 - u_rain_heavy * 0.85);

            // Deep cold alpine water base absorption
            vec3 water_deep = mix(vec3(0.015, 0.032, 0.050), vec3(0.008, 0.018, 0.030), u_rain_heavy);
            col = mix(water_deep, refl * 0.86, fresnel * 0.82) + aurora_pool;

            // Crisp Microfacet Specular Moonlight Glitter Path (delicate silver-blue horizontal sparkles!)
            vec3 L_moon = normalize(vec3((moon_pos.x - uv.x) * aspect * 0.52, 0.32, -0.78));
            vec3 V_spec = normalize(vec3((0.5 - uv.x) * 0.18, 0.36 + y_dist * 1.15, 0.82));
            vec3 H = normalize(L_moon + V_spec);
            float spec_rough = mix(0.034, 0.088, clamp(u_wind_amt * 0.7 + total_rain * 0.7, 0.0, 1.0));
            float ndh = max(0.0, dot(normalize(vec3(wN.x * 1.6, wN.y * 1.25, 1.0)), H));
            float glint = pow(ndh, mix(320.0, 65.0, spec_rough * 8.0)) * 2.4;
            float broad_moon = exp(-pow(abs(uv.x - moon_pos.x + wN.x * 0.07) * 14.0, 2.0)) * smoothstep(0.0, 0.03, y_dist) * (0.45 + 0.55 * wave_break);
            float moon_dim = mix(1.0, 0.68, u_rain_light) * mix(1.0, 0.25, u_rain_heavy);
            col += (vec3(0.76, 0.89, 1.06) * (glint * 0.82 + broad_moon * 0.28)) * moon_dim;

            // Compact fiery warm torch reflection in left water
            float t_rx = abs(uv.x - torch_pos.x + wN.x * 0.05);
            float t_ry = max(0.0, torch_pos.y - uv.y);
            float t_refl = exp(-pow(t_rx * 24.0, 2.0)) * exp(-t_ry * 12.0) * (0.42 + 0.58 * wave_break);
            col += torch_col * t_refl * 0.40 * torch_power;

            // Lightning reflection on lake
            if (u_lightning > 0.002) {
                float lx = abs(uv.x - u_lightning_pos.x + wN.x * 0.12);
                col += vec3(0.42, 0.58, 0.90) * exp(-pow(lx * 7.5, 2.0)) * exp(-y_dist * 3.0) * u_lightning * 1.4;
            }

            // Soft horizon contact blending
            float hz_edge = smoothstep(0.0, 0.015, y_dist);
            col *= (0.78 + 0.22 * hz_edge);
        }

        // 2. Drifting Lake Horizon Mist (expands richly in Fog mode)
        col += compute_horizon_mist(uv, u_time, aspect, horizon_y);

        // 3. Bioluminescent Fireflies & Matching Water Reflections
        if (u_show_fireflies > 0.5) {
            vec2 fpos[12];
            float fbr[12];
            vec3 fcol[12];
            eval_fireflies(u_time, aspect, fpos, fbr, fcol);

            for (int i = 0; i < 12; ++i) {
                if (fbr[i] > 0.01) {
                    float d = length((uv - fpos[i]) * vec2(aspect, 1.0));
                    float core = smoothstep(0.0024, 0.0, d) * 2.2;
                    float halo = exp(-d * 95.0) * 0.65 + exp(-d * 28.0) * 0.12;
                    col += fcol[i] * (core + halo) * fbr[i];

                    if (uv.y < horizon_y) {
                        vec2 rp = vec2(fpos[i].x + wN.x * 0.03, horizon_y - (fpos[i].y - horizon_y) * 0.85 + wN.y * 0.02);
                        if (rp.y < horizon_y) {
                            float rd = length((uv - rp) * vec2(aspect, 1.0));
                            col += fcol[i] * (exp(-rd * 80.0) * 0.42 + exp(-rd * 22.0) * 0.10) * fbr[i];
                        }
                    }
                }
            }
        }

        // 4. Falling Autumn Leaves
        vec4 leaves = compute_leaves(uv, u_time, aspect);
        if (leaves.a > 0.01) {
            col = mix(col, leaves.rgb, leaves.a);
        }

        // 5. Precipitation (Rain & Snow)
        col += compute_rain(uv, u_time, aspect, torch_pos, torch_col);
        col += compute_snow(uv, u_time, aspect);

        // 6. Normal-Mapped, Wind-Animated Left & Right Foreground Shores & Trees
        vec4 fg_l = sample_and_shade_fg(u_fg_left_albedo, u_fg_left_data, left_uv, uv, aspect,
                                        torch_pos, torch_col, torch_power, hard_weather, 1.0);
        if (fg_l.a > 0.01) {
            col = mix(col, fg_l.rgb, fg_l.a);
        }

        vec4 fg_r = sample_and_shade_fg(u_fg_right_albedo, u_fg_right_data, right_uv, uv, aspect,
                                        torch_pos, torch_col, torch_power, hard_weather, 0.0);
        if (fg_r.a > 0.01) {
            col = mix(col, fg_r.rgb, fg_r.a);
        }

        // 7. Live Procedural GPU Torch Flame, Atmospheric Glow & Rising Embers
        col += compute_torch_flame(uv, torch_pos, u_time, aspect, hard_weather, mid_pulse);

        fragColor = vec4(col * u_hdr_scale, 1.0);
    }`;

    // ========================================================================
    // PASS 3A: SOFT-KNEE HDR BLOOM BRIGHT-PASS EXTRACT
    // ========================================================================
    const BLOOM_EXTRACT_FS = `#version 300 es
    precision highp float;
    in vec2 v_uv;
    out vec4 fragColor;
    uniform sampler2D u_tex;
    uniform float u_hdr_scale;
    uniform float u_threshold;

    void main() {
        vec3 col = texture(u_tex, v_uv).rgb / u_hdr_scale;
        float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float knee = 0.35;
        float soft = clamp((lum - u_threshold + knee) / (2.0 * knee), 0.0, 1.0);
        soft = soft * soft * knee;
        float contrib = max(soft, lum - u_threshold) / max(lum, 0.0001);
        fragColor = vec4(col * max(0.0, contrib) * u_hdr_scale, 1.0);
    }`;

    // ========================================================================
    // PASS 3B: SEPARABLE 9-TAP GAUSSIAN BLUR
    // ========================================================================
    const BLUR_FS = `#version 300 es
    precision highp float;
    in vec2 v_uv;
    out vec4 fragColor;
    uniform sampler2D u_tex;
    uniform vec2 u_dir; // (1/w, 0) or (0, 1/h)

    void main() {
        vec3 sum = texture(u_tex, v_uv).rgb * 0.227027;
        sum += texture(u_tex, v_uv + u_dir * 1.384615).rgb * 0.316216;
        sum += texture(u_tex, v_uv - u_dir * 1.384615).rgb * 0.316216;
        sum += texture(u_tex, v_uv + u_dir * 3.230769).rgb * 0.070270;
        sum += texture(u_tex, v_uv - u_dir * 3.230769).rgb * 0.070270;
        fragColor = vec4(sum, 1.0);
    }`;

    // ========================================================================
    // PASS 4: ACES FILMIC TONE MAPPING, BLOOM COMPOSITE, VIGNETTE & DITHER
    // ========================================================================
    const FINAL_FS = `#version 300 es
    precision highp float;
    in vec2 v_uv;
    out vec4 fragColor;
    uniform sampler2D u_main_tex;
    uniform sampler2D u_bloom_a;
    uniform sampler2D u_bloom_b;
    uniform sampler2D u_cloud_tex;
    uniform float u_hdr_scale;
    uniform float u_bloom_strength;

    vec3 aces_tonemap(vec3 x) {
        const float a = 2.51;
        const float b = 0.03;
        const float c = 2.43;
        const float d = 0.59;
        const float e = 0.14;
        return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    void main() {
        vec3 main_c = texture(u_main_tex, v_uv).rgb / u_hdr_scale;
        vec3 b_a = texture(u_bloom_a, v_uv).rgb / u_hdr_scale;
        vec3 b_b = texture(u_bloom_b, v_uv).rgb / u_hdr_scale;
        vec3 hdr = main_c + (b_a * 0.55 + b_b * 0.45) * u_bloom_strength;

        // Calibrated cinematic nocturnal exposure
        vec3 mapped = aces_tonemap(hdr * 1.18);
        // Gentle sRGB-friendly lift preserving velvety deep night blacks
        mapped = pow(max(vec3(0.0), mapped), vec3(1.0 / 1.08));

        // Subtle cinematic vignette framing the lakeside vista
        vec2 vd = v_uv - 0.5;
        float vig = 1.0 - dot(vd, vd) * 0.38;
        mapped *= clamp(vig, 0.72, 1.0);

        // Micro-dither eliminates 8-bit sky gradient banding
        float dither = (texture(u_cloud_tex, v_uv * 6.5).a - 0.5) * (1.2 / 255.0);
        fragColor = vec4(clamp(mapped + dither, 0.0, 1.0), 1.0);
    }`;

    window.NightSkyShaders = {
        FULLSCREEN_VS,
        SKY_MOUNTAIN_FS,
        COMPOSITE_FS,
        BLOOM_EXTRACT_FS,
        BLUR_FS,
        FINAL_FS
    };
})();
