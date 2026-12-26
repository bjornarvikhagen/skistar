import numpy as np, json, struct, time, sys
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix, diags
from skimage.measure import marching_cubes
import fast_simplification as fs
t0=time.time(); log=lambda *a: print(f"{time.time()-t0:5.1f}s",*a,flush=True)
ss=lambda a,b,x: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
z=np.load("clean.npz"); W,G,col=z["W"],z["G"],z["col"]; q=np.load("solid.npz"); sd,lab,lo,H=q["sd"],q["lab"],q["lo"],float(q["H"])
N=sd.shape; gx=lo[0]+H*(np.arange(N[0])+.5); gy=(lo[1]+H*(np.arange(N[1])+.5))[None,:,None]; gz=lo[2]+H*(np.arange(N[2])+.5)
X=gx[:,None,None]; Y=gy; Z=gz[None,None,:]
L=np.kron(lab,np.ones((2,2,2),np.uint8)); solid=np.kron(np.ones(1),1); L=np.pad(L,[(0,N[i]-L.shape[i]) for i in range(3)],mode="edge")
inside=sd<0; near=nd.distance_transform_edt(~inside,return_distances=False,return_indices=True); L=L[tuple(near)]
def phi(k): # signed metres, positive inside the part
    m=L==k; return nd.gaussian_filter((nd.distance_transform_edt(m)-nd.distance_transform_edt(~m))*H,2.0)
pR,pL,pH=phi(1),phi(2),phi(3); log("labels")
B=dict(pelvis=(0,.95,.02),spine=(0,1.06,.03),chest=(0,1.21,.035),head=(0,1.49,.03),
 armR=(.150,1.385,.018),foreR=(.182,1.13,-.062),handR=(.200,.925,-.142),armL=(-.150,1.395,.045),foreL=(-.194,1.13,.018),handL=(-.198,.925,-.042),
 thighR=(.092,.90,.025),shinR=(.135,.50,.05),footR=(.150,.10,.085),thighL=(-.092,.90,.025),shinL=(-.125,.50,.05),footL=(-.145,.10,.085))
B={k:np.array(v) for k,v in B.items()}
# Torso and arms become separate overlapping solids, each with a full body under the cloth, so nothing caves in when the arms lift.
over=ss(1.265,1.315,Y); smin=lambda a,b,k: (lambda h: b+(a-b)*h-k*h*(1-h))(np.clip(.5+.5*(b-a)/k,0,1))
hw,dp=.148,.106; r_=((np.abs(X)/hw)**2.5+(np.abs(Z-.022)/dp)**2.5)**(1/2.5); ribs=np.maximum((r_-1)*dp,np.abs(Y-1.135)-.215)
fT=sd.copy()
ball=lambda c,r: np.sqrt((X-c[0])**2+(Y-c[1])**2+(Z-c[2])**2)-r
JR,JL=(.134,1.372,.016),(-.134,1.380,.045)
for p,c in ((pR,JR),(pL,JL)): fT=np.maximum(fT,smin(p+.0015,np.maximum(ball(c,.070),p-.045),.018))   # the torso ends in a rounded shoulder, not a stub
bits=(fT<0)&~nd.binary_opening(fT<0,np.linalg.norm(np.indices((9,9,9))-4,axis=0)<=4)&(np.maximum(pR,pL)>-.035)&(Y<1.27); fT=np.where(bits,.002,fT)
zone=nd.gaussian_filter(((np.maximum(pR,pL)>-.012)&(Y<1.27)&(np.abs(fT)<.02)).astype(np.float32),2); fT=fT*(1-zone)+nd.gaussian_filter(fT,2.2)*zone
fT=smin(fT,ribs,.022); fT=np.maximum(fT,pH+.001); fT=np.maximum(fT,.292-Y).astype(np.float32)
def chain(pts):
    d=np.full(N,9.,np.float32)
    for (a,ra),(b,rb) in zip(pts[:-1],pts[1:]):
        a,b=np.array(a),np.array(b); e=b-a; t=np.clip(((X-a[0])*e[0]+(Y-a[1])*e[1]+(Z-a[2])*e[2])/(e@e),0,1); d=np.minimum(d,np.sqrt((X-a[0]-t*e[0])**2+(Y-a[1]-t*e[1])**2+(Z-a[2]-t*e[2])**2)-(ra+(rb-ra)*t))
    return d
