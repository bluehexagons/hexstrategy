# Architecture

[Documentation index](README.md) · [Development guide](development.md)

## Source map

| Code                                                                                    | Responsibility                                                      |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| [`index.html`](../index.html) and [`styles.css`](../src/styles.css)                     | Fullscreen board, HUD, inspector, and menus                         |
| [`main.ts`](../src/main.ts)                                                             | Input, camera commands, game loop, selection, and inspector updates |
| [`cell-activity.ts`](../src/cell-activity.ts)                                           | Per-hex event history and event descriptions                        |
| [`sound.ts`](../src/sound.ts) and [`sound-effects.ts`](../src/sound-effects.ts)         | Web Audio playback, camera mixing and procedural effect synthesis   |
| [`sound-controls.ts`](../src/sound-controls.ts) and [`ambience.ts`](../src/ambience.ts) | Audio preferences and input, stereo habitat and weather synthesis   |
| [`ambience-bank.ts`](../src/ambience-bank.ts)                                           | Stereo sample cache and background synthesis                        |
| [`ambience-worker.ts`](../src/ambience-worker.ts)                                       | Transfer of generated stereo samples to the game                    |
| [`mix-meter.ts`](../src/mix-meter.ts)                                                   | On-demand peak and RMS measurement                                  |
| [`menus.ts`](../src/menus.ts)                                                           | Title, pause, controls, specimen archive, and save flows            |
| [`simulation.ts`](../src/simulation.ts)                                                 | Seeded map and ecology, resources, forms, motes, and snapshots      |
| [`weather.ts`](../src/weather.ts)                                                       | Cloud patches, sunlight, rain, and evaporation                      |
| [`world-items.ts`](../src/world-items.ts)                                               | Item types and display names                                        |
| [`hex.ts`](../src/hex.ts) and [`noise.ts`](../src/noise.ts)                             | Coordinates, neighbors, seeded noise, and numeric helpers           |
| [`renderer.ts`](../src/renderer.ts) and [`specimen-art.ts`](../src/specimen-art.ts)     | Canvas rendering, camera geometry, picking, overview, and form art  |
| [`landscape.ts`](../src/landscape.ts) and [`ecology-art.ts`](../src/ecology-art.ts)     | Habitat geometry, contour lines and colony lighting                 |
| [`menu-art.ts`](../src/menu-art.ts)                                                     | Independent title garden, seed maps and animated specimen portraits |
| [`morphology.ts`](../src/morphology.ts)                                                 | Shared derivation of visible and behavioral traits                  |
| [`canvas-size.ts`](../src/canvas-size.ts)                                               | Canvas resize ordering and allocation                               |
| [`autosave.ts`](../src/autosave.ts)                                                     | Menu-aware autosave countdown                                       |
| [`saves.ts`](../src/saves.ts)                                                           | IndexedDB schema, slot summaries, and transactional save access     |

## Game lifecycle

`menus.ts` manages the title, loading, pause, save, and specimen screens. **New game** creates a
fresh simulation and resets the camera. Loading reconstructs the saved simulation and camera.
`main.ts` starts the frame loop when the game screen resumes. The game menu suspends the loop,
and returning to the board preserves the world clock’s own paused or running state.

## Time and simulation

The board is a fixed 96 × 64 hex grid. The map seed determines terrain, landmarks, and initial
conditions. Cell 3.3 in player coordinates is an authored void kept from the original prototype.
The inspector uses one-based `column.row` labels. Internally that same void has the zero-based key
`"2,2"`, and resource buffers use stable numeric cell indices.

`Simulation.advance` accumulates time in 250 ms ticks. The browser render loop draws between
ticks and interpolates some animations. Opening the game menu suspends the loop. The world-clock
control freezes the current fractional tick, including in saves. On resume, the clock
finishes that tick before starting the next one. A background tab
also stops advancing the world.

Each tick follows this order.

1. Advance weather and balance terrain resources, including infiltration, evaporation, and runoff.
2. Advance sources and distribute mature forms’ energy.
3. Advance form growth and record mature actions that are due.
4. Process world items, such as hatching, decay, and transport, then advance motes.
5. Resolve queued mature actions, including pulses, behaviors, and decay.

Newly transported litter starts decaying on the next tick. Resource diffusion reads the previous
cell values before writing the next values. Incoming runoff can soak in or move again on the
following tick. Pod drift chooses one claimant per destination before moving pods.

