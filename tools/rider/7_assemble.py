import numpy as np, json, struct, sys, os
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes
import fast_simplification as fs
from PIL import Image
OUT=sys.argv[1]; ss=lambda a,b,x: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
p=np.load("parts.npz"); B={k[2:]:p[k] for k in p.files if k.startswith("B_")}; names=[str(x) for x in p["names"]]
def vnorm(v,t):
    n=np.cross(v[t[:,1]]-v[t[:,0]],v[t[:,2]]-v[t[:,0]]); o=np.zeros_like(v); [np.add.at(o,t[:,k],n) for k in range(3)]; return o/(np.linalg.norm(o,axis=1,keepdims=True)+1e-12)
M={}
def add(name,v,n,t,**k): M[name]=dict(POSITION=v,NORMAL=n,idx=t,**k); print(name,len(v),len(t),v.min(0).round(3),v.max(0).round(3))
hem=p["hemd"]+.024*(p["part"]==0)
add("body",p["v"],p["n"],p["t"],COLOR_0=np.stack([p["ao"],p["fab"]/2,np.zeros(len(p["v"]))],1),TEXCOORD_0=np.stack([hem,p["armt"]],1),TEXCOORD_1=np.stack([p["pipe"],np.zeros(len(p["v"]))],1),JOINTS_0=p["o"],WEIGHTS_0=p["wt"])
# --- pack straps: a slab floating just off the jacket, cut to a band
q=np.load("solid.npz"); sd,lab,lo,H=q["sd"],q["lab"],q["lo"],float(q["H"]); N=sd.shape
L=np.kron(lab,np.ones((2,2,2),np.uint8)); L=np.pad(L,[(0,N[i]-L.shape[i]) for i in range(3)],mode="edge")
Y=(lo[1]+H*(np.arange(N[1])+.5))[None,:,None]; X=(lo[0]+H*(np.arange(N[0])+.5))[:,None,None]; Z=(lo[2]+H*(np.arange(N[2])+.5))[None,None,:]
nolim=np.where((L==0)|(sd>.0),sd,.02); body=np.where(L==0,sd,1); tor=np.load("torso.npy")<0; dt=(nd.distance_transform_edt(~tor)-nd.distance_transform_edt(tor))*H; dt=nd.gaussian_filter(dt,1.6)
cxf=np.interp(Y,[1.0,1.06,1.12,1.2,1.3,1.4,1.46],[.117,.114,.109,.103,.100,.104,.112]); wid=np.interp(Y,[1.0,1.06,1.10,1.15],[.009,.009,.012,.026])
armv=nd.binary_dilation((L>0)&(L<3)&(sd<0),iterations=1); dA=nd.distance_transform_edt(~armv)*H
F=np.full(N,.02,np.float32)
for s in(1,-1):
    band=np.abs(X*s-cxf)-wid; band=np.where(Z>.055,np.maximum(np.abs(X*s-.108)-.026,1.30-Y),band); band=np.maximum(np.maximum(band,np.where(Z<.055,np.maximum(1.03-Y,Z+.045-.25*ss(1.27,1.40,Y)),1.03-Y)),Y-1.475)
    side=np.maximum(np.maximum(np.maximum(np.abs(Y-1.035)-.010,.128-X*s),.02-Z),.012-dA)
    F=np.minimum(F,np.maximum(band,np.abs(dt-.0045)-.0042))
