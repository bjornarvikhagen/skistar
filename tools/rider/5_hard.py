import bpy,sys,numpy as np
a=sys.argv[sys.argv.index("--")+1:]; src,out=a[0],a[1]
for item in a[2:]:
    n,k=item.split(":"); bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=f"{src}/{n}.glb"); bpy.context.view_layer.update()
    o=[o for o in bpy.data.objects if o.type=="MESH"][0]; bpy.context.view_layer.objects.active=o; o.select_set(True)
    m=o.data; tri=sum(len(p.vertices)-2 for p in m.polygons)
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.mesh.remove_doubles(threshold=1e-5); bpy.ops.object.mode_set(mode="OBJECT")
    d=o.modifiers.new("d","DECIMATE"); d.ratio=min(1,int(k)/tri); d.use_collapse_triangulate=True; bpy.ops.object.modifier_apply(modifier="d")
    for p in m.polygons: p.use_smooth=True
    m.calc_loop_triangles(); T=m.loop_triangles; L=np.array([t.loops[:] for t in T]).ravel(); V=np.array([m.loops[i].vertex_index for i in L]); co=np.array([v.co[:] for v in m.vertices]); M=np.array(o.matrix_world); co=co@M[:3,:3].T+M[:3,3]
    no=np.array([c.vector[:] for c in m.corner_normals])@M[:3,:3].T; uv=np.array([d.uv[:] for d in m.uv_layers[0].data])
    # blender z-up facing -y  ->  game y-up facing -z
    g=lambda p: np.stack([-p[:,0],p[:,2],p[:,1]],1)
    P,Nn,U=g(co)[V],g(no[L]),uv[L]; key=np.round(np.concatenate([P*1e5,U*1e5,Nn*50],1)).astype(np.int64); _,ix,iv=np.unique(key,axis=0,return_index=True,return_inverse=True)
    np.savez(f"{out}/{n}.npz",v=P[ix],n=Nn[ix],uv=U[ix],t=iv.ravel().reshape(-1,3)); print("PART",n,tri,"->",len(T),"verts",len(ix),P.min(0).round(3),P.max(0).round(3))
    nt=o.material_slots[0].material.node_tree
    for im in bpy.data.images:
        if im.size[0]: 
            role="x"
            for l in nt.links:
                if l.from_node.type=="TEX_IMAGE" and l.from_node.image==im: role="nrm" if l.to_node.type=="NORMAL_MAP" else "col" if l.to_socket.name=="Base Color" else "orm"
            im.filepath_raw=f"{out}/{n}_{role}.png"; im.file_format="PNG"; im.save(); print("  tex",role,im.size[:])