flesh=dict(R=[((.134,1.378,.018),.066),((.140,1.27,-.012),.060),((.170,1.13,-.062),.053),((.196,.93,-.138),.044)],L=[((-.134,1.385,.045),.066),((-.140,1.27,.036),.060),((-.180,1.13,.018),.053),((-.194,.93,-.040),.044)])
fA={}
for s_,p in(("R",pR),("L",pL)):
    J_=JR if s_=="R" else JL; a=np.maximum(sd,-p-.004*over); a=np.maximum(a,smin(ball(J_,.074),(Y-(J_[1]-.085)),.02))   # round top, so it turns inside the shoulder
    a=smin(a,np.maximum(chain(flesh[s_]),sd+.0015),.016)
    d=B["hand"+s_]-B["fore"+s_]; d/=np.linalg.norm(d); w=B["hand"+s_]+d*.012; fA[s_]=np.maximum(a,(X-w[0])*d[0]+(Y-w[1])*d[1]+(Z-w[2])*d[2]).astype(np.float32)
log("carved")
def surf(f,tris):
    v,t,_,_=marching_cubes(np.pad(f,1,constant_values=.02),0); v=lo+H*(v-1+.5)
    n=np.cross(v[t[:,1]]-v[t[:,0]],v[t[:,2]]-v[t[:,0]]); 
    if (v[t[:,0]]*n).sum()<0: t=t[:,::-1]
    # keep the big pieces only
    from scipy.sparse.csgraph import connected_components as cc
    _,l=cc(coo_matrix((np.ones(len(t)*2),(np.r_[t[:,0],t[:,1]],np.r_[t[:,1],t[:,2]])),shape=(len(v),)*2),directed=False); c=np.bincount(l); keep=c[l]>2000; m=np.cumsum(keep)-1; t=m[t[keep[t[:,0]]]]; v=v[keep]
    a,b=fs.simplify(v.astype(np.float32),t.astype(np.int32),target_count=tris,agg=3); return v,t,a.astype(float),b
def vnorm(v,t):
    n=np.cross(v[t[:,1]]-v[t[:,0]],v[t[:,2]]-v[t[:,0]]); o=np.zeros_like(v); [np.add.at(o,t[:,k],n) for k in range(3)]; return o/(np.linalg.norm(o,axis=1,keepdims=True)+1e-12)
smp=lambda F,v,o=1: nd.map_coordinates(F,((v-lo)/H-.5).T,order=o,mode="nearest")
meshes=[(fT,surf(fT,78000)),(fA["R"],surf(fA["R"],14000)),(fA["L"],surf(fA["L"],14000))]
hv=np.concatenate([m[1][0] for m in meshes]); v=np.concatenate([m[1][2] for m in meshes]); hpart=np.concatenate([np.full(len(m[1][0]),k) for k,m in enumerate(meshes)]); part=np.concatenate([np.full(len(m[1][2]),k) for k,m in enumerate(meshes)])
oh=np.cumsum([0]+[len(m[1][0]) for m in meshes]); ol=np.cumsum([0]+[len(m[1][2]) for m in meshes]); ht=np.concatenate([m[1][1]+oh[k] for k,m in enumerate(meshes)]); t=np.concatenate([m[1][3]+ol[k] for k,m in enumerate(meshes)])
def near_hi(q): # nearest vertex on the detailed mesh of the same part
    i=np.zeros(len(q),int)
    for k in range(3): i[part==k]=oh[k]+cKDTree(hv[hpart==k]).query(q[part==k],workers=6)[1]
    return i
log("body",len(ht),"->",len(t))
# colour of the scan at each vertex, for fabric detail and to find the hem
cen=W[G].mean(1); tree=cKDTree(cen); d,i=tree.query(v,workers=6); c=col[i]; sat=c.max(1)-c.min(1); lum=c@[.3,.59,.11]
aR,aL=smp(pR,v),smp(pL,v)
hc=col[tree.query(hv,workers=6)[1]]; hs=(hc.max(1)-hc.min(1)>.22)&(hpart==0)&(smp(pR,hv)<-.004)&(smp(pL,hv)<-.004); th=np.arctan2(hv[:,0],-hv[:,2]+.02)
bins=np.linspace(-np.pi,np.pi,49); hem=np.array([np.percentile(hv[hs&(th>=a)&(th<b)&(hv[:,1]>.8),1],1.2) if (hs&(th>=a)&(th<b)).sum()>40 else np.nan for a,b in zip(bins[:-1],bins[1:])]); print("hem",np.round(hem,3))
k=~np.isnan(hem); hem=np.interp(np.arange(48),np.where(k)[0],hem[k]); hem=nd.gaussian_filter1d(nd.median_filter(hem,5,mode="wrap"),1.2,mode="wrap")
bc=(bins[:-1]+bins[1:])/2; hemd=v[:,1]-np.interp(np.arctan2(v[:,0],-v[:,2]+.02),bc,hem,period=2*np.pi); hemd=np.where(part>0,.2,hemd)
# baggy legs: scale each leg about its own axis, more towards the hem, and let the cloth fall over the boot
ys=np.arange(.30,.80,.02); axis={}
for s in(1,-1):
    P=[]
    for y in ys: m=(hpart==0)&(abs(hv[:,1]-y)<.01)&(hv[:,0]*s>-.012); a=hv[m]; P.append([(a[:,0].min()+a[:,0].max())/2,(a[:,2].min()+a[:,2].max())/2])
    axis[s]=nd.gaussian_filter1d(np.array(P),2,axis=0)
