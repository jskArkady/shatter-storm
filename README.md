# ⚡ Shatter Storm

A browser-based brick breaker game with layered Three.js visuals, satisfying destruction, and endless stages.

## 🎮 How to Play

Open `index.html` in any modern browser. No server or build tools required.

### Controls

| Input | Action |
|---|---|
| Mouse / Touch | Move paddle |
| Left / Right or A / D | Move paddle with the keyboard |
| Click / Space | Fire a pair of bullets using one shot |
| ESC / P | Pause |
| Q | Pause, then press again to quit and view results |
| M | Mute (remembered) |

Menu buttons support Tab and Enter/Space, including world selection and rankings. Small screens use a scrollable menu with touch-sized controls. During play, the **Pause** button opens **Resume** and **Quit** controls. After the **Resume** button, play waits one second so you can move the paddle back. The speaker button mutes the game.

### Rules

- Break all bricks to clear the stage
- Catch falling items for power-ups
- Don't let the ball fall — you have 3 lives
- Stages 1–10 are hand-designed; stage 11+ cycles through corridor, cluster, and crossing patterns with seeded random HP bricks
- Even early stages get a light density boost, while mid and late stages pack in much harder
- Each stage starts with 10 shots plus 10 more for every 10 stages reached. Stages 1–9 start with 10 shots, stages 10–19 with 20, and stages 20–29 with 30, before upgrades.
- With 1–5 bricks left and no destruction for 8 seconds, cleanup support refills ammo to 3 shots if you have fewer. Further refills wait another 8 seconds; pauses do not advance this timer.
- After 8 seconds in a row with 5 or fewer balls, the next brick you hit with a ball or a shot drops a Multi Ball. Pauses do not advance this timer either.
- After the clear celebration, choose one upgrade using mouse, touch, or Tab and Enter/Space. The next stage waits for your choice.
- Upgrades stack for the current run: **Extra ammo** adds 3 starting shots per future stage, **Longer fire** adds 2 seconds per fire pickup, and **More balls** adds 3 balls per multi pickup (still capped at 200 active balls). Starting a new run resets upgrades.

### Results and retry

After you lose your last life or quit, the results screen shows your score, stage reached, bricks destroyed, highest combo, peak number of simultaneous balls, and active play time. The timer excludes pauses, the resume countdown, stage transitions, and upgrade selection.

Choose **Ranking** to see the leaderboard, **Retry** to restart stage 1 with the same seed and world, or **Menu** to choose a new game. Use touch, click, or Tab and Enter/Space. If your score qualifies for the top 10, save it or skip registration before continuing to your chosen destination. Retry resets lives, upgrades, score, and run statistics.

## 🎨 Themes

9 selectable world themes, each with distinct background motion, brick materials, trails, and HUD styling:

- **Neon** — Original laser-grid cyber arcade
- **Forge** — Furnace haze and forged metal surfaces
- **Shrine Bloom** — Ink wash, lacquer tiles, and drifting petals
- **Storm Circuit** — Electric rain and overloaded grid flashes
- **Aurora Pop** — Pastel balloons, candy glass, and bright confetti drift
- **Prism Lagoon** — Sunlit ripples, glass prisms, and airy aqua bloom
- **Miniature City** — Tilted tabletop set, toy-plastic bricks, and ribbon trails
- **Biomech Hive** — Organic membranes, spores, and wet tendon streaks
- **Brutal Monolith** — Heavy slab geometry, void dust, and brutalist impact echoes

## ⚡ Items

Items drop from destroyed bricks (45% chance):

| Item | Effect |
|---|---|
| ●●● Multi Ball | Spawns 15 extra balls |
| ◄► Wide Paddle | Expands paddle for 10 seconds |
| 🔥 Fire Ball | Ball pierces through bricks for 10 seconds; hits each brick once per passage |
| 🌟 Mega Ball | Giant ball for 8 seconds |

## 🏗️ Stage Design

| Stage | Layout | Rows |
|---|---|---|
| 1 | Welcome Wall | 20 |
| 2 | Pyramid | 28 |
| 3 | Mega Wall | 30 |
| 4 | Diamond | 30 |
| 5 | Stripe Frenzy | 36 |
| 6 | Checkerboard | 34 |
| 7 | Invader | 28 |
| 8 | Heart | 32 |
| 9 | Fortress | 39 |
| 10 | Ultimate Wall | 39 |
| 11+ | Endless (corridors / clusters / crossings, random HP) | 39 |

## 📁 Project Structure

```
shatter-storm/
├── index.html               — Canvas layers and script loading
├── style.css                — Page and canvas layout
├── game.js                  — Game loop, input, audio, and 2D rendering
├── game-rules.js            — Pure game rules and renderer payload helpers
├── three-renderer.js        — Three.js background, gameplay, and overlay renderers
├── tests/game-rules.test.js — Node tests for the pure rules
├── tests/browser-*.test.js  — Browser contracts and real boot smoke test
├── package.json             — Development verification commands
├── vendor/three.min.js      — Local Three.js runtime
└── README.md
```

