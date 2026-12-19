// 音乐窗内容层：画在皮肤 <browser> 矩形上面的可交互页面。
// 皮肤外壳（标题/工具按钮/页签/底条）由 Renderer.drawBrowser 画在 canvas 上；
// 这里负责皮肤给的 <browser> 矩形内部的页面：
//   · 皮肤版页签 1「音乐窗」：在线音乐（独立歌单 + 在线播放）
//   · 皮肤版页签 2「本地管理」：本地音乐（本机曲库 + 用户添加的文件）
//   · 没有音乐窗皮肤的：内置深色版式（同样显示在线音乐歌单）
// 在线音乐与本地音乐是两套独立队列：在线曲目不写入本地音乐 tracks。

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

const fmtDur = (sec) => {
  const n = Math.round(Number(sec) || 0);
  if (n <= 0) return '';
  const m = Math.floor(n / 60);
  const s = n % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
};

const trackTitle = (t) => (t && (t.title || (t.file && t.file.name) || '未知曲目')) || '未知曲目';
const trackArtist = (t) => (t && t.artist) || '未知艺术家';

const ICONS = {
  play: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.8 3.2l8 4.8-8 4.8z"/></svg>',
  pause: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.4 3.2h2.4v9.6H4.4zM9.2 3.2h2.4v9.6H9.2z"/></svg>',
  prev: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11.8 3.4v9.2L5.9 8zM4 3.4h1.6v9.2H4z"/></svg>',
  next: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.2 3.4v9.2l5.9-4.6zM10.4 3.4H12v9.2h-1.6z"/></svg>',
  plus: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.2v9.6M3.2 8h9.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  search: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10.3 10.3l2.9 2.9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  set: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.6 5.4h10.8M2.6 10.6h10.8" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><path d="M6.2 3.3v4.2M10 8.5v4.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
};

export class BrowserView {
  constructor(engine, host) {
    this.engine = engine;
    this.host = host;
    this.query = '';
    this.mode = '';            // 'skinned' | 'builtin'
    this.tab = Number(engine.state.browserTab) === 1 ? 1 : 0; // 皮肤版：0 音乐窗（在线） / 1 本地管理
    // 刷新后回到音乐窗上次选中的歌单（与「正在播放的在线队列」是两回事，允许不同）。
    this.onlinePlaylist = engine.settings.onlinePlaylistId || (engine.playSource === 'online' ? engine.onlineQueueId : '') || '';
    this.onlineLoading = false;
    this.onlineError = '';
    this.onlineRetryAt = 0;
    this.sig = '';
    this.structKey = '';
    this.lastTick = 0;
    this.seeking = false;
    this.root = document.createElement('div');
    this.root.className = 'pb-root';
    host.append(this.root);
    this.onClick = (e) => this.handleClick(e);
    this.onInput = (e) => this.handleInput(e);
    this.onChange = (e) => this.handleChange(e);
    this.root.addEventListener('click', this.onClick);
    this.root.addEventListener('input', this.onInput);
    this.root.addEventListener('change', this.onChange);
    this.root.addEventListener('pointerdown', (e) => {
      const el = e.target.closest && e.target.closest('input[type=range]');
      if (el) this.seeking = true;
    });
    this._up = () => { this.seeking = false; };
    window.addEventListener('pointerup', this._up);
    this.syncLayout();
    this.renderStructure();
  }

  destroy() {
    window.removeEventListener('pointerup', this._up);
    this.root.remove();
    this.root = null;
  }

  isSkinned() {
    return !!this.engine.browserHasChrome();
  }

  // 与 canvas 外壳的 <browser> 矩形对齐；zoom 变化时整页等比缩放。
  syncLayout() {
    const eng = this.engine;
    if (!this.root || !eng.skin) return;
    const rect = eng.browserContentRect();
    const zoom = eng.state.zoom || 1;
    const left = Math.round(rect.x * zoom);
    const top = Math.round(rect.y * zoom);
    const width = Math.round(rect.w * zoom);
    const height = Math.round(rect.h * zoom);
    const key = `${left}|${top}|${width}|${height}|${zoom}`;
    if (this.layoutKey === key) return;
    this.layoutKey = key;
    Object.assign(this.root.style, {
      left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px',
    });
    const scale = this.root.querySelector('.pb-scale');
    if (scale) {
      scale.style.width = rect.w + 'px';
      scale.style.height = rect.h + 'px';
      scale.style.transform = `scale(${zoom})`;
    }
  }

