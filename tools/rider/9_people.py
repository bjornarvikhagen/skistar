"""Builds the other people on the mountain: heads, hair and bare hands from MakeHuman's CC0 assets.

usage: 9_people.py PROJECT MHDIR      (run after 7_assemble.py; it can be run again)

Writes public/assets/people.glb, public/assets/people/*.webp and src/people/looks.json. Nobody here is a real person:
every head is a mix of MakeHuman's shape files. MHDIR holds the files named below, all in one folder.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as nd
from scipy import sparse
from scipy.interpolate import LinearNDInterpolator

import glb

PROJECT, MH = Path(sys.argv[1]), Path(sys.argv[2])
ASSETS = PROJECT / "public/assets"
RIG = json.load(open(PROJECT / "src/skier/rig.json"))
BONES = {b["name"]: np.array(b["at"]) for b in RIG["bones"]}
HEAD = BONES["head"]
EYES_AT = np.array([0, 1.630, -0.062])  # where the rider's eyes are, so that hats and goggles fit everyone
SQUEEZE = np.array([0.95, 0.97, 0.97])
TO_GAME = np.array([-0.1, 0.1, -0.1])  # decimetres facing +z -> metres facing -z
CROP = np.array([[0.632, 0.140], [0.998, 0.828]])  # the part of the skin texture that is the head

# What each head is mixed from, and what goes with it. `beard` is 0 to 1; `flush` reddens cheeks and nose.
PEOPLE = [
    dict(name="ponytail", shape={"caucasian-female-young": 1, "head-oval": 0.4, "nose-point-up": 0.4}, female=True, hair="ponytail01", hair_map="ponytail01_diffuse", skin="young_lightskinned_female_diffuse", flush=0.6, smile=0.8),
    dict(name="greybeard", shape={"caucasian-male-young": 0.45, "caucasian-male-old": 0.55, "nose-hump-incr": 0.6, "nose-volume-incr": 0.4, "head-square": 0.4}, hair="short04", hair_map="short04_diffuse", skin="middleage_lightskinned_male_diffuse", beard=0.75, grey=1, flush=0.8, smile=0.7),
    dict(name="afro", shape={"african-female-young": 1, "head-round": 0.3}, female=True, hair="afro01", hair_map="afro_diffuse", skin="young_darkskinned_female_diffuse", smile=0.9),
    dict(name="shorthair", shape={"asian-male-young": 1, "head-rectangular": 0.3}, hair="short02", hair_map="short02_diffuse", skin="young_lightskinned_male_diffuse3", flush=0.3, smile=0.6),
    dict(name="bob", shape={"asian-female-young": 0.9, "asian-female-old": 0.1, "head-round": 0.4, "l-eye-scale-incr": 0.5, "r-eye-scale-incr": 0.5}, female=True, hair="long01", hair_map="long01_diffuse", trim=0.0, skin="middleage_lightskinned_female_diffuse2", flush=0.4, smile=0.8),
    dict(name="crop", shape={"african-male-young": 1, "chin-width-incr": 0.4, "head-square": 0.3}, hair="short01", hair_map="short01_diffuse", skin="young_darkskinned_male_diffuse", beard=0.7, smile=0.7),
    dict(name="braid", shape={"caucasian-female-young": 0.85, "asian-female-young": 0.15, "head-round": 0.5, "nose-width2-decr": 0.4}, female=True, hair="braid01", hair_map="braid01_diffuse", skin="young_lightskinned_female_diffuse2", freckles=1, flush=0.7, smile=0.9),
    dict(name="swept", shape={"caucasian-male-young": 1, "head-fat-incr": 0.25, "chin-prominent-incr": 0.6, "nose-width2-incr": 0.5, "nose-scale-vert-incr": 0.3}, hair="short03", hair_map="short03_diffuse", skin="young_lightskinned_male_diffuse", beard=0.18, flush=0.7, smile=1.0),
    dict(name="silver", shape={"caucasian-female-young": 0.4, "caucasian-female-old": 0.6, "head-oval": 0.3}, female=True, hair="ponytail01", hair_map="ponytail01_diffuse", skin="old_lightskinned_female_diffuse", flush=0.5, smile=0.8),
    dict(name="longhair", shape={"caucasian-male-young": 0.65, "african-male-young": 0.35, "nose-hump-incr": 0.8, "head-oval": 0.4}, hair="long01", hair_map="long01_diffuse", skin="young_lightskinned_male_diffuse2", tone=(0.80, 0.70, 0.62), beard=0.8, smile=0.7),
]
EXPRESSIONS = {"blink": ["eye-left-closure", "eye-right-closure"], "talk": ["mouth-open"]}


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def unit(v):
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)


# --- reading MakeHuman's files ----------------------------------------------------------------------------------


def read_obj(path, group=None):
    points, uvs, faces, now = [], [], [], None
    for line in open(path):
        p = line.split()
        if not p:
            continue
        if p[0] == "v":
            points.append([float(x) for x in p[1:4]])
        elif p[0] == "vt":
            uvs.append([float(x) for x in p[1:3]])
        elif p[0] == "g":
            now = p[1]
        elif p[0] == "f" and (group is None or now == group):
            corners = [[int(y) - 1 for y in c.split("/")[:2]] for c in p[1:]]
            faces.append(corners if len(corners) == 4 else corners + [corners[-1]])
    return np.array(points), np.array(uvs), np.array(faces)


def add_target(points, name, amount):
    for line in open(MH / f"{name}.target"):
        p = line.split()
        if len(p) == 4 and p[0].isdigit():
            points[int(p[0])] += [amount * float(x) for x in p[1:]]


def fit(path, points):
    """Where the points of hair, brows and lashes are on a head, following the .mhclo file that ties them to it."""
    scale, out, on = {}, [], False
    for line in open(path):
        p = line.split()
        if not p or p[0][0] == "#":
            continue
        if p[0].endswith("_scale"):
            axis = "xyz".index(p[0][0])
            scale[axis] = abs(points[int(p[1])][axis] - points[int(p[2])][axis]) / float(p[3])
        elif p[0] == "verts":
            on = True
        elif on and p[0].isdigit():
            if len(p) == 1:
                out.append(points[int(p[0])])
            elif len(p) >= 9:
                out.append(sum(points[int(p[i])] * float(p[3 + i]) for i in range(3)) + np.array([float(p[6 + i]) * scale[i] for i in range(3)]))
        elif p[0] != "material":
            on = False
    return np.array(out)


# --- shapes -----------------------------------------------------------------------------------------------------


class Skin:
    """A set of quads from the base mesh, smoothed once (Catmull-Clark). The same recipe works for any head."""

    def __init__(self, faces, uvs, count):
        used, corner = np.unique(faces[..., 0], return_inverse=True)
        corner = corner.reshape(-1, 4)
        self.used, n, f = used, len(used), len(corner)
        ends = np.stack([corner, np.roll(corner, -1, 1)], -1)
        edges, edge = np.unique(np.sort(ends.reshape(-1, 2), 1), axis=0, return_inverse=True)
        edge = edge.reshape(-1, 4)
        e = len(edges)
        face_of = np.repeat(np.arange(f), 4)
        touching = np.bincount(edge.ravel(), minlength=e)
        rim = touching == 1
        one = np.ones
        centre = sparse.csr_matrix((one(4 * f) / 4, (face_of, corner.ravel())), (f, n))
        ends_mean = sparse.csr_matrix((one(2 * e) / 2, (np.repeat(np.arange(e), 2), edges.ravel())), (e, n))
        edge_faces = sparse.csr_matrix((one(4 * f) / np.maximum(touching, 1)[edge.ravel()], (edge.ravel(), face_of)), (e, f))
        inside = sparse.diags((~rim).astype(float))
        middle = inside @ (ends_mean + edge_faces @ centre) / 2 + sparse.diags(rim.astype(float)) @ ends_mean
        valence = np.bincount(corner.ravel(), minlength=n)
        around_faces = sparse.csr_matrix((one(4 * f) / valence[corner.ravel()], (corner.ravel(), face_of)), (n, f)) @ centre
        degree = np.bincount(edges.ravel(), minlength=n)
        around_edges = sparse.csr_matrix((one(2 * e) / degree[edges.ravel()], (edges.ravel(), np.repeat(np.arange(e), 2))), (n, e)) @ ends_mean
        k = np.maximum(degree, 1).astype(float)
        soft = sparse.diags(1 / k) @ around_faces + sparse.diags(2 / k) @ around_edges + sparse.diags((k - 3) / k)
        rim_edges = np.where(rim)[0]
        on_rim = np.zeros(n, bool)
        on_rim[edges[rim_edges].ravel()] = True
        hard = sparse.csr_matrix((one(2 * len(rim_edges)) / 4, (edges[rim_edges].ravel(), np.repeat(rim_edges, 2))), (n, e)) @ ends_mean + sparse.identity(n) / 2
        points = sparse.diags((~on_rim).astype(float)) @ soft + sparse.diags(on_rim.astype(float)) @ hard
        self.recipe = sparse.vstack([points, middle, centre]).tocsr()
        # four small quads for each, with texture places halfway between
        c = corner
        m = n + edge
        q = (n + e + np.arange(f))[:, None]
        uv = uvs[faces[..., 1]]
        half = (uv + np.roll(uv, -1, 1)) / 2
        mid = uv.mean(1, keepdims=True)
        quads, places = [], []
        for i in range(4):
            j = (i - 1) % 4
            quads.append(np.concatenate([c[:, [i]], m[:, [i]], q, m[:, [j]]], 1))
            places.append(np.concatenate([uv[:, [i]], half[:, [i]], mid, half[:, [j]]], 1))
        quads, places = np.concatenate(quads), np.concatenate(places)
        key = np.concatenate([quads.reshape(-1, 1), np.round(places.reshape(-1, 2) * 1e5)], 1).astype(np.int64)
        _, first, back = np.unique(key, axis=0, return_index=True, return_inverse=True)
        self.point = quads.ravel()[first]
        self.uv = places.reshape(-1, 2)[first]
        back = back.reshape(-1, 4)
        self.quads = quads
        self.idx = np.concatenate([back[:, [0, 1, 2]], back[:, [0, 2, 3]]])

    def positions(self, points):
        return self.recipe @ points[self.used]

    def normals(self, smoothed):
        t = np.concatenate([self.quads[:, [0, 1, 2]], self.quads[:, [0, 2, 3]]])
        return point_normals(smoothed, t)


def point_normals(v, t):
    face = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    n = np.zeros_like(v)
    for k in range(3):
        np.add.at(n, t[:, k], face)
    return unit(n)


def triangles(faces):
    """Splits quads and gives every pair of point and texture place its own number."""
    flat = faces.reshape(-1, 2)
    pairs, back = np.unique(flat, axis=0, return_inverse=True)
    back = back.reshape(-1, 4)
    idx = np.concatenate([back[:, [0, 1, 2]], back[:, [0, 2, 3]]])
    idx = idx[(idx[:, 0] != idx[:, 1]) & (idx[:, 1] != idx[:, 2]) & (idx[:, 0] != idx[:, 2])]
    return pairs[:, 0], pairs[:, 1], idx


base, base_uv, base_faces = read_obj(MH / "base.obj", "body")
eye_obj, eye_uv, eye_faces = read_obj(MH / "eye.obj")
male = base.copy()
for part in ("caucasian-male-young", "universal-male-young-averagemuscle-averageweight"):
    add_target(male, part, 1)
eye_height = fit(MH / "eye.mhclo", male)[:, 1].mean()
middle_uv = base_uv[base_faces[..., 1]].mean(1)
middle_at = male[base_faces[..., 0]].mean(1)
is_head = (middle_uv[:, 0] > 0.63) & (middle_uv[:, 1] > 0.15) & (middle_uv[:, 1] < 0.86) & (middle_at[:, 1] > eye_height - 2.35) & (np.abs(middle_at[:, 0]) < 1.6)
face = Skin(base_faces[is_head], base_uv, len(base))
eyeball = Skin(eye_faces, eye_uv, len(eye_obj))


def head_points(person):
    points = base.copy()
    for name, amount in person["shape"].items():
        add_target(points, name, amount)
    sex = "female" if person.get("female") else "male"
    add_target(points, f"universal-{sex}-young-averagemuscle-averageweight", 1)
    add_target(points, "mouth-corner-puller", person.get("smile", 0.7))
    return points


def placer(points):
    """Moves a head so that its eyes are where the rider's are, and makes it no bigger than hats allow."""
    eyes = fit(MH / "eye.mhclo", points)
    origin = np.array([0, eyes[:, 1].mean(), eyes[:, 2].max()])

    def place(p, scale=1.0):
        return (p - origin) * TO_GAME * SQUEEZE * scale + EYES_AT - HEAD

    skull = place(face.positions(points))
    skull = skull[skull[:, 1] > 0.17]
    limit = min(0.0695 / np.abs(skull[:, 0]).max(), 0.091 / skull[:, 2].max(), (0.243 - 0.14) / (skull[:, 1].max() - 0.14))
    size = float(np.clip(limit, 0.86, 1.03))
    # grow around the eyes
    return lambda p: (p - origin) * TO_GAME * SQUEEZE * size + EYES_AT - HEAD


