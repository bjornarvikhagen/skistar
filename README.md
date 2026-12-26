# ski$tar

A sunny 3D downhill skiing game about style and flow. Runs in the browser.

    npm install
    npm run dev

## Your song

Any audio file in this folder or in `music/` plays automatically (`music/` wins). You can also drop one onto the
game window. The game finds the beat itself. Songs are ignored by git and left out of builds; use
`WITH_MUSIC=1 npm run build` to include them in a build for yourself.

## Controls

| Key | On snow | In the air |
| --- | --- | --- |
| Left, Right (A, D) | carve | spin |
| Up (W) | tuck | front flip |
| Down (S) | brake | back flip |
| Space | hold, then release to jump | |
| Shift (X) | | grab |

Let go before you land: the skier opens up and squares off by themselves. Over-rotate, clip a tree or land sideways and
you tumble. Press Space during a fall to get up sooner.

P or Esc pauses, R starts over, M mutes. Gamepads work too.

## How it fits together

- `src/world`: track shape, snow, forest, props, sky and mountains. Tracks are defined in `src/world/track.ts`.
- `src/skier`: skeleton and poses, ski physics, falls (`ragdoll.ts`), gear.
- `src/game`: scoring, camera, post-processing. `src/audio.ts`: music, beat finding, sound effects.
- `tools`: scripts that built everything in `public/assets` (Python 3 with `tools/requirements.txt`, Blender, ffmpeg).

## Credits

Trees, rocks, snow, bark, wood and skies are built from CC0 scans by [Poly Haven](https://polyhaven.com).
The mountains are the Lyngen Alps in Norway, from the [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)
elevation dataset. Norway terrain data © Kartverket; Europe terrain data produced using Copernicus data and information
funded by the European Union - EU-DEM layers.
The rider is adapted from ["Snowboarder 3D Scan - Artec 3D"](https://sketchfab.com/3d-models/72889fe1cc804fb697f6b6b806cceede)
by cimtech, licensed under [CC BY](https://creativecommons.org/licenses/by/4.0/): cut, reshaped, recoloured and rigged for this game.
Keep this credit if you share the game. Helmet, goggles, boots, gloves and pack are CC0 models from [Mint](https://mint.gg/free-3d-models).
The face is a CC0 model from [MakeHuman](http://www.makehumancommunity.org), not a real person.
Fonts: Anybody and Instrument Sans (SIL Open Font License).