Built with HTML5 Canvas, CSS, JavaScript, and a locally vendored Three.js runtime. No server or build step required.

## ✅ Verification

Node.js 20 or newer is only required for development checks; it is not required to play the game.

```sh
npm ci
npm run verify
npx playwright-core install chromium --only-shell
npm run test:browser
```

`verify` runs syntax checks and the deterministic rules/contract tests. Browser tests use Playwright only during development and cover the real `index.html` boot path, keyboard movement and pause controls, touch score entry, and WebGL fallbacks. The gameplay tests advance the clock through a test-only copy of the game; the shipped files expose no test controls.

Gameplay randomness is separate from particles, shake, and audio. Open `index.html?seed=42` to reproduce the same random stream. Reproducing a run also requires matching gameplay inputs and upgrade choices. Without a URL seed, **Start game** generates a fresh seed and **Retry** reuses the seed shown on the results screen. Endless layouts keep their open corridors instead of applying the early-stage density pass.

Gameplay regressions cover upgrade selection on keyboard/touch, stacking and reset, cleanup timing and pause, the guaranteed Multi Ball, piercing contact, ball/bullet score differences, item expiry and ball caps, seeded randomness, and Canvas redraw batching. Pure-rule tests cover corner reflections, overlap separation, and endless pattern bounds.

Browser regressions also cover Q confirmation, the resume hold, button placement, mute, item help, leftover visuals, layer alignment, run statistics, same-seed retries, score-save retry, keyboard world selection, mobile pause controls, reduced motion for combos and item pickups, ranking cache invalidation, and WebGL buffer resizing.

An existing Chrome or Chromium can also be used by setting `CHROME_BIN` to its executable path, without downloading a browser. Set `REQUIRE_BROWSER=1` to fail when no browser is installed (as CI does); otherwise the browser tests report a skip. On Linux, missing browser system libraries can be installed with `npx playwright-core install-deps chromium`.

## ⚙️ Rendering

The game still runs by opening `index.html` directly in a browser. No server, bundler, or install step is required.

Recent rendering optimizations keep brick destruction effects stable without changing the local-file workflow:

- WebGL glows, particles, trails, rings, flashes, and ball cores are drawn in one batch per texture instead of one draw call each, with the same colors, sizes, and rotation
- Brick buffers and HP digits are reused until a brick is hit, a stage loads, or the world changes
- Without WebGL, bricks are composited through a dedicated layer canvas; a few hits repaint only the bricks they touch, and many hits trigger one rebuild before the next render
- The loop draws once per simulation step, and not at all behind the small-window menu, which covers every canvas
- Hit flashes are rendered as an overlay instead of forcing full frame brick restyling
- Particle rendering avoids unnecessary canvas state saves for most particle styles
- Ball trails scale down automatically when multi-ball counts get high
- WebGL buffers follow the displayed canvas size with a capped pixel ratio; physics and input keep the same 1600 × 1200 game coordinates
- Canvas fallback and menu screens skip unused Three.js brick and ball payload construction
- Theme backgrounds now render through a stacked Three.js canvas while HUD and gameplay remain on the 2D canvas
- Ball trails and particle bursts now hand off to the Three.js layer when WebGL is available, while the 2D path remains as the fallback
- Brick hit shockwaves now render through the Three.js layer while the existing 2D brick flash remains in place as the topmost feedback pass
- A second top overlay Three.js canvas now handles the frontmost brick hit flash path when WebGL is available
- Item halos and combo pulses also route through that overlay Three.js layer, while the 2D canvas keeps the badge cores and readable text
- Bullet glows and paddle aura now use that same overlay layer, leaving the 2D canvas to draw the crisp gameplay cores
- Brick bodies, weak brick glow, and ball cores now render through a middle Three.js gameplay canvas, while the 2D canvas keeps brick HP labels, HUD, and other crisp overlays
- Full-screen white flashes were removed in favor of local brick impact feedback
- `Aurora Pop` and `Prism Lagoon` add lighter, more colorful Three.js worlds, while `Miniature City`, `Biomech Hive`, and `Brutal Monolith` keep the heavier pseudo-3D direction
- Brick hits now drive directional camera kick, depth pulse, and overlay slash effects instead of relying on global screen flashes

## 🏆 Ranking

Top 10 scores are saved in `localStorage`. View rankings from the main menu. Each entry shows the date and time (hour:minute).

After a qualifying score, enter up to 10 characters in the name field and select **Save score**, or select **Skip** to continue without saving. The field supports touch keyboards and input methods; Escape also skips registration.

If saving fails, the form keeps the name and score so **Save score** can be retried. Rankings are cached between screen changes and refreshed on storage events instead of read on every frame.

---

*for elyse*
