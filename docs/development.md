# Development guide

[Documentation index](README.md) · [Architecture](architecture.md) · [Project plans](plans/README.md)

## Set up the project

Hex Strategy is a TypeScript browser game using Canvas 2D, Vite, and Vitest. It has no runtime
package dependencies. Use Node.js 24.22.3+ within 24.x or 26.13.1+ within 26.x as declared in
[`package.json`](../package.json). [`.nvmrc`](../.nvmrc) pins the version used by CI.

With a compatible Node selected, run `npm ci` at the repository root. On Basaltwater, use the
project runtime through `basaltw node exec --project . -- npm ci` if the shell uses a different
version. The same wrapper can run the checks below. Basaltwater on Debian is the reference
development setup. On other machines with Node and npm, `npm run dev` starts Vite for development,
and `npm run preview` serves the output of `npm run build`.

## Basaltwater LAN preview

Use the managed HTTPS preview for development and browser verification on Basaltwater.
Follow the installed `basaltwater-web-gateway` skill and the shared
[Basaltwater project standards](https://github.com/bluehexagons/basaltwater/blob/main/docs/agents/project-standards.md).

From the checkout root, check the configured route and confirm its reported project is this
checkout. Use the URL printed by the gateway for that route.

```sh
basaltwater-web preview status hexstrategy
basaltwater-web preview url hexstrategy
```

If the preview is missing and a LAN preview is authorized, use
`basaltwater-web preview start hexstrategy --project .`. The gateway keeps Vite on loopback.
Vite normally serves source changes as they are saved. If the existing service needs a restart, use
`basaltwater-web preview restart hexstrategy --wait 60`, then check the route again.

Verify the changed resource or behavior at that exact LAN URL. Use the browser tools available in
the active session and follow the installed `basaltwater-browser-testing` skill for managed
Playwright readiness and canvas interactions. Leave the existing preview running with its access
settings intact. Keep private addresses, host paths, test saves, and raw browser captures outside Git.

## Verification

Use the repo commands for type checking, lint, formatting, tests, and build.

| Command                                              | Purpose                                    |
| ---------------------------------------------------- | ------------------------------------------ |
| `npm run check`                                      | TypeScript, Oxlint, and Oxfmt checks       |
| `npm test`                                           | Run the Vitest suite once                  |
| `npm test -- src/simulation.test.ts -t "salt crust"` | Run a focused simulation check             |
| `npm run test:watch`                                 | Rerun tests as files change                |
| `npm run build`                                      | Type-check and build the site into `dist/` |
| `npm run format -- path/to/file`                     | Format the files you changed               |

Vitest runs in Node. The [simulation suite](../src/simulation.test.ts) covers ecology and snapshot
round trips, the [renderer suite](../src/renderer.test.ts) covers camera and picking math, and the
[hex suite](../src/hex.test.ts) covers coordinates. Check DOM, input, and IndexedDB changes in the
browser as well.

Choose browser and regression checks by what changed.

- **Simulation.** Use a fixed seed and control the clock or weather when timing matters. Check the
  intended interaction and a nearby case, such as shallow versus deep water or wet versus dry
  weather. Exercise snapshot round trips when changing stored state.
- **Input and rendering.** Check fullscreen gameplay, zoom and pan, selection, the overview, and a
  compact viewport when the affected controls are available on phones. For pointer or gesture
  changes, use the matching input profile. Check camera continuity across resize or rotation.
- **Saves and menus.** Use an isolated browser profile. Check New game, the affected save or load
  flow, and Continue. Use a legacy fixture for a format change and separate tabs for changes to
  save conflict handling.
- **Performance.** Record the starting save, viewport and device pixel ratio, zoom, map layer, and
  reduced-motion setting before measuring. Replay the same actions over comparable tick ranges.
  The HUD’s FPS counts board redraws, so use a browser trace to measure frame and tick costs.

## Build and release

The [GitHub Pages workflow](../.github/workflows/pages.yml) runs tests, lint, formatting checks, and
the production build on pushes to `main` and when manually run on `main`. It publishes `dist/`
after the build job passes. Run `npm run check`, `npm test`, and `npm run build` before pushing a
branch or opening a pull request. Vite uses relative asset URLs so the built site also works under
a hosting subpath.

`dist/`, `node_modules/`, and Vite caches are generated and ignored. The Pages release and the
Basaltwater LAN preview are different routes with separate browser storage.
