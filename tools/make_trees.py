"""Blender: spruces grown from scanned fir branches (Poly Haven, CC0).

usage: blender -b -P make_trees.py -- fir_tree_01_1k.blend 0|1|2|3 near|far WORKDIR [preview]
near: npz with a light mesh and per-vertex sky exposure (where snow settles)
far:  8 views of the detailed tree, albedo + alpha and normals
"""
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

src, var, mode, work = sys.argv[sys.argv.index("--") + 1:][:4]
preview = sys.argv[-1] == "preview"
work = Path(work)
bpy.ops.wm.open_mainfile(filepath=src, use_scripts=False)
H, R = [(13.0, 2.5), (10.0, 2.25), (8.0, 1.7), (4.6, 1.25)][int(var)]
SUF = "_LOD1"                             # these carry their needles in the texture
rng = np.random.default_rng(40 + int(var))
SPAN = dict(main_a=2.1, main_b=1.45, main_c=2.1, tip_a=0.5, tip_b=0.78, tip_c=0.62, tip_d=1.82)


def grow():
    """(branch, matrix) pairs, whorl by whorl up the trunk."""
    out, z, turn = [], 0.6, 0.0
    while z < H - 0.35:
        t = z / H
        reach = R * (1 - t) ** 0.82 * (1 if t > 0.07 else 0.75) + 0.16
        n = 8 if t < 0.6 else 7 if t < 0.85 else 5
        turn += 2.4
        for i in range(n):
            a = turn + i * 2 * math.pi / n + rng.normal(0, 0.16)
            ln = reach * rng.uniform(0.78, 1.1)
            pitch = math.radians(-30 + 62 * t ** 1.5 + rng.normal(0, 6))      # heavy low boughs droop, the top reaches up
            base = Matrix.Translation((0, 0, z + rng.uniform(-0.1, 0.1))) @ Euler((0, 0, a)).to_matrix().to_4x4()
            base = base @ Euler((pitch, 0, 0)).to_matrix().to_4x4() @ Euler((0, rng.normal(0, 0.22), 0)).to_matrix().to_4x4()
            spots = [(0.0, ln)] if ln < 2.0 else [(ln - 1.75, 1.75), (0.05, 1.7)]
            for off, size in spots:
                k = rng.choice(["main_a", "main_c", "tip_d"] if size > 1.2 else ["main_b", "tip_d", "main_c"] if size > 0.7 else ["tip_b", "main_b"])
                s = size / SPAN[k]
                out.append((k, base @ Matrix.Translation((0, off, 0)) @ Matrix.Diagonal((s, s, s, 1))))
        z += (0.27 if H > 6 else 0.2) * (1.12 - 0.5 * t)
    for i in range(4):                                                         # leader
        m = Matrix.Translation((0, 0, H - 0.75 + 0.12 * i)) @ Euler((0, 0, i * 1.7)).to_matrix().to_4x4() @ Euler((math.radians(72 + 4 * i), 0, 0)).to_matrix().to_4x4()
        out.append(("tip_b", m @ Matrix.Diagonal((0.85, 0.85, 0.85, 1))))
    return out


def trunk():
    rings, seg, v, f, uv = 14, 10, [], [], []
    r0 = 0.011 * H + 0.03
    for j in range(rings + 1):
        t = j / rings
        for i in range(seg + 1):
            a = i / seg * 2 * math.pi
            r = r0 * (1 - t) ** 0.9 + 0.008 + 0.05 * math.exp(-t * 40)
            v.append((r * math.cos(a), r * math.sin(a), t * (H - 0.15) - 0.6 * (j == 0)))
            uv.append((i / seg, t * H / 2.2))
    w = seg + 1
    for j in range(rings):
        for i in range(seg):
            f.append((j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i))
    me = bpy.data.meshes.new("trunk")
    me.from_pydata(v, [], f)
    lay = me.uv_layers.new(name="UVMap")
    for l in me.loops:
        lay.data[l.index].uv = uv[l.vertex_index]
    me.materials.append(bpy.data.materials["fir_tree_01_bark"])
    me.shade_smooth()
    return me


parts = [bpy.data.objects.new("trunk", trunk())]
for k, m in grow():
    o = bpy.data.objects.new("b", bpy.data.objects[f"fir_tree_01_twig_{k}{SUF}"].data)
    o.matrix_world = m
    parts.append(o)
