# Beautiful scientific / educational 3D visualization on the web (three.js / R3F), Nov 2026

Context checked locally (installed in `frontend/node_modules` on 16 Nov 2026): three 0.187.0, @react-three/fiber 9.8.2, @react-three/drei 10.7.9, @react-three/postprocessing 3.2.2, postprocessing 6.39.6; `meshline` and `troika-three-text` are already present as drei dependencies. Versions of other libraries below were read from the npm registry on 16 Nov 2026.

Guiding constraint for every technique below: the renderer only draws arrays it is given (field-line polylines, ray segments, particle positions per frame, string displacement samples, orbit points). Shaders may animate *appearance* (dash offset, glow pulse, texture scroll) but must not integrate fields or compute physics. Where a technique traditionally computes physics on the GPU (GPGPU flow-field particles, LIC), the notes say how to repurpose it for data-driven use.

## Vector fields and field lines (streamlines, flowing particles, LIC, glyphs, line types)

### Takeaway
For RealSim, the best-looking and safest approach is: backend-precomputed field-line polylines drawn as fat lines (drei `<Line>` = Line2) or tubes, with "flow" made purely visual by animating a dash offset or a scrolling texture along the line's arc length; add instanced arrow glyphs for a sampled grid. GPU streamline integration (GPGPU/RK4 in GLSL) and LIC look great but compute the field on the GPU, which conflicts with the "renderer never computes physics" rule unless the field is supplied as a precomputed texture.