`Simulation.collectCells` is an explicit command that works between ticks, including while paused.
It collects one mature form per eligible hex, replaces it with a descendant, and leaves an imprint.
Selection can persist through maturity, collection, and decay. The saved phase value for mature
forms remains `ready`.

Mature gold forms resolve one reciprocal trade before their usual action. Both transfers
use the same amount, bounded by half of each resource difference. Neighbor order breaks
ties. A successful spread from a pulse or collection checks mature pollen donors adjacent to the
seed parent before mutation. The donor need not be adjacent to the destination. Recombination
retains the seed parent’s point count and random draw order.
A direct hybrid has an optional `pollenHue` on the form, copied by planting and retained in
snapshots. Absence indicates ordinary single-parent descent, including earlier saves.

The simulation holds its own seeded random state. Tests can inject a custom random source, and
such worlds cannot be saved. To replay an existing run, restore its starting snapshot and repeat
the same actions at the same ticks. Changing random draws or tick order can change the replay, so
check the affected interactions when changing either.

## Rendering and input

`BoardRenderer` projects the map through the camera and reuses terrain and scene data while it
remains valid. Animated forms and motes draw separately from the terrain backing layers. Viewport
culling limits board work, and the overview uses its own cached layers. Camera movement changes
the map projection. The page stays fullscreen without scrolling the board.

The board uses a backing buffer of roughly 4.2 million pixels at most. Large windows
can render below native resolution while camera and pointer coordinates stay in CSS pixels.
After a canvas context is restored, rebuild the terrain, weather, scene and overview caches
and request a frame even if the world clock is paused. The camera and simulation survive
the graphics reset. Canvas resizes shrink a dimension before enlarging the other,
and the menu releases its title buffers during play.

Moving forms interpolate from their previous hex during the tick of arrival. The renderer
checks those moves independently of the terrain cache so a flight can pass through the
viewport even if the destination is outside it. Reduced motion shows the destination
immediately.

The terrain cache includes a contour mesh across adjacent cell centers. The tick cache
holds colored colony light, roots and pooled water channels. Moving details draw only
at appropriate scales. Genome paths are cached by form identity. Decorative variation
uses coordinate hashes or analytic motion, never the simulation random stream.

The simulation and specimen painter both read `anatomyTraits` from `morphology.ts`.
The inherited shape points and genome determine canopy width, petal profile and antennae.
Their signed values select a visible specialization and scale the corresponding mature
behavior. These derived traits need no new save fields or random draws.

The title is a seeded, animated illustration with its own clock. It shares the specimen
painter with the board and collection. Menu animation stops during play, in hidden tabs
and with reduced motion. Save maps use the same pure `terrainAt` projection as world generation.
They depict terrain using only the seed from the summary index.

The simulation emits events through `Simulation.onEvent` for completed actions and ecology
changes. Events for maturity, hatching, mature pulses, landings, flux release and pollination
include the emitting form or newly formed hybrid as an optional fourth argument. The renderer
uses them for short-lived marks anchored to map coordinates. Event marks use
the display clock, including while the world clock is paused.
The renderer reserves separate bounded queues for primary and detail effects. Detail marks are
dimmed and appear at closer zoom levels. Resource arrows use separate tracks when a hex takes
in both energy and water.

The inspector's recent activity reads the same event stream before viewport culling. It keeps up
to five entries per affected hex, including both endpoints of transfers. Matching events in the
same tick are grouped. This history lasts for the current play session and resets when a world is
created or restored. The snapshot’s `activity` field holds legacy simulation messages. The
inspector reads its event history from `CellActivity`.

The renderer returns the position of a visible event relative to the viewport center and the
delay before its mark appears. Landing and splash sounds follow this delay unless reduced
motion is enabled.
`GameSound` uses this position to pan and attenuate sounds. It takes one prominent event
per frame across any catch-up ticks. It skips effects still on cooldown before ranking events
so a recently played sound cannot mask a different one. Maturity, hatching, pollination,
settlement and exchange have higher priority and can play during the longer rest between
routine events. Overlapping copies of the same effect get progressively softer.
A successful player command plays once for the whole selection and takes precedence over
its secondary events. Its stereo position averages the successful cells, including those outside
the viewport. Automatic activity fades to zero over the outer third of each half of the screen.
Commands retain at least half their gain. Both use logarithmic zoom between the camera limits.

