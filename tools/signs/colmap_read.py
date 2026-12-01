"""Minimaler Leser für die COLMAP-Binärdateien (nur lesend)."""
import struct
from pathlib import Path

import numpy as np

DATASET = Path(__file__).resolve().parents[6]  # Ordner mit images/ und sparse/
B = str(DATASET / 'sparse' / '0')
def cameras():
    f=open(B+'/cameras.bin','rb'); n=struct.unpack('<Q',f.read(8))[0]; out={}
    NP={0:3,1:4,2:4,3:5,4:8,5:8,6:12,7:5,8:4,9:5,10:12}
    for _ in range(n):
        i,m,w,h=struct.unpack('<iiQQ',f.read(24)); p=struct.unpack('<%dd'%NP[m],f.read(8*NP[m])); out[i]=(m,w,h,p)
    return out
def images():
    d=open(B+'/images.bin','rb').read(); n=struct.unpack_from('<Q',d,0)[0]; o=8; out=[]
    for _ in range(n):
        v=struct.unpack_from('<i7di',d,o); o+=64; e=d.index(b'\0',o); name=d[o:e].decode(); o=e+1
        m=struct.unpack_from('<Q',d,o)[0]; o+=8+24*m
        w,x,y,z=v[1:5]
        R=np.array([[1-2*(y*y+z*z),2*(x*y-w*z),2*(x*z+w*y)],[2*(x*y+w*z),1-2*(x*x+z*z),2*(y*z-w*x)],[2*(x*z-w*y),2*(y*z+w*x),1-2*(x*x+y*y)]])
        out.append(dict(name=name,R=R,t=np.array(v[5:8]),cam=v[8]))
    return out
def points(step=1):
    d=open(B+'/points3D.bin','rb').read(); n=struct.unpack_from('<Q',d,0)[0]; o=8; P=[]
    for i in range(n):
        if i%step==0: P.append(struct.unpack_from('<3d',d,o+8))
        m=struct.unpack_from('<Q',d,o+43)[0]; o+=51+8*m
    return np.array(P)
