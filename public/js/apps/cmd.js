// 命令提示符：支持 help / dir / cd / ver / cls / echo / start / ipconfig / exit。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';
import { childrenOf, getNode } from '../shell/fs.js';

let counter = 0;

export function open() {
  const out = el('div', { class: 'cmd-output' });
  const input = el('input', {
    type: 'text', spellcheck: 'false', autocomplete: 'off',
    style: {
      border: 'none', outline: 'none', background: 'transparent',
      color: '#c0c0c0', font: 'inherit', flex: '1', padding: '0',
    },
  });
  const prompt = el('span', { text: 'C:\\>' });
  const line = el('div', { style: { display: 'flex' } }, prompt, input);
  const body = el('div', { class: 'xp-window-body cmd' }, out, line);

  const win = runtime.wm.open({
    id: `cmd-${++counter}`,
    appId: `cmd-${counter}`,
    title: 'C:\\WINDOWS\\system32\\cmd.exe',
    icon: 'cmd',
    w: 640,
    h: 380,
    minW: 380,
    minH: 200,
    body,
  });

  const state = { cwd: 'C:\\', dirId: 'windows-dir', history: [], historyIndex: -1 };

  function write(text) {
    const node = el('div', { class: 'line', text });
    out.append(node);
    body.scrollTop = body.scrollHeight;
  }

  function setPrompt() {
    prompt.textContent = `${state.cwd}>`;
  }

  write('Microsoft Windows XP [版本 5.1.2600]');
  write('(C) 版权所有 1985-2001 Microsoft Corp.');
  write('');

  const commands = {
    help() {
      write('有关某个命令的详细信息，请键入 HELP 命令名');
      write('CD            显示当前目录的名称。');
      write('CLS           清除屏幕。');
      write('DIR           显示一个目录中的文件和子目录。');
      write('ECHO          显示消息。');
      write('EXIT          退出 CMD.EXE 程序。');
      write('IPCONFIG      显示 IP 配置信息。');
      write('START         启动单独的窗口以运行指定的程序。');
      write('VER           显示 Windows 的版本。');
      write('TIME / DATE   显示当前时间 / 日期。');
    },
    dir() {
      const node = getNode(state.dirId);
      const items = childrenOf(state.dirId);
      write(` 驱动器 ${state.cwd.slice(0, 2)} 中的卷是 ${node ? node.name : '本地磁盘'}`);
      write(` 卷的序列号是 8C4F-2A1D`);
      write('');
      write(` ${state.cwd} 的目录`);
      write('');
      let files = 0;
      let dirs = 0;
      for (const item of items) {
        if (item.kind === 'folder' || item.kind === 'drive') {
          dirs++;
          write(`2001-10-25  09:14    <DIR>          ${item.name}`);
        } else {
          files++;
          const size = String(item.size || 0).padStart(14, ' ');
          const d = new Date(item.modified || Date.now());
          const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}  ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
          write(`${stamp} ${size} ${item.name}`);
        }
      }
      write(`              ${files} 个文件`);
      write(`              ${dirs} 个目录`);
    },
    cd(arg) {
      if (!arg || arg === '.') return;
      if (arg === '..' || arg === '\\') {
        state.cwd = 'C:\\';
        state.dirId = 'windows-dir';
        setPrompt();
        return;
      }
      const target = childrenOf(state.dirId).find((i) => i.kind === 'folder' && i.name.toLowerCase() === arg.toLowerCase());
      if (!target) { write('系统找不到指定的路径。'); return; }
      state.cwd = `${state.cwd.replace(/\\$/, '')}\\${target.name}`;
      state.dirId = target.id;
      setPrompt();
    },
    cls() { out.replaceChildren(); },
    ver() { write('Microsoft Windows XP [版本 5.1.2600]'); },
    date() { write(`当前日期: ${new Date().toLocaleDateString('zh-CN')}`); },
    time() { write(`当前时间: ${new Date().toLocaleTimeString('zh-CN')}`); },
    ipconfig() {
      write('');
      write('Windows IP Configuration');
      write('');
      write('Ethernet adapter 本地连接:');
      write('');
      write('        Connection-specific DNS Suffix  . :');
      write('        IP Address. . . . . . . . . . . . : 192.168.1.7');
      write('        Subnet Mask . . . . . . . . . . . : 255.255.255.0');
      write('        Default Gateway . . . . . . . . . : 192.168.1.1');
    },
    echo(arg) { write(arg || ''); },
    start(arg) {
      const map = { notepad: 'notepad', calc: 'calculator', mspaint: 'paint', explorer: 'explorer', iexplore: 'ie', winmine: 'minesweeper', qy: 'player' };
      const app = map[String(arg).toLowerCase().replace(/\.exe$/, '')];
      if (!app) { write('系统找不到指定的文件。'); return; }
      runtime.launch(app, app === 'explorer' ? { id: 'my-computer' } : {});
    },
    exit() { win.close(); },
  };

  function run(raw) {
    const text = raw.trim();
    write(`${prompt.textContent}${raw}`);
    if (!text) return;
    state.history.push(text);
    state.historyIndex = state.history.length;
    const [name, ...rest] = text.split(/\s+/);
    const fn = commands[name.toLowerCase()];
    if (!fn) write(`'${name}' 不是内部或外部命令，也不是可运行的程序或批处理文件。`);
    else fn(rest.join(' '));
    write('');
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const value = input.value;
      input.value = '';
      run(value);
      e.preventDefault();
    } else if (e.key === 'ArrowUp') {
      if (state.historyIndex > 0) { state.historyIndex--; input.value = state.history[state.historyIndex] || ''; }
      e.preventDefault();
    } else if (e.key === 'ArrowDown') {
      if (state.historyIndex < state.history.length - 1) { state.historyIndex++; input.value = state.history[state.historyIndex] || ''; }
      else { state.historyIndex = state.history.length; input.value = ''; }
      e.preventDefault();
    }
  });
  body.addEventListener('pointerdown', () => setTimeout(() => input.focus(), 0));
  setTimeout(() => input.focus(), 80);

  return win;
}
