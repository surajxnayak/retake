/*
 * Where the text should be at any moment, and the reverse.
 * Each line is { y, start, end }: its middle on the page, and when its first word starts and last word ends.
 */
globalThis.Retake ??= {};
(() => {
  'use strict';

  // A line sits exactly on the reading mark halfway through the time it is read.
  function anchorLines(lines) {
    lines.forEach((line, i) => { line.at = (line.start + (lines[i + 1] ? lines[i + 1].start : line.end)) / 2; });
    return lines;
  }

  const between = (x, x0, x1, y0, y1) => x1 === x0 ? y0 : y0 + (y1 - y0) * (x - x0) / (x1 - x0);

  function positionAt(lines, time) {
    if (!lines.length) return 0;
    if (time <= lines[0].at) return lines[0].y;
    for (let i = 1; i < lines.length; i++) {
      if (time < lines[i].at) return between(time, lines[i - 1].at, lines[i].at, lines[i - 1].y, lines[i].y);
    }
    return lines.at(-1).y;
  }

  function timeAt(lines, y, start = 0) {
    if (!lines.length || y <= lines[0].y) return start;
    for (let i = 1; i < lines.length; i++) {
      if (y < lines[i].y) return between(y, lines[i - 1].y, lines[i].y, lines[i - 1].at, lines[i].at);
    }
    return lines.at(-1).at;
  }

  Object.assign(globalThis.Retake, { anchorLines, positionAt, timeAt });
})();
