"""Small sculpting kit: signed distance fields -> smooth meshes -> GLB.

Coordinates match three.js: metres, +y up, characters face -z.
"""
import json
import struct

import fast_simplification
import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from skimage.measure import marching_cubes


# --- primitives (p is an (N, 3) array) ---
def ellipsoid(p, c, r):
    q = p - np.asarray(c, float)
    r = np.asarray(r, float)
    k0 = np.linalg.norm(q / r, axis=1)
    k1 = np.linalg.norm(q / (r * r), axis=1)
    return k0 * (k0 - 1.0) / np.maximum(k1, 1e-9)


def along(p, a, b):
    """0..1 position of each point along the segment a-b."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    ab = b - a
    return np.clip((p - a) @ ab / (ab @ ab), 0, 1)


def cone(p, a, b, ra, rb):
    """Capsule whose radius blends from ra to rb."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    t = along(p, a, b)
    return np.linalg.norm(p - a - t[:, None] * (b - a), axis=1) - (ra + (rb - ra) * t)


def box(p, c, half, r=0.0):
    q = np.abs(p - np.asarray(c, float)) - (np.asarray(half, float) - r)
    return np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(axis=1), 0) - r


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


class Noise:
    """Smooth, repeatable 3D value noise in roughly -1..1."""

    def __init__(self, seed, n=32):
        g = np.random.default_rng(seed).standard_normal((n, n, n))
        g = gaussian_filter(g, 0.7, mode="wrap")
        self.g = g / np.abs(g).max()

    def __call__(self, p, freq):
        return map_coordinates(self.g, (p * freq).T, order=1, mode="grid-wrap")


# --- meshing ---
def mesh(f, lo, hi, voxel, tris, ao_reach=0.12):
    """Mesh the zero surface of f. Returns positions, normals, ao, indices."""
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    n = np.ceil((hi - lo) / voxel).astype(int) + 1
    axes = [lo[i] + np.arange(n[i]) * voxel for i in range(3)]
    grid = np.stack(np.meshgrid(*axes, indexing="ij"), -1).reshape(-1, 3)
    vol = np.concatenate([f(c) for c in np.array_split(grid, max(1, len(grid) // 400000))])
    v, idx, _, _ = marching_cubes(vol.reshape(n), 0.0, spacing=(voxel,) * 3, gradient_direction="ascent")
    v = (v + lo).astype(np.float32)
    if len(idx) > tris:
        v, idx = fast_simplification.simplify(v, idx.astype(np.int32), target_count=tris)
    v = v.astype(float)
    e = voxel * 0.6
    nrm = np.stack([f(v + d) - f(v - d) for d in np.eye(3) * e], -1)
    nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9)
    # make winding agree with the outward gradient
    fn = np.cross(v[idx[:, 1]] - v[idx[:, 0]], v[idx[:, 2]] - v[idx[:, 0]])
    if (np.einsum("ij,ij->i", fn, nrm[idx[:, 0]]) > 0).mean() < 0.5:
        idx = idx[:, ::-1]
    occ = np.zeros(len(v))
    for i, w in enumerate((0.4, 0.3, 0.2, 0.1)):
        h = ao_reach * (i + 1) / 4
        occ += w * np.clip(1 - f(v + nrm * h) / h, 0, 1)
    return dict(pos=v, nrm=nrm, ao=np.clip(1 - occ, 0.15, 1), idx=idx)


# --- GLB ---
def write_glb(path, parts):
    """parts: name -> dict(pos, nrm, idx, optional uv, optional ao)."""
    blob, views, accs, meshes, nodes = bytearray(), [], [], [], []

    def put(a, kind, target, bounds=False):
        while len(blob) % 4:
            blob.append(0)
        views.append(dict(buffer=0, byteOffset=len(blob), byteLength=a.nbytes, target=target))
        blob.extend(a.tobytes())
        acc = dict(bufferView=len(views) - 1, count=len(a) if kind != "SCALAR" else a.size, type=kind,
                   componentType={"float32": 5126, "uint32": 5125}[a.dtype.name])
        if bounds:
            acc.update(min=a.min(0).tolist(), max=a.max(0).tolist())
        accs.append(acc)
        return len(accs) - 1

    for name, m in parts.items():
        at = dict(POSITION=put(m["pos"].astype("f4"), "VEC3", 34962, True),
                  NORMAL=put(m["nrm"].astype("f4"), "VEC3", 34962))
        if "uv" in m:
            at["TEXCOORD_0"] = put(m["uv"].astype("f4"), "VEC2", 34962)
        if "ao" in m:
            at["COLOR_0"] = put(np.repeat(m["ao"][:, None], 3, 1).astype("f4"), "VEC3", 34962)
        idx = put(np.ascontiguousarray(m["idx"]).astype("u4").ravel(), "SCALAR", 34963)
        meshes.append(dict(name=name, primitives=[dict(attributes=at, indices=idx)]))
        nodes.append(dict(name=name, mesh=len(meshes) - 1))
    while len(blob) % 4:
        blob.append(0)
    js = json.dumps(dict(asset=dict(version="2.0"), scene=0, scenes=[dict(nodes=list(range(len(nodes))))],
                         nodes=nodes, meshes=meshes, accessors=accs, bufferViews=views,
                         buffers=[dict(byteLength=len(blob))])).encode()
    js += b" " * (-len(js) % 4)
    with open(path, "wb") as fh:
        fh.write(struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(blob)))
        fh.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
        fh.write(struct.pack("<II", len(blob), 0x004E4942) + blob)
