// 记事本：一个 textarea + XP 菜单栏，能打开虚拟磁盘里的 .txt。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';
import { getNode, childrenOf, createTextFile, setNodeContent } from '../shell/fs.js';
import { dialog, alertBox, promptBox } from '../shell/dialog.js';

const SAVE_KEY = 'qy-notepad-doc';
let counter = 0;

const TEXT_FILES = () => {
  const list = [];
  const walk = (id) => {
    for (const item of childrenOf(id)) {
      if (item.kind === 'folder') walk(item.id);
      else if (item.ext === 'txt') list.push(item);
    }
  };
  walk('my-computer');
  return list;
};

export function open(args = {}) {
  const textarea = el('textarea', { class: 'notepad-area', spellcheck: 'false' });
  const body = el('div', { class: 'xp-window-body' }, textarea);
  let currentName = '无标题';
  let currentId = null;
  let wrap = false;

  const win = runtime.wm.open({
    id: `notepad-${++counter}`,
    appId: `notepad-${counter}`,
    title: '无标题 - 记事本',
    icon: 'notepad',
    w: 560,
    h: 420,
    minW: 320,
    minH: 180,
    body,
    menubar: [
      {
        label: '文件(F)', items: () => [
          { label: '新建(N)', accel: 'Ctrl+N', onClick: () => newDoc() },
          {
            label: '打开(O)...', accel: 'Ctrl+O', items: TEXT_FILES().map((file) => ({
              label: file.name, icon: 'txt', onClick: () => loadFile(file),
            })),
          },
          { label: '保存(S)', accel: 'Ctrl+S', onClick: save },
          { label: '另存为(A)...', onClick: saveAs },
          { separator: true },
          { label: '页面设置(U)...', disabled: true },
          { label: '打印(P)...', disabled: true },
          { separator: true },
          { label: '退出(X)', onClick: () => win.close() },
        ],
      },
      {
        label: '编辑(E)', items: () => [
          { label: '撤消(U)', accel: 'Ctrl+Z', onClick: () => document.execCommand('undo') },
          { separator: true },
          { label: '剪切(T)', accel: 'Ctrl+X', onClick: () => document.execCommand('cut') },
          { label: '复制(C)', accel: 'Ctrl+C', onClick: () => document.execCommand('copy') },
          { label: '粘贴(P)', accel: 'Ctrl+V', onClick: () => textarea.focus() },
          { label: '删除(L)', accel: 'Del', onClick: () => document.execCommand('delete') },
          { separator: true },
          { label: '全选(A)', accel: 'Ctrl+A', onClick: () => textarea.select() },
          { label: '时间/日期(D)', accel: 'F5', onClick: insertDate },
        ],
      },
      {
        label: '格式(O)', items: () => [
          {
            label: '自动换行(W)', checked: wrap,
            onClick: () => { wrap = !wrap; textarea.classList.toggle('wrap', wrap); },
          },
          { label: '字体(F)...', onClick: () => alertBox('这个记事本只用宋体 12px。\n经典款不折腾。', '字体', 'info') },
        ],
      },
      {
        label: '帮助(H)', items: () => [
          { label: '帮助主题(H)', onClick: () => alertBox('记事本\n\n一个最朴素的文本编辑器。\n支持打开本项目虚拟磁盘里的 .txt 文件。', '记事本帮助') },
          { label: '关于记事本(A)', onClick: () => alertBox('Microsoft (R) Windows (R) 记事本\n版本 5.1 (Build 2600.xpsp.080413-2111)\n\n版权所有 (C) Microsoft Corporation', '关于记事本') },
        ],
      },
    ],
  });

  function setTitle(name) {
    currentName = name;
    win.setTitle(`${name} - 记事本`);
  }

  function newDoc() {
    textarea.value = '';
    currentId = null;
    setTitle('无标题');
  }

  function loadFile(file) {
    textarea.value = file.content || '';
    currentId = file.id || null;
    setTitle(file.name.replace(/\.txt$/i, ''));
  }

  // 保存到虚拟文件系统：已打开/另存过的文档直接覆盖原文件，否则弹「另存为」。
  function save() {
    if (currentId && getNode(currentId)) {
      if (!setNodeContent(currentId, textarea.value)) {
        alertBox('保存失败：浏览器存储空间不足。', '记事本', 'error');
        return false;
      }
      return true;
    }
    return saveAs();
  }

  function saveAs() {
    const defaultName = `${(currentName || '无标题').replace(/\.txt$/i, '')}.txt`;
    promptBox('文件名：', defaultName, '另存为').then((name) => {
      if (name === null) return;
      const id = createTextFile('my-documents', name || defaultName);
      if (!id) {
        alertBox('无法保存到这个位置。', '另存为', 'warning');
        return;
      }
      setNodeContent(id, textarea.value);
      currentId = id;
      const saved = getNode(id);
      setTitle((saved?.name || defaultName).replace(/\.txt$/i, ''));
    });
    return true;
  }

  // 记事本常用快捷键
  win.el.addEventListener('keydown', (e) => {
    const ctrl = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (ctrl && key === 's') { e.preventDefault(); save(); }
    else if (ctrl && key === 'n') { e.preventDefault(); newDoc(); }
  });

  function insertDate() {
    const d = new Date();
    const stamp = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')} ${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    const start = textarea.selectionStart;
    textarea.value = textarea.value.slice(0, start) + stamp + textarea.value.slice(textarea.selectionEnd);
    textarea.selectionStart = textarea.selectionEnd = start + stamp.length;
    textarea.focus();
  }

  if (args.file) {
    loadFile(args.file);
  } else if (args.blank) {
    textarea.value = '';
  } else {
    try {
      const saved = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
      if (saved && saved.text != null) { textarea.value = saved.text; setTitle(saved.name || '无标题'); }
    } catch { /* ignore */ }
  }

  setTimeout(() => {
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  }, 60);

  return win;
}
