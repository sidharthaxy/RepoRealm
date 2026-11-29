# RepoRealm art direction

This document is the visual rulebook for RepoRealm. The renderer (`packages/client/src/world`), the sprite generator (`packages/client/src/forge`), and the UI kit (`packages/client/src/ui`) follow it. Colours and type live in `design/tokens.css`.

## 1. What we take from the reference

The reference screenshots (a tavern, a dungeon, a forest camp, a village) share one look. We match the look, never the pixels: every tile, sprite, and icon in RepoRealm is drawn by our own code (section 9).

| Trait in the reference | Our rule |
|---|---|
| Fixed isometric camera looking down into cut-away rooms | 2:1 isometric projection, no camera rotation, back walls only |
| Rooms sit on a thick floor slab over a dark void | Every Area floats on a slab with visible foundation bricks |
| Chunky dark outlines around every object | One-pixel outline in `ink` on every sprite silhouette |
| Warm candle, hearth, and torch light against cool stone | A multiply lightmap over a dim, cool ambient, plus additive flame glow |
| Chibi heroes about 2.5 heads tall with big hair | 24 × 32 pixel character canvas, head about 45% of the height |
| Speech bubbles and HP bars over heads | Pixel bubbles and bars drawn in the world overlay, never darkened by lighting |
| Portrait, hearts, and mana pips top left; resource counters top right | Same layout, with RepoRealm meanings (section 8) |
| Parchment scroll banner for titles | Area title card on every Area entry |

## 2. Projection and pixel grid

- **Tile:** 32 × 16 pixels on the floor (2:1 dimetric). World `(i, j)` maps to screen `x = (i − j) × 16`, `y = (i + j) × 8 − z`, where `z` is height in pixels.
- **Heights:** tavern and hall walls 72 px, crypt walls 40 px, floor slab 20 px deep, table top 11 px, chair seat 7 px.
- **Native viewport:** about 480 × 270 pixels. The canvas scales it by a whole number (`zoom = floor(min(width / 480, height / 270))`, at least 2), so pixels stay square and crisp. The mouse wheel changes zoom by one step.
- **Pixel snapping:** the world is drawn into a native-resolution texture with every sprite on whole pixels, then scaled up with nearest-neighbour filtering. The camera's fractional offset is applied after scaling, so motion stays smooth while pixels stay on the grid.
- **Facings:** characters face one of four iso diagonals. We draw front-right and back-right; left facings are mirrored.

## 3. The diorama