The sound engine derives a voice only for the winning event or an archive preview. Behavior
selects the base timbre. Anatomy, growth, dormancy, metabolism and hue shift playback rate.
A hybrid also carries a partial tuned by pollen hue. The 24 most recently synthesized voice
buffers are cached separately from the standard effects. Voices require no extra saved state.

Short pitch sweeps and filtered noise are synthesized once per effect at the device sample rate.
Web Audio starts on user input and reuses those buffers. Interface sounds ignore camera zoom
and share a timer for both directions of each continuous gesture. During device startup,
only the latest input can play and it expires after 200 ms. Playback failures leave the
interface and frame loop running.

After each frame that advances the simulation, the renderer averages rainfall in the central
half of each viewport dimension, weighting weather patches by covered area. A fixed grid of
25 samples in that area tracks ridges, cloud cover, wet basins, surface water and sunlit fields.
Four cached stereo loops fade with those readings and zoom. They use different periods and
have their own playback slots separate from the eight short effects. Pausing fades them out.

A worker synthesizes the four stereo layers on first use and transfers each channel's sample
array to the main thread. Only the game can start playback. On browsers without worker
support, the game builds each layer locally as needed. A menu preview can request rain
immediately and schedules its own fade and stop.

Hiding the tab or muting stops active sounds and suspends the audio device. The mute and
quiet switches and four independent volume levels live in local storage when available.
Existing World volume preferences supply the initial Actions, Ecology and Ambience levels.
Quiet mode softens each channel and limits automatic cues to milestones at least 1.6 seconds
apart. Audio uses no simulation randomness and settings stay separate from world saves.

World statistics samples an analyser every 150 ms while the panel is visible. A side branch
from the shared output gain measures peak and RMS of the mono mix relative to digital full
scale. Closing the panel disconnects the analyser. Counters track effects skipped by timing
or priority separately from short sounds lost to the voice limit or a playback error.
They reset on a new or restored world.

Input and accessibility come through `main.ts`, which translates mouse, keyboard, pen, and touch
actions into camera or simulation commands. The renderer reads world state. The inspector explains
rules using the simulation’s status and interaction methods. Cell Actions uses the simulation’s
eligibility rules to count targets across the selection. Use the same eligibility rule for an
action and its board marker when the action calls for one.

Mouse selection samples the path between pointer events in board units, so a fast drag can select
intervening cells. A drag visits each cell once, including in toggle mode. A small movement threshold
distinguishes a right-click, which deselects, from a right-drag, which pans. Touch and pen contacts
use a separate movement threshold to distinguish taps from camera gestures.

Unit inspection follows a live form or mote between hexes. The view belongs to the client session
and leaves the simulation selection in place. **Select hex** targets the unit’s current location.
The inspector returns to the top when its target changes. A tracked unit keeps its scroll position
as it moves.

## Persistence

A save holds a detached `SimulationSnapshot` and the camera position. Restore regenerates terrain
from the seed and reapplies changing cell state, objects, forms, weather, selection, specimens,
the world-clock pause state, timers, and random state. Restore supplies defaults for older saves
that lack newer optional fields. Check `Simulation.snapshot` and `Simulation.restore` together when
changing persisted state.

Restore rejects an invalid cell count, tick accumulators, and counters. It clamps finite cell
energy and resonance values and keeps regenerated defaults for nonfinite values. Other optional
resource fields have their own bounds and defaults. These checks do not constitute full validation
of every nested object in a save.

The IndexedDB database is named `hexstrategy`. The `worlds` store uses slot 0 for the autosave
and slots 1–3 for manual saves. The database is at schema version 2 and individual records carry
format version 1. A compound index keeps slot listings from deserializing full snapshots. Slot
updates and deletes check the expected `savedAt` within the write transaction, so a second tab
cannot silently replace a newer save using an older listing.
The 30-second autosave timer counts while the board is active, including when the world clock is
paused. It pauses in menus and resets when entering a new or loaded world. Hiding the tab attempts
an autosave, while the world stops advancing. Blocked database upgrades release the menu and close
any late connection. Once the older tab releases the database, the player can retry the save list.
**Continue** chooses the newest save across all slots. Storage is scoped to the browser profile
and origin, including the scheme and port.

## Project origins

This game grew from a 2008–2011 Canvas prototype. The current design retains the timed simulation,
inherited silhouettes, specimen collection, and imprints. The old factory, enemy, and
pathfinding experiments informed energy sources, autonomous motes, and local movement.
