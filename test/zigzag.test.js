// Timing simulation of the game loop's turn handling (mirrors main.js):
// steps on a fixed clock, presses with real-world lateness, late turns and the
// crash hold. Checks a 2-wide zig-zag lands on every intended square.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, step, queueTurn, snapshot, lateTurn, holdsCrash, SPEEDS, BASE_TICK_MS,
} from '../src/game.js';
import { isLatePress, lateWindowMs } from '../src/turning.js';

// Run the loop: a step every tickMs from t=0, presses at their own times.
// Returns the head after each step (a late turn replaces the last one) and
// the final status.
function simulate({ cols, rows, snake, dir, tickMs, offsetMs, presses, steps }) {
  const g = createGame({ cols, rows });
  g.status = 'running';
  g.snake = snake.map((c) => ({ ...c }));
  g.dir = dir;
  g.foods = [];
  const events = [
    ...Array.from({ length: steps }, (_, k) => ({ t: k * tickMs, kind: 'step' })),
    ...presses.map((p) => ({ t: p.at, kind: 'press', dir: p.dir })),
  ].sort((a, b) => a.t - b.t || (a.kind === 'step' ? -1 : 1));
  let lastStepAt = -Infinity;
  let snap = null;
  let lastEv = null;
  let hold = null;
  const path = [];
  for (const e of events) {
    if (hold && e.t >= hold.until) return { status: 'over', path };
    if (e.kind === 'step') {
      if (g.status !== 'running') break;
      snap = snapshot(g);
      lastEv = step(g);
      lastStepAt = e.t;
      if (lastEv === 'die') {
        if (!holdsCrash(snap, lastEv)) return { status: 'over', path };
        hold = { until: e.t + lateWindowMs(offsetMs, tickMs) };
        continue;
      }
      path.push({ ...g.snake[0] });
    } else {
      const late = isLatePress(e.t, lastStepAt, offsetMs, tickMs);
      if (late) {
        const ev = lateTurn(g, snap, lastEv, e.dir);
        if (ev !== null) {
          if (hold) path.push(null); // the crashed step left no head; make room
          lastEv = 'late';
          hold = null;
          if (ev === 'die') return { status: 'over', path };
          path[path.length - 1] = { ...g.snake[0] };
          continue;
        }
      }
      if (!hold) queueTurn(g, e.dir);
    }
  }
  return { status: hold ? 'over' : g.status, path };
}

// Directions for each step of a 2-wide zig-zag heading right along rows 0–1:
// right, up, right, down, right, up, ...
const zigDirs = (steps) => Array.from({ length: steps }, (_, k) => {
  if (k % 2 === 0) return 'right';
  return k % 4 === 1 ? 'up' : 'down';
});
function expectedZigzag(steps) {
  const out = [];
  let x = 2;
  let y = 1;
  for (const d of zigDirs(steps)) {
    if (d === 'right') x++;
    else y += d === 'up' ? -1 : 1;
    out.push({ x, y });
  }
  return out;
}
const JITTER = [-15, 0, 15];

function runZigzag({ tickMs, offset, turns }) {
  const steps = turns + 1;
  const dirs = zigDirs(steps);
  // The turn taken by step k is pressed as the drawn head reaches the square
  // that step leaves (the moment of step k), plus the player's lateness.
  const presses = [];
  for (let k = 1; k < steps; k++) presses.push({ at: k * tickMs + offset + JITTER[k % 3], dir: dirs[k] });
  return simulate({
    cols: 48, rows: 2, snake: [{ x: 2, y: 1 }, { x: 1, y: 1 }, { x: 0, y: 1 }], dir: 'right',
    tickMs, offsetMs: offset, presses, steps,
  });
}

for (const speed of ['slow', 'normal', 'fast']) {
  for (const offset of [0, 40, 90]) {
    // Fast + 90ms: the window is capped at 0.9 of a 90ms move (one move at most).
    if (speed === 'fast' && offset === 90) continue;
    test(`2-wide zig-zag follows the path exactly: ${speed}, offset ${offset}`, () => {
      const { path, status } = runZigzag({ tickMs: BASE_TICK_MS * SPEEDS[speed], offset, turns: 20 });
      assert.equal(status, 'running');
      assert.deepEqual(path, expectedZigzag(21));
    });
  }
}

test('a turn inside the late window saves a crash into the edge', () => {
  const { status, path } = simulate({
    cols: 6, rows: 3, snake: [{ x: 4, y: 1 }, { x: 3, y: 1 }, { x: 2, y: 1 }], dir: 'right',
    tickMs: 135, offsetMs: 0, presses: [{ at: 135 + 15, dir: 'down' }], steps: 2,
  });
  assert.equal(status, 'running');
  assert.deepEqual(path, [{ x: 5, y: 1 }, { x: 5, y: 2 }]);
});

test('a turn after the late window does not save a crash', () => {
  const { status } = simulate({
    cols: 6, rows: 3, snake: [{ x: 4, y: 1 }, { x: 3, y: 1 }, { x: 2, y: 1 }], dir: 'right',
    tickMs: 135, offsetMs: 0, presses: [{ at: 135 + 25, dir: 'down' }], steps: 2,
  });
  assert.equal(status, 'over');
});
