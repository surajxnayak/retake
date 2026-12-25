/*
 * Cuts, cleans up and joins recordings with Mediabunny.
 *
 * What the browser recorded is copied as it is, so nothing is lost and a two-minute video takes well
 * under a second. Clips are encoded again only when they do not match, for example wide and tall.
 */
globalThis.Retake ??= {};
(() => {
  'use strict';

  const SOURCE = 'vendor/mediabunny/mediabunny.min.js';
  let loading;

  function loadLibrary() {
    loading ??= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = SOURCE;
      script.onload = () => resolve(globalThis.Mediabunny);
      script.onerror = () => { loading = null; reject(new Error('The video library did not load.')); };
      document.head.append(script);
    });
    return loading;
  }

  async function openClip(M, { blob, end = Infinity }) {
    const input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(blob) });
    const video = await input.getPrimaryVideoTrack(), audio = await input.getPrimaryAudioTrack();
    if (!video) throw new Error('The recording has no picture.');
    return {
      input, video, audio, end,
      start: Math.min(await video.getFirstTimestamp(), audio ? await audio.getFirstTimestamp() : Infinity),
      videoCodec: await video.getCodec(), videoConfig: await video.getDecoderConfig(),
      audioCodec: audio && await audio.getCodec(), audioConfig: audio && await audio.getDecoderConfig()
    };
  }

  // Two clips can share one file only if their settings match to the byte.
  function fingerprint(clip) {
    const bytes = d => d && [...new Uint8Array(d.buffer || d, d.byteOffset || 0, d.byteLength)];
    return JSON.stringify([clip.videoConfig, clip.audioConfig].map(c => c && { ...c, description: bytes(c.description) }));
  }

  /*
   * clips: [{ blob, end }], where `end` (seconds, optional) cuts the clip short.
   * Gives { blob, duration, starts }, where `starts` says when each clip begins in the result.
   */
  async function makeVideo(clips, { bitrate = 2.5e6 } = {}) {
    const M = await loadLibrary();
    const parts = [];
    try {
      for (const clip of clips) parts.push(await openClip(M, clip));
      const first = parts[0], sound = parts.every(p => p.audio);
      const copy = parts.every(p => fingerprint(p) === fingerprint(first));
      const mp4 = !copy || first.videoCodec === 'avc';

      const output = new M.Output({
        format: mp4 ? new M.Mp4OutputFormat({ fastStart: 'in-memory' }) : new M.WebMOutputFormat(),
        target: new M.BufferTarget()
      });
      const picture = copy ? new M.EncodedVideoPacketSource(first.videoCodec)
        : new M.VideoSampleSource({ codec: 'avc', bitrate, sizeChangeBehavior: 'contain' });
      const voice = !sound ? null : copy ? new M.EncodedAudioPacketSource(first.audioCodec)
        : new M.AudioSampleSource({ codec: await M.canEncodeAudio('aac') ? 'aac' : 'opus', bitrate: 128000 });
      output.addVideoTrack(picture);
      if (voice) output.addAudioTrack(voice);
      await output.start();

      // Adds one track of one clip, moved by `shift`, up to `cut`. Gives the time at which it ends.
      const add = async (target, track, config, shift, cut) => {
        const items = copy ? new M.EncodedPacketSink(track).packets()
          : (target === picture ? new M.VideoSampleSink(track) : new M.AudioSampleSink(track)).samples();
        let end = 0;
        for await (const item of items) {
          const time = item.timestamp + shift;
          if (time >= cut) { item.close?.(); break; }
          end = time + item.duration;
          if (copy) await target.add(item.clone({ timestamp: time }), { decoderConfig: config });
          else { item.setTimestamp(time); await target.add(item); item.close(); }
        }
        return end;
      };

      const starts = [];
      let at = 0;
      for (const p of parts) {
        starts.push(at);
        const shift = at - p.start, cut = at + p.end;
        const soundEnd = voice ? await add(voice, p.audio, p.audioConfig, shift, cut) : Infinity;
        // The picture stops with the sound, so that the next clip can follow without a gap in either.
        const pictureEnd = await add(picture, p.video, p.videoConfig, shift, p === parts.at(-1) ? cut : Math.min(cut, soundEnd - 0.01));
        at = voice ? soundEnd : pictureEnd;
      }
      await output.finalize();
      return { blob: new Blob([output.target.buffer], { type: mp4 ? 'video/mp4' : 'video/webm' }), duration: at, starts };
    } finally {
      for (const p of parts) p.input.dispose?.();
    }
  }

  Object.assign(globalThis.Retake, { loadLibrary, makeVideo });
})();