def warp(v,par):
    v=v.copy(); leg=(par==0)&(v[:,1]<.93); s=np.where(v[:,0]>0,1,-1); y=v[:,1]
    for k in(1,-1):
        m=leg&(s==k); yy=y[m]; cx,cz=np.interp(yy,ys,axis[k][:,0]),np.interp(yy,ys,axis[k][:,1]); w=1-ss(.60,.875,yy); g=1+.36*w+.10*(1-ss(.30,.48,yy))
        x,zz=v[m,0],v[m,2]; v[m,0]=cx+(x-cx)*g+k*w*.030; v[m,2]=cz+(zz-cz)*(1+(g-1)*.92)
        lowy=np.where(yy<.60,.60-(.60-yy)*(.60-.070)/(.60-.292),yy); 
        b=np.clip((.60-yy)/.308,0,1); v[m,1]=lowy; v[m,2]+=b*b*.012
    return v
rv,rh=v.copy(),hv.copy(); v=warp(v,part); hv2=warp(hv,hpart); hn=vnorm(hv2,ht); ni=near_hi(rv); n=hn[ni]
# drop the caps: leg bottoms and wrists are open
fc=rv[t].mean(1); fn=np.cross(rv[t[:,1]]-rv[t[:,0]],rv[t[:,2]]-rv[t[:,0]]); fn/=np.linalg.norm(fn,axis=1,keepdims=True)+1e-12
drop=(fc[:,1]<.2965)&(fn[:,1]<-.75)
for s in "RL":
    d=B["hand"+s]-B["fore"+s]; d/=np.linalg.norm(d); drop|=(abs((fc-B["hand"+s])@d-.012)<.004)&(fn@d>.8)&(np.linalg.norm(fc-B["hand"+s],axis=1)<.09)
t=t[~drop]; log("hem open",drop.sum())
# ambient occlusion from the solid
ao=np.ones(len(v)); acc=np.zeros(len(v))
nr=vnorm(rh,ht)[ni]
for r in(.008,.018,.036,.07):
    for k,m in enumerate(meshes): q=part==k; acc[q]+=np.clip(smp(m[0],rv[q]+nr[q]*r)/r,0,1)
ao=np.clip(.18+.82*(acc/4)/.92,0,1)
side_=(part==0)&(np.maximum(aR,aL)>-.03)&(rv[:,1]<1.34)&(rv[:,1]>.93); ao=np.where(side_,np.maximum(ao,.86),ao); np.save("torso.npy",fT)
# weights
names=["pelvis","spine","chest","head"]+[a+s for s in"RL" for a in("arm","fore","hand","thigh","shin","foot","armH","foreH","thighH","shinH")]; I={n:i for i,n in enumerate(names)}
w=np.zeros((len(v),len(names))); y=rv[:,1]
ws=ss(.97,1.12,y); wc=ss(1.10,1.29,y); torso=np.stack([1-ws,ws-wc*ws,wc*ws],1)
def joint(u): return np.stack([np.clip(1-2*u,0,1),1-abs(2*u-1),np.clip(2*u-1,0,1)],1)
leg=1-ss(.70,1.0,y); leg[part>0]=0; J=joint(leg); right=np.where(y<.80,(v[:,0]>0)*1.,ss(-.05,.05,v[:,0])); right=np.where((y>=.78)&(y<.86),ss(-1,1,v[:,0]/np.interp(y,[.78,.86],[.004,.05]))*1.,right)
kn=joint(1-ss(.40,.61,v[:,1])); 
for s,rr in(("R",right),("L",1-right)): 
    w[:,I["thighH"+s]]+=J[:,1]*rr
    for k,a in enumerate(("thigh","shinH","shin")): w[:,I[a+s]]+=J[:,2]*rr*kn[:,k]