F=nd.gaussian_filter(F,.6); v,t,_,_=marching_cubes(F,0); v=lo+H*(v+.5); n=np.cross(v[t[:,1]]-v[t[:,0]],v[t[:,2]]-v[t[:,0]]); 
v,t=fs.simplify(v.astype(np.float32),t.astype(np.int32),target_count=9000,agg=3); v=v.astype(float); n=vnorm(v,t); g=np.stack(np.gradient(F),-1); gi=tuple(np.clip(((v-lo)/H-.5).round().astype(int),0,np.array(N)-1).T)
if (n*g[gi]).sum()<0: t=t[:,::-1]; n=-n
arm_=np.array([(("arm" in x and "H" not in x) or "fore" in x or "hand" in x) for x in names]); sw=p["wt"]*~arm_[p["o"]]; torso_=np.where((p["part"]==0)&(sw.sum(1)>.35))[0]; i=torso_[cKDTree(p["rv"][torso_]).query(v)[1]]; sw=sw[i]/sw[i].sum(1,keepdims=True); kb_=ss(.86,1.0,v[:,1])*(1-ss(1.42,1.52,v[:,1])); v[:,0]*=1+.10*kb_; v[:,2]=.022+(v[:,2]-.022)*(1+.07*kb_); add("strap",v,n,t,JOINTS_0=p["o"][i],WEIGHTS_0=sw,COLOR_0=np.repeat(p["ao"][i][:,None]*.6+.4,3,1))
# --- the scanned head only shapes the hat; it wore a mask, so the face below is a separate one
v,t=p["hv"],p["ht"]; hc=p["hcol"]; C=np.array([-.036,0,-.005]); a=-p["hyaw"]; w=v-C; c_,s_=np.cos(a),np.sin(a); w=np.stack([w[:,0]*c_-w[:,2]*s_,w[:,1],w[:,0]*s_+w[:,2]*c_],1)
tmp=w[hc[:,0]-hc[:,2]>.18]; print("goggle after turn",tmp[(tmp[:,1]>1.55)&(tmp[:,1]<1.65)].mean(0)); w[:,2]+=.012
y=w[:,1]; front=w[:,2]<.03; el=np.sqrt((w[:,0]/.078)**2+(w[:,2]/np.where(w[:,2]<0,.094,.105))**2); lim=np.where((y>1.545)&(y<1.665),np.minimum(1,1/np.maximum(el,1e-6)),1); k=ss(1.54,1.56,y)*(1-ss(1.65,1.67,y)); f=1+(lim-1)*k; mv=w.copy(); mv[:,0]*=f; mv[:,2]*=f
nk=ss(1.56,1.525,y); en=np.sqrt((mv[:,0]/.066)**2+((mv[:,2]-.012)/.072)**2); lm=np.minimum(1,1/np.maximum(en,1e-6)); keepchin=(mv[:,2]<-.02)&(y>1.50); nf=1+(lm-1)*nk*~keepchin; mv[:,0]*=nf; mv[:,2]=.012+(mv[:,2]-.012)*nf
neck=ss(1.535,1.49,y); mv[:,1]-=neck*.05; mv[:,2]+=neck*.012

# hat: the scanned beanie without its bobble or goggles
bv=w.copy(); r=np.linalg.norm((bv-[0,1.635,.012])/[1,1.12,1.16],axis=1); lim=.112; f=np.minimum(1,lim/np.maximum(r,1e-6)); top=ss(1.72,1.75,y); bv=np.where(top[:,None]>0,[0,1.635,.012]+(bv-[0,1.635,.012])*(1+(f-1)*top)[:,None],bv)
bv=np.stack([mv[:,0]*(1-top)+bv[:,0]*top,bv[:,1],mv[:,2]*(1-top)+bv[:,2]*top],1); bn=vnorm(bv,t); lowb=1.628+.0*bv[:,2]-np.clip(bv[:,2],-.05,.1)*.35; kb=(bv[:,1]-lowb); kpb=kb[t].min(1)>0; bv=bv+bn*(.006+.004*ss(.04,.0,kb))[:,None]
add("beanie",bv-B["head"],bn,t[kpb],COLOR_0=np.stack([np.ones(len(bv)),np.clip(kb,0,1),np.zeros(len(bv))],1))
# --- a real face inside the helmet, and a neck warmer that is worn down or pulled up over the nose
fz=np.load("hard/face.npz"); EYE=np.array([0,1.630,-.062]); U0,U1=np.array([.632,.140]),np.array([.998,.828]); FS=np.array([.95,.97,.97])
def fpart(n): return fz[n+"_v"]*FS+EYE,fz[n+"_n"],fz[n+"_u"].copy(),fz[n+"_t"]
fv,fn,fu,ft=fpart("face"); q=np.maximum(np.abs(fv[:,0])-.070,0); fv[:,0]-=np.sign(fv[:,0])*q*.55   # ears lie flat under helmet and hat
add("face",fv-B["head"],fn,ft,TEXCOORD_0=(fu-U0)/(U1-U0))
v,n,u,t=fpart("eyes"); add("eyes",v-B["head"],n,t,TEXCOORD_0=u)
hv_=[];hn_=[];hu_=[];ht_=[];c0=0
for i,k in enumerate(("brow","lash")):
    v,n,u,t=fpart(k); hv_.append(v+[0,0,-.0006]); hn_.append(n); hu_.append(np.stack([(u[:,0]+i)*.5,u[:,1]],1)); ht_.append(t+c0); c0+=len(v)
