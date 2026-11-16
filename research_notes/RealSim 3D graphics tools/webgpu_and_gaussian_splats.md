# WebGPU path for three.js / React Three Fiber and photoreal Gaussian-splat environments (state as of 16 Nov 2026)

Context: RealSim frontend is on three@0.187.0 + @react-three/fiber 9.x (WebGL) + drei 10.7 + @react-three/postprocessing 3.2. A local grep of `frontend/src` (16 Nov 2026) found: ~10 hand-written `THREE.ShaderMaterial` instances (`three/buddy.tsx`, `three/forces.tsx`, `three/environment.tsx` x3, `three/materials.tsx`, `three/motion.tsx` x3, `platform/Figure3D.tsx`); `@react-three/postprocessing` `EffectComposer` + Bloom, ChromaticAberration, DepthOfField, ToneMapping, Vignette, N8AO, SMAA (`three/Stage.tsx`, `three/postfx.tsx`, `platform/Figure3D.tsx`); drei `Environment` with `Lightformer` children, `ContactShadows`, `PerformanceMonitor`, `CameraControls`, `OrbitControls`, `Line`, `Stars`.

## 1. three.js WebGPURenderer + TSL status in r186/r187 (stability, browser support, WebGL2 fallback)

### Takeaway
WebGPURenderer is mature and is where almost all three.js core work now goes (about 80% of r187 core changes), and it falls back to WebGL2 by itself. But the official manual still calls it experimental and recommends WebGLRenderer for pure WebGL2 apps, and r187 shipped with at least one WebGPU regression. WebGPU is on by default in Chrome/Edge (desktop and Android 12+) and Safari 26 (macOS/iOS/iPadOS). Firefox has it only on Windows and Apple Silicon Macs. Global support is about 87%.

