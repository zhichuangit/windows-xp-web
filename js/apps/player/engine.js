// 千音爱听引擎：皮肤加载、面板布局、命中测试、播放列表、右键菜单。
// 原来直接吃整页视口，现在由外壳把一个宿主元素交进来，画布只在自己的窗口里画。
import { SkinModel, clamp, rgba } from './model.js';
import { loadSkinMeta } from './skn-parser.js';
import { Renderer } from './render.js';
import { AudioEngine } from './audio.js';
import { parseLRC, lyricIndexAt } from './lyrics.js';
import { DeskLyric } from './desklyric.js';
import { BrowserView } from './browser.js';

const STORE_KEY = 'qy-web-player-v2';
const LAYOUT_KEY = 'qy-web-layout-v2';

const PLAY_MODES = [
  { key: 'loop', label: '列表循环' },
  { key: 'single', label: '单曲循环' },
  { key: 'slider', label: '顺序播放' },
  { key: 'random', label: '随机播放' },
];

const EQ_PRESETS = {
  '默认': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  '流行': [-1, 2, 4, 5, 3, -1, -2, -1, 2, 3],
  '摇滚': [5, 4, 2, -2, -3, -1, 2, 4, 5, 5],
  '古典': [3, 2, 1, 0, -1, -1, 0, 1, 2, 3],
  '人声': [-3, -2, 0, 3, 5, 5, 3, 1, -1, -3],
  '重低音': [9, 8, 6, 3, 0, -1, -2, -3, -4, -5],
};

const VISUAL_NAMES = ['频谱柱', '示波线', '梦幻星空'];

// 可播放扩展名一处定义：构建脚本 tools/build-static.js 的 AUDIO_EXT、拖放判断、文件夹过滤都用同一份，
// 免得出现「列表里列出来了、播放器当作非音频丢掉」这种口径不一致。
const AUDIO_RE = /\.(mp3|flac|wav|ogg|oga|m4a|aac|opus|wma|ape|aiff|aif)$/i;

const ACTION_BY_TAG = {
  play: 'toggle', pause: 'toggle', prev: 'prev', next: 'next', stop: 'stop',
  mute: 'mute', open: 'open', browser: 'library', playlist: 'togglelist',
  equalizer: 'toggleq', lyric: 'togglelyric', minimize: 'minwin',
  minimode: 'compact', exit: 'exit', set: 'settings',
  close: 'exit', ontop: 'ontop', desklrc: 'desklyric',
  enabled: 'eqon', reset: 'eqreset', profile: 'eqprofile',
  // 3 套皮肤把四种播放模式画成四个独立按钮（mode_01.bmp…），以前点了没反应
  mode_loop: 'modeloop', mode_single: 'modesingle', mode_slider: 'modeslider',
  mode_random: 'moderandom', mode_circle: 'modeloop',
  // 迷你条上的按钮：回到完整窗口
  minibtn: 'compact',
};

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  return {};
}

export class PlayerEngine {
  constructor(host, opts = {}) {
    this.host = host;
    this.opts = opts;
    this.onTitle = opts.onTitle || null;
    this.active = false;
    this.visible = true;
    this.rafId = 0;
    this.state = {
      zoom: 1,
      visualMode: null,
      wide: null,
      blur: null,
      showList: true,
      // 千千静听原版首次打开是 2×2 四窗齐全（主窗口 + 播放列表 + 歌词秀 + 均衡器）
      showEq: true,
      showLyric: true,
      showBrowser: true,
      browserTab: 0,
      browserAutoStart: true,
      compact: false,
      playing: false,
      scroll: 0,
      currentIndex: -1,
      onTop: false,
      deskLyric: false,
      playMode: 0,
      activePreset: '默认',
      // 千千静听默认显示「已播放时间」，点一下时间才切成剩余时间
      showRemaining: false,
      sidebarCollapsed: false,
    };
    this.audio = new AudioEngine();
    // 本地默认播放列表：music/index.json + 用户从磁盘添加的文件；在线音乐：music-stores.json 注册的多个音乐仓。
    // 两套队列分开保存，播放时只切换 playSource，互不混入对方的曲库；播放列表窗永远只展示本地默认播放列表。
    this.tracks = [];
    this.playSource = 'local';
    this.localIndex = -1;
    this.onlineIndex = -1;
    this.onlineCatalog = null;
    this.onlineCatalogPromise = null;
    this.onlineQueue = [];
    this.onlineQueueId = '';
    this.onlineQueueName = '';
    // 播放列表窗的多歌单（照 QYMusic 的 PlaylistStore）：默认列表始终存在；每个在线音乐仓
    // 在第一次播放时登记为独立歌单，与默认本地列表并列，互不混入曲目。
    this.playlistViews = { default: { id: 'default', name: '默认列表', kind: 'local' } };
    this.playlistOrder = ['default'];
    this.playlistViewId = 'default';
    this.viewScrolls = { default: 0 };
    this.selection = new Set();
    this.lyricLines = [];
    this.lyricIndex = -1;
    this.lyricOffset = 0;
    this.lyricScroll = null;
    this.lyricToken = 0;
    this.lyricCache = new Map();
    this.positions = {};
    this.panels = {};
    // 拆分窗口：每个面板（主窗 / 歌词秀 / 播放列表 / 均衡器）各占一个外壳窗口和一块画布，
    // targets[key] = { key, canvas, stage, renderer, view }，pointer 事件用 this.cur 区分来源。
    this.targets = {};
    this.cur = null;
    // 被用户手动拖过的窗口不再参与「竖排自动重排」，否则每帧都会把拖走的窗口拽回来
    this.detached = new Set();
    // 视口就是浏览器窗口：画布铺满 stage，view 只是「窗口坐标 → 屏幕」的取景框。
    // camera 一旦有值就钉住不动（拖过窗口之后不再重新居中），否则窗口一移动、
    // 取景框跟着重算，画布尺寸和位置一起变，看上去所有窗口都在跟着动。
    this.view = { x0: 0, y0: 0, w: 320, h: 240 };
    this.stageSize = { w: 0, h: 0 };
    this.camera = null;
    this.hits = [];
    this.pointer = { x: 0, y: 0, hoverTag: null, pressedTag: null, dragging: false, drag: null, hoverRow: null, down: null };
    this.clock = 0;
    this.trackSeq = 1;
    this.skinList = [];
    this.pendingLrc = new Map();
    this.lastClick = { index: -1, at: 0 };
    // 卸载时统一回收：全局事件、ResizeObserver、定时器、音频图、ObjectURL
    this.disposers = [];
    this.objectUrls = new Set();
    this.lastRenderAt = 0;
    this._titleKey = '';
    this._deskLyricText = null;
    // ?debug=1 时把播放状态写到 canvas.dataset，方便无头环境下核对
    this.debug = new URLSearchParams(location.search).has('debug');
    this.settings = {};
    this.tracksVersion = 0;
    // 刷新恢复：加载音频后等 loadedmetadata 再跳进度/继续播放；避免在元数据未就绪时丢 currentTime。
    this._pendingStart = null;
    this._ready = false;
    this._lastTimePersist = 0;
  }

  // 当前播放队列：本地音乐与在线歌单互不混合，播放控制/播放列表窗统一读这里。
  get queue() {
    return this.playSource === 'online' ? this.onlineQueue : this.tracks;
  }

  get currentTrack() {
    return this.queue[this.state.currentIndex] || null;
  }

  // 当前播放队列对应的歌单 id（默认本地列表 / 某个在线仓）。
  get activeQueueViewId() {
    return this.playSource === 'online' ? `online:${this.onlineQueueId}` : 'default';
  }

  // 播放列表窗当前展示的曲目：默认列表直接引用 this.tracks，在线歌单用各自独立快照。
  get playlistViewTracks() {
    const view = this.playlistViews[this.playlistViewId];
    if (view && view.kind === 'online') return view.tracks || [];
    return this.tracks;
  }

  // 列表窗里高亮的“正在播放”行：只有正在查看的歌单就是当前播放队列时才亮。
  isViewTrackPlaying(index) {
    return this.playlistViewId === this.activeQueueViewId && index === this.state.currentIndex;
  }

  setViewScroll(value) {
    const n = Math.max(0, Math.floor(Number(value) || 0));
    this.viewScrolls[this.playlistViewId] = n;
    this.state.scroll = n;
  }

  // 切换列表窗当前显示的歌单（不打断正在播放的音乐；双击曲目才播放该歌单）。
  showPlaylistView(id, opts = {}) {
    if (!this.playlistViews[id]) return false;
    const changed = this.playlistViewId !== id;
    this.playlistViewId = id;
    if (changed || opts.force) {
      this.selection.clear();
      this.selAnchor = null;
      this.pointer.hoverRow = null;
    }
    const tracks = this.playlistViewTracks;
    this.state.scroll = clamp(
      Math.floor(Number(this.viewScrolls[id]) || 0),
      0, Math.max(0, tracks.length - 1),
    );
    if (!opts.silent) this.persistSoon();
    return changed;
  }

  // 在线仓库的长名称在左侧歌单里缩短显示；未知仓库也按常见后缀压缩到 6 字以内。
  shortOnlinePlaylistName(pl) {
    const fixed = {
      all: '全部在线',
      'store:hk-male': '香港男声',
      'store:hk-female': '香港女声',
      'store:hk-group': '港乐组合',
      'store:tw-male': '宝岛男声',
      'store:tw-female': '宝岛女声',
      'store:tw-group': '宝岛组合',
    };
    if (pl && fixed[pl.id]) return fixed[pl.id];
    const raw = String((pl && pl.name) || '').trim();
    const trimmed = raw.replace(/[（(].*?[)）]/g, '').replace(/经典金曲|怀旧金曲|金曲|对唱|·/g, '').trim();
    return (trimmed || raw || '在线歌单').slice(0, 6);
  }

  // 把在线音乐仓登记为独立歌单（已存在则刷新曲目），并排在默认列表后面。
  ensureOnlinePlaylist(pl, opts = {}) {
    if (!pl || !pl.id) return null;
    const key = `online:${pl.id}`;
    const existed = !!this.playlistViews[key];
    this.playlistViews[key] = {
      id: key,
      name: this.shortOnlinePlaylistName(pl),
      kind: 'online',
      playlistId: pl.id,
      sourceName: pl.name || '',
      tracks: Array.isArray(pl.tracks) ? pl.tracks.slice() : [],
    };
    if (!existed) {
      // 追加在末尾，刷新恢复按 onlinePlaylistIds 原顺序重建时不会颠倒
      this.playlistOrder.push(key);
    }
    if (!existed && !opts.silent) this.persistSoon();
    return key;
  }

  // 刷新恢复：按上次保存的歌单顺序，从已加载的在线目录重建各仓库歌单。
  restoreOnlinePlaylists(catalog, ids) {
    if (!catalog) return;
    const wanted = Array.isArray(ids) ? ids.filter((id) => typeof id === 'string' && id.startsWith('online:')) : [];
    for (const key of wanted) {
      const pid = key.slice(7);
      const pl = catalog.playlists.find((p) => p.id === pid);
      if (pl) this.ensureOnlinePlaylist(pl, { silent: true });
    }
  }

  switchPlaySource(source) {
    const next = source === 'online' ? 'online' : 'local';
    if (this.playSource === next) return;
    if (this.playSource === 'local') this.localIndex = this.state.currentIndex;
    else this.onlineIndex = this.state.currentIndex;
    this.playSource = next;
    this.state.currentIndex = next === 'online' ? this.onlineIndex : this.localIndex;
    // 播放来源切换时，播放列表窗跟着切到对应歌单（默认列表或对应在线仓库）。
    const viewId = this.activeQueueViewId;
    if (this.playlistViews[viewId]) this.showPlaylistView(viewId, { silent: true });
    else this.state.scroll = 0;
    this.selection.clear();
    this._titleKey = '';
    this.syncMediaSession();
  }

  // 默认本地列表才允许增删/排序；在线仓库歌单由音乐窗统一管理，保持只读。
  requireLocalPlaylistView() {
    if (this.playlistViewId === 'default') return true;
    const view = this.playlistViews[this.playlistViewId];
    this.showToast(`「${(view && view.name) || '在线歌单'}」来自音乐窗，请切回默认列表再操作`);
    return false;
  }

  // 注册可回收的监听器：窗口关掉后这些全局监听不会再被触发，
  // 以前它们都留在 window/document 上，每开关一次播放器就多一套（键盘按一下暂停两次）。
  listen(target, type, handler, options) {
    target.addEventListener(type, handler, options);
    this.disposers.push(() => target.removeEventListener(type, handler, options));
    return () => target.removeEventListener(type, handler, options);
  }

  trackObjectUrl(file) {
    const url = URL.createObjectURL(file);
    this.objectUrls.add(url);
    return url;
  }

  revokeObjectUrl(url) {
    if (!url) return;
    try { URL.revokeObjectURL(url); } catch { /* ignore */ }
    this.objectUrls.delete(url);
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    clearTimeout(this.moveRafTimer);
    clearTimeout(this.hiddenTimer);
    this.hiddenTimer = 0;
    clearTimeout(this._persistTimer);
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
    this.resizeObserver?.disconnect();
    for (const off of this.disposers.splice(0)) {
      try { off(); } catch { /* ignore */ }
    }
    this.menu = null;
    this.menuLayer?.remove();
    this.filePicker?.remove();
    // 桌面歌词是独立于窗口的浮层，不 dispose 会跟着页面一直留着（还带一串监听器）
    this.deskLyric?.dispose();
    this.deskLyric = null;
    for (const url of [...this.objectUrls]) this.revokeObjectUrl(url);
    for (const track of this.tracks) {
      if (track.objectUrl) { this.revokeObjectUrl(track.objectUrl); track.objectUrl = null; }
    }
    this.audio?.destroy();
    this.lyricCache.clear();
  }

  async init() {
    this.stage = this.host.querySelector('.player-stage');
    this.canvas = this.host.querySelector('.player-canvas');
    if (!this.stage || !this.canvas) throw new Error('播放器宿主缺少 stage/canvas');
    this.deskLyricNode = document.getElementById('desktop-lyric');
    // 右键菜单画在铺满视口的独立画布上：菜单本来就允许超出窗口边界，
    // 挂在窗口里反而会被客户区裁掉。
    this.menuLayer = document.createElement('canvas');
    this.menuLayer.className = 'player-menu-layer';
    // 同一页面里可能残留上一个实例的遮罩（曾经开过菜单就关掉窗口），先清干净
    document.querySelectorAll('.player-menu-layer').forEach((n) => n.remove());
    document.body.append(this.menuLayer);
    this.menuCtx = this.menuLayer.getContext('2d');

    // 文件选择器挂在 body 上：窗口销毁时不能只留一个全局 input（会随开关次数累积）。
    this.filePicker = document.createElement('input');
    this.filePicker.id = 'player-file-picker';
    this.filePicker.type = 'file';
    this.filePicker.multiple = true;
    this.filePicker.accept = 'audio/*,.mp3,.flac,.wav,.ogg,.m4a,.aac,.opus,.lrc';
    this.filePicker.hidden = true;
    document.body.append(this.filePicker);

    this.measureStage();
    this.attachTarget('main', this.canvas, this.stage);
    this.renderer = this.targets.main.renderer;
    this.settings = loadSettings();
    const savedSiteTracks = Array.isArray(this.settings.siteTracks) ? this.settings.siteTracks.slice() : [];
    const savedMode = Number(this.settings.playMode);
    // 默认所有主子窗体都打开、启动时自动显示音乐窗；用户显式关掉后仍按存档恢复。
    const defaultBrowserAutoStart = this.settings.browserAutoStart !== false;
    const savedVisibility = ['showList', 'showEq', 'showLyric'].some((k) => typeof this.settings[k] === 'boolean');
    Object.assign(this.state, {
      zoom: clamp(Number(this.settings.zoom) || 1, 0.5, 2),
      showList: this.settings.showList !== false,
      showEq: this.settings.showEq !== false,
      showLyric: this.settings.showLyric !== false,
      showBrowser: this.settings.showBrowser != null ? this.settings.showBrowser === true : defaultBrowserAutoStart,
      browserTab: Number(this.settings.browserTab) === 1 ? 1 : 0,
      browserAutoStart: defaultBrowserAutoStart,
      compact: !!this.settings.compact,
      visualMode: this.settings.visualMode != null ? this.settings.visualMode : null,
      wide: this.settings.wide != null ? this.settings.wide : null,
      blur: this.settings.blur != null ? this.settings.blur : null,
      // 存档里的 playMode 可能是越界值（手改 localStorage / 旧版本枚举变了）
      playMode: Number.isInteger(savedMode) && savedMode >= 0 && savedMode < PLAY_MODES.length ? savedMode : 0,
      onTop: this.settings.onTop === true,
      deskLyric: this.settings.deskLyric === true,
      showRemaining: this.settings.showRemaining === true,
      sidebarCollapsed: this.settings.sidebarCollapsed === true,
    });
    // 桌面歌词的显示参数（字号/行数/卡拉OK/锁定/置顶/位置）都由视图自己持有，
    // 这里只把存档塞回 settings，视图创建时自然读到。
    this.deskLyricSettings = {
      font: clamp(Number(this.settings.deskLyricFont) || 28, 14, 56),
      lines: this.settings.deskLyricLines === 2 ? 2 : 1,
      karaoke: this.settings.deskLyricKaraoke !== false,
      lock: !!this.settings.deskLyricLock,
      onTop: this.settings.deskLyricOnTop !== false,
      box: this.settings.deskLyricBox || null,
    };
    Object.assign(this.settings, {
      deskLyricFont: this.deskLyricSettings.font,
      deskLyricLines: this.deskLyricSettings.lines,
      deskLyricKaraoke: this.deskLyricSettings.karaoke,
      deskLyricLock: this.deskLyricSettings.lock,
      deskLyricOnTop: this.deskLyricSettings.onTop,
      deskLyricBox: this.deskLyricSettings.box,
    });
    this.lyricOffset = Number(this.settings.lyricOffset) || 0;
    // 音量/EQ 这些以前根本不落盘，重开一次全归零
    this.audio.setVolume(Number.isFinite(Number(this.settings.volume)) ? Number(this.settings.volume) : 80);
    if (this.settings.muted) this.audio.setMuted(true);
    if (Array.isArray(this.settings.eqBands) && this.settings.eqBands.length === 10) {
      this.audio.setBands(this.settings.eqBands);
      this.audio.setPreamp(Number(this.settings.preamp) || 0);
      this.audio.setBalance(Number(this.settings.balance) || 0);
      this.audio.setSurround(Number(this.settings.surround) || 0);
      this.state.activePreset = this.settings.activePreset || null;
    }
    this.bindUI();
    this.bindAudio();
    this.bindPointer();
    this.bindDrop();
    this.bindKeys();
    // 刷新/关页面前同步落盘：当前歌曲、播放进度、在线歌单与播放状态。
    this.listen(window, 'pagehide', () => this.persist());
    this.listen(window, 'beforeunload', () => this.persist());
    this.listen(document, 'visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.persist();
    });

    this.resizeObserver = new ResizeObserver(() => this.onHostResize());
    this.resizeObserver.observe(this.stage);

