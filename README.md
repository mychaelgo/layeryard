# LayerYard

A self-hosted print farm manager for workshops that run more than one brand of 3D printer.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/fleet-dark.png">
  <img src="docs/images/fleet-light.png" alt="The fleet screen with three example printers. Kobra X is paused because slot 1 of its ACE ran out of filament. X2D and U1 are printing. Each panel shows the job growing layer by layer and the filament in each unit.">
</picture>

**Status: early development.** LayerYard shows what your printers are doing and lets you add, change and remove them. It cannot start, pause or send a print yet.

| Printer | Connection | Tested on a real printer |
| --- | --- | --- |
| Snapmaker U1 | Moonraker over the local network | Not yet |
| Bambu Lab X2D | Local network, with the cloud left on | Status, AMS and both nozzles while idle |
| Anycubic Kobra X | Local network, in LAN mode | Status, spool holder and ACE while idle |

Reading a print in progress has been tested only with recorded and simulated printers.

<details>
<summary>The same screen on a phone, and the list of printers</summary>

<img src="docs/images/fleet-phone.png" width="390" alt="The fleet screen at phone width">

<img src="docs/images/printers-light.png" alt="The Printers page listing three example printers with their model, address and connection">

</details>

The screenshots show example data.

## Planned

1. Send a file to a printer, start, pause and cancel.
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

## Add your printers

Open **Printers**, choose **Add printer**, then pick the brand and the model. LayerYard asks only for what that model needs and can check the connection before saving. The first printer you add replaces the example fleet.

Before you add one:

- **Snapmaker U1:** no setting to change on a home network.
- **Bambu Lab X2D:** you need its address, access code and serial number from the printer's screen. Reading works with the Bambu cloud still on, without LAN-only mode or Developer Mode.
- **Anycubic Kobra X:** turn on LAN mode, which disconnects it from the Anycubic cloud and unbinds it from your account. It accepts one program at a time, so close Anycubic Slicer Next while LayerYard watches it.

Your printers are saved in `layeryard.config.json`, readable only by your user account and ignored by git. To keep it elsewhere, set `LAYERYARD_CONFIG` to another path.

`npm run probe`, or `npm run probe -- <id>` for one printer, prints everything LayerYard reads from your printers. It only reads: it never moves, heats, starts or stops anything.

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