add("hair",np.concatenate(hv_)-B["head"],np.concatenate(hn_),np.concatenate(ht_),TEXCOORD_0=np.concatenate(hu_))
h_=.002; l_=np.array([-.13,1.39,-.15]); n_=np.array([130,150,160]); gx=[l_[i]+h_*(np.arange(n_[i])+.5) for i in range(3)]; X_,Y_,Z_=np.meshgrid(*gx,indexing="ij"); Q_=np.stack([X_,Y_,Z_],-1).reshape(-1,3)
d,i=cKDTree(fv).query(Q_,workers=6); sg=((Q_-fv[i])*fn[i]).sum(1); fd=np.where(sg<0,-d,d).reshape(n_); inside=(np.abs(X_)<.055)&(Z_>-.03)&(Z_<.09)&(Y_>1.53); fd=np.where(inside,-.01,fd)
ang_=np.arctan2(X_,-(Z_-.030)); nr_=np.sqrt((X_/.064)**2+((Z_-.030)/.070)**2); neckd=(nr_-1)*.066
def cloth(f,name):
    f=nd.gaussian_filter(f,.9); v,t,_,_=marching_cubes(f,0); v=l_+h_*(v+.5); v,t=fs.simplify(v.astype(np.float32),t.astype(np.int32),target_count=9000,agg=3); v=v.astype(float); n=vnorm(v,t); g=np.stack(np.gradient(f),-1); gi=tuple(np.clip(((v-l_)/h_-.5).round().astype(int),0,n_-1).T)
    if (n*g[gi]).sum()<0: t=t[:,::-1]; n=-n
    add(name,v-B["head"],n,t,COLOR_0=np.ones((len(v),3))); print(name,len(v),v.min(0).round(3),v.max(0).round(3))
front_=.5+.5*np.cos(ang_)
rs_=np.random.default_rng(7); soft=nd.gaussian_filter(rs_.standard_normal(n_),(9,4,9)); soft/=soft.std()
slump=.004*np.sin((Y_-.020*np.cos(ang_+.5)-.008*np.sin(2*ang_+1))*2*np.pi/.040)*(.55+.45*np.sin(ang_*1.5+Y_*30))+.0016*soft   # soft uneven folds, tucked into the collar
top_=1.528-.026*front_; tuck_=.020*ss(1.478,1.445,Y_)
buff=np.maximum(neckd-.0105-slump-.004*front_+tuck_,np.maximum(Y_-top_-.002*np.sin(ang_*3+1),1.415-Y_)); buff=nd.gaussian_filter(buff,2.0); cloth(buff,"buff")
bp=M["body"]["POSITION"]; e_=np.sqrt((bp[:,0]/.064)**2+((bp[:,2]-.030)/.070)**2); k_=ss(1.470,1.482,bp[:,1])*ss(1.38,1.28,e_); f_=1+(np.minimum(1,.93/np.maximum(e_,1e-6))-1)*k_; bp[:,0]*=f_; bp[:,2]=.030+(bp[:,2]-.030)*f_; bp[:,1]-=k_*np.maximum(bp[:,1]-1.470,0)   # collar lining stays under the neck warmer
clos=nd.distance_transform_edt(np.minimum(fd,neckd-.004)>.016)*h_; closed=nd.distance_transform_edt(clos<=0)*h_   # cloth bridges from nose to chin instead of sinking in
skin_=np.minimum(np.minimum(fd,neckd-.004)-.0035,.0175-closed-.0005-(.016-.016)); skin_=nd.gaussian_filter(skin_,2.2)
wr=.0011*np.sin((Y_*1.0+.35*np.abs(X_))*2*np.pi/.017+2*np.sin(ang_*2))*ss(1.60,1.55,Y_)+.003*np.sin(Y_*2*np.pi/.022+np.sin(ang_*1.7))*ss(1.53,1.50,Y_)
rim=EYE[1]-.020-.030*np.clip(np.abs(ang_)/1.4,0,1)**2; cloth(np.maximum(skin_-wr,np.maximum(Y_-rim,1.415-Y_)),"mask")
# --- hard parts, stored relative to the bone that carries them
def part(n): z=np.load(f"hard/{n}.npz"); return z["v"].astype(float),z["n"].astype(float),z["uv"],z["t"]
def used(v,n,uv,t): u,i=np.unique(t,return_inverse=True); return v[u],n[u],uv[u],i.reshape(-1,3)
def renorm(v,t,n0): # after bending: keep shading smooth across texture seams
    n=vnorm(v,t); key=np.round(v*2e4).astype(np.int64); _,i=np.unique(key,axis=0,return_inverse=True); i=i.ravel(); s=np.zeros((i.max()+1,3)); np.add.at(s,i,n); s=s[i]; return s/(np.linalg.norm(s,axis=1,keepdims=True)+1e-12)
