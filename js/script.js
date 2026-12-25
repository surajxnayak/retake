/*
 * Turns plain text into timed words. It never touches the screen, so all of it can be tested on its own.
 *
 * A section starts with a line such as "0:30 to 1:00, Best work".
 * Everything below it, up to the next such line, is what the speaker reads.
 */
globalThis.Retake ??= {};
(() => {
  'use strict';

  const HEADING = /^\s*(\d{1,2}):(\d\d)\s*(?:to|-|–|—)\s*(\d{1,2}):(\d\d)\s*[,:.–—-]?\s*(.*)$/i;
  const SENTENCE_BREAK = /(?<=[.!?।॥]["”’)\]]*)\s+|(?<=[。！？]["”」』]*)(?=[^\s"”」』])/u;
  const ABBREVIATION = /(?:^|\s)(?:Mr|Mrs|Ms|Dr|Prof|St|vs|e\.g|i\.e|\p{Lu})\.$/u;
  const COMMA = /[,;:–—،、，；：]["”’)\]]*$/u;
  const BLANK = /\[[^[\]\n]+\]/g;
  const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

  // Seconds a comfortable speaker needs.
  const PER_WORD = 0.1;
  const PER_SYLLABLE = 0.17;
  const AFTER_SENTENCE = 0.55;
  const AFTER_COMMA = 0.25;
  const BEFORE_SECTION = 0.4;
  // When a section has time to spare, this share slows the words down and the rest lengthens the pauses.
  const SPARE_TO_WORDS = 0.45;

  const segmenter = kind => globalThis.Intl?.Segmenter ? new Intl.Segmenter(undefined, { granularity: kind }) : null;
  const byWord = segmenter('word'), byLetter = segmenter('grapheme');
  const sum = (list, pick) => list.reduce((total, item) => total + pick(item), 0);
  const clock = seconds => {
    const s = Math.max(0, Math.floor(seconds + 0.001));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  function sentencesIn(text) {
    const out = [];
    for (const piece of text.trim().split(SENTENCE_BREAK)) {
      if (!piece) continue;
      if (out.length && ABBREVIATION.test(out.at(-1))) out[out.length - 1] += ' ' + piece;
      else out.push(piece);
    }
    return out;
  }

  // Languages written without spaces, such as Japanese and Thai, are split with the browser's own word list.
  function wordsIn(sentence) {
    const out = [];
    for (const chunk of sentence.trim().split(/\s+/)) {
      if (byWord && chunk.length > 4 && UNSPACED.test(chunk)) {
        for (const { segment, isWordLike } of byWord.segment(chunk)) {
          if (isWordLike || !out.length || out.at(-1).space) out.push({ text: segment, space: false });
          else out.at(-1).text += segment;
        }
        out.at(-1).space = !/[。！？、，」』”]$/u.test(chunk);
      } else out.push({ text: chunk, space: true });
    }
    return out;
  }

  // A rough count, good enough to share out time. Letters are counted where a language does not write its vowels.
  function syllables(word) {
    const bare = word.normalize('NFD').replace(/[^\p{L}\p{M}\p{N}]/gu, '');
    const digits = (bare.match(/\p{N}/gu) || []).length * 1.7;
    const letters = bare.replace(/\p{N}/gu, '');
    if (!letters) return digits;
    if (/^[A-Z]{2,}s?$/.test(letters)) return digits + letters.length;
    if (/[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u.test(letters)) {
      const groups = letters.replace(/\p{M}/gu, '').toLowerCase().replace(/e$/, '').match(/[aeiouyаеиоуыэюяіїєαεηιουω]+/g);
      return digits + Math.max(1, groups ? groups.length : 0);
    }
    if (/[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(letters)) return digits + Math.max(1, letters.replace(/\p{M}/gu, '').length / 2);
    return digits + Math.max(1, byLetter ? [...byLetter.segment(letters)].length : letters.length / 2);
  }

  function readSections(text) {
    const sections = [];
    let current;
    for (const line of text.split('\n')) {
      const m = line.match(HEADING);
      if (m) {
        const duration = (m[3] * 60 + Number(m[4])) - (m[1] * 60 + Number(m[2]));
        sections.push(current = { name: m[5].trim() || `Section ${sections.length + 1}`, duration, body: '' });
      } else {
        if (!current && line.trim()) sections.push(current = { name: 'Script', duration: 0, body: '' });
        if (current) current.body += line + '\n';
      }
    }
    for (const s of sections) s.body = s.body.trim();
    return sections.filter(s => s.body);
  }

  function wordsOf(section) {
    const words = [];
    let open = false;
    sentencesIn(section.body).forEach((sentence, n) => {
      const list = wordsIn(sentence);
      list.forEach((word, i) => {
        if (word.text.includes('[')) open = true;
        words.push({
          ...word, sentence: n, first: i === 0, last: i === list.length - 1, blank: open,
          say: PER_WORD + PER_SYLLABLE * syllables(word.text),
          gap: i === list.length - 1 ? AFTER_SENTENCE : COMMA.test(word.text) ? AFTER_COMMA : 0
        });
        if (word.text.includes(']')) open = false;
      });
    });
    return words;
  }

  // Every section fills exactly the time its heading gives it.
  function parseScript(text) {
    const sections = readSections(text);
    let at = 0;
    for (const s of sections) {
      s.words = wordsOf(s);
      const say = sum(s.words, w => w.say), gap = sum(s.words, w => w.gap);
      s.need = BEFORE_SECTION + say + gap;
      s.untimed = !(s.duration > 0);
      if (s.untimed) s.duration = Math.ceil(s.need * 1.1);
      s.spare = s.duration - s.need;
      const slower = s.spare > 0 ? 1 + SPARE_TO_WORDS * s.spare / say : s.duration / s.need;
      const longer = s.spare > 0 ? 1 + (1 - SPARE_TO_WORDS) * s.spare / gap : slower;
      s.start = at;
      s.end = at + s.duration;
      let time = at + BEFORE_SECTION * Math.min(1, slower);
      for (const w of s.words) {
        w.start = time;
        w.end = time += w.say * slower;
        time += w.gap * longer;
      }
      at = s.end;
    }
    const bodies = sections.map(s => s.body).join('\n');
    return { sections, words: sections.flatMap(s => s.words), duration: at, blanks: (bodies.match(BLANK) || []).length };
  }

  // Does a section's text suit its time? Gives the number of words to cut or the room that is left.
  function fitOf(section) {
    const perWord = (section.need - BEFORE_SECTION) / section.words.length;
    if (section.spare < -0.03 * section.duration) return { state: 'over', words: Math.max(1, Math.ceil(-section.spare / perWord)) };
    if (section.spare > 0.35 * section.duration) return { state: 'room', words: Math.floor((section.spare - 0.15 * section.duration) / perWord) };
    return { state: 'fits', words: 0 };
  }

  // Rewrites the times in the headings so that every section can be read at a comfortable pace.
  function retime(text) {
    let at = 0;
    return parseScript(text).sections.map(s => {
      const from = at;
      at += Math.max(5, Math.ceil(s.need * 1.12 / 5) * 5);
      return `${clock(from)} to ${clock(at)}, ${s.name}\n${s.body}`;
    }).join('\n\n');
  }
  Object.assign(globalThis.Retake, { parseScript, fitOf, retime, syllables, clock });
})();
