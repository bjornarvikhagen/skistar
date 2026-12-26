"""Puts all models on one shared picture, and shrinks the textures of walls, floor and cloth.

python 2_pack.py SOURCES PARTS PROJECT     (after 1_models.py; needs numpy and Pillow)

Pictures ending in _nrm hold the tilt in red and green, and in blue how rough the surface is. In things_nrm blue holds
two things: below half is roughness, above half is roughness of bare metal.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

sys.path.insert(0, str(Path(__file__).parent.parent / "rider"))
import glb  # noqa: E402

SOURCES, PARTS, PROJECT = (Path(a) for a in sys.argv[1:4])
OUT = PROJECT / "public/assets/lodge"
WIDTH, HEIGHT = 2048, 1536
# models that get a large square on the picture; the others get a quarter of that
LARGE = ("wine_barrel", "wooden_stool", "Rockingchair", "mid_century", "throw_pillows", "wicker", "hanging_industrial")
SURFACES = {
    "brown_planks_09": "planks", "wood_plank_wall": "cladding", "wood_floor_worn": "floor", "rustic_stone_wall_02": "stone",
    "rough_wood": "beam", "coated_pine": "pine", "brown_leather": "leather", "curly_teddy_natural": "fur",
}  # fmt: skip

# the average colour each should have (linear), so that all wood looks like it grew in the same forest
TONES = {
    "planks": (0.44, 0.31, 0.185), "cladding": (0.17, 0.088, 0.048), "floor": (0.34, 0.2, 0.105), "beam": (0.25, 0.15, 0.082),
    "pine": (0.46, 0.27, 0.155), "leather": (0.2, 0.088, 0.036), "fur": (0.8, 0.75, 0.67),
}  # fmt: skip


def picture(path, size):
    return np.asarray(Image.open(path).convert("RGB").resize((size, size), Image.LANCZOS)).astype(np.uint8)


def without_stains(pixels):
    """Evens out large light and dark patches, which would show how often the picture repeats."""
    size = pixels.shape[0]
    grey = Image.fromarray(np.tile(pixels.mean(2), (3, 3)).astype(np.uint8)).filter(ImageFilter.GaussianBlur(size / 30))
    patches = np.asarray(grey).astype(float)[size : size * 2, size : size * 2, None]
    return (pixels * (patches.mean() / patches) ** 0.85).clip(0, 255).astype(np.uint8)


def toned(pixels, tone):
    """Keeps the pattern but moves the average colour to `tone`. Mostly from brightness, as some channels are empty."""
    linear = (pixels / 255.0) ** 2.2
    grey = linear @ [0.3, 0.55, 0.15]
    from_grey = (grey / grey.mean())[..., None] ** 0.9 * tone
    from_colour = linear * (np.array(tone) / linear.mean((0, 1)).clip(0.03))
    return ((from_grey * 0.6 + from_colour * 0.4).clip(0, 1) ** (1 / 2.2) * 255).round().astype(np.uint8)


def save(name, pixels, quality):
    Image.fromarray(pixels).save(OUT / f"{name}.webp", quality=quality, method=6, use_sharp_yuv=True)


def surfaces():
    for source, name in SURFACES.items():
        at = SOURCES / "tex" / source
        size = 512 if name in ("leather", "fur") else 1024
        tilt = picture(f"{at}_nrm.jpg", size).copy()
        tilt[..., 2] = picture(f"{at}_rough.jpg", size)[..., 0]
        colour = picture(f"{at}_col.jpg", size)
        if name == "planks":
            colour = without_stains(colour)
        save(f"{name}_col", toned(colour, TONES[name]) if name in TONES else colour, 82)
        save(f"{name}_nrm", tilt, 86)


def textures_of(model, material):
    """colour, tilt, and roughness (green) with metal (blue), as named in the model's own file"""
    doc = json.loads((SOURCES / model / f"{model}.gltf").read_text())
    m = next(m for m in doc["materials"] if m["name"] == material)
    uri = lambda t: SOURCES / model / doc["images"][doc["textures"][t["index"]]["source"]]["uri"]  # noqa: E731
    pbr = m["pbrMetallicRoughness"]
    return uri(pbr["baseColorTexture"]), uri(m["normalTexture"]), uri(pbr["metallicRoughnessTexture"])


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    surfaces()
    colour = np.zeros((HEIGHT, WIDTH, 3), np.uint8)
    tilt = np.zeros((HEIGHT, WIDTH, 3), np.uint8)
    paths = sorted(PARTS.glob("*.npz"))
    textured = [p for p in paths if p.stem.split("__")[0] not in ("jacket", "helmet")]
    large = [p for p in textured if p.stem.startswith(LARGE)]
    small = [p for p in textured if p not in large]
    squares = {}
    for i, p in enumerate(large):
        squares[p] = (i % 4 * 512, i // 4 * 512, 512)
    for i, p in enumerate(small):
        k = i + len(large) * 4  # quarters, in the order of the large squares
        x, y = k // 4 % 4 * 512, k // 16 * 512
        squares[p] = (x + k % 2 * 256, y + k // 2 % 2 * 256, 256)
    meshes = {}
    for p in paths:
        model, material = p.stem.split("__")
        part = dict(np.load(p))
        uv = part["uv"] * [1, -1] + [0, 1]  # Blender counts from the bottom
        if p in squares:
            x, y, size = squares[p]
            assert y + size <= HEIGHT, "the picture is full"
            col, nrm, orm = (picture(f, size) for f in textures_of(model, material))
            colour[y : y + size, x : x + size] = col
            rough = orm[..., 1].astype(int) // 2
            metal = orm[..., 2] > 128
            if (orm[..., 2] == orm[..., 1]).mean() > 0.9:  # a grey picture holds roughness only
                metal[:] = False
            tilt[y : y + size, x : x + size] = np.dstack([nrm[..., 0], nrm[..., 1], np.where(metal, 128 + rough, rough)])
            edge = 1.5 / size  # stay clear of the neighbours
            uv = (np.clip(uv, edge, 1 - edge) * size + [x, y]) / [WIDTH, HEIGHT]
        if model not in ("hanging_industrial_lamp", "jacket", "helmet"):
            lowest = min(np.load(q)["v"][:, 1].min() for q in paths if q.stem.split("__")[0] == model)
            part["v"][:, 1] -= lowest
        mesh = dict(POSITION=part["v"], NORMAL=part["n"], TEXCOORD_0=uv, idx=part["idx"])
        if model in meshes:  # two materials, one mesh now
            old = meshes[model]
            mesh["idx"] = mesh["idx"] + len(old["POSITION"])
            mesh = {k: np.concatenate([old[k], mesh[k]]) for k in mesh}
        meshes[model] = mesh
    save("things_col", colour, 86)
    save("things_nrm", tilt, 90)
    glb.write(OUT / "things.glb", meshes)
    print({k: len(m["idx"]) for k, m in meshes.items()})


main()
