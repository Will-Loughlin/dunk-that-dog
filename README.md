# Dunk That Dog!

A scrappy, hand-drawn tilt game for phones. Tilt your phone left and right to slide the dog
(on his bum) along the platforms, drop him lower and lower, and time the last drop so he lands
in the wizard's cauldron. The wizard never stands still.

It's one long level that gets harder the further down you go: a warm-up, gaps to drop through,
slippery slopes, moving blocks, seesaws, a chute with one hole per row, then the final dunk.
Get him in and the cauldron erupts with confetti.

You have three lives, shown as hearts in the corner (the only thing on screen while you play).
A fist, a ghoul or missing the pot each cost one. Miss the pot and you're put back on the last
ledge. Lose all three and you start again from the top.

Don't hang about:

- **Fists** hide in the ceilings. Sit under one for more than a moment (0.9s near the top, 0.6s
  near the bottom) and it rattles out of the block, the phone rumbles, and it punches. There are
  none at first, then more and more the further down you go.
- **Ghouls** wait just off the paper, one each side, always level with the dog. Sit near either
  edge for 0.75s and that side's ghoul looms in, swinging up from the bottom of its drips, then
  swipes the dog back towards the middle. Move away while it looms and the swipe misses.

After a hit the dog flashes for a moment, and nothing can hit him again until he stops flashing.

**Play:** https://will-loughlin.github.io/dunk-that-dog/

- **iPhone:** open the link in Safari, tap **Play** and allow motion access.
- **Android:** open the link in Chrome and tap **Play**.
- **Computer:** use the arrow keys (or A / D).
- **No tilt sensor?** Hold the left or right side of the screen.
- For a full-screen app, use *Add to Home Screen*.

## How it's made

All the art is from photos of pen drawings (`tools/source/`). `tools/extract_assets.py`
cuts each drawing out of the paper, adds a hand-cut paper edge and a soft shadow, and saves
the sprites to `assets/sprites/`.

Every sprite uses the same scale, so the pen line has the same weight everywhere. Some
photos were taken nearer or further away than others, so each one first gets a single correction
worked out from its measured pen width (ink area ÷ skeleton length): ×1.21 for the block sheet,
×0.63 for the fist and the ghoul, ×0.91 for the impact burst. In the game, sprites are only moved, rotated
or mirrored, never stretched.

```
python tools/extract_assets.py   # rebuild sprites from the photos (numpy, opencv, scikit-image, pillow)
node tools/bot.mjs               # robot plays the level with the real physics + layout checks
node tools/bot.mjs 1 --dawdle    # ...plus robots that sit still after each landing
python -m http.server 8123       # then open http://localhost:8123
```

Handy URL options: `?checkpoint` starts on the last ledge (the time isn't kept), `?play` skips the
title screen, `?debug` shows the collision shapes.

### Code

| File | What it does |
| --- | --- |
| `js/physics.js` | Dog (two circles), block collisions, wizard movement, dunk detection. No DOM, so the robot uses it too |
| `js/hazards.js` | Where the fists go, when they punch, and the ghouls that swipe from the edges. Also no DOM |
| `js/levels.js` | The level layout, built from the five block strips |
| `js/render.js` | Canvas drawing at one shared scale, paper texture, camera. Draws the scenery in strips near the camera |
| `js/confetti.js` | The finale: thousands of tumbling, fluttering paper bits and streamers |
| `js/fx.js` | Splashes, dust, speed lines, bubbles, shouty words |
| `js/input.js` | Phone tilt (with iOS permission), keyboard, touch |
| `js/audio.js` | Synthesised sound effects |
| `js/haptics.js` | Rumbles: `navigator.vibrate` on Android, a tap trick on iOS 18+ |
| `js/main.js` | Screens, checkpoint, saving your best time, the game loop |
