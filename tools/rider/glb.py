"""Reads and changes the meshes of a plain .glb file (no textures, no nodes that move anything)."""
import json
import struct

import numpy as np

TYPES = {5121: "u1", 5125: "<u4", 5126: "<f4"}
SIZES = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def read(path):
    """name -> {attribute: array, "idx": triangles}"""
    data = open(path, "rb").read()
    n = struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20 : 20 + n])
    blob = data[28 + n :]

    def array(i):
        a = doc["accessors"][i]
        v = doc["bufferViews"][a["bufferView"]]
        size = SIZES[a["type"]]
        out = np.frombuffer(blob, TYPES[a["componentType"]], a["count"] * size, v.get("byteOffset", 0) + a.get("byteOffset", 0))
        return out.reshape(-1, size) if size > 1 else out

    meshes = {}
    for mesh in doc["meshes"]:
        part = mesh["primitives"][0]
        meshes[mesh["name"]] = {k: array(i) for k, i in part["attributes"].items()} | {"idx": array(part["indices"]).reshape(-1, 3)}
    return meshes


SMALL = 0.5  # metres that the biggest whole number stands for in a small file


def pack(name, a):
    """Smaller numbers for a small file: places to a hundredth of a millimetre, directions to half a degree."""
    if name in ("POSITION", "_BLINK", "_TALK", "_MUG", "_OPEN"):
        return np.round(np.clip(a / SMALL, -1, 1) * 32767).astype("<i2"), 5122
    if name in ("NORMAL", "COLOR_0"):
        return np.round(np.clip(a if name == "NORMAL" else a / 2, -1, 1) * 127).astype("i1"), 5120
    return np.round(np.clip(a, 0, 1) * 65535).astype("<u2"), 5123


def write(path, meshes, small=False):
    """With `small`, `src/people/shapes.ts` is needed to read the numbers back."""
    blob, views, accessors, out, nodes = bytearray(), [], [], [], []

    def put(a, kind, component, target, bounds=False):
        while len(blob) % 4:
            blob.append(0)
        views.append(dict(buffer=0, byteOffset=len(blob), byteLength=a.nbytes, target=target))
        blob.extend(a.tobytes())
        accessor = dict(bufferView=len(views) - 1, componentType=component, count=a.shape[0], type=kind)
        if bounds:
            accessor |= dict(min=a.min(0).tolist(), max=a.max(0).tolist())
        accessors.append(accessor)
        return len(accessors) - 1

    for name, mesh in meshes.items():
        attributes = {}
        for k, a in mesh.items():
            if k != "idx" and small:
                a, component = pack(k, np.asarray(a))
                # rows start at whole fours of bytes
                a = np.ascontiguousarray(np.pad(a, [(0, 0), (0, a.shape[1] % 2)]))
                attributes[k] = put(a, f"VEC{a.shape[1]}", component, 34962, k == "POSITION")
            elif k != "idx":
                whole = k.startswith("JOINTS")
                a = np.ascontiguousarray(np.asarray(a).astype("u1" if whole else "<f4"))
                attributes[k] = put(a, f"VEC{a.shape[1]}", 5121 if whole else 5126, 34962, k == "POSITION")
        index = put(np.ascontiguousarray(mesh["idx"].ravel().astype("<u2" if small else "<u4")), "SCALAR", 5123 if small else 5125, 34963)
        out.append(dict(name=name, primitives=[dict(attributes=attributes, indices=index)]))
        nodes.append(dict(name=name, mesh=len(out) - 1))
    while len(blob) % 4:
        blob.append(0)
    doc = dict(asset=dict(version="2.0"), scene=0, scenes=[dict(nodes=list(range(len(nodes))))], nodes=nodes, meshes=out, accessors=accessors, bufferViews=views, buffers=[dict(byteLength=len(blob))])
    text = json.dumps(doc).encode()
    text += b" " * (-len(text) % 4)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 28 + len(text) + len(blob)))
        f.write(struct.pack("<II", len(text), 0x4E4F534A) + text)
        f.write(struct.pack("<II", len(blob), 0x004E4942) + blob)
