# Animation, camera cinematics and demo-video capture for an R3F 9 / three 0.187 / drei 10.7 / React 19 / Vite app (as of 16 Nov 2026)

Context: RealSim's 3D labs already have a declarative lesson-action system and their own playback clock. Animation here must only change presentation (camera, opacity, UI), never physics values. Version and date facts below were read directly from the npm registry (`registry.npmjs.org/<pkg>`) on 16 Nov 2026 unless another source is cited.

## Theatre.js (@theatre/core, @theatre/studio, @theatre/r3f): version, maintenance, R3F 9 / React 19 compatibility, licence, authoring workflow

### Takeaway
Theatre.js has not published to npm since 0.7.2 (19 May 2024), development has moved to a private repo, and `@theatre/r3f@0.7.2` declares a peer dependency of `@react-three/fiber ^8.13.6`. It does not officially support R3F 9 / React 19. It is a risky choice for this hackathon. Its licence split (core and r3f Apache-2.0, studio AGPL-3.0-only) is fine as long as studio is only used during development and is kept out of the production bundle.

### Cited Findings
- npm `latest` for `@theatre/core`, `@theatre/studio` and `@theatre/r3f` is 0.7.2, published 2024-05-19. The previous releases were 0.7.1 (2024-04-11) and 0.7.0 (2023-08-10). No newer dist-tag exists (other tags: dev 0.7.0-dev.3, rc 0.6.0-rc.4, insiders 0.6.1-insiders). The npm `repository` field now points to `github.com/AriaMinaei/theatre`. — [npm registry: @theatre/core](https://registry.npmjs.org/@theatre%2fcore), [npm registry: @theatre/r3f](https://registry.npmjs.org/@theatre%2fr3f)
- `@theatre/r3f@0.7.2` peerDependencies: `@react-three/fiber: ^8.13.6`, `three: >=0.155.0`, `react: >=17.0.2`, `@theatre/core: *`, `@theatre/studio: *`. R3F 9.x does not satisfy `^8.13.6`, so npm will report a peer conflict (ERESOLVE) unless `--legacy-peer-deps` or `overrides` is used. — [npm registry: @theatre/r3f](https://registry.npmjs.org/@theatre%2fr3f)
- Theatre's release notes for the r3f extension list `three >=0.155.0` and `@react-three/fiber >=8.13.6`, and say "Theatre.js now uses React 18 under the hood". React 19 is not mentioned. — [Theatre.js releases](https://theatrejs.com/docs/0.5/releases)
- The GitHub README says: "We have _temporarily_ moved development to a private repo so we can iterate faster. We'll push our work back to this public repo soon." It also says "Theatre.js 1.0 is around the corner", with no date. The repo shows 119 open issues and 22 open PRs. — [GitHub theatre-js/theatre](https://github.com/theatre-js/theatre), [GitHub AriaMinaei/theatre](https://github.com/AriaMinaei/theatre)
- Licences: "Theatre's core (`@theatre/core`) is released under the Apache License". "The studio (`@theatre/studio`) is released under the AGPL 3.0 License". Studio is meant for design and development, and the final bundle should contain only `@theatre/core`. — [GitHub theatre-js/theatre](https://github.com/theatre-js/theatre). The npm `license` fields agree: core Apache-2.0, studio AGPL-3.0-only, r3f Apache-2.0. — [npm registry](https://registry.npmjs.org/@theatre%2fstudio)
- Authoring workflow: Studio keeps project state in `localStorage` while you edit. To export it, click the project name in the Outline panel and choose "Export <Project>". In production, load the JSON with `getProject('My Project', { state: projectState })` and wait on `project.ready`. — [Theatre.js docs: Projects](https://www.theatrejs.com/docs/latest/manual/projects)
- A community skill guide on R3F version lines says to use fiber v8 for React 18 projects, which means Theatre's R3F-v8 targeting implies React 18. — [Web search summary of theatre r3f docs/skills](https://www.theatrejs.com/docs/latest/extensions/react-three-fiber)

### Inferences
- Do not use `@theatre/r3f` (its `editable` components and SheetProvider) on R3F 9 for a hackathon deadline. It is unmaintained on npm and its peer range excludes R3F 9. If someone still wants keyframed camera paths, a lower-risk option is `@theatre/core` alone, with no React bindings: read a sheet object's values inside `useFrame` and apply them to the camera. A JSON keyframe file plus GSAP or maath does the same job without Theatre.
- The AGPL studio must not ship in the deployed app. Loading it behind `import.meta.env.DEV` in Vite is the usual pattern (inference; the docs page fetched did not say how to exclude it).
- Theatre's sequence position is its own clock. To respect RealSim's single playback clock, set `sheet.sequence.position = lessonClock.t` instead of calling `sequence.play()` (inference from the API design).

### Gaps
- Whether `@theatre/r3f@0.7.2` actually runs under R3F 9.8 / React 19.2 was not tested, and I found no issue thread confirming either way.
- The private-repo development status and any 1.0 release date could not be verified. No public release has been made since May 2024.

## GSAP: licence after the Webflow acquisition, useGSAP with R3F, timeline orchestration

### Takeaway
GSAP 3.15.1 (published 4 Nov 2026) and all of its formerly paid "Club" plugins (SplitText, MorphSVG and the rest) are free, including for commercial use, under GreenSock's "Standard no-charge license". The one notable restriction covers products that compete with Webflow (visual, no-code animation builders), which RealSim is not. `@gsap/react`'s `useGSAP()` handles cleanup in React. GSAP timelines are the best fit for scripted, presentation-only choreography such as camera tweens, opacity and labels, and they can be driven from RealSim's own clock.

### Cited Findings
- `gsap` latest is 3.15.1 (2026-11-04). Its npm license field reads "Standard 'no charge' license: https://gsap.com/standard-license". `@gsap/react` latest is 2.1.2 (2025-01-15), with peer `gsap ^3.12.5` and `react >=17`, so React 19 is fine. — [npm registry: gsap](https://registry.npmjs.org/gsap), [npm registry: @gsap/react](https://registry.npmjs.org/@gsap%2freact)
- The README says: "Thanks to Webflow, GSAP is now **100% FREE** including ALL of the bonus plugins like SplitText, MorphSVG, and all the others that were exclusively available to Club GSAP members... even for commercial use!" Licence: "GreenSock's standard 'no charge' license can be viewed at https://gsap.com/standard-license". The copyright notice is "(c) 2008-2026, GreenSock". — [gsap@3.15.1 README](https://cdn.jsdelivr.net/npm/gsap@3.15.1/README.md)
- Webflow's announcement says GSAP is 100% free for all users, whether or not they are Webflow customers. — [Webflow blog: GSAP becomes free](https://webflow.com/blog/gsap-becomes-free), [Webflow updates](https://webflow.com/updates/gsap-becomes-free)
- The licence restricts "Competitive Products", meaning tools that let users create animations through a visual interface similar to Webflow, unless Webflow gives written permission. — [GSAP standard licence (via search summary)](https://gsap.com/community/standard-license/), [Webflow community discussion](https://discourse.webflow.com/t/webflow-makes-gsap-100-free/319967). I could not fetch the licence page directly (the fetch failed), so I have not seen the exact clause wording myself.
- One conflicting third-party report: Pinegrow (a visual web editor, which would count as a competitive product) said GSAP "remains a paid license for us". — [Pinegrow forum](https://forum.pinegrow.com/t/gsap-has-been-acquired-by-webflow/9906)
- `useGSAP()` is "a drop-in replacement for useEffect() or useLayoutEffect() that automatically handles cleanup using gsap.context()". It supports `{ scope, dependencies, revertOnUpdate }` and returns `contextSafe` for event handlers. — [@gsap/react README](https://cdn.jsdelivr.net/npm/@gsap/react@2.1.2/README.md)
- GSAP's ticker "updates the globalTimeline on every requestAnimationFrame event". Lag smoothing can be disabled with `gsap.ticker.lagSmoothing(0)`, and `gsap.ticker.fps(n)` only throttles below the native rate. — [GSAP docs: gsap.ticker](https://gsap.com/docs/v3/GSAP/gsap.ticker/)
- camera-controls' own examples use GSAP for "rotate with time duration and easing" and for path animation. — [yomotsu/camera-controls](https://github.com/yomotsu/camera-controls)

### Inferences
- Recommended pattern for RealSim: build one paused `gsap.timeline({ paused: true })` per lesson step that tweens only presentation targets (camera position and target vectors, material opacity, highlight intensity, HTML overlay elements). Each frame, set `tl.time(lessonClock.t)` or `tl.progress(...)` from the existing playback clock instead of letting GSAP run on wall-clock time. Scrubbing, pausing and video capture then stay in sync, and GSAP never touches Solution values (inference from the GSAP timeline API).
- For deterministic capture, the paused-timeline-plus-seek approach avoids GSAP's rAF ticker altogether. Alternatively, CCapture 2's time-warp hooks rAF and `performance.now` (see the capture section).
- No licence risk for an education app; it is not a visual animation builder.

### Gaps
- I did not read the exact text of the competitive-products clause from gsap.com/standard-license because the fetch failed. Only secondary summaries and the README were seen.
- The `gsap.updateRoot(time)` signature for fully manual driving was not confirmed from its docs page.

## camera-controls (yomotsu) and drei CameraControls vs OrbitControls; drei Float, PresentationControls, ScrollControls

### Takeaway
For cinematic yet still interactive cameras, drei's `<CameraControls>` (a wrapper around yomotsu `camera-controls` v3, MIT) is the best fit. It provides promise-returning `setLookAt(..., true)`, `fitToBox`, `fitToSphere`, `lerpLookAt` and SmoothDamp transitions tuned by `smoothTime`, so lesson actions like "focus on the block" or "show the free-body diagram" become `await controls.setLookAt(...)` chains. OrbitControls has no transition API. drei `Float` is fine for idle "alive" motion on decorative objects only, because it reads `state.clock.elapsedTime` and would move physics bodies if applied to them.

### Cited Findings
- `camera-controls` latest is 3.1.2 (2025-11-17), MIT, peer `three >=0.126.1`. — [npm registry: camera-controls](https://registry.npmjs.org/camera-controls)
- "A camera control for three.js, similar to THREE.OrbitControls yet supports smooth transitions and more features." `setLookAt(position, target, enableTransition)` moves "smoothly or immediately". `lerpLookAt` "interpolates between two states" using t in 0..1. `fitToBox` fits the viewport to an object's bounding box (with padding and a `cover` option), and `fitToSphere` fits to a bounding sphere. `smoothTime` is the "approximate time in seconds to reach the target" (default 0.25), and `draggingSmoothTime` defaults to 0.125. Transitions use SmoothDamp, and the max speed can be set. Events include `rest` (below `restThreshold`) and `sleep`, which usually fires a few seconds after the camera appears to stop. Methods that take `enableTransition` return a Promise and can be chained with `await`. No built-in easing curves are provided; the README's easing examples use GSAP. v3 made azimuth normalization opt-in. — [GitHub yomotsu/camera-controls](https://github.com/yomotsu/camera-controls)
- drei `CameraControls` "is an implementation of the camera-controls library". Props: `impl`, `camera`, `domElement`, `makeDefault`, and events `onControlStart/onControl/onControlEnd/onTransitionStart/onUpdate/onWake/onRest/onSleep`. "drei 10.5.0 includes camera-controls v3". — [drei docs: CameraControls](https://drei.docs.pmnd.rs/controls/camera-controls)
- `@react-three/drei` latest is 10.7.9 (2026-09-25), with peers `react ^19`, `@react-three/fiber ^9.0.0` and `three >=0.159`. — [npm registry: drei](https://registry.npmjs.org/@react-three%2fdrei)
- drei `Float` props: `speed` (default 1), `rotationIntensity` (default 1), `floatIntensity` (default 1), `floatingRange` (default [-0.1, 0.1]), plus `autoInvalidate` for `frameloop="demand"`. — [drei docs: Float](https://drei.docs.pmnd.rs/staging/float). The source uses `useFrame` with `t = offset.current + state.clock.elapsedTime`, where the offset is random. — [drei Float.tsx source](https://raw.githubusercontent.com/pmndrs/drei/master/src/core/Float.tsx)

### Inferences
- Map the lesson actions "frame object X" and "orbit to view Y" to `controls.fitToBox(mesh, true, {paddingTop…})` and `controls.setLookAt(...)`, both awaited. They are deterministic given `smoothTime`. For capture, though, SmoothDamp advances with frame delta, so with `frameloop="never"` and fixed-step `advance()` the transition becomes frame-rate independent and reproducible (inference). Call `controls.update(delta)` from the frame loop, which drei already does.
- For fully authored cinematic shots with exact easing and duration, use GSAP to tween a proxy `{t}` and call `controls.lerpLookAt(a..., b..., t, false)` every frame. This combines camera-controls' state with GSAP's easing.
- `Float` uses a random offset plus the R3F clock. Use it only on decorative props (logo, idle UI gizmos), never on objects whose pose encodes physics, and note that it is non-deterministic across runs because of the random offset.
- PresentationControls (drag-to-rotate a model with spring snap-back) and ScrollControls (scroll-driven `useScroll().offset`) are standard drei components. ScrollControls could drive a scroll-told landing page but is not suited to lesson playback that already has its own clock. I did not fetch their doc pages, so their props are uncited.

### Gaps
- I did not fetch the PresentationControls and ScrollControls doc pages, so their current props are not verified.
- The exact drei 10.7.9 behaviour of CameraControls under `frameloop="never"` was not verified.

## Motion libraries for R3F: framer-motion-3d, @react-spring/three, maath easing, react-three-rapier

### Takeaway
`framer-motion-3d` is deprecated on npm and pinned to R3F 8.2.2 / React 18, so do not use it. `@react-spring/three` 10.1.2 officially supports React 19 and R3F >=6, and suits declarative spring transitions (hover or appear). `maath/easing` (damp, damp3, dampQ, dampC, dampE, dampLookAt and others) is the lightest frame-rate-independent tool for `useFrame` smoothing. `@react-three/rapier` 2.2.0 supports R3F 9, but it is a physics engine and must not be used in RealSim because the project rules say only backend code computes physics.

### Cited Findings
- `framer-motion-3d` latest is 12.4.13 (2025-03-11). npm marks it deprecated ("Package no longer supported"), with peer `@react-three/fiber: 8.2.2` and `react >=18.0`. — [npm registry: framer-motion-3d](https://registry.npmjs.org/framer-motion-3d). Motion's docs page for R3F is labelled "Deprecated" and says it works only with React 18. — [motion.dev: React Three Fiber](https://motion.dev/docs/react-three-fiber). A three.js forum user reports that it was discontinued, does not support React 19, and that `motion/react` cannot animate three objects. — [three.js forum](https://discourse.threejs.org/t/r3f-and-animation-replace-motion-3d-and-declarative-approach/80663)
- `@react-spring/three` latest is 10.1.2 (2026-06-24), MIT, peers `react ^16.8 || ^17 || ^18 || ^19`, `@react-three/fiber >=6.0`, `three >=0.126`. — [npm registry: @react-spring/three](https://registry.npmjs.org/@react-spring%2fthree)
- `maath` latest is 0.10.8 (2024-07-07; registry metadata modified 2026-08-17), MIT, peer `three >=0.134.0`. — [npm registry: maath](https://registry.npmjs.org/maath)
- maath `damp(current, prop, target, smoothTime?, delta?, maxSpeed?, easing?, eps?) : boolean` is "based on Game Programming Gems 4 Chapter 1.10". It returns whether the animation is still running, and `delta` is the "frame delta, for refreshrate independence". Variants: `damp2`, `damp3` (Vector3), `damp4`, `dampE` (Euler), `dampC` (Color), `dampQ` (Quaternion), `dampS` (Spherical), `dampM` (Matrix4), `dampAngle` and `dampLookAt(Object3D, target, ...)`. Easing curves included: sine, cubic, quint, circ, quart and expo (in/out/inOut), plus `rsqw`, `exp` and `linear`. — [maath@0.10.8 easing.d.ts](https://unpkg.com/maath@0.10.8/dist/declarations/src/easing.d.ts)
- The GitHub README at `pmndrs/maath` now points to API docs for a "math/time" module with `spring`, `spring2`, `spring3` and `spring4`, which suggests the repo is being reorganised as `pmndrs/math`. No `@pmndrs/math` npm package exists yet (registry returned "Not found"). — [GitHub pmndrs/maath](https://github.com/pmndrs/maath), [npm registry: @pmndrs/math](https://registry.npmjs.org/@pmndrs%2fmath)
- `@react-three/rapier` latest is 2.2.0 (2025-11-03), with peers `react ^19`, `@react-three/fiber ^9.0.4` and `three >=0.159.0`. — [npm registry: @react-three/rapier](https://registry.npmjs.org/@react-three%2frapier)

### Inferences
- For RealSim, the simplest stack is: maath `damp3`/`dampQ`/`dampC` inside `useFrame` for "settle toward the target" presentation (highlight colour, label positions, camera nudges), plus GSAP timelines for authored, time-exact choreography, plus `CameraControls` for the camera. react-spring is optional and duplicates what maath and GSAP already cover.
- maath's damp is driven by `delta`, so under fixed-step `advance()` it is deterministic. Under variable real-time frames it converges to the same target but along slightly different paths (inference).
- Rapier: don't use it. Any visual "settling" must be animation of presentation, never a simulated collision. Lab objects should follow trajectories sampled from the backend Solution, with the clock mapping lesson time to Solution time.

### Gaps
- No official statement was found about maath's future package name or whether 0.10.8 will receive updates.

## Recording a polished, high-resolution demo video: in-browser capture, Playwright, OBS, deterministic frames

### Takeaway
The best quality and smoothness comes from offline, deterministic frame-by-frame capture inside the app. Set R3F to `frameloop="never"`, step `advance(t)` at a fixed 1/60 s, push each frame into **Mediabunny's `CanvasSource`** (WebCodecs, MPL-2.0, v1.66.0, 13 Nov 2026) with an awaited `add(timestamp, duration)`, and write an MP4. This produces a perfect 60 fps file even on a slow laptop, but it only captures the WebGL canvas, not the HTML UI. For the full app UI (text panels, Buddy chat), use **OBS Studio** at 1080p60 or 1440p60, NVENC/x264 CQP/CRF about 18, MKV then remux. `canvas-record` 6.0.1 and `ccapture.js` 2.0.0 (a July 2026 WebCodecs rewrite with a virtual clock) are good ready-made alternatives. Avoid Playwright `recordVideo` for the final demo (VP8 hardcoded at 1 Mbps) and plain MediaRecorder (real-time, drops frames, inconsistent bitrate).

### Cited Findings
**R3F deterministic stepping**
- R3F `<Canvas frameloop>` accepts `always | demand | never` (default `always`) and can be changed at runtime with `setFrameloop`. Default `dpr` is `[1, 2]`, and `setDpr` overrides it. — [R3F docs: Canvas](https://r3f.docs.pmnd.rs/api/canvas)
- The R3F state API includes `advance(timestamp: number, runGlobalEffects?: boolean)`, which advances "one tick, given that frameloop === 'never'". — [R3F hooks.mdx](https://raw.githubusercontent.com/pmndrs/react-three-fiber/master/docs/API/hooks.mdx)
- Source (master branch): in `frameloop='never'` mode, `delta = timestamp - state.clock.elapsedTime` and `state.clock.elapsedTime = timestamp`. The timestamp is therefore in **seconds** and becomes the `useFrame` delta and clock, and then `gl.render(scene, camera)` runs. — [R3F loop.ts](https://raw.githubusercontent.com/pmndrs/react-three-fiber/master/packages/fiber/src/core/loop.ts). Caveat: this was read from master, and the 9.x branch should be checked.
- `@react-three/fiber` latest is 9.8.2 (2026-10-14), with peer `react >=19 <19.4`. `three` latest is 0.187.0 (2026-10-30). — [npm registry: fiber](https://registry.npmjs.org/@react-three%2ffiber), [npm registry: three](https://registry.npmjs.org/three)
- A GitHub issue notes that R3F effects still fire each tick even with `frameloop="never"`, and that `useFrame` runs only on `advance()`. Remotion's `ThreeCanvas` forces `frameloop="never"` while rendering and recommends `advance(performance.now())` instead of `invalidate()` when textures update asynchronously. Helios drives R3F by calling `advance(frame / fps)`. — [R3F issue #2688](https://fr.github.com/pmndrs/react-three-fiber/issues/2688), [Remotion ThreeCanvas](https://www.remotion.dev/docs/three-canvas), [Helios three.js example](https://mintlify.wiki/BintzGavin/helios/examples/threejs)
- `use-capture` (R3F + CCapture helper) is archived and read-only. — [gsimone/use-capture](https://github.com/gsimone/use-capture)

**Mediabunny / WebCodecs**
- `mediabunny` latest is 1.66.0 (2026-11-13), licence MPL-2.0. `mp4-muxer` 5.2.2 is deprecated: "This library is superseded by Mediabunny. Please migrate to it." — [npm registry: mediabunny](https://registry.npmjs.org/mediabunny), [npm registry: mp4-muxer](https://registry.npmjs.org/mp4-muxer)
- `CanvasSource(canvas, encodingConfig)` encodes frames you add explicitly with `add(timestamp, duration)` in seconds. `add` returns a promise that "resolves when the source is ready to receive more data", which provides backpressure. Config options: `codec` (avc/hevc/vp9/av1), `quality` (`new Quality('high')` or a quantitative quality with a bitrate), `keyFrameInterval` (default 2 s), `latencyMode` and `hardwareAcceleration`. By contrast, `MediaStreamVideoTrackSource` is real-time and uses `realtime` latency. — [Mediabunny guide: media sources](https://mediabunny.dev/guide/media-sources), [Mediabunny: CanvasSource API](https://mediabunny.dev/api/CanvasSource)
- The basic MP4 flow is `new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() })`, then `addVideoTrack(source)`, `await output.start()`, a loop of `await source.add(t, dt)`, and `await output.finalize()`. Examples differ between versions (`bitrate: QUALITY_HIGH` vs `quality: new Quality('high')`). — [Mediabunny quick start](https://mediabunny.dev/guide/quick-start), [Mediabunny: writing media files](https://mediabunny.dev/guide/writing-media-files)

**canvas-record**
- `canvas-record` 6.0.1 (2026-11-13), MIT, depends on `mediabunny ^1.65.2`. It records a canvas region (2D/WebGL/WebGPU) as MP4/WebM/MKV/MOV/GIF/PNG sequences. — [npm registry: canvas-record](https://registry.npmjs.org/canvas-record)
- Its API is `new Recorder(context, { frameRate, duration, extension, encoder, encoderOptions, target: 'in-browser' | 'file-system', rect })`, then `await start()` and `await step()` once per frame. Encoders: WebCodecs (fast, no WASM), MP4Wasm, H264MP4 (WASM), FFmpeg (slow, needs SharedArrayBuffer), GIF, Frame (PNG/JPG), and MediaCapture (real-time). The AVC maximum frame size is 9,437,184 px, slightly more than 4K 16:9 at 30 fps, so H264MP4 or a frame sequence plus FFmpeg is suggested for larger. WebCodecs is said to be 5–10x faster than H264MP4 and about 20x faster than FFmpeg. `estimateBitRate()` gives about 13 Mbps for 1080p30. — [GitHub dmnsgn/canvas-record](https://github.com/dmnsgn/canvas-record)

**CCapture.js 2.0**
- `ccapture.js` 2.0.0 was published 2026-07-27, the first release since 1.1.0 in 2018. Description: "Capture canvas-based animations at a fixed framerate, with motion blur and modern encoders (WebCodecs)." MIT. — [npm registry: ccapture.js](https://registry.npmjs.org/ccapture.js)
- 2.x is "a ground-up rewrite (ES modules, WebCodecs, GPU motion blur, async/await)". Formats: mp4, webm, webm-legacy, gif, and png/jpg/webp in a tar. `motionBlurFrames` sets sub-frames averaged per output frame. It "lies to [your animation] about what time it is" by always hooking `performance.now`, `requestAnimationFrame` and `setTimeout/setInterval`, with `Date.now/getTime` and media `currentTime` hooked by default. Limitations: CSS animations and Web Animations drift because they run on clocks it cannot step; a real-time AudioContext cannot be stepped; cross-origin canvases taint and throw; mp4 throws without WebCodecs. — [GitHub spite/ccapture.js](https://github.com/spite/ccapture.js)
- `canvas-capture` 2.1.1 has not been updated since 2023-04-23. — [npm registry: canvas-capture](https://registry.npmjs.org/canvas-capture)

**MediaRecorder + captureStream**
- `canvas.captureStream(fps)` sets a maximum rate, not a fixed one: "canvas.captureStream(10) means that the canvas outputs between 0 and 10 fps", and nothing is captured when nothing is painted. — [Chrome Developers: capture-stream](https://developer.chrome.com/blog/capture-stream)
- Reports: `videoBitsPerSecond` is not always honoured (WebKit bug), Firefox drops frames when the window loses focus, and Chrome on Android silently fails to encode large canvases (1280x720). These are older bug reports. — [WebKit bug 274222](https://bugs.webkit.org/show_bug.cgi?id=274222), [Mozilla bug 1344524](https://bugzilla.mozilla.org/show_bug.cgi?id=1344524), [Paul Kinlan](https://paul.kinlan.me/chrome-bug-897727mediarecorder-using-canvas-capturestreamfails-for-large-canvas-elements-on-android/)
- A WICG discussion requests non-real-time MediaRecorder, which confirms that MediaRecorder is real-time only. — [WICG discourse](https://discourse.wicg.io/t/allow-non-realtime-use-of-mediarecorder/2308)

**Playwright**
- `playwright` latest is 1.65.1 (2026-11-13). — [npm registry: playwright](https://registry.npmjs.org/playwright)
- Chromium `recordVideo` uses a hardcoded VP8 encoder at 1 Mbit/s with real-time, single-threaded encoding, and there is no option to change it. Users report poor quality at 1280x720. — [Playwright issue #31424](https://github.com/microsoft/playwright/issues/31424), [DEV: replacing Playwright's hardcoded VP8 encoder](https://dev.to/mutsuntsai/replacing-playwrights-hardcoded-vp8-encoder-a-deep-dive-into-pagescreencast-43ee)
- PR #41007, which proposed quality, CRF and bitrate or ffmpeg options for `recordVideo`, was **closed without merging on 5 June 2026**. Maintainers instead recommend the Screencast API (Playwright 1.59+): `page.screencast.start({ onFrame })` to pipe frames into your own ffmpeg. PR #41162, which exposes frame timestamps, was merged. — [Playwright PR #41007](https://github.com/microsoft/playwright/pull/41007)

**OBS Studio** (third-party guides, not official docs)
- Common recipe: record to MKV (it survives crashes), then use File → Remux Recordings to get MP4 without re-encoding. Use NVENC with CQP (or x264 CRF) at about 18–20 for high quality (OBS default 25), set Video → Common FPS to 60, use a 2 s keyframe interval and the NVENC "Quality"/P5 preset. NVENC CQP 18 at 1080p60 can write about 30–60 MB/s. — [OBS forum: best recording quality](https://obsproject.com/forum/threads/which-obs-setting-give-the-best-recording-quality-to-me.120279/post-451833), [OBS forum: 1080p60](https://obsproject.com/forum/threads/recording-1080p-60fps-action-games-for-youtube.56183), [compresto: OBS settings / CBR mistake](https://compresto.app/blog/obs-recording-settings)

### Inferences
- **Recommended two-track capture plan for the RealSim demo:**
  1. *Hero 3D shots (B-roll):* add a dev-only `?capture=1` mode. It sets `frameloop="never"`, fixes the canvas size (for example 3840×2160 or 2560×1440 with `dpr=1`, so pixels are exact) and runs `for (f=0; f<N; f++) { const t=f/60; lessonClock.set(t); gsapTl.time(t); advance(t); await canvasSource.add(t, 1/60); }`, then finalizes to MP4 with Mediabunny (or canvas-record's `step()`). Because the lesson clock, GSAP timelines, camera-controls SmoothDamp, maath damp and the physics-sample lookup all key off `t` and the fixed delta, every frame is exact and the speed of the machine doesn't matter. Physics values come from the precomputed Solution at time t, which respects the rules.
  2. *Full-app UI walkthrough:* the HTML text, Buddy chat and homepage are not in the canvas, so record the screen with OBS at 1440p60 or 1080p60, CQP 18, MKV then remux. Run the browser at 100% zoom, and disable extensions and notifications.
  3. Edit both together (DaVinci Resolve or similar; not researched here).
- AVC at 4K60 is above Level 5.1 limits, and canvas-record caps AVC at about 9.4 MP per frame. For 4K, use `hevc`/`av1`/`vp9` in Mediabunny if the browser's encoder supports it (check `VideoEncoder.isConfigSupported` / Mediabunny `canEncode`), or capture 1440p60 AVC, which is plenty for a Devpost/YouTube demo (inference).
- With `frameloop="never"`, `toDataURL` / `preserveDrawingBuffer` aren't needed for CanvasSource because it reads the canvas right after `advance()` renders, inside the same task (inference; verify on the first test).
- CCapture 2.0 is the "drop-in, no refactor" route: it hooks rAF and `performance.now`, so R3F's `always` loop and GSAP's ticker are time-warped automatically. CSS transitions in the HTML overlay would drift, but they aren't captured by a canvas recorder anyway.
- Playwright is fine for *automating* the click path (deterministic UI flow for OBS takes) but not as the encoder. If you want Playwright-based capture, use `page.screencast` plus ffmpeg.

### Gaps
- I did not verify R3F **9.x branch** `advance()` semantics (seconds vs ms); the citation is from the master branch. Test with a single frame first.
- I did not fetch MDN's WebCodecs `VideoEncoder` page for per-browser codec and level limits at 4K60. Check `isConfigSupported` at runtime.
- No primary source was found for real-world Mediabunny 4K60 encode speeds.
- OBS settings come from community guides, not official OBS documentation.

## Sound design: Howler.js / Tone.js, and does subtle UI sound help perceived quality?

### Takeaway
Research suggests well-designed, subtle UI sounds can raise perceived engagement, aesthetics and usability without changing task performance, but the evidence comes from small HCI studies. Howler.js (2.2.4, MIT, last published Sept 2023 but stable) is the simplest way to play a few UI sound effects. Tone.js (15.1.22, MIT) is for synthesis and is overkill unless sounds are generated procedurally (for example a pitch that tracks speed). For the demo video, sound is better added in the video editor, because a real-time AudioContext can't be stepped during deterministic capture.

### Cited Findings
- `howler` latest is 2.2.4 (2023-09-19), MIT. `tone` latest is 15.1.22 (2025-04-27; registry metadata modified 2026-11-14), MIT. — [npm registry: howler](https://registry.npmjs.org/howler), [npm registry: tone](https://registry.npmjs.org/tone)
- A McGill thesis found that audio-visual navigation was often perceived as faster and more engaging, with higher aesthetic appeal and perceived usability, although task time and accuracy did not significantly differ. — [McGill eScholarship](https://escholarship.mcgill.ca/downloads/cv43p224c)
- A smartphone study reported higher functional-satisfaction and fun scores for sonically enhanced devices than silent ones, and argued that balanced design reduces annoyance. — [Napier repository](https://napier-repository.worktribe.com/OutputFile/2811975)
- Leplâtre & McGregor (ICAD 2004) argue that auditory design methods rarely target aesthetics and link sound aesthetics to satisfaction. — [CORE PDF](https://core.ac.uk/download/19562085.pdf)
- A 2014 study on mobile feedback sounds found that the affective quality of a sound relates to how functionally appropriate it seems in context. — [Crossref: IJMHCI 2014](https://api.crossref.org/works/10.4018%2FIJMHCI.2014100101)
- CCapture 2.0: "A realtime AudioContext cannot be stepped" during capture, and `renderAudioFrames()` gives offline analysis instead. — [GitHub spite/ccapture.js](https://github.com/spite/ccapture.js)

### Inferences
- For RealSim, use a handful of quiet, short Howler sounds: a soft tick when a lesson step advances, a gentle chime when a solution is ready, and a muted "thunk" on impact, synchronised to Solution events and not computed from audio. Add a mute toggle that is off by default (or on in classrooms). This probably improves perceived polish at little cost. Avoid continuous ambient audio.
- In the demo video, add music and sound effects in post. Do not record the browser's audio during deterministic capture.

### Gaps
- No study specific to educational physics apps or 3D learning tools was found. The effect sizes in the cited studies were not extracted.
- Howler's maintenance status beyond "no npm release since 2023" was not checked on GitHub.
