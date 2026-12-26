import bpy,sys,numpy as np
a=sys.argv[sys.argv.index("--")+1:]
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=a[0]); bpy.context.view_layer.update()
V=[];F=[];U=[];o0=0
for o in bpy.data.objects:
    if o.type!="MESH": continue
    m=o.data; m.calc_loop_triangles(); n=len(m.vertices); v=np.empty(n*3); m.vertices.foreach_get("co",v); v=v.reshape(-1,3); M=np.array(o.matrix_world); v=v@M[:3,:3].T+M[:3,3]
    f=np.array([t.vertices[:] for t in m.loop_triangles]); l=np.array([t.loops[:] for t in m.loop_triangles]); uv=np.empty(len(m.loops)*2); m.uv_layers[0].data.foreach_get("uv",uv); uv=uv.reshape(-1,2)
    V.append(v);F.append(f+o0);U.append(uv[l]);o0+=n
V=np.concatenate(V);F=np.concatenate(F);U=np.concatenate(U)
np.savez(a[1],V=V,F=F,U=U); print("DUMP",V.shape,F.shape,V.min(0),V.max(0))
for i in bpy.data.images: print("IMG",i.name,i.size[:]); i.filepath_raw=a[2]; i.file_format="PNG"; i.save()
