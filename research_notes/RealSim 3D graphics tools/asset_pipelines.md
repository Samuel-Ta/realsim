# 3D asset creation and optimization pipelines for a three.js / React Three Fiber physics-lab app (as of 16 Nov 2026)

Context: the builder has Blender 4.5 LTS, can run headless Blender Python and install an MCP server. Target objects: optical bench and lens holders, retort stand and clamps, pendulum gantry, battery holder, resistors, breadboard, vacuum tube, satellite with solar panels, planet textures, glass cells, string vibrator, desk/lab room. Frontend: Vite + React + TypeScript + R3F.

Note on sources: several vendor pages (meshy.ai/pricing, tripo3d.ai/pricing, blender.org/lab/mcp-server, projects.blender.org) returned HTTP 403 to the fetcher. Where that happened, secondary sources are used and flagged.

---

## 1. Blender headless scripting, glTF-safe PBR materials, exporter settings, baking

### Takeaway
Blender 4.5's built-in glTF exporter maps a Principled BSDF to glTF core PBR plus extensions (transmission, IOR, volume, clearcoat, sheen, specular, anisotropy, emissive_strength). Anything procedural (noise textures, color ramps, geometry-node fields) does not export and must be baked to images first. The whole export can be scripted with `bpy.ops.export_scene.gltf(...)`. A glass cell made from Transmission + Volume Absorption exports as `KHR_materials_transmission` + `KHR_materials_volume`, and three.js GLTFLoader reads both.

