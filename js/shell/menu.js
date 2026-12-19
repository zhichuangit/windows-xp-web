// 右键菜单：XP 那种白色小菜单，支持分隔线、勾选项、图标、快捷键提示、子菜单。
import { el } from './dom.js';
import { iconURL } from './icons.js';

const layer = () => document.getElementById('menu-layer');
let openMenus = [];
let detach = null;

export function closeMenu() {
  for (const menu of openMenus) menu.remove();
  openMenus = [];
  if (detach) { detach(); detach = null; }
}

function clampToViewport(menu, x, y, flipFrom) {
  const rect = menu.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left = x;
  let top = y;
  if (left + rect.width > vw - 2) left = Math.max(2, x - rect.width);
  if (top + rect.height > vh - 2) top = Math.max(2, vh - rect.height - 2);
  // 子菜单贴右边放不下就翻到父菜单左侧
  if (flipFrom && left + rect.width > vw - 2) left = Math.max(2, flipFrom.left - rect.width);
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
}

function buildMenu(items, level) {
  const menu = el('div', { class: 'menu' });
  for (const item of items) {
    if (!item || item.hidden) continue;
    if (item.separator) { menu.append(el('div', { class: 'msep' })); continue; }
    const row = el('div', {
      class: `mi${item.disabled ? ' disabled' : ''}${item.checked ? ' checked' : ''}${item.bold ? ' bold' : ''}`,
      title: item.title || '',
    });
    const iconBox = el('span', { class: 'mi-ico' });
    if (item.icon) iconBox.append(el('img', { src: iconURL(item.icon, 16), width: 16, height: 16, alt: '' }));
    row.append(iconBox, el('span', { class: 'mi-label', text: item.label }));
    if (item.accel) row.append(el('span', { class: 'mi-accel', text: item.accel }));
    if (item.items && item.items.length) row.append(el('span', { class: 'mi-arrow', text: '▶' }));

    if (item.items && item.items.length) {
      let sub = null;
      row.addEventListener('pointerenter', () => {
        // 关掉同级已展开的子菜单，再按需打开
        while (openMenus.length > level + 1) openMenus.pop().remove();
        const rect = row.getBoundingClientRect();
        sub = showMenu(rect.right - 3, rect.top - 3, item.items, { level: level + 1, from: rect });
      });
    } else if (!item.disabled) {
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        closeMenu();
        item.onClick?.();
      });
    }
    menu.append(row);
  }
  return menu;
}

export function showMenu(x, y, items, opts = {}) {
  if (!opts.keepOpen) {
    while (openMenus.length > (opts.level || 0)) openMenus.pop().remove();
  }
  const level = opts.level || 0;
  const menu = buildMenu(items, level);
  layer().append(menu);
  openMenus[level] = menu;
  openMenus.length = level + 1;
  clampToViewport(menu, x, y, opts.from);
  if (level === 0) {
    detach?.();
    const onDown = (e) => {
      if (e.target.closest('.menu')) return;
      closeMenu();
    };
    const onKey = (e) => { if (e.key === 'Escape') closeMenu(); };
    const onBlur = () => closeMenu();
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener('resize', onBlur);
    detach = () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onBlur);
    };
  }
  return menu;
}

/** 给元素挂一个右键菜单（菜单项由回调即时生成，便于跟随状态）。 */
export function attachContextMenu(node, factory) {
  node.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const items = typeof factory === 'function' ? factory(e) : factory;
    if (items && items.length) showMenu(e.clientX, e.clientY, items);
  });
}
