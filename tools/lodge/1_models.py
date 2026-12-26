"""Simplifies the things that stand around in the lodge. Runs inside Blender:

blender -b -P 1_models.py -- SOURCES OUT RIDER.glb

SOURCES holds one folder per Poly Haven model (NAME/NAME.gltf), OUT gets one .npz per material.
"""
import sys
from pathlib import Path

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).parent.parent / "rider"))
import glb  # noqa: E402

SOURCES, OUT, RIDER = (Path(a) for a in sys.argv[sys.argv.index("--") + 1 :])
# triangles to keep for each model
KEEP = {
    "wine_barrel_01": 1600, "wooden_lantern_01": 2000, "wooden_stool_02": 1200, "Ukulele_01": 1800, "croissant": 400,
    "carrot_cake": 700, "strawberry_chocolate_cake": 1400, "wicker_basket_01": 3000, "throw_pillows_01": 1600,
    "Rockingchair_01": 4500, "mid_century_lounge_chair": 3600, "brass_pot_01": 1100, "pot_enamel_01": 1400,
    "food_apple_01": 300, "book_encyclopedia_set_01": 2200, "chess_set": 6000, "boombox": 2500, "wooden_bucket_01": 1300,
    "wooden_axe_02": 600, "jug_01": 1200, "standing_chalkboard_01": 800, "metal_jug": 1200,
    "hanging_industrial_lamp": 2400, "dartboard": 600,
}  # fmt: skip
SKIP = ("glass", "speakers", "paper")  # see-through parts, and book pages nobody sees


def fresh():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def simplify(o, triangles):
    bpy.context.view_layer.objects.active = o
    o.data.calc_loop_triangles()
    now = len(o.data.loop_triangles)
    if now > triangles:
        d = o.modifiers.new("d", "DECIMATE")
        d.ratio = triangles / now
        d.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier="d")


def save(o, path):
    """y up, as in the game, with one point per different corner"""
    m, w = o.data, np.array(o.matrix_world)
    m.calc_loop_triangles()
    loops = np.array([t.loops[:] for t in m.loop_triangles]).ravel()
    corner = np.array([m.loops[i].vertex_index for i in loops])
    at = np.array([v.co[:] for v in m.vertices]) @ w[:3, :3].T + w[:3, 3]
    turn = np.linalg.inv(w[:3, :3])  # rows of the inverse transpose, for normals
    normal = np.array([c.vector[:] for c in m.corner_normals]) @ turn
    normal /= np.linalg.norm(normal, axis=1, keepdims=True) + 1e-9
    uv = np.array([d.uv[:] for d in m.uv_layers[0].data]) if m.uv_layers else np.zeros((len(m.loops), 2))
    up = lambda p: np.stack([p[:, 0], p[:, 2], -p[:, 1]], 1)  # noqa: E731
    p, n, t = up(at)[corner], up(normal[loops]), uv[loops]
    key = np.round(np.concatenate([p * 1e5, t * 1e5, n * 40], 1)).astype(np.int64)
    _, first, index = np.unique(key, axis=0, return_index=True, return_inverse=True)
    np.savez(path, v=p[first], n=n[first], uv=t[first], idx=index.ravel().reshape(-1, 3))
    print("PART", path.stem, len(m.loop_triangles), p.min(0).round(3), p.max(0).round(3), "uv", t.min(0).round(2), t.max(0).round(2))


def model(name, triangles):
    fresh()
    bpy.ops.import_scene.gltf(filepath=str(SOURCES / name / f"{name}.gltf"))
    bpy.context.view_layer.update()
    parts = {}
    for o in [o for o in bpy.data.objects if o.type == "MESH"]:
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        if len(o.data.materials) > 1:
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.select_all(action="SELECT")
            bpy.ops.mesh.separate(type="MATERIAL")
            bpy.ops.object.mode_set(mode="OBJECT")
    for o in [o for o in bpy.data.objects if o.type == "MESH"]:
        material = o.data.materials[o.data.polygons[0].material_index].name if o.data.materials else name
        if len(o.data.polygons) and not any(s in material for s in SKIP):
            parts.setdefault(material, []).append(o)
    total = sum(len(o.data.polygons) for objects in parts.values() for o in objects)
    for material, objects in parts.items():
        bpy.ops.object.select_all(action="DESELECT")
        for o in objects:
            if o.data.users > 1:
                o.data = o.data.copy()
            o.select_set(True)
        bpy.context.view_layer.objects.active = objects[0]
        if len(objects) > 1:
            bpy.ops.object.join()
        o = bpy.context.view_layer.objects.active
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.mesh.remove_doubles(threshold=1e-5)
        bpy.ops.object.mode_set(mode="OBJECT")
        simplify(o, max(60, int(triangles * len(o.data.polygons) / total)))
        save(o, OUT / f"{name}__{material}.npz")


def from_rider(name, part, keep, triangles, change):
    """A piece of the rider: clothes on a hook, a helmet on a shelf. `keep` picks points, `change` moves them."""
    fresh()
    mesh = glb.read(RIDER)[part]
    at = mesh["POSITION"].astype(float)
    use = mesh["idx"][keep(mesh)[mesh["idx"]].all(1)]
    points, idx = np.unique(use, return_inverse=True)
    v = change(at[points])
    m = bpy.data.meshes.new(name)
    m.from_pydata(np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1).tolist(), [], idx.reshape(-1, 3).tolist())
    o = bpy.data.objects.new(name, m)
    bpy.context.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=1e-4)
    bpy.ops.object.mode_set(mode="OBJECT")
    simplify(o, triangles)
    for p in m.polygons:
        p.use_smooth = True
    save(o, OUT / f"{name}__{name}.npz")


def hang(v):
    """An empty jacket on a hanger: flat, narrower, with the sleeves closer in. The hook is at 0, 0, 0."""
    out = v.copy()
    down = 1.5 - v[:, 1]
    out[:, 0] *= 0.94 - 0.10 * np.clip(down / 0.6, 0, 1)
    out[:, 2] = (v[:, 2] - 0.02) * (0.42 + 0.1 * np.clip(down, 0, 0.6))
    out[:, 1] -= 1.56
    return out


for path in OUT.glob("*.npz"):
    path.unlink()
for name, triangles in KEEP.items():
    model(name, triangles)
from_rider("jacket", "body", lambda m: (m["TEXCOORD_0"][:, 0] > 0) & (m["POSITION"][:, 1] > 0.7), 3200, hang)
from_rider("helmet", "helmet", lambda m: np.ones(len(m["POSITION"]), bool), 1500, lambda v: v - v.mean(0))
