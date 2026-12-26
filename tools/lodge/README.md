# The lodge's textures and small models

Everything comes from [Poly Haven](https://polyhaven.com) (CC0), 1k size. The results are in `public/assets/lodge`.

- Surfaces: brown_planks_09, wood_plank_wall, wood_floor_worn, rustic_stone_wall_02, rough_wood, coated_pine,
  brown_leather, curly_teddy_natural. Save each as `SOURCES/tex/NAME_col.jpg`, `NAME_nrm.jpg` (OpenGL) and `NAME_rough.jpg`.
- Models: the names at the top of `1_models.py`. Save each glTF with its files in `SOURCES/NAME/`.
- The jackets and helmets on the wall are cut from `public/assets/rider.glb`, see `tools/rider`.

```sh
blender -b --python-exit-code 1 -P tools/lodge/1_models.py -- SOURCES PARTS public/assets/rider.glb   # fewer triangles
python tools/lodge/2_pack.py SOURCES PARTS .                                                          # one shared picture
```

The second step needs numpy and Pillow.
