# blender -b -P face.py -- MHDIR out.npz : head, eyes, brows and lashes from the CC0 MakeHuman base mesh, in game axes and metres
import bpy,sys,numpy as np
D,out=sys.argv[sys.argv.index("--")+1:][:2]
V=[];T=[];F=[];g=""
for l in open(D+"/base.obj"):
    p=l.split()
    if not p: continue
    if p[0]=="v": V.append([float(x) for x in p[1:4]])
    elif p[0]=="vt": T.append([float(x) for x in p[1:3]])
    elif p[0]=="g": g=p[1]
    elif p[0]=="f" and g=="body": F.append([[int(y)-1 for y in x.split("/")[:2]] for x in p[1:]])
V=np.array(V);T=np.array(T);F=np.array(F)
for f,k in(("caucasian-male-young",1),("universal-male-young-averagemuscle-averageweight",1),("smile",.75)):
    for l in open(f"{D}/{f}.target"):
        p=l.split()
        if len(p)==4 and p[0].isdigit(): V[int(p[0])]+=[k*float(x) for x in p[1:]]
def clo(name):
    sc={};R=[];on=False
    for l in open(name):
        p=l.split()
        if not p or p[0][0]=="#": continue
        if p[0].endswith("_scale"): a="xyz".index(p[0][0]); sc[a]=abs(V[int(p[1])][a]-V[int(p[2])][a])/float(p[3])
        elif p[0]=="verts": on=True
        elif on and p[0].isdigit():
            if len(p)==1: R.append(V[int(p[0])])
            elif len(p)>=9: R.append(sum(V[int(p[i])]*float(p[3+i]) for i in range(3))+np.array([float(p[6+i])*sc[i] for i in range(3)]))
        elif on: on=False
    return np.array(R)
def obj(name,pos):
    t=[];fs=[]
    for l in open(name):
        p=l.split()
        if not p: continue
        if p[0]=="vt": t.append([float(x) for x in p[1:3]])
        elif p[0]=="f": fs.append([[int(y)-1 for y in x.split("/")[:2]] for x in p[1:]])
    return pos,np.array(t),fs
def mesh(pos,uv,faces,level):
    q=np.unique([c[0] for f in faces for c in f]); mp={a:i for i,a in enumerate(q)}
    m=bpy.data.meshes.new("m"); m.from_pydata([tuple(x) for x in pos[q]],[],[[mp[c[0]] for c in f] for f in faces]); L=m.uv_layers.new(name="u"); k=0
    for f in faces:
        for c in f: L.data[k].uv=uv[c[1]]; k+=1
    o=bpy.data.objects.new("o",m); bpy.context.scene.collection.objects.link(o); bpy.context.view_layer.objects.active=o; o.select_set(True)
    if level: s=o.modifiers.new("s","SUBSURF"); s.levels=level; bpy.ops.object.modifier_apply(modifier="s")
    m=o.data
    for p in m.polygons: p.use_smooth=True
    m.calc_loop_triangles(); L=np.array([t.loops[:] for t in m.loop_triangles]).ravel(); vi=np.array([m.loops[i].vertex_index for i in L]); co=np.array([v.co[:] for v in m.vertices]); no=np.array([v.normal[:] for v in m.vertices]); U=np.array([d.uv[:] for d in m.uv_layers[0].data])[L]
    key=np.concatenate([vi[:,None],np.round(U*1e5)],1).astype(np.int64); _,ix,iv=np.unique(key,axis=0,return_index=True,return_inverse=True); f=np.array([-1,1,-1])
    return co[vi][ix]*f*.1,no[vi][ix]*f,U[ix],iv.ravel().reshape(-1,3)
eye=clo(D+"/eye.mhclo"); ey=eye[:,1].mean(); ez=eye[:,2].max()
cu=T[F[:,:,1]].mean(1); cp=V[F[:,:,0]].mean(1); keep=(cu[:,0]>.63)&(cu[:,1]>.15)&(cu[:,1]<.86)&(cp[:,1]>ey-2.35)&(np.abs(cp[:,0])<1.6); print("eye",ey,ez,"faces",keep.sum())
R={}
for n,a in(("face",mesh(V,T,F[keep].tolist(),1)),("eyes",mesh(*obj(D+"/eye.obj",eye),1)),("brow",mesh(*obj(D+"/skin/eyebrow001.obj",clo(D+"/skin/eyebrow001.mhclo")),1)),("lash",mesh(*obj(D+"/skin/eyelashes01.obj",clo(D+"/skin/eyelashes01.mhclo")),1))):
    v=a[0]-[0,ey*.1,-ez*.1]   # origin: between the eyes
    for k,x in zip("vnut",(v,*a[1:])): R[n+"_"+k]=x
    print(n,len(v),len(a[3]),v.min(0).round(3),v.max(0).round(3),"uv",a[2].min(0).round(3),a[2].max(0).round(3))
np.savez(out,**R)
