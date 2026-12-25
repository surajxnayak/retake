/*
 * Captions without speech recognition.
 *
 * The words are already known: they are the script. What is not known is when each one was said.
 * The microphone level shows when the speaker was talking and when they paused, so the pauses in the
 * recording are matched with the commas and full stops in the script. Nothing leaves the computer.
 */
globalThis.Retake ??= {};
(() => {
  'use strict';

  const LINE = 40;                       // characters in one caption line
  const LONGEST = 6;                     // seconds one caption stays up
  const sum = (list, pick) => list.reduce((total, item) => total + pick(item), 0);

  // Stretches of speech in a list of microphone levels (0 to 1), one every `step` seconds.
  function speechRuns(levels, step) {
    if (levels.length < 4) return [];
    const loudness = levels.map(v => 20 * Math.log10((v || 0) + 1e-5));
    const sorted = [...loudness].sort((a, b) => a - b);
    const loud = sorted[Math.floor(0.95 * (sorted.length - 1))];
    const quiet = Math.max(sorted[Math.floor(0.05 * (sorted.length - 1))], loud - 45);
    if (loud < -45 || loud - quiet < 8) return [];
    const mark = quiet + 0.4 * (loud - quiet);
    const runs = [];
    loudness.forEach((v, i) => {
      if (v < mark) return;
      const last = runs.at(-1);
      if (last && i * step - last.end < 0.16) last.end = (i + 1) * step;
      else runs.push({ start: i * step, end: (i + 1) * step });
    });
    return runs.filter(r => r.end - r.start > 0.09);
  }

  // Pairs punctuation in the script with pauses in the recording, by least total surprise.
  function alignWords(words, levels, step) {
    const runs = speechRuns(levels, step);
    if (!runs.length || !words.length) return null;

    const phrases = [];
    let phrase = [];
    for (const w of words) {
      phrase.push(w);
      if (w.gap > 0) { phrases.push({ words: phrase, say: sum(phrase, x => x.say), sentence: w.last }); phrase = []; }
    }
    if (phrase.length) phrases.push({ words: phrase, say: sum(phrase, x => x.say), sentence: true });

    const spoken = [0];                  // speech heard up to the end of each run
    for (const r of runs) spoken.push(spoken.at(-1) + r.end - r.start);
    const planned = [0];
    for (const p of phrases) planned.push(planned.at(-1) + p.say);
    const N = phrases.length, M = runs.length;
    const rate = spoken[M] / planned[N];
    const pause = j => runs[j].start - runs[j - 1].end;   // the pause before run j
    const farPhrases = Math.max(8, 3 * Math.ceil(N / M)), farRuns = Math.max(10, 3 * Math.ceil(M / N));

    // best[i][j]: the first i phrases end exactly where run j starts.
    const best = Array.from({ length: N + 1 }, () => new Array(M + 1).fill(Infinity));
    const from = Array.from({ length: N + 1 }, () => new Array(M + 1));
    best[0][0] = 0;
    for (let i = 1; i <= N; i++) {
      for (let j = i === N ? M : 1; j <= (i === N ? M : M - 1); j++) {
        let skippedMarks = 0;
        for (let a = i - 1; a >= Math.max(0, i - farPhrases); a--) {
          if (a < i - 1) skippedMarks += phrases[a].sentence ? 0.8 : 0.05;
          let skippedPauses = 0;
          for (let b = j - 1; b >= Math.max(0, j - farRuns); b--) {
            if (b < j - 1) skippedPauses += 1.2 * pause(b + 1);
            if (best[a][b] === Infinity) continue;
            const real = spoken[j] - spoken[b], expected = rate * (planned[i] - planned[a]);
            const length = i === N ? 0 : phrases[i - 1].sentence ? Math.max(0, 0.25 - pause(j)) * 1.2 : Math.max(0, pause(j) - 0.8) * 0.3;
            const cost = best[a][b] + (real - expected) ** 2 / (0.25 * expected + 0.05) + skippedMarks + skippedPauses + length;
            if (cost < best[i][j]) { best[i][j] = cost; from[i][j] = [a, b]; }
          }
        }
      }
    }
    if (best[N][M] === Infinity) return null;

    const startOf = s => { let k = 0; while (k < M - 1 && spoken[k + 1] <= s + 1e-6) k++; return runs[k].start + s - spoken[k]; };
    const endOf = s => { let k = 0; while (k < M - 1 && spoken[k + 1] < s - 1e-6) k++; return runs[k].start + s - spoken[k]; };
    const timed = [];
    const blocks = [];
    for (let i = N, j = M; i > 0;) { const [a, b] = from[i][j]; blocks.unshift([a, i, b, j]); [i, j] = [a, b]; }
    for (const [a, i, b, j] of blocks) {
      const scale = (spoken[j] - spoken[b]) / (planned[i] - planned[a]);
      let s = spoken[b];
      for (const w of phrases.slice(a, i).flatMap(p => p.words)) {
        const start = startOf(s);
        s += w.say * scale;
        timed.push({ text: w.text, space: w.space, last: w.last, comma: w.gap > 0, start, end: endOf(s) });
      }
    }
    return timed;
  }

  // Words with times become captions of one or two short lines.
  function toCues(timed) {
    const cues = [];
    let cue = [];
    const textOf = list => list.map(w => w.text + (w.space ? ' ' : '')).join('').trim();
    const close = () => { if (cue.length) cues.push({ start: cue[0].start, end: cue.at(-1).end, text: textOf(cue) }); cue = []; };
    timed.forEach((w, i) => {
      if (cue.length && (textOf([...cue, w]).length > 2 * LINE || w.end - cue[0].start > LONGEST || w.start - cue.at(-1).end > 1)) close();
      cue.push(w);
      if (!w.last && !w.comma) return;
      // At a full stop or comma, go on only if the words up to the next one fit in the same caption.
      let next = i + 1;
      while (next < timed.length - 1 && !timed[next].last && !timed[next].comma) next++;
      const more = timed.slice(i + 1, next + 1);
      if (!more.length) return;
      const fits = textOf([...cue, ...more]).length <= 2 * LINE && more.at(-1).end - cue[0].start <= LONGEST;
      if (!fits || w.last && textOf(cue).length > 28) close();
    });
    close();
    cues.forEach((c, i) => {
      const limit = cues[i + 1] ? cues[i + 1].start - 0.04 : Infinity;
      c.end = Math.max(c.start + 0.3, Math.min(limit, Math.max(c.end + 0.25, c.start + 0.8)));
    });
    return cues;
  }

  function twoLines(text) {
    if (text.length <= LINE) return text;
    const spaces = [...text.matchAll(/\s/g)].map(m => m.index);
    if (!spaces.length) { const half = Math.ceil(text.length / 2); return text.slice(0, half) + '\n' + text.slice(half); }
    const middle = spaces.reduce((a, b) => Math.abs(b - text.length / 2) < Math.abs(a - text.length / 2) ? b : a);
    return text.slice(0, middle) + '\n' + text.slice(middle + 1);
  }

  function toSrt(cues) {
    const stamp = t => {
      const ms = Math.max(0, Math.round(t * 1000)), pad = (n, size = 2) => String(n).padStart(size, '0');
      return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
    };
    return cues.map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${twoLines(c.text)}\n`).join('\n');
  }

  // Captions of several clips played one after another. Each clip is { cues, from, length }.
  function joinCues(clips) {
    return clips.flatMap(({ cues, from, length }) => (cues || []).filter(c => c.start < length)
      .map(c => ({ ...c, start: c.start + from, end: Math.min(c.end, length) + from })));
  }

  Object.assign(globalThis.Retake, { speechRuns, alignWords, toCues, toSrt, joinCues });
})();
