# 3d-to-2d

Turn 3D models and their animations into 2D sprite sheets.

**[Open the converter](https://noahwright87.github.io/3d-to-2d/)** ·
[How to use it](https://noahwright87.github.io/3d-to-2d/help.html) ·
[Soldier kit](https://noahwright87.github.io/3d-to-2d/soldier.html)

- **Your own models and animations**: `.glb`, `.gltf` or `.fbx`, with animations in the same file or in others.
- **Any camera**: top-down, three-quarter, isometric, side, or any angle between; 1, 4, 8 or 16 directions.
- **Ready for a game engine**: a PNG and a small JSON file with frame size, count, speed and anchor.
- **Colors you change in the game**: give a material a color slot and get a mask too, for teams and skins.
- **Built-in models**: an animated mannequin, a posable soldier, furniture, vehicles and props.

The converter runs in your browser. Models you open are not uploaded.

## From the command line

For build scripts, other projects and AI agents. Needs Node 22+ and Chrome:

```
npx --yes --allow-git=all github:NoahWright87/3d-to-2d render hero.glb --clips Walk,Run --view isometric --directions 8 --out assets/hero
```

Set it up by hand on the web page, then press **Copy command** to get the same sheet from a script.

| Read | For |
|---|---|
| [help page](https://noahwright87.github.io/3d-to-2d/help.html) | Using the web page |
| [docs/CLI.md](docs/CLI.md) | The command line, the JSON format, loading sheets in a game |
| [docs/SOLDIER-KIT.md](docs/SOLDIER-KIT.md) | The posable soldier: gear, guns, armor, vehicles, baking them for a game |
| [docs/ADDING-MODELS.md](docs/ADDING-MODELS.md) | Adding a built-in model, and **which licenses are allowed** |
| [public/llms.txt](public/llms.txt) | AI agents using this tool from another project |
| [AGENTS.md](AGENTS.md) | Working on this repo |

## Working on it

```
npm install
npm run dev        # the web pages
npm test           # unit tests
npm run test:cli   # the command line tool, in a real Chrome
npm run lint && npm run build
```

## Licenses

The code is [BSD 2-Clause](LICENSE). The built-in models are CC0, by Quaternius, Kay Lousberg (KayKit) and
Kenney; each folder in `public/models/` has its license.
**This repo is public: only add files whose license lets anyone pass them on.** See
[docs/ADDING-MODELS.md](docs/ADDING-MODELS.md).
