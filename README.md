# ski$tar

A sunny 3D downhill skiing game about style and flow. Runs in the browser.

One mountain with three runs side by side, a chairlift up the middle and a lodge in the village. Ski down, change to
another run on the way, take the lift back up for the view, or take your skis off and go for a walk. Others ski here too:
they queue for the lift, and somebody always shares your chair.

    npm install
    npm run dev

## Multiplayer

Run `npm run multiplayer` on one computer. Everyone on the same Wi-Fi opens the **Network** address it prints.
Choose **Multiplayer → Create room** and share the invite or six-character code. Up to four people can ride together.
Pick a run or the lodge and click **Start together** when everyone is in the room.

Open the room again from pause to regroup. **Play freely** keeps you connected while you choose your own route.
See [multiplayer/README.md](multiplayer/README.md) for hosting and testing.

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

Let go to stop a spin. The skis stay the way you land them, so half a turn means skiing on backwards, and nothing turns
you back. A flip gets its feet down by itself. Over-rotate, clip a tree or land sideways and
you tumble. Press Space during a fall to get up sooner.

When you stop, buttons at the bottom of the screen show what you can do there:

| Key | |
| --- | --- |
| F | skis off, skis on, right where you stand, anywhere on the mountain. On the lift: jump off |
| W, A, S, D or arrows | run, or walk with Shift |
| W, A, S, D or arrows | on the lift: look around |
| E | ride the lift, talk to someone, use the map or the gear rack in the lodge. On the lift: see it with your own eyes |
| Space | on the lift: skip to the top. Otherwise stay on for the whole ride, about six minutes |

Every trip from the top is scored, for the run you spent most of it on. The result shows beside the game; you keep going.

P or Esc pauses, R starts over, M mutes. Gamepads work too: Y is E, B is F.

## How it fits together

`src/main.ts` starts the game. After that, `src/game/game.ts` is the place to begin reading: it holds the state, switches
screens and runs every frame.

| Folder | What is in it |
| --- | --- |
| `src/game` | the game itself, on skis (`game.ts`), on foot (`on-foot.ts`) and on the lift (`on-lift.ts`), scoring (`run.ts`), the people you meet (`crowd.ts`) and those who ski (`locals.ts`), cameras, controls, drawing (`view.ts`, `post.ts`) |
| `src/skier` | ski physics (`skier.ts`), falls (`fall.ts`, `ragdoll.ts`), skeleton and poses (`model.ts`, `rig.ts`), skin, hair and cloth (`materials.ts`), gear |
| `src/people` | walking, and everyone who isn't skiing: how they look, what they do and what they say |
| `src/world` | the mountain (`pistes.ts` has the numbers, `mountain.ts` the shape), snow, sky, peaks, spray and trails, with `forest/`, `props/` and `lodge/` |
| `src/audio` | music and beat finding, and the sounds: how each one is made (`samples.ts`) and mixed (`mixer.ts`). `src/game/foley.ts` decides when they play |
| `src/ui` | `html.ts` has the pages, `ui.ts` makes them work, `style.css` |
| `tools` | scripts that built `public/assets` (Python 3 with `tools/requirements.txt`, Blender, ffmpeg) |

### Staying fast

- `pace.ts` learns how often the screen refreshes. `resolution.ts` then picks the sharpest picture that keeps up with it,
  and settles on an even 60 frames a second when a faster screen is out of reach.
- `World.show` runs every frame: it leaves out rocks and mountains that are out of sight and simplifies what is far away.
- Many of the same thing (chairs, rocks, trees) belong in one `InstancedMesh`.

### Adding things

- **A run**: add an entry to `PISTES` in `src/world/pistes.ts`. Snow, trees, menu, maps and medals follow from it. Trails between
  runs are in `LINKS`.
- **Someone in the lodge or the village**: the lists at the top of `src/game/crowd.ts`. What they say is in `src/people/lines.ts`.
- **More or fewer skiers**: the numbers at the top of `src/game/locals.ts`.
- **Gear**: add an entry to `GEAR` in `src/skier/gear.ts`. New ones go last, because saved gear is stored by position.
- **Something on the mountain**: write a builder in `src/world/props` that takes the `Site`, and call it in `props.ts`.
- **A trick**: `src/skier/skier.ts` detects it, `src/game/run.ts` names it and gives points.
- **A time of day**: `src/world/looks.ts` has the light, `public/assets/skies.json` what was measured from the photo.

### Checking your work

    npm run check         types, lint and formatting (npm run fix repairs most of it)
    npm test              plays the game in Chrome: menus, skiing, walking, the lift, the map, gamepad, touch, gear, music
    npm run replay:save   records how the game plays and looks now
    npm run replay        plays it again and reports any difference

Use the replay when you tidy up: save before, compare after. Pictures that changed end up in `tests/.replay`. The tests
need Google Chrome; set `CHROME` if it is somewhere unusual.

## Credits

Trees, rocks, snow, bark, wood and skies, and the lodge with everything in it, are built from CC0 scans and models by
[Poly Haven](https://polyhaven.com) (the full list is in `tools/lodge/README.md`).
The mountains are the Lyngen Alps in Norway, from the [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)
elevation dataset. Norway terrain data © Kartverket; Europe terrain data produced using Copernicus data and information
funded by the European Union - EU-DEM layers.
The rider is adapted from ["Snowboarder 3D Scan - Artec 3D"](https://sketchfab.com/3d-models/72889fe1cc804fb697f6b6b806cceede)
by cimtech, licensed under [CC BY](https://creativecommons.org/licenses/by/4.0/): cut, reshaped, recoloured and rigged for this game.
Keep this credit if you share the game. Helmet, goggles, boots, gloves and pack are CC0 models from [Mint](https://mint.gg/free-3d-models).
The heads, hair and hands of everyone you meet, and the skier's face, are CC0 models from [MakeHuman](http://www.makehumancommunity.org), not real people.
Fonts: Anybody and Instrument Sans (SIL Open Font License).