sc = bpy.context.scene
for o in list(bpy.data.objects):
    if o not in parts:
        bpy.data.objects.remove(o)
for o in parts:
    sc.collection.objects.link(o)
bpy.context.view_layer.update()

if mode == "near":
    pos, nrm, uv, kind, tris, n0 = [], [], [], [], [], 0
    for o in parts:
        me, mw = o.data, o.matrix_world
        me.calc_loop_triangles()
        n = len(me.loops)
        co = np.array([mw @ me.vertices[l.vertex_index].co for l in me.loops])
        r = np.array(mw.to_3x3().normalized())
        ln = np.empty(n * 3, "f4")
        me.corner_normals.foreach_get("vector", ln)
        u = np.empty(n * 2, "f4")
        me.uv_layers[0].data.foreach_get("uv", u)
        pos.append(co)
        nrm.append(ln.reshape(-1, 3) @ r.T)
        uv.append(u.reshape(-1, 2))
        tr = np.array([t.loops for t in me.loop_triangles]) + n0
        tris.append(tr)
        kind.append(np.full(len(tr), o is parts[0]))
        n0 += n
    pos, nrm, uv, kind, tris = map(np.concatenate, (pos, nrm, uv, kind, tris))
    tree = BVHTree.FromPolygons(pos.tolist(), tris.tolist())
    rays = [Vector(d).normalized() for d in ((0, 0, 1), (.6, 0, 1), (-.6, 0, 1), (0, .6, 1), (0, -.6, 1))]
    u, first, inv = np.unique(np.concatenate([pos, uv], 1).round(3), axis=0, return_index=True, return_inverse=True)
    sky = np.array([1 - sum(tree.ray_cast(Vector(c) + d * 0.04, d, 0.9)[0] is not None for d in rays) / len(rays) for c in pos[first]])
    inv = inv.ravel()
    out = {}
    for name, sel in (("bark", kind), ("twig", ~kind)):
        used, idx = np.unique(inv[tris[sel]], return_inverse=True)
        f = first[used]
        out |= {f"{name}_pos": pos[f], f"{name}_nrm": nrm[f], f"{name}_uv": uv[f], f"{name}_ao": sky[used], f"{name}_idx": idx.reshape(-1, 3)}
    np.savez(work / f"near_{var}.npz", **out)
    print("NEAR", var, len(parts), "branches", {k: len(x) for k, x in out.items() if k.endswith("idx")})
    sys.exit()