v,n,uv,t=part("ski-helmet"); add("helmet",v*[.174,.174,.176]+[0,1.632,.012]-B["head"],n,t,TEXCOORD_0=uv)
v,n,uv,t=part("black-ski-goggles")
Hv=M["helmet"]["POSITION"]+B["head"]; Bv=M["beanie"]["POSITION"][np.unique(M["beanie"]["idx"])]+B["head"]
def perch(w,shell,tilt,lift,gap): # goggles pushed up: turned about the ears, then every slice moved out until it rests on the hat
    c,s_=np.cos(tilt),np.sin(tilt); O=np.array([0,1.632,.012]); R_=np.array([[1,0,0],[0,c,-s_],[0,s_,c]]); q=(w-[0,1.612,.012]); q[:,1]+=0; h=(shell-O)@R_   # shell seen in the goggles' own tilted frame
    az=np.arctan2(q[:,0],-q[:,2]); rr=np.hypot(q[:,0],q[:,2]); az2=np.arctan2(h[:,0],-h[:,2]); r2=np.hypot(h[:,0],h[:,2]); nb=72; e=(np.arange(nb)+.5)/nb*2*np.pi-np.pi; ri=np.zeros(nb); ro=np.zeros(nb)
    for k,a0 in enumerate(e):
        near=lambda a,wd: np.abs((a-a0+np.pi)%(2*np.pi)-np.pi)<wd
        m=near(az,.10); ri[k]=np.percentile(rr[m],4); hh=.040 if abs(a0)<.75 else .016; m=near(az2,.12)&(np.abs(h[:,1]-lift)<hh); ro[k]=np.percentile(r2[m],97)
    f=lambda x: nd.gaussian_filter1d(x,1.6,mode="wrap"); fr=ss(1.0,.6,np.abs(e)); flat=lambda x:x
    dr=np.interp(az,np.r_[e[-1]-2*np.pi,e,e[0]+2*np.pi],(lambda d: np.r_[d[-1],d,d[0]])(f(ro-ri)+gap)); out=np.stack([q[:,0]*(1+dr/rr),q[:,1]+lift,q[:,2]*(1+dr/rr)],1); return out@R_.T+O
for nm,sx,sz,up,sc,shell in(("goggles_helmet",.27,.62,.030,.104,Hv),("goggles_beanie",.06,.32,.008,.100,Bv)):
    w=v.copy(); k=ss(-.55,.35,w[:,2]); w[:,0]*=1+sx*k; w[:,2]=np.where(w[:,2]>-.55,-.55+(w[:,2]+.55)*(1+sz*k),w[:,2]); w=w*[sc,.116,sc]+[0,1.607,-.020]; low=nm[8]=="b"; w[:,1]+=up*k+(.004 if low else .014)*(1-k); w[:,2]+=(.001 if low else .011)*(1-k); C1=np.stack([np.ones(len(v)),ss(-.66,-.50,v[:,2]),np.zeros(len(v))],1)
    add(nm,w-B["head"],renorm(w,t,n),t,TEXCOORD_0=uv,COLOR_0=C1); w2=perch(w,shell,*((.50,.024,.001) if nm[8]=="h" else (.42,.030,.001))); add(nm+"_up",w2-B["head"],renorm(w2,t,n),t,TEXCOORD_0=uv,COLOR_0=C1)
