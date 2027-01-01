# Retake

**A teleprompter that records you.** Read your script right under your webcam, redo any part you slip up on, and save one finished video. Free, in your browser, with nothing uploaded.

### [Open Retake](https://surajxnayak.github.io/retake/) · [User guide](docs/guide.md) · [How it works](docs/how-it-works.md)

![Retake while recording. The script rolls between two red arrows near the top of a black screen, with a small camera picture in the corner.](docs/images/recording.png)

## What it is for

Video resumes, "tell me about yourself" answers, project demos, class presentations, scholarship videos, pitches and short social videos. In short: any time you have to say the right words, in a set time, while looking at the camera.

## What it does

- **Keeps you on time.** Give each section a time, and the words roll at that pace, with pauses where you need to breathe.
- **Lets you redo one part.** Record one section at a time, redo the ones you don't like, and join the best takes into one video.
- **Checks that your script fits.** It shows which section has too many words, and about how many to cut.
- **Gives you a start.** Seven templates with blanks to fill in, from a two-minute video resume to a 45-second social video.
- **Makes captions.** It saves a caption file timed to your voice. This happens on your computer, without speech recognition.
- **Finishes the video.** Cut the end, name the file and save it.
- **Floats over other apps.** Some sites record you in their own page. Keep your script in a small window on top while they do.
- **Films wide, tall or square,** in 720p or 1080p.
- **Reads many languages.** Timing is tested with English, Hindi, Odia, Japanese and Arabic.

| Redo one section, then join the best takes | See which section is too long |
| --- | --- |
| ![The takes screen, with a list of takes for each section and a joined video.](docs/images/joined.png) | ![The script editor, with a time check beside the text.](docs/images/write.png) |

## Make your first video

1. Open [Retake](https://surajxnayak.github.io/retake/) in Chrome, Edge or Brave on a computer.
2. Press **Write your script**, choose a template, and fill in the blanks.
3. Press **Turn on camera** and allow the camera and microphone. Line your eyes up with the dashed line.
4. Press **Full screen**. This puts the words right under your webcam, so you look at the camera while you read.
5. Press **Space** to record. Read each line as it reaches the red arrows.
6. Watch it back, then press **Save video**.

Slipped up? Switch to **One section at a time**, and redo only that part. The [user guide](docs/guide.md) covers everything else.

## Write a script

Start each section with its time and its name. Everything below that line is what you read.

```text
0:00 to 0:20, Who I am
Hi, I'm Asha. I'm a physics student in Cuttack.

0:20 to 1:00, Best work
The work I'm proudest of is a weather station for my school.
```

No times yet? Write your words first, then press **Set the times from my words**.

## Keys

| Key | What it does |
| --- | --- |
| Space | Record, pause, resume |
| Enter | Finish |
| ↑ ↓ | Faster, slower |
| ← → | Back or ahead a sentence. Page Up and Page Down do the same, so a presentation clicker works |
| Esc | Cancel the countdown, or pause |

## Your privacy

- Your video, voice and scripts stay on your computer. Retake has no server, no accounts and no tracking.
- The page is not allowed to send data anywhere. A rule in [`index.html`](index.html) tells the browser to block it, and a test checks that the block works.
- Takes are kept in your browser until you delete them. On a shared computer, press **Delete all takes** when you finish.

## Browsers

Retake is tested in Chrome on a computer. Edge and Brave are built on the same engine, so they should behave the same way. **Safari, Firefox and phones have not been tested yet.** If you try one, please [say how it went](https://github.com/surajxnayak/retake/issues).

Videos are saved as MP4 where the browser can record it, and as WebM where it can't, such as Chrome on Linux. Retake tells you when a video is WebM, because some sites only accept MP4.

## Use it without internet

Open [Retake](https://surajxnayak.github.io/retake/) once, and it keeps a copy of itself in your browser. After that it opens without internet, at the same address.

To give it its own window and icon, press the install button at the right of Chrome's address bar.

You can also download this project (**Code**, then **Download ZIP**), unzip it, and open `index.html` in Chrome.

## Good to know

- **Captions use the words in your script.** If you improvise, correct the file before you upload it.
- **Clearing your browser's data deletes your takes and scripts.** Save the videos you want to keep.
- **Timing is an estimate** from the length of your words. Use ↑ and ↓ to match your own pace.

## For developers

Plain HTML, CSS and JavaScript, with no framework and no build step.

```sh
npm install
npm start      # http://localhost:5180
npm test       # runs the real page in a real browser, with a pretend camera
```

[How it works](docs/how-it-works.md) explains the timing, the captions and the joining. [Contributing](CONTRIBUTING.md) has the few rules that keep the project simple and private.

## Licence

[MIT](LICENSE). Retake includes [Mediabunny](https://github.com/Vanilagy/mediabunny) (MPL 2.0) and the typeface [Atkinson Hyperlegible Next](https://github.com/googlefonts/atkinson-hyperlegible-next) (OFL 1.1). See the [third-party notices](THIRD-PARTY-NOTICES.md).
