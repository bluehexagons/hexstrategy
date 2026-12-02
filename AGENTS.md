# Working on Hex Strategy

Hex Strategy is a browser game. Use the existing npm workflow and the Node pin in
[`.nvmrc`](.nvmrc). The [development guide](docs/development.md) owns setup, canonical check
commands, CI, and the Basaltwater LAN preview procedure.

## Project constraints

- Keep simulation rules independent of browser APIs and rendering. Use seeded fixtures for
  simulation checks and fix the weather when isolating its effects. Read the
  [tick contract](docs/architecture.md#time-and-simulation) before changing update order, random
  draws, or resource accounting. Use the [save contract](docs/architecture.md#persistence) for
  changes to persisted state.
- Keep the board fullscreen with camera-based navigation. Preserve mouse, keyboard, and touch
  access when changing controls. Use the [verification scenarios](docs/development.md#verification)
  that match the change.
- Keep the root README focused on players. Update the [field guide](docs/field-guide.md) when a
  visible rule or control changes and the [architecture](docs/architecture.md) when a technical
  contract changes. Record work that needs a sequence of passes in [project plans](docs/plans/README.md).
- Keep generated bundles, browser captures, temporary saves, and private host details out of Git.

## Basaltwater preview

For browser-facing changes, check for the configured preview and confirm it serves the checkout
you are editing. Use the Basaltwater LAN URL for verification on the VM. Follow the
`basaltwater-project-development` and `basaltwater-web-gateway` skills and the
[project preview procedure](docs/development.md#basaltwater-lan-preview). Verify a changed resource
or behavior at the exact URL, leave the existing preview running, and report the URL or refresh
failure. Preserve its access settings. New exposure and production deployment require separate
scope.

Run the checks relevant to your work before handoff. Report the checks and browser behavior you
actually verified.