def neck_width(points):
    """Half the width of the neck just under the jaw."""
    eyes = fit(MH / "eye.mhclo", points)[:, 1].mean()
    at = points[np.unique(base_faces[..., 0])]
    return np.abs(at[(np.abs(at[:, 1] - eyes + 1.55) < 0.12) & (np.abs(at[:, 0]) < 1), 0]).max()


def flatten_ears(v):
    out = v.copy()
    over = np.maximum(np.abs(out[:, 0]) - 0.070, 0)
    out[:, 0] -= np.sign(out[:, 0]) * over * 0.45
    # the edge under the ears goes into the neck
    low = (1 - smooth(0.045, 0.085, out[:, 1])) * smooth(-0.05, -0.02, out[:, 2])
    out[:, 0] *= 1 - 0.2 * low
    out[:, 2] = np.where(out[:, 2] > 0.02, out[:, 2] - (out[:, 2] - 0.02) * 0.5 * low, out[:, 2])
    return out


# --- hands ------------------------------------------------------------------------------------------------------

SKELETON = json.load(open(MH / "default.mhskel"))
WEIGHTS = json.load(open(MH / "default_weights.mhw"))["weights"]
FINGERS = [[f"finger{f}-{j}.L" for j in (1, 2, 3)] for f in (1, 2, 3, 4, 5)]
# how far each joint of thumb, index, middle, ring and little finger bends, in degrees
GRASPS = {
    "relaxed": [(12, 10, 12), (18, 24, 14), (24, 28, 16), (28, 30, 18), (32, 32, 18)],
    "mug": [(22, 18, 14), (52, 48, 30), (54, 50, 32), (55, 50, 32), (56, 50, 32)],
    "open": [(2, 4, 4), (4, 7, 5), (5, 8, 5), (6, 9, 6), (7, 10, 6)],
}


