"""Download the CC0 Poly Haven sources used to build public/assets.

usage: fetch_assets.py DEST
Each asset lands in its own folder, checksums verified, finished files skipped.
"""
import hashlib
import json
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

UA = {"User-Agent": "asset-fetch/1.0"}
SKIES = {"kloofendal_48d_partly_cloudy_puresky": "4k", "kloppenheim_06_puresky": "4k", "belfast_sunset_puresky": "4k"}
MODELS = {"fir_tree_01": ("blend", "1k"), "fir_sapling": ("gltf", "2k"), "boulder_01": ("gltf", "1k"),
          "rock_07": ("gltf", "1k"), "rock_09": ("gltf", "1k"), "rock_face_01": ("gltf", "1k"), "rock_face_02": ("gltf", "1k")}
TEXTURES = {"snow_02": "2k", "snow_01": "2k", "rock_face_03": "2k", "pine_bark": "1k", "wood_planks": "1k", "scuba_suede": "1k"}
MAPS = ("Diffuse", "nor_gl", "Rough", "Displacement")


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=300)


def files(asset):
    return json.load(get(f"https://api.polyhaven.com/files/{asset}"))


def plan(asset):
    j, out = files(asset), []
    if asset in SKIES:
        out.append((f"{asset}.hdr", j["hdri"][SKIES[asset]]["hdr"]))
    elif asset in MODELS:
        fmt, res = MODELS[asset]
        main = j[fmt][res][fmt]
        out.append((Path(main["url"]).name, main))
        out += list(main.get("include", {}).items())
    else:
        for m in MAPS:
            if m in j:
                f = j[m][TEXTURES[asset]]["jpg"]
                out.append((f"{m}.jpg", f))
    return [(asset, rel, f) for rel, f in out]


def fetch(root, job):
    asset, rel, f = job
    base = (root / asset).resolve()
    dst = (base / rel).resolve()
    if not dst.is_relative_to(base):
        raise ValueError(f"unsafe path {rel}")
    if dst.exists() and dst.stat().st_size == f["size"]:
        return 0
    dst.parent.mkdir(parents=True, exist_ok=True)
    h, tmp = hashlib.md5(), dst.with_name(dst.name + ".part")
    with get(f["url"]) as r, open(tmp, "wb") as o:
        while b := r.read(1 << 20):
            h.update(b)
            o.write(b)
    if h.hexdigest() != f["md5"]:
        raise ValueError(f"checksum mismatch: {asset}/{rel}")
    tmp.rename(dst)
    return f["size"]


if __name__ == "__main__":
    root = Path(sys.argv[1])
    with ThreadPoolExecutor(12) as ex:
        jobs = [j for p in ex.map(plan, [*SKIES, *MODELS, *TEXTURES]) for j in p]
        jobs.sort(key=lambda j: -j[2]["size"])
        total = sum(ex.map(lambda j: fetch(root, j), jobs))
    print(f"{len(jobs)} files, {total / 1e6:.0f} MB downloaded")
