# scan surface -> solid voxels -> cut arms, head, hands and boots away at the narrowest seams
import numpy as np, time
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import maximum_flow, breadth_first_order
t0=time.time(); log=lambda *a: print(f"{time.time()-t0:5.1f}s",*a,flush=True)
z=np.load("clean.npz"); W,G,U,col=z["W"],z["G"],z["U"],z["col"]
H=.0035; lo=np.array([-.30,.0,-.24]); N=np.array([172,518,132])
ax=[lo[i]+H*(np.arange(N[i])+.5) for i in range(3)]
# parity along z
A=W[G]; T2=A[:,:,:2]; mn=np.ceil((T2.min(1)-lo[:2])/H-.5).astype(int); mx=np.floor((T2.max(1)-lo[:2])/H-.5).astype(int)
hits=[[],[],[]]
for i in range(0,(mx-mn)[:,0].max()+1):
    for j in range(0,(mx-mn)[:,1].max()+1):
        k=(mn[:,0]+i<=mx[:,0])&(mn[:,1]+j<=mx[:,1]); 
        if not k.any(): continue
        ix,iy=mn[k,0]+i,mn[k,1]+j; px,py=ax[0][ix]+1.3e-7,ax[1][iy]+1.7e-7; a,b,c=A[k,0],A[k,1],A[k,2]
        d=(b[:,1]-c[:,1])*(a[:,0]-c[:,0])+(c[:,0]-b[:,0])*(a[:,1]-c[:,1]); d=np.where(abs(d)<1e-14,np.nan,d)
        u=((b[:,1]-c[:,1])*(px-c[:,0])+(c[:,0]-b[:,0])*(py-c[:,1]))/d; v=((c[:,1]-a[:,1])*(px-c[:,0])+(a[:,0]-c[:,0])*(py-c[:,1]))/d
        ok=(u>=0)&(v>=0)&(u+v<=1); zz=u*a[:,2]+v*b[:,2]+(1-u-v)*c[:,2]; hits[0].append(ix[ok]);hits[1].append(iy[ok]);hits[2].append(zz[ok])
ix,iy,zz=map(np.concatenate,hits); iz=np.clip(np.ceil((zz-lo[2])/H-.5).astype(int),0,N[2]-1)
fl=np.zeros(N,np.int32); np.add.at(fl,(ix,iy,iz),1); ins=(np.cumsum(fl,2)%2).astype(bool); ins=nd.binary_opening(nd.median_filter(ins,3))
log("inside litres",ins.sum()*H**3*1000)
rs=np.random.RandomState(1); area=np.linalg.norm(np.cross(A[:,1]-A[:,0],A[:,2]-A[:,0]),axis=1); f=rs.choice(len(G),1400000,p=area/area.sum()); b=rs.dirichlet([1,1,1],len(f)); sp=(A[f]*b[:,:,None]).sum(1)
sd=nd.distance_transform_edt(~ins)-nd.distance_transform_edt(ins); sd=(sd-np.sign(sd)*.5)*H
band=np.argwhere(abs(sd)<4*H); P=lo+H*(band+.5); d,_=cKDTree(sp).query(P,workers=6); sd[tuple(band.T)]=np.where(ins[tuple(band.T)],-d,d); log("sdf")
# coarse solid for the cuts
q=2; n=N//q; C=ins[:n[0]*q,:n[1]*q,:n[2]*q].reshape(n[0],q,n[1],q,n[2],q).mean((1,3,5))>.5; h=H*q
cx=[lo[i]+h*(np.arange(n[i])+.5) for i in range(3)]; X,Y,Z=np.meshgrid(*cx,indexing="ij")
def tube(pts,r):
    m=np.zeros(C.shape,bool); Q=np.stack([X,Y,Z],-1)
    for a,b in zip(pts[:-1],pts[1:]):
        a,b=np.array(a),np.array(b); t=np.clip(((Q-a)@(b-a))/((b-a)@(b-a)),0,1); m|=np.linalg.norm(Q-a-t[...,None]*(b-a),axis=-1)<r
    return m
def cut(src,snk,dom):
    dom=dom&C; idx=-np.ones(C.shape,int); idx[dom]=np.arange(dom.sum()); m=dom.sum(); r,c=[],[]
    for k in range(3):
        a=idx.take(range(C.shape[k]-1),k).ravel(); b=idx.take(range(1,C.shape[k]),k).ravel(); o=(a>=0)&(b>=0); r+=[a[o],b[o]]; c+=[b[o],a[o]]
    r,c=map(np.concatenate,(r,c)); s1=idx[src&dom]; s2=idx[snk&dom]; big=1000
    gr=coo_matrix((np.r_[np.ones(len(r),int),np.full(len(s1),big),np.full(len(s2),big)],(np.r_[r,np.full(len(s1),m),s2],np.r_[c,s1,np.full(len(s2),m+1)])),shape=(m+2,m+2)).tocsr().astype(np.int32)
    fr=maximum_flow(gr,m,m+1); res=gr-fr.flow; res.data=np.where(res.data>0,1,0); res.eliminate_zeros(); nodes=breadth_first_order(res,m,return_predecessors=False); L=np.zeros(m+2,bool); L[nodes]=1
    out=np.zeros(C.shape,bool); out[dom]=L[:m]; log("cut area cm2",round(fr.flow_value*h*h*1e4)," part litres",round(out.sum()*h**3*1000,2)); return out
torso=tube([(0,1.0,.02),(0,1.36,.04)],.075)|tube([(0,1.4,.05),(-.0,1.44,.06)],.06)
R=[(.165,1.37,.012),(.178,1.28,-.02),(.18,1.2,-.035),(.18,1.1,-.08),(.2,1.0,-.12),(.2,.95,-.135)]; Lf=[(-.172,1.37,.035),(-.198,1.13,.035),(-.2,.95,-.04)]
up=(Y>.7)
aR=cut(tube(R,.022),torso,up&(X>-.02)); aL=cut(tube(Lf,.022),torso,up&(X<.02))
hd=cut(tube([(-.035,1.6,-.02),(-.03,1.68,0)],.05),torso|tube([(0,1.45,.13),(0,1.5,.12)],.02),(Y>1.3)&~aR&~aL)
lab=np.zeros(C.shape,np.uint8); lab[aR]=1; lab[aL]=2; lab[hd]=3
np.savez_compressed("solid.npz",sd=sd.astype(np.float32),lab=lab,lo=lo,H=H,q=q)
from PIL import Image
pal=np.array([[235,235,235],[230,120,60],[60,140,230],[90,190,110],[120,120,120]],np.uint8)
def sl(a,i): L=np.take(lab,i,a); c=np.take(C,i,a); v=np.where(c,np.where(L==0,4,L),0); im=pal[v]; im=im.transpose(1,0,2)[::-1] if a==2 else im; return Image.fromarray(im).resize((im.shape[1]*3,im.shape[0]*3),0)
o=Image.new("RGB",(1500,800),"white"); x=0
for zz in (-.02,.03,.07): im=sl(2,int((zz-lo[2])/h)); o.paste(im,(x,0)); x+=im.width+5
y=0
for yy in (1.0,1.1,1.2,1.28,1.34,1.4,1.5,1.56): im=sl(1,int(yy/h)); im=im.rotate(90,expand=1); o.paste(im,(x+(y//4)*270,(y%4)*200)); y+=1
o.save("cuts.png"); log("done")
