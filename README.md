# LayerYard

A self-hosted print farm manager for workshops that run more than one brand of 3D printer.

**Status: early development.** LayerYard cannot manage a real printer yet. The table below lists only what has been tried on real hardware.

| Printer | Connection | Tested on a real printer |
| --- | --- | --- |
| Snapmaker U1 | Moonraker over the local network | Not yet |
| Bambu Lab X2D | Local network | Not yet |
| Anycubic Kobra X | Local network | Not yet |

## Planned

1. Read live status from all three printers.
2. Files, a print queue, filament stock and maintenance by print hours.
3. Slicing on the server with presets for each printer and material.
4. Orders and cost per part.

## Try it with simulated printers

You need Node.js 24 or newer.

```sh
npm ci
npm run build
node apps/server/src/main.ts
```

Open http://127.0.0.1:4170. Without a `layeryard.config.json`, LayerYard runs the example fleet of three simulated printers. It answers only this computer, because there is no login yet.

## Develop

```sh
npm ci
npm run typecheck
npm test
npm run build
```

Printer addresses and access codes belong in `layeryard.config.json`, which git ignores. Never put them in an issue or a pull request.

[docs/design.md](docs/design.md) describes how the interface should look and behave.

## Licence

[AGPL-3.0](LICENSE). LayerYard is not affiliated with Snapmaker, Bambu Lab or Anycubic. Their names appear only to say which printers it aims to support.