- Only the two back walls of a room are full height. The front edges are cut away and show the floor slab: a band of foundation bricks that darkens to the void.
- Interior walls (crypt partitions) are thick blocks with their top surface visible.
- A wall or tall prop in front of the player fades to 45% opacity while it covers them.
- The void behind everything is `void` (#0b0a10) with a faint vignette. The forest has no void; trees fill the frame edges.

## 4. Palette

Each material is a ramp from dark to light. Sprites use only ramp colours plus `ink` (outline) and `glint` (specular).

| Ramp | Colours (dark → light) |
|---|---|
| ink / glint | #1a1220 / #fff6d8 |
| Warm stone (tavern, hall) | #3b302c #5a4a40 #7d6a5a #a08a72 #c2ab8c #dcc8a6 |
| Cold stone (crypt) | #151824 #232838 #343b50 #4a536b #636e88 #8590a8 |
| Wood | #2a1810 #4a2a18 #6b3e22 #8c5530 #ad6f40 #c98e58 |
| Plaster | #6e604f #8a7a68 #b8a68c #d6c6a8 |
| Crimson cloth | #3a1018 #6a1c22 #922a2a #b8443a #d86a4a |
| Grass | #0f1a12 #1a2c18 #26401f #355628 #4a6e30 #62883c |
| Dirt | #2a1e14 #46321f #5e4429 #7a5a36 #987446 |
| Thatch | #3e2a12 #6b4a1e #8f6a2c #b28a3c #cfa850 |
| Fire | #7a1e0e #c8401a #f07a22 #ffb444 #ffe28a #fff6d0 |
| Ghost | #2a4a5a #5a8a9a #9ad0d8 #d8f4f4 #ffffff |
| Gremlin | #1a2e14 #2e4e1e #4a7a2a #6ea23a #9ccb52 |
| Lich robe / bone / soulfire | #1e1430 #3a2456 #5a3a82 #7e58ae / #4a4238 #8a7e6a #c8bca0 #ece2c8 / #1a5aa8 #3aa0f0 #9ae4ff |
| Kiro purple (Familiar glow, agent UI) | #1e0a4a #3e1a8a #6a2fd8 #9046ff #b88aff #e2d2ff |
| Kiro ghost body | #a68cf0 #c9b8ff #e4dcff #ffffff |
| Mana (XP pips) | #14205a #2a5ad0 #4aa0ff #9ad8ff #e8faff |

## 5. Outline and shading

- Light comes from the upper left. On boxes: top face lightest, left (south-west) face mid, right (south-east) face darkest.
- Top faces get a one-pixel bevel highlight on their front edges; vertical box corners get a one-pixel highlight.
- Every sprite silhouette gets a one-pixel `ink` outline after drawing (automatic pass).
- Materials carry texture in world coordinates (bricks, planks, flagstones), so neighbouring tiles join without seams.
- No anti-aliasing and no gradients inside sprites; gradients belong only to the lightmap.

## 6. Lighting

- **Ambient** per Area: tavern warm dusk (#6a5a6e), hall (#6e6478), crypt cold (#3a4060), forest night (#3c4a52).
- **Point lights** (candles, torches, hearth, braziers, portals, Ghost glow) are soft radial gradients added into a lightmap, which multiplies the scene. Flames flicker by a per-light hash, never by randomness.
- **Glow:** flame cores and magic add a small additive halo on top, so fire reads as brighter than white stone.
- **Cold light:** windows add a blue-white light shaft.
- **Room health (crypt):** `haunt = min(1, (ghosts + gremlins + spikes) / 4)`. A haunted Room has its torches out, a lower ambient, and green fog; a clean Room has every torch lit. The change animates over 1.5 seconds.

## 7. Characters and creatures

### Adventurers

- Canvas 24 × 32, feet at row 30. Head 14 × 12, body 10 × 7, legs 4 rows. Eyes are 1 × 2 dark pixels with a highlight pixel.
- Frames: idle (2, a one-pixel breath), walk (4, leg swing and one-pixel bob), sit, cast (2), cheer, and high-five.
- A soft ink blob shadow sits under every character.
- The six Classes each have a costume:

| Class | Look |
|---|---|
| Ghost Hunter | spiky hair, green cloak, short sword |
| Illusionist | tall star hat, violet robe |
| Warlock | dark hood, green soul-glow hands |
| Artificer | goggles, leather apron, wrench |
| Bard | feathered red cap, lute on the back |
| Oracle | white-blue robe, staff with an orb |

### Enemies and allies

| Thing | Look | Size |
|---|---|---|
| Ghost (failing test) | cyan tattered spirit with clawed arms, angry brows, glowing eye pits and a jagged mouth, bobbing; never white, so it can't be mistaken for the Kiro Familiar | 22 × 24 |
| Gremlin (issue) | green goblin, big ears, spear, red eyes | 18 × 22 |
| Merge Lich (failing PR) | horned skull helm, violet robe, soulfire eyes, scythe; magenta HP bar | 48 × 56 |
| Spike trap (lint error) | floor plate with iron spikes that rise and fall | 1 tile |
| Familiar (Kiro agent) | the Kiro ghost, redrawn as pixel art: round white body leaning forward, two black oval eyes, wavy three-lobe hem with a tail at the lower left, lavender shading, Kiro-purple (#9046ff) glow; raises a little arm with a "!" bubble to ask permission | 18 × 22 |
| Forest creatures (open bugs) | S beetle, M pumpkin imp, L bramble spider | 16 / 22 / 34 px |

## 8. UI kit

### Panels and frames

- **Parchment panel:** cream paper (#e8d5a8 → #cdb07a) with a dark wood frame, three-pixel corners, and an ink outline. Used for cards, the Bounty Board, and the Waystone Directory.
- **Wood panel:** dark plank fill, used for the chat, action bar, and counters.
- **Scroll banner:** parchment band with rolled ends and an ink outline. Area title on entry, then it shrinks to a small top-centre label.
- **Buttons:** wood plank with a one-pixel highlight on top. Pressed state moves the label down one pixel. The primary button is crimson with gold text.
- All frames are 9-slice images generated in code and scaled with `image-rendering: pixelated` at the current zoom.

### HUD layout (world screen)

```
┌──────────────────────────────────────────────────────────────────────┐
│ ← [portrait] ♥♥♥♥♥  Lv 4 Ghost Hunter      👻 3  👺 2  💀 1  ⚠ 4  ✦ 465 │
│              ■■■■□  Wandering Soul #7                                 │
│                                                                      │
│              (toasts stack here, top centre)                         │
│                                                                      │
│                         WORLD (PixiJS canvas)                        │
│                                                                      │
│                     [E] Inspect Ghost   (prompt)                     │
│ ┌chat────────────┐                                                   │
│ │ #src/components │          ╔═══ THE HAUNTED TAVERN ═══╗   [⌖][☰][✋] │
│ └────────────────┘          (scroll banner on entry)      [🔥][👤][⚙] │
└──────────────────────────────────────────────────────────────────────┘
```

| HUD element | Reference element | RepoRealm meaning |
|---|---|---|
| Portrait | hero face | your Adventurer, drawn from your own sprite |
| Hearts | health | Player HP (spike traps drain it) |
| Blue pips | mana | XP progress to the next level |
| Counters (top right) | gold, meat, stone, wood | Ghosts, Gremlins, Liches, Spike traps in this Area, then your XP |
| Scroll banner | marketing caption | Area name on entry |
| Back arrow | back | leave to your Guild Hall (or the title screen from the Hall) |

### Type

- **Pixelify Sans** (SIL OFL) for all UI text: 14 px body, 18 px headings, 28–40 px banner titles, each with a two-pixel ink outline drawn by text shadows.
- **Silkscreen** (SIL OFL) for counters, key hints, and the tiny name tags drawn inside the world (8 px, thresholded to hard pixels).

## 9. Asset pipeline: the Sprite Forge

Every tile, prop, character, icon, and UI frame is drawn at start-up by deterministic TypeScript (`packages/client/src/forge`) into pixel buffers, then turned into PixiJS textures or CSS images. There are no image files to license, the palette stays consistent, and the same input always gives the same art.

1. A `PixelBuffer` holds RGBA pixels and offers pixel-exact primitives: rectangles, ellipses, iso boxes, cylinders, and polygons.
2. **Material shaders** colour each face pixel from its world coordinates (bricks, planks, flagstones, grass, thatch), so textures line up across tiles.
3. **Automatic passes** add the ink outline, top-face bevels, and corner highlights.
4. Characters are built from layers (legs, body, arms, head, face, hair or hat, held item) driven by a Class costume and a frame number.
5. Fonts come from Fontsource packages (SIL OFL), listed in `assets/LICENSES.md`.

## 10. Time of day

The world follows the viewer's own clock by default. Settings offer **Follow my clock**, **Fast cycle** (a whole day every 4 minutes), and **Pick an hour**. The HUD shows a clock chip with a sun or moon icon, the time, and the phase.

| Phase | Hours | Sky in the windows | Light through the windows |
|---|---|---|---|
| Night | 20:00–05:00 | deep blue glass, full moon, falling snow | cold moonlight (#6a8ad8) |
| Dawn | 05:00–08:00, peak 06:30 | pink to lavender bands, a low sun | rose (#ffb8a0) |
| Day | 08:00–17:00 | pale blue bands, soft clouds, a small sun | warm sun (#fff2d6), wider and brighter |
| Dusk | 17:00–20:00, peak 18:30 | orange to violet bands, first stars | amber (#ff9a5a) |

Skies are quantised into five bands with a checker dither on band edges, so they read as painted pixel art rather than gradients. The window frame, mullions, and the snow on the outer ledge never change; only the glass crossfades between keyframes.

**Where daylight reaches.** Outdoors (the Haunted Forest), and indoor Areas with at least one window (the Tavern, every Guild Hall). Crypts are underground with no windows: their lighting never changes with the clock, and their torches answer only to Room health.

**Fire follows daylight.** In a daylit Area, candles, sconces, candelabras, the hearth, campfires, lanterns, hut windows, and jack-o'-lanterns burn only while the sun is below their own threshold (0.25 to 0.5, chosen by a hash of the light), so at dusk they come on one by one and at dawn they go out one by one. A cold hearth or campfire keeps a faint ember glow and sends up a thin curl of smoke. Magic light never changes: Portals, Waystones, cauldrons, Ghosts, and the Kiro Familiar glow at any hour.

**Ambient.** Daylit Areas blend their ambient light between night and day values (Tavern #8c7c8e → #faf2e4, Hall #8a8296 → #f6f0e6, Forest #5c6c86 → #fff8ea), with rose at dawn and amber at dusk. Forest mist thins by about three-quarters in full daylight.

**Looking outside.** Standing at a window and pressing E describes the sky and time ("Dusk, 18:20. The sky over Hollowmere burns orange, and the lamps are being lit.").

## 11. Halloween dressing

| Element | Where | Notes |
|---|---|---|
| Jack-o'-lanterns | Tavern bar and feast table, beside the Tavern door; Guild Hall beside the Tavern door, Forest gate, and every Portal; Crypt Lobby entrance; Forest hut doors and path sides | small (variant 3), big (4), and a pumpkin pile topped with a jack (5); triangle eyes and a toothy grin that glow when lit and read as dark hollows when not |
| Garlands | along both back walls of the Tavern and every Guild Hall | sagging string between brass pins; orange and purple pennants with a tiny pumpkin every third charm |
| Hazel the Hedge Witch | Tavern, at the cauldron beside the hearth | plum robe, violet witch hat with an orange band and gold buckle, green magic in hand; talk to her for a fortune drawn from your Guild's real Ghost and Gremlin counts |
| Morwen of the Wood | Haunted Forest, at the campfire pot | green skin, black robe and hat with a moss band, holds a broom; talk to her to open Roll the Dice |
| Brooms | leaning by Hazel's cauldron and at the witch's hut | straw fan bound with red twine |
| Flying witch | Forest sky at night | crosses the view every 22 seconds with a ground shadow; drawn above the lightmap so she reads against the dark |
| Bats | Forest after dark, Crypts always | small violet silhouettes with red eyes, circling |

Residents are scripted characters, not coworkers: they never trigger encounters, cards, or high-fives.

## 12. Screens

| Screen | Contents |
|---|---|
| Title | Logo scroll, "Enter as Guest" and "Sign in with GitHub", the Tavern scene panning behind |
| Guild Hall | Foyer with velvet rope, Waystone, Bounty Board, trophy shelf, Guild banners, one Portal per Crypt, Tavern door, Forest gate |
| Crypt | Rooms per folder, Lobby with Antechamber (Merge Lich) and sealed Vault, Ghosts, Gremlins, spike traps, Gravestones, Familiar |
| Haunted Tavern | One door, bar and keeper, long feast table on a crimson rug, small Tables with topic signs, hearth, windows, notice board, Waystone |
| Haunted Forest | Clearing with huts, paths, campfire, mist, creatures sized S/M/L, Bounty Board with Roll the Dice |
| Panels | Inspect card (Ghost, Gremlin, Lich, spike trap), Adventurer Card, Waystone Directory, Bounty Board and Roll the Dice, Familiar permission prompt, encounter prompt, settings, demo script |
