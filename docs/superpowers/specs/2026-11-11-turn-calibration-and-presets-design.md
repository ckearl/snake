# Turn calibration, settings presets, two-column stream panel: design

Date: 2026-11-11

Three pieces of work, done in this order:

1. Turning that lands where you meant it, with a calibration screen and a stricter turn buffer.
2. Presets for the game settings and the stream settings, saved in the browser, with JSON import and export.
3. A wider stream panel laid out in two columns.

## Why

**Turning.** Turns feel late in almost every case, and the turn buffer is too generous: mashing three keys queues more than was meant. Two things in the code cause the lateness:

- **The drawn snake trails the game by up to one square.** `step()` moves the snake a whole square, and the renderer slides the drawn snake from the previous square to the new one over the next tick (`alpha = acc / tickMs()`). So while you watch the head slide into square N, the game already has it in N, and a press then turns at N+1.
- **The patch is too narrow.** The "late turn" rewind (`lateTurn` / `tryLateTurn`, `LATE_TURN_WINDOW = 0.1`) only catches presses in the first 10% of a tick, about 13ms at normal speed.

On top of that, every setup adds its own delay from the screen, keyboard, and reaction time. The user wants a Guitar Hero–style calibration that measures this delay and uses it to set the turning window.

**Presets.** Before a stream or a session, the user re-sets game modes, map and snake colours, fruit count, and so on, and re-flips switches and cooldowns in the stream panel. The horizontal setting menus are good UI and first-time setup can't be avoided, but repeating it every time is tedious. They want one click that applies their usual setup.

**Stream panel.** The stream panel is a single tall column (see the screenshot in the conversation). It takes up too much vertical space, and it can be wider.

## Goals

- A press counts for the square the user saw the head heading into when they pressed it, corrected by their calibrated delay.
- 2-wide zig-zags (up-right-down-right-up-right…, turning on every square) work reliably at all three speeds.
- Mashing never queues more than two turns.
- One click on a preset applies a whole saved setup: game settings on the settings screen, stream settings in the stream panel.
- Presets can be exported to and imported from JSON.
- The stream panel fits on a normal laptop screen without much scrolling.

## Non-goals

- Changing the setting menus themselves (the horizontal pickers stay as they are).
- Gamepad or touch input changes.
- Built-in or shipped presets. The list starts empty.
- Syncing presets between devices. JSON export/import covers moving them.
- Putting the Twitch channel name in stream presets.

## Anti-goals (would count as failure even if it technically works)

- Zig-zags break: any change that makes a 2-wide zig-zag turn a square early or late.
- Turns feel *more* random after calibration, for example because one bad tap swings the offset.
- Applying a game preset changes stream settings, or the reverse.
- Importing a file silently overwrites the current settings or an existing preset.

## Part 1: Turning and calibration

### Turn buffer (user's decision)

- At most **two turns can wait** at once. Each square uses one. A third press while two are waiting is **dropped**. Down-right-up mashed together gives down then right, and the up is ignored.
- Two turns in quick succession must still work. That's how corners get cut and how zig-zags are played.
- Existing rules stay: no reversing into yourself, and no queuing the direction you're already going (compared against the last queued turn). This is how `queueTurn` already behaves with `MAX_QUEUED_TURNS = 2`. The rule is restated here because it's what the user asked for, and the timing changes below must not loosen it.

### Which square a press belongs to