  setSkinnedTab(index) {
    this.tab = index === 1 ? 1 : 0;
    this.engine.state.browserTab = this.tab;
    this.engine.persist();
    this.sig = '';
    this.renderStructure();
  }

  scrollBy(delta) {
    const sc = this.root && this.root.querySelector('.pb-body')?.closest('.pb-scroll');
    if (sc) sc.scrollTop = Math.max(0, sc.scrollTop + delta);
  }

  refresh(force = true) {
    this.sig = '';
    if (force) this.lastTick = 0;
    this.tick(true);
  }

  // 按需加载在线曲库索引；失败后 10 秒内不重复请求，避免卡顿。
  ensureOnline() {
    const eng = this.engine;
    if (eng.onlineCatalog || this.onlineLoading) return;
    if (this.onlineRetryAt && Date.now() < this.onlineRetryAt) return;
    this.onlineLoading = true;
    this.onlineError = '';
    eng.loadOnlineCatalog().then((cat) => {
      this.onlineLoading = false;
      this.onlineRetryAt = 0;
      if (!this.onlinePlaylist || !cat.playlists.some((p) => p.id === this.onlinePlaylist)) {
        this.onlinePlaylist = (cat.playlists.find((p) => p.id === 'all') || cat.playlists[0] || {}).id || '';
      }
      eng.settings.onlinePlaylistId = this.onlinePlaylist;
      this.sig = '';
      this.lastTick = 0;
      if (this.root) this.tick(true);
    }).catch((err) => {
      this.onlineLoading = false;
      this.onlineError = err && err.message ? err.message : '加载失败';
      this.onlineRetryAt = Date.now() + 10000;
      this.refresh(false);
    });
  }

  tick(force = false) {
    const eng = this.engine;
    if (!this.root || !eng || eng.destroyed) return;
    const now = performance.now();
    if (!force && now - this.lastTick < 250) return;
    this.lastTick = now;
    this.syncLayout();
    this.ensureOnline();
    const mode = this.isSkinned() ? 'skinned' : 'builtin';
    if (mode !== this.mode) {
      this.mode = mode;
      this.sig = '';
    }
    const structKey = `${this.mode}|${this.mode === 'skinned' ? this.tab : 'online'}`;
    if (structKey !== this.structKey) {
      this.renderStructure();
      return;
    }
    const sig = this.signature();
    if (sig !== this.sig) {
      this.sig = sig;
      this.updateDynamic();
    } else if (this.mode === 'skinned' && this.tab === 0) {
      this.updateMini();
    }
  }

  signature() {
    const eng = this.engine;
    const cur = eng.currentTrack;
    const cat = eng.onlineCatalog;
    const curDur = Math.round(Number.isFinite(eng.audio.duration) ? eng.audio.duration : 0);
    return [
      this.mode, this.mode === 'skinned' ? this.tab : 'online',
      (eng.tracks || []).length, eng.playSource, eng.onlineQueueId || '',
      cat ? cat.playlists.length : 0, cat ? cat.tracks.length : 0,
      this.onlinePlaylist, this.query,
      eng.state.currentIndex, eng.state.playing ? 1 : 0,
      cur ? trackTitle(cur) : '', cur ? trackArtist(cur) : '', curDur,
      this.onlineLoading ? 1 : 0, this.onlineError || '',
    ].join('|');
  }

  renderStructure() {
    if (!this.root) return;
    const eng = this.engine;
    this.mode = this.isSkinned() ? 'skinned' : 'builtin';
    const structKey = `${this.mode}|${this.mode === 'skinned' ? this.tab : 'online'}`;
    this.structKey = structKey;
    this.layoutKey = '';
    let inner = '';
    if (this.mode === 'skinned' && this.tab === 1) inner = this.localShell();
    else inner = this.onlineShell(this.mode === 'builtin');
    this.root.dataset.mode = this.mode;
    this.root.innerHTML = `<div class="pb-scale">${inner}</div>`;
    this.syncLayout();
    this.sig = '';
    this.updateDynamic();
    this.ensureOnline();
  }

