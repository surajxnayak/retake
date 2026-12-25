# Contributing

Bug reports, ideas and pull requests are welcome. For a bug, please say which browser and system you use, what you did, and what happened instead.

## Set up

You need [Node.js](https://nodejs.org) 20 or newer, and Chrome, Brave, Edge or Chromium.

```sh
npm install
npm start          # opens a small server at http://localhost:5180
npm run test:quick # timing, scrolling and captions, in about a second
npm test           # everything, in a real browser with a pretend camera, in about two minutes
```

There is no build step. Change a file, reload the page.

## Rules that keep Retake what it is

1. **Nothing leaves the computer.** No tracking, no outside fonts or scripts, no network requests. A test checks this, and so does a rule in `index.html` that the browser enforces.
2. **It must open from a folder.** Someone without internet can download the project and open `index.html`. So the code uses plain scripts, not modules, which browsers block in that case.
3. **Text from a script is never treated as code.** Build elements with `make()` in `js/app.js`, not with `innerHTML`.
4. **Plain words on the screen.** Many people who use Retake are students, or are reading in their second language.

## Add a template

Templates are in `js/templates.js`. Copy one, change the text, and keep these habits:

- Short sentences that sound natural out loud
- [Square brackets] around every blank, with words that say what belongs there
- About a third of each section's time left free, because blanks grow when people fill them in

Then run `npm run test:quick`, which checks that every section fits its time.
