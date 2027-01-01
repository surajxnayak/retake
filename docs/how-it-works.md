# How it works

Retake is one HTML page with plain CSS and JavaScript. There is no framework, no build step and no server. This page explains the parts that are not obvious from the code.

| File | What it does |
| --- | --- |
| [`js/script.js`](../js/script.js) | Turns text into sections, sentences and words, each with a time |
| [`js/scroll.js`](../js/scroll.js) | Turns a time into a position on the screen, and back |
| [`js/captions.js`](../js/captions.js) | Finds out when each word was said, and writes captions |
| [`js/video.js`](../js/video.js) | Cuts and joins recordings |
| [`js/store.js`](../js/store.js) | Keeps scripts, settings and takes in the browser |
| [`js/templates.js`](../js/templates.js) | The tour and the templates |
| [`js/app.js`](../js/app.js) | Everything on the screen |
| [`sw.js`](../sw.js) | Keeps a copy of Retake's files for when there is no internet |

The first three never touch the page, so the quick tests run them in Node.

## Timing the words

A plain teleprompter scrolls at one speed. People don't talk that way: they pause at full stops and slow down for long words. Retake gives every word its own time.

1. **Estimate.** Each word needs 0.1 seconds plus 0.17 seconds for each syllable. A comma adds a quarter of a second, and a full stop a little over half a second. That comes to about 145 words a minute in English.
2. **Compare.** The estimate for a section is compared with the time in its heading. The difference is what the time check shows.
3. **Share out.** If there is time to spare, 45% of it slows the words down, and the rest makes the pauses longer. If there is too little time, everything speeds up by the same amount.

So each section starts and ends exactly when its heading says.

Syllables are counted from groups of vowels in Latin, Greek and Cyrillic writing, from half the letters in Arabic and Hebrew, and from the written characters elsewhere. This is rough, but it only has to share out time. Languages written without spaces are split into words with the browser's own `Intl.Segmenter`.

## Moving the text

The browser decides how the words fall into lines. Retake measures the lines and works out when each one is halfway read. At that moment, the line sits exactly between the red arrows. Between two such moments, the text moves evenly.

## Captions without speech recognition

Speech recognition would mean sending your voice to a server, or downloading a large model. Neither is needed, because the words are already known. Only their timing is missing.

1. While you record, Retake notes how loud the microphone is, 20 times a second.
2. Afterwards, it splits that into stretches of speech and silence. The limit between them depends on how loud you and the room were.
3. It then matches the punctuation in the script with the silences in the recording. A stretch of speech should be about as long as the words it is matched with. A full stop without a pause costs a little, and so does a long pause without punctuation. Dynamic programming finds the matching with the lowest total cost.
4. Between two matched pauses, the time is shared out by the estimates above.

`tests/captions.test.js` checks this on 30 simulated readings, with an uneven pace, skipped pauses and extra ones. Half of the words must land within 0.15 seconds of the truth, and nine in ten within half a second.

It has limits. If you leave out a sentence or add one, the captions near it will be wrong. If you go back and repeat a sentence with ←, that works, because Retake records the order in which the words passed.

## Recording

[`MediaRecorder`](https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder) does the recording. Retake asks for MP4 (H.264 and AAC) first, then WebM.

Two details took some finding:

- **Tall and square video.** Ask Chrome for 720 × 1280 as an *ideal* size, and a 1280 × 720 camera gives you 720 × 720. The shape has to be an *exact* demand. The result can then be 405 pixels wide, so Retake asks once more for an even number, because video encoders need one.
- **File length.** A recording made in the browser may not say how long it is, and some upload forms reject that. So every take is written again as a normal file, without changing the picture or sound.

## Cutting and joining

[Mediabunny](https://mediabunny.dev) reads and writes the video files. If all clips have the same settings, their contents are copied packet by packet. Nothing is encoded again, so nothing is lost, and it takes well under a second. If the settings differ, for example wide and tall, the clips are decoded and encoded again to the size of the first one.

When clips are joined, each new one starts exactly where the sound of the previous one ends. The picture is cut to match, so there is no gap in either.

A cut is only a number stored with the take. It is applied when you save or join.

## The floating window

[Document Picture-in-Picture](https://developer.mozilla.org/en-US/docs/Web/API/Document_Picture-in-Picture_API) gives a page a small window that stays on top. Retake moves the script into it: the same elements, not a copy. Browsers slow down pages that you can't see, so while the script floats, all timers run in the small window.

## Privacy

`index.html` contains a [Content Security Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP) that allows the page's own files and nothing else. The browser enforces it, whatever the code tries to do. The fonts and the video library ship with the project for the same reason.

Scripts and settings are in `localStorage`. Takes are in `IndexedDB`. Both belong to the browser and the address you opened Retake from.

## Without internet

On the first visit, a [service worker](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API) (`sw.js`) saves Retake's own files in the browser, about 1 MB. After that, each file comes from the internet if there is a connection, and from the saved copy if there is not. So you always get the newest version when you are online.

If you add a file that the page uses, add it to the list in `sw.js`. A test fails if you forget.

## Tests

`npm run test:quick` covers timing, scrolling and captions. `npm test` also opens the real page in Chrome with a pretend camera and microphone. It records, pauses, redoes, joins, cuts and saves, then reads the saved files back to check their length, size and sound. One test switches the server off first, to check that all of this works without internet.
