import bpy
bpy.ops.wm.open_mainfile(filepath='/tmp/rig/toby_rig.blend')
ob=bpy.data.objects['DrToby']
for m in ob.data.materials:
    nt=m.node_tree
    for n in nt.nodes: 
        if n.type=='TEX_IMAGE': print(m.name, n.image.name, n.image.size[:], [l.to_socket.name for l in n.outputs[0].links])
bpy.ops.export_scene.gltf(filepath='/tmp/rig/dr-toby-rigged.glb', export_format='GLB', use_selection=False, export_skins=True, export_animations=False, export_yup=True, export_apply=False, export_image_format='AUTO')
