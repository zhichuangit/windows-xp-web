// 播放引擎：HTMLAudioElement + WebAudio。
// 均衡器、前置放大、平衡、环绕、频谱分析都挂在同一条图上。
// 图顺序（客户端的信号链也是这样）：mediaSource → preamp → 10 段 EQ → 声像 → 干/湿混合
//   → analyser → 音量 → 扬声器。
// analyser 放在音量之前，静音/调小音量时频谱不会跟着变没（以前挂在音量之后，
// 一静音频谱就全灭，看起来像"播放停了"）。

const EQ_FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

export class AudioEngine {
  constructor() {
    this.el = new Audio();
    this.el.preload = 'metadata';
    this.el.crossOrigin = 'anonymous';
    this.ctx = null;
    this.source = null;
    this.filters = [];
    this.preampNode = null;
    this.panner = null;
    this.volumeNode = null;
    this.analyser = null;
    this.convolver = null;
    this.dryGain = null;
    this.wetGain = null;
    this.eqOn = true;
    this.volume = 80;
    this.muted = false;
    this.balance = 0;
    this.surround = 0;
    this.preamp = 0;
    this.bands = new Array(10).fill(0);
    this.freqData = null;
    this.timeData = null;
    this.barsCache = new Map();
    this.waveCache = new Map();
    this.listeners = new Map();
    this.currentMeta = null;
    this.graphFailed = false;
    // 元素级事件：自动下一首、进度刷新、错误提示全靠它们，以前一条都没接，
    // 所以播完一遍就停在那里，ended 永远没人收到。
    this.el.addEventListener('ended', () => { this.emit('ended'); });
    this.el.addEventListener('timeupdate', () => { this.emit('time', this.el.currentTime); });
    this.el.addEventListener('loadedmetadata', () => { this.emit('loadedmetadata', this.duration); });
    this.el.addEventListener('durationchange', () => { this.emit('durationchange', this.duration); });
    this.el.addEventListener('canplay', () => { this.emit('canplay'); });
    this.el.addEventListener('playing', () => { this.emit('playing'); });
    this.el.addEventListener('pause', () => { this.emit('pause'); });
    this.el.addEventListener('error', () => {
      const code = this.el.error ? this.el.error.code : 0;
      this.emit('error', { code, message: mediaErrorText(code) });
    });
    this.el.volume = clamp01(this.volume / 100);
    this.el.muted = this.muted;
  }

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(fn);
    return () => this.listeners.get(event).delete(fn);
  }

  emit(event, payload) {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of [...set]) {
      try { fn(payload); } catch (err) { console.error('[player:audio]', event, err); }
    }
  }

  // AudioContext 没有用户手势时会一直停在 suspended（resume 的 Promise 甚至会挂起），
  // 所以首屏自动播放不能 await 它；改成静默尝试，并在用户第一次点击/按键时补一次 resume。
  armResumeOnGesture() {
    if (this._resumeGestureArmed) return;
    this._resumeGestureArmed = true;
    const wake = () => {
      this._resumeGestureArmed = false;
      window.removeEventListener('pointerdown', wake, true);
      window.removeEventListener('keydown', wake, true);
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    };
    window.addEventListener('pointerdown', wake, true);
    window.addEventListener('keydown', wake, true);
  }

  // 浏览器要求用户手势后才能出声，所以音频图在第一次播放时创建。
  ensureGraph() {
    if (this.graphFailed) return;
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
        this.armResumeOnGesture();
      }
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) { this.graphFailed = true; return; }
    let ctx;
    try {
      ctx = new Ctx();
    } catch (err) {
      // 没有 WebAudio（隐私模式、上下文数量超限）就退回纯 <audio>：
      // 音量/静音仍然走 el.volume，只是没有 EQ 和频谱。
      this.graphFailed = true;
      console.warn('[player:audio] WebAudio 不可用，已退回基础播放', err);
      return;
    }
    this.ctx = ctx;
    if (ctx.state === 'suspended') this.armResumeOnGesture();
    try {
      this.source = ctx.createMediaElementSource(this.el);
    } catch (err) {
      this.graphFailed = true;
      this.ctx = null;
      console.warn('[player:audio] 无法接管媒体元素，已退回基础播放', err);
      return;
    }

    this.preampNode = ctx.createGain();
    this.filters = EQ_FREQS.map((freq) => {
      const filter = ctx.createBiquadFilter();
      filter.type = 'peaking';
      filter.frequency.value = freq;
      filter.Q.value = 1.1;
      filter.gain.value = 0;
      return filter;
    });
    this.panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    this.volumeNode = ctx.createGain();
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.72;
    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
    this.timeData = new Uint8Array(this.analyser.fftSize);

    // 环绕：一条干路 + 一条卷积混响湿路，湿量跟 <surround> 走。
    this.convolver = ctx.createConvolver();
    this.convolver.buffer = this.makeImpulse(0.45);
    this.dryGain = ctx.createGain();
    this.wetGain = ctx.createGain();
    this.dryGain.gain.value = 1;
    this.wetGain.gain.value = 0;

    let node = this.source;
    node.connect(this.preampNode);
    node = this.preampNode;
    for (const filter of this.filters) { node.connect(filter); node = filter; }
    if (this.panner) { node.connect(this.panner); node = this.panner; }
    node.connect(this.dryGain);
    node.connect(this.convolver);
    this.convolver.connect(this.wetGain);
    this.dryGain.connect(this.analyser);
    this.wetGain.connect(this.analyser);
    this.analyser.connect(this.volumeNode);
    this.volumeNode.connect(ctx.destination);

    this.applyVolume();
    this.applyEq();
    this.applyBalance();
    this.applySurround();
  }

  makeImpulse(seconds) {
    const ctx = this.ctx;
    const rate = ctx.sampleRate;
    const length = Math.max(1, Math.floor(rate * seconds));
    const buffer = ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const decay = Math.pow(1 - i / length, 2.6);
        data[i] = (Math.random() * 2 - 1) * decay * 0.6;
      }
    }
    return buffer;
  }

  // 音量要么压在 <audio> 上，要么压在增益节点上，不能两处都压：
  // 以前 el.volume 和 gain 同时按音量衰减，50% 实际只剩 0.5×0.5^1.6≈0.16，
  // 用户以为「50% 就跟静音差不多」。
  applyVolume() {
    const target = this.muted ? 0 : clamp01(this.volume / 100);
    this.el.muted = this.muted;
    if (this.ctx && this.volumeNode) {
      this.el.volume = 1;
      this.volumeNode.gain.setTargetAtTime(Math.pow(target, 1.6), this.ctx.currentTime, 0.02);
      return;
    }
    this.el.volume = target;
  }

  setVolume(value) {
    const next = clamp(Math.round(value), 0, 100);
    const wasMuted = this.muted;
    this.volume = next;
    // 拖到 0 才自动静音；只要用户主动调音量（包括从 0 往上拖）就解除静音。
    this.muted = next === 0 ? true : false;
    this.applyVolume();
    this.emit('volume', this.volume);
    if (wasMuted !== this.muted) this.emit('mute', this.muted);
  }

  setMuted(muted) {
    const next = !!muted;
    if (this.muted === next) { this.applyVolume(); return; }
    this.muted = next;
    this.applyVolume();
    this.emit('mute', this.muted);
  }

  toggleMute() { this.setMuted(!this.muted); }

  applyEq() {
    if (!this.ctx || !this.preampNode) return;
    const now = this.ctx.currentTime;
    // 前置放大最多 +12dB（约 4 倍），加一段软限幅，避免开大就破音。
    this.preampNode.gain.setTargetAtTime(this.eqOn ? Math.pow(10, this.preamp / 20) : 1, now, 0.02);
    this.filters.forEach((filter, i) => {
      const gain = this.eqOn ? this.bands[i] : 0;
      filter.gain.setTargetAtTime(gain, now, 0.03);
    });
  }

  setEqOn(on) {
    const next = !!on;
    if (this.eqOn === next) return;
    this.eqOn = next;
    this.applyEq();
    this.emit('eq', this.eqOn);
  }

  setPreamp(value) {
    this.preamp = clamp(Number(value) || 0, -12, 12);
    this.applyEq();
    this.emit('eqchange');
  }

  setBand(index, value) {
    if (!Number.isInteger(index) || index < 0 || index > 9) return;
    this.bands[index] = clamp(Number(value) || 0, -12, 12);
    this.applyEq();
    this.emit('eqchange');
  }

  setBands(values) {
    if (!Array.isArray(values)) return;
    // 只认前 10 段，多给的一律丢掉（以前会把 bands 数组撑出第 11 项）。
    for (let i = 0; i < 10; i += 1) {
      const v = Number(values[i]);
      this.bands[i] = Number.isFinite(v) ? clamp(v, -12, 12) : 0;
    }
    this.applyEq();
    this.emit('eqchange');
  }

  getBands() { return this.bands.slice(); }

  applyBalance() {
    if (!this.panner || !this.ctx) return;
    this.panner.pan.setTargetAtTime(clamp(this.balance / 100, -1, 1), this.ctx.currentTime, 0.02);
  }

  setBalance(value) {
    this.balance = clamp(Number(value) || 0, -100, 100);
    this.applyBalance();
    this.emit('balance', this.balance);
  }

  applySurround() {
    if (!this.wetGain || !this.ctx) return;
    this.wetGain.gain.setTargetAtTime((clamp(this.surround, 0, 100) / 100) * 0.55, this.ctx.currentTime, 0.05);
  }

  setSurround(value) {
    this.surround = clamp(Number(value) || 0, 0, 100);
    this.applySurround();
    this.emit('surround', this.surround);
  }

  load(url, meta = {}) {
    this.currentMeta = meta;
    if (!url) {
      this.el.removeAttribute('src');
      this.el.load();
      return false;
    }
    if (this.el.src !== url) this.el.src = url;
    this.el.load();
    return true;
  }

  async play() {
    this.ensureGraph();
    if (this.ctx && this.ctx.state === 'suspended') {
      // 不能 await：无手势时 resume 可能一直挂起，把后面的 el.play() 也拖住。
      this.ctx.resume().catch(() => {});
    }
    try {
      await this.el.play();
      this.emit('play');
      return true;
    } catch (err) {
      this.emit(err && err.name === 'NotAllowedError' ? 'blocked' : 'error', err);
      return false;
    }
  }

  pause() {
    if (this.el.paused) return;
    this.el.pause();
    this.emit('pause');
  }

  toggle() {
    if (this.el.paused) {
      // 播到结尾再按播放键：先回到开头，否则 play() 立刻又 ended，看着像没反应。
      if (this.ended) this.seek(0);
      return this.play();
    }
    this.pause();
    return Promise.resolve(false);
  }

  stop() {
    this.el.pause();
    try { this.el.currentTime = 0; } catch { /* 元数据还没到，忽略 */ }
    this.emit('stop');
    this.emit('time', 0);
  }

  seek(seconds) {
    const value = Number(seconds);
    if (!Number.isFinite(value)) return false;
    const max = Number.isFinite(this.el.duration) ? this.el.duration : Math.max(0, value);
    try {
      this.el.currentTime = clamp(value, 0, max);
    } catch {
      return false;
    }
    this.emit('time', this.el.currentTime);
    return true;
  }

  get position() { return this.el.currentTime || 0; }
  get duration() { return Number.isFinite(this.el.duration) ? this.el.duration : 0; }
  get paused() { return this.el.paused; }
  get ended() { return this.el.ended; }

  // 频谱柱：对数分箱，返回 0..1。数组按 count 缓存，逐帧调用不再产生垃圾。
  getBars(count) {
    const n = Math.max(1, count | 0);
    let out = this.barsCache.get(n);
    if (!out) {
      out = new Float32Array(n);
      this.barsCache.set(n, out);
    }
    out.fill(0);
    if (!this.analyser || this.el.paused || !this.freqData) return out;
    this.analyser.getByteFrequencyData(this.freqData);
    const bins = this.freqData.length;
    const nyquist = (this.ctx ? this.ctx.sampleRate : 44100) / 2;
    for (let i = 0; i < n; i++) {
      const f0 = 40 * Math.pow(nyquist / 40, i / n);
      const f1 = 40 * Math.pow(nyquist / 40, (i + 1) / n);
      let lo = Math.floor((f0 / nyquist) * bins);
      let hi = Math.ceil((f1 / nyquist) * bins);
      lo = clamp(lo, 0, bins - 1);
      hi = clamp(hi, lo + 1, bins);
      let sum = 0;
      for (let b = lo; b < hi; b++) sum += this.freqData[b];
      const avg = sum / (hi - lo) / 255;
      out[i] = Math.pow(avg, 1.35);
    }
    return out;
  }

  getWave(count) {
    const n = Math.max(2, count | 0);
    let out = this.waveCache.get(n);
    if (!out) {
      out = new Float32Array(n);
      this.waveCache.set(n, out);
    }
    out.fill(0);
    if (!this.analyser || !this.timeData) return out;
    this.analyser.getByteTimeDomainData(this.timeData);
    const step = this.timeData.length / n;
    for (let i = 0; i < n; i++) {
      out[i] = (this.timeData[Math.floor(i * step)] - 128) / 128;
    }
    return out;
  }

  // 关窗/换引擎时调用：断开整张图、关掉上下文，否则每开一次窗口就漏一个 AudioContext，
  // 打开六七次之后浏览器就不让再建了。
  destroy() {
    try { this.el.pause(); } catch { /* ignore */ }
    try { this.el.removeAttribute('src'); this.el.load(); } catch { /* ignore */ }
    for (const node of [this.source, this.preampNode, this.panner, this.volumeNode,
      this.analyser, this.convolver, this.dryGain, this.wetGain, ...this.filters]) {
      try { node && node.disconnect(); } catch { /* ignore */ }
    }
    this.filters = [];
    this.source = null;
    this.analyser = null;
    this.freqData = null;
    this.timeData = null;
    this.barsCache.clear();
    this.waveCache.clear();
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== 'closed') ctx.close().catch(() => {});
    this.listeners.clear();
  }
}

function mediaErrorText(code) {
  switch (code) {
    case 1: return '播放被中断';
    case 2: return '网络错误，音频读取失败';
    case 3: return '音频解码失败';
    case 4: return '格式不受支持或文件缺失';
    default: return '音频无法播放';
  }
}

function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function clamp01(v) { return clamp(v, 0, 1); }
