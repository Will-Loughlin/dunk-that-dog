# Dunk That Dog!

A scrappy, hand-drawn game for phones. Hold the left or right side of the screen to slide the dog
(on his bum) along the platforms, drop him lower and lower, and time the last drop so he lands
in the wizard's cauldron. The wizard never stands still. A quick tap gives a little nudge; keep
holding and the push builds up to full speed.

The title screen is just the title and Play. While you play, the only things on screen are your
three hearts (top left) and a ring (top right) that inks in as you go down, with how far you've
got in the middle, so you can tell how long the whole thing is. It keeps the furthest you've got
this run and only shows 100% once he's in the pot. Sound and resetting your best time are in
the pause screen, which opens when you leave the game (or press Esc / P on a computer).

It's one long level that gets harder the further down you go: a warm-up, gaps to drop through,
slippery slopes, moving blocks, seesaws, a chute with one hole per row, then the final dunk.
Get him in and the cauldron erupts with confetti.

**It's part of a scavenger hunt.** Dunk the dog from the top and the end screen gives a clue to
find in real life, and a password box. The clue leads to the password, and the password brings up
a button to the prize. Once you've won, a *Your prize* button on the title screen takes you back to
the password box, so you don't have to play again. A run started with `?checkpoint` (from the last
ledge) is practice and doesn't show the clue.

The prize link is never in the code. `js/prize-box.js` holds it encrypted (AES-GCM, with the key
stretched from the password by PBKDF2), and only the right password unlocks it, in the browser.
Passwords ignore capitals and spaces at either end. To change the prize or the password, run
`PRIZE_URL='...' PRIZE_PASSWORD='...' node tools/seal_prize.mjs` (it writes a new `prize-box.js` and
checks it opens), and keep both out of the repo and out of commit messages.

You have three lives, shown as hearts in the corner (the only thing on screen while you play).
A fist, a ghoul, a hopper or missing the pot each cost one. Miss the pot and you're put back on the last
ledge. Lose all three and you start again from the top.

Don't hang about:

- **Fists** hide in the ceilings. Sit under one for more than a moment (0.9s near the top, 0.6s
  near the bottom) and it rattles out of the block, the phone rumbles, and it punches. There are
  none at first, then more and more the further down you go.
- **Ghouls** wait just off the paper, one each side, always level with the dog. Sit near either
  edge for 0.75s and that side's ghoul looms in, swinging up from the bottom of its drips, then
  swipes the dog back towards the middle. Move away while it looms and the swipe misses.
- **Hoppers** patrol some of the ledges, a little hop at a time. Touch one and it nips you.
  The dog can't jump, so a hopper never stands between where you land and the way off. Instead
  it guards the spot you drop in to. Wait at the edge above until it has hopped away, then drop
  in behind it and go. There are two near the top and more near the bottom, and the deeper ones
  hop faster. Every hopper leaves you somewhere to wait above it that isn't under a fist.

After a hit the dog flashes for a moment, and nothing can hit him again until he stops flashing.

**Play:** https://will-loughlin.github.io/dunk-that-dog/

- **Phone:** open the link, tap **Play**, then hold the left or right side of the screen.
- **Computer:** click and hold either side, or use the arrow keys (or A / D).
- For a full-screen app, use *Add to Home Screen*.

## How it's made

All the art is from photos of pen drawings (`tools/source/`). `tools/extract_assets.py`
cuts each drawing out of the paper, adds a hand-cut paper edge and a soft shadow, and saves
the sprites to `assets/sprites/`.

Every sprite uses the same scale, so the pen line has the same weight everywhere. Some
photos were taken nearer or further away than others, so each one first gets a single correction
worked out from its measured pen width (ink area ÷ skeleton length): ×1.21 for the block sheet,
×0.63 for the fist and the ghoul, ×0.91 for the impact burst, ×0.53 for the hopper. In the game, sprites are only moved, rotated
or mirrored, never stretched.

```
python tools/extract_assets.py   # rebuild sprites from the photos (numpy, opencv, scikit-image, pillow)
node tools/bot.mjs               # robot plays the level with the real physics + layout checks
                                 # (it presses and holds like a thumb; --analog for smooth steering)
node tools/bot.mjs 1 --dawdle    # ...plus robots that sit still after each landing
node tools/bot.mjs 1 --hazards   # ...plus what hit whom, and a robot that ignores the hoppers
python -m http.server 8123       # then open http://localhost:8123
```

Handy URL options: `?checkpoint` starts on the last ledge (the time isn't kept), `?play` skips the
title screen, `?debug` shows the collision shapes.

### Code

| File | What it does |
| --- | --- |
| `js/physics.js` | Dog (two circles), block collisions, wizard movement, dunk detection. No DOM, so the robot uses it too |
| `js/hazards.js` | Where the fists and hoppers go, when fists punch, how hoppers hop, and the ghouls that swipe from the edges. Also no DOM |
| `js/levels.js` | The level layout, built from the five block strips |
| `js/render.js` | Canvas drawing at one shared scale, paper texture, camera. Draws the scenery in strips near the camera |
| `js/confetti.js` | The finale: thousands of tumbling, fluttering paper bits and streamers |
| `js/fx.js` | Splashes, dust, speed lines, bubbles, shouty words |
| `js/input.js` | Hold-a-side controls (touch or mouse), arrow keys, and how the push builds up |
| `js/audio.js` | Synthesised sound effects |
| `js/haptics.js` | Rumbles: `navigator.vibrate` on Android, a tap trick on iOS 18+ |
| `js/prize.js` | The scavenger-hunt clue, and unlocking the prize link with the password |
| `js/prize-box.js` | The prize link, encrypted. Made by `tools/seal_prize.mjs` |
| `js/main.js` | Screens, checkpoint, saving your best time, the game loop |
