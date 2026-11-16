# WebGL rendering-quality upgrades and performance tooling for RealSim (three 0.187 / R3F 9 / drei 10.7 / @react-three/postprocessing 3.2 / postprocessing 6.39), state as of 16 Nov 2026

Verification method: package versions and peer dependencies were read live from the npm registry on 16 Nov 2026. Component props were read from the type definitions installed in `frontend/node_modules` (identical to the published files on unpkg) and from the official docs pages. Anything not checked against a 2025–2026 source is marked **[unverified for 0.187]**.

Installed project versions (frontend/package.json): three 0.187.0, @react-three/fiber 9.8.2, @react-three/drei 10.7.9, @react-three/postprocessing 3.2.2, postprocessing 6.39.6, React ^19.3.1, Vite ^8.3.5.

Physics-boundary note, applies throughout: none of the techniques below compute physics. They are all rendering, shading or sampling tricks. Out of scope and flagged: physics engines (rapier, cannon, @react-three/rapier) would compute motion in the renderer, which breaks the rule that "physics is deterministic code, never the renderer". Caustics and the path tracer simulate *light transport* for looks, not optics results. Their output must never be shown as a computed focal length, image position or similar number. Ray paths and focal points in the optics lab must still come from the backend physics engine.

## 1. Version compatibility baseline (what actually installs together today)

### Takeaway
The core stack is mutually compatible right now. postprocessing 6.39.6 supports three up to 0.187.x and **will refuse three 0.188** until a new patch ships. So pin `three@0.187.0`, and treat any three upgrade as blocked until postprocessing bumps its range. Several popular add-ons are stale: realism-effects, screen-space-reflections, r3f-perf and @react-three/gpu-pathtracer.

