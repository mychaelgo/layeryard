# Interface design

The reader is the person who runs the printers. They stand in a workshop, often with a phone in one hand and a scraper in the other. The fleet screen answers one question: which printer needs me now, and what do I do there?

## The idea

Printing is layers stacked from a plate, so progress is drawn that way. Each printer shows its job as a side view of the part on the plate, filling from the bottom in the colours of the filament it is using. The same mark reads at 40 px in a list and at 200 px on a printer page. It is the one expressive element. Everything else stays quiet.

## Colour

The page is the grey of a powder-coated machine. The accent is the blue of painter's tape, which people stuck to print beds for years. Filament colours are the real ones and are the only other saturated colour on the page.

| Name | Light | Dark | Use |
| --- | --- | --- | --- |
| enclosure | `#DDE2E3` | `#2B3437` | page |
| panel | `#F3F5F5` | `#364145` | printer surface |
| graphite | `#1D292D` | `#EDF1F1` | text |
| dust | `#55656A` | `#A9B7BB` | secondary text |
| tape | `#1763A6` | `#7DBBEE` | actions, focus, links |
| stop | `#B3261E` | `#FF9A8F` | failed, offline |

A paused printer or a full plate uses a solid tape-blue label with words. Red means something broke and nothing else. Status is always written in words, never by colour alone. Light and dark follow the system setting.

## Type

Archivo, one variable family, self-hosted. Printer names use its expanded width at weight 650. Running text uses the normal width. Times and temperatures use tabular figures in the same face, not a monospace one. Sizes: 14, 16, 20, 28.

## Layout

One sentence at the top says what is going on, for example "Kobra X is paused. Next printer free at 14:20." There are no stat tiles.

Printers follow, those that need a person first, then by finish time. Every printer gets a full-width bay, not a card in a grid. A bay that needs a person is taller and carries the instruction in plain words. A bay that is fine stays compact.

```
wide   [layers]  U1                 Cable clip x24            Free at 14:20   [spool][spool][spool][spool]
                 Snapmaker U1       Layer 112 of 240          1 h 12 min left   T1     T2     T3     T4

phone  U1                       14:20
       [layers]  Cable clip x24
                 Layer 112 of 240, 1 h 12 min left
                 (o)(o)(o)(o)
```

Text is left aligned. Times share one right edge, so finish times compare down the page.

Filament is drawn as a spool seen from the side: a ring whose thickness is what remains, in its real colour. An unknown amount is drawn as a full ring with no figure. An empty slot is an outline. A light filament on a light panel still needs a visible edge.

Slots are grouped by what feeds them, because the three machines differ. The X2D has two nozzles fed by an AMS. The U1 has four toolheads with one spool each. The Kobra X has one nozzle fed by an ACE. Do not flatten them into one strip.

## Not allowed

- Gradients, glows, glass, drop shadows, tinted near-black
- A grid of identical rounded cards, stat tiles, pill badges on everything
- Emoji or decorative icons
- All-caps labels, letter-spaced eyebrows, meta text joined with middle dots or dashes, arrows on buttons
- Monospace for numbers
- Entrance animations. The only motion is a layer being added, and it respects reduced motion
- Marketing words. Copy is plain, sentence case, and says what to do

## Floor

Body text meets 4.5:1 contrast in both themes. Touch targets are at least 44 px. Focus is visible. No horizontal scroll at 360 px. A lost connection to the server says so and keeps the last known state with its age.
