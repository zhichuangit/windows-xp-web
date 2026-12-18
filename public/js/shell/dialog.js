// XP 消息框：图标 + 正文 + 一到三个按钮，返回 Promise。
import { el } from './dom.js';
import { iconImg } from './icons.js';

const layer = () => document.getElementById('dialog-layer');

/**
 * @param {object} opts
 * @param {string} opts.title 标题
 * @param {string} opts.message 正文（支持换行）
 * @param {string} [opts.icon] info | warning | error | question | success
 * @param {Array}  [opts.buttons] [{label, value, primary}]
 * @param {HTMLElement} [opts.content] 额外内容，插在正文下面
 * @returns {Promise<any>}
 */
export function dialog(opts) {
  const { title = 'Windows XP', message = '', icon = 'info', content, width = 380 } = opts;
  const buttons = opts.buttons || [{ label: '确定', value: true, primary: true }];

  return new Promise((resolve) => {
    const layerEl = layer();
    layerEl.style.pointerEvents = 'auto';

    const box = el('div', { class: 'xp-dialog', style: { width: `${width}px` } });
    const titlebar = el('div', { class: 'xp-titlebar' },
      el('img', { class: 'xp-titlebar-icon', src: iconImg(icon, 16).src, alt: '' }),
      el('div', { class: 'xp-titlebar-title', text: title }),
      el('div', { class: 'xp-titlebar-buttons' },
        el('button', { class: 'cap cap-close', title: '关闭', onclick: () => finish(undefined) }, el('i')),
      ),
    );
    const main = el('div', { class: 'dlg-main' }, el('img', { class: 'dlg-icon', src: iconImg(icon, 32).src, alt: '' }),
      el('div', { class: 'dlg-text' }, message, content || null));
    const buttonsRow = el('div', { class: 'dlg-buttons' });
    for (const btn of buttons) {
      buttonsRow.append(el('button', {
        class: btn.primary ? 'primary' : '',
        text: btn.label,
        onclick: () => finish(btn.value),
      }));
    }
    box.append(titlebar, main, buttonsRow);
    layerEl.append(box);

    // 居中并支持拖动
    const vw = window.innerWidth;
    const vh = window.innerHeight - 30;
    box.style.left = `${Math.max(8, (vw - width) / 2)}px`;
    box.style.top = `${Math.max(8, (vh - box.offsetHeight) / 2)}px`;
    let drag = null;
    titlebar.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.cap')) return;
      drag = { dx: e.clientX - box.offsetLeft, dy: e.clientY - box.offsetTop };
      titlebar.setPointerCapture(e.pointerId);
    });
    titlebar.addEventListener('pointermove', (e) => {
      if (!drag) return;
      box.style.left = `${Math.max(-box.offsetWidth + 60, Math.min(vw - 40, e.clientX - drag.dx))}px`;
      box.style.top = `${Math.max(0, Math.min(vh - 30, e.clientY - drag.dy))}px`;
    });
    titlebar.addEventListener('pointerup', () => { drag = null; });

    const onKey = (e) => {
      if (e.key === 'Escape') finish(undefined);
      if (e.key === 'Enter') { e.preventDefault(); finish(buttons[0].value); }
    };
    document.addEventListener('keydown', onKey, true);
    const primary = buttonsRow.querySelector('.primary') || buttonsRow.querySelector('button');
    primary?.focus();

    function finish(value) {
      document.removeEventListener('keydown', onKey, true);
      box.remove();
      if (!layerEl.children.length) layerEl.style.pointerEvents = 'none';
      resolve(value);
    }
  });
}

export function alertBox(message, title = 'Windows XP', icon = 'info') {
  return dialog({ title, message, icon, buttons: [{ label: '确定', value: true, primary: true }] });
}

export function confirmBox(message, title = 'Windows XP') {
  return dialog({
    title, message, icon: 'question',
    buttons: [{ label: '是', value: true, primary: true }, { label: '否', value: false }],
  }).then((v) => v === true);
}

export function promptBox(message, defaultValue = '', title = 'Windows XP') {
  return new Promise((resolve) => {
    const input = el('input', { class: 'xp-input', type: 'text', value: defaultValue, style: { width: '100%', marginTop: '8px' } });
    dialog({
      title, message, icon: 'question',
      content: input,
      buttons: [{ label: '确定', value: 'ok', primary: true }, { label: '取消', value: null }],
    }).then((v) => resolve(v === 'ok' ? input.value : null));
    setTimeout(() => { input.focus(); input.select(); }, 30);
  });
}

/** 任务栏气球提示，几秒后自己消失。 */
export function balloon(title, text, ms = 6000) {
  const node = el('div', { class: 'balloon' }, el('strong', { text: title }), text);
  document.body.append(node);
  setTimeout(() => node.remove(), ms);
  return node;
}
