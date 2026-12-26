# Building the rider

Run in an empty work folder, in this order (`blender -b -P file -- args` for the three Blender steps, 1, 5 and 6):

1. `1_dump.py snowboarder.glb raw.npz raw.png` reads the scan
2. `2_clean.py` welds, scales and turns it
3. `3_solid.py` makes it solid and cuts sleeves and head free at the narrowest seams
4. `4_body.py` widens the trousers, opens the sleeves, computes joint weights
5. `5_hard.py MODELS hard leather-work-gloves:7000 ski-boots:9000 black-ski-goggles:8000 ski-helmet:16000 laptop-backpack:9000`
6. `6_face.py MHDIR hard/face.npz` builds head, eyes, brows and lashes. MHDIR holds MakeHuman's `base.obj`, `caucasian-male-young.target`, `universal-male-young-averagemuscle-averageweight.target`, `mouth-corner-puller.target` (as `smile.target`), the low-poly eye (`eye.obj`, `eye.mhclo`, `brown_eye.png`) and, in `skin/`, `young_lightskinned_male_diffuse2.png`, `eyebrow001.*`, `eyelashes01.*`
7. `MH=MHDIR 7_assemble.py PROJECT` fits everything and writes `public/assets/rider.glb`, its textures and `src/skier/rig.json`
8. `8_details.py PROJECT` adds the neck and the hair to `rider.glb`, evens out dark specks from the scan, tucks the neck
   warmer in under the jacket and draws `locks.webp`, `creases.webp` and `pores.webp`. It needs numpy, scipy and Pillow
9. `9_people.py` builds everyone you meet in the village and the lodge; what it needs is at the top of the file

Each piece of kit has three textures: `_col` (colour), `_nrm` (small bumps) and `_orm` (green is roughness, blue is metal).
`glb.py` reads and writes the finished file.

Sources: "Snowboarder 3D Scan - Artec 3D" by cimtech on Sketchfab (CC BY), five CC0 models from mint.gg, and the CC0 base mesh and system assets of MakeHuman.
