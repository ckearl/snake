// Calibration: the snake runs right, fruit comes at it at the snake's real
// speed, and the player presses a key as each one reaches the head. How early
// or late they press (the middle hit) becomes their turn offset.
import { sizeCanvas, drawBoard, drawSnake, drawFruit } from './render.js';
import { calibrationArrivals, matchHits, calibrationResult } from './turning.js';

const COLS = 12;
const ROWS = 3;
const CELL = 34;
const HEAD_X = 3;
const FRUITS = 8;
const SNAKE = [3, 2, 1, 0].map((x) => ({ x, y: 1 }));

export function createCalibration({ canvas, tickMs, fruit, onHit, onDone }) {
  const ctx = sizeCanvas(canvas, COLS * CELL, ROWS * CELL);
  let arrivals = [];
  let presses = [];
  let raf = 0;
  let done = true;

  const beat = () => 4 * tickMs();

  function draw(now) {
    const tick = tickMs();
    // The ground slides left so the snake looks like it's moving. It's timed
    // off the first arrival, like the fruit, so the fruit rides on its squares
    // and the squares line up with the snake as each fruit arrives.
    const steps = (now - arrivals[0]) / tick;
    const phase = ((steps % 2) + 2) % 2;
    ctx.save();
    ctx.translate(-phase * CELL, 0);
    drawBoard(ctx, COLS + 2, ROWS, CELL);
    ctx.restore();
    // Each fruit is in the square just ahead of the head at its arrival, then
    // it's gone (it's "reached" the snake).
    const size = CELL * 0.9;
    arrivals.forEach((at, i) => {
      const x = HEAD_X + 1 + (at - now) / tick;
      if (x > COLS || now > at + tick / 2) return;
      drawFruit(ctx, fruit(i), (x + 0.5) * CELL - size / 2, 1.5 * CELL - size / 2 - CELL * 0.03, size, { shadow: true });
    });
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
      arrivals = calibrationArrivals(performance.now(), tickMs(), FRUITS);
      presses = [];
      done = false;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(frame);
    },
    press(at) {
      if (done) return;
      presses.push(at);
      // Live feedback against whichever fruit this press is closest to.
      const near = arrivals.reduce((a, b) => (Math.abs(at - b) < Math.abs(at - a) ? b : a));
      if (Math.abs(at - near) <= beat() / 2) onHit?.(Math.round(at - near));
    },
    stop() {
      done = true;
      cancelAnimationFrame(raf);
    },
  };
}
