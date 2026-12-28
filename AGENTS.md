# AGENTS.md

For AI agents (and people) **working on this repo**. To *use* the tool from another project, read
[public/llms.txt](public/llms.txt) and [docs/CLI.md](docs/CLI.md) instead.

A web page and a command line tool that turn 3D models into 2D sprite sheets. The command line runs the very same
page in a hidden Chrome, so both give the same picture.

## Rules

- **This repo is public. Never add a model, animation or texture unless its license lets anyone pass it on**
  (CC0, CC BY). Not Mixamo, not asset stores, not paid packs, not "free for games". Read
  [docs/ADDING-MODELS.md](docs/ADDING-MODELS.md) first; if in doubt, leave it out and say so. Don't widen the
  license list in `src/library/library.test.ts` to get a test to pass.
- **Other projects depend on the output.** Keep the sheet JSON (`src/converter/sheet.ts`), `pack.json`
  (`src/soldier/pack-format.ts`), option names and defaults working. If a change moves pixels, say so in the PR.
- **Every setting works in both places**: the page (`app.ts`) and the command line (`cli/3d-to-2d.mjs`), through
  `src/converter/settings.ts`. **Copy command** must give the same sheet.
- Errors tell people what to do next, in plain words.
- Keep `docs/`, `help.html` and `public/llms.txt` true when behavior changes.

## Where things are

```
src/core/       cameras and directions, the sprite renderer (outline, creases, masks), paint, timing
src/converter/  index.html: opening files, matching animations, settings, sheets, the page itself
src/soldier/    soldier.html: the soldier kit (docs/SOLDIER-KIT.md)
src/props/      pictures of props put together from models
src/library/    the built-in models and their licenses
public/models/  their files
cli/            the command line tool; browser.mjs builds the page when needed and opens it
test/           tests of the command line tool
examples/       inputs the docs and tests use
```

`window.convert3d` (`index.html?api`) and `window.soldierKit` (`soldier.html`) are what the command line calls.

## Before pushing

`npm run lint && npm test && npm run build && npm run test:cli`. For a visual change, also render something and
look at it. Tests can't tell whether a sprite looks right.

Pages: `.github/workflows/pages.yml` publishes `main` and a preview of every PR.
