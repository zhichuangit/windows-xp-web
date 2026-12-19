// 开始菜单：XP 双栏结构（左常用程序 / 右常用位置），底部注销与关机。
import { el, clamp } from './dom.js';
import { iconImg } from './icons.js';
import { showMenu, closeMenu } from './menu.js';
import { dialog } from './dialog.js';
import { showWelcome } from './session.js';

export class StartMenu {
  constructor({ onLaunch, onClose }) {
    this.onLaunch = onLaunch;
    this.onClose = onClose;
    this.node = null;
    document.addEventListener('pointerdown', (e) => {
      if (!this.node) return;
      if (e.target.closest('.start-menu') || e.target.closest('.start-button')) return;
      this.close();
    }, true);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
    });
  }

  get isOpen() { return !!this.node; }

  toggle() { this.node ? this.close() : this.open(); }

  close() {
    if (!this.node) return;
    closeMenu();
    this.node.remove();
    this.node = null;
    this.onClose?.();
  }

  open() {
    if (this.node) return;
    const left = el('div', { class: 'sm-left' });
    const right = el('div', { class: 'sm-right' });

    // XP 左栏顶部是蓝色「固定项目」区：Internet 与电子邮件
    const pinned = el('div', { class: 'sm-pinned' },
      this.pinnedItem({ icon: 'ie', text: 'Internet', sub: 'Internet Explorer', app: 'ie' }),
      this.pinnedItem({ icon: 'email', text: '电子邮件', sub: 'Outlook Express', app: 'outlook' }));

    const leftItems = [
      { icon: 'ttplayer', text: '千千静听', sub: '媒体播放器', app: 'player', bold: true },
      { icon: 'qq2008', text: 'QQ2008', sub: '腾讯QQ', app: 'qq2008' },
      { icon: 'dnf', text: '地下城与勇士', sub: '横版格斗', app: 'dnf' },
      { icon: 'cf', text: '穿越火线', sub: '枪战网游', app: 'cf' },
      { icon: 'notepad', text: '记事本', app: 'notepad' },
      { icon: 'wordpad', text: '写字板', app: 'wordpad' },
      { icon: 'paint', text: '画图', app: 'paint' },
      { icon: 'calculator', text: '计算器', app: 'calculator' },
      { icon: 'minesweeper', text: '扫雷', app: 'minesweeper' },
      { icon: 'messenger', text: 'Windows Messenger', app: 'messenger' },
    ];
    left.append(pinned);
    for (const item of leftItems) left.append(this.item(item));

    const allPrograms = el('div', { class: 'sm-allprograms' },
      el('span', { class: 'arrow', text: '▶' }), el('span', { text: '所有程序(P)' }));
    allPrograms.addEventListener('pointerenter', () => this.showPrograms(allPrograms));
    allPrograms.addEventListener('click', () => this.showPrograms(allPrograms));
    left.append(allPrograms);

    const rightItems = [
      { icon: 'myDocuments', text: '我的文档', app: 'explorer', args: { id: 'my-documents' }, bold: true },
      { icon: 'myPictures', text: '我的图片', app: 'explorer', args: { id: 'my-pictures' } },
      { icon: 'myMusic', text: '我的音乐', app: 'explorer', args: { id: 'my-music' } },
      { icon: 'myComputer', text: '我的电脑', app: 'explorer', args: { id: 'my-computer' }, bold: true },
      { separator: true },
      { icon: 'controlPanel', text: '控制面板(C)', app: 'controlpanel' },
      { icon: 'printers', text: '打印机和传真', app: 'printers' },
      { icon: 'myNetwork', text: '我的网络位置', app: 'mynetwork' },
      { separator: true },
      { icon: 'help', text: '帮助和支持(H)', app: 'help' },
      { icon: 'search', text: '搜索(S)', app: 'search' },
      { icon: 'run', text: '运行(R)...', app: 'run' },
    ];
    for (const item of rightItems) {
      if (item.separator) { right.append(el('div', { class: 'sm-sep' })); continue; }
      right.append(this.item(item, 'right'));
    }

    const header = el('div', { class: 'sm-header' },
      iconImg('userAccounts', 48), el('span', { text: 'Administrator' }));

    const footer = el('div', { class: 'sm-footer' },
      el('button', { onclick: () => this.shutdown('logoff') }, iconImg('logout', 22), el('span', { text: '注销(L)' })),
      el('button', { onclick: () => this.shutdown('off') }, iconImg('power', 22), el('span', { text: '关闭计算机(U)' })),
    );

    this.node = el('div', { class: 'start-menu' }, header,
      el('div', { class: 'sm-body' }, left, right), footer);
    document.body.append(this.node);
    this.onOpen?.();
  }

  item(data, cls = '') {
    const row = el('button', { class: `sm-item ${cls}` },
      el('span', { class: 'ico' }, iconImg(data.icon, 24)),
      el('span', { class: 'txt' }, data.text, data.sub ? el('small', { text: data.sub }) : null));
    row.addEventListener('click', () => {
      this.close();
      this.onLaunch?.(data.app, data.args);
    });
    return row;
  }

  pinnedItem(data) {
    const row = el('button', { class: 'sm-item pinned' },
      el('span', { class: 'ico' }, iconImg(data.icon, 24)),
      el('span', { class: 'txt' }, data.text, data.sub ? el('small', { text: data.sub }) : null));
    row.addEventListener('click', () => {
      this.close();
      this.onLaunch?.(data.app, data.args);
    });
    return row;
  }

  // 「所有程序」展开：菜单贴在开始菜单右边缘，底边跟这一行对齐，避免盖住菜单本身。
  showPrograms(row) {
    const panel = this.node.getBoundingClientRect();
    const rect = row.getBoundingClientRect();
    const menu = showMenu(panel.right + 2, rect.top, this.programMenu());
    const box = menu.getBoundingClientRect();
    const top = clamp(rect.bottom + 4 - box.height, 4, window.innerHeight - 4 - box.height);
    menu.style.top = `${Math.round(top)}px`;
  }

  programMenu() {
    const launch = (app, args) => () => { this.close(); this.onLaunch?.(app, args); };
    return [
      {
        label: '附件', icon: 'folder', items: [
          { label: '记事本', icon: 'notepad', onClick: launch('notepad') },
          { label: '写字板', icon: 'wordpad', onClick: launch('wordpad') },
          { label: '计算器', icon: 'calculator', onClick: launch('calculator') },
          { label: '画图', icon: 'paint', onClick: launch('paint') },
          { label: '命令提示符', icon: 'cmd', onClick: launch('cmd') },
          { separator: true },
          { label: '录音机', icon: 'audioDevices', onClick: launch('soundrec') },
          { label: '音量控制', icon: 'volume', onClick: launch('volctrl') },
          { label: '系统信息', icon: 'systemProperties', onClick: launch('sysprops') },
        ],
      },
      {
        label: '通讯', icon: 'folder', items: [
          { label: 'QQ2008', icon: 'qq2008', onClick: launch('qq2008') },
          { label: 'Outlook Express', icon: 'outlook', onClick: launch('outlook') },
          { label: 'Windows Messenger', icon: 'messenger', onClick: launch('messenger') },
          { label: '我的网络位置', icon: 'myNetwork', onClick: launch('mynetwork') },
          { separator: true },
          { label: '网络连接', icon: 'network', onClick: launch('netconnections') },
          { label: 'Internet 选项', icon: 'ie', onClick: launch('inetoptions') },
        ],
      },
      {
        label: '游戏', icon: 'folder', items: [
          { label: '扫雷', icon: 'minesweeper', onClick: launch('minesweeper') },
          { label: '纸牌', icon: 'solitaire', onClick: launch('solitaire') },
          { label: '空当接龙', icon: 'freecell', onClick: launch('freecell') },
          { label: '蜘蛛纸牌', icon: 'spider', onClick: launch('spider') },
          { label: '红心大战', icon: 'hearts', onClick: launch('hearts') },
          { label: '三维弹球', icon: 'pinball', onClick: launch('pinball') },
        ],
      },
      {
        label: '系统工具', icon: 'folder', items: [
          { label: '任务管理器', icon: 'taskManager', onClick: launch('taskmgr') },
          { label: '控制面板', icon: 'controlPanel', onClick: launch('controlpanel') },
          { label: '磁盘清理', icon: 'driveLocal', onClick: launch('diskcleanup') },
          { label: '系统属性', icon: 'systemProperties', onClick: launch('sysprops') },
          { separator: true },
          { label: 'Windows Update', icon: 'windowsUpdate', onClick: launch('winupdate') },
          { label: '安全中心', icon: 'security', onClick: launch('securitycenter') },
        ],
      },
      { separator: true },
      { label: 'Internet Explorer', icon: 'ie', onClick: launch('ie') },
      { label: 'Outlook Express', icon: 'outlook', onClick: launch('outlook') },
      { label: '千千静听', icon: 'ttplayer', onClick: launch('player') },
      { label: 'Windows Media Player', icon: 'wmp', onClick: launch('wmp9') },
      { label: 'Windows Movie Maker', icon: 'movieMaker', onClick: launch('moviemaker') },
      { separator: true },
      { label: '搜索', icon: 'search', onClick: launch('search') },
      { label: '帮助和支持', icon: 'help', onClick: launch('help') },
    ];
  }

  shutdown(kind) {
    this.close();
    if (kind === 'logoff') {
      showWelcome({ first: false });
      return;
    }

    // XP 的关机面板：把桌面压暗，三个大按钮，跟原版一样的顺序
    const layer = el('div', { class: 'shutdown-overlay' });
    const choose = (value) => {
      layer.remove();
      if (!value) return;
      document.body.classList.add('shutting-down');
      const screen = el('div', { class: 'shutdown-screen' },
        el('div', { class: 'shutdown-box' }, iconImg('power', 48),
          el('p', { text: value === 'off' ? '正在关闭计算机…' : value === 'restart' ? '正在重新启动…' : '正在待机…' })));
      document.body.append(screen);
      if (value === 'restart') setTimeout(() => location.reload(), 1800);
    };

    const big = (label, icon, value, primary) => {
      const btn = el('button', { class: `sd-choice${primary ? ' primary' : ''}` },
        iconImg(icon, 48), el('span', { text: label }));
      btn.addEventListener('click', () => choose(value));
      return btn;
    };

    const panel = el('div', { class: 'sd-panel' },
      el('div', { class: 'xp-titlebar' },
        iconImg('power', 16, 'xp-titlebar-icon'),
        el('div', { class: 'xp-titlebar-title', text: '关闭 Windows' })),
      el('div', { class: 'sd-body' },
        el('div', { class: 'sd-prompt', text: '希望计算机做什么？' }),
        el('div', { class: 'sd-choices' },
          big('待机(S)', 'standby', 'standby'),
          big('关闭(U)', 'power', 'off', true),
          big('重新启动(R)', 'restart', 'restart')),
        el('div', { class: 'sd-foot' },
          el('button', { class: 'xp-btn', text: '取消', onclick: () => choose(null) }))));

    layer.append(panel);
    document.body.append(layer);
  }
}