def make_hands(points):
    """A right and a left hand as they hang from the hand bones, in three grasps."""
    from scipy.spatial.transform import Rotation

    joints = {k: base[v].mean(0) for k, v in SKELETON["joints"].items()}
    # joints are given by little cubes in the base mesh, so measure them where the hand really is
    joint = lambda bone, end="head": joints[SKELETON["bones"][bone][end]]
    weight = {}
    for bone, pairs in WEIGHTS.items():
        if bone.endswith(".L") and ("finger" in bone or "metacarpal" in bone or "wrist" in bone or "lowerarm02" in bone):
            w = np.zeros(len(base))
            for i, amount in pairs:
                w[i] = amount
            weight[bone] = w
    hand_share = sum(w for b, w in weight.items() if "lowerarm" not in b)
    wrist = joint("wrist.L")
    fingers_way = unit(joint("finger3-1.L") - wrist)
    in_hand = (hand_share[base_faces[..., 0]] > 0.02).all(1) & (base[base_faces[..., 0]][..., 0] > 0).all(1)
    along = ((base[base_faces[..., 0]].mean(1) - wrist) * fingers_way).sum(1)
    in_hand &= along > -0.32
    skin = Skin(base_faces[in_hand], base_uv, len(base))

    # axes of the flat hand: to the fingertips, to the thumb, out of the back
    to_index, to_little = joint("finger2-1.L"), joint("finger5-1.L")
    back = unit(np.cross(to_index - wrist, to_little - wrist))
    thumbwards = unit(to_index - to_little - fingers_way * ((to_index - to_little) @ fingers_way))
    back = unit(np.cross(fingers_way, thumbwards))
    palm_side = joint("finger1-3.L") - wrist
    if back @ palm_side > 0:  # the thumb sits a little to the palm side
        back = -back

    shapes = {}
    for grasp, bends in GRASPS.items():
        turned = {b: (Rotation.identity(), np.zeros(3)) for b in weight}
        for finger, angles in zip(FINGERS, bends):
            whole, shift = Rotation.identity(), np.zeros(3)
            for bone, angle in zip(finger, angles):
                pivot = joint(bone)
                bone_way = unit(joint(bone, "tail") - pivot)
                axis = unit(np.cross(back, bone_way))
                if finger is FINGERS[0]:
                    axis = unit(axis * 0.55 + fingers_way * 0.2 + back * -0.75 * np.sign(np.cross(back, bone_way) @ fingers_way or 1) * 0)
                turn = Rotation.from_rotvec(axis * np.radians(angle))
                # bend towards the palm
                if (turn.apply(bone_way) - bone_way) @ back > 0:
                    turn = turn.inv()
                here = whole.apply(pivot) + shift
                world_turn = whole * turn * whole.inv()
                shift = here + world_turn.apply(shift - here)
                whole = world_turn * whole
                turned[bone] = (whole, shift)
        out, total = np.zeros_like(base), np.zeros(len(base))
        for bone, w in weight.items():
            whole, shift = turned[bone]
            on = w > 0
            out[on] += w[on, None] * (whole.apply(base[on]) + shift)
            total += w
        posed = np.where(total[:, None] > 0, out / np.maximum(total, 1e-9)[:, None], base)
        shapes[grasp] = skin.positions(posed)
    meshes = {}
    photo = np.asarray(Image.open(MH / "young_lightskinned_female_diffuse2.png").convert("L")).astype(float)
    photo = nd.gaussian_filter(photo, 2)
    h, w = photo.shape
    tone = photo[np.clip(((1 - skin.uv[:, 1]) * h).astype(int), 0, h - 1), np.clip((skin.uv[:, 0] * w).astype(int), 0, w - 1)]
    tone = tone / np.median(tone)
    for side, out_way in (("R", 1), ("L", -1)):
        arm = unit(BONES["hand" + side] - BONES["fore" + side])
        inwards = np.array([-out_way, 0, 0.0])
        inwards = unit(inwards - arm * (inwards @ arm))
        forwards = np.array([0, 0, -1.0])
        forwards = unit(forwards - arm * (forwards @ arm) - inwards * (forwards @ inwards))
        place = {}
        for grasp, v in shapes.items():
            q = v - wrist
            place[grasp] = ((q @ fingers_way)[:, None] * arm + (q @ thumbwards)[:, None] * forwards + (q @ back)[:, None] * -inwards) * 0.1 * 0.97 - arm * 0.004
        flipped = np.linalg.det(np.stack([arm, forwards, -inwards])) * np.linalg.det(np.stack([fingers_way, thumbwards, back])) < 0
        idx = skin.idx[:, ::-1] if flipped else skin.idx
        quads = skin.quads[:, ::-1] if flipped else skin.quads
        t = np.concatenate([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]])
        mesh = dict(POSITION=place["relaxed"][skin.point], NORMAL=point_normals(place["relaxed"], t)[skin.point], idx=idx, COLOR_0=np.repeat(np.clip(tone, 0.5, 1.4)[:, None], 3, 1))
        for grasp in ("mug", "open"):
            mesh["_" + grasp.upper()] = (place[grasp] - place["relaxed"])[skin.point]
        meshes["hand" + side] = mesh
        print("hand", side, len(skin.point), len(idx), place["relaxed"].min(0).round(3), place["relaxed"].max(0).round(3))
    return meshes


