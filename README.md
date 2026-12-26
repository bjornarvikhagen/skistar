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

`src/main.ts` starts the game. After that, `src/game/game.ts` is the place to begin reading: it holds the state, switches
screens and runs every frame.

| Folder | What is in it |
| --- | --- |
| `src/game` | the game itself, scoring (`run.ts`), cameras, controls, drawing (`view.ts`, `post.ts`) |
| `src/skier` | ski physics (`skier.ts`), falls (`fall.ts`, `ragdoll.ts`), skeleton and poses (`model.ts`, `rig.ts`), skin, hair and cloth (`materials.ts`), gear |
| `src/world` | track shape, snow, sky, mountains, spray and trails, with `forest/` and `props/` |
| `src/audio` | music, beat finding, sound effects |
| `src/ui` | `html.ts` has the pages, `ui.ts` makes them work, `style.css` |
| `tools` | scripts that built `public/assets` (Python 3 with `tools/requirements.txt`, Blender, ffmpeg) |

### Staying fast

- `pace.ts` learns how often the screen refreshes. `resolution.ts` then picks the sharpest picture that keeps up with it.
- `World.show` runs every frame: it leaves out rocks and mountains that are out of sight and simplifies what is far away.
- Many of the same thing (chairs, rocks, trees) belong in one `InstancedMesh`.

### Adding things

- **A track**: add an entry to `TRACKS` in `src/world/track.ts`. Menu, map and medals follow from it.
- **Gear**: add an entry to `GEAR` in `src/skier/gear.ts`. New ones go last, because saved gear is stored by position.
- **Something on the mountain**: write a builder in `src/world/props` that takes the `Site`, and call it in `props.ts`.
- **A trick**: `src/skier/skier.ts` detects it, `src/game/run.ts` names it and gives points.
- **A time of day**: `src/world/looks.ts` has the light, `public/assets/skies.json` what was measured from the photo.

### Checking your work

    npm run check         types, lint and formatting (npm run fix repairs most of it)
    npm test              plays the game in Chrome: menus, keyboard, gamepad, touch, gear, music
    npm run replay:save   records how the game plays and looks now
    npm run replay        plays it again and reports any difference

Use the replay when you tidy up: save before, compare after. Pictures that changed end up in `tests/.replay`. The tests
need Google Chrome; set `CHROME` if it is somewhere unusual.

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
