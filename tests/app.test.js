'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { openRetake, voiceFile } = require('./browser.js');

const SHORT = '0:00 to 0:03, One\nThis is the first part.\n\n0:03 to 0:06, Two\nThis is the second part.';
const settings = { countdown: 1 };
const memory = (text, more = {}) => ({ settings: { ...settings, ...more }, library: [{ id: 1, name: 'Test', text }], current: 1 });
const near = (value, wanted, by, what) => assert.ok(Math.abs(value - wanted) <= by, `${what}: ${value} is not within ${by} of ${wanted}`);

// Runs one test in its own browser, and fails it if the page logged an error on the way.
const inBrowser = (name, options, body) => test(name, { timeout: 90000 }, async () => {
  const retake = await openRetake(options);
  try {
    await body(retake);
    assert.deepEqual(retake.errors, []);
  } finally { await retake.close(); }
});

inBrowser('opens on the tour, and never contacts another site', { memory: { settings } }, async ({ page, text, requests, address, errors, cameraOn, record, review }) => {
  assert.match(await text('#info'), /^Quick tour: \d+ words/);
  await cameraOn();
  await record();
  await page.waitForTimeout(1200);
  await page.keyboard.press('Enter');
  await review();
  const outside = requests.filter(url => !url.startsWith(address) && !/^(blob|data):/.test(url));
  assert.deepEqual(outside, []);
  assert.deepEqual(errors, []);
  const blocked = await page.evaluate(() => fetch('https://example.com/').then(() => 'sent', () => 'blocked'));
  assert.equal(blocked, 'blocked');
  errors.length = 0;                                                        // the browser reports the block, as it should
});

inBrowser('works when index.html is opened straight from a folder', { fromFile: true }, async ({ page, text, cameraOn, record, review }) => {
  assert.match(await text('#info'), /^Quick tour/);
  await cameraOn();
  await record();
  await page.waitForTimeout(800);
  await page.keyboard.press('Enter');
  await review();
  assert.match(await text('#takeName'), /Whole script, take 1/);
});

test('the offline copy has every file that Retake uses', () => {
  const root = path.join(__dirname, '..');
  const kept = new Function('self', fs.readFileSync(path.join(root, 'sw.js'), 'utf8') + '; return FILES;')({ addEventListener() {} });
  const used = ['css', 'js', 'icons', 'vendor'].flatMap(folder => fs.readdirSync(path.join(root, folder), { recursive: true }).map(file => `${folder}/${file}`.replaceAll('\\', '/')))
    .filter(file => path.extname(file));
  assert.deepEqual([...kept].sort(), ['./', 'icon.svg', 'manifest.webmanifest', ...used].sort());
});

test('opens, records and joins with no internet, after one visit', { timeout: 90000 }, async () => {
  const retake = await openRetake({ memory: memory(SHORT, { mode: 'one' }) });
  try {
    const { page, unplug, cameraOn, record, review } = retake;
    await page.evaluate(() => navigator.serviceWorker.ready);
    unplug();
    await page.reload();
    await page.waitForFunction(() => document.querySelector('#app').dataset.state === 'idle');
    assert.equal(await page.evaluate(() => fetch('js/app.js?new').then(() => 'answered', () => 'no answer')), 'no answer');   // the page may not fetch, online or off
    await cameraOn();
    await record();
    await review();
    await page.click('#actions button:has-text("Next: Two")');
    await record();
    await review();
    await page.click('#actions button:has-text("Join the 2 sections")');
    await page.waitForFunction(() => /^Joined video 1$/.test(document.querySelector('#takeName').textContent));
    assert.equal(await page.evaluate(() => document.fonts.check('16px "Atkinson Hyperlegible Next"')), true);
  } finally { await retake.close(); }
});

inBrowser('a template becomes a script with a time check, and survives a reload', {}, async ({ page, text }) => {
  await page.click('#openScripts');
  assert.equal(await page.locator('#cards button').count(), 8);
  await page.click('#cards button:has-text("Tell me about yourself")');
  assert.match(await text('#coach'), /1:00 long.*10 blanks left/);
  await page.fill('#text', `0:00 to 0:10, Too much\n${'This sentence goes on and on without a break. '.repeat(8)}`);
  assert.match(await text('#coach'), /About \d+ words too many/);
  await page.click('#coach button:has-text("Set the times")');
  assert.doesNotMatch(await text('#coach'), /too many/);
  await page.fill('#scriptName', 'My answer');
  await page.click('#writerDone');
  await page.waitForFunction(() => /^My answer: 72 words/.test(document.querySelector('#info').textContent));
  await page.reload();
  await page.waitForFunction(() => /^My answer: 72 words/.test(document.querySelector('#info').textContent));
});

