// 控制面板：分类视图 + 项目网格，每一项都通向一个真的 applet。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';
import { dialog } from '../shell/dialog.js';
import { iconImg } from '../shell/icons.js';

let win = null;

const GROUPS = [
  {
    title: '外观和主题',
    items: [
      { icon: 'displayProperties', label: '显示', desc: '更改桌面背景、屏幕保护程序与外观', app: 'displayprops' },
      { icon: 'programs', label: '任务栏和「开始」菜单', desc: '自定义任务栏与开始菜单', app: 'taskbarprops' },
      { icon: 'folder', label: '文件夹选项', desc: '更改文件和文件夹的行为', app: 'folderoptions' },
    ],
  },
  {
    title: '声音、语音和音频设备',
    items: [
      { icon: 'volume', label: '声音和音频设备', desc: '调整系统音量、声音方案', app: 'volctrl' },
      { icon: 'audioDevices', label: '语音', desc: '文字转语音与语音识别', app: 'speechprops' },
    ],
  },
  {
    title: '性能和维护',
    items: [
      { icon: 'systemProperties', label: '系统', desc: '查看计算机的基本信息', app: 'sysprops' },
      { icon: 'taskManager', label: '管理工具', desc: '任务管理器、事件查看器、服务', app: 'admtools' },
      { icon: 'driveLocal', label: '磁盘清理', desc: '释放磁盘空间', app: 'diskcleanup' },
    ],
  },
  {
    title: '打印机和其他硬件',
    items: [
      { icon: 'printers', label: '打印机和传真', desc: '安装打印机、查看打印队列', app: 'printers' },
      { icon: 'mouse', label: '鼠标', desc: '更改鼠标指针方案与双击速度', app: 'mouseprops' },
      { icon: 'keyboard', label: '键盘', desc: '调整重复延迟与光标闪烁频率', app: 'keyboardprops' },
      { icon: 'systemProperties', label: '设备管理器', desc: '查看硬件与驱动程序', app: 'devicemgr' },
    ],
  },
  {
    title: '用户账户',
    items: [
      { icon: 'userAccounts', label: '用户账户', desc: '更改账户、密码与登录方式', app: 'useraccounts' },
    ],
  },
  {
    title: '添加或删除程序',
    items: [
      { icon: 'addRemove', label: '添加或删除程序', desc: '安装、更改或删除程序', app: 'addremove' },
      { icon: 'windowsUpdate', label: 'Windows Update', desc: '检查并安装更新', app: 'winupdate' },
    ],
  },
  {
    title: '日期、时间、语言和区域设置',
    items: [
      { icon: 'dateTime', label: '日期和时间', desc: '查看日期、时间与时区', app: 'datetime' },
      { icon: 'fonts', label: '字体', desc: '查看与安装字体', app: 'fonts' },
    ],
  },
  {
    title: '网络和 Internet 连接',
    items: [
      { icon: 'network', label: '网络连接', desc: '查看本地连接与 1394 连接', app: 'netconnections' },
      { icon: 'ie', label: 'Internet 选项', desc: '主页、临时文件与安全设置', app: 'inetoptions' },
    ],
  },
  {
    title: '安全中心',
    items: [
      { icon: 'security', label: '安全中心', desc: '防火墙、自动更新与病毒防护', app: 'securitycenter' },
    ],
  },
];

export function open() {
  if (win) { win.restore(); return win; }

  const side = el('div', { class: 'cp-side' },
    el('h3', { text: '控制面板' }),
    el('p', { text: '切换到' }),
    el('a', { text: '经典视图', onclick: () => dialog({ title: '控制面板', message: '经典视图就是把下面这些项目排成一列图标。\n\n分类视图更适合 2001 年刚摸到 XP 的人。', icon: 'controlPanel' }) }),
    el('p', { text: '请参阅' }),
    el('a', { text: 'Windows Update', onclick: () => runtime.launch('winupdate') }),
    el('a', { text: '帮助和支持', onclick: () => runtime.launch('help') }),
    el('a', { text: '系统信息', onclick: () => runtime.launch('sysprops') }));

  const main = el('div', { class: 'cp-main' });
  for (const group of GROUPS) {
    main.append(el('div', { class: 'cp-title', text: group.title }));
    const grid = el('div', { class: 'cp-grid' });
    for (const item of group.items) {
      const node = el('div', { class: 'cp-item' },
        iconImg(item.icon, 32),
        el('div', null, el('b', { text: item.label }), el('small', { text: item.desc })));
      node.addEventListener('click', () => runtime.launch(item.app));
      grid.append(node);
    }
    main.append(grid, el('div', { style: { height: '14px' } }));
  }

  const body = el('div', { class: 'xp-window-body', style: { padding: '0' } }, el('div', { class: 'cp' }, side, main));

  win = runtime.wm.open({
    id: 'control-panel',
    appId: 'control-panel',
    title: '控制面板',
    icon: 'controlPanel',
    w: 720,
    h: 560,
    minW: 560,
    minH: 400,
    body,
    statusbar: [{ text: `${GROUPS.reduce((a, g) => a + g.items.length, 0)} 个项目` }],
    menubar: [
      { label: '文件(F)', items: () => [{ label: '关闭(C)', onClick: () => win.close() }] },
      { label: '查看(V)', items: () => [
        { label: '分类视图', checked: true },
        { label: '经典视图', onClick: () => dialog({ title: '控制面板', message: '这版只做了分类视图。', icon: 'info' }) },
      ] },
      { label: '帮助(H)', items: () => [{ label: '控制面板帮助', onClick: () => runtime.launch('help') }] },
    ],
    onClose: () => { win = null; },
  });

  const path = el('div', { style: { padding: '3px 8px', font: '11px var(--xp-font)', color: '#333', background: 'var(--xp-face)', borderBottom: '1px solid #c9c5b6' } },
    '地址(C)　控制面板');
  win.body.prepend(path);
  win.setStatus([{ text: '控制面板 — 分类视图', grow: true }]);
  return win;
}
