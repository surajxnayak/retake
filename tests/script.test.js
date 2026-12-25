'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
require('../js/script.js');
require('../js/templates.js');
const { parseScript, fitOf, retime, syllables, TOUR, TEMPLATES } = globalThis.Retake;

const near = (a, b, by = 0.001) => assert.ok(Math.abs(a - b) <= by, `${a} is not within ${by} of ${b}`);

test('headings give each section its name and time', () => {
  const { sections, duration } = parseScript('0:00 to 0:30, The start\nHello there.\n\n0:30 - 1:00: The end\nGoodbye now.');
  assert.deepEqual(sections.map(s => [s.name, s.start, s.end]), [['The start', 0, 30], ['The end', 30, 60]]);
  assert.equal(duration, 60);
});

test('times can be written with "to", a hyphen or a dash', () => {
  for (const heading of ['0:00 to 0:10, A', '0:00-0:10 A', '0:00 – 0:10, A', '0:00 — 0:10: A']) {
    const [section] = parseScript(`${heading}\nSome words.`).sections;
    assert.deepEqual([section.name, section.duration], ['A', 10], heading);
  }
});

test('words run in order and stay inside their section', () => {
  const { sections, words } = parseScript(TOUR);
  for (let i = 1; i < words.length; i++) assert.ok(words[i].start >= words[i - 1].end - 1e-9);
  for (const s of sections) assert.ok(s.words[0].start >= s.start && s.words.at(-1).end <= s.end);
});

test('a script that is too long for its time is squeezed in, and the time check says so', () => {
  const [section] = parseScript(`0:00 to 0:05, Rushed\n${'Many words follow each other here. '.repeat(10)}`).sections;
  assert.ok(section.words.at(-1).end <= 5);
  const { state, words } = fitOf(section);
  assert.equal(state, 'over');
  assert.ok(words > 30 && words < 60, `${words} words too many`);
});

test('a script without times gets a natural pace', () => {
  const { sections, duration } = parseScript('Just some words to say. And some more after that.');
  assert.equal(sections[0].name, 'Script');
  assert.ok(sections[0].untimed);
  assert.ok(duration >= 3 && duration <= 8, `${duration} seconds`);
});

test('sentences end at full stops, but not after "Dr." or initials', () => {
  const { words } = parseScript('Meet Dr. A. P. Rao. He teaches physics.');
  assert.equal(new Set(words.map(w => w.sentence)).size, 2);
});

test('blanks are counted and marked', () => {
  const { blanks, words } = parseScript("Hi, I'm [your name]. I study [your subject] here.");
  assert.equal(blanks, 2);
  assert.equal(words.filter(w => w.blank).map(w => w.text).join(' '), '[your name]. [your subject]');
});

test('Hindi, Odia, Japanese and Arabic split into sentences and take a sensible time', () => {
  const samples = {
    Hindi: ['नमस्ते, मेरा नाम मीरा है। मैं पुणे में पढ़ती हूँ।', 2],
    Odia: ['ନମସ୍କାର, ମୋ ନାମ ମୀରା। ମୁଁ ଭୁବନେଶ୍ୱରରେ ପଢ଼େ।', 2],
    Japanese: ['こんにちは、私の名前はミラです。大学でデザインを勉強しています。', 2],
    Arabic: ['مرحبا، اسمي ميرا. أدرس التصميم في الجامعة.', 2]
  };
  for (const [language, [text, sentences]] of Object.entries(samples)) {
    const { words, duration } = parseScript(text);
    assert.equal(new Set(words.map(w => w.sentence)).size, sentences, language);
    assert.ok(duration >= 4 && duration <= 13, `${language}: ${duration} seconds`);
    assert.equal(words.map(w => w.text + (w.space ? ' ' : '')).join('').trim(), text, language);
  }
  assert.ok(parseScript(samples.Japanese[0]).words.length > 8, 'Japanese is split into words, so lines can wrap');
});

test('"Set the times from my words" makes every section fit, and changes no words', () => {
  const before = parseScript(`0:00 to 0:05, One\n${'A sentence with several words in it. '.repeat(6)}\n\n0:05 to 2:00, Two\nShort.`);
  const after = parseScript(retime(`0:00 to 0:05, One\n${'A sentence with several words in it. '.repeat(6)}\n\n0:05 to 2:00, Two\nShort.`));
  assert.deepEqual(after.words.map(w => w.text), before.words.map(w => w.text));
  assert.deepEqual(after.sections.map(s => s.name), ['One', 'Two']);
  assert.notEqual(fitOf(after.sections[0]).state, 'over');
  assert.ok(after.sections.every(s => s.duration % 5 === 0));
});

test('numbers and acronyms take longer than their length suggests', () => {
  near(syllables('demo'), 2);
  near(syllables('API'), 3);
  assert.ok(syllables('2028') > 5);
  assert.equal(syllables('–'), 0);
});

test('every template fits its time with room for the blanks, and an empty script is not an error', () => {
  for (const template of TEMPLATES) {
    for (const s of parseScript(template.text).sections) assert.notEqual(fitOf(s).state, 'over', `${template.name}: ${s.name}`);
  }
  assert.deepEqual([parseScript('').sections.length, parseScript('\n \n').duration], [0, 0]);
});
