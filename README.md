# <img src="icon.svg" width="28" alt=""> Photo Tangram

Turn anything in a photo into a seven-piece tangram: **https://ionicabizau.github.io/photo-tangram/**

![Two geese recognised in a photo, each rebuilt from the seven tangram pieces](docs/screenshot.png)

Everything runs in the browser. There is no server, account or API key, and the page's content security policy stops it from contacting any other site, so photos stay on your device.

## What it does

- **Recognises objects** (80 everyday kinds: people, animals, vehicles, furniture…) and makes a tangram of each. Tap anything else to add it.
- **Arranges the seven pieces** to match the outline. Pieces never overlap and always hold together. Use classic 45° turns or any angle.
- **Packs back into the square**, to show that it is the same seven pieces.
- **Lets you take over**: drag, turn and flip pieces while the match score updates, or fix the outline with a brush.
- **Mosaic**: the whole photo as a grid of tangram squares.
- **Saves** PNG and SVG.

Keyboard, with the photo focused: Enter picks the next piece, arrows move it (Shift for bigger steps), `[` and `]` turn it, F flips the parallelogram.

## How it works

1. [EfficientDet-Lite0](https://ai.google.dev/edge/mediapipe/solutions/vision/object_detector) finds objects, and MagicTouch cuts out their outlines, both through MediaPipe. They are a 23 MB download the first time. If they cannot load, the shape is cut out by colour instead.
2. The outline is scaled to the area of the tangram set, so a perfect match would cover it exactly.
3. Several web workers run simulated annealing (`js/solver.js`). The cost counts bare and overshot area, overlaps, and gaps between pieces. Quick coarse runs find candidates, and the best are refined.

The match score is the shared area divided by the combined area of outline and pieces. Seven pieces can only do so much: 75 to 85% is typical for animals.

## Run it locally

No build step. Serve the folder with any static server and open it:

```sh
python3 -m http.server
npm test        # solver, geometry and mask tests (Node 20+)
```

## Credits

Code: MIT. MediaPipe Tasks Vision 0.10.21 and its models: Apache 2.0 (`vendor/mediapipe/LICENSE`). Jost typeface: OFL (`fonts/LICENSE`).

Sample photos, all CC0 from Wikimedia Commons: [swan](https://commons.wikimedia.org/wiki/File:Swan_(50216).jpg) by Champ0999, [cat](https://commons.wikimedia.org/wiki/File:A_photo_of_a_cat_sitting_down.jpg) by Asabae2752, [dog](https://commons.wikimedia.org/wiki/File:A_dog_sitting_outside_near_a_lake.jpg) by Kristin Hardwick, [teapot](https://commons.wikimedia.org/wiki/File:Teapot_MET_DP207945.jpg) from The Metropolitan Museum of Art, [geese](https://commons.wikimedia.org/wiki/File:Photo_of_an_Ashy_headed_Goose_walking_on_grass_with_a_Canada_Goose_in_the_background.jpg) by Slyflies.