inBrowser('a script is shown as text, never run as code', { memory: memory('0:00 to 0:05, <img src=x onerror=alert(1)>\n<b>Bold</b> & <script>alert(2)</script> stay as they are.') }, async ({ page, text }) => {
  assert.equal(await page.locator('#roll img, #roll b, #segments img').count(), 0);
  assert.match(await text('#roll'), /<b>Bold<\/b> & <script>alert\(2\)<\/script> stay/);
});

for (const format of ['webm', 'mp4']) {
  inBrowser(`sections are recorded one by one, redone, and joined (${format})`, { memory: memory(SHORT, { mode: 'one' }), format }, async ({ page, text, state, cameraOn, record, review, save, inspect }) => {
    await cameraOn();
    await record();
    await review();                                                         // stops by itself at the end of the section
    assert.match(await text('#takeName'), /^One, take 1$/);
    await page.click('#actions button:has-text("Next: Two")');
    await record();
    await page.waitForTimeout(1500);
    await page.keyboard.press('Space');
    await state('pause');
    await page.waitForTimeout(700);                                         // must not end up in the video
    await page.keyboard.press('Space');
    await state('roll');
    await review();
    await page.click('#actions button:has-text("Redo Two")');
    await record();
    await review();
    assert.match(await text('#takeName'), /^Two, take 2$/);
    await page.click('#actions button:has-text("Join the 2 sections")');
    await page.waitForFunction(() => /^Joined video 1$/.test(document.querySelector('#takeName').textContent));
    await page.fill('#fileName', 'my: answer');
    const { name, data } = await save('#actions .red');
    assert.equal(name, `my- answer.${format}`);
    const video = await inspect(data);
    near(video.length, 5.4, 0.4, 'length of the joined video');
    near(video.sound, video.picture, 0.15, 'sound and picture end together');
    assert.deepEqual([video.width, video.height, video.codec], [1280, 720, format === 'mp4' ? 'avc' : 'vp9']);
    near(await page.evaluate(() => document.querySelector('#player').duration), video.length, 0.1, 'length that the browser reads');
  });
}

inBrowser('the silent end is cut from what is saved, and the take keeps its full length', { memory: memory('0:00 to 0:20, One\nOne two three four five six seven eight.'), voice: voiceFile([[2.6, 5.2]], 40) }, async ({ page, text, cameraOn, record, review, save, inspect }) => {
  await cameraOn();
  await record();
  await page.waitForTimeout(6500);
  await page.keyboard.press('Enter');
  await review();
  const full = await page.evaluate(() => document.querySelector('#player').duration);
  await page.click('#cutSilence');
  const shown = Number((await text('#endsAt')).split(':')[1]);
  assert.ok(shown < full - 0.8, `cut from ${full} to ${shown}`);
  const { data } = await save('#actions .red');
  near((await inspect(data)).length, shown, 0.12, 'length of the saved video');
  const captions = await save('#saveCaptions');
  assert.equal(captions.name, 'my-video.srt');
  assert.match(captions.data.toString(), /^1\n00:00:0\d,\d{3} --> 00:00:0\d,\d{3}\nOne two three four/);
  while (await page.isEnabled('#endLater')) await page.click('#endLater');
  near((await inspect((await save('#actions .red')).data)).length, full, 0.1, 'length after undoing the cut');
});

inBrowser('a sentence that is read twice appears twice in the captions', { memory: memory('0:00 to 0:06, One\nFirst sentence is here. Second sentence is here.') }, async ({ page, cameraOn, record, review, save }) => {
  await cameraOn();
  await record();
  await page.waitForFunction(() => document.querySelectorAll('#roll .said').length >= 4);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await review();
  const text = (await save('#saveCaptions')).data.toString();
  assert.equal(text.match(/First/g).length, 2, text);
  assert.equal(text.match(/Second/g).length, 1, text);
});

