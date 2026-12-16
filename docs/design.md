# Interface design

The reader is the person who runs the printers, often standing in a workshop with a phone. The fleet screen answers one question: which printer needs me now, and what do I do there?

The direction is called Studio. `docs/design/studio.html` is the reference. Open it in a browser. Match its proportions, colour and type, then handle the states it does not show.

## The idea

Each printer is a panel with a stage. On the stage, the job stands on its plate in three dimensions and grows layer by layer in the colours of its filament. The layers still to print are a dashed outline. This is the one expressive element, so everything around it stays plain. The drawing shows progress. It is not the real shape of the part, and its text equivalent says only the progress.

## Frame

- Wide: navigation at the left, content at the right. Phone: the product name and navigation in one row at the top that scrolls sideways.
- Navigation lists only pages that exist. Today those are Fleet and Printers.
- The heading says what needs doing, such as "Kobra X needs filament". One plain sentence under it covers the rest.
- Panels form a grid that fits one to four across. Those that need a person come first, then by finish time.

## Colour

| Name | Light | Dark | Use |
| --- | --- | --- | --- |
| page | `#F6F7F8` | `#15171A` | behind everything |
| surface | `#FFFFFF` | `#1F2226` | panels, navigation, dialogs |
| ink | `#14171A` | `#F1F3F5` | text |
| quiet | `#58616A` | `#A9B1BA` | secondary text |
| action | `#2456E6` | `#8FB0FF` | primary action, progress, selection |
| attention | `#B4461B` | `#FF9D73` | paused, failed, offline, plate to clear |

The stage takes a soft tint from the job's main filament colour, light in the light theme and deep in the dark one. Black, white and grey filament get a neutral tint. An idle printer has a neutral stage and an empty plate. Colour never carries the status alone. Words always do.

## Type and shape

Geist, one variable family, self-hosted. Heading 28, panel name 20, body 15, small 13. Weights 400, 500 and 650. Times and counts use tabular figures.

Corners follow size: dialogs and panels 20 px, buttons and fields 10 px, status labels fully round. No borders around panels and no shadows. The surface colour separates them from the page.

## Filament

A spool is a small ring that fills with what remains, with the percentage beside it. An unknown amount is a full ring and no figure. Spools are grouped by the unit that holds them, such as the spool holder, an ACE or an AMS. Each group is named and each spool has its slot number, so a person can walk to the right one. An empty slot keeps its place. Which nozzle or toolhead a slot feeds belongs on the printer's own details, not on every panel. Light filament on a light surface and dark on dark keep a visible edge.

## Managing printers

Add printer asks for brand, then model, then only the fields that model needs, then offers to check the connection. The check shows what the printer answered, or what to fix. Adding is allowed after a failed check, because the printer may be switched off. Removing asks first and names the printer. Saved access codes are never shown.

## Not allowed

- Gradients, glows, glass, drop shadows
- Decorative icons, emoji, stat tiles
- All-caps labels, meta text joined with middle dots or dashes, arrows on buttons
- Buttons that do nothing yet
- Entrance animations. The motion is a layer being added and a dialog opening, and both respect reduced motion
- Marketing words. Copy is plain, sentence case, and says what to do

## Floor

Text meets 4.5:1 contrast in both themes. Touch targets are at least 44 px. Focus is visible and returns to where it was when a dialog closes. No horizontal scroll at 360 px. A lost connection to the server says so and keeps the last known state with its age.
