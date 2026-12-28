# The command line

```
npx --yes --allow-git=all github:NoahWright87/3d-to-2d <command>
```

Needs Node 22+ and Chrome (or Chromium). Set `CHROME_PATH` if it isn't found. The first run downloads and builds the
tool, which takes about 20 seconds.

For a script that must keep giving the same result, pin a commit:

```
npx --yes --allow-remote=all https://github.com/NoahWright87/3d-to-2d/archive/<commit>.tar.gz <command>
```

The `--allow-…` part lets this one command run a tool that isn't in npm's registry; npm 12 refuses otherwise. Pin with
the archive address, not `github:…#<commit>`: that fails in npm 10, which comes with Node 22. In a checkout, use
`node cli/3d-to-2d.mjs`.

`--help` lists every option.

## Making sheets

1. **See what is in the file.** Prints its size in metres, animations (name, seconds, whether they loop),
   materials and warnings as JSON.

   ```
   npx --yes --allow-git=all github:NoahWright87/3d-to-2d inspect hero.glb
   ```

2. **Render one animation** and look at the PNG.

   ```
   npx --yes --allow-git=all github:NoahWright87/3d-to-2d render hero.glb --clips Walk --out sprites
   ```

3. **Fix what is off** (table below), then render the rest: `--clips all`, or a list.

| What you see | Try |
|---|---|
| The model faces the wrong way | `--forward -z` (or `+x`, `-x`) |
| It is tiny or huge | `--height 1.8`: its real height in metres |
| The sprite is too big or small for the game | `--px-per-meter 64` |
| Animations need the same frame size | `--frame 128` on each |
| The character jumps back at each repeat | Leave `--root-motion` off (usual) |
| The last frame looks doubled, or is missing | `--loop` or `--once` |
| No outline wanted | `--outline 0 --crease 0` |

Animations in other files (Mixamo's, for example) must be for the same skeleton: bones are matched by name.

```
npx --yes --allow-git=all github:NoahWright87/3d-to-2d render hero.fbx --animations walk.fbx --animations run.fbx
```

## What you get

Per animation, `<model>_<animation>.png` and `.json`:

```json
{
  "name": "mannequin_Walk_Loop",
  "frameWidth": 120,
  "frameHeight": 184,
  "frames": 16,
  "columns": 16,
  "rows": 4,
  "fps": 12,
  "loop": true,
  "directions": [{ "angle": 0, "name": "e", "start": 0 }, { "angle": 90, "name": "s", "start": 16 }, …],
  "anchor": { "x": 60, "y": 148 },
  "pxPerMeter": 100,
  "pitch": 45
}
```

- Frames count along the rows. Direction `d` has frames `d.start` to `d.start + frames - 1`; each direction starts a new row.
- `angle` is clockwise from right, as in most 2D engines. Names are compass points on the screen: `s` faces the viewer.
- `anchor` is the pixel in each frame where the model stands. Put that on the character's position.
- Straight down (`--view top`) you usually need one direction only: turn the sprite in the game.

With `--paint` you also get `_bare.png` (paintable parts in grey) and `_mask.png` (how much of each pixel is
slot 1, 2 and 3, in red, green and blue). `paintSprite` in `src/core/paint.ts` puts the two together; copy it.

### Phaser

```js
// preload
this.load.json('walk', 'sprites/hero_Walk.json');
// once that has loaded
const s = this.cache.json.get('walk');
this.load.spritesheet('walk', 'sprites/hero_Walk.png', { frameWidth: s.frameWidth, frameHeight: s.frameHeight });
// create
for (const d of s.directions)
  this.anims.create({
    key: `walk-${d.name}`,
    frames: this.anims.generateFrameNumbers('walk', { start: d.start, end: d.start + s.frames - 1 }),
    frameRate: s.fps,
    repeat: s.loop ? -1 : 0,
  });
this.add.sprite(x, y, 'walk').setOrigin(s.anchor.x / s.frameWidth, s.anchor.y / s.frameHeight).play('walk-s');
```

## Props put together from models

`props <recipes.json> --out <dir>` makes one top-down PNG per prop, such as a table with chairs.
[examples/props.json](../examples/props.json) is a small one.

| Part field | Meaning |
|---|---|
| `model` | A path in this tool's `public/models`, or a file relative to the recipe |
| `x`, `y`, `w`, `h` | Its rectangle on the picture in px, from the top left. The model is stretched to fit |
| `height`, `base` | How tall it is and how far off the ground, in px |
| `turn` | Quarter turns |
| `pitch` | Degrees tipped toward the camera, to show its front |
| `tint`, `color` | `#rrggbb`: multiply its colors, or replace them |

A prop is `{ "w", "h", "parts" }`; `"topple": 6` also makes a strip of it falling over in 6 frames.

## Using it from another project

Keep the command in the project, commit the sprites it makes, and pin the version:

```json
"scripts": {
  "sprites": "npx --yes --allow-remote=all https://github.com/NoahWright87/3d-to-2d/archive/<commit>.tar.gz render art/hero.glb --clips all --out assets/hero"
}
```

Nothing from this tool ships with the game. Different graphics hardware can differ in a few pixels, so make the
sprites on one machine rather than on every build.

## Limits

- Animations only fit a model with the same bone names. There is no retargeting between different skeletons.
- Draco-compressed meshes and KTX2 textures don't open. Export without them.
- Materials are drawn matte with flat light: no reflections, shadows or glow.
- A sheet can be at most 16384 px on a side.
