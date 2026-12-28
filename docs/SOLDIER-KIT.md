# Soldier kit

A posable soldier seen from straight above, with armor, guns, gear, vehicles, falls and blasts. Made for
[Army of One](https://github.com/NoahWright87/army-of-one). For any other model use the converter.

`soldier.html` shows him: pick a pose or animation, armor, gun and colors, then save the sprites.

## Baking for a game

The game keeps a JSON list of what it wants; the kit renders it into compact sheets.

```
npx --yes --allow-git=all github:NoahWright87/3d-to-2d soldier bake --config soldiers.json --out assets/soldiers
```

| Option | |
|---|---|
| `--only <a,b>` | These sheets only; the rest of `pack.json` is kept |
| `--preview <dir>` | Also save them in color, for looking at |
| `--points` | Only measure muzzles and joints again; takes seconds |

[examples/soldier-bake.json](../examples/soldier-bake.json) is a small list. Types and checks are in
`src/soldier/bake-config.ts`; a wrong name fails before anything renders, with the names that exist.

- **`fps`**, **`colors`** (per sheet, clear included, at most 32).
- **`moves`**: what he does, by a name you choose. `clip` is an animation, `pose` a held pose (default standing),
  `action` something done with the gun on top (`fire`, `reload`…). `loop` repeats. `pinned` keeps the chest where
  standing has it, so any legs fit under any arms. `aimed` notes the muzzle in each frame. `lying` is only the last
  moment of a clip, laid out along +x.
- **`sheets`**, by file name:

| `kind` | Has |
|---|---|
| `wear` | An `armor`'s `layers` (body, vest, helmet), each with its moves |
| `arms` | The arms with a `gun`, in one piece |
| `worn` | Extra gear that fits every armor |
| `falls` | Recorded ragdoll falls |
| `pieces` | The body in parts, for blasts |
| `dropped` | Guns on the ground |
| `vehicle` | Hulls with a rolling loop, guns with recoil, wrecks |

- **`expect`**: numbers your game has built in (`pxPerMeter`, action lengths…). The bake stops if the kit's changed.

### What comes out

`<sheet>.png` holds **color numbers**, not colors: grey `8 × n` is color `n`. `pack.json` holds, per sheet
(`src/soldier/pack-format.ts`):

| Field | |
|---|---|
| `palette` | Per color number: r, g, b, a, then how much of it is primary, secondary and tertiary paint |
| `frames` | x, y, w, h on the image, then where that goes: px right of and below the soldier |
| `sets` | `layer.move` → frame numbers. Equal frames are stored once |
| `muzzles`, `joints` | Px ahead and to the right |

So painting an army changes 32 numbers, not a whole image. Army of One's reader is
`src/render/soldier-pack/atlas.ts`.

## Looking at everything

`soldier render --out <dir>` writes every pose and armor in layers, plus `_all` (stacked) and `_whole` (drawn in one
go), and fails if the stack is missing parts. `--clips Walk_Loop,Roll` (or `all`) adds animations, `--actions` firing
and reloading. Each picture comes as `<name>.png` (painted), `bare_<name>.png` (paintable parts in grey) and
`mask_<name>.png` (primary, secondary, tertiary in red, green, blue).

## How it fits together

All in `src/soldier/`:

| What | Where |
|---|---|
| Poses: where feet, gun, chest and head go | `poses.ts` |
| Joints, hands on the gun, clothing | `rig.ts` |
| Animations, and what the gun does in each | `clips.ts` |
| Firing and reloading | `actions.ts` |
| Guns, helmets, vest kit, and what takes which color | `gear.ts` |
| Armor, leaves, extra gear | `armor.ts`, `leaves.ts`, `worn.ts` |
| Falls, and the ragdoll that records them | `deaths.ts`, `ragdoll.ts` |
| Vehicles | `vehicles.ts` |
| Layers and masks | `sprite-renderer.ts` |

- Everything is 100 px per metre and faces +x. Most poses fit 128 × 128; prone needs 256 × 256.
- Hands go to the grips each gun declares, so **a new gun needs no new pose**. Actions work for every gun too,
  because each says where its magazine is.
- The animation pack has no rifle animations: the rig keeps both hands on the gun and takes the rest of the body
  from the clip. The clip's `rifle` field says if the gun stays pointed ahead (`aim`) or moves with the chest (`carry`).
- `Go_Prone`, `Stand_Up` and `Crawl` are blended between our own poses.
- Layers are stacked in a fixed order that suits an upright soldier. For clips that turn him over (Roll, Death01,
  swimming) use the sheet of the whole soldier.
- **A new fall**: a line in `deaths.ts` (a shove per joint, and how long the legs hold), then list it in the config.

**Changing a pose, gun or action changes every game's next bake.** Games pin a version of this tool, so nothing
moves until they update the pin and bake again.