### Cited Findings
- drei's `<Line>` wraps three's `Line2`/`LineMaterial` (screen-space fat lines); the installed typings expose `vertexColors`, `segments` and all `LineMaterialParameters` (so `dashed`, `dashSize`, `gapSize`, `dashOffset`, `lineWidth`) — local `@react-three/drei/core/Line.d.ts` (drei 10.7.9) / [drei repo](https://github.com/pmndrs/drei)
- Line2 dashes only work after calling `computeLineDistances()`, and distances must be recomputed whenever vertices change — [three.js forum: Making a line2 with dashed material](https://discourse.threejs.org/t/making-a-line2-with-dashed-material/19322); [three.js forum: Dashed Line2 Material](https://discourse.threejs.org/t/dashed-line2-material/10825)
- "Line2 generated fat line can use dashOffset property to make a flow effect" — the simplest route to animated flow on drei `<Line>` — [three.js forum: dashed line with arrow heads](https://discourse.threejs.org/t/how-to-give-each-dashed-line-part-an-arrow-shaped-head/79674)
- Line2 material cannot take textures; for texture-driven flow people switch to MeshLine; Codrops' "Animated Mesh Lines" adds parameters to `MeshLineMaterial` to animate dashes directly in the shader — [three.js forum: animated line component](https://discourse.threejs.org/t/help-with-implementing-an-animated-line-component/68836); [Codrops: Animated Mesh Lines](https://tympanus.net/codrops/2019/01/08/animated-mesh-lines/)
- `meshline` latest is 3.3.1 on npm, and drei's `Trail` is built on `MeshLineGeometry` from `meshline` (so it's already a transitive dependency) — [npm registry: meshline](https://registry.npmjs.org/meshline/latest); local `@react-three/drei/core/Trail.d.ts`
- `three-streamlines` (npm) "visualises three dimensional vector fields in browser using stream lines" (static lines) — [npm: three-streamlines](https://npmjs.com/package/three-streamlines)
- GPGPU flow-field particle pattern: `GPUComputationRenderer` stores positions/velocities in float textures; a fragment shader samples a field and writes new positions each frame; the render pass reads that texture in the vertex shader — [Codrops: Dreamy Particle Effect with GPGPU (Dec 2024)](https://tympanus.net/codrops/2024/12/19/crafting-a-dreamy-particle-effect-with-three-js-and-gpgpu/); [Three.js Journey: GPGPU flow field particles](https://threejs-journey.com/lessons/gpgpu-flow-field-particles-shaders)
- fieldplay integrates particle positions with RK4 on the GPU, with the field defined in GLSL (the canonical "pretty vector field" look) — [fieldplay (GitHub)](https://github.com/mxfh/fieldplay)
- Google Experiments "Vector Stream" is an example of the flowing-particle aesthetic — [Experiments with Google: Vector Stream](https://experiments.withgoogle.com/vector-stream)
- `@interverse/three-particles` accepts a 3D vector-field texture and has GPU trails from position history, but requires WebGPU and is tiny (~139 downloads) — [pkgstats: @interverse/three-particles](https://www.pkgstats.com/pkg:@interverse/three-particles) (WebGPU-only, low adoption)
- LIC (Cabral & Leedom, SIGGRAPH 1993) convolves a noise texture along integral curves of the field to image it at high resolution — [Wikipedia: Line integral convolution](https://www.wikipedia.org/wiki/Line_integral_convolution); [Cabral & Leedom paper](https://courses.cs.duke.edu/spring03/cps296.8/papers/cabralLineIntegralConvolutions.pdf)
- WebGL/Canvas implementations of several LIC papers exist (philogb); VTK.js ships a `vtkSurfaceLICMapper` for surface LIC in the browser; MIT TEAL used DLIC for E&M teaching visuals — [philogb: Playing with LIC](https://philogb.github.io/blog/2012/08/14/playing-with-line-integral-convolutions); [Kitware: Surface LIC with VTK.js](https://kitware.com/visualize-surface-vector-fields-with-vtk-js); [MIT TEAL DLIC article](https://web-mit-edu.ezproxyberklee.flo.org/8.02t/www/TEALsim/visualizations/resources/DLICArticle.pdf)
- No three.js-specific LIC shader/library was found; the recommended route is porting philogb's WebGL code into a `ShaderMaterial` — [search synthesis; philogb](https://philogb.github.io/blog/2012/08/14/playing-with-line-integral-convolutions)
- drei also exports `Segments` (many independent line segments in one draw call), `Instances`/`Merged` (instanced meshes), `QuadraticBezierLine` — local drei 10.7.9 typings (`core/Segments.d.ts`, `core/Instances.d.ts`) / [drei repo](https://github.com/pmndrs/drei)

### Inferences
- Recommended stack for electric field lines: backend returns N polylines (already integrated with SciPy) + per-vertex |E| → render with drei `<Line vertexColors lineWidth dashed>` (colour by field magnitude using a perceptual ramp), animate `material.dashOffset -= dt*speed` in `useFrame` so dashes "flow" from + to − charges. Speed can be a constant visual value (not field-dependent) to respect provenance; or, if speed should encode |E|, the backend should supply it.
- For 3D depth cues, field lines read better as thin tubes (`TubeGeometry` from the provided points) with a lit material + emissive core than as constant-pixel-width Line2, because tubes shade and occlude; Line2 is better for top-down/2D-like views and many lines. Mixing is fine: tubes for a few hero lines, Line2 for the rest.
- "Flowing particles along precomputed lines" without GPU physics: pack all polylines into one texture (or attribute array) of arc-length-parametrized points; each particle gets (lineId, phase). In the vertex shader, position = sample(line, fract(phase + time*speed)). This is pure interpolation of supplied data, so it respects the "renderer never computes physics" rule while giving the fieldplay look for thousands of particles in one draw call.
- Glyph/arrow fields: one `InstancedMesh` (cone+cylinder merged) with per-instance matrix (position, orientation from supplied vector) and per-instance colour; a few thousand arrows are trivial. Scale glyph length with a log or clamped mapping (state the mapping in the legend) so near-charge singularities don't dominate.
- LIC only makes sense on a plane (e.g. a 2D slice through the dipole); the backend could compute the LIC image with NumPy (or supply the field on a grid as a texture) and the frontend just displays it as a texture — physics stays server-side.

### Gaps
- No maintained, R3F-native "vector field / streamline" library was found; `three-fatline` and `@lume`-style line libs were not verified in this pass. `three-streamlines` maintenance status/version not checked.
- No benchmark numbers found for Line2 vs MeshLine vs tubes at hundreds of lines.

## Light rays and beams (volumetric beams, laser glow, dispersion, refraction through glass)

### Takeaway
Draw each ray segment (computed by the optics engine) as an emissive, non-tone-mapped line or thin cylinder so it blooms, optionally wrapped in a soft additive "fresnel/cone" shell for a volumetric feel; render the lens with drei `MeshTransmissionMaterial` (has `chromaticAberration`) or `MeshRefractionMaterial` so the glass itself looks real — but keep the *ray paths* from the physics engine, not from the material's refraction.

### Cited Findings
- drei `MeshTransmissionMaterial` builds on `MeshPhysicalMaterial` with layered shaders; has `chromaticAberration` (default 0.03), `anisotropicBlur`, `samples`, `backside`/`backsideThickness`, and can see other transmissive objects — [drei docs: MeshTransmissionMaterial](https://drei.docs.pmnd.rs/shaders/mesh-transmission-material); props confirmed in local `core/MeshTransmissionMaterial.d.ts`
- Codrops: `chromaticAberration` from 0.0–1.0; low values ≈ real glass, higher values give rainbow edges — [Codrops: Warping 3D text inside a glass torus (Mar 2025)](https://tympanus.net/codrops/2025/03/13/warping-3d-text-inside-a-glass-torus/)
- Manual dispersion: render R, G, B copies with slightly different refraction ratios and combine; or use a screen-space chromatic aberration post pass — [Makerforce: Faking Refraction in ThreeJS](https://makerforce.io/faking-refraction-in-threejs/); [three.js forum: Chromatic Aberration](https://discourse.threejs.org/t/chromatic-aberation/20044)
- drei also exports `MeshRefractionMaterial` and `Caustics` — local drei 10.7.9 typings / [drei repo](https://github.com/pmndrs/drei)
- Volumetric cone light by raymarching in a post-processing pass: reconstruct world position from depth, SDF cone with `smoothstep` edges, shadow map from a light camera, Henyey-Greenstein phase + Beer's law + FBM noise; cutting 250→50 steps (step 0.05→0.5) gave similar quality, with blue-noise dithering to hide banding — [Maxime Heckel: On Shaping Light](https://blog.maximeheckel.com/posts/shaping-light-volumetric-lighting-with-post-processing-and-raymarching/)
- Codrops coding session recreating volumetric light rays with fragment shaders — [Codrops: Volumetric Light Rays with Three.js (2022)](https://tympanus.net/codrops/2022/06/27/volumetric-light-rays-with-three-js)
- `three-good-godrays` 0.12.2 (published 5 Nov 2026) peer-depends on `three >=0.125 <0.188` and `postprocessing ^6.33.4` — compatible with the installed three 0.187 / postprocessing 6.39 — [npm registry: three-good-godrays](https://registry.npmjs.org/three-good-godrays); README notes some shadow-map types are incompatible — [three-good-godrays README](https://cdn.jsdelivr.net/npm/three-good-godrays@0.12.0/README.md)
- GPU Gems 3 (Mitchell) volumetric light scattering as a post-process has a three.js gist implementation — [gist](https://gist.github.com/wonglok/2bc240ae814b44f1dc359fd3350a87b6)

### Inferences
- "Laser" look recipe (cheap, WebGL): core = drei `<Line lineWidth={2}>` or a thin cylinder with `meshBasicMaterial color={[4,1.2,0.6]} toneMapped={false}` so it exceeds the bloom threshold; halo = a slightly wider cylinder/billboard quad with an additive, fresnel-faded or radial-falloff shader at low opacity; plus Bloom with `luminanceThreshold≈1`. A faint dust/haze (drei `Sparkles` at very low opacity) near the beam sells "volumetric" without raymarching.
- For dispersion through a prism, the optics engine should emit separate ray polylines per wavelength (e.g., 7 sample wavelengths with Cauchy n(λ)); the renderer colours each by a wavelength→sRGB table. Using `chromaticAberration` on the glass is decoration only and must not be presented as the computed dispersion.
- Full raymarched volumetrics (Heckel) are a post-pass with shadow maps — costly and not needed for thin rays; reserve for a hero shot (e.g., a lamp beam into the lens).

### Gaps
- No ready-made R3F "laser/beam" component with verified quality was found (a 21st.dev "Volumetric Beams" component exists but was not inspected).

## Particle systems (three.quarks, instancing, custom-shader points, GPGPU) for thousands of data-driven particles

### Takeaway
For data-driven gas molecules (positions supplied per frame), use a single `THREE.Points` (custom shader, soft round sprites) or one `InstancedMesh` of low-poly spheres, and upload positions as a Float32Array attribute or a float DataTexture once per frame; interpolate between supplied frames in the vertex shader. three.quarks (0.17.1, R3F bindings `quarks.r3f`) is an emitter/VFX library — good for decorative effects (sparks, smoke) but not for molecules whose positions come from the physics engine.

### Cited Findings
- three.quarks: high-performance particle/VFX library for three.js in TypeScript; `BatchedRenderer` batches all systems to minimise draw calls; renderers include Billboard, Stretched Billboard, Mesh and Trail (ribbon trails); behaviours like colour/size over lifetime, sub-emitters, JSON import from a visual editor; WebGPU rendering is still an unchecked roadmap item, with an experimental `quarks.nodes` package for WebGPU compute — [three.quarks GitHub](https://github.com/Alchemist0823/three.quarks)
- three.quarks 0.17.1 published 21 May 2026, peer `three >=0.182.0`; `quarks.r3f` 0.17.1 (same date) peer `@react-three/fiber >=8`, `react >=18`, `three >=0.182`, `three.quarks >=0.17` — compatible with three 0.187 / R3F 9 — [npm registry: three.quarks](https://registry.npmjs.org/three.quarks); [npm registry: quarks.r3f](https://registry.npmjs.org/quarks.r3f)
- R3F particles via `<points>` + `bufferGeometry` + `bufferAttribute attach="attributes-position"`; CPU updates in `useFrame` require `needsUpdate = true` and become "pretty expensive" as counts grow — [Maxime Heckel: The magical world of particles with R3F and shaders](https://blog.maximeheckel.com/posts/the-magical-world-of-particles-with-react-three-fiber-and-shaders/)
- With `shaderMaterial` you lose `sizeAttenuation` and must recreate it (`gl_PointSize = size * (1.0 / -viewPosition.z)`); soft "points of light" come from a `gl_PointCoord` distance falloff; `AdditiveBlending` makes overlaps glow — [Maxime Heckel, same post](https://blog.maximeheckel.com/posts/the-magical-world-of-particles-with-react-three-fiber-and-shaders/)
- FBO/GPGPU in R3F with `useFBO` + `createPortal`: a 128×128 target = 16,384 particles; author reports pushing "way over 1 million particles" on an M1 MacBook Pro — [Maxime Heckel, same post](https://blog.maximeheckel.com/posts/the-magical-world-of-particles-with-react-three-fiber-and-shaders/)
- GPGPU via `GPUComputationRenderer` (position textures updated by fragment shader) — [Codrops: GPGPU particles (Dec 2024)](https://tympanus.net/codrops/2024/12/19/crafting-a-dreamy-particle-effect-with-three-js-and-gpgpu/)
- drei exports `Instances`/`Merged` (declarative instancing), `Sparkles`, `Stars` — local drei 10.7.9 typings / [drei repo](https://github.com/pmndrs/drei)

### Inferences
- Data-driven pattern that keeps physics out of the renderer: backend (or a Web Worker running the *physics engine*, not the renderer) produces frames `P_k` (N×3). Upload `P_k` and `P_{k+1}` as two attributes (or two rows of a DataTexture) and lerp in the vertex shader with a uniform `alpha` — that's interpolation of supplied data, not simulation. Upload cost for 5k particles × 3 floats × 2 = 120 KB per frame transition, fine at 60 fps.
- Gas molecules look premium as instanced low-poly spheres with `MeshStandardMaterial`, environment lighting (drei `Environment` + `Lightformer`), and speed→colour mapping supplied by the backend (e.g., Maxwell-Boltzmann colour scale); points with soft sprites are better for >20k.
- GPGPU (`GPUComputationRenderer`) is only appropriate here if the "compute" pass merely interpolates/eases supplied data; using it to integrate motion would violate the project rule.
- Use three.quarks for flourish: sparks at a resistor, "photon" sprites, celebratory bursts — clearly decorative.

### Gaps
- No measured benchmarks found for InstancedMesh vs Points at 10k–100k on mid-range laptops/phones in 2026.

## Waves and strings (glowing strings, ribbons, trails, motion blur)

### Takeaway
A standing wave reads best as a glowing tube/ribbon whose vertices are the supplied displacement samples y(x, t) (updated per frame from the engine), with an emissive core above the bloom threshold, a faint ghost envelope (the ±A amplitude curve supplied as data) and node/antinode markers. drei `Trail` (MeshLine-based) gives motion trails behind pendulum bobs/planets cheaply.

### Cited Findings
- drei `Trail` is built on `meshline`'s `MeshLineGeometry`; props `width`, `length`, `decay`, `local`, `stride`, `interval`, `color`, `attenuation(width)`, `target`; there's also a `useTrail(target, settings)` hook returning the trail point Float32Array — local `@react-three/drei/core/Trail.d.ts` (drei 10.7.9) / [drei repo](https://github.com/pmndrs/drei)
- three.quarks has a Trail renderer for ribbon trails behind particles — [three.quarks GitHub](https://github.com/Alchemist0823/three.quarks)
- MeshLine can animate dashes/visibility in-shader (draw-on effects) — [Codrops: Animated Mesh Lines](https://tympanus.net/codrops/2019/01/08/animated-mesh-lines/)
- Bloom on selected bright materials (see Glow section) is what makes a line "glow" — [react-postprocessing: Bloom](https://react-postprocessing.docs.pmnd.rs/effects/bloom)

### Inferences
- String: build a `TubeGeometry`-like ribbon once with N segments; each frame overwrite the position attribute from the engine's y(x,t) samples (or pass the mode shape and let the shader compute `A·sin(kx)·cos(ωt)` *only if* A, k, ω are supplied Solution values — this is evaluating a supplied closed-form, the same as drawing a trajectory from equations, which the project already allows for the frontend; document it explicitly).
- Motion "blur" without a post pass: drei `Trail` with short `length` and `decay`, or render 3–5 previous frames' strings at decreasing opacity ("onion skin") — the latter is also pedagogically valuable (shows time evolution).
- Trails on orbits should use the engine's sampled orbit polyline as the "full path" (faint) and a short bright `Trail` for recent motion.

### Gaps
- No dedicated library for shader-based glowing strings was found; the approach is composed from Line/Tube + bloom.

## Planets and space (atmosphere, clouds, night lights, starfields, textures)

### Takeaway
Earth-quality planets in WebGL use a day/night texture blend driven by a sun-direction uniform, a separate cloud layer, and an atmosphere shell (a slightly larger back-face sphere with fresnel falloff, or Rayleigh/Mie-style scattering); starfields via drei `Stars` or a point cloud from a star catalogue.

### Cited Findings
- Three.js Journey "Earth shaders" lesson: night-side city lights, clouds, atmosphere; day/night maps must be set to sRGB colour space — [Three.js Journey: Earth shaders](https://www.threejs-journey.com/lessons/earth-shaders)
- Atmosphere as a second larger sphere rendered from the back side; night lights where lighting is low — [MasterAllArts: Three.js From Zero – Earth shader](https://masterallarts.pages.dev/learn/threejs-from-zero/s0-05-earth-shader/)
- Open-source example combining Rayleigh/Mie-style atmosphere with night lights using a sun-direction uniform — [3D Earth (GitHub mirror)](https://gh.r-mj.com/PerezChris99/3D-Earth)
- Day/night blending on a sphere explained step-by-step — [WebGL2 Fundamentals: night vs day on a 3D earth](https://webgl2fundamentals.org/webgl/lessons/webgl-qna-show-a-night-view-vs-a-day-view-on-a-3d-earth-sphere.html)
- Atmospheric scattering, day/night cycle and clouds in a plain WebGL globe tutorial — [substack: making a webgl globe](https://substack.net/globe-tutorial)
- Community "photorealistic real-time solar system in Three.js" showcase — [three.js forum: 3dsolarsystem.online](https://discourse.threejs.org/t/photorealistic-real-time-solar-system-in-three-js-3dsolarsystem-online/91545)
- drei exports `Stars` — local drei 10.7.9 typings

### Inferences
- For an orbits lesson, photoreal Earth is a nice hero, but the pedagogical focus is the orbit; keep planets slightly stylised (fresnel rim + simple day/night) so the bright orbit path and velocity/force vectors remain the highest-contrast elements.
- Sun as an emissive sphere with `toneMapped={false}` + bloom; planet lit only by a point/directional light from the sun direction gives a dramatic terminator line for free.

### Gaps
- NASA texture licensing/sources (e.g., Blue Marble / Black Marble, Solar System Scope) were not verified in this pass; check license before shipping.

## Text, labels and math (troika/drei Text, Html, Text3D, LaTeX in 3D, collision avoidance)

### Takeaway
Use drei `<Text>` (troika SDF text, crisp at any distance, renders in the WebGL depth buffer) for in-scene plain labels/values, wrapped in `<Billboard>` to face the camera; use drei `<Html>` with KaTeX for equations and rich labels (true DOM typography, accessible, crisp). For math that must live in 3D (occluded, depth-sorted), rasterise KaTeX/MathJax output to a canvas texture or convert MathJax SVG to meshes.

### Cited Findings
- troika-three-text is SDF-based text rendering; latest 0.53.1 published 2 Nov 2026, peer `three >=0.125` — [npm registry: troika-three-text](https://registry.npmjs.org/troika-three-text); [npm: troika-three-text](https://www.npmjs.com/package/troika-three-text)
- troika does not render LaTeX; three options from the three.js forum: (1) pre-render LaTeX to PNG/SVG and use as a Sprite texture, (2) render KaTeX/MathJax into CSS2D/CSS3D DOM labels, (3) MathJax → SVG → `SVGLoader` mesh or canvas texture (loses animation) — [three.js forum: labels with math symbols](https://discourse.threejs.org/t/how-to-make-labels-with-math-symbols/12792); [three.js forum: LaTeX equations](https://discourse.threejs.org/t/how-to-render-text-containing-math-equations-generated-from-latex/20716/2)
- `katex.renderToString` returns HTML to place in an element (general pattern) — [Bokeh LaTeX labels extension](https://docs.bokeh.org/en/2.4.0/docs/user_guide/extensions_gallery/latex.html)
- MathBox (unconed) is a math-visualisation library on three.js with high-quality labels — [MathBox (GitHub)](https://scriptagc.wasmer.app/https_github_com/unconed/mathbox)
- drei exports `Text`, `Text3D` (extruded geometry from typeface JSON), `Billboard`, and `Html` (in `web/`) — local drei 10.7.9 typings / [drei repo](https://github.com/pmndrs/drei)
- Igloo Inc's site animated letters by offsetting the SDF texture ("much more efficient") — an example of SDF text as a motion-design tool — [Awwwards: Igloo Inc case study](https://awwwards.com/igloo-inc-case-study.html)

### Inferences
- Number provenance fits this split well: values come from the Solution, formatted in React, shown in `Html` (KaTeX for symbols, e.g. `F_N = 42.3\,\text{N}`), so the renderer never computes them.
- `Html` with `transform` + `occlude` lets labels hide behind objects; `distanceFactor` keeps size consistent. Many `Html` labels (>50) cost DOM reflow; for dense labels (tick marks, field magnitudes) prefer troika `Text`.
- Collision avoidance: no library found; practical approach is screen-space greedy placement each frame (project anchor → try 4–8 offset slots → pick first non-overlapping rect), with leader lines drawn as drei `Line`. Keep label count small (restraint is also a design principle — see Exemplars).
- `Text3D` (extruded) suits titles/hero text, not labels — it's heavier and less legible at small sizes.

### Gaps
- No maintained "KaTeX → three.js texture" npm package was verified. No R3F label-collision library found.

## Glow, emissive and custom materials (selective bloom, fresnel, holographic, CSM)

### Takeaway
Selective bloom in R3F is done on materials, not the pass: `<Bloom mipmapBlur luminanceThreshold={1} />` plus `toneMapped={false}` and colour/emissive values >1 only on things that should glow (rays, current, charges, the sun). Extend standard PBR materials with three-custom-shader-material (CSM 6.4.0) for fresnel rims, scrolling "current flow" textures, or holographic UI looks while keeping lighting.

### Cited Findings
- Official docs: selective bloom is controlled "not on the effect pass but on the materials"; "a `luminanceThreshold` of 1 ensures that ootb nothing will glow, only the materials you pick"; "`toneMapped` has to be false on the materials"; emissive red with `emissiveIntensity={2}` + `toneMapped={false}` glows while plain red does not; `meshBasicMaterial` needs an out-of-range colour like `[2,0,0]`; `mipmapBlur` default true — [react-postprocessing: Bloom](https://react-postprocessing.docs.pmnd.rs/effects/bloom)
- Alternative: `Selection`/`Select` + `SelectiveBloom` for explicit per-object selection — [three.js forum: pmndrs selective bloom](https://discourse.threejs.org/t/pmndrs-post-processing-how-to-get-selective-bloom/58452)
- CSM extends built-in materials with custom vertex/fragment code; outputs include `csm_DiffuseColor` (keeps lighting), `csm_FragColor` (overrides shading), `csm_Emissive`, `csm_Roughness`, `csm_Metalness`, `csm_Transmission`, `csm_Iridescence`, `csm_UnlitFac` (mix lit/unlit), `csm_PointSize` (PointsMaterial only); `baseMaterial` can be another CSM (chaining); memoise `uniforms` or the material rebuilds — [THREE-CustomShaderMaterial (GitHub)](https://github.com/FarazzShaikh/THREE-CustomShaderMaterial)
- CSM latest 6.4.0 (12 Oct 2025), peer `three >=0.159`, `@react-three/fiber >=8`, `react >=18` — [npm registry: three-custom-shader-material](https://registry.npmjs.org/three-custom-shader-material)
- Fresnel rim = `pow(1 - clamp(dot(viewDir, normal)), power)`; a community R3F "fake glow" material uses additive blending; holographic material for three.js by the same author — [ektogamat fake glow gist](https://gist.github.com/ektogamat/af6cae96681679dde817e1f313278c8b); [threejs-holographic-material](https://github.com/ektogamat/threejs-holographic-material)
- Lamina (layer-based materials with a fresnel layer) exists but custom layers need `extend` — [npm: lamina](https://www.npmjs.com/package/lamina)
- Active Theory used RGB shift during scroll/drag, depth of field and volumetric lighting as layered effects — [Awwwards: Active Theory v4](https://www.awwwards.com/active-theory-v4-wins-january-2018-site-of-the-month.html); [Webby: Active Theory](https://www.webbyawards.com/crafted-with-code/active-theory)

### Inferences
- Circuit "flowing current": wires as tubes with CSM: `csm_Emissive = baseEmissive * (0.4 + 0.6 * smoothstep(..., fract(vUv.x * nDots - uTime * uSpeed)))` where `uSpeed` is a supplied drift-speed *visual* value (state that real drift speed is ~mm/s, so the animation is schematic). Electrons as instanced spheres moved along the wire path by supplied phase also work.
- Charges: sphere with fresnel rim (CSM) in red (+) / blue (−), emissive core > 1 for bloom; keep saturation high only on charges so field lines and labels stay readable.
- Use Bloom subtly (intensity ~0.5–1, threshold 1) plus `ToneMapping` (AgX/ACES) and a gentle `Vignette`; avoid global bloom which washes out labels.
- Lamina is less maintained than CSM (inference from its absence in recent results); prefer CSM.

### Gaps
- CSM's README doesn't state WebGPU/TSL support; for WebGPU, three's node materials (TSL) would replace CSM — not verified in this pass.

## Exemplars and transferable design principles (PhET, Brilliant, Google Experiments, Bruno Simon, Lusion, Active Theory, Igloo, Codrops)

### Takeaway
Premium sites share a small set of habits: a dark, low-saturation canvas with one or two accent colours; emissive/bloom reserved for the subject; environment-based lighting rather than flat lights; post-processing used sparingly (bloom, tone mapping, vignette, occasional RGB shift/DOF); camera and UI motion with eased, purposeful transitions; and tight restraint about how many things move at once. Education sites (Brilliant, PhET) add: learn-by-doing interaction, simple consistent colour coding, and immediate visual feedback.

### Cited Findings
- Brilliant: "learn by doing, not reading"; an AI tutor "should interact with learners through rich, interactive games – not text" — [Brilliant blog: Hand-crafted, machine-made (Jan 2025)](https://blog.brilliant.org/hand-crafted-machine-made/); [Brilliant engineering](https://brilliant.org/engineering)
- Brilliant uses "interactive visualizations, animations, and hands-on simulations to make abstract math concepts tangible" — [brilliant.org/llms.txt](https://brilliant.org/llms.txt)
- Informal design breakdown: Brilliant uses a custom sans-serif and a dark canvas with coral accents to differentiate from Khan Academy — [webdesignhot design-md: brilliant.org](https://www.webdesignhot.com/api/design-md/brilliant-org.md) (community-generated, treat as informal)
- Active Theory v4: scene colour correlated to the averaged colour of each video frame; layered DOF, volumetric lighting, RGB shift, rain — [Awwwards: Active Theory v4 SOTM](https://www.awwwards.com/active-theory-v4-wins-january-2018-site-of-the-month.html)
- Active Theory Halo 5 visualiser: a point light follows the cursor, with extra lighting near the cursor fading with distance (interactive lighting as feedback) — [Active Theory: Halo 5 visualizer](https://medium.com/@activetheory/xbox-halo-5-guardians-visualizer-5b9afcb542f1)
- Igloo Inc (Awwwards case study): procedural workflow, SDF text animation by offsetting the SDF texture, custom volume-data exporter and fluid simulation — [Awwwards: Igloo Inc case study](https://awwwards.com/igloo-inc-case-study.html)
- Lusion v3 won Awwwards Developer Site of the Year 2023; Codrops profile "Lusion: Where Digital Craft Meets Ambitious Experimentation" — [Awwwards annual awards 2023](https://www.awwwards.com/annual-awards-2023/developer-site-of-the-year); [Codrops: Lusion profile](https://tympanus.net/codrops/?p=113188) (page returned 403 to fetch; content not verified)
- PhET's newer "Density"/"Buoyancy" HTML5 sims list `density-buoyancy-common` and `mobius` among their repositories (mobius is PhET's 3D framework repo name); no confirmation found here that it is three.js-based — [PhET density repo (ecosyste.ms)](https://awesome.ecosyste.ms/projects/github.com%2Fphetsims%2Fdensity)
- Google Experiments "Vector Stream" showcases flowing-particle field aesthetics — [Experiments with Google: Vector Stream](https://experiments.withgoogle.com/vector-stream)
- Maxime Heckel's posts are a reference for R3F-native shader craft (particles, volumetrics) — [maximeheckel.com particles](https://blog.maximeheckel.com/posts/the-magical-world-of-particles-with-react-three-fiber-and-shaders/); [On Shaping Light](https://blog.maximeheckel.com/posts/shaping-light-volumetric-lighting-with-post-processing-and-raymarching/)
- Codrops 2025 tutorials use TSL/WebGPU increasingly (e.g., procedural vortex in a glass sphere with TSL; procedural geometry with WebGPU) — [Codrops: Vortex in glass sphere with TSL (Mar 2025)](https://tympanus.net/codrops/2025/03/10/rendering-a-procedural-vortex-inside-a-glass-sphere-with-three-js-and-tsl/); [Codrops: Procedural geometry with three.js and WebGPU](https://tympanus.net/codrops/?p=118839) (WebGPU-oriented)

### Inferences (transferable design principles for RealSim)
- **Colour palette**: one dark neutral background (not pure black — e.g. a deep blue-grey gradient or soft studio `Environment`), one semantic colour per physical quantity used consistently across all labs (e.g., force = orange, velocity = cyan, field = violet, positive charge = red, negative = blue), and a perceptually uniform ramp (viridis/magma-like) for magnitudes. Glow only on the quantity being taught.
- **Contrast and restraint**: at most one animated "hero" element at a time; secondary geometry desaturated and matte; labels high-contrast, few, and never bloomed.
- **Lighting**: drei `Environment` with `Lightformer`s (studio softbox look) + `ContactShadows`/`AccumulativeShadows` grounds objects instantly and is the cheapest jump in perceived quality for inclines, pendulums, pulleys.
- **Post stack**: Bloom (threshold 1, mipmapBlur) → tone mapping (AgX or ACES) → subtle vignette; optional SMAA. Skip DOF/RGB-shift in teaching scenes (they blur data).
- **Camera motion**: `CameraControls` (drei) with eased `setLookAt(..., true)` transitions between lesson steps; slow idle drift (`Float`) for hero objects only; never move the camera while the student reads a number.
- **Easing/motion design**: ease-out for entrances, ease-in-out for camera, draw-on animations (dash/visibility reveal) for paths and field lines when they first appear; stagger reveals (lines → arrows → labels).
- **Sound**: none of the sources reviewed discussed sound; Active Theory/Lusion-style sites often use it, but for classroom use it should be opt-in.
- **WebGPU**: R3F 9 + WebGL remains the safe target; TSL/WebGPU techniques from recent Codrops posts should be treated as optional/progressive (the installed stack can use three's WebGPURenderer, but CSM, Line2-based drei Line and postprocessing are WebGL-path tools).

### Gaps
- No primary engineering write-ups found on Brilliant's 3D rendering stack, PhET's 3D (mobius) rendering technology, or Lusion's specific lighting/colour pipeline (Codrops Lusion article blocked fetching). Bruno Simon's portfolio techniques were not researched in this pass. No source discussed sound design for education sims.
