# Turn Calibration, Presets and Two-Column Stream Panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make turns land on the square the player meant, using a calibrated per-player offset, a stricter two-turn burst and a crash save. Add saved presets for game and stream settings, with JSON import and export. Lay the stream panel out in two columns.

**Architecture:** Timing rules live in a new pure module `src/turning.js` (late window, late-press test, calibration maths). `src/game.js` gets two rule changes: `lateTurn` may undo a straight move that crashed, and a late turn uses up one of the two burst slots. `src/main.js` wires these in: it timestamps steps, uses `e.timeStamp` for presses, and holds a crash for the late window. Calibration is its own overlay (`src/calibrate.js`). Presets are a pure module (`src/presets.js`) plus a shared preset bar UI (`src/presetbar.js`) that is mounted on both the settings screen and the stream panel.

**Tech Stack:** Vanilla ES modules, canvas, `node --test` (`npm test`), localStorage. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-11-turn-calibration-and-presets-design.md`

## Global Constraints

- No new dependencies; plain ES modules loaded by `index.html`.
- Max two turns per burst; a late turn counts as one of them.
- The late window reaches back one move at most, and never undoes an eat, portal, unlock, box-on-target, mine clear or flying-fruit catch (only `lastEvent` of `'move'`, `'push'` or `'die'`).
- Calibrated offset: stored in ms in localStorage as `snake.turnOffsetMs`, clamped to −100…+250.
- Calibration result = median of hits; it needs at least 4 hits.
- Presets go in localStorage under `snake.presets.game` and `snake.presets.stream`. They start empty, with no built-ins.
- Stream presets leave out the channel name and chat-paused. Game presets leave out the calibration offset.
- Importing a file adds a new preset and never applies it. A wrong-kind file shows a message.
- Applying a game preset clears chat overrides. "?" values stay "?".
- Commit messages carry **no** `Co-Authored-By` or other attribution trailer (repo rule: commits are by ckearl only).
- `npm test` must stay green after every task.

## Review Focus

1. **Press handled in the same frame as a step** (the keydown fires after the frame that stepped, but `e.timeStamp` is earlier than that step's logical time). The age comes out negative. It should count as a late press for the step that just happened, not be queued for the next square. Pinned in Task 1 (`isLatePress` with negative age) and Task 3 (zig-zag sim jitter).
2. **Crash during the hold, then R / Escape / chat command.** Restart and leaving to the menu must cancel the pending crash, with no stray death sound or game-over screen after it. Pinned in Task 3 step 6 (manual check list) and by `newGame()` clearing the hold.
3. **Pause during the late window.** After resuming, the old `lastStepAt` is stale. A press must not rewind a move from before the pause. Pinned in Task 3: `isLatePress` gets the age from `lastStepAt`, and `resume()` sets `lastStepAt = -Infinity`.
4. **Hand-edited or old JSON** (cooldowns in odd units, unknown commands, `blend` with one mode, a bad `size`). It should import cleanly with defaults filled in. Pinned in Task 5 tests.
5. **Preset name collisions and empty names** (saving "Chill" twice, or saving a blank name). The result should be "Chill (2)", and a blank name should be refused. Pinned in Task 5 tests.

---

### Task 1: Timing helpers (`src/turning.js`)

**Files:**
- Create: `src/turning.js`
- Test: `test/turning.test.js`

**Interfaces:**
- Produces:
  - `BASE_LATE_MS = 20`, `DEFAULT_TURN_OFFSET_MS = 40`, `MIN_TURN_OFFSET_MS = -100`, `MAX_TURN_OFFSET_MS = 250`, `MIN_CAL_HITS = 4`
  - `cleanOffset(v: unknown) -> number`: a rounded number clamped to the range, or `DEFAULT_TURN_OFFSET_MS` if it isn't finite.
  - `lateWindowMs(offsetMs: number, tickMs: number) -> number`: `clamp(BASE_LATE_MS + offsetMs, 0, 0.9 * tickMs)`.
  - `isLatePress(pressAt: number, lastStepAt: number, offsetMs: number, tickMs: number) -> boolean`: `pressAt - lastStepAt < lateWindowMs(...)`. A negative age counts as late.
  - `matchHits(arrivals: number[], presses: number[], beatMs: number) -> number[]`: each press is matched to the nearest unmatched arrival within ±beatMs/2. The result is the `press − arrival` offsets in arrival order. Unmatched presses are ignored and missed arrivals are skipped.
  - `calibrationResult(offsets: number[]) -> number | null`: the median, cleaned by `cleanOffset`. Returns `null` if there are fewer than `MIN_CAL_HITS` hits. With an even count, use the lower middle value.

- [ ] **Step 1: Write the failing tests** in `test/turning.test.js`:

```js
test('late window: base + offset, never negative, capped below one move', () => {
  assert.equal(lateWindowMs(40, 135), 60);
  assert.equal(lateWindowMs(-100, 135), 0);
  assert.equal(lateWindowMs(250, 90), 81);
});
test('late press: age under the window, including a negative age', () => {
  assert.equal(isLatePress(1050, 1000, 40, 135), true);
  assert.equal(isLatePress(1061, 1000, 40, 135), false);
  assert.equal(isLatePress(995, 1000, 0, 135), true);
});
test('cleanOffset clamps, rounds, defaults', () => {
  assert.equal(cleanOffset('37.6'), 38);
  assert.equal(cleanOffset(999), 250);
  assert.equal(cleanOffset(-999), -100);
  assert.equal(cleanOffset('x'), DEFAULT_TURN_OFFSET_MS);
});
test('matchHits pairs presses with nearest block, skips misses and extras', () => {
  assert.deepEqual(matchHits([1000, 1500, 2000], [1040, 1060, 2030, 2600], 500), [40, 30]);
});
test('calibrationResult is the median and needs 4 hits', () => {
  assert.equal(calibrationResult([30, 40, 500, 35, 45]), 40);
  assert.equal(calibrationResult([10, 20, 30, 40]), 20);
  assert.equal(calibrationResult([10, 20, 30]), null);
});
```

- [ ] **Step 2: Run** `node --test test/turning.test.js`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `src/turning.js` with the exports above.
- [ ] **Step 4: Run** `npm test`. Expected: all PASS.
- [ ] **Step 5: Commit** `git add src/turning.js test/turning.test.js && git commit -m "Turning: timing helpers for the late window and calibration"`

---

### Task 2: Game rules: late turn saves a crash, late turn uses a burst slot (`src/game.js`)

**Files:**
- Modify: `src/game.js`: `createGame` state (~line 125), `queueTurn` (157–169), `step` start (174–183), `lateTurn` (922–931)
- Test: `test/game.test.js` (append)

**Interfaces:**
- Produces:
  - New state field `burst: 0`. `step()` sets it to 0 first thing. `lateTurn()` sets it to 1 after its re-step. `queueTurn` refuses when `turnQueue.length + burst >= MAX_QUEUED_TURNS`. Leave it out of `snapshot` (it is reset on every step anyway).
  - `lateTurn(state, snap, lastEvent, dir)` now also accepts `lastEvent === 'die'` while `state.status === 'over'`. It restores the snapshot, sets `state.blast = null`, and re-steps with `dir`. All other refusals stay as they are (queued turn used, poison, reverse, same direction, other events).
  - `export function holdsCrash(snap, ev) -> boolean`: `ev === 'die' && snap.turnQueue.length === 0 && !(snap.poison > 0)`. This says whether a crash may wait for a saving turn.

- [ ] **Step 1: Write the failing tests** (append to `test/game.test.js`; import `holdsCrash`):

```js
test('a late turn saves a straight move into the wall', () => {
  const g = running({ cols: 9, rows: 10 });
  g.foods = [{ x: 0, y: 9 }];
  g.snake = [{ x: 8, y: 5 }, { x: 7, y: 5 }, { x: 6, y: 5 }];
  const snap = snapshot(g);
  const ev = step(g);
  assert.equal(ev, 'die');
  assert.equal(holdsCrash(snap, ev), true);
  assert.equal(lateTurn(g, snap, ev, 'up'), 'move');
  assert.equal(g.status, 'running');
  assert.deepEqual(g.snake[0], { x: 8, y: 4 });
  assert.equal(g.blast, null);
});
test('no crash hold after a queued turn or under poison', () => {
  const g = running({ cols: 9, rows: 10 });
  g.snake = [{ x: 7, y: 5 }, { x: 6, y: 5 }, { x: 5, y: 5 }];
  queueTurn(g, 'up');
  const snap = snapshot(g);
  assert.equal(holdsCrash(snap, 'die'), false);
  assert.equal(holdsCrash({ ...snapshot(running({ cols: 9, rows: 10 })), poison: 3 }, 'die'), false);
});
test('late turn + two rapid presses = two turns in the burst, not three', () => {
  const g = running({ cols: 17, rows: 15 });
  g.foods = [{ x: 0, y: 0 }];
  const snap = snapshot(g);
  const ev = step(g);
  assert.ok(lateTurn(g, snap, ev, 'up'));
  queueTurn(g, 'right');
  queueTurn(g, 'down');
  assert.deepEqual(g.turnQueue, ['right']);
  step(g);
  queueTurn(g, 'up');
  queueTurn(g, 'right');
  assert.equal(g.turnQueue.length, 2, 'burst slot frees on the next step');
});
test('three presses in one tick give two turns', () => {
  const g = running({ cols: 17, rows: 15 });
  queueTurn(g, 'down'); queueTurn(g, 'left'); queueTurn(g, 'up');
  assert.deepEqual(g.turnQueue, ['down', 'left']);
});
```

- [ ] **Step 2: Run** `node --test test/game.test.js`. Expected: the new tests FAIL (`holdsCrash` is not exported; `lateTurn` returns null for `'die'`).
- [ ] **Step 3: Implement** the `burst` field, the `queueTurn` limit, the reset in `step`, the `lateTurn` `'die'` acceptance with the `blast` clear, and `holdsCrash`, as listed under Interfaces.
- [ ] **Step 4: Run** `npm test`. Expected: all PASS, including the existing `lateTurn` tests, the box, mine and blender suites.
- [ ] **Step 5: Commit** `git commit -am "Turning: a late turn can save a crash and counts toward the two-turn burst"`

---

### Task 3: Wire timing into the game loop, crash hold, zig-zag sim (`src/main.js`)

**Files:**
- Modify: `src/main.js`: frame loop (~1270–1290), `doStep`/`tryLateTurn` (1133–1147), `afterStep` end (1235), keydown turn branch (1397–1410), `start`/`resume`/`newGame`, remove `LATE_TURN_WINDOW` (line 35)
- Test: `test/zigzag.test.js` (create)

**Interfaces:**
- Consumes: `isLatePress`, `lateWindowMs`, `cleanOffset` (Task 1); `holdsCrash`, `lateTurn`, `queueTurn`, `step`, `snapshot` (Task 2).
- Produces (module state in `main.js`, used by Task 4):
  - `let turnOffsetMs = cleanOffset(store.get('snake.turnOffsetMs', DEFAULT_TURN_OFFSET_MS))`
  - `function setTurnOffset(ms)`: cleans the value, stores it, and updates the Settings label (Task 4 adds the label).
  - `let lastStepAt` (a timestamp on the performance.now clock) and `let crashHold = null | { until: number }`.

The control flow (the sim test mirrors it exactly):

```
frame(t):  while acc >= tick: acc -= tick; lastStepAt = t - acc; doStep()
           if crashHold && t >= crashHold.until: crashHold = null; onGameEnd('die')
