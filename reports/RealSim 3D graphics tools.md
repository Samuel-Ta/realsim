# Tune RealSim's WebGL stack before chasing WebGPU

The biggest visual gains for RealSim in November 2026 come from tuning the WebGL stack it already runs, not from a new renderer. The current combination of three 0.187.0, @react-three/fiber 9.8.2, drei 10.7.9, @react-three/postprocessing 3.2.2 and postprocessing 6.39.6 installs cleanly together. It is also pinned at a knife-edge: postprocessing 6.39.6 accepts three only below 0.188, so three must not be bumped on its own ([npm: postprocessing](https://registry.npmjs.org/postprocessing)). The highest-return work, ranked, is: disciplined HDR emissive values with bloom and tone mapping; the self-hosted HDRI plus Lightformer rig already in place; N8AO (upgrade the resolved 2.0.1 to 2.1.0); static-vs-moving shadow strategy; instancing and data-driven line rendering for fields, rays and molecules; and eased camera transitions with drei `CameraControls`. Tier 2 adds a code-driven Blender-to-glTF asset pipeline, baked lighting, CC0 materials and a deterministic frame-by-frame capture path for the demo video. WebGPU, R3F v10, screen-space GI and Gaussian-splat rooms are real but belong in Tier 3: R3F v10 is still alpha, and moving to WebGPU would break every hand-written GLSL shader, the drei `Environment`-with-`Lightformer` setup and the entire @react-three/postprocessing chain ([utsubo migration guide](https://www.utsubo.com/blog/webgpu-threejs-migration-guide)). Several popular add-ons are stale or incompatible and should be avoided. Two lines run through every recommendation: the renderer must only draw arrays the physics engine supplies, and a number of default loaders and asset tools quietly contact third-party servers.

## The stack is compatible today, but three is locked at 0.187

Every package below was checked against the npm registry on 16 Nov 2026. The pinned core works together. The constraint is postprocessing, whose patch releases widen the allowed three range by only one minor version at a time (6.39.6 allows `>= 0.168.0 < 0.188.0`), so a Renovate or Dependabot bump of three alone will fail with a peer conflict ([postprocessing releases](https://github.com/pmndrs/postprocessing/releases)). postprocessing 7 is still at `7.0.0-beta.16` and is a breaking rewrite, while @react-three/postprocessing 3.x targets `^6.36.0` ([npm: @react-three/postprocessing](https://registry.npmjs.org/@react-three/postprocessing)). R3F 9.8.2 also caps React at `<19.4` ([npm: @react-three/fiber](https://registry.npmjs.org/@react-three/fiber)). One quick win was found in the lockfile: `n8ao` resolves to **2.0.1**, while **2.1.0** (15 Nov 2026) is out with measurable speedups ([npm: n8ao](https://registry.npmjs.org/n8ao)).

| Package | Use this version | Status with three 0.187 / R3F 9 / drei 10 | Licence |
|---|---|---|---|
| three | 0.187.0 (exact pin) | Do not move to 0.188 until postprocessing ships a wider range | MIT |
| postprocessing / @react-three/postprocessing | 6.39.6 / 3.2.2 | Compatible; no TAA, SSR or SSGI component exists | Zlib / MIT |
| n8ao | 2.1.0 (`npm update n8ao`) | Peer `three >=0.137`, `postprocessing >=6.30` | MIT ([n8ao](https://github.com/N8python/n8ao)) |
| three-custom-shader-material | 6.4.0 | Peer `three >=0.159`, R3F `>=8` ([npm](https://registry.npmjs.org/three-custom-shader-material)) | MIT |
| camera-controls (inside drei `CameraControls`) | 3.1.2 | drei 10.5+ bundles v3 ([drei docs](https://drei.docs.pmnd.rs/controls/camera-controls)) | MIT |
| maath | 0.10.8 | Peer `three >=0.134` ([npm](https://registry.npmjs.org/maath)) | MIT |
| gsap + @gsap/react | 3.15.1 + 2.1.2 | React 19 fine ([npm](https://registry.npmjs.org/@gsap%2freact)) | GreenSock no-charge licence, free incl. commercial |
| three-good-godrays | 0.12.2 | Peer `three <0.188`, `postprocessing ^6.33.4` ([npm](https://registry.npmjs.org/three-good-godrays)) | MIT |
| three.quarks + quarks.r3f | 0.17.1 | Peer `three >=0.182`, R3F `>=8` ([npm](https://registry.npmjs.org/quarks.r3f)) | MIT |
| @gltf-transform/cli, gltfjsx | 4.5.1, 6.5.3 | Build-time tools ([gltf-transform](https://gltf-transform.dev/cli)) | MIT |
| three-gpu-pathtracer | 0.0.28 (vanilla API) | Peer `three >=0.187.0` ([npm](https://registry.npmjs.org/three-gpu-pathtracer)) | MIT |
| mediabunny / canvas-record | 1.66.0 / 6.0.1 | Capture tooling ([npm](https://registry.npmjs.org/mediabunny)) | MPL-2.0 / MIT |
| @sparkjsdev/spark | 2.x (2.4.0 per docs CDN) | Runs on WebGLRenderer ([Spark](https://github.com/sparkjsdev/spark)) | MIT |

The avoid list is just as important. `realism-effects` (last published May 2023) and `screen-space-reflections` (Aug 2022) are reported broken on current three ([three.js forum](https://discourse.threejs.org/t/substitutes-for-realism-effects/86443)). `r3f-perf` 7.2.3 hard-depends on drei 9 and has open React 19 issues ([npm: r3f-perf](https://registry.npmjs.org/r3f-perf)). `framer-motion-3d` is deprecated and pinned to R3F 8.2.2 ([npm](https://registry.npmjs.org/framer-motion-3d)). `@theatre/r3f` 0.7.2 requires R3F `^8.13.6` and has not been published since May 2024 ([npm](https://registry.npmjs.org/@theatre%2fr3f)). `@react-three/gpu-pathtracer` 0.3.2 is stuck on `three-gpu-pathtracer ^0.0.23` ([npm](https://registry.npmjs.org/@react-three/gpu-pathtracer)). `mp4-muxer` is deprecated in favour of Mediabunny ([npm](https://registry.npmjs.org/mp4-muxer)).

## Tier 1: fifteen upgrades the current stack can ship now

These items need either no new dependency or a single small npm install. The order is visible improvement per frame cost for RealSim's specific look: a dark lab, heavy use of emissive elements, mostly simple geometry. The ranking is a synthesis of documented pass counts and costs, not a benchmark on RealSim. Measure each item with drei `StatsGl` before committing to it.

| # | Item (status) | What it improves in RealSim | Packages | Risks / incompatibilities |
|---|---|---|---|---|
| 1 | HDR emissive + Bloom + tone-mapping discipline (*tune*) | Rays, current dots, field lines and charges glow while labels and matte parts stay crisp | Already installed | Blue glows fire late; labels must never bloom |
| 2 | Studio HDRI + Lightformer rig (*tune*) | Reflections on metal and glass, studio strip highlights | drei `Environment` | `preset` hits a CDN; never ship it |
| 3 | N8AO (*tune + upgrade*) | Contact grounding: block on incline, bob joints, parts on the circuit board | n8ao 2.1.0 | Glass doubles AO cost; MSAA breaks AO |
| 4 | Static/moving shadow split | Soft, believable ground shadows | drei `AccumulativeShadows`, `ContactShadows`, `SoftShadows` | `SoftShadows` patches shader chunks; untested on 0.187 |
| 5 | Adaptive quality + `frameloop="demand"` | Lets everything above run on phones; saves battery in statics labs | drei `PerformanceMonitor`, `AdaptiveDpr`, `StatsGl` | None; replaces r3f-perf |
| 6 | Instancing for molecules, dots, glyphs | Dense, premium particle scenes at one draw call | three `InstancedMesh`, drei `Instances` | drei `Instance` has React overhead above ~1–2k |
| 7 | Flowing field lines from supplied polylines | Field labs read like MIT TEAL / fieldplay without GPU physics | drei `Line` (Line2), `TubeGeometry` | Dashes need `computeLineDistances()` |
| 8 | Laser-style light rays | Optics bench rays read as real beams | drei `Line`, `SpotLight volumetric`, `Sparkles` | `GodRays` cannot follow refracted paths |
| 9 | MeshTransmissionMaterial (*tune*) | Real glass on lenses, cells, vacuum tube | drei MTM | Each instance adds a full scene render |
| 10 | Custom Shader Material | Fresnel rims on charges, scrolling current in wires, holographic UI | three-custom-shader-material 6.4.0 | Memoise uniforms or the material rebuilds |
| 11 | Eased camera choreography | Cinematic "focus on X" lesson steps | drei `CameraControls`, maath 0.10.8 | `Float` must never touch physics bodies |
| 12 | Trails + ghost paths (*tune*) | Orbits and pendulums show recent motion over the full path | drei `Trail` | Trail is decoration; the full path comes from the engine |
| 13 | Reflective sci-fi floor | Emissive rays mirrored in a glossy platform | drei `MeshReflectorMaterial` | Roughly one extra scene render; desktop only |
| 14 | Baked caustics under lenses | A "wow" focal glow at near-zero cost | drei `Caustics frames={1}` | Cosmetic only; must never be read as a focal point |
| 15 | Crisp labels and math | Readable values and equations in 3D | drei `Text`, `Billboard`, `Html` + KaTeX | More than ~50 `Html` labels cost DOM reflow |

### Emissive values above the bloom threshold do most of the work

The single most effective change is a tuning discipline, not a new effect. The official guidance is that selective bloom is controlled "not on the effect pass but on the materials". With `luminanceThreshold` near 1, only materials with `toneMapped={false}` and colour or emissive values above 1 glow ([react-postprocessing: Bloom](https://react-postprocessing.docs.pmnd.rs/effects/bloom)). Don McCurdy's workflow adds three refinements. First, tune lighting with tone mapping on from the start. Second, give emissives much higher luminance than anything else so that reflections of them don't bloom. Third, remember the threshold is measured in Rec. 709 luminance, so **saturated blue blooms late** (blue's weight is only 0.0722) ([Don McCurdy: Emission and bloom](https://www.donmccurdy.com/2024/04/27/emission-and-bloom/)). RealSim currently uses `bloomThreshold: 1.8` and ACES Filmic in `Stage.tsx` and `Figure3D.tsx`. That works as long as every glowing core sits clearly above 1.8, so give negative charges, blue rays and E-field lines a higher `emissiveIntensity` than red or green elements, as a visual value only. AgX (`ToneMappingMode.AGX`, available in 0.187) desaturates highlights more naturally, but it is "less saturated than ACES Filmic by design" and gives no instant improvement in a scene already tuned for ACES ([three.js forum](https://discourse.threejs.org/t/is-agx-tonemapping-implemented-correctly/60609)). Treat it as a per-scene A/B test, not a global swap. Keep tone mapping as the last colour step after bloom, and set it in one place only (the effect or the renderer, not both).

### Tuning the effects already in progress

The **Environment** setup is already close to best practice: `files` pointing at a self-hosted 1k Poly Haven HDRI, `frames={1}`, `resolution={256}`, with Lightformers baked in. The remaining levers are `environmentRotation`, to place strip highlights where the camera sees metal edges, and `environmentIntensity` per lab. drei's own docs warn that `preset` "is not meant to be used in production" because it relies on CDNs, and recommend dynamic imports for env assets ([drei: Environment](https://drei.docs.pmnd.rs/staging/environment)).

For **N8AO**, the current `aoRadius = size × 0.07` fits the README's advice of "one or two orders of magnitude below scene scale". The 2.1 upgrade cuts Medium quality from about 0.78 ms to 0.70 ms at 1080p (measured on an M5 Max), and `halfRes` gives a "generally 2x–4x speedup" on phones ([N8AO README](https://github.com/N8python/n8ao)). Watch three traps here. Transparent objects switch on `transparencyAware`, which renders them twice, so set `depthWrite={false}` on large glass shells and use `userData.cannotReceiveAO` for them. `accumulate` blurs moving objects, so leave it off in animated labs. The newer neural denoise and `accumulate` options are not exposed as R3F props, so set them through the `ref` on the `N8AOPostPass`.

**MeshTransmissionMaterial** is currently used twice in `Figure3D.tsx` (samples 6 and 4, both at 512 px), and the docs state each one "adds an extra render pass of the scene" ([drei: MeshTransmissionMaterial](https://drei.docs.pmnd.rs/shaders/mesh-transmission-material)). Share one buffer across both, either by rendering once per frame with `useFBO` and passing it as `buffer`, or with `transmissionSampler`. Note that with `transmissionSampler` the materials cannot see other transmissive objects. On the low tier, fall back to `meshPhysicalMaterial transmission={1}`.

The high tier also enables **DepthOfField**. DoF costs several full-screen passes and blurs the numbers students need to read, so restrict it to hero moments and gallery thumbnails.

### Shadows: accumulate the static set, keep movers cheap

`AccumulativeShadows` with `RandomizedLight` gives the softest ground shadows and "has zero performance impact after all frames have accumulated", but it only suits static set pieces or scenes that have settled ([drei: AccumulativeShadows](https://drei.docs.pmnd.rs/staging/accumulative-shadows)). Use it under the optics bench, circuit board, gantry and table. Keep moving bodies (block, bob, satellite) on `ContactShadows` or a single 1024–2048 directional shadow map. `SoftShadows` (PCSS, props `size`, `samples`, `focus`) makes a pendulum shadow widen with height, which is a useful depth cue. It works by patching three's `ShaderChunk`, though, and nobody has confirmed it on 0.187, so test it before relying on it ([drei SoftShadows.d.ts](https://unpkg.com/@react-three/drei@10.7.9/core/softShadows.d.ts)). Turn `castShadow` off on everything emissive.

### Performance tooling makes the quality tiers honest

`PerformanceMonitor` (defaults: `ms 250`, `iterations 10`, `threshold 0.75`) with `flipflops={3}` and an `onFallback` that drops to the low tier is the documented pattern ([drei: PerformanceMonitor](https://drei.docs.pmnd.rs/performances/performance-monitor)). It already exists in the app; wire its tier decision into `QUALITY` so it toggles N8AO, MTM, the reflector floor and shadow type together. `frameloop="demand"` with `invalidate()` on every Spec or Solution change is a large battery saving for the cables and beam labs, which sit still until the student edits a value. For dev metrics, use drei `StatsGl` or `three-perf` 1.0.11 instead of `r3f-perf`.

### Data-driven fields, rays and particles without GPU physics

This is where RealSim can look most like a premium science site while keeping physics in the backend. drei's `<Line>` wraps `Line2`, which takes `dashed`, `dashSize`, `gapSize` and `dashOffset`. Animating `dashOffset` gives a "flow" effect on precomputed field-line polylines ([three.js forum](https://discourse.threejs.org/t/how-to-give-each-dashed-line-part-an-arrow-shaped-head/79674)), but only after `computeLineDistances()` has been called ([three.js forum](https://discourse.threejs.org/t/making-a-line2-with-dashed-material/19322)). Draw a few hero lines as lit `TubeGeometry` so they shade and occlude, and draw the rest as Line2. Add a grid of arrow glyphs as one `InstancedMesh`, with a stated log or clamped length mapping. To get the fieldplay look, pack the supplied polylines into a texture and give each particle a `(lineId, phase)`. The vertex shader then samples `fract(phase + time·speed)` along a supplied curve, which is interpolation of data, not integration of a field.

Gas molecules follow the same rule. Upload frames `P_k` and `P_{k+1}` and lerp between them in the vertex shader. Use instanced low-poly spheres below about 20k molecules and soft `Points` sprites above that ([Maxime Heckel: particles](https://blog.maximeheckel.com/posts/the-magical-world-of-particles-with-react-three-fiber-and-shaders/)).

For rays, a non-tone-mapped core above the bloom threshold, a wider additive fresnel shell and a faint `Sparkles` haze sell the "laser" look. drei's `SpotLight volumetric` (with `depthBuffer` for soft intersections) is one cheap transparent draw for the incoming beam ([drei SpotLight.d.ts](https://unpkg.com/@react-three/drei@10.7.9/core/SpotLight.d.ts)). `GodRays` is a radial blur around one "sun", so it would contradict refracted paths ([react-postprocessing: GodRays](https://react-postprocessing.docs.pmnd.rs/effects/god-rays)).

Custom Shader Material 6.4.0 extends standard PBR materials with outputs such as `csm_Emissive` and `csm_UnlitFac`. Use it for fresnel rims on charges and scrolling current in wires while keeping environment lighting ([CSM GitHub](https://github.com/FarazzShaikh/THREE-CustomShaderMaterial)).

### Camera and motion: eased, awaited, clock-driven

drei `CameraControls` (camera-controls v3) gives Promise-returning `setLookAt(..., true)`, `fitToBox` and `lerpLookAt` with SmoothDamp timing set by `smoothTime` (default 0.25 s). Lesson actions become `await` chains, which OrbitControls cannot do ([camera-controls](https://github.com/yomotsu/camera-controls)). `Figure3D.tsx` still uses OrbitControls, so the platform figures would gain the same transitions by switching. maath's `damp3`, `dampQ` and `dampC` give frame-rate-independent smoothing for highlights and labels inside `useFrame` ([maath easing.d.ts](https://unpkg.com/maath@0.10.8/dist/declarations/src/easing.d.ts)).

For the `Trail` added today, the design guidance is to draw the engine's sampled orbit polyline as a faint full path and keep `Trail` short and bright for recent motion. Short onion-skin copies of a string at falling opacity give motion blur without a post pass, and they also teach how the shape changes over time.

For `MeshReflectorMaterial`, start with `resolution` 512–1024, `blur` [300, 100], low `mixStrength` and roughness around 0.8, desktop only. Only `resolution`, `blur` and `reflectorOffset` are confirmed in the 10.7.9 types ([drei MeshReflectorMaterial.d.ts](https://unpkg.com/@react-three/drei@10.7.9/core/MeshReflectorMaterial.d.ts)), so check the other defaults in the source.

## Tier 2: assets, baking and deterministic capture need setup first

These items need tool installs, authoring time, or asset licensing work. None of them changes the runtime stack's risk profile.

| # | Item | What it improves | Tools and versions | Licence / cost | Risks |
|---|---|---|---|---|---|
| 1 | Deterministic demo capture | Perfect 60 fps 1440p (or larger) hero shots on any laptop | R3F `frameloop="never"` + `advance(t)`, mediabunny 1.66.0 `CanvasSource` (or canvas-record 6.0.1 / ccapture.js 2.0.0); OBS for full-UI takes | MPL-2.0 / MIT; OBS free | Captures canvas only; check `advance` units on the 9.x branch |
| 2 | GSAP timelines on the lesson clock | Exact, scrubbable choreography of camera, opacity and overlays | gsap 3.15.1, @gsap/react 2.1.2 | Free incl. commercial; bars Webflow-competing builders | Must tween presentation targets only |
| 3 | Code-generated Blender parts | Real bevelled lab hardware instead of primitives | Blender 4.5 headless `bpy`, `export_scene.gltf`, @gltf-transform/cli 4.5.1, gltfjsx 6.5.3 | Free | `toktx` needed for KTX2 on Windows |
| 4 | Baked AO / lightmaps | "Path-traced" look on static props at zero runtime cost | Blender Cycles bake → glTF occlusion | Free | Pays off only once props are glTF |
| 5 | CC0 / CC BY assets | Wood, metal, concrete, furniture, planets, real spacecraft | Poly Haven, ambientCG (CC0); Solar System Scope (CC BY 4.0); NASA 3D | Free; credits page for CC BY / NASA | Avoid Sketchfab for core assets |
| 6 | Planet shading | Day/night terminator, cloud layer, atmosphere rim | Custom shader / CSM + Solar System Scope 2K maps | CC BY 4.0 | Keep stylised so orbit vectors stay dominant |
| 7 | Offline path-traced thumbnails | Gallery cards that look rendered | three-gpu-pathtracer 0.0.28 `WebGLPathTracer` (lazy) or Playwright pre-render | MIT | Only Standard/Physical materials trace |
| 8 | Better lamp god rays | A hero light-box shot | three-good-godrays 0.12.2 | MIT | Some shadow-map types unsupported; lamp only |
| 9 | Decorative VFX | Sparks at a resistor, photon sprites, success bursts | three.quarks / quarks.r3f 0.17.1 | MIT | Never for physics-driven molecules |
| 10 | Subtle UI sound | Perceived polish | howler 2.2.4 | MIT | Opt-in; add demo audio in post |
| 11 | Blender MCP look-dev | Quick screenshots and Poly Haven imports while authoring | `mcp-for-blender` (ahujasid) | Free; premium tier optional | Unauthenticated localhost socket; telemetry on by default |

### Capture the demo frame by frame, not in real time

With the demo video due 18–20 Nov, this is the Tier 2 item with the most visible payoff. R3F's `advance(timestamp)` steps one tick when `frameloop="never"`. Reading master-branch source, `delta = timestamp − clock.elapsedTime`, so the timestamp is in seconds ([R3F loop.ts](https://raw.githubusercontent.com/pmndrs/react-three-fiber/master/packages/fiber/src/core/loop.ts)); verify this on 9.8 with a single frame first. Mediabunny's `CanvasSource.add(timestamp, duration)` returns a promise that applies backpressure ([Mediabunny: CanvasSource](https://mediabunny.dev/api/CanvasSource)). A `?capture=1` loop of `lessonClock.set(t); timeline.time(t); advance(t); await source.add(t, 1/60)` therefore yields an exact 60 fps MP4 regardless of machine speed, with camera SmoothDamp, maath damping and Solution lookups all keyed to `t`.

Three alternatives fall short. Playwright's `recordVideo` is hardcoded to VP8 at 1 Mbit/s, and the PR to make it configurable was closed unmerged in June 2026 ([Playwright PR #41007](https://github.com/microsoft/playwright/pull/41007)). `captureStream` plus MediaRecorder is real-time only and drops frames ([Chrome Developers](https://developer.chrome.com/blog/capture-stream)). For takes that need the HTML UI and Buddy chat, OBS at 1080p60 or 1440p60, NVENC CQP around 18, recorded to MKV and then remuxed, is the community-standard recipe ([OBS forum](https://obsproject.com/forum/threads/which-obs-setting-give-the-best-recording-quality-to-me.120279/post-451833)).

AVC at 4K60 exceeds encoder limits. canvas-record caps AVC at about 9.4 MP per frame ([canvas-record](https://github.com/dmnsgn/canvas-record)), so capture 1440p60 AVC or test HEVC/AV1 with `canEncode`. GSAP is now "100% FREE including ALL of the bonus plugins", including for commercial use ([gsap README](https://cdn.jsdelivr.net/npm/gsap@3.15.1/README.md)). A paused timeline seeked with `tl.time(lessonClock.t)` keeps choreography in sync during scrubbing and capture.

### Build lab hardware as code, then compress it

Generators that turn an image or a text prompt into a 3D model (AI image-to-3D and text-to-3D) cannot take real dimensions. For a physics app where string length and lens positions must match the solver, headless Blender scripts committed to the repo produce lighter and reproducible parts. The command is `blender -b --factory-startup -P build_part.py -- --part retort_stand`, with a Bevel modifier, Principled BSDF factor-only materials and `export_apply=True`. Blender 4.5's exporter maps Transmission + IOR + Volume Absorption to `KHR_materials_transmission`/`ior`/`volume`, and emission above 1 to `KHR_materials_emissive_strength`, all of which three's GLTFLoader reads ([Blender 4.5 manual: glTF](https://docs.blender.org/manual/en/4.5/addons/import_export/scene_gltf2.html); [three.js GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html)). Procedural Blender nodes do not export, so bake them to images first.

Then run `gltf-transform optimize in.glb out.glb --texture-compress ktx2 --texture-size 1024 --simplify false`. Meshopt is the default and decodes fast; KTX2 needs `toktx` from KTX-Software on PATH, and WebP is the zero-dependency fallback ([glTF-Transform cli.ts](https://raw.githubusercontent.com/donmccurdy/glTF-Transform/main/packages/cli/src/cli.ts)). Finish with `npx gltfjsx out.glb --types --keepnames --shadows` to get a typed React component per part ([gltfjsx](https://github.com/pmndrs/gltfjsx)).

Strings, rods and resistor colour bands that encode Spec values stay in R3F and are set at runtime. Rule-of-thumb budgets from blog sources (not an official standard): ≤ 100 draw calls on mobile, props ≤ 300 KB and ≤ 20k triangles, ≤ 2 transmissive objects on screen ([utsubo: 100 tips](https://www.utsubo.com/blog/threejs-best-practices-100-tips)).

For static props, bake AO or Combined lighting in Cycles onto a second UV set and wire it to the `glTF Material Output` Occlusion input. It costs nothing at runtime and is the best phone option.

### Asset licences: CC0 first, CC BY with credits, Sketchfab last

Poly Haven HDRIs, textures and models are CC0 with no attribution required, but building on the *live* API requires a "Powered by Poly Haven" credit ([Poly Haven licence](https://polyhaven.com/license); [Poly Haven API](https://github.com/Poly-Haven/Public-API)). Download assets at build time instead of calling the API. ambientCG is CC0 1.0 ([ambientCG](https://docs.ambientcg.com/license/)). Solar System Scope planet maps are **CC BY 4.0**: 2K for all bodies, 8K for most, plus Earth night, cloud and normal maps, so an in-app credit is required ([Solar System Scope](https://www.solarsystemscope.com/textures/)). NASA 3D models and textures are generally not under US copyright, but NASA must be acknowledged, no endorsement may be implied and the insignia may not be used ([NASA guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/)). Sketchfab free models carry per-model CC BY-family licences, and non-CC-BY models do not migrate to Epic's Fab ([Epic: migrating to Fab](https://dev.epicgames.com/documentation/fab/migrating-assets-to-fab)). That is too much uncertainty for core assets.

For gallery thumbnails, three-gpu-pathtracer 0.0.28 still exports `WebGLPathTracer` and matches three 0.187 exactly ([unpkg index.js](https://unpkg.com/three-gpu-pathtracer@0.0.28/src/index.js)). Only Standard and Physical materials trace, though, so the grid, sky and MTM shaders need stand-ins. Pre-rendering WebP thumbnails at build time ships zero runtime cost.

## Tier 3: WebGPU, splats and AI generation stay later

These options are powerful, but each has maturity, licensing or architectural risk that the Tier 1 and 2 items do not.

| # | Item | Potential gain | Packages / status | Licence / cost | Why it is Tier 3 |
|---|---|---|---|---|---|
| 1 | Gaussian-splat "real lab" backdrop | Photoreal room behind the bench, on-theme with "textbook meets real world" | @sparkjsdev/spark 2.x on WebGL; capture with Scaniverse (on-device) → SuperSplat → `splat-transform` to SPZ/SOG | MIT; Scaniverse free | No R3F docs; depth interaction with N8AO/DoF untested; splats ignore three lighting |
| 2 | Isolated WebGPU canvas for gas molecules | 100k–1M particles | three `WebGPURenderer` + TSL compute in a separate canvas | MIT | Must only visualise supplied/validated data |
| 3 | Full WebGPU migration / R3F v10 | SSGI, SSR, TRAA, FSR/TAAU, clustered lights | R3F 10.0.0-alpha.6; three TSL `RenderPipeline` | MIT | Alpha; breaks ~10 GLSL shaders, postprocessing, Environment+Lightformers |
| 4 | three native `GaussianSplat` / Spark Radix 0.0.1 | Faster splat sorting | r186 addon; `@sparkjsdev/radix` | MIT | WebGPURenderer only / experimental, no LOD |
| 5 | AI 3D generation for decorative props | Organic clutter (lamp, stylised satellite) | Meshy, Tripo, Rodin, Hunyuan3D-2.1, TRELLIS.2 | Varies (see below) | Imprecise geometry, licence traps, uploads to vendors |
| 6 | World Labs Marble generated lab | Instant stylised "physics lab" world | Hosted | Export from $20/mo; commercial reportedly Pro $35/mo | Terms unverified, continuity risk |
| 7 | Theatre.js keyframed cinematics | Visual timeline editing | @theatre/r3f 0.7.2 | Apache-2.0 core, AGPL studio | Peer range excludes R3F 9; dormant on npm |
| 8 | GPU line integral convolution (LIC) | Textbook-style field texture | Hand-ported shader | — | Integrates the field on the GPU unless the backend supplies the image |

The WebGPU decision is clear for now. three's WebGPURenderer gets about 80% of r187 core changes and falls back to WebGL2 automatically. WebGPU is on by default in Chrome/Edge, Safari 26, and Firefox on Windows and Apple Silicon, at roughly 87% global support ([utsubo: r187](https://www.utsubo.com/blog/threejs-2026-what-changed)). Against that, the official manual still calls WebGPURenderer experimental, and r187 shipped a `compileAsync` regression ([three.js #35315](https://github.com/mrdoob/three.js/issues/35315)). R3F v10 is alpha.6 with no beta date, and "WebGPURenderer can't compile GLSL": every `ShaderMaterial` renders blank ([R3F v10 overview](https://r3f.docs.pmnd.rs/next/webgpu/overview)). Tested breakages include drei `Text`, drei `Environment` with children, and all of @react-three/postprocessing ([utsubo migration guide](https://www.utsubo.com/blog/webgpu-threejs-migration-guide)), and RealSim uses all three. Every current effect already has a WebGL equivalent, so migrating now would cost a large rewrite for little visible gain. The triggers to revisit are R3F v10 beta plus a documented drei 11 WebGPU list, or a concrete need for compute or SSGI.

Writing any *new* material with TSL now costs little, since a compatibility layer has let node materials run on WebGLRenderer since r184 ([utsubo: r187](https://www.utsubo.com/blog/threejs-2026-what-changed)); check each material on WebGL before relying on it. That keeps the future port small.

Splats are the most tempting Tier 3 item, because a dimmed real-classroom backdrop fits the product story. Spark runs on the existing WebGLRenderer, supports PLY, SPZ, SPLAT, KSPLAT and SOG, and has had LOD streaming since 2.0 ([Spark](https://github.com/sparkjsdev/spark); [Spark changelog](https://github.com/sparkjsdev/spark/blob/main/CHANGELOG.md)). SOG compresses 15–20x versus PLY ([PlayCanvas SOG](https://developer.playcanvas.com/user-manual/gaussian-splatting/formats/sog/)). The catch is that splats are baked radiance. They take no three lighting or shadows and do not write clean depth, so physics objects need a real mesh floor. No hands-on test exists of Spark with RealSim's N8AO and DoF chain. Run a spike before committing.

For AI generators, the licence details decide the choice. Meshy's free tier is **CC BY 4.0 with commercial use allowed** ([Meshy docs](https://docs.meshy.ai/en/webapp/pricing)). Tripo's free tier is reportedly non-commercial (secondary sources only, and they conflict). Rodin needs Creator ($30/mo) for clear rights ([Rodin pricing](https://hyper3d.ai/pricing)). The Hunyuan3D-2.1 open-weight licence **excludes the EU, UK and South Korea** ([Hunyuan3D-2.1 LICENSE](https://raw.githubusercontent.com/Tencent-Hunyuan/Hunyuan3D-2.1/main/LICENSE)). TRELLIS.2 is MIT but needs a ≥24 GB NVIDIA GPU on Linux ([TRELLIS.2](https://github.com/microsoft/TRELLIS.2)). No head-to-head benchmark on hard-surface technical objects exists. The judgement that code-built parts beat AI generation for dimension-critical equipment rests on how these generators work, not on measurement.

## Two red lines: physics in the renderer, user data leaving the browser

Several otherwise excellent techniques would quietly move physics into the renderer, which RealSim's rules forbid. Others send data to third parties by default. The table below flags each one with the compliant alternative.

| Flag | Item | Why it is flagged | Compliant use |
|---|---|---|---|
| Physics | @react-three/rapier 2.2.0 (or any physics engine) | Computes motion in the browser ([npm](https://registry.npmjs.org/@react-three%2frapier)) | Do not use; animate from Solution samples |
| Physics | GPGPU flow-field particles, fieldplay-style RK4, GPU LIC | Integrates the field in a shader ([fieldplay](https://github.com/mxfh/fieldplay)) | Interpolate along backend polylines; backend computes the LIC image |
| Physics | WebGPU compute molecules | Easy to let the kernel become the simulation | Visual ensembles only; readouts from the backend |
| Physics | `Caustics`, MTM refraction, `chromaticAberration` | Their light transport looks like an optics result | Decoration only; focal points and dispersion rays come from the engine (one polyline per wavelength) |
| Physics | drei `Float` | Random offset plus the R3F clock moves the object ([Float.tsx](https://raw.githubusercontent.com/pmndrs/drei/master/src/core/Float.tsx)) | Decorative props only, never bodies |
| Physics | String shader evaluating `A·sin(kx)·cos(ωt)` | Borderline | Allowed only if A, k, ω are supplied Solution values; document it |
| Physics | three.quarks emitters, GSAP/Theatre tweens | Could drive bodies | VFX and presentation targets only |
| Data | drei `Environment preset` | Fetches from a CDN ([drei docs](https://drei.docs.pmnd.rs/staging/environment)) | Self-hosted `files` (already done) |
| Data | `useGLTF` Draco decoder, KTX2 transcoder | Default Draco path is gstatic ([drei useGLTF](https://drei.docs.pmnd.rs/loaders/gltf-use-gltf)) | Self-host decoders in `/public`; prefer meshopt |
| Data | Poly Haven live API | Visitor requests to a third party plus a credit requirement | Download at build time |
| Data | `mcp-for-blender` | Anonymous telemetry on by default; `generate_3d` uploads prompts and images ([blender-mcp](https://github.com/ahujasid/blender-mcp)) | `DISABLE_TELEMETRY=true`, `BLENDER_MCP_SAFE_MODE=1`, localhost only |
| Data | Meshy, Tripo, Rodin, Hunyuan web, Marble | Prompts and images go to vendor servers | Never upload student data |
| Data | Polycam, Luma, KIRI cloud capture | Room imagery, possibly people, processed off-device ([Scaniverse](https://dev.scaniverse.com/news/creating-splats-which-app-to-choose)) | Scaniverse on-device; empty room, with permission |
| Data | Stable Fast 3D on Hugging Face | Access requires sharing contact info ([SF3D card](https://huggingface.co/stabilityai/stable-fast-3d)) | Note before using |

An official Blender Lab connector also exists, launched with Anthropic on 28 Apr 2026 ([Anthropic](https://www.anthropic.com/news/claude-for-creative-work)). Sources conflict on whether it needs Blender 4.2+ or 5.1+, so on Blender 4.5 the ahujasid server, or plain `blender -b -P` from the shell, is the safer route. Committed scripts stay the source of truth for every exported part.

## Conclusion

RealSim's visual ceiling is set less by missing libraries than by how carefully existing values are chosen: emissive luminance relative to the bloom threshold, AO radius relative to scene scale, how many transmission passes run per frame, and which shadow technique each object deserves. That is good news. The most "path-traced" look the app can reach (baked AO on code-built props, accumulated soft shadows, a tuned studio environment, bloom reserved for the quantity being taught) costs almost nothing at runtime and runs on phones. It also fits the provenance rule naturally, because every glowing, flowing or moving element is just a drawing of arrays the physics engine supplies.

The stack is also at a turning point. Three's development energy has moved to WebGPU and TSL, while RealSim's effects chain depends on a WebGL-only library that tracks three one minor version at a time. The practical hedge is to keep effects behind the existing `postfx.tsx` and quality-tier abstraction, write new materials in TSL where the compatibility layer allows, and treat the first R3F v10 beta as the signal to plan the port. That way the renderer change, when it comes, is a contained swap rather than a rewrite.
