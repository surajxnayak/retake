/*
 * Opens Retake in Chrome, or another browser built on it, with a pretend camera and microphone.
 * Set CHROME_PATH if the browser is not in one of the usual places.
 */
'use strict';
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { chromium } = require('playwright-core');
const { serve } = require('../tools/serve.js');

const RATE = 48000;

const PLACES = {
  darwin: ['Google Chrome', 'Brave Browser', 'Microsoft Edge', 'Chromium'].map(name => `/Applications/${name}.app/Contents/MacOS/${name}`),
  linux: ['google-chrome', 'chromium', 'chromium-browser', 'brave-browser', 'microsoft-edge'].map(name => `/usr/bin/${name}`),
  win32: ['Google\\Chrome\\Application\\chrome.exe', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe', 'Microsoft\\Edge\\Application\\msedge.exe']
    .flatMap(end => [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean).map(start => path.join(start, end)))
};

function findBrowser() {
  const found = [process.env.CHROME_PATH, ...(PLACES[process.platform] || [])].find(file => file && fs.existsSync(file));
  if (!found) throw new Error('No Chrome, Brave, Edge or Chromium was found. Install one, or set CHROME_PATH to its program file.');
  return found;
}

// A sound file with a hum wherever someone is "talking", and silence everywhere else.
function voiceFile(spans, seconds) {
  const count = Math.round(seconds * RATE), data = Buffer.alloc(44 + count * 2);
  data.write('RIFF', 0); data.writeUInt32LE(36 + count * 2, 4); data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
  data.writeUInt32LE(RATE, 24); data.writeUInt32LE(RATE * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
  data.write('data', 36); data.writeUInt32LE(count * 2, 40);
  for (const [start, end] of spans) {
    for (let i = Math.floor(start * RATE); i < Math.min(count, end * RATE); i++) {
      data.writeInt16LE(Math.round(9000 * Math.sin(2 * Math.PI * 180 * i / RATE)), 44 + i * 2);
    }
  }
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'retake-')), 'voice.wav');
  fs.writeFileSync(file, data);
  return file;
}

async function openRetake({ memory, voice, format, viewport = { width: 1440, height: 820 }, fromFile = false } = {}) {
  const { server, address } = await serve(0);
  const browser = await chromium.launch({
    executablePath: findBrowser(),
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...(voice ? [`--use-file-for-fake-audio-capture=${voice}`] : [])]
  });
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await context.newPage(), errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (['error', 'warning'].includes(message.type())) errors.push(message.text()); });
  context.on('request', request => requests.push(request.url()));             // the page's requests, and the offline worker's
  if (memory) await page.addInitScript(data => { if (!localStorage.retake) localStorage.retake = JSON.stringify(data); }, memory);
  // Which format a browser records depends on the computer: Chrome makes MP4 on Mac and Windows, and WebM on Linux,
  // where it has no AAC sound. Asking for a format here lets every computer test both.
  if (format) {
    await page.addInitScript(wanted => {
      const Real = window.MediaRecorder, aac = Real.isTypeSupported('video/mp4;codecs=avc1.640028,mp4a.40.2');
      const real = type => aac ? type : type?.replace('mp4a.40.2', 'opus');
      window.MediaRecorder = class extends Real {
        constructor(stream, options) { super(stream, { ...options, mimeType: real(options.mimeType) }); }
        static isTypeSupported(type) { return type.startsWith(`video/${wanted}`) && Real.isTypeSupported(real(type)); }
      };
    }, format);
  }
  const url = fromFile ? 'file://' + path.join(__dirname, '..', 'index.html') : address;
  await page.goto(url);
  await page.waitForFunction(() => document.querySelector('#app').dataset.state === 'idle');

  const text = selector => page.textContent(selector);
  const state = wanted => page.waitForFunction(s => document.querySelector('#app').dataset.state === s, wanted, { timeout: 20000 });
  return {
    page, context, errors, requests, address, text, state,
    cameraOn: async () => { await page.click('#record'); await page.waitForSelector('#stage.lit'); },
    record: async () => { await page.click('#record'); await state('roll'); },
    review: () => page.waitForSelector('#review:not([hidden])', { timeout: 30000 }),
    save: async selector => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
      return { name: download.suggestedFilename(), data: fs.readFileSync(await download.path()) };
    },
    // Reads a saved video back the way another program would: its length, size and tracks.
    inspect: data => page.evaluate(async bytes => {
      const M = await globalThis.Retake.loadLibrary();
      const input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(new Blob([Uint8Array.from(atob(bytes), c => c.charCodeAt(0))])) });
      const video = await input.getPrimaryVideoTrack(), audio = await input.getPrimaryAudioTrack();
      return {
        length: await input.computeDuration(), sound: await audio.computeDuration(), picture: await video.computeDuration(),
        width: await video.getDisplayWidth(), height: await video.getDisplayHeight(), codec: await video.getCodec()
      };
    }, data.toString('base64')),
    unplug: () => { server.close(); server.closeAllConnections(); },
    close: async () => { await browser.close(); server.close(); }
  };
}

module.exports = { openRetake, voiceFile };