# --- pictures ---------------------------------------------------------------------------------------------------

SIZE = (800, 1504)
rng = np.random.default_rng(5)


def crop_head(image):
    w = image.size[0]
    (u0, v0), (u1, v1) = CROP
    return image.crop([int(x * w) for x in (u0, 1 - v1, u1, 1 - v0)]).resize(SIZE, 3)


def texture_map(values, uv):
    """Spreads numbers known at the points of the head over the whole texture."""
    w, h = SIZE
    y, x = np.mgrid[0:h:4, 0:w:4]
    spread = LinearNDInterpolator(uv, values, fill_value=9)(np.stack([(x + 0.5) / w, 1 - (y + 0.5) / h], -1))
    return np.stack([np.asarray(Image.fromarray(spread[..., i].astype("f4")).resize(SIZE, 2)) for i in range(spread.shape[-1])], -1)


def paint_skin(person, place_of):
    a = np.asarray(crop_head(Image.open(MH / f"{person['skin']}.png").convert("RGB"))).astype(float) / 255
    a[1240:, 735:] = np.median(a[1100:1230, 700:].reshape(-1, 3), 0)  # the maker's name, next to the skin
    a *= np.array(person.get("tone", (1, 1, 1)))
    x, y, z = place_of[..., 0], place_of[..., 1], place_of[..., 2]  # from between the eyes
    h, w = x.shape
    grain = nd.gaussian_filter(rng.standard_normal((h, w)), 0.6)
    grain /= grain.std()
    patches = nd.gaussian_filter(rng.standard_normal((h, w)), 26)
    patches /= patches.std()
    red = nd.gaussian_filter((a[..., 0] - a[..., 1]) / (a.sum(-1) + 1e-3), 3)
    round_mouth = (np.abs(x) < 0.034) & (np.abs(y + 0.074) < 0.03) & (z < 0)
    usual = np.median(red[round_mouth])
    lips = smooth(0.25, 0.7, (red - usual) / (np.percentile(red[round_mouth], 97) - usual)) * round_mouth
    if person.get("beard"):
        line = -0.050 + 0.046 * smooth(0.028, 0.064, np.abs(x))
        below_nose = smooth(-0.046, -0.053, y)
        beard = np.where(np.abs(x) < 0.03, below_nose, smooth(0.004, -0.018, y - line)) * smooth(0.075, 0.05, z) * (1 - lips) * (np.abs(x) < 0.2)
        beard = nd.gaussian_filter(beard, 4) * np.clip(0.9 + 0.16 * patches, 0, 1) * person["beard"]
        hairs = np.clip(0.72 + 0.34 * grain, 0.25, 1.15)
        colour = np.array([0.62, 0.57, 0.52] if person.get("grey") else [0.16, 0.12, 0.10])
        cover = np.clip(beard * hairs, 0, 0.92)[..., None]
        a = a * (1 - cover) + colour * (0.75 + 0.35 * np.clip(grain, -1, 1.5)[..., None] * 0.6) * cover
    flush = np.exp(-(((np.abs(x) - 0.034) / 0.017) ** 2 + ((y + 0.034) / 0.016) ** 2)) + 0.8 * np.exp(-((x / 0.012) ** 2 + ((y + 0.038) / 0.013) ** 2)) * (z < 0)
    a *= 1 - np.clip(flush, 0, 1)[..., None] * np.array([0, 0.085, 0.065]) * person.get("flush", 0)
    if person.get("freckles"):
        dots = nd.gaussian_filter((rng.random((h, w)) > 0.9965).astype(float), 1.5)
        dots /= dots.max()
        where = np.exp(-((np.abs(x) - 0.022) / 0.028) ** 2 - ((y + 0.026) / 0.020) ** 2) * (z < 0.01)
        a *= 1 - (np.clip(dots * 2.2, 0, 1) * where * 0.8)[..., None] * np.array([0.22, 0.38, 0.45])
    # two plain corners for the inside of the mouth: dark, and teeth
    a[-24:, :24] = [0.13, 0.035, 0.035]
    a[-24:, 24:48] = [0.80, 0.76, 0.70]
    Image.fromarray((np.clip(a, 0, 1) * 255).astype("u1")).save(ASSETS / f"people/{person['name']}.webp", quality=84)
    cheek = (np.abs(np.abs(x) - 0.035) < 0.012) & (np.abs(y + 0.035) < 0.012) & (z < 0.02)
    return a[cheek].mean(0)


