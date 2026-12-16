# LayerYard

A self-hosted print farm manager for workshops that run more than one brand of 3D printer.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/fleet-dark.png">
  <img src="docs/images/fleet-light.png" alt="The fleet screen with three example printers. Kobra X is paused because filament ran out in slot 2. U1 and X2D are printing.">
</picture>

**Status: early development.** LayerYard cannot manage a real printer yet. The table below lists only what has been tried on real hardware.

| Printer | Connection | Tested on a real printer |
| --- | --- | --- |
| Snapmaker U1 | Moonraker over the local network | Not yet |
| Bambu Lab X2D | Local network | Not yet |
| Anycubic Kobra X | Local network | Not yet |

<details>
<summary>The same screen on a phone</summary>

<img src="docs/images/fleet-phone.png" width="390" alt="The fleet screen at phone width">

</details>

The screenshots show example data.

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

## Check the connection to your printers

Copy `layeryard.config.example.json` to `layeryard.config.json` and replace the examples with your printers:

```json
{
  "printers": [
    { "id": "u1", "name": "U1", "driver": "moonraker", "model": "Snapmaker U1", "host": "192.0.2.10" },
    { "id": "x2d", "name": "X2D", "driver": "bambu-lan", "model": "Bambu Lab X2D", "host": "192.0.2.11", "serial": "YOUR-SERIAL", "accessCode": "YOUR-CODE" },
    { "id": "kobra-x", "name": "Kobra X", "driver": "kobra-lan", "model": "Anycubic Kobra X", "host": "192.0.2.12" }
  ]
}
```

Then run `npm run probe`, or `npm run probe -- u1` for one printer. It only reads: it never moves, heats, starts or stops anything.

- **Snapmaker U1:** no setting to change on a home network.
- **Bambu Lab X2D:** try it before changing any setting. Reading should not need Developer Mode. If the connection fails, the printer may need LAN-only mode.
- **Anycubic Kobra X:** needs LAN mode, which disconnects it from the Anycubic cloud and unbinds it from your account. It accepts one program at a time, so close Anycubic Slicer Next and stop the LayerYard server first.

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
