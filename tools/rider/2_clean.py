# weld the scan, scale it to 1.8 m, turn it to face -z, and sample its colours
import numpy as np
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components as cc
z=np.load("raw.npz"); V,F=z["V"],z["F"]
s=1.80/(V[:,2].max()-V[:,2].min()); V=(V-[(V[:,0].max()+V[:,0].min())/2,(V[:,1].max()+V[:,1].min())/2,V[:,2].min()])*s
# game axes: y up, facing -z. Blender front (-y) => -z
P=np.stack([V[:,0],V[:,2],V[:,1]],1); P[:,2]*=1
q,inv=np.unique(np.round(P/1e-5).astype(np.int64),axis=0,return_inverse=True); inv=inv.ravel(); W=np.zeros((len(q),3)); W[inv]=P; G=inv[F]
np.savez("weld.npz",W=W,G=G,U=z["U"]); print("welded",len(q),"scale",s,"bbox",W.min(0).round(3),W.max(0).round(3))

import numpy as np
from PIL import Image
z=np.load("weld.npz"); W=z["W"].copy(); W[:,0]*=-1; G=z["G"]; U=z["U"]; T=np.asarray(Image.open("raw.png").convert("RGB"))/255.
n=np.cross(W[G[:,1]]-W[G[:,0]],W[G[:,2]]-W[G[:,0]]); vol=(W[G[:,0]]*n).sum()/6; print("volume",vol)
if vol<0: G=G[:,::-1]; U=U[:,::-1]; n=-n
n/=np.linalg.norm(n,axis=1,keepdims=True)+1e-12
uv=U.mean(1); h=T.shape[0]; col=T[np.clip(((1-uv[:,1])*h).astype(int),0,h-1),np.clip((uv[:,0]*h).astype(int),0,h-1)]
np.savez("clean.npz",W=W,G=G,U=U,col=col)
