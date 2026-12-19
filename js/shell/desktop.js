// 桌面：图标网格、单击选中、双击打开、右键菜单。
import { el } from './dom.js';
import { iconImg } from './icons.js';
import { showMenu } from './menu.js';
import { dialog } from './dialog.js';
import { recycleCount } from './fs.js';
import { bus } from './dom.js';

const ITEMS = [
  { id: 'my-computer', label: '我的电脑', icon: 'myComputer', app: 'explorer', args: { id: 'my-computer' } },
  { id: 'my-documents', label: '我的文档', icon: 'myDocuments', app: 'explorer', args: { id: 'my-documents' } },
  { id: 'my-music', label: '我的音乐', icon: 'myMusic', app: 'explorer', args: { id: 'my-music' } },
  { id: 'my-network', label: '我的网络位置', icon: 'myNetwork', app: 'mynetwork' },
  { id: 'player', label: '千千静听', icon: 'ttplayer', app: 'player' },
  { id: 'ie', label: 'Internet Explorer', icon: 'ie', app: 'ie' },
  { id: 'qq2008', label: 'QQ2008', icon: 'qq2008', app: 'qq2008' },
  { id: 'dnf', label: '地下城与勇士', icon: 'dnf', app: 'dnf' },
  { id: 'cf', label: '穿越火线', icon: 'cf', app: 'cf' },
  { id: 'outlook', label: 'Outlook Express', icon: 'outlook', app: 'outlook' },
  { id: 'minesweeper', label: '扫雷', icon: 'minesweeper', app: 'minesweeper' },
  { id: 'control-panel', label: '控制面板', icon: 'controlPanel', app: 'controlpanel' },
  { id: 'recycle-bin', label: '回收站', icon: 'recycleEmpty', app: 'explorer', args: { id: 'recycle-bin' } },
];

export class Desktop {
  constructor({ onLaunch, wallpaper }) {
    this.root = document.getElementById('desktop-icons');
    this.desktop = document.getElementById('desktop');
    this.onLaunch = onLaunch;
    this.selected = new Set();
    this.wallpaper = wallpaper || 'img/wallpaper-bliss.jpg';
    // 双击开程序：不完全依赖原生 dblclick（有的环境/自动化里它不一定触发），
    // 自己在 pointerdown 里判一次，双保险。
    this.lastClick = { id: null, at: 0 };
    this.openGuardUntil = 0;
    this.render();

    // 回收站被清空/还原时，桌面图标和计数要跟着变
    bus.on('fs:change', () => this.render());

    this.desktop.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.desk-icon')) return;
      if (e.target.closest('.xp-window')) return;
      this.clearSelection();
    });
    this.desktop.addEventListener('contextmenu', (e) => {
      if (e.target.closest('.xp-window') || e.target.closest('.desk-icon')) return;
      e.preventDefault();
      this.desktopMenu(e);
    });
  }

  get items() { return ITEMS; }

  render() {
    this.root.replaceChildren();
    const trashCount = recycleCount();
    for (const item of ITEMS) {
      const isBin = item.id === 'recycle-bin';
      const icon = isBin ? (trashCount ? 'recycleFull' : 'recycleEmpty') : item.icon;
      // 标签固定显示「回收站」，不在名字后面追加条目数（只切换满/空图标）
      const label = item.label;
      const node = el('div', { class: 'desk-icon', dataset: { id: item.id }, title: label },
        iconImg(icon, 32), el('span', { class: 'label', text: label }));
      node.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        if (e.ctrlKey) {
          this.selected.has(item.id) ? this.selected.delete(item.id) : this.selected.add(item.id);
        } else if (!this.selected.has(item.id)) {
          this.selected = new Set([item.id]);
        }
        this.syncSelection();
        const now = performance.now();
        if (this.lastClick.id === item.id && now - this.lastClick.at < 600) {
          this.lastClick = { id: null, at: 0 };
          this.openGuardUntil = now + 450;
          this.open(item);
        } else {
          this.lastClick = { id: item.id, at: now };
        }
      });
      node.addEventListener('dblclick', () => {
        if (performance.now() < this.openGuardUntil) return;
        this.open(item);
      });
      node.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.selected = new Set([item.id]);
        this.syncSelection();
        showMenu(e.clientX, e.clientY, [
          { label: '打开(O)', bold: true, onClick: () => this.open(item) },
          { label: '资源管理器(X)', onClick: () => this.open({ ...item, app: 'explorer', args: { id: item.id === 'player' ? 'qy-dir' : item.id } }) },
          { separator: true },
          { label: '创建快捷方式(S)', disabled: true },
          { label: '删除(D)', disabled: true },
          { label: '重命名(M)', disabled: true },
          { separator: true },
          { label: '属性(R)', onClick: () => this.showProperties(item) },
        ]);
      });
      this.root.append(node);
    }
  }

  syncSelection() {
    for (const node of this.root.children) {
      node.classList.toggle('selected', this.selected.has(node.dataset.id));
    }
  }

  clearSelection() {
    this.selected.clear();
    this.syncSelection();
  }

  open(item) {
    this.onLaunch?.(item.app, item.args);
  }

  showProperties(item) {
    dialog({
      title: `${item.label} 属性`,
      message: `类型：${item.app === 'explorer' ? '系统文件夹' : '应用程序'}\n位置：C:\\Documents and Settings\\Administrator\\桌面\n大小：${item.app === 'explorer' ? '—' : '3.62 MB (3,800,064 字节)'}\n创建时间：2001 年 8 月 24 日`,
      icon: 'info',
    });
  }

  desktopMenu(e) {
    showMenu(e.clientX, e.clientY, [
      {
        label: '排列图标(I)', icon: 'sort', items: [
          { label: '按名称', checked: true },
          { label: '按类型' },
          { label: '按大小' },
          { separator: true },
          { label: '自动排列', checked: true },
        ],
      },
      { label: '刷新(E)', onClick: () => { this.render(); } },
      { separator: true },
      { label: '粘贴(P)', disabled: true },
      { label: '新建(W)', items: [
        { label: '文件夹', icon: 'folderNew', disabled: true },
        { label: '文本文档', icon: 'txt', onClick: () => this.onLaunch?.('notepad') },
      ] },
      { separator: true },
      {
        label: '属性(R)', icon: 'displayProperties', onClick: () => this.onLaunch?.('displayprops'),
      },
    ]);
  }
}
