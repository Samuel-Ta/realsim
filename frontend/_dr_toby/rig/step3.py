import bpy, numpy as np
from scipy.spatial import cKDTree
import scipy.sparse as sp
bpy.ops.wm.open_mainfile(filepath='/tmp/rig/toby_rig.blend')
ob=bpy.data.objects['DrToby']; me=ob.data
bpy.context.view_layer.objects.active=ob
if me.has_custom_normals: bpy.ops.mesh.customdata_custom_splitnormals_clear()
names=[g.name for g in ob.vertex_groups]; n=len(me.vertices)
W=np.zeros((n,len(names)))
for v in me.vertices:
    for g in v.groups: W[v.index,g.group]=g.weight
co=np.array([v.co[:] for v in me.vertices])
# zero-weight verts -> nearest weighted
z=W.sum(1)==0
if z.any():
    t=cKDTree(co[~z]); _,nn=t.query(co[z]); W[z]=W[~z][nn]
W/=W.sum(1,keepdims=True)
t=cKDTree(co); pairs=t.query_pairs(0.014,output_type='ndarray')
d=np.linalg.norm(co[pairs[:,0]]-co[pairs[:,1]],axis=1); k=np.exp(-(d/0.008)**2)
A=sp.coo_matrix((np.r_[k,k],(np.r_[pairs[:,0],pairs[:,1]],np.r_[pairs[:,1],pairs[:,0]])),shape=(n,n)).tocsr()
A=A+sp.identity(n); A=sp.diags(1/np.array(A.sum(1)).ravel())@A
for _ in range(6): W=A@W
# top-4, normalise
o=np.argsort(-W,1); r=np.arange(n)[:,None]; W2=np.zeros_like(W); W2[r,o[:,:4]]=W[r,o[:,:4]]; W2[W2<0.01]=0; W=W2/W2.sum(1,keepdims=True)
for g in ob.vertex_groups: g.remove(list(range(n)))
for j,g in enumerate(ob.vertex_groups):
    idx=np.where(W[:,j]>0)[0]
    for i in idx: g.add([int(i)],float(W[i,j]),'REPLACE')
bpy.ops.wm.save_as_mainfile(filepath='/tmp/rig/toby_rig.blend')
print('smoothed', len(pairs))
