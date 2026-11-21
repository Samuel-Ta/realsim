import bpy, math, sys, mathutils
bpy.ops.wm.open_mainfile(filepath='/tmp/rig/toby_rig.blend')
ao=bpy.data.objects['TobyRig']; pose=sys.argv[sys.argv.index('--')+1]; out=sys.argv[sys.argv.index('--')+2]
ob=bpy.data.objects['DrToby']; me=ob.data
if me.has_custom_normals:
    bpy.context.view_layer.objects.active=ob; bpy.ops.mesh.customdata_custom_splitnormals_clear()
def rot(b,x=0,y=0,z=0):
    # world-axis rotation in Toby's own axes (glTF: x = his left, y = up, z = forward)
    pb=ao.pose.bones[b]; pb.rotation_mode='QUATERNION'
    R=mathutils.Euler((math.radians(x),math.radians(-z),math.radians(y)),'XYZ').to_quaternion()
    M=pb.bone.matrix_local.to_quaternion()
    pb.rotation_quaternion=M.inverted()@R@M
if pose=='gesture':
    rot('chest',y=8,x=4); rot('neck',y=6); rot('head',y=14,z=-7,x=6)
    rot('upperarm.R',x=-6,z=-10); rot('forearm.R',y=-38,x=-12); rot('hand.R',y=-15)
    rot('upperarm.L',z=4); rot('forearm.L',y=6)
    rot('ear.R',z=20); rot('ear.L',z=-12); rot('tail1',y=-20); rot('tail2',y=-25); rot('tail3',y=-25)
scn=bpy.context.scene; scn.render.engine='CYCLES'; scn.cycles.samples=24; scn.cycles.device='CPU'
scn.render.resolution_x=560; scn.render.resolution_y=760
w=bpy.data.worlds.new('w'); scn.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(0.9,0.85,0.8,1); w.node_tree.nodes['Background'].inputs[1].default_value=0.8
sun=bpy.data.objects.new('sun',bpy.data.lights.new('sun','SUN')); sun.data.energy=3; sun.rotation_euler=(math.radians(50),0,math.radians(30)); scn.collection.objects.link(sun)
cam=bpy.data.objects.new('cam',bpy.data.cameras.new('cam')); scn.collection.objects.link(cam); scn.camera=cam
ang=math.radians(float(sys.argv[sys.argv.index('--')+3]) if len(sys.argv)>sys.argv.index('--')+3 else 20)
cam.location=(2.6*math.sin(ang),-2.6*math.cos(ang),0.55)
d=mathutils.Vector((0,0,0.5))-cam.location; cam.rotation_euler=d.to_track_quat('-Z','Y').to_euler(); cam.data.lens=50
scn.render.filepath=out; bpy.ops.render.render(write_still=True)
