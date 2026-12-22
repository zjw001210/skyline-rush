const {readFileSync} = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const src = readFileSync(path.join(__dirname, '../src/audio.js'), 'utf8');

function makeCtxFactory(log, initialState = 'suspended') {
 return class FakeAudioContext {
  constructor() {
   this.state = initialState;
   this.currentTime = 0;
   this.sampleRate = 48000;
   this.destination = {};
   log.push('new AudioContext');
  }
  createBiquadFilter() {
   return {type:'',frequency:{value:0},Q:{value:0},connect(){}};
  }
  createGain() {
   return {
    gain:{value:0,setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){},setTargetAtTime(){}},
    connect(){},disconnect(){}
   };
  }
  createBuffer(ch, len, sr) {
   return {getChannelData: () => new Float32Array(len)};
  }
  createBufferSource() {
   return {buffer:null,connect(){},start(){},stop(){}};
  }
  createOscillator() {
   return {type:'',frequency:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){},start(){},stop(){}};
  }
  resume() {
   log.push('ctx.resume');
   this.state = 'running';
   return Promise.resolve();
  }
 };
}

function loadSound({userAgent, platform = 'iPhone', maxTouchPoints = 5, audioSession = null}) {
 const log = [];
 const createdAudios = [];
 const docListeners = {};
 const document = {
  hidden: false,
  addEventListener(type, fn) { (docListeners[type] ||= []).push(fn); },
  dispatchVisibility(hidden) {
   this.hidden = hidden;
   for (const fn of docListeners.visibilitychange || []) fn();
  }
 };
 class FakeAudio {
  constructor(url) {
   this.src = url;
   this.loop = false;
   this.playsInline = false;
   this.preload = '';
   this.paused = true;
   this.attrs = {};
   this.playCalls = 0;
   this.pauseCalls = 0;
   createdAudios.push(this);
  }
  setAttribute(k, v) { this.attrs[k] = v; }
  play() { this.paused = false; this.playCalls++; log.push('keeper.play'); return Promise.resolve(); }
  pause() { this.paused = true; this.pauseCalls++; log.push('keeper.pause'); }
 }
 const navigator = {userAgent, platform, maxTouchPoints};
 if (audioSession) {
  navigator.audioSession = new Proxy(audioSession, {
   set(obj, prop, val) {
    if (prop === 'type') log.push('audioSession=' + val);
    obj[prop] = val;
    return true;
   }
  });
 }
 const FakeAudioContext = makeCtxFactory(log);
 const window = {AudioContext: FakeAudioContext, Audio: FakeAudio};
 const sandbox = {
  navigator, document, window,
  btoa: s => Buffer.from(s, 'binary').toString('base64'),
  atob: s => Buffer.from(s, 'base64').toString('binary'),
  setInterval, clearInterval, setTimeout, clearTimeout,
  Uint8Array, DataView, Math, Date, console
 };
 const sound = vm.runInNewContext(src + '\nsound', sandbox);
 return {sound, log, createdAudios, document, navigator, window};
}

// 1. Modern iOS with navigator.audioSession (iOS 17/18+)
{
 const {sound, log, createdAudios, navigator} = loadSound({
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1',
  audioSession: {type: 'ambient'}
 });
 sound.unlock();
 assert.equal(navigator.audioSession.type, 'playback');
 assert.equal(createdAudios.length, 0, 'Modern iOS uses native audioSession without WAV keeper');
 const sessionIdx = log.indexOf('audioSession=playback');
 const ctxIdx = log.indexOf('new AudioContext');
 assert(sessionIdx !== -1 && ctxIdx !== -1 && sessionIdx < ctxIdx, 'audioSession switches to playback before AudioContext creation');
 sound.setEnabled(false);
 assert.equal(navigator.audioSession.type, 'ambient');
 sound.setEnabled(true);
 assert.equal(navigator.audioSession.type, 'playback');
}

// 2. iOS 16 Safari (broken navigator.audioSession) or WKWebView without audioSession -> WAV keeper fallback
for (const cfg of [
 {
  label: 'iOS 16 Safari',
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
  audioSession: {type: 'ambient'}
 },
 {
  label: 'iOS WKWebView without audioSession',
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  audioSession: null
 }
]) {
 const {sound, createdAudios, document} = loadSound(cfg);
 sound.unlock();
 assert.equal(createdAudios.length, 1, cfg.label + ' creates keeper WAV audio');
 const keeper = createdAudios[0];
 assert.equal(keeper.loop, true);
 assert.equal(keeper.playsInline, true);
 assert.equal(keeper.attrs.playsinline, '');
 const wav = Buffer.from(keeper.src.replace('data:audio/wav;base64,', ''), 'base64');
 assert.equal(wav.slice(0, 4).toString('ascii'), 'RIFF');
 assert.equal(wav.slice(8, 12).toString('ascii'), 'WAVE');
 assert.equal(wav.readUInt32LE(24), 8000);
 assert.equal(wav.readUInt32LE(40), 8000);
 assert.equal(wav[44], 0x80);
 assert.equal(keeper.paused, false, cfg.label + ' unlock keeps WAV active during gesture tail');

 sound.music(true);
 assert.equal(keeper.paused, false, cfg.label + ' music keeps WAV running');

 sound.music(false);
 sound.play('over');
 assert.equal(keeper.paused, false, cfg.label + ' game-over jingle stays unmuted in tail');

 document.dispatchVisibility(true);
 assert.equal(keeper.paused, true, cfg.label + ' pauses WAV when document is hidden');

 document.dispatchVisibility(false);
 sound.unlock();
 sound.music(true);
 assert.equal(keeper.paused, false, cfg.label + ' resumes WAV on gesture after return');

 sound.setEnabled(false);
 assert.equal(keeper.paused, true, cfg.label + ' pauses WAV when muted');
}

// 3. Desktop Mac Safari/Chrome (!isIOS) creates no keeper
{
 const {sound, createdAudios} = loadSound({
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
  platform: 'MacIntel',
  maxTouchPoints: 0,
  audioSession: null
 });
 sound.unlock();
 sound.music(true);
 assert.equal(createdAudios.length, 0, 'Desktop creates no silent WAV keeper');
 sound.music(false);
}

console.log('Audio session and iOS silent-mode fallback cases passed');
