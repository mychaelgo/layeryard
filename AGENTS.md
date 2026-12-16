# Instructions for coding agents

LayerYard is a self-hosted print farm manager for workshops with more than one brand of 3D printer. This repository is public. Anything you commit, push or write in a pull request can be read by anyone, and deleting it later does not take it back.

## Never commit sensitive data

Never put any of these in code, tests, fixtures, screenshots, logs, commit messages, branch names or pull requests:

- Printer access codes, serial numbers, device ids, API keys, tokens, passwords, certificates and private keys
- Real addresses on someone's network, Wi-Fi names, host names and MAC addresses
- Raw captures from a real printer. They can contain serials, account ids and file names
- Customer names, orders, prices, model files and camera images
- Personal or work email addresses, home directory paths and street addresses

Do this instead:

- Keep real printer settings in `layeryard.config.json`. Git ignores it, along with `.env`, `captures/` and `data/`. Never use `git add -f` on them.
- Write fixtures by hand, or replace every identifying value before saving one. Use serials such as `TEST-SERIAL-0001` and addresses from `192.0.2.0/24`, which is reserved for documentation.
- Never print an access code, key, token or full serial in a log or an error.

Before every commit:

1. Stage files by name, not with `git add -A` or `git add .`.
2. Read the whole of `git diff --cached`, looking for the items above.
3. Check that `git config user.email` is a GitHub `noreply` address. When you squash-merge with `gh`, pass that address with `--author-email`, because GitHub otherwise uses the account's own email.

If something sensitive was committed but not pushed, remove it from the commit before you push. If it was pushed, stop and tell the owner at once. They must replace the leaked code or key. Rewriting history is not enough.

## Real printers

- Do not connect to a printer, or scan a network for one, unless the owner asked for that in the current task.
- Drivers only read today. Anything that moves, heats, starts, stops, uploads or changes a setting needs the owner's explicit request.
- Say which printer and firmware a change was tried on. A passing test against a fake printer is not a hardware test. Update the table in `README.md` only after a real one.

## Layout

| Path | Holds |
| --- | --- |
| `packages/core` | Printer model, config schema and pure rules. No network or file access |
| `packages/drivers` | One file or folder per way of connecting, plus the simulator |
| `apps/server` | Reads the config, watches the printers, serves the API |
| `apps/web` | The interface. Read `docs/design.md` before changing it |
| `apps/probe` | Command that reads one printer once and prints what it found |

To add a brand, add a variant to `PrinterConfig` in `packages/core/src/config.ts`, a driver, and a case in `packages/drivers/src/index.ts`.

## Code

- Node 24 runs the TypeScript directly. Use the `.ts` extension in relative imports and only erasable syntax, so no enums or parameter properties.
- Parse data from printers, files and the network with zod where it enters. Trust the types after that.
- Show an unknown printer state as unknown. Never report it as idle.
- Comment only what the code cannot say.
- Keep the attribution header on code adapted from another project, and check that its licence is compatible with AGPL-3.0.

## Checks

```sh
npm run typecheck
npm test
npm run build
```

## Pull requests

- Write everything in English: code, comments, commits, pull requests and interface text.
- Open one pull request per finished feature, titled `type(scope): subject`.
- Describe why, what changed and how you verified it. Say what you did not test.
- Do not leave review comments. Fix the problem in the branch.
- Merge by squash once CI is green. Never merge a red or unfinished run, and never push to `main`.
