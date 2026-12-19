// 音乐窗内容层：画在皮肤 <browser> 矩形上面的可交互页面。
// 皮肤外壳（标题/工具按钮/页签/底条）由 Renderer.drawBrowser 画在 canvas 上；
// 这里负责皮肤给的 <browser> 矩形内部的页面：
//   · 有音乐窗皮肤的：两个页签（音乐窗介绍页 / 本地管理）
//   · 没有音乐窗皮肤的：内置深色版式（千音推荐 / 排行榜 / 歌手库 / 搜索）
// 所有歌曲操作都直接走 PlayerEngine，跟主窗口、播放列表共用同一份曲库。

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
const trackKey = (t) => (t && (t.url || `${t.title || ''}|${t.artist || ''}`)) || '';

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
    this.tab = Number(engine.state.browserTab) === 1 ? 1 : 0; // 皮肤版：0 音乐窗 / 1 本地管理
    this.builtinTab = 0;       // 内置版：0 推荐 / 1 排行榜 / 2 歌手库 / 3 搜索
    this.artistSel = 0;
    this.sig = '';
    this.structKey = '';
    this.lastTick = 0;
    this.lastPlayIndex = -1;
    this.seeking = false;
    this.playCounts = this.loadCounts();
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

  loadCounts() {
    try { return JSON.parse(localStorage.getItem('qy-web-playcounts') || '{}') || {}; } catch { return {}; }
  }

  saveCounts() {
    try { localStorage.setItem('qy-web-playcounts', JSON.stringify(this.playCounts)); } catch { /* ignore */ }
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
    const sc = this.root && this.root.querySelector('.pb-scroll');
    if (sc) sc.scrollTop = Math.max(0, sc.scrollTop + delta);
  }

  refresh(force = true) {
    this.sig = '';
    if (force) this.lastTick = 0;
    this.tick(true);
  }

  tick(force = false) {
    const eng = this.engine;
    if (!this.root || !eng || eng.destroyed) return;
    const now = performance.now();
    if (!force && now - this.lastTick < 250) return;
    this.lastTick = now;
    this.syncLayout();
    const idx = eng.state.currentIndex;
    if (idx >= 0 && idx !== this.lastPlayIndex && eng.state.playing) {
      const t = eng.tracks[idx];
      if (t) {
        const k = trackKey(t);
        this.playCounts[k] = (this.playCounts[k] || 0) + 1;
        this.saveCounts();
      }
    }
    this.lastPlayIndex = idx;
    const mode = this.isSkinned() ? 'skinned' : 'builtin';
    if (mode !== this.mode) {
      this.mode = mode;
      this.sig = '';
    }
    const structKey = `${this.mode}|${this.mode === 'skinned' ? this.tab : this.builtinTab}`;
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
    const tracks = eng.tracks || [];
    let durSum = 0;
    let known = 0;
    for (const t of tracks) { const d = Math.round(t.duration || 0); durSum += d; if (d > 0) known++; }
    const cur = tracks[eng.state.currentIndex];
    const curDur = Math.round(Number.isFinite(eng.audio.duration) ? eng.audio.duration : 0);
    return [
      tracks.length, durSum, known, eng.state.currentIndex,
      eng.state.playing ? 1 : 0, cur ? trackTitle(cur) : '', cur ? trackArtist(cur) : '', curDur,
      this.artistSel, this.mode === 'skinned' ? this.tab : this.builtinTab,
    ].join('|');
  }

  renderStructure() {
    if (!this.root) return;
    const eng = this.engine;
    this.mode = this.isSkinned() ? 'skinned' : 'builtin';
    const structKey = `${this.mode}|${this.mode === 'skinned' ? this.tab : this.builtinTab}`;
    this.structKey = structKey;
    this.layoutKey = '';
    let inner = '';
    if (this.mode === 'skinned') {
      inner = this.tab === 1 ? this.localShell() : this.introShell();
    } else {
      inner = this.builtinShell();
    }
    this.root.dataset.mode = this.mode;
    this.root.innerHTML = `<div class="pb-scale">${inner}</div>`;
    this.syncLayout();
    this.sig = '';
    this.updateDynamic();
  }

  // ------------------------------------------------------------ 页面骨架
  introShell() {
    return `
<div class="pb-view pb-intro">
  <div class="pb-scroll">
    <div class="pb-status-card">
      <span class="pb-spin" aria-hidden="true"></span>
      <div class="pb-status-main">
        <h2>内置音乐窗已就绪</h2>
        <p>还没有配置线上站点；本地曲库现在就可以使用。配置后这里会显示连接状态。</p>
        <button class="pb-cta" type="button" data-act="local">${ICONS.play}先看看本机音乐</button>
      </div>
    </div>
    <h3>音乐窗能做什么</h3>
    <p class="pb-section-sub">在线能力需要配置音乐站点；本地播放与管理不受影响。</p>
    <div class="pb-features">
      <article class="pb-feature"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V6l10-2v12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="6" cy="18" r="3" fill="currentColor"/><circle cx="16" cy="16" r="3" fill="currentColor"/></svg><div><b>新歌推荐</b><span>每天发现新鲜歌曲，轻松找到下一首喜欢的音乐。</span></div></article>
      <article class="pb-feature"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10h4v10M10 20V4h4v16M16 20v-7h4v7" fill="currentColor" opacity=".85"/></svg><div><b>重磅榜单</b><span>热门歌曲一站呈现，快速了解当下流行趋势。</span></div></article>
      <article class="pb-feature"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M15 15l5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg><div><b>音乐搜索</b><span>歌手、歌曲、专辑，一句话就能找到想听的内容。</span></div></article>
      <article class="pb-feature"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="8" cy="8" r="1.5" fill="currentColor"/><circle cx="16" cy="8" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="8" cy="16" r="1.5" fill="currentColor"/><circle cx="16" cy="16" r="1.5" fill="currentColor"/></svg><div><b>随便来点</b><span>不想挑歌？交给随机播放，遇见意料之外的好音乐。</span></div></article>
    </div>
    <p class="pb-foot-note">当前显示内置介绍页 · 本地播放与管理不受影响</p>
  </div>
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
  </div>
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
      <button class="pb-btn" type="button" data-act="scan" title="重新载入曲库并刷新本机音乐">${ICONS.search}搜索全部曲目</button>
      <input class="pb-q" type="search" data-role="q" placeholder="搜索本机音乐" aria-label="搜索本机音乐">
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

  builtinShell() {
    const tabs = ['千音推荐', '排行榜', '歌手库', '搜索'];
    return `
<div class="pb-view pb-builtin">
  <div class="pb-tabs">${tabs.map((name, i) => `<button type="button" class="pb-tab${i === this.builtinTab ? ' on' : ''}" data-tab="${i}">${name}</button>`).join('')}</div>
  <div class="pb-builtin-head"><span data-role="head-desc"></span><span data-role="count"></span></div>
  <div class="pb-searchbar"${this.builtinTab === 3 ? '' : ' hidden'}><input class="pb-q pb-q-dark" type="search" data-role="q" placeholder="搜索歌曲、歌手、专辑" aria-label="搜索歌曲"></div>
  <div class="pb-builtin-list pb-scroll">
    <div class="pb-body" data-role="body"></div>
  </div>
  <div class="pb-builtin-foot"><span>单击播放 · 滚轮翻页 · Esc 关闭</span><span data-role="builtin-now"></span></div>
</div>`;
  }

  // ------------------------------------------------------------ 动态内容
  updateDynamic() {
    if (!this.root) return;
    const eng = this.engine;
    const body = this.root.querySelector('[data-role=body]');
    if (body) body.innerHTML = this.buildBody();
    const n = (eng.tracks || []).length;
    const set = (role, text) => {
      const el = this.root.querySelector(`[data-role=${role}]`);
      if (el) el.textContent = text;
    };
    if (this.mode === 'skinned') {
      set('local-count', String(n));
      set('local-foot', `共 ${n} 首`);
      const cur = eng.tracks[eng.state.currentIndex];
      set('local-now', cur ? `正在播放：${trackArtist(cur)} - ${trackTitle(cur)}` : '');
      if (this.tab === 0) this.updateMini();
    } else {
      const descs = ['最近播放', eng.tracks.some((t) => this.playCounts[trackKey(t)]) ? '排行榜 · 按播放次数' : '排行榜（还没有播放统计）', '歌手库', '搜索'];
      set('head-desc', descs[this.builtinTab] || '');
      const countText = this.builtinTab === 2 ? `${this.artists().length} 位歌手` : `${this.filtered().length} 首`;
      set('count', countText);
      const cur = eng.tracks[eng.state.currentIndex];
      set('builtin-now', cur ? `${trackArtist(cur)} - ${trackTitle(cur)}` : '');
      // 歌手数量变化时修正选中项
      const artists = this.artists();
      if (this.artistSel >= artists.length) this.artistSel = 0;
    }
  }

  updateMini() {
    if (!this.root || this.mode !== 'skinned' || this.tab !== 0) return;
    const eng = this.engine;
    const cur = eng.tracks[eng.state.currentIndex];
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

  // 当前查询过滤后的 [{ t, i }]
  filtered() {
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

  artists() {
    const map = new Map();
    for (const t of this.engine.tracks || []) {
      const name = (t && t.artist) || '未知艺术家';
      if (!map.has(name)) map.set(name, []);
      map.get(name).push(t);
    }
    return [...map.entries()].map(([name, tracks]) => ({ name, tracks }));
  }

  buildBody() {
    const eng = this.engine;
    const list = eng.tracks || [];
    const curIdx = eng.state.currentIndex;
    if (this.mode === 'skinned' && this.tab === 1) {
      const rows = this.filtered();
      if (!rows.length) return `<div class="pb-empty">${list.length ? '没有找到匹配的歌曲' : '本机曲库还没有歌曲，点击「主动添加」选择音乐文件，或先把音乐放进曲库源目录再运行 npm run prepare:static。'}</div>`;
      return rows.map(({ t, i }, n) => this.localRow(t, i, n, i === curIdx)).join('');
    }
    if (this.mode !== 'builtin') return '';
    if (this.builtinTab === 2) return this.artistBody(curIdx);
    let rows = this.filtered();
    if (this.builtinTab === 0) {
      // 千音推荐：优先推荐还没播放过的曲目，其余按列表顺序
      rows = rows.slice().sort((a, b) => {
        const ca = this.playCounts[trackKey(a.t)] || 0;
        const cb = this.playCounts[trackKey(b.t)] || 0;
        return ca - cb || a.i - b.i;
      });
    } else if (this.builtinTab === 1) {
      rows = rows.slice().sort((a, b) => (this.playCounts[trackKey(b.t)] || 0) - (this.playCounts[trackKey(a.t)] || 0) || a.i - b.i);
    }
    if (!rows.length) return `<div class="pb-empty pb-empty-dark">${list.length ? '没有找到匹配的歌曲' : '这里还没有内容，先添加音乐或载入站点曲库。'}</div>`;
    return `<div class="pb-list-hd pb-grid3"><span>#</span><span>歌曲</span><span>歌手</span><span>时长</span></div>`
      + rows.map(({ t, i }, n) => this.builtinRow(t, i, n, i === curIdx)).join('');
  }

  artistBody(curIdx) {
    const artists = this.artists();
    if (!artists.length) return '<div class="pb-empty pb-empty-dark">曲库里还没有歌手，先添加音乐。</div>';
    if (this.artistSel >= artists.length) this.artistSel = 0;
    const cur = artists[this.artistSel];
    const left = artists.map((a, i) => `<button type="button" class="pb-artist${i === this.artistSel ? ' on' : ''}" data-artist="${i}">${esc(a.name)}<span>${a.tracks.length}</span></button>`).join('');
    const right = cur.tracks.map((t, n) => {
      const i = this.engine.tracks.indexOf(t);
      return this.builtinRow(t, i, n, i === curIdx);
    }).join('');
    return `<div class="pb-artist-wrap"><div class="pb-artist-col">${left}</div><div class="pb-artist-rows"><div class="pb-list-hd pb-grid3"><span>#</span><span>歌曲</span><span>歌手</span><span>时长</span></div>${right}</div></div>`;
  }

  localRow(t, i, n, active) {
    const dur = this.engine.audio.duration > 0 && i === this.engine.state.currentIndex ? this.engine.audio.duration : t.duration;
    return `<div class="pb-grid pb-row${active ? ' playing' : ''}" data-index="${i}"><span class="pb-dim">${n + 1}</span><span class="pb-nm" title="${esc(trackTitle(t))}">${esc(trackTitle(t))}</span><span class="pb-dim" title="${esc(trackArtist(t))}">${esc(trackArtist(t))}</span><span class="pb-dim">${esc(fmtDur(dur))}</span><span class="pb-dim" title="${esc(t.album || '')}">${esc(t.album || '')}</span></div>`;
  }

  builtinRow(t, i, n, active) {
    return `<div class="pb-grid3 pb-row${active ? ' on' : ''}" data-index="${i}"><span class="pb-dim">${n + 1}</span><span class="pb-nm" title="${esc(trackTitle(t))}">${esc(trackTitle(t))}</span><span class="pb-dim" title="${esc(trackArtist(t))}">${esc(trackArtist(t))}</span><span class="pb-dim">${esc(fmtDur(t.duration))}</span></div>`;
  }

  // ------------------------------------------------------------ 事件
  handleClick(e) {
    const target = e.target.closest ? e.target.closest('[data-act],[data-index],[data-tab],[data-artist]') : null;
    if (!target) return;
    const eng = this.engine;
    if (target.dataset.tab != null) {
      const tab = Number(target.dataset.tab) || 0;
      if (tab !== this.builtinTab) {
        this.builtinTab = tab;
        this.artistSel = 0;
        this.sig = '';
        this.renderStructure();
      }
      return;
    }
    if (target.dataset.artist != null) {
      const idx = Number(target.dataset.artist) || 0;
      if (idx !== this.artistSel) {
        this.artistSel = idx;
        this.updateDynamic();
      }
      return;
    }
    if (target.dataset.index != null) {
      const idx = Number(target.dataset.index);
      if (Number.isInteger(idx) && eng.tracks[idx]) {
        eng.playIndex(idx);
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
        eng.loadServerTracks({ quiet: true }).then(() => {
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
      // 两个视图都只刷新列表和计数，不重画输入框，避免输入时丢焦点
      const body = this.root.querySelector('[data-role=body]');
      if (body) body.innerHTML = this.buildBody();
      if (this.mode === 'builtin') {
        const count = this.root.querySelector('[data-role=count]');
        if (count) count.textContent = this.builtinTab === 2 ? `${this.artists().length} 位歌手` : `${this.filtered().length} 首`;
      }
      this.sig = this.signature();
      return;
    }
    if (el.dataset.role === 'seek') {
      const dur = Number.isFinite(this.engine.audio.duration) && this.engine.audio.duration > 0
        ? this.engine.audio.duration : (this.engine.tracks[this.engine.state.currentIndex] || {}).duration || 0;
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