    try {
      // 纯静态部署：皮肤列表来自构建脚本生成的 skins/index.json，不再依赖 /api/skins。
      const res = await fetch('skins/index.json', { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      this.skinList = Array.isArray(data.skins) ? data.skins : [];
    } catch {
      this.showToast('皮肤索引读取失败，请先运行 npm run prepare:static');
      this.skinList = [];
    }

    const want = this.opts.skin
      || (this.settings.skinId && this.skinList.some((s) => s.id === this.settings.skinId) ? this.settings.skinId : null)
      // 首次进入优先用素材最小的 _Classic，秒开；大皮肤留给用户自己挑
      || (this.skinList.find((s) => s.id === '_Classic') || {}).id
      || (this.skinList[0] || {}).id;
    // 只有「原样恢复上次用的皮肤」才保留用户开关；?skin= 指定或换了皮肤时按清单重新定开窗状态
    const restoring = !this.opts.skin && this.settings.skinId === want;
    if (want) await this.setSkin(want, true, restoring);
    // 首次使用不跟随皮肤清单隐藏面板：默认主窗 + 播放列表 + 歌词秀 + 均衡器 + 音乐窗全开。
    if (!savedVisibility) {
      this.state.showList = true;
      this.state.showEq = true;
      this.state.showLyric = true;
    }
    // 本地文件刷新后拿不到句柄，但服务器曲库只有 URL，可以原样恢复
    if (!this.tracks.length && savedSiteTracks.length) {
      this.tracks = savedSiteTracks.map((t) => ({ id: this.trackSeq++, file: null, ...t }));
    }
    await this.loadSiteTracks({ quiet: true });
    if (this.tracks.length) {
      const wantIndex = Number.isInteger(this.settings.currentIndex) && this.settings.currentIndex >= 0
        && this.settings.currentIndex < this.tracks.length ? this.settings.currentIndex : 0;
      this.state.currentIndex = wantIndex;
      this.localIndex = wantIndex;
      this.state.scroll = clamp(this.settings.scroll || 0, 0, Math.max(0, this.tracks.length - 1));
      this.loadLyrics(this.tracks[wantIndex]);
      this.primeDuration();
      this.prefetchNeighbors(wantIndex);
    }
    // 本地默认歌单的滚动位置先记下来
    this.viewScrolls.default = clamp(Number(this.settings.scroll) || 0, 0, Math.max(0, this.tracks.length - 1));
    this.state.scroll = this.viewScrolls.default;
    this.sidebarScroll = Math.max(0, Math.floor(Number(this.settings.sidebarScroll) || 0));
    const savedScrolls = this.settings.playlistScrolls && typeof this.settings.playlistScrolls === 'object'
      ? this.settings.playlistScrolls : {};
    for (const [key, val] of Object.entries(savedScrolls)) {
      if (key === 'default' || (typeof key === 'string' && key.startsWith('online:'))) {
        this.viewScrolls[key] = Math.max(0, Math.floor(Number(val) || 0));
      }
    }
    // 在线音乐：上次在音乐窗里播的歌单/歌曲要原地恢复，包括「全部在线音乐」和各仓库歌单。
    let restoredOnline = false;
    if (!this.opts.initialTrack && this.settings.playSource === 'online') {
      try {
        const cat = await this.loadOnlineCatalog();
        const wantPlaylist = String(this.settings.onlineQueueId || this.settings.onlinePlaylistId || '');
        const pl = cat.playlists.find((p) => p.id === wantPlaylist) || null;
        if (pl && pl.tracks.length) {
          // 先不改 playlistOrder：等后面 restoreOnlinePlaylists 按保存顺序统一重建，避免顺序倒置
          this.onlineQueue = pl.tracks.slice();
          this.onlineQueueId = pl.id;
          this.onlineQueueName = pl.name;
          let idx = this.settings.onlineTrackId ? pl.tracks.findIndex((t) => t.id === this.settings.onlineTrackId) : -1;
          if (idx < 0) idx = Number.isInteger(this.settings.onlineIndex) ? clamp(this.settings.onlineIndex, 0, pl.tracks.length - 1) : 0;
          if (this.playSource !== 'online') this.switchPlaySource('online');
          else this.showPlaylistView(this.activeQueueViewId, { silent: true, force: true });
          this.onlineIndex = idx;
          this.state.currentIndex = idx;
          this.viewScrolls[this.activeQueueViewId] = clamp(
            Number(savedScrolls[this.activeQueueViewId] ?? this.settings.onlineScroll) || 0,
            0, Math.max(0, this.onlineQueue.length - 1),
          );
          this.state.scroll = this.viewScrolls[this.activeQueueViewId];
          this.settings.onlinePlaylistId = this.settings.onlinePlaylistId || pl.id;
          this.loadLyrics(this.onlineQueue[idx]);
          restoredOnline = true;
        }
      } catch (err) {
        console.warn('[player] 恢复在线歌单失败，回退本地列表', err);
      }
    }
    if (!restoredOnline) this.playSource = 'local';

    // 播放列表窗多歌单恢复：重建上次已加载过的在线仓库歌单，并恢复正在查看的歌单。
    const savedOnlineIds = Array.isArray(this.settings.onlinePlaylistIds)
      ? this.settings.onlinePlaylistIds.filter((id) => typeof id === 'string' && id.startsWith('online:')) : [];
    const rawSavedViewId = typeof this.settings.playlistViewId === 'string' ? this.settings.playlistViewId : '';
    const savedViewId = rawSavedViewId || 'default';
    const needCatalog = !this.opts.initialTrack && (savedOnlineIds.length > 0 || savedViewId.startsWith('online:'));
    if (!this.onlineCatalog && needCatalog) {
      try { await this.loadOnlineCatalog(); } catch (err) { console.warn('[player] 加载在线歌单列表失败', err); }
    }
    if (this.onlineCatalog) {
      const ids = savedOnlineIds.slice();
      if (restoredOnline && this.onlineQueueId) ids.push(`online:${this.onlineQueueId}`);
      this.restoreOnlinePlaylists(this.onlineCatalog, ids);
    }
    if (rawSavedViewId && this.playlistViews[rawSavedViewId]) this.playlistViewId = rawSavedViewId;
    else if (restoredOnline && this.playlistViews[this.activeQueueViewId]) this.playlistViewId = this.activeQueueViewId;
    else this.playlistViewId = 'default';
    this.state.scroll = clamp(
      Math.floor(Number(this.viewScrolls[this.playlistViewId]) || 0),
      0, Math.max(0, this.playlistViewTracks.length - 1),
    );
    // 外壳传进来的「双击某首歌」优先；否则按上次的播放进度/播放状态恢复（暂停状态不会自动出声）。
    const savedTime = Math.max(0, Number(this.settings.currentTime) || 0);
    const savedPlaying = this.settings.wasPlaying === true;
    const hadPlayback = !this.opts.initialTrack
      && (this.settings.playbackLoaded === true || savedTime > 0.05 || savedPlaying);
    if (this.opts.initialTrack) this.playExternal(this.opts.initialTrack);
    else if (this.currentTrack) {
      // 有播放存档时按上次进度/暂停状态恢复；首次进入没有存档则默认从当前曲目自动播放。
      this.playIndex(this.state.currentIndex, {
        startAt: hadPlayback ? savedTime : 0,
        autoplay: hadPlayback ? savedPlaying : true,
        defer: true,
        restore: true,
      });
    }
    this._ready = true;
    this.applyOnTop();
    // 上次退出时桌面歌词是开着的，这里按存档重建（位置/字号/锁定状态都还原）
    if (this.state.deskLyric) this.toggleDeskLyric(true);
    this.persist();
    this.notifyTitle();
    this.ensureTicker();
    requestAnimationFrame((t) => this.loop(t));
  }

  // 提前探测相邻曲目的时长，列表里的时间列才不会等半天才显示
  prefetchNeighbors(index) {
    const list = [this.tracks[index - 1], this.tracks[index + 1]].filter(Boolean);
    for (const track of list) this.probeTrack(track);
  }

  // 置顶：外壳没有「always on top」能力时，用最高 z-index 顶住。
  applyOnTop() {
    if (!this.opts.setOnTop) return;
    this.opts.setOnTop(!!this.state.onTop);
  }

  // 迷你条右侧的歌词条宽度（照客户端 QYMusic app.cpp::MiniLyricStripWidth）：
  // 迷你模式下开着「歌词秀」才有；宽度按迷你条高度的 7.9 倍算，夹在 150~210 之间。
  // 这块是皮肤贴图之外多出来的，窗口必须跟着加宽，皮肤底板只铺在原来的迷你条宽度里。
  miniLyricStripWidth() {
    if (!this.state.compact || !this.state.showLyric) return 0;
    const layout = this.skin && this.skin.layout('mini');
    if (!layout || !(layout.height > 0)) return 0;
    const h = Math.max(20, layout.height);
    return clamp(Math.round(h * 7.9), 150, 210);
  }

  // 主窗口尺寸：只装播放器面板自己（拆分后别的面板各有各的窗口）
  preferredSize() {
    this.computeView();
    let panel = this.state.compact ? this.panels.mini : this.panels.player;
    if (!panel) return null;
    let strip = 0;
    if (this.state.compact) {
      if (this.skin?.layout('mini')) {
        strip = this.miniLyricStripWidth();
      } else {
        const ps = this.nativeSize('player');
        if (ps) panel = { w: ps.w, h: ps.h };
      }
    }
    const zoom = this.state.zoom || 1;
    return {
      w: Math.max(40, Math.ceil((panel.w + strip) * zoom)),
      h: Math.max(16, Math.ceil(panel.h * zoom)),
    };
  }

  // 面板显隐 / 缩放一变：主窗口尺寸 + 子窗口增删都交给外壳同步
  refit() {
    this.releaseCamera();
    const size = this.preferredSize();
    this.opts.onSkinChange?.(size);
    this.opts.syncPanels?.();
    if (this.browserView) {
      this.browserView.syncLayout();
      this.browserView.refresh();
    }
    return size;
  }

  // 外壳视角的开关：窗口失焦时不抢键盘，窗口最小化时不空转重绘
  setActive(active) {
    this.active = !!active;
    if (!this.active) this.closeMenu();
  }

  setVisible(visible) {
    this.visible = !!visible;
    if (this.visible) {
      // 切回可见时必须停掉隐藏态的定时推进，否则两条循环会一起跑
      clearTimeout(this.hiddenTimer);
      this.hiddenTimer = 0;
      if (!this.rafId) this.loop(performance.now());
    }
  }

  // 歌词换行判定（窗口可见/隐藏共用一份，避免两处时间轴算错）
  syncLyricIndex() {
    if (!this.skin) return;
    const time = this.audio.position + (this.lyricOffset || 0);
    const next = lyricIndexAt(this.lyricLines, time);
    if (next !== this.lyricIndex) {
      this.lyricIndex = next;
      // 换行时清掉缓存的桌面歌词文本，否则暂停状态下的桌面歌词不会更新
      this._deskLyricText = null;
    }
  }

  // 有些环境（后台标签、无头截图）里 rAF 只在合成时触发，循环会看起来"冻住"。
  // 这里挂一个看门狗：超过 320ms 没出帧就手动补一帧，保证窗口一出现就有画面。
  ensureTicker() {
    if (this.ticker) return;
    this.ticker = setInterval(() => {
      if (this.destroyed || !this.skin) return;
      if (!this.visible) {
        // 窗口关掉了：桌面歌词仍要动，rAF 断了就手动续上
        if (this.state.deskLyric && this.deskLyric && !this.rafId && !this.hiddenTimer) this.loop(performance.now());
        return;
      }
      if (performance.now() - (this.lastFrame || 0) <= 320) return;
      // 只补一帧：先清掉可能在排队的 rAF，再手动跑一轮，避免两条循环并行
      if (this.rafId) { cancelAnimationFrame(this.rafId); this.rafId = 0; }
      this.loop(performance.now());
    }, 320);
  }

  notifyTitle() {
    const track = this.currentTrack;
    // 窗口标题只报「程序名 - 曲名」，不把「艺术家 - 曲名」整串再叠一遍。
    this.onTitle?.(track ? `千千静听 - ${track.title}` : '千千静听');
  }

  // 系统级媒体控制（蓝牙耳机、键盘多媒体键、锁屏控件）走 MediaSession；
  // 以前完全没接，网页版在系统播放器面板里是"不存在"的。
  syncMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const track = this.currentTrack;
    try {
      if (!track) {
        navigator.mediaSession.metadata = null;
        return;
      }
      const artwork = [16, 32, 48].map((size) => ({
        src: new URL(`icons/xp/${size}/ttplayer.png`, location.href).href,
        sizes: `${size}x${size}`,
        type: 'image/png',
      }));
      navigator.mediaSession.metadata = new window.MediaMetadata({
        title: track.title || '未知曲目',
        artist: track.artist || '未知艺术家',
        album: track.album || '千千静听',
        artwork,
      });
    } catch { /* 浏览器不支持 MediaMetadata 时忽略 */ }
  }

  bindMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const handlers = {
      play: () => this.toggle(),
      pause: () => this.toggle(),
      previoustrack: () => this.prevTrack(),
      nexttrack: () => this.nextTrack(),
      stop: () => this.stop(),
      seekbackward: () => this.audio.seek(this.audio.position - 5),
      seekforward: () => this.audio.seek(this.audio.position + 5),
      seekto: (details) => { if (details && details.seekTime != null) this.audio.seek(details.seekTime); },
    };
    for (const [name, handler] of Object.entries(handlers)) {
      try { navigator.mediaSession.setActionHandler(name, handler); } catch { /* 该动作不支持 */ }
    }
  }

  /** 从资源管理器 / 桌面曲库双击进来的曲目。 */
  playExternal(track) {
    if (!track) return;
    this.switchPlaySource('local');
    const url = track.url;
    let target = this.tracks.find((t) => t.url === url);
    if (!target) {
      target = {
        id: this.trackSeq++,
        stem: (track.title || track.name || '').toLowerCase(),
        title: track.title || track.name || url.split('/').pop(),
        artist: track.artist || '',
        duration: 0,
        ext: (url.split('.').pop() || 'mp3').toLowerCase(),
        size: track.size || 0,
        url,
        lrcUrl: track.lrc || track.lrcUrl || null,
      };
      this.tracks.push(target);
      this.probeTrack(target);
    }
    this.playIndex(this.tracks.indexOf(target));
    this.persist();
  }

  // ---------------------------------------------------------------- 皮肤
  async setSkin(id, quiet, restoring = quiet) {
    if (!id) return;
    // 连续点两套皮肤时后发的请求可能先回来：只认最后一次请求的结果。
    const token = (this._skinToken = (this._skinToken || 0) + 1);
    try {
      const skin = await SkinModel.load(id);
      if (token !== this._skinToken) return;
      this.skin = skin;
      this.settings.skinId = id;
      this.persist();
      if (this.state.visualMode == null) {
        this.state.visualMode = Math.min(2, skin.visual.type != null ? skin.visual.type : 0);
      }
      if (this.state.wide == null) this.state.wide = !!skin.visual.wide;
      if (this.state.blur == null) this.state.blur = skin.visual.blur !== false;
      this.resetLayout();
      // 桌面歌词的工具条整条都来自这套皮肤的 <desklrc_bar>：换皮必须重建
      this.deskLyric?.setSkin(skin);
      // 清单里的 *Visible 是「这套皮肤的默认开窗状态」（客户端 skin.cpp 切肤时照它设一遍），
      // 只有恢复上次皮肤时不覆盖，否则用户自己调过的开关每次重启都会被皮肤改回去。
      if (!restoring) this.applyManifestVisibility();
      // 开机沿用上次皮肤时不报一遍，免得每次打开都闪一条提示
      if (!quiet) this.showToast(`皮肤：${skin.name}`);
      // 换皮肤后面板尺寸会变，通知外壳把主窗口和子窗口都重新对齐
      this.refit();
    } catch (err) {
      if (token !== this._skinToken) return;
      this.showToast('皮肤加载失败：' + (err && err.message ? err.message : err));
    }
  }

  // 迷你条尺寸来自 <mini_window position>（383×25 这种细长条），比播放器面板窄/宽都有可能，
  // 所以进/出迷你模式必须把外壳窗口一起改尺寸，否则画布留在播放器的宽度上，
  // 迷你条右侧（标题滚动区、音量、频谱）会被裁掉。
  setCompact(on) {
    const next = !!on;
    if (this.state.compact === next) {
      this.persist();
      return;
    }
    this.state.compact = next;
    this.persist();
    this.refit();
  }

  // .skn.xml 里的 EqualizerVisible / PlayListVisible / LyricVisible 之前一直没人消费，
  // 导致 WMP10、orange 这类「均衡器默认打开」的皮肤在网页版里永远是关着的。
  applyManifestVisibility() {
    const rects = this.skin && this.skin.windowRects;
    const visible = rects && rects.visible;
    if (!visible) return;
    if (typeof visible.eq === 'boolean') this.state.showEq = visible.eq;
    if (typeof visible.playlist === 'boolean') this.state.showList = visible.playlist;
    if (typeof visible.lyric === 'boolean') this.state.showLyric = visible.lyric;
  }

  // 原生窗口尺寸照客户端 app.cpp::NativePanelSize：先在 .skn.xml 的 <xxx_window position>
  // 里找，其次用 Skin.xml 里窗口标签自己的 position 矩形；贴图尺寸只是九宫格的源尺寸，
  // 不能直接当窗宽窗高（Let's Seven 歌词窗贴图 322x156、position 却是 322x202）。
  // 声明宽不到贴图宽的三分之一时判定这条矩形写坏了（~TimesTrain 那种 right=10），退回贴图。
  nativeSize(key) {
    const layout = this.skin && this.skin.layout(key);
    if (!layout) return null;
    const bw = layout.width;
    const bh = layout.height;
    // 迷你条是个特例：客户端 MiniPanelSize 只看 mini_window 的贴图（还多含一条歌词条），
    // 不认 position —— 有 5 套皮肤顺手在里面写了 position。
    if (key === 'mini') return { w: bw, h: bh };
    const manifest = this.skin.windowRects && this.skin.windowRects[key];
    if (manifest && manifest.width > 0 && manifest.height > 0) {
      return { w: manifest.width, h: manifest.height };
    }
    const declared = layout.declared;
    if (declared && declared.width > 0 && declared.height > 0) {
      let w = declared.width;
      let h = declared.height;
      if (bw > 0 && w * 3 < bw) w = bw;
      if (bh > 0 && h * 3 < bh) h = bh;
      return { w, h };
    }
    return { w: bw, h: bh };
  }

  resetLayout() {
    if (!this.skin) return;
    this.releaseCamera();
    // 换皮肤等于换摆位基准，手动拖开的窗口全部归位
    this.detached.clear();
    const size = {};
    for (const key of ['player', 'playlist', 'eq', 'lyric']) {
      const s = this.nativeSize(key);
      if (s && s.w > 0 && s.h > 0) size[key] = s;
    }
    if (!size.player) return;
    const rectOf = (key) => {
      const fromManifest = this.skin.windowRects && this.skin.windowRects[key];
      if (fromManifest && fromManifest.width > 0) return fromManifest;
      const layout = this.skin.layout(key);
      const d = layout && layout.declared;
      if (d && d.width > 0) return d;
      return null;
    };
    const playerRect = rectOf('player');
    const pos = { player: { x: 0, y: 0, w: size.player.w, h: size.player.h } };
    const items = [];
    for (const key of ['eq', 'playlist', 'lyric']) {
      if (!size[key]) continue;
      const r = rectOf(key);
      // 绝大多数皮肤没给 player 写 position，只给播放器贴图尺寸。以前这种情况整组回退成
      // 「dx=0、dy=null」，于是 536×330 那张「主窗+列表 | 歌词+均衡器」的 2×2 排布被压成
      // 单列 268×495：歌词窗被拉到列表下面，均衡器正好落在列表那一格上（一开就盖住列表、
      // 连点击都被抢走）。播放器没有 position 就按 (0,0) 算，其它面板照 Skin.xml 自己的
      // left/top 摆，「在播放器右边还是下面」这个判断才成立。
      const sane = r && r.width > 0 && r.height > 0;
      if (sane) {
        // 偏移量才是要校验的东西：Skin.xml 里的窗口坐标是画布绝对坐标（orange 的播放器就在
        // left=4008），按绝对值卡上限会把正常皮肤判成脏数据、又退化成单列。
        const dx = r.left - (playerRect ? playerRect.left : 0);
        const dy = r.top - (playerRect ? playerRect.top : 0);
        if (Math.abs(dx) < 4000 && Math.abs(dy) < 4000) {
          items.push({ key, dx, dy });
          continue;
        }
      }
      items.push({ key, dx: 0, dy: null });
    }
    // 客户端 LayoutPanelsFromSkin：按"在播放器右边还是下面"分两列，列内首尾相接，
    // 每块用自己配置的宽高，所以拉长的列表窗不会和后一块压在一起。
    const nativeW = size.player.w;
    items.sort((a, b) => {
      const ca = a.dx > nativeW / 2 ? 1 : 0;
      const cb = b.dx > nativeW / 2 ? 1 : 0;
      if (ca !== cb) return ca - cb;
      return (a.dy == null ? 1e6 : a.dy) - (b.dy == null ? 1e6 : b.dy);
    });
    // 竖排一列（播放器正下方）：直接从播放器下沿开始首尾相接。
    // 不能照抄清单里的绝对 top —— 那样会把「均衡器那一格」的空位留在播放器和
    // 播放列表之间，看起来像断了 200px（皮肤清单是按全窗口都在排的）。
    const cursor = [size.player.h, 0];
    const started = [true, false];
    for (const it of items) {
      const s = size[it.key];
      const col = it.dx > nativeW / 2 ? 1 : 0;
      const x = it.dx;
      const y = started[col] ? cursor[col] : (it.dy == null ? 0 : Math.max(0, it.dy));
      pos[it.key] = { x, y, w: s.w, h: s.h };
      started[col] = true;
      cursor[col] = y + s.h;
    }
    // 归一化到左上角，避免清单里的绝对坐标把画布撑出空白
    let minX = Infinity, minY = Infinity;
    for (const p of Object.values(pos)) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); }
    if (!Number.isFinite(minX)) { minX = 0; minY = 0; }
    for (const p of Object.values(pos)) { p.x -= minX; p.y -= minY; }
    this.positions = pos;
    // 拆分窗口后「摆位」由外壳的各个窗口自己记：换肤 / 恢复默认布局时让外壳把窗口归位
    this.opts.onLayoutReset?.();
  }

  // 用户拖出来的摆位按皮肤记下来（只记相对播放器的偏移，尺寸永远取皮肤配置），
  // 对应客户端 savedOff_ 的做法。
  savedLayouts() {
    try { return JSON.parse(localStorage.getItem(LAYOUT_KEY) || '{}') || {}; } catch { return {}; }
  }

  applySavedLayout() {
    const saved = this.savedLayouts()[this.settings.skinId];
    const base = this.positions && this.positions.player;
    if (!saved || !base) return;
    for (const [key, off] of Object.entries(saved)) {
      const p = this.positions[key];
      if (!p || !Array.isArray(off) || off.length !== 2) continue;
      if (!Number.isFinite(off[0]) || !Number.isFinite(off[1])) continue;
      p.x = base.x + off[0];
      p.y = base.y + off[1];
      // 记住「这个窗口是用户自己摆的」：自动竖排不能再改它的位置
      this.detached.add(key);
    }
  }

  saveLayout() {
    const base = this.positions && this.positions.player;
    if (!base) return;
    const all = this.savedLayouts();
    if (!this.detached.size) {
      delete all[this.settings.skinId];
      try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(all)); } catch { /* ignore */ }
      return;
    }
    const offs = {};
    for (const key of this.detached) {
      const p = this.positions[key];
      if (p) offs[key] = [Math.round(p.x - base.x), Math.round(p.y - base.y)];
    }
    all[this.settings.skinId] = offs;
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(all)); } catch { /* ignore */ }
  }

  clearSavedLayout() {
    const all = this.savedLayouts();
    delete all[this.settings.skinId];
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(all)); } catch { /* ignore */ }
  }

  measureStage() {
    if (!this.stage) return { w: 0, h: 0 };
    // 迷你条只有 25px 高，别用 160/240 的下限把取景框撑大，否则条子会被顶到画布外
    const w = this.stage.clientWidth;
    const h = this.stage.clientHeight;
    this.stageSize = { w: w > 0 ? w : 240, h: h > 0 ? h : 160 };
    return this.stageSize;
  }

  // ------------------------------------------------------------ 拆分窗口目标
  // 每块面板一个 target：自己的画布、自己的取景框、自己的热区表。
  // 主窗口画 player（或迷你条），歌词秀 / 播放列表 / 均衡器各是一个独立的外壳窗口。
  attachTarget(key, canvas, stage) {
    if (!canvas || !stage) return null;
    if (this.targets[key]) this.detachTarget(key);
    const t = { key, canvas, stage, view: { x0: 0, y0: 0, w: 1, h: 1 } };
    t.renderer = new Renderer(canvas, this);
    t.renderer.only = key;
    this.targets[key] = t;
    if (!this.cur) this.cur = t;
    // 每块画布各自注册一套指针事件：拖动子窗口时不能把主窗的命中表当成自己的
    this.listen(canvas, 'pointerdown', (e) => { this.cur = t; this.onPointerDown(e); });
    this.listen(canvas, 'pointermove', (e) => { this.cur = t; this.onPointerMove(e); });
    this.listen(window, 'pointerup', (e) => { if (this.cur === t) this.onPointerUp(e); });
    this.listen(window, 'pointercancel', () => { if (this.cur === t) this.onPointerCancel(); });
    this.listen(canvas, 'pointerleave', () => { this.pointer.hoverTag = null; this.pointer.hoverRow = null; });
    this.listen(canvas, 'wheel', (e) => { this.cur = t; this.onWheel(e); }, { passive: false });
    this.listen(canvas, 'dblclick', (e) => { this.cur = t; this.onDoubleClick(e); });
    this.listen(canvas, 'contextmenu', (e) => { this.cur = t; this.onContextMenu(e); });
    return t;
  }

  detachTarget(key) {
    const t = this.targets[key];
    if (!t) return;
    delete this.targets[key];
    if (key === 'browser') this.detachBrowserView();
    if (this.cur === t) this.cur = this.targets.main || Object.values(this.targets)[0] || null;
    if (this.pointer && this.pointer.drag && this.pointer.drag.target === t) {
      this.pointer.drag = null;
      this.pointer.dragging = false;
      this.draggingWindow = false;
    }
  }

  // ---------------------------------------------------------------- 音乐窗
  // 尺寸规则照参考客户端 ToggleMusicWindow：
  // 1) .skn.xml 的 BrowserWnd 优先；2) 皮肤 <browser_window> 整窗贴图尺寸；3) 内置 560×440。
  browserSize() {
    if (!this.skin) return null;
    const rect = this.skin.windowRects && this.skin.windowRects.browser;
    if (rect && rect.width > 40 && rect.height > 40) return { w: rect.width, h: rect.height };
    const layout = this.skin.layout('browser');
    if (layout) {
      const img = this.skin.image(layout.background);
      if (img && img.w > 40 && img.h > 40) return { w: img.w, h: img.h };
      if (layout.width > 40 && layout.height > 40) return { w: layout.width, h: layout.height };
    }
    return { w: 560, h: 440 };
  }

  // 这套皮肤有没有音乐窗整窗外壳贴图（没有就用内置深色版式，和参考客户端一致）。
  browserHasChrome() {
    const layout = this.skin && this.skin.layout('browser');
    return !!(layout && this.skin.image(layout.background));
  }

  // 内容页面放在皮肤 <browser> 矩形里；没有皮肤外壳时用内置版式的固定内边距。
  browserContentRect() {
    const b = this.browserSize();
    if (!b) return { x: 0, y: 0, w: 1, h: 1 };
    if (this.skin && this.browserHasChrome()) {
      const layout = this.skin.layout('browser');
      const el = this.skin.el(layout, 'browser');
      const img = this.skin.image(layout.background);
      if (el && el.rect) {
        const sw = (layout.width > 0 ? layout.width : img.w) || 1;
        const sh = (layout.height > 0 ? layout.height : img.h) || 1;
        const sx = b.w / sw;
        const sy = b.h / sh;
        const r = el.rect;
        return { x: r.left * sx, y: r.top * sy, w: r.width * sx, h: r.height * sy };
      }
    }
    return { x: 12, y: 36, w: Math.max(40, b.w - 24), h: Math.max(40, b.h - 46) };
  }

  attachBrowserView(host) {
    if (this.browserView) this.detachBrowserView();
    if (host) this.browserView = new BrowserView(this, host);
  }

  detachBrowserView() {
    if (this.browserView) {
      this.browserView.destroy();
      this.browserView = null;
    }
  }

  toggleBrowser(force) {
    const next = force != null ? !!force : !this.state.showBrowser;
    if (next === this.state.showBrowser && !(next && this.state.compact)) return;
    if (next && this.state.compact) this.state.compact = false;
    this.state.showBrowser = next;
    this.refit();
    this.persist();
  }

  // 面板尺寸（乘缩放），给外壳按面板逐个开窗用
  panelSize(key) {
    const zoom = this.state.zoom || 1;
    if (key === 'browser') {
      const b = this.browserSize();
      if (!b) return null;
      return { w: Math.max(240, Math.ceil(b.w * zoom)), h: Math.max(160, Math.ceil(b.h * zoom)) };
    }
    const pos = this.positions[key];
    if (!pos) return null;
    return { w: Math.max(40, Math.ceil(pos.w * zoom)), h: Math.max(16, Math.ceil(pos.h * zoom)) };
  }

  // 各子面板相对主窗口的默认偏移（来自皮肤 Skin.xml 的 2×2 摆位）
  panelOffset(key) {
    const base = this.positions.player;
    const p = this.positions[key];
    if (!base || !p) return { x: 0, y: 0 };
    return { x: p.x - base.x, y: p.y - base.y };
  }

  panelShown(key) {
    if (key === 'playlist') return !!this.state.showList;
    if (key === 'eq') return !!this.state.showEq;
    if (key === 'lyric') return !!this.state.showLyric;
    if (key === 'browser') return !!this.state.showBrowser;
    return true;
  }

  // 用户直接关掉某个子窗口 = 隐藏该面板
  hidePanelByWindow(key) {
    if (key === 'playlist') this.state.showList = false;
    else if (key === 'eq') this.state.showEq = false;
    else if (key === 'lyric') this.state.showLyric = false;
    else if (key === 'browser') this.state.showBrowser = false;
    else return;
    this.persist();
    this.refit();
  }

  measureTarget(t) {
    const w = t.stage.clientWidth;
    const h = t.stage.clientHeight;
    return { w: w > 0 ? w : (t.view.w || 1), h: h > 0 ? h : (t.view.h || 1) };
  }

  // 每帧：先把面板坐标写进 panels，再给每个 target 算出自己的取景框
  computeView() {
    if (!this.skin) return;
    const panels = {};
    for (const key of ['player', 'playlist', 'eq', 'lyric']) {
      const pos = this.positions[key];
      if (pos) panels[key] = { x: pos.x, y: pos.y, w: pos.w, h: pos.h };
    }
    if (this.state.compact) {
      const mini = this.nativeSize('mini');
      const base = panels.player || { x: 0, y: 0, w: this.stageSize.w, h: this.stageSize.h };
      panels.mini = mini
        ? { x: base.x, y: base.y, w: mini.w, h: Math.max(16, mini.h) }
        : { x: base.x, y: base.y, w: base.w, h: base.h };
      this.miniFallback = !mini;
    }
    if (this.state.showBrowser && !this.state.compact) {
      const b = this.browserSize();
      if (b) panels.browser = { x: 0, y: 0, w: b.w, h: b.h };
    }
    this.panels = panels;
    const zoom = this.state.zoom || 1;
    for (const t of Object.values(this.targets)) {
      const p = t.key === 'main'
        ? (this.state.compact ? panels.mini : panels.player)
        : panels[t.key];
      if (!p) continue;
      const st = this.measureTarget(t);
      t.view = { x0: p.x, y0: p.y, w: st.w / zoom, h: st.h / zoom };
    }
    const main = this.targets.main;
    if (main) {
      this.view = main.view;
      this.hits = main.renderer.hits;
    }
  }

  // 拆分窗口后取景框只跟自己的面板走，不再需要 camera
  releaseCamera() {
    this.camera = null;
  }

  // ---------------------------------------------------------------- 循环
  loop(timestamp) {
    this.rafId = 0;
    this.lastFrame = performance.now();
    if (this.destroyed) return;
    // 播放器窗口关掉（收进托盘）以后桌面歌词还得自己往前走，否则歌词停在关窗那一句。
    if (!this.visible) {
      if (!(this.state.deskLyric && this.deskLyric)) return;
      this.syncLyricIndex();
      this.updateDeskLyric();
      // 窗口不可见时没有任何动画需求，用定时器按 15fps（暂停时 2.5fps）推进就够了
      clearTimeout(this.hiddenTimer);
      this.hiddenTimer = setTimeout(() => { this.hiddenTimer = 0; this.loop(performance.now()); }, this.audio.paused ? 400 : 66);
      return;
    }
    this.clock = timestamp / 1000;
    if (this.skin) {
      // 歌词行号跟着播放位置走，和「是否在播」无关：暂停时拖动进度条也要换行。
      // lyricOffset 是用户手动微调（正数=歌词提前），必须和画歌词时用同一个时间轴。
      this.syncLyricIndex();
      this.updateDeskLyric();
      this.browserView?.tick();
      this.computeView();
      // 60fps 全量重画在暂停时纯属白烧电：播放/拖动/菜单/频谱动画时才逐帧，
      // 其余时间降到 ~20fps，跑马灯和信息板仍然在动。
      const busy = this.state.playing || this.draggingWindow || this.menu || this.state.deskLyric;
      const interval = busy ? 0 : 48;
      const now = this.lastFrame;
      if (!this.draggingWindow && now - this.lastRenderAt >= interval) {
        this.lastRenderAt = now;
        try {
          // 每个窗口的画布只画自己那块面板，取景框各自对齐到自己的面板坐标
          for (const t of Object.values(this.targets)) {
            if (t.key !== 'main' && this.state.compact) continue;
            this.view = t.view;
            this.hits = t.renderer.hits;
            t.renderer.render();
          }
          const mainT = this.targets.main;
          if (mainT) { this.view = mainT.view; this.hits = mainT.renderer.hits; }
        } catch (err) {
          // 单帧渲染异常不能让整条 rAF 链断掉（以前会一直白屏到重开窗口）
          console.error('[player:render]', err);
          this._renderError = this._renderError || err;
        }
      }
      if (this.menu) this.drawMenu();
      // 列表里还没探测过时长的行按可见窗口补探测（每 700ms 最多两首）
      if (this.state.showList) this.primeVisibleDurations(this.lastFrame);
      // dataset 每条都是一次属性写入，60fps 全量刷新会把调试模式自己变成瓶颈
      if (this.debug && now - (this._debugAt || 0) >= 100) {
        this._debugAt = now;
        this.publishDebug();
      }
      const titleKey = `${this.playSource}:${this.state.currentIndex}`;
      if (titleKey !== this._titleKey) {
        this._titleKey = titleKey;
        this.notifyTitle();
        this.syncMediaSession();
      }
    }
    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  getTitle() {
    const track = this.currentTrack;
    if (!track) return '千千静听 · 请添加音乐';
    return track.artist ? `${track.artist} - ${track.title}` : track.title;
  }

  // 信息板内容：一行只说一件事，跟客户端 InfoLines 一个口径。
  infoLines() {
    const track = this.currentTrack;
    if (!track) return ['状态：未播放', '提示：添加歌曲开始聆听'];
    const lines = [];
    lines.push('歌名：' + (track.title || '未知曲目'));
    lines.push('歌手：' + (track.artist || '未知艺术家'));
    if (track.album) lines.push('专辑：' + track.album);
    const dur = this.audio.duration > 0 ? this.audio.duration : track.duration || 0;
    lines.push('时长：' + (dur > 0 ? this.formatDurationCn(dur) : '未知'));
    let fmt = '格式：' + (track.ext || '未知');
    if (track.size > 0) fmt += ' · ' + this.formatBytes(track.size);
    lines.push(fmt);
    return lines;
  }

  // 点阵时间：默认显示已播放时间；点一下时间切成剩余时间。
  // 不加「-」前缀——点阵板只有 5 个字的位置，多一个字符整排都会被缩小。
  ledText() {
    const dur = this.audio.duration;
    if (this.state.showRemaining && dur > 0) {
      return this.formatTime(Math.max(0, dur - this.audio.position));
    }
    return this.formatTime(this.audio.position);
  }

  formatDurationCn(seconds) {
    const total = Math.max(0, Math.round(seconds));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    // 超过一小时也要把秒数报出来，否则 1:02:59 会显示成「1小时02分」
    if (h > 0) return `${h}小时${String(m).padStart(2, '0')}分${String(s).padStart(2, '0')}秒`;
    return `${m}分${String(s).padStart(2, '0')}秒`;
  }

  formatBytes(bytes) {
    const units = ['B', 'KB', 'MB', 'GB'];
    let value = Number(bytes) || 0;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
    return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
  }

  publishDebug() {
    const d = this.canvas.dataset;
    d.time = this.audio.position.toFixed(2);
    d.duration = this.audio.duration.toFixed(2);
    d.paused = String(this.audio.paused);
    d.playing = String(this.state.playing);
    d.index = String(this.state.currentIndex);
    d.lyric = String(this.lyricIndex);
    d.tracks = String(this.tracks.length);
    d.skin = this.skin ? this.skin.id : '';
    d.volume = String(this.audio.volume);
    d.visual = this.state.visualMode == null ? 'auto' : String(this.state.visualMode);
    d.hits = String(this.hits.length);
    // hover 标签也写出来，方便在无头环境里核对按钮命中范围
    d.hover = this.pointer && this.pointer.hoverTag ? this.pointer.hoverTag : '';
    d.press = this.pointer && this.pointer.pressedTag ? this.pointer.pressedTag : '';
    d.drag = this.pointer && this.pointer.drag ? this.pointer.drag.kind + ':' + (this.pointer.drag.panel || '') : '';
    d.lastHit = this.lastHit ? `${this.lastHit.kind}:${this.lastHit.tag || this.lastHit.panel || ''}` : '';
    d.pos = Object.keys(this.positions)
      .map((k) => `${k}:${Math.round(this.positions[k].x)},${Math.round(this.positions[k].y)},${this.positions[k].w}x${this.positions[k].h}`)
      .join(' ');
    // 按钮命中框清单（tag:面板:x,y,w,h），排查「点不到某个键」时直接对照坐标
    d.buttons = this.hits
      .filter((h) => h.kind === 'button')
      .map((h) => `${h.tag}:${h.panel}:${Math.round(h.x)},${Math.round(h.y)},${Math.round(h.w)},${Math.round(h.h)}`)
      .join(' ');
    if (this.debug) {
      d.skips = (this.btnSkips || []).join(' ');
      this.btnSkips = [];
      d.view = this.view ? `${Math.round(this.view.x0)},${Math.round(this.view.y0)},${Math.round(this.view.w)}x${Math.round(this.view.h)}` : '';
      d.panelbox = Object.keys(this.panels || {})
        .map((k) => `${k}:${Math.round(this.panels[k].x)},${Math.round(this.panels[k].y)},${Math.round(this.panels[k].w)}x${Math.round(this.panels[k].h)}`)
        .join(' ');
    }
  }

  formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
    const total = Math.floor(seconds);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    // 超过一小时要带小时位：以前一直按 mm:ss 输出，62 分钟的曲子会显示成 "62:33"
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  // ---------------------------------------------------------------- 状态映射
  isTagOn(tag) {
    if (tag === 'playlist') return this.state.showList;
    if (tag === 'equalizer') return this.state.showEq;
    if (tag === 'lyric') return this.state.showLyric;
    if (tag === 'browser') return this.state.showBrowser;
    if (tag === 'mute') return this.audio.muted;
    if (tag === 'enabled') return this.audio.eqOn;
    if (tag === 'ontop') return this.state.onTop;
    if (tag === 'desklrc') return this.state.deskLyric;
    // 四按钮式皮肤的当前模式要显示按下态
    const mode = (PLAY_MODES[this.state.playMode] || PLAY_MODES[0]).key;
    if (tag === 'mode_' + mode) return true;
    return false;
  }

  actionForTag(tag) { return ACTION_BY_TAG[tag] || null; }

  modeIconTag(layout) {
    const mode = PLAY_MODES[this.state.playMode] || PLAY_MODES[0];
    const candidates = [`mode_${mode.key}`, 'mode_loop', 'mode_circle', 'mode_slider'];
    for (const tag of candidates) if (this.skin.el(layout, tag)) return tag;
    return null;
  }

  // ---------------------------------------------------------------- 指针
  bindPointer() {
    // 指针监听在 attachTarget 里按画布逐个注册（拆分后每块画布都是独立窗口）
  }

  curTarget() {
    return this.cur || this.targets.main || Object.values(this.targets)[0] || null;
  }

  toSkinCoords(e) {
    const t = this.curTarget();
    if (!t) return { x: 0, y: 0 };
    const rect = t.canvas.getBoundingClientRect();
    const zoom = this.state.zoom || 1;
    return {
      x: (e.clientX - rect.left) / zoom + t.view.x0,
      y: (e.clientY - rect.top) / zoom + t.view.y0,
    };
  }

  hitTest(x, y) {
    const t = this.curTarget();
    const hits = t ? t.renderer.hits : [];
    let panelHit = null;
    for (let i = hits.length - 1; i >= 0; i--) {
      const hit = hits[i];
      if (x >= hit.x && x <= hit.x + hit.w && y >= hit.y && y <= hit.y + hit.h) {
        if (hit.kind === 'panel') { if (!panelHit) panelHit = hit; continue; }
        return hit;
      }
    }
    return panelHit;
  }

  // ------------------------------------------------------------ 右键菜单
  // 千千静听没有独立的设置对话框：换肤、窗口开关、缩放、频谱样式全在窗口右键
  // 菜单里。网页版没有原生菜单，就用同一块皮肤的播放列表配色把菜单画在 canvas 上，
  // 页面上不会出现任何皮肤之外的常驻界面。
  openMenu(clientX, clientY, hit) {
    const kind = hit && hit.kind === 'row' ? 'row'
      : hit && hit.panel === 'playlist' ? 'playlist'
        : hit && hit.panel === 'eq' ? 'eq'
          : hit && hit.panel === 'lyric' ? 'lyric'
            : hit && hit.panel === 'browser' ? 'browser'
              : 'main';
    this.menu = { x: clientX, y: clientY, hit: hit || null, stack: [kind], hover: -1, scroll: 0, page: 0 };
    this.menuLayer.classList.add('on');
    this.clampMenu();
  }

  closeMenu() {
    if (!this.menu) {
      // 兜底：菜单对象已经没了但遮罩还留着，会吞掉整个页面的点击
      this.menuLayer?.classList.remove('on');
      return;
    }
    this.menu = null;
    this.menuLayer?.classList.remove('on');
    if (this.menuCtx && this.menuLayer) {
      this.menuCtx.clearRect(0, 0, this.menuLayer.width, this.menuLayer.height);
    }
  }

  menuKey() {
    if (!this.menu) return 'main';
    return this.menu.stack[this.menu.stack.length - 1];
  }

  menuRows() {
    const key = this.menuKey();
    const rows = [];
    if (this.menu.stack.length > 1) rows.push({ label: '返回', back: true });
    if (key === 'skins') return rows.concat(this.skinRows());
    if (key === 'visual') return rows.concat(this.visualRows());
    if (key === 'presets') return rows.concat(this.presetRows());
    return rows.concat(this.buildMenu(this.menu.hit, key) || []);
  }

  // 菜单贴在鼠标处，越界就翻到另一侧
  clampMenu() {
    if (!this.menu) return;
    const layout = this.measureMenu();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    this.menu.x = clamp(this.menu.x, 4, Math.max(4, vw - layout.w - 4));
    this.menu.y = clamp(this.menu.y, 4, Math.max(4, vh - layout.h - 4));
  }

  // 纯几何计算：行高取自皮肤字号，宽度按最长一项量出来。
  // 条目比屏幕还高时按行滚动（menu.scroll 是首行序号），滚轮/上下键翻。
  measureMenu() {
    const ctx = this.menuCtx;
    const metric = this.menuMetric();
    const all = this.menuRows();
    ctx.font = metric.font;
    const pad = metric.pad;
    const heightOf = (list) => pad * 2 + list.reduce((sum, row) => sum + (row.sep ? metric.sepH : metric.rowH), 0);
    const maxH = Math.max(120, window.innerHeight - 8);
    let rows = all;
    let maxScroll = 0;
    if (this.menu && heightOf(all) > maxH) {
      let start = clamp(this.menu.scroll | 0, 0, Math.max(0, all.length - 1));
      rows = all.slice(start);
      while (rows.length > 1 && heightOf(rows) > maxH) rows.pop();
      maxScroll = Math.max(0, all.length - rows.length);
      if (start > maxScroll) {
        start = maxScroll;
        this.menu.scroll = start;
        rows = all.slice(start);
        while (rows.length > 1 && heightOf(rows) > maxH) rows.pop();
        maxScroll = Math.max(0, all.length - rows.length);
      }
      this.menu.scroll = start;
    } else if (this.menu) {
      this.menu.scroll = 0;
    }
    let widest = 0;
    for (const row of rows) {
      if (row.sep) continue;
      const text = String(row.label || '');
      const extra = metric.markW + metric.padX * 2 + (row.go ? 14 : 0);
      widest = Math.max(widest, ctx.measureText(text).width + extra);
    }
    const w = clamp(Math.ceil(widest), 148, Math.min(360, window.innerWidth - 16));
    const h = Math.ceil(heightOf(rows));
    return { rows, w, h: Math.min(h, maxH), rowH: metric.rowH, sepH: metric.sepH, pad, maxScroll, metric };
  }

  rowIndexAt(clientX, clientY) {
    if (!this.menu) return null;
    const layout = this.measureMenu();
    const localX = clientX - this.menu.x;
    const localY = clientY - this.menu.y;
    if (localX < 0 || localX > layout.w || localY < 0 || localY > layout.h) return null;
    let y = layout.pad;
    for (let i = 0; i < layout.rows.length; i += 1) {
      const row = layout.rows[i];
      const hh = row.sep ? layout.sepH : layout.rowH;
      if (localY >= y && localY < y + hh) return row.sep ? null : i;
      y += hh;
    }
    return null;
  }

  onMenuMove(e) {
    if (!this.menu) return;
    const index = this.rowIndexAt(e.clientX, e.clientY);
    this.menu.hover = index == null ? -1 : index;
  }

  onMenuDown(e) {
    if (!this.menu) return;
    const index = this.rowIndexAt(e.clientX, e.clientY);
    if (index == null) { this.closeMenu(); return; }
    // 必须用"当前显示的那一屏"取行：菜单滚动后 index 是屏内序号，
    // 再回头拿完整 menuRows() 会点到别的条目上。
    const row = this.measureMenu().rows[index];
    if (!row || row.disabled || row.head) return;
    if (row.back) {
      this.menu.stack.pop();
      this.menu.hover = -1;
      this.menu.scroll = 0;
      this.clampMenu();
      return;
    }
    if (row.go) {
      this.menu.stack.push(row.go);
      this.menu.hover = -1;
      this.menu.scroll = 0;
      this.clampMenu();
      return;
    }
    if (!row.run) return;
    if (!row.keep) this.closeMenu();
    try {
      row.run();
    } catch (err) {
      this.showToast('操作失败：' + (err && err.message ? err.message : err));
    }
    if (row.keep) this.clampMenu();
  }

  // 键盘操作菜单：上下键在可点的行之间移动高亮，回车执行、Esc 关闭。
  // 以前方向键只做滚轮式的滚动条位移，高亮永远停在 -1，键盘完全没法选菜单项。
  moveMenuHover(step) {
    if (!this.menu) return;
    let rows = this.measureMenu().rows;
    const usable = (row) => row && !row.sep && !row.head && !row.disabled;
    let next = this.menu.hover;
    for (let guard = 0; guard <= rows.length; guard += 1) {
      next += step;
      // 走到可视区外：整屏滚动一行，高亮停在新的边行上
      if (next < 0 || next >= rows.length) {
        const layout = this.measureMenu();
        if (!layout.maxScroll) return;
        const target = clamp((this.menu.scroll | 0) + step, 0, layout.maxScroll);
        if (target === this.menu.scroll) return;
        this.menu.scroll = target;
        this.clampMenu();
        rows = this.measureMenu().rows;
        next = step > 0 ? 0 : rows.length - 1;
        for (let i = next; i >= 0 && i < rows.length; i += step) {
          if (usable(rows[i])) { next = i; break; }
        }
        break;
      }
      if (usable(rows[next])) break;
    }
    if (next >= 0 && next < rows.length) this.menu.hover = next;
  }

  activateMenuHover() {
    if (!this.menu) return;
    const index = this.menu.hover;
    if (index < 0) return;
    const row = this.measureMenu().rows[index];
    if (!row || row.disabled || row.head || row.sep) return;
    if (row.back) { this.menu.stack.pop(); this.menu.hover = -1; this.menu.scroll = 0; this.clampMenu(); return; }
    if (row.go) { this.menu.stack.push(row.go); this.menu.hover = -1; this.menu.scroll = 0; this.clampMenu(); return; }
    if (!row.run) return;
    if (!row.keep) this.closeMenu();
    try { row.run(); } catch (err) {
      this.showToast('操作失败：' + (err && err.message ? err.message : err));
    }
    if (row.keep) this.clampMenu();
  }

  menuWheel(deltaY) {
    if (!this.menu) return;
    const step = deltaY > 0 ? 1 : -1;
    const layout = this.measureMenu();
    if (layout.maxScroll > 0) {
      const next = clamp((this.menu.scroll | 0) + step, 0, layout.maxScroll);
      if (next !== this.menu.scroll) {
        this.menu.scroll = next;
        this.menu.hover = -1;
        this.clampMenu();
      }
      return;
    }
    // 菜单装得下时，皮肤页用滚轮翻页（和「上一页/下一页」等价）
    if (this.menuKey() === 'skins') this.flipSkinPage(step);
  }

  flipSkinPage(step) {
    const pageSize = 12;
    const list = this.skinList.filter((s) => s.ok !== false);
    const pages = Math.max(1, Math.ceil(list.length / pageSize));
    const next = clamp((this.menu.page | 0) + step, 0, pages - 1);
    if (next === this.menu.page) return;
    this.menu.page = next;
    this.menu.hover = -1;
    this.menu.scroll = 0;
    this.clampMenu();
  }


  // ------------------------------------------------------------ 播放控制
  trackUrl(track) {
    if (!track) return null;
    if (track.url) return track.url;
    if (!track.objectUrl && track.file) track.objectUrl = URL.createObjectURL(track.file);
    return track.objectUrl;
  }

  playIndex(index, opts = {}) {
    const queue = this.queue;
    const track = queue[index];
    if (!track) return;
    const url = this.trackUrl(track);
    if (!url) {
      this.showToast('这首曲目没有可播放的地址');
      return;
    }
    this.state.currentIndex = index;
    if (this.playSource === 'online') this.onlineIndex = index;
    else this.localIndex = index;
    // 让当前曲目落在它所属歌单的可见行内；只有正在查看该歌单时才同步 state.scroll。
    const rows = Math.max(1, this.listRows || 8);
    const viewKey = this.activeQueueViewId;
    let viewScroll = Math.max(0, Math.floor(Number(this.viewScrolls[viewKey]) || 0));
    if (index < viewScroll) viewScroll = index;
    if (index > viewScroll + rows - 1) viewScroll = index - rows + 1;
    this.viewScrolls[viewKey] = Math.max(0, viewScroll);
    if (this.playlistViewId === viewKey) this.state.scroll = this.viewScrolls[viewKey];
    this.loadLyrics(track);
    this.audio.load(url, { title: track.title, artist: track.artist });
    const token = (this._playToken = (this._playToken || 0) + 1);
    // 刷新恢复：等 loadedmetadata 就绪后再跳进度并继续播放；普通点歌走即时播放。
    if (opts.defer) {
      this._pendingStart = {
        token,
        time: Math.max(0, Number(opts.startAt) || 0),
        autoplay: opts.autoplay !== false,
      };
      this.state.playing = this._pendingStart.autoplay;
      this.syncMediaSession();
      this.persist();
      return;
    }
    this._pendingStart = null;
    this.state.playing = true;
    this.audio.play().then((ok) => {
      // 用户可能已经点了别的歌：过期的结果不许覆盖当前状态
      if (token !== this._playToken) return;
      if (!ok) {
        // 自动播放被拦/文件坏了：状态要跟着回到"暂停"，否则按钮一直显示暂停图标
        this.state.playing = false;
        this.persist();
      }
    });
    this.syncMediaSession();
    this.persist();
  }

  // 显式播放本地音乐列表中的曲目（本地管理页点击时用，避免误播在线队列同下标的歌）。
  playLocalIndex(index) {
    this.switchPlaySource('local');
    // 即使本来就在放本地音乐，也要把列表窗从在线歌单切回默认列表，保证点哪首就高亮哪首。
    this.showPlaylistView('default', { silent: true });
    this.playIndex(index);
  }

  // 加载在线音乐仓：music-stores.json 只登记各仓库地址与清单，按仓库逐个读取 catalog.json。
  // 某个仓库加载失败不影响其它仓库，也不会混入本地默认播放列表。
  async loadOnlineCatalog() {
    if (this.onlineCatalog) return this.onlineCatalog;
    if (!this.onlineCatalogPromise) {
      this.onlineCatalogPromise = (async () => {
        const res = await fetch('music-stores.json', { cache: 'no-store' });
        if (!res.ok) throw new Error(String(res.status));
        const registry = await res.json();
        const stores = (registry.stores || []).filter((s) => s && s.id && s.enabled !== false);
        const settled = await Promise.allSettled(stores.map(async (store) => {
          const baseRaw = new URL(store.baseUrl || './', location.href).href;
          const baseUrl = baseRaw.endsWith('/') ? baseRaw : `${baseRaw}/`;
          const manifestUrl = new URL(store.manifest || 'catalog.json', baseUrl).href;
          const r = await fetch(manifestUrl, { cache: 'no-store' });
          if (!r.ok) throw new Error(`仓库 ${store.id} 加载失败（${r.status}）`);
          const data = await r.json();
          const base = baseUrl;
          const tracks = (data.tracks || []).filter((t) => t && t.id).map((item) => {
            const rel = item.file || `audio/v1/${item.id}.ogg`;
            return {
              id: `${store.id}:${item.id}`,
              onlineId: String(item.id),
              storeId: store.id,
              storeName: store.name || store.id,
              title: item.title || '未知曲目',
              artist: item.artist || '',
              album: store.name || '在线音乐',
              duration: Number(item.duration) || 0,
              ext: 'ogg',
              size: Number(item.size) || 0,
              url: new URL(rel, base).href,
              online: true,
            };
          });
          return { store, tracks };
        }));
        const tracks = [];
        const playlists = [];
        const errors = [];
        for (let i = 0; i < settled.length; i += 1) {
          const item = settled[i];
          const store = stores[i];
          if (item.status !== 'fulfilled') {
            errors.push({ storeId: store.id, message: String(item.reason?.message || item.reason || '加载失败') });
            continue;
          }
          const loaded = item.value.tracks;
          tracks.push(...loaded);
          if (loaded.length) {
            playlists.push({
              id: `store:${store.id}`,
              name: store.name || store.id,
              group: store.group || '音乐仓库',
              desc: store.description || `在线音乐仓 · ${loaded.length} 首`,
              tracks: loaded,
            });
          }
        }
        if (tracks.length) {
          playlists.unshift({
            id: 'all', name: '全部在线音乐', group: '总览',
            desc: `全部在线音乐仓 · ${tracks.length} 首`, tracks: tracks.slice(),
          });
        }
        this.onlineCatalog = { format: 'ogg-opus', tracks, playlists, errors };
        return this.onlineCatalog;
      })();
    }
    try {
      return await this.onlineCatalogPromise;
    } catch (err) {
      this.onlineCatalogPromise = null;
      throw err;
    }
  }

  // 切到某个在线歌单并播放其中第 index 首；在线队列与本地音乐 tracks 完全分离。
  playOnlinePlaylist(playlistId, index, opts = {}) {
    const pl = this.onlineCatalog?.playlists.find((p) => p.id === playlistId);
    if (!pl || !pl.tracks.length) return false;
    // 原版 QYMusic：每个在线来源在播放列表窗里各自占一个歌单（online-<id>.m3u），
    // 首次播放时登记/刷新该歌单，并让列表窗立即切过去展示，不混进默认本地列表。
    const viewId = this.ensureOnlinePlaylist(pl, { silent: true });
    this.onlineQueue = pl.tracks.slice();
    this.onlineQueueId = pl.id;
    this.onlineQueueName = this.shortOnlinePlaylistName(pl);
    this.onlineIndex = -1;
    if (this.playSource !== 'online') this.switchPlaySource('online');
    this.showPlaylistView(viewId, { silent: true, force: true });
    this.playIndex(clamp(index | 0, 0, this.onlineQueue.length - 1), opts);
    this.persist();
    return true;
  }

  toggle() {
    let queue = this.queue;
    if (!queue.length) {
      if (this.playSource === 'online' && this.tracks.length) {
        this.switchPlaySource('local');
        queue = this.queue;
      } else {
        this.openFiles();
        return;
      }
    }
    if (this.state.currentIndex < 0) { this.playIndex(0); return; }
    if (this.audio.ended) {
      this.audio.seek(0);
      this.state.playing = true;
      this.audio.play();
      this.persist();
      return;
    }
    if (this.audio.paused) {
      // 恢复暂停状态时音频元数据可能还没回来：先登记为待播放，loadedmetadata 后再跳进度并开声。
      if (this._pendingStart) {
        this._pendingStart.autoplay = true;
        this.state.playing = true;
        this.updatePlaybackState();
        this.persist();
        return;
      }
      if (!this.audio.el.src) { this.playIndex(this.state.currentIndex); return; }
      this.state.playing = true;
      this.audio.play().then((ok) => {
        if (!ok) { this.state.playing = false; this.persist(); }
      });
    } else {
      this.audio.pause();
      this.state.playing = false;
    }
    this.persist();
  }

  stop() {
    this.audio.stop();
    this.state.playing = false;
    this.lyricIndex = -1;
    this.lyricScroll = null;
    this._deskLyricText = null;
    this.persist();
  }

  cycleMode() {
    this.state.playMode = (this.state.playMode + 1) % PLAY_MODES.length;
    this.persist();
    this.showToast('播放模式：' + PLAY_MODES[this.state.playMode].label);
  }

  // 皮肤把四种模式画成四个按钮时，直接点到指定模式（不再循环切）
  setPlayMode(key) {
    const index = PLAY_MODES.findIndex((m) => m.key === key);
    if (index < 0) return;
    if (this.state.playMode === index) { this.showToast('已经是「' + PLAY_MODES[index].label + '」'); return; }
    this.state.playMode = index;
    this.persist();
    this.showToast('播放模式：' + PLAY_MODES[index].label);
  }

  nextTrack(auto = false) {
    const queue = this.queue;
    const count = queue.length;
    if (!count) return;
    const mode = (PLAY_MODES[this.state.playMode] || PLAY_MODES[0]).key;
    const last = count - 1;
    const current = this.state.currentIndex;

    // 单曲循环：只有"自动播完"才重播同一首，手动点下一首仍然往后走
    if (mode === 'single' && auto) {
      this.audio.seek(0);
      this.state.playing = true;
      this.audio.play();
      return;
    }
    if (mode === 'random' && count > 1) {
      let index = current;
      // 随机模式要真的换一首，不能抽到自己（只有一首时上面已经排除）
      while (index === current) index = Math.floor(Math.random() * count);
      this.playIndex(index);
      return;
    }
    let index = current + 1;
    if (index > last) {
      // 顺序播放：播完最后一首就停住，不要又从头开始
      if (auto && mode === 'slider') {
        this.stop();
        this.state.currentIndex = last;
        return;
      }
      index = 0;
    }
    if (index < 0) index = 0;
    // 列表只有一首（或随机抽回同一首）时，重新赋 src 不会真的重启播放：
    // 直接回到开头再播，否则播完一遍就卡在结尾。
    if (auto && index === current) {
      this.audio.seek(0);
      this.state.playing = true;
      this.audio.play();
      return;
    }
    this.playIndex(index);
  }

  prevTrack() {
    const queue = this.queue;
    if (!queue.length) return;
    // 和客户端一致：播放超过 3 秒时"上一首"先回到本曲开头
    if (this.audio.position > 3) {
      this.audio.seek(0);
      return;
    }
    let index = this.state.currentIndex - 1;
    if (index < 0) index = queue.length - 1;
    this.playIndex(index);
  }

  onTrackEnded() {
    const mode = (PLAY_MODES[this.state.playMode] || PLAY_MODES[0]).key;
    if (mode === 'single' && this.queue.length) {
      this.audio.seek(0);
      this.state.playing = true;
      this.audio.play();
      return;
    }
    this.nextTrack(true);
  }

  // ------------------------------------------------------------ 页面事件
  // 页面上只剩一块画布，控件全在皮肤里，所以这里只绑：文件选择、右键菜单层、窗口事件。
  bindUI() {
    this.filePicker.onchange = (e) => {
      this.addFiles([...e.target.files]);
      this.filePicker.value = '';
    };
    this.listen(this.menuLayer, 'mousemove', (e) => this.onMenuMove(e));
    this.listen(this.menuLayer, 'mousedown', (e) => {
      e.stopPropagation();
      this.onMenuDown(e);
    });
    this.listen(this.menuLayer, 'contextmenu', (e) => e.preventDefault());
    this.listen(this.menuLayer, 'wheel', (e) => {
      e.preventDefault();
      this.menuWheel(e.deltaY);
    }, { passive: false });
    this.listen(document, 'mousedown', (e) => {
      if (this.menu && e.target !== this.menuLayer) this.closeMenu();
    }, true);
    this.listen(window, 'blur', () => this.closeMenu());
    this.listen(window, 'resize', () => { if (this.menu) this.clampMenu(); });
    this.bindMediaSession();
  }

  // 窗口被拉动：画布大小跟着窗口走，取景框保持内容在原来的相对位置
  onHostResize() {
    const prev = this.stageSize;
    const next = this.measureStage();
    if (prev.w === next.w && prev.h === next.h) return;
    this.closeMenu();
    // 窗口变了尺寸，强制下一帧重画（否则暂停状态下要等最多 48ms 才刷新）
    this.lastRenderAt = 0;
  }

  // 浏览器拦截自动播放时（尤其是首次访问），在用户第一次点桌面/任务栏时自动补播当前曲目；
  // 点播放器内部按钮则交给按钮自己的处理，避免和播放/暂停切换打架。
  armAutoplayRetry() {
    if (this._autoplayRetryArmed) return;
    this._autoplayRetryArmed = true;
    const retry = (ev) => {
      this._autoplayRetryArmed = false;
      document.removeEventListener('pointerdown', retry, true);
      document.removeEventListener('keydown', retry, true);
      const t = ev.target;
      if (t && t.closest && t.closest('.player-app')) return;
      if (!this.audio || !this.audio.paused) return;
      const token = this._playToken;
      this.audio.play().then((ok) => {
        if (ok && token === this._playToken) {
          this.state.playing = true;
          this.persist();
        }
      });
    };
    document.addEventListener('pointerdown', retry, true);
    document.addEventListener('keydown', retry, true);
  }

  bindAudio() {
    const offs = [
      this.audio.on('ended', () => this.onTrackEnded()),
      this.audio.on('error', (err) => {
        this.state.playing = false;
        const message = err && err.message ? err.message : '这首曲目无法播放，可能是格式不受支持';
        this.showToast(message);
      }),
      this.audio.on('blocked', () => {
        this.state.playing = false;
        this.armAutoplayRetry();
      }),
      // 元素自己的 play/pause 才是唯一真相（系统媒体键、MediaSession、错误中断都会触发）
      this.audio.on('play', () => { this.state.playing = true; this.updatePlaybackState(); this.persistSoon(); }),
      this.audio.on('pause', () => { this.updatePlaybackState(); this.persistSoon(); }),
      this.audio.on('stop', () => { this.state.playing = false; this.updatePlaybackState(); this.persistSoon(); }),
      this.audio.on('time', () => {
        // 每秒落一次进度；刷新/关页面前还有 pagehide 兜底同步写入。
        const now = performance.now();
        if (now - this._lastTimePersist >= 1000) {
          this._lastTimePersist = now;
          this.persistSoon();
        }
      }),
      this.audio.on('loadedmetadata', (duration) => {
        const track = this.currentTrack;
        if (track && duration > 0) track.duration = duration;
        this.updatePlaybackState();
        const pending = this._pendingStart;
        if (pending) {
          this._pendingStart = null;
          if (pending.token !== this._playToken) return;
          if (pending.time > 0) {
            const max = duration > 0 ? Math.max(0, duration - 0.15) : pending.time;
            this.audio.seek(Math.min(pending.time, max));
          }
          if (pending.autoplay) {
            this.audio.play().then((ok) => {
              if (pending.token !== this._playToken) return;
              this.state.playing = !!ok;
              this.persist();
            });
          } else {
            this.state.playing = false;
            this.persist();
          }
        }
      }),
      this.audio.on('volume', () => this.persistSoon()),
      this.audio.on('mute', () => this.persistSoon()),
    ];
    this.disposers.push(...offs);
  }

  // 把播放状态同步给系统媒体面板（锁屏/蓝牙耳机上的播放键状态）
  updatePlaybackState() {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = this.audio.paused ? 'paused' : 'playing';
    } catch { /* ignore */ }
  }

  // ------------------------------------------------------------ 歌词 / 时长
  cacheLyric(key, text) {
    if (!key || !text) return;
    // 缓存上限 40 首，长会话里不至于把歌词全堆在内存里
    if (this.lyricCache.size > 40) this.lyricCache.clear();
    this.lyricCache.set(key, text);
  }

  // LRCLIB 请求（照 QYMusic src/lyric/lrclib.cpp + lyricsonline.cpp 的容错策略）：
  // 最多 3 次尝试，退避 0/400/900ms；404 当作没找到，429/5xx/超时重试；JSON 被截断时尽量截到最后一个完整对象。
  async lrclibRequest(url, timeoutMs = 7000) {
    const delays = [0, 400, 900];
    for (let attempt = 0; attempt < delays.length; attempt += 1) {
      if (delays[attempt]) await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), timeoutMs);
      try {
        const res = await fetch(url, { signal: ctl.signal, headers: { Accept: 'application/json' } });
        if (res.status === 404) return null;
        if (res.status === 429 || res.status >= 500) continue;
        if (!res.ok) return null;
        const raw = await res.text();
        if (!raw) return null;
        try { return JSON.parse(raw); } catch {
          const cut = raw.lastIndexOf('}');
          if (cut > 0) {
            const tail = raw.trimStart().startsWith('[') ? ']' : '';
            try { return JSON.parse(raw.slice(0, cut + 1) + tail); } catch { /* 截断太严重，放弃 */ }
          }
          return null;
        }
      } catch { /* 网络错误/超时：下一轮重试 */ } finally { clearTimeout(timer); }
    }
    return null;
  }

  // 在线歌词：先精确 /api/get（歌名+歌手+专辑+时长），再 /api/search 按“歌手 歌名”，
  // 没有带时间轴的结果时退到只用歌名再搜一轮；按标题/歌手/时长差打分取最佳同步歌词。
  async fetchLrclibLyrics(track, token) {
    if (!track || !track.title) return '';
    const clean = (s) => String(s || '').toLowerCase().replace(/[\s\-_'"·.,，。!?！？()（）\[\]【】]/g, '');
    const title = clean(track.title);
    const artist = clean(track.artist);
    const dur = Number(track.duration) || 0;

    const exact = new URLSearchParams({ track_name: track.title, artist_name: track.artist || '' });
    if (track.album) exact.set('album_name', track.album);
    if (dur > 0) exact.set('duration', String(Math.round(dur)));
    const got = await this.lrclibRequest('https://lrclib.net/api/get?' + exact.toString());
    if (token !== this.lyricToken) return '';
    if (got && typeof got.syncedLyrics === 'string' && got.syncedLyrics.trim()) return got.syncedLyrics;

    const candidates = [];
    const seen = new Set();
    const consider = (list) => {
      if (!Array.isArray(list)) return;
      for (const it of list) {
        if (!it || typeof it.syncedLyrics !== 'string' || !it.syncedLyrics.trim()) continue;
        const id = it.id != null ? String(it.id) : `${it.trackName}|${it.artistName}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const ct = clean(it.trackName);
        const ca = clean(it.artistName);
        let score = 0;
        if (ct && title && ct === title) score += 50;
        else if (ct && title && (ct.includes(title) || title.includes(ct))) score += 22;
        if (artist && ca && ca === artist) score += 34;
        else if (artist && ca && (ca.includes(artist) || artist.includes(ca))) score += 16;
        const d = Number(it.duration) || 0;
        if (dur > 0 && d > 0) {
          const diff = Math.abs(d - dur);
          if (diff <= 3) score += 28;
          else if (diff <= 8) score += 12;
          else if (diff > 25) score -= 18;
        }
        candidates.push({ score, text: it.syncedLyrics });
      }
    };
    const queries = [];
    if (track.artist) queries.push(`${track.artist} ${track.title}`);
    queries.push(track.title);
    for (const q of queries) {
      const list = await this.lrclibRequest('https://lrclib.net/api/search?q=' + encodeURIComponent(q));
      if (token !== this.lyricToken) return '';
      consider(list);
      if (candidates.length) break;
    }
    candidates.sort((a, b) => b.score - a.score);
    return candidates.length ? candidates[0].text : '';
  }

  loadOnlineLyrics(track, token) {
    const key = `lrclib:${track.title || ''}|${track.artist || ''}|${Math.round(Number(track.duration) || 0)}`;
    const cached = this.lyricCache.get(key);
    if (cached) { this.applyLyrics(cached, token); return; }
    this.fetchLrclibLyrics(track, token).then((text) => {
      if (!text || token !== this.lyricToken || this.destroyed) return;
      this.cacheLyric(key, text);
      this.applyLyrics(text, token);
    }).catch(() => { /* 在线歌词没命中/断网：静默退回标题显示 */ });
  }

  loadLyrics(track) {
    // 切歌令牌：上一个请求回来得晚时不许把旧歌词盖到新歌上（快速连点下一首也不串歌词）
    const token = (this.lyricToken = (this.lyricToken || 0) + 1);
    this.lyricLines = [];
    this.lyricIndex = -1;
    this.lyricScroll = null;
    this._deskLyricText = null;
    if (!track) return;
    const key = track.lrcFile
      ? `file:${track.lrcFile.name}:${track.lrcFile.lastModified}:${track.lrcFile.size}`
      : (track.lrcUrl ? 'url:' + track.lrcUrl : null);
    // 没有本地 .lrc / 歌词链接（在线音乐仓的 Opus 都没有）：走 LRCLIB 在线歌词。
    if (!key) {
      if (track.title) this.loadOnlineLyrics(track, token);
      return;
    }
    const cached = this.lyricCache.get(key);
    if (cached) {
      this.applyLyrics(cached, token);
      return;
    }
    const fallback = () => {
      if (token !== this.lyricToken) return;
      if (track.title) this.loadOnlineLyrics(track, token);
    };
    const read = track.lrcFile
      ? track.lrcFile.text()
      : fetch(track.lrcUrl).then((r) => (r.ok ? r.text() : ''));
    read.then((text) => {
      if (!text || !parseLRC(text).lines.length) { fallback(); return; }
      this.cacheLyric(key, text);
      this.applyLyrics(text, token);
    }).catch(fallback);
  }

  applyLyrics(text, token) {
    if (token !== this.lyricToken || this.destroyed) return;
    const parsed = parseLRC(text);
    this.lyricLines = parsed.lines;
    this.lyricIndex = lyricIndexAt(this.lyricLines, this.audio.position + (this.lyricOffset || 0));
    this.lyricScroll = null;
    this._deskLyricText = null;
    // 换歌词后桌面歌词的宽度/高度可能要变（长句、译文），重新量一次
    this.deskLyric?.measure();
  }

  // 服务器曲目只有 URL，时长要单独探测一次（客户端是从文件头读）。
  primeDuration(limit = 6) {
    let started = 0;
    for (const track of this.tracks) {
      if (started >= limit) break;
      if (this.probeTrack(track)) started += 1;
    }
  }

  // 列表滚到后面的行时，那些行的时长还是 00:00：primeDuration 只在载入时探测前 6 首。
  // 这里按“当前可见窗口 + 往下两屏”补探测，每轮最多两首，滚动时逐格补齐。
  primeVisibleDurations(now = performance.now()) {
    if (now - (this._lastVisibleProbe || 0) < 700) return;
    const first = Math.max(0, Math.floor(this.state.scroll) || 0);
    const rows = Math.max(1, this.listRows || 8);
    const last = Math.min(this.tracks.length - 1, first + rows * 3);
    let started = 0;
    for (let i = first; i <= last && started < 2; i++) {
      if (this.probeTrack(this.tracks[i])) started += 1;
    }
    if (started) this._lastVisibleProbe = now;
  }

  // 探测单曲时长；同时用并发上限控制同时创建的 <audio> 数量，
  // 拖 200 个文件进来时不会一次性开 200 个解码器把内存打满。
  probeTrack(track) {
    if (!track || track.duration > 0 || track.probing || track.probeFailed) return false;
    const url = track.url || (track.file ? this.trackUrl(track) : null);
    if (!url) return false;
    if ((this._probes || 0) >= 4) return false;
    track.probing = true;
    this._probes = (this._probes || 0) + 1;
    const probe = new Audio();
    probe.preload = 'metadata';
    const finish = (duration, failed) => {
      this._probes = Math.max(0, (this._probes || 1) - 1);
      track.probing = false;
      if (failed) track.probeFailed = true;
      else track.duration = Number.isFinite(duration) ? duration : 0;
      probe.onloadedmetadata = null;
      probe.onerror = null;
      probe.removeAttribute('src');
      try { probe.load(); } catch { /* ignore */ }
    };
    probe.onloadedmetadata = () => finish(probe.duration, false);
    probe.onerror = () => finish(0, true);
    probe.src = url;
    return true;
  }

  // ------------------------------------------------------------ 桌面歌词
  // 以前这里只是把一行字塞进一个 div：没有工具条、不能拖动、不能调字号，
  // 也没法用皮肤里那套 <desklrc_bar>（25 套皮肤自带 13 个控件的位图工具条）。
  // 现在真正的视图在 desklyric.js，这里只负责建/销毁和状态同步。
  ensureDeskLyric() {
    if (this.deskLyric) return this.deskLyric;
    const view = new DeskLyric(this);
    view.setSkin(this.skin);
    view.mount();
    this.deskLyric = view;
    return view;
  }

  toggleDeskLyric(force) {
    const on = force === undefined ? !this.state.deskLyric : !!force;
    this.state.deskLyric = on;
    if (on) {
      this.ensureDeskLyric();
      if (this.deskLyricNode) this.deskLyricNode.classList.remove('hidden');
    } else {
      this.deskLyric?.dispose();
      this.deskLyric = null;
      if (this.deskLyricNode) this.deskLyricNode.classList.add('hidden');
    }
    this._deskLyricText = null;
    this.updateDeskLyric();
    // 窗口收着的时候开桌面歌词：没有可见窗口就没有 rAF，得手动把推进链拉起来
    if (on && !this.visible && !this.rafId && !this.hiddenTimer) this.loop(performance.now());
    this.persist();
  }

  // 桌面歌词每帧都要跟着播放时间走（卡拉OK 进度、行切换），由 loop 调用。
  updateDeskLyric() {
    if (!this.deskLyric) return;
    if (!this.state.deskLyric) return;
    this.deskLyric.update();
  }

  // ------------------------------------------------------------ 动作分发
  runAction(action, hit) {
    switch (action) {
      case 'toggle': this.toggle(); break;
      case 'prev': this.prevTrack(); break;
      case 'next': this.nextTrack(); break;
      case 'stop': this.stop(); break;
      case 'mute': this.audio.setMuted(!this.audio.muted); this.persistSoon(); break;
      case 'open': this.openFiles(); break;
      case 'library': this.toggleBrowser(); break;
      case 'browserback': this.browserView?.scrollBy(-180); break;
      case 'browserforward': this.browserView?.scrollBy(180); break;
      case 'browserrefresh':
        this.loadSiteTracks({ quiet: true }).then(() => this.browserView?.refresh());
        this.browserView?.refresh();
        break;
      case 'browsertab0': this.browserView?.setSkinnedTab(0); break;
      case 'browsertab1': this.browserView?.setSkinnedTab(1); break;
      case 'browserlink': this.browserView?.setSkinnedTab(0); break;
      case 'browserautostart':
        this.state.browserAutoStart = !this.state.browserAutoStart;
        this.persist();
        break;
      case 'togglelist': this.state.showList = !this.state.showList; this.refit(); this.persist(); break;
      case 'toggleq': this.state.showEq = !this.state.showEq; this.refit(); this.persist(); break;
      case 'togglelyric': this.state.showLyric = !this.state.showLyric; this.refit(); this.persist(); break;
      case 'compact': this.setCompact(!this.state.compact); break;
      case 'mode': this.cycleMode(); break;
      case 'modeloop': this.setPlayMode('loop'); break;
      case 'modesingle': this.setPlayMode('single'); break;
      case 'modeslider': this.setPlayMode('slider'); break;
      case 'moderandom': this.setPlayMode('random'); break;
      case 'ontop':
        this.state.onTop = !this.state.onTop;
        this.applyOnTop();
        this.persist();
        break;
      case 'desklyric': this.toggleDeskLyric(); break;
      case 'eqon': this.audio.setEqOn(!this.audio.eqOn); this.persistSoon(); break;
      case 'eqreset':
        this.audio.setBands(new Array(10).fill(0));
        this.audio.setPreamp(0);
        this.state.activePreset = '默认';
        this.persistSoon();
        this.showToast('均衡器已重置');
        break;
      case 'eqprofile':
        this.openMenu(window.innerWidth / 2, 120, null);
        this.menu.stack.push('presets');
        this.clampMenu();
        break;
      case 'add': this.openFiles(); break;
      case 'import': this.loadSiteTracks(); break;
      case 'remove': this.removeSelected(); break;
      case 'sort': this.sortTracks(); break;
      case 'list': this.runAction('togglelist', hit); break;
      // 「查找」：没有独立的搜索框，先做成“定位到正在播放的那一行”，
      // 列表很长时这是这个按钮最常用的用途；定位不到就提示。
      case 'find': {
        const viewTracks = this.playlistViewTracks;
        if (!viewTracks.length) { this.showToast('当前歌单还没有曲目'); break; }
        // 正在查看的歌单就是当前播放队列时定位到正在播放行；其它歌单先定位到第一行。
        let idx = this.playlistViewId === this.activeQueueViewId ? this.state.currentIndex : -1;
        if (idx < 0 || idx >= viewTracks.length) idx = 0;
        this.selection.clear();
        this.selection.add(idx);
        const rows = Math.max(1, this.listRows || 8);
        if (idx < this.state.scroll || idx >= this.state.scroll + rows) {
          this.setViewScroll(clamp(idx - Math.floor(rows / 2), 0, Math.max(0, viewTracks.length - rows)));
        }
        this.showToast('已定位到：' + ((viewTracks[idx] || {}).title || ''));
        break;
      }
      // 「编辑」：弹出正在查看歌单里当前/选中曲目的信息与操作菜单
      case 'edit': {
        const viewTracks = this.playlistViewTracks;
        let idx = this.playlistViewId === this.activeQueueViewId ? this.state.currentIndex : -1;
        if (idx < 0 || idx >= viewTracks.length) idx = this.selection.size ? [...this.selection][0] : 0;
        const track = viewTracks[idx];
        if (!track) { this.showToast('当前歌单还没有曲目'); break; }
        this.showTrackInfo(track);
        break;
      }
      case 'shuffle': this.shuffleTracks(); break;
      case 'clear': this.clearTracks(); break;
      case 'settings': this.openMenuAtCursor(); break;
      // 「关闭」按钮长在哪个窗口上就关哪个窗口：以前播放列表/歌词窗的关闭键
      // 一律走 setCompact(true)，点一下整个播放器缩成迷你条。
      case 'hide':
        if (hit && hit.panel === 'lyric') { this.state.showLyric = false; this.refit(); this.persist(); }
        else if (hit && hit.panel === 'playlist') { this.state.showList = false; this.refit(); this.persist(); }
        else if (hit && hit.panel === 'eq') { this.state.showEq = false; this.refit(); this.persist(); }
        else if (hit && hit.panel === 'browser') { this.state.showBrowser = false; this.refit(); this.persist(); }
        else this.setCompact(true);
        break;
      case 'minwin':
        // 皮肤上的「最小化」= 窗口缩进任务栏
        if (this.opts.onMinimize) this.opts.onMinimize();
        else this.setCompact(true);
        break;
      case 'exit':
        this.audio.stop();
        this.state.playing = false;
        (this.opts.onExit || (() => this.showToast('没有可关闭的窗口')))();
        break;
      default: break;
    }
  }

  // 皮肤里的「设置」按钮也弹同一份菜单，鼠标停在按钮上就从按钮位置展开
  openMenuAtCursor() {
    const p = this.pointer;
    const t = this.curTarget();
    const c = t.canvas.getBoundingClientRect();
    const zoom = this.state.zoom || 1;
    const cx = c.left + (p.x - t.view.x0) * zoom;
    const cy = c.top + (p.y - t.view.y0) * zoom;
    this.openMenu(clamp(cx, 8, window.innerWidth - 60), clamp(cy, 8, window.innerHeight - 60), null);
  }

  // ------------------------------------------------------------ 菜单内容
  onContextMenu(e) {
    e.preventDefault();
    const { x, y } = this.toSkinCoords(e);
    const hit = this.hitTest(x, y);
    this.openMenu(e.clientX, e.clientY, hit);
  }

  buildMenu(hit, page = 'main') {
    const hasTracks = this.tracks.length > 0;
    const panel = page === 'main' ? (hit && hit.panel) : page;
    const playing = this.state.playing && !this.audio.paused;

    if (hit && hit.kind === 'plist') {
      const view = this.playlistViews[hit.id];
      if (!view) return [];
      return [
        { label: '显示此歌单', checked: this.playlistViewId === hit.id, run: () => this.showPlaylistView(hit.id) },
        { label: `共 ${view.kind === 'online' ? (view.tracks || []).length : this.tracks.length} 首曲目`, disabled: true },
        { sep: true },
        { label: '恢复默认列表', run: () => this.showPlaylistView('default') },
      ];
    }

    if (hit && (page === 'row' || (page === 'main' && hit.kind === 'row'))) {
      // 播放列表窗按当前查看的歌单操作：默认列表增删本地曲目；在线歌单只读，双击/右键播放走音乐窗在线队列。
      const view = this.playlistViews[this.playlistViewId] || this.playlistViews.default;
      const tracks = this.playlistViewTracks;
      const index = hit.index;
      const track = tracks[index];
      if (!track) return [];
      const isOnlineView = view.kind === 'online';
      const picked = this.selection.has(index) ? this.selection.size : 1;
      const fileName = track.file ? track.file.name
        : (track.url ? decodeURIComponent(String(track.url).split('/').pop() || '') : track.title);
      return [
        {
          label: '播放',
          run: () => {
            if (isOnlineView) this.playOnlinePlaylist(view.playlistId, index);
            else this.playLocalIndex(index);
          },
        },
        isOnlineView ? null : { label: '下一首播放', run: () => this.playNextAfter(index), disabled: this.playSource !== 'local' },
        { sep: true },
        { label: '复制文件名', run: () => this.copyText(fileName) },
        track.url ? { label: '复制音频链接', run: () => this.copyText(new URL(track.url, location.href).href) } : null,
        { label: '文件信息', run: () => this.showTrackInfo(track) },
        isOnlineView ? null : { sep: true },
        isOnlineView ? null : {
          label: picked > 1 ? `从列表删除所选 ${picked} 首` : '从列表删除',
          run: () => {
            if (picked <= 1) { this.selection.clear(); this.selection.add(index); }
            this.removeSelected();
          },
        },
      ].filter(Boolean);
    }

    if (panel === 'playlist') {
      const isOnlineView = this.playlistViewId !== 'default';
      const view = this.playlistViews[this.playlistViewId];
      const viewTracks = this.playlistViewTracks;
      return [
        { label: '添加文件…', run: () => { this.showPlaylistView('default'); this.openFiles(); } },
        { label: '载入站点曲库', run: () => { this.showPlaylistView('default'); this.loadSiteTracks(); } },
        { sep: true },
        { label: '排序列表', run: () => this.sortTracks(), disabled: isOnlineView || !viewTracks.length },
        { label: '打乱顺序', run: () => this.shuffleTracks(), disabled: isOnlineView || !viewTracks.length },
        { label: '清空列表', run: () => this.clearTracks(), disabled: isOnlineView || !viewTracks.length },
        { sep: true },
        { label: `恢复默认列表`, run: () => this.showPlaylistView('default'), disabled: this.playlistViewId === 'default' },
        { label: '隐藏播放列表窗', run: () => { this.state.showList = false; this.refit(); this.persist(); } },
        { label: '窗口设置…', go: 'main' },
      ].filter(Boolean);
    }

    if (panel === 'eq') {
      return [
        { label: '启用均衡器', checked: this.audio.eqOn, run: () => this.audio.setEqOn(!this.audio.eqOn) },
        { label: '重置为平直', run: () => this.runAction('eqreset') },
        { sep: true },
        { label: '预置音效…', go: 'presets' },
        { sep: true },
        { label: '隐藏均衡器窗', run: () => { this.state.showEq = false; this.refit(); this.persist(); } },
        { label: '窗口设置…', go: 'main' },
      ];
    }

    if (panel === 'browser') {
      return [
        { label: '刷新音乐窗', run: () => this.runAction('browserrefresh') },
        { label: '启动时自动显示', checked: !!this.state.browserAutoStart, run: () => { this.state.browserAutoStart = !this.state.browserAutoStart; this.persist(); } },
        { sep: true },
        { label: '隐藏音乐窗', run: () => { this.state.showBrowser = false; this.refit(); this.persist(); } },
        { label: '窗口设置…', go: 'main' },
      ];
    }

    if (panel === 'lyric') {
      return [
        { label: '桌面歌词', checked: this.state.deskLyric, run: () => this.toggleDeskLyric() },
        { sep: true },
        { label: '歌词提前 0.5 秒', run: () => this.shiftLyricOffset(0.5) },
        { label: '歌词延后 0.5 秒', run: () => this.shiftLyricOffset(-0.5) },
        { label: '歌词归零', run: () => { this.lyricOffset = 0; this.reindexLyric(); this.showToast('歌词偏移已归零'); } },
        { sep: true },
        { label: '隐藏歌词窗', run: () => { this.state.showLyric = false; this.refit(); this.persist(); } },
        { label: '窗口设置…', go: 'main' },
      ];
    }

    // 桌面歌词的设置页：桌面歌词自己被锁住/被挡住时，这是可靠的入口
    if (panel === 'desklyric') {
      const view = this.deskLyric;
      if (!view) {
        return [
          { label: '桌面歌词未开启', head: true },
          { label: '开启桌面歌词', run: () => this.toggleDeskLyric(true) },
          { sep: true },
          { label: '返回', go: 'main' },
        ];
      }
      return [
        { label: `字号：${view.font}px`, head: true },
        { label: '字号 +2', keep: true, run: () => { view.font = clamp(view.font + 2, 14, 56); view.measure(); view.persist(); } },
        { label: '字号 -2', keep: true, run: () => { view.font = clamp(view.font - 2, 14, 56); view.measure(); view.persist(); } },
        { sep: true },
        { label: '双行显示', checked: view.linesMode === 2, keep: true, run: () => { view.linesMode = view.linesMode === 2 ? 1 : 2; view.measure(); view.persist(); } },
        { label: '卡拉OK 逐字高亮', checked: view.karaoke, keep: true, run: () => { view.karaoke = !view.karaoke; view.persist(); } },
        { label: '锁定位置（不可拖动）', checked: view.locked, keep: true, run: () => { view.locked = !view.locked; view.persist(); } },
        { label: '总在最前', checked: view.onTop, keep: true, run: () => { view.onTop = !view.onTop; view.applyBox(); view.persist(); } },
        { sep: true },
        { label: '位置回到屏幕底部', run: () => { view.dragged = false; view.box = null; view.applyBox(); view.persist(); } },
        { label: '关闭桌面歌词', run: () => this.toggleDeskLyric(false) },
        { sep: true },
        { label: '返回', go: 'main' },
      ];
    }

    return [
      { label: playing ? '暂停' : '播放', run: () => this.toggle() },
      { label: '上一首', run: () => this.prevTrack(), disabled: !hasTracks },
      { label: '下一首', run: () => this.nextTrack(), disabled: !hasTracks },
      { label: '停止', run: () => this.stop(), disabled: !hasTracks },
      { sep: true },
      { label: '添加音乐文件…', run: () => this.openFiles() },
      { label: '添加文件夹…', run: () => this.openFolder() },
      { label: '载入站点曲库', run: () => this.loadSiteTracks() },
      { label: '播放模式：' + (PLAY_MODES[this.state.playMode] || PLAY_MODES[0]).label, run: () => this.cycleMode() },
      { sep: true },
      { label: '皮肤：' + (this.skin ? this.skin.name : '未加载'), go: 'skins' },
      { label: '视觉效果…', go: 'visual' },
      { label: '均衡器预置…', go: 'presets', disabled: !this.state.showEq },
      { label: '桌面歌词', checked: this.state.deskLyric, run: () => this.toggleDeskLyric() },
      { label: '桌面歌词设置…', go: 'desklyric', disabled: !this.state.deskLyric },
      { sep: true },
      { label: '均衡器', checked: this.state.showEq, run: () => { this.state.showEq = !this.state.showEq; this.refit(); this.persist(); } },
      { label: '播放列表', checked: this.state.showList, run: () => { this.state.showList = !this.state.showList; this.refit(); this.persist(); } },
      { label: '歌词秀', checked: this.state.showLyric, run: () => { this.state.showLyric = !this.state.showLyric; this.refit(); this.persist(); } },
      { label: '音乐窗', checked: this.state.showBrowser, run: () => this.toggleBrowser() },
      { label: '迷你模式', checked: this.state.compact, run: () => this.setCompact(!this.state.compact) },
      {
        label: '缩放：' + Math.round(this.state.zoom * 100) + '%',
        run: () => {
          const list = [0.75, 1, 1.25, 1.5];
          const i = list.findIndex((z) => Math.abs(z - this.state.zoom) < 0.01);
          this.state.zoom = list[(i + 1) % list.length];
          this.releaseCamera();
          this.persist();
        },
      },
      { label: '恢复默认布局', run: () => { this.clearSavedLayout(); this.resetLayout(); this.releaseCamera(); this.showToast('已恢复默认布局'); } },
      { sep: true },
      { label: '总在最前', checked: this.state.onTop, run: () => { this.state.onTop = !this.state.onTop; this.applyOnTop(); this.persist(); } },
      { label: '关于 千千静听', run: () => this.showToast('千千静听 for Web · 界面按皮肤 Skin.xml 逐像素还原') },
    ];
  }

  // 静态索引只含文件名：打开皮肤菜单时，按页从 .skn 里补读名称/作者（只解压 Skin.xml）。
  hydrateSkinMeta(items) {
    for (const skin of items) {
      if (skin.name || skin._metaState) continue;
      skin._metaState = 'loading';
      loadSkinMeta(skin).then((meta) => {
        skin.name = meta.name || String(skin.file || skin.id || '').replace(/\.skn$/i, '');
        skin.author = meta.author || '';
        skin._metaState = 'done';
      }).catch(() => {
        // 读取失败就退回文件名显示，别让菜单一直停在“加载中”
        skin.name = String(skin.file || skin.id || '').replace(/\.skn$/i, '');
        skin._metaState = 'done';
      });
    }
  }

  // 皮肤一页 12 套，143 套也能翻完；滚轮同样翻页。
  skinRows() {
    const pageSize = 12;
    const list = this.skinList.filter((s) => s.ok !== false);
    const pages = Math.max(1, Math.ceil(list.length / pageSize));
    // 页码和行滚动位置必须分开：共用一个 scroll 时，翻页翻不动（每帧都被行滚动夹住）
    const page = clamp(this.menu.page | 0, 0, pages - 1);
    this.menu.page = page;
    const start = page * pageSize;
    const pageItems = list.slice(start, start + pageSize);
    this.hydrateSkinMeta(pageItems);
    const nameOf = (skin) => skin.name || String(skin.file || skin.id || '').replace(/\.skn$/i, '');
    // 「梦.破晓」「Short Eye」「TTP Classic」在 143 套里都有重名，光看名字选不出是哪套，
    // 重名的补一个来源后缀（作者或文件名）
    const counts = new Map();
    const authorCounts = new Map();
    for (const skin of list) {
      const name = nameOf(skin);
      counts.set(name, (counts.get(name) || 0) + 1);
      const key = `${name}\u0000${skin.author || ''}`;
      authorCounts.set(key, (authorCounts.get(key) || 0) + 1);
    }
    const labelOf = (skin) => {
      const name = nameOf(skin);
      if ((counts.get(name) || 0) < 2) return name;
      const authorKey = `${name}\u0000${skin.author || ''}`;
      // 连作者都撞名（HiFi 3.1 / 炫紫神话 各有一对）就只能靠文件名区分
      if ((authorCounts.get(authorKey) || 0) > 1) {
        const base = String(skin.file || skin.id).replace(/\.skn$/i, '');
        return `${name}（${base}）`;
      }
      const tagText = skin.author || String(skin.file || skin.id).replace(/\.skn$/i, '');
      return `${name}（${tagText}）`;
    };
    const rows = [{ label: '皮肤  ' + (page + 1) + '/' + pages + '（滚轮翻页）', head: true }];
    for (const skin of pageItems) {
      rows.push({
        label: labelOf(skin),
        checked: this.skin && this.skin.id === skin.id,
        run: () => this.setSkin(skin.id, false),
      });
    }
    rows.push({ sep: true });
    rows.push({ label: '上一页', disabled: page <= 0, keep: true, run: () => this.flipSkinPage(-1) });
    rows.push({ label: '下一页', disabled: page >= pages - 1, keep: true, run: () => this.flipSkinPage(1) });
    return rows;
  }

  visualRows() {
    const auto = this.state.visualMode == null;
    const visual = (this.skin && this.skin.visual) || { type: 0 };
    return [
      { label: '按皮肤设置', checked: auto, run: () => this.setVisualMode(null) },
      { sep: true },
      { label: '频谱柱', checked: !auto && this.state.visualMode === 0, run: () => this.setVisualMode(0) },
      { label: '示波线', checked: !auto && this.state.visualMode === 1, run: () => this.setVisualMode(1) },
      { label: '梦幻星空', checked: !auto && this.state.visualMode === 2, run: () => this.setVisualMode(2) },
      { sep: true },
      { label: '加宽频带', checked: !!this.state.wide, run: () => { this.state.wide = !this.state.wide; this.persist(); } },
      { label: '拖影', checked: this.state.blur !== false, run: () => { this.state.blur = this.state.blur === false; this.persist(); } },
      { label: '点阵显示剩余时间', checked: !!this.state.showRemaining, run: () => { this.state.showRemaining = !this.state.showRemaining; this.persist(); } },
      { sep: true },
      { label: '皮肤默认：' + ['频谱柱', '示波线', '梦幻星空'][Math.min(2, visual.type || 0)], head: true },
    ];
  }

  presetRows() {
    return Object.keys(EQ_PRESETS).map((name) => ({
      label: name,
      checked: this.state.activePreset === name,
      run: () => this.applyPreset(name),
    }));
  }

  // ------------------------------------------------------------ 菜单动作
  applyPreset(name) {
    const bands = EQ_PRESETS[name];
    if (!bands) return;
    this.state.activePreset = name;
    this.audio.setBands(bands.slice(0));
    if (!this.audio.eqOn) this.audio.setEqOn(true);
    this.persist();
    this.showToast('均衡器预设：' + name);
  }

  // 歌词偏移是用户手动微调，改完要立刻重算当前行，并落盘（以前改完只在下次换行才生效、
  // 而且关掉就丢）
  shiftLyricOffset(delta) {
    this.lyricOffset = Math.round(((this.lyricOffset || 0) + delta) * 10) / 10;
    this.lyricOffset = clamp(this.lyricOffset, -5, 5);
    this.reindexLyric();
    this.showToast('歌词偏移 ' + this.lyricOffset.toFixed(1) + ' 秒');
  }

  reindexLyric() {
    this.lyricIndex = lyricIndexAt(this.lyricLines, this.audio.position + (this.lyricOffset || 0));
    this._deskLyricText = null;
    this.persist();
  }

  copyText(text) {
    if (!text) return;
    const done = () => this.showToast('已复制：' + (text.length > 28 ? text.slice(0, 28) + '…' : text));
    const fallback = () => {
      // http 非 localhost / file:// 下没有 navigator.clipboard，退回到隐藏 textarea + execCommand
      try {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
        document.body.append(area);
        area.select();
        const ok = document.execCommand && document.execCommand('copy');
        area.remove();
        if (ok) done();
        else this.showToast('复制失败，浏览器不允许写剪贴板');
      } catch {
        this.showToast('复制失败，浏览器不允许写剪贴板');
      }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(fallback);
    } else {
      fallback();
    }
  }

  showTrackInfo(track) {
    if (!track) return;
    // 时长要用「这首歌自己的」：以前一律拿当前播放曲目的时长，
    // 右键第 8 首看到的是正在播那首的长度。
    const isCurrent = this.currentTrack === track;
    const dur = track.duration > 0 ? track.duration : (isCurrent ? this.audio.duration : 0);
    const bits = [
      '歌名：' + (track.title || '未知'),
      '歌手：' + (track.artist || '未知'),
      '时长：' + (dur > 0 ? this.formatDurationCn(dur) : '未知'),
      '格式：' + (track.ext || '未知'),
      track.size > 0 ? '大小：' + this.formatBytes(track.size) : null,
      track.online ? '来源：在线音乐' : (track.url ? '来源：本地曲库' : '来源：本地文件'),
    ].filter(Boolean);
    this.showToast(bits.join('　'));
  }

  // 「下一首播放」：只调整默认播放列表的顺序；音乐窗在线播放时不改动在线歌单队列。
  playNextAfter(index) {
    if (this.playSource !== 'local') { this.showToast('音乐窗在线播放时不能调整默认播放列表'); return; }
    const queue = this.tracks;
    const track = queue[index];
    const current = this.localIndex;
    if (!track || current < 0) { this.showToast('还没有正在播放的曲目'); return; }
    if (index === current) { this.showToast('这首歌正在播放'); return; }
    const target = current + 1;
    const [moved] = queue.splice(index, 1);
    const dest = index < target ? target - 1 : target;
    queue.splice(dest, 0, moved);
    if (index < current) this.localIndex -= 1;
    this.state.currentIndex = this.localIndex;
    this.showToast('已排到下一首：' + (moved.title || ''));
  }

  // ------------------------------------------------------------ 菜单绘制
  menuMetric() {
    const list = (this.skin && this.skin.colors && this.skin.colors.list) || {};
    let px = list.px > 0 ? list.px : 12;
    px = clamp(Math.round(px), 12, 17);
    const face = list.face || 'Microsoft YaHei';
    return {
      px,
      font: `${px}px "${face}", "Microsoft YaHei", "SimSun", sans-serif`,
      rowH: Math.round(px * 1.6),
      sepH: Math.max(5, Math.round(px * 0.5)),
      pad: 4,
      markW: Math.round(px * 1.55),
      padX: Math.round(px * 0.7),
    };
  }

  menuPalette() {
    // 右键菜单是客户端画的 Win32 菜单，不是播放列表底板：跟着列表色走会变成
    // 黑底白字的「暗色菜单」，跟千千静听原版差得远。这里固定用经典浅灰菜单色。
    return {
      bg: [250, 249, 246, 252],
      text: [255, 18, 20, 24],
      sel: [255, 49, 106, 197],
      ink: [255, 255, 255, 255],
      dim: [255, 150, 152, 156],
      edge: [255, 138, 140, 146],
    };
  }

  drawMenu() {
    const layer = this.menuLayer;
    const ctx = this.menuCtx;
    if (!layer || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const W = window.innerWidth;
    const H = window.innerHeight;
    if (layer.width !== Math.round(W * dpr) || layer.height !== Math.round(H * dpr)) {
      layer.width = Math.round(W * dpr);
      layer.height = Math.round(H * dpr);
      layer.style.width = W + 'px';
      layer.style.height = H + 'px';
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const menu = this.menu;
    if (!menu) return;

    const metric = this.menuMetric();
    const geo = this.measureMenu();
    const color = this.menuPalette();
    const x = Math.round(menu.x);
    const y = Math.round(menu.y);

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = rgba(color.bg);
    ctx.fillRect(x, y, geo.w, geo.h);
    ctx.restore();

    ctx.strokeStyle = rgba(color.edge);
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, geo.w - 1, geo.h - 1);

    ctx.font = metric.font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    let cy = y + geo.pad;
    geo.rows.forEach((row, index) => {
      if (row.sep) {
        ctx.fillStyle = rgba(color.dim, 0.5);
        ctx.fillRect(x + metric.padX, Math.round(cy + metric.sepH / 2), geo.w - metric.padX * 2, 1);
        cy += metric.sepH;
        return;
      }
      const hot = index === menu.hover && !row.head && !row.disabled;
      if (hot) {
        ctx.fillStyle = rgba(color.sel);
        ctx.fillRect(x + 1, cy, geo.w - 2, metric.rowH);
      }
      const ink = row.disabled ? rgba(color.dim) : (hot ? rgba(color.ink) : rgba(color.text));
      ctx.fillStyle = ink;
      if (row.check || row.checked) {
        // 手画对勾：皮肤自带字体不一定有 ✓，画出来在哪套皮肤上都一样清楚
        const gx = x + metric.padX;
        const gy = cy + metric.rowH / 2;
        ctx.strokeStyle = ink;
        ctx.lineWidth = Math.max(1, Math.round(metric.px * 0.15));
        ctx.beginPath();
        ctx.moveTo(gx + 1, gy);
        ctx.lineTo(gx + metric.px * 0.38, gy + metric.px * 0.38);
        ctx.lineTo(gx + metric.px * 0.95, gy - metric.px * 0.38);
        ctx.stroke();
      }
      ctx.fillStyle = ink;
      ctx.fillText(String(row.label || ''), x + metric.padX + metric.markW, cy + metric.rowH / 2 + 0.5);
      if (row.go) {
        ctx.textAlign = 'right';
        ctx.fillText('›', x + geo.w - metric.padX, cy + metric.rowH / 2);
        ctx.textAlign = 'left';
      }
      cy += metric.rowH;
    });
  }

  // ------------------------------------------------------------ 指针交互
  onPointerDown(e) {
    if (this.menu) { this.closeMenu(); }
    // 只处理左键/触摸/笔：右键走 contextmenu，中键是系统滚动，不该选中行或拖窗口
    if (e.button != null && e.button !== 0) return;
    // 抓住指针：拖动时窗口跟手会慢半拍，光标常常跑到画布外面，
    // 没有 capture 就会丢 pointermove，表现出来就是「拖一下卡一下」。
    const target = this.curTarget();
    if (!target) return;
    // 抓住指针：拖动时窗口跟手会慢半拍，光标常常跑到画布外面，
    // 没有 capture 就会丢 pointermove，表现出来就是「拖一下卡一下」。
    try { target.canvas.setPointerCapture(e.pointerId); } catch { /* 合成事件没有真实指针 */ }
    this.dragTarget = target;
    this.dragPointerId = e.pointerId;
    const { x, y } = this.toSkinCoords(e);
    const hit = this.hitTest(x, y);
    this.lastHit = hit;
    this.pointer.x = x;
    this.pointer.y = y;
    this.pointer.down = { x, y, hit, moved: false, clientX: e.clientX, clientY: e.clientY };
    if (!hit) return;
    if (hit.kind === 'plist-collapse') {
      this.state.sidebarCollapsed = !this.state.sidebarCollapsed;
      this.persistSoon();
      return;
    }
    if (hit.kind === 'plist') { this.showPlaylistView(hit.id); return; }
    if (hit.kind === 'button') { this.pointer.pressedTag = hit.tag; return; }
    if (hit.kind === 'seek' || hit.kind === 'volume' || hit.kind === 'slider') {
      this.pointer.drag = { kind: 'slider', hit };
      this.applySlider(hit, x, y);
      return;
    }
    if (hit.kind === 'row') {
      const index = hit.index;
      const qlen = this.playlistViewTracks.length;
      if (e.shiftKey && this.selection.size) {
        // 锚点必须是“上一次点的那一行”。以前取 [...selection].pop()，也就是选中集里序号最大的那行，
        // 先点第 5 行再 Ctrl 点第 2 行，Shift 点第 6 行会按 5 起算，圈错一大片。
        const anchor = Number.isInteger(this.selAnchor) && this.selAnchor >= 0 && this.selAnchor < qlen
          ? this.selAnchor : index;
        const [a, b] = index < anchor ? [index, anchor] : [anchor, index];
        this.selection.clear();
        for (let i = a; i <= b; i += 1) this.selection.add(i);
      } else if (e.ctrlKey || e.metaKey) {
        if (this.selection.has(index)) this.selection.delete(index);
        else this.selection.add(index);
        this.selAnchor = index;
      } else {
        this.selection.clear();
        this.selection.add(index);
        this.selAnchor = index;
      }
      return;
    }
    if (hit.kind === 'scrollthumb') {
      this.pointer.drag = { kind: 'thumb', hit, y0: y, scroll0: this.state.scroll };
      return;
    }
    if (hit.kind === 'scrollup' || hit.kind === 'scrolldown') {
      const max = Math.max(0, this.playlistViewTracks.length - (this.listRows || 8));
      this.setViewScroll(clamp(this.state.scroll + (hit.kind === 'scrollup' ? -1 : 1), 0, max));
      this.persist();
      return;
    }
    if (hit.kind === 'lyricline') { this.audio.seek(hit.time); return; }
    // 点在频谱/示波器上：切换频谱样式（和右键菜单里的三项同一个开关）
    if (hit.kind === 'visual') { this.cycleVisual(); return; }
    if (hit.kind === 'panel') {
      // 拖皮肤空白处 = 拖这个面板所在的窗口：主窗拖主窗，歌词/列表/均衡器各拖各的
      const key = target.key;
      const windowPos = this.opts.getWindowPos ? this.opts.getWindowPos(key) : null;
      if (!windowPos || !this.opts.moveWindow) return;
      this.pointer.dragging = true;
      this.pointer.pressedTag = null;
      this.pointer.drag = {
        kind: 'panel', panel: hit.panel, key, target,
        window: windowPos,
        client: { x: e.clientX, y: e.clientY },
        start: { x: e.clientX, y: e.clientY },
      };
      // 这一拖移动的是整个窗口，期间不用重绘画布
      this.draggingWindow = true;
      target.canvas.style.cursor = 'move';
    }
  }

  // 点频谱切换样式：当前皮肤自带的 → 频谱柱 → 示波线 → 梦幻星空 循环
  cycleVisual() {
    const base = this.skin ? Math.min(2, this.skin.visual.type || 0) : 0;
    const cur = this.state.visualMode == null ? base : this.state.visualMode;
    this.state.visualMode = (cur + 1) % 3;
    this.persist();
    this.showToast('频谱样式：' + VISUAL_NAMES[this.state.visualMode]);
  }

  applySlider(hit, x, y) {
    const m = hit.mapped || hit;
    const ratio = clamp(hit.vertical
      ? 1 - (y - m.y) / Math.max(1, m.h)
      : (x - m.x) / Math.max(1, m.w), 0, 1);
    if (hit.kind === 'seek') {
      const dur = this.audio.duration || (this.currentTrack || {}).duration || 0;
      if (dur > 0) this.audio.seek(ratio * dur);
      return;
    }
    if (hit.kind === 'volume') { this.audio.setVolume(ratio * 100); this.persistSoon(); return; }
    switch (hit.tag) {
      case 'balance': this.audio.setBalance(ratio * 200 - 100); this.persistSoon(); break;
      case 'surround': this.audio.setSurround(ratio * 100); this.persistSoon(); break;
      case 'preamp': this.audio.setPreamp(ratio * 24 - 12); this.persistSoon(); break;
      default:
        if (hit.bandIndex != null) {
          this.audio.setBand(hit.bandIndex, ratio * 24 - 12);
          // 手动拖过某一段就不再算"预设音效"了，否则菜单里会一直勾着上一个预设
          this.state.activePreset = null;
          this.persistSoon();
        }
        break;
    }
  }

  onPointerMove(e) {
    const { x, y } = this.toSkinCoords(e);
    this.pointer.x = x;
    this.pointer.y = y;
    // 记录"按下后有没有移动过"：用来区分点击和拖拽
    if (this.pointer.down && !this.pointer.down.moved) {
      const dx = (e.clientX || 0) - (this.pointer.down.clientX || 0);
      const dy = (e.clientY || 0) - (this.pointer.down.clientY || 0);
      if (Math.hypot(dx, dy) > 4) this.pointer.down.moved = true;
    }
    if (this.pointer.drag) {
      const drag = this.pointer.drag;
      if (drag.kind === 'slider') { this.applySlider(drag.hit, x, y); return; }
      if (drag.kind === 'panel') {
        // 窗口跟着鼠标走：用屏幕坐标算位移（窗口自己在动，皮肤坐标会被 rect 变化抵消掉）
        const c = drag.client;
        this.opts.moveWindow(
          drag.key,
          drag.window.x + (e.clientX - c.x),
          drag.window.y + (e.clientY - c.y),
        );
        return;
      }
      if (drag.kind === 'thumb') {
        const geo = drag.hit.geo;
        if (!geo || geo.maxScroll <= 0) return;
        const span = Math.max(1, geo.track.h - (geo.thumb ? geo.thumb.h : 0));
        const delta = ((y - drag.y0) / span) * geo.maxScroll;
        this.setViewScroll(clamp(Math.round(drag.scroll0 + delta), 0, geo.maxScroll));
        return;
      }
    }

    const hit = this.hitTest(x, y);
    // hoverTag 对所有带 tag 的热区都记（按钮、滑杆、滚动条），
    // 以前只记按钮，滑杆/滚动条永远没有悬停态。
    const tag = hit && hit.tag ? hit.tag : null;
    if (tag !== this.pointer.hoverTag) this.pointer.hoverTag = tag;
    this.pointer.hoverRow = hit && hit.kind === 'row' ? hit.index : null;
    const wantCursor = hit && (hit.kind === 'seek' || hit.kind === 'volume' || hit.kind === 'slider'
      || hit.kind === 'visual' || hit.kind === 'plist' || hit.kind === 'plist-collapse' || hit.kind === 'row') ? 'pointer' : 'default';
    const cv = this.curTarget()?.canvas;
    if (cv && cv.style.cursor !== 'move' && cv.style.cursor !== wantCursor) cv.style.cursor = wantCursor;
  }

  snapPosition(key, nx, ny) {
    const pos = this.positions[key];
    if (!pos) return { x: nx, y: ny };
    const others = Object.entries(this.positions)
      .filter(([k]) => k !== key)
      .map(([, p]) => p);
    const T = 7;
    let x = nx;
    let y = ny;
    for (const o of others) {
      if (Math.abs(x - o.x) < T) x = o.x;
      else if (Math.abs(x + pos.w - (o.x + o.w)) < T) x = o.x + o.w - pos.w;
      else if (Math.abs(x - (o.x + o.w)) < T) x = o.x + o.w;
      else if (Math.abs(x + pos.w - o.x) < T) x = o.x - pos.w;
      if (Math.abs(y - o.y) < T) y = o.y;
      else if (Math.abs(y + pos.h - (o.y + o.h)) < T) y = o.y + o.h - pos.h;
      else if (Math.abs(y - (o.y + o.h)) < T) y = o.y + o.h;
      else if (Math.abs(y + pos.h - o.y) < T) y = o.y - pos.h;
    }
    return { x, y };
  }

  onPointerUp(e) {
    const upTarget = this.dragTarget || this.curTarget();
    if (this.dragPointerId != null) {
      try { upTarget?.canvas.releasePointerCapture(this.dragPointerId); } catch { /* ignore */ }
      this.dragPointerId = null;
    }
    this.dragTarget = null;
    if (!this.pointer.drag) {
      const down = this.pointer.down;
      const hit = down && down.hit;
      // 必须"按下和松开都在同一个按钮上"才算点击：以前只比 pressedTag，
      // 按着按钮拖到窗口外松手也会触发（很容易误点"清空列表"）。
      if (hit && hit.kind === 'button' && this.pointer.pressedTag === hit.tag && !down.moved) {
        const { x, y } = this.toSkinCoords(e);
        const upHit = this.hitTest(x, y);
        if (upHit && upHit.kind === 'button' && upHit.tag === hit.tag) {
          this.runAction(hit.action, hit);
        }
      }
      this.pointer.pressedTag = null;
      this.pointer.down = null;
      return;
    }
    const drag = this.pointer.drag;
    this.pointer.drag = null;
    this.pointer.dragging = false;
    this.pointer.pressedTag = null;
    this.pointer.down = null;
    this.draggingWindow = false;
    if (drag.target?.canvas) drag.target.canvas.style.cursor = 'default';
    if (drag.kind === 'panel') {
      // 拖完了：由外壳判断这个窗口是贴回主窗口（吸附成一组）还是拆出去独立
      this.opts.onWindowDragEnd?.(drag.key, drag.start, e);
    }
  }

  // 指针被系统取消（切窗口、触摸被手势接管）：把拖动态收干净，
  // 否则下一次移动会带着旧的拖动继续改面板位置。
  onPointerCancel() {
    const t = this.pointer.drag && this.pointer.drag.target;
    this.pointer.drag = null;
    this.pointer.dragging = false;
    this.pointer.down = null;
    this.pointer.pressedTag = null;
    this.draggingWindow = false;
    if (t?.canvas) t.canvas.style.cursor = 'default';
  }

  onWheel(e) {
    e.preventDefault();
    const { x, y } = this.toSkinCoords(e);
    const hit = this.hitTest(x, y);
    // deltaMode 0=像素 1=行 2=页：触控板一次能发几十像素的 deltaY，
    // 按"次数"滚动会一下跳好几行，这里统一折算成"行"。
    // 折算结果必须是整数：以前 300/40 得到 7.5 行，scroll 变成 7.5 之后
    // tracks[7.5] 是 undefined，画到第二行就抛异常，整块列表只剩一行"8.5."。
    const unit = e.deltaMode === 1 ? 1 : e.deltaMode === 2 ? 5 : 40;
    const raw = (e.deltaY / unit) || (e.deltaY > 0 ? 1 : e.deltaY < 0 ? -1 : 0);
    const steps = e.deltaY > 0 ? Math.max(1, Math.round(raw)) : Math.min(-1, Math.round(raw));
    // 指针在左侧歌单栏上滚轮时滚动歌单清单（照 QYMusic：左栏滚列表，右侧才滚曲目）
    const sgeo = this.listSidebarGeo;
    if (hit && hit.panel === 'playlist' && sgeo && sgeo.w > 0
      && x >= sgeo.x && x <= sgeo.x + sgeo.w && y >= sgeo.y && y <= sgeo.y + sgeo.h) {
      const next = clamp((this.sidebarScroll || 0) + (steps || 1), 0, Math.max(0, sgeo.maxScroll || 0));
      if (next !== this.sidebarScroll) {
        this.sidebarScroll = next;
        this.persistSoon();
      }
      return;
    }
    if (hit && (hit.panel === 'playlist' || hit.kind === 'row' || hit.kind === 'scrollthumb'
      || hit.kind === 'scrollup' || hit.kind === 'scrolldown')) {
      const rows = Math.max(1, this.listRows || 8);
      const max = this.listScrollMax != null ? this.listScrollMax : Math.max(0, this.playlistViewTracks.length - rows);
      const next = clamp(this.state.scroll + (steps || 1), 0, max);
      if (next !== this.state.scroll) {
        this.setViewScroll(next);
        this.persistSoon();
      }
      return;
    }
    // 音量滑轮只在播放器/迷你条上生效：以前在词窗、均衡器上滚滚轮也会悄悄改音量
    if (!hit || (hit.panel !== 'player' && hit.panel !== 'mini')) return;
    if (hit.kind === 'seek' || hit.kind === 'volume' || hit.kind === 'slider') return;
    this.audio.setVolume(this.audio.volume + (e.deltaY > 0 ? -2 : 2));
    this.persistSoon();
  }

  onDoubleClick(e) {
    const { x, y } = this.toSkinCoords(e);
    const hit = this.hitTest(x, y);
    if (hit && hit.kind === 'row') {
      const view = this.playlistViews[this.playlistViewId];
      if (view && view.kind === 'online') this.playOnlinePlaylist(view.playlistId, hit.index);
      else this.playLocalIndex(hit.index);
      return;
    }
    // 只认"面板空白/频谱"才切迷你模式：以前双击播放键、下一首键也会把窗口缩掉
    if (!hit || (hit.kind !== 'panel' && hit.kind !== 'visual')) return;
    if (hit.panel === 'player' || hit.panel === 'mini') {
      this.setCompact(!this.state.compact);
    }
  }

  openFiles() { this.filePicker.click(); }

  // 客户端「添加文件夹」：网页里用 webkitdirectory 的一次性 input 实现
  openFolder() {
    const input = document.createElement('input');
    input.type = 'file';
    input.webkitdirectory = true;
    input.multiple = true;
    input.style.display = 'none';
    input.onchange = () => {
      const files = [...input.files].filter((f) => /\.(mp3|wav|ogg|m4a|aac|flac|opus)$/i.test(f.name));
      if (!files.length) this.showToast('文件夹里没有可播放的音频');
      else this.addFiles(files);
      input.remove();
    };
    document.body.appendChild(input);
    input.click();
  }

  setVisualMode(mode) {
    this.state.visualMode = mode == null
      ? (this.skin ? Math.min(2, this.skin.visual.type || 0) : 0)
      : mode;
    this.persist();
  }

  async addFiles(files, opts = {}) {
    if (!files || !files.length) return [];
    const audioFiles = [];
    const lrcFiles = [];
    for (const file of files) {
      if (!file || typeof file.name !== 'string') continue;
      if (/\.lrc$/i.test(file.name)) { lrcFiles.push(file); continue; }
      const looksAudio = (file.type && file.type.startsWith('audio')) || AUDIO_RE.test(file.name);
      if (!looksAudio) continue;
      audioFiles.push(file);
    }

    // 先把这一批里的歌词全部建好索引再配曲目：原来是一边走一边配，
    // 「音频在前、歌词在后」的顺序永远配不上（一次拖入 mp3+lrc 时最常见）。
    const lrcByStem = new Map(this.pendingLrc);
    for (const file of lrcFiles) {
      lrcByStem.set(file.name.replace(/\.lrc$/i, '').toLowerCase(), file);
    }

    const added = [];
    const seen = new Set(this.tracks.map((t) => (t.file ? `f:${t.file.name}:${t.file.size}` : `u:${t.url}`)));
    for (const file of audioFiles) {
      // 一次拖 1000 首进来会直接把内存和列表都压垮，客户端也有类似的保护
      if (added.length >= 500) { this.showToast('单次最多添加 500 首，其余已忽略'); break; }
      const key = `f:${file.name}:${file.size}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const ext = (file.name.match(/\.[^.]+$/) || [''])[0];
      const stem = file.name.slice(0, file.name.length - ext.length);
      const parts = stem.split(/\s+-\s+/);
      const track = {
        id: this.trackSeq++,
        stem: stem.toLowerCase(),
        title: parts.length > 1 ? parts.slice(1).join(' - ') : stem,
        artist: parts.length > 1 ? parts[0] : '',
        duration: 0,
        ext: (file.name.split('.').pop() || '').toLowerCase(),
        size: file.size || 0,
        file,
        objectUrl: null,
        lrcFile: lrcByStem.get(stem.toLowerCase()) || null,
      };
      this.tracks.push(track);
      added.push(track);
    }

    if (!added.length && lrcFiles.length) {
      // 只丢了歌词：挂到同名的曲目上（包括已经在列表里的），并立刻刷新当前歌词
      let matched = 0;
      for (const track of this.tracks) {
        const lrc = lrcByStem.get(track.stem);
        if (lrc && track.lrcFile !== lrc) { track.lrcFile = lrc; matched += 1; }
      }
      const current = this.tracks[this.state.currentIndex];
      if (current) { this.lyricCache.clear(); this.loadLyrics(current); }
      this.showToast(matched ? `已为 ${matched} 首曲目匹配歌词` : `已载入 ${lrcFiles.length} 个歌词文件，但没有找到同名曲目`);
      return added;
    }
    if (!added.length) {
      if (audioFiles.length) this.showToast('这些曲目已经在列表里了');
      else if (!lrcFiles.length) this.showToast('这些文件里没有可播放的音频');
      return added;
    }
    for (const track of added) this.probeTrack(track);
    if (this.state.currentIndex < 0) {
      this.state.currentIndex = 0;
      this.selection.add(0);
      this.loadLyrics(this.tracks[0]);
    }

    if (added.length) this.showPlaylistView('default', { silent: true });
    // 拖放/选完直接开唱：没有正在播放的曲目时，从刚加进来的第一首开始。
    const idle = !this.state.playing || this.state.currentIndex < 0 || !this.audio.el.src;
    if (added.length && (opts.play || idle)) {
      const index = this.tracks.indexOf(added[0]);
      this.playLocalIndex(index);
      this.showToast(`已添加 ${added.length} 首，正在播放：${added[0].title}`);
    } else {
      this.showToast(`已添加 ${added.length} 首`);
    }
    this.persist();
    return added;
  }

  async loadSiteTracks(opts = {}) {
    try {
      const res = await fetch('music/index.json', { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      const added = [];
      for (const item of data.tracks || []) {
        if (!item || !item.url) continue;
        const existing = this.tracks.find((t) => t.url === item.url);
        if (existing) {
          // 上次存下来的曲目可能没有歌词地址（早期版本不存 lrcUrl），补上就行。
          if (!existing.lrcUrl && item.lrc) existing.lrcUrl = item.lrc;
          if (!existing.size && item.size) existing.size = item.size;
          continue;
        }
        added.push({
          id: this.trackSeq++,
          stem: String(item.name || item.title || '').replace(/\.[^.]+$/, '').toLowerCase(),
          title: item.title || String(item.name || '').replace(/\.[^.]+$/, ''),
          artist: item.artist || '',
          duration: 0,
          ext: String(item.name || '').split('.').pop().toLowerCase(),
          size: item.size || 0,
          url: item.url,
          lrcUrl: item.lrc || null,
        });
      }
      this.tracks.push(...added);
      for (const track of added) this.probeTrack(track);
      if (added.length) {
        // startup 恢复曲库时不该弹提示（以前这个 quiet 参数根本没被读取）
        if (!opts.quiet) this.showToast(`已载入 ${added.length} 首曲目`);
        this.persist();
        if (this.localIndex < 0) {
          this.localIndex = 0;
          if (this.playSource === 'local' && this.state.currentIndex < 0) this.state.currentIndex = 0;
          this.loadLyrics(this.tracks[0]);
        }
      } else if (!opts.quiet) {
        this.showToast('曲库没有新曲目');
      }
    } catch {
      if (!opts.quiet) this.showToast('曲库读取失败，请先运行 npm run prepare:static');
    }
  }

  removeSelected() {
    if (!this.requireLocalPlaylistView()) return;
    if (!this.selection.size) { this.showToast('先在列表里选中要删除的曲目'); return; }
    // 播放列表窗永远操作默认播放列表；即使音乐窗正在放歌，也独立增删本地曲目。
    const currentLocal = this.tracks[this.localIndex];
    const wasLocalPlaying = this.playSource === 'local';
    const removed = [];
    const keep = this.tracks.filter((track, index) => {
      if (this.selection.has(index)) { removed.push(track); return false; }
      return true;
    });
    for (const track of removed) {
      // 本地文件的 ObjectURL 必须显式回收，否则整段音频会一直留在内存里
      if (track.objectUrl) { this.revokeObjectUrl(track.objectUrl); track.objectUrl = null; }
    }
    this.tracks = keep;
    this.selection.clear();
    this.localIndex = currentLocal ? this.tracks.indexOf(currentLocal) : -1;
    if (wasLocalPlaying) {
      this.state.currentIndex = this.localIndex;
      if (this.localIndex < 0) this.stop();
    }
    if (this.localIndex >= 0) this.selection.add(this.localIndex);
    const rows = Math.max(1, this.listRows || 8);
    this.state.scroll = clamp(this.state.scroll, 0, Math.max(0, this.tracks.length - rows));
    this.viewScrolls.default = this.state.scroll;
    this.persist();
    this.showToast(removed.length ? `已删除 ${removed.length} 首` : '没有可删除的曲目');
  }

  clearTracks() {
    if (!this.requireLocalPlaylistView()) return;
    if (!this.tracks.length) { this.showToast('播放列表已经是空的'); return; }
    const wasLocalPlaying = this.playSource === 'local';
    for (const track of this.tracks) {
      if (track.objectUrl) { this.revokeObjectUrl(track.objectUrl); track.objectUrl = null; }
    }
    this.tracks = [];
    this.selection.clear();
    this.localIndex = -1;
    if (wasLocalPlaying) {
      this.state.currentIndex = -1;
      this.state.scroll = 0;
      this.audio.stop();
      this.state.playing = false;
      this.lyricLines = [];
      this.lyricIndex = -1;
      this._deskLyricText = null;
    }
    this.trackSeq = 1;
    this.state.scroll = 0;
    this.viewScrolls.default = 0;
    // 清空后必须落盘，否则刷新页面曲库又整份长回来
    this.persist();
    this.showToast('播放列表已清空');
  }

  sortTracks() {
    if (!this.requireLocalPlaylistView()) return;
    if (!this.tracks.length) return;
    const wasLocalPlaying = this.playSource === 'local';
    const currentLocal = this.tracks[this.localIndex];
    this.tracks.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'zh-Hans-CN') ||
      (a.artist || '').localeCompare(b.artist || '', 'zh-Hans-CN'));
    this.localIndex = currentLocal ? this.tracks.indexOf(currentLocal) : -1;
    if (wasLocalPlaying) this.state.currentIndex = this.localIndex;
    this.selection.clear();
    if (this.localIndex >= 0) this.selection.add(this.localIndex);
    this.state.scroll = 0;
    this.viewScrolls.default = 0;
    this.persist();
    this.showToast('已按标题排序');
  }

  shuffleTracks() {
    if (!this.requireLocalPlaylistView()) return;
    if (!this.tracks.length) return;
    const wasLocalPlaying = this.playSource === 'local';
    // 打乱后要按对象引用把"本地正在播放的那首"找回来，避免影响音乐窗的在线队列。
    const currentLocal = this.tracks[this.localIndex];
    for (let i = this.tracks.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.tracks[i], this.tracks[j]] = [this.tracks[j], this.tracks[i]];
    }
    this.localIndex = currentLocal ? this.tracks.indexOf(currentLocal) : -1;
    if (wasLocalPlaying) this.state.currentIndex = this.localIndex;
    this.selection.clear();
    if (this.localIndex >= 0) this.selection.add(this.localIndex);
    this.state.scroll = 0;
    this.viewScrolls.default = 0;
    this.persist();
    this.showToast('播放列表已打乱');
  }

  // ---------------------------------------------------------------- 交互外围
  bindDrop() {
    const hint = document.getElementById('drop-hint');
    const show = () => hint && hint.classList.remove('hidden');
    const hide = () => hint && hint.classList.add('hidden');
    let depth = 0;
    const nodes = [this.host, this.stage, this.canvas].filter(Boolean);
    for (const node of nodes) {
      // 这些监听也走 listen()：窗口关掉后 dragenter 还会常驻，第 N 次打开就有 N 份
      this.listen(node, 'dragenter', (e) => {
        if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
        e.preventDefault();
        depth += 1;
        show();
      });
      this.listen(node, 'dragover', (e) => {
        if (!e.dataTransfer) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      });
      this.listen(node, 'dragleave', (e) => {
        if (!e.relatedTarget) { depth = 0; hide(); return; }
        depth = Math.max(0, depth - 1);
        if (!depth) hide();
      });
      this.listen(node, 'drop', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        depth = 0;
        hide();
        await this.handleDrop(e.dataTransfer);
      });
    }
  }

  // 拖进来的可能是：一堆文件、一个/多个文件夹、或者一条链接。
  async handleDrop(dt) {
    if (!dt) return;
    const entries = [];
    if (dt.items && dt.items.length) {
      for (const item of dt.items) {
        if (!item || item.kind !== 'file') continue;
        const entry = item.webkitGetAsEntry ? item.webkitGetAsEntry() : null;
        if (entry) entries.push(entry);
      }
    }
    if (entries.length) {
      const files = [];
      for (const entry of entries) await this.readEntry(entry, files);
      if (files.length) {
        await this.addFiles(files, { play: true });
        return;
      }
    }
    const files = dt.files ? [...dt.files] : [];
    if (files.length) {
      await this.addFiles(files, { play: true });
      return;
    }
    const url = String(dt.getData('text/uri-list') || dt.getData('text/plain') || '')
      .split(/\r?\n/).map((s) => s.trim()).find((s) => /^https?:|^file:|^\//i.test(s));
    if (url) this.addUrlTrack(url);
    else this.showToast('没有识别到音频文件');
  }

  // 递归展开文件夹条目（拖一个专辑文件夹进来也能整张加进列表）。
  readEntry(entry, out) {
    return new Promise((resolve) => {
      if (!entry) { resolve(); return; }
      if (entry.isFile) {
        entry.file((file) => { out.push(file); resolve(); }, () => resolve());
        return;
      }
      if (!entry.isDirectory) { resolve(); return; }
      const reader = entry.createReader();
      const collected = [];
      const readBatch = () => reader.readEntries(async (batch) => {
        if (!batch.length) {
          for (const child of collected) await this.readEntry(child, out);
          resolve();
          return;
        }
        collected.push(...batch);
        readBatch();
      }, () => resolve());
      readBatch();
    });
  }

  addUrlTrack(url) {
    const name = decodeURIComponent(url.split('/').pop() || '').replace(/[?#].*$/, '');
    if (!AUDIO_RE.test(name)) { this.showToast('这条链接不是音频文件'); return; }
    // 同一条链接重复拖进来不再追加一份
    if (this.tracks.some((t) => t.url === url)) {
      this.showToast('这首曲目已经在列表里了');
      return;
    }
    const stem = name.replace(/\.[^.]+$/, '');
    const parts = stem.split(/\s+-\s+/);
    const track = {
      id: this.trackSeq++,
      stem: stem.toLowerCase(),
      title: parts.length > 1 ? parts.slice(1).join(' - ') : stem,
      artist: parts.length > 1 ? parts[0] : '',
      duration: 0,
      ext: (name.split('.').pop() || '').toLowerCase(),
      size: 0,
      url,
      objectUrl: null,
    };
    this.tracks.push(track);
    this.probeTrack(track);
    this.playLocalIndex(this.tracks.length - 1);
    this.showToast('已添加链接并开始播放');
  }

  // 全局快捷键：只在播放器窗口处于活动态时生效。
  bindKeys() {
    this.listen(window, 'keydown', (e) => {
      if (!this.active || this.destroyed) return;
      const target = e.target;
      if (target && (/^(INPUT|SELECT|TEXTAREA)$/i.test(target.tagName) || target.isContentEditable)) return;
      // 菜单展开时方向键/回车属于菜单，不能同时去拖进度或调音量
      if (this.menu) {
        if (e.code === 'Escape') { e.preventDefault(); this.closeMenu(); return; }
        if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
          e.preventDefault();
          this.moveMenuHover(e.code === 'ArrowDown' ? 1 : -1);
          return;
        }
        if (e.code === 'Enter' || e.code === 'NumpadEnter') {
          e.preventDefault();
          this.activateMenuHover();
          return;
        }
        if (e.code !== 'Space') return;
      }
      // 按住不放时系统会连发 keydown：空格会来回切换播放/暂停，看着像按键失灵
      if (e.repeat && (e.code === 'Space' || e.code === 'KeyM' || e.code === 'KeyL'
        || e.code === 'KeyE' || e.code === 'KeyR' || e.code === 'KeyN' || e.code === 'KeyP')) return;
      switch (e.code) {
        case 'Space': e.preventDefault(); this.toggle(); break;
        case 'ArrowLeft': e.preventDefault(); this.audio.seek(this.audio.position - 5); break;
        case 'ArrowRight': e.preventDefault(); this.audio.seek(this.audio.position + 5); break;
        case 'ArrowUp': e.preventDefault(); this.audio.setVolume(this.audio.volume + 5); this.persistSoon(); break;
        case 'ArrowDown': e.preventDefault(); this.audio.setVolume(this.audio.volume - 5); this.persistSoon(); break;
        case 'KeyM': this.audio.setMuted(!this.audio.muted); break;
        case 'KeyL': this.state.showList = !this.state.showList; this.refit(); this.persist(); break;
        case 'KeyE': this.state.showEq = !this.state.showEq; this.refit(); this.persist(); break;
        case 'KeyR': this.state.showLyric = !this.state.showLyric; this.refit(); this.persist(); break;
        case 'KeyN': this.nextTrack(); break;
        case 'KeyP': this.prevTrack(); break;
        case 'Escape': this.closeMenu(); if (this.state.showBrowser) { this.state.showBrowser = false; this.refit(); this.persist(); } break;
        case 'KeyB': this.toggleBrowser(); break;
        case 'KeyO':
          if (e.ctrlKey || e.metaKey) { e.preventDefault(); this.openFiles(); }
          break;
        case 'KeyQ':
          if (e.ctrlKey || e.metaKey) { e.preventDefault(); this.runAction('exit'); }
          break;
        case 'Delete':
          // 焦点在列表上时 Del 删除所选，和客户端一致
          if (this.selection.size) { e.preventDefault(); this.removeSelected(); }
          break;
        default: break;
      }
    });
  }

  // 不使用 toast 浮层提示；保留接口仅记录日志，避免各调用点直接静默丢失原因。
  showToast(text) {
    console.info('[千千静听]', text);
  }

  // 拖音量/滚轮调音量会每帧触发一次 persist，同步写 localStorage 会卡住主线程。
  // 这里合并到 300ms 后写一次。
  persistSoon() {
    if (!this._ready) return;
    if (this._persistTimer) return;
    this._persistTimer = setTimeout(() => {
      this._persistTimer = 0;
      this.persist();
    }, 300);
  }

  persist() {
    if (this.destroyed) return;
    const current = this.currentTrack;
    const pending = this._pendingStart;
    const audioTime = Number(this.audio.position) || 0;
    const currentTime = pending ? pending.time : audioTime;
    // 刷新时浏览器会先把 <audio> 暂停再触发 pagehide，不能拿此刻的 audio.paused 判断；
      // 用播放器自己的播放意图 state.playing，刷新后才能继续自动播放。
      const wasPlaying = pending
        ? pending.autoplay && pending.token === this._playToken
        : (this.state.playing && !this.audio.ended);
    const localScroll = Math.max(0, Math.floor(Number(this.viewScrolls.default) || 0));
    const onlineScroll = this.onlineQueueId && this.viewScrolls[`online:${this.onlineQueueId}`] != null
      ? Math.max(0, Math.floor(Number(this.viewScrolls[`online:${this.onlineQueueId}`]) || 0))
      : Math.max(0, Math.floor(Number(this.settings.onlineScroll) || 0));
    const data = {
      skinId: this.settings.skinId,
      zoom: this.state.zoom,
      showList: this.state.showList,
      showEq: this.state.showEq,
      showLyric: this.state.showLyric,
      showBrowser: !!this.state.showBrowser,
      browserTab: this.state.browserTab === 1 ? 1 : 0,
      browserAutoStart: !!this.state.browserAutoStart,
      compact: this.state.compact,
      visualMode: this.state.visualMode,
      wide: this.state.wide,
      blur: this.state.blur,
      playMode: this.state.playMode,
      showRemaining: !!this.state.showRemaining,
      sidebarCollapsed: !!this.state.sidebarCollapsed,
      sidebarScroll: Math.max(0, Math.floor(Number(this.sidebarScroll) || 0)),
      onTop: !!this.state.onTop,
      deskLyric: !!this.state.deskLyric,
      // 桌面歌词的观感参数：字号/行数/卡拉OK/锁定/置顶/位置，全部落盘
      deskLyricFont: this.deskLyric ? this.deskLyric.font : this.settings.deskLyricFont,
      deskLyricLines: this.deskLyric ? this.deskLyric.linesMode : this.settings.deskLyricLines,
      deskLyricKaraoke: this.deskLyric ? this.deskLyric.karaoke : this.settings.deskLyricKaraoke,
      deskLyricLock: this.deskLyric ? this.deskLyric.locked : this.settings.deskLyricLock,
      deskLyricOnTop: this.deskLyric ? this.deskLyric.onTop : this.settings.deskLyricOnTop,
      deskLyricBox: this.deskLyric && this.deskLyric.dragged ? this.deskLyric.box : (this.settings.deskLyricBox || null),
      currentIndex: this.playSource === 'local' ? this.state.currentIndex : this.localIndex,
      scroll: localScroll,
      // 多歌单：当前查看的歌单、每个歌单的滚动位置，以及已经登记过的在线仓库歌单
      playlistViewId: this.playlistViewId,
      playlistScrolls: { ...this.viewScrolls },
      onlinePlaylistIds: this.playlistOrder.filter((id) => id !== 'default'),
      // 刷新恢复：播放来源（本地/在线）、在线歌单与曲目、进度、是否正在播放
      playSource: this.playSource,
      onlineQueueId: this.onlineQueueId || '',
      onlineQueueName: this.onlineQueueName || '',
      onlineIndex: this.onlineIndex,
      onlineTrackId: this.playSource === 'online' && current ? current.id : '',
      onlineScroll: onlineScroll,
      onlinePlaylistId: (this.browserView && this.browserView.onlinePlaylist) || this.settings.onlinePlaylistId || '',
      playbackLoaded: !!(pending || this.audio.el.getAttribute('src')),
      currentTime,
      wasPlaying,
      // 音量、静音、均衡器以前完全不落盘：调好的 EQ 一刷新就没了
      volume: this.audio.volume,
      muted: this.audio.muted,
      eqBands: this.audio.getBands(),
      preamp: this.audio.preamp,
      balance: this.audio.balance,
      surround: this.audio.surround,
      activePreset: this.state.activePreset || null,
      lyricOffset: this.lyricOffset || 0,
      hintShown: !!this.settings.hintShown,
      siteTracks: this.tracks.filter((t) => t.url && !t.file).map((t) => ({
        url: t.url, title: t.title, artist: t.artist, album: t.album,
        duration: t.duration, ext: t.ext, size: t.size, lrcUrl: t.lrcUrl || null,
      })),
    };
    try { localStorage.setItem(STORE_KEY, JSON.stringify(data)); } catch { /* 配额满/隐私模式：不阻塞播放 */ }
  }
}