def paint_hair(person):
    """Brightness of the strands and their cover; the colour is chosen in the game."""
    image = Image.open(MH / f"{person['hair_map']}.png").convert("RGBA")
    a = np.asarray(image).astype(float) / 255
    if person["hair"] in ("long01", "braid01") and a[..., 3].min() > 0.9:
        a[..., 3] = smooth(0.02, 0.10, a[..., :3].max(-1))
    light = a[..., :3] @ [0.3, 0.59, 0.11]
    solid = a[..., 3] > 0.5
    # drop slow changes in brightness (painted roots and shine), keep the strands
    size = light.shape[0] / 1024
    blur = lambda q: nd.gaussian_filter(q, 26 * size)
    local = blur(light * solid) / (blur(solid.astype(float)) + 1e-3)
    detail = np.where(solid, light / (local + 0.02), 1)
    detail = np.clip(0.5 * detail**0.8, 0, 1)
    out = np.dstack([detail, detail, detail, a[..., 3]])
    edge = 768 if person["hair"] in ("bob01", "ponytail01", "afro01") else 640
    Image.fromarray((np.clip(out, 0, 1) * 255).astype("u1"), "RGBA").resize((edge, edge), 3).save(ASSETS / f"people/{person['hair']}.webp", quality=82, exact=True)


