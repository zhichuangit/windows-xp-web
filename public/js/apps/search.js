// 搜索：真的在虚拟文件系统里找文件名/内容，结果双击可打开。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';
import { iconImg } from '../shell/icons.js';
import { childrenOf, getNode } from '../shell/fs.js';

let win = null;

const ALL_IDS = [
  'my-computer', 'my-documents', 'my-music', 'my-pictures', 'my-videos', 'shared-docs', 'shared-music',
  'drive-c', 'drive-a', 'drive-d', 'program-files', 'windows-dir', 'qy-dir', 'qy-exe', 'qy-skins',
  'skins-note', 'qy-readme', 'ie-dir', 'ie-exe', 'wmp-dir', 'wmp-exe', 'games-dir',
  'mine-exe', 'sol-exe', 'fc-exe', 'spider-exe', 'hearts-exe', 'pinball-exe',
  'notepad-exe', 'calc-exe', 'mspaint-exe', 'explorer-exe', 'winmine-exe', 'sysprops-exe',
  'pic-bluedawn', 'pic-classic', 'pic-dudu', 'pic-wallpaper', 'doc-readme', 'recycle-bin',
];

export function open() {
  if (win) { win.restore(); return win; }

  const input = el('input', { type: 'text', placeholder: '全部或部分文件名', style: { width: '100%', font: '11px var(--xp-font)', padding: '2px 4px' } });
  const textInput = el('input', { type: 'text', placeholder: '文件中的一个词或词组', style: { width: '100%', font: '11px var(--xp-font)', padding: '2px 4px' } });
  const result = el('div', { class: 'sr-main' });
  const summary = el('div', { style: { padding: '4px 10px', color: '#666', fontSize: '10px', borderBottom: '1px solid #e6e6e6' } }, '输入关键词后点「搜索」。');
  const side = el('div', { class: 'sr-side' },
    el('div', { class: 'dog' }, iconImg('search', 32), el('span', { text: '搜索助手' })),
    el('div', { style: { color: '#215dc6', fontWeight: 'bold', margin: '6px 0 2px' } }, '您要查找什么？'),
    el('div', { style: { color: '#555', marginBottom: '8px' } }, '所有文件和文件夹'),
    el('div', { style: { marginBottom: '4px' } }, '全部或部分文件名(O)：'), input,
    el('div', { style: { margin: '8px 0 4px' } }, '文件中的一个词或词组(W)：'), textInput,
    el('div', { style: { margin: '10px 0 4px' } }, '在这里寻找(L)：'),
    el('select', { style: { width: '100%', font: '11px var(--xp-font)' } }, el('option', { text: '本地磁盘 (C:)' }), el('option', { text: '我的电脑' })),
    el('div', { style: { display: 'flex', gap: '6px', marginTop: '12px' } },
      el('button', { class: 'xp-btn', text: '搜索(R)', onclick: doSearch }),
      el('button', { class: 'xp-btn', text: '停止', onclick: () => { stopped = true; } })),
    el('div', { style: { marginTop: '14px', fontSize: '10px', color: '#666' } }, '提示：搜索的是这台虚拟电脑里的文件，不是你的真实磁盘。'));

  let stopped = false;

  function doSearch() {
    stopped = false;
    result.replaceChildren();
    const kw = input.value.trim().toLowerCase();
    const cw = textInput.value.trim().toLowerCase();
    if (!kw && !cw) { summary.textContent = '请输入文件名或文件中的词。'; return; }
    summary.textContent = '正在搜索...';
    const hits = [];
    for (const id of ALL_IDS) {
      const node = getNode(id);
      if (!node) continue;
      const name = (node.name || '').toLowerCase();
      let match = false;
      if (kw && name.includes(kw)) match = true;
      if (!match && cw && node.content && node.content.toLowerCase().includes(cw)) match = true;
      if (match) hits.push(node);
      if (stopped) break;
    }
    if (!hits.length) {
      summary.textContent = '搜索完毕，没有找到匹配的文件。';
      result.append(el('div', { style: { padding: '30px', color: '#888', textAlign: 'center', fontSize: '11px' } }, '没有找到任何结果。'));
      return;
    }
    summary.textContent = `搜索完毕，找到 ${hits.length} 个文件。`;
    for (const node of hits) {
      const row = el('div', { class: 'sr-row' },
        iconImg(node.icon || (node.kind === 'folder' ? 'folder' : 'txt'), 32),
        el('div', null,
          el('div', { text: node.name, style: { fontWeight: 'bold' } }),
          el('div', { class: 'meta', text: `${node.kind === 'folder' ? '文件夹' : '文件'}　${node.size ? `${Math.round(node.size / 1024)} KB` : ''}` })));
      row.addEventListener('dblclick', () => {
        if (node.kind === 'folder' || node.kind === 'drive' || node.kind === 'root') runtime.launch('explorer', { id: node.id });
        else if (node.app) runtime.launch(node.app, node.args || {});
        else if (node.ext === 'png' || node.ext === 'jpg') runtime.launch('viewer', { file: node });
        else runtime.launch('notepad', { file: node });
      });
      row.addEventListener('click', () => {
        for (const n of result.children) n.classList.remove('sel');
        row.style.background = '#dce8f9';
      });
      result.append(row);
    }
  }

  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });
  textInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });

  const body = el('div', { class: 'xp-window-body', style: { padding: '0' } },
    el('div', { class: 'sr' }, side, el('div', { style: { flex: '1', display: 'flex', flexDirection: 'column', minWidth: '0' } }, summary, result)));

  win = runtime.wm.open({
    id: 'search',
    appId: 'search',
    title: '搜索结果',
    icon: 'search',
    w: 660,
    h: 500,
    minW: 480,
    minH: 340,
    body,
    menubar: [
      { label: '文件(F)', items: () => [{ label: '关闭(C)', onClick: () => win.close() }] },
      { label: '编辑(E)', items: () => [{ label: '全选(A)', onClick: () => {} }] },
      { label: '查看(V)', items: () => [{ label: '详细信息(D)' }, { label: '图标(I)' }] },
      { label: '帮助(H)', items: () => [{ label: '搜索帮助', onClick: () => runtime.launch('help') }] },
    ],
    statusbar: [{ text: '就绪', grow: true }],
    onClose: () => { win = null; },
  });
  setTimeout(() => input.focus(), 60);
  return win;
}
