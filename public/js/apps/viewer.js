// Windows 图片和传真查看器：只看图，不编辑。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';

let counter = 0;

export function open(args = {}) {
  const file = args.file;
  if (!file || !file.src) return null;

  const img = el('img', { src: file.src, alt: file.name });
  const caption = el('div', { class: 'caption', text: file.name });
  let scale = 1;

  const applyScale = () => {
    img.style.transform = `scale(${scale})`;
    img.style.transformOrigin = 'center center';
  };

  const bar = el('div', { class: 'bar' },
    el('button', { text: '−', title: '缩小', onclick: () => { scale = Math.max(0.2, scale - 0.2); applyScale(); } }),
    el('button', { text: '+', title: '放大', onclick: () => { scale = Math.min(4, scale + 0.2); applyScale(); } }),
    caption,
    el('button', { text: '×', title: '关闭', onclick: () => win.close() }));

  const body = el('div', { class: 'xp-window-body' },
    el('div', { class: 'viewer' }, el('div', { class: 'stage' }, img), bar));

  const win = runtime.wm.open({
    id: `viewer-${++counter}`,
    appId: `viewer-${counter}`,
    title: `${file.name} - Windows 图片和传真查看器`,
    icon: 'pictureViewer',
    w: 640,
    h: 520,
    minW: 320,
    minH: 240,
    body,
  });

  win.setStatus([{ text: file.name }, { text: '', grow: true }, { text: '单击 +/− 缩放' }]);
  return win;
}