  miniPlayerHtml() {
    return `
  <div class="pb-mini-player">
    <div class="pb-meta"><b data-role="mini-title">未在播放</b><span data-role="mini-artist">选一首歌开始播放</span></div>
    <div class="pb-mini-ctl">
      <button type="button" data-act="prev" title="上一首" aria-label="上一首">${ICONS.prev}</button>
      <button type="button" data-act="toggle" title="播放/暂停" aria-label="播放或暂停"><span data-role="mini-toggle">${ICONS.play}</span></button>
      <button type="button" data-act="next" title="下一首" aria-label="下一首">${ICONS.next}</button>
    </div>
    <span class="pb-time" data-role="mini-time">0:00 / 0:00</span>
    <input type="range" data-role="seek" min="0" max="100" value="0" aria-label="播放进度">
    <input type="range" data-role="vol" min="0" max="100" value="80" aria-label="音量">
  </div>`;
  }

  // ------------------------------------------------------------ 页面骨架
  // 在线音乐：左侧歌单列表，右侧当前歌单曲目。
  onlineShell(dark) {
    return `
<div class="pb-view pb-online${dark ? ' pb-dark' : ''}">
  <div class="pb-online-body">
    <aside class="pb-ol-side">
      <div class="pb-ol-head">在线音乐仓</div>
      <div class="pb-ol-list pb-scroll" data-role="playlists"></div>
    </aside>
    <section class="pb-ol-main">
      <div class="pb-tbar pb-ol-bar">
        <span class="pb-ol-name" data-role="pl-name">在线音乐</span>
        <span class="pb-ol-desc" data-role="pl-desc"></span>
        <span class="pb-grow"></span>
        <input class="pb-q${dark ? ' pb-q-dark' : ''}" type="search" data-role="q" placeholder="搜索当前歌单" aria-label="搜索在线音乐">
      </div>
      <div class="pb-table pb-scroll">
        <div class="pb-grid3 pb-hd"><span>#</span><span>歌曲</span><span>歌手</span><span>时长</span></div>
        <div class="pb-body" data-role="body"></div>
      </div>
      <div class="pb-foot"><span data-role="online-foot"></span><span class="pb-grow"></span><span data-role="online-now"></span></div>
    </section>
  </div>
  ${dark ? '' : this.miniPlayerHtml()}
</div>`;
  }

  localShell() {
    return `
<div class="pb-view pb-local">
  <div class="pb-tree">
    <div class="pb-node"><span class="pb-cap">我的云音乐 (0)</span></div>
    <div class="pb-node"><span class="pb-cap">我的下载 (0)</span></div>
    <div class="pb-node on"><span class="pb-cap">本机音乐(<span data-role="local-count">0</span>)</span><svg class="pb-caret" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.8 3.4h6.4L5 7.2z" fill="#6b8299"/></svg></div>
  </div>
  <div class="pb-pane">
    <div class="pb-tbar">
      <button class="pb-btn" type="button" data-act="add" title="从磁盘选择音乐文件加入本机曲库">${ICONS.plus}主动添加</button>
      <button class="pb-btn" type="button" data-act="scan" title="重新载入本地音乐并刷新本机音乐">${ICONS.search}搜索全部曲目</button>
      <input class="pb-q" type="search" data-role="q" placeholder="搜索本地音乐" aria-label="搜索本地音乐">
      <span class="pb-grow"></span>
      <button class="pb-btn" type="button" data-act="settings" title="本机管理设置">${ICONS.set}设置</button>
    </div>
    <div class="pb-table pb-scroll">
      <div class="pb-grid pb-hd"><span>#</span><span>歌曲名</span><span>歌手</span><span>时长</span><span>专辑</span></div>
      <div class="pb-body" data-role="body"></div>
    </div>
    <div class="pb-foot"><span data-role="local-foot">共 0 首</span><span class="pb-grow"></span><span data-role="local-now"></span></div>
  </div>
</div>`;
  }

