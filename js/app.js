/*
 * Everything on the screen: the rolling script, the camera, the takes and the dialogs.
 * The thinking parts live in script.js, scroll.js, captions.js and video.js.
 */
(() => {
  'use strict';

  const {
    TOUR, TEMPLATES, parseScript, fitOf, retime, clock, anchorLines, positionAt, timeAt,
    speechRuns, alignWords, toCues, toSrt, joinCues, loadLibrary, makeVideo, saved, takeStore
  } = globalThis.Retake;

  // Every element with an id, looked up once: the script can move to another window, where a search would miss it.
  const el = Object.fromEntries([...document.querySelectorAll('[id]')].map(node => [node.id, node]));
  const clamp = (low, value, high) => Math.min(high, Math.max(low, value));
  const on = (node, type, action, options) => node.addEventListener(type, action, options);

  function make(tag, properties = {}, ...children) {
    const node = document.createElement(tag);
    if (tag === 'button') node.type = 'button';
    for (const [key, value] of Object.entries(properties)) {
      if (key.includes('-')) node.setAttribute(key, value);
      else node[key] = value;
    }
    node.append(...children);
    return node;
  }

  /* ---------- State ---------- */

  const onPhone = matchMedia('(orientation: portrait) and (pointer: coarse)').matches;
  const settings = {
    speed: 1, size: 0, width: 14.5, countdown: 3, mode: 'all',
    quality: 720, shape: onPhone ? 'tall' : 'wide', camera: '', microphone: '',
    autoStop: true, wait: false, tight: true, hidePicture: false, mirror: false,
    fileName: 'my-video', chosen: {}
  };
  let library = [];                         // scripts: { id, name, text }
  let doc;                                  // the script in use
  let plan;                                 // doc.text, parsed
  let section = 0;                          // the section in use when recording one at a time
  let words = [], lines = [];               // what is being read now, and how it falls into lines
  let state = 'idle';                       // idle, count, roll, pause or busy
  let recording = false;
  let run = 0;                              // goes up with every start and stop, so that late timers know they are late
  let time = 0, from = 0, to = 0;           // position in the script, in seconds, and the part being read
  let size = 44, mark = 104, shown = 0;     // text size, the height of the reading line, and the position on screen
  let floating = null;                      // the small window on top, when the script is in it

  const remember = () => saved.save({ settings, library, current: doc.id });
  const allAtOnce = () => settings.mode === 'all';

  /* ---------- Showing the script ---------- */

  function render() {
    plan = parseScript(doc.text);
    section = clamp(0, section, Math.max(0, plan.sections.length - 1));
    const boxes = plan.sections.map(s => {
      const box = make('section', { dir: 'auto' }, make('h2', {}, s.name));
      let sentence;
      for (const w of s.words) {
        if (w.first) box.append(sentence = make('p'));
        w.el = make('span', { className: w.blank ? 'blank' : '', word: w }, w.text);
        sentence.append(w.el, w.space ? ' ' : '');
      }
      return box;
    });
    const end = plan.sections.length ? 'End of script' : 'This script is empty. Press Edit script to write it.';
    el.roll.replaceChildren(...boxes, make('p', { className: 'end' }, end));

    el.bar.style.backgroundSize = `calc(100% / ${Math.max(1, plan.duration / 5)}) 8px`;
    el.segments.replaceChildren(...plan.sections.map((s, i) => {
      const button = make('button', { index: i }, make('b', {}, s.name), make('span'));
      button.style.flexGrow = s.duration;
      return button;
    }));
    scope();
  }

  // Picks what is being read: the whole script, or one section of it.
  function scope() {
    const one = plan.sections[section];
    [...el.roll.children].forEach((node, i) => node.classList.toggle('now', i === section));
    words = allAtOnce() || !one ? plan.words : one.words;
    from = allAtOnce() || !one ? 0 : one.start;
    to = allAtOnce() || !one ? plan.duration : one.end;
    if (time < from || time >= to) time = from;
    relayout();
  }

  function relayout() {
    if (!plan) return;
    const wide = el.stage.clientWidth;
    const natural = Math.round(clamp(28, wide * 0.031, 52));
    size = settings.size || natural;
    if (floating) size = Math.min(size, Math.round(clamp(22, wide * 0.045, 60)));
    mark = Math.round(size * 2.05 + 14);
    el.stage.style.setProperty('--size', size + 'px');
    el.stage.style.setProperty('--width', settings.width);
    el.stage.style.setProperty('--mark', mark + 'px');
    lines = [];
    for (const w of words) {
      const y = w.el.offsetTop + w.el.offsetHeight / 2, line = lines.at(-1);
      if (line && Math.abs(line.y - y) < 4) line.end = w.end;
      else lines.push({ y, start: w.start, end: w.end });
    }
    anchorLines(lines);
    shown = positionAt(lines, time);
    refresh();
    wake();
  }

  function seek(target) {
    time = clamp(from, target, to);
    endsAt = 0;
    greyOut(false);
    wake();
  }

  function jumpSentence(step) {
    const starts = words.filter(w => w.first).map(w => w.start - 0.15);
    if (!starts.length) return;
    const now = Math.max(0, starts.findLastIndex(s => s <= time + 0.02));
    const next = step > 0 ? Math.min(starts.length - 1, now + 1) : time - starts[now] < 1 ? Math.max(0, now - 1) : now;
    seek(next ? starts[next] : from);
  }

  // Greys out what has been said. While the script rolls, the order in which words pass is kept for the captions.
  function greyOut(keep) {
    for (const w of words) {
      const said = w.end <= time;
      if (said === Boolean(w.said)) continue;
      w.said = said;
      w.el.classList.toggle('said', said);
      if (said && keep) passed.push(w);
    }
  }

  /* ---------- One loop moves the words, the clock and the sound level ---------- */

  let ticking = false, last = 0, endsAt = 0;
  let spentBefore = 0, rollingSince = 0;
  const spent = () => spentBefore + (state === 'roll' ? (performance.now() - rollingSince) / 1000 : 0);
  const view = () => floating || window;    // the visible window keeps its timers running at full speed
  const pauseFor = ms => new Promise(resolve => view().setTimeout(resolve, ms));

  function wake() {
    if (ticking) return;
    ticking = true;
    last = performance.now();
    view().requestAnimationFrame(frame);
  }

  function frame() {
    const now = performance.now(), passedTime = Math.min(0.25, (now - last) / 1000);
    last = now;
    listen(now);
    if (state === 'roll') {
      move(passedTime, now);
      if (time >= to - 0.3) endSoon(now);
    }
    const target = positionAt(lines, time);
    shown += (target - shown) * (1 - Math.exp(-passedTime / 0.15));
    if (Math.abs(target - shown) < 0.2) shown = target;
    el.roll.style.transform = `translateY(${(mark - shown).toFixed(2)}px)`;
    greyOut(state === 'roll');
    showTime();
    ticking = state === 'roll' || shown !== target || Boolean(meter);
    if (ticking) view().requestAnimationFrame(frame);
  }

  function move(seconds, now) {
    let next = time + seconds * settings.speed, waiting = false;
    if (settings.wait && meter && now - voice.heardAt > 600) {
      // Silence: finish the pause that is written into the script, then hold until the speaker goes on.
      const word = words.find(w => w.end > time);
      if (word) {
        const limit = Math.max(time, word.first ? word.start - 0.02 : time);
        waiting = next > limit;
        next = Math.min(next, limit);
      }
    }
    el.stage.classList.toggle('waiting', waiting);
    time = Math.min(to, next);
  }

  // At the end of the script, leaves up to two seconds for a slower speaker, but stays inside the planned length.
  function endSoon(now) {
    const grace = recording ? clamp(0, to - from - 0.3 - spent(), 2) : 0.3;
    endsAt ||= now + grace * 1000;
    if (now >= endsAt && (settings.autoStop || !recording)) finish();
  }

  function showTime() {
    const inRun = state === 'roll' || state === 'pause' || state === 'busy';
    const text = clock(inRun ? spent() : (time - from) / settings.speed);
    if (el.now.textContent !== text) el.now.textContent = text;
    el.played.style.width = plan.duration ? `${(100 * time / plan.duration).toFixed(2)}%` : '0';
    const current = allAtOnce() ? Math.max(0, plan.sections.findLastIndex(s => time >= s.start - 0.01)) : section;
    [...el.segments.children].forEach((button, i) => {
      if (button.getAttribute('aria-current') !== String(i === current)) button.setAttribute('aria-current', i === current);
    });
  }

  /* ---------- Microphone level ---------- */

  const LEVEL_STEP = 0.05;
  let meter = null, voice = { top: 0.05, heardAt: 0, known: false };
  let levels = [], passed = [];

  function listen(now) {
    if (!meter) return;
    meter.node.getFloatTimeDomainData(meter.samples);
    let level = 0;
    for (const v of meter.samples) level = Math.max(level, Math.abs(v));
    voice.top = Math.max(voice.top * 0.9998, level);
    if (level > Math.max(0.02, voice.top * 0.15)) voice.heardAt = now;
    if (state === 'roll') {
      const i = Math.floor(spent() / LEVEL_STEP);
      levels[i] = Math.max(levels[i] || 0, level);
    }
    el.levelBar.style.transform = `scaleX(${Math.min(1, level * 1.6).toFixed(3)})`;
    if (!voice.known && level > 0.06) {
      voice.known = true;
      el.mic.textContent = 'Mic is working';
    }
  }

  // What the microphone heard in the last run: when the speaker started and stopped, and how fast they spoke.
  function hear(said) {
    const list = Array.from(levels, (level, i) => level ?? levels[i - 1] ?? 0);
    const runs = speechRuns(list, LEVEL_STEP);
    if (!runs.length) return { list, voice: null, pace: 0 };
    const heard = { start: runs[0].start, end: runs.at(-1).end };
    return { list, voice: heard, pace: Math.round(said.length / Math.max(1, heard.end - heard.start) * 60) };
  }

  // The words that were read. Someone who is ahead of the script when they finish has read the last few as well.
  function wordsRead() {
    const rest = words.filter(w => !w.said);
    return to - time < 0.25 * (to - from) ? [...passed, ...rest] : [...passed];
  }

  /* ---------- Labels ---------- */

  let notice = '';
  const note = text => { notice = text; refresh(); };

  function summary() {
    const part = allAtOnce() ? doc.name : plan.sections[section]?.name || doc.name;
    const blanks = plan.blanks ? `, ${plan.blanks} ${plan.blanks === 1 ? 'blank' : 'blanks'} to fill in` : '';
    return `${part}: ${words.length} words, ends at ${clock((to - from) / settings.speed)}${blanks}`;
  }

  function refresh() {
    el.record.textContent = stream ? 'Record' : 'Turn on camera';
    el.hold.textContent = state === 'pause' ? 'Resume' : 'Pause';
    el.finish.textContent = recording ? 'Finish' : 'Stop';
    el.miniGo.textContent = { idle: 'Start', count: 'Cancel', roll: 'Pause', pause: 'Resume', busy: 'Wait' }[state];
    el.outOf.textContent = 'of ' + clock((to - from) / settings.speed);
    el.speed.textContent = el.miniSpeed.textContent = Math.round(settings.speed * 100) + '%';
    el.size.textContent = size;
    el.info.textContent = notice || summary();
    el.openScripts.textContent = onlyTour() ? 'Write your script' : 'Edit script';
    const mine = myTakes();
    el.openTakes.hidden = !mine.length;
    el.openTakes.textContent = `Takes (${mine.length})`;
    [...el.segments.children].forEach((button, i) => {
      const count = mine.filter(t => t.kind === 'one' && t.name === plan.sections[i].name).length;
      button.lastChild.textContent = allAtOnce() ? clock(plan.sections[i].start / settings.speed)
        : count ? `${count} ${count === 1 ? 'take' : 'takes'}` : 'No take yet';
    });
  }

  function setState(next) {
    state = next;
    for (const node of [el.app, el.stage]) {
      node.dataset.state = state;
      node.dataset.mode = settings.mode;
      node.classList.toggle('recording', recording);
      node.classList.toggle('lit', Boolean(stream));
      node.classList.toggle('shy', settings.hidePicture);
    }
    el.stage.classList.remove('waiting');
    document.querySelectorAll('[data-in]').forEach(node => { node.hidden = !node.dataset.in.split(' ').includes(state); });
    el.count.hidden = state !== 'count';
    el.eyes.hidden = !stream;
    refresh();
    wake();
  }

  /* ---------- Camera ---------- */

  let stream = null, asking = false;

  // Cameras are wide. For tall and square video the browser crops the picture, but only if the shape is an exact demand:
  // asked politely for 720 x 1280, Chrome gives 720 x 720. Phones held upright are tall already, and may refuse.
  function pictureRequest(exact) {
    const ratio = { wide: 16 / 9, tall: 9 / 16, square: 1 }[settings.shape];
    if (exact) {
      const height = ratio < 1 ? 1080 : settings.quality;
      return { aspectRatio: { exact: ratio }, height: { ideal: height, max: height }, frameRate: { ideal: 30 } };
    }
    const short = settings.quality, long = Math.round(short * 16 / 9);
    return { width: { ideal: ratio > 1 ? long : short }, height: { ideal: ratio < 1 ? long : short }, frameRate: { ideal: 30 } };
  }

  async function openCamera() {
    const chosen = id => id ? { deviceId: { exact: id } } : {};
    const sound = { noiseSuppression: true, autoGainControl: true, echoCancellation: false };
    const tries = [
      ...(onPhone ? [] : [{ exact: true, camera: settings.camera, microphone: settings.microphone }]),
      { exact: false, camera: settings.camera, microphone: settings.microphone },
      { exact: false, camera: '', microphone: '' }            // the chosen camera or microphone may be unplugged
    ];
    for (const [i, { exact, camera, microphone }] of tries.entries()) {
      try {
        const opened = await navigator.mediaDevices.getUserMedia({
          video: { ...pictureRequest(exact), ...chosen(camera) }, audio: { ...sound, ...chosen(microphone) }
        });
        await evenSize(opened.getVideoTracks()[0]);
        return opened;
      } catch (error) {
        if (i === tries.length - 1 || !['OverconstrainedError', 'NotFoundError'].includes(error.name)) throw error;
      }
    }
  }

  // Video encoders need even numbers, and a cropped picture can be 405 pixels wide.
  async function evenSize(track) {
    const { width, height } = track.getSettings();
    if (!width || width % 2 + height % 2 === 0) return;
    await track.applyConstraints({ width: { exact: width - width % 2 }, height: { exact: height - height % 2 }, frameRate: { ideal: 30 } }).catch(() => {});
  }

  async function cameraOn() {
    if (asking) return;
    asking = true;
    el.record.disabled = true;
    loadLibrary().catch(() => {});
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: 'Unsupported' });
      cameraOff();
      stream = await openCamera();
      el.live.srcObject = stream;
      el.live.hidden = el.level.hidden = el.caption.hidden = false;
      const { width, height } = stream.getVideoTracks()[0].getSettings();
      if (width && height) el.picture.style.aspectRatio = `${width} / ${height}`;
      el.camera.className = width < height ? 'tall' : width === height ? 'square' : '';
      for (const track of stream.getTracks()) track.onended = cameraLost;
      startMeter();
      await listDevices();
      note('Line your eyes up with the dashed line, then press Record.');
    } catch (error) {
      note({
        NotFoundError: 'No camera or microphone was found. Connect one, then try again.',
        NotReadableError: 'Another app is using the camera. Close it, then try again.',
        Unsupported: 'This browser cannot use the camera on this page. Try Chrome, Edge or Brave.'
      }[error.name] || 'The camera is blocked. Allow the camera and microphone for this page in your browser, then try again.');
    }
    asking = false;
    el.record.disabled = false;
    setState(state);
  }

  function cameraOff() {
    stream?.getTracks().forEach(track => { track.onended = null; track.stop(); });
    meter?.context.close().catch(() => {});
    stream = meter = null;
    el.live.srcObject = null;
    el.live.hidden = el.level.hidden = el.caption.hidden = el.eyes.hidden = true;
    for (const node of [el.app, el.stage]) node.classList.remove('lit');
    refresh();
  }

  function cameraLost() {
    if (recording && (state === 'roll' || state === 'pause')) finish();
    cameraOff();
    note('The camera or microphone was disconnected. Press Turn on camera to try again.');
  }

  function startMeter() {
    voice = { top: 0.05, heardAt: performance.now(), known: false };
    el.mic.textContent = 'Say something to check the mic';
    try {
      const context = new AudioContext(), node = context.createAnalyser();
      context.resume();
      node.fftSize = 1024;
      context.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(node);
      meter = { context, node, samples: new Float32Array(node.fftSize) };
    } catch { meter = null; }
  }

  async function listDevices() {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const fill = (select, kind, label, track) => {
      const current = track?.getSettings().deviceId;
      select.replaceChildren(...devices.filter(d => d.kind === kind)
        .map((d, i) => new Option(d.label || `${label} ${i + 1}`, d.deviceId, false, d.deviceId === current)));
    };
    fill(el.cameras, 'videoinput', 'Camera', stream.getVideoTracks()[0]);
    fill(el.microphones, 'audioinput', 'Microphone', stream.getAudioTracks()[0]);
  }

  /* ---------- Rolling and recording ---------- */

  // MP4 first, because every upload form and player takes it. Browsers that cannot record it make WebM.
  const FORMATS = [
    'video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.4D0028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'
  ];
  const bitrate = () => settings.quality === 1080 ? 5e6 : 2.5e6;
  let recorder = null, chunks = [], screenLock = null;

  async function start(record) {
    if (state !== 'idle' || asking || !words.length) return;
    const id = ++run;
    recording = record;
    notice = '';
    if (record || time >= to - 0.5) seek(from);
    spentBefore = 0;
    levels = [];
    setState('count');
    el.stage.focus({ preventScroll: true });
    for (let n = settings.countdown; n > 0; n--) {
      el.count.textContent = n;
      await pauseFor(1000);
      if (run !== id) return;
    }
    if (record) {
      try {
        await startRecorder();
      } catch {
        recording = false;
        setState('idle');
        return note('This browser could not start recording. Try Chrome, Edge or Brave.');
      }
      if (run !== id) return;
    }
    passed = [];
    rollingSince = performance.now();
    endsAt = 0;
    setState('roll');
    navigator.wakeLock?.request('screen').then(lock => { screenLock = lock; }, () => {});
  }

  async function startRecorder() {
    const mine = chunks = [];
    recorder = new MediaRecorder(stream, {
      mimeType: FORMATS.find(type => MediaRecorder.isTypeSupported(type)),
      videoBitsPerSecond: bitrate(), audioBitsPerSecond: 128000
    });
    recorder.ondataavailable = event => { if (event.data.size) mine.push(event.data); };
    const started = new Promise(resolve => { recorder.onstart = resolve; });
    recorder.start(1000);
    await Promise.race([started, pauseFor(800)]);
  }

  function hold() {
    if (state === 'roll') {
      spentBefore = spent();
      if (recording) recorder.pause();
      setState('pause');
    } else if (state === 'pause') {
      if (recording) recorder.resume();
      rollingSince = performance.now();
      endsAt = 0;
      setState('roll');
      el.stage.focus({ preventScroll: true });
    }
  }

  function cancel() {
    run++;
    if (recording && recorder && recorder.state !== 'inactive') {
      recorder.ondataavailable = null;
      recorder.stop();
    }
    recording = false;
    setState('idle');
    seek(from);
  }

  async function finish() {
    if (state !== 'roll' && state !== 'pause') return;
    spentBefore = spent();
    run++;
    screenLock?.release().catch(() => {});
    screenLock = null;
    const said = wordsRead(), { list, voice: heard, pace } = hear(said);
    if (!recording) {
      setState('idle');
      seek(from);
      return note(`That run took ${clock(spentBefore)}${pace ? `, at about ${pace} words a minute` : ''}.`);
    }
    setState('busy');
    const done = recorder, parts = chunks, one = !allAtOnce();
    if (done.state !== 'inactive') {
      const stopped = new Promise(resolve => { done.onstop = resolve; });
      done.stop();
      await stopped;
    } else await pauseFor(50);

    let blob = new Blob(parts, { type: done.mimeType.split(';')[0] }), duration = spentBefore;
    try {
      ({ blob, duration } = await makeVideo([{ blob }]));   // gives the file its length, so that upload forms can read it
    } catch { /* what the browser recorded still plays */ }
    recording = false;
    setState('idle');
    seek(from);
    if (!blob.size) return note('Nothing was recorded. Try again.');
    const timed = alignWords(said, list, LEVEL_STEP);
    addTake({
      kind: one ? 'one' : 'all', name: one ? plan.sections[section].name : 'Whole script',
      blob, duration, voice: heard, words: said.length, cues: timed ? toCues(timed) : []
    });
  }

  /* ---------- Takes ---------- */

  let takes = [], current = null, deleted = null, address = '', kept = true;
  const myTakes = () => takes.filter(t => t.script === doc.id);
  const lengthOf = take => take.end || take.duration;
  const megabytes = take => {
    const mb = take.blob.size / 1e6 * lengthOf(take) / take.duration;
    return `${mb < 10 ? Math.max(0.1, mb).toFixed(1) : Math.round(mb)} MB`;
  };
  const titleOf = take => take.kind === 'join' ? `Joined video ${take.number}` : `${take.name}, take ${take.number}`;
  const keyOf = name => `${doc.id}/${name}`;

  // The take of a section that goes into the joined video: the one picked, or else the newest.
  function chosenTake(name) {
    const list = myTakes().filter(t => t.kind === 'one' && t.name === name);
    return list.find(t => t.id === settings.chosen[keyOf(name)]) || list.at(-1);
  }
  const nextSection = () => plan.sections.find(s => !chosenTake(s.name));

  function keep(take) {
    takeStore.put(take).then(() => { kept = true; }, () => { kept = false; }).then(() => { if (!el.review.hidden) showList(); });
  }

  function addTake(take) {
    const same = myTakes().filter(t => t.kind === take.kind && t.name === take.name);
    Object.assign(take, { id: Date.now(), script: doc.id, number: 1 + Math.max(0, ...same.map(t => t.number)) });
    takes.push(take);
    if (take.kind === 'one') settings.chosen[keyOf(take.name)] = take.id;
    remember();
    navigator.storage?.persist?.().catch(() => {});
    keep(take);
    refresh();
    showTake(take);
  }

  function showTake(take) {
    current = take;
    el.review.hidden = false;
    el.app.inert = true;
    if (address) URL.revokeObjectURL(address);
    el.player.src = address = URL.createObjectURL(take.blob);
    setCaptions(take.cues);
    el.takeName.textContent = titleOf(take);
    el.message.textContent = adviceOn(take);
    el.fileName.value = settings.fileName + (take.kind === 'one' ? '-' + take.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') : '');
    el.extension.textContent = take.blob.type.includes('webm') ? '.webm' : '.mp4';
    el.saveCaptions.disabled = !take.cues?.length;
    el.columns.hidden = false;
    showEnd();
    showActions();
    showList();
    el.takeName.focus({ preventScroll: true });
  }

  function adviceOn(take) {
    const over = Math.round(lengthOf(take) - plan.duration);
    if (!take.voice) return 'No voice was picked up in this take. Check the microphone in Settings, then record again.';
    if (take.kind !== 'one' && over > 0) return `This runs ${over} ${over === 1 ? 'second' : 'seconds'} over ${clock(plan.duration)}.`;
    if (take.blob.type.includes('webm')) return 'This browser records WebM. If a site only takes MP4, record in Chrome, Edge or Brave on Windows or Mac.';
    return '';
  }

  function showEnd() {
    const pace = current.voice ? Math.round(current.words / Math.max(1, current.voice.end - current.voice.start) * 60) : 0;
    el.facts.textContent = `${clock(lengthOf(current))}, ${megabytes(current)}${pace ? `, about ${pace} words a minute` : ''}`;
    const seconds = lengthOf(current);
    el.endsAt.textContent = `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, '0')}`;
    el.endLater.disabled = !current.end;
    el.cutSilence.disabled = !current.voice || lengthOf(current) - current.voice.end < 1;
  }

  // The recording itself is never changed. The cut is applied when the video is saved or joined.
  function setEnd(seconds) {
    const end = Math.round(Math.max(1, seconds) * 10) / 10;
    current.end = end >= current.duration - 0.05 ? undefined : end;
    el.player.pause();
    el.player.currentTime = Math.max(0, lengthOf(current) - 0.05);
    keep(current);
    showEnd();
    showList();
  }

  function setCaptions(cues) {
    const track = el.player.textTracks[0] || el.player.addTextTrack('captions', 'Captions', 'en');
    const mode = track.mode;
    track.mode = 'hidden';
    while (track.cues?.length) track.removeCue(track.cues[0]);
    for (const cue of cues || []) track.addCue(new VTTCue(cue.start, cue.end, cue.text));
    track.mode = mode;
  }

  function showActions() {
    const button = (text, action, main) => make('button', { className: main ? 'red' : '', onclick: action }, text);
    const save = main => button(current.kind === 'one' ? 'Save this clip' : 'Save video', event => saveTake(event.target), main);
    if (current.kind === 'one') {
      const next = nextSection();
      el.actions.replaceChildren(
        next ? button(`Next: ${next.name}`, () => recordSection(next.name), true)
          : button(`Join the ${plan.sections.length} sections`, event => joinSections(event.target), true),
        button(`Redo ${current.name}`, () => recordSection(current.name)), save(false));
    } else {
      el.actions.replaceChildren(save(true), ...(current.kind === 'all' ? [button('Record again', () => { leaveReview(); seek(from); })] : []));
    }
  }

  function showList() {
    const row = take => {
      const label = make('button', { onclick: () => showTake(take) }, make('b', {}, `${take.kind === 'join' ? 'Video' : 'Take'} ${take.number}`), `, ${clock(lengthOf(take))}, ${megabytes(take)}`);
      const item = make('li', { className: take === current ? 'on' : '' }, label);
      if (take.kind === 'one') {
        const used = chosenTake(take.name) === take;
        item.append(make('button', { 'aria-pressed': used, onclick: () => { settings.chosen[keyOf(take.name)] = take.id; remember(); showList(); } }, used ? 'Using this' : 'Use this'));
      }
      item.append(make('button', { 'aria-label': `Delete ${titleOf(take)}`, onclick: () => deleteTake(take) }, 'Delete'));
      return item;
    };
    const group = (title, list, none) => list.length ? [make('h3', {}, title), make('ul', {}, ...list.map(row))] : none ? [make('h3', {}, title), make('p', {}, none)] : [];
    const mine = myTakes(), ones = mine.filter(t => t.kind === 'one'), names = plan.sections.map(s => s.name);
    const parts = [];
    if (deleted) parts.push(make('p', { role: 'status' }, make('button', { onclick: undoDelete }, 'Undo'), `Deleted ${titleOf(deleted)}.`));
    parts.push(...group('Joined sections', mine.filter(t => t.kind === 'join')), ...group('Whole script', mine.filter(t => t.kind === 'all')));
    if (ones.length) {
      for (const name of new Set([...names, ...ones.map(t => t.name)])) parts.push(...group(name, ones.filter(t => t.name === name), 'No take yet'));
      const tight = make('input', { type: 'checkbox', checked: settings.tight, onchange: event => { settings.tight = event.target.checked; remember(); } });
      parts.push(make('label', { className: 'tick' }, tight, 'Cut the silence between sections when joining'));
      if (!nextSection() && current?.kind !== 'one') parts.push(make('p', {}, make('button', { onclick: event => joinSections(event.target) }, `Join the ${names.length} sections again`)));
    }
    parts.push(make('p', {}, kept ? 'Takes stay in this browser until you delete them.' : 'This browser cannot keep takes, so save the ones you want before you close the page.'));
    if (mine.length > 1) parts.push(make('p', {}, askTwice('Delete all takes', `Delete all ${mine.length} for good`, deleteAll)));
    el.takes.replaceChildren(...parts);
  }

  // A button that has to be pressed twice, for things that cannot be undone.
  function askTwice(first, second, action) {
    const button = make('button', {}, first);
    let sure = false;
    button.onclick = () => {
      if (sure) return action();
      sure = true;
      button.textContent = second;
      button.className = 'red';
      setTimeout(() => { sure = false; button.textContent = first; button.className = ''; }, 5000);
    };
    return button;
  }

  function deleteTake(take) {
    deleted = take;
    takes = takes.filter(t => t !== take);
    takeStore.remove(take.id).catch(() => {});
    refresh();
    if (take !== current) { showActions(); showList(); } else if (myTakes().length) showTake(myTakes().at(-1)); else nothingLeft();
  }
  function undoDelete() {
    const take = deleted;
    deleted = null;
    takes = [...takes, take].sort((a, b) => a.id - b.id);
    keep(take);
    refresh();
    showTake(take);
  }
  function deleteAll() {
    for (const take of myTakes()) takeStore.remove(take.id).catch(() => {});
    takes = takes.filter(t => t.script !== doc.id);
    deleted = null;
    refresh();
    leaveReview();
  }
  function nothingLeft() {
    current = null;
    el.player.removeAttribute('src');
    el.player.load();
    el.takeName.textContent = 'No takes';
    el.facts.textContent = el.message.textContent = '';
    el.actions.replaceChildren();
    showList();
  }

  function leaveReview() {
    el.player.pause();
    el.review.hidden = true;
    el.app.inert = false;
    deleted = null;
    refresh();
    el.stage.focus({ preventScroll: true });
  }

  function recordSection(name) {
    leaveReview();
    section = Math.max(0, plan.sections.findIndex(s => s.name === name));
    setMode('one');
  }

  function download(blob, name) {
    const link = make('a', { href: URL.createObjectURL(blob), download: name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }
  const safeName = () => el.fileName.value.trim().replace(/[\\/:*?"<>|]+/g, '-') || 'my-video';

  async function saveTake(button) {
    const take = current, name = safeName() + el.extension.textContent;
    button.disabled = true;
    try {
      const blob = take.end ? (await makeVideo([{ blob: take.blob, end: take.end }])).blob : take.blob;
      download(blob, name);
      el.message.textContent = `Saved ${name}. Look in your downloads.`;
    } catch {
      el.message.textContent = 'The end could not be cut in this browser. Set the end back to the full length, then save.';
    }
    button.disabled = false;
  }

  function saveCaptions() {
    const cues = joinCues([{ cues: current.cues, from: 0, length: lengthOf(current) }]);
    download(new Blob([toSrt(cues)], { type: 'application/x-subrip' }), safeName() + '.srt');
    el.message.textContent = `Saved ${safeName()}.srt. Captions are a separate file, so upload them next to the video. Check names and numbers first.`;
  }

  async function joinSections(button) {
    const list = plan.sections.map(s => chosenTake(s.name));
    const endOf = take => take.end || (settings.tight && take.voice && take.voice.end + 0.6 < take.duration ? take.voice.end + 0.6 : undefined);
    button.disabled = true;
    button.textContent = 'Joining…';
    try {
      const { blob, duration, starts } = await makeVideo(list.map(take => ({ blob: take.blob, end: endOf(take) })), { bitrate: bitrate() });
      const spoken = list.filter(t => t.voice);
      addTake({
        kind: 'join', name: 'Joined', blob, duration,
        cues: joinCues(list.map((take, i) => ({ cues: take.cues, from: starts[i], length: endOf(take) || take.duration }))),
        voice: spoken.length ? { start: spoken[0].voice.start, end: starts.at(-1) + (list.at(-1).voice?.end || list.at(-1).duration) } : null,
        words: list.reduce((total, t) => total + t.words, 0)
      });
    } catch {
      showActions();
      showList();
      el.message.textContent = 'The sections could not be joined in this browser. Save the clips one by one instead.';
    }
  }

  // Playback stops where the cut is, and starts again from the beginning.
  on(el.player, 'play', () => {
    if (current?.end && el.player.currentTime >= current.end - 0.1) el.player.currentTime = 0;
    const watch = () => {
      if (el.player.paused) return;
      if (current?.end && el.player.currentTime >= current.end) return el.player.pause();
      requestAnimationFrame(watch);
    };
    watch();
  });
  on(el.back, 'click', leaveReview);
  on(el.endEarlier, 'click', () => setEnd(lengthOf(current) - 0.5));
  on(el.endLater, 'click', () => setEnd(lengthOf(current) + 0.5));
  on(el.cutSilence, 'click', () => setEnd(current.voice.end + 0.7));
  on(el.saveCaptions, 'click', saveCaptions);
  on(el.fileName, 'input', () => { if (current?.kind !== 'one') { settings.fileName = safeName(); remember(); } });
  on(el.openTakes, 'click', () => showTake(myTakes().includes(current) ? current : myTakes().at(-1)));

  /* ---------- Scripts ---------- */

  const onlyTour = () => library.length === 1 && doc.text === TOUR;

  function newScript({ name, text, shape }) {
    let title = name, n = 2;
    while (library.some(d => d.name === title)) title = `${name} ${n++}`;
    if (onlyTour()) library = [];
    doc = { id: Date.now(), name: title, text };
    library.push(doc);
    if (shape && !stream) settings.shape = shape;
    openWriter();
  }

  function openPicker() {
    el.writer.hidden = true;
    el.picker.hidden = false;
    el.cards.replaceChildren(...TEMPLATES.map(template => {
      const { duration } = parseScript(template.text);
      return make('button', { onclick: () => newScript(template) }, make('b', {}, template.name), make('span', {}, `${duration ? clock(duration) + '. ' : ''}${template.about}`));
    }));
    el.scripts.scrollTop = 0;
  }

  function openWriter() {
    el.picker.hidden = true;
    el.writer.hidden = false;
    el.which.replaceChildren(...library.map(d => new Option(d.name, d.id, false, d === doc)));
    el.scriptName.value = doc.name;
    el.text.value = doc.text;
    time = 0;
    section = 0;
    checkTimes();
    remember();
    el.scripts.scrollTop = 0;
  }

  // The time check beside the text: does each section suit the time it has?
  function checkTimes() {
    const draft = parseScript(el.text.value);
    const verdict = s => {
      const { state: fit, words: n } = fitOf(s);
      if (s.untimed) return `No time set. About ${clock(s.duration)} at a natural pace`;
      return fit === 'over' ? `About ${n} ${n === 1 ? 'word' : 'words'} too many` : fit === 'room' ? `Room for about ${n} more words` : 'Fits';
    };
    const rows = draft.sections.map(s => {
      const fill = make('i');
      fill.style.width = Math.min(100, 100 * s.need / s.duration) + '%';
      return make('li', { className: fitOf(s).state === 'over' && !s.untimed ? 'over' : '' },
        make('b', {}, make('span', {}, s.name), make('span', {}, clock(s.duration))), make('span', { className: 'fill' }, fill), make('span', {}, verdict(s)));
    });
    const blanks = draft.blanks ? ` ${draft.blanks} ${draft.blanks === 1 ? 'blank' : 'blanks'} left to fill in.` : '';
    const summaryLine = draft.words.length ? `${draft.words.length} words.${blanks}` : 'Write something to see how long it takes to say.';
    const buttons = [];
    if (draft.sections.some(s => s.untimed || fitOf(s).state !== 'fits')) {
      buttons.push(make('button', { onclick: () => { el.text.value = retime(el.text.value); typed(); } }, 'Set the times from my words'));
    }
    const count = takes.filter(t => t.script === doc.id).length;
    buttons.push(askTwice('Delete this script', count ? `Delete it and its ${count} ${count === 1 ? 'take' : 'takes'}` : 'Delete it for good', deleteScript));
    el.coach.replaceChildren(make('h3', {}, `${clock(draft.duration)} long`), make('p', {}, summaryLine), make('ul', {}, ...rows), ...buttons);
  }

  function typed() {
    doc.text = el.text.value;
    checkTimes();
    if (!remember()) note('This browser cannot save scripts, so keep a copy of your text.');
  }

  function deleteScript() {
    for (const take of takes.filter(t => t.script === doc.id)) takeStore.remove(take.id).catch(() => {});
    takes = takes.filter(t => t.script !== doc.id);
    library = library.filter(d => d !== doc);
    if (!library.length) library = [{ id: 'tour', name: 'Quick tour', text: TOUR }];
    doc = library.at(-1);
    openWriter();
  }

  on(el.openScripts, 'click', () => { el.scripts.showModal(); if (onlyTour()) openPicker(); else openWriter(); });
  on(el.newScript, 'click', openPicker);
  on(el.pickerBack, 'click', () => { if (onlyTour()) el.scripts.close(); else openWriter(); });
  on(el.which, 'change', () => { doc = library.find(d => String(d.id) === el.which.value) || doc; openWriter(); });
  on(el.scriptName, 'input', () => { doc.name = el.scriptName.value.trim() || 'Untitled'; el.which.selectedOptions[0].textContent = doc.name; remember(); });
  on(el.text, 'input', typed);
  on(el.writerDone, 'click', () => el.scripts.close());
  on(el.scripts, 'close', () => { notice = ''; current = null; render(); el.stage.focus({ preventScroll: true }); });

  /* ---------- A small window that stays on top ---------- */

  async function floatOnTop() {
    if (floating) return floating.close();
    let small;
    try {
      small = await documentPictureInPicture.requestWindow({ width: 760, height: 320 });
    } catch {
      return note('The floating window could not open. Try again.');
    }
    for (const sheet of document.querySelectorAll('link[rel=stylesheet]')) {
      const link = small.document.createElement('link');
      link.rel = 'stylesheet';
      link.href = sheet.href;
      link.onload = relayout;
      small.document.head.append(link);
    }
    small.document.title = 'Retake';
    small.document.body.className = 'floating';
    small.document.body.append(el.stage);
    floating = small;
    el.away.hidden = false;
    on(small.document, 'keydown', onKey);
    on(small, 'resize', relayout);
    on(small, 'pagehide', () => {
      floating = null;
      el.away.hidden = true;
      el.app.prepend(el.stage);
      if (state === 'count') cancel(); else if (state === 'roll') hold();
      ticking = false;                      // the closed window will never answer the last request
      relayout();
    });
    setState(state);
    relayout();
  }

  /* ---------- Controls ---------- */

  function setMode(mode) {
    settings.mode = mode;
    time = allAtOnce() ? 0 : plan.sections[section]?.start || 0;
    notice = '';
    showSettings();
    remember();
    setState(state);
    scope();
  }

  function showSettings() {
    for (const key of ['shape', 'quality', 'countdown', 'width']) el[key].value = settings[key];
    for (const key of ['autoStop', 'wait', 'hidePicture', 'mirror']) el[key].checked = settings[key];
    el.glass.classList.toggle('mirrored', settings.mirror);
    (allAtOnce() ? el.modeAll : el.modeOne).checked = true;
  }

  const setSpeed = step => { settings.speed = clamp(0.6, Math.round((settings.speed + step) * 20) / 20, 1.8); remember(); refresh(); wake(); };
  const setSize = step => { settings.size = clamp(20, size + step, 96); remember(); relayout(); };
  const startOver = () => { const record = recording; cancel(); start(record); };
  const press = () => ({ idle: () => start(false), count: cancel, roll: hold, pause: hold }[state]?.());

  on(el.record, 'click', () => stream ? start(true) : cameraOn());
  on(el.rehearse, 'click', () => start(false));
  on(el.cancel, 'click', cancel);
  on(el.hold, 'click', hold);
  on(el.finish, 'click', finish);
  on(el.startOver, 'click', startOver);
  on(el.cameraOff, 'click', () => { cameraOff(); note(''); setState(state); });
  on(el.slower, 'click', () => setSpeed(-0.05));
  on(el.faster, 'click', () => setSpeed(0.05));
  on(el.smaller, 'click', () => setSize(-2));
  on(el.bigger, 'click', () => setSize(2));
  on(el.miniGo, 'click', press);
  on(el.miniTop, 'click', () => { if (state !== 'idle') cancel(); else seek(from); });
  on(el.miniSlower, 'click', () => setSpeed(-0.05));
  on(el.miniFaster, 'click', () => setSpeed(0.05));
  on(el.float, 'click', floatOnTop);
  on(el.bringBack, 'click', () => floating?.close());
  on(el.modeAll, 'change', () => setMode('all'));
  on(el.modeOne, 'change', () => { section = Math.max(0, plan.sections.findLastIndex(s => time >= s.start - 0.01)); setMode('one'); });
  on(el.segments, 'click', event => {
    const index = event.target.closest('button')?.index;
    if (index === undefined || state === 'count' || state === 'busy') return;
    if (allAtOnce()) seek(plan.sections[index].start);
    else if (state === 'idle') { section = index; setMode('one'); }
  });

  on(el.openSettings, 'click', () => el.settings.showModal());
  on(el.settingsDone, 'click', () => el.settings.close());
  for (const key of ['quality', 'countdown', 'width']) on(el[key], 'input', () => { settings[key] = Number(el[key].value); changed(key); });
  on(el.shape, 'change', () => { settings.shape = el.shape.value; changed('shape'); });
  on(el.cameras, 'change', () => { settings.camera = el.cameras.value; changed('camera'); });
  on(el.microphones, 'change', () => { settings.microphone = el.microphones.value; changed('microphone'); });
  for (const key of ['autoStop', 'wait', 'hidePicture', 'mirror']) on(el[key], 'change', () => { settings[key] = el[key].checked; changed(key); });
  function changed(key) {
    showSettings();
    remember();
    setState(state);
    relayout();
    if (stream && ['quality', 'shape', 'camera', 'microphone'].includes(key)) cameraOn();
  }

  on(el.fullScreen, 'click', () => document.fullscreenElement ? document.exitFullscreen()
    : document.documentElement.requestFullscreen().catch(() => note('Full screen is blocked in this window.')));
  on(document, 'fullscreenchange', () => { el.fullScreen.textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen'; });

  function onKey(event) {
    if (event.metaKey || event.ctrlKey || event.altKey || !el.review.hidden || el.scripts.open || el.settings.open) return;
    const { key, target } = event;
    if (target.closest?.('button') && (key === ' ' || key === 'Enter') || target.type === 'radio' && key !== ' ') return;
    const action = {
      ' ': () => { if (!event.repeat) { if (state === 'idle' && !floating) el.record.click(); else press(); } },
      Enter: finish,
      Escape: () => { if (state === 'count') cancel(); else if (state === 'roll') hold(); },
      ArrowUp: () => setSpeed(0.05), ArrowDown: () => setSpeed(-0.05),
      ArrowLeft: () => jumpSentence(-1), ArrowRight: () => jumpSentence(1),
      PageUp: () => jumpSentence(-1), PageDown: () => jumpSentence(1)      // what presentation clickers send
    }[key];
    if (action) { event.preventDefault(); action(); }
  }
  on(document, 'keydown', onKey);

  // Drag or scroll to move through the script, tap to pause, click a sentence to start from it.
  let drag = null;
  const still = () => state === 'idle' || state === 'pause';
  function pull(distance) {
    if (!lines.length) return;
    shown = clamp(lines[0].y, shown + distance, lines.at(-1).y);
    seek(timeAt(lines, shown, from));
  }
  on(el.stage, 'wheel', event => { if (still()) { event.preventDefault(); pull(event.deltaY); } }, { passive: false });
  on(el.stage, 'pointerdown', event => {
    if (event.button || event.target.closest('#camera, #mini')) return;
    drag = { y: event.clientY, distance: 0, word: event.target.closest('p')?.querySelector('span')?.word };
    el.stage.setPointerCapture(event.pointerId);
  });
  on(el.stage, 'pointermove', event => {
    if (!drag) return;
    const step = drag.y - event.clientY;
    drag.y = event.clientY;
    drag.distance += Math.abs(step);
    if (still() && drag.distance > 5) pull(step);
  });
  on(el.stage, 'pointerup', () => {
    const { distance, word } = drag || { distance: 9 };
    drag = null;
    if (distance > 5) return;
    if (state === 'roll') hold();
    else if (still() && word) seek(word === words[0] ? from : word.start - 0.15);
  });
  on(el.stage, 'pointercancel', () => { drag = null; });

  new ResizeObserver(() => { if (!floating) relayout(); }).observe(el.stage);
  on(document.fonts, 'loadingdone', relayout);
  on(document, 'visibilitychange', () => {
    if (document.hidden && state === 'roll' && !floating) { hold(); note('Paused, because this tab was hidden.'); }
  });
  on(window, 'beforeunload', event => { if (recording || takes.length && !kept) event.preventDefault(); });
  on(window, 'pagehide', () => { floating?.close(); stream?.getTracks().forEach(track => track.stop()); });

  /* ---------- Start ---------- */

  const memory = saved.load();
  Object.assign(settings, memory.settings);
  library = memory.library?.length ? memory.library : [{ id: 'tour', name: 'Quick tour', text: TOUR }];
  doc = library.find(d => d.id === memory.current) || library[0];
  el.float.hidden = !('documentPictureInPicture' in window);
  el.fullScreen.hidden = !document.fullscreenEnabled;
  showSettings();
  setStateAndRender();
  takeStore.all().then(list => { takes = [...list, ...takes]; refresh(); }, () => { kept = false; });
  // Lets Retake open without internet next time. Browsers don't offer this to a page opened from a folder, which needs no internet anyway.
  if (location.protocol.startsWith('http')) navigator.serviceWorker?.register('sw.js').catch(() => {});

  function setStateAndRender() {
    plan = parseScript(doc.text);
    setState('idle');
    render();
  }
})();
