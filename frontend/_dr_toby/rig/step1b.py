import bpy, numpy as np, bmesh
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath='/tmp/rig/simp.glb')
meshes=[o for o in bpy.context.scene.objects if o.type=='MESH']
print('meshes',len(meshes),[len(o.data.polygons) for o in meshes])
for o in bpy.context.scene.objects: o.select_set(o.type=='MESH')
bpy.context.view_layer.objects.active=meshes[0]
if len(meshes)>1: bpy.ops.object.join()
ob=bpy.context.view_layer.objects.active
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
# delete other objects (empties)
for o in list(bpy.context.scene.objects):
    if o!=ob: bpy.data.objects.remove(o)
ob.name='DrToby'; ob.data.name='DrToby'


# normalise: blender Z up = gltf Y
co=np.array([v.co[:] for v in ob.data.vertices])
mn,mx=co.min(0),co.max(0); s=1/(mx[2]-mn[2])
off=np.array([-(mn[0]+mx[0])/2,-(mn[1]+mx[1])/2,-mn[2]])
for v in ob.data.vertices:
    v.co=((v.co[0]+off[0])*s,(v.co[1]+off[1])*s,(v.co[2]+off[2])*s)
ob.data.update()
print('faces',len(ob.data.polygons),'verts',len(ob.data.vertices))
co=np.array([v.co[:] for v in ob.data.vertices]); print(co.min(0),co.max(0))
bpy.ops.object.shade_smooth()
bpy.ops.wm.save_as_mainfile(filepath='/tmp/rig/toby_dec.blend')
# gltf coords: (x, z, -y)
g=np.stack([co[:,0],co[:,2],-co[:,1]],1)
faces=np.array([p.vertices[:] for p in ob.data.polygons])
np.save('v.npy',g); np.save('f.npy',faces)
