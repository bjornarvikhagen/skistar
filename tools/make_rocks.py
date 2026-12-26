"""Blender: thin out the scanned rocks (Poly Haven, CC0) -> public/assets/rocks.glb

usage: blender -b -P make_rocks.py -- DOWNLOADS
"""
import sys
from pathlib import Path

import bpy
from mathutils import Matrix

src = Path(sys.argv[-1])
out = Path(__file__).resolve().parent.parent / "public/assets/rocks.glb"
# name: (triangles, size in metres)
WANT = {"boulder_01": (6000, 2.0), "rock_07": (4000, 2.0), "rock_09": (4000, 2.0), "rock_face_01": (9000, 9.0), "rock_face_02": (9000, 9.0)}
bpy.ops.wm.read_factory_settings(use_empty=True)
for name, (tris, size) in WANT.items():
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(src / name / f"{name}_1k.gltf"))
    obs = [o for o in set(bpy.data.objects) - before if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs:
        o.select_set(True)
    ob = bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1:
        bpy.ops.object.join()
    ob.data.transform(ob.matrix_world)
    ob.parent, ob.matrix_world = None, Matrix()
    # glTF splits vertices along texture seams; weld them or thinning tears the surface open
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=1e-5)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    if ob.data.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    ob.data.shade_smooth()
    n = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    if n > tris:
        d = ob.modifiers.new("d", "DECIMATE")
        d.ratio = tris / n
        bpy.ops.object.modifier_apply(modifier="d")
    lo = [min(v.co[i] for v in ob.data.vertices) for i in range(3)]
    hi = [max(v.co[i] for v in ob.data.vertices) for i in range(3)]
    k = size / max(hi[i] - lo[i] for i in range(3))
    ob.data.transform(Matrix.Scale(k, 4) @ Matrix.Translation([-(lo[i] + hi[i]) / 2 for i in range(2)] + [-lo[2]]))
    ob.name = ob.data.name = name
    print("ROCK", name, n, "->", sum(len(p.vertices) - 2 for p in ob.data.polygons), [round((hi[i] - lo[i]) * k, 1) for i in range(3)])
bpy.ops.export_scene.gltf(filepath=str(out), export_image_format="JPEG", export_jpeg_quality=85, export_tangents=False, export_animations=False)
print("ROCK", out.stat().st_size // 1024, "KB")
