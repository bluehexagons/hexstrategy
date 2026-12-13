# Habitat balance

**Status** · Proposed

## Goal

Check that different habitats give the player observable tradeoffs involving pool depth, rooted
water transfer, and salt. The comparison should reveal why the same lineage fares
differently across habitats, and the inspector should explain the conditions that hold it back.

## Scope

Compare seed establishment, growth, and egg incubation under typical field, basin, and ridge
conditions. Use current world objects, inherited specializations, neighbor interactions, and weather.
Record nearby pollen and trade partners when they could affect a comparison. Start by identifying a repeatable
difference that is hard to see or explain in the game. Treat new objects, traits, and overlays as
separate design work.

## Passes

1. In an isolated browser profile, pause the world and use the overview finder to locate sites
   with pools, an outcrop, and a salt crust. Record each hex label and pick a nearby comparison
   hex with similar terrain, resources, and weather. When comparing growth, use **Multi** to plant
   copies of one specimen at both sites before resuming the clock.
2. With the clock paused, keep the starting world in a manual slot. Reload that slot between runs.
   Record the world seed and tick to identify that starting point in the source and weather cycles.
   **New game** generates a fresh seed. Use controlled test fixtures for conditions you need to set
   directly, such as pool depth or a rain event at a particular tick.
3. Observe the sites through a surge and a lull and, where applicable, through rain and drainage.
   Inspect one hex at a time to see its weather, pool, and forms. Use **Recent activity** to catch
   water transfers, deepening pools, or salt changes. History starts fresh on each reload. Note
   the tick range, the outcome, and which inspector text helped explain it.
4. Tune one rule or improve one explanation where the playtest finds a concrete gap. Repeat the
   affected comparison, add a focused regression check for rule changes, and update the field guide
   if a visible rule changes.

## Automated baseline

The existing [simulation suite](../../src/simulation.test.ts) covers shallow and deep pools,
rooted water transfer, outcrop shelter, salt stress and dissolution, egg incubation, source phases,
and replay from a snapshot. Run the focused baseline from the repository root.

```sh
npm test -- src/simulation.test.ts -t 'shallow pool|neighboring pool|outcrop|salt crust|cycle boundary|same procedural timeline'
```

## Verification

- For each comparison, record the starting save or fixture, hex labels, tick range, and observed
  outcome. Keep the actual browser saves outside Git.
- Verify at least one player-facing case in the existing Basaltwater LAN preview. A player should
  be able to find both sites and use the inspector to identify the relevant environmental difference.
- Leave a concise summary of any changes, checks, and remaining tradeoffs here. Follow the
  [development guide](../development.md#verification) for the project checks.