v,n,uv,t=part("ski-boots"); w=v*.196+[0,.9535*.196-.100,-.045]; hi=np.maximum(w[:,1]-.01,0); w[:,1]-=hi*.34; w[:,2]-=hi*.30; w[:,2]=np.where(w[:,2]>.04,.04+(w[:,2]-.04)*.8,w[:,2]); add("boot",w,renorm(w,t,n),t,TEXCOORD_0=uv)
v,n,uv,t=part("leather-work-gloves"); kp=(v[t][:,:,2].min(1)>.175); 
v,n,uv,t=used(v,n,uv,t[kp]); print("glove half",v.min(0),v.max(0)); zc=.62
y0=.02; K=1.75; Rr=1/K; s=np.maximum(v[:,1]-y0,0); th=s*K; r=v[:,2]-zc; w=v.copy(); far=v[:,1]>y0; w[far,1]=y0+((Rr+r)*np.sin(th))[far]; w[far,2]=(zc-Rr+(Rr+r)*np.cos(th))[far]
gp=np.array([0,y0+.26,zc-.44]); sc=.118; G={}
for S,sx in(("R",1),("L",-1)):
    ax=B["hand"+S]-B["fore"+S]; ax/=np.linalg.norm(ax); inn=np.array([-sx,0,0.]); inn-=ax*(inn@ax); inn/=np.linalg.norm(inn); gy,gz=ax,-inn; gx=np.cross(gy,gz); Q=np.stack([gx,gy,gz],1)
    f=lambda a:(a-[0,-.95,zc])*sc@Q.T-ax*.028; add("glove"+S,f(w),renorm(w,t,n)@Q.T,t,TEXCOORD_0=uv); G[S]=dict(grip=f(gp).tolist(),axis=(gx*np.sign(gx[2])).tolist())
v,n,uv,t=part("laptop-backpack"); v=v*[-1,1,-1]; n=n*[-1,1,-1]; kp=v[t][:,:,2].min(1)>-.12; v,n,uv,t=used(v,n,uv,t[kp]); w=v*[.235,.245,.150]+[0,1.135,.160]; yy=w[:,1]; a_=ss(.90,1.10,yy); b_=ss(1.02,1.30,yy); pw=np.stack([(1-a_),a_*(1-b_),a_*b_,0*yy],1); add("pack",w,n,t,TEXCOORD_0=uv,JOINTS_0=np.tile([0,1,2,0],(len(w),1)),WEIGHTS_0=pw)
# --- write
blob=bytearray(); views=[];accs=[];ms=[];ns=[]
def put(a,typ,ct,target,mm=False):
    while len(blob)%4: blob.append(0)
    views.append(dict(buffer=0,byteOffset=len(blob),byteLength=a.nbytes,target=target)); blob.extend(a.tobytes()); d=dict(bufferView=len(views)-1,componentType=ct,count=a.shape[0],type=typ)
    if mm: d.update(min=a.min(0).tolist(),max=a.max(0).tolist())
    accs.append(d); return len(accs)-1
for nme,m in M.items():
    u,i=np.unique(m["idx"],return_inverse=True); at={}
    for k,a in m.items():
        if k=="idx": continue
        a=np.asarray(a)[u]; at[k]=put(np.ascontiguousarray(a.astype("u1" if k[0]=="J" else "f4")),"VEC%d"%a.shape[1],5121 if k[0]=="J" else 5126,34962,k=="POSITION")
    ms.append(dict(name=nme,primitives=[dict(attributes=at,indices=put(i.ravel().astype("u4"),"SCALAR",5125,34963))])); ns.append(dict(name=nme,mesh=len(ms)-1))
