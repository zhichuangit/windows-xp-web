// 我的网络位置：几台 2001 年的邻居机器，双击看它们共享了什么。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';
import { iconImg } from '../shell/icons.js';
import { dialog, alertBox } from '../shell/dialog.js';

let win = null;

const GROUPS = [
  {
    title: '整个网络',
    items: [
      { icon: 'network', name: 'Microsoft Windows Network', kind: 'root' },
      { icon: 'network', name: 'Web 客户端网络', kind: 'root' },
    ],
  },
  {
    title: 'WORKGROUP',
    items: [
      { icon: 'myComputer', name: 'QY-MUSIC', desc: '这台计算机' },
      { icon: 'myComputer', name: 'STUDIO-2001', desc: '小明的工作站' },
      { icon: 'myComputer', name: 'DORM-309', desc: '宿舍那台老爷机' },
      { icon: 'myComputer', name: 'PRINTER-HP', desc: '共享打印机' },
    ],
  },
];

export function open() {
  if (win) { win.restore(); return win; }
  const wrap = el('div', { class: 'net-wrap' });
  for (const group of GROUPS) {
    const g = el('div', { class: 'net-group' }, el('h4', { text: group.title }));
    const items = el('div', { class: 'net-items' });
    for (const item of group.items) {
      const node = el('div', { class: 'net-item' }, iconImg(item.icon, 32), el('span', { text: item.name }),
        item.desc ? el('div', { style: { color: '#888', fontSize: '10px' } }, item.desc) : null);
      node.addEventListener('dblclick', () => {
        if (item.name === 'QY-MUSIC') { runtime.launch('explorer', { id: 'my-computer' }); return; }
        if (item.kind === 'root') {
          dialog({ title: item.name, message: `无法访问「${item.name}」。\n\n您可能没有权限使用网络资源。请与这台服务器的管理员联系以查明您是否有访问权限。\n\n找不到网络路径。`, icon: 'error' });
          return;
        }
        dialog({
          title: `${item.name} 上的共享`,
          message: '共享文件夹：\n　音乐　　　(1,204 个文件，3.2 GB)\n　电影　　　(86 个文件，12.8 GB)\n　作业　　　(不要打开)\n\n共享打印机：HP LaserJet 6L',
          icon: 'network',
          buttons: [{ label: '打开音乐', value: 'music', primary: true }, { label: '关闭', value: null }],
        }).then((v) => { if (v === 'music') runtime.launch('explorer', { id: 'shared-music' }); });
      });
      items.append(node);
    }
    g.append(items);
    wrap.append(g);
  }

  const side = el('div', {
    style: {
      flex: 'none', width: '150px', padding: '10px', background: '#fff', borderLeft: '4px solid #6f9fdf',
      font: '11px var(--xp-font)', color: '#215dc6',
    },
  },
  el('div', { style: { fontWeight: 'bold', color: '#333', marginBottom: '6px' } }, '网络任务'),
  el('div', { style: { margin: '4px 0', cursor: 'pointer', textDecoration: 'underline' }, onclick: () => dialog({ title: '查看工作组计算机', message: '正在查看 WORKGROUP...\n\n找到 4 台计算机。', icon: 'network' }) }, '查看工作组计算机'),
  el('div', { style: { margin: '4px 0', cursor: 'pointer', textDecoration: 'underline' }, onclick: () => runtime.launch('netconnections') }, '查看网络连接'),
  el('div', { style: { margin: '4px 0', cursor: 'pointer', textDecoration: 'underline' }, onclick: () => alertBox('网络安装向导需要一张 Windows XP 安装光盘。', '网络安装向导', 'warning') }, '设置家庭或小型办公网络'));

  const body = el('div', { class: 'xp-window-body', style: { padding: '0' } },
    el('div', { style: { display: 'flex', flex: '1', minHeight: '0' } }, wrap, side));

  win = runtime.wm.open({
    id: 'my-network',
    appId: 'my-network',
    title: '我的网络位置',
    icon: 'myNetwork',
    w: 640,
    h: 420,
    minW: 480,
    minH: 300,
    body,
    statusbar: [{ text: '4 个对象', grow: true }],
    menubar: [{ label: '文件(F)', items: () => [{ label: '关闭(C)', onClick: () => win.close() }] }],
    onClose: () => { win = null; },
  });
  return win;
}
