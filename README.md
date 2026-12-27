# 🌌 Night Sky — Aurora Borealis & Mountain Lake (v2.4)
### Cinematic Multi-Pass WebGL 2.0 Wallpaper Engine Experience & Live Web Demo

[![Live Web Demo](https://img.shields.io/badge/🌐%20Live%20Demo-Run%20in%20Browser-success?style=for-the-badge&logo=googlechrome&logoColor=white)](https://seterneus.github.io/night-sky-wallpaper-engine/)
[![Steam Workshop](https://img.shields.io/badge/Steam%20Workshop-Subscribe-1b2838?style=for-the-badge&logo=steam&logoColor=white)](https://steamcommunity.com/sharedfiles/filedetails/?id=3783228836)
[![License: Proprietary](https://img.shields.io/badge/License-All%20Rights%20Reserved-red.svg)](LICENSE)

![Wallpaper Preview](preview.jpg)

A real-time, multi-pass WebGL 2.0 alpine night lake environment crafted for Wallpaper Engine and web browsers. v2.0 brings a complete visual evolution — featuring sculpted volumetric moonlit clouds, tall sweeping Aurora Borealis curtains, 4-layer 3D-shaded mountain ranges separated by misty valley depth, perspective-correct lake reflections, normal-mapped swaying foreground evergreens and rocky shores lit by a live flickering torch, real-time **Music Sync**, astronomical **Moon Phases**, dynamic weather cycles, wildlife, and 16 authentic recorded nature soundscapes.

---

## 🌐 Instant Live Web Demo

👉 **[Launch Live Web Demo (GitHub Pages)](https://seterneus.github.io/night-sky-wallpaper-engine/)**  
*(Works on Windows, macOS, Linux, iPhone, iPad, and Android — zero external dependencies)*

---

## ✨ What's New in v2.4 (Physical Turbulent Snowfall & Terraced Alpine Valley Village)

* **❄️ True Independent, Multi-Depth Turbulent Snowfall**:
  * Replaced the locked-sheet grid snow with **6 incommensurable sublayers** using **3-neighbor cross-track weaving**, per-track independent fall velocities (`0.66×–1.42×`) so flakes naturally overtake each other, individual flutter phases, and a 2D turbulent eddy field.
  * **3D depth occlusion**: distant misty valley snow falls behind nearer mountain foothills; midground lake snow falls behind the foreground pines, torch, and Christmas tree; only a sparse whisper-soft foreground bokeh layer drifts in front.
  * Local nocturnal light scattering softly illuminates snowflakes near the warm torch, glowing Christmas tree, and moon while keeping dark corners quiet and natural.
* **🏔️ Mountain-Embedded Terraced Alpine Valley Village** *(toggleable via `[D]` or `show_distant_town`)*:
  * Enlarged by **+25%**, shifted left into the snowy mountain valley bowl, and rebuilt into **3 staggered hillside tiers** (no flat bar on the water!) with snow-blanketed pitched chalets, a slender chapel spire, scattered alpine conifers, winding lane lamps, warm snow-valley bounce light, and delicate far-lake reflections.

---

## ✨ What's New in v2.3 (Blackbody Starfield, Living Snow, Drifting Clouds & Nordic Fjord Hamlet)

* **✨ Crisp Pinpoint Blackbody Starfield**:
  * Restyled stars with razor-sharp pixel-space Airy cores, subtle 4-point diamond diffraction glints on brighter stars, and realistic Planck Blackbody stellar temperatures (ice-blue, silver-white, champagne-gold, soft peach-amber, and rose-ember), naturally veiled behind bright aurora curtains.
* **❄️ Unified-Tempo, Shifting-Angle Snowfall**:
  * All snow depth layers now fall at a calm, cohesive tempo from top to bottom with zero cell popping, shaped as soft translucent tilted bokeh ice crystals so snow and stars never look alike.
  * Wind angle smoothly breathes between **left-to-right (`↘`)**, **straight down (`↓`)**, and **right-to-left (`↙`)**.
  * **Falling Autumn Leaves** are now **off by default** for the winter theme (still toggleable via Wallpaper Engine).
* **☁️ Continuously Drifting High Clouds**:
  * Replaced fixed cloud shelf masks with horizontally periodic multi-altitude cloud banks so upper-sky clouds visibly glide and billow across the night sky.
* **🏘️ Distant Nordic Fjord Hamlet** *(toggleable via `[D]` or Wallpaper Engine `show_distant_town`)*:
  * A quiet, Lofoten/Tromsø-style coastal hamlet tucked into the **center-left mountain cove**, featuring tiny snow-capped cabins, a slender chapel spire, waterfront pier, foothill conifers, ~20 subtle warm amber lights, and gently rippled far-water reflections.

---

## ✨ What's New in v2.2 (Winter Snow, Smooth Transitions & Real Christmas Audio)

* **❄️ Default `Winter Snowfall` + `Arctic Cyan` Theme (Bright 85%)**:
  * Opens directly into a serene snowy alpine night framed by bright continuous **Arctic Cyan** Aurora Borealis curtains above snow-blanketed mountains.
* **🌲 Lush Winter Snow on Every Tree, Bush, Rock & Bank**:
  * Organic snow cushions rest naturally across all left and right evergreens, the decorated Christmas tree boughs (preserving red ornaments & colorful lights), shore bushes, boulders, grass tips, and upper banks.
* **🌊 Seamless Spatial & Temporal Optical Transitions**:
  * Eliminated hard shoreline, horizon, mountain-ridge, and trunk-base edges using smooth bezier shorelines with 2-stage blurred shallow-water skirts, 5-tap atmospheric horizon mist blending, Gaussian-filtered distant mountain silhouettes, optical foliage light-wrap, and a subtle dreamy soft-focus mist blur during weather crossfades.
* **🔔 Real Recorded Christmas Soundscape** *(toggleable via `🔔 Xmas Audio` button or Wallpaper Engine `christmas_sounds` property)*:
  * Authentic studio-recorded **Wooden Christmas Music Box** loop, occasional **bell tree chimes**, and **sleigh bells** synchronized to Santa's sleigh flights — layered seamlessly with the 15 existing recorded nature soundscapes.

---

## ✨ What's New in v2.1 (Christmas & Visual Refinement Update)

* **🎄 Photorealistic Christmas Tree with Glowing Lanterns & Lights** *(toggleable via `[X]` or Wallpaper Engine)*:
  * Matted nocturnal alpine spruce placed on the right rocky shore, swaying gently with wind and lightly dusted with snow during winter snowfall.
  * Real-time GLSL animated swaying warm golden **hanging lanterns**, twinkling multi-colored **holiday fairy lights** (gold, ruby red, emerald, warm white, ice blue), radiant **golden star topper**, branch glow, and shimmering colorful **lake reflections**.
* **🎅 Distant Flying Santa Sleigh & Reindeer** *(toggleable via Wallpaper Engine, instant trigger `[C]`)*:
  * Animated 4-frame galloping reindeer team pulling Santa's vintage sleigh across the far sky every 45–85s, complete with Rudolph's tiny red pinpoint nose, sleigh lantern, and a fading curved **golden stardust trail**.
* **🖱️ Seamless Full-Overscan Mouse Depth Parallax**:
  * Expanded offscreen forest & rocky shoreline bleed margins on both left and right edges, plus horizontally periodic `gl.REPEAT` distant mountains — zero empty edge gaps or flat clamping shelves at extreme mouse angles.
* **🌕 Natural Moon, High Soft Clouds & Distant Horizon**:
  * Removed the circular 22° moon halo ring and circular cloud cutout for a pure, smooth natural radial lunar glow.
  * Raised clouds gracefully into the upper sky (`y = 0.68–0.96`) and lowered the distant alpine mountain horizon across the wide lake.
* **🌊 Silky Organic Perspective Lake Water**:
  * Phase-warped multi-directional analytical ripples replacing coarse noise patches, with smooth Fresnel reflections, warm torch reflection, shimmering moonlight path, and Christmas lantern reflections.
* **❄️ Refined Winter Snow**:
  * Warm cozy golden-orange torch stays warm during snowfall (Void-Purple surge triggers exclusively during heavy thunderstorms); subtle snow dusting rests naturally on upward-facing pine bough tops and rock crests.

---

## ✨ Key Features (v2.0 Architecture)

* **🎬 Multi-Pass HDR WebGL 2.0 Pipeline (`js/textures.js`, `js/shaders.js`, `js/engine.js`)**:
  * Dedicated HDR scene pass, perspective lake & foreground composite pass, half/quarter-res separable Gaussian bloom, **ACES Filmic tone mapping**, subtle vignette, and anti-banding micro-dither.
  * Safe `RGBA16F` half-float detection with automatic `RGBA8` fallback for maximum GPU compatibility.
  * **Quality Presets** (*Ultra*, *High*, *Balanced*) and Wallpaper Engine FPS limiter support (`applyGeneralProperties`).
* **🌌 Volumetric Sky, Aurora & Lunar Atmosphere**:
  * Procedural **Full / Crescent / Gibbous / Real-Time Astronomical Moon** with cratered basaltic maria basins, delicate **22° circular lunar halo**, and seamless phase masking.
  * Sweeping vertical **Aurora Borealis curtains** rendered *behind* domain-warped, light-marched stratocumulus clouds with silver-lined moonlit rims and subtle aurora underglow.
  * Multi-layer twinkling starfield with a 4-point diffraction hero star and autonomous shooting stars.
* **🏔️ 4-Layer 3D-Shaded Alpine Peaks**:
  * Pre-baked asymmetric 2048px alpine heightfields with smooth broad slope normals, diagonal rocky ridge relief, dynamic snow accumulation, and steel-blue valley mist separation.
* **🌊 Perspective-Correct Lake Reflections**:
  * Multi-scale scrolling wind wavelets, microfacet specular moonlight sparkle path, emerald/violet aurora water reflection pool, warm torch water reflection, and flat perspective-foreshortened raindrop ripple rings.
* **🌲 Normal-Mapped, Wind-Animated Foreground**:
  * Procedural high-resolution left and right rocky peninsulas with jagged shore ledges, boulders, wild grass tufts, reeds, bushes, and 4 organic multi-tiered evergreen spruces.
  * GPU wind sway driven by per-pixel sway masks, warm flickering orange torch point lighting (optional **Void-Purple Torch Surge** in storms/snow), cool moonlight rim lighting, and dynamic snow dusting.
* **🎵 Real-Time Music Sync (Wallpaper Engine Audio Listener)**:
  * **Atmospheric Sync**: Bass breathes into aurora curtains & lake shimmer, mids warm the torch & embers, highs sparkle stars & fireflies.
  * **Aurora Sky Spectrum**: Smoothed 64-band FFT flows organically across the Northern Lights curtains and reflects on the lake.
  * Configurable **Sensitivity slider** and a built-in **Music Sync Demo** button for previewing in regular browsers.
* **🖱️ Subtle Mouse Depth Parallax**:
  * Smoothly damped toggleable depth shift between sky/aurora, mountain layers, water, and foreground shores.

---

## ⛅ Preserved Dynamic Systems

* **6 Weather States + Auto Cycle (180–250s, 10s smooth crossfades)**: *Clear Starry Night*, *Gentle Mountain Breeze*, *Light Rain & Drizzle*, *Thunderstorm & Lightning*, *Winter Snowfall*, and *Lake Mist & Fog*.
* **Bioluminescent Fireflies**: 12 fireflies (4 orbiting golden/emerald pairs + 4 solitary shoreline fireflies) with lake reflections *(toggleable)*.
* **Articulated Flying Owl Silhouette**: Periodic nocturnal flights with realistic flap-glide cycles and distant owl calls *(toggleable)*.
* **Falling Autumn Leaves & Shooting Stars**: Toggleable organic ambient events.
* **16 Real Recorded Nature Audio Tracks**: Layered campfire crackle, lake water lap, alpine wind, light rain, heavy storm, snow, crickets, 3 thunder claps, and 5 owl calls.
* **Minimalist High-DPI Clock & Date**: Crisp top-right display *(toggleable)*.

---

## 🎮 Keyboard Controls

| Key | Action |
| :---: | :--- |
| **`1` – `6`** | Select Weather: Clear / Breeze / Light Rain / Storm / Snow / Fog |
| **`A` / Space** | Toggle **Auto Weather Cycle** (180–250s) |
| **`T`** | Cycle **Aurora Intensity** (Off → Soft → Moderate → Bright → Auto Bloom) |
| **`N`** | Cycle **Aurora Color Palette** (Emerald → Purple/Violet → Arctic Cyan) |
| **`P`** | Cycle **Moon Phase** (Full → Crescent → Gibbous → Real-Time) |
| **`V`** | Cycle **Music Sync Mode** (Off → Atmospheric → Sky Spectrum) |
| **`Q`** | Cycle **Render Quality** (Balanced → High → Ultra) |
| **`S`** | Trigger instant **Shooting Star** |
| **`O`** | Trigger instant **Flying Owl** |
| **`C`** | Trigger instant **Santa Sleigh & Reindeer** |
| **`X`** | Toggle **Christmas Tree & Lanterns** |
| **`D`** | Toggle **Distant Mountain Cove Village Lights** |
| **`M`** | **Mute / Unmute** Nature Audio |
| **`B` / `H`** | Toggle Onscreen Controls Panel |

---

## ⚙️ Wallpaper Engine Properties

All options are exposed natively in Wallpaper Engine:
* Show Onscreen Control Buttons & Show Clock/Date
* Weather Atmosphere (`auto`, `clear`, `breeze`, `light_rain`, `heavy_rain`, `snow`, `fog`)
* Aurora Borealis Mode & Color Palette
* Moon Phase (`full`, `crescent`, `gibbous`, `realtime`)
* Music Sync Mode (`atmospheric`, `spectrum`, `off`) & Sensitivity (`0.0–2.0`)
* Render Quality Preset (`ultra`, `high`, `balanced`)
* Mouse Depth Parallax, Void-Purple Torch Surge, Bioluminescent Fireflies, Falling Leaves, Shooting Stars, Flying Owl, and Nature Audio toggles

---

## 🛡️ Copyright, License & Audio Credits

Copyright &copy; 2026 **Samandar Abdullaev Sobirovich**. All Rights Reserved.  
See [LICENSE](LICENSE) for full terms.

### Christmas Audio Credits (Creative Commons / Public Domain)
* **Wooden Christmas Music Box** (`assets/audio/christmas_music_box.ogg`) — by **Mark Robotham** via Wikimedia Commons, licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
* **Bristol Chimes** (`assets/audio/christmas_chimes.ogg`) — via Wikimedia Commons, licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
* **Sleigh Bells** (`assets/audio/sleigh_bells.wav`) — recorded with an AKG C414 microphone, via Wikimedia Commons, [CC0 1.0 Public Domain](https://creativecommons.org/publicdomain/zero/1.0/).