rest=J[:,0]; w[:,:3]+=torso*rest[:,None]
for s,a in(("R",aR),("L",aL)):
    k_=1 if s=="R" else 2; u=ss(-.050,.050,a); below=1-ss(1.28,1.355,y); deep=ss(.003,.012,-smp(sd,rv)); isarm=part==k_; u=np.where(isarm,np.maximum(np.maximum(u,below),deep),np.where(part==0,u*(1-below)*(1-deep),0)); u=u*(leg<1)
    E,WR,SH=B["fore"+s],B["hand"+s],B["arm"+s]; d1=(E-SH)/np.linalg.norm(E-SH); d2=(WR-E)/np.linalg.norm(WR-E); bis=(d1+d2)/np.linalg.norm(d1+d2); el=joint(ss(-.065,.065,(rv-E)@bis)); Jn=joint(u)
    w*=(1-u>=0)[:,None]; keep=Jn[:,0]; w*=keep[:,None]; w[:,I["armH"+s]]+=Jn[:,1]
    for k,x in enumerate(("arm","foreH","fore")): w[:,I[x+s]]+=Jn[:,2]*el[:,k]
e=np.concatenate([t[:,[0,1]],t[:,[1,2]],t[:,[2,0]]]); A=coo_matrix((np.ones(len(e)*2),(np.r_[e[:,0],e[:,1]],np.r_[e[:,1],e[:,0]])),shape=(len(v),)*2).tocsr(); A.data[:]=1; A=diags(1/np.maximum(np.asarray(A.sum(1)).ravel(),1))@A
for _ in range(6): w=.4*w+.6*(A@w)
o=np.argsort(-w,1)[:,:4]; wt=np.take_along_axis(w,o,1); wt/=wt.sum(1,keepdims=True)
# piping on the legs: signed distance to a curve that swings round the thigh
s=np.where(v[:,0]>0,1,-1); cx=np.where(s>0,np.interp(rv[:,1],ys,axis[1][:,0]),np.interp(rv[:,1],ys,axis[-1][:,0]))+s*.03; cz=np.where(s>0,np.interp(rv[:,1],ys,axis[1][:,1]),np.interp(rv[:,1],ys,axis[-1][:,1]))
ang=np.arctan2(s*(v[:,0]-cx),-(v[:,2]-cz)); rad=np.hypot(v[:,0]-cx,v[:,2]-cz); yy=v[:,1]; goal=np.interp(yy,[.07,.25,.45,.62,.78,.9],[1.05,.80,.62,.80,1.25,1.5]); pipe=np.clip((ang-goal)*rad,-.2,.2)
armt=np.zeros(len(v))
for s,k in(("R",1),("L",2)):
    m=part==k; E,WR,SH=B["fore"+s],B["hand"+s],B["arm"+s]; a=np.clip((rv-SH)@(E-SH)/((E-SH)@(E-SH)),0,1); b=np.clip((rv-E)@(WR-E)/((WR-E)@(WR-E)),0,1.2); armt[m]=((a+b)*(1 if k==1 else -1))[m]
lumn=np.where(sat<.15,lum,np.nan); pm=(hemd<-.01); med=np.nanmedian(lum[pm]); fab=np.where(pm,np.clip(lum/med,.4,1.8),1.)
# head: scan face and hat, turned to look straight ahead
fh=np.maximum(sd,-pH+.001)
hv3,ht3,a,b=surf(fh.astype(np.float32),30000); hcol=col[tree.query(a,workers=6)[1]]; yel=(hcol[:,0]>.45)&(hcol[:,2]<.62*hcol[:,0])&(a[:,1]>1.54)&(a[:,1]<1.65); C0=np.array([-.036,1.60,-.005]); g=a[yel].mean(0) if yel.any() else C0+[0,0,-1]; yaw=np.arctan2(g[0]-C0[0],-(g[2]-C0[2])); print("head yaw deg",np.degrees(yaw),"goggle centre",g,yel.sum(),"head bbox",a.min(0),a.max(0))
# a slightly broader build than the person who was scanned
def bulk(q):
    q=np.array(q,float); k=ss(.86,1.0,q[...,1])*(1-ss(1.42,1.52,q[...,1])); q[...,0]*=1+.10*k; q[...,2]=.022+(q[...,2]-.022)*(1+.07*k); return q
v=bulk(v); k=ss(.86,1.0,v[:,1])*(1-ss(1.42,1.52,v[:,1])); n=n/np.stack([1+.10*k,np.ones(len(v)),1+.07*k],1); n/=np.linalg.norm(n,axis=1,keepdims=True)
for x in list(B):
    if x[:3] in("arm","for","han"): B[x]=bulk(B[x])
np.savez("parts.npz",part=part,v=v,n=n,t=t,ao=ao,hemd=hemd,armt=armt,pipe=pipe,fab=fab,o=o,wt=wt,rv=rv,hv=a,ht=b,hcol=hcol,hyaw=yaw,**{"B_"+k:x for k,x in B.items()},names=np.array(names)); log("saved",len(v))