# --- the inside of the mouth ------------------------------------------------------------------------------------


def mouth_inside(points, place):
    """A dark hollow behind the lips with a row of upper teeth."""
    moved = points.copy()
    add_target(moved, "mouth-open", 1)
    shift = np.abs(moved - points).sum(1)
    # the corner of the lips that moves most is near the middle of the lower lip
    low = place(points[[int(np.argmax(shift * (np.abs(points[:, 0]) < 0.15) * (points[:, 2] > 0)))]])[0]
    dark, teeth = [0.012, 0.006], [0.044, 0.006]
    v, uv, idx = [], [], []

    def strip(y0, y1, depth, width, place_uv):
        first, steps = len(v), 8
        for i in range(steps + 1):
            t = i / steps * 2 - 1
            for y in (y0, y1):
                v.append([low[0] + t * width, y, low[2] + depth + 0.016 * t * t])
                uv.append(place_uv)
        for i in range(steps):
            a = first + i * 2
            idx.extend([[a, a + 1, a + 2], [a + 1, a + 3, a + 2], [a, a + 2, a + 1], [a + 1, a + 2, a + 3]])

    strip(low[1] - 0.022, low[1] + 0.022, 0.017, 0.021, dark)
    strip(low[1] + 0.0045, low[1] + 0.013, 0.0115, 0.017, teeth)
    return np.array(v), np.array(uv), np.array(idx), low


