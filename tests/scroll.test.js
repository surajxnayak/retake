'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
require('../js/scroll.js');
const { anchorLines, positionAt, timeAt } = globalThis.Retake;

const lines = () => anchorLines([{ y: 20, start: 0, end: 2 }, { y: 80, start: 2, end: 5 }, { y: 180, start: 6, end: 9 }]);

test('a line sits on the mark halfway through the time it is read', () => {
  assert.equal(positionAt(lines(), 1), 20);
  assert.equal(positionAt(lines(), 4), 80);       // from 2 until the next line starts at 6
});

test('the text only ever moves forward, and never jumps', () => {
  const l = lines();
  let last = 0;
  for (let t = 0; t < 10; t += 0.05) {
    const y = positionAt(l, t);
    assert.ok(y >= last && (t === 0 || y - last < 6), `at ${t.toFixed(2)} s`);
    last = y;
  }
});

test('a place in the text leads back to the same time', () => {
  const l = lines();
  for (const t of [1.5, 3, 4, 5.5, 7]) assert.ok(Math.abs(timeAt(l, positionAt(l, t)) - t) < 1e-9);
  assert.equal(timeAt(l, 0, 0), 0);
});

test('an empty script has a position too', () => assert.equal(positionAt([], 3), 0));
