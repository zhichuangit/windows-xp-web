// 资源管理器：我的电脑 / 文件夹 / 回收站共用一套界面。
import { runtime } from '../shell/runtime.js';
import { el, formatBytes, formatDate } from '../shell/dom.js';
import { iconImg } from '../shell/icons.js';
import { getNode, childrenOf, pathOf, parentIdOf, moveToRecycle, restoreFromRecycle, emptyRecycle, recycleEntries, deleteFromRecycle } from '../shell/fs.js';
import { showMenu } from '../shell/menu.js';
import { dialog, alertBox, confirmBox } from '../shell/dialog.js';
import { bus } from '../shell/dom.js';

let counter = 0;

export function open(args = {}) {
  const startId = args.id || 'my-computer';
  const node0 = getNode(startId) || getNode('my-computer');
  const instance = new Explorer(node0, args);
  return instance.show();
}

class Explorer {
  constructor(node, args) {
    this.node = node;
    this.history = [node.id];
    this.historyIndex = 0;
    this.selection = new Set();
    this.win = null;
    this.args = args;
  }

  show() {
    this.body = el('div', { class: 'xp-window-body' });
    this.build();

    this.win = runtime.wm.open({
      id: `explorer-${++counter}`,
      appId: `explorer-${counter}`,
      title: this.node.name,
      icon: this.node.icon || 'folder',
      w: this.node.id === 'my-computer' ? 720 : 760,
      h: 500,
      minW: 520,
      minH: 320,
      body: this.body,
      statusbar: [{ text: '就绪' }, { text: '', grow: true }],
      menubar: [
        { label: '文件(F)', items: () => this.fileMenu() },
        { label: '编辑(E)', items: () => this.editMenu() },
        { label: '查看(V)', items: () => this.viewMenu() },
        { label: '收藏(A)', items: () => this.favMenu() },
        { label: '工具(T)', items: () => [{ label: '文件夹选项(O)...', disabled: true }] },
        { label: '帮助(H)', items: () => [{ label: '关于 Windows', onClick: () => alertBox('Windows XP\n版本 5.1 (Build 2600.xpsp.080413-2111)\n\n本界面为 2001 年风格复刻，仅供怀旧。', '关于 Windows') }] },
      ],
    });
    this.refresh();
    // 别的窗口删了东西，这里要跟着变
    this.offBus = bus.on('fs:change', () => this.refresh());
    this.win.spec.onBeforeClose = () => { this.offBus?.(); return true; };
    // 刷新后恢复到这个资源管理器最后停留的文件夹/目录，而不是最初打开的目录。
    this.win.__sessionArgs = () => ({ id: this.node.id });
    return this.win;
  }

