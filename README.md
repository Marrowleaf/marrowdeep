# Marrowdeep

A pickaxe, a valley, and something humming under the stones.

An open-world mining game that starts medieval and ends on Mars:
dig, gather, craft and build your own place; grow a village; lay a railway
and automate the work with belts, drills and power; build an airship to the
sky islands; then a rocket to the Moon, and with what the Moon gives up,
a better rocket to Mars. No advert mechanics, no idle timers, no rivals.

**This build: the pilot valley.** One medieval starter valley — river,
forest, cliffs, a broken tower, standing stones, an old mine you can
actually dig through, and land hanging in the sky to the north.

## Play

Open `index.html` from any static host (GitHub Pages serves this repo
as-is, no build step). Locally: `python3 -m http.server` then open the page.
Saves live in the browser on your device; export/import in MENU → Save.

- **Phone:** left thumb anywhere moves (push right out to sprint), drag the right side to look, hold the big button to keep chopping, mining or digging. A ring shows what the button will do.
- **PC:** WASD, drag mouse to look, **E** use, **B** build, **R** rotate, **Shift** run.

Chop wood, build a campfire and forge, smelt copper and forge a better
pickaxe, raise a shelter with solid walls and a real door, put a waterwheel
saw on the river, hitch a hand cart, and dig into the old mine — depth and
the hum in the status line point the way. Take the humming crystal back to
the standing stones: attuning it lightens your pack, brightens the lantern
and unlocks the crystal lift frame, the first piece of the airship era.
Skills grow by doing. Weight slows you before it stops you, and digging is
never blocked by a full pack. The valley regrows out of sight, so it cannot
be stripped into a dead end. Machines queue jobs (x5, cancellable for a
refund) and work while you walk away; walls and roofs snap to foundations,
and anything nearby can be removed for its full materials back.

Models are placeholders on purpose in this phase: the game gets good first,
then every model gets redone.

## How it is built

Plain JavaScript + Three.js (vendored in `vendor/`, no CDN, no build step,
no external art — all geometry and painted textures are procedural).
Rough PS2 look on purpose: low-poly, muted painted textures, fog, blob
shadows, low internal resolution. That is also what makes a big world
possible on a phone.

| File | What |
| --- | --- |
| `js/data.js` | Items, recipes, machines, building pieces, skills, objectives, journal. All production is data: a machine is inputs → time → outputs. |
| `js/world.js` | The valley region: terrain, river, forest, ore, landmarks, sky islands. Regions are modules so the continent can stream in chunks. |
| `js/structures.js` | Building pieces, collision shapes, the diggable cave grid. |
| `js/main.js` | Engine, player, controls, systems, UI, save, test hooks (`window.__MD`). |
| `tests/playtest.py` | Headless playtest: chops, mines, smelts, builds, digs, saves, screenshots phone and desktop. |

## Where it grows

- **Factory era:** machines already queue jobs from data tables. Belts are
  just movers between machine inputs and outputs; drills are machines that
  eat a vein; power is a resource with wires; trains are carts on track you
  lay. None of it needs a rewrite.
- **Continent:** more region modules like `world.js`, loaded in chunks
  around the player, fog hiding the seams. Forest, coast, frost north,
  volcano, badlands, caves to the Core.
- **Sky and planets:** sky islands, Moon and Mars are separate streamed
  worlds using the same player, building and machine systems, with oxygen,
  power and base camps. Humming crystal lifts the airship; Moon materials
  gate the Mars rocket. Real-life logic throughout: trains only go where
  track goes.
- **Life:** village workers, quests, weather, climbing and mounts,
  cloud saves or multiplayer only if a server ever joins the picture —
  GitHub Pages is static and single-player fits it perfectly.

## Updating

Edit, run the playtest, push. GitHub Pages redeploys from the repo root.
Keep the phone screen calm: mostly game, one objective, everything else
behind MENU.
