# Player field guide

[Quick start and play link](../README.md)

[Cell Actions](#work-with-a-cell) · [Navigation and inspection](#move-and-inspect) ·
[Forms](#habitats-and-forms) · [Weather and objects](#weather-and-objects) · [Saves](#keep-a-world)

Use ↑ and ↓ on the title or pause menu and press Enter to choose. Open **Controls** and expand a topic for help. Press Esc to go back.

Open **Controls → Sound effects** on the title or pause menu. Adjust a slider to hear a sample.

- **Actions** sets the level of commands such as Seed and Pulse.
- **Ecology** covers nearby events and specimen voices.
- **Ambience** controls wind, rain, water and grass.
- **Interface** covers menus, selection and camera controls. Its level stays steady as you zoom.

**Quiet mode** softens all four channels and skips routine activity, cursor movement and zoom
sounds. You can still hear your commands and milestones such as hatching. The speaker beside
**Controls** mutes everything without changing the sliders. Your browser remembers these
settings when storage is available.

Zoom in to hear hatching eggs, water transfers and the patter of rain near the center of the
board. Listen for stronger wind on cloudy ridges, flowing water in wet basins and grass
rustling in sunny fields. Zoom out for a quieter view. Pausing the world fades out the
environment. Each successful cell action makes one sound for the whole selection. It comes
from the center of the cells where the action succeeded. Nearby activity fades at the edges
of the screen.

Open **World statistics** at the upper left to see the sound mix. **Voices** counts short
sounds and **Layers** counts ambient loops. **Skipped** counts cues left out to space sounds
apart. **Dropped** counts short effects that hit the voice limit or failed to play. Both counts
restart when you open a world. **Peak** and **RMS** show the loudest sample and average signal
level in a recent slice of the mix. Values closer to 0 dB are louder. Silence reads −∞ dB.

## Work with a cell

Select one or more hexes to reveal **Cell Actions**. **Seed** adds a form. **Pulse** adds energy to
each target and its neighbors. Pulsing a source also releases a mote. **Clear** removes forms,
eggs, and imprints and deselects the hexes it clears. With several hexes selected, each action
shows how many it can affect. For example, **Collect 2/5** collects one mature specimen on each of
two eligible hexes.

A green bar shows the most advanced growing form in a hex, even if a mature form shares it.
Mature forms take on a bolder version of their inherited palette. A thin inset border marks hexes
with a mature form or a cache that can release energy. Select a hex with a mature form and choose
**Collect** or press **C** to leave an imprint and a successor with a mutated genome and shape. Collection also
works while the clock is paused and keeps the hexes selected.

A short outline closes around a newly selected hex. Seed scatters sparks, Collect draws them
upward, and Pulse sends a pair of rings across the grid. Watch for ripples when roamers land in a pool,
diamonds when a mote picks up a trait or a form lays an egg, and arrows when pods, litter, or
resources travel between hexes. Zoom in for quieter details such as mote feeding and salt
dissolving. With reduced motion enabled, the marks stay still until they disappear.

Open **Recent activity** in the inspector for a single habitat hex to see its last five entries,
newest first. Transfers show the other hex and the direction, and repeats in the same tick appear
together. The list can include events that happened offscreen. Activity starts fresh whenever you
start or load a world.

**Release cache** is available when a selected hex has an energy cache and room for its charge. The
action puts the stored energy into that hex immediately and sends a gold ripple across it. Energy
that cannot fit stays in the cache. Use the overview finder to locate an **Energy cache**.

**Menu → Specimens** keeps the latest 12 collected forms. Choose a specimen, select the cells where
you want copies, and use **Plant**. To cancel before planting, use the **×** beside the specimen
number. **Compare** shows that specimen’s living lineage by habitat, with form count, highest
generation, and mean dormancy. **Locate** centers the view on a relative.

Choose **Listen** to hear a collected form without planting it. Rooted forms make a hollow
wooden knock, roamers click and chirp, and flux forms shimmer. The same voices accompany
events such as hatching and maturity. Related forms often sound alike. A hybrid's voice
reflects its mixed traits and carries a second tone from its pollen donor.

While planting, **Find match** cycles through empty hexes beside mature partners.
Pink diamonds suggest pollen donors and blue rings suggest trade partners. Sites with
both come first. The inspector shows partner coordinates and the potential hybrid
before mutation. Use **Next match** to compare sites, then **Select hex** and **Plant**. Planting
still creates a copy. Its neighbors may move or die before it matures, and trades need
complementary resource surpluses.
You can plant away from the markers, too.

The inspector shows energy, hydration, local weather, objects, and the stages of any forms. Choose
**Inspect** or press **I** to toggle the inspector. Use **×**, **X** or
**Deselect cells** to leave selected cells alone. Void cells cannot support forms.
With nothing selected, the **A**, **S**, and **D** shortcuts can act on the hex under the map cursor.
From a finder result, choose **Select hex** to target that hex with actions or shortcuts.

## Move and inspect

| Action                | Mouse and keyboard                                                                                              | Touch or pen                       |
| --------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| Select                | Left-click, or focus the board, move the cursor with arrows, and press Enter                                    | Tap                                |
| Select several cells  | Left-drag, Shift-click or Shift+Enter to add, or Ctrl/Command-click or Ctrl/Command+Enter to toggle             | Turn on **Multi** and tap cells    |
| Pan                   | Right-, middle-, or Space-drag. Swipe sideways on a trackpad, use Shift + scroll, or hold Shift with arrow keys | Drag with one finger or with a pen |
| Deselect              | Right-click, press X, or choose **×**                                                                           | Choose **×**                       |
| Zoom                  | Scroll around the pointer, or use + and − around the center                                                     | Pinch or use the zoom buttons      |
| Recenter              | Press 0                                                                                                         | Use the center button              |
| Seed, pulse, or clear | A, S, or D                                                                                                      | Use the action buttons             |
| Pause the world clock | P                                                                                                               | Use the pause button               |

Click or tap the overview to jump to another part of the world. When the overview has keyboard focus,
the arrow keys pan and Enter recenters. Choose **Map** or press **M** to toggle the overview. It starts closed on compact screens.
The hex icon beside **Samples** shows world statistics, including the world seed.

Use **Menu → Hide controls** or **F** to watch the board with only **Show controls** visible.
You can still pan, zoom and select hexes. Choose **Show controls** or press **F** to restore the interface.

Use **Hydration** (H) to see soil moisture from dry brown to wet blue, or **Weather** (W) to see
current conditions. Press the active layer’s shortcut again to return to **Terrain**. The finder
can locate objects, pools, rain, dense cloud, and extreme heat.
A result opens the inspector in **Viewing only** mode. Use **Next match** to keep looking,
**Select hex** to use Cell Actions there, or **Stop viewing** to return to your previous selection.
**Find mature** centers the camera on a mature form. Click or tap its hex to select it and use
**Collect**. When you activate **Find mature** with the keyboard, press Enter again to select
the centered hex.

To inspect a moving unit, choose **Roaming specimen** or **Mote** in the overview finder and
press **Find**. You can also select a hex, open its inspector, and choose a unit under
**Inspect a unit**. The details and board marker follow the same unit as it moves. Use
**Locate** to center the camera on its current hex, or **Next match** to view another unit
of the same kind. **Select hex** makes the unit’s current hex available for Cell Actions.

## Habitats and forms

Zoom in to see elevation contours, sediment, wind in grass and reflections on pools.
The colored light around a colony comes from its forms. Similar hues have winding
filaments between them. A short dividing line marks neighbors with very different hues.
These patterns illustrate affinity. Look for blue arrows with moving beads to see
energy sharing. At the closest zoom, metabolism shapes the rib pattern and dormancy
affects the size of the nucleus.

Inherited shape points help determine how deeply leaves split, how far wings sweep back,
and whether petals grow into narrow blades or rounded fans. Descendants can gain or lose
points as they mutate. Planting a collected specimen preserves its outline.

- **Basins** retain energy and water. **Ridges** dry faster and retain less energy. **Fields** sit
  between them. Growing forms benefit from shallow pools on dry ground, while deep water slows
  growth, especially outside basins.
- **Dormancy** trades faster growth in favorable conditions for lower demand and better tolerance
  of drought, scarcity, and salt. Descendants tend toward higher dormancy on ridges and lower
  dormancy in basins. Forms sharing a cell compete for energy, especially at high metabolism.
- **Rooted forms** have branching leaves. They draw resources from richer neighbors and transfer
  water into their own soil, drawing from pools before the soil. Some grow fruit.
  Broad fans can pull in more energy per action at the expense of water. Narrow taproots
  reverse that trade.
- **Roaming forms** walk or fly to feed. Walkers have segmented shells and flyers have paired wings.
  Lift determines flight range, up to six hexes. Travel costs energy at departure. Light rain raises
  flight costs, and heavy rain at departure or landing prevents flight. Gold clubs on the antennae give
  fruit more weight when choosing a destination. Blue forks give water more weight when thirsty.
- **Flux forms** have a ring of petals whose count varies with spread and inherited shape. They store energy and water in either the surge or lull of the
  source cycle and release them in the other phase. Nearby growers of similar hue are favored.
  Round cups store more water and favor dry soil. Pointed stars store more energy and favor
  energy-poor hexes. The inspector shows their reserves.

Zoom in to read the gold and blue markings. The inspector and specimen collection identify
each specialization. Planting a specimen copies its traits. Mutations can shift a descendant’s
preferences or carry it across the boundary into a different specialization.

**Cross-pollination.** Plant forms of similar colors in adjacent hexes. When a mature
form spreads into an empty hex during a pulse or collection, it can receive pollen from a mature
form next to the seed parent. The closest distinct hue less than 72° away contributes pollen.
The donor does not have to be next to the new sprout. The color wheel wraps around at 360°.
The new sprout mixes both shapes, hues, dormancy and temperament. Growth and spread
come from the seed parent, metabolism and lift from the pollen donor, then mutation
applies. Lineage and generation follow the seed parent. Look for a pink trail and a
second center in the donor’s color. The replacement on the collected hex still has
one parent.

**Trading.** Gold markings indicate a form that offers energy. Blue markings indicate
a form that offers soil water. When a mature gold form acts, it can trade with a mature
blue neighbor that has more water and less energy. It chooses the largest equal exchange,
up to four percentage points each way, without reversing either advantage. Color
matching is unnecessary. The inspector lists nearby partners and recent transfers.

Sources alternate between 16-second surges and lulls. They release motes more often during surges.
The HUD shows the current phase and the time to the next one. Motes favor similar hues, boost
matching growers, and sometimes start colonies. A pale tail signals that a mote picked up a form’s
dormancy and can pass it to a new colony.

Mature forms share energy with nearby growers of a similar hue. Plant copies in neighboring cells
and watch for the blue links as a copy matures. A mature form left uncollected releases one pulse after
roughly 5–18 seconds and may seed a neighboring hex. Dormancy, growth, and spread affect the timing,
and high spread raises the chance of seeding. Mature forms eventually die and leave organic litter.
The inspector shows the pulse and lifespan countdowns.

## Weather and objects

Clouds drift east and collect water as soil and pools evaporate. Amber areas are sunny and can
become extremely hot. The densest clouds block all light. Extreme heat and deep shade slow growth.
Occasional showers leave diagonal blue marks. Water that the soil cannot absorb flows downhill or
collects in pools, marked with blue ovals. Pause the clock to inspect a passing weather system.

| Object         | What to look for                                                                                                                                                                                                       |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stone outcrop  | Gray rock. Slows evaporation and shelters growers and eggs from extreme heat.                                                                                                                                          |
| Seep stone     | Teal diamond. Keeps the hex wetter.                                                                                                                                                                                    |
| Energy cache   | Gold mark. A flyer can leave one at takeoff. Its energy returns to the local hex over time or when you use **Release cache**.                                                                                          |
| Fruit          | Orange. Rooted forms grow it from local energy and water. Roamers eat it and may drink from the hex after eating dried fruit. Sunlight dries fruit, and spoiled fruit becomes litter.                                  |
| Egg            | Lilac. A fed roamer can leave a mutated descendant. Cold and high heat slow incubation. Deep pools or extreme heat can stall it. Hatching needs water, energy, and room. Dormancy helps with dry, hot, or salty sites. |
| Floating pod   | Blue. Some flux forms make pods using their reserves. Runoff or heavy rain can carry a pod downhill. A wet basin opens it and releases a mote with the parent’s dormancy.                                              |
| Husk           | Brown. A high-dormancy form can leave one when it pulses. Husks hold pooled water and release it as the soil dries. Old husks become litter.                                                                           |
| Organic litter | Remains of dead forms and expired items. It releases energy and water as it decays, fastest in warm, damp soil. Runoff moves some litter downhill.                                                                     |
| Salt crust     | Pale deposit in hot, drying basins. Thick crusts slow growth and settlement and make eggs need more water. Rain and pools weaken the effects as the crust dissolves.                                                   |

## Keep a world

The small map and emblem in each occupied slot identify the terrain seed. Two saves from
the same world share them. Check the tick, sample count and date to tell those saves apart.

Open **Menu** or press Esc to suspend play. **Save game** has three manual slots. Use **Load game**
to choose or delete a save. **Continue** opens the newest save, including the autosave.

The game autosaves every 30 seconds while the board is open, even when the world clock is paused,
and when you choose **Save and return to title**. Opening the game menu pauses the countdown. It
continues where it left off when you resume. The game also tries to autosave when you switch tabs
or put the browser in the background. The world clock stops while the tab is hidden.

A **New game** generates a fresh world and can replace the current autosave the next time it saves.
Use a manual slot to keep the previous world or to keep your current world if another tab updated
the autosave. If a save upgrade is blocked, close older game tabs and retry **Load game**.

Saves belong to the browser profile and site address where you created them. Open the same profile
and address to find your saves. Clearing that site’s browser data removes them.
