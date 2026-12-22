const sound = (() => {
  let ctx, fx, out, noise, band, timer, nextBeat, step = 0, keeper;
  let enabled = true, requested = false, streak = 0, lastCoin = -1;
  let tailUntil = 0, tailTimer = null;
  const isIOS = typeof navigator !== 'undefined' && (
    /iPad|iPhone|iPod/.test(navigator.userAgent || '') ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
  function clearTail() {
    if (tailTimer) { clearTimeout(tailTimer); tailTimer = null; }
  }
  function ensureKeeper() {
    if (keeper || !isIOS || typeof window === 'undefined' || typeof window.Audio !== 'function') return keeper;
    try {
      const n = 8000, bytes = new Uint8Array(44 + n);
      const view = new DataView(bytes.buffer);
      const str = (off, s) => { for (let i = 0; i < s.length; i++) bytes[off + i] = s.charCodeAt(i); };
      str(0, 'RIFF'); view.setUint32(4, 36 + n, true); str(8, 'WAVE');
      str(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
      view.setUint16(22, 1, true); view.setUint32(24, 8000, true); view.setUint32(28, 8000, true);
      view.setUint16(32, 1, true); view.setUint16(34, 8, true);
      str(36, 'data'); view.setUint32(40, n, true);
      bytes.fill(0x80, 44);
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      const el = new window.Audio('data:audio/wav;base64,' + btoa(bin));
      el.loop = true;
      el.playsInline = true;
      el.setAttribute('playsinline', '');
      el.preload = 'auto';
      keeper = el;
    } catch (_) { keeper = null; }
    return keeper;
  }
  function syncSession(fromGesture = false) {
    let nativeOk = false;
    try {
      if (typeof navigator !== 'undefined' && navigator.audioSession && !/Version\/16\.|OS 16_/.test(navigator.userAgent || '')) {
        const want = enabled ? 'playback' : 'ambient';
        if (navigator.audioSession.type !== want) navigator.audioSession.type = want;
        if (navigator.audioSession.type === want) nativeOk = true;
      }
    } catch (_) {}
    if (nativeOk) {
      clearTail();
      tailUntil = 0;
      if (keeper && !keeper.paused) keeper.pause();
      return;
    }
    const el = ensureKeeper();
    if (!el) return;
    const hidden = typeof document !== 'undefined' && document.hidden;
    if (!enabled || hidden) {
      clearTail();
      tailUntil = 0;
      if (!el.paused) el.pause();
      return;
    }
    if (fromGesture) tailUntil = Math.max(tailUntil, Date.now() + 900);
    const keepTail = !requested && Date.now() < tailUntil;
    if (requested || fromGesture || keepTail) {
      if (el.paused && (fromGesture || requested)) el.play().catch(() => {});
      clearTail();
      if (!requested && !el.paused) {
        const wait = Math.max(50, tailUntil - Date.now() + 30);
        tailTimer = setTimeout(() => { tailTimer = null; syncSession(); }, wait);
      }
    } else {
      clearTail();
      if (!el.paused) el.pause();
    }
  }
  const hz = m => 440 * 2 ** ((m - 69) / 12);
  const beat = 60 / 116 / 4;
  const chords = [
    [45, 60, 64, 67, 71], [41, 60, 64, 67, 69],
    [36, 59, 62, 64, 67], [43, 59, 62, 64, 69],
    [45, 60, 64, 67, 71], [41, 60, 64, 67, 69],
    [38, 60, 62, 65, 69], [43, 59, 62, 67, 69]
  ];
  const melody = [
    {2:76, 5:79, 6:81, 10:79, 12:76}, {0:72, 6:74, 8:76, 14:72},
    {2:67, 4:72, 7:74, 10:76, 12:79}, {0:74, 6:71, 10:69},
    {2:76, 5:79, 6:81, 10:84, 13:83}, {0:81, 6:79, 8:76, 12:72},
    {0:74, 4:77, 7:76, 10:74, 12:72}, {0:71, 6:74, 10:67, 14:71}
  ];
  function gainNode(to, level) {
    const g = ctx.createGain();
    g.gain.value = level;
    g.connect(to);
    return g;
  }
  function note(to, time, midi, length, volume, wave = 'triangle', end = midi, rise = .008) {
    const o = ctx.createOscillator(), e = gainNode(to, 0);
    o.type = wave;
    o.frequency.setValueAtTime(hz(midi), time);
    if (end !== midi) o.frequency.exponentialRampToValueAtTime(hz(end), time + length * .6);
    e.gain.setValueAtTime(0, time);
    e.gain.linearRampToValueAtTime(volume, time + rise);
    e.gain.exponentialRampToValueAtTime(volume * .36, time + length * .62);
    e.gain.exponentialRampToValueAtTime(.00001, time + length);
    o.connect(e);
    o.start(time);
    o.stop(time + length + .005);
  }
  function hiss(to, time, length, volume, freq) {
    const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), e = gainNode(to, 0);
    n.buffer = noise;
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = .75;
    e.gain.setValueAtTime(0, time);
    e.gain.linearRampToValueAtTime(volume, time + .006);
    e.gain.exponentialRampToValueAtTime(.00001, time + length);
    n.connect(f);
    f.connect(e);
    n.start(time);
    n.stop(time + length);
  }
  function sequence() {
    if (!band || ctx.state !== 'running') return;
    if (nextBeat < ctx.currentTime) nextBeat = ctx.currentTime + .015;
    while (nextBeat < ctx.currentTime + .18) {
      const s = step % 16, bar = Math.floor(step / 16), t = nextBeat;
      const c = chords[bar % 8];
      // The second phrase leaves space for the arpeggio and counter-melody.
      if (!s) {
        for (const m of c.slice(1)) note(band, t, m - 12, beat * 16, .037, 'triangle', m - 12, .12);
      }
      if (s % 4 === 0) note(band, t, 49, .22, .21, 'sine', 29, .003);
      if (s % 8 === 4) {
        hiss(band, t, .19, .115, 1700);
        note(band, t, 53, .12, .06, 'sine', 45);
      }
      if (s % 4 === 2 || (s === 15 && bar % 2)) hiss(band, t, .09, .077, 5200);
      if ([0, 3, 6, 8, 10, 14].includes(s)) {
        const bass = c[0] + (s === 3 || s === 10 ? 12 : 0);
        note(band, t, bass, beat * (s === 3 ? 1.2 : 2.1), .128);
      }
      if (s % 2 === 1) {
        const m = c[[1, 2, 3, 4, 2, 3, 4, 3][s >> 1]] + (bar >= 8 ? 12 : 0);
        note(band, t, m, .22, bar >= 8 ? .032 : .019, 'sine');
      }
      const lead = melody[bar % 8][s];
      if (lead && (bar < 8 || bar >= 12 || s === 0 || s === 6)) {
        const m = lead - (bar >= 8 && bar < 12 ? 12 : 0);
        note(band, t, m, .29, .064);
        note(band, t, m, .20, .012, 'square');
        note(band, t + beat * 3, m, .25, .019, 'sine');
      }
      nextBeat += beat;
      step = (step + 1) % 256;
    }
  }
  function syncMusic() {
    syncSession();
    if (!ctx) return;
    if (enabled && requested) {
      if (band) return;
      band = gainNode(out, .62);
      nextBeat = ctx.currentTime + .02;
      sequence();
      timer = setInterval(sequence, 50);
    } else if (band) {
      clearInterval(timer);
      const old = band;
      old.gain.setTargetAtTime(0, ctx.currentTime, .009);
      setTimeout(() => old.disconnect(), 60);
      band = null;
    }
  }
  function unlock() {
    try {
      syncSession(true);
      if (!ctx) {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (!Audio) return;
        ctx = new Audio();
        out = ctx.createBiquadFilter();
        out.type = 'lowpass';
        out.frequency.value = 3900;
        out.Q.value = .45;
        out.connect(ctx.destination);
        fx = gainNode(out, enabled ? .8 : 0);
        noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * .5), ctx.sampleRate);
        const data = noise.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        // Prime WebKit from the first user gesture.
        const prime = ctx.createBufferSource();
        prime.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
        prime.connect(out);
        prime.start();
      }
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
      syncMusic();
    } catch (_) { ctx = null; }
  }
  function play(name) {
    if (!enabled || !ctx) return;
    if (ctx.state !== 'running') {
      syncSession();
      ctx.resume().catch(() => {});
    }
    if (!requested && keeper && !keeper.paused) {
      tailUntil = Math.max(tailUntil, Date.now() + 1000);
      syncSession();
    }
    const t = ctx.currentTime;
    const run = (notes, gap, duration = .19) => notes.forEach((m, i) => {
      note(fx, t + i * gap, m, duration, .124);
      note(fx, t + i * gap, m + 12, duration * .66, .031, 'sine');
    });
    switch (name) {
      case 'start': run([64, 69, 72, 76], .063); break;
      case 'jump': note(fx, t, 55, .17, .126, 'triangle', 73); break;
      case 'shoot': note(fx, t, 85, .095, .11, 'triangle', 54); break;
      case 'shotHit': note(fx, t, 72, .11, .075, 'square', 43); break;
      case 'double': note(fx, t, 67, .19, .12, 'triangle', 83); hiss(fx, t, .19, .08, 2350); break;
      case 'coin': {
        if (t - lastCoin < .037) return;
        streak = t - lastCoin < .54 ? (streak + 1) % 6 : 0;
        lastCoin = t;
        const m = [76,79,81,83,84,88][streak];
        note(fx, t, m, .131, .105, 'sine');
        note(fx, t + .045, m + 7, .125, .049, 'sine');
        break;
      }
      case 'hit': note(fx, t, 49, .29, .21, 'triangle', 26); hiss(fx, t, .21, .24, 880); break;
      case 'power': run([60, 67, 72, 76, 79, 84], .053, .26); break;
      case 'over': run([72, 67, 64, 57], .16, .43); break;
      case 'click': note(fx, t, 75, .068, .089, 'sine', 70); break;
      case 'shield': hiss(fx, t, .32, .22, 1400); note(fx, t, 64, .21, .078, 'sine', 45); break;
      case 'heal': run([72, 76, 81], .09, .29); break;
      case 'record': run([69, 72, 76, 81, 79, 84], .106, .39); break;
    }
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => syncSession());
  }
  return {
    unlock, play,
    setEnabled(on) {
      enabled = !!on;
      if (ctx) fx.gain.setTargetAtTime(enabled ? .8 : 0, ctx.currentTime, .01);
      syncSession(enabled);
      syncMusic();
    },
    music(on) {
      const was = requested;
      requested = !!on;
      if (was && !requested && enabled && keeper && !keeper.paused) {
        tailUntil = Math.max(tailUntil, Date.now() + 1000);
      }
      syncMusic();
    }
  };
})();
