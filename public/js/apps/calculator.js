// 计算器：标准型，键盘也能按。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';
import { dialog } from '../shell/dialog.js';

let counter = 0;

export function open() {
  const display = el('div', { class: 'calc-display', text: '0.' });
  const memoryFlag = el('div', { class: 'calc-memory', text: '' });
  const grid = el('div', { class: 'calc-grid' });
  const body = el('div', { class: 'xp-window-body' },
    el('div', { class: 'calc' }, el('div', { style: { position: 'relative' } }, memoryFlag, display), grid));

  const win = runtime.wm.open({
    id: `calc-${++counter}`,
    appId: `calc-${counter}`,
    title: '计算器',
    icon: 'calculator',
    w: 268,
    h: 300,
    minW: 240,
    minH: 270,
    resizable: false,
    maximizable: false,
    body,
    menubar: [
      { label: '编辑(E)', items: () => [
        { label: '复制(C)', accel: 'Ctrl+C', onClick: () => navigator.clipboard?.writeText(calc.display) },
        { label: '粘贴(P)', accel: 'Ctrl+V', onClick: () => {} },
      ] },
      { label: '查看(V)', items: () => [
        { label: '标准型(T)', checked: true },
        { label: '科学型(S)', disabled: true },
        { separator: true },
        { label: '数字分组(I)', checked: true },
      ] },
      { label: '帮助(H)', items: () => [
        { label: '帮助主题(H)', onClick: () => dialog({ title: '计算器帮助', message: '标准型计算器。\n\n键盘：0-9 输入，+ - * / 运算，Enter 等于，Esc 清零，Backspace 退格。', icon: 'help' }) },
        { label: '关于计算器(A)', onClick: () => dialog({ title: '关于计算器', message: 'Microsoft (R) Windows (R) 计算器\n版本 5.1 (Build 2600)\n\n一个能算 1+1 就够了的计算器。', icon: 'calculator' }) },
      ] },
    ],
  });

  const calc = {
    display: '0',
    acc: null,
    pending: null,
    fresh: true,
    memory: 0,
    lastOp: null,
    lastOperand: null,
  };

  const render = () => {
    const text = calc.display.length > 18 ? Number(calc.display).toExponential(10) : calc.display;
    display.textContent = text.includes('.') || text.includes('e') ? text : text + '.';
    memoryFlag.textContent = calc.memory ? 'M' : '';
  };

  const inputDigit = (d) => {
    if (calc.fresh) { calc.display = d === '.' ? '0.' : d; calc.fresh = false; }
    else if (d === '.') { if (!calc.display.includes('.')) calc.display += '.'; }
    else if (calc.display === '0') calc.display = d;
    else if (calc.display.replace(/[-.]/g, '').length < 16) calc.display += d;
    render();
  };

  const compute = (a, b, op) => {
    switch (op) {
      case '+': return a + b;
      case '-': return a - b;
      case '*': return a * b;
      case '/': return b === 0 ? NaN : a / b;
      default: return b;
    }
  };

  const applyOp = (op) => {
    const value = parseFloat(calc.display);
    if (calc.pending && !calc.fresh) {
      const result = compute(calc.acc, value, calc.pending);
      if (Number.isNaN(result)) { calc.display = '除数不能为零'; calc.fresh = true; calc.pending = null; calc.acc = null; render(); return; }
      calc.acc = result;
      calc.display = String(Number(result.toPrecision(15)));
    } else {
      calc.acc = value;
    }
    calc.pending = op;
    calc.fresh = true;
    render();
  };

  const equals = () => {
    const value = parseFloat(calc.display);
    if (calc.pending != null) {
      const result = compute(calc.acc, value, calc.pending);
      if (Number.isNaN(result)) { calc.display = '除数不能为零'; calc.pending = null; calc.acc = null; calc.fresh = true; render(); return; }
      calc.lastOp = calc.pending;
      calc.lastOperand = value;
      calc.pending = null;
      calc.acc = result;
      calc.display = String(Number(result.toPrecision(15)));
      calc.fresh = true;
      render();
    } else if (calc.lastOp) {
      const result = compute(parseFloat(calc.display), calc.lastOperand, calc.lastOp);
      calc.display = String(Number(result.toPrecision(15)));
      calc.fresh = true;
      render();
    }
  };

  const clearAll = () => { calc.display = '0'; calc.acc = null; calc.pending = null; calc.fresh = true; render(); };
  const clearEntry = () => { calc.display = '0'; calc.fresh = true; render(); };
  const backspace = () => {
    if (calc.fresh) return;
    calc.display = calc.display.length > 1 ? calc.display.slice(0, -1) : '0';
    if (calc.display === '-' || calc.display === '') calc.display = '0';
    render();
  };

  const actions = {
    MC: () => { calc.memory = 0; render(); },
    MR: () => { calc.display = String(calc.memory); calc.fresh = true; render(); },
    MS: () => { calc.memory = parseFloat(calc.display) || 0; render(); },
    'M+': () => { calc.memory += parseFloat(calc.display) || 0; render(); },
    C: clearAll,
    CE: clearEntry,
    '⌫': backspace,
    '±': () => { calc.display = calc.display.startsWith('-') ? calc.display.slice(1) : '-' + calc.display; render(); },
    '√': () => { const v = parseFloat(calc.display); calc.display = v < 0 ? '无效输入' : String(Number(Math.sqrt(v).toPrecision(15))); calc.fresh = true; render(); },
    '%': () => { calc.display = String(Number((parseFloat(calc.display) / 100).toPrecision(15))); calc.fresh = true; render(); },
    '1/x': () => { const v = parseFloat(calc.display); calc.display = v === 0 ? '除数不能为零' : String(Number((1 / v).toPrecision(15))); calc.fresh = true; render(); },
    '=': equals,
  };

  const layout = [
    ['MC', 'MR', 'MS', 'M+', 'C'],
    ['7', '8', '9', '/', 'CE'],
    ['4', '5', '6', '*', '√'],
    ['1', '2', '3', '-', '%'],
    ['0', '.', '+', '='],
  ];

  for (const row of layout) {
    for (const label of row) {
      if (label === '0') {
        const btn = el('button', { text: '0', class: 'wide' });
        btn.addEventListener('click', () => inputDigit('0'));
        grid.append(btn);
        continue;
      }
      const btn = el('button', { text: label });
      if (label.length === 1 && '+-*/'.includes(label)) btn.classList.add('blue');
      if (label === 'C' || label === 'CE') btn.classList.add('red');
      btn.addEventListener('click', () => {
        if (/^[0-9]$/.test(label)) inputDigit(label);
        else if (label === '.') inputDigit('.');
        else if (label.length === 1 && '+-*/'.includes(label)) applyOp(label);
        else if (label === '=') equals();
        else actions[label]?.();
      });
      grid.append(btn);
    }
  }

  grid.style.gridTemplateColumns = 'repeat(5, 1fr)';

  const onKey = (e) => {
    if (win.wm.active !== win) return;
    if (/^[0-9.]$/.test(e.key)) { inputDigit(e.key); e.preventDefault(); return; }
    if ('+-*/'.includes(e.key) && e.key.length === 1) { applyOp(e.key); e.preventDefault(); return; }
    if (e.key === 'Enter' || e.key === '=') { equals(); e.preventDefault(); return; }
    if (e.key === 'Backspace') { backspace(); e.preventDefault(); return; }
    if (e.key === 'Escape') { clearAll(); e.preventDefault(); return; }
  };
  document.addEventListener('keydown', onKey);
  win.spec.onBeforeClose = () => { document.removeEventListener('keydown', onKey); return true; };

  render();
  return win;
}