inBrowser('tall video is tall, and joins with a wide one', { memory: memory(SHORT, { mode: 'one', shape: 'tall' }), format: 'mp4' }, async ({ page, text, cameraOn, record, review, save, inspect }) => {
  await cameraOn();
  await record();
  await review();
  const tall = await inspect((await save('#actions button:has-text("Save this clip")')).data);
  near(tall.width / tall.height, 9 / 16, 0.01, 'shape');
  assert.equal(tall.width % 2 + tall.height % 2, 0);
  await page.click('#back');
  await page.click('#openSettings');
  await page.selectOption('#shape', 'wide');
  await page.click('#settingsDone');
  await page.waitForFunction(() => document.querySelector('#camera').className === '');
  await page.click('#segments button >> nth=1');
  await record();
  await review();
  await page.click('#actions button:has-text("Join the 2 sections")');
  await page.waitForFunction(() => /^Joined video 1$/.test(document.querySelector('#takeName').textContent), null, { timeout: 40000 });
  const joined = await inspect((await save('#actions .red')).data);
  assert.deepEqual([joined.width, joined.height], [tall.width, tall.height]);
  near(joined.length, 5.4, 0.5, 'length of the joined video');
});

inBrowser('takes survive a reload, and a deleted one can be brought back', { memory: memory(SHORT) }, async ({ page, text, cameraOn, record, review }) => {
  await cameraOn();
  await record();
  await page.waitForTimeout(700);
  await page.keyboard.press('Enter');
  await review();
  await page.waitForFunction(() => /stay in this browser/.test(document.querySelector('#takes').textContent));
  await page.reload();
  await page.waitForSelector('#openTakes:not([hidden])');
  await page.click('#openTakes');
  await page.click('#takes button:has-text("Delete")');
  assert.equal(await text('#takeName'), 'No takes');
  await page.click('#takes button:has-text("Undo")');
  assert.equal(await text('#takeName'), 'Whole script, take 1');
});

inBrowser('the script floats in its own window, keeps moving, and comes back', { memory: memory(SHORT) }, async ({ page, context, text }) => {
  const [small] = await Promise.all([context.waitForEvent('page'), page.click('#float')]);
  await small.waitForSelector('#miniGo:visible');
  assert.equal(await page.isVisible('#away'), true);
  await small.click('#miniGo');
  await small.waitForFunction(() => document.querySelector('#stage').dataset.state === 'roll');
  await small.waitForTimeout(1500);
  assert.ok(await small.locator('#roll .said').count() > 1, 'words turn grey as they pass');
  assert.equal(await small.evaluate(() => getComputedStyle(document.querySelector('#roll')).fontWeight), '700');
  await page.click('#bringBack');
  await page.waitForSelector('#app > #stage');
  assert.equal(await text('#hold'), 'Resume');
});

inBrowser('the script waits while nobody speaks, and goes on with the voice', { memory: memory('0:00 to 0:10, One\nFirst sentence here. Second sentence here.', { wait: true }), voice: voiceFile(Array.from({ length: 60 }, (_, i) => [7 + i / 2, 7.35 + i / 2]), 40) }, async ({ page, cameraOn, record }) => {
  await cameraOn();
  await record();
  await page.waitForTimeout(2500);
  assert.equal(await page.locator('#roll .said').count(), 0, 'nothing has been said yet');
  assert.equal(await page.locator('#stage.waiting').count(), 1);
  await page.waitForFunction(() => document.querySelectorAll('#roll .said').length > 1, null, { timeout: 15000 });
});

inBrowser('the keyboard and the mouse move through the script', { memory: memory('0:00 to 0:20, One\nFirst sentence. Second sentence. Third sentence.') }, async ({ page, text, state }) => {
  const said = () => page.locator('#roll .said').count();
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => document.querySelectorAll('#roll .said').length === 2);
  await page.keyboard.press('PageDown');
  await page.waitForFunction(() => document.querySelectorAll('#roll .said').length === 4);
  await page.click('#roll p >> nth=1');
  await page.waitForFunction(() => document.querySelectorAll('#roll .said').length === 2);
  await page.keyboard.press('ArrowUp');
  assert.equal(await text('#speed'), '105%');
  await page.click('#rehearse');
  await state('roll');
  await page.click('#stage', { position: { x: 300, y: 300 } });
  await state('pause');
  await page.click('#startOver');
  await state('roll');
  await page.keyboard.press('Enter');
  await state('idle');
  assert.match(await text('#info'), /That run took 0:0\d/);
  assert.equal(await said(), 0);
});
