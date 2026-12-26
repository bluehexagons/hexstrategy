# Project plans

[Documentation index](../README.md) · [Development guide](../development.md)

## Current direction

Hex Strategy is a sandbox for observing how inherited traits, terrain, energy, and weather interact.
Forms now have inherited silhouettes and specializations, and neighbors can exchange resources or
contribute pollen. Near-term work should make those interactions distinguishable in play and easier
to explain at the cell level.

| Area             | Direction                                                                                  | Status                              |
| ---------------- | ------------------------------------------------------------------------------------------ | ----------------------------------- |
| Habitat balance  | Playtest how pool depth, water transfer, heat, and salt combine over a full source cycle.  | [Proposed plan](habitat-balance.md) |
| Inherited traits | Couple visible anatomy with resource choices.                                              | [Done](specializations.md)          |
| Observation      | Use habitat playtests to identify which changes in lineage behavior need clearer feedback. | Candidate                           |
| Procedural art   | Generate terrain, organisms and menus from world data.                                     | [Done](procedural-art.md)           |
| Visual feedback  | Show brief board cues and preserve recent events in the hex inspector.                     | [Done](interaction-effects.md)      |
| Sound            | Mix habitat ambience, inherited voices and spatial feedback with player controls.          | [In progress](sound.md)             |
| Performance      | Keep zoomed-out play and weather or hydration overlays responsive as systems evolve.       | Ongoing                             |

The [field guide](../field-guide.md) describes the rules currently in the game. The completed plans
in the table preserve their original goals and verification notes. They are historical records, so their
test counts refer to the time of the work.

## How to keep a plan

Use a file under this directory for work that needs multiple passes or coordinated verification.
Link it here. Keep the goal and acceptance criteria near the top. Record the intended scope,
ordered steps, how to verify them, and any decisions that affect later passes. Keep candidate ideas
here until they need a detailed plan.

Use **Proposed**, **In progress**, **Done**, or **Parked** for individual plans. Update the plan at
meaningful checkpoints with decisions, relevant commits, and concise verification results. When
complete, link the resulting technical or player documentation so readers can find the current
behavior. Keep raw profiles, private preview details, and unreviewed captures outside Git.
