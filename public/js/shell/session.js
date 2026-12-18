// 会话层：欢迎屏幕（登录/注销）、Ctrl+Alt+Del 的「Windows 安全」面板、蓝屏彩蛋。
import { el } from './dom.js';
import { iconImg } from './icons.js';
import { runtime } from './runtime.js';
import { dialog } from './dialog.js';

let overlay = null;

function clear() {
  overlay?.remove();
  overlay = null;
}

// ------------------------------------------------------------ 欢迎屏幕
export function showWelcome({ first = false } = {}) {
  clear();
  const node = el('div', { class: 'welcome' },
    el('div', { class: 'welcome-top' },
      el('div', { class: 'brand' }, iconImg('power', 32), el('span', null, 'Microsoft ', el('b', { text: 'Windows' }), ' XP')),
      el('div', { class: 'hint', text: first ? '要开始，请单击您的用户名' : '欢迎回来' })),
    el('div', { class: 'welcome-mid' },
      el('div', {
        class: 'welcome-card',
        onclick: () => {
          clear();
          runtime.launch?.('player');
        },
      },
      iconImg('userAccounts', 64),
      el('div', { class: 'nm', text: 'Administrator' }),
      el('div', { style: { color: '#cfe0ff', fontSize: '10px', marginTop: '4px' } }, '计算机管理员　密码保护'))),
    el('div', { class: 'welcome-foot' },
      el('span', { style: { color: '#d8e3ff' } }, first ? '2001 年 10 月 25 日' : '这台电脑在等一个人回来'),
      el('div', { style: { display: 'flex', gap: '8px' } },
        el('button', { text: '关闭计算机', onclick: () => { clear(); bsod('关机被取消：还有未保存的回忆。'); } }),
        el('button', { text: '重新启动', onclick: () => location.reload() }))));
  document.body.append(node);
  overlay = node;
  return node;
}

// ------------------------------------------------------------ Windows 安全
export function showLock() {
  clear();
  const node = el('div', { class: 'lock-screen' },
    el('div', { class: 'lock-panel' },
      el('div', { class: 'hd', text: 'Windows 安全' }),
      el('div', { class: 'bd' },
        iconImg('userAccounts', 48),
        el('div', { class: 'acts' },
          el('button', { text: '锁定计算机(L)', onclick: () => { clear(); showLocked(); } }),
          el('button', { text: '注销(L)', onclick: () => { clear(); showWelcome(); } }),
          el('button', { text: '关机(U)', onclick: () => { clear(); bsod('正在关闭计算机...\n\n其实没有。'); } }),
          el('button', { text: '更改密码(C)...', onclick: () => dialog({ title: '更改密码', message: '这台电脑只有一个账户，密码是「2001」。\n改不改都一样。', icon: 'warning' }) }),
          el('button', { text: '任务管理器(T)', onclick: () => { clear(); runtime.launch?.('taskmgr'); } }),
          el('button', { text: '取消', onclick: () => clear() })))));
  document.body.append(node);
  overlay = node;
  return node;
}

function showLocked() {
  clear();
  const node = el('div', {
    class: 'welcome',
    style: { cursor: 'pointer', alignItems: 'center', justifyContent: 'center' },
    onclick: () => {
      clear();
      dialog({ title: '解除锁定', message: 'Administrator 已锁定这台计算机。\n\n（点「确定」就解锁，密码是 2001——但这里不需要输）', icon: 'userAccounts' })
        .then(() => showWelcome({ first: false }));
    },
  },
  el('div', { style: { textAlign: 'center', color: '#dbe6ff' } },
    iconImg('userAccounts', 64),
    el('div', { style: { fontSize: '15px', marginTop: '10px' } }, 'Windows 已被 Administrator 锁定'),
    el('div', { style: { fontSize: '11px', marginTop: '8px', opacity: '.8' } }, '单击此屏幕以解除锁定')));
  document.body.append(node);
  overlay = node;
  return node;
}

// ------------------------------------------------------------ 蓝屏
export function bsod(reason = 'A problem has been detected and Windows has been shut down to prevent damage to your computer.') {
  clear();
  const node = el('div', { class: 'bsod' },
    el('div', null, reason),
    el('div', { style: { marginTop: '18px' } },
      '\nIf this is the first time you\'ve seen this Stop error screen,\nrestart your computer. If this screen appears again, follow\nthese steps:\n\nCheck to make sure any new hardware or software is properly installed.\n\nTechnical information:\n\n*** STOP: 0x0000007B (0xFC5C2528, 0xC0000034, 0x00000000, 0x00000000)\n\n'),
    el('div', { style: { marginTop: '18px' } },
      '按任意键继续 ',
      el('b', { text: '_' })),
    el('div', { style: { marginTop: '26px', fontSize: '10px', opacity: '.7' } },
      '（点一下这个屏幕就回到桌面——2001 年的蓝屏不用真的重启）'));
  const back = () => {
    clear();
    window.removeEventListener('keydown', back);
  };
  node.addEventListener('pointerdown', back);
  window.addEventListener('keydown', back);
  document.body.append(node);
  overlay = node;
  return node;
}

export function isOverlayOpen() { return !!overlay; }
