# Hex Strategy

[Play the realtime demo](https://bluehexagons.github.io/hexstrategy/)

Hex Strategy is a modern restoration of a small canvas experiment begun around 2008–2011. It is an open-ended realtime systems toy running across a procedurally generated 96 × 64 lattice. Energy diffuses between 6,144 linked cells, timed sources produce autonomous motes, motes navigate and colonize the field, and procedural forms inherit and mutate their traits between generations.

This deliberately follows the character of the original prototype instead of turning it into a conventional turn-based tactics game. The clock runs continuously at one simulation tick every 250 milliseconds, the shapes and colors are procedural, and the interaction remains direct and slightly strange.

## How to play

- Choose **New Game** on the title screen to generate a new world. **Continue** opens your most recent save, and **Load Game** lets you choose a slot.
- Open **Menu** or press **Esc** to pause play and access the three save slots, controls, and main menu. **Save Game** records the world and camera in this browser. Use **Load Game** to manage or delete saves.
- The game writes a separate autosave every 30 seconds during gameplay and when you choose **Save & Return to Main Menu**.
- When an armed shape turns red, it is collected on the next tick. Its successor inherits a mutated genome and shape. The **Specimens** menu keeps the latest 12 collected forms. Choose one, select cells, and use **Plant** to grow copies of the same form in different habitats.
- Choose **Compare** beside a specimen to see its living lineage by habitat, including form count, highest generation, and mean dormancy. **Locate** centers the camera on a relative in that habitat.
- Select any hex, including an empty cell or a source. Use **Seed** to add a form, **Pulse** to add energy to that cell and its neighbors, and **Clear** to remove forms and imprints. Pulsing a source also releases a mote.
- The overview map jumps directly to distant parts of the world.

### Ecology

- Basins retain energy. Ridges lose it faster. Forms with low dormancy grow faster when energy is plentiful, while forms with high dormancy use less energy and grow better under scarcity. Descendants tend toward higher dormancy on ridges and lower dormancy in basins.
- Sources alternate between 16-second surges and lulls. They supply more energy and release motes more frequently during a surge. The HUD shows the current phase and the time until the next one.
- A mote can pick up dormancy from a form it visits or is released from during collection. Motes with a pale tail carry that trait to the colony they found.

### Touch

- Tap a cell to select it. Drag with one finger to pan and pinch with two fingers to zoom.
- Turn on **Multi** to add or remove cells with successive taps.
- Seed, pulse, clear, pause, zoom, and multi-select all have on-screen controls. The action dock remains available at the bottom of the viewport.

### Mouse and keyboard

- Left-click any cell to select it. A selected form is picked when it turns red. Drag across cells for a multi-selection.
- Hold Shift to add cells or Control/Command to toggle them. The on-screen **Multi** control provides persistent toggle selection.
- Use the arrow keys to move the map cursor and Enter to select the highlighted cell.
- Press **A** to seed, **S** to pulse, and **D** to clear selected or hovered cells.
- Right-drag, middle-drag, or Space-drag to pan. Use the wheel to zoom around the pointer.
- Press **P** to pause the world clock and **0** to recenter the camera.

Dark rifts are procedurally generated unbuildable terrain; coordinate 3.3 remains dark in every seed because it was the one unbuildable tile encoded in the original level. There is no win state; the sample counter, evolving ecology, and accumulated imprints are the record of the run.

## Restored concepts

- A realtime render loop with a separate 250 ms simulation tick
- A large 96 × 64 linked map, expanding the original dynamic `HexMap` design while retaining its single authored void
- Random polygon meshes, colors, delayed activation, progress bars, and six scale/rotation variants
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
