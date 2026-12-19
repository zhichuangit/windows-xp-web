// 画图：铅笔 / 橡皮 / 颜色 / 清空 / 另存为，够涂两笔。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';
import { getNode, createImageFile, setNodeImage } from '../shell/fs.js';
import { promptBox, alertBox } from '../shell/dialog.js';

let counter = 0;

const COLORS = ['#000000', '#808080', '#800000', '#808000', '#008000', '#008080', '#000080', '#800080',
  '#ffffff', '#c0c0c0', '#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff',
  '#ff8000', '#80ff00', '#00ff80', '#0080ff', '#8000ff', '#ff0080', '#804000', '#408000'];

export function open() {
  const canvas = el('canvas', { width: 480, height: 320 });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  let tool = 'pencil';
  let color = '#000000';
  let size = 2;
  let drawing = false;

  const tools = el('div', { class: 'paint-tools' });
  const toolButtons = {};
  const addTool = (id, label, title) => {
    const btn = el('button', { class: `paint-tool${id === tool ? ' active' : ''}`, text: label, title });
    btn.addEventListener('click', () => {
      tool = id;
      for (const [key, node] of Object.entries(toolButtons)) node.classList.toggle('active', key === id);
    });
    toolButtons[id] = btn;
    tools.append(btn);
  };
  addTool('pencil', '✏️', '铅笔');
  addTool('brush', '🖌️', '刷子');
  addTool('eraser', '🧽', '橡皮');

  const colors = el('div', { class: 'paint-colors' });
  for (const c of COLORS) {
    const swatch = el('div', { class: `paint-color${c === color ? ' active' : ''}`, style: { background: c } });
    swatch.addEventListener('click', () => {
      color = c;
      for (const node of colors.children) node.classList.toggle('active', node === swatch);
    });
    colors.append(swatch);
  }

  const clearBtn = el('button', { class: 'xp-btn', text: '清空', style: { height: '22px', minWidth: '48px' } });
  clearBtn.addEventListener('click', () => {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  });
  const saveBtn = el('button', { class: 'xp-btn', text: '保存', style: { height: '22px', minWidth: '48px' } });
  saveBtn.addEventListener('click', () => saveToPictures());

  // 画图保存进虚拟文件系统的「我的图片」，资源管理器里双击就能用图片查看器打开。
  let currentFileId = null;
  let currentName = '未命名';
  let win = null;

  function refreshTitle() {
    win?.setTitle(`${currentName} - 画图`);
  }

  function saveToPictures() {
    const dataUrl = canvas.toDataURL('image/png');
    if (currentFileId && getNode(currentFileId)) {
      if (!setNodeImage(currentFileId, dataUrl)) alertBox('保存失败：图片太大，浏览器存储空间不足。', '画图', 'error');
      return;
    }
    promptBox('文件名：', `${currentName}.png`, '另存为').then((name) => {
      if (name === null) return;
      const id = createImageFile('my-pictures', name || `${currentName}.png`, dataUrl);
      if (!id) {
        alertBox('保存失败：图片太大，浏览器存储空间不足。', '画图', 'error');
        return;
      }
      currentFileId = id;
      currentName = (getNode(id)?.name || `${currentName}.png`).replace(/\.png$/i, '');
      refreshTitle();
    });
  }

  function exportToComputer() {
    const link = document.createElement('a');
    link.download = `${currentName}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  }

  const status = el('div', { class: 'paint-status', text: '就绪' });
  const wrap = el('div', { class: 'paint-canvas-wrap' }, canvas);
  const body = el('div', { class: 'xp-window-body' },
    el('div', { class: 'paint' },
      el('div', { class: 'paint-bar' },
        tools, el('div', { class: 'paint-sep' }), clearBtn, saveBtn, el('div', { style: { flex: '1' } }),
        el('span', { class: 'paint-hint', text: '左键画，保存到「我的图片」' })),
      el('div', { class: 'paint-palette' }, colors),
      wrap,
      status));

  // 画布跟着窗口长：换尺寸时先把已画的内容搬到临时画布，再贴回去，涂过的不会丢。
  new ResizeObserver(() => {
    const rect = wrap.getBoundingClientRect();
    const w = Math.max(64, Math.floor(rect.width));
    const h = Math.max(64, Math.floor(rect.height));
    if (w === canvas.width && h === canvas.height) return;
    const tmp = document.createElement('canvas');
    tmp.width = canvas.width;
    tmp.height = canvas.height;
    tmp.getContext('2d').drawImage(canvas, 0, 0);
    canvas.width = w;
    canvas.height = h;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(tmp, 0, 0);
  }).observe(wrap);

  win = runtime.wm.open({
    id: `paint-${++counter}`,
    appId: `paint-${counter}`,
    title: '未命名 - 画图',
    icon: 'paint',
    w: 560,
    h: 480,
    minW: 320,
    minH: 240,
    body,
    menubar: [
      { label: '文件(F)', items: () => [
        { label: '新建(N)', onClick: () => {
          clearBtn.click();
          currentFileId = null;
          currentName = '未命名';
          refreshTitle();
        } },
        { label: '保存(S)', accel: 'Ctrl+S', onClick: () => saveToPictures() },
        { label: '导出到本机(E)...', onClick: () => exportToComputer() },
        { separator: true },
        { label: '退出(X)', onClick: () => win.close() },
      ] },
      { label: '编辑(E)', items: () => [{ label: '全选(A)', disabled: true }] },
      { label: '帮助(H)', items: () => [{ label: '关于画图(A)', onClick: () => runtime.launch('sysprops') }] },
    ],
  });
  refreshTitle();

  const pos = (e) => {
    const rect = canvas.getBoundingClientRect();
    return { x: (e.clientX - rect.left) * (canvas.width / rect.width), y: (e.clientY - rect.top) * (canvas.height / rect.height) };
  };

  canvas.addEventListener('pointerdown', (e) => {
    drawing = true;
    canvas.setPointerCapture(e.pointerId);
    const { x, y } = pos(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = tool === 'brush' ? 10 : tool === 'eraser' ? 14 : size;
    ctx.strokeStyle = tool === 'eraser' ? '#ffffff' : color;
    status.textContent = `${Math.round(x)}, ${Math.round(y)}`;
  });
  canvas.addEventListener('pointermove', (e) => {
    const { x, y } = pos(e);
    status.textContent = `${Math.round(x)}, ${Math.round(y)}`;
    if (!drawing) return;
    ctx.lineTo(x, y);
    ctx.stroke();
  });
  canvas.addEventListener('pointerup', () => { drawing = false; });

  return win;
}
