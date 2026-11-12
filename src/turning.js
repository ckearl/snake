// Turn timing: which square a key press belongs to, and the calibration maths.
//
// A press counts for the square the drawn head is heading into. People (and
// their screens and keyboards) press a little after they mean to, so a press
// that lands just after the game has moved on rewinds that move and turns
// there instead. How "just after" is the player's calibrated offset plus a
// small base allowance, never more than one move.

export const BASE_LATE_MS = 20;
export const DEFAULT_TURN_OFFSET_MS = 40;
export const MIN_TURN_OFFSET_MS = -100;
export const MAX_TURN_OFFSET_MS = 250;
export const MIN_CAL_HITS = 4;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// A saved or typed offset, made safe.
export function cleanOffset(v) {
  const n = Number(v);
  if (v === null || v === '' || !Number.isFinite(n)) return DEFAULT_TURN_OFFSET_MS;
  return clamp(Math.round(n), MIN_TURN_OFFSET_MS, MAX_TURN_OFFSET_MS);
}

// How long after a step a press still counts for the square before it (ms).
export function lateWindowMs(offsetMs, tickMs) {
  return clamp(BASE_LATE_MS + offsetMs, 0, 0.9 * tickMs);
}

// Is a press at `pressAt` late for the step at `lastStepAt`? (A negative age
// means the key went down before that step but was handled after it.)
export function isLatePress(pressAt, lastStepAt, offsetMs, tickMs) {
  return pressAt - lastStepAt < lateWindowMs(offsetMs, tickMs);
}

// A held crash ends by frame time, but presses are judged by when the key went
// down. Wait one more frame so a press inside the window that's still queued
// behind the frame gets its turn.
export const HOLD_GRACE_MS = 20;
export function holdExpired(now, until) {
  return now >= until + HOLD_GRACE_MS;
}

// Calibration: when each block reaches the snake (ms after `startAt`).
export function calibrationArrivals(startAt, tickMs, count = 8) {
  return Array.from({ length: count }, (_, i) => startAt + 1500 + i * 4 * tickMs);
}

// Pair each press with the nearest block not yet hit (within half a beat).
// Returns press - arrival for each hit block, in block order.
export function matchHits(arrivals, presses, beatMs) {
  const hit = new Map();
  for (const p of presses) {
    let best = -1;
    for (let i = 0; i < arrivals.length; i++) {
      if (hit.has(i) || Math.abs(p - arrivals[i]) > beatMs / 2) continue;
      if (best === -1 || Math.abs(p - arrivals[i]) < Math.abs(p - arrivals[best])) best = i;
    }
    if (best !== -1) hit.set(best, p - arrivals[best]);
  }
  return [...hit.keys()].sort((a, b) => a - b).map((i) => hit.get(i));
}

// The player's offset: the middle hit, so one bad tap can't swing it.
export function calibrationResult(offsets) {
  if (offsets.length < MIN_CAL_HITS) return null;
  const s = [...offsets].sort((a, b) => a - b);
  return cleanOffset(s[Math.floor((s.length - 1) / 2)]);
}
