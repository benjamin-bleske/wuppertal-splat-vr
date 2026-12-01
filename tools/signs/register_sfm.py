#!/usr/bin/env python3
"""Registriert die SfM-Rekonstruktion (sparse/0) auf den editierten Splat -> sfm2splat.json.

1. Grobe 2D-Aehnlichkeit SfM -> ENU aus den GPS-Daten (EXIF) der Fotos.
2. Rasterkorrelation der Wandpunkte (Drehung, Massstab, Verschiebung).
3. Getrimmtes ICP (Aehnlichkeit) der SfM-Punkte auf die Gaussian-Mittelpunkte.
Aufruf: python3 tools/signs/register_sfm.py
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from scipy.signal import fftconvolve
from scipy.spatial import cKDTree

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import colmap_read as colmap

WEB = HERE.parent.parent
gj = json.loads((WEB / 'docs/data/georef.json').read_text())
M = np.array(gj['matrix_4x4_row_major']).reshape(4, 4)
Mi = np.linalg.inv(M)
origin = gj['splat_origin']

# Splat: deckende, kleine Gaussians
raw = (WEB.parent / 'splat.ply').read_bytes()
G = np.frombuffer(raw, np.float32, offset=raw.index(b'end_header\n') + 11).reshape(-1, 59)
S = G[(1 / (1 + np.exp(-G[:, 10])) > 0.5) & (np.exp(G[:, 7:10]).max(1) < 0.3), :3].astype(float)

# 1. GPS
images = colmap.images()
X, Y = [], []
for i in images[::6]:
    gps = (Image.open(colmap.DATASET / 'images' / i['name'])._getexif() or {}).get(34853)
    if not gps:
        continue
    lat = sum(float(v) / 60 ** k for k, v in enumerate(gps[2]))
    lon = sum(float(v) / 60 ** k for k, v in enumerate(gps[4]))
    X.append(-i['R'].T @ i['t'])
    Y.append(((lon - origin['lon']) * math.cos(math.radians(origin['lat'])) * 111320, (lat - origin['lat']) * 111250))
X, Y = np.array(X), np.array(Y)
Z = X[:, 0] + 1j * X[:, 1]
Q = Y[:, 0] + 1j * Y[:, 1]
mask = np.ones(len(Z), bool)
for it in range(5):
    A = np.c_[Z[mask], np.ones(mask.sum())]
    a, b = np.linalg.lstsq(A, Q[mask], rcond=None)[0]
    res = abs(a * Z + b - Q)
    mask = res < max(3, np.percentile(res, 70))
P = colmap.points(1)
H = (P[:, 0] + 1j * P[:, 1]) * a + b
q = np.c_[H.real + M[0, 3], H.imag + M[1, 3], P[:, 2] * abs(a)] @ Mi[:3, :3].T + Mi[:3, 3]
sel=np.hypot(q[:,0]+4,q[:,2]-5)<45; q=q[sel]; P=P[sel]
def ground(y):
    h,e=np.histogram(y,bins=np.arange(-80,80,0.2)); i=np.argmax(h); return e[i]+0.1
c=np.hypot(q[:,0]+4,q[:,2]-5)<12; q[:,1]+=0.42-ground(q[c,1])
print(len(q), ground(S[np.hypot(S[:,0]+4,S[:,2]-5)<8,1]))
res=0.25; x0,z0,N=-50,-40,360
def hist(pts):
    m=(pts[:,1]<-0.8)&(pts[:,1]>-7)
    h=np.histogram2d(pts[m,0],pts[m,2],bins=N,range=[[x0,x0+N*res],[z0,z0+N*res]])[0]
    h=np.minimum(h,np.percentile(h[h>0],90) if (h>0).any() else 1); h=gaussian_filter(h/(h.max()+1e-9),1.0)
    return h-gaussian_filter(h,8)
hs=hist(S)
def trans(pts,th,s,c0=np.array([-4,0.42,5])):
    R=np.array([[math.cos(th),0,-math.sin(th)],[0,1,0],[math.sin(th),0,math.cos(th)]])
    return s*(pts-c0)@R.T+c0, R
best=[]
for th in np.radians(np.arange(-40,41,2)):
    for s in np.exp(np.arange(-0.35,0.36,0.035)):
        p,_=trans(q,th,s); h=hist(p)
        cc=fftconvolve(hs,h[::-1,::-1],mode='full')
        mid=N-1; L=int(30/res); sub=cc[mid-L:mid+L+1,mid-L:mid+L+1]
        i,k=np.unravel_index(np.argmax(sub),sub.shape)
        best.append((sub[i,k]/np.linalg.norm(h)/np.linalg.norm(hs),th,s,(i-L)*res,(k-L)*res))
best.sort(key=lambda x:-x[0])
for r in best[:8]: print(r[0],np.degrees(r[1]),r[2:])
# ICP (Aehnlichkeit, getrimmt)
T=cKDTree(S)
def umeyama(X,Y):
    mx,my=X.mean(0),Y.mean(0); Xc,Yc=X-mx,Y-my; U,Sv,Vt=np.linalg.svd(Yc.T@Xc/len(X)); D=np.diag([1,1,np.sign(np.linalg.det(U@Vt))]); Q=U@D@Vt; sc=np.trace(np.diag(Sv)@D)/Xc.var(0).sum(); return sc,Q,my-sc*Q@mx
rng=np.random.RandomState(0)
final=[]
for r in best[:5]:
    sc,th,s,dx,dz=r; p,_=trans(q,th,s); p=p+[dx,0,dz]
    X=P; s_,R_,t_=umeyama(X,p)
    idx=rng.choice(len(X),min(60000,len(X)),replace=False); X=X[idx]
    for thr in [2.5]*5+[1.5]*8+[0.8]*10+[0.4]*15+[0.2]*20+[0.12]*20:
        p=s_*X@R_.T+t_; d,j=T.query(p,workers=-1); m=d<thr
        s_,R_,t_=umeyama(X[m],S[j[m]])
    p=s_*X@R_.T+t_; d,j=T.query(p,workers=-1)
    inb=np.hypot(p[:,0]+4,p[:,2]-5)<15
    f=(d[inb]<0.15).mean(); print('ICP',f,np.median(d[inb]),s_,(d<0.15).sum())
    final.append((f,s_,R_,t_))
f,s_,R_,t_=max(final,key=lambda x:x[0]); (HERE / 'sfm2splat.json').write_text(json.dumps({'beschreibung': 'p_splat = s * R @ p_sfm + t (sparse/0 -> splat.ply)', 's': float(s_), 'R': R_.tolist(), 't': t_.tolist()}, indent=1))
print(f,s_,R_,t_)
