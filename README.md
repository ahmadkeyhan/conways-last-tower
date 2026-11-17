# Conway's Last Tower

Each generation of Life is one floor of a voxel tower. The fxhash seed fixes the ruleset, the grid-size tier, the voxel shape, the skin, the visual (palette and cap), the rarity, and the opening soup. Restart always returns to that soup.

The live token plays. The thumbnail is the tower after it has grown into a full cube, with the UI hidden.

## Controls

- Space — play / pause. In edit mode, Space starts from the canvas.
- While paused: Left / Right step one generation. The scrubber walks the retained history.
- Edit — collapse the tower to the current layer and draw.
- Clear — wipe the canvas (edit mode).
- Restart — back to the token's generation 0, at the token's full grid size.
- R — rotate the selected stamp. F — flip it. Esc — drop the stamp.
- Grid slider — edit mode only. Shrinks or grows the canvas between 8 and the token's grid size. The existing drawing stays centered.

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

Deploy the `dist` folder. It already contains `fxhash.min.js`. The snippet stays a separate file. Do not bundle it.

## Mint checklist

Set these on the fxhash release form:

- Capture trigger: `$fx.preview()`. The capture path in `src/App.tsx` calls it after the tower is a full cube.
- Turn GPU capture on. The image is a Three.js WebGL frame. A CPU capture comes out blank.
- Leave fast-capture off. That context runs without a GPU.
- The platform still snapshots at 300 seconds if `preview()` never fires. The code fires it as soon as the cube is committed.

A local Large Day & Night capture (`110×110`, eight soup attempts, `?preview=1`) took about 140 ms for the soup gate and about 250 ms to fast-forward the cube and draw the frame. That stays on the main thread. It does not need to be split across frames.