- The user's mental model is the drawn snake. A press should turn the snake at the square the **drawn** head is heading into at the moment of the press, minus the user's calibrated offset. If the user's offset is +40ms (they press 40ms late on average), a press 40ms after the drawn head passes a square's centre still turns there.
- This replaces the fixed `LATE_TURN_WINDOW = 0.1`. The window is derived from the offset (plus a small base allowance; the size is the builder's call).
- **Builder's call:** the mechanism. Options include extending the existing snapshot/rewind (`lateTurn`), changing how far behind the drawn snake runs, or both. Requirements: the result matches the bullet above, the existing special cases still work (portal exit re-aim `redirectExit`, poison steering ignoring input, twin snake, pushing boxes, flying fruit), and a rewound move never double-plays sounds or score.
- The offset applies in normal play at all speeds. It's stored in milliseconds, so it means the same thing at every speed.
- **A late turn counts toward the two-turn limit.** This follows from the user's "two in rapid succession, not three": if the first press of a burst lands as a late (rewound) turn, only one more turn can queue behind it.
- **The late window reaches back one move at most** (my call), even if the offset is bigger than a move at fast speed. It never undoes eating a fruit, going through a portal, pushing a box onto a target, or anything else that changes score or board. It only replaces a plain straight move.
- **A slightly late turn saves you from a crash (user's decision).** If the straight move ran the snake into a wall, itself, a mine, or the board edge, and a turn arrives within the late window, the turn applies instead and the snake lives. To make that possible, the crash is not declared right away. The game holds it for the length of the late window, and the death sound, game-over screen, and score record wait until the window has passed with no saving turn. The hold has to be short enough that it doesn't read as lag. The game-over screen must never appear and then be taken back.
- **A negative offset (someone who presses early) only shrinks the late window** (my call). Early presses aren't held back for a later square.

### Calibration screen

The user's description: like Guitar Hero. The snake moves right, blocks come toward it, and you press any key when a block reaches the head. The game measures how early or late each press is and sets that as the standard for the turning window. A working rough mockup was shown and accepted (`.superpowers/brainstorm/…/calibration.html`).

- Opened from a "Calibrate turns" button on the Settings screen.
- Drawn in the game's own look: the current snake skin and board theme.
- About 8 blocks at a steady beat, then the result. The result is the **median** of the hits, so one bad tap doesn't swing it (my call). It's shown in plain words, e.g. "You press 38ms late", with **Save** and **Try again**. A "Reset to 0" option is available too.
- Missed blocks (no press near them) are skipped, not counted as huge offsets. Presses far from any block are ignored.
- The offset is saved in localStorage (e.g. `snake.turnOffsetMs`) and clamped to a sane range (my call: −100ms to +250ms). Before any calibration the default is a value that already makes play feel right with the lag fix. The builder picks this from testing; 0 is acceptable if the lag fix alone covers it.
- The current offset is shown next to the button on the Settings screen.
- Escape closes calibration without saving.
- **Builder's call:** beat interval, block speed (ideally the same speed the snake really moves at, so the feel carries over), and whether the beat follows the selected game speed.

### Tests

- A test that replays a long 2-wide zig-zag (up-right-down-right… for many squares) with presses timed relative to the drawn head, including a non-zero calibrated offset, at slow, normal, and fast speeds. It must follow the exact path every time.
- Tests for the buffer: three presses in one tick give two turns; two rapid presses both apply on consecutive squares; reversing is still blocked; a late turn followed by two more rapid presses gives two turns in total, not three.
- Tests for the crash save: a turn inside the late window after a straight move into a wall, the snake's own body, or the edge saves the snake. A turn after the window doesn't. No death sound or game-over screen fires before the window closes.
- The existing test suite (`npm test`) keeps passing.

## Part 2: Presets

### What a preset holds (user's decision on scope, field list is my reading of the code)

- **Game preset:** everything on the settings screen: `fruit`, `mode`, `count`, `speed`, `size`, `skin`, `theme`, plus the Blender mix (`blend`). The calibration offset is **not** included, because it belongs to the setup, not the game.
- **Stream preset:** every command's on/off switch and cooldown (`commandConfig`) and the all-of-chat limit (`chatLimit` count and minutes). It does **not** include the channel name or the chat-paused toggle (my call: those are about the current session, not a setup).
- The two kinds are separate. Each screen only shows and applies its own kind.

### Preset bar (user's decision on placement; mockup accepted)

At the top of the settings screen and of the stream panel:

- **Dropdown** of saved presets of that kind. Choosing one applies it immediately. When the current settings don't match any preset, the dropdown shows something like "Custom" or "—".
- **Save as…**: type a name, and the current settings are saved as a new preset.
- **Import JSON**: opens a box where you can drop a `.json` file, click to choose one, or paste raw JSON. The import becomes a **new preset** in the list (named from the file, de-duplicated if the name is taken). Importing doesn't apply anything until the user picks it.
- **⋯ menu** for the selected preset: rename, overwrite with current settings, export `.json` (download), delete. Delete asks for confirmation.

### Storage and JSON

- Presets are stored in localStorage, one list per kind (e.g. `snake.presets.game`, `snake.presets.stream`).
- The export format is versioned and says what kind it is, for example `{ "snake": "preset", "version": 1, "kind": "game", "name": "...", "settings": { ... } }`. The exact shape is the builder's call.
- Import is forgiving. Unknown keys are ignored. Missing or invalid values fall back to the defaults, using the same cleaning the app already does when loading saved settings (`pick`, `loadCommandConfig`, `cleanLimit`). A file of the wrong kind (stream preset dropped on the settings screen) gets a clear message instead of being imported.
- Applying a game preset clears any temporary changes chat has made (size, fruit, snake colour, map colour), so clicking a preset always visibly does something (my call). The dropdown's "matches a preset" check compares against the saved settings, not chat's temporary ones.
- How "?" (random) choices are stored in a preset: as "?", so the preset keeps rolling (my call).
- Applying a preset goes through the same paths as changing a setting by hand, so the preview board, theme, skin, and the live Twitch command config all update. Applying a game preset during a game in progress follows whatever the settings screen already does for setting changes.

## Part 3: Stream panel layout (mockup accepted)

- Wider: about 900px, still fitting in the viewport on narrower screens.
- The preset bar on top.
- Then two columns: **Twitch chat** (channel + connect + status) on the left, **All of chat** limit on the right.
- Then the command list in two columns, keeping the groups: **Drop fruit** (7) on the left, **Hazards + Snake + Board** (8) on the right.
- "Reset to defaults" stays.
- On narrow windows it falls back to one column.

## Left to the builder

- The turn-timing mechanism (see Part 1), the base allowance, and the default offset.
- Calibration beat, speed, and visuals within "looks like the game".
- JSON shape details, preset name rules, and how "Custom" is shown.
- Exact CSS for the two-column panel and the preset bar, matching the existing style.
- Where in the code each piece lives.
