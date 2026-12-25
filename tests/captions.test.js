'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
require('../js/script.js');
require('../js/captions.js');
require('../js/templates.js');
const { parseScript, speechRuns, alignWords, toCues, toSrt, joinCues, TOUR } = globalThis.Retake;

const STEP = 0.05;

// The same "random" numbers every time, so that a failure can be repeated.
function randomFrom(seed) {
  const next = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  return { next, bell: () => Math.sqrt(-2 * Math.log(next() + 1e-9)) * Math.cos(2 * Math.PI * next()) };
}

// Someone reading a script their own way: slower or faster, drifting, skipping pauses and adding their own.
function reading(words, seed) {
  const { next, bell } = randomFrom(seed), pace = 0.7 + 0.6 * next(), said = [];
  let t = 0.3 + next(), drift = 0;
  for (const w of words) {
    drift = 0.8 * drift + 0.07 * bell();
    const length = w.say * pace * Math.exp(0.18 * bell() + drift);
    said.push({ start: t, end: t += length });
    if (w.last) t += next() < 0.12 ? 0 : 0.25 + 0.9 * next();
    else if (w.gap) t += next() < 0.45 ? 0 : 0.12 + 0.35 * next();
    else if (next() < 0.05) t += 0.2 + 0.5 * next();
  }
  const levels = Array.from({ length: Math.ceil((t + 1.5) / STEP) }, (_, i) =>
    said.some(w => w.start < (i + 1) * STEP && w.end > i * STEP) ? 0.12 + 0.3 * next() : 0.002 + 0.004 * next());
  return { said, levels };
}

test('captions follow the voice: half the words within 0.15 s, nine in ten within 0.5 s', () => {
  const { words } = parseScript(TOUR), errors = [];
  for (let seed = 1; seed <= 30; seed++) {
    const { said, levels } = reading(words, seed * 7919);
    alignWords(words, levels, STEP).forEach((w, i) => errors.push(Math.abs(w.start - said[i].start)));
  }
  errors.sort((a, b) => a - b);
  const at = share => errors[Math.floor(share * (errors.length - 1))];
  assert.ok(at(0.5) < 0.15, `half within ${at(0.5).toFixed(2)} s`);
  assert.ok(at(0.9) < 0.5, `nine in ten within ${at(0.9).toFixed(2)} s`);
});

test('silence is not speech', () => {
  assert.deepEqual(speechRuns(new Array(100).fill(0.001), STEP), []);
  assert.equal(alignWords(parseScript('Hello there.').words, new Array(100).fill(0.001), STEP), null);
});

test('captions stay short, in order, and never overlap', () => {
  const { words } = parseScript(TOUR), { levels } = reading(words, 42);
  const cues = toCues(alignWords(words, levels, STEP));
  cues.forEach((c, i) => {
    assert.ok(c.text.length <= 80 && c.end > c.start, c.text);
    if (i) assert.ok(c.start >= cues[i - 1].end, `caption ${i + 1}`);
  });
  assert.equal(cues.map(c => c.text).join(' '), words.map(w => w.text).join(' '));
});

test('the file has the shape that video sites expect', () => {
  assert.equal(toSrt([{ start: 0.5, end: 2, text: 'Hello.' }, { start: 3661.25, end: 3663, text: 'This one is long enough to need two lines of text.' }]),
    '1\n00:00:00,500 --> 00:00:02,000\nHello.\n\n2\n01:01:01,250 --> 01:01:03,000\nThis one is long enough to\nneed two lines of text.\n');
});

test('captions of joined clips move along, and stop where a clip was cut', () => {
  const cues = [{ start: 1, end: 3, text: 'a' }, { start: 4, end: 6, text: 'b' }];
  assert.deepEqual(joinCues([{ cues, from: 0, length: 5 }, { cues, from: 5, length: 3.5 }]),
    [{ start: 1, end: 3, text: 'a' }, { start: 4, end: 5, text: 'b' }, { start: 6, end: 8, text: 'a' }]);
});