while len(blob)%4: blob.append(0)
js=json.dumps(dict(asset=dict(version="2.0"),scene=0,scenes=[dict(nodes=list(range(len(ns))))],nodes=ns,meshes=ms,accessors=accs,bufferViews=views,buffers=[dict(byteLength=len(blob))])).encode(); js+=b" "*(-len(js)%4)
os.makedirs(OUT+"/public/assets/rider",exist_ok=True)
open(OUT+"/public/assets/rider.glb","wb").write(struct.pack("<III",0x46546C67,2,28+len(js)+len(blob))+struct.pack("<II",len(js),0x4E4F534A)+js+struct.pack("<II",len(blob),0x004E4942)+blob)
par=dict(pelvis=None,spine="pelvis",chest="spine",head="chest")
for S in "RL": par.update({"arm"+S:"chest","fore"+S:"arm"+S,"hand"+S:"fore"+S,"thigh"+S:"pelvis","shin"+S:"thigh"+S,"foot"+S:"shin"+S,"armH"+S:"chest","foreH"+S:"arm"+S,"thighH"+S:"pelvis","shinH"+S:"thigh"+S})
json.dump(dict(bones=[dict(name=x,parent=par[x],at=np.round(B[x.replace("H","")],4).tolist()) for x in names],grip=G),open(OUT+"/src/skier/rig.json","w"),indent=1)
for a,b,sz in(("leather-work-gloves","glove",1024),("ski-boots","boot",1024),("black-ski-goggles","goggles",1024),("ski-helmet","helmet",1024),("laptop-backpack","pack",2048)):
    for r in("col","nrm","orm"): Image.open(f"hard/{a}_{r}.png").convert("RGB").resize((sz,sz),3).save(f"{OUT}/public/assets/rider/{b}_{r}.webp",quality=88)
# skin: photo texture cropped to the head, with stubble, pores and cold cheeks painted where they belong on the face
MH=os.environ["MH"]; im=Image.open(MH+"/skin/young_lightskinned_male_diffuse2.png").convert("RGB"); W=im.size[0]; TW,TH=1200,2256; im=im.crop([int(x*W) for x in(U0[0],1-U1[1],U1[0],1-U0[1])]).resize((TW,TH),3); a=np.asarray(im).astype(float)/255
from scipy.interpolate import LinearNDInterpolator
uvp=(fz["face_u"]-U0)/(U1-U0); gy,gx=np.mgrid[0:TH:4,0:TW:4]; pos=LinearNDInterpolator(uvp,fz["face_v"],fill_value=9)(np.stack([(gx+.5)/TW,1-(gy+.5)/TH],-1)); pos=np.stack([np.asarray(Image.fromarray(pos[...,i].astype("f4")).resize((TW,TH),2)) for i in range(3)],-1)
px,py,pz=pos[...,0],pos[...,1],pos[...,2]; rng=np.random.default_rng(4); lips=ss(.13,.22,nd.gaussian_filter(a[...,0]-a[...,1],3)); r1=nd.gaussian_filter(rng.standard_normal((TH,TW)),.7); r1/=r1.std(); r2=nd.gaussian_filter(rng.standard_normal((TH,TW)),40); r2/=r2.std()
line=-.052+.050*ss(.030,.066,np.abs(px)); beard=ss(0,-.012,py-line)*ss(.085,.06,pz)*(1-lips)*(np.abs(px)<.2); beard=nd.gaussian_filter(beard,5)*(.85+.15*r2)
a*=1-beard[...,None]*np.array([.17,.16,.12]); a*=1-(beard*np.clip(r1,0,2)*.12)[...,None]
fl=np.exp(-(((np.abs(px)-.036)/.018)**2+((py+.036)/.016)**2))+.9*np.exp(-((px/.013)**2+((py+.040)/.014)**2))*(pz<0); a*=1-np.clip(fl,0,1)[...,None]*np.array([.0,.075,.055])
nb=ss(.075,.11,pz)*ss(.02,-.03,py)*(pz<1); g_=a.mean(-1,keepdims=True); a=a*(1-nb[...,None]*.45)+(g_*np.array([1.16,.98,.86]))*nb[...,None]*.45
a*=1+.020*r1[...,None]*(1-beard[...,None]); Image.fromarray((np.clip(a,0,1)*255).astype("u1")).save(OUT+"/public/assets/rider/face_col.webp",quality=90)
at=Image.new("RGBA",(1024,512)); [at.paste(Image.open(MH+"/skin/"+f).convert("RGBA"),(512*i,0)) for i,f in enumerate(("eyebrow001.png","eyelashes01.png"))]; at.save(OUT+"/public/assets/rider/hair.webp",quality=90,exact=True); Image.open(MH+"/brown_eye.png").convert("RGB").resize((512,512),3).save(OUT+"/public/assets/rider/eye_col.webp",quality=90)
print("MB",len(blob)/1e6, os.popen(f"du -sh {OUT}/public/assets/rider").read())
