// Calibration: the snake runs right, blocks come at it at the snake's real
// speed, and the player presses a key as each one reaches the head. How early
// or late they press (the middle hit) becomes their turn offset.
import { sizeCanvas, drawBoard, drawSnake, drawWall } from './render.js';
import { calibrationArrivals, matchHits, calibrationResult } from './turning.js';

const COLS = 12;
const ROWS = 3;
const CELL = 34;
const HEAD_X = 3;
const BLOCKS = 8;
const SNAKE = [3, 2, 1, 0].map((x) => ({ x, y: 1 }));

export function createCalibration({ canvas, tickMs, onHit, onDone }) {
  const ctx = sizeCanvas(canvas, COLS * CELL, ROWS * CELL);
  let arrivals = [];
  let presses = [];
  let t0 = 0;
  let raf = 0;
  let done = true;

  const beat = () => 4 * tickMs();

  function draw(now) {
    const tick = tickMs();
    // The ground slides left so the snake looks like it's moving.
    const phase = ((now - t0) / tick) % 2;
    ctx.save();
    ctx.translate(-phase * CELL, 0);
    drawBoard(ctx, COLS + 2, ROWS, CELL);
    ctx.restore();
    // Each block's centre is one square ahead of the head's at its arrival,
    // then it's gone (it's "reached" the snake).
    for (const at of arrivals) {
      const x = HEAD_X + 1 + (at - now) / tick;
      if (x > COLS || now > at + tick / 2) continue;
      drawWall(ctx, x, 1, CELL);
    }
    drawSnake(ctx, SNAKE, CELL, { dir: 'right', ms: now });
  }

  function frame(now) {
    draw(now);
    if (!done && now > arrivals[arrivals.length - 1] + beat() / 2) finish();
    raf = requestAnimationFrame(frame);
  }

  function finish() {
    done = true;
    const offsets = matchHits(arrivals, presses, beat());
    onDone(calibrationResult(offsets), offsets);
  }

  return {
    start() {
      t0 = performance.now();
      arrivals = calibrationArrivals(t0, tickMs(), BLOCKS);
      presses = [];
      done = false;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(frame);
    },
    press(at) {
      if (done) return;
      presses.push(at);
      // Live feedback against whichever block this press is closest to.
      const near = arrivals.reduce((a, b) => (Math.abs(at - b) < Math.abs(at - a) ? b : a));
      if (Math.abs(at - near) <= beat() / 2) onHit?.(Math.round(at - near));
    },
    stop() {
      done = true;
      cancelAnimationFrame(raf);
    },
  };
}
