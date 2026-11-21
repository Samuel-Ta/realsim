import bpy, numpy as np, sys
sys.path.insert(0,'/tmp/rig'); from bones import B
bpy.ops.wm.open_mainfile(filepath='/tmp/rig/toby_dec.blend')
ob=bpy.data.objects['DrToby']
bpy.context.view_layer.objects.active=ob; ob.select_set(True)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=1e-5); bpy.ops.object.mode_set(mode='OBJECT')
print('verts after merge',len(ob.data.vertices))
def g2b(p): return (p[0],-p[2],p[1])
arm=bpy.data.armatures.new('TobyRig'); ao=bpy.data.objects.new('TobyRig',arm); bpy.context.scene.collection.objects.link(ao)
bpy.ops.object.select_all(action='DESELECT'); bpy.context.view_layer.objects.active=ao; ao.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
for n,(h,t,p) in B.items():
    eb=arm.edit_bones.new(n); eb.head=g2b(h); eb.tail=g2b(t)
for n,(h,t,p) in B.items():
    eb=arm.edit_bones[n]
    if p: eb.parent=arm.edit_bones[p]; eb.use_connect=False
    eb.roll=0
arm.edit_bones['root'].use_deform=False
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); ao.select_set(True); bpy.context.view_layer.objects.active=ao
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
vg={g.index:g.name for g in ob.vertex_groups}
names=[n for n in B if n!='root']
W=np.zeros((len(ob.data.vertices),len(names)))
for v in ob.data.vertices:
    for g in v.groups:
        nm=vg[g.group]
        if nm in names: W[v.index,names.index(nm)]=g.weight
co=np.array([v.co[:] for v in ob.data.vertices]); g=np.stack([co[:,0],co[:,2],-co[:,1]],1)
print('zero-weight verts', int((W.sum(1)==0).sum()))
np.save('/tmp/rig/v2.npy',g); np.save('/tmp/rig/W_heat.npy',W)
bpy.ops.wm.save_as_mainfile(filepath='/tmp/rig/toby_rig.blend')
