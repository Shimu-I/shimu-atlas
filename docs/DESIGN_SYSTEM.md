# Design System: "Aurora" (current)

Supplied by the owner as a mockup plus background artwork (`frontend/src/assets/aurora-book.webp`, the owner's own image). Tokens in `frontend/src/styles/tokens.css` are the source of truth; `npm run check:contrast` verifies every text/background pair in both themes.

| Role | Dark | Light |
|------|------|-------|
| Page | `#0b0a2b` | `#f4f1ff` |
| Sidebar | `#090824` | `#ebe6ff` |
| Card | `#16143f` | `#ffffff` |
| Raised | `#221f5a` | `#eee9ff` |
| Text | `#f1efff` | `#14122b` |
| Muted text | `#b9b4e8` | `#504d78` |
| Accent text | `#c9bcff` | `#4b30c4` |
| Brand gradient | `#6a3df0` to `#8a45e0` (dark), `#6a3df0` to `#4a55e0` (light), white label | |

- **Fonts:** Poppins 600/700 for headings (`font-display`), Inter Variable for the interface, Source Serif 4 for reading.
- **Shapes:** controls 12 px radius, panels 20 px.
- **Glass:** the `glass` and `glass-flat` utilities (translucent card, border, blur). The fixed `.app-bg` layer shows the artwork behind every screen, with a scrim so text stays readable.
- **Sidebar:** three states, saved in the browser: full, icon rail, hidden (hamburger in the top bar brings it back). Screens that are not built yet carry a "Soon" chip. The reader keeps a solid dark reading surface.

The older palettes below are kept as history only.

> **Update:** the palette was changed from Cherry Blossom (pink/red) to **Midnight Indigo** at the owner's request. The tokens in `frontend/src/styles/tokens.css` are the source of truth; the table below describes the new palette. Older sections that mention pink swatches are historical.

## Midnight Indigo palette

| Role | Dark | Light |
|------|------|-------|
| Page | `#0f1226` | `#f6f5ff` |
| Sidebar | `#0b0d1e` | `#ebe8ff` |
| Card | `#171a36` | `#ffffff` |
| Raised | `#21254c` | `#efedff` |
| Text | `#e8e6fa` | `#14122b` |
| Muted text | `#aeaad6` | `#504d78` |
| Accent text / links | `#b4a8ff` | `#4b30c4` |
| Primary button gradient | `#6d4aff` to `#3f6fe8` with white label | same |
| Headings | gradient `#d4cdff` to `#9fd0ff` | gradient `#3b25a8` to `#2f5fd0` |

The page also has a soft violet and blue radial glow behind the content. The button gradient was darkened slightly from the originally proposed `#7c5cff` to `#4f9cff` so that the white label passes WCAG AA contrast on both ends; `npm run check:contrast` enforces this in both themes.

# Design System — "Cherry Blossom"

Tokens live in `frontend/src/styles/tokens.css`. `npm run check:contrast` verifies every pairing below against WCAG AA in both themes.

## Palette (from the supplied card)

| Name | Hex | Role |
|------|-----|------|
| Raisin Black | `#2B181E` | Dark theme page background; light theme body text |
| Silver Pink | `#C8A8B6` | Dark theme secondary text |
| Desert Sand | `#ECC3A5` | Light theme sidebar |
| New York Pink | `#D88084` | Dark theme primary buttons and accents |
| Deep Puce | `#A65665` | Light theme primary buttons and accents |

Derived values (tints and shades made for readability, not on the card): page and surface tints, borders, the darker link colour in light mode (`#843A4A`), muted text in light mode, and error colours.

## Which text colour goes on which colour

Taken from the card's own heading colours:

| Background | Heading / accent text | Body text |
|------------|----------------------|-----------|
| Raisin Black (dark page) | Pink `#E39EB1` | Off-white `#E5DADE`; secondary Silver Pink |
| Desert Sand (light sidebar) | Navy `#1C3247` | Raisin Black |
| Light page tint | Navy `#1C3247` | Raisin Black; secondary `#6A4A57` |
| New York Pink (dark buttons) | — | Raisin Black label |
| Deep Puce (light buttons) | — | Pale peach `#FFF3E8` label |
| Silver Pink (reserved) | Plum `#41303A` | — |

The card's peach `#FFD4A7` on Deep Puce reaches only about 3.9:1, which is fine for large headings but not for button labels, so buttons use the paler peach above (4.65:1).

## Typography

- **Headings:** DM Serif Display (closest free match to the card's display serif).
- **Interface:** DM Sans.
- **Book reading surfaces:** Source Serif 4, kept for comfort over long passages.

## Rules

- Light theme is the default and follows the system preference; users can switch.
- Colour is never the only signal; icons and text accompany status colours.
- Reading surface text meets 7:1 contrast.
