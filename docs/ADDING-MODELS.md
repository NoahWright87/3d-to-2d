# Adding a built-in model

## First: may it be here at all?

**This repo is public. Everything in it is handed to anyone who wants it.** "Free to use in your games" is not
enough: most such licenses forbid passing on the model itself.

| License | Here? |
|---|---|
| CC0, public domain | Yes |
| CC BY | Yes, with the credit it asks for |
| CC BY-SA, BY-NC, BY-ND | No: they put limits on what people make with it |
| Mixamo, Unity Asset Store, Fab, Sketchfab's standard license, paid packs | **No**, even if you bought them |
| "Free", "royalty-free", or nothing written | No, until the author says in writing that it may be redistributed |

This goes for models, animations, textures, and files made from them (converted, trimmed or merged copies). Also
skip real brands and logos, and characters from games and films.

**You can still use a model that may not be here.** Open it on the web page (it isn't uploaded), or keep it out of
git and give the command line its path. Whether you may publish the *sprites* is up to that license; many that
forbid sharing the model allow it. A project that is public has the same problem with the model files themselves.

If you aren't sure, leave it out.

## Then

1. Put the model and every file it refers to in `public/models/<pack>/`, with the license text beside it. Copy only
   what is used. Get it from the author's own page, and note the version.
2. In `src/library/library.json`, describe the pack (`work`, `by`, `license`, `url`, `evidence`: the license
   file, and `changes` if you changed anything) and list the model (`label`, `group`, `file`, `animations`).
3. `npm test`. It fails if a file belongs to no pack, a license isn't on the list, or a texture is missing.
   Only add to the test's list of licenses after reading the license itself.
4. `npm run dev`, open it from **Built-in models…** and check its size and which way it faces.
5. Credit the author in the README.

## Where the soldier's files came from

`quaternius/` holds the mannequin and animations from the free (Standard) edition of Quaternius's Universal
Animation Library, split in two and slimmed down, and `gear.glb`: a carbine, SMG and sniper rifle from the Ultimate
Gun Pack and a helmet from Ultimate Modular Men. All are CC0. The official site couldn't be reached when they
were added, so they came from copies at `github.com/Code430Packs/Art-Sources` (release `ual1-standard-v1`),
`github.com/sudarsan2507-hue/last_ligth` and `github.com/ncpawlak/streetlawgame`.
The library's paid edition (120+ animations) works with the converter, but its files must not be added here.