  // ------------------------------------------------------------ 界面
  build() {
    this.toolbar = el('div', { class: 'toolbar-xp' });
    this.body.append(this.toolbar);

    this.address = el('div', { class: 'address-bar' });
    this.addressInput = el('input', { type: 'text', readonly: true });
    this.addressField = el('div', { class: 'field' }, iconImg('folder', 16), this.addressInput);
    this.address.append(el('span', { text: '地址(D)' }), this.addressField, el('div', { class: 'go' }, iconImg('forward', 16)));
    this.body.append(this.address);

    this.main = el('div', { class: 'explorer' });
    this.tasks = el('div', { class: 'task-pane' });
    this.fileArea = el('div', { class: 'file-area' });
    this.grid = el('div', { class: 'file-grid' });
    this.fileArea.append(this.grid);
    this.main.append(this.tasks, this.fileArea);
    this.body.append(this.main);

    this.fileArea.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.file-item')) return;
      this.selection.clear();
      this.syncSelection();
    });
    this.fileArea.addEventListener('contextmenu', (e) => {
      if (e.target.closest('.file-item')) return;
      e.preventDefault();
      showMenu(e.clientX, e.clientY, [
        { label: '查看(V)', items: [{ label: '平铺', checked: true }, { label: '详细信息', disabled: true }] },
        { label: '排列图标(I)', onClick: () => this.refresh() },
        { label: '刷新(E)', onClick: () => this.refresh() },
        { separator: true },
        { label: '新建(W)', items: [{ label: '文件夹', icon: 'folderNew', disabled: true }] },
        { separator: true },
        { label: '属性(R)', onClick: () => this.showProperties(this.node) },
      ]);
    });
  }

  toolbarButtons() {
    this.toolbar.replaceChildren();
    const add = (icon, label, onClick, disabled) => {
      const btn = el('button', { class: 'tb-btn', title: label, disabled: !!disabled },
        iconImg(icon, 20), label ? el('span', { text: label }) : null);
      if (!disabled) btn.addEventListener('click', onClick);
      this.toolbar.append(btn);
    };
    add('back', '后退', () => this.go(-1), this.historyIndex <= 0);
    add('forward', '前进', () => this.go(1), this.historyIndex >= this.history.length - 1);
    add('up', '向上', () => {
      const parent = parentIdOf(this.node.id);
      if (parent) this.navigate(parent);
    }, !parentIdOf(this.node.id));
    this.toolbar.append(el('div', { class: 'tb-sep' }));
    add('search', '搜索', () => runtime.launch('search'));
    add('views', '文件夹', () => this.refresh());
    this.toolbar.append(el('div', { class: 'tb-sep' }));
    const inBin = this.node.kind === 'recycle';
    add(inBin ? 'recent' : 'delete', inBin ? '还原' : '删除', () => (inBin ? this.restoreSelection() : this.deleteSelection()));
    if (inBin) add('deleteFile', '清空', () => this.emptyBin());
  }

  refresh() {
    const node = this.node;
    this.toolbarButtons();
    this.addressInput.value = pathOf(node.id) || node.name;
    this.win?.setTitle(node.name);
    this.win?.setIcon(node.icon || 'folder');
    this.renderTasks();
    this.renderFiles();
    this.updateStatus();
  }

  renderTasks() {
    this.tasks.replaceChildren();
    const node = this.node;
    const addGroup = (title, links) => {
      const group = el('div', { class: 'task-group' }, el('h4', { text: title }));
      for (const link of links) {
        const row = el('div', { class: 'task-link' },
          link.icon ? iconImg(link.icon, 16) : null, el('span', { text: link.text }));
        if (link.onClick) row.addEventListener('click', link.onClick);
        group.append(row);
      }
      this.tasks.append(group);
    };

    if (node.kind === 'root') {
      addGroup('系统任务', [
        { text: '查看系统信息', icon: 'systemProperties', onClick: () => runtime.launch('sysprops') },
        { text: '添加/删除程序', icon: 'addRemove', onClick: () => alertBox('“添加或删除程序”需要管理员权限。', '添加或删除程序', 'warning') },
        { text: '更改一个设置', icon: 'controlPanel', onClick: () => runtime.launch('sysprops') },
      ]);
      addGroup('其它位置', [
        { text: '我的文档', icon: 'myDocuments', onClick: () => this.navigate('my-documents') },
        { text: '我的图片', icon: 'myPictures', onClick: () => this.navigate('my-pictures') },
        { text: '我的音乐', icon: 'myMusic', onClick: () => this.navigate('my-music') },
      ]);
    } else if (node.kind === 'recycle') {
      const n = childrenOf('recycle-bin').length;
      addGroup('回收站任务', [
        { text: '清空回收站', icon: 'delete', onClick: () => this.emptyBin() },
        { text: '还原所有项目', icon: 'recent', onClick: () => this.restoreAll() },
      ]);
      addGroup('其它位置', [
        { text: '我的文档', icon: 'myDocuments', onClick: () => this.navigate('my-documents') },
        { text: '我的电脑', icon: 'myComputer', onClick: () => this.navigate('my-computer') },
      ]);
      if (n) {
        this.tasks.append(el('div', {
          style: { padding: '6px 10px', color: '#666', fontSize: '10px', lineHeight: '1.6' },
        }, `回收站里有 ${n} 个项目。双击可以先看一眼，右键能还原。`));
      }
    } else {
      addGroup('文件和文件夹任务', [
        { text: '创建一个新文件夹', icon: 'folderNew', onClick: () => alertBox('这个虚拟磁盘是只读的。', '新建文件夹', 'warning') },
        { text: '将这个文件夹发布到 Web', icon: 'ie', onClick: () => runtime.launch('ie') },
        { text: '共享此文件夹', icon: 'folder', onClick: () => alertBox('共享功能在网页里不可用。', '共享', 'warning') },
      ]);
      addGroup('其它位置', [
        { text: '我的文档', icon: 'myDocuments', onClick: () => this.navigate('my-documents') },
        { text: '我的电脑', icon: 'myComputer', onClick: () => this.navigate('my-computer') },
        { text: '共享文档', icon: 'folder', onClick: () => this.navigate('shared-docs') },
      ]);
    }
  }

  renderFiles() {
    this.grid.replaceChildren();
    const items = (this.node.kind === 'recycle' ? recycleEntries() : childrenOf(this.node.id))
      .slice()
      .sort((a, b) => {
        const rank = (n) => (n.kind === 'folder' || n.kind === 'drive' ? 0 : 1);
        return rank(a) - rank(b) || a.name.localeCompare(b.name, 'zh-Hans-CN');
      });

    // XP 的「我的电脑」是按用途分组的：文件 / 硬盘 / 可移动存储，
    // 每组一个小标题。别的文件夹是平铺。
    if (this.node.kind === 'root') {
      const groups = [
        { title: '在这台计算机上存储的文件', ids: ['shared-docs', 'my-documents'] },
        { title: '硬盘', ids: ['drive-c'] },
        { title: '有可移动存储的设备', ids: ['drive-a', 'drive-d'] },
      ];
      for (const g of groups) {
        const members = g.ids.map((id) => items.find((i) => i.id === id)).filter(Boolean);
        if (!members.length) continue;
        const box = el('div', { class: 'file-group' }, el('h4', { text: g.title }));
        box.append(this.buildGrid(members));
        this.grid.append(box);
      }
      this.syncSelection();
      return;
    }

    if (!items.length) {
      const empty = el('div', { class: 'file-empty' },
        iconImg(this.node.kind === 'recycle' ? 'recycleEmpty' : 'folder', 48),
        el('div', { text: this.node.kind === 'recycle' ? '回收站是空的' : '这个文件夹是空的' }));
      this.grid.append(empty);
      return;
    }

    this.grid.append(this.buildGrid(items));
    this.syncSelection();
  }

  buildGrid(items) {
    const grid = el('div', { class: 'file-grid' });
    const inBin = this.node.kind === 'recycle';
    for (const item of items) {
      const row = el('div', { class: 'file-item', title: `${item.name}\n${formatDate(item.modified)}` },
        iconImg(item.kind === 'folder' ? 'folder' : item.kind === 'drive' ? (item.icon || 'driveLocal') : (item.icon || 'document'), 32),
        el('div', { class: 'name', text: item.name }),
        inBin && item.originalPath
          ? el('div', { class: 'file-origin', title: item.originalPath, text: item.originalPath })
          : null);
      row.dataset.id = item.id;
      row.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        if (e.ctrlKey) {
          this.selection.has(item.id) ? this.selection.delete(item.id) : this.selection.add(item.id);
        } else {
          this.selection = new Set([item.id]);
        }
        this.syncSelection();
        this.updateStatus();
      });
      row.addEventListener('dblclick', () => this.openItem(item));
      row.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.selection = new Set([item.id]);
        this.syncSelection();
        const inBin = this.node.kind === 'recycle';
        showMenu(e.clientX, e.clientY, [
          { label: '打开(O)', bold: true, onClick: () => this.openItem(item) },
          { label: '资源管理器(X)', disabled: item.kind !== 'folder', onClick: () => this.navigate(item.id) },
          { separator: true },
          inBin
            ? { label: '还原(E)', icon: 'recent', onClick: () => this.restoreSelection() }
            : { label: '复制(C)', disabled: true },
          { label: '删除(D)', icon: 'delete', onClick: () => (inBin ? this.emptyOne(item) : this.deleteSelection()) },
          { label: '重命名(M)', disabled: true },
          { separator: true },
          { label: '属性(R)', onClick: () => this.showProperties(item) },
        ]);
      });
      grid.append(row);
    }
    return grid;
  }

  syncSelection() {
    for (const row of this.grid.querySelectorAll('.file-item')) {
      row.classList.toggle('selected', this.selection.has(row.dataset.id));
    }
  }

  updateStatus() {
    if (!this.win) return;
    const node = this.node;
    const count = childrenOf(node.id).length;
    const selected = this.selection.size;
    const parts = [selected ? `已选中 ${selected} 个对象` : `${count} 个对象`, { text: '', grow: true }];
    if (node.kind === 'drive' && node.total) {
      parts.push(`可用空间 ${formatBytes(node.free)}，共 ${formatBytes(node.total)}`);
    } else if (node.kind === 'recycle') {
      parts.push('回收站');
    } else {
      parts.push('我的电脑');
    }
    this.win.setStatus(parts);
  }

  // ------------------------------------------------------------ 删除 / 回收站
  async deleteSelection() {
    const ids = [...this.selection];
    if (!ids.length) {
      alertBox('请先选择要删除的文件或文件夹。', '删除', 'info');
      return;
    }
    const names = ids.map((id) => getNode(id)?.name).filter(Boolean).join('\n');
    const ok = await confirmBox(`确实要把这些项目放入回收站吗？\n\n${names}`, '确认删除');
    if (!ok) return;
    let done = 0;
    for (const id of ids) if (moveToRecycle(id)) done += 1;
    this.selection.clear();
    this.refresh();
    if (!done) alertBox('这些项目不能删除（系统盘和回收站本身受保护）。', '删除', 'warning');
  }

  async restoreSelection() {
    const ids = [...this.selection];
    if (!ids.length) {
      alertBox('请先选择要还原的项目。', '回收站', 'info');
      return;
    }
    let done = 0;
    for (const id of ids) if (restoreFromRecycle(id)) done += 1;
    this.selection.clear();
    this.refresh();
    if (!done) alertBox('这些项目找不到原来的位置，无法还原。', '回收站', 'warning');
  }

  async restoreAll() {
    const ids = childrenOf('recycle-bin').map((i) => i.id);
    if (!ids.length) {
      alertBox('回收站已经是空的。', '回收站', 'info');
      return;
    }
    for (const id of ids) restoreFromRecycle(id);
    this.refresh();
  }

  async emptyBin() {    const count = childrenOf('recycle-bin').length;
    if (!count) {
      alertBox('回收站已经是空的。', '回收站', 'info');
      return;
    }
    const ok = await confirmBox(`确实要删除这 ${count} 个项目吗？`, '确认删除多个文件');
    if (!ok) return;
    emptyRecycle();
    this.refresh();
  }

  /** 在回收站里对单个项目点「删除」＝永久删除。 */
  async emptyOne(item) {
    const ok = await confirmBox(`确实要永久删除「${item.name}」吗？`, '确认删除文件');
    if (!ok) return;
    this.selection = new Set([item.id]);
    deleteFromRecycle(item.id);
    this.selection.clear();
    this.refresh();
  }

  // ------------------------------------------------------------ 导航
  navigate(id, push = true) {
    const target = getNode(id);
    if (!target) return;
    this.node = target;
    this.selection.clear();
    if (push) {
      this.history = this.history.slice(0, this.historyIndex + 1);
      if (this.history[this.history.length - 1] !== id) this.history.push(id);
      this.historyIndex = this.history.length - 1;
    }
    this.refresh();
  }

  go(delta) {
    const next = this.historyIndex + delta;
    if (next < 0 || next >= this.history.length) return;
    this.historyIndex = next;
    this.navigate(this.history[next], false);
  }

  openItem(item) {
    if (item.kind === 'folder' || item.kind === 'drive' || item.kind === 'root' || item.kind === 'recycle') {
      this.navigate(item.id);
      return;
    }
    if (item.kind === 'app') {
      runtime.launch(item.app, item.args || {});
      return;
    }
    if (item.url) {
      runtime.launch('player', { track: item });
      return;
    }
    if (item.ext === 'txt') {
      runtime.launch('notepad', { file: item });
      return;
    }
    if (item.src) {
      runtime.launch('viewer', { file: item });
      return;
    }
    alertBox('Windows 无法打开此文件。\n\n请选择一个程序来打开它。', '打开方式', 'warning');
  }

  showProperties(item) {
    const rows = [
      `名称：${item.name}`,
      `类型：${item.kind === 'folder' ? '文件夹' : item.kind === 'drive' ? '本地磁盘' : (item.ext || '文件').toUpperCase() + ' 文件'}`,
      `位置：${pathOf(item.id)}`,
    ];
    if (item.size) rows.push(`大小：${formatBytes(item.size)}`);
    if (item.total) rows.push(`容量：${formatBytes(item.total)}，可用 ${formatBytes(item.free)}`);
    rows.push(`修改时间：${formatDate(item.modified)}`);
    dialog({ title: `${item.name} 属性`, message: rows.join('\n'), icon: item.kind === 'drive' ? 'driveLocal' : 'info' });
  }

  // ------------------------------------------------------------ 菜单
  fileMenu() {
    return [
      { label: '打开(O)', bold: true, onClick: () => { const id = [...this.selection][0]; if (id) this.openItem(getNode(id)); } },
      { label: '资源管理器(X)', onClick: () => runtime.launch('explorer', { id: this.node.id }) },
      { separator: true },
      { label: '新建(W)', items: [{ label: '文件夹', icon: 'folderNew', disabled: true }, { label: '文本文档', icon: 'txt', onClick: () => runtime.launch('notepad') }] },
      { separator: true },
      this.node.kind === 'recycle'
        ? { label: '还原(E)', accel: 'Ctrl+Z', onClick: () => this.restoreSelection() }
        : { label: '删除(D)', accel: 'Del', onClick: () => this.deleteSelection() },
      this.node.kind === 'recycle'
        ? { label: '清空回收站(B)', onClick: () => this.emptyBin() }
        : { label: '重命名(M)', disabled: true },
      { separator: true },
      { label: '关闭(C)', onClick: () => this.win?.close() },
    ];
  }

  editMenu() {
    return [
      { label: '撤消(U)', disabled: true },
      { separator: true },
      { label: '剪切(T)', disabled: true },
      { label: '复制(C)', disabled: true },
      { label: '粘贴(P)', disabled: true },
      { separator: true },
      { label: '全部选定(A)', onClick: () => { this.selection = new Set(childrenOf(this.node.id).map((i) => i.id)); this.syncSelection(); this.updateStatus(); } },
      { label: '反向选择(I)', disabled: true },
    ];
  }

  viewMenu() {
    return [
      { label: '工具栏(T)', checked: true },
      { label: '状态栏(S)', checked: true },
      { separator: true },
      { label: '平铺', checked: true },
      { label: '详细信息', disabled: true },
      { label: '刷新(E)', onClick: () => this.refresh() },
    ];
  }

  favMenu() {
    return [
      { label: '我的文档', icon: 'myDocuments', onClick: () => this.navigate('my-documents') },
      { label: '我的电脑', icon: 'myComputer', onClick: () => this.navigate('my-computer') },
      { label: '我的音乐', icon: 'myMusic', onClick: () => this.navigate('my-music') },
    ];
  }
}
