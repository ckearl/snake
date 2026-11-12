import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  lateWindowMs, isLatePress, cleanOffset, matchHits, calibrationResult, calibrationArrivals, holdExpired, DEFAULT_TURN_OFFSET_MS,
} from '../src/turning.js';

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

test('calibration blocks arrive 1.5s in, then every 4 moves', () => {
  assert.deepEqual(calibrationArrivals(0, 135, 3), [1500, 2040, 2580]);
});

test('a held crash waits one extra frame so a key pressed in time is still handled', () => {
  assert.equal(holdExpired(1000, 1000), false);
  assert.equal(holdExpired(1019, 1000), false);
  assert.equal(holdExpired(1020, 1000), true);
});
