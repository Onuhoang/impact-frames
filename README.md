# Impact Frames

Turn any photo or short video into anime impact frames. Download `index.html`, double-click it, drop a file in.

![One demo scene drawn in five impact frame styles](docs/styles.jpg)

Those six pictures come straight out of the tool. The scene is original art, drawn in code.

![The tool, holding a burst frame](docs/desktop.png)

**Your files never leave your device.** The whole tool is one HTML file. It makes no network requests, and a security rule inside the page tells the browser to block any. It works with the internet off.

> **Flashing images.** Impact frames flash fast and can trigger seizures in people with photosensitive epilepsy. The preview starts slowed down. The Gentle switch removes white flashes and inverted frames, softens contrast and holds each drawing longer. The flash count on the page is a rough estimate, not a safety test. Warn your viewers.

## How to use it

1. Open `index.html` in Chrome or Edge.
2. Drop in a photo or a video, or paste a picture.
3. For a video, likely hits are marked on the timeline. Drag them, add your own, or delete the wrong ones.
4. Click the picture where the hit lands. The lines point there.
5. Pick a style and press Reroll until you like it.
6. Save a frame, the whole clip, or every drawing.

| Style | What you get |
| --- | --- |
| Full hit | White flash, negative, then a shuffled mix of the others, then a camera shake |
| Negative | Inverted black and white, with torn edges |
| Ink | Solid blacks, line art, halftone dots, focus lines and splatter |
| Speed | Zoom blur with dense radial lines, in colour |
| Burst | Two colour plates printed slightly out of line, over a sunburst |
| Slash | The picture cut in two and slid apart |

Every drawing lasts 1 to 4 frames at 24 fps, and the same drawing never comes twice in a row.

## What it saves

- **PNG** of the frame on screen, at the size of your file (up to 3840 px).
- **MP4 or WebM** of the whole clip, up to 1920 px on the long side, with the video's own sound.
- **ZIP of PNGs** with every drawing, plus `timing.csv` with start times and hold lengths, for placing them by hand in a video editor.

## How it finds hits

It measures how much the picture changes about 15 times a second and how sharply the sound gets louder every hundredth of a second. When both jump together, that is a strong hit. The focus point starts where most of the movement was.

It does not understand the scene. A hard cut looks like a hit, and a hit in the middle of constant loud music can be missed.

## Limits

- Clips record in real time, so a 20 second video takes at least 20 seconds to save. Keep the tab open.
- Made for short videos. Past about 30 seconds the movement check gets coarser.
- Saved clips run at about 30 fps with slightly uneven frame times, and a slow computer can drop frames. The ZIP is always exact.
- MP4 depends on the browser. If yours cannot record it, only WebM is offered.
- Tested in Chrome and Edge on Windows. Safari, Firefox and real phones are untested.
- Videos must be in a format your browser can play. MP4 (H.264) and WebM are safe choices.

## Tests

You need Node 22 or newer, Chrome or Edge, and ffmpeg. There is nothing to install.

```
node tests/run.mjs
```

The tests open the page in a hidden, muted browser. They make their own photo and videos with hits planted at known times, then check that the hits are found, that every style looks different, and that the saved PNG, WebM, MP4 and ZIP files open and are not blank. `node tests/pictures.mjs` redraws the pictures on this page.

## Good first issues

1. **Tell cuts from hits.** Compare the frames before and after a jump. If the whole picture changed and stayed changed, mark it as a cut. See `findHits`.
2. **Transparent line overlays.** Add a save option with only the speed lines on a transparent background. `rays` already draws them separately.
3. **Move the focus during a hit.** Let the focus point follow the movement from one drawing to the next.
4. **Undo.** One step back after a reroll, a delete or a style change.
5. **Firefox and Safari.** Run the tool there, write down what breaks, and fix one thing.

The code is in `index.html` in four parts: the engine, the demo scene, the file writers and the page. A new style is one function in `paint`, plus its name in the style list.

## Licence

MIT. See [LICENSE](LICENSE). What you make with it is yours.