### Cited Findings
**Principled BSDF to glTF mapping (Blender 4.5 LTS manual, glTF 2.0 add-on page)** — [Blender 4.5 manual: glTF 2.0](https://docs.blender.org/manual/en/4.5/addons/import_export/scene_gltf2.html)
- Base Color: the socket value, or an Image Texture plugged into it. Metallic and Roughness: socket values (0–1), or one packed image with metallic in the **blue** channel and roughness in the **green** channel (glTF ORM convention).
- Normal: Image Texture (Non-Color) → Normal Map node (Tangent Space) → BSDF Normal. Strength is copied.
- Emission: an image into Emission, or an Emission shader through Add Shader. If any emissiveFactor component exceeds 1.0, `KHR_materials_emissive_strength` is written.
- Clearcoat: a nonzero Clearcoat value or texture writes `KHR_materials_clearcoat`. Texture R = clearcoat, G = clearcoat roughness.
- Sheen: writes sheen, with sheen roughness stored in the alpha channel.
- Specular: a non-default "Specular IOR Level" or "Specular Tint" writes `KHR_materials_specular`.
- Anisotropy: grayscale textures can drive Anisotropic and Anisotropic Rotation. The tangent socket must link to a Tangent node using the same UV map as the Normal Map.
- Transmission: a nonzero value or texture writes `KHR_materials_transmission`. Texture uses the R channel, Non-Color.
- IOR: written only when the transmission, volume or specular extension is used. The default 1.5 is not written.
- Volume: Volume Absorption node → Material Output **Volume** socket writes `KHR_materials_volume`. Color becomes attenuation color (no texture allowed), and Density becomes 1/attenuation distance. Thickness goes on a custom node group named `glTF Material Output` (G channel of a texture).
- Occlusion (AO): an image connected to an "Occlusion" input on a custom node group named `glTF Material Output` (R channel).
- Alpha modes: Opaque, Mask (Math node rounding alpha to 0/1), or Blend.
- Unlit: a "camera ray" mix that avoids the Principled BSDF writes `KHR_materials_unlit`.
- A Mapping node writes `KHR_texture_transform` (location XY, rotation Z, scale XY).
- Curves and other non-mesh data must be converted to meshes before export. Quads and n-gons are triangulated. UDIM tiles are split into separate images.
- The manual says transmission support is "not yet widespread" in glTF viewers.
- Baking: the Cycles Bake panel can bake AO and tangent-space normals. Keep the default normal space (R:+X, G:+Y, B:+Z).
- Export formats: glTF Binary (.glb, one file), glTF Separate (.gltf + .bin + textures), and glTF Embedded (base64, "least efficient"). Image formats: PNG, JPEG, WebP (with optional PNG fallback), or None. Draco mesh compression is built in, with compression level and per-attribute quantization settings.

**Python operator `bpy.ops.export_scene.gltf` (Blender 4.5 API) defaults** — [Blender 4.5 Python API: export_scene](https://docs.blender.org/api/4.5/bpy.ops.export_scene.html)
- `export_image_format='AUTO'` (enum AUTO, JPEG, WEBP, NONE). `export_image_quality=75`, `export_jpeg_quality=75`, `export_image_add_webp=False`, `export_image_webp_fallback=False`.
- `export_texcoords=True`, `export_normals=True`, `export_tangents=False`, `export_materials='EXPORT'`, `export_vertex_color='MATERIAL'`, `export_apply=False` (set True to apply modifiers such as Bevel/Subdivision), `export_yup=True`.
- `export_draco_mesh_compression_enable=False`, `export_draco_mesh_compression_level=6` (0–10). Quantization: position 14, normal 10, texcoord 12.
- `use_selection=False`, `use_visible=False`, `export_extras=False`, `export_lights=False`, `export_cameras=False`, `export_gpu_instances=False` (writes `EXT_mesh_gpu_instancing`), `export_hierarchy_flatten_objs=False`, `export_animations=True`.
- `export_use_gltfpack=False`, plus `export_gltfpack_*` options (tc, tq=8, si=1.0, vp=14, and others). Blender can call meshoptimizer's gltfpack if it is installed.
- The `export_format` default shown in the docs fetch was `''`. Its enum values (`'GLB'`, `'GLTF_SEPARATE'`) were not shown in the fetched excerpt.

**three.js GLTFLoader support (r187 era docs)** — [three.js docs: GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html)
- Built in: KHR_draco_mesh_compression, KHR_lights_punctual, KHR_materials_anisotropy, clearcoat, diffuse_roughness, dispersion, emissive_strength, ior, specular, transmission, iridescence, unlit, volume, KHR_mesh_quantization, KHR_meshopt_compression / EXT_meshopt_compression, KHR_texture_basisu, KHR_texture_transform, EXT_materials_bump, EXT_mesh_gpu_instancing, EXT_texture_avif, EXT_texture_webp.
- Draco needs `setDRACOLoader`, KTX2 needs `setKTX2Loader`, and meshopt needs `setMeshoptDecoder`.
- KHR_materials_sheen was not in the fetched list (see Gaps).
- Current npm versions (checked with `npm view` on 16 Nov 2026): three 0.187.0, @react-three/fiber 9.8.2, @react-three/drei 10.7.9.

### Inferences
- For headless generation, use `blender -b --factory-startup -P make_part.py -- --out part.glb`. In the script: clear the scene, build geometry (`bpy.ops.mesh.primitive_*` or `bmesh`), add a Bevel modifier (width ~0.5–2 mm, 2–3 segments, `harden_normals=True`) and optionally a Weighted Normal modifier, then assign Principled BSDF materials and export with `export_apply=True`. These are standard Blender API features. The specific modifier/bmesh API pages were not fetched this session, so check names against the 4.5 API docs.
- Geometry Nodes can be built from Python (`bpy.data.node_groups.new(name, 'GeometryNodeTree')` plus a `NODES` modifier). For a few dozen lab parts, though, plain bmesh/primitive + modifier code is simpler, easier to diff, and deterministic, which fits RealSim's "visual values come from code" rule. Geometry Nodes pay off for parametric families (resistor colour bands, breadboard hole grids) only if instancing is realized before export (or exported via `export_gpu_instances=True`).
- Glass cells and lenses: Principled BSDF with Transmission 1.0, IOR 1.5 (glass) or 1.33 (water), low roughness, optionally Volume Absorption for tint. These export to transmission/ior/volume, and three.js renders them through MeshPhysicalMaterial's transmission pass, which costs an extra render pass. Limit the number of transmissive objects on screen.
- Vacuum tube filament glow: emission strength above 1 exports as `KHR_materials_emissive_strength`. Pair it with drei/postprocessing bloom on the web side.
- Baking: for static props (desk, room, stand base), bake AO (or full lightmaps) into a second UV channel or into the base color. This lets the web scene use cheap lighting. Bake in Cycles, then wire the baked image to the `glTF Material Output` Occlusion input so it exports as glTF occlusion.
- Brushed metal (optical bench rail): anisotropy exports, but it needs tangents (`export_tangents=True`) and a Tangent node. Consider using roughness only to keep it simple.

### Gaps
- KHR_materials_sheen: the fetched three.js GLTFLoader doc list did not include sheen. Earlier three.js releases did support sheen in GLTFLoader, so this may be a fetch omission. Confirm in `three/examples/jsm/loaders/GLTFLoader.js` before relying on sheen (it is probably not needed for lab equipment anyway).
- Blender exporter mappings for iridescence and dispersion were not in the fetched manual excerpt.
- The exact `export_format` enum values were not captured from the 4.5 API page. From prior knowledge they are `'GLB'` and `'GLTF_SEPARATE'` (and `'GLTF_EMBEDDED'` when enabled), but this is unverified this session.
- The Blender executable was not found under `C:\Program Files\Blender Foundation` during this session. It may be installed elsewhere (Steam, portable, or the Microsoft Store).

---

## 2. BlenderMCP (ahujasid) vs the official Blender Lab connector

### Takeaway
There are now two options. (a) The community **ahujasid/blender-mcp**, renamed to the package `mcp-for-blender`, adds asset search/import (Poly Haven, Sketchfab, Poly Pizza) and AI generation (Tripo, Hunyuan3D, Rodin, Meshy, World Labs). Claude Code command: `claude mcp add blender uvx mcp-for-blender`. (b) An **official Blender connector** built by Blender Lab (Blender Foundation), launched with Anthropic on 28 Apr 2026 and listed in Claude's connector directory with an Anthropic "verified" badge. It focuses on scene inspection and Python execution, not asset downloads or generation. Both run arbitrary Python inside Blender. The official one may need a newer Blender than 4.5 (sources conflict).

### Cited Findings
**ahujasid/blender-mcp (now "MCP for Blender")** — [GitHub README](https://github.com/ahujasid/blender-mcp)
- The package was renamed from `blender-mcp` to `mcp-for-blender`, and existing setups still work. The README shows no version number and the Releases section is empty.
- Claude Code: `claude mcp add blender uvx mcp-for-blender`. Claude Desktop: `"command": "uvx", "args": ["mcp-for-blender"]`.
- Installers: `uvx mcp-for-blender setup`, or on Windows `irm https://www.mcp-for-blender.com/install.ps1 | iex`. Install uv with `winget install --id=astral-sh.uv -e`; the README warns against `pip install uv`.
- Blender add-on: `uvx mcp-for-blender install-addon`, then enable "Interface: MCP for Blender" in Preferences. In the 3D viewport, press N → MCP for Blender tab → Start MCP Server. Update with `uvx mcp-for-blender@latest update`.
- Requirements: Blender 3.0+ and Python 3.10+. World Labs needs Blender 5.3+.
- Tools: `execute_blender_code` (arbitrary Python), `look` (viewport/camera/multi-angle/render captures), `get_scene_info`, `search_assets`/`import_asset` (Poly Haven with no key, Sketchfab, Poly Pizza), `generate_3d` (Tripo, Hunyuan3D, Hyper3D Rodin, Meshy), `generate_gaussian_world` (World Labs), `get_addon_status`, `disable_telemetry`, `record_trajectory_feedback`. A paid "Premium" subscription lets some generators run without your own API keys.
- Env vars: `BLENDER_HOST` (localhost), `BLENDER_PORT` (9876), `BLENDER_MCP_SAFE_MODE=1` (checks scripts before running), and `BLENDERMCP_*` credentials (for example `BLENDERMCP_MESHY_API_KEY`).
- Security: `execute_blender_code` is "potentially dangerous", and the README says "ALWAYS save your work before using it". The add-on's socket server "has no authentication or encryption". Keep it on localhost and never expose it publicly.
- Telemetry: by default a minimal anonymous usage record is sent (install ID, tool name, success, duration, versions, OS). Prompts, code, screenshots and scene data are sent only on opt-in. Disable all telemetry with `DISABLE_TELEMETRY=true uvx mcp-for-blender`.
- Limitations: complex operations may need splitting into steps. Poly Haven downloads run on Blender's main thread and freeze the UI. Run only one MCP server instance.

**Official Blender connector (Blender Lab)**
- Announced in "Claude for Creative Work" (28 Apr 2026) alongside connectors for Adobe, Autodesk Fusion, SketchUp, Resolume and music tools. Anthropic describes it as an official connector built by the Blender developers that gives Claude a natural-language interface to Blender's Python API and docs. Anthropic donated to Blender, and Blender elected to take it as a one-time donation rather than through the Development Fund — [Anthropic: Claude for Creative Work](https://www.anthropic.com/news/claude-for-creative-work); [Blender: Anthropic joins Development Fund as Corporate Patron](https://www.blender.org/archive/anthropic-joins-the-blender-development-fund-as-corporate-patron/)
- Connector listing: "Made by Blender Lab", Anthropic verified badge. It requires the add-on from lab.blender.org/mcp-server — [Claude connector directory: Blender](https://claude.com/marketplace/connectors/blender)
- The Anthropic Academy tutorial says: add it in Claude Desktop (Customize → Connectors → Blender), install the add-on by dragging the link from blender.org/lab/mcp-server into Blender (allowing the "lab" extension repository), and start the MCP server from Preferences → Add-ons each session. It states Blender **4.2 or later**, says it works with other MCP clients "including Claude Code", requires Blender and Claude on the same machine, and says Claude writes and runs Python (you can ask to see code first) — [Claude Academy: Using the Blender connector](https://academy.claude.com/tutorials/using-the-blender-connector-in-claude)
- **Conflict:** a Classmethod developer blog says the official add-on (Blender Lab MCP v1.0.0) **requires Blender 5.1+** (tested on 5.1.1), port 9876. It says Claude Code has no connector directory, so you register the add-on's bundled `blender-mcp` binary with `claude mcp add --scope project blender -- "<path to Claude Extensions/ant.dir.gh.blender.blender-mcp/.venv/bin/blender-mcp>"`. It names the tools `get_objects_summary` and `execute_blender_code` — [Classmethod: Claude Blender connector in Desktop and Code](https://dev.classmethod.jp/en/articles/claude-blender-connector-desktop-and-code/)
- A Blender issue reports that Anthropic's tutorial is outdated (the MCP setting moved to the add-ons tab), which supports treating the tutorial's version claim with caution — [projects.blender.org lab/blender_mcp issue #22](https://projects.blender.org/lab/blender_mcp/issues/22)
- Community security discussion on the Blender forum proposes read-only-by-default and confirmation-for-edits permissions (commentary, not policy) — [Blender forum: MCP security for Blender scripting](https://forum.blender.org/t/blender-mcp-server-after-claude-mcp-security-for-blender-scripting-3d-agent-notes/45131)

### Inferences
- For RealSim, an MCP server is a convenience, not a requirement. The developer can already run `blender -b -P script.py` from Claude Code's Bash tool, which is deterministic, versionable and testable (scripts live in the repo and produce the .glb). MCP adds value for interactive iteration: the `look` screenshots, and quick asset search/import from Poly Haven.
- If MCP is used, prefer ahujasid's `mcp-for-blender` on Blender 4.5, because it supports Blender 3.0+ and has asset tools. The official connector may need 5.1+ (conflicting sources), and its strength is scene inspection. Set `DISABLE_TELEMETRY=true` and `BLENDER_MCP_SAFE_MODE=1`, keep the socket on localhost, and save the .blend before sessions.
- **Third-party data flags:** ahujasid default telemetry sends anonymous usage metadata to the project. `generate_3d` sends prompts and images to Tripo, Tencent Hunyuan, Hyper3D or Meshy. Sketchfab search requires a Sketchfab account/API key. Poly Haven downloads hit api.polyhaven.com. Any `look` screenshots go to the LLM provider as part of the conversation.

### Gaps
- No version number is published for `mcp-for-blender` (the README shows none and the PyPI badge was blank). Run `uvx mcp-for-blender --version` or check PyPI directly.
- The official Blender Lab MCP page (blender.org/lab/mcp-server) and repo (projects.blender.org/lab/blender_mcp) returned 403, so the minimum Blender version (4.2 vs 5.1) and the full tool list are unconfirmed from the primary source.

---

## 3. Optimization: gltf-transform, gltfjsx, drei loaders, size budgets

### Takeaway
Use `@gltf-transform/cli` **4.5.1** (npm, 16 Nov 2026). `gltf-transform optimize` already defaults to meshopt geometry compression, `auto` texture compression, 2048 px max textures, and dedup/prune/weld/join/flatten/instance/palette/simplify. Add `--texture-compress ktx2` (requires KTX-Software's `toktx`) for GPU-compressed textures, or use webp for the simplest path. gltfjsx **6.5.3** (last published Nov 2024) generates typed R3F components, and its `--transform` pass uses glTF-Transform. drei's `useGLTF` enables Draco and meshopt by default; KTX2 needs `extendLoader`.

### Cited Findings
- npm versions checked 16 Nov 2026: `@gltf-transform/cli` 4.5.1 (modified 2026-09-28), `gltfjsx` 6.5.3 (last modified 2024-11-04), `meshoptimizer` 1.3.0, `draco3dgltf` 1.5.9 — from `npm view` run in this session (registry: [npmjs.com/package/@gltf-transform/cli](https://www.npmjs.com/package/@gltf-transform/cli), [npmjs.com/package/gltfjsx](https://www.npmjs.com/package/gltfjsx))
- Install with `npm install --global @gltf-transform/cli`. Commands include inspect, validate, optimize, dedup, prune, instance, flatten, join, draco, meshopt, quantize, weld, simplify, reorder, palette, resize, etc1s, uastc, webp, avif, png, jpeg. Example: `gltf-transform optimize input.glb output.glb --compress draco --texture-compress webp`. Images are processed with Sharp — [gltf-transform.dev/cli](https://gltf-transform.dev/cli)
- `optimize` defaults (from CLI source): `--compress meshopt`, `--meshopt-level high`, `--texture-compress auto`, `--texture-size 2048`, `--simplify true`, `--weld true`, `--join true`, `--flatten true`, `--instance true`, `--palette true`, `--prune true` (including prune-attributes and prune-solid-textures), `--sparse true`, `--resample true` — [glTF-Transform cli.ts](https://raw.githubusercontent.com/donmccurdy/glTF-Transform/main/packages/cli/src/cli.ts)
- The `etc1s`/`uastc` commands list KTX-Software under "Dependencies", and `--jobs` "spawns up to num_jobs instances of toktx". This implies an external `toktx` binary must be on PATH (inferred from help text) — [glTF-Transform cli.ts](https://raw.githubusercontent.com/donmccurdy/glTF-Transform/main/packages/cli/src/cli.ts). Flags include `--level`, `--rdo`, `--rdo-lambda`, `--zstd`, `--quality` — [glTF-Transform CLI README](https://github.com/donmccurdy/glTF-Transform/blob/main/packages/cli/README.md)
- gltfjsx: `npx gltfjsx Model.glb [options]`. `--types/-t` adds TypeScript definitions. `--transform/-T` produces a draco-compressed, deduped, instanced, pruned .glb with textures resized to 1024 and WebP-encoded, which "can reduce asset size by 70%–90%". Other flags: `--resolution` (default 1024), `--format` (default webp), `--instance`, `--instanceall`, `--keepmeshes`, `--keepmaterials`, `--simplify` (default false), `--draco` (path to local decoder in /public), `--shadows`, `--keepnames`, `--precision` — [pmndrs/gltfjsx](https://github.com/pmndrs/gltfjsx)
- drei `useGLTF(path, useDraco = true, useMeshOpt = true, extendLoader?)`. Draco decoders load from the gstatic CDN by default (`https://www.gstatic.com/draco/v1/decoders/`), or from a local path via `useGLTF(url, '/draco-gltf')` / `useGLTF.setDecoderPath()`. KTX2: create a `KTX2Loader`, call `setTranscoderPath(...)`, then `loader.setKTX2Loader(ktx2Loader.detectSupport(gl))` inside `extendLoader`. Preload with `useGLTF.preload(url)` — [drei docs: useGLTF](https://drei.docs.pmnd.rs/loaders/gltf-use-gltf)
- Draw-call budgets (blogs, not official): mobile under about 100 draw calls; others cite about 200 on mid-range mobile and under 500 on desktop. Instancing collapses identical objects into one draw call — [utsubo: 100 three.js tips](https://www.utsubo.com/blog/threejs-best-practices-100-tips); [Hyperyond: WebGL performance 2026](https://hyperyond-website.pages.dev/blog/webgl-performance-optimization-2025)
- An example budget table (non-official skill file): mobile web 2 MB / 50K triangles / 1024² textures; desktop web 5 MB / 200K triangles / 2048² textures. Optimize textures first when they exceed 50% of file size — [threejs model-optimizer skill](https://skills.sh/openaec-foundation/three.js-claude-skill-package/threejs-agents-model-optimizer)

### Inferences
- **Meshopt vs Draco:** meshopt is the gltf-transform default. It decodes faster, has a small decoder that drei enables by default, and also compresses animation and instance data. Draco gives somewhat smaller pure-geometry files but needs a WASM decoder (from gstatic by default, which is a third-party CDN request on every visitor's page load). For RealSim's mostly low-poly, CAD-like parts, geometry is tiny and textures dominate, so meshopt is the better default. If using Draco, self-host the decoder in `/public` to avoid the gstatic request.
- **Textures:** KTX2/Basis stays compressed in GPU memory, which matters on phones/Chromebooks. Use ETC1S for base color / AO / roughness (small) and UASTC for normal maps (quality). WebP is the zero-dependency fallback: it shrinks download size but decompresses to full RGBA in VRAM. On Windows, KTX-Software (`toktx`) must be installed separately from its GitHub releases.
- **Recommended commands:**
  - `gltf-transform optimize in.glb out.glb --texture-compress ktx2 --texture-size 1024` (or `--texture-compress webp` if toktx isn't installed). Add `--simplify false` for precision parts where simplification could distort silhouettes (lens edges, thread profiles).
  - `npx gltfjsx out.glb --types --keepnames -o src/three/models/RetortStand.tsx`. Run gltfjsx on the already-optimized file rather than using `--transform`, so the single source of truth for compression settings is the gltf-transform step.
  - `gltf-transform inspect out.glb` in CI to enforce budgets.
- **Suggested budget for RealSim** (derived from the above, not an official standard): per-equipment prop ≤ 150–300 KB .glb, ≤ 10–20K triangles, 1–3 materials, textures ≤ 1024² (512² for small parts). Whole lab scene ≤ 2–3 MB on first load (lazy-load per-lab assets), ≤ 100 draw calls, ≤ 150K triangles. One 1K–2K HDRI (≈1–2 MB .hdr, or a prefiltered env map). Planet textures 2K by default with 8K only on demand (an 8K JPEG is several MB).
- Many RealSim parts (rods, clamps, rails, resistors) can be untextured: plain material factors with no image maps. That costs almost zero bytes, which is the biggest single saving.

### Gaps
- Exact default values for `SIMPLIFY_DEFAULTS` (ratio/error), `INSTANCE_DEFAULTS.min` and `PALETTE_DEFAULTS.min` were not visible in the fetched source.
- No authoritative (Khronos / three.js core team) file-size budget was found. The numbers above are blog and skill-file rules of thumb.
- The drei docs example pins the Draco decoder at 1.5.5 and the basis transcoder at three@0.168.0. Check the versions shipped with drei 10.7.9 / three 0.187.

---

## 4. CC0 and open-licence sources

### Takeaway
Poly Haven (models, textures, HDRIs) and ambientCG (PBR materials) are CC0 with no attribution required. Poly Haven's *live API* use requires a small "Powered by Poly Haven" credit. Kenney and Quaternius are CC0 (secondary sources). Solar System Scope planet textures are **CC BY 4.0** (attribution needed). NASA 3D models are generally not US-copyrighted but require crediting NASA and no implied endorsement or insignia use. Sketchfab free downloads are mostly CC-BY variants that need per-model attribution. Sketchfab is migrating to Epic's Fab, and non-CC-BY free models (CC0, BY-SA, BY-NC, BY-ND) do not migrate.

### Cited Findings
- Poly Haven: all assets (HDRIs, textures, models) are CC0, "effectively Public Domain". Any purpose including commercial, no attribution required, redistribution allowed. Website content (logos, renders, text) is *not* CC0. Scraping requires permission. API use is governed by separate API terms — [Poly Haven licence](https://polyhaven.com/license)
- Poly Haven API: base `https://api.polyhaven.com`, "Free to use for any purpose, personal or commercial, forever". Building on the *live* API "specifically requires a small 'Powered by Poly Haven' credit" — [Poly-Haven/Public-API](https://github.com/Poly-Haven/Public-API)
- ambientCG: CC0 1.0 Universal for asset files and preview renders, commercial use OK, attribution not required (suggested credit text provided). API endpoints v1/v2/v3 (e.g. `/api/v2/full_json`, `/api/v3/assets`) — [ambientCG licence](https://docs.ambientcg.com/license/)
- Kenney: "all game assets on the asset pages are public domain licensed (CC0)", commercial OK — [kenney.nl/support](https://kenney.nl/support) (via search snippet). Quaternius: described as CC0 by secondary sources. One secondary source says raw assets cannot be resold as assets, which is not a CC0 condition, so verify — [licenseorg: Quaternius](https://licenseorg.com/guide/3d-assets/quaternius)
- Solar System Scope textures: CC BY 4.0, "use, adapt, and share … for any purpose, even commercially". 2K for all, 8K for Mercury, Venus, Mars, Jupiter, Saturn, Saturn ring (alpha PNG), Earth (day, night, clouds, normal .tif, specular .tif), Sun, Moon and star fields. Based on NASA elevation and imagery data; some gaps filled with fictional terrain — [Solar System Scope textures](https://www.solarsystemscope.com/textures/)
- NASA: images and media, explicitly including media used to render 3D models (texture maps, polygon data), are generally not subject to US copyright. NASA should be acknowledged as the source. No implied endorsement. The NASA insignia/logotype is protected. Third-party-copyrighted items are excluded — [NASA Images and Media Usage Guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/). The 3D models are mirrored at [github.com/nasa/NASA-3D-Resources](https://github.com/nasa/NASA-3D-Resources) and hosted at [science.nasa.gov/3d-resources](https://science.nasa.gov/3d-resources/).
- Sketchfab: "all freely downloadable models on Sketchfab are shared under Creative Commons (CC) Attribution licenses" (CC BY family) — [Sketchfab: Intro to CC licenses](https://sketchfab.com/blogs/community/an-introduction-to-creative-commons-licenses). Paid "Standard"/"Editorial" licences: Editorial is non-commercial/news-only. Standard bars standalone redistribution and logo use and requires keeping embedded credits — [sketchfab.com/licenses](https://sketchfab.com/licenses)
- Sketchfab → Fab migration: CC BY maps to Fab's CC licence, and Standard maps to Fab Standard. CC BY-SA, BY-NC, other CC variants and Editorial do not migrate — [Epic: Migrating assets to Fab](https://dev.epicgames.com/documentation/fab/migrating-assets-to-fab). A petition quoting Sketchfab says CC0, BY-SA, BY-NC and BY-ND cannot migrate — [change.org petition](https://www.change.org/p/keep-sketchfab-alive-preserve-open-access-to-3d-museum-collections). A forum claim says Sketchfab will eventually become "view-only" (unofficial) — [Unreal forums](https://forums.unrealengine.com/t/what-will-happen-to-free-downloadable-sketchfab-assets/2039791)

### Inferences
- Best fits: Poly Haven HDRIs for lab/room lighting (a 1K/2K indoor HDRI). Poly Haven/ambientCG for wood desk, painted metal, rubber, concrete and floor tiles. Poly Haven furniture models for desk/stool/shelf. Solar System Scope 2K maps for planets, with a credit line in an "Asset credits" page. NASA 3D models for real satellites (for example, check the repo for a solar-panel spacecraft), credited "Model: NASA" with no NASA logo shown as endorsement.
- Prefer downloading assets at build time and committing the optimized output. Don't call the Poly Haven API from the live app: that would trigger the "Powered by Poly Haven" requirement and send visitor requests to a third party.
- Avoid Sketchfab for core assets: licences vary per model (CC BY needs per-model attribution, NC variants forbid commercial use, BY-SA is viral), and the platform's future is uncertain. If used, record author, URL and licence in a `CREDITS.md`/in-app credits page.

### Gaps
- The Kenney and Quaternius primary licence pages were not fetched directly (Kenney only via a search snippet). Confirm per pack. Neither likely has relevant lab-equipment models anyway.
- No specific lab-equipment items (retort stand, optical bench) were confirmed on Poly Haven. Its model library is mostly furniture/props.
- Solar System Scope gives no specific attribution wording. A CC BY 4.0 standard credit (title, author "Solar System Scope", link, licence) should be used.

---

## 5. AI text/image-to-3D tools

### Takeaway
Hosted generators (Meshy, Tripo, Rodin, Hunyuan3D web) produce textured GLBs in minutes. Free tiers carry licence strings: Meshy free = CC BY 4.0 (commercial use allowed with attribution). Tripo free = reportedly non-commercial CC BY. Rodin free-tier commercial rights are unclear, with "any use" on Creator ($30/mo). Open-weight options: TRELLIS.2 (MIT, image-to-3D, 24 GB+ NVIDIA GPU, Linux only), Hunyuan3D-2.1 (Tencent community licence that **excludes the EU, UK and South Korea**), and Stable Fast 3D / SPAR3D (Stability Community Licence, free under US$1M revenue). For precise hard-surface lab equipment where dimensions matter (bench rails, clamps, lens holders, breadboard grids), procedural Blender code beats AI generation. AI is best for organic or decorative props.

### Cited Findings
**Meshy** — [Meshy docs: pricing and credits](https://docs.meshy.ai/en/webapp/pricing)
- Plans: Free, Pro, Premium, Ultra (individual); Studio, Enterprise (team). Free = 100 credits/month.
- Image-to-3D: 20 credits (Meshy 7.1 or Meshy 6), 25 (Ultra 2K/4K), 10 (Meshy 6 Lite). AI texturing 10 credits (15 at 8K). Remesh 0. Smart Topology 15. Rigging 0.
- Licence: Free = **CC BY 4.0, commercial use with attribution, you own the output**. Paid plans = private licence, full commercial use.
- Third-party listings put Pro at about $20/month for 1,000 credits (unverified on the vendor page, which returned 403) — [costbench Meshy](https://costbench.com/software/ai-3d-generation/meshy/). Some third-party sites wrongly call the free tier non-commercial, contradicting Meshy's docs — [vantaige](https://vantaige.io/ai-tool/meshy-ai)
- Earlier search results said Meshy 7 doesn't support text-to-3D (image-to-3D only). The docs page listed only image-to-3D costs.

**Tripo** (vendor page returned 403; secondary sources only)
- Free: about 300 credits/month (Toolradar Nov 2026 says 200). Outputs CC BY 4.0, **non-commercial**. 15 downloads/month, 20 model storage. Pro about $19.90/month (≈$11.94/mo annual) for 3,000 credits with commercial use. Max about $89.90 — [costbench Tripo](https://www.costbench.com/software/ai-3d-generation/tripo-ai/); [Toolradar Tripo](https://toolradar.com/tools/tripo-ai/pricing); [Pillitteri review](https://pasqualepillitteri.it/en/news/7811/tripo-ai-review-3d-model-generator). Figures conflict between sources.

**Hyper3D Rodin** — [hyper3d.ai/pricing](https://hyper3d.ai/pricing)
- Free $0 (pay-by-result: preview before spending credits). Creator $30/mo ($24/mo yearly), about 60 models, "Unlimited export and any use". Business $120/mo ($96 yearly), about 416 models, API access. Education tier at education pricing (verification required; price not shown). Direct credits $1.50 each.
- "Unlimited export and any use" is marked unavailable on Free, so free-tier commercial rights are not established. Secondary sources conflict on this — [costbench Rodin](https://www.costbench.com/software/ai-3d-generation/rodin-hyper3d/)

**Hunyuan3D (Tencent)**
- Hunyuan3D-2.1 is open weights: shape model about 10 GB VRAM, texture (PBR "Hunyuan3D-Paint-v2-1") about 21 GB, about 29 GB combined — [GitHub Hunyuan3D-2.1](https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1)
- Licence: "Tencent Hunyuan 3D 2.1 Community License". Territory = worldwide **excluding the EU, UK and South Korea**. A separate licence is needed if your products had more than 1M MAU. Outputs can't be used to improve other AI models. Acceptable Use Policy applies to outputs. Tencent claims no rights in outputs — [Hunyuan3D-2.1 LICENSE](https://raw.githubusercontent.com/Tencent-Hunyuan/Hunyuan3D-2.1/main/LICENSE)
- Hunyuan3D 3.0 (Sept 2025) launched as a free-to-use hosted platform. No confirmed open-weight release of 3.0/3.1 was found (a low-authority blog claims otherwise) — [Notebookcheck](https://www.notebookcheck.net/Tencent-s-new-Hunyuan-3D-3-0-brings-realistic-AI-model-generation-to-developers-and-creators.1116964.0.html); [Tencent: global launch of Hunyuan 3D Engine](https://www.tencent.com/en-us/articles/2202235.html)

**Microsoft TRELLIS.2** — [GitHub microsoft/TRELLIS.2](https://github.com/microsoft/TRELLIS.2)
- 4B parameters, **MIT licence** (model and code). Image-to-3D (no text-to-3D mentioned). Outputs GLB with PBR (base color, roughness, metallic, opacity) at 512³/1024³/1536³. Needs an NVIDIA GPU with **≥24 GB**, tested on A100/H100, **Linux only**. Depends on nvdiffrast/nvdiffrec, which have their own NVIDIA licences (not checked). arXiv 2512.14692 suggests late 2025.

**Stable Fast 3D / SPAR3D (Stability AI)**
- Both are under the Stability AI Community Licence: free for research, non-commercial and commercial use for individuals/orgs with ≤ US$1M total annual revenue. An Enterprise licence is needed above that. Hugging Face access requires sharing contact info — [SF3D model card](https://huggingface.co/stabilityai/stable-fast-3d); [Stability: SPAR3D announcement](https://stability.ai/news/stable-point-aware-3d); [Stability licence](https://stability.ai/license)

### Inferences
- **Hard-surface precision:** all of these generators reconstruct a mesh from one image or a short prompt (image-to-3D or text-to-3D) and bake textures onto it. They do not take dimensions, so you get approximate proportions, soft or melted edges, and dense triangulated meshes that usually need remeshing or decimation. For a physics app where the visual must match the solver (string length, lens focal positions, rail scale), code-driven Blender parts are more accurate, lighter (hundreds to a few thousand triangles vs tens or hundreds of thousands), and reproducible. No benchmark comparing AI generators on technical objects was found. This judgement rests on how the methods work and on the documented outputs.
- **Where AI is reasonable:** decorative props with organic or complex shapes that aren't dimension-critical, such as a vacuum tube's internal structure seen through glass, a stylized satellite body, a desk lamp, or background clutter. Run the output through Meshy's free remesh or Blender decimate, then gltf-transform.
- **Licence picks:** Meshy free (CC BY, credit Meshy) is the cheapest legally clean hosted option for a hackathon demo. Tripo free is non-commercial, so avoid it unless on Pro. Rodin needs Creator ($30) for clear rights, or the Education tier. Hunyuan3D-2.1 open weights are **not licensed for use in the EU/UK/South Korea**, so check the builder's and the deployment's jurisdiction before using it, including via BlenderMCP's Hunyuan option. TRELLIS.2 is the cleanest licence (MIT) but is impractical on Windows without a 24 GB Linux GPU (would need a cloud GPU).
- **Third-party data flags:** every hosted generator (Meshy, Tripo, Rodin, Hunyuan web, and BlenderMCP's `generate_3d`) uploads the prompt and/or reference image to the vendor. Don't upload student data or anything private. No vendor training-use terms were confirmed in this research.

### Gaps
- Tripo's official pricing/terms page and Meshy's main pricing page returned 403, so Tripo numbers are from secondary sources and conflict.
- Whether Meshy/Tripo/Rodin use uploaded inputs or free-tier outputs for training, and whether free-tier models are public, was not confirmed.
- No head-to-head quality benchmark for hard-surface technical objects was found. Current model versions (Meshy 7.1, Rodin Gen-2/2.5, Tripo v3.x) were seen only in passing.
- Hunyuan3D 3.x open-weight status is unverified.

---

## 6. Recommended pipeline and budget for RealSim

### Takeaway
Build almost all lab equipment as **code-generated Blender parts**: headless `bpy` scripts committed in the repo, parameterized by real dimensions, with Bevel and Weighted Normal modifiers, Principled BSDF factor-only materials, `export_apply=True` to GLB, then `gltf-transform optimize` (meshopt + KTX2/WebP), then `gltfjsx --types`. Use **CC0 downloads** for the room/desk/HDRI/surface materials, **CC BY Solar System Scope / NASA** for planets and the satellite, and **AI generation** only for non-critical decorative props. Some parts are simple enough to build directly in R3F from primitives, with no GLB at all.

### Cited Findings
- The building blocks and their defaults are cited in sections 1–5: Blender exporter mappings and operator params ([Blender manual](https://docs.blender.org/manual/en/4.5/addons/import_export/scene_gltf2.html), [Blender API](https://docs.blender.org/api/4.5/bpy.ops.export_scene.html)); gltf-transform optimize defaults ([cli.ts](https://raw.githubusercontent.com/donmccurdy/glTF-Transform/main/packages/cli/src/cli.ts)); gltfjsx flags ([pmndrs/gltfjsx](https://github.com/pmndrs/gltfjsx)); drei loaders ([drei useGLTF](https://drei.docs.pmnd.rs/loaders/gltf-use-gltf)); licences ([Poly Haven](https://polyhaven.com/license), [ambientCG](https://docs.ambientcg.com/license/), [Solar System Scope](https://www.solarsystemscope.com/textures/), [NASA](https://www.nasa.gov/nasa-brand-center/images-and-media/), [Meshy](https://docs.meshy.ai/en/webapp/pricing)).

### Inferences
**Per-object plan:**

| Object | Method | Notes |
|---|---|---|
| Optical bench rail + lens holders/carriers | Procedural Blender script | Extruded profile + bevel. Holders as reused meshes (instanced). Lens = transmissive disc (IOR 1.5). Must match the solver's focal positions. |
| Retort stand + boss clamps + clamp jaws | Procedural Blender | Cylinders, boxes, knurled knobs (array modifier). Painted-metal and chrome factor materials, no textures. |
| Pendulum gantry | Procedural Blender, or R3F primitives | String length must equal the solver value. Draw the string/rod in R3F at runtime from the Solution, not baked into the GLB. |
| Battery holder, resistors, breadboard | Procedural Blender (resistor colour bands via material slots; breadboard hole grid via array or GN realized) | Colour bands must encode the actual resistance, so set them in R3F from the Spec at runtime (swap material colours). |
| Vacuum tube (e.g. e/m or diode tube) | Procedural glass envelope (transmission) + simple electrodes; optional AI for internal detail | Emissive filament → emissive_strength + bloom. |
| Glass cells (refraction tanks) | Procedural box + transmission/volume | Limit transmissive objects (extra render pass). |
| String vibrator / signal generator | Procedural Blender | Boxy, knobs, a vibrating arm animated from physics in R3F. |
| Satellite with solar panels | NASA 3D model (credit NASA) or procedural (box bus + panel arrays with a solar-cell texture from ambientCG/procedural bake) | Stylized procedural is lighter and controllable. |
| Planets | Sphere in R3F + Solar System Scope 2K maps (CC BY, credit) | Optional 8K on zoom. KTX2-compress. Saturn ring alpha PNG. |
| Desk / lab room | Poly Haven CC0 furniture + ambientCG/Poly Haven wood/concrete materials + Poly Haven CC0 indoor HDRI | Bake AO/lightmap in Cycles for the static room. |
| Decorative clutter (lamp, beaker rack, notebook) | Poly Haven/Kenney CC0, or Meshy free (CC BY credit) | Not dimension-critical. |

**Pipeline (all scriptable, fits "physics owns numbers, visualization only draws"):**
1. `tools/blender/parts/*.py`: one script per part, with dimensions in SI metres as arguments. Run with `blender -b --factory-startup -P tools/blender/build_part.py -- --part retort_stand --out assets/raw/retort_stand.glb`. Export with `export_format='GLB'`, `export_apply=True`, `export_yup=True`, `export_image_format='AUTO'`, Draco off (compress later).
2. `gltf-transform optimize assets/raw/X.glb public/models/X.glb --texture-compress ktx2 --texture-size 1024 --simplify false` (or `webp` if toktx isn't installed). Then `gltf-transform validate` / `inspect`.
3. `npx gltfjsx public/models/X.glb --types --keepnames --shadows -o frontend/src/three/models/X.tsx`. Then edit only to wire props (positions/lengths from the physics Solution).
4. Loader setup: `useGLTF` defaults (meshopt on). Self-host the Draco decoder if Draco is ever used. Add KTX2Loader via `extendLoader` with a self-hosted basis transcoder, to avoid third-party CDN requests (gstatic/unpkg) from students' browsers.
5. A credits page listing CC BY assets (Solar System Scope, NASA, any Meshy-free or Sketchfab CC BY items).
6. An optional MCP (`mcp-for-blender`, telemetry disabled, safe mode) only for interactive look-dev and Poly Haven imports. Final assets are always regenerated by committed scripts.

**Budget (rule-of-thumb, derived from section 3):**
- Per prop: ≤ 300 KB GLB (most procedural factor-only parts < 50 KB), ≤ 20K triangles, ≤ 3 materials.
- Per lab scene: ≤ 2–3 MB total on first load (assets lazy-loaded per lab), ≤ 100 draw calls (instance repeated parts like holders, resistors, breadboard pins), ≤ 150K triangles, ≤ 2 transmissive objects on screen, one 1K–2K HDRI.
- Textures: 1024² default, 512² for small parts, 2K for planets (8K on demand only). KTX2 ETC1S for color/ORM, UASTC for normals.
- Verify on a mid-range phone or Chromebook (60 fps target). Use `gltf-transform inspect` output in CI to fail builds that exceed budgets.

### Gaps
- No measured file sizes for RealSim parts yet. The budgets are targets, to be validated after building the first 2–3 parts.
- The builder's jurisdiction (relevant to Hunyuan3D's EU/UK/South Korea exclusion) is unknown to this research.
- Hackathon rules on third-party/AI-generated assets were not checked here (outside scope). Check the Devpost rules before using AI-generated or CC BY assets in the submission.
