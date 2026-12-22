# Dunk That Dog!

A scrappy, hand-drawn tilt game for phones. Tilt your phone left and right to slide the dog
(on his bum) along the platforms, drop him lower and lower, and time the last drop so he lands
in the wizard's cauldron. The wizard never stands still.

It's one long level that gets harder the further down you go: a warm-up, gaps to drop through,
slippery slopes, moving blocks, seesaws, a chute with one hole per row, then the final dunk.
Miss the pot and you go back to the last ledge, not the top. Get him in and the cauldron
erupts with confetti.

**Play:** https://will-loughlin.github.io/dunk-that-dog/

- **iPhone:** open the link in Safari, tap **Play** and allow motion access.
- **Android:** open the link in Chrome and tap **Play**.
- **Computer:** use the arrow keys (or A / D).
- **No tilt sensor?** Hold the left or right side of the screen.
- For a full-screen app, use *Add to Home Screen*.

## How it's made

All the art is from four photos of pen drawings (`tools/source/`). `tools/extract_assets.py`
cuts each drawing out of the paper, adds a hand-cut paper edge and a soft shadow, and saves
the sprites to `assets/sprites/`.

Every sprite uses the same scale, so the pen line has the same weight everywhere. The
building-block sheet was photographed from a bit further away, so it gets one correction (×1.21,
measured from the pen width) to match the rest. In the game, sprites are only moved, rotated
or mirrored, never stretched.

```
python tools/extract_assets.py   # rebuild sprites from the photos (numpy, opencv, scikit-image, pillow)
node tools/bot.mjs               # robot plays the level with the real physics + layout checks
python -m http.server 8123       # then open http://localhost:8123
```

Handy URL options: `?checkpoint` starts on the last ledge (the time isn't kept), `?play` skips the
title screen, `?debug` shows the collision shapes.

### Code

| File | What it does |
| --- | --- |
| `js/physics.js` | Dog (two circles), block collisions, wizard movement, dunk detection. No DOM, so the robot uses it too |
| `js/levels.js` | The level layout, built from the five block strips |
| `js/render.js` | Canvas drawing at one shared scale, paper texture, camera. Draws the scenery in strips near the camera |
| `js/confetti.js` | The finale: thousands of tumbling, fluttering paper bits and streamers |
| `js/fx.js` | Splashes, dust, speed lines, bubbles, shouty words |
| `js/input.js` | Phone tilt (with iOS permission), keyboard, touch |
| `js/audio.js` | Synthesised sound effects |
| `js/main.js` | Screens, checkpoint, saving your best time, the game loop |