doStep():  snap = snapshot; ev = step; if holdsCrash(snap, ev): crashHold = { until: lastStepAt + lateWindowMs(turnOffsetMs, tickMs()) }, skip onGameEnd (still run afterStep's non-ending parts, but no die sfx)
keydown dir while running or crashHold:
           if isLatePress(e.timeStamp, lastStepAt, turnOffsetMs, tickMs()) && tryLateTurn(dir): if it was a hold → crashHold = null, acc = 0, lastStepAt = e.timeStamp; return
           else if crashHold: ignore (the window closes on its own)
           else portal re-aim (unchanged), else queueTurn
```

Rendering during the hold: `game.status === 'over'` with `endFx === null` already draws the snake still at alpha 1, which is the head on its last square. Check that no lose visuals are drawn before `onGameEnd`.

- [ ] **Step 1: Write the failing sim test** `test/zigzag.test.js`. It runs a 2-row zig-zag (rows 0 and 1, width 24, starting at the left on row 1 heading right, path right, up, right, down, right, up, … for 20 turns) on `createGame({ cols: 24, rows: 2 })` with no fruit (`g.foods = []`, and override `refill` behaviour by keeping `fruitCount: 0` if supported, otherwise park fruit off the path). It uses a virtual clock: steps at `k * tick`. For turn k, the player's press time is `stepTime(turn square reached) + offset + jitter`, with jitter cycling through `[-15, 0, 15]`. Each press goes through `isLatePress` → `lateTurn`, or else `queueTurn`. A `'die'` with `holdsCrash` is resolved by a late press inside the window, and otherwise ends the run. Cases:

```js
for (const speed of ['slow', 'normal', 'fast'])
  for (const offset of [0, 40, 90]) if (!(speed === 'fast' && offset === 90))
    test(`2-wide zig-zag follows the path exactly: ${speed}, offset ${offset}`, () => {
      const { path, status } = runZigzag({ tickMs: 135 * SPEEDS[speed], offset, turns: 20 });
      assert.equal(status, 'running');
      assert.deepEqual(path, expectedZigzag(20));
    });
test('a press after the late window does not save a crash', () => {
  const { status } = runZigzag({ tickMs: 135, offset: 0, turns: 3, lateBy: 200 });
  assert.equal(status, 'over');
});
```

The player's press for the turn at square S is timed from the step that leaves S (that's when the drawn head reaches S's centre): `pressAt = thatStepTime + offset + jitter`. The player's real latency equals the calibrated `offset`. Skip the `fast` + `90` case: the window is capped at 0.9 × 90 = 81ms, and that is the spec's one-move limit, not a bug. Don't loosen the cap to make it pass.

- [ ] **Step 2: Run** `node --test test/zigzag.test.js`. Expected: PASS for the cases the game rules already cover, and FAIL for the crash-save cases until Task 2 is in. If everything already passes because Task 2 is done, that's fine: the sim pins the behaviour main.js has to mirror.
- [ ] **Step 3: Implement** the wiring in `main.js` as in the control flow above:
  - Delete `LATE_TURN_WINDOW`.
  - Set `lastStepAt = performance.now()` in `start()`, `-Infinity` in `resume()`, and clear `crashHold = null` in `newGame()`.
  - Keep the portal re-aim using `progress < 0.5`.
- [ ] **Step 4: Run** `npm test`. Expected: all PASS.
- [ ] **Step 5: Manual check in the browser** (`npm start`, http://localhost:8080):
  - Run straight into a wall and press a turn just as it hits: the snake turns and lives.
  - Press nothing: the crash happens with a barely noticeable pause.
  - Mash three arrows: you get two turns.
  - Play a 2-wide zig-zag along the top edge for 10+ squares at all three speeds.
  - Hit a wall, then press R during the hold: no death sound afterwards.
  - Pause right after a step, resume, press a turn: it queues normally.
- [ ] **Step 6: Commit** `git add -A src/main.js test/zigzag.test.js && git commit -m "Turning: calibrated late window and crash save in the game loop; zig-zag sim"`

---

### Task 4: Calibration screen (`src/calibrate.js`)

**Files:**
- Create: `src/calibrate.js`
- Modify: `index.html` (new `#calibrate` overlay after `#settings`; a "Turn timing" line in the settings card), `style.css` (overlay styling in the stream-card idiom), `src/main.js` (open/close, keydown routing for `screen === 'calibrate'`, the label)

**Interfaces:**
- Consumes: `matchHits`, `calibrationResult`, `cleanOffset` (Task 1); `turnOffsetMs`, `setTurnOffset`, `tickMs()` (Task 3); `drawBoard`, `drawSnake`, `drawWall` from `render.js` (the current skin and theme are already applied globally).
- Produces: `export function createCalibration({ canvas, tickMs, onDone }) -> { start(), press(timeStamp), stop() }`. `onDone(result: number | null, offsets: number[])` is called after the last block.

Behaviour, with the values pinned:
- The board strip is 12×3 cells. The snake (length 4) sits still in the middle row with its head at column 3. Walls slide left one cell per `tickMs`, which is the same speed the snake really moves. Blocks are 4 cells apart, so `beatMs = 4 * tickMs`. There are 8 blocks, the first arriving 1500ms after start.
- A block's arrival time is the moment its leading edge touches the head's front edge (block centre one cell ahead of head centre).
- Any key or a click on the canvas counts as a press (`e.timeStamp`). Escape closes without saving.
- Hit offsets show live under the canvas as signed ms (e.g. `+42ms`).
- Result line: "You press 38ms late" / "You press 12ms early" / "Right on time". Buttons: **Save**, **Try again**, **Reset to 0**. If the result is `null`: "Not enough hits, try again".
- The settings card gets a footer line: `Turn timing: +40ms · [Calibrate]`, kept current by `setTurnOffset`.

- [ ] **Step 1:** Add a test in `test/turning.test.js` for the arrival schedule helper. Export `calibrationArrivals(startAt, tickMs, count = 8) -> number[]` from `turning.js`: it returns `startAt + 1500 + i * 4 * tickMs`. Assert `calibrationArrivals(0, 135, 3)` deep-equals `[1500, 2040, 2580]`.
- [ ] **Step 2: Run** `node --test test/turning.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** `calibrationArrivals`, then `src/calibrate.js`, the overlay markup and CSS, and the main.js wiring.
- [ ] **Step 4: Run** `npm test` (expect PASS), then a manual browser check:
  - Settings → Calibrate.
  - 8 blocks scroll in at the snake's real speed in the current skin and theme.
  - Live offsets show; the median result shows.
  - Save updates the footer and survives a reload.
  - Escape doesn't save.
  - Reset to 0 works.
- [ ] **Step 5: Commit** `git add -A && git commit -m "Calibration: tap-along screen that sets the turn offset"`

---

### Task 5: Presets core (`src/presets.js`)

**Files:**
- Create: `src/presets.js`
- Test: `test/presets.test.js`

**Interfaces:**
- Consumes: `loadCommandConfig`, `cleanLimit` from `commands.js`.
- Produces:
  - Types: `Preset = { name: string, settings: object }`. `GameSettings = { fruit, mode, count, speed, size, skin, theme, blend: string[] }`. `StreamSettings = { commands: { [name]: { enabled: boolean, cooldown: number /* ms */ } }, limit: { count, minutes } }`.
  - `loadPresets(raw: string | null) -> Preset[]`: tolerant; returns `[]` for anything bad.
  - `uniqueName(list, name) -> string`: trims the name, and appends ` (2)`, ` (3)`… on a clash.
  - `addPreset(list, name, settings) -> Preset[]`: throws `Error('Name required')` for a blank name.
  - `renamePreset(list, from, to)`, `replacePreset(list, name, settings)`, `removePreset(list, name)`: each returns a new list.
  - `findMatch(list, settings) -> string | null`: compares with a stable key-sorted JSON form.
  - `exportPreset(kind: 'game' | 'stream', preset) -> string`: pretty JSON in the form `{ "snake": "preset", "version": 1, "kind", "name", "settings" }`.
  - `parsePresetJson(text, kind, clean) -> { ok: true, name, settings } | { ok: false, error }`. `clean` is the kind's cleaner. A missing name becomes `"Imported"`. Errors (exact copy):
    - Invalid JSON: `"That isn't valid JSON."`
    - Not a preset: `"That file isn't a Snake preset."`
    - Wrong kind: `"That's a stream preset. Import it in the stream panel."` / `"That's a game preset. Import it on the settings screen."`
  - `cleanStreamSettings(raw) -> StreamSettings`: uses `loadCommandConfig(raw?.commands ?? {})` and `cleanLimit(raw?.limit)`.
  - `cleanGameSettings(raw, { options, blendModes, defaults }) -> GameSettings`: each key is kept if `Object.hasOwn(options[key], v)`, otherwise the default is used. `blend` is filtered to `blendModes`, deduped and sorted. If `mode` is the blend id with fewer than 2 in the blend, it falls back to `blend[0] ?? 'classic'` (the same rule main.js uses on load).

- [ ] **Step 1: Write the failing tests:**
  - Round-trip `exportPreset` → `parsePresetJson`.
  - Wrong-kind message.
  - Invalid JSON message.
  - Unknown keys dropped and missing keys defaulted (stream: unknown command `!foo` ignored, missing `size` gets the default cooldown; game: `size: "huge"` → default).
  - A one-mode blend falls back.
  - `uniqueName(['Chill'], 'Chill') === 'Chill (2)'`.
  - `addPreset(list, '  ', s)` throws.
  - `findMatch` ignores key order.
  - `loadPresets('garbage')` deep-equals `[]`.
- [ ] **Step 2: Run** `node --test test/presets.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** `src/presets.js`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `git add src/presets.js test/presets.test.js && git commit -m "Presets: storage, matching, JSON import/export"`

---

### Task 6: Preset bar on the settings screen and the stream panel

**Files:**
- Create: `src/presetbar.js`
- Modify: `index.html` (a `<div class="preset-bar" id="game-presets">` at the top of `.settings-card`, and `id="stream-presets"` under the Stream `<h2>`), `style.css`, `src/main.js`

**Interfaces:**
- Consumes: everything from Task 5.
- Produces: `export function mountPresetBar(host, { kind, storageKey, store, getSettings, applySettings, clean, toast })`, which returns `{ refresh() }`. Call `refresh()` whenever settings change, so the dropdown shows the matching preset or "Custom".
- In main.js:
  - `getGameSettings()` returns `{ ...prefs (the 7 keys), blend }`.
  - `applyGameSettings(s)`:
    - Copy into `prefs` and `blend`, and write every `snake.*` key the way `choose` / the blender do.
    - Set `sizeKey`.
    - Run `clearChatOverrides()`, `rollRound()`, `paintFruitIcons()`, `pickSceneFruit()`, `newGame()`.
    - Run `syncSetting(s, null)` for every row.
  - `getStreamSettings()` returns `{ commands: commandConfig, limit: chatLimit }`.
  - `applyStreamSettings(s)` sets `commandConfig`, saves it (`saveCommandConfig`), calls `setChatLimit(s.limit)` and `syncStreamPanel()`.
  - Call `refresh()` at the end of `choose`, the blender close, the command toggle and cooldown handlers, and `setChatLimit`.

Bar contents (the mockup that was accepted):
- The label "Preset", then a `<select>` (first option "Custom" when nothing matches; choosing a preset applies it).
- **Save as…**: an inline name input with Save / Cancel. No `prompt()`.
- **Import JSON**: opens an inline box with a drop zone, a click-to-choose `<input type=file accept=".json,application/json">`, and a paste `<textarea>`, plus an Import button. On success: add the preset with `uniqueName`, toast `Imported "<name>"`, and don't apply it. On failure, show the error inline.
- **⋯ menu** (shown when a preset is selected): Rename (inline input), Overwrite with current, Export .json (a download via a Blob and `a[download]`, file name `<name>.snake-preset.json`), Delete (an inline "Delete <name>?" confirm).
- Keyboard: typing in the bar's inputs must not trigger game hotkeys. The existing `typing` guard covers `<input>`/`<textarea>`; extend it to `<select>`.

- [ ] **Step 1:** Implement `presetbar.js` and wire both bars.
- [ ] **Step 2: Run** `npm test`. Expected: PASS (no DOM tests in this repo; the logic is covered by Task 5).
- [ ] **Step 3: Manual browser check:**
  - Save a game preset, change three settings, pick the preset: all rows snap back, and the board preview and theme update.
  - The dropdown shows "Custom" after a manual change and the preset name when the settings match again.
  - Save "Chill" twice to get "Chill (2)".
  - Export, delete, then import by drop, by file picker and by paste: it comes back as a new preset and isn't applied.
  - A stream JSON imported on the settings screen shows the wrong-kind message.
  - Stream presets toggle commands, cooldowns and the chat limit, and leave the channel alone.
  - Presets survive a reload.
  - With chat overrides active (`window` debug hooks or a real chat command), applying a game preset clears them.
- [ ] **Step 4: Commit** `git add -A && git commit -m "Presets: preset bar on the settings screen and the stream panel"`

---

### Task 7: Two-column stream panel

**Files:**
- Modify: `index.html` (stream card structure), `style.css` (stream panel width and grid), `src/main.js` `syncStreamPanel` (render the command groups into two column containers)

**Interfaces:**
- Consumes: the `#stream-presets` bar from Task 6 (stays on top).
- Layout (the accepted mockup):
  - `#stream .panel` is `width: min(900px, 100%)`.
  - Under the preset bar, a `.stream-top` grid with 2 columns: the Twitch chat section | the "All of chat" limit section.
  - Then `h3` "Chat commands", the column header row repeated per column, and `#cmd-rows` as a 2-column grid: the left column holds the `Drop fruit` group; the right column holds `Hazards`, `Snake`, `Board`.
  - Split rule: the first group goes left and the rest go right. Keep it data-driven from `COMMANDS[*].group`, not hard-coded names.
  - "Reset to defaults" stays below.
  - `@media (max-width: 760px)`: both grids become 1 column.

- [ ] **Step 1:** Restructure the markup and CSS, and render the groups into `.cmd-col` containers in `syncStreamPanel`.
- [ ] **Step 2: Run** `npm test`. Expected: PASS.
- [ ] **Step 3: Manual browser check:**
  - At 1440×900 the whole stream panel fits without scrolling.
  - At 700px wide it falls back to one column.
  - Toggles, cooldowns, the limit and connect still work.
  - Escape closes it.
- [ ] **Step 4: Commit** `git commit -am "Stream panel: two columns, wider"`

---

### Task 8: README

**Files:** Modify: `README.md`. Add short sections on turn calibration (what the offset means, and where to set it) and presets (save, apply, import/export, the JSON shape example). Note that a slightly late turn saves a crash.

- [ ] **Step 1:** Write the sections.
- [ ] **Step 2:** Run `npm test` (PASS).
- [ ] **Step 3:** Commit: `git commit -am "README: turn calibration and presets"`.
