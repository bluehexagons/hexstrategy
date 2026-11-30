# Habitat balance

**Status** · Proposed

## Goal

Check that different habitats give the player observable tradeoffs after recent changes to pool
depth, rooted water transfer, and salt. The comparison should reveal why the same lineage fares
differently across habitats, and the inspector should explain the conditions that hold it back.

## Scope

Compare seed establishment, growth, and egg incubation under typical field, basin, and ridge
conditions. Use current world objects, traits, and weather. Start by identifying a repeatable
difference that is hard to see or explain in the game. Treat new objects, traits, and overlays as
separate design work.

## Passes

1. Pick reproducible seeded sites or controlled fixtures for a shallow pool, a deep pool, an
   outcrop, and a salt crust. Use comparable forms or eggs to make the effects easy to isolate.
2. Follow the sites through a surge and a lull and, where applicable, through rain and drainage.
   Check whether conditions change the outcome and whether the inspector tells the player why.
3. Tune one rule or improve one explanation where the playtest finds a concrete gap. Add a focused
   regression check for rule changes. Repeat the affected comparison and update the field guide
   if a visible rule changes.

## Verification

- Record the fixture or seed, the control conditions, and the observed outcome for each comparison.
- Verify at least one player-facing case using the existing Basaltwater LAN preview. Use the finder
  and inspector where they expose the behavior.
- Leave a concise summary of any changes, checks, and remaining tradeoffs here. Follow the
  [development guide](../development.md#verification) for the project checks.
