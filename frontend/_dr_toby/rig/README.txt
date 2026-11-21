Dr. Toby rig (Blender 5.3, run with the bpy module).
1. gltf-transform simplify tripo original -> simp.glb (ratio 0.15)
2. step1b.py: import + normalise (1 unit tall, feet at 0)
3. step2.py: skeleton from bones.py + bone-heat weights
4. step3.py: spatial weight smoothing so coat layers move together
5. step4.py: export, then gltf-transform optimize --compress meshopt --texture-compress webp --texture-size 1024
render_pose.py renders a test pose with Cycles.
