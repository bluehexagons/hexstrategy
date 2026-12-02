# Interaction effects

**Status** · Done

## Goal

Make short interactions readable on the board. A player should be able to see where an event
happened, what crossed a hex edge, and whether a specimen or object appeared or disappeared.
The board should stay legible during busy weather and at low zoom. Reduced motion uses brief,
stationary marks. The effects use the display clock and preserve simulation timing and saves.

## Interaction inventory

| Interaction                                                                            | Board treatment                                                                                                                                                                                                                      |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Player seed or plant, pulse, collect, clear, release cache                             | Keep distinct confirmation marks on the affected hexes. Neighbor hexes already show a softer pulse response.                                                                                                                         |
| Selection, inspection, finder, camera, zoom, pause, menus and saves                    | Keep the focus outline, camera position, labels and confirmation messages.                                                                                                                                                           |
| Waiting, growth, maturity and mature pulse                                             | Keep growth bars, silhouette changes and the maturity and pulse marks. Use a growth mark where a mature form or collection actually seeds a neighbor.                                                                                |
| Specimen death, item spoilage or expiry                                                | Show a sinking mark when a form or item becomes litter. Ongoing decomposition and its end are readable from the litter marker and inspector.                                                                                         |
| Root uptake, flux discharge, mature energy sharing                                     | Use directional trails for root and flux transfers, and a local accent for substantial flux discharge into its own hex. Keep the existing links for sustained mature energy sharing.                                                 |
| Flux charging, terrain diffusion, infiltration, evaporation and cache trickle          | Use resource meters, energy tint, and map layers for gradual changes.                                                                                                                                                                |
| Walking, flight, landing, feeding and drinking                                         | Keep movement and the flight path. Mark a dry flight landing or a landing in a surface pool. Give fruit growth and eating distinct motions. Ordinary walking and soil drinking stay readable from the movement and resource changes. |
| Cache placement and use                                                                | Keep the gold sparks, matched to the object marker.                                                                                                                                                                                  |
| Egg laid, incubating, hatched, expired                                                 | Mark the new egg and hatch separately. Show delays, progress and reasons for stalls in the inspector. Mark conversion to litter on expiry.                                                                                           |
| Pod created, drifted, opened, expired                                                  | Show creation, a directional wake after a successful drift, and the existing opening burst. Mark conversion to litter on expiry.                                                                                                     |
| Husk created, storing or releasing water, expired                                      | Show a small placement mark on creation. Use the inspector and object marker for moisture storage and slow release. Mark conversion to litter on expiry.                                                                             |
| Litter transported by runoff                                                           | Show a short directional trail for substantial transfers.                                                                                                                                                                            |
| Source cycle, mote emitted, moving, feeding a grower, taking a trait, settling, fading | Keep the source timer and existing motion and tail. Mark successful source releases, the first trait pickup, growth boosts, settlement and energy release at expiry. Existing collection and pod marks cover their mote launches.    |
| Clouds, sunlight, extreme heat, rain, shallow pools and ordinary runoff                | Keep the existing weather and hydration layers, rain streaks, light shading and pool fill. Use visible object trails to show where runoff moved something.                                                                           |
| Deep pool reaches a form or nest, salt appears or fully dissolves                      | Mark the deep-water threshold on occupied hexes and salt changes. Use the inspector to explain the ecological effects.                                                                                                               |

## Passes

1. Hook visual cues to committed simulation changes, including the actual destination of a drift.
2. Distinguish arrivals, object changes, and directed transfers with a small set of shapes.
   Keep quiet details lighter and reserve effect capacity for player actions and major events.
3. Verify the events with existing seeded fixtures, then check animation, expiry and reduced motion
   on desktop and a compact viewport through the Basaltwater LAN preview.

Seeded tests cover landed flights, competing pod drifts, salt transitions, and mote contact and
settlement. On the LAN preview, mote cues appeared and expired, and pulsing a source on a compact
viewport produced stationary cues with reduced motion enabled while the world stayed paused.

The inspector follows up on fleeting effects with a per-hex activity list. It records transfers
at both ends and distinguishes a player's pulse from a mature form's pulse, and a cache drop
from a cache release.

See the [player field guide](../field-guide.md) and [rendering and input notes](../architecture.md#rendering-and-input).
