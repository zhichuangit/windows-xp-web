// 帮助和支持中心：一个说明这个「XP 桌面」怎么玩的窗口。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';
import { iconImg } from '../shell/icons.js';

let win = null;

const TOPICS = [
  {
    title: 'windows-xp-web：那个能换皮肤的音乐播放器',
    icon: 'ttplayer',
    body: [
      '桌面上的「windows-xp-web」就是原来的播放器项目，现在跑在一个 XP 窗口里。',
      '在皮肤面板上点右键：可以换 143 套皮肤、开关均衡器 / 播放列表 / 歌词秀、缩放 75%~150%、切迷你模式。',
      '把音乐文件或整个文件夹拖进窗口，会直接加入列表并从第一首开始播。',
      '空格播放暂停，← → 前后 5 秒，↑ ↓ 调音量，N / P 上下曲，M 静音。',
    ],
    action: ['打开 windows-xp-web', () => runtime.launch('player')],
  },
  {
    title: '我的电脑 / 我的文档',
    icon: 'myComputer',
    body: [
      '虚拟磁盘里放着「装了哪些程序」的目录树：C:\\WINDOWS 里是记事本、计算器、画图，',
      'C:\\Program Files\\windows-xp-web 里是播放器和皮肤目录。',
      '双击文件即可用对应程序打开；「我的音乐」里的曲目双击会直接送进播放器播放。',
    ],
    action: ['打开我的电脑', () => runtime.launch('explorer', { id: 'my-computer' })],
  },
  {
    title: '窗口操作',
    icon: 'programs',
    body: [
      '拖动标题栏移动窗口，拖边框缩放；双击标题栏最大化 / 还原。',
      '右上角三个按钮：最小化、最大化、关闭。最小化的窗口留在任务栏上，点一下回来。',
      '任务栏最右边的时钟双击可以看日期，快速启动栏里的「显示桌面」会把所有窗口收起来。',
    ],
  },
  {
    title: '关于这个桌面',
    icon: 'info',
    body: [
      '整个桌面是用 HTML / CSS / 原生 ES Module 重画的 Luna 蓝主题，没有用任何 UI 框架。',
      '图标来自 Windows XP 图标包（marchmountain 的高清重绘版），按 256 / 48 / 32 / 16 四档生成。',
      '壁纸是致敬 Bliss 的原创绘制，不是原版照片。',
    ],
  },
];

export function open() {
  if (win) { win.restore(); return win; }

  const list = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } });
  for (const topic of TOPICS) {
    const card = el('div', {
      style: {
        border: '1px solid #b8cfe8', borderRadius: '4px', background: '#fff',
        padding: '10px 12px', boxShadow: '0 1px 2px rgba(0,0,0,.08)',
      },
    },
      el('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' } },
        iconImg(topic.icon, 24),
        el('b', { text: topic.title, style: { color: '#0b4a9e', fontSize: '12px' } })),
      ...topic.body.map((line) => el('p', { text: line, style: { margin: '3px 0', fontSize: '11px', lineHeight: '1.7', color: '#333' } })),
    );
    if (topic.action) {
      const [label, fn] = topic.action;
      const link = el('a', { text: label, style: { fontSize: '11px', color: '#0000ee', cursor: 'pointer', textDecoration: 'underline' } });
      link.addEventListener('click', fn);
      card.append(link);
    }
    list.append(card);
  }

  const header = el('div', {
    style: {
      flex: 'none', padding: '10px 16px', color: '#fff',
      background: 'linear-gradient(180deg,#3a7ad4,#1f56ad)',
      borderBottom: '2px solid #f0a029', font: 'bold 15px var(--xp-font)',
    },
  }, '帮助和支持中心');

  const body = el('div', { class: 'xp-window-body', style: { overflow: 'auto', background: '#f4f8fe', padding: '12px 16px', gap: '10px' } }, list);

  win = runtime.wm.open({
    id: 'help',
    appId: 'help',
    title: '帮助和支持中心',
    icon: 'help',
    w: 640,
    h: 540,
    minW: 460,
    minH: 320,
    body: el('div', { class: 'xp-window-body', style: { padding: '0' } }, header, body),
    onClose: () => { win = null; },
  });
  win.setStatus([{ text: '选择一个主题', grow: true }]);
  return win;
}