# --- far ---
attr = "UVMap"
img = {Path(i.filepath).name: i for i in bpy.data.images if i.filepath}
swaps = {}
for old in ("fir_tree_01_twig", "fir_tree_01_bark"):
    m = bpy.data.materials.new("x_" + old)
    m.use_nodes = True
    N, K = m.node_tree.nodes, m.node_tree.links
    N.clear()
    A = N.new("ShaderNodeAttribute")
    A.attribute_name = attr
    base = old.rsplit("_", 1)[1]

    def tex(kind, colour):
        t = N.new("ShaderNodeTexImage")
        t.image = next(i for n, i in img.items() if n.startswith(f"fir_tree_01_{base}_{kind}"))
        t.image.colorspace_settings.name = "sRGB" if colour else "Non-Color"
        K.new(A.outputs["Vector"], t.inputs[0])
        return t.outputs[0]

    ao = N.new("ShaderNodeAmbientOcclusion")
    ao.samples, ao.inputs["Distance"].default_value = 6, 0.8
    up = N.new("ShaderNodeCombineXYZ")
    up.inputs[2].default_value = 1
    K.new(up.outputs[0], ao.inputs["Normal"])
    geo = N.new("ShaderNodeNewGeometry")
    noise = N.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 1.7
    K.new(geo.outputs["Position"], noise.inputs["Vector"])
    mix = N.new("ShaderNodeMath")
    mix.operation = "MULTIPLY_ADD"
    K.new(noise.outputs[0], mix.inputs[0])
    mix.inputs[1].default_value = 0.9
    K.new(ao.outputs["AO"], mix.inputs[2])
    ramp = N.new("ShaderNodeMapRange")
    ramp.interpolation_type = "SMOOTHSTEP"
    ramp.inputs[1].default_value, ramp.inputs[2].default_value = (0.62, 0.98) if base == "twig" else (1.0, 1.25)
    K.new(mix.outputs[0], ramp.inputs[0])
    col = N.new("ShaderNodeMix")
    col.data_type = "RGBA"
    K.new(ramp.outputs[0], col.inputs[0])
    K.new(tex("diff", True), col.inputs[6])
    col.inputs[7].default_value = (0.86, 0.89, 0.93, 1)
    # second render writes data: rg = camera-space normal, b = distance from the trunk
    flat = N.new("ShaderNodeVectorMath")
    flat.operation = "MULTIPLY"
    flat.inputs[1].default_value = (1 / R, 1 / R, 0)
    K.new(geo.outputs["Position"], flat.inputs[0])
    inner = N.new("ShaderNodeVectorMath")
    inner.operation = "LENGTH"
    K.new(flat.outputs[0], inner.inputs[0])
    cam_n = N.new("ShaderNodeVectorTransform")
    cam_n.vector_type, cam_n.convert_from, cam_n.convert_to = "NORMAL", "WORLD", "CAMERA"
    K.new(geo.outputs["Normal"], cam_n.inputs[0])
    sep = N.new("ShaderNodeSeparateXYZ")
    K.new(cam_n.outputs[0], sep.inputs[0])
    pack = N.new("ShaderNodeCombineXYZ")
    for i in (0, 1):
        h = N.new("ShaderNodeMath")
        h.operation = "MULTIPLY_ADD"
        h.inputs[1].default_value = h.inputs[2].default_value = 0.5
        K.new(sep.outputs[i], h.inputs[0])
        K.new(h.outputs[0], pack.inputs[i])
    K.new(inner.outputs["Value"], pack.inputs[2])
    pick = N.new("ShaderNodeMix")
    pick.data_type, pick.name = "RGBA", "pick"
    K.new(col.outputs[2], pick.inputs[6])
    K.new(pack.outputs[0], pick.inputs[7])
    d = N.new("ShaderNodeEmission")
    K.new(pick.outputs[2], d.inputs[0])
    out = N.new("ShaderNodeOutputMaterial")
    if base == "twig":
        tr, ms = N.new("ShaderNodeBsdfTransparent"), N.new("ShaderNodeMixShader")
        K.new(tex("alpha", False), ms.inputs[0])
        K.new(tr.outputs[0], ms.inputs[1])
        K.new(d.outputs[0], ms.inputs[2])
        K.new(ms.outputs[0], out.inputs[0])
    else:
        K.new(d.outputs[0], out.inputs[0])
    swaps[old] = m
for me in {o.data for o in parts}:
    for i, m in enumerate(me.materials):
        me.materials[i] = swaps[m.name]

cam = bpy.data.cameras.new("c")
cam.type, cam.ortho_scale = "ORTHO", H * 1.06
co = bpy.data.objects.new("c", cam)
sc.collection.objects.link(co)
sc.camera = co
w = bpy.data.worlds.new("w")
w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1)
sc.world = w
sc.render.engine = "CYCLES"
sc.cycles.samples, sc.cycles.use_denoising = 20, False
sc.cycles.max_bounces, sc.cycles.transparent_max_bounces = 1, 24
p = bpy.context.preferences.addons["cycles"].preferences
p.compute_device_type = "METAL"
p.get_devices()
for d in p.devices:
    d.use = d.type == "METAL"
sc.cycles.device = "GPU"
sc.render.use_persistent_data = True
sc.render.film_transparent = True
sc.render.resolution_x, sc.render.resolution_y = 512, 1024
sc.render.use_compositing = False
sc.render.image_settings.file_format = "PNG"
sc.render.image_settings.color_mode = "RGBA"
sc.view_settings.look = "None"
el = math.radians(10)
for i in range(1 if preview else 8):
    az = i * math.pi / 4
    t = Vector((0, 0, H / 2))
    co.location = t + Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el))) * 60
    co.rotation_euler = (t - co.location).to_track_quat("-Z", "Y").to_euler()
    for data in (0, 1):
        for m in swaps.values():
            m.node_tree.nodes["pick"].inputs[0].default_value = data
        sc.view_settings.view_transform = "Raw" if data else "Standard"
        sc.render.filepath = str(work / f"far_{var}_{i}_{'nrm' if data else 'col'}.png")
        bpy.ops.render.render(write_still=True)
print("FAR", var, H)
