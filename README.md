# Conway's Last Tower

Each generation of Life is one floor of a voxel tower. The bootloader seed fixes the ruleset, the grid-size tier, the voxel shape, the skin, the visual (palette and cap), the rarity, and the opening soup. Restart always returns to that soup.

The live token plays. The animated thumbnail starts at generation 1 for Maze and at generation N for the other rulesets on an N×N grid. The UI is hidden and the camera uses fixed full-cube framing.

## Controls

- Space — play / pause. In edit mode, Space starts from the canvas.
- While paused: Left / Right step one generation. The scrubber walks the retained history.
- Edit — collapse the tower to the current layer and draw.
- Clear — wipe the canvas (edit mode).
- Restart — back to the token's generation 0, at the token's full grid size.
- R — rotate the selected stamp. F — flip it. Esc — drop the stamp.
- Grid slider — edit mode only. Shrinks or grows the canvas between 8 and the token's grid size. The existing drawing stays centered.
- Ruleset — edit mode only. Choose the minted ruleset or one below it in this order from lowest to highest, Classic, HighLife, Day & Night, Maze. Start applies the selection to the edited canvas. Restart restores the minted ruleset and opening soup.

## Traits

Rarity is a public feature (`Common` through `Legendary`), scored from the other traits. It is not a separate roll.

| Feature | Values |
| --- | --- |
| Ruleset | Classic, HighLife, Day & Night, Maze |
| Shape | Cube, Cylinder, Sphere |
| Grid Size | Small (64–85), Medium (86–106), Large (107–128) |
| Skin | Hue family, or Greyscale / Spectrum when the palette overrides it |
| Visual | Palette tower and cap, e.g. `Colored Tower / White Cap` |
| Rarity | Common, Uncommon, Rare, Epic, Legendary |

## Develop

```bash
npm install
npm run dev
npm run test
npm run build
```

`public/bootloader.js` is the boot:web@1.0.0 runtime. Vite copies it into `dist`. Leave the script tag in `index.html` as a plain script. Do not bundle it.

Local seed: `?s=` plus 64 hex characters. Add `&c=true` to run the same capture sequence as Bootloader. The sequence plays once per page load.

With `npm run dev` running, open `/sheet.html` to generate batches of 128 tokens. Artwork renders automatically as cards come into view. Select feature values to filter the batch, or click an artwork to open the live token in a new tab. The production build in `dist` excludes the contact sheet.

## Mint

Zip the **contents** of `dist`, so these sit at the root of the zip:

- `index.html`
- `bootloader.js`
- `manifest.json` (`boot:web@1.0.0`, capture mode `trigger`, 600×600, 3000 ms GIF)

Upload that zip as a generic-web project. The app calls `$bootloader.capture()` when it draws the opening frame, then advances at the live token's pace of 12 generations per second with the camera fixed. The capture browser needs WebGL. Bootloader scales the GIF to at most 600 pixels on its longest side and applies a 10 MB limit.

A local Large Day & Night capture (`110×110`, eight soup attempts) took about 140 ms for the soup gate and about 250 ms to fast-forward the cube and draw the frame. That stays on the main thread.