### Cited Findings
- Release dates: r182 on 10 Dec 2025, r183 on 18 Feb 2026, r184 on 16 Apr 2026, r185 on 25 Jun 2026 (0.185.1 on 1 Jul), r186 on 8 Sep 2026 (0.186.1 on 24 Sep), r187 on 30 Oct 2026. — [utsubo: Three.js r187 changelog & 2026 releases](https://www.utsubo.com/blog/threejs-2026-what-changed)
- What each release added. r183: `PostProcessing` renamed to `RenderPipeline`, `Clock` deprecated in favour of `Timer`, read-write storage textures in TSL, reversed depth buffer on WebGPURenderer. r184: `compileAsync()` stops blocking rendering on WebGPURenderer, a TSL/node-material compatibility layer on WebGLRenderer, FSR1 and TAAU upscaling nodes, `LightProbeGrid` addon. r185: WebXR on WebGPURenderer, clustered (Forward+) lighting. r186: Gaussian splatting addon, `SunLight` addon with cascaded shadow maps, `compileComputeAsync()`. r187: PMREM rebuilt on cube render targets, EON rough diffuse BRDF, depth-only render targets in WebGPURenderer. — [utsubo](https://www.utsubo.com/blog/threejs-2026-what-changed)
- In r187, about 80% of changed core lines were in the WebGPU renderer and TSL code paths. About half of the change was a rebuild of environment-map pre-filtering. — [note.com / A COURTYARD analysis](https://note.com/a_courtyard/n/n31706078d140?hl=en); [sirocco18.jp](https://sirocco18.jp/journal/en/threejs-r187.html)
- The r187 milestone adds StandardDrawingPipeline, MeshletDrawingPipeline and VisibilityBufferDrawingPipeline (#35191). — [r187 milestone, GitHub](https://github.com/mrdoob/three.js/milestone/100?closed=1)
- Known r187 regression: two overlapping `WebGPURenderer.compileAsync()` calls both resolve in 0.186.0, but in 0.187.0 one rejects with a TypeError. — [three.js issue #35315](https://github.com/mrdoob/three.js/issues/35315)
- Entry points: `three/webgpu` and `three/tsl` have existed since r171 (29 Nov 2024). Importing plain `three` gives the WebGL build, which has no WebGPURenderer. — [utsubo](https://www.utsubo.com/blog/threejs-2026-what-changed); [BimAnt](https://bimant.com/blog/threejs-r187-browser-3d-tooling-gap/)
- Fallback: when WebGPU is unavailable, WebGPURenderer falls back to WebGL2 automatically. Check `renderer.backend.isWebGPUBackend` after `init()`; `renderer.isWebGPURenderer` is true on both backends. If neither backend works, `init()` rejects, and a static poster is the recommended fallback. — [utsubo migration guide (updated 24 Sep 2026)](https://www.utsubo.com/blog/webgpu-threejs-migration-guide)
- Stability, conflicting sources. utsubo calls WebGPU "production-ready" for "most projects" ([utsubo r187](https://www.utsubo.com/blog/threejs-2026-what-changed)). The same author notes that the official three.js manual still describes WebGPURenderer as experimental and calls WebGLRenderer "the recommended choice for pure WebGL 2 applications" ([utsubo migration guide](https://www.utsubo.com/blog/webgpu-threejs-migration-guide)).
- Performance: WebGPU is not always faster, and forum reports describe scenes running slower on WebGPURenderer. Gains are most likely with many draw calls, compute-heavy work and post-processing chains. It does not help when the bottleneck is texture uploads, asset size or shader compile time. — [utsubo migration guide](https://www.utsubo.com/blog/webgpu-threejs-migration-guide)
- Browser support, with WebGPU on by default:
  - Chrome/Edge desktop: since v113 on Windows, macOS and ChromeOS. Linux since v144 (Intel) and v147 (NVIDIA on Wayland).
  - Chrome Android: since v121 on Android 12+ (ARM, Qualcomm or Intel GPUs).
  - Firefox: since v141 on Windows, v145 on macOS 26 Apple Silicon, all Apple Silicon Macs since v147. Intel Macs, Linux and Android still need a flag.
  - Safari: since v26 (Sep 2025) on macOS, iOS, iPadOS and visionOS.
  - Global support about 87% per caniuse (Aug 2026).
  - Sources: [utsubo r187](https://www.utsubo.com/blog/threejs-2026-what-changed); [utsubo migration guide](https://www.utsubo.com/blog/webgpu-threejs-migration-guide)
- There are 230 WebGPU examples out of 600+ official examples (counted Sep 2026). — [utsubo](https://www.utsubo.com/blog/threejs-2026-what-changed)

### Inferences
- Everyone without WebGPU (Firefox on Linux/Android, older iOS before 26, older Android) still gets a picture through the WebGL2 backend, so a migration does not lock out the roughly 13% without WebGPU. Compute-heavy features (workgroup memory, atomics) do not run on that backend, though, so those users would need a reduced path.
- The steady API churn (renames in r183, r186 and r187, plus the compileAsync regression) means a WebGPU code path needs version pinning and a smoke test on every three.js bump.

### Gaps
- I did not read the official GitHub release notes for r186/r187 directly. The details above come from secondary changelog summaries (utsubo, note.com) plus the GitHub milestone and issue pages.
- I did not confirm the exact current wording of the official manual's "experimental" label. It comes second-hand via utsubo.

## 2. React Three Fiber v10 status, and WebGPU with R3F v9 (what breaks)

### Takeaway
R3F v10 is still alpha. The latest is v10.0.0-alpha.6 "Going WebGPU First" (17 Oct 2026); there is no beta or stable date. Stable is v9.8.2 (15 Oct 2026). With v9 you can use WebGPURenderer through an async `gl` factory. Moving the RealSim scenes to WebGPU would break all of these: `@react-three/postprocessing` (WebGL-only), every hand-written `ShaderMaterial` (they render blank and need a TSL rewrite), and drei components that patch shaders or use WebGL render targets (`Environment` with children is confirmed broken).

### Cited Findings
- Release history:
  - v10.0.0-alpha.1 (17 Jan 2026): first v10 alpha, supports both WebGLRenderer and WebGPURenderer, `state.gl` becomes `state.renderer`, new scheduler. A Drei 11 alpha was released alongside.
  - v10.0.0-alpha.4 (28 Aug): `useRenderPipeline` replaces `usePostProcessing`; adds `useBuffers`, `useGPUStorage` and a multi-canvas shared renderer; requires three >= 0.185.
  - v10.0.0-alpha.5 (8 Sep): types-only release.
  - v10.0.0-alpha.6 (17 Oct): WebGPU becomes the default renderer.
  - v9.8.2 (15 Oct) is marked "Latest" stable.
  - No stable v10 date is given. The `/webgpu` entry "will be removed in the first beta".
  - Source: [R3F releases](https://github.com/pmndrs/react-three-fiber/releases); [v10.0.0-alpha.6](https://github.com/pmndrs/react-three-fiber/releases/tag/v10.0.0-alpha.6)
- v10 entry points:
  - `@react-three/fiber` uses WebGPURenderer, loaded on demand.
  - `@react-three/fiber/legacy` uses WebGLRenderer, for GLSL and WebGL-only libraries.
  - `@react-three/fiber/webgpu` is deprecated.
  - There is no prop to switch renderers, and passing the `gl` prop to a WebGPU Canvas throws.
  - `renderer={{ forceWebGL: true }}` runs the new renderer on its WebGL2 backend, still with TSL.
  - TSL hooks (`useUniforms`, `useNodes`, `useRenderPipeline`, `useBuffers`, `useGPUStorage`) live in `@react-three/tsl`.
  - Source: [R3F v10 WebGPU overview](https://r3f.docs.pmnd.rs/next/webgpu/overview); [v10 migration guide](https://r3f.docs.pmnd.rs/next/migration/v10)
- v10 and GLSL: "WebGPURenderer can't compile GLSL". A `ShaderMaterial` or `RawShaderMaterial` renders as a blank default material, with a warning in development. The fix is to port the shader to TSL or use `/legacy`. `onBeforeCompile` is WebGL-only. — [R3F v10 WebGPU overview](https://r3f.docs.pmnd.rs/next/webgpu/overview)
- R3F v9 with WebGPU:
  - Pass an async function to the `gl` prop. It receives the default props; construct `WebGPURenderer` with them, `await renderer.init()`, and return it.
  - Call `extend(THREE)` with the `three/webgpu` namespace so node materials work as JSX.
  - With R3F 9.8.0 and r186, expect two harmless warnings: `THREE.Clock` deprecation and `PCFSoftShadowMap` removal. `shadows="percentage"` avoids the second.
  - Source: [utsubo migration guide (24 Sep 2026)](https://www.utsubo.com/blog/webgpu-threejs-migration-guide)
- What breaks on WebGPURenderer, per the same author's tests:
  - drei `Text`: troika patches shaders via `onBeforeCompile`, which crashed the WebGPU pass and drew nothing on WebGL2.
  - drei `Environment` with children: it creates a `WebGLCubeRenderTarget`, which stopped working with WebGPURenderer as of r183; on WebGL2 there were no reflections.
  - `@react-three/postprocessing`: not supported, because it wraps pmndrs/postprocessing, which targets WebGLRenderer.
  - `ShaderMaterial`, `RawShaderMaterial` and `onBeforeCompile`: do not run on either backend of WebGPURenderer.
  - Works: OrbitControls, Html, useGLTF, and Environment with `preset`.
  - Source: [utsubo migration guide](https://www.utsubo.com/blog/webgpu-threejs-migration-guide)
- The guide recommends not migrating when the app already runs well, relies on many custom GLSL shaders or `onBeforeCompile` patches with no TSL port budgeted, or depends on WebGL-only libraries (pmndrs/postprocessing, troika text). — [utsubo migration guide](https://www.utsubo.com/blog/webgpu-threejs-migration-guide)

### Inferences
- RealSim hits several of these blockers. `three/environment.tsx` uses drei `Environment` with `Lightformer` children, which is the confirmed-broken case. There are about 10 GLSL `ShaderMaterial`s (sky dome, platform grid, holo materials, motion trails, Buddy, force arrows). Every post-processing effect goes through `@react-three/postprocessing`.
- I did not verify these drei components on WebGPU: `ContactShadows`, `Stars`, `Line`. Based on how drei builds them (custom GLSL blur, star and line shader materials), they are likely to break too. Treat this as unverified and test it.
- `CameraControls`, `OrbitControls` and `PerformanceMonitor` do not touch shaders, so they should be fine (OrbitControls was confirmed in testing).
- Migrating means at minimum: rewriting every ShaderMaterial in TSL, replacing the EffectComposer chain with a TSL `RenderPipeline`, and swapping drei Environment+Lightformers for a TSL or PMREM equivalent. That is a large rewrite on top of an alpha R3F (if moving to v10) or a hand-wired async `gl` (if staying on v9).

### Gaps
- I found no official compatibility matrix for drei 10.x or drei 11 alpha on WebGPU.
- I found no official pmndrs/postprocessing statement on WebGPU. The "WebGL-only" claim comes from secondary sources: the utsubo guide plus a search summary of other guides.

## 3. Post-processing on WebGPU: three's built-in TSL nodes

### Takeaway
On WebGPU, post-processing runs through three's own `RenderPipeline` (named `PostProcessing` before r183), built from TSL nodes in `three/addons/tsl/display/`. Available nodes include Bloom, FXAA, SMAA, TRAA, GTAO, SSR, DOF, outline and SSGI, plus FSR1/TAAU upscaling (r184). SSGI exists and is still being tuned, with temporal jitter and half-float target fixes through mid-2026.

### Cited Findings
- WebGPU post-processing uses `renderPipeline.render()` in place of the usual render call, with effects built as TSL node graphs. — [three.js manual: Post-Processing with WebGPURenderer](https://threejs.org/manual/en/webgpu-postprocessing.html)
- Nodes in `three/addons/tsl/display/`: BloomNode, FXAANode, SMAANode, TRAANode, GTAONode, SSRNode, depth of field, outline, "and more". `EffectComposer` and pmndrs/postprocessing do not run on WebGPURenderer. — [utsubo migration guide](https://www.utsubo.com/blog/webgpu-threejs-migration-guide)
- `PostProcessing` was renamed `RenderPipeline` in r183. r184 added FSR 1 and TAAU upscaling nodes. — [utsubo](https://www.utsubo.com/blog/threejs-2026-what-changed)
- SSGINode is documented as screen-space global illumination. Presets: Medium (3 slices, 8 steps) and High (4 slices, 12 steps). Import with `import { ssgi } from 'three/addons/tsl/display/SSGINode.js'`; it takes beauty, depth and normal nodes plus the camera. — [threejs.org SSGINode docs](https://threejs.org/docs/pages/SSGINode.html)
- SSGI fixes so far: a rotation fix (PI to 2PI, [PR #31867](https://github.com/mrdoob/three.js/pull/31867)), temporal jitter ([PR #31890](https://github.com/mrdoob/three.js/pull/31890)), and a half-float render target (merged June 2026, [PR #33769](https://gh.mise.run.place/mrdoob/three.js/pull/33769), a GitHub mirror). A PR to reduce ghosting was still open when checked ([PR #32133](https://github.com/mrdoob/three.js/pull/32133)).
- A GTAO / AO example exists: [webgpu_postprocessing_ao](https://threejs.org/examples/webgpu_postprocessing_ao).
- The R3F v10 equivalent is the `useRenderPipeline` hook (per-canvas, with MRT and custom passes). Effects are active while the component is mounted, unless `{ persist: true }`. — [R3F v10 WebGPU overview](https://r3f.docs.pmnd.rs/next/webgpu/overview); [R3F releases](https://github.com/pmndrs/react-three-fiber/releases)
- There is a forum report of grain in the WebGPU BloomNode. — [three.js forum](https://discourse.threejs.org/t/how-to-remove-webgpu-bloomnode-grain/72711)

### Inferences
- Every RealSim effect has a TSL equivalent: Bloom becomes BloomNode, DOF the DOF node, SMAA the SMAA node, N8AO roughly GTAONode, and ToneMapping is a renderer or output setting. Vignette and ChromaticAberration are simple TSL nodes. So nothing visual would be lost by moving, but every effect would have to be rewired.
- SSGI, SSR and TRAA are what WebGPU adds that the current WebGL stack lacks in maintained form. Screen-space GI could make the lab look more grounded (colour bleeding from floor and walls).

### Gaps
- I found no independent quality or performance comparison of three's TSL Bloom/GTAO/SSGI against pmndrs postprocessing or N8AO. A DEV article ran 192 post-processing trials ([DEV](https://dev.to/alicia_lu/threejs-post-processing-192-desktop-trials-beyond-the-fps-counter-4jcl)), but I did not read it.
- I did not confirm whether SSGI, SSR or GTAO are viable on phones. They are screen-space and multi-sample, so they are likely desktop-only quality tiers.

## 4. Visual features WebGPU/TSL would unlock (compute particles, GI, examples)

### Takeaway
The real gain is compute shaders. GPU-resident particle systems with hundreds of thousands to about 1 million particles run in real time: the official example runs 200k, and a public installation ran about 1M. That suits ideal-gas molecules, field-line and flow visualisation, and particle-based fluids. Other gains: SSGI, SSR and TRAA post effects, clustered lighting (many lights), and WebXR on the same renderer.

### Cited Findings
- Compute pattern: `instancedArray` for persistent GPU buffers, `Fn(...)().compute(count)` for the kernel, and `renderer.compute()` inside `setAnimationLoop()` before the render. Draw with `SpriteNodeMaterial` and `positionNode`. Physics can be split into broad-phase, narrow-phase, resolve and integrate passes. Workgroup memory and atomics need the WebGPU backend; the WebGL2 fallback does not have them. — [utsubo migration guide](https://www.utsubo.com/blog/webgpu-threejs-migration-guide)
- The official compute-particles example simulates 200,000 particles. — [utsubo migration guide](https://www.utsubo.com/blog/webgpu-threejs-migration-guide)
- A Hokusai installation at Expo 2025 Osaka simulated about 1 million particles in real time with WebGPU and three.js. — [utsubo](https://www.utsubo.com/blog/threejs-2026-what-changed)
- New in r185: clustered (Forward+) lighting and WebXR on WebGPURenderer. New in r186: SunLight with cascaded shadow maps and `compileComputeAsync()`. — [utsubo](https://www.utsubo.com/blog/threejs-2026-what-changed)
- R3F v10 exposes compute through `useBuffers` / `useGPUStorage` in `@react-three/tsl`. — [R3F v10 WebGPU overview](https://r3f.docs.pmnd.rs/next/webgpu/overview)
- A TSL/WebGPU tutorial resource covers compute particles and TSL patterns. — [Maxime Heckel: Field Guide to TSL and WebGPU](https://blog.maximeheckel.com/posts/field-guide-to-tsl-and-webgpu/)
- Spark Radix's examples include MPM water simulation, done with WebGPU compute alongside splats. — [radiancefields: Spark Radix](https://radiancefields.com/spark-radix-brings-webgpu-splat-rendering-to-threejs)

### Inferences
- Ideas for RealSim:
  - Gas lab: 100k–1M molecules with Maxwell-Boltzmann speeds and wall collisions, run on the GPU.
  - E/B field: particles advected along field lines.
  - Waves: GPU height-field ripple tank.
  - Orbits: many-body sandbox.
- To stay within the project rule that physics is deterministic code that owns every number, GPU compute should only drive visual particles (display-scale ensembles). Values on screen, such as pressure and temperature readouts, should still come from the backend or the deterministic solution, or the GPU kernel should be treated as a visualisation of a validated model. This is my reading of the project rules, not something a source says.
- The current app could get modest particle counts (about 10k–50k) on WebGL with InstancedMesh and CPU updates. The jump to about 1M needs compute.

### Gaps
- I found no published phone benchmarks for three.js compute-particle counts on WebGPU.

## 5. Gaussian splatting: Spark, Spark Radix, three.js native splats; mixing with meshes; formats; sizes; phones

### Takeaway
There are three viable options in Nov 2026:
- **Spark 2.x** (World Labs, MIT, WebGL2 via WebGLRenderer). The most mature: v2.4.0 per the docs CDN, with LOD and streaming since 2.0 (Apr 2026), and support for PLY/SPZ/SPLAT/KSPLAT/SOG/RAD. It works with RealSim's current WebGL stack without migrating.
- **Spark Radix 0.0.1** (experimental, 29 Oct 2026). WebGPU via r186 WebGPURenderer with GPU radix sort, about 1.37x faster than Spark on WebGPU. No LOD yet.
- **three.js native `GaussianSplat` addon** (r186, 8 Sep 2026). Written in TSL; one source says it works only with WebGPURenderer.

Splats do not take part in three.js lighting or shadows. They are baked radiance, so physics objects lit by three.js lights will not match unless the lighting is tuned to the capture.

### Cited Findings
- Spark: open-source 3DGS renderer for three.js by World Labs, MIT licence, npm package `@sparkjsdev/spark`. — [radiancefields: Spark](https://radiancefields.com/platforms/spark); [Spark GitHub](https://github.com/sparkjsdev/spark)
- Spark formats: PLY (including compressed PLY), SPZ, SPLAT, KSPLAT and SOG. It targets WebGL2 ("98%+ WebGL2 support"), can "fuse splat and mesh objects within three.js", sorts multiple splat objects together, and is said to render fast on low-powered mobile devices. The getting-started CDN import uses 2.4.0 with three 0.180.0. — [Spark GitHub README](https://github.com/sparkjsdev/spark); [sparkjs.dev docs](https://sparkjs.dev/docs/)
- Spark versions:
  - 2.0 (14 Apr 2026): LOD with progressive streaming and virtual splat paging; mostly backward compatible with 0.1; requires three r179+ (later peer dependency >= 0.180.0).
  - 2.1.0 (18 Apr 2026): bug fixes.
  - 2.2.0 (11 Sep 2026): support for three r186+, JS decoders replaced by Rust ones.
  - Source: [Spark CHANGELOG](https://github.com/sparkjsdev/spark/blob/main/CHANGELOG.md)
  - Conflict: the Radix article says the current Spark is 2.4.0 (with 2.3.1 as the benchmark baseline), and the docs CDN uses 2.4.0. A Sep 2026 radiancefields article and one GitHub releases snapshot show v2.1.0 as the newest tag. So 2.4.0 is the likely current npm version, but the GitHub tags may lag. — [radiancefields Radix](https://radiancefields.com/spark-radix-brings-webgpu-splat-rendering-to-threejs); [radiancefields r186](https://radiancefields.com/three.js-ships-its-native-gaussian-splat-renderer-and-splat-raycasting-in-r186); [Spark releases](https://github.com/sparkjsdev/spark/releases)
- Spark Radix 0.0.1 (byline 29 Oct 2026):
  - Experimental, separate package `@sparkjsdev/radix`, MIT licence.
  - Uses three r186 WebGPURenderer. Projection, compaction and radix sort run as compute shaders, all objects' splats are sorted together in a single draw call, and there is no CPU readback.
  - WebGL2 fallback: the same TSL shaders compile to GLSL, sorting moves to a worker, and draw order can trail a moving camera by a few frames.
  - Formats: PLY, compressed PLY, SPZ, RAD and RDX. No SPLAT, KSPLAT or SOG (though the article also lists "LCC and SOG viewers" among its examples, so it contradicts itself).
  - Not yet supported: LOD, skinning, built-in raycasting, SDF edits.
  - Performance (M3 Max, Chrome, 1080p): 1.37x faster than Spark 2.3.1 on WebGPU across 0.5M–10M-splat scenes. A 10M-splat interior takes 9.2 ms vs 16.5 ms. On WebGL2, Spark is 1.09x faster than Radix.
  - Source: [radiancefields: Spark Radix](https://radiancefields.com/spark-radix-brings-webgpu-splat-rendering-to-threejs); [sparkjsdev on X](https://x.com/sparkjsdev/status/2115852543708536881)
- three.js native splats (r186):
  - Main class `GaussianSplat` in `examples/jsm/objects` (renamed from `GaussianSplatMesh`); loader `GaussianSplatPLYLoader`; `SPZLoader` (SPZ v4).
  - Loader coverage: ply, spz, splat, ksplat and glTF `KHR_gaussian_splatting`.
  - Raycasting against splat ellipsoids, per-mesh bounding boxes and frustum culling, spherical harmonics evaluated in a compute pre-pass.
  - Contributed by Ben Houston, merged August 2026.
  - Source: [radiancefields: three.js r186 ships native splat renderer](https://radiancefields.com/three.js-ships-its-native-gaussian-splat-renderer-and-splat-raycasting-in-r186); [radiancefields: r186 to add native renderer](https://radiancefields.com/three.js-merges-a-native-gaussian-splat-renderer-for-webgpu-in-r186)
- Native splats and WebGPU: ICS Media says the feature is implemented for WebGPU, needs WebGPURenderer, and does not work with WebGLRenderer ([ICS Media](https://ics.media/en/entry/260917/)). Another source says the TSL code targets both backends, which would mean it runs on WebGPURenderer's WebGL2 fallback but not on the classic WebGLRenderer ([search summary of ben3d.ca / radiancefields](https://ben3d.ca/blog/how-to-use-threejs-native-gaussian-splats)). Either way, RealSim's current WebGLRenderer cannot use it.
- Community option: Gaussian-Splat-Lite 1.0 (`SplatMesh`, needs three >= 0.187) supports WebGPU and WebGL2 with automatic fallback, streaming LOD, depth rendering, and the formats PLY, SPZ, SOG, RAD and LCC2. — [three.js forum](https://discourse.threejs.org/t/gaussian-splat-lite-1-0-webgpu-streaming-lod-and-depth-rendering-for-three-js/94234); [GitHub](https://github.com/WilliamLiu-1997/Gaussian-Splat-Lite)
- SOG (PlayCanvas, "Spatially Ordered Gaussians", open-sourced): 15–20x smaller than PLY with lossy compression. A church scene went from about 1 GB to 55 MB. Streamed SOG chunks load on demand for large scenes, and SuperSplat builds them automatically. — [PlayCanvas SOG format docs](https://developer.playcanvas.com/user-manual/gaussian-splatting/formats/sog/); [PlayCanvas blog: SOGS 20x](https://blog.playcanvas.com/playcanvas-adopts-sogs-for-20x-3dgs-compression); [PlayCanvas open-sources SOG](https://blog.playcanvas.com/playcanvas-open-sources-sog-format-for-gaussian-splatting/)
- SuperSplat splat budgets on desktop: 2M Gaussians with Performance Mode on, 4M with it off. Performance Mode also lowers render resolution. I could not confirm the mobile budget. PlayCanvas says loading is now fast on mobile and frame rate is the next target. — [PlayCanvas streaming & performance](https://developer.playcanvas.com/user-manual/supersplat/streaming/); [PlayCanvas: SuperSplat WebGPU & streaming](https://blog.playcanvas.com/new-in-supersplat-webgpu-and-streaming-bring-huge-performance-wins)
- SPZ (Niantic): open-sourced under MIT. One source claims about 90% compression vs PLY; another example puts a web-ready scene at 150 MB PLY to 16–20 MB. Both figures are from secondary sources. — [Medium student guide](https://medium.com/@Jamesroha/gaussian-splatting-a-complete-student-guide-to-3d-capture-in-2026-1195a6265870); [polyvia3d](https://www.polyvia3d.com/guides/best-gaussian-splatting-apps)
- `splat-transform` (PlayCanvas CLI) converts between PLY, SPZ, SOG and other formats. — [PlayCanvas splat-transform docs](https://developer.playcanvas.com/user-manual/gaussian-splatting/editing/splat-transform)

### Inferences
- Lowest-risk path for RealSim today: Spark 2.x on the existing WebGLRenderer, with no migration needed. R3F use should be a `<primitive object={splatMesh} />` or `extend({ SplatMesh })`, plus one `SparkRenderer` added to the scene. This is not documented by Spark (the README does not mention R3F), so it needs a small spike to confirm.
- Mixing with meshes. Opaque meshes write depth; splats are blended translucent primitives, so they composite over and under opaque meshes but do not write clean depth. Splats are not lit by three.js lights and do not receive or cast shadows. `ContactShadows` on a mesh floor would not darken a splat floor, and RealSim's own lighting rig will not match the baked lighting of a captured room. Fixes:
  - Keep the splat as a background "room" behind the lab bench.
  - Put a real mesh floor or bench (the existing Platform) where objects touch.
  - Pick light colour and temperature to match the capture.
  - Optionally use an HDRI or env map taken from the same room so reflections match.
  - This is general 3DGS knowledge, not stated by the sources fetched, so verify it in a spike.
- Size and phone budget for a single classroom backdrop: about 0.5–1.5M splats, compressed to SPZ or SOG at roughly 10–40 MB, with LOD/streaming (Spark 2.x RAD/LOD, or streamed SOG). Show the lab first and fade the room in once loaded. The figure is an estimate from the compression ratios above; there were no phone benchmarks.
- Splats add visual noise behind physics diagrams. For an educational lab, a blurred or dimmed splat backdrop (DOF, or a dim factor) keeps attention on the apparatus.

### Gaps
- I found no published phone frame-rate benchmarks for Spark, Radix or native three.js splats.
- I did not fetch Spark's "Performance tuning" or LOD pages, so I have no recommended splat budgets per device class from Spark.
- I found no documentation of official Spark + React Three Fiber usage.
- Whether three's native `GaussianSplat` runs on the WebGL2 fallback of WebGPURenderer is unresolved (sources conflict).

## 6. Creating or obtaining a lab/classroom splat (capture apps, World Labs Marble, licensing, CC scenes)

### Takeaway
The cheapest and cleanest-licensed route is to capture your own room with Scaniverse (free, on-device processing, exports PLY and SPZ), then clean it up in SuperSplat and convert with `splat-transform`. World Labs Marble can generate a "physics lab" world from text or an image, but splat export needs a paid tier and commercial rights reportedly start at Pro ($35/mo). I found no ready-made CC-BY classroom splat.

### Cited Findings
- Scaniverse (Niantic): free on iOS and Android, trains splats on the phone (no upload), exports SPZ and "Splat PLY". 2026 paid tiers add cloud processing and 360° scans. Sources disagree on how complete the free tier is. — [Scaniverse: which app to choose](https://dev.scaniverse.com/news/creating-splats-which-app-to-choose); [polyvia3d](https://www.polyvia3d.com/guides/best-gaussian-splatting-apps); [realhorizons](https://realhorizons.ai/blog/polycam-alternative/)
- Polycam: splat export is paywalled. Use "Splat PLY", because plain PLY is a point cloud. Pricing quotes conflict (Pro about $17.99/mo vs Basic $30/mo or $150/yr). — [Medium student guide](https://medium.com/@Jamesroha/gaussian-splatting-a-complete-student-guide-to-3d-capture-in-2026-1195a6265870); [realhorizons](https://realhorizons.ai/blog/polycam-alternative/)
- KIRI Engine: splat capture is paid only (about $17.99/mo). — [polyvia3d](https://www.polyvia3d.com/guides/best-gaussian-splatting-apps)
- Luma AI: the mobile app no longer supports splats directly, and Luma reportedly retired Flythroughs in early 2026. — [polyvia3d](https://www.polyvia3d.com/guides/best-gaussian-splatting-apps); [realhorizons](https://realhorizons.ai/blog/polycam-alternative/)
- World Labs Marble licensing:
  - Splat export requires at least the $20/mo Standard tier.
  - Commercial rights are reportedly on Pro ($35/mo) and Max only.
  - Free tier: 4 worlds/month.
  - Generated worlds are "Output" under World Labs' Terms of Service.
  - These are second-hand summaries; I could not read the primary ToS.
  - Source: [invideo (updated Aug 2026)](https://invideo.io/blog/world-labs-marble-3d-worlds/); [therundown](https://www.therundown.ai/tools/marble); [hokai](https://hokai.io/hub/tools/marble); [Nukepedia Marble x Nuke](https://www.nukepedia.com/tools/python/3d/marble-x-nuke-ai-3d-world-generation-gaussian/)
- An unverified single source reports an AMD acquisition of World Labs (about $8.2B) and raises API-continuity concerns. Not confirmed. — [beri.net](https://www.beri.net/article/amd-world-labs-acquisition-marble-world-api-continuity-world-model-hardware-lock-in)
- CC-licensed scenes:
  - PlayCanvas SuperSplat lets creators attach one of six CC 4.0 licences to downloadable splats, so you can search there for CC-BY interiors. — [PlayCanvas blog](https://blog.playcanvas.com/new-in-supersplat-downloadable-splats-licenses-and-social-links)
  - SceneSplat-7K (indoor) is listed as CC BY-SA 4.0. — [arXiv SceneSplat++](https://arxiv.org/html/2506.08710v4)
  - DL3DV-10K is CC BY-NC 4.0 (non-commercial). — [search result summary, SceneSplat++ licence table](https://arxiv.org/html/2506.08710v4)
  - InteriorGS on Hugging Face is gated. — [Hugging Face](https://huggingface.co/datasets/GaussianWorld/interior_gs_preprocessed)
  - Rutgers published an annotated makerspace 3DGS demo (licence not checked). — [Rutgers](https://uoes.rutgers.edu/node/174)
- Third-party data: Polycam, Luma, KIRI and Marble all process on their servers, so uploading a capture of a real classroom sends imagery (possibly with people, faces or student work) to a third party. Scaniverse processes on the device. Marble prompts and images go to World Labs. — [Scaniverse](https://dev.scaniverse.com/news/creating-splats-which-app-to-choose); [polyvia3d](https://www.polyvia3d.com/guides/best-gaussian-splatting-apps)

### Inferences
- For a hackathon entry and later public deployment:
  1. Capture an empty lab or classroom (with permission, no people, no identifiable student work) in Scaniverse.
  2. Crop and clean in SuperSplat.
  3. Convert to SPZ or SOG with `splat-transform`.
  4. Self-host the file.
  - This keeps licensing simple: you own the capture. The room owner's permission may still be needed.
- Marble is fast for a stylised "ideal physics lab", but the output licence is tied to a paid tier, the ToS is unverified, and continuity risk has been reported. If used, keep the Pro-tier receipt and record the terms version.
- SceneSplat-7K (CC BY-SA) is usable only if the ShareAlike obligation on the asset is acceptable. Avoid NC datasets if RealSim may ever be commercial.

### Gaps
- I could not read World Labs' primary Terms of Service, or confirm the AMD acquisition.
- I could not find a specific CC-BY classroom or physics-lab splat.
- I have no first-hand Scaniverse capture-quality data for indoor rooms, which are hard for phones (low texture, glass, fluorescent light).

## 7. Recommendation: migrate now vs later; are splats worth it?

### Takeaway
Do not migrate RealSim to WebGPU now. Stay on WebGLRenderer + R3F 9.8.x + drei + @react-three/postprocessing for the current release. Revisit when R3F v10 reaches beta or stable and drei 11 has a documented WebGPU compatibility list, which likely means early 2027. If photoreal rooms are wanted, add them now with Spark 2.x on WebGL (no migration needed) as an optional, lazy-loaded, desktop-first backdrop. Compute particles are the one strong reason to adopt WebGPU later. They can be prototyped in an isolated WebGPU canvas without migrating the whole app.

### Cited Findings
- R3F v10 is alpha-only (alpha.6, 17 Oct 2026) with no stable date; v9.8.2 is stable. — [R3F releases](https://github.com/pmndrs/react-three-fiber/releases)
- When not to migrate: an app that already runs well, many custom GLSL shaders, or dependence on pmndrs/postprocessing. The manual still recommends WebGLRenderer for pure WebGL2 apps. — [utsubo migration guide](https://www.utsubo.com/blog/webgpu-threejs-migration-guide)
- Spark targets WebGL2 and runs on WebGLRenderer. On WebGL2, Spark beats Radix by 1.09x. — [Spark GitHub](https://github.com/sparkjsdev/spark); [radiancefields Radix](https://radiancefields.com/spark-radix-brings-webgpu-splat-rendering-to-threejs)
- The R3F v10 alpha supports multiple canvases sharing a renderer, and v10 keeps a `/legacy` WebGL entry. — [R3F releases](https://github.com/pmndrs/react-three-fiber/releases); [R3F v10 overview](https://r3f.docs.pmnd.rs/next/webgpu/overview)

### Inferences
- Migrating now would cost: rewriting about 10 GLSL ShaderMaterials in TSL; rebuilding post-processing (Bloom, DOF, N8AO, SMAA, Vignette, ChromaticAberration, ToneMapping) as a TSL RenderPipeline; replacing drei Environment+Lightformer, and probably ContactShadows, Stars and Line; and depending on an alpha R3F or hand-wired v9 async `gl`. Visible gain would be small, because every current effect has a WebGL equivalent already, and there is the regression risk seen in r187.
- Migrate later, triggered by: (a) R3F v10 beta or stable plus drei 11 WebGPU support, or (b) a concrete feature that needs compute (gas lab with more than 100k molecules, GPU field visualisations) or SSGI/SSR.
- How to prepare cheaply now:
  - Write any new custom materials in TSL. Since r184 a compatibility layer lets node materials run on WebGLRenderer; check this per material.
  - Keep effects behind the existing `postfx.tsx` / quality-tier abstraction so the swap is local.
  - Build a gas-molecules prototype as a separate, self-contained WebGPU canvas with its own async `gl` factory, falling back to a CPU/InstancedMesh version.
- Splats for an educational lab backdrop are worth it as an optional "real lab" environment. They fit the "textbook physics meets the real world" story, and in Spark on WebGL they cost little in engineering. Conditions:
  - Lazy-load them, compressed (SPZ/SOG) and LOD-streamed.
  - Off by default on low-end phones; tie this to the existing PerformanceMonitor or quality tier.
  - Dim or blur them behind the apparatus.
  - Keep physics objects on a real mesh floor so shadows and contact read correctly.
  - Accept that lighting will not match perfectly.
- Do not use splats for anything that carries physics numbers. They are scenery only, consistent with the number-provenance rule.

### Gaps
- I have no hands-on test of Spark inside R3F 9.8 with RealSim's EffectComposer chain. In particular, whether N8AO or DOF behave sensibly with splats that do not write depth is unverified and needs a spike.
- I found no source giving an expected R3F v10 stable date.