# --- put it together --------------------------------------------------------------------------------------------

(ASSETS / "people").mkdir(exist_ok=True)
meshes, looks = {}, []
hero_uv = (face.uv - CROP[0]) / (CROP[1] - CROP[0])
for person in PEOPLE:
    name = person["name"]
    points = head_points(person)
    place = placer(points)
    smoothed = flatten_ears(place(face.positions(points)))
    normals = face.normals(smoothed)
    mv, muv, midx, lips = mouth_inside(points, place)
    n = len(face.point)
    if not looks:
        meshes["face"] = dict(TEXCOORD_0=np.concatenate([hero_uv, muv]), idx=np.concatenate([face.idx, midx + n]))
        # expressions are measured once and shared
        for expression, targets in EXPRESSIONS.items():
            moved = points.copy()
            for target in targets:
                add_target(moved, target, 1)
            delta = (flatten_ears(place(face.positions(moved))) - smoothed)[face.point]
            meshes["face"]["_" + expression.upper()] = np.concatenate([delta, np.zeros((len(mv), 3))])
            if expression == "blink":
                lashes_closed = moved
    meshes["face_" + name] = dict(POSITION=np.concatenate([smoothed[face.point], mv]), NORMAL=np.concatenate([normals[face.point], np.tile([0, 0, -1.0], (len(mv), 1))]), idx=np.zeros((1, 3), int))

    eyes = place(eyeball.positions(fit(MH / "eye.mhclo", points)))
    meshes["eyes_" + name] = dict(POSITION=eyes[eyeball.point], NORMAL=eyeball.normals(eyes)[eyeball.point], TEXCOORD_0=eyeball.uv, idx=eyeball.idx)

    # brows and lashes share one picture, side by side
    parts = []
    for k, (folder, half) in enumerate((("eyebrow002" if person.get("female") else "eyebrow012", 0), ("eyelashes01", 1))):
        _, uv, faces = read_obj(MH / f"{folder}.obj")
        point, where, idx = triangles(faces)
        v = place(fit(MH / f"{folder}.mhclo", points)) + [0, 0, -0.0006]
        closed = points.copy()
        for target in EXPRESSIONS["blink"]:
            add_target(closed, target, 1)
        shut = place(fit(MH / f"{folder}.mhclo", closed)) + [0, 0, -0.0006]
        parts.append((v[point], point_normals(v[point], idx), np.stack([(uv[where][:, 0] + half) / 2, uv[where][:, 1]], 1), idx, (shut - v)[point]))
    offset = len(parts[0][0])
    meshes["brow_" + name] = dict(POSITION=np.concatenate([p[0] for p in parts]), NORMAL=np.concatenate([p[1] for p in parts]), TEXCOORD_0=np.concatenate([p[2] for p in parts]), _BLINK=np.concatenate([p[4] for p in parts]), idx=np.concatenate([parts[0][3], parts[1][3] + offset]))

    _, uv, faces = read_obj(MH / f"{person['hair']}.obj")
    point, where, idx = triangles(faces)
    v = place(fit(MH / f"{person['hair']}.mhclo", points))
    if "trim" in person:  # a straight cut
        idx = idx[(v[point][idx][..., 1] > person["trim"]).all(1)]
    centre = np.array([0, 0.15, -0.01])
    n_hair = point_normals(v[point], idx)
    # cards seen from the side should still be lit like the whole head
    n_hair *= np.sign((n_hair * (v[point] - centre)).sum(1, keepdims=True) + 1e-9)
    n_hair = unit(n_hair + 0.8 * unit(v[point] - centre))
    meshes["hair_" + name] = dict(POSITION=v[point], NORMAL=n_hair, TEXCOORD_0=uv[where], idx=idx)

    between = place(np.array([[0, fit(MH / "eye.mhclo", points)[:, 1].mean(), fit(MH / "eye.mhclo", points)[:, 2].max()]]))[0]
    colour = paint_skin(person, texture_map((smoothed[face.point] - between), hero_uv))
    paint_hair(person)
    looks.append(dict(name=name, hair=person["hair"], skin=[round(float(x), 4) for x in colour], neck=round(float(np.clip(neck_width(points) / neck_width(male), 0.72, 1.05)), 3)))
    print(name, "head", smoothed.min(0).round(3), smoothed.max(0).round(3), "hair", v.min(0).round(3), v.max(0).round(3), len(idx), "neck", looks[-1]["neck"], "lips", lips.round(3))

meshes |= make_hands(base)
for sex, brow in (("f", "eyebrow002"), ("m", "eyebrow012")):
    sheet = Image.new("RGBA", (1024, 512))
    for i, picture in enumerate((brow, "eyelashes01")):
        sheet.paste(Image.open(MH / f"{picture}.png").convert("RGBA").resize((512, 512), 3), (512 * i, 0))
    sheet.resize((512, 256), 3).save(ASSETS / f"people/brows_{sex}.webp", quality=86, exact=True)
for colour in ("blue", "green", "brownlight"):
    Image.open(MH / f"{colour}_eye.png").convert("RGB").resize((256, 256), 3).save(ASSETS / f"people/eye_{colour}.webp", quality=86)
glb.write(ASSETS / "people.glb", meshes, small=True)
json.dump(looks, open(PROJECT / "src/people/looks.json", "w"), indent=1)
print("face", len(meshes["face"]["idx"]), "triangles,", len(face.point), "points")
