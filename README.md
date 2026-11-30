# Hex Strategy

[Play Hex Strategy](https://bluehexagons.github.io/hexstrategy/)

Hex Strategy is a real-time simulation based on a canvas prototype from 2008–2011. Energy diffuses across a 96 × 64 hex grid. Sources release motes that can start new colonies, and forms pass on their traits and shapes with small mutations. The simulation advances once every 250 milliseconds.

## How to play

- Choose **New game** to generate a world. **Continue** opens your most recent save. Use **Load game** to choose a slot or delete a save.
- Open **Menu** or press **Esc** to pause. **Save game** records the world and camera in one of three slots in this browser.
- The game updates the autosave every 30 seconds during play and when you choose **Save and return to title**. It also tries to save when you switch tabs or put the browser in the background. The world clock stops while the tab is hidden. If another tab has updated the autosave, use **Save game** to keep the current world in a slot.
- When an armed shape turns red, it is collected on the next tick. Its successor inherits a mutated genome and shape. The **Specimens** menu keeps the latest 12 collected forms. Choose one, select cells, and use **Plant** to grow copies of the same form in different habitats.
- Choose **Compare** beside a specimen to see its living lineage by habitat, including form count, highest generation, and mean dormancy. **Locate** centers the camera on a relative in that habitat.
- Select any hex, including an empty cell or a source. Use **Seed** to add a form, **Pulse** to add energy to that cell and its neighbors, and **Clear** to remove forms, eggs, and imprints. Pulsing a source also releases a mote.
- Open the selection inspector and choose **Deselect cells** to leave selected cells as they are.
- Open the inspector to see a cell’s energy and hydration, plus each form’s stage, behavior, and pulse timer. Use **Find ready** beside the world stats to visit ready forms and choose which to collect.
- The overview map jumps directly to distant parts of the world. On compact screens, open it with **Map** beside the zoom controls.
- Choose the **Hydration** map layer in the overview or press **H** to shade the map by soil moisture. The legend runs from dry brown to wet blue, and the cell inspector gives an exact reading.

### Ecology

- Rooted forms have branching leaves, walkers have segmented shells, flyers have paired wings, and flux forms have four lobes. Inherited traits vary their proportions and color. Forms grow into their silhouettes and turn red when ready to collect.
- Basins retain energy. Ridges lose it faster. Forms with low dormancy grow faster when energy is plentiful, while forms with high dormancy use less energy and grow better under scarcity. Descendants tend toward higher dormancy on ridges and lower dormancy in basins.
- Water seeps between neighboring hexes as each hex gradually returns toward its terrain’s natural hydration. Basins tend to be wettest, fields sit in the middle, and ridges tend to be driest. Growing forms use water, and forms with higher dormancy need less of it and grow better in dry hexes.
- Rain that the soil cannot absorb runs downhill and can collect in basins and other low spots. Blue ovals mark surface pools, which continue to soak in after the rain stops. Growing forms draw water from pools before the soil. Shallow water helps in dry ground, while deep pools slow growth, especially outside basins. Choose **Surface pool** in the overview finder to locate one. Thirsty roamers seek out pools and also drink from them before drawing water from the soil.
- Sources alternate between 16-second surges and lulls. They supply more energy and release motes more frequently during a surge. The HUD shows the current phase and the time until the next one.
- Mature forms produce energy and send some to neighboring hexes with growing forms of a similar hue. Forms with higher spread share more of their output. Blue arrows show the flow. Plant the same specimen in adjacent hexes to see the effect as one form matures.
- A form left in red releases one energy pulse after about 5–18 seconds and may seed an empty neighboring hex. Faster growth and higher spread shorten the wait, while higher dormancy lengthens it. Each form has some random variation, and its spread trait sets the chance of a seed. Offspring and mote colonies favor moist ground with enough energy to grow. Deep pools and salt discourage settlement, while higher dormancy helps descendants establish in dry or salty soil.
- Uncollected mature forms eventually die and leave their reserves and some of their biomass as organic litter. Higher dormancy generally extends a form’s life, while higher metabolism shortens it. The inspector shows how long a ready form has left.
- Rooted forms pull energy from richer neighbors into their own hex. They draw from neighboring pools before tapping the soil and transfer the water into their own soil. Basins support stronger energy uptake. Roaming forms seek out energy and water, feed and drink when they move, and leave part of the energy behind.
- All roaming forms need enough energy in their starting hex to walk. Some inherit enough lift to fly two to six hexes in one move, reaching good landing sites across voids or crowded cells. Flights cost more than walking. Light rain raises the cost, and heavy rain at takeoff or landing grounds them. The inspector lists flight range and the energy cost of the last trip.
- Most forms are flux forms. They store energy and water during a surge or a lull depending on inherited temperament, then release both during the opposite phase. Releases favor nearby growers of a similar hue. Collecting a flux form leaves its reserves in the hex. The cell inspector shows those reserves and the specimen list shows each collected form’s behavior.
- Growing forms in the same hex draw from a shared energy budget. High metabolism increases demand, so crowded hexes with little energy grow more slowly. The cell inspector shows active energy links and competition.
- Motes favor similar hues when choosing where to move and give closer matches a larger growth boost. A visiting mote picks up dormancy from the closest hue match if it does not already carry the trait. A pale tail marks a mote that can pass dormancy to a new colony.

### World objects

- Choose an object type in **Overview** and use **Find** to jump to a matching hex without selecting it. Use **Next match** in the inspector to keep looking or **Select hex** to collect forms and use cell actions there.
- Stone outcrops reduce evaporation and shelter growing forms from extreme heat. Look for gray rocks on ridges and in some fields.
- Seep stones keep their hex wetter. Look for teal diamonds in basins and in some fields.
- Flyers can leave gold energy caches at takeoff. Forms with higher spread leave more energy after feeding. A cache gradually releases its energy into the hex, where it can feed growing forms.
- Rooted forms with enough energy and water can grow orange fruit. Forms with higher spread fruit more often. Roamers seek ripe fruit and can feed in place when their hex has fruit or plenty of energy. Direct sunlight dries fruit, returning that water to clouds. Uneaten fruit eventually becomes litter.
- After a large meal, some roamers leave lilac eggs. Roamers that eat fruit lay eggs more often. After eating dried fruit, they can drink from a pool or from the soil. Each egg carries a mutated descendant. Cold and high heat slow incubation, while deep pools and extreme heat can stop it. Stone outcrops shelter eggs from heat. Shallow pools supply water for hatching. Eggs also need energy and room, and higher dormancy helps them wait longer and hatch in drier or hotter sites.
- Flux forms with high spread can use some of their stored water and energy to make blue floating pods. Heavy rain and runoff can carry a pod downhill. It opens in a wet basin and releases a mote carrying its parent’s dormancy.
- High-dormancy forms can leave brown husks when they pulse. Husks slow evaporation from the ground, soak up pooled rain and runoff, and release stored water as the soil dries. As they break down, they return the remaining water and some of the pulse’s energy.
- Dead forms, spoiled fruit, failed eggs, unopened pods, and old husks leave **Organic litter**. Litter gradually releases energy and water into the hex, with excess water collecting on the surface. Warm, damp soil speeds decay. Cold, drought, and flooding slow it. Runoff carries some litter downstream, where it feeds the soil as it breaks down. Use the overview finder and inspector to see what remains.
- Hot, drying basins can form pale salt crusts. Thicker crusts slow growth and make it harder for offspring to settle or for eggs to get enough water. Higher dormancy helps. Rain and surface pools dissolve the crusts, weakening their effects as they thin.
- Landmarks follow the map seed, and saves keep items and their timers in place.

### Weather

- Clouds drift east. Amber patches mark breaks where sunlight heats the ground. The densest patches block all light. Extreme heat and deep shade slow growth.
- Choose the **Weather** map layer or press **W** to color the map by current conditions. The overview finder also jumps to live rain, heavy rain, dense cloud, or extreme heat. Use **Next match** to visit another region or **P** to hold the weather in place.
- Pools and soil moisture evaporate into passing clouds. Sunny, dry air pulls more water from the ground, and ridges lose it faster than fields and basins at the same hydration. Clouds that gather enough water and energy release localized showers, with dry spells as they build up again. Diagonal blue marks show where rain is falling.
- Select a hex to see its local temperature, light, cloud cover, and cloud water. Pausing freezes the weather, and saves preserve the clouds in place.

### Touch

- Tap a cell to select it. Drag with one finger to pan and pinch with two fingers to zoom. With a pen, tap to select and drag to pan.
- Turn on **Multi** to add or remove cells with successive taps.
- Seed, pulse, clear, pause, zoom, and multi-select all have on-screen controls. The action dock remains available at the bottom of the viewport.

### Mouse and keyboard

- Left-click any cell to select it. A selected form is picked when it turns red. Drag across cells for a multi-selection.
- Hold Shift to add cells or Control/Command to toggle them. The on-screen **Multi** control provides persistent toggle selection.
- Use the arrow keys to move the map cursor and Enter to select the highlighted cell. Hold **Shift** with the arrow keys to pan, or use the arrows with the overview focused.
- Press **A** to seed, **S** to pulse, and **D** to clear selected or hovered cells.
- Right-drag, middle-drag, Space-drag, or swipe sideways on a trackpad to pan. **Shift** + scroll pans sideways too. Scroll vertically or pinch to zoom around the pointer, or use **+** and **−** to zoom around the center.
- Press **P** to pause the world clock and **0** to recenter the camera.

Void cells cannot support forms. Cell 3.3 is always void, as it was in the original prototype. Play continues until you leave the world.

## Restored concepts

- A realtime render loop with a separate 250 ms simulation tick
- A large 96 × 64 linked map, expanding the original dynamic `HexMap` design while retaining its single authored void
- Procedural silhouettes, inherited colors, delayed activation, and progress bars
- Red completion highlights and selection-driven mutation picking
- Multi-selection, Shift-add, Control-toggle, right-drag panning, pointer-centered zoom, and A/D actions
- Native tap selection, one-finger panning, two-finger pinch zoom, coarse-pointer sizing, and a mobile action dock
- Persistent visual imprints of picked forms, replacing the old prototype's accidental content stacking
- Procedural terrain, energy diffusion, and energy-dependent growth across the complete lattice
- Timed sources inspired by the unfinished factory system
- Autonomous motes inspired by the old scripted enemies: each has speed, momentum, payload, and a finite lifecycle
- Neighbor-scored movement and colonization extending the unfinished pathfinding and surrounding-cell experiments
- Inherited genomes and geometry with bounded mutation instead of unrelated random successors
- Viewport culling, constant-time map picking, and a clickable overview for large-map navigation
- FPS, tick, source, mote, energy, growth, and picked-sample telemetry

Factory production, enemies, collision handling, and pathfinding were partial or unused experiments in the old source, not working parts of the playable loop. The new demo uses those fragments as inspiration rather than claiming to reproduce unfinished rules: factories became sources, scripted enemies became motes, and pathfinding became local procedural steering.

## Development

The demo has no runtime dependencies. It uses the TypeScript 7 compiler, Vite, Canvas 2D, and Vitest.

### Basaltwater LAN preview

On Basaltwater, use the managed HTTPS preview for development and verification.
Follow the shared `basaltwater-web-gateway` skill. From the checkout, start the
project preview if it is not already configured:

```sh
basaltwater-web preview start hexstrategy --project .
```

Use `basaltwater-web preview status hexstrategy` to confirm the active checkout
and route. Verify the changed game at the HTTPS URL returned by
`basaltwater-web preview url hexstrategy` and leave the preview running. The
gateway keeps the Vite upstream on loopback.

### Project commands

Outside Basaltwater, run `npm ci` and `npm run dev` to start the local Vite server.

Useful commands:

```bash
npm run typecheck  # TypeScript 7 validation
npm run check      # TypeScript, lint, and formatting checks
npm run lint       # Oxlint including type aware rules
npm run format     # Format source and project files with Oxfmt
npm run format:check # Verify formatting without changing files
npm test           # Simulation, renderer, and hex-grid tests
npm run build      # Validate and create the production bundle
npm run preview    # Preview the production bundle
```

The application is organized around a seeded, testable simulation in `src/simulation.ts`, coordinate helpers in `src/hex.ts`, a high-DPI Canvas renderer with viewport culling and overview rendering in `src/renderer.ts`, and DOM/input orchestration in `src/main.ts`.

GitHub Actions tests, builds, and deploys `main` to GitHub Pages on push or when a maintainer manually runs the workflow on `main`. Run the checks locally before opening a pull request. GitHub requires maintainer approval before running workflows on external contributors’ fork pull requests to this repository.

Basaltwater on Debian is the reference development environment; ordinary Node.js
development also works on other systems. Node.js 24.22.3+ within 24.x (LTS) or 26.13.1+ within 26.x (Current) is supported; `.nvmrc` selects Node 24.22.3 for development and CI.
Use `nvm use`, or `basaltw node exec -- npm run check` on Basaltwater, without
changing the host's default runtime. Run `npm test` and `npm run build` as well
before submitting changes.

Production asset URLs are relative, so `dist/` also works under a hosting subpath.
