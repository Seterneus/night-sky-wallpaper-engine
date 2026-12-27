/* ============================================================================
 * Night Sky — Multi-Pass WebGL 2.0 Shader Suite (v2.1)
 * Fixes & Upgrades from User Review:
 *   - Full parallax overscan margins on foreground + periodic REPEAT mountains
 *   - Removed circular 22° moon halo ring & circular cloud moon_window cutout
 *   - Raised clouds higher (y = 0.68..0.96), removed oily swirl warp
 *   - Distant low-profile clean alpine mountain silhouettes (no worm squiggles)
 *   - Silky analytical perspective water micro-ripples (no Worley camo patches)
 *   - Natural winter snow (warm orange torch stays warm; snow on bough tops only)
 *   - Photorealistic Christmas Tree on right shore with GLSL animated glowing
 *     lanterns, twinkling multi-color lights, golden star topper & lake reflection
 *   - Distant Flying Santa Sleigh & 4 animated galloping reindeer with stardust trail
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
    // PASS 1: SKY, AURORA, HIGH SOFT CLOUDS, DISTANT MOUNTAINS, OWL & SANTA
    // ========================================================================
    const SKY_MOUNTAIN_FS = `#version 300 es
    precision highp float;
    precision highp int;

    in vec2 v_uv;
    out vec4 fragColor;

    uniform vec2  u_resolution;
    uniform float u_time;
    uniform float u_hdr_scale;
    uniform int   u_quality;

    uniform float u_rain_light;
    uniform float u_rain_heavy;
    uniform float u_snow_amt;
    uniform float u_wind_amt;
    uniform float u_fog_amt;

    uniform float u_aurora_amt;
    uniform int   u_aurora_color_mode;
    uniform float u_moon_phase_angle;

    uniform int   u_audio_mode;
    uniform float u_audio_bass;
    uniform float u_audio_mid;
    uniform float u_audio_high;
    uniform sampler2D u_audio_tex;

    uniform float u_lightning;
    uniform vec2  u_lightning_pos;
    uniform vec4  u_shooting_star;
    uniform float u_shooting_star_progress;
    uniform float u_shooting_star_brightness;
    uniform float u_shooting_star_len;
    uniform vec4  u_owl_data;
    uniform vec2  u_owl_dir;
    uniform float u_owl_wing_phase;

    // Santa sleigh & reindeer (far sky)
    uniform vec4  u_santa_data;   // (x, y, scale_h, alpha)
    uniform vec2  u_santa_dir;    // normalized direction
    uniform float u_santa_phase;  // frame phase 0..4

    uniform vec2  u_parallax;

    uniform sampler2D u_cloud_tex;
    uniform sampler2D u_moon_tex;
    uniform sampler2D u_mountain_tex;
    uniform sampler2D u_santa_tex;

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
            p = r * p * 2.02 + vec2(3.1, 1.7);
            a *= 0.5;
        }
        return v;
    }

    // ------------------------------------------------------------------------
    // Detailed Moon + Smooth Natural Radial Glow (NO circular ring artifact!)
    // ------------------------------------------------------------------------
    vec3 compute_moon_disc(vec2 uv, vec2 moon_pos, float aspect, out float moon_alpha, out float d_moon, out float phase_lit_out) {
        vec2 p = (uv - moon_pos) * vec2(aspect, 1.0);
        d_moon = length(p);
        float R = 0.0320;
        moon_alpha = smoothstep(R + 0.0012, R - 0.0008, d_moon);
        phase_lit_out = 0.0;
        if (moon_alpha <= 0.001) return vec3(0.0);

        vec2 lp = p / R;
        float z = sqrt(max(0.0, 1.0 - dot(lp, lp)));
        vec3 N = normalize(vec3(lp.x, lp.y, z));

        vec4 m_sample = texture(u_moon_tex, lp * 0.49 + 0.5);
        float albedo = m_sample.r;
        float maria = m_sample.b;

        float pa = u_moon_phase_angle;
        vec3 L = normalize(vec3(-sin(pa), 0.14 * sin(pa), cos(pa)));
        float ndl = dot(N, L);
        float phase_lit = smoothstep(-0.04, 0.20, ndl);
        phase_lit_out = phase_lit;
        float earthshine = 0.008 * (1.0 - phase_lit);

        float limb = pow(max(0.0, z), 0.28);
        float lit = phase_lit * (0.70 + 0.30 * limb) + earthshine;

        vec3 col_highland = vec3(0.92, 0.96, 1.04);
        vec3 col_maria    = vec3(0.28, 0.40, 0.62);
        vec3 surface = mix(col_highland, col_maria, smoothstep(0.14, 0.72, maria) * 0.85);
        surface *= mix(0.42, 1.18, albedo);
        return surface * lit * 0.96;
    }

    vec3 compute_moon_glow(float d_moon, float total_precip) {
        // Pure smooth exponential atmospheric scattering — zero circular 22° ring!
        float fullness = clamp(0.42 + 0.58 * cos(u_moon_phase_angle * 0.5), 0.18, 1.0);
        float moon_dim = mix(1.0, 0.72, u_rain_light) * mix(1.0, 0.28, u_rain_heavy) * mix(1.0, 0.85, u_snow_amt);

        float tight = exp(-d_moon * 32.0) * 0.38;
        float soft  = exp(-d_moon * 10.5) * 0.16;
        float wide  = exp(-d_moon * 3.1)  * (0.11 + total_precip * 0.05);

        return (vec3(0.72, 0.86, 1.04) * tight + vec3(0.42, 0.62, 0.90) * soft + vec3(0.14, 0.26, 0.50) * wide) * moon_dim * fullness;
    }

    // ------------------------------------------------------------------------
    // Crisp Pinpoint Starfield (Airy Cores, 4-Point Diamond Glints & Blackbody Palette)
    // ------------------------------------------------------------------------
    vec3 compute_stars(vec2 uv, float t, float aspect, float cloud_trans, float horizon_y, float aurora_lum) {
        if (uv.y < horizon_y + 0.02) return vec3(0.0);
        float vis = cloud_trans * (1.0 - u_rain_light * 0.45) * (1.0 - u_rain_heavy * 0.95) * (1.0 - u_snow_amt * 0.30);
        vis *= smoothstep(horizon_y + 0.02, horizon_y + 0.14, uv.y);
        // Subtle attenuation of stars sitting behind bright aurora curtains (deep space depth!)
        vis *= mix(1.0, 0.42, clamp(aurora_lum * 1.2, 0.0, 0.75));
        if (vis <= 0.01) return vec3(0.0);

        float hi_sparkle = 1.0 + u_audio_high * 0.75 * float(u_audio_mode == 1);
        vec3 star_col = vec3(0.0);

        for (int layer = 0; layer < 4; ++layer) {
            float scale = (layer == 0) ? 128.0 : ((layer == 1) ? 76.0 : ((layer == 2) ? 44.0 : 22.0));
            float thresh = (layer == 0) ? 0.65 : ((layer == 1) ? 0.80 : ((layer == 2) ? 0.925 : 0.982));
            vec2 p = vec2(uv.x * aspect, uv.y) * scale;
            p.x += t * 0.0014 * float(layer + 1);

            vec2 id = floor(p);
            vec2 f  = fract(p) - 0.5;
            float exist = hash12(id + float(layer) * 31.7 + 7.1);
            if (exist > thresh) {
                vec2 rnd = (hash22(id + float(layer) * 19.3) - 0.5) * 0.60;
                // Physical pixel-space distance keeps stars razor-crisp & never snow-like!
                vec2 d_px = (f - rnd) / scale * u_resolution.y;
                float dist_px = length(d_px);

                float phase = hash12(id + 11.4) * 6.2831;
                float spd = 0.75 + hash12(id + 23.8) * 1.85;
                float twinkle = mix(1.0, 0.58 + 0.42 * sin(t * spd + phase) * cos(t * spd * 0.63 - phase * 0.7), 0.80);

                float mag = pow(hash12(id + 47.2), 1.35);
                float base_b = (layer == 0) ? 0.42 : ((layer == 1) ? 0.64 : ((layer == 2) ? 0.88 : 1.18));
                float core_r = (layer == 0) ? 0.85 : ((layer == 1) ? 1.00 : ((layer == 2) ? 1.18 : 1.35));
                float core = smoothstep(core_r, 0.0, dist_px);
                float corona = exp(-dist_px * ((layer >= 2) ? 0.95 : 1.65)) * ((layer == 3) ? 0.28 : ((layer == 2) ? 0.16 : 0.05));

                float spikes = 0.0;
                if (layer >= 2) {
                    float sp_len = (layer == 3) ? 0.34 : 0.55;
                    spikes = (exp(-abs(d_px.y) * 1.65) * exp(-abs(d_px.x) * sp_len)
                            + exp(-abs(d_px.x) * 1.65) * exp(-abs(d_px.y) * sp_len))
                            * ((layer == 3) ? 0.62 : 0.34);
                }

                // Planck Blackbody stellar temperature palette (O/B -> A/F -> G -> K -> M)
                float tint = hash12(id + 63.9);
                vec3 c = tint < 0.24 ? vec3(0.64, 0.82, 1.10)  // Ice-Blue
                       : tint < 0.50 ? vec3(0.88, 0.94, 1.05)  // Silver-White
                       : tint < 0.72 ? vec3(1.05, 0.93, 0.73)  // Champagne-Gold
                       : tint < 0.90 ? vec3(1.08, 0.80, 0.55)  // Peach-Amber
                       :               vec3(1.06, 0.67, 0.50); // Rose-Ember

                star_col += c * (core + corona + spikes) * base_b * (0.48 + 0.74 * mag) * twinkle;
            }
        }

        // Subtle Hero Bright Star (crisp 4-point diffraction spikes)
        vec2 hero_pos = vec2(0.372, 0.815) + u_parallax * vec2(0.003, 0.0015);
        vec2 hp = (uv - hero_pos) * vec2(aspect, 1.0);
        float hd = length(hp);
        if (hd < 0.05) {
            float hero_twinkle = 0.88 + 0.12 * sin(t * 1.4 + 0.7);
            float hcore = exp(-hd * 680.0) * 1.9 + exp(-hd * 170.0) * 0.32;
            float spike_h = exp(-abs(hp.y) * 1150.0) * exp(-abs(hp.x) * 105.0);
            float spike_v = exp(-abs(hp.x) * 1150.0) * exp(-abs(hp.y) * 105.0);
            star_col += vec3(0.80, 0.92, 1.08) * (hcore + (spike_h + spike_v) * 0.78) * hero_twinkle * hi_sparkle;
        }
        return star_col * vis * hi_sparkle;
    }

    // ------------------------------------------------------------------------
    // Aurora Borealis Curtains (Gracefully floating above distant mountains)
    // ------------------------------------------------------------------------
    vec3 compute_aurora_band(
        vec2 uv, float t, float aspect,
        float base_y, float band_h, float x_freq, float fold_amp, float speed, float offset_x,
        vec3 col_low, vec3 col_mid, vec3 col_high
    ) {
        float u = uv.x + offset_x;
        float drift = t * speed * 0.015;
        float wave = sin(u * x_freq * 6.2831 + drift * 2.2) * fold_amp
                   + cos(u * x_freq * 11.4 - drift * 1.5) * (fold_amp * 0.42)
                   + (texture(u_cloud_tex, vec2(u * 0.42 + drift * 0.12, 0.25 + drift * 0.05)).b - 0.5) * 0.085;

        float ribbon_base = base_y + wave;
        float h = uv.y - ribbon_base;
        if (h < -0.04 || h > band_h) return vec3(0.0);

        float hn = clamp((h + 0.04) / (band_h + 0.04), 0.0, 1.0);
        float curl = sin(u * 10.5 + hn * 1.1 + drift * 2.8) * 0.018;
        float rx = (uv.x + curl + offset_x * 0.5) * aspect;
        float r1 = texture(u_cloud_tex, vec2(rx * 1.50 + drift * 0.22, hn * 0.10 - t * 0.012)).b;
        float r2 = texture(u_cloud_tex, vec2(rx * 3.60 - drift * 0.16, hn * 0.06 + t * 0.008)).b;
        float r3 = vnoise(vec2(rx * 40.0 + sin(uv.y * 4.5 + t * 0.12) * 0.50, hn * 1.1 - t * 0.07));
        float r4 = vnoise(vec2(rx * 82.0 - t * 0.04, hn * 0.8 + t * 0.03));

        float raw_p = r1 * 0.40 + r2 * 0.30 + r3 * 0.38;
        float pillars = (0.14 + 0.86 * pow(smoothstep(0.20, 0.86, raw_p), 1.55)) * 1.90;
        float fine_streaks = mix(0.62, 1.38, r4);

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

        float top_fade = smoothstep(0.95, 0.52, hn);
        float v_env = smoothstep(0.0, 0.10, hn) * exp(-pow(hn * (1.92 / spec_height_boost), 1.22)) * top_fade;
        float upper_rays = smoothstep(0.20, 0.48, hn) * exp(-pow((hn - 0.42) * 2.3, 2.0)) * top_fade * pow(smoothstep(0.28, 0.86, r3), 1.65) * 0.48;

        float h_left = smoothstep(0.0, 0.14, uv.x) * smoothstep(0.68, 0.42, uv.x);
        float h_right_low = smoothstep(0.68, 0.82, uv.x) * smoothstep(1.0, 0.88, uv.x) * smoothstep(0.62, 0.40, uv.y) * 0.58;
        float h_mask = clamp(0.18 + h_left * 0.82 + h_right_low, 0.0, 1.0);
        float intensity = (v_env * pillars * fine_streaks + upper_rays * fine_streaks) * h_mask * spec_mult;

        vec3 col = mix(col_low, col_mid, smoothstep(0.10, 0.42, hn));
        col = mix(col, col_high, smoothstep(0.38, 0.84, hn));
        return col * intensity;
    }

    vec3 compute_aurora(vec2 uv, float t, float aspect, float horizon_y) {
        if (u_aurora_amt <= 0.002 || uv.y < horizon_y - 0.02) return vec3(0.0);
        float weather_dim = (1.0 - u_rain_light * 0.42) * (1.0 - u_rain_heavy * 0.85) * (1.0 - u_snow_amt * 0.22);
        float amt = u_aurora_amt * weather_dim;
        if (amt <= 0.002) return vec3(0.0);

        vec3 low1, mid1, high1, low2, mid2, high2, amb;
        if (u_aurora_color_mode == 1) {
            low1 = vec3(0.68, 0.16, 1.00); mid1 = vec3(0.48, 0.14, 0.92); high1 = vec3(0.88, 0.28, 0.72);
            low2 = vec3(0.55, 0.12, 0.95); mid2 = vec3(0.80, 0.22, 0.86); high2 = vec3(0.38, 0.18, 0.78);
            amb  = vec3(0.30, 0.08, 0.48);
        } else if (u_aurora_color_mode == 2) {
            low1 = vec3(0.08, 0.92, 0.98); mid1 = vec3(0.08, 0.62, 0.92); high1 = vec3(0.48, 0.56, 1.00);
            low2 = vec3(0.08, 0.78, 0.96); mid2 = vec3(0.14, 0.88, 0.80); high2 = vec3(0.36, 0.48, 0.95);
            amb  = vec3(0.04, 0.34, 0.52);
        } else {
            low1 = vec3(0.06, 0.96, 0.44); mid1 = vec3(0.08, 0.72, 0.68); high1 = vec3(0.32, 0.18, 0.76);
            low2 = vec3(0.05, 0.88, 0.48); mid2 = vec3(0.10, 0.62, 0.76); high2 = vec3(0.28, 0.15, 0.68);
            amb  = vec3(0.04, 0.36, 0.28);
        }

        vec3 c1 = compute_aurora_band(uv, t, aspect, 0.385, 0.50, 0.72, 0.052, 0.95, 0.05, low1, mid1, high1);
        vec3 c2 = compute_aurora_band(uv, t, aspect, 0.445, 0.48, 0.55, 0.062, 0.68, 0.41, low2, mid2, high2);
        vec3 c3 = compute_aurora_band(uv, t, aspect, 0.360, 0.34, 0.95, 0.034, 0.52, 0.73, low1 * 0.85, mid1 * 0.78, high1 * 0.62);

        float glow_v = exp(-pow((uv.y - 0.46) * 4.5, 2.0)) * (0.60 + 0.40 * sin(uv.x * 3.14159));
        float glow_h = exp(-pow((uv.x - 0.34) * 2.4, 2.0)) * 0.60 + 0.35;
        vec3 ambient = amb * glow_v * glow_h * 0.20;

        return (c1 * 0.78 + c2 * 0.44 + c3 * 0.38 + ambient) * amt;
    }

    // ------------------------------------------------------------------------
    // Higher, Softer, Continuously Drifting Nocturnal Clouds
    // ------------------------------------------------------------------------
    float pdist(float a, float b) {
        float d = abs(fract(a) - b);
        return min(d, 1.0 - d);
    }

    float sample_cloud_field(vec2 uv, float t, float aspect, float layer_idx) {
        // High upper-sky cloud belt (y = 0.68..0.96) in clear weather; smoothly descends to horizon in storm!
        float base_low  = mix(0.67, 0.28, u_rain_heavy);
        float base_high = mix(0.95, 1.02, u_rain_heavy);
        float band = smoothstep(base_low, base_low + mix(0.13, 0.18, u_rain_heavy), uv.y) * smoothstep(base_high + 0.05, base_high - 0.06, uv.y);

        // Horizontally periodic drifting cloud banks (visibly glide across the night sky!)
        float bank_spd = (0.0052 + u_wind_amt * 0.0075 + u_rain_heavy * 0.0080) * (layer_idx == 0.0 ? 1.0 : 1.65);
        float wx = fract(uv.x * 0.78 + t * bank_spd + layer_idx * 0.37);
        float b1 = exp(-pow(pdist(wx, 0.16) * 5.2, 2.0) - pow((uv.y - 0.81) * 8.0, 2.0)) * 0.92;
        float b2 = exp(-pow(pdist(wx, 0.50) * 6.0, 2.0) - pow((uv.y - 0.78) * 9.2, 2.0)) * 0.78;
        float b3 = exp(-pow(pdist(wx, 0.83) * 5.0, 2.0) - pow((uv.y - 0.83) * 7.6, 2.0)) * 0.90;
        float cluster = max(max(b1, b2), b3);

        float overcast_amt = clamp(u_rain_heavy * 0.94 + u_rain_light * 0.35 + u_snow_amt * 0.42, 0.0, 1.0);
        float region = mix(cluster, max(cluster, band * 0.90), overcast_amt);
        if (region <= 0.02) return 0.0;

        // Matched + evolving internal wisp drift so clouds both travel AND billow gently
        vec2 c_uv = vec2(uv.x * aspect * (layer_idx == 0.0 ? 0.42 : 0.78) + t * bank_spd * 1.35 + layer_idx * 0.41,
                         (uv.y - 0.65) * (layer_idx == 0.0 ? 1.85 : 2.65));

        float macro = texture(u_cloud_tex, c_uv).r;
        float wisp  = texture(u_cloud_tex, c_uv * 2.15 + vec2(t * bank_spd * 0.45, t * 0.0016 + 0.19)).g;
        float detail_mix = mix(0.32, 0.22, u_snow_amt);
        float shape = mix(macro, wisp, detail_mix);

        float density = shape * region;
        float thresh = mix(0.32, 0.20, u_rain_light);
        thresh = mix(thresh, 0.10, u_rain_heavy);
        thresh = mix(thresh, 0.24, u_snow_amt);

        float soft_edge = mix(0.38, 0.52, u_snow_amt);
        float d = smoothstep(thresh, thresh + soft_edge, density);
        return clamp(d * (layer_idx == 0.0 ? 0.84 : 0.56), 0.0, 1.0);
    }

    vec4 compute_clouds(vec2 uv, float t, float aspect, vec2 moon_pos, float aurora_amt, vec3 aurora_tint) {
        float min_y = mix(0.46, 0.25, u_rain_heavy);
        if (uv.y < min_y || uv.y > 0.995) return vec4(0.0);

        float d0 = sample_cloud_field(uv, t, aspect, 0.0);
        float d1 = sample_cloud_field(uv, t, aspect, 1.0) * 0.55;
        float density = clamp(d0 + d1 * (1.0 - d0 * 0.72), 0.0, 1.0);
        if (density <= 0.005) return vec4(0.0);

        // Soft directional light marching toward the moon
        vec2 to_moon = moon_pos - uv;
        float moon_dist = length(to_moon * vec2(aspect, 1.0));
        vec2 step_dir = normalize(to_moon + vec2(0.0001)) * 0.018;

        int steps = (u_quality == 2) ? 4 : ((u_quality == 1) ? 3 : 2);
        float occ = 0.0;
        for (int s = 1; s <= 4; ++s) {
            if (s > steps) break;
            occ += sample_cloud_field(uv + step_dir * float(s), t, aspect, 0.0) * (0.38 / float(s) * 2.0);
        }
        float self_shadow = exp(-occ * 2.1);
        float moon_power = mix(1.0, 0.68, u_rain_light) * mix(1.0, 0.24, u_rain_heavy) * mix(1.0, 0.82, u_snow_amt);
        float mid_warm = 1.0 + u_audio_mid * 0.22 * float(u_audio_mode == 1);

        // Restrained natural moonlight forward scatter (never creates a bright donut around the moon!)
        float forward_scatter = exp(-moon_dist * 4.5) * (0.55 + 0.45 * (1.0 - density)) * mix(1.0, 0.55, u_snow_amt);

        vec3 col_dark = mix(vec3(0.022, 0.036, 0.062), vec3(0.016, 0.028, 0.048), u_rain_light);
        col_dark = mix(col_dark, vec3(0.009, 0.016, 0.030), u_rain_heavy);
        col_dark = mix(col_dark, vec3(0.032, 0.048, 0.076), u_snow_amt);

        vec3 col_lit = vec3(0.24, 0.34, 0.50) * moon_power * mid_warm;
        vec3 col_rim = vec3(0.56, 0.72, 0.96) * moon_power * mid_warm;

        vec3 cloud_col = mix(col_dark, col_lit, clamp(self_shadow * 0.72 + 0.14, 0.0, 1.0));
        cloud_col += col_rim * forward_scatter * self_shadow * 0.42;

        // Subtle aurora underglow on high cloud bottoms
        float under_aurora = smoothstep(0.84, 0.68, uv.y) * (1.0 - self_shadow * 0.55) * aurora_amt * 0.18;
        cloud_col += aurora_tint * under_aurora;

        if (u_lightning > 0.002) {
            float d_l = length((uv - u_lightning_pos) * vec2(aspect, 1.0));
            float l_glow = (exp(-d_l * 5.5) * 0.72 + exp(-d_l * 13.0) * 1.15) * u_lightning;
            cloud_col += vec3(0.58, 0.74, 1.02) * l_glow * (0.35 + 0.65 * (1.0 - self_shadow * 0.4));
        }

        // Softer translucent alpha (clearly drifting yet calm & misty during snow!)
        float alpha = smoothstep(0.03, 0.86, density) * mix(mix(0.82, 0.92, u_rain_heavy), 0.72, u_snow_amt);
        return vec4(cloud_col, alpha);
    }

    // ------------------------------------------------------------------------
    // Shooting Star
    // ------------------------------------------------------------------------
    vec3 compute_shooting_star(vec2 uv, float aspect, float cloud_trans) {
        if (u_shooting_star_brightness <= 0.001 || u_shooting_star_progress <= 0.0) return vec3(0.0);
        float vis = cloud_trans * (1.0 - u_rain_heavy * 0.92) * (1.0 - u_rain_light * 0.35);
        if (vis <= 0.01) return vec3(0.0);

        vec2 head = u_shooting_star.xy + u_shooting_star.zw * u_shooting_star_progress;
        vec2 dir_n = normalize(u_shooting_star.zw + vec2(0.0001));
        vec2 tail = head - dir_n * (u_shooting_star_len * smoothstep(0.0, 0.12, u_shooting_star_progress));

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
        return (vec3(1.0) * (core + flare) + vec3(0.68, 0.88, 1.0) * trail) * u_shooting_star_brightness * vis;
    }

    // ------------------------------------------------------------------------
    // Distant, Clean Atmospheric Alpine Mountains (No squiggles, no edge clamp!)
    // ------------------------------------------------------------------------
    vec3 shade_mountain_layer(
        vec2 uv, float u_sample, float h_top, float slope_x, float ridge_prom,
        int layer, vec2 moon_pos, float horizon_y, vec3 aurora_tint
    ) {
        float depth_from_top = max(0.0, h_top - uv.y);
        // Soft subtle distant mountain shading (no vertical split line down peak apex!)
        float nx_var = (fbm3(vec2(u_sample * 12.0, (uv.y - horizon_y) * 22.0) + float(layer) * 3.7) - 0.5) * 0.32;
        float nx = clamp(-slope_x * 0.45 * exp(-depth_from_top * 18.0) + nx_var, -0.72, 0.72);
        float ny = clamp(0.62 + ridge_prom * 0.15, 0.35, 0.90);
        vec3 N = normalize(vec3(nx, ny, sqrt(max(0.18, 1.0 - nx * nx * 0.45 - ny * ny * 0.25))));
        vec3 L_moon = normalize(vec3(moon_pos.x - u_sample, (moon_pos.y - uv.y) * 1.1 + 0.15, 0.45));
        float ndl = max(0.0, dot(N, L_moon));

        vec3 base_col, haze_col;
        float haze_amt, snow_bias;
        if (layer == 0) {
            base_col = vec3(0.040, 0.072, 0.130);
            haze_col = vec3(0.088, 0.148, 0.242);
            haze_amt = mix(0.66, 0.90, u_fog_amt);
            snow_bias = 0.22;
        } else if (layer == 1) {
            base_col = vec3(0.025, 0.048, 0.090);
            haze_col = vec3(0.068, 0.120, 0.205);
            haze_amt = mix(0.42, 0.82, u_fog_amt);
            snow_bias = 0.34;
        } else if (layer == 2) {
            base_col = vec3(0.014, 0.022, 0.036);
            haze_col = vec3(0.036, 0.060, 0.102);
            haze_amt = mix(0.14, 0.68, u_fog_amt);
            snow_bias = 0.08;
        } else {
            base_col = vec3(0.009, 0.015, 0.025);
            haze_col = vec3(0.026, 0.046, 0.080);
            haze_amt = mix(0.10, 0.60, u_fog_amt);
            snow_bias = 0.02;
        }

        // Smooth winter snow blanket on distant mountains (richer bright caps in snowfall!)
        float top_fade = smoothstep(mix(0.038, 0.068, u_snow_amt), 0.003, depth_from_top);
        float snow_max = (layer <= 1) ? 0.72 : (layer == 2 ? 0.42 : 0.18);
        float snow_cover = top_fade * smoothstep(mix(0.28, 0.12, u_snow_amt), 0.78, ndl) * clamp(snow_bias + u_snow_amt * 0.48, 0.0, snow_max);
        vec3 albedo = mix(base_col, vec3(0.32, 0.44, 0.62), snow_cover);

        float moon_dim = mix(1.0, 0.68, u_rain_light) * mix(1.0, 0.28, u_rain_heavy);
        vec3 moon_light = vec3(0.55, 0.72, 0.96) * ndl * moon_dim * (0.42 + snow_cover * 0.72);
        vec3 aurora_b = aurora_tint * u_aurora_amt * exp(-depth_from_top * 42.0) * (layer <= 1 ? 0.09 : 0.02) * (1.0 - u_rain_heavy * 0.8);

        vec3 col = albedo * (0.78 + 0.36 * moon_dim) + albedo * moon_light + aurora_b;

        // Soft valley atmospheric haze separating distant mountain layers cleanly
        float valley = exp(-max(0.0, uv.y - horizon_y) * (layer == 0 ? 18.0 : (layer == 1 ? 26.0 : 42.0)));
        haze_col *= mix(1.0, 0.72, u_rain_light) * mix(1.0, 0.38, u_rain_heavy);
        col = mix(col, haze_col, clamp(haze_amt * (0.55 + 0.45 * valley) + valley * (layer <= 1 ? 0.30 : 0.10), 0.0, 0.94));

        if (u_lightning > 0.002) {
            float d_lx = abs(u_sample - u_lightning_pos.x);
            col += vec3(0.24, 0.34, 0.52) * u_lightning * exp(-d_lx * 2.8) * (0.35 + 0.65 * snow_cover);
        }
        return col;
    }

    // ------------------------------------------------------------------------
    // Distant Flying Owl Silhouette
    // ------------------------------------------------------------------------
    float smin_owl(float a, float b, float k) {
        float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
        return mix(b, a, h) - k * h * (1.0 - h);
    }

    float dist_seg_owl(vec2 p, vec2 a, vec2 b, float r0, float r1) {
        vec2 pa = p - a, ba = b - a;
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
        float tail_x = lp.x + 0.26;
        float d_tail = max(abs(lp.y + 0.03 + tail_x * 0.18) - (0.05 + max(0.0, -tail_x) * 0.16), abs(tail_x + 0.22) - 0.22);
        float d_bird = min(d_torso, d_tail);

        float theta = u_owl_wing_phase * 0.90 + 0.20;
        vec2 root = vec2(-0.02, 0.06);
        vec2 wrist = vec2(root.x - 0.36 * cos(theta), root.y + 0.50 * sin(theta));
        vec2 tip = vec2(wrist.x - 0.45 * cos(theta * 0.70 - 0.20), wrist.y + 0.58 * sin(theta * 0.70 + 0.20));
        float d_wing = smin_owl(dist_seg_owl(lp, root, wrist, 0.16, 0.12), dist_seg_owl(lp, wrist, tip, 0.12, 0.03), 0.06);
        float shape = smoothstep(0.04, -0.04, min(d_bird, d_wing));
        return vec4(vec3(0.012, 0.020, 0.034), shape * alpha * 0.65);
    }

    // ------------------------------------------------------------------------
    // Distant Flying Santa Sleigh & 4 Animated Reindeer + Stardust Trail!
    // ------------------------------------------------------------------------
    vec4 compute_santa_sleigh(vec2 uv, float aspect, float t) {
        float alpha = u_santa_data.w;
        if (alpha <= 0.001) return vec4(0.0);

        vec2 s_pos = u_santa_data.xy;
        float sh = max(0.01, u_santa_data.z); // sprite height in UV
        float sw = (sh * 2.0) / aspect;       // 2:1 frame aspect (256×128)
        float facing = u_santa_dir.x < 0.0 ? -1.0 : 1.0;

        vec2 out_c = vec2(0.0);
        vec3 rgb = vec3(0.0);
        float a = 0.0;

        // 1. Delicate trailing curved golden stardust behind the sleigh
        vec2 tail_dir = vec2(-facing, -0.06);
        vec2 tp = (uv - (s_pos + vec2(-facing * sw * 0.36, -sh * 0.06))) * vec2(aspect, 1.0);
        float proj = dot(tp, normalize(tail_dir));
        if (proj > 0.0 && proj < 0.22) {
            float wave = sin(proj * 38.0 - t * 4.5) * 0.0055 * (1.0 - proj / 0.22);
            float perp = abs(dot(tp, vec2(-tail_dir.y, tail_dir.x)) - wave);
            float trail_fade = (1.0 - proj / 0.22) * (1.0 - proj / 0.22);
            float dust = exp(-perp * 420.0) * trail_fade * 0.48;
            // Sparkling tiny gold dust specks
            float sp_id = floor(proj * 180.0);
            float sp = step(0.62, hash12(vec2(sp_id, 7.3))) * exp(-perp * 260.0) * trail_fade * (0.5 + 0.5 * sin(t * 9.0 + sp_id * 2.1));
            rgb += vec3(1.0, 0.84, 0.44) * (dust + sp * 1.45) * alpha;
            a = max(a, clamp((dust + sp) * 0.85 * alpha, 0.0, 1.0));
        }

        // 2. Sample 4-frame animated Santa + 4 reindeer silhouette atlas
        vec2 local = vec2((uv.x - s_pos.x) / sw * facing + 0.5, (uv.y - s_pos.y) / sh + 0.5);
        if (local.x >= 0.0 && local.x <= 1.0 && local.y >= 0.0 && local.y <= 1.0) {
            float frame = floor(mod(u_santa_phase, 4.0));
            vec2 atlas_uv = vec2((frame + local.x) / 4.0, local.y);
            vec4 tex = texture(u_santa_tex, atlas_uv);
            if (tex.a > 0.05) {
                // Crisp dark blue-slate silhouette with subtle silver-moonlight kiss so it's legible against dark sky!
                vec3 sil_col = vec3(0.032, 0.044, 0.068) + vec3(0.09, 0.12, 0.18) * smoothstep(0.3, 0.9, local.y);
                rgb = mix(rgb, sil_col, tex.a * alpha * 0.92);
                a = max(a, tex.a * alpha * 0.92);
            }

            // Tiny warm red Rudolph nose glow at lead reindeer (frame UV ≈ 0.94, 0.62)
            float d_rud = length((local - vec2(0.942, 0.618)) * vec2(2.0, 1.0));
            float rud_glow = exp(-d_rud * 22.0) * 1.35 + exp(-d_rud * 62.0) * 1.8;
            rgb += vec3(1.0, 0.16, 0.12) * rud_glow * alpha;
            a = max(a, clamp(rud_glow * 0.6 * alpha, 0.0, 1.0));

            // Tiny warm golden lantern pinpoint on front of Santa's sleigh (frame UV ≈ 0.30, 0.45)
            float d_lan = length((local - vec2(0.305, 0.445)) * vec2(2.0, 1.0));
            float lan_glow = exp(-d_lan * 26.0) * 1.05 + exp(-d_lan * 70.0) * 1.5;
            rgb += vec3(1.0, 0.78, 0.32) * lan_glow * alpha;
            a = max(a, clamp(lan_glow * 0.55 * alpha, 0.0, 1.0));
        }

        return vec4(rgb, a);
    }

    // ------------------------------------------------------------------------
    // MAIN PASS 1
    // ------------------------------------------------------------------------
    void main() {
        vec2 uv = v_uv;
        float aspect = u_resolution.x / u_resolution.y;
        float vert_factor = smoothstep(1.30, 0.55, aspect);
        float horizon_y = mix(0.258, 0.285, vert_factor);
        float total_precip = max(max(u_rain_light, u_rain_heavy), u_snow_amt);

        vec2 sky_uv = uv + u_parallax * vec2(0.004, 0.002);
        vec2 moon_pos = vec2(mix(0.680, 0.580, vert_factor), mix(0.790, 0.810, vert_factor)) + u_parallax * vec2(0.003, 0.0015);

        // 1. Deep Serene Atmospheric Night Sky Gradient
        vec3 zenith = mix(vec3(0.008, 0.017, 0.044), vec3(0.006, 0.013, 0.034), u_rain_light);
        zenith = mix(zenith, vec3(0.004, 0.009, 0.022), u_rain_heavy);
        zenith = mix(zenith, vec3(0.014, 0.026, 0.058), u_snow_amt);

        vec3 mid_sky = mix(vec3(0.022, 0.046, 0.098), vec3(0.016, 0.034, 0.074), u_rain_light);
        mid_sky = mix(mid_sky, vec3(0.009, 0.019, 0.042), u_rain_heavy);
        mid_sky = mix(mid_sky, vec3(0.032, 0.058, 0.114), u_snow_amt);

        vec3 horiz_sky = mix(vec3(0.068, 0.122, 0.214), vec3(0.048, 0.088, 0.155), u_rain_light);
        horiz_sky = mix(horiz_sky, vec3(0.024, 0.042, 0.080), u_rain_heavy);
        horiz_sky = mix(horiz_sky, vec3(0.082, 0.132, 0.218), u_snow_amt);

        float grad = clamp((uv.y - horizon_y) / (1.0 - horizon_y), 0.0, 1.0);
        vec3 col = mix(horiz_sky, mid_sky, smoothstep(0.0, 0.44, grad));
        col = mix(col, zenith, smoothstep(0.34, 1.0, grad));

        if (u_lightning > 0.002) {
            float d_sl = length((uv - u_lightning_pos) * vec2(aspect, 1.0));
            col += vec3(0.16, 0.24, 0.42) * exp(-d_sl * 3.0) * u_lightning;
        }

        vec3 aurora_tint = (u_aurora_color_mode == 1) ? vec3(0.62, 0.20, 0.92)
                         : (u_aurora_color_mode == 2) ? vec3(0.10, 0.80, 0.95)
                         : vec3(0.10, 0.92, 0.54);

        vec4 clouds = compute_clouds(sky_uv + u_parallax * vec2(0.005, 0.002), u_time, aspect, moon_pos, u_aurora_amt, aurora_tint);
        float cloud_trans = 1.0 - clouds.a;

        // Compute aurora before stars so bright aurora curtains subtly veil distant faint stars
        vec3 aurora_col = compute_aurora(sky_uv, u_time, aspect, horizon_y);
        float aurora_lum = dot(aurora_col, vec3(0.3, 0.5, 0.2));

        // Stars, Meteor & Aurora (behind high clouds)
        col += compute_stars(sky_uv, u_time, aspect, cloud_trans, horizon_y, aurora_lum);
        col += compute_shooting_star(sky_uv, aspect, cloud_trans);
        col += aurora_col * mix(0.30, 1.0, cloud_trans);

        // Clean Moon + Smooth Radial Glow (ZERO circular ring!)
        float moon_alpha = 0.0, d_moon = 1.0, phase_lit = 1.0;
        vec3 moon_disc = compute_moon_disc(uv, moon_pos, aspect, moon_alpha, d_moon, phase_lit);
        vec3 moon_glow = compute_moon_glow(d_moon, total_precip);
        col += moon_glow * 0.65;
        float moon_vis = mix(0.28, 1.0, pow(cloud_trans, 0.55)) * (1.0 - u_rain_heavy * 0.72);
        col = mix(col, moon_disc, moon_alpha * phase_lit * moon_vis);

        // High soft clouds composited naturally over stars & aurora
        col = mix(col, clouds.rgb, clouds.a);
        col += moon_glow * 0.30;

        // Distant Flying Santa Sleigh & Reindeer across upper sky
        vec4 santa = compute_santa_sleigh(uv, aspect, u_time);
        if (santa.a > 0.002) {
            col = mix(col, santa.rgb, santa.a * mix(0.55, 1.0, cloud_trans));
        }

        // 4-Layer Periodic Seamless Distant Mountains (gl.REPEAT — 5-tap Gaussian filtered to eliminate 8-bit stair-steps!)
        float m_u0 = fract(uv.x + u_parallax.x * 0.006);
        float m_u1 = fract(uv.x + u_parallax.x * 0.010);
        float m_u2 = fract(uv.x + u_parallax.x * 0.015);
        float m_u3 = fract(uv.x + u_parallax.x * 0.020);

        float tx = 1.0 / 2048.0;
        vec4 h_all = (
            vec4(texture(u_mountain_tex, vec2(m_u0, 0.125)).r, texture(u_mountain_tex, vec2(m_u1, 0.125)).g, texture(u_mountain_tex, vec2(m_u2, 0.125)).b, texture(u_mountain_tex, vec2(m_u3, 0.125)).a) * 0.36 +
            vec4(texture(u_mountain_tex, vec2(fract(m_u0 + tx * 1.5), 0.125)).r, texture(u_mountain_tex, vec2(fract(m_u1 + tx * 1.5), 0.125)).g, texture(u_mountain_tex, vec2(fract(m_u2 + tx * 1.5), 0.125)).b, texture(u_mountain_tex, vec2(fract(m_u3 + tx * 1.5), 0.125)).a) * 0.22 +
            vec4(texture(u_mountain_tex, vec2(fract(m_u0 - tx * 1.5), 0.125)).r, texture(u_mountain_tex, vec2(fract(m_u1 - tx * 1.5), 0.125)).g, texture(u_mountain_tex, vec2(fract(m_u2 - tx * 1.5), 0.125)).b, texture(u_mountain_tex, vec2(fract(m_u3 - tx * 1.5), 0.125)).a) * 0.22 +
            vec4(texture(u_mountain_tex, vec2(fract(m_u0 + tx * 3.5), 0.125)).r, texture(u_mountain_tex, vec2(fract(m_u1 + tx * 3.5), 0.125)).g, texture(u_mountain_tex, vec2(fract(m_u2 + tx * 3.5), 0.125)).b, texture(u_mountain_tex, vec2(fract(m_u3 + tx * 3.5), 0.125)).a) * 0.10 +
            vec4(texture(u_mountain_tex, vec2(fract(m_u0 - tx * 3.5), 0.125)).r, texture(u_mountain_tex, vec2(fract(m_u1 - tx * 3.5), 0.125)).g, texture(u_mountain_tex, vec2(fract(m_u2 - tx * 3.5), 0.125)).b, texture(u_mountain_tex, vec2(fract(m_u3 - tx * 3.5), 0.125)).a) * 0.10
        ) / 5.0;

        vec4 s_all = (vec4(
            texture(u_mountain_tex, vec2(m_u0, 0.375)).r,
            texture(u_mountain_tex, vec2(m_u1, 0.375)).g,
            texture(u_mountain_tex, vec2(m_u2, 0.375)).b,
            texture(u_mountain_tex, vec2(m_u3, 0.375)).a
        ) - 0.5) / 0.12;

        vec4 p_all = vec4(
            texture(u_mountain_tex, vec2(m_u0, 0.625)).r,
            texture(u_mountain_tex, vec2(m_u1, 0.625)).g,
            texture(u_mountain_tex, vec2(m_u2, 0.625)).b,
            texture(u_mountain_tex, vec2(m_u3, 0.625)).a
        );

        // Distance-scaled optical edge softness (atmospheric depth scattering on ridges!)
        float aa0 = 4.2 / u_resolution.y;
        float aa1 = 3.4 / u_resolution.y;
        float aa2 = 2.6 / u_resolution.y;
        float aa3 = 4.5 / u_resolution.y;
        float top0 = horizon_y + h_all.x;
        float top1 = horizon_y + h_all.y;
        float top2 = horizon_y + h_all.z;
        float top3 = horizon_y + h_all.w;

        if (uv.y <= top0 + aa0) {
            col = mix(col, shade_mountain_layer(uv, m_u0, top0, s_all.x, p_all.x, 0, moon_pos, horizon_y, aurora_tint), smoothstep(top0 + aa0, top0 - aa0, uv.y));
        }
        if (uv.y <= top1 + aa1) {
            col = mix(col, shade_mountain_layer(uv, m_u1, top1, s_all.y, p_all.y, 1, moon_pos, horizon_y, aurora_tint), smoothstep(top1 + aa1, top1 - aa1, uv.y));
        }

        // Depth Zone 1: Far distant misty valley snow (behind nearer foothill ranges!)
        if (u_snow_amt > 0.005 && uv.y > horizon_y - 0.01) {
            float b_amp = 0.014 + u_wind_amt * 0.024;
            float b_int = (-cos(u_time * 0.085) / 0.085 * 0.65 - cos(u_time * 0.037 + 1.4) / 0.037 * 0.35) * b_amp;
            vec2 turb_far = texture(u_cloud_tex, uv * 0.90 + vec2(u_time * 0.014, u_time * 0.024)).rg - 0.5;
            float far_snow = 0.0;
            for (int fl = 0; fl < 2; ++fl) {
                float sc = (fl == 0) ? 62.7 : 45.3;
                float b_fall = (fl == 0) ? 0.020 : 0.026;
                float s_off = (fl == 0) ? 1.3 : 2.9;
                float xm = (uv.x * aspect - b_int * 0.55) * sc;
                float ix = floor(xm), fxb = fract(xm);
                for (int dx = -1; dx <= 1; ++dx) {
                    float cx = ix + float(dx);
                    float ht = hash12(vec2(cx, s_off * 13.7));
                    float vt = b_fall * mix(0.66, 1.42, ht);
                    float yc = uv.y * sc + u_time * (vt * sc) + ht * 37.0 + turb_far.y * 0.22;
                    float cy = floor(yc), fy = fract(yc);
                    float ex = hash12(vec2(cx, cy) + s_off * 31.3);
                    if (ex < 0.80) continue;
                    vec2 rnd = hash22(vec2(cx, cy) + s_off * 57.1);
                    float ph = rnd.x * 6.28318;
                    float dd = sin(u_time * (0.28 + ht * 0.45) + ht * 9.2) * 0.42
                             + sin(u_time * (0.8 + rnd.y * 1.6) + ph) * 0.28 + turb_far.x * 0.34;
                    float px = 0.5 + clamp((rnd.x - 0.5) * 0.42 + dd * 0.65, -0.84, 0.84);
                    float py = 0.5 + (rnd.y - 0.5) * 0.48 + sin(u_time * (0.9 + rnd.x * 1.1) + ph * 1.7) * 0.07;
                    vec2 dv = vec2(fxb - float(dx) - px, fy - py);
                    float rot = u_time * (0.7 + rnd.y * 1.8) + ph;
                    float tilt = 0.78 + 0.22 * abs(sin(u_time * (1.0 + rnd.x * 1.4) + ph));
                    vec2 rdv = mat2(cos(rot), -sin(rot), sin(rot), cos(rot)) * dv;
                    rdv.y /= tilt;
                    float ang = atan(rdv.y, rdv.x);
                    float irr = 1.0 + 0.08 * cos(2.0 * ang + ph) + 0.05 * sin(2.0 * ang - rot);
                    float r = ((fl == 0) ? 0.054 : 0.066) * mix(0.50, 1.25, pow(fract(ex * 19.7), 1.4)) * irr;
                    far_snow += pow(smoothstep(r, 0.0, length(rdv)), 1.35) * mix(0.38, 1.0, fract(ex * 7.7)) * (fl == 0 ? 0.25 : 0.32);
                }
            }
            float z_fade = smoothstep(0.98, 0.42, uv.y) * 0.65 + 0.35;
            vec3 f_col = mix(vec3(0.46, 0.60, 0.80), aurora_tint * 0.85, u_aurora_amt * 0.22);
            col += f_col * min(0.42, far_snow) * z_fade * u_snow_amt;
        }

        if (uv.y <= top2 + aa2) {
            col = mix(col, shade_mountain_layer(uv, m_u2, top2, s_all.z, p_all.z, 2, moon_pos, horizon_y, aurora_tint), smoothstep(top2 + aa2, top2 - aa2, uv.y));
        }
        if (uv.y <= top3 + aa3) {
            col = mix(col, shade_mountain_layer(uv, m_u3, top3, s_all.w, p_all.w, 3, moon_pos, horizon_y, aurora_tint), smoothstep(top3 + aa3, top3 - aa3, uv.y));
        }

        // Subtle misty horizon breath
        float horiz_band = exp(-pow((uv.y - horizon_y) * 28.0, 2.0)) * mix(0.10, 0.34, u_fog_amt);
        col += vec3(0.07, 0.13, 0.22) * horiz_band;

        // Flying Owl Silhouette
        vec4 owl = compute_flying_owl(uv, aspect);
        if (owl.a > 0.001) {
            col = mix(col, owl.rgb, owl.a);
        }

        fragColor = vec4(col * u_hdr_scale, 1.0);
    }`;

    // ========================================================================
    // PASS 2: SILKY REAL-LIFE WATER, MIST, FIREFLIES, PRECIP, OVERSCAN SHORES,
    //         PHOTOREALISTIC CHRISTMAS TREE WITH GLOWING LANTERNS & LIGHTS, TORCH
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
    uniform sampler2D u_xmas_albedo;
    uniform sampler2D u_xmas_data;
    uniform sampler2D u_hamlet_tex;
    uniform sampler2D u_mountain_tex;

    uniform vec2  u_resolution;
    uniform float u_time;
    uniform float u_hdr_scale;

    uniform float u_rain_light;
    uniform float u_rain_heavy;
    uniform float u_snow_amt;
    uniform float u_wind_amt;
    uniform float u_fog_amt;

    uniform float u_aurora_amt;
    uniform int   u_aurora_color_mode;
    uniform float u_storm_purple_torch;
    uniform float u_show_fireflies;
    uniform float u_show_leaves;
    uniform float u_show_christmas_tree;
    uniform float u_show_distant_town;

    uniform int   u_audio_mode;
    uniform float u_audio_bass;
    uniform float u_audio_mid;
    uniform float u_audio_high;

    uniform float u_lightning;
    uniform vec2  u_lightning_pos;
    uniform vec2  u_parallax;
    uniform vec2  u_left_torch_uv;
    uniform float u_transition_blur;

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

    // Perspective-foreshortened delicate raindrop ripples
    vec2 compute_rain_ripple_grad(vec2 uv, float t, float aspect, float horizon_y, float rain_amt) {
        if (rain_amt <= 0.005 || uv.y >= horizon_y) return vec2(0.0);
        float depth = max(0.03, horizon_y - uv.y);
        float persp = 1.0 / (depth + 0.09);
        vec2 g_uv = vec2(uv.x * aspect * 13.0, persp * 3.8) * mix(1.0, 1.25, u_rain_heavy);
        vec2 id = floor(g_uv), f = fract(g_uv) - 0.5;
        vec2 grad = vec2(0.0);
        for (int dy = -1; dy <= 1; ++dy) {
            for (int dx = -1; dx <= 1; ++dx) {
                vec2 cid = id + vec2(float(dx), float(dy));
                if (hash12(cid * 7.13) < mix(0.62, 0.38, u_rain_heavy)) continue;
                vec2 cell_f = f - vec2(float(dx), float(dy)) - (hash22(cid) - 0.5) * 0.45;
                float age = fract(t * mix(0.85, 1.35, u_rain_heavy) + hash12(cid * 3.17));
                float d = length(cell_f);
                float ring = d - age * 0.36;
                float env = exp(-ring * ring * 420.0) * (1.0 - age) * (1.0 - age) * smoothstep(0.0, 0.10, age);
                grad += (cell_f / max(0.001, d)) * (-ring * 52.0 * env);
            }
        }
        return grad * rain_amt * mix(0.0018, 0.0038, u_rain_heavy);
    }

    // Smooth continuous analytical multi-harmonic water normal (NO Worley camo blotches!)
    vec3 water_normal(vec2 uv, float t, float aspect, float horizon_y, float total_rain) {
        float y_rel = max(0.001, horizon_y - uv.y);
        float pz = 0.065 / (y_rel + 0.014);
        float px = (uv.x - 0.5) * aspect * pz * 0.45;

        float spd = 0.90 + u_wind_amt * 1.15 + u_rain_heavy * 1.10;
        float amp = (0.010 + u_wind_amt * 0.014 + u_rain_light * 0.005 + u_rain_heavy * 0.014)
                  * (1.0 + u_audio_bass * 0.16 * float(u_audio_mode == 1));

        // Smooth organic non-repeating multi-directional lake wavelets (phase-warped -> zero straight bars!)
        float swell = texture(u_cloud_tex, vec2(px * 0.24 + t * 0.015, pz * 0.18 + t * 0.025)).b;
        float n_warp = (texture(u_cloud_tex, vec2(uv.x * aspect * 0.55 + t * 0.012, pz * 0.22 - t * 0.020)).b - 0.5) * 4.2;
        float ph1 = pz * 14.0 + px * 5.8  - t * 1.25 * spd + swell * 1.8 + n_warp;
        float ph2 = pz * 22.0 - px * 9.2  + t * 0.92 * spd + n_warp * 0.85;
        float ph3 = pz * 36.0 + px * 13.5 - t * 1.65 * spd + swell * 1.2 + n_warp * 0.65;
        float ph4 = pz * 58.0 - px * 18.0 + t * 2.05 * spd;
        float ph5 = pz * 84.0 + px * 24.0 - t * 1.40 * spd;

        float mod_amp = amp * (0.62 + 0.76 * swell);
        float dx = (cos(ph1) * 0.35 + cos(ph2) * -0.32 + cos(ph3) * 0.25 + cos(ph4) * -0.18 + cos(ph5) * 0.14) * mod_amp * 2.1;
        float dy = (cos(ph1) * 0.95 + cos(ph2) * 0.72 + cos(ph3) * 0.50 + cos(ph4) * 0.32 + cos(ph5) * 0.20) * mod_amp * 2.2;

        vec2 rain_g = compute_rain_ripple_grad(uv, t, aspect, horizon_y, total_rain);
        dx += rain_g.x * 14.0;
        dy += rain_g.y * 14.0;

        float near_fade = smoothstep(0.0, 0.022, y_rel);
        return normalize(vec3(-dx * near_fade, -dy * near_fade, 1.0));
    }

    vec3 compute_horizon_mist(vec2 uv, float t, float aspect, float horizon_y) {
        float v_band = exp(-pow((uv.y - horizon_y) * mix(22.0, 7.2, u_fog_amt), 2.0));
        if (v_band <= 0.002) return vec3(0.0);
        float m1 = texture(u_cloud_tex, vec2(uv.x * aspect * 0.40 + t * 0.006, uv.y * 1.4)).b;
        float m2 = texture(u_cloud_tex, vec2(uv.x * aspect * 0.80 - t * 0.004, uv.y * 2.2 + 0.3)).r;
        float density = v_band * smoothstep(0.24, 0.86, m1 * 0.58 + m2 * 0.42) * mix(0.08, 0.58, u_fog_amt);
        vec3 col = mix(vec3(0.08, 0.14, 0.23), vec3(0.11, 0.17, 0.26), u_fog_amt) * mix(1.0, 0.65, u_rain_heavy);
        return col * density;
    }

    // 12 Bioluminescent Fireflies
    void eval_fireflies(float t, float aspect, out vec2 fpos[12], out float fbr[12], out vec3 fcol[12]) {
        vec3 c_gold = vec3(1.00, 0.86, 0.36), c_green = vec3(0.26, 1.00, 0.48);
        float rain_dim = (1.0 - u_rain_light * 0.42) * (1.0 - u_rain_heavy * 0.88) * (1.0 - u_snow_amt * 0.55);
        float hi_boost = 1.0 + u_audio_high * 0.85 * float(u_audio_mode == 1);
        for (int p = 0; p < 4; ++p) {
            float seed = float(p) * 2.83 + 1.1;
            vec2 center = vec2(0.22 + float(p) * 0.18 + sin(t * 0.20 + seed * 3.1) * 0.042,
                               0.15 + sin(seed * 2.4) * 0.065 + cos(t * 0.16 + seed * 2.7) * 0.030);
            float ang = t * (1.1 + hash11(seed) * 0.45) + seed * 2.1;
            float rad = 0.013 + sin(t * 0.55 + seed) * 0.006;
            vec2 ov = vec2(cos(ang) * rad / aspect, sin(ang) * rad);
            fpos[p * 2] = center + ov; fbr[p * 2] = pow(max(0.0, sin(t * (1.05 + hash11(seed + 2.0) * 0.5) + seed * 3.5)), 4.0) * rain_dim * hi_boost; fcol[p * 2] = c_gold;
            fpos[p * 2 + 1] = center - ov; fbr[p * 2 + 1] = pow(max(0.0, sin(t * (1.20 + hash11(seed + 5.0) * 0.5) + seed * 4.8 + 1.4)), 4.0) * rain_dim * hi_boost; fcol[p * 2 + 1] = c_green;
        }
        fpos[8] = vec2(0.165 + sin(t * 0.31) * 0.024, 0.175 + cos(t * 0.24) * 0.032); fbr[8] = pow(max(0.0, sin(t * 0.85 + 1.1)), 4.8) * rain_dim * hi_boost; fcol[8] = c_gold;
        fpos[9] = vec2(0.76 + cos(t * 0.28) * 0.026, 0.145 + sin(t * 0.22) * 0.038); fbr[9] = pow(max(0.0, sin(t * 0.92 + 2.6)), 4.8) * rain_dim * hi_boost; fcol[9] = c_green;
        fpos[10] = vec2(0.095 + sin(t * 0.30 + 0.5) * 0.022, 0.105 + cos(t * 0.21) * 0.022); fbr[10] = pow(max(0.0, sin(t * 0.78 + 4.1)), 4.8) * rain_dim * hi_boost; fcol[10] = c_gold;
        fpos[11] = vec2(0.515 + cos(t * 0.23) * 0.042, 0.105 + sin(t * 0.17) * 0.022); fbr[11] = pow(max(0.0, sin(t * 0.88 + 5.5)), 4.8) * rain_dim * hi_boost; fcol[11] = c_green;
    }

    vec4 compute_leaves(vec2 uv, float t, float aspect) {
        if (u_show_leaves < 0.5) return vec4(0.0);
        vec4 out_l = vec4(0.0);
        float wm = 1.0 + u_wind_amt * 1.6 + u_rain_heavy * 1.1;
        for (int i = 0; i < 4; ++i) {
            float seed = float(i) * 3.41 + 0.7;
            float depth = 0.55 + hash11(seed + 1.0) * 0.6;
            float size = 0.0082 * depth;
            vec2 pos = vec2(fract(seed * 0.31 + t * (0.026 + hash11(seed + 2.0) * 0.016) * depth * wm + sin(t * 1.5 + seed * 3.5) * 0.032),
                            fract(seed * 0.68 - t * (0.020 + hash11(seed + 3.0) * 0.014) * depth * (1.0 + u_wind_amt * 0.3)));
            vec2 p = (uv - pos) * vec2(aspect, 1.0);
            if (length(p) > size * 1.6) continue;
            float ang = t * (2.2 + hash11(seed + 4.0) * 2.5) * wm + seed * 4.0;
            float flip = cos(t * (4.1 + hash11(seed + 5.0) * 3.5) * wm + seed * 2.5);
            vec2 lp = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * p;
            lp.x /= max(0.20, abs(flip));
            vec2 lu = lp / size;
            float yn = (lu.y + 0.7) / 1.7;
            if (yn < 0.0 || yn > 1.0) continue;
            float w = 0.42 * sin(yn * 3.14159) * (1.0 - pow(yn, 3.0) * 0.38);
            float mask = smoothstep(w + 0.04, w - 0.04, abs(lu.x));
            if (mask > 0.01) {
                vec3 lc = mix(vec3(0.20, 0.07, 0.025), vec3(0.38, 0.16, 0.055), smoothstep(0.0, w, abs(lu.x)));
                out_l.rgb = mix(out_l.rgb, lc, mask * 0.9);
                out_l.a = max(out_l.a, mask * 0.9);
            }
        }
        return out_l;
    }

    // Physical Turbulent Multi-Depth Snowfall Evaluator (Zero Grid, Zero Rigid Sheet!)
    // Uses incommensurable scales, 3-neighbor track weaving, independent per-track fall speed,
    // 2D turbulent eddy field, and organic tumbling ice-crystal aggregate silhouettes.
    float eval_snow_layer(vec2 uv, float t, float aspect, float sc, float base_fall, float size_base, float density_keep, float seed_off, float soft_pow) {
        vec2 turb = texture(u_cloud_tex, uv * 0.85 + vec2(t * 0.018, t * 0.032) + seed_off * 0.17).rg - 0.5;
        float wind_amp = 0.014 + u_wind_amt * 0.024;
        float breeze_int = (-cos(t * 0.085) / 0.085 * 0.65 - cos(t * 0.037 + 1.4) / 0.037 * 0.35) * wind_amp;

        float x_mean = (uv.x * aspect - breeze_int) * sc;
        float ix = floor(x_mean);
        float fx_base = fract(x_mean);
        float acc = 0.0;

        for (int dx = -1; dx <= 1; ++dx) {
            float cx = ix + float(dx);
            float h_tr = hash12(vec2(cx, seed_off * 13.7));
            // Independent terminal velocity per vertical track (fast flakes overtake slow flakes!)
            float v_track = base_fall * mix(0.66, 1.42, h_tr);
            float y_coord = uv.y * sc + t * (v_track * sc) + h_tr * 37.0 + turb.y * 0.25;
            float cy = floor(y_coord);
            float fy = fract(y_coord);

            vec2 cid = vec2(cx, cy);
            float exist = hash12(cid + seed_off * 31.3);
            if (exist < (1.0 - density_keep)) continue;

            vec2 rnd = hash22(cid + seed_off * 57.1);
            float ph = rnd.x * 6.28318;
            float sway_freq = 0.75 + rnd.y * 1.65;
            float sway_amp  = 0.22 + fract(exist * 13.1) * 0.44;
            float flutter_x = sin(t * sway_freq + ph) * sway_amp + cos(t * sway_freq * 0.57 - ph) * (sway_amp * 0.35);
            float diff_drift = sin(t * (0.28 + h_tr * 0.45) + h_tr * 9.2) * 0.44 + flutter_x + turb.x * 0.42;

            // Clamped softly inside dx in [-1, 0, +1] search span -> ZERO border clipping or popping!
            float px = 0.5 + clamp((rnd.x - 0.5) * 0.42 + diff_drift * 0.68, -0.84, 0.84);
            float py = 0.5 + (rnd.y - 0.5) * 0.48 + sin(t * (0.9 + rnd.x * 1.2) + ph * 1.7) * 0.08;

            vec2 dv = vec2(fx_base - float(dx) - px, fy - py);
            float rot = t * (0.8 + rnd.y * 2.0) + ph;
            float tilt = 0.78 + 0.22 * abs(sin(t * (1.0 + rnd.x * 1.6) + ph));
            vec2 rdv = mat2(cos(rot), -sin(rot), sin(rot), cos(rot)) * dv;
            rdv.y /= tilt;

            float ang = atan(rdv.y, rdv.x);
            // Soft organic puffy oval contour (NO triangular/star-like 3- or 5-lobe spikes!)
            float irr = 1.0 + 0.08 * cos(2.0 * ang + ph) + 0.05 * sin(2.0 * ang - rot);
            float r = size_base * mix(0.45, 1.32, pow(fract(exist * 19.7), 1.5)) * irr;
            float d = length(rdv);
            float flake = pow(smoothstep(r, 0.0, d), soft_pow) * mix(0.42, 1.0, fract(exist * 7.7)) * (0.76 + 0.24 * tilt);
            acc += flake;
        }
        return acc;
    }

    vec3 snow_light_color(vec2 uv, float aspect, vec3 sky_col, vec2 moon_pos, vec2 torch_pos, vec3 torch_col, float torch_power, vec2 xmas_center) {
        float sky_lum = clamp(dot(sky_col, vec3(0.25, 0.55, 0.20)), 0.0, 1.0);
        vec3 aurora_col = (u_aurora_color_mode == 1) ? vec3(0.76, 0.56, 0.96)
                        : (u_aurora_color_mode == 2) ? vec3(0.46, 0.84, 0.98)
                        : vec3(0.48, 0.90, 0.70);
        vec3 amb = mix(vec3(0.60, 0.74, 0.94), aurora_col, u_aurora_amt * 0.18) * (0.26 + 0.24 * sky_lum);

        float d_moon = length((uv - moon_pos) * vec2(aspect, 1.0));
        vec3 moon_sc = vec3(0.75, 0.88, 1.05) * exp(-d_moon * 4.2) * 0.35;

        float d_torch = length((uv - torch_pos) * vec2(aspect, 1.0));
        vec3 torch_sc = torch_col * exp(-d_torch * 6.8) * 0.95 * torch_power;

        float d_xmas = length((uv - xmas_center) * vec2(aspect, 1.0));
        vec3 xmas_sc = vec3(1.00, 0.72, 0.32) * exp(-d_xmas * 5.8) * 0.62 * u_show_christmas_tree;
        return amb + moon_sc + torch_sc + xmas_sc;
    }

    vec3 compute_rain(vec2 uv, float t, float aspect, vec2 torch_pos, vec3 torch_hue) {
        float total = max(u_rain_light, u_rain_heavy);
        if (total <= 0.005) return vec3(0.0);
        float slant = 0.11 + u_wind_amt * 0.09 + u_rain_heavy * 0.05;
        float val = 0.0;
        vec2 p1 = vec2((uv.x + uv.y * slant) * aspect * 92.0, uv.y * 8.0 + t * mix(18.0, 32.0, u_rain_heavy));
        vec2 id1 = floor(p1), f1 = fract(p1);
        if (hash12(id1) > mix(0.86, 0.68, u_rain_heavy)) {
            val += smoothstep(0.11, 0.0, abs(f1.x - 0.5)) * smoothstep(0.0, 0.32, f1.y) * smoothstep(1.0, 0.55, f1.y) * mix(0.075, 0.14, u_rain_heavy) * (0.45 + hash12(id1 + 9.2) * 0.55);
        }
        vec2 p2 = vec2((uv.x + uv.y * slant) * aspect * 52.0, uv.y * 5.2 + t * mix(22.0, 38.0, u_rain_heavy));
        vec2 id2 = floor(p2), f2 = fract(p2);
        if (hash12(id2 + 19.4) > mix(0.92, 0.80, u_rain_heavy)) {
            val += smoothstep(0.085, 0.0, abs(f2.x - 0.5)) * smoothstep(0.0, 0.34, f2.y) * smoothstep(1.0, 0.50, f2.y) * mix(0.10, 0.19, u_rain_heavy) * (0.45 + hash12(id2 + 14.7) * 0.55);
        }
        float dt = length((uv - torch_pos) * vec2(aspect, 1.0));
        return mix(vec3(0.58, 0.74, 0.94) + vec3(0.24, 0.34, 0.50) * u_lightning, torch_hue * 1.25, exp(-dt * 8.5) * 0.65) * val * total;
    }

    // Normal-mapped foreground shading with lush winter snow cushions & optical edge light-wrap!
    vec4 sample_and_shade_fg(
        sampler2D a_tex, sampler2D d_tex, vec2 local_uv, vec2 screen_uv, float aspect,
        vec2 torch_pos, vec3 torch_col, float torch_power, float hard_weather, float is_left,
        vec3 bg_col
    ) {
        if (local_uv.x < 0.0 || local_uv.x > 1.0 || local_uv.y < 0.0 || local_uv.y > 1.0) return vec4(0.0);

        float sway_w = texture(d_tex, local_uv).b;
        float wind_str = 0.0020 + u_wind_amt * 0.0085 + u_rain_heavy * 0.0068;
        float sway = (sin(u_time * (1.35 + u_wind_amt * 1.6) + local_uv.y * 8.5 + local_uv.x * 11.0)
                    + sin(u_time * 3.1 + local_uv.x * 24.0) * 0.35) * wind_str * sway_w;
        vec2 su = clamp(local_uv + vec2(-sway, 0.0), 0.001, 0.999);

        vec4 alb = texture(a_tex, su);
        if (alb.a < 0.02) return vec4(0.0);
        vec4 dat = texture(d_tex, su);
        vec2 n2 = dat.rg * 2.0 - 1.0;
        vec3 N = normalize(vec3(n2.x, n2.y, 0.65));

        vec3 dark_alb = alb.rgb * 0.32;
        vec3 amb = dark_alb * (0.72 + 0.28 * (1.0 - u_rain_heavy * 0.50));

        vec3 L_moon = normalize(vec3(0.68 - screen_uv.x, 0.785 - screen_uv.y, 0.35));
        float moon_diff = max(0.0, dot(N, L_moon));
        float moon_dim = mix(1.0, 0.68, u_rain_light) * mix(1.0, 0.32, u_rain_heavy);
        vec3 moon_lit = dark_alb * vec3(1.10, 1.48, 2.15) * moon_diff * moon_dim * 1.35;

        // Natural winter snow cushions on boughs, bushes, rocks & banks (keeps rich dark evergreen depth!)
        float snow_grain = texture(u_cloud_tex, su * 4.5).b;
        float snow_cov = clamp(dat.a * pow(max(0.0, N.y), 1.45) * smoothstep(0.28, 0.78, snow_grain * 0.70 + dat.a * 0.42) * u_snow_amt * 1.05, 0.0, 0.78);
        vec3 snow_col = vec3(0.42, 0.54, 0.72) * (0.58 + 0.52 * moon_diff);
        vec3 base = mix(amb + moon_lit, snow_col, snow_cov);

        // Warm Flickering Torch Point Light (stays warm golden-orange during Snow & illuminates snow cushions!)
        vec2 dp = (screen_uv - torch_pos) * vec2(aspect, 1.0);
        float d_t = length(dp);
        vec3 L_torch = normalize(vec3(-dp.x, -dp.y + 0.015, 0.065));
        float t_ndot = max(0.0, dot(N, L_torch));
        float t_falloff = exp(-d_t * mix(10.2, 6.6, hard_weather)) * 0.76 + exp(-d_t * mix(24.0, 14.0, hard_weather)) * 1.25;
        float side_mult = is_left > 0.5 ? 1.0 : 0.04;
        vec3 surf_tint = mix(mix(vec3(0.24, 0.19, 0.12), vec3(1.0, 0.85, 0.62), clamp(alb.r * 5.2, 0.0, 1.0)), vec3(0.95, 0.90, 0.84), snow_cov * 0.72);
        vec3 torch_lit = torch_col * surf_tint * t_falloff * (0.28 + 0.98 * t_ndot) * torch_power * side_mult;
        torch_lit += torch_col * exp(-d_t * 16.0) * sway_w * 0.42 * torch_power * side_mult;

        vec3 l_rim = vec3(0.08, 0.12, 0.19) * u_lightning * max(0.0, dot(N, vec3(0.0, 0.85, 0.5)));
        float soft_a = smoothstep(0.02, 0.88, alb.a);
        vec3 light_wrap = bg_col * (1.0 - soft_a) * soft_a * 0.45;
        return vec4(base + torch_lit + l_rim + light_wrap, soft_a);
    }

    // ------------------------------------------------------------------------
    // Christmas Tree Lanterns, Twinkling Holiday Lights & Golden Star Topper
    // ------------------------------------------------------------------------
    vec3 xmas_light_color(int idx) {
        int m = idx % 5;
        if (m == 0) return vec3(1.00, 0.68, 0.22); // Warm golden lantern
        if (m == 1) return vec3(1.00, 0.20, 0.16); // Ruby festive red
        if (m == 2) return vec3(1.00, 0.90, 0.62); // Warm candlelight white
        if (m == 3) return vec3(0.20, 0.95, 0.48); // Emerald green
        return vec3(0.32, 0.78, 1.00);             // Winter ice blue
    }

    vec2 xmas_light_uv(int idx) {
        // Carefully placed inside the cropped photorealistic fir silhouette (0..1, v=0 bottom, v=1 top)
        if (idx == 0)  return vec2(0.50, 0.945); // Apex (Star Topper)
        // 5 Hanging Warm Lanterns on outer boughs
        if (idx == 1)  return vec2(0.32, 0.54);
        if (idx == 2)  return vec2(0.68, 0.50);
        if (idx == 3)  return vec2(0.24, 0.30);
        if (idx == 4)  return vec2(0.76, 0.28);
        if (idx == 5)  return vec2(0.49, 0.38);
        // 14 Twinkling Fairy Lights woven naturally across boughs
        if (idx == 6)  return vec2(0.42, 0.76);
        if (idx == 7)  return vec2(0.58, 0.74);
        if (idx == 8)  return vec2(0.38, 0.64);
        if (idx == 9)  return vec2(0.52, 0.67);
        if (idx == 10) return vec2(0.63, 0.61);
        if (idx == 11) return vec2(0.44, 0.52);
        if (idx == 12) return vec2(0.58, 0.46);
        if (idx == 13) return vec2(0.35, 0.41);
        if (idx == 14) return vec2(0.64, 0.37);
        if (idx == 15) return vec2(0.41, 0.29);
        if (idx == 16) return vec2(0.59, 0.26);
        if (idx == 17) return vec2(0.31, 0.21);
        if (idx == 18) return vec2(0.69, 0.20);
        return vec2(0.50, 0.19);
    }

    vec4 render_christmas_tree(vec2 screen_uv, vec2 x_orig, vec2 x_size, float aspect, float t, float mid_pulse, vec3 bg_col, out vec3 light_bounce_out) {
        light_bounce_out = vec3(0.0);
        if (u_show_christmas_tree < 0.5) return vec4(0.0);

        vec2 luv = (screen_uv - x_orig) / x_size;
        // Bounding check with generous glow margin for lanterns & star topper
        if (luv.x < -0.25 || luv.x > 1.25 || luv.y < -0.15 || luv.y > 1.20) return vec4(0.0);

        float wind_str = 0.0022 + u_wind_amt * 0.0090 + u_rain_heavy * 0.0070;
        float sway_base = sin(t * (1.3 + u_wind_amt * 1.5) + 1.4) * wind_str;

        vec4 tree_col = vec4(0.0);
        vec3 lights_fx = vec3(0.0);
        vec3 bounce = vec3(0.0);

        if (luv.x >= 0.0 && luv.x <= 1.0 && luv.y >= 0.0 && luv.y <= 1.0) {
            float sway_w = texture(u_xmas_data, luv).b;
            vec2 su = clamp(luv + vec2(-sway_base * sway_w * 2.2, 0.0), 0.001, 0.999);
            vec4 alb = texture(u_xmas_albedo, su);
            if (alb.a > 0.02) {
                vec4 dat = texture(u_xmas_data, su);
                vec3 N = normalize(vec3(dat.rg * 2.0 - 1.0, 0.65));
                float moon_diff = max(0.0, dot(N, normalize(vec3(0.68 - screen_uv.x, 0.785 - screen_uv.y, 0.35))));
                float moon_dim = mix(1.0, 0.68, u_rain_light) * mix(1.0, 0.32, u_rain_heavy);
                // Rich deep nocturnal emerald spruce base (grounds tree into night atmosphere!)
                vec3 base = alb.rgb * (0.40 + 0.36 * moon_diff * moon_dim) * smoothstep(0.0, 0.14, su.y * 0.6 + 0.12);

                // Lush fluffy winter snow cushions on every bough tier (catching lantern & fairy glow!)
                float snow_grain = texture(u_cloud_tex, su * 4.5).b;
                float snow_cov = clamp(dat.a * pow(max(0.0, N.y), 1.15) * smoothstep(0.18, 0.68, snow_grain * 0.65 + dat.a * 0.55) * u_snow_amt * 1.20, 0.0, 0.84);
                vec3 snow_col = vec3(0.48, 0.60, 0.78) * (0.62 + 0.50 * moon_diff);
                base = mix(base, snow_col, snow_cov);
                float trunk_snow = smoothstep(0.072, 0.014, su.y) * u_snow_amt * 0.78;
                base = mix(base, snow_col * 0.92, trunk_snow);

                // Localized warm/colorful glow on nearby needles AND snow cushions!
                for (int i = 0; i < 20; ++i) {
                    vec2 buv = xmas_light_uv(i);
                    vec2 bp = (su - buv) * vec2(0.75, 1.0);
                    float d = length(bp);
                    bool isLantern = (i >= 1 && i <= 5);
                    vec3 lc = isLantern ? vec3(1.0, 0.64, 0.18) : (i == 0 ? vec3(1.0, 0.84, 0.32) : xmas_light_color(i));
                    float rad_k = isLantern ? 17.0 : (i == 0 ? 22.0 : 30.0);
                    float str_k = isLantern ? 0.22 : (i == 0 ? 0.16 : 0.12);
                    bounce += lc * exp(-d * rad_k) * str_k;
                }
                float soft_a = smoothstep(0.02, 0.88, alb.a) * smoothstep(0.004, 0.044, su.y);
                vec3 light_wrap = bg_col * (1.0 - soft_a) * soft_a * 0.45;
                vec3 bounce_recv = mix(alb.rgb * 1.45, vec3(0.95), snow_cov * 0.68);
                tree_col = vec4(base + bounce * bounce_recv + bounce * 0.06 + light_wrap, soft_a);
            }
        }

        // Render crisp animated glowing star topper, hanging warm lanterns & twinkling colorful fairy lights
        for (int i = 0; i < 20; ++i) {
            vec2 buv = xmas_light_uv(i);
            float sway_local = pow(buv.y, 1.35) * 0.90 * sway_base * 2.2;
            vec2 lp = vec2(buv.x + sway_local, buv.y);
            vec2 w_pos = x_orig + lp * x_size;
            vec2 dp = (screen_uv - w_pos) * vec2(aspect, 1.0);
            float d = length(dp);

            if (i == 0) {
                float tw = 0.88 + 0.12 * sin(t * 2.2) + mid_pulse * 0.25;
                float core = exp(-d * 210.0) * 1.85 + exp(-d * 56.0) * 0.42;
                float s1 = exp(-abs(dp.y) * 580.0) * exp(-abs(dp.x) * 90.0);
                float s2 = exp(-abs(dp.x) * 580.0) * exp(-abs(dp.y) * 90.0);
                lights_fx += vec3(1.0, 0.86, 0.38) * (core + (s1 + s2) * 0.88) * tw;
            } else if (i <= 5) {
                // Hanging Warm Glass Lanterns (distinct golden amber glass + dark cap + gentle sway!)
                float flick = 0.90 + 0.10 * sin(t * (3.2 + float(i) * 0.7) + float(i) * 2.3) + mid_pulse * 0.22;
                vec2 lp_hang = dp - vec2(sin(t * 1.8 + float(i) * 1.9) * 0.0010 * (1.0 + u_wind_amt * 2.0), -0.0045);
                float dl = length(vec2(lp_hang.x * 1.30, lp_hang.y));
                float glass = smoothstep(0.0056, 0.0016, dl);
                float halo = exp(-dl * 62.0) * 0.62 + exp(-dl * 22.0) * 0.14;
                vec3 lcol = vec3(1.00, 0.62, 0.14);
                lights_fx += vec3(1.00, 0.92, 0.58) * glass * 1.65 * flick + lcol * halo * flick;
            } else {
                // Crisp twinkling multi-color fairy lights popping vividly against dark green fir!
                float phase = float(i) * 1.73;
                float tw = 0.52 + 0.48 * sin(t * (1.6 + hash11(phase) * 1.8) + phase) + mid_pulse * 0.32;
                vec3 fc = xmas_light_color(i);
                float bulb = exp(-d * 340.0) * 1.85 + exp(-d * 98.0) * 0.28;
                lights_fx += fc * bulb * tw;
            }
        }

        light_bounce_out = lights_fx;
        return vec4(tree_col.rgb, tree_col.a);
    }

    // Live Procedural GPU Torch Flame (warm golden-orange in Clear & Snow; Void Purple ONLY in Heavy Storm!)
    vec3 compute_torch_flame(vec2 uv, vec2 torch_pos, float t, float aspect, float hard_weather, float mid_pulse) {
        vec2 p = (uv - torch_pos) * vec2(aspect, 1.0);
        if (length(p) > 0.32) return vec3(0.0);

        float flick_rate = mix(1.0, 1.9, u_wind_amt) * mix(1.0, 2.2, u_rain_heavy);
        float flick = sin(t * 17.0 * flick_rate) * 0.11 + cos(t * 29.0 * flick_rate) * 0.07 + sin(t * 8.5 * flick_rate) * 0.12;

        vec3 c_core = mix(vec3(1.00, 0.94, 0.62), vec3(0.96, 0.84, 1.00), hard_weather);
        vec3 c_mid  = mix(vec3(1.00, 0.42, 0.06), vec3(0.74, 0.20, 1.00), hard_weather);
        vec3 c_out  = mix(vec3(0.92, 0.14, 0.01), vec3(0.36, 0.06, 0.82), hard_weather);
        vec3 c_halo = mix(vec3(1.00, 0.46, 0.10), vec3(0.68, 0.22, 0.98), hard_weather);

        float fh = 0.040 * (1.0 + flick * 0.28 + mid_pulse * 0.22) * mix(1.0, 1.28, hard_weather);
        float fw = 0.0095 * (1.0 + flick * 0.20 + mid_pulse * 0.16) * mix(1.0, 1.22, hard_weather);

        vec3 out_col = vec3(0.0);
        if (p.y >= -0.008 && p.y <= fh * 1.15) {
            float hn = clamp((p.y + 0.004) / fh, 0.0, 1.0);
            float turb = texture(u_cloud_tex, vec2(p.x * 14.0, p.y * 8.0 - t * (1.8 + u_wind_amt * 1.5))).b - 0.5;
            float lean = (0.004 + u_wind_amt * 0.011 + u_rain_heavy * 0.012) * pow(hn, 1.4) + turb * 0.012 * hn;
            float taper = fw * sin(clamp(hn, 0.0, 1.0) * 3.14159 * 0.85) * (1.0 - hn * 0.55);
            float shape = smoothstep(taper + 0.0045, max(0.0, taper - 0.003), abs(p.x - lean)) * smoothstep(1.02, 0.62, hn) * smoothstep(-0.008, 0.004, p.y);
            vec3 fc = mix(mix(c_core, c_mid, smoothstep(0.05, 0.52, hn)), c_out, smoothstep(0.52, 0.96, hn));
            out_col += fc * shape * (2.5 + hard_weather * 1.0 + mid_pulse * 0.6);
        }

        float d = length(p - vec2(0.0, fh * 0.30));
        float clip_fade = smoothstep(0.32, 0.14, d);
        out_col += c_halo * (exp(-d * mix(34.0, 22.0, hard_weather)) * 0.95 + exp(-d * mix(10.5, 6.8, hard_weather)) * 0.24) * clip_fade * mix(1.0, 1.38, hard_weather) * (1.0 + mid_pulse * 0.35);

        int n_emb = hard_weather > 0.1 ? 6 : 3;
        for (int i = 0; i < 6; ++i) {
            if (i >= n_emb) break;
            float seed = float(i) * 13.7 + 2.3;
            float age = fract(t * (0.55 + hash11(seed) * 0.35) + hash11(seed + 4.1));
            vec2 ep = vec2(sin(t * 2.2 + seed) * 0.015 * age + (0.008 + u_wind_amt * 0.032) * age, fh * 0.5 + age * 0.095);
            out_col += mix(c_mid, c_core, hash11(seed * 1.7)) * smoothstep(0.0022, 0.0, length(p - ep)) * (1.0 - age) * smoothstep(0.0, 0.12, age) * 2.8;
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
        float horizon_y = mix(0.258, 0.285, vert_factor);
        float total_rain = max(u_rain_light, u_rain_heavy);
        vec2 moon_pos = vec2(mix(0.680, 0.580, vert_factor), mix(0.790, 0.810, vert_factor)) + u_parallax * vec2(0.003, 0.0015);

        // FULL PARALLAX OVERSCAN BLEED: sprites extend 0.075 beyond left/right & 0.045 below bottom!
        const float OVER_X = 0.075;
        const float OVER_Y = 0.045;
        float fg_h = mix(0.72, 0.58, vert_factor);
        float fg_w = fg_h / aspect;
        vec2 left_uv  = vec2((uv.x + OVER_X + u_parallax.x * 0.032) / fg_w, (uv.y + OVER_Y + u_parallax.y * 0.016) / fg_h);
        vec2 right_uv = vec2((uv.x - (1.0 + OVER_X - fg_w) + u_parallax.x * 0.032) / fg_w, (uv.y + OVER_Y + u_parallax.y * 0.016) / fg_h);

        // Exact world screen UV of left torch head
        vec2 torch_pos = vec2(u_left_torch_uv.x * fg_w - OVER_X - u_parallax.x * 0.032,
                              u_left_torch_uv.y * fg_h - OVER_Y - u_parallax.y * 0.016);

        // Christmas Tree anchor on right rocky shore (moves seamlessly with right foreground parallax!)
        vec2 x_size = vec2(fg_w * 0.50, fg_h * 0.49);
        vec2 x_orig = vec2((1.0 + OVER_X - fg_w * 0.62) - u_parallax.x * 0.032,
                           (0.085 - OVER_Y) - u_parallax.y * 0.016);

        // Void-Purple Torch Surge ONLY during Heavy Thunderstorm (keeps Snow warm cozy orange!)
        float hard_weather = clamp(u_rain_heavy, 0.0, 1.0) * u_storm_purple_torch;
        vec3 torch_col = mix(vec3(1.00, 0.54, 0.16), vec3(0.76, 0.24, 1.00), hard_weather);
        float mid_pulse = (u_audio_mode == 1) ? u_audio_mid : 0.0;
        float flick = 0.92 + 0.08 * sin(u_time * 14.0) + 0.05 * cos(u_time * 27.0);
        float torch_power = flick * (1.0 + hard_weather * 0.65 + mid_pulse * 0.35);

        vec3 col = vec3(0.0);
        vec3 wN = vec3(0.0, 0.0, 1.0);

        vec3 sky_col = texture(u_scene_tex, uv).rgb / u_hdr_scale;
        if (uv.y >= horizon_y + 0.026) {
            col = sky_col;
        } else {
            // --- SILKY REAL-LIFE PERSPECTIVE LAKE WATER ---
            wN = water_normal(uv, u_time, aspect, horizon_y, total_rain);
            float y_dist = max(0.001, horizon_y - uv.y);
            float refl_horiz_fade = smoothstep(0.008, 0.065, y_dist);

            vec3 V = normalize(vec3(0.0, 0.28 + (1.0 - min(1.0, y_dist / horizon_y)) * 0.70, 0.65));
            float fresnel = clamp(0.14 + 0.80 * pow(1.0 - max(0.0, dot(wN, V)), 2.8), 0.18, 0.94);

            // Smooth vertically-mirrored reflection (NO harsh camouflage blobs!)
            vec2 distort = vec2(wN.x * (0.14 + y_dist * 0.28), wN.y * (0.09 + y_dist * 0.20));
            vec2 ruv = vec2(clamp(uv.x + distort.x, 0.002, 0.998), clamp(horizon_y + y_dist * 1.15 + distort.y, horizon_y + 0.002, 0.994));

            float blur = 0.003 + y_dist * 0.032 + u_wind_amt * 0.010 + total_rain * 0.014;
            vec3 refl = (
                texture(u_scene_tex, ruv).rgb * 0.44 +
                texture(u_scene_tex, clamp(ruv + vec2(0.0, blur), horizon_y + 0.002, 0.995)).rgb * 0.28 +
                texture(u_scene_tex, clamp(ruv - vec2(0.0, blur), horizon_y + 0.002, 0.995)).rgb * 0.28
            ) / u_hdr_scale;

            vec3 water_deep = mix(vec3(0.012, 0.026, 0.044), vec3(0.007, 0.015, 0.028), u_rain_heavy);
            vec3 water_col = mix(water_deep, refl * 0.90, fresnel * 0.86);

            // Natural silky moonlight shimmer path
            float ripple_spark = 0.55 + 0.45 * sin(wN.y * 130.0 + u_time * 1.5);
            vec3 L_moon = normalize(vec3((moon_pos.x - uv.x) * aspect * 0.50, 0.30, -0.80));
            vec3 V_spec = normalize(vec3((0.5 - uv.x) * 0.16, 0.34 + y_dist * 1.15, 0.84));
            vec3 H = normalize(L_moon + V_spec);
            float ndh = max(0.0, dot(normalize(vec3(wN.x * 2.2, wN.y * 2.0, 1.0)), H));
            float glint = pow(ndh, mix(240.0, 60.0, clamp(u_wind_amt * 0.6 + total_rain * 0.6, 0.0, 1.0))) * 1.65;
            float moon_col = exp(-pow(abs(uv.x - moon_pos.x + wN.x * 0.25) * 12.5, 2.0)) * smoothstep(0.0, 0.03, y_dist) * ripple_spark;
            float moon_dim = mix(1.0, 0.68, u_rain_light) * mix(1.0, 0.25, u_rain_heavy);
            water_col += vec3(0.72, 0.86, 1.04) * (glint * 0.55 + moon_col * 0.26) * moon_dim;

            // Warm left Torch reflection on lake (smoothly fades out before horizon!)
            float t_rx = abs(uv.x - torch_pos.x + wN.x * 0.16);
            float t_ry = max(0.0, torch_pos.y - uv.y);
            water_col += torch_col * exp(-pow(t_rx * 20.0, 2.0)) * exp(-t_ry * 10.5) * (0.48 + 0.52 * ripple_spark) * 0.42 * torch_power * refl_horiz_fade;

            // Warm shimmering right Christmas Tree lantern reflection on lake (fades smoothly before horizon!)
            if (u_show_christmas_tree > 0.5) {
                float xc = x_orig.x + x_size.x * 0.50;
                float x_rx = abs(uv.x - xc + wN.x * 0.22);
                float x_ry = max(0.0, (x_orig.y + x_size.y * 0.45) - uv.y);
                float xr = exp(-pow(x_rx * 13.0, 2.0)) * exp(-x_ry * 5.8) * (0.48 + 0.52 * ripple_spark) * refl_horiz_fade;
                water_col += vec3(1.0, 0.68, 0.26) * xr * 0.30;
                water_col += vec3(0.95, 0.22, 0.20) * exp(-pow(abs(uv.x - (xc - 0.025) + wN.x * 0.22) * 26.0, 2.0)) * exp(-x_ry * 7.0) * 0.16 * ripple_spark * refl_horiz_fade;
                water_col += vec3(0.22, 0.90, 0.48) * exp(-pow(abs(uv.x - (xc + 0.022) + wN.x * 0.22) * 28.0, 2.0)) * exp(-x_ry * 7.5) * 0.12 * ripple_spark * refl_horiz_fade;
            }

            if (u_lightning > 0.002) {
                float lx = abs(uv.x - u_lightning_pos.x + wN.x * 0.20);
                water_col += vec3(0.40, 0.56, 0.88) * exp(-pow(lx * 7.5, 2.0)) * exp(-y_dist * 3.0) * u_lightning * 1.3 * refl_horiz_fade;
            }

            water_col *= (0.86 + 0.14 * smoothstep(0.0, 0.020, y_dist));

            // Tightened seamless atmospheric 5-tap blur horizon blend (keeps lower mountain slopes crisp!)
            float h_blend = smoothstep(horizon_y - 0.009, horizon_y + 0.004, uv.y);
            col = mix(water_col, sky_col, h_blend);

            float h_band = 1.0 - smoothstep(0.0, 0.011, abs(uv.y - horizon_y));
            if (h_band > 0.001) {
                vec2 hb_off = vec2(0.0, 0.0030);
                vec3 sky_blur = (
                    sky_col * 0.30 +
                    texture(u_scene_tex, clamp(uv + hb_off, 0.002, 0.998)).rgb * 0.22 +
                    texture(u_scene_tex, clamp(uv - hb_off, 0.002, 0.998)).rgb * 0.22 +
                    texture(u_scene_tex, clamp(uv + hb_off * 2.1, 0.002, 0.998)).rgb * 0.13 +
                    texture(u_scene_tex, clamp(uv - hb_off * 2.1, 0.002, 0.998)).rgb * 0.13
                ) / u_hdr_scale;
                col = mix(col, sky_blur, h_band * 0.52);
            }
        }

        // Distant Terraced Alpine Valley Town (Shifted Left, +25% Larger, Nestled Inside Mountain Slope!)
        if (u_show_distant_town > 0.5) {
            vec2 h_size = vec2(0.133 / max(0.75, aspect / 1.7778), 0.038);
            vec2 h_orig = vec2(0.168 - u_parallax.x * 0.013, horizon_y + 0.0035);
            float h_vis = (1.0 - u_fog_amt * 0.52) * (1.0 - u_rain_heavy * 0.45) * (1.0 - u_snow_amt * 0.12);
            vec2 h_uv = (uv - h_orig) / h_size;

            // Sample exact mountain ridge height so town is strictly embedded inside the mountain silhouette!
            float m_u1 = fract(uv.x + u_parallax.x * 0.010);
            float m_u2 = fract(uv.x + u_parallax.x * 0.015);
            float top1 = horizon_y + texture(u_mountain_tex, vec2(m_u1, 0.125)).g / 5.0;
            float top2 = horizon_y + texture(u_mountain_tex, vec2(m_u2, 0.125)).b / 5.0;
            float m_mask = smoothstep(max(top1, top2) + 0.001, max(top1, top2) - 0.005, uv.y);

            // Warm snow-valley bounce light illuminating the snowy mountain slope pocket around the chalets!
            if (h_uv.x > -0.20 && h_uv.x < 1.20 && h_uv.y > -0.25 && h_uv.y < 1.35) {
                float vg = exp(-length((h_uv - vec2(0.50, 0.32)) * vec2(1.15, 1.85)) * 2.5);
                col += vec3(1.00, 0.66, 0.28) * vg * (0.045 + 0.035 * u_snow_amt) * m_mask * h_vis;
            }

            if (h_uv.x >= 0.0 && h_uv.x <= 1.0 && h_uv.y >= 0.0 && h_uv.y <= 1.0) {
                vec4 ht = texture(u_hamlet_tex, h_uv);
                if (ht.a > 0.02 && m_mask > 0.01) {
                    vec3 haze_col = mix(vec3(0.028, 0.048, 0.086), vec3(0.056, 0.088, 0.138), u_snow_amt) * mix(1.0, 0.55, u_rain_heavy);
                    vec3 roof_snow = vec3(0.32, 0.44, 0.62) * ht.g * (0.35 + 0.65 * u_snow_amt);
                    vec3 sil_base = mix(sky_col, vec3(ht.r * 0.28, ht.r * 0.26, ht.r * 0.32), 0.58) + roof_snow * 0.42;
                    vec3 sil_col = mix(sil_base, haze_col, clamp(mix(0.42, 0.68, max(u_fog_amt, u_snow_amt * 0.35)), 0.40, 0.78));
                    col = mix(col, sil_col, ht.a * 0.68 * m_mask);

                    if (ht.b > 0.02) {
                        float wid = floor(h_uv.x * 52.0) + floor(h_uv.y * 20.0) * 59.0;
                        float live = 0.78 + 0.22 * sin(u_time * (0.18 + hash11(wid) * 0.25) + wid * 2.1);
                        live *= (0.93 + 0.07 * sin(u_time * 3.4 + wid * 5.7));
                        vec3 win_col = mix(vec3(1.00, 0.58, 0.20), vec3(1.00, 0.78, 0.42), hash11(wid + 9.3));
                        col += win_col * pow(ht.b, 1.08) * live * h_vis * m_mask * 1.15;
                    }
                }
            } else if (uv.y < horizon_y && uv.y > horizon_y - 0.058) {
                float y_dist = horizon_y - uv.y;
                vec2 r_huv = vec2((uv.x + wN.x * 0.048 - h_orig.x) / h_size.x, (y_dist * 0.82 + wN.y * 0.012) / h_size.y);
                if (r_huv.x >= -0.04 && r_huv.x <= 1.04 && r_huv.y >= 0.0 && r_huv.y <= 1.0) {
                    float eb = (
                        texture(u_hamlet_tex, clamp(r_huv, 0.0, 1.0)).b * 0.44 +
                        texture(u_hamlet_tex, clamp(r_huv + vec2(0.014, 0.0), 0.0, 1.0)).b * 0.28 +
                        texture(u_hamlet_tex, clamp(r_huv - vec2(0.014, 0.0), 0.0, 1.0)).b * 0.28
                    );
                    if (eb > 0.01) {
                        float r_fade = exp(-y_dist * 56.0) * smoothstep(0.0, 0.004, y_dist);
                        float shimmer = 0.65 + 0.35 * sin(wN.y * 145.0 + u_time * 1.8);
                        col += vec3(1.00, 0.68, 0.30) * eb * r_fade * shimmer * h_vis * 0.50;
                    }
                }
            }
        }

        // Horizon Mist
        col += compute_horizon_mist(uv, u_time, aspect, horizon_y);

        // Subtle dreamy mist veil during weather transitions
        if (u_transition_blur > 0.001) {
            col = mix(col, vec3(0.06, 0.11, 0.20), u_transition_blur * 0.10);
        }

        // Bioluminescent Fireflies & Reflections
        if (u_show_fireflies > 0.5) {
            vec2 fpos[12]; float fbr[12]; vec3 fcol[12];
            eval_fireflies(u_time, aspect, fpos, fbr, fcol);
            for (int i = 0; i < 12; ++i) {
                if (fbr[i] > 0.01) {
                    float d = length((uv - fpos[i]) * vec2(aspect, 1.0));
                    col += fcol[i] * (smoothstep(0.0024, 0.0, d) * 2.1 + exp(-d * 95.0) * 0.62 + exp(-d * 28.0) * 0.11) * fbr[i];
                    if (uv.y < horizon_y) {
                        vec2 rp = vec2(fpos[i].x + wN.x * 0.08, horizon_y - (fpos[i].y - horizon_y) * 0.85 + wN.y * 0.06);
                        if (rp.y < horizon_y) {
                            float rd = length((uv - rp) * vec2(aspect, 1.0));
                            col += fcol[i] * (exp(-rd * 80.0) * 0.42 + exp(-rd * 22.0) * 0.10) * fbr[i];
                        }
                    }
                }
            }
        }

        // Leaves, Rain & Depth Zone 2: Midground Lake Snow (OCCLUDED behind foreground pines & Christmas tree!)
        vec4 leaves = compute_leaves(uv, u_time, aspect);
        if (leaves.a > 0.01) col = mix(col, leaves.rgb, leaves.a);
        col += compute_rain(uv, u_time, aspect, torch_pos, torch_col);

        vec2 x_center = x_orig + x_size * 0.50;
        vec3 s_light = vec3(0.0);
        if (u_snow_amt > 0.005) {
            s_light = snow_light_color(uv, aspect, sky_col, moon_pos, torch_pos, torch_col, torch_power, x_center);
            float mid_snow =
                eval_snow_layer(uv, u_time, aspect, 34.9, 0.032, 0.072, 0.24, 4.1, 1.30) * 0.52 +
                eval_snow_layer(uv, u_time, aspect, 24.1, 0.044, 0.088, 0.18, 7.7, 1.30) * 0.60 +
                eval_snow_layer(uv, u_time, aspect, 16.7, 0.058, 0.106, 0.12, 11.3, 1.40) * 0.66;
            col += s_light * min(1.18, mid_snow) * u_snow_amt;
        }

        // Subtle feathered shallow-water darkening skirt strictly along shoreline banks (NO halo on torch or rock!)
        if (uv.y < horizon_y) {
            float l_near = 0.0;
            if (left_uv.x > -0.02 && left_uv.x < 1.02 && left_uv.y > -0.02 && left_uv.y < 0.23) {
                l_near = (
                    texture(u_fg_left_albedo, clamp(left_uv + vec2( 0.008,  0.0), 0.0, 1.0)).a +
                    texture(u_fg_left_albedo, clamp(left_uv + vec2(-0.008,  0.0), 0.0, 1.0)).a +
                    texture(u_fg_left_albedo, clamp(left_uv + vec2( 0.0,  0.010), 0.0, 1.0)).a +
                    texture(u_fg_left_albedo, clamp(left_uv + vec2( 0.0, -0.010), 0.0, 1.0)).a
                ) * 0.25 * smoothstep(0.23, 0.14, left_uv.y);
            }
            float r_near = 0.0;
            if (right_uv.x > -0.02 && right_uv.x < 1.02 && right_uv.y > -0.02 && right_uv.y < 0.24) {
                r_near = (
                    texture(u_fg_right_albedo, clamp(right_uv + vec2( 0.008,  0.0), 0.0, 1.0)).a +
                    texture(u_fg_right_albedo, clamp(right_uv + vec2(-0.008,  0.0), 0.0, 1.0)).a +
                    texture(u_fg_right_albedo, clamp(right_uv + vec2( 0.0,  0.010), 0.0, 1.0)).a +
                    texture(u_fg_right_albedo, clamp(right_uv + vec2( 0.0, -0.010), 0.0, 1.0)).a
                ) * 0.25 * smoothstep(0.24, 0.14, right_uv.y);
            }
            float shore_wet = clamp(max(l_near, r_near), 0.0, 1.0);
            col *= (1.0 - shore_wet * 0.20);
        }

        // Left & Right Overscan Foreground Shores & Evergreens (with optical edge light-wrap)
        vec4 fg_l = sample_and_shade_fg(u_fg_left_albedo, u_fg_left_data, left_uv, uv, aspect, torch_pos, torch_col, torch_power, hard_weather, 1.0, col);
        if (fg_l.a > 0.01) col = mix(col, fg_l.rgb, fg_l.a);

        vec4 fg_r = sample_and_shade_fg(u_fg_right_albedo, u_fg_right_data, right_uv, uv, aspect, torch_pos, torch_col, torch_power, hard_weather, 0.0, col);
        if (fg_r.a > 0.01) {
            if (u_show_christmas_tree > 0.5) {
                // Soft contact shadow directly under Christmas Tree trunk so it sits grounded on peninsula
                vec2 trunk_base = vec2(x_orig.x + x_size.x * 0.50, x_orig.y + x_size.y * 0.035);
                fg_r.rgb *= mix(0.22, 1.0, smoothstep(0.0, 0.028, length((uv - trunk_base) * vec2(aspect, 2.2))));
                // Subtle warm lantern bounce spilling onto right-shore rocks, snow & grass under Christmas Tree!
                vec2 x_base = vec2(x_orig.x + x_size.x * 0.50, x_orig.y + x_size.y * 0.12);
                float dx = length((uv - x_base) * vec2(aspect, 1.0));
                fg_r.rgb += vec3(1.0, 0.65, 0.22) * exp(-dx * 10.5) * 0.26;
            }
            col = mix(col, fg_r.rgb, fg_r.a);
        }

        // Photorealistic Decorated Christmas Tree with crisp additive Glowing Lanterns & Fairy Lights
        vec3 xmas_fx = vec3(0.0);
        vec4 xmas = render_christmas_tree(uv, x_orig, x_size, aspect, u_time, mid_pulse, col, xmas_fx);
        if (xmas.a > 0.01) {
            col = mix(col, xmas.rgb, xmas.a);
        }
        col += xmas_fx;

        // Live GPU Torch Flame & Rising Embers
        col += compute_torch_flame(uv, torch_pos, u_time, aspect, hard_weather, mid_pulse);

        // Depth Zone 3: Sparse Out-of-Focus Near-Camera Snow Bokeh (whisper-soft, never plastered on top!)
        if (u_snow_amt > 0.005) {
            float near_snow = eval_snow_layer(uv, u_time, aspect, 11.3, 0.072, 0.126, 0.08, 17.9, 1.55);
            if (near_snow > 0.002) {
                col += (s_light * 0.85 + vec3(0.06, 0.08, 0.12)) * near_snow * 0.56 * u_snow_amt;
            }
        }

        fragColor = vec4(col * u_hdr_scale, 1.0);
    }`;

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

    const BLUR_FS = `#version 300 es
    precision highp float;
    in vec2 v_uv;
    out vec4 fragColor;
    uniform sampler2D u_tex;
    uniform vec2 u_dir;
    void main() {
        vec3 sum = texture(u_tex, v_uv).rgb * 0.227027;
        sum += texture(u_tex, v_uv + u_dir * 1.384615).rgb * 0.316216;
        sum += texture(u_tex, v_uv - u_dir * 1.384615).rgb * 0.316216;
        sum += texture(u_tex, v_uv + u_dir * 3.230769).rgb * 0.070270;
        sum += texture(u_tex, v_uv - u_dir * 3.230769).rgb * 0.070270;
        fragColor = vec4(sum, 1.0);
    }`;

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
    uniform float u_transition_blur;

    vec3 aces_tonemap(vec3 x) {
        return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
    }

    void main() {
        vec3 main_c = texture(u_main_tex, v_uv).rgb / u_hdr_scale;
        // Subtle soft-focus optical blur during active weather transitions
        if (u_transition_blur > 0.002) {
            float rad = u_transition_blur * 0.0042;
            vec3 soft = (
                texture(u_main_tex, clamp(v_uv + vec2( rad,  0.0), 0.001, 0.999)).rgb +
                texture(u_main_tex, clamp(v_uv + vec2(-rad,  0.0), 0.001, 0.999)).rgb +
                texture(u_main_tex, clamp(v_uv + vec2( 0.0,  rad * 1.4), 0.001, 0.999)).rgb +
                texture(u_main_tex, clamp(v_uv + vec2( 0.0, -rad * 1.4), 0.001, 0.999)).rgb
            ) * 0.25 / u_hdr_scale;
            main_c = mix(main_c, soft, u_transition_blur * 0.65);
        }
        vec3 b_a = texture(u_bloom_a, v_uv).rgb / u_hdr_scale;
        vec3 b_b = texture(u_bloom_b, v_uv).rgb / u_hdr_scale;
        float bloom_s = u_bloom_strength + u_transition_blur * 0.14;
        vec3 hdr = main_c + (b_a * 0.55 + b_b * 0.45) * bloom_s;
        vec3 mapped = pow(max(vec3(0.0), aces_tonemap(hdr * 1.18)), vec3(1.0 / 1.08));
        vec2 vd = v_uv - 0.5;
        mapped *= clamp(1.0 - dot(vd, vd) * 0.36, 0.74, 1.0);
        float dither = (texture(u_cloud_tex, v_uv * 6.5).a - 0.5) * (1.2 / 255.0);
        fragColor = vec4(clamp(mapped + dither, 0.0, 1.0), 1.0);
    }`;

    window.NightSkyShaders = { FULLSCREEN_VS, SKY_MOUNTAIN_FS, COMPOSITE_FS, BLOOM_EXTRACT_FS, BLUR_FS, FINAL_FS };
})();