### Cited Findings
- postprocessing 6.39.6 (published 2026-11-01) has peer `three: ">= 0.168.0 < 0.188.0"`. Its release notes open with "Requires three ≥ 0.168.0 < 0.188.0". Each patch release only widens the upper bound by one three release (6.39.5: <0.187, 6.39.4: <0.186, 6.39.1: <0.185). — [npm registry: postprocessing](https://registry.npmjs.org/postprocessing); [postprocessing releases](https://github.com/pmndrs/postprocessing/releases)
- postprocessing 7 is still prerelease: dist-tags `beta: 7.0.0-beta.16` and `alpha: 7.0.0-alpha.4`; `latest` is 6.39.6. — [npm registry: postprocessing](https://registry.npmjs.org/postprocessing)
- 6.39.5 (2026-09-09) added an "EffectComposer: Add multisampling fallback" (#749) and a fix for "gl error when using r172" (#750). 6.39.3 fixed a "depth buffer format mismatch when depth-aware passes are added after the composer has already rendered" (#745). — [postprocessing releases](https://github.com/pmndrs/postprocessing/releases)
- @react-three/postprocessing 3.2.2 (2026-10-21) has peers `react ^19.0.0`, `three >= 0.156.0`, `postprocessing ^6.36.0` and `@react-three/fiber >=9.7.0`. Its package.json depends on `n8ao ^2.0.0`. — [npm registry: @react-three/postprocessing](https://registry.npmjs.org/@react-three/postprocessing)
- @react-three/drei 10.7.9 (2026-09-25) has peers `react ^19`, `three >=0.159` and `@react-three/fiber ^9.0.0`. It depends on `three-mesh-bvh ^0.8.3` and `three-stdlib ^2.35.6`. An `11.0.0-alpha.7` exists but is not `latest`. — [npm registry: @react-three/drei](https://registry.npmjs.org/@react-three/drei)
- @react-three/fiber 9.8.2 has peers `react >=19 <19.4` and `three >=0.156`. A `10.0.0-alpha.6` exists (not `latest`). — [npm registry: @react-three/fiber](https://registry.npmjs.org/@react-three/fiber)
- The full list of components exported by @react-three/postprocessing 3.2.2 is: ASCII, Autofocus, Bloom, BrightnessContrast, ChromaticAberration, ColorAverage, ColorDepth, Depth, DepthOfField, DotScreen, FXAA, Glitch, GodRays, Grid, Halftone, HueSaturation, Kuwahara, LUT, LensDistortion, LensFlare, Linocut, N8AO, Noise, Outline, Pixelation, Ramp, SMAA, SSAO, Scanline, SelectiveBloom, Sepia, Sharpness, ShockWave, Texture, TiltShift, TiltShift2, ToneMapping, Vignette, Water. **There is no TAA, SSR or SSGI component.** — [unpkg: @react-three/postprocessing@3.2.2 dist/index.js](https://unpkg.com/@react-three/postprocessing@3.2.2/dist/index.js)

### Inferences
- Lock `three` and `postprocessing` versions together in package.json, which the project already does with exact pins. A Dependabot or Renovate bump of three alone to 0.188 will hit a peer conflict.
- Do not move to postprocessing 7 beta for a hackathon deliverable. It is a breaking API rewrite still in beta, and @react-three/postprocessing 3.x targets `^6.36.0`.

### Gaps
- I did not find a public timeline for the postprocessing 6.39.7 release that would allow three 0.188.

## 2. Ambient occlusion: N8AO vs SSAO

### Takeaway
N8AO is the clear choice. It is bundled with @react-three/postprocessing 3.2.2 (`<N8AO>`), actively maintained (v2.1.0 published 15 Nov 2026), costs about 0.7 ms at 1080p "Medium" on a high-end GPU, and has `halfRes` for phones. Use `<SMAA>`, not MSAA, alongside it. Use pmndrs `SSAO` only as a fallback. It needs a normal pass and gives noisier, less stable results.

### Cited Findings
- n8ao `latest` is 2.1.0 (2026-11-15). Recent releases: 2.0.0 (2026-07-12), 2.0.1 (2026-08-10), 2.0.2 (2026-11-12) and 2.1.0. Peers are `three >=0.137` and `postprocessing >=6.30.0`. — [npm registry: n8ao](https://registry.npmjs.org/n8ao)
- The R3F wrapper `<N8AO>` exposes these props: `enabled, aoRadius, distanceFalloff, intensity, quality ('performance'|'low'|'medium'|'high'|'ultra'), aoSamples, denoiseSamples, denoiseRadius, color, halfRes, depthAwareUpsampling, screenSpaceRadius, renderMode (0–4), ref` (ref is an `N8AOPostPass`). — [unpkg: @react-three/postprocessing@3.2.2 dist/passes/N8AO.d.ts](https://unpkg.com/@react-three/postprocessing@3.2.2/dist/passes/N8AO.d.ts)
- N8AO describes itself as "An efficient and visually pleasing implementation of SSAO with an emphasis on temporal stability and artist control". It is WebGL 2 only and recommends three r161+. — [N8AO README](https://github.com/N8python/n8ao)
- Quality presets (AO samples / denoise samples / denoise radius): Performance 8/4/12, Low 16/4/12, Medium 16/8/12 (the default), High 64/8/6, Ultra 64/16/6. Neural variants also exist (Neural-Performance through Neural-High). Changing the sample counts recompiles the shader, so set them once. — [N8AO README](https://github.com/N8python/n8ao)
- Measured cost from the v2.1 notes (1080p, Apple M5 Max): Medium about 0.78 ms → 0.70 ms; Ultra 2.5 → 2.0 ms; Neural-Medium about 1.8 → 1.1 ms; Neural-High 2.8 → 1.5 ms; depth-aware upsampling about 0.1 ms. — [N8AO README](https://github.com/N8python/n8ao)
- `halfRes` gives a "generally 2x–4x speedup" at some cost in fine detail and temporal stability. "Half-res at 'Ultra' quality is slightly slower than full-res at 'Performance' quality, but produces significantly better results." Depth-aware upsampling is now always on, and setting `depthAwareUpsampling=false` does nothing. — [N8AO README](https://github.com/N8python/n8ao)
- `aoRadius` is in world units and should be "roughly one or two orders of magnitude below scene scale". `intensity` defaults to 5 (2 is subtle). `distanceFalloff` defaults to 1. With `screenSpaceRadius`, the radius is in pixels (16–64 recommended). — [N8AO README](https://github.com/N8python/n8ao)
- Hardware MSAA "does NOT work with ambient occlusion"; the README recommends SMAA (`SMAAPreset.ULTRA`). — [N8AO README](https://github.com/N8python/n8ao)
- `transparencyAware` turns on automatically when transparent objects exist, and transparent objects are then rendered twice. That "can be costly if they cover much of the screen." Transparent objects with `depthWrite` off do not occlude. `userData.treatAsOpaque` and `userData.cannotReceiveAO` give per-object control. — [N8AO README](https://github.com/N8python/n8ao)
- `accumulate=true` averages frames while the camera is still. Moving objects will blur, and it switches off when the camera moves. — [N8AO README](https://github.com/N8python/n8ao)
- With `N8AOPostPass` (the class R3F uses), gamma correction is set automatically: true if it is the last pass, false otherwise. Flip it manually if colors look washed out. — [N8AO README](https://github.com/N8python/n8ao)

### Inferences
- RealSim fit: AO gives the biggest single realism jump for the contact-heavy scenes: block on incline, ball on table, pendulum gantry joints, circuit components sitting on the board, the satellite near the planet. Recommended desktop setting: `<N8AO quality="medium" aoRadius={0.2–0.5 for a ~2–5 m scene} intensity={2–3} distanceFalloff={1} />`. Phone setting: `quality="performance" halfRes`.
- Glass cells, the vacuum tube and lenses make `transparencyAware` turn on, which roughly doubles the cost of those screen areas. In the gas-cell and optics scenes, set `depthWrite={false}` on the glass and consider `userData.cannotReceiveAO`, or turn AO off for that scene.
- The 2.x upgrade arrives through `n8ao ^2.0.0`. Check the lockfile to see whether 2.0.x or 2.1.0 is resolved; `npm update n8ao` gets the 2.1 speedups.
- Neural denoise is new (2.x). It is worth trying on desktop but costs more than plain Medium, so skip it on phones.

### Gaps
- I found no React 19 / R3F 9-specific bug reports for `<N8AO>` (none surfaced in searches). That is not proof of absence.
- The README benchmark is on an M5 Max only. I found no published phone numbers.
- Whether the `<N8AO>` R3F wrapper forwards the newer 2.x options (neural denoise, `accumulate`, `transparencyAware`) as props: the .d.ts does not list them, so set them through `ref` on the `N8AOPostPass` configuration.

## 3. Screen-space reflections and SSGI

### Takeaway
There is **no maintained, working WebGL SSR/SSGI package for three 0.187 + postprocessing 6.39**. realism-effects (last published May 2023) and screen-space-reflections (Aug 2022) are abandoned, and the forum reports them broken on current three. The working alternatives are drei `MeshReflectorMaterial` for planar floors, `Environment` reflections (static or a low-res `frames`-limited cube camera), and the path tracer for stills. SSGI exists in three's WebGPU/TSL node system, which is out of scope here.

### Cited Findings
- `realism-effects` latest is 1.1.2, published 2023-05-12, peers `postprocessing >=6.30.1, three >=0.148.0`. — [npm registry: realism-effects](https://registry.npmjs.org/realism-effects)
- `screen-space-reflections` latest is 2.5.0, published 2022-08-11. — [npm registry: screen-space-reflections](https://registry.npmjs.org/screen-space-reflections)
- A three.js forum thread from 2025-08-20 says realism-effects "has not been updated for two years" and is "not compatible with current threejs version". No maintained substitute library was named in it. — [discourse: Substitutes for realism-effects](https://discourse.threejs.org/t/substitutes-for-realism-effects/86443)
- three.js documents an `SSGINode`, which belongs to the node/TSL (WebGPU-oriented) pipeline. — [threejs.org SSGINode docs](https://threejs.org/docs/pages/SSGINode.html)
- @react-three/postprocessing 3.2.2 exports no SSR component (see the export list in section 1). — [unpkg: @react-three/postprocessing@3.2.2](https://unpkg.com/@react-three/postprocessing@3.2.2/dist/index.js)
- drei 10.7.9 `MeshReflectorMaterial` exposes `resolution`, `blur` ([x,y] or number) and `reflectorOffset`, among others (the type extends a custom `meshReflectorMaterialImpl`). — [unpkg: drei@10.7.9 core/MeshReflectorMaterial.d.ts](https://unpkg.com/@react-three/drei@10.7.9/core/MeshReflectorMaterial.d.ts)

### Inferences
- For RealSim, the one place reflections clearly matter is the glowing grid platform. A `MeshReflectorMaterial` floor (resolution 512–1024, blur [300,100], mixStrength low, roughness ~0.8) gives the "wet sci-fi lab floor" look with emissive rays and current dots mirrored in it. That is one extra scene render per frame, roughly doubling the draw cost, so make it desktop-only or use resolution 256 on phones. The other reflectors (glossy block, metal spheres, mirrors) already get convincing reflections from a good HDR `Environment`.
- The optics bench mirror: a planar mirror that must show the actual light ray reflected can use drei `MeshReflectorMaterial` (mirror=1) or three's `Reflector`. Remember the ray geometry itself comes from the physics engine; the mirror rendering is only cosmetic.
- Do not spend hackathon time forking realism-effects.

### Gaps
- I did not fetch the current MeshReflectorMaterial docs page, so prop defaults (mixBlur, mixStrength, depthScale, mirror) are **[unverified for 0.187]** beyond the three props confirmed in the .d.ts.
- I found no 2025–2026 maintained WebGL SSR fork that has been confirmed working with postprocessing 6.39.

## 4. Anti-aliasing with bloom: SMAA, FXAA, MSAA, TAA

### Takeaway
Use `<EffectComposer multisampling={0}>` + `<SMAA />` when N8AO is on (MSAA breaks AO). Without AO, `multisampling={4}` (MSAA) gives the cleanest geometric edges and works with Bloom. FXAA is the cheapest but blurriest. There is no TAA in postprocessing 6.x or @react-three/postprocessing.

### Cited Findings
- @react-three/postprocessing exports `SMAA` and `FXAA`, plus `EffectComposer` with a `multisampling?: number` prop. No TAA is exported. — [unpkg: @react-three/postprocessing@3.2.2 EffectComposer.d.ts](https://unpkg.com/@react-three/postprocessing@3.2.2/dist/EffectComposer.d.ts)
- N8AO: hardware MSAA "does NOT work with ambient occlusion"; use SMAA. — [N8AO README](https://github.com/N8python/n8ao)
- postprocessing 6.39.5 added a multisampling fallback in EffectComposer (#749). — [postprocessing releases](https://github.com/pmndrs/postprocessing/releases)
- realism-effects did ship a TRAA, but the package is unmaintained and incompatible (section 3). — [discourse thread](https://discourse.threejs.org/t/substitutes-for-realism-effects/86443)

### Inferences
- Thin glowing light rays, field lines and grid lines are the hardest case for AA. SMAA preserves thin bright lines better than FXAA. Bloom softens edges anyway, so after bloom the difference between SMAA and MSAA is small on emissive lines. For thin lines, drawing them as `Line2`/drei `<Line>` (screen-space width) helps more than any AA choice.
- Phones: the device pixel ratio (dpr 2–3) already acts like supersampling. Use `multisampling={0}` and either no AA or FXAA, and cap dpr at about 1.5 (section 11).

### Gaps
- I found no 2026 side-by-side comparison of SMAA, FXAA and MSAA with bloom in this stack. The above is inference.

## 5. Depth of field and light beams (god rays, volumetric spotlights)

### Takeaway
For the optics bench, the best-looking and cheapest "light beam" is not a post effect. Draw the ray geometry from the physics solution as emissive tubes/lines (HDR emissive above the bloom threshold), optionally plus a drei `<SpotLight volumetric>` cone or an additive-blended thin cylinder for haze. `GodRays` (postprocessing) suits a single bright "sun" source (for example the light-box bulb), not ray paths. Use DepthOfField sparingly (thumbnails / hero shots).

### Cited Findings
- `<GodRays>` props and defaults: `sun` (ref to a mesh), `blendFunction=SCREEN`, `samples=60`, `density=0.96`, `decay=0.9`, `weight=0.4`, `exposure=0.6`, `clampMax=1`, `kernelSize=SMALL`, `blur=true`, `resolutionX/Y=AUTO_SIZE`. The sun mesh "must not write depth and must be flagged as transparent", and correct occlusion needs `<EffectComposer autoClear={false}>`. — [react-postprocessing: GodRays](https://react-postprocessing.docs.pmnd.rs/effects/god-rays)
- drei 10.7.9 `SpotLight` supports `volumetric`, `attenuation`, `anglePower`, `radiusTop`, `radiusBottom`, `opacity`, `distance`, `depthBuffer` (for soft intersection with scene depth), `map` and `debug`. `SpotLightShadow` exists for projected textured shadows. — [unpkg: drei@10.7.9 core/SpotLight.d.ts](https://unpkg.com/@react-three/drei@10.7.9/core/SpotLight.d.ts)
- @react-three/postprocessing exports `DepthOfField`, `Autofocus`, `TiltShift` and `TiltShift2`. — [unpkg: @react-three/postprocessing@3.2.2](https://unpkg.com/@react-three/postprocessing@3.2.2/dist/index.js)

### Inferences
- GodRays is a radial screen-space blur centred on one sun. It cannot follow refracted paths through a lens, so it would visually contradict the physics-computed rays. Use it at most on the lamp.
- The drei volumetric SpotLight is a cone mesh with a fake falloff shader. It is cheap (one transparent draw) and phone-friendly, and works for the incoming parallel beam before the lens. Pass `depthBuffer` (from `useDepthBuffer`) to get soft intersections with the bench.
- A custom raymarched volume is not worth the cost here. Emissive geometry plus bloom already reads as "glowing ray".
- DepthOfField costs extra full-screen passes and blurs the labels students need to read. Turn it on only for gallery thumbnails.

### Gaps
- I did not find a cost measurement for GodRays or DepthOfField in postprocessing 6.39.

## 6. Glass and light: MeshTransmissionMaterial, MeshRefractionMaterial, Caustics

### Takeaway
`MeshTransmissionMaterial` (MTM) is the best-looking glass for lenses, the vacuum tube and the gas cell, but each MTM adds an extra scene render. Share one buffer across all glass via `transmissionSampler` or a `useFBO` `buffer`, and keep `samples` and `resolution` low. `Caustics` is near-free when baked once (`frames=1`) for static lenses on the bench. `MeshRefractionMaterial` is for env-map-only gem refraction (it ignores the scene), so it suits lenses less.

### Cited Findings
- MTM defaults: `transmission 1, thickness 0, backsideThickness 0, roughness 0, chromaticAberration 0.03, anisotropicBlur 0.1, distortion 0, distortionScale 0.5, temporalDistortion 0, buffer null, transmissionSampler false, backside false, resolution undefined (fullscreen), backsideResolution undefined, samples 6, background null`. `ior` is inherited from meshPhysicalMaterial. — [drei docs: MeshTransmissionMaterial](https://drei.docs.pmnd.rs/shaders/mesh-transmission-material)
- MTM "can still be expensive because it adds an extra render pass of the scene". Fewer samples and lower resolution are faster. With roughness, "a tiny buffer resolution such as 32x32" is suggested. The host mesh is removed from its own render. — [drei docs: MeshTransmissionMaterial](https://drei.docs.pmnd.rs/shaders/mesh-transmission-material)
- `transmissionSampler` uses three's shared internal transmission buffer, which is faster for several materials, but those materials "can't see other transparent or transmissive objects". Alternatively pass a shared `buffer` rendered once per frame with `useFBO`. — [drei docs: MeshTransmissionMaterial](https://drei.docs.pmnd.rs/shaders/mesh-transmission-material)
- `MeshRefractionMaterial` props: `bounces, ior, fresnel, aberrationStrength, color, fastChroma, envMap`. It refracts an env map, not the live scene. — [unpkg: drei@10.7.9 core/MeshRefractionMaterial.d.ts](https://unpkg.com/@react-three/drei@10.7.9/core/MeshRefractionMaterial.d.ts)
- `Caustics` props: `frames=1` (`Infinity` for runtime), `causticsOnly=false`, `backside=false`, `ior=1.1`, `backsideIOR=1.1`, `worldRadius=0.3125`, `intensity=0.05`, `color=white`, `resolution=2048`, `lightSource=[5,5,5]` (or an Object3D ref). With `frames=1` it "will not take resources any longer". Runtime caustics need low resolution (example 256) and no backside. — [drei docs: Caustics](https://drei.docs.pmnd.rs/staging/caustics)

### Inferences
- Optics lens settings: MTM `samples={4} resolution={512} thickness={0.2} ior={1.5} chromaticAberration={0.02} anisotropicBlur={0} roughness={0}`, with one shared `buffer` across all lenses. Phones: swap to plain `meshPhysicalMaterial transmission={1}` (one shared three.js transmission pass) or `transmissionSampler`.
- Gas cell and vacuum tube: these are big, thin glass shells that cover a lot of screen, so the MTM cost hurts here. `meshPhysicalMaterial` with `transmission 1, thickness 0.02, roughness 0.05`, or even a plain transparent standard material with an env-map fresnel, may look 90% as good. Molecules inside must still be visible; the three.js transmission buffer does not see other transparent objects, so keep molecules opaque.
- Caustics must stay cosmetic. The `ior` passed to Caustics is a visual value. If the scene shows a focal spot, its position must come from the physics Solution, not from where the caustic texture happens to be brightest. Flag this in code.

### Gaps
- I found no 2025–2026 report of MTM bugs specific to three 0.18x, and no phone benchmarks.
- I did not verify whether `Caustics` works correctly together with MTM on the same mesh in drei 10.7.9.

## 7. Shadows: SoftShadows (PCSS), AccumulativeShadows, ContactShadows, BakeShadows

### Takeaway
For animated scenes (pendulum, falling objects, rolling ball), use one directional shadow map (PCFSoft, 1024–2048) or `ContactShadows` with limited `frames`. `AccumulativeShadows` + `RandomizedLight` gives the best-looking soft ground shadows but only for static objects, or after motion settles. `SoftShadows` (PCSS) patches three's shader chunks and costs `samples` taps per shadowed pixel. `BakeShadows` freezes shadow maps for fully static set pieces.

### Cited Findings
- `AccumulativeShadows` defaults: `frames 40, blend 100, limit Infinity, temporal false, opacity 1, alphaTest 0.65, color black, colorBlend 2, resolution 1024`. It "has zero performance impact after all frames have accumulated". "Temporal accumulates shadows over time which is more performant but has a visual regression over instant results." `limit` is "usually to get some performance back once a movable scene has settled". — [drei docs: AccumulativeShadows](https://drei.docs.pmnd.rs/staging/accumulative-shadows)
- drei 10.7.9 `SoftShadows` props are `size`, `samples` and `focus` (no others). `ContactShadows` props include `opacity, width, height, blur, near, far, smooth, resolution, frames, scale, color, depthWrite`. `BakeShadows` takes no props. — [unpkg: drei@10.7.9 core/softShadows.d.ts](https://unpkg.com/@react-three/drei@10.7.9/core/softShadows.d.ts); [ContactShadows.d.ts](https://unpkg.com/@react-three/drei@10.7.9/core/ContactShadows.d.ts); [BakeShadows.d.ts](https://unpkg.com/@react-three/drei@10.7.9/core/BakeShadows.d.ts)

### Inferences
- Static set pieces (optics bench, circuit board, gantry frame, table): `AccumulativeShadows temporal frames={60}` under them, then let motion use a cheap ContactShadows or a single dynamic light. The incline block and pendulum bob move, so they need a live shadow. ContactShadows re-renders a depth pass each frame (`frames=Infinity` by default **[unverified default]**), which costs about one extra render of the casters at low resolution.
- SoftShadows PCSS looks the most physical (penumbra grows with distance) and helps the pendulum shadow read as height, but it costs per-pixel taps. Keep `samples` ≤ 10 on phones, or skip it.
- In the dark sci-fi look, many glowing objects are emissive and should not cast shadows. Turn `castShadow` off for rays, field lines and current dots.

### Gaps
- I did not fetch the RandomizedLight props (the docs page content was truncated), nor any 2026 reports of SoftShadows breaking with three 0.18x shader-chunk changes. SoftShadows works by patching `ShaderChunk`; that it still works on 0.187 is **[unverified for 0.187]**. Test it.

## 8. Environment lighting: HDR files, Lightformers, ground projection, tone mapping

### Takeaway
Self-host a 1k (desktop: 2k) Poly Haven `.hdr` (or a custom `Lightformer` rig rendered once) via `<Environment files=... environmentIntensity=... environmentRotation=...>`. Never use `preset` in production because it fetches from a CDN. For a dark sci-fi lab with strong emissive glows, AgX or ACES both work. AgX gives more natural highlight desaturation but needs retuning (exposure and contrast). Neutral is for product-accurate colour, not a moody look. Bloom must run on linear HDR before tone mapping.

### Cited Findings
- drei `Environment` props: `background` (false/true/"only"), `backgroundBlurriness` (0; three 0.146+), `backgroundIntensity` (1; 0.163+), `backgroundRotation` (0; 0.163+), `environmentIntensity` (1; 0.163+), `environmentRotation` (0; 0.163+), `files` (a single HDR/EXR/JPG/WEBP or a six-image cube), `path`, `preset`, `scene`, `encoding`, `resolution` (256 in examples), `frames`, `near/far` (1/1000), and `ground` ({height 15, radius 60, scale 1000}). — [drei docs: Environment](https://drei.docs.pmnd.rs/staging/environment)
- "`preset` property is not meant to be used in production environments and may fail as it relies on CDNs." Self-host via @pmndrs/assets and "Always use dynamic imports to avoid making this part of your main bundle." — [drei docs: Environment](https://drei.docs.pmnd.rs/staging/environment)
- drei 10.7.9 `Lightformer` props: `form ('circle'|'ring'|'rect'|'plane'|'box')`, `intensity`, `color`, `scale`, `target`, `map`, `toneMapped`, `light` (an optional real pointLight). — [unpkg: drei@10.7.9 core/Lightformer.d.ts](https://unpkg.com/@react-three/drei@10.7.9/core/Lightformer.d.ts)
- three 0.187 constants include `AgXToneMapping = 6` and `NeutralToneMapping = 7`. — [unpkg: three@0.187.0 src/constants.js](https://unpkg.com/three@0.187.0/src/constants.js)
- "AgX Base is less saturated than ACES Filmic by design." For a scene already composed and lit for ACES Filmic, "don't expect immediate improvement swapping them out". — [discourse: Is AgX tonemapping implemented correctly?](https://discourse.threejs.org/t/is-agx-tonemapping-implemented-correctly/60609)
- Khronos PBR Neutral aims at true-to-life colour for product rendering ("richer and more visually-true colors" than linear). — [gamedev.net: Khronos PBR Neutral](https://gamedev.net/news/khronos-pbr-neutral-tone-mapper-released-for-true-to-life-color-rendering-of-3d-objects-r2733)
- Don McCurdy's emission and bloom workflow: set up lighting with tone mapping on from the start (his example uses AgX at exposure 0.5). "Emissive surfaces intended to bloom should have higher total luminance than the surrounding scene." Use a much higher intensity for emissives so that reflections don't bloom. The threshold is measured in luminance (Rec. 709 weights, so saturated blue bloom fires late). Tone mapping and the output colour-space conversion must come *after* bloom. — [Don McCurdy: Emission and bloom](https://www.donmccurdy.com/2024/04/27/emission-and-bloom/)
- Tone mapping pushes bright emissive cores toward white while the halo stays saturated, which is the intended look. — [discourse: pmndrs postprocessing tone mapping guidance](https://discourse.threejs.org/t/pmndrs-post-processing-tone-mapping-guidance/59374)

### Inferences
- In @react-three/postprocessing, put `<ToneMapping mode={ToneMappingMode.AGX | ACES_FILMIC}>` as the last effect (or set it on the Canvas `gl`, but not both). Keep `Bloom luminanceThreshold` at about 1 with `mipmapBlur`, and set the emissive intensity of rays, field lines and current dots to 4–20 so only they bloom.
- Blue electric-field lines and blue rays have low Rec. 709 luminance (blue weight 0.0722), so they need a higher `emissiveIntensity` than red or green to bloom equally. This is a visual value only.
- HDR size: a 1k equirect `.hdr` is about 1.5–2 MB and suffices for reflections when `background` is the custom sky dome. 2k is only needed when the HDR is the visible background **[size figures from general experience, unverified]**. A Lightformer rig (`<Environment resolution={256} frames={1}>` + 3–4 rect Lightformers) costs no download and gives studio-style strip highlights on the metal and glass, matching the sci-fi look better than an outdoor HDRI.

### Gaps
- No direct 2026 side-by-side of AgX vs ACES vs Neutral with bloom in this stack was found. Test the choice per scene.
- Not verified: whether `ground` projection still uses three's `GroundedSkybox` internally in drei 10.7.9.

## 9. Baked lighting / lightmaps from Blender

### Takeaway
Baking AO and lighting into textures in Blender for static set pieces (bench, board, gantry, table, platform) is the cheapest route to "path-traced" quality on phones. The runtime cost is zero beyond texture memory.

### Cited Findings
- `AccumulativeShadows` "has zero performance impact after all frames have accumulated", which is drei's runtime analogue of baking. — [drei docs: AccumulativeShadows](https://drei.docs.pmnd.rs/staging/accumulative-shadows)
- three-gpu-pathtracer ships an `AmbientOcclusionMaterial` and `BakedGeometry` utilities in 0.0.28, which hint at in-browser AO baking. — [unpkg: three-gpu-pathtracer@0.0.28 file list](https://unpkg.com/three-gpu-pathtracer@0.0.28/?meta)

### Inferences
- Workflow: model the static props in Blender → unwrap UV2 → bake AO (and optionally Combined) at 1–2k → export glTF with `aoMap`/`lightMap` on the second UV set → compress to KTX2 (section 11). Moving objects (block, bob, satellite, molecules) stay dynamic.
- This has to be done per set piece. The scenes are currently procedural (built in code), so baking only pays off if the set pieces become glTF assets.

### Gaps
- I did not research a 2026 Blender-to-three lightmap guide. Workflow details are general knowledge **[unverified for 0.187]**.

## 10. three-gpu-pathtracer / @react-three/gpu-pathtracer for stills and thumbnails

### Takeaway
`three-gpu-pathtracer` 0.0.28 (2026-11-02) requires `three >=0.187.0`, so it matches the stack exactly, and it still exports `WebGLPathTracer`. Its README now leads with a WebGPU path tracer, though. The React wrapper `@react-three/gpu-pathtracer` 0.3.2 is stale: it pins `three-gpu-pathtracer ^0.0.23`, which for 0.0.x semver means exactly 0.0.23 (July 2025). For gallery thumbnails, use the vanilla `WebGLPathTracer` directly in a small offscreen "render thumbnail" component, not the R3F wrapper.

### Cited Findings
- three-gpu-pathtracer `latest` 0.0.28 (2026-11-02) has peers `three >=0.187.0`, `three-mesh-bvh >=0.9.17` and `xatlas-web ^0.1.0`. — [npm registry: three-gpu-pathtracer](https://registry.npmjs.org/three-gpu-pathtracer)
- 0.0.28 `src/index.js` still exports `WebGLPathTracer`, `PathTracingSceneGenerator`, `PhysicalCamera`, `EquirectCamera`, `PhysicalSpotLight`, `ShapedAreaLight`, `BlurredEnvMapGenerator`, `DenoiseMaterial`, `FogVolumeMaterial` and `AmbientOcclusionMaterial` (plus the deprecated `PhysicalPathTracingMaterial` and `PathTracingRenderer`). The package also contains a `src/webgpu/` tree, including an FSR upscaler. — [unpkg: three-gpu-pathtracer@0.0.28 src/index.js](https://unpkg.com/three-gpu-pathtracer@0.0.28/src/index.js)
- The README now documents `WebGPUPathTracer` (`setScene(scene, camera)`, `renderSample()`). It says "Only MeshStandardMaterial and MeshPhysicalMaterial are supported", that emissives work but without MIS, and that the WebGPU tracer "is not yet stable" (lock the three-mesh-bvh version). — [three-gpu-pathtracer README](https://github.com/gkjohnson/three-gpu-pathtracer)
- @react-three/gpu-pathtracer `latest` 0.3.2 (published 2025-07-07) depends on `three-gpu-pathtracer ^0.0.23`. That version's peers are `three >=0.151.0` and `three-mesh-bvh >=0.7.4`. — [npm registry: @react-three/gpu-pathtracer](https://registry.npmjs.org/@react-three/gpu-pathtracer); [npm: three-gpu-pathtracer 0.0.23](https://registry.npmjs.org/three-gpu-pathtracer/0.0.23)
- three-mesh-bvh latest is 0.9.18 (2026-11-03), while drei 10.7.9 depends on `three-mesh-bvh ^0.8.3`. — [npm registry: three-mesh-bvh](https://registry.npmjs.org/three-mesh-bvh); [npm registry: @react-three/drei](https://registry.npmjs.org/@react-three/drei)

### Inferences
- Installing three-gpu-pathtracer 0.0.28 brings in three-mesh-bvh 0.9.x alongside drei's 0.8.x. npm will nest the two copies. That works, but doubles the bvh code in the bundle, so lazy-load the path tracer only on the "render thumbnail" route.
- Custom ShaderMaterials (grid shader, the sky dome, drei MTM, field-line shaders) are not path-traceable. Only standard and physical materials render. For thumbnails, swap them for `MeshPhysicalMaterial` equivalents (emissive for glows).
- Better approach for the gallery: pre-render thumbnails offline at build time (a Playwright script or a one-off page), save them as WebP, and ship static images. No runtime cost, and works on phones.

### Gaps
- No 2026 report confirming that @react-three/gpu-pathtracer 0.3.2 works with R3F 9.8 + three 0.187 was found.
- `WebGLPathTracer` option names (`renderScale`, `tiles`, `minSamples`, `dynamicLowRes`, `fadeDuration`) were not confirmed from the current README, which now shows the WebGPU API. **[unverified for 0.0.28]**

## 11. Performance tooling

### Takeaway
Use drei `PerformanceMonitor` (+ `AdaptiveDpr`/`AdaptiveEvents`) for automatic quality scaling, drei `StatsGl` (or `Stats`) for dev metrics, `Instances`/`Merged`/`InstancedMesh` for molecules, current dots and field-line particles, `Detailed` for LOD on the planet, `useKTX2`/`Ktx2` for textures, and `frameloop="demand"` for the static statics scenes. **r3f-perf 7.2.3 is stale** (last published Nov 2024, depends on drei ^9). It drags a second drei into the bundle, and there are open React 19 / R3F 9 issues.

### Cited Findings
- r3f-perf `latest` 7.2.3 was published 2024-11-08. Peers are `@react-three/fiber >=8.0, react >=18`, and it has a hard **dependency** on `@react-three/drei ^9.103.0` plus zustand ~4.5.2. — [npm registry: r3f-perf](https://registry.npmjs.org/r3f-perf)
- Open r3f-perf issues: "font failed to load (NextJs 15 - React 19 - R3F 9)" (#59, 2024-11-06); "GPU Usage Sensor Not Reporting/Utilized When Using React 19 StrictMode" (#67, 2025-12-10); and a request to move drei into peerDependencies (#62, 2025-01-27). — [r3f-perf #59](https://github.com/utsuboco/r3f-perf/issues/59); [#67](https://github.com/utsuboco/r3f-perf/issues/67); [#62](https://github.com/utsuboco/r3f-perf/issues/62)
- `three-perf` 1.0.11 (2025-06-09, peer `three >=0.170`) is the vanilla alternative. — [npm registry: three-perf](https://registry.npmjs.org/three-perf)
- drei 10.7.9 ships `PerformanceMonitor`, `Stats`, `StatsGl`, `Preload`, `Ktx2`, `BakeShadows`, `AdaptiveDpr` (prop `pixelated`), `Detailed` (prop `hysteresis`, wraps THREE.LOD), `Instances`/`Instance`/`Merged`/`createInstances` (props `range`, `limit`, `frames`) and `Bvh` (`firstHitOnly`, `strategy`, `maxLeafTris`, `indirect`). — [unpkg: drei@10.7.9 core/](https://unpkg.com/@react-three/drei@10.7.9/core/)
- `PerformanceMonitor` defaults: `ms 250, iterations 10, threshold 0.75, flipflops Infinity, factor 0.5, step 0.1`, with callbacks `onIncline/onDecline/onChange/onFallback`. Recommended patterns: dpr toggle 1–2; mapping `factor` to dpr clamped 0.5–2; `flipflops={3}` with `onFallback` → dpr 1. `usePerformanceMonitor` lets nested components react on their own. — [drei docs: PerformanceMonitor](https://drei.docs.pmnd.rs/performances/performance-monitor)

### Inferences
- Concrete RealSim pattern: `<Canvas dpr={dpr} frameloop={isAnimating ? 'always' : 'demand'}>` + `<PerformanceMonitor onDecline={() => setTier('low')} onIncline={...} flipflops={3} onFallback={() => setTier('low')}>`. The quality tier then switches N8AO (`halfRes`/off), MTM→physical transmission, the reflector floor on/off, and shadows PCSS→basic.
- `frameloop="demand"` is a big battery win for statics scenes (cables, beam), which are motionless until the student changes a value. Call `invalidate()` when the Spec or Solution changes. Animated labs keep `always`.
- Instancing: gas molecules (hundreds of spheres), current dots and field-line particles should be one `InstancedMesh` each. drei `<Instances>` is convenient up to about 1–2k instances. Beyond that, write matrices directly into an `InstancedMesh` in `useFrame` (drei's `Instance` component has per-instance React overhead). Positions come from the physics solution; the renderer only copies them.
- `BatchedMesh` (three core) suits many different static geometries with one material, such as circuit components. It is a medium-impact optimisation; draw-call counts here are probably already low.
- Dev metrics: `<StatsGl />` from drei, or `three-perf`, instead of r3f-perf. If r3f-perf is used anyway, expect a duplicate drei 9 in node_modules.

### Gaps
- I did not verify the current drei `Ktx2`/`useKTX2` transcoder-path defaults, nor whether `StatsGl` reports GPU time on Safari.

## 12. Ranking: visual impact per cost for RealSim, with phone feasibility

### Takeaway
Ranked by "visible improvement ÷ frame cost" for this specific dark-lab, emissive-heavy, mostly simple-geometry app:

| Rank | Upgrade | Visual impact | Cost | Phone | Notes |
|---|---|---|---|---|---|
| 1 | Correct HDR emissive + Bloom (mipmapBlur) + tone mapping order, AgX or ACES tuned | Very high (rays, current, field lines) | ~1 bloom chain, already present | Yes | Mostly a tuning job; see section 8 |
| 2 | Self-hosted Environment / Lightformer rig (`frames={1}`) | High (all PBR metal and glass) | ~0 after first frame | Yes | Never use `preset` in prod |
| 3 | N8AO `quality="medium"` (desktop) / `"performance" halfRes` (phone) | High (grounding, contacts) | ~0.7 ms desktop 1080p | Yes with halfRes | Swap MSAA for SMAA; glass doubles cost |
| 4 | AccumulativeShadows (static set) + ContactShadows / 1 shadow map (movers) | High | ~0 after accumulation + 1 small depth pass | Yes | |
| 5 | PerformanceMonitor + AdaptiveDpr + `frameloop="demand"` | (enables the rest) | negative (saves) | Essential | |
| 6 | Instancing for molecules, dots, particles | (enables density) | negative (saves) | Essential | |
| 7 | SMAA | Medium (thin lines) | Low | Optional | |
| 8 | MeshTransmissionMaterial on lenses (shared buffer, samples 4, res 512) | High in the optics scene only | 1 extra scene render | Fallback to physical transmission | |
| 9 | MeshReflectorMaterial floor | Medium-high (sci-fi floor) | 1 extra scene render | Low-res or off | |
| 10 | Baked Caustics (`frames=1`) under lenses | Medium (wow moment) | ~0 after bake | Yes | Cosmetic only, never an optics result |
| 11 | drei volumetric SpotLight for the beam source | Medium | 1 transparent draw | Yes | |
| 12 | SoftShadows PCSS | Medium (pendulum height cue) | Per-pixel taps | Low samples or off | Verify on 0.187 |
| 13 | Blender-baked lightmaps | High for static props | ~0 runtime, high authoring | Best phone option | Only if props become glTF |
| 14 | Path-traced thumbnails (offline / lazy) | High for the gallery | Offline | Ship static images | Use vanilla WebGLPathTracer 0.0.28 |
| 15 | DepthOfField / GodRays | Low-medium, can hurt legibility | Multiple full-screen passes | No | Thumbnails or the lamp only |
| X | SSR / SSGI (realism-effects) | n/a | n/a | n/a | **Not usable on three 0.187 WebGL** |
| X | r3f-perf | n/a | n/a | n/a | Stale; use StatsGl / three-perf |

Sources for each row are in the sections above.

### Cited Findings
- N8AO cost figures and halfRes speedups — [N8AO README](https://github.com/N8python/n8ao)
- MTM extra-pass cost — [drei docs: MeshTransmissionMaterial](https://drei.docs.pmnd.rs/shaders/mesh-transmission-material)
- Zero cost after accumulation (AccumulativeShadows) and after a single bake (Caustics `frames=1`) — [drei docs: AccumulativeShadows](https://drei.docs.pmnd.rs/staging/accumulative-shadows); [drei docs: Caustics](https://drei.docs.pmnd.rs/staging/caustics)
- realism-effects / SSR packages stale — [npm: realism-effects](https://registry.npmjs.org/realism-effects); [discourse](https://discourse.threejs.org/t/substitutes-for-realism-effects/86443)

### Inferences
- The ordering above is my synthesis, not a published benchmark. The "cost" column comes from the documented number of extra passes, not from measurements on RealSim. Measure with StatsGl and the N8AO debug mode (`enableDebugMode()`, which needs `EXT_disjoint_timer_query_webgl2` in Chromium) before committing.
- Recommended quality tiers: **High** (desktop) = ranks 1–12 except PCSS optional. **Low** (phone or PerformanceMonitor decline) = Bloom + Environment + N8AO halfRes performance (or off) + ContactShadows + physical transmission + no reflector + dpr ≤ 1.5.

### Gaps
- No phone benchmarks for any of these effects in this exact stack were found. Phone feasibility is inferred from pass counts.