  // ------------------------------------------------------------ 动态内容
  selectedOnlinePlaylist() {
    const cat = this.engine.onlineCatalog;
    if (!cat || !cat.playlists.length) return null;
    return cat.playlists.find((p) => p.id === this.onlinePlaylist) || cat.playlists[0];
  }

  // 当前本地音乐查询过滤后的 [{ t, i }]
  filteredLocal() {
    const list = this.engine.tracks || [];
    const q = this.query.trim().toLowerCase();
    const out = [];
    for (let i = 0; i < list.length; i += 1) {
      const t = list[i];
      if (!t) continue;
      if (q) {
        const hay = `${trackTitle(t)} ${t.artist || ''} ${t.album || ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      out.push({ t, i });
    }
    return out;
  }

  // 当前在线歌单查询过滤后的 [{ t, i }]，i 是在线队列（歌单）里的原始下标
  filteredOnline() {
    const pl = this.selectedOnlinePlaylist();
    if (!pl) return [];
    const q = this.query.trim().toLowerCase();
    const out = [];
    for (let i = 0; i < pl.tracks.length; i += 1) {
      const t = pl.tracks[i];
      if (!t) continue;
      if (q) {
        const hay = `${trackTitle(t)} ${t.artist || ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      out.push({ t, i });
    }
    return out;
  }

  renderOnlinePlaylists() {
    const eng = this.engine;
    const cat = eng.onlineCatalog;
    if (!cat) return `<div class="pb-ol-tip">${this.onlineLoading ? '正在加载在线曲库…' : '在线曲库暂不可用'}</div>`;
    let lastGroup = '';
    return cat.playlists.map((p) => {
      let head = '';
      if (p.group && p.group !== lastGroup) {
        lastGroup = p.group;
        head = `<div class="pb-ol-group">${esc(p.group)}</div>`;
      }
      return `${head}<button type="button" class="pb-ol-item${p.id === this.onlinePlaylist ? ' on' : ''}" data-playlist="${esc(p.id)}" title="${esc(p.desc || p.name)}"><span>${esc(p.name)}</span><em>${p.tracks.length}</em></button>`;
    }).join('');
  }

  updateDynamic() {
    if (!this.root) return;
    const eng = this.engine;
    const body = this.root.querySelector('[data-role=body]');
    if (body) body.innerHTML = this.buildBody();
    const set = (role, text) => {
      const el = this.root.querySelector(`[data-role=${role}]`);
      if (el) el.textContent = text;
    };
    if (this.mode === 'skinned' && this.tab === 1) {
      const n = (eng.tracks || []).length;
      set('local-count', String(n));
      set('local-foot', `共 ${n} 首`);
      const cur = eng.playSource === 'local' ? eng.currentTrack : null;
      set('local-now', cur ? `正在播放：${trackArtist(cur)} - ${trackTitle(cur)}` : '');
      return;
    }
    const cat = eng.onlineCatalog;
    const pl = this.selectedOnlinePlaylist();
    const listEl = this.root.querySelector('[data-role=playlists]');
    if (listEl) {
      const st = listEl.scrollTop;
      listEl.innerHTML = this.renderOnlinePlaylists();
      listEl.scrollTop = st;
    }
    if (cat && pl) {
      const rows = this.filteredOnline();
      set('pl-name', pl.name);
      set('pl-desc', pl.desc || '');
      set('online-foot', `${pl.group ? pl.group + ' · ' : ''}${rows.length === pl.tracks.length ? `${pl.tracks.length} 首` : `${rows.length} / ${pl.tracks.length} 首`}`);
      const cur = eng.playSource === 'online' ? eng.currentTrack : null;
      set('online-now', cur ? `正在播放：${trackArtist(cur)} - ${trackTitle(cur)}` : '');
    } else {
      set('pl-name', '在线音乐');
      set('pl-desc', '');
      set('online-foot', '');
      set('online-now', '');
    }
    if (this.mode === 'skinned' && this.tab === 0) this.updateMini();
  }

  updateMini() {
    if (!this.root || this.mode !== 'skinned' || this.tab !== 0) return;
    const eng = this.engine;
    const cur = eng.currentTrack;
    const set = (role, text) => {
      const el = this.root.querySelector(`[data-role=${role}]`);
      if (el && el.textContent !== text) el.textContent = text;
    };
    set('mini-title', cur ? trackTitle(cur) : '未在播放');
    set('mini-artist', cur ? trackArtist(cur) : '选一首歌开始播放');
    const dur = Number.isFinite(eng.audio.duration) && eng.audio.duration > 0 ? eng.audio.duration : (cur && cur.duration) || 0;
    const pos = Math.min(dur || 0, Math.max(0, eng.audio.position || 0));
    set('mini-time', `${fmtDur(pos) || '0:00'} / ${fmtDur(dur) || '0:00'}`);
    const playing = eng.state.playing && !eng.audio.paused;
    const toggleNode = this.root.querySelector('[data-role=mini-toggle]');
    if (toggleNode) {
      const want = playing ? 'pause' : 'play';
      if (toggleNode.dataset.icon !== want) {
        toggleNode.dataset.icon = want;
        toggleNode.innerHTML = ICONS[want];
      }
    }
    if (!this.seeking) {
      const seek = this.root.querySelector('[data-role=seek]');
      if (seek) {
        const max = Math.max(0, Math.round(dur));
        if (Number(seek.max) !== max) seek.max = String(max || 100);
        const val = max > 0 ? Math.round(pos) : 0;
        if (Number(seek.value) !== val) seek.value = String(val);
      }
      const vol = this.root.querySelector('[data-role=vol]');
      if (vol) {
        const v = Math.round(Number(eng.audio.volume) || 0);
        if (Number(vol.value) !== v) vol.value = String(v);
      }
    }
  }

  buildBody() {
    const eng = this.engine;
    if (this.mode === 'skinned' && this.tab === 1) {
      const list = eng.tracks || [];
      const rows = this.filteredLocal();
      if (!rows.length) return `<div class="pb-empty">${list.length ? '没有找到匹配的歌曲' : '本地音乐还没有歌曲，点击「主动添加」选择音乐文件，或先把音乐放进曲库源目录再运行 npm run prepare:static。'}</div>`;
      return rows.map(({ t, i }, n) => this.localRow(t, i, n, eng.playSource === 'local' && i === eng.state.currentIndex)).join('');
    }
    // 在线音乐
    if (!eng.onlineCatalog) {
      if (this.onlineError) {
        return `<div class="pb-empty">在线音乐仓加载失败（${esc(this.onlineError)}）。请确认 music-stores.json 与各音乐仓 catalog.json 可访问，刷新后可重试。</div>`;
      }
      return '<div class="pb-empty">正在加载在线音乐仓…</div>';
    }
    const pl = this.selectedOnlinePlaylist();
    if (!pl) {
      const detail = (eng.onlineCatalog.errors || []).map((e) => e.message).join('；');
      return `<div class="pb-empty">在线音乐仓里还没有歌曲${detail ? '（' + esc(detail) + '）' : ''}。</div>`;
    }
    const rows = this.filteredOnline();
    if (!rows.length) return `<div class="pb-empty">${pl.tracks.length ? '没有找到匹配的歌曲' : '这个歌单还没有歌曲'}</div>`;
    const activeQueue = eng.playSource === 'online' && eng.onlineQueueId === pl.id;
    return rows.map(({ t, i }, n) => this.onlineRow(t, i, n, activeQueue && i === eng.state.currentIndex)).join('');
  }

  localRow(t, i, n, active) {
    const dur = this.engine.audio.duration > 0 && active ? this.engine.audio.duration : t.duration;
    return `<div class="pb-grid pb-row${active ? ' playing' : ''}" data-local-index="${i}"><span class="pb-dim">${n + 1}</span><span class="pb-nm" title="${esc(trackTitle(t))}">${esc(trackTitle(t))}</span><span class="pb-dim" title="${esc(trackArtist(t))}">${esc(trackArtist(t))}</span><span class="pb-dim">${esc(fmtDur(dur))}</span><span class="pb-dim" title="${esc(t.album || '')}">${esc(t.album || '')}</span></div>`;
  }

  onlineRow(t, i, n, active) {
    const dur = active && this.engine.audio.duration > 0 ? this.engine.audio.duration : t.duration;
    return `<div class="pb-grid3 pb-row${active ? ' playing' : ''}" data-online-index="${i}"><span class="pb-dim">${n + 1}</span><span class="pb-nm" title="${esc(trackTitle(t))}">${esc(trackTitle(t))}</span><span class="pb-dim" title="${esc(trackArtist(t))}">${esc(trackArtist(t))}</span><span class="pb-dim">${esc(fmtDur(dur))}</span></div>`;
  }

  // ------------------------------------------------------------ 事件
  handleClick(e) {
    const target = e.target.closest ? e.target.closest('[data-act],[data-local-index],[data-online-index],[data-playlist]') : null;
    if (!target) return;
    const eng = this.engine;
    if (target.dataset.playlist != null) {
      const id = target.dataset.playlist;
      if (id && id !== this.onlinePlaylist) {
        this.onlinePlaylist = id;
        this.query = '';
        eng.settings.onlinePlaylistId = id;
        eng.persistSoon();
        const q = this.root.querySelector('[data-role=q]');
        if (q) q.value = '';
        this.sig = '';
        this.updateDynamic();
        const list = this.root.querySelector('.pb-ol-main .pb-scroll');
        if (list) list.scrollTop = 0;
      }
      return;
    }
    if (target.dataset.onlineIndex != null) {
      const idx = Number(target.dataset.onlineIndex);
      if (Number.isInteger(idx)) {
        const ok = eng.playOnlinePlaylist(this.onlinePlaylist, idx);
        if (ok) { this.sig = ''; this.lastTick = 0; this.tick(true); }
      }
      return;
    }
    if (target.dataset.localIndex != null) {
      const idx = Number(target.dataset.localIndex);
      if (Number.isInteger(idx) && eng.tracks[idx]) {
        eng.playLocalIndex(idx);
        this.sig = '';
        this.lastTick = 0;
        this.tick(true);
      }
      return;
    }
    const act = target.dataset.act;
    switch (act) {
      case 'local': this.setSkinnedTab(1); break;
      case 'tab0': this.setSkinnedTab(0); break;
      case 'tab1': this.setSkinnedTab(1); break;
      case 'add': eng.openFiles(); break;
      case 'scan':
        eng.loadSiteTracks({ quiet: true }).then(() => {
          this.sig = '';
          this.tick(true);
        });
        break;
      case 'settings': eng.runAction('settings'); break;
      case 'toggle': eng.toggle(); this.sig = ''; this.tick(true); break;
      case 'prev': eng.prevTrack(); this.sig = ''; this.tick(true); break;
      case 'next': eng.nextTrack(); this.sig = ''; this.tick(true); break;
      default: break;
    }
  }

  handleInput(e) {
    const el = e.target;
    if (!el || !el.dataset) return;
    if (el.dataset.role === 'q') {
      this.query = el.value || '';
      // 只刷新列表和计数，不重画输入框，避免输入时丢焦点
      this.updateDynamic();
      this.sig = this.signature();
      return;
    }
    if (el.dataset.role === 'seek') {
      const cur = this.engine.currentTrack || {};
      const dur = Number.isFinite(this.engine.audio.duration) && this.engine.audio.duration > 0
        ? this.engine.audio.duration : cur.duration || 0;
      if (dur > 0) this.engine.audio.seek(clampNum(Number(el.value), 0, dur));
      this.seeking = true;
      return;
    }
    if (el.dataset.role === 'vol') {
      this.engine.audio.setVolume(clampNum(Number(el.value), 0, 100));
      this.engine.persistSoon?.();
    }
  }

  handleChange(e) {
    const el = e.target;
    if (el && el.dataset && (el.dataset.role === 'seek' || el.dataset.role === 'vol')) {
      this.seeking = false;
      this.sig = '';
      this.tick(true);
    }
  }
}

function clampNum(v, lo, hi) {
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo;
}